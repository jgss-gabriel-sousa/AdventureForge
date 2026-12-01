import { render } from "./render.js";
import { setupEvents } from "./events.js";
import { projectSetup } from "./setup.js";
import { applyEffects } from "./state.js";

export const game = {
    screens: {},
    project: {},
    actualScreen: null,
    state: {},
    inventory: [],
};

export function navigateTo(screenID, optionEffects = null) {
    if (optionEffects) {
        applyEffects(optionEffects);
    }

    const screen = game.screens[screenID];
    if (screen?.effects) {
        applyEffects(screen.effects);
    }

    render(screenID);
}

setupEvents(navigateTo);

projectSetup()
    .then(() => {
        navigateTo(game.project.start_screen_id);
    })
    .catch(error => {
        console.error("Falha ao inicializar o jogo:", error);
    });
