# AdventureForge

> A lightweight, simple, zero-dependency engine for building interactive fiction and text adventure games right in the browser.

![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=flat-square&logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-1572B6?style=flat-square&logo=css3&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-ES%20Modules-F7DF1E?style=flat-square&logo=javascript&logoColor=black)
![License: MIT](https://img.shields.io/badge/License-MIT-green?style=flat-square)

---

## About the Project

**AdventureForge** completely separates the **game engine** (pure HTML, CSS, and JavaScript) from the **narrative content** (plain JSON files). This makes it easy to write branching stories, prototype text-based RPGs, and publish static games on any web server — no bundlers, no frameworks, and no package installation required.

### Current Features
- **Data-driven narrative**: configure your project in `data/project.json` and write each scene in its own JSON file.
- **State, effects, and conditional choices**: define `initial_state`, apply `effects` (`set`, `add`, `subtract`, `remove`, `add_item`, `remove_item`, `reset`) on scenes or options, and gate choices with `conditions` (`hide` or `disable`).
- **Built-in inventory and text interpolation**: display collected items in the inventory bar and interpolate values with `{{variable}}` or `{{inventory}}` in titles, text, and option buttons.
- **Multiple paragraphs and safe inline formatting**: `text` accepts a string (split on blank lines) or an array of strings, with safe support for `**bold**`, `*italic*`, and `` `code` ``.
- **Automatic story validation**: runtime validation (`scripts/validator.js`) and CLI validation (`py tools/validate_story.py`) to catch invalid JSON, duplicate IDs, invalid effects/conditions, broken destinations, and orphan screens.
- **Parallel scene loading**: all story screens are loaded upfront via `Promise.all`.
- **Per-scene image support**: optional scene illustrations with automatic image preloading.
- **Safe rendering**: UI built with DOM APIs (`textContent`) and event delegation in ES Modules.
- **Missing screen fallback**: friendly fallback screen to return to the start if an invalid destination is triggered.

---

## Project Structure

```text
AdventureForge/
├── index.html                  # Application entry point
├── data/
│   ├── project.json            # Game metadata and scene registry
│   └── story_files/            # Individual story scenes
│       ├── start.json
│       ├── left.json
│       ├── right.json
│       ├── gate.json
│       └── endgame.json
├── scripts/
│   ├── main.js                 # Global state, navigation, and bootstrap
│   ├── state.js                # Variables, effects, conditions, inventory, and interpolation
│   ├── setup.js                # Project, scene, and image loading
│   ├── render.js               # Safe DOM rendering
│   ├── events.js               # Navigation event delegation
│   ├── validator.js            # Runtime story integrity validator
│   └── utils.js                # Utilities (JSON fetch and image preloading)
├── styles/
│   └── main.css                # Interface styles
├── tools/
│   └── validate_story.py       # CLI story validator (Python 3)
├── ROADMAP.md                  # Project progression plan
└── LICENSE                     # MIT License
```

---

## Running Locally

Because the game loads JSON files via `fetch()`, it must be served over a local HTTP server (opening `index.html` directly via `file://` will be blocked by the browser).

Run either option below from the project root:

```bash
# Using Python 3
python -m http.server 8000

# Or using Node.js (npx)
npx serve . -l 8000
```

Then open `http://localhost:8000` in your browser.

---

## Creating Your Own Story

### 1. Configure `data/project.json`
Set the game title, language, starting screen, and list of scene filenames (without the `.json` extension):

```json
{
    "title": "My Adventure",
    "lang": "en",
    "story_files": [
        "start",
        "forest",
        "cave"
    ],
    "start_screen_id": "start"
}
```

### 2. Create scenes in `data/story_files/<id>.json`
Each scene follows this format:

```json
{
    "id": "start",
    "title": "The Forest Entrance",
    "text": "A cold wind blows through the ancient trees. Which path do you take?",
    "image": "",
    "options": [
        {
            "text": "Enter the forest",
            "next_screen_id": "forest"
        },
        {
            "text": "Explore the cave",
            "next_screen_id": "cave"
        }
    ]
}
```

| Field | Type | Description |
| :--- | :--- | :--- |
| `id` | `string` | Unique scene identifier (should match the filename). |
| `title` | `string` | Title displayed in the screen header. |
| `text` | `string \| string[]` | Main narrative text (supports multiple paragraphs and `**bold**`, `*italic*`, `` `code` ``). |
| `image` | `string` | URL or relative path to a scene image (optional; leave `""` if unused). |
| `effects` | `array` | Effects automatically applied when entering the scene (optional). |
| `options` | `array` | List of choices with `text`, `next_screen_id`, and optional `conditions`, `condition_mode` (`"hide"` \| `"disable"`), `disabled_text`, and `effects`. |

### 3. State, Effects, Conditions, and Interpolation
In `data/project.json`, you can declare `initial_state`, `initial_inventory`, and `show_inventory` (`true`/`false`). Inside scenes and options:

- **Interpolation**: use `{{variableName}}` or `{{inventory}}` in titles, text, and option buttons.
- **Effects (`effects`)**: `{ "op": "set" | "add" | "subtract" | "remove", "var": "...", "value": ... }`, `{ "op": "add_item" | "remove_item", "item": "..." }`, or `{ "op": "reset" }`.
- **Conditions (`conditions`)**: `{ "var": "...", "op": "==" | "!=" | ">" | ">=" | "<" | "<=" | "truthy" | "falsy", "value": ... }`, `{ "has_item": "..." }`, or `{ "missing_item": "..." }`.

### 4. Validate Your Story
Before publishing or testing, run the CLI validator to make sure there is no invalid JSON, duplicate IDs, broken destinations, or orphan scenes:

```bash
python tools/validate_story.py
```

---

## Roadmap

See [ROADMAP.md](./ROADMAP.md) to follow upcoming phases of AdventureForge (save/load, history, themes, audio, and visual editor).

## License

Distributed under the **MIT** License. See [LICENSE](./LICENSE) for more information.
