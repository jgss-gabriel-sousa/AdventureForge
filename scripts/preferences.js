import { game } from "./main.js";
import { loadPreferences, savePreferences } from "./storage.js";

export const FONT_SIZE_MAP = {
    sm: "0.95rem",
    md: "1.08rem",
    lg: "1.22rem",
    xl: "1.36rem",
};

export const TYPEWRITER_SPEED_MAP = {
    slow: 32,
    normal: 18,
    fast: 9,
};

const DEFAULT_TYPEWRITER_SPEED = 20;

export function getDefaultReadingPreferences() {
    return {
        fontSize: "md",
        typewriterEnabled: null,
        typewriterSpeed: "normal",
    };
}

export function initPreferences(project = game.project) {
    const saved = loadPreferences(project);
    const defaults = getDefaultReadingPreferences();

    const fontSize = FONT_SIZE_MAP[saved.fontSize] ? saved.fontSize : defaults.fontSize;
    const typewriterEnabled =
        typeof saved.typewriterEnabled === "boolean" ? saved.typewriterEnabled : null;
    const typewriterSpeed = TYPEWRITER_SPEED_MAP[saved.typewriterSpeed]
        ? saved.typewriterSpeed
        : defaults.typewriterSpeed;

    game.preferences = {
        fontSize,
        typewriterEnabled,
        typewriterSpeed,
    };

    applyReadingPreferences();
    return game.preferences;
}

export function applyReadingPreferences() {
    if (typeof document === "undefined") return;
    const sizeKey = game.preferences?.fontSize ?? "md";
    const cssValue = FONT_SIZE_MAP[sizeKey] ?? FONT_SIZE_MAP.md;
    document.documentElement.style.setProperty("--af-narrative-size", cssValue);
}

export function updatePreferences(partial) {
    const next = {
        ...(game.preferences ?? getDefaultReadingPreferences()),
        ...partial,
    };

    if (!FONT_SIZE_MAP[next.fontSize]) {
        next.fontSize = "md";
    }
    if (next.typewriterEnabled !== null && typeof next.typewriterEnabled !== "boolean") {
        next.typewriterEnabled = null;
    }
    if (!TYPEWRITER_SPEED_MAP[next.typewriterSpeed]) {
        next.typewriterSpeed = "normal";
    }

    game.preferences = next;
    applyReadingPreferences();
    savePreferences({
        fontSize: next.fontSize,
        typewriterEnabled: next.typewriterEnabled,
        typewriterSpeed: next.typewriterSpeed,
    });
    return next;
}

export function resetReadingPreferences() {
    const defaults = getDefaultReadingPreferences();
    game.preferences = { ...defaults };
    applyReadingPreferences();
    savePreferences({
        fontSize: defaults.fontSize,
        typewriterEnabled: defaults.typewriterEnabled,
        typewriterSpeed: defaults.typewriterSpeed,
    });
    return game.preferences;
}

export function resolveEffectiveTypewriter(screen, project = game.project) {
    const raw =
        screen?.typewriter !== undefined
            ? screen.typewriter
            : project?.typewriter;

    let baseEnabled = false;
    let baseSpeed = DEFAULT_TYPEWRITER_SPEED;

    if (raw === true) {
        baseEnabled = true;
    } else if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        baseEnabled = raw.enabled !== false;
        if (typeof raw.speed === "number" && raw.speed >= 5 && raw.speed <= 200) {
            baseSpeed = raw.speed;
        }
    }

    const prefEnabled = game.preferences?.typewriterEnabled;
    const enabled = typeof prefEnabled === "boolean" ? prefEnabled : baseEnabled;

    const prefSpeedKey = game.preferences?.typewriterSpeed;
    const speed =
        prefSpeedKey && TYPEWRITER_SPEED_MAP[prefSpeedKey] && prefSpeedKey !== "normal"
            ? TYPEWRITER_SPEED_MAP[prefSpeedKey]
            : prefSpeedKey === "normal" && typeof raw?.speed !== "number"
              ? TYPEWRITER_SPEED_MAP.normal
              : baseSpeed;

    return { enabled, speed };
}
