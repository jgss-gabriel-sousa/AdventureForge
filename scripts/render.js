import { getVolume } from "./audio.js";
import { ensureDebugMount, isDebugEnabled, isDebugOpen } from "./debug.js";
import { renderStoryGraph } from "./graph.js";
import { canUndo, isUndoAllowed } from "./history.js";
import { game } from "./main.js";
import {
    getDefaultReadingPreferences,
    resolveEffectiveTypewriter,
} from "./preferences.js";
import { evaluateConditions, interpolateText } from "./state.js";
import {
    hasAutoSaveProgress,
    listSaveSlots,
    loadAutoSave,
    loadUnlockedEndings,
} from "./storage.js";
import { normalizeImageConfig } from "./utils.js";

const INLINE_FORMAT_PATTERN = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
const TOAST_DURATION_MS = 2800;
const ENDING_MODAL_DELAY_MS = 350;

let shell = null;
let toastTimer = null;
let endingModalTimer = null;
let activeModalType = null;
let activeGraphController = null;
let modalTriggerElement = null;
let typewriterState = null;

function prefersReducedMotion() {
    return (
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
}

export function isTitleScreenEnabled(project = game.project) {
    if (!project || typeof project !== "object") return false;
    if (project.title_screen === false) return false;
    if (
        project.title_screen &&
        typeof project.title_screen === "object" &&
        project.title_screen.enabled === false
    ) {
        return false;
    }
    return true;
}

function cancelEndingModalTimer() {
    if (endingModalTimer !== null) {
        clearTimeout(endingModalTimer);
        endingModalTimer = null;
    }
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

    const hudStrip = document.createElement("div");
    hudStrip.id = "hud-strip";
    hudStrip.className = "hud-strip";

    const main = document.createElement("main");
    main.id = "scene-main";
    main.tabIndex = -1;
    main.setAttribute("aria-labelledby", "scene-title");

    const footer = document.createElement("footer");
    footer.className = "scene-choices";
    footer.setAttribute("aria-label", "Escolhas disponíveis");

    appShell.append(header, hudStrip, main, footer);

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

    document.body.replaceChildren(appShell, ensureDebugMount(), toastRegion, modalRoot);

    shell = {
        appShell,
        header,
        projectTitle,
        sceneTitle,
        toolbar,
        hudStrip,
        main,
        footer,
        toastRegion,
        modalRoot,
    };

    return shell;
}

function resetShellRef() {
    shell = null;
}

export function renderLoading(message = "Carregando aventura...") {
    cancelTypewriter();
    cancelEndingModalTimer();
    resetShellRef();

    const container = document.createElement("div");
    container.className = "boot-screen";
    container.setAttribute("role", "status");
    container.setAttribute("aria-live", "polite");

    const spinner = document.createElement("div");
    spinner.className = "boot-spinner";
    spinner.setAttribute("aria-hidden", "true");

    const text = document.createElement("p");
    text.className = "boot-text";
    text.textContent = message;

    container.append(spinner, text);
    document.body.replaceChildren(container);
}

export function renderLoadError(error) {
    cancelTypewriter();
    cancelEndingModalTimer();
    resetShellRef();

    const isFileProtocol =
        typeof window !== "undefined" && window.location?.protocol === "file:";

    const wrapper = document.createElement("main");
    wrapper.className = "error-screen";

    const card = document.createElement("section");
    card.className = "error-card";

    const badge = document.createElement("span");
    badge.className = "error-badge";
    badge.textContent = isFileProtocol ? "Servidor HTTP necessário" : "Erro ao carregar aventura";

    const title = document.createElement("h1");
    title.textContent = isFileProtocol
        ? "Abra o AdventureForge através de um servidor local"
        : "Não foi possível carregar os dados da história";

    const desc = document.createElement("p");
    desc.className = "error-description";
    desc.textContent = isFileProtocol
        ? "Os navegadores bloqueiam requisições fetch() feitas diretamente pelo protocolo file://. Inicie um servidor HTTP simples na pasta raiz do projeto e acesse pelo navegador:"
        : "Ocorreu uma falha ao ler data/project.json ou uma das cenas da história. Verifique se os arquivos existem e se o JSON está válido.";

    card.append(badge, title, desc);

    if (isFileProtocol) {
        const pre = document.createElement("pre");
        pre.className = "error-code-block";
        const code = document.createElement("code");
        code.textContent = [
            "# Python 3 (Windows)",
            "py -m http.server 8000",
            "",
            "# Python 3 (Linux/macOS)",
            "python3 -m http.server 8000",
            "",
            "# Ou com Node.js",
            "npx serve . -l 8000",
            "",
            "# Depois acesse:",
            "http://localhost:8000",
        ].join("\n");
        pre.appendChild(code);
        card.appendChild(pre);
    } else {
        const details = document.createElement("pre");
        details.className = "error-code-block";
        const code = document.createElement("code");
        code.textContent = String(error?.message || error || "Erro desconhecido");
        details.appendChild(code);

        const hint = document.createElement("p");
        hint.className = "error-hint";
        hint.textContent = "Dica: execute `py tools/validate_story.py` no terminal para verificar integridade e JSON.";

        card.append(details, hint);
    }

    const actions = document.createElement("div");
    actions.className = "error-actions";

    const retryBtn = document.createElement("button");
    retryBtn.type = "button";
    retryBtn.className = "choice-btn";
    retryBtn.dataset.action = "reload-page";
    retryBtn.textContent = "Tentar novamente";

    actions.appendChild(retryBtn);
    card.appendChild(actions);
    wrapper.appendChild(card);

    document.body.replaceChildren(wrapper);
}

function buildAutoplayButton() {
    if (!game.audioAutoplayBlocked || game.audioMuted) return null;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "toolbar-btn autoplay-chip";
    btn.dataset.action = "unlock-audio";
    btn.title = "O navegador bloqueou a reprodução automática. Clique para ativar o som.";
    btn.textContent = "Ativar som";
    return btn;
}

export function refreshAudioIndicators() {
    if (game.view === "title") {
        const utilityBar = document.querySelector(".title-utility-bar");
        if (!utilityBar) return;
        const existing = utilityBar.querySelector("[data-action='unlock-audio']");
        const shouldShow = Boolean(game.audioAutoplayBlocked && !game.audioMuted);
        if (shouldShow && !existing) {
            const btn = buildAutoplayButton();
            if (btn) utilityBar.prepend(btn);
        } else if (!shouldShow && existing) {
            existing.remove();
        }
        return;
    }

    if (shell && document.body.contains(shell.appShell)) {
        refreshToolbar();
    }
}

export function refreshToolbar() {
    const ui = ensureShell();
    const fragment = document.createDocumentFragment();

    if (isTitleScreenEnabled(game.project)) {
        fragment.appendChild(
            createToolbarButton("Menu", "open-menu", {
                title: "Voltar ao menu inicial",
            })
        );
    }

    if (isUndoAllowed()) {
        fragment.appendChild(
            createToolbarButton("Desfazer", "undo", {
                disabled: !canUndo(),
                title: "Desfazer último passo (Ctrl+Z)",
            })
        );
    }

    if (game.project?.show_history !== false) {
        fragment.appendChild(
            createToolbarButton("Histórico", "open-history", {
                haspopup: "dialog",
                title: "Ver histórico da aventura",
            })
        );
    }

    fragment.appendChild(
        createToolbarButton("Saves", "open-saves", {
            haspopup: "dialog",
            title: "Salvar ou carregar progresso",
        })
    );

    fragment.appendChild(
        createToolbarButton("Reiniciar", "open-restart", {
            haspopup: "dialog",
            title: "Reiniciar história desde o começo",
        })
    );

    fragment.appendChild(
        createToolbarButton("Ajustes", "open-settings", {
            haspopup: "dialog",
            title: "Preferências de leitura e áudio",
        })
    );

    if (game.project?.theme?.allow_toggle !== false) {
        const isDark = game.themeMode === "dark";
        fragment.appendChild(
            createToolbarButton(isDark ? "Claro" : "Escuro", "toggle-theme", {
                pressed: isDark,
                title: isDark ? "Alternar para tema claro" : "Alternar para tema escuro",
                ariaLabel: isDark
                    ? "Tema escuro ativo. Alternar para tema claro"
                    : "Tema claro ativo. Alternar para tema escuro",
            })
        );
    }

    const isMuted = Boolean(game.audioMuted);
    fragment.appendChild(
        createToolbarButton(isMuted ? "Mudo" : "Som", "toggle-mute", {
            pressed: isMuted,
            title: isMuted ? "Ativar áudio" : "Silenciar áudio",
            ariaLabel: isMuted ? "Áudio silenciado. Ativar som" : "Áudio ativo. Silenciar som",
        })
    );

    const autoplayBtn = buildAutoplayButton();
    if (autoplayBtn) {
        fragment.appendChild(autoplayBtn);
    }

    if (isDebugEnabled()) {
        fragment.appendChild(
            createToolbarButton("Grafo", "open-graph", {
                haspopup: "dialog",
                title: "Visualizar mapa em grafo das cenas",
            })
        );
        fragment.appendChild(
            createToolbarButton("Debug", "toggle-debug", {
                pressed: isDebugOpen(),
                title: "Alternar Inspetor Debug (Ctrl+Shift+D)",
            })
        );
    }

    ui.toolbar.replaceChildren(fragment);
}

function createToolbarButton(label, action, opts = {}) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = opts.className ? `toolbar-btn ${opts.className}` : "toolbar-btn";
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

export function renderTitleScreen() {
    cancelTypewriter();
    cancelEndingModalTimer();
    resetShellRef();

    game.view = "title";

    const project = game.project ?? {};
    const ts =
        project.title_screen && typeof project.title_screen === "object"
            ? project.title_screen
            : {};

    const titleText = project.title || "AdventureForge";
    const subtitleText = ts.subtitle ?? project.subtitle ?? "";
    const synopsisText = ts.synopsis ?? project.synopsis ?? "";
    const creditsText = ts.credits ?? project.credits ?? "";
    const coverConfig = normalizeImageConfig(
        ts.cover_image ?? project.cover_image,
        titleText
    );

    const root = document.createElement("div");
    root.className = "title-screen";

    const utilityBar = document.createElement("nav");
    utilityBar.className = "title-utility-bar";
    utilityBar.setAttribute("aria-label", "Preferências rápidas");

    const autoplayBtn = buildAutoplayButton();
    if (autoplayBtn) utilityBar.appendChild(autoplayBtn);

    if (isDebugEnabled()) {
        utilityBar.appendChild(
            createToolbarButton("Grafo", "open-graph", {
                haspopup: "dialog",
                title: "Visualizar mapa em grafo das cenas",
            })
        );
        utilityBar.appendChild(
            createToolbarButton("Debug", "toggle-debug", {
                pressed: isDebugOpen(),
                title: "Alternar Inspetor Debug (Ctrl+Shift+D)",
            })
        );
    }

    utilityBar.appendChild(
        createToolbarButton("Ajustes", "open-settings", {
            haspopup: "dialog",
            title: "Preferências de leitura e áudio",
        })
    );

    if (project.theme?.allow_toggle !== false) {
        const isDark = game.themeMode === "dark";
        utilityBar.appendChild(
            createToolbarButton(isDark ? "Claro" : "Escuro", "toggle-theme", {
                pressed: isDark,
                title: isDark ? "Alternar para tema claro" : "Alternar para tema escuro",
            })
        );
    }

    const isMuted = Boolean(game.audioMuted);
    utilityBar.appendChild(
        createToolbarButton(isMuted ? "Mudo" : "Som", "toggle-mute", {
            pressed: isMuted,
            title: isMuted ? "Ativar áudio" : "Silenciar áudio",
        })
    );

    const card = document.createElement("main");
    card.className = "title-screen-card";
    card.tabIndex = -1;

    if (coverConfig) {
        const figure = createImageFigure(coverConfig, { className: "title-cover" });
        card.appendChild(figure);
    }

    const body = document.createElement("div");
    body.className = "title-card-body";

    const headerGroup = document.createElement("div");
    headerGroup.className = "title-header-group";

    const h1 = document.createElement("h1");
    h1.textContent = titleText;
    headerGroup.appendChild(h1);

    if (subtitleText) {
        const sub = document.createElement("p");
        sub.className = "title-subtitle";
        sub.textContent = subtitleText;
        headerGroup.appendChild(sub);
    }

    body.appendChild(headerGroup);

    if (synopsisText) {
        const synopsisDiv = document.createElement("div");
        synopsisDiv.className = "title-synopsis";
        normalizeParagraphs(synopsisText).forEach(para => {
            const p = document.createElement("p");
            appendFormattedText(p, para);
            synopsisDiv.appendChild(p);
        });
        body.appendChild(synopsisDiv);
    }

    const allEndings = collectStoryEndings();
    if (allEndings.length > 0) {
        const unlocked = loadUnlockedEndings(project);
        const unlockedCount = allEndings.filter(item => Boolean(unlocked[item.id])).length;

        const progressBadge = document.createElement("div");
        progressBadge.className = "title-endings-badge";
        progressBadge.textContent = `Finais descobertos: ${unlockedCount} / ${allEndings.length}`;
        body.appendChild(progressBadge);
    }

    const autoSave = project.autosave !== false ? loadAutoSave() : null;
    const canContinue =
        autoSave &&
        Boolean(game.screens[autoSave.actualScreen]) &&
        hasAutoSaveProgress(autoSave, project);

    const actions = document.createElement("div");
    actions.className = "title-actions";

    if (canContinue) {
        const continueBtn = document.createElement("button");
        continueBtn.type = "button";
        continueBtn.className = "title-btn title-btn-primary";
        continueBtn.dataset.action = "continue-game";

        const mainLabel = document.createElement("span");
        mainLabel.className = "title-btn-main";
        mainLabel.textContent = "Continuar Aventura";

        const subLabel = document.createElement("span");
        subLabel.className = "title-btn-sub";
        subLabel.textContent = formatSaveMeta(autoSave);

        continueBtn.append(mainLabel, subLabel);
        actions.appendChild(continueBtn);
    }

    const newBtn = document.createElement("button");
    newBtn.type = "button";
    newBtn.className = canContinue
        ? "title-btn title-btn-secondary"
        : "title-btn title-btn-primary";
    newBtn.dataset.action = "new-game";
    newBtn.textContent = "Nova Aventura";
    actions.appendChild(newBtn);

    const secondaryRow = document.createElement("div");
    secondaryRow.className = "title-secondary-actions";

    const loadBtn = document.createElement("button");
    loadBtn.type = "button";
    loadBtn.className = "modal-btn";
    loadBtn.dataset.action = "open-saves";
    loadBtn.textContent = "Carregar Jogo";
    secondaryRow.appendChild(loadBtn);

    if (allEndings.length > 0) {
        const endingsBtn = document.createElement("button");
        endingsBtn.type = "button";
        endingsBtn.className = "modal-btn";
        endingsBtn.dataset.action = "open-endings";
        endingsBtn.textContent = "Finais Desbloqueados";
        secondaryRow.appendChild(endingsBtn);
    }

    const aboutBtn = document.createElement("button");
    aboutBtn.type = "button";
    aboutBtn.className = "modal-btn";
    aboutBtn.dataset.action = "open-about";
    aboutBtn.textContent = "Sobre / Controles";
    secondaryRow.appendChild(aboutBtn);

    actions.appendChild(secondaryRow);
    body.appendChild(actions);

    if (creditsText) {
        const credits = document.createElement("p");
        credits.className = "title-credits";
        credits.textContent = creditsText;
        body.appendChild(credits);
    }

    card.appendChild(body);
    root.append(utilityBar, card);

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

    document.body.replaceChildren(root, ensureDebugMount(), toastRegion, modalRoot);

    shell = {
        toastRegion,
        modalRoot,
    };
}

export function render(screenID, options = {}) {
    cancelTypewriter();
    cancelEndingModalTimer();

    game.view = "playing";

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

    const changes = Array.isArray(options.changes) ? options.changes : [];
    renderHudStrip(ui.hudStrip, changes);

    const mainFragment = document.createDocumentFragment();
    const imageConfig = normalizeImageConfig(screen.image, interpolateText(screen.title ?? ""));
    if (imageConfig) {
        const caption = imageConfig.caption ? interpolateText(imageConfig.caption) : "";
        mainFragment.appendChild(
            createImageFigure(
                { ...imageConfig, alt: interpolateText(imageConfig.alt), caption },
                { className: "scene-figure" }
            )
        );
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

    const ending = normalizeEnding(screen);
    if (ending) {
        footerFragment.appendChild(createEndingFooterBar());
    }

    ui.footer.replaceChildren(footerFragment);

    applySceneTransition(ui.main, ui.footer);

    const typewriterConfig = resolveEffectiveTypewriter(screen, game.project);
    const useTypewriter =
        options.typewriter !== false &&
        typewriterConfig.enabled &&
        !prefersReducedMotion();

    if (useTypewriter) {
        startTypewriter(ui.main, typewriterConfig.speed, () => {
            if (ending && options.autoOpenEnding) {
                scheduleEndingModal(Boolean(options.isNewEnding));
            }
        });
    } else if (ending && options.autoOpenEnding) {
        scheduleEndingModal(Boolean(options.isNewEnding));
    }

    if (options.focusMain !== false && !isModalOpen()) {
        ui.main.focus({ preventScroll: true });
    }
}

function scheduleEndingModal(isNewEnding) {
    cancelEndingModalTimer();
    endingModalTimer = setTimeout(() => {
        endingModalTimer = null;
        if (game.view === "playing" && !isModalOpen() && normalizeEnding(game.screens[game.actualScreen])) {
            openEndingModal({ isNewEnding });
        }
    }, ENDING_MODAL_DELAY_MS);
}

function createEndingFooterBar() {
    const bar = document.createElement("div");
    bar.className = "ending-footer-bar";

    const summaryBtn = document.createElement("button");
    summaryBtn.type = "button";
    summaryBtn.className = "choice-btn";
    summaryBtn.dataset.action = "open-ending";
    summaryBtn.textContent = "Ver Resumo do Final";
    bar.appendChild(summaryBtn);

    const replayBtn = document.createElement("button");
    replayBtn.type = "button";
    replayBtn.className = "modal-btn modal-btn-primary";
    replayBtn.dataset.action = "new-game";
    replayBtn.textContent = "Jogar Novamente";
    bar.appendChild(replayBtn);

    if (canUndo()) {
        const undoBtn = document.createElement("button");
        undoBtn.type = "button";
        undoBtn.className = "modal-btn";
        undoBtn.dataset.action = "undo";
        undoBtn.textContent = "Desfazer Último Passo";
        bar.appendChild(undoBtn);
    }

    if (isTitleScreenEnabled(game.project)) {
        const menuBtn = document.createElement("button");
        menuBtn.type = "button";
        menuBtn.className = "modal-btn";
        menuBtn.dataset.action = "open-menu";
        menuBtn.textContent = "Menu Inicial";
        bar.appendChild(menuBtn);
    }

    return bar;
}

function createImageFigure(imageConfig, { className = "scene-figure" } = {}) {
    const figure = document.createElement("figure");
    figure.className = className;

    const frame = document.createElement("div");
    frame.className = "scene-image-frame is-loading";

    const img = document.createElement("img");
    img.src = imageConfig.src;
    img.alt = imageConfig.alt || "";
    img.loading = "eager";
    img.decoding = "async";
    img.style.objectFit = imageConfig.fit === "contain" ? "contain" : "cover";
    img.style.objectPosition = imageConfig.position || "center";

    const fallback = document.createElement("div");
    fallback.className = "scene-image-fallback";
    fallback.hidden = true;

    const fallbackTitle = document.createElement("strong");
    fallbackTitle.textContent = "Ilustração indisponível";

    const fallbackAlt = document.createElement("span");
    fallbackAlt.textContent = imageConfig.alt || imageConfig.src;

    fallback.append(fallbackTitle, fallbackAlt);

    const markLoaded = () => {
        frame.classList.remove("is-loading", "is-error");
        frame.classList.add("is-loaded");
        fallback.hidden = true;
    };

    const markError = () => {
        frame.classList.remove("is-loading", "is-loaded");
        frame.classList.add("is-error");
        img.hidden = true;
        fallback.hidden = false;
    };

    img.addEventListener("load", markLoaded, { once: true });
    img.addEventListener("error", markError, { once: true });

    frame.append(img, fallback);
    figure.appendChild(frame);

    if (img.complete) {
        if (img.naturalWidth > 0) {
            markLoaded();
        } else {
            markError();
        }
    }

    if (imageConfig.caption) {
        const caption = document.createElement("figcaption");
        caption.className = "scene-caption";
        caption.textContent = imageConfig.caption;
        figure.appendChild(caption);
    }

    return figure;
}

function getStatusBarDefinitions(project = game.project) {
    const raw = project?.status_bar;
    if (!raw) return [];
    if (Array.isArray(raw)) return raw;
    if (typeof raw === "object" && raw.enabled !== false && Array.isArray(raw.items)) {
        return raw.items;
    }
    return [];
}

function renderHudStrip(hudStrip, changes) {
    const fragment = document.createDocumentFragment();

    const statusDefs = getStatusBarDefinitions();
    const statusMap = new Map();
    const varChangeMap = new Map();
    const addedItems = new Set();
    const removedItems = [];

    for (const change of changes) {
        if (change.type === "var") {
            varChangeMap.set(change.var, change);
        } else if (change.type === "item_added") {
            addedItems.add(change.item);
        } else if (change.type === "item_removed") {
            removedItems.push(change.item);
        }
    }

    if (statusDefs.length > 0) {
        const bar = document.createElement("aside");
        bar.className = "status-bar";
        bar.setAttribute("role", "region");
        bar.setAttribute("aria-label", "Status da aventura");

        for (const item of statusDefs) {
            if (!item || typeof item.var !== "string" || !item.var) continue;
            statusMap.set(item.var, item);

            const chip = document.createElement("div");
            chip.className = "status-chip";

            const rawVal = game.state?.[item.var];
            const valueText = formatStatusValue(rawVal, item);

            if (typeof rawVal === "number" && typeof item.max === "number" && rawVal <= 1) {
                chip.classList.add("status-chip-low");
            }

            const change = varChangeMap.get(item.var);
            if (change) {
                if (typeof change.diff === "number" && change.diff > 0) {
                    chip.classList.add("stat-changed-up");
                } else if (typeof change.diff === "number" && change.diff < 0) {
                    chip.classList.add("stat-changed-down");
                } else {
                    chip.classList.add("stat-changed");
                }
            }

            if (item.icon) {
                const iconSpan = document.createElement("span");
                iconSpan.className = "status-icon";
                iconSpan.setAttribute("aria-hidden", "true");
                iconSpan.textContent = item.icon;
                chip.appendChild(iconSpan);
            }

            const labelSpan = document.createElement("span");
            labelSpan.className = "status-label";
            labelSpan.textContent = item.label || item.var;

            const valSpan = document.createElement("strong");
            valSpan.className = "status-value";
            valSpan.textContent = valueText;

            chip.append(labelSpan, valSpan);

            if (change && typeof change.diff === "number" && change.diff !== 0) {
                const delta = document.createElement("span");
                delta.className = "status-delta";
                delta.textContent = change.diff > 0 ? `+${change.diff}` : String(change.diff);
                chip.appendChild(delta);
            }

            bar.appendChild(chip);
        }

        fragment.appendChild(bar);
    }

    const inventoryPanel = createInventoryPanel(addedItems);
    if (inventoryPanel) {
        fragment.appendChild(inventoryPanel);
    }

    const consequencePills = [];
    for (const [varName, change] of varChangeMap.entries()) {
        const def = statusMap.get(varName);
        if (!def) continue;
        const label = def.label || varName;
        if (typeof change.diff === "number" && change.diff !== 0) {
            const sign = change.diff > 0 ? "+" : "";
            consequencePills.push({
                text: `${label} ${sign}${change.diff}`,
                tone: change.diff > 0 ? "positive" : "negative",
            });
        } else if (change.after !== undefined) {
            consequencePills.push({
                text: `${label}: ${change.after}`,
                tone: "neutral",
            });
        }
    }

    for (const itemName of addedItems) {
        consequencePills.push({ text: `+ ${itemName}`, tone: "positive" });
    }
    for (const itemName of removedItems) {
        consequencePills.push({ text: `- ${itemName}`, tone: "negative" });
    }

    if (consequencePills.length > 0) {
        const feed = document.createElement("div");
        feed.className = "consequence-feed";
        feed.setAttribute("role", "status");
        feed.setAttribute("aria-live", "polite");

        consequencePills.forEach(pill => {
            const span = document.createElement("span");
            span.className = `consequence-pill consequence-pill-${pill.tone}`;
            span.textContent = pill.text;
            feed.appendChild(span);
        });

        fragment.appendChild(feed);
    }

    hudStrip.replaceChildren(fragment);
}

function formatStatusValue(val, item) {
    if (val === undefined || val === null) return "—";
    const prefix = typeof item.prefix === "string" ? item.prefix : "";
    const suffix = typeof item.suffix === "string" ? item.suffix : "";
    if (typeof val === "number" && typeof item.max === "number") {
        return `${prefix}${val}/${item.max}${suffix}`;
    }
    return `${prefix}${val}${suffix}`;
}

function applySceneTransition(mainEl, footerEl) {
    mainEl.classList.remove("scene-fade");
    footerEl.classList.remove("scene-fade");

    if (game.project?.transitions === false || prefersReducedMotion()) {
        return;
    }

    void mainEl.offsetWidth;
    mainEl.classList.add("scene-fade");
    footerEl.classList.add("scene-fade");
}

function startTypewriter(container, speedMs, onComplete = null) {
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const segments = [];
    let currentNode;
    while ((currentNode = walker.nextNode())) {
        if (currentNode.nodeValue && currentNode.nodeValue.length > 0) {
            segments.push({ node: currentNode, fullText: currentNode.nodeValue });
            currentNode.nodeValue = "";
        }
    }

    if (segments.length === 0) {
        onComplete?.();
        return;
    }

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
        onComplete,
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
    state.onComplete?.();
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

function createInventoryPanel(addedItems = new Set()) {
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
            if (addedItems.has(item)) {
                li.className = "item-added";
            }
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
    ui.hudStrip.replaceChildren();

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

    let toastRegion = shell?.toastRegion || document.getElementById("toast-region");
    if (!toastRegion) {
        const ui = ensureShell();
        toastRegion = ui.toastRegion;
    }

    if (toastTimer !== null) {
        clearTimeout(toastTimer);
        toastTimer = null;
    }

    const toast = document.createElement("div");
    toast.className = "toast-message";
    toast.textContent = message;
    toastRegion.replaceChildren(toast);

    toastTimer = setTimeout(() => {
        if (toastRegion) {
            toastRegion.replaceChildren();
        }
        toastTimer = null;
    }, TOAST_DURATION_MS);
}

export function isModalOpen() {
    return activeModalType !== null;
}

export function closeModal() {
    cancelEndingModalTimer();

    if (activeGraphController) {
        activeGraphController.destroy();
        activeGraphController = null;
    }

    const modalRoot = shell?.modalRoot || document.getElementById("modal-root");
    if (!modalRoot || activeModalType === null) return;

    activeModalType = null;
    modalRoot.hidden = true;
    modalRoot.replaceChildren();

    const trigger = modalTriggerElement;
    modalTriggerElement = null;
    if (trigger && document.body.contains(trigger) && typeof trigger.focus === "function") {
        trigger.focus();
    }
}

function openModal(type, titleText, bodyNode, footerNodes = [], { dialogClass = "" } = {}) {
    cancelEndingModalTimer();

    let modalRoot = shell?.modalRoot || document.getElementById("modal-root");
    if (!modalRoot) {
        const ui = ensureShell();
        modalRoot = ui.modalRoot;
    }

    if (activeModalType === null) {
        modalTriggerElement = document.activeElement;
    }
    activeModalType = type;

    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.dataset.modalBackdrop = "true";

    const dialog = document.createElement("div");
    dialog.className = dialogClass ? `modal-dialog ${dialogClass}` : "modal-dialog";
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
    modalRoot.replaceChildren(backdrop);
    modalRoot.hidden = false;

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

    const canSaveCurrent =
        game.view === "playing" && Boolean(game.actualScreen && game.screens[game.actualScreen]);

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

export function normalizeEnding(screen) {
    if (!screen || !screen.ending) return null;
    const raw =
        typeof screen.ending === "object" && !Array.isArray(screen.ending)
            ? screen.ending
            : {};

    return {
        id:
            typeof raw.id === "string" && raw.id.trim() !== ""
                ? raw.id.trim()
                : screen.id,
        type: typeof raw.type === "string" ? raw.type : "neutral",
        badge: interpolateText(raw.badge ?? "Final Alcançado"),
        title: interpolateText(raw.title ?? screen.title ?? "Fim da Aventura"),
        summary: interpolateText(raw.summary ?? ""),
        stats: Array.isArray(raw.stats) ? raw.stats : null,
    };
}

function collectStoryEndings() {
    const project = game.project ?? {};
    const orderedIds = Array.isArray(project.story_files)
        ? project.story_files
        : Object.keys(game.screens ?? {});
    const seen = new Set();
    const list = [];

    for (const id of orderedIds) {
        const screen = game.screens?.[id];
        if (!screen || seen.has(id)) continue;
        seen.add(id);
        const ending = normalizeEnding(screen);
        if (ending) {
            list.push({
                id: ending.id,
                screenId: screen.id,
                type: ending.type,
                badge: ending.badge,
                title: ending.title,
            });
        }
    }

    return list;
}

export function openEndingModal({ isNewEnding = false } = {}) {
    const screen = game.screens[game.actualScreen];
    const ending = normalizeEnding(screen);
    if (!ending) return;

    const container = document.createElement("div");
    container.className = "ending-modal-content";

    const badgesRow = document.createElement("div");
    badgesRow.className = "ending-badges-row";

    const typeBadge = document.createElement("span");
    typeBadge.className = `ending-badge ending-badge-${ending.type}`;
    typeBadge.textContent = ending.badge;
    badgesRow.appendChild(typeBadge);

    if (isNewEnding) {
        const newTag = document.createElement("span");
        newTag.className = "ending-new-tag";
        newTag.textContent = "Novo final desbloqueado!";
        badgesRow.appendChild(newTag);
    }

    container.appendChild(badgesRow);

    if (ending.summary) {
        const summary = document.createElement("p");
        summary.className = "ending-summary";
        appendFormattedText(summary, ending.summary);
        container.appendChild(summary);
    }

    const statsItems = buildEndingStats(ending);
    if (statsItems.length > 0) {
        const statsGrid = document.createElement("div");
        statsGrid.className = "ending-stats-grid";

        statsItems.forEach(({ label, value }) => {
            const card = document.createElement("div");
            card.className = "ending-stat-card";

            const lbl = document.createElement("span");
            lbl.className = "ending-stat-label";
            lbl.textContent = label;

            const val = document.createElement("strong");
            val.className = "ending-stat-value";
            val.textContent = value;

            card.append(lbl, val);
            statsGrid.appendChild(card);
        });

        container.appendChild(statsGrid);
    }

    const allEndings = collectStoryEndings();
    if (allEndings.length > 0) {
        const unlocked = loadUnlockedEndings(game.project);
        const unlockedCount = allEndings.filter(item => Boolean(unlocked[item.id])).length;
        const pct = Math.round((unlockedCount / allEndings.length) * 100);

        const progressBox = document.createElement("div");
        progressBox.className = "ending-progress-box";

        const progressHeader = document.createElement("div");
        progressHeader.className = "ending-progress-header";

        const progressLabel = document.createElement("span");
        progressLabel.textContent = `Finais descobertos: ${unlockedCount} de ${allEndings.length}`;

        const galleryBtn = document.createElement("button");
        galleryBtn.type = "button";
        galleryBtn.className = "modal-btn";
        galleryBtn.dataset.action = "open-endings";
        galleryBtn.textContent = "Ver coleção";

        progressHeader.append(progressLabel, galleryBtn);

        const track = document.createElement("div");
        track.className = "ending-progress-track";
        const fill = document.createElement("div");
        fill.className = "ending-progress-fill";
        fill.style.width = `${pct}%`;
        track.appendChild(fill);

        progressBox.append(progressHeader, track);
        container.appendChild(progressBox);
    }

    const footerButtons = [];

    const replayBtn = document.createElement("button");
    replayBtn.type = "button";
    replayBtn.className = "modal-btn modal-btn-primary";
    replayBtn.dataset.action = "new-game";
    replayBtn.textContent = "Jogar Novamente";
    footerButtons.push(replayBtn);

    const undoBtn = document.createElement("button");
    undoBtn.type = "button";
    undoBtn.className = "modal-btn";
    undoBtn.dataset.action = "undo";
    undoBtn.disabled = !canUndo();
    undoBtn.textContent = "Desfazer Último Passo";
    footerButtons.push(undoBtn);

    const loadBtn = document.createElement("button");
    loadBtn.type = "button";
    loadBtn.className = "modal-btn";
    loadBtn.dataset.action = "open-saves";
    loadBtn.textContent = "Carregar Save";
    footerButtons.push(loadBtn);

    if (game.project?.show_history !== false) {
        const historyBtn = document.createElement("button");
        historyBtn.type = "button";
        historyBtn.className = "modal-btn";
        historyBtn.dataset.action = "open-history";
        historyBtn.textContent = "Ver Histórico";
        footerButtons.push(historyBtn);
    }

    if (isTitleScreenEnabled(game.project)) {
        const menuBtn = document.createElement("button");
        menuBtn.type = "button";
        menuBtn.className = "modal-btn";
        menuBtn.dataset.action = "open-menu";
        menuBtn.textContent = "Menu Inicial";
        footerButtons.push(menuBtn);
    }

    openModal("ending", ending.title, container, footerButtons, {
        dialogClass: "modal-dialog-ending",
    });
}

function buildEndingStats(ending) {
    const items = [];

    if (Array.isArray(ending.stats) && ending.stats.length > 0) {
        for (const stat of ending.stats) {
            if (!stat || typeof stat !== "object") continue;
            if (typeof stat.var === "string" && stat.var) {
                const rawVal = game.state?.[stat.var];
                items.push({
                    label: stat.label || stat.var,
                    value: rawVal === undefined || rawVal === null ? "—" : String(rawVal),
                });
            } else if (typeof stat.value === "string") {
                items.push({
                    label: stat.label || "Registro",
                    value: interpolateText(stat.value),
                });
            }
        }
        return items;
    }

    const statusDefs = getStatusBarDefinitions();
    for (const def of statusDefs) {
        if (!def?.var) continue;
        items.push({
            label: def.label || def.var,
            value: formatStatusValue(game.state?.[def.var], def),
        });
    }

    if (items.length === 0) {
        items.push({
            label: "Cenas percorridas",
            value: String(Array.isArray(game.history) ? game.history.length : 0),
        });
    }

    items.push({
        label: "Itens carregados",
        value: game.inventory.length > 0 ? String(game.inventory.length) : "Nenhum",
    });

    return items;
}

export function openEndingsGalleryModal() {
    const allEndings = collectStoryEndings();
    const unlocked = loadUnlockedEndings(game.project);
    const unlockedCount = allEndings.filter(item => Boolean(unlocked[item.id])).length;

    const container = document.createElement("div");
    container.className = "endings-gallery";

    const summary = document.createElement("p");
    summary.className = "endings-gallery-summary";
    summary.textContent = `Você descobriu ${unlockedCount} de ${allEndings.length} finais possíveis nesta aventura.`;
    container.appendChild(summary);

    const list = document.createElement("ul");
    list.className = "endings-gallery-list";

    allEndings.forEach(item => {
        const record = unlocked[item.id];
        const li = document.createElement("li");
        li.className = record
            ? "ending-gallery-item is-unlocked"
            : "ending-gallery-item is-locked";

        const top = document.createElement("div");
        top.className = "ending-gallery-top";

        const badge = document.createElement("span");
        badge.className = record
            ? `ending-badge ending-badge-${record.type || item.type}`
            : "ending-badge ending-badge-locked";
        badge.textContent = record ? record.badge || item.badge : "Bloqueado";

        const title = document.createElement("strong");
        title.textContent = record ? record.title || item.title : "???";

        top.append(badge, title);
        li.appendChild(top);

        const desc = document.createElement("p");
        desc.className = "ending-gallery-desc";
        desc.textContent = record
            ? record.summary || "Final alcançado."
            : "Explore outros caminhos e escolhas para revelar este desfecho.";
        li.appendChild(desc);

        if (record?.unlockedAt) {
            const meta = document.createElement("span");
            meta.className = "save-card-meta";
            meta.textContent = `Descoberto em ${formatTimestamp(record.unlockedAt)}`;
            li.appendChild(meta);
        }

        list.appendChild(li);
    });

    container.appendChild(list);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "modal-btn";
    closeBtn.dataset.action = "close-modal";
    closeBtn.textContent = "Fechar";

    openModal("endings", "Finais Desbloqueados", container, [closeBtn]);
}

export function openAboutModal() {
    const project = game.project ?? {};
    const ts =
        project.title_screen && typeof project.title_screen === "object"
            ? project.title_screen
            : {};

    const container = document.createElement("div");
    container.className = "about-modal-content";

    const synopsis = ts.synopsis ?? project.synopsis;
    if (synopsis) {
        const section = document.createElement("div");
        section.className = "about-section";

        const h3 = document.createElement("h3");
        h3.textContent = "Sobre a Aventura";
        section.appendChild(h3);

        normalizeParagraphs(synopsis).forEach(para => {
            const p = document.createElement("p");
            appendFormattedText(p, para);
            section.appendChild(p);
        });
        container.appendChild(section);
    }

    const controlsSection = document.createElement("div");
    controlsSection.className = "about-section";

    const controlsTitle = document.createElement("h3");
    controlsTitle.textContent = "Controles e Atalhos";
    controlsSection.appendChild(controlsTitle);

    const list = document.createElement("ul");
    list.className = "controls-list";

    const shortcuts = [
        ["1 – 9", "Selecionar a opção numerada correspondente"],
        ["Setas", "Navegar entre as opções disponíveis"],
        ["Espaço / Enter", "Concluir o efeito de digitação imediatamente"],
        ["Ctrl + Z", "Desfazer o último passo (quando permitido)"],
        ["Ctrl + Shift + D", "Abrir/fechar Inspetor Debug"],
        ["Esc", "Fechar janelas modais ou concluir digitação"],
    ];

    shortcuts.forEach(([key, desc]) => {
        const li = document.createElement("li");
        const kbd = document.createElement("kbd");
        kbd.className = "option-key";
        kbd.textContent = key;

        const span = document.createElement("span");
        span.textContent = desc;

        li.append(kbd, span);
        list.appendChild(li);
    });

    controlsSection.appendChild(list);
    container.appendChild(controlsSection);

    const credits = ts.credits ?? project.credits;
    if (credits) {
        const p = document.createElement("p");
        p.className = "about-credits";
        p.textContent = credits;
        container.appendChild(p);
    }

    const studioRow = document.createElement("div");
    studioRow.className = "about-studio-row";

    const studioLink = document.createElement("a");
    studioLink.href = "./studio.html";
    studioLink.target = "_blank";
    studioLink.rel = "noopener";
    studioLink.className = "modal-btn";
    studioLink.textContent = "Abrir AdventureForge Studio";
    studioRow.appendChild(studioLink);
    container.appendChild(studioRow);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "modal-btn";
    closeBtn.dataset.action = "close-modal";
    closeBtn.textContent = "Fechar";

    openModal("about", "Sobre e Controles", container, [closeBtn]);
}

export function openSettingsModal() {
    const prefs = game.preferences ?? getDefaultReadingPreferences();
    const effectiveTw = resolveEffectiveTypewriter(
        game.screens[game.actualScreen],
        game.project
    );
    const currentVolumePct = Math.round(getVolume() * 100);

    const container = document.createElement("div");
    container.className = "settings-panel";

    // Font Size Group
    const fontGroup = document.createElement("div");
    fontGroup.className = "settings-group";

    const fontLabel = document.createElement("span");
    fontLabel.className = "settings-label";
    fontLabel.textContent = "Tamanho do texto narrativo";

    const fontButtons = document.createElement("div");
    fontButtons.className = "segmented-control";
    [
        { key: "sm", label: "Pequeno" },
        { key: "md", label: "Médio" },
        { key: "lg", label: "Grande" },
        { key: "xl", label: "Extra" },
    ].forEach(opt => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "segmented-btn";
        btn.dataset.action = "set-font-size";
        btn.dataset.value = opt.key;
        btn.setAttribute("aria-pressed", String(prefs.fontSize === opt.key));
        btn.textContent = opt.label;
        fontButtons.appendChild(btn);
    });

    fontGroup.append(fontLabel, fontButtons);
    container.appendChild(fontGroup);

    // Typewriter Group
    const twGroup = document.createElement("div");
    twGroup.className = "settings-group";

    const twLabel = document.createElement("span");
    twLabel.className = "settings-label";
    twLabel.textContent = "Efeito de digitação (Typewriter)";

    const twToggleLabel = document.createElement("label");
    twToggleLabel.className = "settings-checkbox-row";

    const twCheckbox = document.createElement("input");
    twCheckbox.type = "checkbox";
    twCheckbox.dataset.pref = "typewriter-enabled";
    twCheckbox.checked =
        typeof prefs.typewriterEnabled === "boolean"
            ? prefs.typewriterEnabled
            : effectiveTw.enabled;

    const twCheckText = document.createElement("span");
    twCheckText.textContent = "Ativar animação de digitação nas cenas";

    twToggleLabel.append(twCheckbox, twCheckText);

    const speedButtons = document.createElement("div");
    speedButtons.className = "segmented-control";
    [
        { key: "slow", label: "Lento" },
        { key: "normal", label: "Normal" },
        { key: "fast", label: "Rápido" },
    ].forEach(opt => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "segmented-btn";
        btn.dataset.action = "set-typewriter-speed";
        btn.dataset.value = opt.key;
        btn.setAttribute("aria-pressed", String(prefs.typewriterSpeed === opt.key));
        btn.textContent = opt.label;
        speedButtons.appendChild(btn);
    });

    twGroup.append(twLabel, twToggleLabel, speedButtons);
    container.appendChild(twGroup);

    // Audio Group
    const audioGroup = document.createElement("div");
    audioGroup.className = "settings-group";

    const audioLabel = document.createElement("span");
    audioLabel.className = "settings-label";
    audioLabel.textContent = "Áudio e Volume";

    const volumeRow = document.createElement("div");
    volumeRow.className = "volume-slider-row";

    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = "0";
    slider.max = "100";
    slider.step = "5";
    slider.value = String(currentVolumePct);
    slider.dataset.pref = "volume";
    slider.setAttribute("aria-label", "Volume do áudio");

    const volumeVal = document.createElement("span");
    volumeVal.className = "volume-value-label";
    volumeVal.id = "settings-volume-value";
    volumeVal.textContent = `${currentVolumePct}%`;

    const muteBtn = document.createElement("button");
    muteBtn.type = "button";
    muteBtn.className = "modal-btn";
    muteBtn.dataset.action = "toggle-mute";
    muteBtn.textContent = game.audioMuted ? "Ativar Som" : "Silenciar";

    volumeRow.append(slider, volumeVal, muteBtn);
    audioGroup.append(audioLabel, volumeRow);

    if (game.audioAutoplayBlocked && !game.audioMuted) {
        const unlockRow = document.createElement("div");
        unlockRow.className = "settings-autoplay-note";

        const noteText = document.createElement("span");
        noteText.textContent = "Trilha aguardando interação para iniciar.";

        const unlockBtn = document.createElement("button");
        unlockBtn.type = "button";
        unlockBtn.className = "modal-btn modal-btn-primary";
        unlockBtn.dataset.action = "unlock-audio";
        unlockBtn.textContent = "Ativar som agora";

        unlockRow.append(noteText, unlockBtn);
        audioGroup.appendChild(unlockRow);
    }

    container.appendChild(audioGroup);

    // Theme Group
    if (game.project?.theme?.allow_toggle !== false) {
        const themeGroup = document.createElement("div");
        themeGroup.className = "settings-group";

        const themeLabel = document.createElement("span");
        themeLabel.className = "settings-label";
        themeLabel.textContent = "Tema Visual";

        const themeButtons = document.createElement("div");
        themeButtons.className = "segmented-control";
        [
            { key: "light", label: "Claro" },
            { key: "dark", label: "Escuro" },
        ].forEach(opt => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "segmented-btn";
            btn.dataset.action = "set-theme-mode";
            btn.dataset.value = opt.key;
            btn.setAttribute("aria-pressed", String(game.themeMode === opt.key));
            btn.textContent = opt.label;
            themeButtons.appendChild(btn);
        });

        themeGroup.append(themeLabel, themeButtons);
        container.appendChild(themeGroup);
    }

    // Forge Authoring Tools Group
    const forgeGroup = document.createElement("div");
    forgeGroup.className = "settings-group";

    const forgeLabel = document.createElement("span");
    forgeLabel.className = "settings-label";
    forgeLabel.textContent = "Ferramentas de Autoria (Forge)";

    const forgeActions = document.createElement("div");
    forgeActions.className = "settings-forge-actions";

    const debugBtn = document.createElement("button");
    debugBtn.type = "button";
    debugBtn.className = "modal-btn";
    debugBtn.dataset.action = "toggle-debug";
    debugBtn.textContent = isDebugOpen() ? "Fechar Inspetor Debug" : "Abrir Inspetor Debug";

    const graphBtn = document.createElement("button");
    graphBtn.type = "button";
    graphBtn.className = "modal-btn";
    graphBtn.dataset.action = "open-graph";
    graphBtn.textContent = "Mapa em Grafo";

    const studioLink = document.createElement("a");
    studioLink.href = "./studio.html";
    studioLink.target = "_blank";
    studioLink.rel = "noopener";
    studioLink.className = "modal-btn";
    studioLink.textContent = "AdventureForge Studio";

    forgeActions.append(debugBtn, graphBtn, studioLink);
    forgeGroup.append(forgeLabel, forgeActions);
    container.appendChild(forgeGroup);

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "modal-btn";
    resetBtn.dataset.action = "reset-prefs";
    resetBtn.textContent = "Restaurar padrões";

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "modal-btn modal-btn-primary";
    closeBtn.dataset.action = "close-modal";
    closeBtn.textContent = "Concluir";

    openModal("settings", "Preferências de Leitura e Áudio", container, [resetBtn, closeBtn]);
}

export function openGraphModal({ onJumpToScreen = null } = {}) {
    const container = document.createElement("div");
    container.className = "graph-modal-host";

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "modal-btn";
    closeBtn.dataset.action = "close-modal";
    closeBtn.textContent = "Fechar";

    openModal("graph", "Mapa da História (Grafo)", container, [closeBtn], {
        dialogClass: "modal-dialog-wide",
    });

    activeGraphController = renderStoryGraph(container, {
        project: game.project,
        screens: game.screens,
        currentScreenId: game.view === "playing" ? game.actualScreen : null,
        selectedScreenId: game.actualScreen || game.project?.start_screen_id,
        mode: "player",
        onActionNode: screenId => {
            closeModal();
            onJumpToScreen?.(screenId);
        },
    });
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
