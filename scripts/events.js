import { game } from "./main.js";
import {
    closeModal,
    finishTypewriter,
    isModalOpen,
    isTypewriterActive,
    openAboutModal,
    openEndingModal,
    openEndingsGalleryModal,
    openHistoryModal,
    openRestartModal,
    openSavesModal,
    openSettingsModal,
} from "./render.js";
import { interpolateText } from "./state.js";

function isEditableTarget(target) {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function triggerChoiceButton(button, onNavigate) {
    if (!button || button.disabled) return;

    const nextScreenId = button.dataset.nextScreen;
    if (!nextScreenId) return;

    if (isTypewriterActive()) {
        finishTypewriter();
    }

    let optionEffects = null;
    let optionText = null;
    let optionSfx = null;

    if (button.dataset.optionIndex !== undefined) {
        const index = Number(button.dataset.optionIndex);
        const currentScreen = game.screens[game.actualScreen];
        const option = currentScreen?.options?.[index];
        optionEffects = option?.effects ?? null;
        optionText = option?.text ? interpolateText(option.text) : null;
        optionSfx = option?.sfx ?? null;
    }

    onNavigate(nextScreenId, { optionEffects, optionText, optionSfx });
}

function trapModalFocus(event) {
    const dialog = document.querySelector("#modal-root [role='dialog']");
    if (!dialog) return;

    const focusables = Array.from(
        dialog.querySelectorAll(
            "button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])"
        )
    );
    if (focusables.length === 0) return;

    const first = focusables[0];
    const last = focusables[focusables.length - 1];

    if (event.shiftKey) {
        if (document.activeElement === first || !dialog.contains(document.activeElement)) {
            event.preventDefault();
            last.focus();
        }
    } else if (document.activeElement === last || !dialog.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
    }
}

function moveChoiceFocus(direction) {
    const buttons = Array.from(
        document.querySelectorAll("footer.scene-choices button[data-next-screen]:not(:disabled)")
    );
    if (buttons.length === 0) return false;

    const currentIndex = buttons.indexOf(document.activeElement);
    let nextIndex;
    if (currentIndex === -1) {
        nextIndex = direction > 0 ? 0 : buttons.length - 1;
    } else {
        nextIndex = (currentIndex + direction + buttons.length) % buttons.length;
    }

    buttons[nextIndex].focus();
    return true;
}

export function setupEvents(handlers) {
    const actions =
        typeof handlers === "function" ? { onNavigate: handlers } : handlers ?? {};

    document.body.addEventListener("click", event => {
        const target = event.target;
        if (!(target instanceof Element)) return;

        if (target.matches("[data-modal-backdrop]")) {
            closeModal();
            return;
        }

        const actionBtn = target.closest("[data-action]");
        if (actionBtn && !actionBtn.disabled) {
            const action = actionBtn.dataset.action;
            switch (action) {
                case "open-menu":
                    if (isModalOpen()) closeModal();
                    actions.onOpenMenu?.();
                    return;
                case "continue-game":
                    if (isModalOpen()) closeModal();
                    actions.onContinueGame?.();
                    return;
                case "new-game":
                    if (isModalOpen()) closeModal();
                    actions.onNewGame?.();
                    return;
                case "undo":
                    if (isModalOpen()) closeModal();
                    actions.onUndo?.();
                    return;
                case "open-history":
                    openHistoryModal();
                    return;
                case "open-saves":
                    openSavesModal();
                    return;
                case "open-restart":
                    openRestartModal();
                    return;
                case "open-endings":
                    openEndingsGalleryModal();
                    return;
                case "open-about":
                    openAboutModal();
                    return;
                case "open-settings":
                    openSettingsModal();
                    return;
                case "open-ending":
                    openEndingModal({ isNewEnding: false });
                    return;
                case "confirm-restart":
                    closeModal();
                    actions.onRestart?.();
                    return;
                case "save-slot":
                    actions.onSaveSlot?.(Number(actionBtn.dataset.slot));
                    return;
                case "load-slot":
                    actions.onLoadSlot?.(actionBtn.dataset.slot);
                    return;
                case "delete-slot":
                    actions.onDeleteSlot?.(Number(actionBtn.dataset.slot));
                    return;
                case "close-modal":
                    closeModal();
                    return;
                case "toggle-theme":
                    actions.onToggleTheme?.();
                    return;
                case "set-theme-mode":
                    actions.onSetThemeMode?.(actionBtn.dataset.value);
                    return;
                case "toggle-mute":
                    actions.onToggleMute?.();
                    return;
                case "unlock-audio":
                    actions.onUnlockAudio?.();
                    return;
                case "set-font-size":
                    actions.onSetFontSize?.(actionBtn.dataset.value);
                    return;
                case "set-typewriter-speed":
                    actions.onSetTypewriterSpeed?.(actionBtn.dataset.value);
                    return;
                case "reset-prefs":
                    actions.onResetPreferences?.();
                    return;
                case "reload-page":
                    window.location.reload();
                    return;
                case "toggle-debug":
                    if (isModalOpen()) closeModal();
                    actions.onToggleDebug?.();
                    return;
                case "open-graph":
                    if (isModalOpen()) closeModal();
                    actions.onOpenGraph?.();
                    return;
                case "open-studio":
                    window.open("./studio.html", "_blank", "noopener");
                    return;
                default:
                    return;
            }
        }

        const choiceButton = target.closest("button[data-next-screen]");
        if (choiceButton && !choiceButton.disabled) {
            triggerChoiceButton(choiceButton, actions.onNavigate);
            return;
        }

        if (isTypewriterActive() && target.closest("#scene-main")) {
            finishTypewriter();
        }
    });

    document.body.addEventListener("input", event => {
        const target = event.target;
        if (!(target instanceof HTMLInputElement)) return;

        if (target.dataset.pref === "volume") {
            const pct = Number(target.value);
            const label = document.getElementById("settings-volume-value");
            if (label) {
                label.textContent = `${pct}%`;
            }
            actions.onSetVolume?.(pct / 100);
        }
    });

    document.body.addEventListener("change", event => {
        const target = event.target;
        if (!(target instanceof HTMLInputElement)) return;

        if (target.dataset.pref === "typewriter-enabled") {
            actions.onSetTypewriterEnabled?.(target.checked);
        }
    });

    document.addEventListener("keydown", event => {
        if (isModalOpen()) {
            if (event.key === "Escape") {
                event.preventDefault();
                closeModal();
                return;
            }
            if (event.key === "Tab") {
                trapModalFocus(event);
            }
            return;
        }

        if (isEditableTarget(event.target)) return;
        if (event.target instanceof Element && event.target.closest("#debug-panel")) return;

        if ((event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey) {
            if (event.key.toLowerCase() === "d") {
                event.preventDefault();
                actions.onToggleDebug?.();
            }
            return;
        }

        if (game.view !== "playing") return;

        if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
            if (event.key.toLowerCase() === "z") {
                if (actions.onUndo?.()) {
                    event.preventDefault();
                }
            }
            return;
        }

        if (event.ctrlKey || event.altKey || event.metaKey) return;

        if (event.key === "Escape" && isTypewriterActive()) {
            event.preventDefault();
            finishTypewriter();
            return;
        }

        if (
            (event.key === " " || event.key === "Enter") &&
            isTypewriterActive() &&
            document.activeElement?.tagName !== "BUTTON"
        ) {
            event.preventDefault();
            finishTypewriter();
            return;
        }

        if (/^[1-9]$/.test(event.key)) {
            const shortcutBtn = document.querySelector(
                `footer.scene-choices button[data-shortcut="${event.key}"]`
            );
            if (shortcutBtn && !shortcutBtn.disabled) {
                event.preventDefault();
                triggerChoiceButton(shortcutBtn, actions.onNavigate);
            }
            return;
        }

        const inChoices = Boolean(document.activeElement?.closest("footer.scene-choices"));
        const onSceneMain = document.activeElement?.id === "scene-main";

        if ((event.key === "ArrowDown" || event.key === "ArrowRight") && (inChoices || onSceneMain)) {
            if (moveChoiceFocus(1)) {
                event.preventDefault();
            }
            return;
        }

        if ((event.key === "ArrowUp" || event.key === "ArrowLeft") && inChoices) {
            if (moveChoiceFocus(-1)) {
                event.preventDefault();
            }
        }
    });
}
