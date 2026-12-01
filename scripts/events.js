import { game } from "./main.js";

export function setupEvents(onNavigate) {
    document.body.addEventListener("click", event => {
        const button = event.target.closest("button[data-next-screen]");
        if (!button || button.disabled) return;

        const nextScreenId = button.dataset.nextScreen;
        if (!nextScreenId) return;

        let optionEffects = null;
        if (button.dataset.optionIndex !== undefined) {
            const index = Number(button.dataset.optionIndex);
            const currentScreen = game.screens[game.actualScreen];
            const option = currentScreen?.options?.[index];
            optionEffects = option?.effects ?? null;
        }

        onNavigate(nextScreenId, optionEffects);
    });
}
