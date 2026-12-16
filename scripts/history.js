import { game } from "./main.js";
import { interpolateText } from "./state.js";

const MAX_HISTORY_ENTRIES = 200;
const MAX_UNDO_STEPS = 50;
const MAX_EXCERPT_LENGTH = 140;

export function initHistory() {
    game.history = [];
    game.undoStack = [];
}

export function isUndoAllowed() {
    return game.project?.allow_undo !== false;
}

export function canUndo() {
    return isUndoAllowed() && Array.isArray(game.undoStack) && game.undoStack.length > 0;
}

export function pushUndoSnapshot() {
    if (!isUndoAllowed() || !game.actualScreen) return;

    if (!Array.isArray(game.undoStack)) {
        game.undoStack = [];
    }

    game.undoStack.push({
        actualScreen: game.actualScreen,
        state: structuredClone(game.state ?? {}),
        inventory: Array.isArray(game.inventory) ? [...game.inventory] : [],
        historyLength: Array.isArray(game.history) ? game.history.length : 0,
    });

    if (game.undoStack.length > MAX_UNDO_STEPS) {
        game.undoStack.shift();
    }
}

export function popUndoSnapshot() {
    if (!canUndo()) return null;

    const snapshot = game.undoStack.pop();
    if (!snapshot || typeof snapshot.actualScreen !== "string") return null;

    game.actualScreen = snapshot.actualScreen;
    game.state = structuredClone(snapshot.state ?? {});
    game.inventory = Array.isArray(snapshot.inventory) ? [...snapshot.inventory] : [];

    if (Array.isArray(game.history) && typeof snapshot.historyLength === "number") {
        game.history = game.history.slice(0, Math.max(0, snapshot.historyLength));
    }

    return snapshot;
}

export function recordHistoryStep({ screenId, choiceText = null, fromScreenId = null }) {
    if (!screenId) return;

    if (!Array.isArray(game.history)) {
        game.history = [];
    }

    const screen = game.screens[screenId];
    const screenTitle = screen
        ? interpolateText(screen.title ?? screenId)
        : String(screenId);
    const excerpt = screen ? extractPlainExcerpt(screen.text) : "";
    const prevStep = game.history[game.history.length - 1]?.step ?? 0;

    game.history.push({
        step: prevStep + 1,
        screenId,
        screenTitle,
        fromScreenId,
        choiceText: choiceText ? String(choiceText) : null,
        excerpt,
        timestamp: new Date().toISOString(),
    });

    if (game.history.length > MAX_HISTORY_ENTRIES) {
        game.history.shift();
    }
}

function extractPlainExcerpt(text) {
    let firstParagraph = "";
    if (Array.isArray(text)) {
        firstParagraph = text.find(item => typeof item === "string" && item.trim() !== "") ?? "";
    } else if (typeof text === "string") {
        firstParagraph = text.split(/\r?\n\s*\r?\n/)[0] ?? "";
    }

    if (!firstParagraph) return "";

    const plain = interpolateText(firstParagraph)
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/\*([^*]+)\*/g, "$1")
        .replace(/`([^`]+)`/g, "$1")
        .replace(/\s+/g, " ")
        .trim();

    if (plain.length <= MAX_EXCERPT_LENGTH) {
        return plain;
    }
    return `${plain.slice(0, MAX_EXCERPT_LENGTH - 1).trimEnd()}…`;
}
