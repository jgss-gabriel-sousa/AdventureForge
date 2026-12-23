const SVG_NS = "http://www.w3.org/2000/svg";

export const GRAPH_NODE_WIDTH = 204;
export const GRAPH_NODE_HEIGHT = 68;
const COL_GAP = 86;
const ROW_GAP = 28;
const CANVAS_PAD = 48;

function getScreenEndingInfo(screen) {
    if (!screen || !screen.ending) {
        return { isEnding: false, endingType: null };
    }
    if (typeof screen.ending === "object" && !Array.isArray(screen.ending)) {
        return {
            isEnding: true,
            endingType: typeof screen.ending.type === "string" ? screen.ending.type : "neutral",
        };
    }
    return { isEnding: true, endingType: "neutral" };
}

function getOrderedScreenIds(project, screensMap) {
    const ordered = [];
    const seen = new Set();

    const storyFiles = Array.isArray(project?.story_files) ? project.story_files : [];
    for (const id of storyFiles) {
        if (typeof id === "string" && screensMap?.[id] && !seen.has(id)) {
            seen.add(id);
            ordered.push(id);
        }
    }

    for (const id of Object.keys(screensMap || {})) {
        if (!seen.has(id) && screensMap[id]) {
            seen.add(id);
            ordered.push(id);
        }
    }

    return ordered;
}

export function analyzeStoryGraph(project, screensMap) {
    const screens = screensMap || {};
    const orderedIds = getOrderedScreenIds(project, screens);
    const startId = typeof project?.start_screen_id === "string" ? project.start_screen_id : null;

    const nodeMap = new Map();
    const nodes = [];
    const edges = [];
    const outgoingValid = new Map();
    const incomingValid = new Map();

    for (const id of orderedIds) {
        const screen = screens[id];
        const { isEnding, endingType } = getScreenEndingInfo(screen);
        const options = Array.isArray(screen?.options) ? screen.options : [];
        const node = {
            id,
            title: typeof screen?.title === "string" && screen.title.trim() ? screen.title : id,
            isStart: id === startId,
            isEnding,
            endingType,
            isOrphan: false,
            isDeadEnd: false,
            hasBrokenTarget: false,
            trapped: false,
            isBrokenGhost: false,
            reachable: false,
            depth: -1,
            inDegree: 0,
            outDegree: 0,
            optionCount: options.length,
        };
        nodeMap.set(id, node);
        nodes.push(node);
        outgoingValid.set(id, []);
        incomingValid.set(id, []);
    }

    const brokenGhosts = new Map();

    for (const id of orderedIds) {
        const screen = screens[id];
        const options = Array.isArray(screen?.options) ? screen.options : [];
        const fromNode = nodeMap.get(id);

        options.forEach((opt, index) => {
            if (!opt || typeof opt !== "object") return;
            const rawTarget = opt.next_screen_id ?? opt.destiny;
            const targetId = typeof rawTarget === "string" ? rawTarget.trim() : "";
            const hasConditions = Array.isArray(opt.conditions) && opt.conditions.length > 0;
            const isBroken = !targetId || !nodeMap.has(targetId);

            let edgeTargetId = targetId;
            if (isBroken) {
                fromNode.hasBrokenTarget = true;
                const ghostKey = targetId ? `broken:${targetId}` : `broken:__missing_${id}_${index}`;
                edgeTargetId = ghostKey;
                if (!brokenGhosts.has(ghostKey)) {
                    const ghostNode = {
                        id: ghostKey,
                        rawTargetId: targetId || "(sem destino)",
                        title: targetId ? `Destino ausente: ${targetId}` : "Opção sem destino",
                        isStart: false,
                        isEnding: false,
                        endingType: null,
                        isOrphan: false,
                        isDeadEnd: false,
                        hasBrokenTarget: false,
                        trapped: false,
                        isBrokenGhost: true,
                        reachable: false,
                        depth: -1,
                        inDegree: 0,
                        outDegree: 0,
                        optionCount: 0,
                    };
                    brokenGhosts.set(ghostKey, ghostNode);
                    nodeMap.set(ghostKey, ghostNode);
                    nodes.push(ghostNode);
                }
                brokenGhosts.get(ghostKey).inDegree += 1;
            } else {
                outgoingValid.get(id).push(targetId);
                incomingValid.get(targetId).push(id);
                nodeMap.get(targetId).inDegree += 1;
            }

            fromNode.outDegree += 1;

            edges.push({
                id: `${id}->${edgeTargetId}#${index}`,
                from: id,
                to: edgeTargetId,
                rawTarget: targetId,
                optionIndex: index,
                label: typeof opt.text === "string" ? opt.text : `Opção ${index + 1}`,
                conditional: hasConditions,
                broken: isBroken,
                selfLoop: !isBroken && edgeTargetId === id,
            });
        });
    }

    // Forward BFS from start_screen_id
    if (startId && nodeMap.has(startId) && !nodeMap.get(startId).isBrokenGhost) {
        const queue = [startId];
        const startNode = nodeMap.get(startId);
        startNode.reachable = true;
        startNode.depth = 0;

        while (queue.length > 0) {
            const currentId = queue.shift();
            const currentDepth = nodeMap.get(currentId).depth;
            for (const nextId of outgoingValid.get(currentId) || []) {
                const nextNode = nodeMap.get(nextId);
                if (nextNode && !nextNode.reachable) {
                    nextNode.reachable = true;
                    nextNode.depth = currentDepth + 1;
                    queue.push(nextId);
                }
            }
        }
    }

    // Mark orphans and dead ends
    const realNodes = nodes.filter(n => !n.isBrokenGhost);
    const endingNodes = realNodes.filter(n => n.isEnding);

    // Reverse BFS from all endings to detect trapped cycles
    const canReachEnding = new Set();
    if (endingNodes.length > 0) {
        const revQueue = [];
        for (const endNode of endingNodes) {
            canReachEnding.add(endNode.id);
            revQueue.push(endNode.id);
        }
        while (revQueue.length > 0) {
            const curr = revQueue.shift();
            for (const prevId of incomingValid.get(curr) || []) {
                if (!canReachEnding.has(prevId)) {
                    canReachEnding.add(prevId);
                    revQueue.push(prevId);
                }
            }
        }
    }

    let orphanCount = 0;
    let deadEndCount = 0;
    let trappedCount = 0;
    let reachableCount = 0;

    for (const node of realNodes) {
        if (node.reachable) {
            reachableCount += 1;
        } else {
            node.isOrphan = true;
            orphanCount += 1;
        }

        const validOuts = outgoingValid.get(node.id) || [];
        if (!node.isEnding && validOuts.length === 0) {
            node.isDeadEnd = true;
            deadEndCount += 1;
        }

        if (
            endingNodes.length > 0 &&
            node.reachable &&
            !node.isEnding &&
            !node.isDeadEnd &&
            !canReachEnding.has(node.id)
        ) {
            node.trapped = true;
            trappedCount += 1;
        }
    }

    const brokenEdgeCount = edges.filter(e => e.broken).length;

    return {
        nodes,
        nodeMap,
        edges,
        summary: {
            totalNodes: realNodes.length,
            reachableCount,
            endingCount: endingNodes.length,
            orphanCount,
            deadEndCount,
            trappedCount,
            brokenEdgeCount,
            edgeCount: edges.length,
        },
    };
}

export function computeGraphLayout(analysis, customPositions = null) {
    const positions = new Map();
    const { nodes, edges } = analysis;

    const realReachable = nodes.filter(n => !n.isBrokenGhost && !n.isOrphan);
    const orphanNodes = nodes.filter(n => !n.isBrokenGhost && n.isOrphan);
    const ghostNodes = nodes.filter(n => n.isBrokenGhost);

    // Group reachable nodes by BFS depth
    const columns = new Map();
    let maxDepth = 0;
    for (const node of realReachable) {
        const d = node.depth >= 0 ? node.depth : 0;
        if (d > maxDepth) maxDepth = d;
        if (!columns.has(d)) columns.set(d, []);
        columns.get(d).push(node);
    }

    // Build adjacency for barycenter crossing minimization
    const parentsOf = new Map();
    for (const edge of edges) {
        if (edge.broken || edge.from === edge.to) continue;
        if (!parentsOf.has(edge.to)) parentsOf.set(edge.to, []);
        parentsOf.get(edge.to).push(edge.from);
    }

    const rowIndex = new Map();
    for (let d = 0; d <= maxDepth; d++) {
        const col = columns.get(d) || [];
        col.forEach((n, idx) => rowIndex.set(n.id, idx));
    }

    // 2 passes of barycenter sorting
    for (let pass = 0; pass < 2; pass++) {
        for (let d = 1; d <= maxDepth; d++) {
            const col = columns.get(d);
            if (!col || col.length <= 1) continue;
            col.sort((a, b) => {
                const pa = (parentsOf.get(a.id) || []).filter(pid => rowIndex.has(pid));
                const pb = (parentsOf.get(b.id) || []).filter(pid => rowIndex.has(pid));
                const avgA = pa.length > 0 ? pa.reduce((s, pid) => s + rowIndex.get(pid), 0) / pa.length : 9999;
                const avgB = pb.length > 0 ? pb.reduce((s, pid) => s + rowIndex.get(pid), 0) / pb.length : 9999;
                return avgA - avgB;
            });
            col.forEach((n, idx) => rowIndex.set(n.id, idx));
        }
    }

    let maxReachableBottom = CANVAS_PAD + GRAPH_NODE_HEIGHT;
    let maxColX = CANVAS_PAD;

    for (let d = 0; d <= maxDepth; d++) {
        const col = columns.get(d) || [];
        const x = CANVAS_PAD + d * (GRAPH_NODE_WIDTH + COL_GAP);
        if (x > maxColX) maxColX = x;
        col.forEach((node, idx) => {
            const y = CANVAS_PAD + idx * (GRAPH_NODE_HEIGHT + ROW_GAP);
            positions.set(node.id, { x, y });
            maxReachableBottom = Math.max(maxReachableBottom, y + GRAPH_NODE_HEIGHT);
        });
    }

    // Place broken ghost nodes in a rightmost column
    if (ghostNodes.length > 0) {
        const ghostX = (realReachable.length > 0 ? maxColX + GRAPH_NODE_WIDTH + COL_GAP : CANVAS_PAD);
        ghostNodes.forEach((node, idx) => {
            const y = CANVAS_PAD + idx * (GRAPH_NODE_HEIGHT + ROW_GAP);
            positions.set(node.id, { x: ghostX, y });
            maxReachableBottom = Math.max(maxReachableBottom, y + GRAPH_NODE_HEIGHT);
        });
        maxColX = Math.max(maxColX, ghostX);
    }

    // Place orphan nodes in a dedicated bottom row band
    let orphanBandY = null;
    if (orphanNodes.length > 0) {
        orphanBandY = (realReachable.length > 0 || ghostNodes.length > 0)
            ? maxReachableBottom + 64
            : CANVAS_PAD;
        const perRow = Math.max(3, maxDepth + 1);
        orphanNodes.forEach((node, idx) => {
            const colIdx = idx % perRow;
            const rowIdx = Math.floor(idx / perRow);
            const x = CANVAS_PAD + colIdx * (GRAPH_NODE_WIDTH + COL_GAP);
            const y = orphanBandY + 28 + rowIdx * (GRAPH_NODE_HEIGHT + ROW_GAP);
            positions.set(node.id, { x, y });
        });
    }

    // Apply custom node overrides if provided
    if (customPositions && typeof customPositions === "object") {
        for (const [id, coords] of Object.entries(customPositions)) {
            if (
                positions.has(id) &&
                coords &&
                typeof coords.x === "number" &&
                typeof coords.y === "number"
            ) {
                positions.set(id, { x: coords.x, y: coords.y });
            }
        }
    }

    let width = 640;
    let height = 380;
    for (const pos of positions.values()) {
        width = Math.max(width, pos.x + GRAPH_NODE_WIDTH + CANVAS_PAD);
        height = Math.max(height, pos.y + GRAPH_NODE_HEIGHT + CANVAS_PAD);
    }

    return {
        positions,
        width,
        height,
        orphanBandY,
    };
}

function getNodeStatusTags(node) {
    const tags = [];
    if (node.isBrokenGhost) {
        tags.push({ text: "Destino quebrado", tone: "danger" });
        return tags;
    }
    if (node.isStart) tags.push({ text: "Início", tone: "accent" });
    if (node.isEnding) tags.push({ text: `Final (${node.endingType || "neutral"})`, tone: "success" });
    if (node.isOrphan) tags.push({ text: "Órfã", tone: "warning" });
    if (node.isDeadEnd) tags.push({ text: "Sem saída", tone: "danger" });
    if (node.hasBrokenTarget) tags.push({ text: "Link quebrado", tone: "danger" });
    if (node.trapped) tags.push({ text: "Ciclo sem final", tone: "warning" });
    return tags;
}

function createSvgElement(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [key, val] of Object.entries(attrs)) {
        el.setAttribute(key, String(val));
    }
    return el;
}

function truncateLabel(text, maxLen = 24) {
    const str = String(text || "");
    if (str.length <= maxLen) return str;
    return `${str.slice(0, maxLen - 1).trimEnd()}…`;
}

function buildEdgePath(fromPos, toPos, edge, pairOffsetIndex) {
    const x1 = fromPos.x + GRAPH_NODE_WIDTH;
    const y1 = fromPos.y + GRAPH_NODE_HEIGHT / 2;
    const x2 = toPos.x;
    const y2 = toPos.y + GRAPH_NODE_HEIGHT / 2;

    if (edge.selfLoop) {
        const sx = fromPos.x + GRAPH_NODE_WIDTH * 0.72;
        const sy = fromPos.y;
        const ex = fromPos.x + GRAPH_NODE_WIDTH * 0.28;
        return `M ${sx} ${sy} C ${sx + 28} ${sy - 56}, ${ex - 28} ${sy - 56}, ${ex} ${sy}`;
    }

    const offsetShift = pairOffsetIndex * 18;
    const isBackward = x2 < fromPos.x + GRAPH_NODE_WIDTH * 0.35;

    if (isBackward) {
        const startX = fromPos.x + GRAPH_NODE_WIDTH * 0.5;
        const startY = fromPos.y + GRAPH_NODE_HEIGHT;
        const endX = toPos.x + GRAPH_NODE_WIDTH * 0.5;
        const endY = toPos.y + GRAPH_NODE_HEIGHT;
        const arcDrop = Math.max(54, Math.abs(startX - endX) * 0.22) + offsetShift;
        const maxBottom = Math.max(startY, endY) + arcDrop;
        return `M ${startX} ${startY} C ${startX} ${maxBottom}, ${endX} ${maxBottom}, ${endX} ${endY}`;
    }

    const dx = Math.max(46, Math.abs(x2 - x1) * 0.45);
    const cy1 = y1 + offsetShift * 0.5;
    const cy2 = y2 + offsetShift * 0.5;
    return `M ${x1} ${y1} C ${x1 + dx} ${cy1}, ${x2 - dx} ${cy2}, ${x2} ${y2}`;
}

export function renderStoryGraph(container, options = {}) {
    if (!container) {
        return { destroy() {}, fitToView() {}, setSelected() {}, getAnalysis: () => null };
    }

    const {
        project = {},
        screens = {},
        currentScreenId = null,
        selectedScreenId = null,
        mode = "player",
        onSelectNode = null,
        onActionNode = null,
        onSecondaryActionNode = null,
        onCreateScene = null,
        customPositions = null,
        allowDrag = false,
    } = options;

    const analysis = analyzeStoryGraph(project, screens);
    const layout = computeGraphLayout(analysis, customPositions);

    let activeSelectedId =
        selectedScreenId && analysis.nodeMap.has(selectedScreenId)
            ? selectedScreenId
            : currentScreenId && analysis.nodeMap.has(currentScreenId)
              ? currentScreenId
              : analysis.nodes[0]?.id ?? null;

    let filterMode = "all"; // "all" | "alerts"
    let zoom = 1;
    let panX = 0;
    let panY = 0;
    let destroyed = false;

    const root = document.createElement("div");
    root.className = "graph-shell";

    // Top toolbar
    const toolbar = document.createElement("div");
    toolbar.className = "graph-toolbar";

    const summaryGroup = document.createElement("div");
    summaryGroup.className = "graph-summary";

    const s = analysis.summary;
    const summaryItems = [
        { text: `${s.totalNodes} cenas`, tone: "neutral" },
        { text: `${s.endingCount} finais`, tone: "success" },
    ];
    if (s.orphanCount > 0) summaryItems.push({ text: `${s.orphanCount} órfã(s)`, tone: "warning" });
    if (s.deadEndCount > 0) summaryItems.push({ text: `${s.deadEndCount} sem saída`, tone: "danger" });
    if (s.trappedCount > 0) summaryItems.push({ text: `${s.trappedCount} ciclo(s)`, tone: "warning" });
    if (s.brokenEdgeCount > 0) summaryItems.push({ text: `${s.brokenEdgeCount} link(s) quebrado(s)`, tone: "danger" });

    summaryItems.forEach(item => {
        const badge = document.createElement("span");
        badge.className = `graph-pill graph-pill-${item.tone}`;
        badge.textContent = item.text;
        summaryGroup.appendChild(badge);
    });

    const controlsGroup = document.createElement("div");
    controlsGroup.className = "graph-controls";

    const filterAllBtn = document.createElement("button");
    filterAllBtn.type = "button";
    filterAllBtn.className = "modal-btn";
    filterAllBtn.textContent = "Todas";
    filterAllBtn.setAttribute("aria-pressed", "true");

    const filterAlertsBtn = document.createElement("button");
    filterAlertsBtn.type = "button";
    filterAlertsBtn.className = "modal-btn";
    filterAlertsBtn.textContent = "Somente alertas";
    filterAlertsBtn.setAttribute("aria-pressed", "false");

    const zoomOutBtn = document.createElement("button");
    zoomOutBtn.type = "button";
    zoomOutBtn.className = "modal-btn";
    zoomOutBtn.title = "Diminuir zoom";
    zoomOutBtn.textContent = "−";

    const zoomResetBtn = document.createElement("button");
    zoomResetBtn.type = "button";
    zoomResetBtn.className = "modal-btn";
    zoomResetBtn.title = "Zoom 100%";
    zoomResetBtn.textContent = "100%";

    const zoomInBtn = document.createElement("button");
    zoomInBtn.type = "button";
    zoomInBtn.className = "modal-btn";
    zoomInBtn.title = "Aumentar zoom";
    zoomInBtn.textContent = "+";

    const fitBtn = document.createElement("button");
    fitBtn.type = "button";
    fitBtn.className = "modal-btn";
    fitBtn.textContent = "Ajustar";

    controlsGroup.append(
        filterAllBtn,
        filterAlertsBtn,
        zoomOutBtn,
        zoomResetBtn,
        zoomInBtn,
        fitBtn
    );

    if (typeof onCreateScene === "function") {
        const createBtn = document.createElement("button");
        createBtn.type = "button";
        createBtn.className = "modal-btn modal-btn-primary";
        createBtn.textContent = "+ Nova Cena";
        createBtn.addEventListener("click", () => onCreateScene());
        controlsGroup.appendChild(createBtn);
    }

    toolbar.append(summaryGroup, controlsGroup);

    // Legend
    const legend = document.createElement("div");
    legend.className = "graph-legend";
    [
        { cls: "start", label: "Início" },
        { cls: "ending", label: "Final" },
        { cls: "current", label: "Cena Atual" },
        { cls: "warning", label: "Órfã / Ciclo" },
        { cls: "danger", label: "Sem saída / Quebrado" },
        { cls: "conditional", label: "Seta tracejada = Condicional" },
    ].forEach(item => {
        const span = document.createElement("span");
        span.className = "graph-legend-item";
        const dot = document.createElement("span");
        dot.className = `graph-legend-swatch graph-swatch-${item.cls}`;
        span.append(dot, document.createTextNode(item.label));
        legend.appendChild(span);
    });

    // Viewport & SVG
    const viewport = document.createElement("div");
    viewport.className = "graph-viewport";

    const svg = createSvgElement("svg", {
        class: "graph-svg",
        width: "100%",
        height: "100%",
        role: "img",
        "aria-label": "Grafo de cenas da história",
    });

    const defs = createSvgElement("defs");
    const addMarker = (id, colorClass) => {
        const marker = createSvgElement("marker", {
            id,
            viewBox: "0 0 10 10",
            refX: "8.5",
            refY: "5",
            markerWidth: "6",
            markerHeight: "6",
            orient: "auto-start-reverse",
        });
        const path = createSvgElement("path", {
            d: "M 0 1.5 L 9 5 L 0 8.5 z",
            class: `graph-marker-${colorClass}`,
        });
        marker.appendChild(path);
        defs.appendChild(marker);
    };

    const markerPrefix = `af-g-${Math.random().toString(36).slice(2, 8)}`;
    addMarker(`${markerPrefix}-normal`, "normal");
    addMarker(`${markerPrefix}-cond`, "cond");
    addMarker(`${markerPrefix}-broken`, "broken");
    addMarker(`${markerPrefix}-active`, "active");
    svg.appendChild(defs);

    const worldGroup = createSvgElement("g", { class: "graph-world" });
    svg.appendChild(worldGroup);
    viewport.appendChild(svg);

    // Inspector strip
    const inspector = document.createElement("div");
    inspector.className = "graph-inspector-strip";

    root.append(toolbar, legend, viewport, inspector);
    container.replaceChildren(root);

    function applyTransform() {
        worldGroup.setAttribute("transform", `translate(${panX}, ${panY}) scale(${zoom})`);
        zoomResetBtn.textContent = `${Math.round(zoom * 100)}%`;
    }

    function fitToView() {
        const rect = viewport.getBoundingClientRect();
        const vw = Math.max(320, rect.width || 720);
        const vh = Math.max(240, rect.height || 420);
        const scaleX = vw / layout.width;
        const scaleY = vh / layout.height;
        zoom = Math.max(0.32, Math.min(1.15, Math.min(scaleX, scaleY) * 0.94));
        panX = Math.max(12, (vw - layout.width * zoom) / 2);
        panY = Math.max(12, (vh - layout.height * zoom) / 2);
        applyTransform();
    }

    function isNodeAlert(node) {
        return node.isOrphan || node.isDeadEnd || node.hasBrokenTarget || node.trapped || node.isBrokenGhost;
    }

    const nodeElements = new Map();
    const edgeElements = [];

    function renderWorld() {
        worldGroup.replaceChildren();
        nodeElements.clear();
        edgeElements.length = 0;

        if (layout.orphanBandY !== null) {
            const divider = createSvgElement("line", {
                x1: 24,
                y1: layout.orphanBandY - 12,
                x2: layout.width - 24,
                y2: layout.orphanBandY - 12,
                class: "graph-orphan-divider",
            });
            const bandLabel = createSvgElement("text", {
                x: 28,
                y: layout.orphanBandY + 8,
                class: "graph-orphan-label",
            });
            bandLabel.textContent = "Cenas órfãs / inacessíveis a partir do início";
            worldGroup.append(divider, bandLabel);
        }

        const edgesLayer = createSvgElement("g", { class: "graph-edges-layer" });
        const nodesLayer = createSvgElement("g", { class: "graph-nodes-layer" });

        // Count parallel edges between same pair for subtle offset
        const pairCounts = new Map();
        for (const edge of analysis.edges) {
            const fromPos = layout.positions.get(edge.from);
            const toPos = layout.positions.get(edge.to);
            if (!fromPos || !toPos) continue;

            const pairKey = `${edge.from}=>${edge.to}`;
            const pairIdx = pairCounts.get(pairKey) ?? 0;
            pairCounts.set(pairKey, pairIdx + 1);

            const pathStr = buildEdgePath(fromPos, toPos, edge, pairIdx);
            const isBack = toPos.x < fromPos.x + GRAPH_NODE_WIDTH * 0.35;

            const classes = ["graph-edge"];
            if (edge.conditional) classes.push("graph-edge-conditional");
            if (edge.broken) classes.push("graph-edge-broken");
            if (isBack || edge.selfLoop) classes.push("graph-edge-back");

            const markerUrl = edge.broken
                ? `url(#${markerPrefix}-broken)`
                : edge.conditional
                  ? `url(#${markerPrefix}-cond)`
                  : `url(#${markerPrefix}-normal)`;

            const pathEl = createSvgElement("path", {
                d: pathStr,
                class: classes.join(" "),
                "marker-end": markerUrl,
            });
            const titleEl = createSvgElement("title");
            titleEl.textContent = `${edge.from} → ${edge.rawTarget || "(vazio)"}: ${edge.label}`;
            pathEl.appendChild(titleEl);

            edgesLayer.appendChild(pathEl);
            edgeElements.push({ edge, pathEl, defaultMarker: markerUrl });
        }

        for (const node of analysis.nodes) {
            const pos = layout.positions.get(node.id);
            if (!pos) continue;

            const classes = ["graph-node"];
            if (node.isStart) classes.push("is-start");
            if (node.isEnding) classes.push("is-ending");
            if (node.isOrphan) classes.push("is-orphan");
            if (node.isDeadEnd) classes.push("is-dead-end");
            if (node.hasBrokenTarget || node.isBrokenGhost) classes.push("is-broken");
            if (node.trapped) classes.push("is-trapped");
            if (currentScreenId && node.id === currentScreenId) classes.push("is-current");

            const group = createSvgElement("g", {
                class: classes.join(" "),
                transform: `translate(${pos.x}, ${pos.y})`,
                tabindex: "0",
                role: "button",
                "aria-label": `${node.title} (${node.id})`,
                "data-node-id": node.id,
            });

            const rect = createSvgElement("rect", {
                width: GRAPH_NODE_WIDTH,
                height: GRAPH_NODE_HEIGHT,
                rx: "10",
                ry: "10",
                class: "graph-node-box",
            });

            const titleText = createSvgElement("text", {
                x: "12",
                y: "24",
                class: "graph-node-title",
            });
            titleText.textContent = truncateLabel(node.title, 23);

            const idText = createSvgElement("text", {
                x: "12",
                y: "42",
                class: "graph-node-id",
            });
            idText.textContent = truncateLabel(node.isBrokenGhost ? node.rawTargetId : node.id, 24);

            const metaText = createSvgElement("text", {
                x: "12",
                y: "58",
                class: "graph-node-meta",
            });
            const tags = getNodeStatusTags(node);
            metaText.textContent = tags.length > 0
                ? tags.map(t => t.text).slice(0, 2).join(" • ")
                : `${node.outDegree} saída(s)`;

            group.append(rect, titleText, idText, metaText);
            nodesLayer.appendChild(group);
            nodeElements.set(node.id, group);
        }

        worldGroup.append(edgesLayer, nodesLayer);
    }

    function updateHighlightAndInspector() {
        const selectedNode = activeSelectedId ? analysis.nodeMap.get(activeSelectedId) : null;
        const connectedNodes = new Set();
        if (selectedNode) connectedNodes.add(selectedNode.id);

        for (const { edge, pathEl, defaultMarker } of edgeElements) {
            const isConnected = selectedNode && (edge.from === selectedNode.id || edge.to === selectedNode.id);
            if (isConnected) {
                connectedNodes.add(edge.from);
                connectedNodes.add(edge.to);
            }

            const matchesFilter =
                filterMode === "all" ||
                edge.broken ||
                isNodeAlert(analysis.nodeMap.get(edge.from)) ||
                isNodeAlert(analysis.nodeMap.get(edge.to));

            pathEl.classList.toggle("is-highlighted", Boolean(isConnected));
            pathEl.classList.toggle("is-dimmed", !matchesFilter || (Boolean(selectedNode) && !isConnected));
            pathEl.setAttribute(
                "marker-end",
                isConnected && !edge.broken ? `url(#${markerPrefix}-active)` : defaultMarker
            );
        }

        for (const [id, group] of nodeElements.entries()) {
            const node = analysis.nodeMap.get(id);
            const isSelected = Boolean(selectedNode && id === selectedNode.id);
            const matchesFilter = filterMode === "all" || isNodeAlert(node);
            const isDimmed = !matchesFilter || (Boolean(selectedNode) && !connectedNodes.has(id));

            group.classList.toggle("is-selected", isSelected);
            group.classList.toggle("is-dimmed", isDimmed && !isSelected);
        }

        renderInspector(selectedNode);
    }

    function renderInspector(node) {
        inspector.replaceChildren();
        if (!node) {
            const empty = document.createElement("span");
            empty.className = "graph-inspector-empty";
            empty.textContent = "Selecione uma cena no grafo para inspecionar conexões e ações.";
            inspector.appendChild(empty);
            return;
        }

        const info = document.createElement("div");
        info.className = "graph-inspector-info";

        const header = document.createElement("div");
        header.className = "graph-inspector-header";

        const title = document.createElement("strong");
        title.textContent = node.title;

        const idChip = document.createElement("code");
        idChip.textContent = node.isBrokenGhost ? node.rawTargetId : node.id;

        header.append(title, idChip);

        getNodeStatusTags(node).forEach(tag => {
            const pill = document.createElement("span");
            pill.className = `graph-pill graph-pill-${tag.tone}`;
            pill.textContent = tag.text;
            header.appendChild(pill);
        });

        info.appendChild(header);

        const edgesOut = analysis.edges.filter(e => e.from === node.id);
        const edgesIn = analysis.edges.filter(e => e.to === node.id);

        const linksLine = document.createElement("div");
        linksLine.className = "graph-inspector-links";
        if (node.isBrokenGhost) {
            linksLine.textContent = `Referenciada por ${edgesIn.length} opção(ões) sem cena correspondente.`;
        } else if (edgesOut.length === 0) {
            linksLine.textContent = `Entradas: ${edgesIn.length} • Nenhuma saída definida.`;
        } else {
            const targets = edgesOut
                .map(e => `${e.rawTarget || "?"}${e.broken ? " [quebrado]" : e.conditional ? " [cond.]" : ""}`)
                .join(", ");
            linksLine.textContent = `Entradas: ${edgesIn.length} • Saídas: ${targets}`;
        }
        info.appendChild(linksLine);

        const actions = document.createElement("div");
        actions.className = "graph-inspector-actions";

        if (!node.isBrokenGhost && typeof onActionNode === "function") {
            const primaryBtn = document.createElement("button");
            primaryBtn.type = "button";
            primaryBtn.className = "modal-btn modal-btn-primary";
            primaryBtn.textContent = mode === "studio" ? "Editar cena" : "Saltar para cena";
            primaryBtn.addEventListener("click", () => onActionNode(node.id));
            actions.appendChild(primaryBtn);
        }

        if (!node.isBrokenGhost && typeof onSecondaryActionNode === "function") {
            const secondaryBtn = document.createElement("button");
            secondaryBtn.type = "button";
            secondaryBtn.className = "modal-btn";
            secondaryBtn.textContent = "Testar desta cena";
            secondaryBtn.addEventListener("click", () => onSecondaryActionNode(node.id));
            actions.appendChild(secondaryBtn);
        }

        inspector.append(info, actions);
    }

    function selectNode(nodeId) {
        if (!analysis.nodeMap.has(nodeId)) return;
        activeSelectedId = nodeId;
        updateHighlightAndInspector();
        onSelectNode?.(nodeId);
    }

    // Event handlers
    filterAllBtn.addEventListener("click", () => {
        filterMode = "all";
        filterAllBtn.setAttribute("aria-pressed", "true");
        filterAlertsBtn.setAttribute("aria-pressed", "false");
        updateHighlightAndInspector();
    });

    filterAlertsBtn.addEventListener("click", () => {
        filterMode = "alerts";
        filterAllBtn.setAttribute("aria-pressed", "false");
        filterAlertsBtn.setAttribute("aria-pressed", "true");
        updateHighlightAndInspector();
    });

    zoomOutBtn.addEventListener("click", () => {
        zoom = Math.max(0.25, zoom * 0.85);
        applyTransform();
    });

    zoomInBtn.addEventListener("click", () => {
        zoom = Math.min(2.2, zoom * 1.18);
        applyTransform();
    });

    zoomResetBtn.addEventListener("click", () => {
        zoom = 1;
        applyTransform();
    });

    fitBtn.addEventListener("click", () => {
        fitToView();
    });

    // Pan & Drag interaction
    let dragMode = null; // { type: "pan" | "node", nodeId?, startX, startY, origX, origY }

    svg.addEventListener("pointerdown", event => {
        const nodeGroup = event.target instanceof Element ? event.target.closest("[data-node-id]") : null;
        if (nodeGroup) {
            const nodeId = nodeGroup.getAttribute("data-node-id");
            selectNode(nodeId);

            if (allowDrag && nodeId && layout.positions.has(nodeId)) {
                const pos = layout.positions.get(nodeId);
                dragMode = {
                    type: "node",
                    nodeId,
                    startX: event.clientX,
                    startY: event.clientY,
                    origX: pos.x,
                    origY: pos.y,
                };
                svg.setPointerCapture?.(event.pointerId);
            }
            return;
        }

        dragMode = {
            type: "pan",
            startX: event.clientX,
            startY: event.clientY,
            origX: panX,
            origY: panY,
        };
        svg.setPointerCapture?.(event.pointerId);
        viewport.classList.add("is-panning");
    });

    svg.addEventListener("pointermove", event => {
        if (!dragMode) return;
        const dx = event.clientX - dragMode.startX;
        const dy = event.clientY - dragMode.startY;

        if (dragMode.type === "pan") {
            panX = dragMode.origX + dx;
            panY = dragMode.origY + dy;
            applyTransform();
        } else if (dragMode.type === "node") {
            const nextX = Math.round(dragMode.origX + dx / zoom);
            const nextY = Math.round(dragMode.origY + dy / zoom);
            layout.positions.set(dragMode.nodeId, { x: nextX, y: nextY });
            if (customPositions && typeof customPositions === "object") {
                customPositions[dragMode.nodeId] = { x: nextX, y: nextY };
            }
            const group = nodeElements.get(dragMode.nodeId);
            if (group) {
                group.setAttribute("transform", `translate(${nextX}, ${nextY})`);
            }
        }
    });

    const endPointer = () => {
        if (!dragMode) return;
        const wasNodeDrag = dragMode.type === "node";
        dragMode = null;
        viewport.classList.remove("is-panning");
        if (wasNodeDrag) {
            renderWorld();
            updateHighlightAndInspector();
        }
    };

    svg.addEventListener("pointerup", endPointer);
    svg.addEventListener("pointercancel", endPointer);

    svg.addEventListener("dblclick", event => {
        const nodeGroup = event.target instanceof Element ? event.target.closest("[data-node-id]") : null;
        if (!nodeGroup) return;
        const nodeId = nodeGroup.getAttribute("data-node-id");
        const node = analysis.nodeMap.get(nodeId);
        if (node && !node.isBrokenGhost) {
            onActionNode?.(nodeId);
        }
    });

    svg.addEventListener("keydown", event => {
        const nodeGroup = event.target instanceof Element ? event.target.closest("[data-node-id]") : null;
        if (!nodeGroup) return;
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            const nodeId = nodeGroup.getAttribute("data-node-id");
            selectNode(nodeId);
        }
    });

    viewport.addEventListener(
        "wheel",
        event => {
            event.preventDefault();
            const rect = viewport.getBoundingClientRect();
            const mouseX = event.clientX - rect.left;
            const mouseY = event.clientY - rect.top;
            const factor = event.deltaY < 0 ? 1.1 : 0.9;
            const nextZoom = Math.max(0.25, Math.min(2.2, zoom * factor));
            const ratio = nextZoom / zoom;
            panX = mouseX - (mouseX - panX) * ratio;
            panY = mouseY - (mouseY - panY) * ratio;
            zoom = nextZoom;
            applyTransform();
        },
        { passive: false }
    );

    renderWorld();
    updateHighlightAndInspector();
    requestAnimationFrame(() => {
        if (!destroyed) fitToView();
    });

    return {
        destroy() {
            destroyed = true;
            container.replaceChildren();
        },
        fitToView,
        setSelected(id) {
            selectNode(id);
        },
        getAnalysis() {
            return analysis;
        },
    };
}
