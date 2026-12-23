import { game } from "./main.js";
import { loadPreferences, savePreferences } from "./storage.js";

export const THEME_COLOR_VARS = {
    bg: "--af-bg",
    surface: "--af-surface",
    surface_alt: "--af-surface-alt",
    header_bg: "--af-header-bg",
    header_text: "--af-header-text",
    text: "--af-text",
    text_muted: "--af-text-muted",
    accent: "--af-accent",
    accent_hover: "--af-accent-hover",
    accent_text: "--af-accent-text",
    border: "--af-border",
};

export const THEME_FONT_VARS = {
    ui: "--af-font-ui",
    narrative: "--af-font-narrative",
};

function detectSystemTheme() {
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
        return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    return "light";
}

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function initTheme(project) {
    const themeConfig = isPlainObject(project?.theme) ? project.theme : {};
    const allowToggle = themeConfig.allow_toggle !== false;
    const savedPrefs = loadPreferences(project);

    let activeMode;
    if (allowToggle && (savedPrefs.theme === "light" || savedPrefs.theme === "dark")) {
        activeMode = savedPrefs.theme;
    } else if (themeConfig.default_mode === "light" || themeConfig.default_mode === "dark") {
        activeMode = themeConfig.default_mode;
    } else {
        activeMode = detectSystemTheme();
    }

    game.themeMode = activeMode;
    applyThemeVariables(project, activeMode);
    return activeMode;
}

export function applyThemeVariables(project, mode) {
    if (typeof document === "undefined") return;

    const root = document.documentElement;
    root.dataset.theme = mode === "dark" ? "dark" : "light";

    for (const cssVar of Object.values(THEME_COLOR_VARS)) {
        root.style.removeProperty(cssVar);
    }
    for (const cssVar of Object.values(THEME_FONT_VARS)) {
        root.style.removeProperty(cssVar);
    }

    const themeConfig = isPlainObject(project?.theme) ? project.theme : null;
    if (!themeConfig) return;

    const applyColorMap = colorMap => {
        if (!isPlainObject(colorMap)) return;
        for (const [key, cssVar] of Object.entries(THEME_COLOR_VARS)) {
            const val = colorMap[key];
            if (typeof val === "string" && val.trim() !== "") {
                root.style.setProperty(cssVar, val.trim());
            }
        }
    };

    applyColorMap(themeConfig.colors);
    applyColorMap(themeConfig[root.dataset.theme]);

    if (isPlainObject(themeConfig.fonts)) {
        for (const [key, cssVar] of Object.entries(THEME_FONT_VARS)) {
            const val = themeConfig.fonts[key];
            if (typeof val === "string" && val.trim() !== "") {
                root.style.setProperty(cssVar, val.trim());
            }
        }
    }
}

export function setThemeMode(mode) {
    if (game.project?.theme?.allow_toggle === false) {
        return game.themeMode;
    }

    const nextMode = mode === "dark" ? "dark" : "light";
    game.themeMode = nextMode;
    applyThemeVariables(game.project, nextMode);
    savePreferences({ theme: nextMode });
    return nextMode;
}

export function toggleTheme() {
    return setThemeMode(game.themeMode === "dark" ? "light" : "dark");
}
