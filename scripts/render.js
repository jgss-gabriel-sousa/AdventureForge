import { canUndo, isUndoAllowed } from "./history.js";
import { game } from "./main.js";
import { evaluateConditions, interpolateText } from "./state.js";
import { listSaveSlots, loadAutoSave } from "./storage.js";

const INLINE_FORMAT_PATTERN = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
const DEFAULT_TYPEWRITER_SPEED = 20;
const TOAST_DURATION_MS = 2800;

let shell = null;
let toastTimer = null;
let activeModalType = null;
let modalTriggerElement = null;
let typewriterState = null;

function prefersReducedMotion() {
    return (
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
}

function ensureShell() {
    if (shell && document.body.contains(shell.appShell)) {
        return shell;
    }

    const appShell = document.createElement("div");
    appShell.className = "app-shell";

    const header = document.createElement("header");
    header.className = "game-header";

    const headerTitles = document.createElement("div");
    headerTitles.className = "header-titles";

    const projectTitle = document.createElement("span");
    projectTitle.className = "project-title";

    const sceneTitle = document.createElement("h1");
    sceneTitle.id = "scene-title";

    headerTitles.append(projectTitle, sceneTitle);

    const toolbar = document.createElement("nav");
    toolbar.className = "game-toolbar";
    toolbar.setAttribute("aria-label", "Controles do jogo");

    header.append(headerTitles, toolbar);

    const inventorySlot = document.createElement("div");
    inventorySlot.id = "inventory-slot";

    const main = document.createElement("main");
    main.id = "scene-main";
    main.tabIndex = -1;
    main.setAttribute("aria-labelledby", "scene-title");

    const footer = document.createElement("footer");
    footer.className = "scene-choices";
    footer.setAttribute("aria-label", "Escolhas disponíveis");

    appShell.append(header, inventorySlot, main, footer);

    const toastRegion = document.createElement("div");
    toastRegion.id = "toast-region";
    toastRegion.className = "toast-region";
    toastRegion.setAttribute("role", "status");
    toastRegion.setAttribute("aria-live", "polite");
    toastRegion.setAttribute("aria-atomic", "true");

    const modalRoot = document.createElement("div");
    modalRoot.id = "modal-root";
    modalRoot.className = "modal-root";
    modalRoot.hidden = true;

    document.body.replaceChildren(appShell, toastRegion, modalRoot);

    shell = {
        appShell,
        header,
        projectTitle,
        sceneTitle,
        toolbar,
        inventorySlot,
        main,
        footer,
        toastRegion,
        modalRoot,
    };

    return shell;
}

export function refreshToolbar() {
    const ui = ensureShell();
    const fragment = document.createDocumentFragment();

    if (isUndoAllowed()) {
        const undoBtn = createToolbarButton("Desfazer", "undo", {
            disabled: !canUndo(),
            title: "Desfazer último passo (Ctrl+Z)",
        });
        fragment.appendChild(undoBtn);
    }

    if (game.project?.show_history !== false) {
        const historyBtn = createToolbarButton("Histórico", "open-history", {
            haspopup: "dialog",
            title: "Ver histórico da aventura",
        });
        fragment.appendChild(historyBtn);
    }

    const savesBtn = createToolbarButton("Saves", "open-saves", {
        haspopup: "dialog",
        title: "Salvar ou carregar progresso",
    });
    fragment.appendChild(savesBtn);

    const restartBtn = createToolbarButton("Reiniciar", "open-restart", {
        haspopup: "dialog",
        title: "Reiniciar história desde o começo",
    });
    fragment.appendChild(restartBtn);

    if (game.project?.theme?.allow_toggle !== false) {
        const isDark = game.themeMode === "dark";
        const themeBtn = createToolbarButton(isDark ? "Claro" : "Escuro", "toggle-theme", {
            pressed: isDark,
            title: isDark ? "Alternar para tema claro" : "Alternar para tema escuro",
            ariaLabel: isDark ? "Tema escuro ativo. Alternar para tema claro" : "Tema claro ativo. Alternar para tema escuro",
        });
        fragment.appendChild(themeBtn);
    }

    const isMuted = Boolean(game.audioMuted);
    const muteBtn = createToolbarButton(isMuted ? "Mudo" : "Som", "toggle-mute", {
        pressed: isMuted,
        title: isMuted ? "Ativar áudio" : "Silenciar áudio",
        ariaLabel: isMuted ? "Áudio silenciado. Ativar som" : "Áudio ativo. Silenciar som",
    });
    fragment.appendChild(muteBtn);

    ui.toolbar.replaceChildren(fragment);
}

function createToolbarButton(label, action, opts = {}) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "toolbar-btn";
    btn.dataset.action = action;
    btn.textContent = label;

    if (opts.disabled) {
        btn.disabled = true;
    }
    if (opts.title) {
        btn.title = opts.title;
    }
    if (opts.ariaLabel) {
        btn.setAttribute("aria-label", opts.ariaLabel);
    }
    if (opts.haspopup) {
        btn.setAttribute("aria-haspopup", opts.haspopup);
    }
    if (typeof opts.pressed === "boolean") {
        btn.setAttribute("aria-pressed", String(opts.pressed));
    }

    return btn;
}

export function render(screenID, options = {}) {
    cancelTypewriter();

    const ui = ensureShell();
    const screen = game.screens[screenID];

    if (!screen) {
        console.error(`Tela não encontrada: "${screenID}"`);
        renderNotFound(screenID);
        return;
    }

    game.actualScreen = screenID;

    ui.projectTitle.textContent = game.project?.title ?? "AdventureForge";
    ui.sceneTitle.textContent = interpolateText(screen.title ?? "");
    refreshToolbar();

    const inventoryPanel = createInventoryPanel();
    if (inventoryPanel) {
        ui.inventorySlot.replaceChildren(inventoryPanel);
    } else {
        ui.inventorySlot.replaceChildren();
    }

    const mainFragment = document.createDocumentFragment();
    if (screen.image) {
        const img = document.createElement("img");
        img.src = screen.image;
        img.alt = interpolateText(screen.title ?? "");
        mainFragment.appendChild(img);
    }

    const paragraphs = normalizeParagraphs(screen.text);
    paragraphs.forEach(paragraphText => {
        const p = document.createElement("p");
        appendFormattedText(p, interpolateText(paragraphText));
        mainFragment.appendChild(p);
    });
    ui.main.replaceChildren(mainFragment);

    const footerFragment = document.createDocumentFragment();
    const screenOptions = Array.isArray(screen.options) ? screen.options : [];
    let visibleShortcut = 0;

    screenOptions.forEach((option, index) => {
        const nextScreenId = option.next_screen_id ?? option.destiny;
        if (!nextScreenId) return;

        const conditionMet = evaluateConditions(option.conditions);
        const mode = option.condition_mode ?? "hide";

        if (!conditionMet && mode !== "disable") {
            return;
        }

        visibleShortcut += 1;

        const button = document.createElement("button");
        button.type = "button";
        button.className = "choice-btn";
        button.dataset.nextScreen = nextScreenId;
        button.dataset.optionIndex = String(index);

        if (visibleShortcut <= 9) {
            const keyStr = String(visibleShortcut);
            button.dataset.shortcut = keyStr;
            button.setAttribute("aria-keyshortcuts", keyStr);

            const kbd = document.createElement("kbd");
            kbd.className = "option-key";
            kbd.setAttribute("aria-hidden", "true");
            kbd.textContent = keyStr;
            button.appendChild(kbd);
        }

        const labelSpan = document.createElement("span");
        labelSpan.className = "option-label";

        if (!conditionMet && mode === "disable") {
            button.disabled = true;
            button.setAttribute("aria-disabled", "true");
            labelSpan.textContent = interpolateText(option.disabled_text ?? option.text ?? "");
        } else {
            labelSpan.textContent = interpolateText(option.text ?? "");
        }

        button.appendChild(labelSpan);
        footerFragment.appendChild(button);
    });

    ui.footer.replaceChildren(footerFragment);

    applySceneTransition(ui.main, ui.footer);

    const typewriterConfig = resolveTypewriterConfig(screen);
    if (
        options.typewriter !== false &&
        typewriterConfig.enabled &&
        !prefersReducedMotion()
    ) {
        startTypewriter(ui.main, typewriterConfig.speed);
    }

    if (options.focusMain !== false && !isModalOpen()) {
        ui.main.focus({ preventScroll: true });
    }
}

function applySceneTransition(mainEl, footerEl) {
    mainEl.classList.remove("scene-fade");
    footerEl.classList.remove("scene-fade");

    if (game.project?.transitions === false || prefersReducedMotion()) {
        return;
    }

    // Force reflow so the fade-in animation replays cleanly on every navigation.
    void mainEl.offsetWidth;
    mainEl.classList.add("scene-fade");
    footerEl.classList.add("scene-fade");
}

function resolveTypewriterConfig(screen) {
    const raw =
        screen?.typewriter !== undefined
            ? screen.typewriter
            : game.project?.typewriter;

    if (raw === true) {
        return { enabled: true, speed: DEFAULT_TYPEWRITER_SPEED };
    }
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        const enabled = raw.enabled !== false;
        const speed =
            typeof raw.speed === "number" && raw.speed >= 5 && raw.speed <= 200
                ? raw.speed
                : DEFAULT_TYPEWRITER_SPEED;
        return { enabled, speed };
    }
    return { enabled: false, speed: DEFAULT_TYPEWRITER_SPEED };
}

function startTypewriter(container, speedMs) {
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const segments = [];
    let currentNode;
    while ((currentNode = walker.nextNode())) {
        if (currentNode.nodeValue && currentNode.nodeValue.length > 0) {
            segments.push({ node: currentNode, fullText: currentNode.nodeValue });
            currentNode.nodeValue = "";
        }
    }

    if (segments.length === 0) return;

    const hint = document.createElement("div");
    hint.className = "typewriter-hint";
    hint.setAttribute("aria-hidden", "true");
    hint.textContent = "Clique no texto ou pressione Espaço para concluir";
    container.appendChild(hint);
    container.classList.add("typewriter-active");

    let segmentIndex = 0;
    let charIndex = 0;
    let lastTimestamp = performance.now();
    let carryMs = 0;

    const state = {
        container,
        segments,
        hint,
        rafId: null,
    };
    typewriterState = state;

    const step = now => {
        if (typewriterState !== state) return;

        carryMs += now - lastTimestamp;
        lastTimestamp = now;

        const charsToReveal = Math.floor(carryMs / speedMs);
        if (charsToReveal > 0) {
            carryMs -= charsToReveal * speedMs;
            let remaining = charsToReveal;

            while (remaining > 0 && segmentIndex < segments.length) {
                const seg = segments[segmentIndex];
                const leftInSeg = seg.fullText.length - charIndex;
                const take = Math.min(remaining, leftInSeg);
                charIndex += take;
                remaining -= take;
                seg.node.nodeValue = seg.fullText.slice(0, charIndex);

                if (charIndex >= seg.fullText.length) {
                    segmentIndex += 1;
                    charIndex = 0;
                }
            }
        }

        if (segmentIndex >= segments.length) {
            finishTypewriter();
            return;
        }

        state.rafId = requestAnimationFrame(step);
    };

    state.rafId = requestAnimationFrame(step);
}

export function isTypewriterActive() {
    return typewriterState !== null;
}

export function finishTypewriter() {
    if (!typewriterState) return;
    const state = typewriterState;
    typewriterState = null;

    if (state.rafId !== null) {
        cancelAnimationFrame(state.rafId);
    }
    for (const seg of state.segments) {
        seg.node.nodeValue = seg.fullText;
    }
    state.container.classList.remove("typewriter-active");
    if (state.hint && state.hint.parentNode) {
        state.hint.remove();
    }
}

function cancelTypewriter() {
    if (!typewriterState) return;
    const state = typewriterState;
    typewriterState = null;

    if (state.rafId !== null) {
        cancelAnimationFrame(state.rafId);
    }
    state.container.classList.remove("typewriter-active");
    if (state.hint && state.hint.parentNode) {
        state.hint.remove();
    }
}

function createInventoryPanel() {
    const showSetting = game.project.show_inventory;
    if (showSetting === false) return null;
    if (showSetting !== true && game.inventory.length === 0) return null;

    const aside = document.createElement("aside");
    aside.className = "inventory";
    aside.setAttribute("role", "region");
    aside.setAttribute("aria-label", "Inventário");

    const title = document.createElement("span");
    title.className = "inventory-title";
    title.textContent = "Inventário:";
    aside.appendChild(title);

    if (game.inventory.length === 0) {
        const empty = document.createElement("span");
        empty.className = "inventory-empty";
        empty.textContent = "Vazio";
        aside.appendChild(empty);
    } else {
        const list = document.createElement("ul");
        list.className = "inventory-list";
        game.inventory.forEach(item => {
            const li = document.createElement("li");
            li.textContent = item;
            list.appendChild(li);
        });
        aside.appendChild(list);
    }

    return aside;
}

function normalizeParagraphs(text) {
    if (Array.isArray(text)) {
        return text.filter(item => typeof item === "string" && item.trim() !== "");
    }
    if (typeof text === "string" && text.trim() !== "") {
        return text.split(/\r?\n\s*\r?\n/);
    }
    return [];
}

function appendFormattedText(container, text) {
    const lines = text.split(/\r?\n/);
    lines.forEach((line, lineIndex) => {
        if (lineIndex > 0) {
            container.appendChild(document.createElement("br"));
        }
        appendInlineTokens(container, line);
    });
}

function appendInlineTokens(container, line) {
    let lastIndex = 0;
    INLINE_FORMAT_PATTERN.lastIndex = 0;

    let match;
    while ((match = INLINE_FORMAT_PATTERN.exec(line)) !== null) {
        if (match.index > lastIndex) {
            container.appendChild(document.createTextNode(line.slice(lastIndex, match.index)));
        }

        const token = match[0];
        let element;
        if (token.startsWith("**") && token.endsWith("**")) {
            element = document.createElement("strong");
            element.textContent = token.slice(2, -2);
        } else if (token.startsWith("*") && token.endsWith("*")) {
            element = document.createElement("em");
            element.textContent = token.slice(1, -1);
        } else if (token.startsWith("`") && token.endsWith("`")) {
            element = document.createElement("code");
            element.textContent = token.slice(1, -1);
        }

        if (element) {
            container.appendChild(element);
        }

        lastIndex = match.index + token.length;
    }

    if (lastIndex < line.length) {
        container.appendChild(document.createTextNode(line.slice(lastIndex)));
    }
}

function renderNotFound(screenID) {
    const ui = ensureShell();

    ui.projectTitle.textContent = game.project?.title ?? "AdventureForge";
    ui.sceneTitle.textContent = "Tela não encontrada";
    refreshToolbar();
    ui.inventorySlot.replaceChildren();

    const p = document.createElement("p");
    p.textContent = `Não foi possível carregar a cena "${screenID}".`;
    ui.main.replaceChildren(p);

    const footerFragment = document.createDocumentFragment();
    if (game.project.start_screen_id && game.screens[game.project.start_screen_id]) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "choice-btn";
        button.dataset.nextScreen = game.project.start_screen_id;
        button.dataset.shortcut = "1";
        button.setAttribute("aria-keyshortcuts", "1");

        const kbd = document.createElement("kbd");
        kbd.className = "option-key";
        kbd.setAttribute("aria-hidden", "true");
        kbd.textContent = "1";

        const label = document.createElement("span");
        label.className = "option-label";
        label.textContent = "Voltar ao início";

        button.append(kbd, label);
        footerFragment.appendChild(button);
    }

    ui.footer.replaceChildren(footerFragment);
}

export function showToast(message) {
    if (!message) return;
    const ui = ensureShell();

    if (toastTimer !== null) {
        clearTimeout(toastTimer);
        toastTimer = null;
    }

    const toast = document.createElement("div");
    toast.className = "toast-message";
    toast.textContent = message;
    ui.toastRegion.replaceChildren(toast);

    toastTimer = setTimeout(() => {
        ui.toastRegion.replaceChildren();
        toastTimer = null;
    }, TOAST_DURATION_MS);
}

export function isModalOpen() {
    return activeModalType !== null;
}

export function closeModal() {
    if (!shell || activeModalType === null) return;

    activeModalType = null;
    shell.modalRoot.hidden = true;
    shell.modalRoot.replaceChildren();

    const trigger = modalTriggerElement;
    modalTriggerElement = null;
    if (trigger && document.body.contains(trigger) && typeof trigger.focus === "function") {
        trigger.focus();
    }
}

function openModal(type, titleText, bodyNode, footerNodes = []) {
    const ui = ensureShell();
    if (activeModalType === null) {
        modalTriggerElement = document.activeElement;
    }
    activeModalType = type;

    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.dataset.modalBackdrop = "true";

    const dialog = document.createElement("div");
    dialog.className = "modal-dialog";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "modal-title");

    const header = document.createElement("div");
    header.className = "modal-header";

    const title = document.createElement("h2");
    title.id = "modal-title";
    title.textContent = titleText;

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "modal-close-btn";
    closeBtn.dataset.action = "close-modal";
    closeBtn.setAttribute("aria-label", "Fechar janela");
    closeBtn.textContent = "×";

    header.append(title, closeBtn);

    const body = document.createElement("div");
    body.className = "modal-body";
    body.appendChild(bodyNode);

    dialog.append(header, body);

    if (footerNodes.length > 0) {
        const footer = document.createElement("div");
        footer.className = "modal-footer";
        footerNodes.forEach(node => footer.appendChild(node));
        dialog.appendChild(footer);
    }

    backdrop.appendChild(dialog);
    ui.modalRoot.replaceChildren(backdrop);
    ui.modalRoot.hidden = false;

    const firstFocusable = dialog.querySelector(
        "button:not(:disabled), [href], input:not(:disabled), [tabindex]:not([tabindex='-1'])"
    );
    if (firstFocusable) {
        firstFocusable.focus();
    }
}

export function openSavesModal() {
    const container = document.createElement("div");
    container.className = "saves-list";

    const canSaveCurrent = Boolean(game.actualScreen && game.screens[game.actualScreen]);

    const autoData = loadAutoSave();
    if (autoData) {
        const autoCard = document.createElement("div");
        autoCard.className = "save-card save-card-auto";

        const info = document.createElement("div");
        info.className = "save-card-info";

        const title = document.createElement("strong");
        title.textContent = "Salvamento Automático";

        const meta = document.createElement("span");
        meta.className = "save-card-meta";
        meta.textContent = formatSaveMeta(autoData);

        info.append(title, meta);

        const actions = document.createElement("div");
        actions.className = "save-card-actions";

        const loadBtn = document.createElement("button");
        loadBtn.type = "button";
        loadBtn.className = "modal-btn modal-btn-primary";
        loadBtn.dataset.action = "load-slot";
        loadBtn.dataset.slot = "autosave";
        loadBtn.textContent = "Carregar";

        actions.appendChild(loadBtn);
        autoCard.append(info, actions);
        container.appendChild(autoCard);
    }

    const slots = listSaveSlots();
    slots.forEach(({ slot, data }) => {
        const card = document.createElement("div");
        card.className = "save-card";

        const info = document.createElement("div");
        info.className = "save-card-info";

        const title = document.createElement("strong");
        title.textContent = `Slot ${slot}`;

        const meta = document.createElement("span");
        meta.className = "save-card-meta";
        meta.textContent = data ? formatSaveMeta(data) : "Vazio";

        info.append(title, meta);

        const actions = document.createElement("div");
        actions.className = "save-card-actions";

        const saveBtn = document.createElement("button");
        saveBtn.type = "button";
        saveBtn.className = "modal-btn modal-btn-primary";
        saveBtn.dataset.action = "save-slot";
        saveBtn.dataset.slot = String(slot);
        saveBtn.disabled = !canSaveCurrent;
        saveBtn.textContent = data ? "Sobrescrever" : "Salvar";

        const loadBtn = document.createElement("button");
        loadBtn.type = "button";
        loadBtn.className = "modal-btn";
        loadBtn.dataset.action = "load-slot";
        loadBtn.dataset.slot = String(slot);
        loadBtn.disabled = !data;
        loadBtn.textContent = "Carregar";

        const deleteBtn = document.createElement("button");
        deleteBtn.type = "button";
        deleteBtn.className = "modal-btn modal-btn-danger";
        deleteBtn.dataset.action = "delete-slot";
        deleteBtn.dataset.slot = String(slot);
        deleteBtn.disabled = !data;
        deleteBtn.textContent = "Apagar";

        actions.append(saveBtn, loadBtn, deleteBtn);
        card.append(info, actions);
        container.appendChild(card);
    });

    const closeFooterBtn = document.createElement("button");
    closeFooterBtn.type = "button";
    closeFooterBtn.className = "modal-btn";
    closeFooterBtn.dataset.action = "close-modal";
    closeFooterBtn.textContent = "Fechar";

    openModal("saves", "Salvar / Carregar", container, [closeFooterBtn]);
}

export function openHistoryModal() {
    const container = document.createElement("div");
    container.className = "history-container";

    const entries = Array.isArray(game.history) ? game.history : [];
    if (entries.length === 0) {
        const empty = document.createElement("p");
        empty.className = "history-empty";
        empty.textContent = "Nenhum passo registrado ainda.";
        container.appendChild(empty);
    } else {
        const list = document.createElement("ol");
        list.className = "history-list";

        entries.forEach(entry => {
            const li = document.createElement("li");
            li.className = "history-item";

            if (entry.choiceText) {
                const choice = document.createElement("div");
                choice.className = "history-choice";
                choice.textContent = `Escolha: ${entry.choiceText}`;
                li.appendChild(choice);
            }

            const headerLine = document.createElement("div");
            headerLine.className = "history-step-header";

            const badge = document.createElement("span");
            badge.className = "history-step-badge";
            badge.textContent = `#${entry.step}`;

            const sceneName = document.createElement("strong");
            sceneName.textContent = entry.screenTitle || entry.screenId;

            headerLine.append(badge, sceneName);
            li.appendChild(headerLine);

            if (entry.excerpt) {
                const excerpt = document.createElement("p");
                excerpt.className = "history-excerpt";
                excerpt.textContent = entry.excerpt;
                li.appendChild(excerpt);
            }

            list.appendChild(li);
        });

        container.appendChild(list);
    }

    const footerButtons = [];
    if (canUndo()) {
        const undoBtn = document.createElement("button");
        undoBtn.type = "button";
        undoBtn.className = "modal-btn modal-btn-primary";
        undoBtn.dataset.action = "undo";
        undoBtn.textContent = "Desfazer último passo";
        footerButtons.push(undoBtn);
    }

    const closeFooterBtn = document.createElement("button");
    closeFooterBtn.type = "button";
    closeFooterBtn.className = "modal-btn";
    closeFooterBtn.dataset.action = "close-modal";
    closeFooterBtn.textContent = "Fechar";
    footerButtons.push(closeFooterBtn);

    openModal("history", "Histórico da Aventura", container, footerButtons);
}

export function openRestartModal() {
    const p = document.createElement("p");
    p.className = "restart-message";
    p.textContent =
        "Deseja reiniciar a história desde o começo? O progresso atual não salvo em um slot manual será reiniciado.";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "modal-btn";
    cancelBtn.dataset.action = "close-modal";
    cancelBtn.textContent = "Cancelar";

    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.className = "modal-btn modal-btn-danger";
    confirmBtn.dataset.action = "confirm-restart";
    confirmBtn.textContent = "Reiniciar história";

    openModal("restart", "Reiniciar História", p, [cancelBtn, confirmBtn]);
}

function formatSaveMeta(saveData) {
    const sceneLabel = saveData.screenTitle || saveData.actualScreen || "Cena desconhecida";
    const stepsLabel =
        typeof saveData.steps === "number" && saveData.steps > 0
            ? `Passo ${saveData.steps}`
            : null;
    const dateLabel = formatTimestamp(saveData.savedAt);
    return [sceneLabel, stepsLabel, dateLabel].filter(Boolean).join(" • ");
}

function formatTimestamp(isoString) {
    if (!isoString) return "";
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return "";
    try {
        return new Intl.DateTimeFormat(game.project?.lang || "pt-BR", {
            dateStyle: "short",
            timeStyle: "short",
        }).format(date);
    } catch {
        return date.toLocaleString();
    }
}
