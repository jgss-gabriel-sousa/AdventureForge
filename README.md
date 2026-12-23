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
- **Local Save / Load & Restart**: automatic progress saving (`autosave`), multiple manual save slots (`save_slots`), and an accessible restart confirmation dialog powered by `localStorage` (`scripts/storage.js`).
- **Adventure Log & Undo**: chronological history modal (`show_history`) and step-by-step undo (`allow_undo`, toolbar button, and `Ctrl+Z` shortcut via `scripts/history.js`).
- **Responsive layout & CSS themes**: light/dark theme toggle with persistence and customizable colors/fonts via `project.json` (`theme` mapped to `--af-*` CSS Custom Properties via `scripts/theme.js`).
- **Keyboard navigation & accessibility**: numeric shortcuts (`1`–`9`) for visible choices, arrow-key focus cycling, modal focus trap, `:focus-visible` outlines, ARIA landmarks/live status announcements, and `prefers-reduced-motion` support.
- **Title screen & complete game loop**: configurable opening screen (`title_screen`, `cover_image`, `subtitle`, `synopsis`, `credits`) with **Continue**, **New Adventure**, **Load Game**, **Unlocked Endings**, and **About / Controls**, plus a **Menu** button in the gameplay toolbar.
- **Native endings & summary modal (`ending`)**: model story endings as structured metadata (`type`, `badge`, `title`, `summary`, `stats`), automatically tracking discovered endings in `localStorage` and showing an ending summary modal with system actions (**Play Again**, **Undo**, **Load Save**, **History**, **Title Menu**).
- **Status bar & consequence feedback (`status_bar`)**: optional HUD strip displaying player attributes separate from narrative prose, with subtle visual feedback pills when tracked variables or inventory items change.
- **Reading & audio preferences**: persistent settings modal (`scripts/preferences.js`) for narrative font size, typewriter toggle/speed, audio volume slider, mute, and light/dark theme.
- **Smooth transitions, typewriter & optional audio**: CSS fade transitions (`transitions`), optional formatting-safe typewriter text effect (`typewriter`) with click/Space/Enter skip, smooth BGM crossfade (`bgm` files, `ambient:*` Web Audio layers), autoplay-blocked indicator, `sfx` (`preset:*` or audio files), and mute/volume controls (`scripts/audio.js`).
- **Rich scene illustrations & graceful fallbacks**: `image` supports strings or `{ src, alt, caption, fit, position }` objects with smooth loading, preloading, and error fallback cards.
- **Loading & friendly error states**: boot spinner, `file://` protocol detection with local HTTP server instructions, and real `favicon.svg` / `favicon.ico` assets.
- **Debug Inspector & Story Graph**: toggleable side inspector (`?debug=1`, `Ctrl+Shift+D`, or `"debug": true` in `project.json`) to inspect `actualScreen`, edit state/inventory live, evaluate option conditions, jump to any scene, and explore the interactive SVG story graph (`scripts/graph.js`) to spot orphans, dead ends, loops without endings, and broken links.
- **AdventureForge Studio (`studio.html`)**: zero-dependency visual web editor (`scripts/studio.js`) to configure `project.json`, create/edit scenes, options, conditions, effects, and endings, visualize/drag the story graph, test live in an isolated preview iframe (`?preview=studio`), validate in real time, and export the complete `data/` package as a `.zip` (`scripts/zip.js`).
- **Automatic story validation**: runtime validation (`scripts/validator.js`) and CLI validation (`py tools/validate_story.py`) to catch invalid JSON, duplicate IDs, broken destinations, orphan screens, and missing local image/audio files.
- **Parallel scene loading**: all story screens are loaded upfront via `Promise.all`.
- **Per-scene image support**: optional scene illustrations with automatic image preloading.
- **Safe rendering**: UI built with DOM APIs (`textContent`) and event delegation in ES Modules.
- **Missing screen fallback**: friendly fallback screen to return to the start if an invalid destination is triggered.

---

## Project Structure

```text
AdventureForge/
├── index.html                  # Player application entry point
├── studio.html                 # AdventureForge Studio visual editor entry point
├── favicon.svg / favicon.ico   # Browser tab icons
├── data/
│   ├── project.json            # Game metadata, title screen, status bar, and scene registry
│   ├── assets/
│   │   ├── images/             # Cover and scene illustrations
│   │   └── audio/              # Seamless ambient BGM tracks
│   └── story_files/            # Individual story scenes (O Farol de Valenmar)
│       ├── start.json
│       ├── praca_nevoa.json
│       ├── cabana_elen.json
│       ├── elen_conselho.json
│       ├── elen_revelacao.json
│       ├── biblioteca.json
│       ├── poco_mare.json
│       ├── cripta.json
│       ├── docas.json
│       ├── fuga_mar.json
│       ├── escadaria_farol.json
│       ├── camara_lente.json
│       ├── final_verdadeiro.json
│       ├── final_farol.json
│       ├── final_fuga.json
│       └── final_nevoa.json
├── scripts/
│   ├── main.js                 # Global state, navigation, title/ending flow, and bootstrap
│   ├── debug.js                # Debug Inspector side panel (state, scenes, validation)
│   ├── graph.js                # Story graph analyzer and interactive SVG renderer
│   ├── studio.js               # AdventureForge Studio visual editor controller
│   ├── zip.js                  # Zero-dependency ZIP archive generator (CRC-32 + STORE)
│   ├── preferences.js          # Reading preferences (font size, typewriter override/speed)
│   ├── state.js                # Variables, effects, conditions, inventory, and interpolation
│   ├── storage.js              # Local autosave, manual save slots, endings, and preferences
│   ├── history.js              # Adventure decision log and undo snapshot stack
│   ├── theme.js                # Light/dark theme management and CSS custom properties
│   ├── audio.js                # Optional scene BGM, SFX, and Web Audio presets
│   ├── setup.js                # Project, scene, and image loading
│   ├── render.js               # Safe DOM rendering, typewriter, toasts, and modals
│   ├── events.js               # Delegated click and keyboard event handling
│   ├── validator.js            # Runtime story integrity validator
│   └── utils.js                # Utilities (JSON fetch and image preloading)
├── styles/
│   ├── main.css                # Player, Debug Inspector, and Story Graph styles
│   └── studio.css              # AdventureForge Studio layout styles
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
| `typewriter` | `boolean \| object` | Optional per-scene override for the typewriter effect (`true`/`false` or `{ "enabled": true, "speed": 18 }`). |
| `audio` | `object` | Optional per-scene audio (`{ "bgm": "path.mp3" \| null, "sfx": "path.mp3" \| "preset:fanfare" }`). |
| `options` | `array` | List of choices with `text`, `next_screen_id`, and optional `conditions`, `condition_mode` (`"hide"` \| `"disable"`), `disabled_text`, `effects`, and `sfx`. |

### 3. State, Effects, Conditions, and Interpolation
In `data/project.json`, you can declare `initial_state`, `initial_inventory`, and `show_inventory` (`true`/`false`). Inside scenes and options:

- **Interpolation**: use `{{variableName}}` or `{{inventory}}` in titles, text, and option buttons.
- **Effects (`effects`)**: `{ "op": "set" | "add" | "subtract" | "remove", "var": "...", "value": ... }`, `{ "op": "add_item" | "remove_item", "item": "..." }`, or `{ "op": "reset" }`.
- **Conditions (`conditions`)**: `{ "var": "...", "op": "==" | "!=" | ">" | ">=" | "<" | "<=" | "truthy" | "falsy", "value": ... }`, `{ "has_item": "..." }`, or `{ "missing_item": "..." }`.

### 4. UX, Themes, Save/Load, Typewriter, and Audio
In `data/project.json`, all Phase 3 UX options are additive and optional:

- **Save/Load & History**: `autosave` (`true`), `save_slots` (`1`–`10`, default `3`), `allow_undo` (`true`), `show_history` (`true`).
- **Themes**: `theme: { "default_mode": "light" | "dark" | "auto", "allow_toggle": true, "colors": { "accent": "#2d6a4f", ... }, "fonts": { "ui": "...", "narrative": "..." } }`.
- **Transitions & Typewriter**: `transitions` (`true`), `typewriter` (`boolean` or `{ "enabled": true, "speed": 18 }`).
- **Audio**: `audio: { "bgm": "...", "volume": 0.6, "muted": false }` at project level, `audio: { "bgm": ..., "sfx": ... }` per scene, and `sfx` per option (supports audio URLs/paths or built-in Web Audio presets such as `preset:pickup`, `preset:unlock`, `preset:fanfare`).
- **Keyboard shortcuts**: `1`–`9` select visible choices, Arrow keys cycle choices, `Space`/`Enter`/`Escape` skip typewriter, `Ctrl+Z` undoes the last step, and `Escape` closes modals.

### 5. Validate Your Story
Before publishing or testing, run the CLI validator to make sure there is no invalid JSON, duplicate IDs, broken destinations, or orphan scenes:

```bash
python tools/validate_story.py
```

---

## Roadmap

See [ROADMAP.md](./ROADMAP.md) to follow upcoming phases of AdventureForge (save/load, history, themes, audio, and visual editor).

## License

Distributed under the **MIT** License. See [LICENSE](./LICENSE) for more information.
