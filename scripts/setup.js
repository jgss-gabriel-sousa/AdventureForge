import { initAudio } from "./audio.js";
import { initHistory } from "./history.js";
import { game } from "./main.js";
import { initState } from "./state.js";
import { initTheme } from "./theme.js";
import { preloadImages, readFromFile } from "./utils.js";
import { logValidationReport, validateStory } from "./validator.js";

export async function projectSetup() {
    const project = await readFromFile("./data/project.json");

    game.project = project;

    navigatorSetup(project);
    initTheme(project);
    initAudio(project);
    initState(project);
    initHistory();

    const loadedEntries = await storyFilesSetup(project);

    const report = validateStory(project, loadedEntries);
    logValidationReport(report);

    imageFilesSetup();
}

export function navigatorSetup(project) {
    document.title = project.title;
    document.documentElement.lang = project.lang;
}

async function storyFilesSetup(project) {
    const storyFiles = project.story_files ?? [];

    const promises = storyFiles.map(async file => {
        const screen = await readFromFile(`./data/story_files/${file}.json`);
        return { file, screen };
    });

    const entries = await Promise.all(promises);
    entries.forEach(({ screen }) => {
        if (screen?.id && !game.screens[screen.id]) {
            game.screens[screen.id] = screen;
        }
    });

    game.actualScreen = project.start_screen_id;
    return entries;
}

function imageFilesSetup() {
    const imageUrls = Object.values(game.screens)
        .map(screen => screen.image)
        .filter(Boolean);

    if (imageUrls.length > 0) {
        preloadImages(imageUrls);
    }
}
