import { game } from "./main.js";
import { evaluateConditions, interpolateText, resetState } from "./state.js";
import { validateStory } from "./validator.js";

let debugRoot = null;
let listenersAttached = false;
let activeTab = "scene"; // "scene" | "state" | "validation"
let sceneFilter = "";
let selectedJumpScreen = "";
let applyEffectsOnJump = false;

let handlers = {
    onJumpToScreen: null,
    onStateMutated: null,
    onOpenGraph: null,
    onToggleChrome: null,
};

export function setDebugHandlers(nextHandlers = {}) {
    handlers = { ...handlers, ...nextHandlers };
}

export function isDebugEnabled() {
    return Boolean(game.debugEnabled);
}

export function isDebugOpen() {
    return Boolean(game.debugEnabled && game.debugOpen);
}

export function ensureDebugMount() {
    if (!debugRoot) {
        debugRoot = document.createElement("div");
        debugRoot.id = "debug-root";
        debugRoot.className = "debug-root";
    }
    if (!listenersAttached) {
        attachDebugListeners(debugRoot);
        listenersAttached = true;
    }
    return debugRoot;
}

export function initDebugMode(project = game.project) {
    const params =
        typeof window !== "undefined"
            ? new URLSearchParams(window.location.search)
            : new URLSearchParams();
    const debugParam = (params.get("debug") || "").toLowerCase();
    const isPreview = params.get("preview") === "studio";

    const urlForcesDebug = debugParam === "1" || debugParam === "true";
    const enabled = urlForcesDebug || isPreview || project?.debug === true;

    game.debugEnabled = enabled;
    if (urlForcesDebug) {
        game.debugOpen = true;
    } else if (!enabled) {
        game.debugOpen = false;
    }

    syncDebugPanel();
}

export function enableDebugMode(openNow = true) {
    game.debugEnabled = true;
    game.debugOpen = Boolean(openNow);
    handlers.onToggleChrome?.();
    syncDebugPanel();
}

export function toggleDebugPanel(forceOpen = null) {
    if (!game.debugEnabled) {
        game.debugEnabled = true;
        game.debugOpen = forceOpen !== null ? Boolean(forceOpen) : true;
    } else {
        game.debugOpen = forceOpen !== null ? Boolean(forceOpen) : !game.debugOpen;
    }
    handlers.onToggleChrome?.();
    syncDebugPanel();
    return game.debugOpen;
}

export function syncDebugPanel() {
    const root = ensureDebugMount();
    const open = isDebugOpen();

    if (typeof document !== "undefined" && document.body) {
        document.body.classList.toggle("has-debug-open", open);
    }

    if (!open) {
        root.hidden = true;
        root.replaceChildren();
        return;
    }

    root.hidden = false;

    // Avoid destroying an active text/number input inside the debug panel while typing.
    const active = typeof document !== "undefined" ? document.activeElement : null;
    if (
        active instanceof HTMLInputElement &&
        active.closest("#debug-panel") &&
        active.type !== "checkbox" &&
        active.type !== "button"
    ) {
        return;
    }

    renderDebugPanelContent(root);
}

function getOrderedSceneIds() {
    const seen = new Set();
    const list = [];
    for (const id of game.project?.story_files || []) {
        if (game.screens?.[id] && !seen.has(id)) {
            seen.add(id);
            list.push(id);
        }
    }
    for (const id of Object.keys(game.screens || {})) {
        if (!seen.has(id)) {
            seen.add(id);
            list.push(id);
        }
    }
    return list;
}

function renderDebugPanelContent(root) {
    const panel = document.createElement("aside");
    panel.id = "debug-panel";
    panel.className = "debug-panel";
    panel.setAttribute("role", "complementary");
    panel.setAttribute("aria-label", "Inspetor de Debug");

    // Header
    const header = document.createElement("div");
    header.className = "debug-header";

    const titleWrap = document.createElement("div");
    titleWrap.className = "debug-title-wrap";

    const title = document.createElement("strong");
    title.textContent = "Inspetor Debug";

    const viewTag = document.createElement("span");
    viewTag.className = "debug-badge";
    viewTag.textContent = game.view === "playing" ? game.actualScreen || "—" : game.view;

    titleWrap.append(title, viewTag);

    const headerActions = document.createElement("div");
    headerActions.className = "debug-header-actions";

    const graphBtn = document.createElement("button");
    graphBtn.type = "button";
    graphBtn.className = "debug-mini-btn";
    graphBtn.dataset.debugAction = "open-graph";
    graphBtn.textContent = "Grafo";

    const studioLink = document.createElement("a");
    studioLink.className = "debug-mini-btn";
    studioLink.href = "./studio.html";
    studioLink.target = "_blank";
    studioLink.rel = "noopener";
    studioLink.textContent = "Studio";

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "debug-mini-btn";
    closeBtn.dataset.debugAction = "close-debug";
    closeBtn.setAttribute("aria-label", "Fechar painel de debug");
    closeBtn.textContent = "×";

    headerActions.append(graphBtn, studioLink, closeBtn);
    header.append(titleWrap, headerActions);

    // Tabs
    const tabs = document.createElement("div");
    tabs.className = "debug-tabs";
    tabs.setAttribute("role", "tablist");

    [
        { id: "scene", label: "Cena" },
        { id: "state", label: "Estado" },
        { id: "validation", label: "Validação" },
    ].forEach(tab => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "debug-tab-btn";
        btn.setAttribute("role", "tab");
        btn.setAttribute("aria-selected", String(activeTab === tab.id));
        btn.dataset.debugAction = "switch-tab";
        btn.dataset.tab = tab.id;
        btn.textContent = tab.label;
        tabs.appendChild(btn);
    });

    const body = document.createElement("div");
    body.className = "debug-body";

    if (activeTab === "scene") {
        renderSceneTab(body);
    } else if (activeTab === "state") {
        renderStateTab(body);
    } else {
        renderValidationTab(body);
    }

    panel.append(header, tabs, body);
    root.replaceChildren(panel);
}

function renderSceneTab(container) {
    const currentScreen = game.screens?.[game.actualScreen] || null;

    // Overview card
    const infoCard = document.createElement("section");
    infoCard.className = "debug-section";

    const infoTitle = document.createElement("h3");
    infoTitle.textContent = "Contexto Atual";
    infoCard.appendChild(infoTitle);

    const dl = document.createElement("dl");
    dl.className = "debug-kv-list";

    const rows = [
        ["Modo", game.view === "playing" ? "Gameplay" : game.view === "title" ? "Tela de Título" : game.view],
        ["actualScreen", game.actualScreen || "—"],
        ["Título", currentScreen ? interpolateText(currentScreen.title || "") : "—"],
        ["BGM", currentScreen?.audio?.bgm ?? game.project?.audio?.bgm ?? "Nenhuma"],
        ["Ending", currentScreen?.ending ? currentScreen.ending.type || "sim" : "Não"],
        ["Passos", String(Array.isArray(game.history) ? game.history.length : 0)],
    ];

    rows.forEach(([k, v]) => {
        const dt = document.createElement("dt");
        dt.textContent = k;
        const dd = document.createElement("dd");
        dd.textContent = v;
        dl.append(dt, dd);
    });

    infoCard.appendChild(dl);
    container.appendChild(infoCard);

    // Jump to screen
    const jumpCard = document.createElement("section");
    jumpCard.className = "debug-section";

    const jumpTitle = document.createElement("h3");
    jumpTitle.textContent = "Saltar para Cena";
    jumpCard.appendChild(jumpTitle);

    const filterInput = document.createElement("input");
    filterInput.type = "search";
    filterInput.className = "debug-input";
    filterInput.placeholder = "Filtrar cenas por ID ou título...";
    filterInput.value = sceneFilter;
    filterInput.dataset.debugInput = "scene-filter";
    jumpCard.appendChild(filterInput);

    const allIds = getOrderedSceneIds();
    const query = sceneFilter.trim().toLowerCase();
    const filteredIds = query
        ? allIds.filter(id => {
              const title = (game.screens[id]?.title || "").toLowerCase();
              return id.toLowerCase().includes(query) || title.includes(query);
          })
        : allIds;

    if (!selectedJumpScreen || !filteredIds.includes(selectedJumpScreen)) {
        selectedJumpScreen = filteredIds.includes(game.actualScreen)
            ? game.actualScreen
            : filteredIds[0] || "";
    }

    const select = document.createElement("select");
    select.className = "debug-select";
    select.dataset.debugInput = "jump-select";

    if (filteredIds.length === 0) {
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent = "Nenhuma cena encontrada";
        select.appendChild(opt);
    } else {
        filteredIds.forEach(id => {
            const scr = game.screens[id];
            const tags = [];
            if (id === game.project?.start_screen_id) tags.push("Início");
            if (scr?.ending) tags.push("Final");
            if (id === game.actualScreen && game.view === "playing") tags.push("Atual");
            const suffix = tags.length > 0 ? ` [${tags.join(", ")}]` : "";

            const opt = document.createElement("option");
            opt.value = id;
            opt.textContent = `${id} — ${scr?.title || id}${suffix}`;
            opt.selected = id === selectedJumpScreen;
            select.appendChild(opt);
        });
    }

    const checkRow = document.createElement("label");
    checkRow.className = "debug-checkbox";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = applyEffectsOnJump;
    checkbox.dataset.debugInput = "apply-effects-jump";
    checkRow.append(checkbox, document.createTextNode("Aplicar effects da cena ao saltar"));

    const jumpBtn = document.createElement("button");
    jumpBtn.type = "button";
    jumpBtn.className = "debug-primary-btn";
    jumpBtn.dataset.debugAction = "jump-selected";
    jumpBtn.disabled = !selectedJumpScreen;
    jumpBtn.textContent = "Saltar para cena";

    jumpCard.append(select, checkRow, jumpBtn);
    container.appendChild(jumpCard);

    // Current scene options & condition evaluation
    const optsCard = document.createElement("section");
    optsCard.className = "debug-section";

    const optsTitle = document.createElement("h3");
    optsTitle.textContent = "Opções da Cena Atual";
    optsCard.appendChild(optsTitle);

    const options = Array.isArray(currentScreen?.options) ? currentScreen.options : [];
    if (!currentScreen || options.length === 0) {
        const empty = document.createElement("p");
        empty.className = "debug-muted";
        empty.textContent = currentScreen
            ? "Esta cena não possui opções."
            : "Nenhuma cena carregada.";
        optsCard.appendChild(empty);
    } else {
        const list = document.createElement("ul");
        list.className = "debug-options-list";

        options.forEach((opt, idx) => {
            const li = document.createElement("li");
            li.className = "debug-option-item";

            const targetId = opt.next_screen_id ?? opt.destiny ?? "";
            const met = evaluateConditions(opt.conditions);
            const mode = opt.condition_mode ?? "hide";
            const statusText = met ? "Visível" : mode === "disable" ? "Desabilitada" : "Oculta";
            const statusTone = met ? "ok" : mode === "disable" ? "warn" : "muted";

            const top = document.createElement("div");
            top.className = "debug-option-top";

            const label = document.createElement("span");
            label.className = "debug-option-label";
            label.textContent = `${idx + 1}. ${interpolateText(opt.text || "(sem texto)")}`;

            const statusBadge = document.createElement("span");
            statusBadge.className = `debug-pill debug-pill-${statusTone}`;
            statusBadge.textContent = statusText;

            top.append(label, statusBadge);

            const bottom = document.createElement("div");
            bottom.className = "debug-option-bottom";

            const targetSpan = document.createElement("code");
            targetSpan.textContent = `→ ${targetId || "?"}`;

            const goBtn = document.createElement("button");
            goBtn.type = "button";
            goBtn.className = "debug-mini-btn";
            goBtn.dataset.debugAction = "jump-direct";
            goBtn.dataset.target = targetId;
            goBtn.disabled = !targetId || !game.screens?.[targetId];
            goBtn.textContent = "Ir";

            bottom.append(targetSpan, goBtn);
            li.append(top, bottom);
            list.appendChild(li);
        });

        optsCard.appendChild(list);
    }

    container.appendChild(optsCard);
}

function renderStateTab(container) {
    // Variables
    const varsCard = document.createElement("section");
    varsCard.className = "debug-section";

    const varsHeader = document.createElement("div");
    varsHeader.className = "debug-section-header";

    const varsTitle = document.createElement("h3");
    varsTitle.textContent = "Variáveis (game.state)";

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "debug-mini-btn debug-mini-danger";
    resetBtn.dataset.debugAction = "reset-state";
    resetBtn.textContent = "Resetar";

    varsHeader.append(varsTitle, resetBtn);
    varsCard.appendChild(varsHeader);

    const entries = Object.entries(game.state || {});
    if (entries.length === 0) {
        const empty = document.createElement("p");
        empty.className = "debug-muted";
        empty.textContent = "Nenhuma variável definida no estado.";
        varsCard.appendChild(empty);
    } else {
        const list = document.createElement("div");
        list.className = "debug-vars-list";

        entries.forEach(([key, val]) => {
            const row = document.createElement("div");
            row.className = "debug-var-row";

            const keyLabel = document.createElement("span");
            keyLabel.className = "debug-var-name";
            keyLabel.title = key;
            keyLabel.textContent = key;

            const controlWrap = document.createElement("div");
            controlWrap.className = "debug-var-control";

            if (typeof val === "boolean") {
                const toggle = document.createElement("button");
                toggle.type = "button";
                toggle.className = "debug-mini-btn";
                toggle.dataset.debugAction = "toggle-var";
                toggle.dataset.varName = key;
                toggle.textContent = val ? "true" : "false";
                toggle.setAttribute("aria-pressed", String(val));
                controlWrap.appendChild(toggle);
            } else if (typeof val === "number") {
                const minus = document.createElement("button");
                minus.type = "button";
                minus.className = "debug-mini-btn";
                minus.dataset.debugAction = "step-var";
                minus.dataset.varName = key;
                minus.dataset.delta = "-1";
                minus.textContent = "−";

                const numInput = document.createElement("input");
                numInput.type = "number";
                numInput.className = "debug-input debug-input-num";
                numInput.value = String(val);
                numInput.dataset.debugVar = key;
                numInput.dataset.varType = "number";

                const plus = document.createElement("button");
                plus.type = "button";
                plus.className = "debug-mini-btn";
                plus.dataset.debugAction = "step-var";
                plus.dataset.varName = key;
                plus.dataset.delta = "1";
                plus.textContent = "+";

                controlWrap.append(minus, numInput, plus);
            } else {
                const strInput = document.createElement("input");
                strInput.type = "text";
                strInput.className = "debug-input";
                strInput.value = val === undefined || val === null ? "" : String(val);
                strInput.dataset.debugVar = key;
                strInput.dataset.varType = "string";
                controlWrap.appendChild(strInput);
            }

            const delBtn = document.createElement("button");
            delBtn.type = "button";
            delBtn.className = "debug-mini-btn debug-mini-danger";
            delBtn.dataset.debugAction = "delete-var";
            delBtn.dataset.varName = key;
            delBtn.title = `Remover ${key}`;
            delBtn.textContent = "×";
            controlWrap.appendChild(delBtn);

            row.append(keyLabel, controlWrap);
            list.appendChild(row);
        });

        varsCard.appendChild(list);
    }

    // Add variable form
    const addVarForm = document.createElement("div");
    addVarForm.className = "debug-inline-form";

    const nameIn = document.createElement("input");
    nameIn.type = "text";
    nameIn.id = "debug-new-var-name";
    nameIn.className = "debug-input";
    nameIn.placeholder = "Nova variável";

    const typeSel = document.createElement("select");
    typeSel.id = "debug-new-var-type";
    typeSel.className = "debug-select";
    ["string", "number", "boolean"].forEach(t => {
        const opt = document.createElement("option");
        opt.value = t;
        opt.textContent = t;
        typeSel.appendChild(opt);
    });

    const valIn = document.createElement("input");
    valIn.type = "text";
    valIn.id = "debug-new-var-value";
    valIn.className = "debug-input";
    valIn.placeholder = "Valor";

    const addVarBtn = document.createElement("button");
    addVarBtn.type = "button";
    addVarBtn.className = "debug-mini-btn";
    addVarBtn.dataset.debugAction = "add-var";
    addVarBtn.textContent = "Adicionar";

    addVarForm.append(nameIn, typeSel, valIn, addVarBtn);
    varsCard.appendChild(addVarForm);
    container.appendChild(varsCard);

    // Inventory
    const invCard = document.createElement("section");
    invCard.className = "debug-section";

    const invTitle = document.createElement("h3");
    invTitle.textContent = `Inventário (${game.inventory?.length || 0})`;
    invCard.appendChild(invTitle);

    if (!Array.isArray(game.inventory) || game.inventory.length === 0) {
        const empty = document.createElement("p");
        empty.className = "debug-muted";
        empty.textContent = "Inventário vazio.";
        invCard.appendChild(empty);
    } else {
        const chips = document.createElement("div");
        chips.className = "debug-chips";
        game.inventory.forEach((item, index) => {
            const chip = document.createElement("span");
            chip.className = "debug-chip";
            chip.textContent = item;

            const rem = document.createElement("button");
            rem.type = "button";
            rem.className = "debug-chip-remove";
            rem.dataset.debugAction = "remove-item";
            rem.dataset.itemIndex = String(index);
            rem.setAttribute("aria-label", `Remover ${item}`);
            rem.textContent = "×";

            chip.appendChild(rem);
            chips.appendChild(chip);
        });
        invCard.appendChild(chips);
    }

    const addItemRow = document.createElement("div");
    addItemRow.className = "debug-inline-form";

    const itemInput = document.createElement("input");
    itemInput.type = "text";
    itemInput.id = "debug-new-item-name";
    itemInput.className = "debug-input";
    itemInput.placeholder = "Nome do item...";

    const addItemBtn = document.createElement("button");
    addItemBtn.type = "button";
    addItemBtn.className = "debug-mini-btn";
    addItemBtn.dataset.debugAction = "add-item";
    addItemBtn.textContent = "+ Item";

    addItemRow.append(itemInput, addItemBtn);
    invCard.appendChild(addItemRow);
    container.appendChild(invCard);
}

function renderValidationTab(container) {
    const entries = Object.entries(game.screens || {}).map(([id, screen]) => ({
        file: id,
        screen,
    }));
    const report = validateStory(game.project, entries);

    const summaryCard = document.createElement("section");
    summaryCard.className = "debug-section";

    const title = document.createElement("h3");
    title.textContent = "Integridade da História";
    summaryCard.appendChild(title);

    const status = document.createElement("p");
    status.className = report.valid ? "debug-status-ok" : "debug-status-err";
    status.textContent = `${report.errors.length} erro(s) • ${report.warnings.length} aviso(s)`;
    summaryCard.appendChild(status);

    container.appendChild(summaryCard);

    if (report.errors.length > 0) {
        container.appendChild(renderMessageList("Erros", report.errors, "err"));
    }
    if (report.warnings.length > 0) {
        container.appendChild(renderMessageList("Avisos", report.warnings, "warn"));
    }
    if (report.errors.length === 0 && report.warnings.length === 0) {
        const okMsg = document.createElement("p");
        okMsg.className = "debug-muted";
        okMsg.textContent = "Nenhum problema estrutural detectado.";
        container.appendChild(okMsg);
    }
}

function renderMessageList(heading, messages, tone) {
    const section = document.createElement("section");
    section.className = "debug-section";

    const h3 = document.createElement("h3");
    h3.textContent = heading;
    section.appendChild(h3);

    const ul = document.createElement("ul");
    ul.className = "debug-msg-list";

    messages.forEach(msg => {
        const li = document.createElement("li");
        li.className = `debug-msg-item debug-msg-${tone}`;

        const text = document.createElement("span");
        text.textContent = msg;
        li.appendChild(text);

        const match = msg.match(/"([^"]+)"/);
        const candidateId = match?.[1];
        if (candidateId && game.screens?.[candidateId]) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "debug-mini-btn";
            btn.dataset.debugAction = "jump-direct";
            btn.dataset.target = candidateId;
            btn.textContent = "Ir";
            li.appendChild(btn);
        }

        ul.appendChild(li);
    });

    section.appendChild(ul);
    return section;
}

function attachDebugListeners(root) {
    root.addEventListener("click", event => {
        const target = event.target;
        if (!(target instanceof Element)) return;

        const actionEl = target.closest("[data-debug-action]");
        if (!actionEl) return;

        const action = actionEl.dataset.debugAction;
        switch (action) {
            case "close-debug":
                toggleDebugPanel(false);
                return;
            case "open-graph":
                handlers.onOpenGraph?.();
                return;
            case "switch-tab":
                activeTab = actionEl.dataset.tab || "scene";
                syncDebugPanel();
                return;
            case "jump-selected":
                if (selectedJumpScreen) {
                    handlers.onJumpToScreen?.(selectedJumpScreen, {
                        applyEffects: applyEffectsOnJump,
                    });
                }
                return;
            case "jump-direct":
                if (actionEl.dataset.target) {
                    handlers.onJumpToScreen?.(actionEl.dataset.target, {
                        applyEffects: applyEffectsOnJump,
                    });
                }
                return;
            case "toggle-var": {
                const name = actionEl.dataset.varName;
                if (name) {
                    game.state[name] = !game.state[name];
                    handlers.onStateMutated?.();
                }
                return;
            }
            case "step-var": {
                const name = actionEl.dataset.varName;
                const delta = Number(actionEl.dataset.delta || 0);
                if (name && !Number.isNaN(delta)) {
                    game.state[name] = Number(game.state[name] ?? 0) + delta;
                    handlers.onStateMutated?.();
                }
                return;
            }
            case "delete-var": {
                const name = actionEl.dataset.varName;
                if (name && name in game.state) {
                    delete game.state[name];
                    handlers.onStateMutated?.();
                }
                return;
            }
            case "add-var": {
                const nameEl = document.getElementById("debug-new-var-name");
                const typeEl = document.getElementById("debug-new-var-type");
                const valEl = document.getElementById("debug-new-var-value");
                const varName = nameEl?.value.trim();
                if (!varName) return;

                const type = typeEl?.value || "string";
                const rawVal = valEl?.value ?? "";
                if (type === "number") {
                    const num = Number(rawVal);
                    game.state[varName] = Number.isNaN(num) ? 0 : num;
                } else if (type === "boolean") {
                    game.state[varName] = rawVal.trim().toLowerCase() === "true" || rawVal.trim() === "1";
                } else {
                    game.state[varName] = rawVal;
                }
                handlers.onStateMutated?.();
                return;
            }
            case "reset-state":
                resetState();
                handlers.onStateMutated?.();
                return;
            case "remove-item": {
                const idx = Number(actionEl.dataset.itemIndex);
                if (Number.isInteger(idx) && idx >= 0 && idx < game.inventory.length) {
                    game.inventory.splice(idx, 1);
                    handlers.onStateMutated?.();
                }
                return;
            }
            case "add-item": {
                const itemEl = document.getElementById("debug-new-item-name");
                const itemName = itemEl?.value.trim();
                if (!itemName) return;
                if (!game.inventory.includes(itemName)) {
                    game.inventory.push(itemName);
                    handlers.onStateMutated?.();
                }
                return;
            }
            default:
                return;
        }
    });

    root.addEventListener("input", event => {
        const target = event.target;
        if (!(target instanceof HTMLInputElement)) return;

        if (target.dataset.debugInput === "scene-filter") {
            sceneFilter = target.value;
            const selectEl = root.querySelector("[data-debug-input='jump-select']");
            if (selectEl) {
                const allIds = getOrderedSceneIds();
                const q = sceneFilter.trim().toLowerCase();
                const filtered = q
                    ? allIds.filter(id => {
                          const title = (game.screens[id]?.title || "").toLowerCase();
                          return id.toLowerCase().includes(q) || title.includes(q);
                      })
                    : allIds;
                selectEl.replaceChildren();
                filtered.forEach(id => {
                    const opt = document.createElement("option");
                    opt.value = id;
                    opt.textContent = `${id} — ${game.screens[id]?.title || id}`;
                    selectEl.appendChild(opt);
                });
                selectedJumpScreen = filtered[0] || "";
            }
        }
    });

    root.addEventListener("change", event => {
        const target = event.target;
        if (!(target instanceof HTMLElement)) return;

        if (target instanceof HTMLSelectElement && target.dataset.debugInput === "jump-select") {
            selectedJumpScreen = target.value;
            return;
        }

        if (target instanceof HTMLInputElement && target.dataset.debugInput === "apply-effects-jump") {
            applyEffectsOnJump = target.checked;
            return;
        }

        if (target instanceof HTMLInputElement && target.dataset.debugVar) {
            const varName = target.dataset.debugVar;
            if (target.dataset.varType === "number") {
                const num = Number(target.value);
                if (!Number.isNaN(num)) {
                    game.state[varName] = num;
                    handlers.onStateMutated?.();
                }
            } else {
                game.state[varName] = target.value;
                handlers.onStateMutated?.();
            }
        }
    });
}
