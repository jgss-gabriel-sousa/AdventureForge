import { render } from "./render.js";
import { setupEvents } from "./events.js";
import { projectSetup } from "./setup.js";

export const game = {
    screens: {},
    project: {},
    actualScreen: null,
};

setupEvents(render);

projectSetup()
    .then(() => {
        render(game.project.start_screen_id);
    })
    .catch(error => {
        console.error("Falha ao inicializar o jogo:", error);
    });
