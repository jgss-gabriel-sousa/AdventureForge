import { game } from "./main.js";

export function render(screenID) {
    const screen = game.screens[screenID];

    let html = "";

    html += `
        <header>
            <h1>${screen.title}</h1>
        </header>

        <main>
            <p>${screen.text}</p>
        </main>

        <footer>
            ${screen.options.map(option => {
                return `
                    <button onclick="render('${option.next_screen_id}')">${option.text}</button>
                `;
            }).join("")}
        </footer>
    `

    document.querySelector("body").innerHTML = html;
}