import { initAudio } from "./audio.js";
import { initHistory } from "./history.js";
import { game } from "./main.js";
import { initPreferences } from "./preferences.js";
import { initState } from "./state.js";
import { initTheme } from "./theme.js";
import { normalizeImageConfig, preloadImages, readFromFile } from "./utils.js";
import { logValidationReport, validateStory } from "./validator.js";

export function initLoadedProject(project, loadedEntries = []) {
    game.screens = {};
    game.project = project;

    navigatorSetup(project);
    initTheme(project);
    initPreferences(project);
    initAudio(project);
    initState(project);
    initHistory();

    loadedEntries.forEach(({ screen }) => {
        if (screen?.id && !game.screens[screen.id]) {
            game.screens[screen.id] = screen;
        }
    });

    game.actualScreen = project.start_screen_id;

    const report = validateStory(project, loadedEntries);
    game.validationReport = report;
    logValidationReport(report);

    imageFilesSetup(project);
    return report;
}

export async function projectSetup() {
    const project = await readFromFile("./data/project.json");
    const loadedEntries = await storyFilesSetup(project);
    return initLoadedProject(project, loadedEntries);
}

export function navigatorSetup(project) {
    document.title = project.title || "AdventureForge";
    document.documentElement.lang = project.lang || "pt-BR";
}

async function storyFilesSetup(project) {
    const storyFiles = project.story_files ?? [];

    const promises = storyFiles.map(async file => {
        const screen = await readFromFile(`./data/story_files/${file}.json`);
        return { file, screen };
    });

    return Promise.all(promises);
}

function imageFilesSetup(project) {
    const imageUrls = [];

    const projectCover = normalizeImageConfig(project?.cover_image);
    if (projectCover) imageUrls.push(projectCover.src);

    const titleCover = normalizeImageConfig(project?.title_screen?.cover_image);
    if (titleCover) imageUrls.push(titleCover.src);

    for (const screen of Object.values(game.screens)) {
        const cfg = normalizeImageConfig(screen.image);
        if (cfg) imageUrls.push(cfg.src);
    }

    if (imageUrls.length > 0) {
        preloadImages(imageUrls);
    }
}
