import { hierarchy, tree } from "d3-hierarchy";
import { createEmptyCard } from "ts-fsrs";
import { describe, expect, test } from "vitest";
import {
    buildLayoutTree,
    buildMasteryMap,
    collectCollapsibleNodeIds,
    findSearchMatches,
    findTranspositionLinks,
    formatGraphEval,
    formatGraphMoveLabel,
    getAnnotationAccentColor,
    getEvalColor,
    getNodeCoords,
    getNodeId,
    getNodeMastery,
    type GraphLayoutNode,
} from "@/components/panels/practice/graphUtils";
import type { TreeNode } from "@/utils/treeReducer";

function makeNode(
    san: string | null,
    fen: string,
    halfMoves: number,
    children: TreeNode[] = [],
    extra: Partial<TreeNode> = {},
): TreeNode {
    return {
        san,
        fen,
        halfMoves,
        children,
        move: null,
        score: null,
        depth: null,
        shapes: [],
        annotations: [],
        comment: "",
        ...extra,
    };
}

const sampleTree = makeNode("root", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", 0, [
    makeNode(
        "e4",
        "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
        1,
        [
            makeNode("c5", "rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", 2, [
                makeNode(
                    "Nf3",
                    "rnbqkbnr/pp1ppppp/8/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2",
                    3,
                    [],
                    { annotations: ["!"], comment: "Sicilian Open" },
                ),
            ]),
            makeNode("e5", "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", 2, [
                makeNode(
                    "Nf3",
                    "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2",
                    3,
                    [],
                    {
                        annotations: ["??"],
                    },
                ),
            ]),
        ],
        { comment: "King's pawn" },
    ),
    makeNode("d4", "rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1", 1, []),
]);

describe("graphUtils", () => {
    test("formats move labels with move numbers and side dots", () => {
        expect(formatGraphMoveLabel(null, 0, true, "Start")).toBe("Start");
        expect(formatGraphMoveLabel("e4", 1, false)).toBe("1. e4");
        expect(formatGraphMoveLabel("c5", 2, false)).toBe("1... c5");
        expect(formatGraphMoveLabel("Nf3", 3, false)).toBe("2. Nf3");
        expect(formatGraphMoveLabel("d6", 4, false)).toBe("2... d6");
    });

    test("prunes collapsed subtrees before D3 layout and tracks hidden descendant count", () => {
        const layout = buildLayoutTree(sampleTree, {
            mainLineOnly: false,
            collapsedNodes: new Set([getNodeId([0])]),
        });

        expect(layout.children).toHaveLength(2);
        const e4Node = layout.children[0];
        expect(e4Node.isCollapsed).toBe(true);
        expect(e4Node.children).toHaveLength(0);
        expect(e4Node.hiddenDescendantsCount).toBe(4);
        expect(e4Node.totalChildrenCount).toBe(2);
    });

    test("filters to main line only when enabled", () => {
        const layout = buildLayoutTree(sampleTree, {
            mainLineOnly: true,
            collapsedNodes: new Set([getNodeId([0])]),
        });

        expect(layout.children).toHaveLength(1);
        expect(layout.children[0].san).toBe("e4");
        expect(layout.children[0].children).toHaveLength(1);
        expect(layout.children[0].children[0].san).toBe("c5");
    });

    test("injects ghost nodes for missing moves not already present", () => {
        const layout = buildLayoutTree(sampleTree, {
            mainLineOnly: false,
            collapsedNodes: new Set(),
            showMissingMoves: true,
            missingMoves: [
                { position: [0], move: "e6", games: 120, percentage: 0.18 },
                { position: [0], move: "c5", games: 300, percentage: 0.45 },
            ],
        });

        const e4Node = layout.children[0];
        const ghostNodes = e4Node.children.filter((c) => c.isGhost);
        expect(ghostNodes).toHaveLength(1);
        expect(ghostNodes[0].san).toBe("e6");
        expect(ghostNodes[0].missingMove?.games).toBe(120);
    });

    test("computes FSRS mastery statuses and matches nodes via parent FEN and SAN", () => {
        const now = new Date("2026-12-19T12:00:00Z");
        const unseenCard = createEmptyCard(now);
        const dueCard = { ...createEmptyCard(now), reps: 2, due: new Date("2026-12-18T12:00:00Z") };
        const practicedCard = {
            ...createEmptyCard(now),
            reps: 4,
            due: new Date("2026-12-25T12:00:00Z"),
        };

        const masteryMap = buildMasteryMap(
            [
                {
                    fen: sampleTree.fen,
                    answer: "e4",
                    card: practicedCard,
                },
                {
                    fen: sampleTree.children[0].fen,
                    answer: "c5",
                    card: dueCard,
                },
                {
                    fen: sampleTree.children[0].fen,
                    answer: "e5",
                    card: unseenCard,
                },
            ],
            now,
        );

        const layout = buildLayoutTree(sampleTree, {
            mainLineOnly: false,
            collapsedNodes: new Set(),
        });

        expect(getNodeMastery(layout.children[0], masteryMap)?.status).toBe("practiced");
        expect(getNodeMastery(layout.children[0].children[0], masteryMap)?.status).toBe("due");
        expect(getNodeMastery(layout.children[0].children[1], masteryMap)?.status).toBe("unseen");
        expect(getNodeMastery(layout.children[1], masteryMap)).toBeNull();
    });

    test("searches moves, move numbers, comments, and annotations", () => {
        expect(findSearchMatches(sampleTree, "sicilian")).toEqual([
            { nodeId: "0-0-0", movePath: [0, 0, 0] },
        ]);
        expect(findSearchMatches(sampleTree, "??")).toEqual([
            { nodeId: "0-1-0", movePath: [0, 1, 0] },
        ]);
        expect(findSearchMatches(sampleTree, "1. e4")).toEqual([{ nodeId: "0", movePath: [0] }]);
        expect(findSearchMatches(sampleTree, "   ")).toEqual([]);
    });

    test("collects collapsible node ids from a minimum depth", () => {
        const ids = collectCollapsibleNodeIds(sampleTree, 1);
        expect(ids.has("0")).toBe(true);
        expect(ids.has("0-0")).toBe(true);
        expect(ids.has("0-1")).toBe(true);
        expect(ids.has("root")).toBe(false);
        expect(ids.has("1")).toBe(false);
    });

    test("detects transposition links ignoring clocks and ghost nodes", () => {
        const transTree = makeNode("root", "startpos w - - 0 1", 0, [
            makeNode("e4", "pos1 b - - 0 1", 1, [makeNode("d4", "samepos w - - 0 2", 2)]),
            makeNode("d4", "pos2 b - - 0 1", 1, [makeNode("e4", "samepos w - - 1 2", 2)]),
        ]);

        const layout = buildLayoutTree(transTree, {
            mainLineOnly: false,
            collapsedNodes: new Set(),
        });
        const root = tree<GraphLayoutNode>().nodeSize([40, 150])(
            hierarchy(layout, (d) => d.children),
        );
        const links = findTranspositionLinks(root);

        expect(links).toHaveLength(1);
        expect(links[0].target.data.nodeId).toBe("0-0");
        expect(links[0].source.data.nodeId).toBe("1-0");
    });

    test("computes eval colors, annotation colors, and orientation coordinates", () => {
        expect(getAnnotationAccentColor(["!"])).toBe("#3B82F6");
        expect(getAnnotationAccentColor([])).toBeNull();

        expect(getEvalColor({ value: { type: "cp", value: 200 }, wdl: null })).toBe("#22c55e");
        expect(getEvalColor({ value: { type: "cp", value: -200 }, wdl: null })).toBe("#ef4444");
        expect(getEvalColor({ value: { type: "cp", value: 10 }, wdl: null })).toBe("#94a3b8");
        expect(formatGraphEval({ value: { type: "cp", value: 125 }, wdl: null })).toBe("+1.3");

        expect(getNodeCoords({ x: 10, y: 20 }, "horizontal")).toEqual({ px: 20, py: 10 });
        expect(getNodeCoords({ x: 10, y: 20 }, "vertical")).toEqual({ px: 10, py: 20 });
    });
});
