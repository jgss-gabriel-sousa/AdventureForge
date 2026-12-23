import { game } from "./main.js";
import { interpolateText } from "./state.js";

const SAVE_VERSION = 1;
const DEFAULT_SAVE_SLOTS = 3;
const MIN_SAVE_SLOTS = 1;
const MAX_SAVE_SLOTS = 10;

const memoryFallback = new Map();
let memoryOnly = false;

export function setStorageMemoryOnly(enabled) {
    memoryOnly = Boolean(enabled);
}

export function isStorageMemoryOnly() {
    return memoryOnly;
}

function slugify(value) {
    const normalized = String(value || "default")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
    return normalized || "default";
}

export function getProjectStoragePrefix(project = game.project) {
    const rawId = project?.id || project?.title || "default";
    return `adventureforge:${slugify(rawId)}`;
}

function safeGet(key) {
    if (!memoryOnly) {
        try {
            if (typeof window !== "undefined" && window.localStorage) {
                const value = window.localStorage.getItem(key);
                if (value !== null) return value;
            }
        } catch {
            // Fallback to in-memory storage when localStorage is unavailable.
        }
    }
    return memoryFallback.has(key) ? memoryFallback.get(key) : null;
}

function safeSet(key, value) {
    memoryFallback.set(key, value);
    if (memoryOnly) {
        return true;
    }
    try {
        if (typeof window !== "undefined" && window.localStorage) {
            window.localStorage.setItem(key, value);
            return true;
        }
    } catch (error) {
        console.warn("[AdventureForge Storage] Falha ao gravar no localStorage:", error);
    }
    return false;
}

function safeRemove(key) {
    memoryFallback.delete(key);
    if (memoryOnly) {
        return;
    }
    try {
        if (typeof window !== "undefined" && window.localStorage) {
            window.localStorage.removeItem(key);
        }
    } catch (error) {
        console.warn("[AdventureForge Storage] Falha ao remover do localStorage:", error);
    }
}

function parseJson(raw) {
    if (typeof raw !== "string" || raw.trim() === "") return null;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

function isValidSavePayload(data) {
    return (
        data !== null &&
        typeof data === "object" &&
        !Array.isArray(data) &&
        typeof data.actualScreen === "string" &&
        data.actualScreen.trim() !== ""
    );
}

export function getSaveSlotCount(project = game.project) {
    const configured = project?.save_slots;
    if (typeof configured === "number" && Number.isInteger(configured)) {
        return Math.min(MAX_SAVE_SLOTS, Math.max(MIN_SAVE_SLOTS, configured));
    }
    return DEFAULT_SAVE_SLOTS;
}

export function buildSavePayload() {
    const currentScreen = game.screens[game.actualScreen];
    const screenTitle = currentScreen
        ? interpolateText(currentScreen.title ?? game.actualScreen)
        : String(game.actualScreen ?? "");

    return {
        version: SAVE_VERSION,
        savedAt: new Date().toISOString(),
        actualScreen: game.actualScreen,
        screenTitle,
        steps: Array.isArray(game.history) ? game.history.length : 0,
        state: structuredClone(game.state ?? {}),
        inventory: Array.isArray(game.inventory) ? [...game.inventory] : [],
        history: Array.isArray(game.history) ? structuredClone(game.history) : [],
        undoStack: Array.isArray(game.undoStack) ? structuredClone(game.undoStack) : [],
    };
}

export function saveToAutoSave() {
    if (game.project?.autosave === false) return false;
    if (!game.actualScreen || !game.screens[game.actualScreen]) return false;

    const payload = buildSavePayload();
    const key = `${getProjectStoragePrefix()}:autosave`;
    safeSet(key, JSON.stringify(payload));
    return true;
}

export function loadAutoSave() {
    const key = `${getProjectStoragePrefix()}:autosave`;
    const parsed = parseJson(safeGet(key));
    return isValidSavePayload(parsed) ? parsed : null;
}

export function hasAutoSaveProgress(autoSave, project = game.project) {
    if (!isValidSavePayload(autoSave)) return false;
    return (
        (Array.isArray(autoSave.history) && autoSave.history.length > 1) ||
        (Array.isArray(autoSave.undoStack) && autoSave.undoStack.length > 0) ||
        autoSave.actualScreen !== project?.start_screen_id
    );
}

export function clearAutoSave() {
    const key = `${getProjectStoragePrefix()}:autosave`;
    safeRemove(key);
}

export function saveToSlot(slotNumber) {
    const slot = Number(slotNumber);
    const maxSlots = getSaveSlotCount();
    if (!Number.isInteger(slot) || slot < 1 || slot > maxSlots) return null;
    if (!game.actualScreen || !game.screens[game.actualScreen]) return null;

    const payload = buildSavePayload();
    const key = `${getProjectStoragePrefix()}:slot:${slot}`;
    safeSet(key, JSON.stringify(payload));
    return payload;
}

export function loadFromSlot(slotNumber) {
    const slot = Number(slotNumber);
    const maxSlots = getSaveSlotCount();
    if (!Number.isInteger(slot) || slot < 1 || slot > maxSlots) return null;

    const key = `${getProjectStoragePrefix()}:slot:${slot}`;
    const parsed = parseJson(safeGet(key));
    return isValidSavePayload(parsed) ? parsed : null;
}

export function deleteSlot(slotNumber) {
    const slot = Number(slotNumber);
    const maxSlots = getSaveSlotCount();
    if (!Number.isInteger(slot) || slot < 1 || slot > maxSlots) return false;

    const key = `${getProjectStoragePrefix()}:slot:${slot}`;
    safeRemove(key);
    return true;
}

export function listSaveSlots() {
    const count = getSaveSlotCount();
    const slots = [];
    for (let slot = 1; slot <= count; slot++) {
        slots.push({
            slot,
            data: loadFromSlot(slot),
        });
    }
    return slots;
}

export function loadPreferences(project = game.project) {
    const key = `${getProjectStoragePrefix(project)}:prefs`;
    const parsed = parseJson(safeGet(key));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed;
    }
    return {};
}

export function savePreferences(partialPrefs, project = game.project) {
    const current = loadPreferences(project);
    const merged = { ...current, ...partialPrefs };
    const key = `${getProjectStoragePrefix(project)}:prefs`;
    safeSet(key, JSON.stringify(merged));
    return merged;
}

export function resetPreferences(project = game.project) {
    const key = `${getProjectStoragePrefix(project)}:prefs`;
    safeRemove(key);
    return {};
}

export function loadUnlockedEndings(project = game.project) {
    const key = `${getProjectStoragePrefix(project)}:endings`;
    const parsed = parseJson(safeGet(key));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed;
    }
    return {};
}

export function recordUnlockedEnding(screen, project = game.project) {
    if (!screen || !screen.ending) return null;

    const rawEnding = typeof screen.ending === "object" && !Array.isArray(screen.ending)
        ? screen.ending
        : {};
    const endingId =
        typeof rawEnding.id === "string" && rawEnding.id.trim() !== ""
            ? rawEnding.id.trim()
            : screen.id;

    if (!endingId) return null;

    const unlocked = loadUnlockedEndings(project);
    const existing = unlocked[endingId];
    const isNew = !existing;

    const entry = {
        id: endingId,
        screenId: screen.id,
        type: typeof rawEnding.type === "string" ? rawEnding.type : "neutral",
        badge: interpolateText(rawEnding.badge ?? "Final"),
        title: interpolateText(rawEnding.title ?? screen.title ?? endingId),
        summary: interpolateText(rawEnding.summary ?? ""),
        unlockedAt: existing?.unlockedAt ?? new Date().toISOString(),
        lastReachedAt: new Date().toISOString(),
        timesReached: (existing?.timesReached ?? 0) + 1,
    };

    unlocked[endingId] = entry;
    const key = `${getProjectStoragePrefix(project)}:endings`;
    safeSet(key, JSON.stringify(unlocked));

    return { entry, isNew };
}
