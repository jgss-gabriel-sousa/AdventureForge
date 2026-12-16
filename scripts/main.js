import { applySceneAudio, playSfx, resetAudioForProject, toggleMute } from "./audio.js";
import { setupEvents } from "./events.js";
import {
    initHistory,
    popUndoSnapshot,
    pushUndoSnapshot,
    recordHistoryStep,
} from "./history.js";
import {
    closeModal,
    openSavesModal,
    refreshToolbar,
    render,
    showToast,
} from "./render.js";
import { projectSetup } from "./setup.js";
import { applyEffects, resetState } from "./state.js";
import {
    clearAutoSave,
    deleteSlot,
    loadAutoSave,
    loadFromSlot,
    saveToAutoSave,
    saveToSlot,
} from "./storage.js";
import { toggleTheme } from "./theme.js";

export const game = {
    screens: {},
    project: {},
    actualScreen: null,
    state: {},
    inventory: [],
    history: [],
    undoStack: [],
    themeMode: "light",
    audioMuted: false,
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

export function navigateTo(screenID, navOptions = null) {
    const { optionEffects, optionText, optionSfx } = normalizeNavOptions(navOptions);
    const previousScreenId = game.actualScreen;
    const targetScreen = game.screens[screenID];
    const hasReset =
        containsResetEffect(optionEffects) || containsResetEffect(targetScreen?.effects);

    if (optionSfx) {
        playSfx(optionSfx);
    }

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
            applyEffects(optionEffects);
        }
        if (targetScreen?.effects) {
            applyEffects(targetScreen.effects);
        }
        if (targetScreen) {
            recordHistoryStep({
                screenId: screenID,
                choiceText: optionText,
                fromScreenId: previousScreenId,
            });
        }
    }

    applySceneAudio(targetScreen, { playSfx: true });
    render(screenID);

    if (targetScreen) {
        saveToAutoSave();
    }
}

export function startNewGame({ announce = false } = {}) {
    resetState();
    initHistory();
    resetAudioForProject(game.project);

    const startId = game.project.start_screen_id;
    const startScreen = game.screens[startId];

    if (startScreen?.effects) {
        applyEffects(startScreen.effects);
    }

    game.actualScreen = startId;
    if (startScreen) {
        recordHistoryStep({ screenId: startId });
    }

    applySceneAudio(startScreen, { playSfx: announce });
    render(startId, { typewriter: true });

    if (startScreen) {
        saveToAutoSave();
    }
    if (announce) {
        showToast("História reiniciada.");
    }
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
    return true;
}

export function undoLastStep() {
    const snapshot = popUndoSnapshot();
    if (!snapshot) return false;

    applySceneAudio(game.screens[game.actualScreen], { playSfx: false });
    render(game.actualScreen, { typewriter: false });
    saveToAutoSave();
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
    refreshToolbar();
    showToast(mode === "dark" ? "Tema escuro ativado." : "Tema claro ativado.");
}

function handleToggleMute() {
    const isMuted = toggleMute();
    refreshToolbar();
    showToast(isMuted ? "Áudio silenciado." : "Áudio ativado.");
}

setupEvents({
    onNavigate: navigateTo,
    onUndo: undoLastStep,
    onRestart: restartGame,
    onSaveSlot: handleSaveSlot,
    onLoadSlot: handleLoadSlot,
    onDeleteSlot: handleDeleteSlot,
    onToggleTheme: handleToggleTheme,
    onToggleMute: handleToggleMute,
});

projectSetup()
    .then(() => {
        if (game.project.autosave !== false) {
            const autoSave = loadAutoSave();
            if (autoSave && game.screens[autoSave.actualScreen]) {
                const hasProgress =
                    (Array.isArray(autoSave.history) && autoSave.history.length > 1) ||
                    (Array.isArray(autoSave.undoStack) && autoSave.undoStack.length > 0);
                restoreSaveData(autoSave, {
                    label: hasProgress ? "Progresso restaurado automaticamente." : null,
                });
                return;
            }
        }
        startNewGame({ announce: false });
    })
    .catch(error => {
        console.error("Falha ao inicializar o jogo:", error);
    });
