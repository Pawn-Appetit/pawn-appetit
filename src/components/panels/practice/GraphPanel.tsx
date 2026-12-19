import {
  ActionIcon,
  Badge,
  Box,
  Divider,
  Group,
  Menu,
  Paper,
  Stack,
  Text,
  TextInput,
  Tooltip,
  useMantineColorScheme,
  useMantineTheme,
} from "@mantine/core";
import { useColorScheme } from "@mantine/hooks";
import {
  IconAdjustmentsHorizontal,
  IconArrowsHorizontal,
  IconArrowsMaximize,
  IconArrowsMinimize,
  IconArrowsShuffle,
  IconArrowsVertical,
  IconChartBar,
  IconChevronDown,
  IconChevronUp,
  IconChevronsUp,
  IconCopy,
  IconDownload,
  IconFlag,
  IconFocus,
  IconGhost,
  IconHeartRateMonitor,
  IconListTree,
  IconMap,
  IconMinus,
  IconPlus,
  IconScan,
  IconSearch,
  IconX,
} from "@tabler/icons-react";
import { hierarchy, tree } from "d3-hierarchy";
import type { HierarchyPointLink } from "d3-hierarchy";
import { select } from "d3-selection";
import { linkHorizontal, linkVertical } from "d3-shape";
import "d3-transition";
import { zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from "d3-zoom";
import { useAtomValue } from "jotai";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { TreeStateContext } from "@/components/TreeStateContext";
import { currentTabAtom, deckAtomFamily, missingMovesAtom } from "@/state/atoms";
import { ANNOTATION_INFO } from "@/utils/annotation";
import {
  buildLayoutTree,
  buildMasteryMap,
  collectCollapsibleNodeIds,
  exportGraphSvg,
  findSearchMatches,
  findTranspositionLinks,
  formatGraphEval,
  formatGraphMoveLabel,
  getAnnotationAccentColor,
  getEvalColor,
  getNodeCoords,
  getNodeId,
  getNodeMastery,
  getPrimaryAnnotation,
  type GraphLayoutNode,
  type GraphOrientation,
  type GraphPointNode,
  type MasteryStatus,
} from "./graphUtils";

const DIMS = {
  nodeWidth: 104,
  nodeHeight: 34,
  spacingHorizontal: [48, 155] as [number, number],
  spacingVertical: [124, 76] as [number, number],
  borderRadius: 9,
  strokeWidth: { link: 1.5, activeLink: 2.5, node: 1.75, activeNode: 2.5 },
  defaultScale: 0.85,
  minScale: 0.15,
  maxScale: 2.5,
  transitionDuration: 450,
};

const MASTERY_COLORS: Record<Exclude<MasteryStatus, "none">, { fill: string; stroke: string }> = {
  practiced: { fill: "#16a34a", stroke: "#4ade80" },
  due: { fill: "#dc2626", stroke: "#f87171" },
  unseen: { fill: "#64748b", stroke: "#94a3b8" },
};

interface GraphBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface HoveredInfo {
  node: GraphLayoutNode;
  x: number;
  y: number;
}

interface ContextMenuState {
  node: GraphLayoutNode;
  x: number;
  y: number;
}

function GraphPanel() {
  const { t } = useTranslation();
  const theme = useMantineTheme();
  const { colorScheme } = useMantineColorScheme();
  const osColorScheme = useColorScheme();
  const isDark = colorScheme === "dark" || (colorScheme === "auto" && osColorScheme === "dark");

  const store = useContext(TreeStateContext)!;
  const rootData = useStore(store, (s) => s.root);
  const currentPosition = useStore(store, (s) => s.position);
  const startPath = useStore(store, (s) => s.headers.start);
  const goToMove = useStore(store, (s) => s.goToMove);
  const makeMove = useStore(store, (s) => s.makeMove);
  const deleteMove = useStore(store, (s) => s.deleteMove);
  const promoteVariation = useStore(store, (s) => s.promoteVariation);
  const promoteToMainline = useStore(store, (s) => s.promoteToMainline);
  const copyVariationPgn = useStore(store, (s) => s.copyVariationPgn);
  const setStart = useStore(store, (s) => s.setStart);

  const currentTab = useAtomValue(currentTabAtom);
  const allMissingMoves = useAtomValue(missingMovesAtom);
  const tabMissingMoves = useMemo(
    () => (currentTab ? (allMissingMoves[currentTab.value] ?? []) : []),
    [allMissingMoves, currentTab],
  );

  const deck = useAtomValue(
    deckAtomFamily({
      file: currentTab?.source?.type === "file" ? currentTab.source.path : "",
      game: currentTab?.gameNumber || 0,
    }),
  );

  const hasMasteryData = deck.positions.length > 0;
  const hasMissingMoves = tabMissingMoves.length > 0;
  const masteryMap = useMemo(() => buildMasteryMap(deck.positions), [deck.positions]);

  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const hierarchyRef = useRef<GraphPointNode | null>(null);
  const boundsRef = useRef<GraphBounds | null>(null);
  const transformRef = useRef<ZoomTransform>(zoomIdentity);

  const [mainLineOnly, setMainLineOnly] = useState(false);
  const [showTranspositions, setShowTranspositions] = useState(true);
  const [showEval, setShowEval] = useState(true);
  const [showMastery, setShowMastery] = useState(false);
  const [showMissingMoves, setShowMissingMoves] = useState(true);
  const [showMinimap, setShowMinimap] = useState(false);
  const [orientation, setOrientation] = useState<GraphOrientation>("horizontal");
  const [collapsedNodes, setCollapsedNodes] = useState<Set<string>>(new Set());

  const [searchQuery, setSearchQuery] = useState("");
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);

  const [hovered, setHovered] = useState<HoveredInfo | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [minimapTransform, setMinimapTransform] = useState<ZoomTransform>(zoomIdentity);

  const showMinimapRef = useRef(showMinimap);
  showMinimapRef.current = showMinimap;
  const currentPositionRef = useRef(currentPosition);
  currentPositionRef.current = currentPosition;

  const palette = useMemo(
    () => ({
      bg: isDark ? theme.colors.dark[7] : theme.colors.gray[0],
      link: isDark ? theme.colors.dark[3] : theme.colors.gray[5],
      highlight: theme.colors[theme.primaryColor]?.[isDark ? 5 : 6] ?? "#f97316",
      searchRing: "#06b6d4",
      rootFill: isDark ? "#b45309" : "#f59e0b",
      rootText: "#ffffff",
      whiteFill: isDark ? "#f1f5f9" : "#ffffff",
      whiteText: "#1e293b",
      blackFill: isDark ? "#1e293b" : "#27272a",
      blackText: "#f8fafc",
      nodeStroke: isDark ? theme.colors.dark[2] : theme.colors.gray[5],
      ghostFill: isDark ? "rgba(148, 163, 184, 0.12)" : "rgba(100, 116, 139, 0.1)",
      ghostStroke: isDark ? "#94a3b8" : "#64748b",
      ghostText: isDark ? "#cbd5e1" : "#475569",
      transposition: "#06b6d4",
      collapsedBadge: "#f97316",
      variationBadge: "#22c55e",
      commentDot: "#3b82f6",
      startBadge: "#eab308",
      evalBg: isDark ? theme.colors.dark[8] : "#ffffff",
    }),
    [isDark, theme],
  );

  const startNodeId = useMemo(
    () => (startPath && startPath.length > 0 ? getNodeId(startPath) : null),
    [startPath],
  );

  const searchMatches = useMemo(
    () => findSearchMatches(rootData, searchQuery),
    [rootData, searchQuery],
  );
  const searchMatchIdSet = useMemo(
    () => new Set(searchMatches.map((m) => m.nodeId)),
    [searchMatches],
  );

  useEffect(() => {
    setActiveMatchIndex(0);
  }, [searchQuery]);

  const layoutRootData = useMemo(
    () =>
      buildLayoutTree(rootData, {
        mainLineOnly,
        collapsedNodes,
        missingMoves: tabMissingMoves,
        showMissingMoves: showMissingMoves && hasMissingMoves,
      }),
    [rootData, mainLineOnly, collapsedNodes, tabMissingMoves, showMissingMoves, hasMissingMoves],
  );

  const laidOutRoot = useMemo(() => {
    const h = hierarchy(layoutRootData, (d) => d.children);
    const spacing = orientation === "horizontal" ? DIMS.spacingHorizontal : DIMS.spacingVertical;
    return tree<GraphLayoutNode>().nodeSize(spacing)(h);
  }, [layoutRootData, orientation]);

  const graphBounds = useMemo<GraphBounds>(() => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    laidOutRoot.each((d) => {
      const { px, py } = getNodeCoords(d, orientation);
      minX = Math.min(minX, px - DIMS.nodeWidth / 2);
      maxX = Math.max(maxX, px + DIMS.nodeWidth / 2);
      minY = Math.min(minY, py - DIMS.nodeHeight / 2);
      maxY = Math.max(maxY, py + DIMS.nodeHeight / 2);
    });

    if (!Number.isFinite(minX)) {
      return { minX: -50, maxX: 50, minY: -50, maxY: 50 };
    }
    return { minX, maxX, minY, maxY };
  }, [laidOutRoot, orientation]);

  boundsRef.current = graphBounds;
  hierarchyRef.current = laidOutRoot;

  const findTargetNode = useCallback((root: GraphPointNode, position: number[]): GraphPointNode => {
    if (position.length === 0) return root;
    const targetId = getNodeId(position);
    const exact = root.descendants().find((d) => !d.data.isGhost && d.data.nodeId === targetId);
    if (exact) return exact;

    // If current move is inside a collapsed branch, highlight closest visible ancestor
    for (let len = position.length - 1; len >= 1; len--) {
      const ancestorId = getNodeId(position.slice(0, len));
      const ancestor = root
        .descendants()
        .find((d) => !d.data.isGhost && d.data.nodeId === ancestorId);
      if (ancestor) return ancestor;
    }
    return root;
  }, []);

  const createCenterTransform = useCallback(
    (node: GraphPointNode, width: number, height: number, scale = DIMS.defaultScale) => {
      const { px, py } = getNodeCoords(node, orientation);
      return zoomIdentity.translate(width / 2 - px * scale, height / 2 - py * scale).scale(scale);
    },
    [orientation],
  );

  const centerOnCurrentMove = useCallback(() => {
    if (!svgRef.current || !hierarchyRef.current || !zoomRef.current) return;
    const svg = select(svgRef.current);
    const { width, height } = svgRef.current.getBoundingClientRect();
    if (!width || !height) return;

    const currentScale = transformRef.current.k || DIMS.defaultScale;
    const targetScale = Math.min(Math.max(currentScale, 0.55), 1.35);
    const targetNode = findTargetNode(hierarchyRef.current, currentPosition);

    svg
      .transition()
      .duration(DIMS.transitionDuration)
      .call(
        zoomRef.current.transform,
        createCenterTransform(targetNode, width, height, targetScale),
      );
  }, [createCenterTransform, currentPosition, findTargetNode]);

  const fitToScreen = useCallback(() => {
    if (!svgRef.current || !zoomRef.current || !boundsRef.current) return;
    const { width, height } = svgRef.current.getBoundingClientRect();
    if (!width || !height) return;

    const { minX, maxX, minY, maxY } = boundsRef.current;
    const padding = 56;
    const graphW = Math.max(1, maxX - minX);
    const graphH = Math.max(1, maxY - minY);
    const scale = Math.min(
      Math.max(
        Math.min((width - padding * 2) / graphW, (height - padding * 2) / graphH),
        DIMS.minScale,
      ),
      1.2,
    );
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;

    const transform = zoomIdentity
      .translate(width / 2 - cx * scale, height / 2 - cy * scale)
      .scale(scale);
    select(svgRef.current)
      .transition()
      .duration(DIMS.transitionDuration)
      .call(zoomRef.current.transform, transform);
  }, []);

  const zoomBy = useCallback((factor: number) => {
    if (!svgRef.current || !zoomRef.current) return;
    select(svgRef.current).transition().duration(200).call(zoomRef.current.scaleBy, factor);
  }, []);

  const toggleNodeCollapse = useCallback((nodeId: string) => {
    setCollapsedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) {
        next.delete(nodeId);
      } else {
        next.add(nodeId);
      }
      return next;
    });
  }, []);

  const expandAncestors = useCallback((path: number[]) => {
    setCollapsedNodes((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set(prev);
      for (let len = 0; len < path.length; len++) {
        const id = getNodeId(path.slice(0, len));
        if (next.has(id)) {
          next.delete(id);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  const jumpToSearchMatch = useCallback(
    (index: number) => {
      if (searchMatches.length === 0) return;
      const normalized =
        ((index % searchMatches.length) + searchMatches.length) % searchMatches.length;
      setActiveMatchIndex(normalized);
      const match = searchMatches[normalized];
      expandAncestors(match.movePath);
      goToMove(match.movePath);
    },
    [expandAncestors, goToMove, searchMatches],
  );

  const toggleMainLineOnly = useCallback(() => {
    setMainLineOnly((prev) => !prev);
    setCollapsedNodes(new Set());
  }, []);

  const handleExpandAll = useCallback(() => {
    setCollapsedNodes(new Set());
  }, []);

  const handleCollapseAll = useCallback(() => {
    setMainLineOnly(false);
    setCollapsedNodes(collectCollapsibleNodeIds(rootData, 1));
  }, [rootData]);

  const handleExportSvg = useCallback(() => {
    if (!svgRef.current) return;
    const baseName =
      currentTab?.name?.replace(/[^a-z0-9-_]+/gi, "-").toLowerCase() || "repertoire-graph";
    exportGraphSvg(svgRef.current, palette.bg, `${baseName}.svg`);
  }, [currentTab?.name, palette.bg]);

  const applySelectionStyles = useCallback(
    (svgElement: SVGSVGElement, root: GraphPointNode, position: number[]) => {
      const svg = select(svgElement);
      const activeNode = findTargetNode(root, position);
      const ancestorIds = new Set(activeNode.ancestors().map((a) => a.data.nodeId));

      svg
        .selectAll<SVGPathElement, HierarchyPointLink<GraphLayoutNode>>("path.link")
        .attr("stroke", (l) =>
          l.target.data.isGhost
            ? palette.ghostStroke
            : ancestorIds.has(l.target.data.nodeId)
              ? palette.highlight
              : palette.link,
        )
        .attr("stroke-width", (l) =>
          !l.target.data.isGhost && ancestorIds.has(l.target.data.nodeId)
            ? DIMS.strokeWidth.activeLink
            : DIMS.strokeWidth.link,
        );

      svg
        .selectAll<SVGGElement, GraphPointNode>("g.node")
        .select<SVGRectElement>("rect.node-box")
        .attr("stroke", (d) => {
          if (d.data.isGhost) return palette.ghostStroke;
          if (ancestorIds.has(d.data.nodeId)) return palette.highlight;
          if (searchMatchIdSet.has(d.data.nodeId)) return palette.searchRing;
          if (showMastery) {
            const m = getNodeMastery(d.data, masteryMap);
            if (m && m.status !== "none") return MASTERY_COLORS[m.status].stroke;
          }
          return palette.nodeStroke;
        })
        .attr("stroke-width", (d) => {
          if (d.data.nodeId === activeNode.data.nodeId) return DIMS.strokeWidth.activeNode + 0.5;
          if (ancestorIds.has(d.data.nodeId) || searchMatchIdSet.has(d.data.nodeId)) {
            return DIMS.strokeWidth.activeNode;
          }
          return DIMS.strokeWidth.node;
        });
    },
    [findTargetNode, masteryMap, palette, searchMatchIdSet, showMastery],
  );

  // Effect 1: Attach D3 zoom once + ResizeObserver for container dimensions
  useEffect(() => {
    const svgEl = svgRef.current;
    const containerEl = containerRef.current;
    if (!svgEl || !containerEl) return;

    const svg = select(svgEl);
    let g = svg.select<SVGGElement>("g.main-group");
    if (g.empty()) {
      g = svg.append("g").attr("class", "main-group");
      g.append("g").attr("class", "layer-transpositions");
      g.append("g").attr("class", "layer-links");
      g.append("g").attr("class", "layer-nodes");
    }

    const zoomBehavior = zoom<SVGSVGElement, unknown>()
      .scaleExtent([DIMS.minScale, DIMS.maxScale])
      .filter((event) => {
        if (event.type === "dblclick") return false;
        return event.type === "wheel" || !(event.target as Element)?.closest?.("g[data-node]");
      })
      .on("zoom", (event) => {
        const nextTransform = event.transform as ZoomTransform;
        transformRef.current = nextTransform;
        svg.select<SVGGElement>("g.main-group").attr("transform", nextTransform.toString());
        setContextMenu(null);
        if (showMinimapRef.current) {
          setMinimapTransform(nextTransform);
        }
      });

    zoomRef.current = zoomBehavior;
    svg.call(zoomBehavior);

    const updateSize = () => {
      const rect = containerEl.getBoundingClientRect();
      setViewportSize({ width: rect.width, height: rect.height });
    };
    updateSize();

    const ro = new ResizeObserver(updateSize);
    ro.observe(containerEl);

    return () => {
      ro.disconnect();
      svg.on(".zoom", null);
    };
  }, []);

  // Sync minimap transform whenever minimap is toggled on
  useEffect(() => {
    if (showMinimap) {
      setMinimapTransform(transformRef.current);
    }
  }, [showMinimap]);

  // Close context menu on Escape or click outside
  useEffect(() => {
    if (!contextMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setContextMenu(null);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (!(e.target as Element)?.closest?.("[data-graph-context-menu]")) {
        setContextMenu(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [contextMenu]);

  // Effect 2: Render tree nodes, links, transpositions, annotations, evals, badges
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const svg = select(svgEl);
    const g = svg.select<SVGGElement>("g.main-group");
    if (g.empty()) return;

    const transLayer = g.select<SVGGElement>("g.layer-transpositions");
    const linkLayer = g.select<SVGGElement>("g.layer-links");
    const nodeLayer = g.select<SVGGElement>("g.layer-nodes");

    const rootLabel = t("features.board.tabs.graph.RootLabel", "Start");
    const nodes = laidOutRoot.descendants();
    const links = laidOutRoot.links();

    const transpositionLinks =
      showTranspositions && !mainLineOnly ? findTranspositionLinks(laidOutRoot) : [];

    transLayer
      .selectAll<SVGPathElement, (typeof transpositionLinks)[number]>("path.transposition-link")
      .data(transpositionLinks, (d) => `${d.source.data.nodeId}-${d.target.data.nodeId}`)
      .join("path")
      .attr("class", "transposition-link")
      .attr("fill", "none")
      .attr("stroke", palette.transposition)
      .attr("stroke-width", 1.75)
      .attr("stroke-dasharray", "5,5")
      .attr("opacity", 0.65)
      .attr("d", (d) => {
        const s = getNodeCoords(d.source, orientation);
        const tgt = getNodeCoords(d.target, orientation);
        const midX = (s.px + tgt.px) / 2;
        const midY = (s.py + tgt.py) / 2;
        const dx = tgt.px - s.px;
        const dy = tgt.py - s.py;
        const curvature = Math.hypot(dx, dy) * 0.18;
        return orientation === "horizontal"
          ? `M ${s.px},${s.py} Q ${midX},${midY - curvature} ${tgt.px},${tgt.py}`
          : `M ${s.px},${s.py} Q ${midX + curvature},${midY} ${tgt.px},${tgt.py}`;
      });

    const linkGen =
      orientation === "horizontal"
        ? linkHorizontal<HierarchyPointLink<GraphLayoutNode>, GraphPointNode>()
            .x((d) => d.y)
            .y((d) => d.x)
        : linkVertical<HierarchyPointLink<GraphLayoutNode>, GraphPointNode>()
            .x((d) => d.x)
            .y((d) => d.y);

    linkLayer
      .selectAll<SVGPathElement, HierarchyPointLink<GraphLayoutNode>>("path.link")
      .data(links, (d) => `${d.source.data.nodeId}->${d.target.data.nodeId}`)
      .join("path")
      .attr("class", "link")
      .attr("fill", "none")
      .attr("stroke", (d) => (d.target.data.isGhost ? palette.ghostStroke : palette.link))
      .attr("stroke-width", DIMS.strokeWidth.link)
      .attr("stroke-dasharray", (d) => (d.target.data.isGhost ? "4,4" : null))
      .attr("opacity", (d) => (d.target.data.isGhost ? 0.75 : 1))
      .attr("d", (d) => linkGen(d) ?? "");

    const nodeGroups = nodeLayer
      .selectAll<SVGGElement, GraphPointNode>("g.node")
      .data(nodes, (d) => d.data.nodeId);

    const nodeEnter = nodeGroups
      .enter()
      .append("g")
      .attr("class", "node")
      .attr("data-node", "true")
      .style("cursor", "pointer");

    nodeEnter
      .append("rect")
      .attr("class", "node-box")
      .attr("width", DIMS.nodeWidth)
      .attr("height", DIMS.nodeHeight)
      .attr("x", -DIMS.nodeWidth / 2)
      .attr("y", -DIMS.nodeHeight / 2)
      .attr("rx", DIMS.borderRadius);

    nodeEnter
      .append("text")
      .attr("class", "node-label")
      .attr("dy", "0.33em")
      .attr("text-anchor", "middle")
      .attr("font-size", "12px")
      .attr("font-weight", 600)
      .style("pointer-events", "none")
      .style("user-select", "none");

    const nodesMerged = nodeEnter.merge(nodeGroups);

    nodesMerged
      .attr("transform", (d) => {
        const { px, py } = getNodeCoords(d, orientation);
        return `translate(${px},${py})`;
      })
      .on("click", (event, d) => {
        event.stopPropagation();
        setContextMenu(null);
        if (d.data.isGhost && d.data.missingMove) {
          goToMove(d.data.missingMove.position);
          makeMove({ payload: d.data.missingMove.move });
          return;
        }
        goToMove(d.depth === 0 ? [] : d.data.movePath);
      })
      .on("dblclick", (event, d) => {
        event.stopPropagation();
        if (!mainLineOnly && !d.data.isGhost && d.data.totalChildrenCount > 0) {
          toggleNodeCollapse(d.data.nodeId);
        }
      })
      .on("contextmenu", (event: MouseEvent, d) => {
        if (d.depth === 0 || d.data.isGhost) return;
        event.preventDefault();
        event.stopPropagation();
        setHovered(null);
        const containerRect = containerRef.current?.getBoundingClientRect();
        if (!containerRect) return;
        const menuW = 200;
        const menuH = 220;
        const rawX = event.clientX - containerRect.left;
        const rawY = event.clientY - containerRect.top;
        setContextMenu({
          node: d.data,
          x: Math.max(8, Math.min(rawX, containerRect.width - menuW - 8)),
          y: Math.max(8, Math.min(rawY, containerRect.height - menuH - 8)),
        });
      })
      .on("mouseenter", (event: MouseEvent, d) => {
        const containerRect = containerRef.current?.getBoundingClientRect();
        if (!containerRect) return;
        const rawX = event.clientX - containerRect.left;
        const rawY = event.clientY - containerRect.top;
        setHovered({
          node: d.data,
          x: Math.max(8, Math.min(rawX + 14, containerRect.width - 230)),
          y: Math.max(48, Math.min(rawY + 14, containerRect.height - 130)),
        });
      })
      .on("mouseleave", () => {
        setHovered(null);
      });

    nodesMerged
      .select<SVGRectElement>("rect.node-box")
      .attr("fill", (d) => {
        if (d.data.isGhost) return palette.ghostFill;
        if (d.depth === 0) return palette.rootFill;
        if (showMastery) {
          const m = getNodeMastery(d.data, masteryMap);
          if (m && m.status !== "none") return MASTERY_COLORS[m.status].fill;
        }
        return d.data.halfMoves % 2 === 1 ? palette.whiteFill : palette.blackFill;
      })
      .attr("stroke-dasharray", (d) => (d.data.isGhost ? "4,3" : null));

    nodesMerged
      .select<SVGTextElement>("text.node-label")
      .text((d) => {
        const base = formatGraphMoveLabel(d.data.san, d.data.halfMoves, d.depth === 0, rootLabel);
        const ann = getPrimaryAnnotation(d.data.annotations);
        const displayAnn = ann && ann !== "Best" ? ann : "";
        const full = displayAnn ? `${base}${displayAnn}` : base;
        return full.length > 13 ? `${full.slice(0, 12)}…` : full;
      })
      .attr("fill", (d) => {
        if (d.data.isGhost) return palette.ghostText;
        if (d.depth === 0) return palette.rootText;
        if (showMastery) {
          const m = getNodeMastery(d.data, masteryMap);
          if (m && m.status !== "none") return "#ffffff";
        }
        return d.data.halfMoves % 2 === 1 ? palette.whiteText : palette.blackText;
      });

    // Clear and re-render auxiliary badges/indicators cleanly
    nodesMerged.selectAll(".graph-aux").remove();

    // Annotation color strip on left side of node
    nodesMerged
      .filter((d) => !d.data.isGhost && Boolean(getAnnotationAccentColor(d.data.annotations)))
      .append("rect")
      .attr("class", "graph-aux")
      .attr("x", -DIMS.nodeWidth / 2 + 2)
      .attr("y", -DIMS.nodeHeight / 2 + 4)
      .attr("width", 4)
      .attr("height", DIMS.nodeHeight - 8)
      .attr("rx", 2)
      .attr("fill", (d) => getAnnotationAccentColor(d.data.annotations)!)
      .style("pointer-events", "none");

    // Comment indicator dot (top-left)
    nodesMerged
      .filter((d) => !d.data.isGhost && d.data.comment.trim().length > 0)
      .append("circle")
      .attr("class", "graph-aux")
      .attr("cx", -DIMS.nodeWidth / 2 + 8)
      .attr("cy", -DIMS.nodeHeight / 2 + 1)
      .attr("r", 4.5)
      .attr("fill", palette.commentDot)
      .attr("stroke", palette.bg)
      .attr("stroke-width", 1.5)
      .style("pointer-events", "none");

    // Start marker indicator (bottom-left)
    if (startNodeId) {
      nodesMerged
        .filter((d) => d.data.nodeId === startNodeId)
        .append("circle")
        .attr("class", "graph-aux")
        .attr("cx", -DIMS.nodeWidth / 2 + 8)
        .attr("cy", DIMS.nodeHeight / 2 - 1)
        .attr("r", 4.5)
        .attr("fill", palette.startBadge)
        .attr("stroke", palette.bg)
        .attr("stroke-width", 1.5)
        .style("pointer-events", "none");
    }

    // Engine evaluation pill (bottom-center)
    if (showEval) {
      const evalNodes = nodesMerged.filter((d) => !d.data.isGhost && d.data.score !== null);

      evalNodes
        .append("rect")
        .attr("class", "graph-aux")
        .attr("x", -20)
        .attr("y", DIMS.nodeHeight / 2 - 6)
        .attr("width", 40)
        .attr("height", 13)
        .attr("rx", 6)
        .attr("fill", palette.evalBg)
        .attr("stroke", (d) => getEvalColor(d.data.score) ?? palette.nodeStroke)
        .attr("stroke-width", 1.2)
        .style("pointer-events", "none");

      evalNodes
        .append("text")
        .attr("class", "graph-aux")
        .attr("x", 0)
        .attr("y", DIMS.nodeHeight / 2 + 0.5)
        .attr("dy", "0.33em")
        .attr("text-anchor", "middle")
        .attr("font-size", "9px")
        .attr("font-weight", 700)
        .attr("fill", (d) => getEvalColor(d.data.score) ?? palette.whiteText)
        .style("pointer-events", "none")
        .text((d) => formatGraphEval(d.data.score) ?? "");
    }

    // Ghost Missing Move percentage pill (bottom-center)
    const ghostNodes = nodesMerged.filter((d) => d.data.isGhost && Boolean(d.data.missingMove));
    ghostNodes
      .append("rect")
      .attr("class", "graph-aux")
      .attr("x", -22)
      .attr("y", DIMS.nodeHeight / 2 - 6)
      .attr("width", 44)
      .attr("height", 13)
      .attr("rx", 6)
      .attr("fill", palette.bg)
      .attr("stroke", palette.ghostStroke)
      .attr("stroke-width", 1)
      .style("pointer-events", "none");

    ghostNodes
      .append("text")
      .attr("class", "graph-aux")
      .attr("x", 0)
      .attr("y", DIMS.nodeHeight / 2 + 0.5)
      .attr("dy", "0.33em")
      .attr("text-anchor", "middle")
      .attr("font-size", "9px")
      .attr("font-weight", 600)
      .attr("fill", palette.ghostText)
      .style("pointer-events", "none")
      .text((d) => `${((d.data.missingMove?.percentage ?? 0) * 100).toFixed(0)}%`);

    // Collapsed count badge (top-right, orange)
    const collapsedGroups = nodesMerged.filter((d) => d.data.isCollapsed);
    collapsedGroups
      .append("circle")
      .attr("class", "graph-aux")
      .attr("cx", DIMS.nodeWidth / 2 - 3)
      .attr("cy", -DIMS.nodeHeight / 2 + 3)
      .attr("r", 11)
      .attr("fill", palette.collapsedBadge)
      .attr("stroke", palette.bg)
      .attr("stroke-width", 1.5)
      .style("pointer-events", "none");

    collapsedGroups
      .append("text")
      .attr("class", "graph-aux")
      .attr("x", DIMS.nodeWidth / 2 - 3)
      .attr("y", -DIMS.nodeHeight / 2 + 3)
      .attr("dy", "0.35em")
      .attr("text-anchor", "middle")
      .attr("fill", "#fff")
      .attr("font-size", "9.5px")
      .attr("font-weight", 700)
      .style("pointer-events", "none")
      .text((d) =>
        d.data.hiddenDescendantsCount > 99 ? "99+" : `+${d.data.hiddenDescendantsCount}`,
      );

    // Variation count badge (top-right, green)
    const branchingGroups = nodesMerged.filter(
      (d) =>
        !mainLineOnly && !d.data.isGhost && !d.data.isCollapsed && d.data.totalChildrenCount > 1,
    );
    branchingGroups
      .append("circle")
      .attr("class", "graph-aux")
      .attr("cx", DIMS.nodeWidth / 2 - 3)
      .attr("cy", -DIMS.nodeHeight / 2 + 3)
      .attr("r", 7.5)
      .attr("fill", palette.variationBadge)
      .attr("stroke", palette.bg)
      .attr("stroke-width", 1.5)
      .style("pointer-events", "none");

    branchingGroups
      .append("text")
      .attr("class", "graph-aux")
      .attr("x", DIMS.nodeWidth / 2 - 3)
      .attr("y", -DIMS.nodeHeight / 2 + 3)
      .attr("dy", "0.35em")
      .attr("text-anchor", "middle")
      .attr("fill", "#fff")
      .attr("font-size", "9px")
      .attr("font-weight", 700)
      .style("pointer-events", "none")
      .text((d) => d.data.totalChildrenCount);

    nodeGroups.exit().remove();

    applySelectionStyles(svgEl, laidOutRoot, currentPositionRef.current);
  }, [
    laidOutRoot,
    orientation,
    showTranspositions,
    mainLineOnly,
    showEval,
    showMastery,
    masteryMap,
    palette,
    startNodeId,
    t,
    goToMove,
    makeMove,
    toggleNodeCollapse,
    applySelectionStyles,
  ]);

  // Effect 3: Lightweight active-path highlight & smooth auto-center on position/root/mode change
  const prevCenterKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || !hierarchyRef.current) return;

    applySelectionStyles(svgEl, hierarchyRef.current, currentPosition);

    const centerKey = `${getNodeId(currentPosition)}|${mainLineOnly}|${orientation}`;
    const shouldCenter =
      prevCenterKeyRef.current === null || prevCenterKeyRef.current !== centerKey;

    if (shouldCenter && zoomRef.current) {
      const { width, height } = svgEl.getBoundingClientRect();
      if (width > 0 && height > 0) {
        const currentScale =
          prevCenterKeyRef.current === null
            ? DIMS.defaultScale
            : Math.min(Math.max(transformRef.current.k || DIMS.defaultScale, 0.45), 1.4);
        const targetNode = findTargetNode(hierarchyRef.current, currentPosition);
        select(svgEl)
          .transition()
          .duration(prevCenterKeyRef.current === null ? 0 : DIMS.transitionDuration)
          .call(
            zoomRef.current.transform,
            createCenterTransform(targetNode, width, height, currentScale),
          );
        prevCenterKeyRef.current = centerKey;
      }
    }
  }, [
    currentPosition,
    rootData,
    mainLineOnly,
    orientation,
    viewportSize.width,
    viewportSize.height,
    applySelectionStyles,
    createCenterTransform,
    findTargetNode,
  ]);

  const hoveredMastery = hovered ? getNodeMastery(hovered.node, masteryMap) : null;
  const hoveredPrimaryAnn = hovered ? getPrimaryAnnotation(hovered.node.annotations) : null;

  // Minimap geometry
  const minimapW = 156;
  const minimapH = 98;
  const minimapPad = 8;
  const minimapGeom = useMemo(() => {
    const spanX = Math.max(1, graphBounds.maxX - graphBounds.minX);
    const spanY = Math.max(1, graphBounds.maxY - graphBounds.minY);
    const scale = Math.min(
      (minimapW - minimapPad * 2) / spanX,
      (minimapH - minimapPad * 2) / spanY,
    );
    const offsetX = (minimapW - spanX * scale) / 2 - graphBounds.minX * scale;
    const offsetY = (minimapH - spanY * scale) / 2 - graphBounds.minY * scale;
    return { scale, offsetX, offsetY };
  }, [graphBounds]);

  const handleMinimapClick = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      if (!svgRef.current || !zoomRef.current) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const clickY = e.clientY - rect.top;
      const graphX = (clickX - minimapGeom.offsetX) / minimapGeom.scale;
      const graphY = (clickY - minimapGeom.offsetY) / minimapGeom.scale;

      const { width, height } = svgRef.current.getBoundingClientRect();
      const k = transformRef.current.k || DIMS.defaultScale;
      const next = zoomIdentity.translate(width / 2 - graphX * k, height / 2 - graphY * k).scale(k);
      select(svgRef.current).transition().duration(250).call(zoomRef.current.transform, next);
    },
    [minimapGeom],
  );

  return (
    <Paper
      ref={containerRef}
      flex={1}
      h="100%"
      style={{
        overflow: "hidden",
        position: "relative",
        backgroundColor: palette.bg,
      }}
    >
      <svg ref={svgRef} width="100%" height="100%" style={{ display: "block" }} />

      {/* Top compact toolbar: search + view options */}
      <Group
        gap="xs"
        wrap="nowrap"
        style={{
          position: "absolute",
          top: 8,
          left: 8,
          right: 8,
          zIndex: 10,
          pointerEvents: "none",
        }}
      >
        <Paper
          withBorder
          shadow="xs"
          p={4}
          radius="sm"
          style={{ pointerEvents: "auto", flex: "1 1 180px", maxWidth: 280 }}
        >
          <Group gap={4} wrap="nowrap">
            <TextInput
              size="xs"
              variant="unstyled"
              placeholder={t(
                "features.board.tabs.graph.SearchPlaceholder",
                "Search moves, comments, annotations...",
              )}
              leftSection={<IconSearch size={13} />}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && searchMatches.length > 0) {
                  jumpToSearchMatch(e.shiftKey ? activeMatchIndex - 1 : activeMatchIndex + 1);
                } else if (e.key === "Escape") {
                  setSearchQuery("");
                }
              }}
              style={{ flex: 1 }}
              styles={{ input: { paddingLeft: 26, height: 24, minHeight: 24 } }}
            />
            {searchQuery.trim() && (
              <>
                <Text size="xs" c="dimmed" style={{ whiteSpace: "nowrap" }}>
                  {searchMatches.length > 0
                    ? `${activeMatchIndex + 1}/${searchMatches.length}`
                    : t("features.board.tabs.graph.NoMatches", "0")}
                </Text>
                {searchMatches.length > 0 && (
                  <>
                    <ActionIcon
                      size="xs"
                      variant="subtle"
                      onClick={() => jumpToSearchMatch(activeMatchIndex - 1)}
                    >
                      <IconChevronUp size={13} />
                    </ActionIcon>
                    <ActionIcon
                      size="xs"
                      variant="subtle"
                      onClick={() => jumpToSearchMatch(activeMatchIndex + 1)}
                    >
                      <IconChevronDown size={13} />
                    </ActionIcon>
                  </>
                )}
                <ActionIcon size="xs" variant="subtle" onClick={() => setSearchQuery("")}>
                  <IconX size={13} />
                </ActionIcon>
              </>
            )}
          </Group>
        </Paper>

        <Group gap={4} wrap="nowrap" ml="auto" style={{ pointerEvents: "auto" }}>
          <Tooltip
            label={t(
              "features.board.tabs.graph.ToggleOrientation",
              "Switch horizontal / vertical layout",
            )}
          >
            <ActionIcon
              variant="default"
              size="md"
              onClick={() =>
                setOrientation((prev) => (prev === "horizontal" ? "vertical" : "horizontal"))
              }
            >
              {orientation === "horizontal" ? (
                <IconArrowsHorizontal size={16} />
              ) : (
                <IconArrowsVertical size={16} />
              )}
            </ActionIcon>
          </Tooltip>

          <Tooltip label={t("features.board.tabs.graph.ExpandAll", "Expand all branches")}>
            <ActionIcon
              variant="default"
              size="md"
              onClick={handleExpandAll}
              disabled={collapsedNodes.size === 0}
            >
              <IconArrowsMaximize size={16} />
            </ActionIcon>
          </Tooltip>

          <Tooltip label={t("features.board.tabs.graph.CollapseAll", "Collapse variations")}>
            <ActionIcon variant="default" size="md" onClick={handleCollapseAll}>
              <IconArrowsMinimize size={16} />
            </ActionIcon>
          </Tooltip>

          <Menu position="bottom-end" shadow="md" closeOnItemClick={false}>
            <Menu.Target>
              <Tooltip label={t("features.board.tabs.graph.Options", "Graph display options")}>
                <ActionIcon variant="default" size="md">
                  <IconAdjustmentsHorizontal size={16} />
                </ActionIcon>
              </Tooltip>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item
                leftSection={<IconListTree size={15} />}
                rightSection={
                  mainLineOnly ? (
                    <Badge size="xs" variant="filled">
                      ON
                    </Badge>
                  ) : null
                }
                onClick={toggleMainLineOnly}
              >
                {t("features.board.tabs.graph.MainLineOnly")}
              </Menu.Item>
              <Menu.Item
                leftSection={<IconArrowsShuffle size={15} />}
                rightSection={
                  showTranspositions && !mainLineOnly ? (
                    <Badge size="xs" variant="filled" color="cyan">
                      ON
                    </Badge>
                  ) : null
                }
                disabled={mainLineOnly}
                onClick={() => setShowTranspositions((prev) => !prev)}
              >
                {t("features.board.tabs.graph.Transpositions")}
              </Menu.Item>
              <Menu.Item
                leftSection={<IconChartBar size={15} />}
                rightSection={
                  showEval ? (
                    <Badge size="xs" variant="filled" color="green">
                      ON
                    </Badge>
                  ) : null
                }
                onClick={() => setShowEval((prev) => !prev)}
              >
                {t("features.board.tabs.graph.ShowEval", "Show engine evaluations")}
              </Menu.Item>
              {hasMasteryData && (
                <Menu.Item
                  leftSection={<IconHeartRateMonitor size={15} />}
                  rightSection={
                    showMastery ? (
                      <Badge size="xs" variant="filled" color="teal">
                        ON
                      </Badge>
                    ) : null
                  }
                  onClick={() => setShowMastery((prev) => !prev)}
                >
                  {t("features.board.tabs.graph.ShowMastery", "Show practice mastery heatmap")}
                </Menu.Item>
              )}
              {hasMissingMoves && (
                <Menu.Item
                  leftSection={<IconGhost size={15} />}
                  rightSection={
                    showMissingMoves && !mainLineOnly ? (
                      <Badge size="xs" variant="filled" color="gray">
                        ON
                      </Badge>
                    ) : null
                  }
                  disabled={mainLineOnly}
                  onClick={() => setShowMissingMoves((prev) => !prev)}
                >
                  {t("features.board.tabs.graph.ShowMissingMoves", "Show missing repertoire moves")}
                </Menu.Item>
              )}
              <Menu.Divider />
              <Menu.Item
                leftSection={<IconMap size={15} />}
                rightSection={
                  showMinimap ? (
                    <Badge size="xs" variant="filled">
                      ON
                    </Badge>
                  ) : null
                }
                onClick={() => setShowMinimap((prev) => !prev)}
              >
                {t("features.board.tabs.graph.ToggleMinimap", "Show/hide minimap")}
              </Menu.Item>
              <Menu.Item leftSection={<IconDownload size={15} />} onClick={handleExportSvg}>
                {t("features.board.tabs.graph.ExportSvg", "Export graph as SVG")}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </Group>
      </Group>

      {/* Bottom-left: Mastery legend & optional Minimap */}
      <Stack
        gap={6}
        style={{
          position: "absolute",
          bottom: 12,
          left: 12,
          zIndex: 10,
          pointerEvents: "none",
        }}
      >
        {showMastery && hasMasteryData && (
          <Paper withBorder shadow="xs" px={8} py={4} radius="sm" style={{ pointerEvents: "auto" }}>
            <Group gap="xs">
              <Group gap={4}>
                <Box
                  w={8}
                  h={8}
                  style={{ borderRadius: 4, background: MASTERY_COLORS.practiced.fill }}
                />
                <Text size="xs">{t("features.board.practice.practiced", "Practiced")}</Text>
              </Group>
              <Group gap={4}>
                <Box w={8} h={8} style={{ borderRadius: 4, background: MASTERY_COLORS.due.fill }} />
                <Text size="xs">{t("features.board.practice.due", "Due")}</Text>
              </Group>
              <Group gap={4}>
                <Box
                  w={8}
                  h={8}
                  style={{ borderRadius: 4, background: MASTERY_COLORS.unseen.fill }}
                />
                <Text size="xs">{t("features.board.practice.unseen", "Unseen")}</Text>
              </Group>
            </Group>
          </Paper>
        )}

        {showMinimap && (
          <Paper
            withBorder
            shadow="sm"
            p={2}
            radius="sm"
            style={{ pointerEvents: "auto", overflow: "hidden" }}
          >
            <svg
              width={minimapW}
              height={minimapH}
              style={{ display: "block", cursor: "pointer" }}
              onClick={handleMinimapClick}
            >
              {laidOutRoot.links().map((l) => {
                const s = getNodeCoords(l.source, orientation);
                const tgt = getNodeCoords(l.target, orientation);
                return (
                  <line
                    key={`${l.source.data.nodeId}-${l.target.data.nodeId}`}
                    x1={s.px * minimapGeom.scale + minimapGeom.offsetX}
                    y1={s.py * minimapGeom.scale + minimapGeom.offsetY}
                    x2={tgt.px * minimapGeom.scale + minimapGeom.offsetX}
                    y2={tgt.py * minimapGeom.scale + minimapGeom.offsetY}
                    stroke={palette.link}
                    strokeWidth={0.8}
                    opacity={0.6}
                  />
                );
              })}
              {laidOutRoot.descendants().map((d) => {
                const { px, py } = getNodeCoords(d, orientation);
                const isActive = d.data.nodeId === getNodeId(currentPosition);
                return (
                  <circle
                    key={d.data.nodeId}
                    cx={px * minimapGeom.scale + minimapGeom.offsetX}
                    cy={py * minimapGeom.scale + minimapGeom.offsetY}
                    r={isActive ? 3 : 1.7}
                    fill={isActive ? palette.highlight : palette.nodeStroke}
                  />
                );
              })}
              {viewportSize.width > 0 && viewportSize.height > 0 && (
                <rect
                  x={
                    (-minimapTransform.x / minimapTransform.k) * minimapGeom.scale +
                    minimapGeom.offsetX
                  }
                  y={
                    (-minimapTransform.y / minimapTransform.k) * minimapGeom.scale +
                    minimapGeom.offsetY
                  }
                  width={(viewportSize.width / minimapTransform.k) * minimapGeom.scale}
                  height={(viewportSize.height / minimapTransform.k) * minimapGeom.scale}
                  fill="rgba(59, 130, 246, 0.14)"
                  stroke={palette.highlight}
                  strokeWidth={1.2}
                />
              )}
            </svg>
          </Paper>
        )}
      </Stack>

      {/* Bottom-right: Zoom, Fit & Center controls */}
      <ActionIcon.Group
        style={{
          position: "absolute",
          bottom: 12,
          right: 12,
          zIndex: 10,
        }}
      >
        <Tooltip label={t("features.board.tabs.graph.ZoomOut", "Zoom out")} position="top">
          <ActionIcon variant="default" size="md" onClick={() => zoomBy(0.8)}>
            <IconMinus size={16} />
          </ActionIcon>
        </Tooltip>
        <Tooltip label={t("features.board.tabs.graph.ZoomIn", "Zoom in")} position="top">
          <ActionIcon variant="default" size="md" onClick={() => zoomBy(1.25)}>
            <IconPlus size={16} />
          </ActionIcon>
        </Tooltip>
        <Tooltip
          label={t("features.board.tabs.graph.FitToScreen", "Fit graph to screen")}
          position="top"
        >
          <ActionIcon variant="default" size="md" onClick={fitToScreen}>
            <IconScan size={16} />
          </ActionIcon>
        </Tooltip>
        <Tooltip label={t("features.board.tabs.graph.CenterGraph")} position="top">
          <ActionIcon variant="filled" size="md" onClick={centerOnCurrentMove}>
            <IconFocus size={16} />
          </ActionIcon>
        </Tooltip>
      </ActionIcon.Group>

      {/* Floating Hover Tooltip */}
      {hovered && !contextMenu && (
        <Paper
          withBorder
          shadow="md"
          p="xs"
          radius="sm"
          maw={220}
          style={{
            position: "absolute",
            left: hovered.x,
            top: hovered.y,
            zIndex: 20,
            pointerEvents: "none",
          }}
        >
          <Stack gap={4}>
            <Group justify="space-between" gap="xs" wrap="nowrap">
              <Text size="xs" fw={700}>
                {formatGraphMoveLabel(
                  hovered.node.san,
                  hovered.node.halfMoves,
                  hovered.node.movePath.length === 0 && !hovered.node.isGhost,
                  t("features.board.tabs.graph.RootLabel", "Start"),
                )}
              </Text>
              {hoveredPrimaryAnn && (
                <Badge size="xs" variant="light" color={ANNOTATION_INFO[hoveredPrimaryAnn]?.color}>
                  {hoveredPrimaryAnn}
                </Badge>
              )}
              {hovered.node.score && (
                <Badge size="xs" variant="outline">
                  {formatGraphEval(hovered.node.score)}
                  {hovered.node.depth ? ` d${hovered.node.depth}` : ""}
                </Badge>
              )}
            </Group>

            {hovered.node.isGhost && hovered.node.missingMove && (
              <>
                <Text size="xs" c="dimmed">
                  {hovered.node.missingMove.games.toLocaleString()}{" "}
                  {t("features.board.tabs.graph.Games", "games")} (
                  {(hovered.node.missingMove.percentage * 100).toFixed(1)}%)
                </Text>
                <Text size="xs" c="blue">
                  {t(
                    "features.board.tabs.graph.MissingMoveHint",
                    "Click to add this move to the repertoire",
                  )}
                </Text>
              </>
            )}

            {hoveredMastery && hoveredMastery.status !== "none" && (
              <Text size="xs" c="dimmed">
                {t(`features.board.practice.${hoveredMastery.status}`, hoveredMastery.status)} ·{" "}
                {hoveredMastery.reps} reps
              </Text>
            )}

            {hovered.node.comment.trim() && (
              <Text size="xs" c="dimmed" lineClamp={3}>
                {hovered.node.comment.trim()}
              </Text>
            )}
          </Stack>
        </Paper>
      )}

      {/* Floating Right-Click Context Menu */}
      {contextMenu && (
        <Paper
          data-graph-context-menu="true"
          withBorder
          shadow="md"
          p={4}
          radius="sm"
          w={205}
          style={{
            position: "absolute",
            left: contextMenu.x,
            top: contextMenu.y,
            zIndex: 30,
          }}
        >
          <Stack gap={2}>
            <Text size="xs" fw={700} c="dimmed" px={8} py={4}>
              {formatGraphMoveLabel(contextMenu.node.san, contextMenu.node.halfMoves, false)}
            </Text>
            <Divider />
            <ContextMenuItem
              icon={<IconFlag size={14} />}
              label={t("features.menu.markAsStart")}
              onClick={() => {
                setStart(contextMenu.node.movePath);
                setContextMenu(null);
              }}
            />
            <ContextMenuItem
              icon={<IconChevronsUp size={14} />}
              label={t("features.menu.promoteToMainLine")}
              onClick={() => {
                promoteToMainline(contextMenu.node.movePath);
                setContextMenu(null);
              }}
            />
            <ContextMenuItem
              icon={<IconChevronUp size={14} />}
              label={t("features.menu.promoteVariation")}
              onClick={() => {
                promoteVariation(contextMenu.node.movePath);
                setContextMenu(null);
              }}
            />
            <ContextMenuItem
              icon={<IconCopy size={14} />}
              label={t("features.menu.copyVariationPGN")}
              onClick={() => {
                copyVariationPgn(contextMenu.node.movePath);
                setContextMenu(null);
              }}
            />
            {!mainLineOnly && contextMenu.node.totalChildrenCount > 0 && (
              <ContextMenuItem
                icon={
                  contextMenu.node.isCollapsed ? (
                    <IconArrowsMaximize size={14} />
                  ) : (
                    <IconArrowsMinimize size={14} />
                  )
                }
                label={
                  contextMenu.node.isCollapsed
                    ? t("features.board.tabs.graph.ExpandBranch", "Expand branch")
                    : t("features.board.tabs.graph.CollapseBranch", "Collapse branch")
                }
                onClick={() => {
                  toggleNodeCollapse(contextMenu.node.nodeId);
                  setContextMenu(null);
                }}
              />
            )}
            <Divider />
            <ContextMenuItem
              icon={<IconX size={14} />}
              label={t("features.menu.deleteMove")}
              color="red"
              onClick={() => {
                deleteMove(contextMenu.node.movePath);
                setContextMenu(null);
              }}
            />
          </Stack>
        </Paper>
      )}
    </Paper>
  );
}

function ContextMenuItem({
  icon,
  label,
  color,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  color?: string;
  onClick: () => void;
}) {
  return (
    <Box
      component="button"
      type="button"
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        width: "100%",
        padding: "6px 8px",
        border: "none",
        borderRadius: 4,
        background: "transparent",
        color: color === "red" ? "var(--mantine-color-red-6)" : "inherit",
        cursor: "pointer",
        textAlign: "left",
        fontSize: "var(--mantine-font-size-xs)",
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.background = "var(--mantine-color-default-hover)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.background = "transparent";
      }}
    >
      {icon}
      <span>{label}</span>
    </Box>
  );
}

export default GraphPanel;
