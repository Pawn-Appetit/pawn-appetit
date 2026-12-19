import type { HierarchyNode, HierarchyPointNode } from "d3-hierarchy";
import type { Score } from "@/bindings";
import type { Position } from "@/features/files/utils/opening";
import { annotationColors, isBasicAnnotation, type Annotation } from "@/utils/annotation";
import { hasMorePriority, stripClock } from "@/utils/chess";
import type { MissingMove } from "@/utils/repertoire";
import { formatScore, normalizeScore } from "@/utils/score";
import type { TreeNode } from "@/utils/treeReducer";

export type GraphOrientation = "horizontal" | "vertical";
export type MasteryStatus = "unseen" | "due" | "practiced" | "none";

export interface MasteryEntry {
    status: MasteryStatus;
    reps: number;
    due: Date;
}

export interface GraphLayoutNode {
    nodeId: string;
    movePath: number[];
    san: string | null;
    fen: string;
    halfMoves: number;
    score: Score | null;
    depth: number | null;
    annotations: Annotation[];
    comment: string;
    children: GraphLayoutNode[];
    totalChildrenCount: number;
    hiddenDescendantsCount: number;
    isCollapsed: boolean;
    isGhost: boolean;
    missingMove?: MissingMove;
    parentFen?: string;
}

export type GraphPointNode = HierarchyPointNode<GraphLayoutNode>;
export type GraphHierarchyNode = HierarchyNode<GraphLayoutNode>;

export interface TranspositionLink {
    source: GraphPointNode;
    target: GraphPointNode;
}

export interface SearchMatch {
    nodeId: string;
    movePath: number[];
}

export function getNodeId(path: number[]): string {
    return path.length === 0 ? "root" : path.join("-");
}

export function formatGraphMoveLabel(
    san: string | null,
    halfMoves: number,
    isRoot: boolean,
    rootLabel = "Start",
): string {
    if (isRoot || !san) return rootLabel;
    const moveNumber = Math.ceil(halfMoves / 2);
    const isWhite = halfMoves % 2 === 1;
    return `${moveNumber}${isWhite ? "." : "..."} ${san}`;
}

export function countDescendants(node: TreeNode): number {
    let count = node.children.length;
    for (const child of node.children) {
        count += countDescendants(child);
    }
    return count;
}

export function buildLayoutTree(
    root: TreeNode,
    options: {
        mainLineOnly: boolean;
        collapsedNodes: Set<string>;
        missingMoves?: MissingMove[];
        showMissingMoves?: boolean;
    },
): GraphLayoutNode {
    const { mainLineOnly, collapsedNodes, missingMoves = [], showMissingMoves = false } = options;

    const missingByParentId = new Map<string, MissingMove[]>();
    if (showMissingMoves && !mainLineOnly && missingMoves.length > 0) {
        for (const mm of missingMoves) {
            const parentId = getNodeId(mm.position);
            const list = missingByParentId.get(parentId) ?? [];
            list.push(mm);
            missingByParentId.set(parentId, list);
        }
    }

    function visit(node: TreeNode, path: number[], parentFen?: string): GraphLayoutNode {
        const nodeId = getNodeId(path);
        const totalChildrenCount = node.children.length;
        const isCollapsed = !mainLineOnly && totalChildrenCount > 0 && collapsedNodes.has(nodeId);
        const hiddenDescendantsCount = isCollapsed ? countDescendants(node) : 0;

        let children: GraphLayoutNode[] = [];
        if (!isCollapsed && totalChildrenCount > 0) {
            if (mainLineOnly) {
                children = [visit(node.children[0], [...path, 0], node.fen)];
            } else {
                children = node.children.map((child, idx) =>
                    visit(child, [...path, idx], node.fen),
                );
            }
        }

        if (!isCollapsed && !mainLineOnly) {
            const parentMissing = missingByParentId.get(nodeId);
            if (parentMissing && parentMissing.length > 0) {
                const existingSans = new Set(node.children.map((c) => c.san).filter(Boolean));
                for (const mm of parentMissing) {
                    if (existingSans.has(mm.move)) continue;
                    children.push({
                        nodeId: `${nodeId}-ghost-${mm.move}`,
                        movePath: path,
                        san: mm.move,
                        fen: "",
                        halfMoves: node.halfMoves + 1,
                        score: null,
                        depth: null,
                        annotations: [],
                        comment: "",
                        children: [],
                        totalChildrenCount: 0,
                        hiddenDescendantsCount: 0,
                        isCollapsed: false,
                        isGhost: true,
                        missingMove: mm,
                        parentFen: node.fen,
                    });
                }
            }
        }

        return {
            nodeId,
            movePath: path,
            san: node.san,
            fen: node.fen,
            halfMoves: node.halfMoves,
            score: node.score,
            depth: node.depth,
            annotations: node.annotations,
            comment: node.comment,
            children,
            totalChildrenCount,
            hiddenDescendantsCount,
            isCollapsed,
            isGhost: false,
            parentFen,
        };
    }

    return visit(root, []);
}

export function buildMasteryMap(
    positions: Position[],
    now: Date = new Date(),
): Map<string, MasteryEntry> {
    const map = new Map<string, MasteryEntry>();
    for (const pos of positions) {
        const due = new Date(pos.card.due);
        const reps = pos.card.reps ?? 0;
        const status: MasteryStatus = reps === 0 ? "unseen" : due <= now ? "due" : "practiced";
        const key = `${stripClock(pos.fen)}::${pos.answer}`;
        map.set(key, { status, reps, due });
    }
    return map;
}

export function getNodeMastery(
    node: GraphLayoutNode,
    masteryMap: Map<string, MasteryEntry>,
): MasteryEntry | null {
    if (node.isGhost || !node.parentFen || !node.san) return null;
    const key = `${stripClock(node.parentFen)}::${node.san}`;
    return masteryMap.get(key) ?? null;
}

export function findSearchMatches(root: TreeNode, query: string): SearchMatch[] {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return [];

    const matches: SearchMatch[] = [];

    function walk(node: TreeNode, path: number[]) {
        if (path.length > 0) {
            const label = formatGraphMoveLabel(node.san, node.halfMoves, false).toLowerCase();
            const san = (node.san ?? "").toLowerCase();
            const comment = (node.comment ?? "").toLowerCase();
            const annotations = node.annotations.join(" ").toLowerCase();
            if (
                san.includes(trimmed) ||
                label.includes(trimmed) ||
                comment.includes(trimmed) ||
                annotations.includes(trimmed)
            ) {
                matches.push({ nodeId: getNodeId(path), movePath: path });
            }
        }
        for (let i = 0; i < node.children.length; i++) {
            walk(node.children[i], [...path, i]);
        }
    }

    walk(root, []);
    return matches;
}

export function collectCollapsibleNodeIds(root: TreeNode, minDepth = 1): Set<string> {
    const ids = new Set<string>();

    function walk(node: TreeNode, path: number[]) {
        if (path.length >= minDepth && node.children.length > 0) {
            ids.add(getNodeId(path));
        }
        for (let i = 0; i < node.children.length; i++) {
            walk(node.children[i], [...path, i]);
        }
    }

    walk(root, []);
    return ids;
}

export function findTranspositionLinks(root: GraphPointNode): TranspositionLink[] {
    const links: TranspositionLink[] = [];
    const fenToNodes = new Map<string, GraphPointNode[]>();

    root.each((d) => {
        if (d.depth === 0 || d.data.isGhost || !d.data.fen) return;
        const strippedFen = stripClock(d.data.fen);
        const group = fenToNodes.get(strippedFen);
        if (group) {
            group.push(d);
        } else {
            fenToNodes.set(strippedFen, [d]);
        }
    });

    for (const [, nodes] of fenToNodes) {
        if (nodes.length < 2) continue;
        nodes.sort((a, b) => (hasMorePriority(a.data.movePath, b.data.movePath) ? -1 : 1));
        const canonical = nodes[0];
        for (let i = 1; i < nodes.length; i++) {
            links.push({ source: nodes[i], target: canonical });
        }
    }

    return links;
}

export function getPrimaryAnnotation(annotations: Annotation[]): Annotation | null {
    for (const ann of annotations) {
        if (isBasicAnnotation(ann)) return ann;
    }
    return annotations.find((a) => a !== "") ?? null;
}

export function getAnnotationAccentColor(annotations: Annotation[]): string | null {
    const primary = getPrimaryAnnotation(annotations);
    if (!primary) return null;
    return annotationColors[primary] ?? null;
}

export function getEvalColor(score: Score | null): string | null {
    if (!score) return null;
    const cp = normalizeScore(score.value, "white");
    if (cp >= 150) return "#22c55e";
    if (cp >= 50) return "#86efac";
    if (cp <= -150) return "#ef4444";
    if (cp <= -50) return "#fca5a5";
    return "#94a3b8";
}

export function formatGraphEval(score: Score | null): string | null {
    if (!score) return null;
    return formatScore(score.value, 1);
}

export function getNodeCoords(
    node: { x: number; y: number },
    orientation: GraphOrientation,
): { px: number; py: number } {
    return orientation === "horizontal" ? { px: node.y, py: node.x } : { px: node.x, py: node.y };
}

export function exportGraphSvg(
    svgEl: SVGSVGElement,
    backgroundColor: string,
    filename = "repertoire-graph.svg",
): boolean {
    const mainGroup = svgEl.querySelector<SVGGElement>("g.main-group");
    if (!mainGroup) return false;

    const bbox = mainGroup.getBBox();
    if (!Number.isFinite(bbox.width) || !Number.isFinite(bbox.height)) return false;

    const padding = 48;
    const width = Math.max(1, Math.ceil(bbox.width + padding * 2));
    const height = Math.max(1, Math.ceil(bbox.height + padding * 2));

    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", String(width));
    clone.setAttribute("height", String(height));
    clone.setAttribute("viewBox", `${bbox.x - padding} ${bbox.y - padding} ${width} ${height}`);

    const clonedMain = clone.querySelector<SVGGElement>("g.main-group");
    if (clonedMain) {
        clonedMain.removeAttribute("transform");
    }

    const bgRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    bgRect.setAttribute("x", String(bbox.x - padding));
    bgRect.setAttribute("y", String(bbox.y - padding));
    bgRect.setAttribute("width", String(width));
    bgRect.setAttribute("height", String(height));
    bgRect.setAttribute("fill", backgroundColor);
    clone.insertBefore(bgRect, clone.firstChild);

    const serializer = new XMLSerializer();
    const svgString = serializer.serializeToString(clone);
    const blob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    return true;
}
