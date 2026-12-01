import { game } from "./main.js";
import { evaluateConditions, interpolateText } from "./state.js";

const INLINE_FORMAT_PATTERN = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;

export function render(screenID) {
    const screen = game.screens[screenID];

    if (!screen) {
        console.error(`Tela não encontrada: "${screenID}"`);
        renderNotFound(screenID);
        return;
    }

    game.actualScreen = screenID;

    const fragment = document.createDocumentFragment();

    const header = document.createElement("header");
    const h1 = document.createElement("h1");
    h1.textContent = interpolateText(screen.title ?? "");
    header.appendChild(h1);

    const inventoryPanel = createInventoryPanel();

    const main = document.createElement("main");
    if (screen.image) {
        const img = document.createElement("img");
        img.src = screen.image;
        img.alt = interpolateText(screen.title ?? "");
        main.appendChild(img);
    }

    const paragraphs = normalizeParagraphs(screen.text);
    paragraphs.forEach(paragraphText => {
        const p = document.createElement("p");
        appendFormattedText(p, interpolateText(paragraphText));
        main.appendChild(p);
    });

    const footer = document.createElement("footer");
    const options = Array.isArray(screen.options) ? screen.options : [];
    options.forEach((option, index) => {
        const nextScreenId = option.next_screen_id ?? option.destiny;
        if (!nextScreenId) return;

        const conditionMet = evaluateConditions(option.conditions);
        const mode = option.condition_mode ?? "hide";

        if (!conditionMet && mode !== "disable") {
            return;
        }

        const button = document.createElement("button");
        button.type = "button";
        button.dataset.nextScreen = nextScreenId;
        button.dataset.optionIndex = String(index);

        if (!conditionMet && mode === "disable") {
            button.disabled = true;
            button.textContent = interpolateText(option.disabled_text ?? option.text ?? "");
        } else {
            button.textContent = interpolateText(option.text ?? "");
        }

        footer.appendChild(button);
    });

    fragment.append(header);
    if (inventoryPanel) {
        fragment.append(inventoryPanel);
    }
    fragment.append(main, footer);
    document.body.replaceChildren(fragment);
}

function createInventoryPanel() {
    const showSetting = game.project.show_inventory;
    if (showSetting === false) return null;
    if (showSetting !== true && game.inventory.length === 0) return null;

    const aside = document.createElement("aside");
    aside.className = "inventory";
    aside.setAttribute("aria-label", "Inventário");

    const title = document.createElement("span");
    title.className = "inventory-title";
    title.textContent = "Inventário:";
    aside.appendChild(title);

    if (game.inventory.length === 0) {
        const empty = document.createElement("span");
        empty.className = "inventory-empty";
        empty.textContent = "Vazio";
        aside.appendChild(empty);
    } else {
        const list = document.createElement("ul");
        list.className = "inventory-list";
        game.inventory.forEach(item => {
            const li = document.createElement("li");
            li.textContent = item;
            list.appendChild(li);
        });
        aside.appendChild(list);
    }

    return aside;
}

function normalizeParagraphs(text) {
    if (Array.isArray(text)) {
        return text.filter(item => typeof item === "string" && item.trim() !== "");
    }
    if (typeof text === "string" && text.trim() !== "") {
        return text.split(/\r?\n\s*\r?\n/);
    }
    return [];
}

function appendFormattedText(container, text) {
    const lines = text.split(/\r?\n/);
    lines.forEach((line, lineIndex) => {
        if (lineIndex > 0) {
            container.appendChild(document.createElement("br"));
        }
        appendInlineTokens(container, line);
    });
}

function appendInlineTokens(container, line) {
    let lastIndex = 0;
    INLINE_FORMAT_PATTERN.lastIndex = 0;

    let match;
    while ((match = INLINE_FORMAT_PATTERN.exec(line)) !== null) {
        if (match.index > lastIndex) {
            container.appendChild(document.createTextNode(line.slice(lastIndex, match.index)));
        }

        const token = match[0];
        let element;
        if (token.startsWith("**") && token.endsWith("**")) {
            element = document.createElement("strong");
            element.textContent = token.slice(2, -2);
        } else if (token.startsWith("*") && token.endsWith("*")) {
            element = document.createElement("em");
            element.textContent = token.slice(1, -1);
        } else if (token.startsWith("`") && token.endsWith("`")) {
            element = document.createElement("code");
            element.textContent = token.slice(1, -1);
        }

        if (element) {
            container.appendChild(element);
        }

        lastIndex = match.index + token.length;
    }

    if (lastIndex < line.length) {
        container.appendChild(document.createTextNode(line.slice(lastIndex)));
    }
}

function renderNotFound(screenID) {
    const fragment = document.createDocumentFragment();

    const header = document.createElement("header");
    const h1 = document.createElement("h1");
    h1.textContent = "Tela não encontrada";
    header.appendChild(h1);

    const main = document.createElement("main");
    const p = document.createElement("p");
    p.textContent = `Não foi possível carregar a cena "${screenID}".`;
    main.appendChild(p);

    const footer = document.createElement("footer");
    if (game.project.start_screen_id && game.screens[game.project.start_screen_id]) {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.nextScreen = game.project.start_screen_id;
        button.textContent = "Voltar ao início";
        footer.appendChild(button);
    }

    fragment.append(header, main, footer);
    document.body.replaceChildren(fragment);
}
