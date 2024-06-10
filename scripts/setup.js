import { game } from "./main.js";
import { readFromFile } from "./utils.js";


export async function projectSetup(){
    const project = await readFromFile("./data/project.json");

    game.project = project;

    navigatorSetup(project);
    await storyFilesSetup(project);
    imageFilesSetup(project);
}


export function navigatorSetup(project){
    document.title = project.title;
    document.documentElement.lang = project.lang;
}


async function storyFilesSetup(project){
    const story_files = project.story_files;

    const promises = story_files.map(async file => {
        const screen = await readFromFile("./data/story_files/" + file + ".json");
        return screen;
    });

    const screens = await Promise.all(promises);
    screens.forEach(screen => {
        game.screens[screen.id] = screen;
    });

    game.actualScreen = project.start_screen_id;
}


function imageFilesSetup(project){
    //preloadImages(["url1.jpg", "url2.jpg", "url3.jpg"]);
}