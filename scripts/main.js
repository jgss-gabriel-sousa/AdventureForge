import { render } from "./render.js";
import { navigatorSetup, projectSetup } from "./setup.js";

export const game = {
    screens: {},
    project: {},
};


projectSetup().then(() => {
    render(game.project.start_screen_id);

}).catch(error => {
    console.error(error);
});