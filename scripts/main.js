import {
    applySceneAudio,
    playSfx,
    resetAudioForProject,
    setAudioStateListener,
    setBgm,
    setVolume,
    toggleMute,
    unlockAudio,
} from "./audio.js";
import {
    initDebugMode,
    setDebugHandlers,
    syncDebugPanel,
    toggleDebugPanel,
} from "./debug.js";
import { setupEvents } from "./events.js";
import {
    initHistory,
    popUndoSnapshot,
    pushUndoSnapshot,
    recordHistoryStep,
} from "./history.js";
import {
    resetReadingPreferences,
    updatePreferences,
} from "./preferences.js";
import {
    closeModal,
    isModalOpen,
    isTitleScreenEnabled,
    openGraphModal,
    openSavesModal,
    openSettingsModal,
    refreshAudioIndicators,
    refreshToolbar,
    render,
    renderLoadError,
    renderLoading,
    renderTitleScreen,
    showToast,
} from "./render.js";
import { initLoadedProject, projectSetup } from "./setup.js";
import { applyEffects, resetState } from "./state.js";
import {
    clearAutoSave,
    deleteSlot,
    hasAutoSaveProgress,
    loadAutoSave,
    loadFromSlot,
    recordUnlockedEnding,
    saveToAutoSave,
    saveToSlot,
    setStorageMemoryOnly,
} from "./storage.js";
import { setThemeMode, toggleTheme } from "./theme.js";

export const game = {
    screens: {},
    project: {},
    actualScreen: null,
    view: "loading",
    state: {},
    inventory: [],
    history: [],
    undoStack: [],
    themeMode: "light",
    audioMuted: false,
    audioVolume: 0.6,
    audioAutoplayBlocked: false,
    debugEnabled: false,
    debugOpen: false,
    previewMode: false,
    validationReport: null,
    preferences: {
        fontSize: "md",
        typewriterEnabled: null,
        typewriterSpeed: "normal",
    },
};

function containsResetEffect(effects) {
    if (!effects) return false;
    const list = Array.isArray(effects) ? effects : [effects];
    return list.some(effect => effect && typeof effect === "object" && effect.op === "reset");
}

function normalizeNavOptions(navOptions) {
    if (!navOptions) {
        return { optionEffects: null, optionText: null, optionSfx: null };
    }
    if (Array.isArray(navOptions)) {
        return { optionEffects: navOptions, optionText: null, optionSfx: null };
    }
    if (typeof navOptions === "object") {
        return {
            optionEffects: navOptions.optionEffects ?? null,
            optionText: navOptions.optionText ?? null,
            optionSfx: navOptions.optionSfx ?? null,
        };
    }
    return { optionEffects: null, optionText: null, optionSfx: null };
}

export function showTitleScreen() {
    const titleBgm = game.project?.title_screen?.bgm ?? game.project?.audio?.bgm;
    if (typeof titleBgm === "string" && titleBgm.trim() !== "") {
        setBgm(titleBgm);
    }
    renderTitleScreen();
    syncDebugPanel();
}

export function continueGame() {
    const autoSave = loadAutoSave();
    if (autoSave && game.screens[autoSave.actualScreen]) {
        restoreSaveData(autoSave, {
            label: hasAutoSaveProgress(autoSave, game.project)
                ? "Progresso restaurado."
                : null,
        });
        return;
    }
    startNewGame({ announce: false });
}

export function navigateTo(screenID, navOptions = null) {
    const { optionEffects, optionText, optionSfx } = normalizeNavOptions(navOptions);
    const previousScreenId = game.actualScreen;
    const targetScreen = game.screens[screenID];
    const hasReset =
        containsResetEffect(optionEffects) || containsResetEffect(targetScreen?.effects);

    if (optionSfx) {
        playSfx(optionSfx);
    }

    let changes = [];

    if (hasReset) {
        if (optionEffects) {
            applyEffects(optionEffects);
        }
        if (targetScreen?.effects) {
            applyEffects(targetScreen.effects);
        }
        initHistory();
        resetAudioForProject(game.project);
        if (targetScreen) {
            recordHistoryStep({ screenId: screenID });
        }
    } else {
        if (previousScreenId && game.screens[previousScreenId]) {
            pushUndoSnapshot();
        }
        if (optionEffects) {
            changes = changes.concat(applyEffects(optionEffects));
        }
        if (targetScreen?.effects) {
            changes = changes.concat(applyEffects(targetScreen.effects));
        }
        if (targetScreen) {
            recordHistoryStep({
                screenId: screenID,
                choiceText: optionText,
                fromScreenId: previousScreenId,
            });
        }
    }

    let isNewEnding = false;
    if (targetScreen?.ending) {
        const endingRecord = recordUnlockedEnding(targetScreen, game.project);
        isNewEnding = Boolean(endingRecord?.isNew);
    }

    applySceneAudio(targetScreen, { playSfx: true });
    render(screenID, {
        changes,
        autoOpenEnding: Boolean(targetScreen?.ending),
        isNewEnding,
    });

    if (targetScreen) {
        saveToAutoSave();
    }
    syncDebugPanel();
}

export function jumpToScreen(screenId, { applyEffects: shouldApply = false } = {}) {
    const targetScreen = game.screens?.[screenId];
    if (!targetScreen) {
        showToast(`Cena "${screenId}" não encontrada.`);
        return false;
    }

    const previousScreenId = game.actualScreen;
    if (game.view === "playing" && previousScreenId && game.screens[previousScreenId]) {
        pushUndoSnapshot();
    }

    let changes = [];
    if (shouldApply && targetScreen.effects) {
        changes = applyEffects(targetScreen.effects);
    }

    recordHistoryStep({
        screenId,
        choiceText: "[Debug] Salto direto",
        fromScreenId: previousScreenId,
    });

    applySceneAudio(targetScreen, { playSfx: false });
    render(screenId, { typewriter: false, changes });
    saveToAutoSave();
    syncDebugPanel();
    return true;
}

export function refreshAfterDebugMutation() {
    if (game.view === "playing" && game.actualScreen && game.screens[game.actualScreen]) {
        render(game.actualScreen, { typewriter: false, focusMain: false });
        saveToAutoSave();
    }
    syncDebugPanel();
}

export function startNewGame({ announce = false } = {}) {
    resetState();
    initHistory();
    resetAudioForProject(game.project);

    const startId = game.project.start_screen_id;
    const startScreen = game.screens[startId];

    let changes = [];
    if (startScreen?.effects) {
        changes = applyEffects(startScreen.effects);
    }

    game.actualScreen = startId;
    if (startScreen) {
        recordHistoryStep({ screenId: startId });
    }

    applySceneAudio(startScreen, { playSfx: announce });
    render(startId, { typewriter: true, changes });

    if (startScreen) {
        saveToAutoSave();
    }
    if (announce) {
        showToast("História reiniciada.");
    }
    syncDebugPanel();
}

export function restoreSaveData(saveData, { label = null } = {}) {
    if (!saveData || typeof saveData.actualScreen !== "string" || !game.screens[saveData.actualScreen]) {
        startNewGame({ announce: false });
        showToast("Save incompatível com a versão atual da história. Iniciando novo jogo.");
        return false;
    }

    game.state =
        saveData.state && typeof saveData.state === "object" && !Array.isArray(saveData.state)
            ? structuredClone(saveData.state)
            : {};
    game.inventory = Array.isArray(saveData.inventory) ? [...saveData.inventory] : [];
    game.history = Array.isArray(saveData.history) ? structuredClone(saveData.history) : [];
    game.undoStack = Array.isArray(saveData.undoStack) ? structuredClone(saveData.undoStack) : [];
    game.actualScreen = saveData.actualScreen;

    if (game.history.length === 0) {
        recordHistoryStep({ screenId: game.actualScreen });
    }

    resetAudioForProject(game.project);
    applySceneAudio(game.screens[game.actualScreen], { playSfx: false });
    render(game.actualScreen, { typewriter: false });
    saveToAutoSave();

    if (label) {
        showToast(label);
    }
    syncDebugPanel();
    return true;
}

export function undoLastStep() {
    const snapshot = popUndoSnapshot();
    if (!snapshot) return false;

    applySceneAudio(game.screens[game.actualScreen], { playSfx: false });
    render(game.actualScreen, { typewriter: false });
    saveToAutoSave();
    syncDebugPanel();
    showToast("Último passo desfeito.");
    return true;
}

export function restartGame() {
    clearAutoSave();
    startNewGame({ announce: true });
}

function handleSaveSlot(slot) {
    const saved = saveToSlot(slot);
    if (!saved) {
        showToast("Não foi possível salvar neste slot.");
        return;
    }
    openSavesModal();
    showToast(`Progresso salvo no Slot ${slot}.`);
}

function handleLoadSlot(slotKey) {
    const isAuto = slotKey === "autosave";
    const data = isAuto ? loadAutoSave() : loadFromSlot(Number(slotKey));
    if (!data) {
        showToast("Nenhum progresso encontrado neste slot.");
        return;
    }
    closeModal();
    restoreSaveData(data, {
        label: isAuto ? "Salvamento automático carregado." : `Progresso carregado do Slot ${slotKey}.`,
    });
}

function handleDeleteSlot(slot) {
    if (deleteSlot(slot)) {
        openSavesModal();
        showToast(`Slot ${slot} apagado.`);
    }
}

function handleToggleTheme() {
    const mode = toggleTheme();
    if (game.view === "title") {
        renderTitleScreen();
    } else {
        refreshToolbar();
    }
    showToast(mode === "dark" ? "Tema escuro ativado." : "Tema claro ativado.");
}

function handleSetThemeMode(mode) {
    const applied = setThemeMode(mode);
    if (game.view === "title") {
        renderTitleScreen();
    } else {
        refreshToolbar();
    }
    if (isModalOpen()) {
        openSettingsModal();
    }
    showToast(applied === "dark" ? "Tema escuro ativado." : "Tema claro ativado.");
}

function handleToggleMute() {
    const isMuted = toggleMute();
    if (game.view === "title") {
        renderTitleScreen();
    } else {
        refreshToolbar();
    }
    if (isModalOpen()) {
        openSettingsModal();
    }
    showToast(isMuted ? "Áudio silenciado." : "Áudio ativado.");
}

function handleUnlockAudio() {
    unlockAudio();
    refreshAudioIndicators();
    if (isModalOpen()) {
        openSettingsModal();
    }
    showToast("Áudio ativado.");
}

function handleSetFontSize(fontSize) {
    updatePreferences({ fontSize });
    if (isModalOpen()) {
        openSettingsModal();
    }
}

function handleSetTypewriterEnabled(enabled) {
    updatePreferences({ typewriterEnabled: Boolean(enabled) });
}

function handleSetTypewriterSpeed(typewriterSpeed) {
    updatePreferences({ typewriterSpeed });
    if (isModalOpen()) {
        openSettingsModal();
    }
}

function handleSetVolume(vol) {
    setVolume(vol);
}

function handleResetPreferences() {
    resetReadingPreferences();
    if (isModalOpen()) {
        openSettingsModal();
    }
    showToast("Preferências de leitura restauradas.");
}

setAudioStateListener(() => {
    refreshAudioIndicators();
});

function handleOpenGraph() {
    openGraphModal({
        onJumpToScreen: screenId => jumpToScreen(screenId, { applyEffects: false }),
    });
}

function handleToggleDebug() {
    const isOpen = toggleDebugPanel();
    showToast(isOpen ? "Inspetor Debug aberto." : "Inspetor Debug fechado.");
}

setDebugHandlers({
    onJumpToScreen: (screenId, opts) => jumpToScreen(screenId, opts),
    onStateMutated: refreshAfterDebugMutation,
    onOpenGraph: handleOpenGraph,
    onToggleChrome: () => {
        if (game.view === "title") {
            renderTitleScreen();
        } else if (game.view === "playing") {
            refreshToolbar();
        }
    },
});

setupEvents({
    onNavigate: navigateTo,
    onOpenMenu: showTitleScreen,
    onContinueGame: continueGame,
    onNewGame: () => startNewGame({ announce: false }),
    onUndo: undoLastStep,
    onRestart: restartGame,
    onSaveSlot: handleSaveSlot,
    onLoadSlot: handleLoadSlot,
    onDeleteSlot: handleDeleteSlot,
    onToggleTheme: handleToggleTheme,
    onSetThemeMode: handleSetThemeMode,
    onToggleMute: handleToggleMute,
    onUnlockAudio: handleUnlockAudio,
    onSetFontSize: handleSetFontSize,
    onSetTypewriterEnabled: handleSetTypewriterEnabled,
    onSetTypewriterSpeed: handleSetTypewriterSpeed,
    onSetVolume: handleSetVolume,
    onResetPreferences: handleResetPreferences,
    onToggleDebug: handleToggleDebug,
    onOpenGraph: handleOpenGraph,
});

function startFromLoadedProject({ startScreenId = null, showTitle = false } = {}) {
    initDebugMode(game.project);

    if (showTitle && isTitleScreenEnabled(game.project)) {
        showTitleScreen();
        return;
    }

    if (startScreenId && game.screens[startScreenId]) {
        resetState();
        initHistory();
        resetAudioForProject(game.project);
        const target = game.screens[startScreenId];
        const changes = target?.effects ? applyEffects(target.effects) : [];
        game.actualScreen = startScreenId;
        recordHistoryStep({ screenId: startScreenId });
        applySceneAudio(target, { playSfx: false });
        render(startScreenId, { typewriter: false, changes });
        syncDebugPanel();
        return;
    }

    if (isTitleScreenEnabled(game.project)) {
        showTitleScreen();
        return;
    }

    if (game.project.autosave !== false) {
        const autoSave = loadAutoSave();
        if (autoSave && game.screens[autoSave.actualScreen]) {
            const hasProgress = hasAutoSaveProgress(autoSave, game.project);
            restoreSaveData(autoSave, {
                label: hasProgress ? "Progresso restaurado automaticamente." : null,
            });
            return;
        }
    }
    startNewGame({ announce: false });
}

const isStudioPreview =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("preview") === "studio";

if (isStudioPreview) {
    setStorageMemoryOnly(true);
    game.previewMode = true;
    renderLoading("Aguardando dados do AdventureForge Studio...");

    let fallbackTimer = null;

    window.addEventListener("message", event => {
        if (event.origin !== window.location.origin) return;
        const payload = event.data;
        if (!payload || typeof payload !== "object") return;

        if (payload.type === "af-preview-load" && payload.project && payload.screens) {
            if (fallbackTimer !== null) {
                clearTimeout(fallbackTimer);
                fallbackTimer = null;
            }
            const entries = Object.entries(payload.screens).map(([id, screen]) => ({
                file: id,
                screen,
            }));
            initLoadedProject(payload.project, entries);
            startFromLoadedProject({
                startScreenId: payload.startScreenId || null,
                showTitle: Boolean(payload.showTitle),
            });
        } else if (payload.type === "af-preview-toggle-debug") {
            handleToggleDebug();
        }
    });

    if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: "af-preview-ready" }, window.location.origin);
        fallbackTimer = setTimeout(() => {
            fallbackTimer = null;
            if (!game.project?.story_files) {
                projectSetup()
                    .then(() => startFromLoadedProject())
                    .catch(error => renderLoadError(error));
            }
        }, 1500);
    } else {
        projectSetup()
            .then(() => startFromLoadedProject())
            .catch(error => renderLoadError(error));
    }
} else {
    renderLoading("Carregando aventura...");

    projectSetup()
        .then(() => startFromLoadedProject())
        .catch(error => {
            console.error("Falha ao inicializar o jogo:", error);
            renderLoadError(error);
        });
}
