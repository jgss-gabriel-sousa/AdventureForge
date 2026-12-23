import { renderStoryGraph } from "./graph.js";
import { normalizeImageConfig, readFromFile } from "./utils.js";
import { validateStory } from "./validator.js";
import { createZipBlob, downloadBlob } from "./zip.js";

const DRAFT_STORAGE_KEY = "adventureforge:studio:draft";
const DRAFT_DEBOUNCE_MS = 400;

const KNOWN_SFX_PRESETS = [
    "preset:step",
    "preset:pickup",
    "preset:item",
    "preset:unlock",
    "preset:fanfare",
    "preset:victory",
    "preset:somber",
];

const KNOWN_AMBIENTS = [
    "ambient:mist",
    "ambient:hearth",
    "ambient:crypt",
    "ambient:storm",
    "ambient:dawn",
];

const EFFECT_OPS = [
    { op: "set", label: "Definir variável (set)" },
    { op: "add", label: "Somar (add)" },
    { op: "subtract", label: "Subtrair (subtract)" },
    { op: "remove", label: "Remover variável (remove)" },
    { op: "add_item", label: "Adicionar item (add_item)" },
    { op: "remove_item", label: "Remover item (remove_item)" },
    { op: "reset", label: "Resetar estado (reset)" },
];

const CONDITION_OPS = ["==", "!=", ">", ">=", "<", "<=", "truthy", "falsy"];
const ENDING_TYPES = ["true", "secret", "good", "neutral", "bad"];
const THEME_COLOR_KEYS = [
    { key: "bg", label: "Fundo (bg)" },
    { key: "surface", label: "Superfície" },
    { key: "surface_alt", label: "Superfície Alt" },
    { key: "header_bg", label: "Cabeçalho" },
    { key: "header_text", label: "Texto Cabeçalho" },
    { key: "text", label: "Texto Principal" },
    { key: "text_muted", label: "Texto Secundário" },
    { key: "accent", label: "Destaque (accent)" },
    { key: "accent_hover", label: "Destaque Hover" },
    { key: "accent_text", label: "Texto Destaque" },
    { key: "border", label: "Borda" },
];

const studio = {
    project: null,
    screens: {},
    selectedTarget: "__project__", // "__project__" | screenId
    activeTab: "editor", // "editor" | "graph" | "preview" | "validation"
    sceneFilter: "",
    customPositions: {},
    previewDevice: "desktop",
    previewReady: false,
    pendingPreviewOpts: null,
    draftBannerData: null,
    includeAssetsInZip: true,
    showSceneJson: false,
    validationReport: { valid: true, errors: [], warnings: [] },
};

let draftTimer = null;
let toastTimer = null;
let graphController = null;
let fileInputEl = null;

function createEmptyTemplate() {
    return {
        project: {
            title: "Nova Aventura",
            subtitle: "Uma história interativa criada no AdventureForge Studio",
            lang: "pt-BR",
            title_screen: {
                enabled: true,
                subtitle: "Uma história interativa criada no AdventureForge Studio",
                synopsis: "Escreva aqui a sinopse da sua aventura.",
                credits: "Criado com AdventureForge Studio",
            },
            story_files: ["start", "final_exemplo"],
            start_screen_id: "start",
            show_inventory: true,
            autosave: true,
            save_slots: 3,
            allow_undo: true,
            show_history: true,
            transitions: true,
            typewriter: { enabled: true, speed: 18 },
            initial_inventory: [],
            initial_state: {
                energia: 3,
                passos: 0,
            },
            status_bar: [
                { var: "energia", label: "Energia", max: 5 },
                { var: "passos", label: "Passos" },
            ],
        },
        screens: {
            start: {
                id: "start",
                title: "O Começo da Jornada",
                text: ["Você desperta diante de uma bifurcação misteriosa. Para onde deseja seguir?"],
                image: "",
                options: [
                    {
                        text: "Seguir pelo caminho iluminado",
                        next_screen_id: "final_exemplo",
                        effects: [{ op: "add", var: "passos", value: 1 }],
                    },
                ],
            },
            final_exemplo: {
                id: "final_exemplo",
                title: "Primeiro Desfecho",
                text: ["Você alcançou o fim deste modelo inicial. Adicione novas cenas para expandir a aventura!"],
                image: "",
                ending: {
                    id: "final_exemplo",
                    type: "good",
                    badge: "Final Exemplo",
                    title: "Jornada Concluída",
                    summary: "Modelo inicial concluído com sucesso.",
                },
                options: [],
            },
        },
    };
}

function slugify(value) {
    const normalized = String(value || "aventura")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
    return normalized || "aventura";
}

function sanitizeSceneId(raw) {
    return String(raw || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "_")
        .replace(/^_+|_+$/g, "");
}

function generateUniqueSceneId(base = "nova_cena") {
    const cleanBase = sanitizeSceneId(base) || "nova_cena";
    if (!studio.screens[cleanBase]) return cleanBase;
    let i = 2;
    while (studio.screens[`${cleanBase}_${i}`]) {
        i += 1;
    }
    return `${cleanBase}_${i}`;
}

function syncStoryFilesList() {
    if (!studio.project) return;
    const existingOrder = Array.isArray(studio.project.story_files)
        ? studio.project.story_files.filter(id => Boolean(studio.screens[id]))
        : [];
    const seen = new Set(existingOrder);
    for (const id of Object.keys(studio.screens)) {
        if (!seen.has(id)) {
            seen.add(id);
            existingOrder.push(id);
        }
    }
    studio.project.story_files = existingOrder;
}

function revalidate() {
    syncStoryFilesList();
    const entries = (studio.project.story_files || []).map(id => ({
        file: id,
        screen: studio.screens[id],
    }));
    studio.validationReport = validateStory(studio.project, entries);
}

function scheduleDraftSave() {
    if (draftTimer !== null) {
        clearTimeout(draftTimer);
    }
    draftTimer = setTimeout(() => {
        draftTimer = null;
        try {
            localStorage.setItem(
                DRAFT_STORAGE_KEY,
                JSON.stringify({
                    savedAt: new Date().toISOString(),
                    project: studio.project,
                    screens: studio.screens,
                })
            );
        } catch {
            // Ignore localStorage quota errors.
        }
    }, DRAFT_DEBOUNCE_MS);
}

function loadSavedDraft() {
    try {
        const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (parsed && parsed.project && parsed.screens && typeof parsed.screens === "object") {
            return parsed;
        }
    } catch {
        // Ignore corrupted draft.
    }
    return null;
}

function clearSavedDraft() {
    try {
        localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
        // Ignore storage errors.
    }
}

function markDirty({ renderMain = false, renderSidebar = false, updateBadges = true } = {}) {
    revalidate();
    scheduleDraftSave();
    if (updateBadges) {
        updateTopbarBadges();
    }
    if (renderSidebar) {
        renderSidebarPane();
    }
    if (renderMain && studio.activeTab === "editor") {
        renderEditorMainPane();
    }
}

function showStudioToast(message) {
    if (!message) return;
    const region = document.getElementById("studio-toast-region");
    if (!region) return;

    if (toastTimer !== null) {
        clearTimeout(toastTimer);
        toastTimer = null;
    }

    const toast = document.createElement("div");
    toast.className = "toast-message";
    toast.textContent = message;
    region.replaceChildren(toast);

    toastTimer = setTimeout(() => {
        region.replaceChildren();
        toastTimer = null;
    }, 2800);
}

async function loadFromDataDirectory() {
    const project = await readFromFile("./data/project.json");
    const files = Array.isArray(project.story_files) ? project.story_files : [];
    const loaded = await Promise.all(
        files.map(async file => {
            const screen = await readFromFile(`./data/story_files/${file}.json`);
            return { file, screen };
        })
    );

    const screens = {};
    loaded.forEach(({ screen }) => {
        if (screen?.id) {
            screens[screen.id] = screen;
        }
    });

    studio.project = project;
    studio.screens = screens;
    studio.selectedTarget = project.start_screen_id && screens[project.start_screen_id]
        ? project.start_screen_id
        : "__project__";
    studio.customPositions = {};
    revalidate();
}

function createScene(initialOverrides = {}) {
    const id = generateUniqueSceneId(initialOverrides.id || "nova_cena");
    const scene = {
        id,
        title: initialOverrides.title || "Nova Cena",
        text: initialOverrides.text || ["Descreva o que acontece nesta cena."],
        image: "",
        options: [],
    };
    studio.screens[id] = scene;
    syncStoryFilesList();
    studio.selectedTarget = id;
    studio.activeTab = "editor";
    markDirty({ renderMain: true, renderSidebar: true });
    renderWorkspace();
    showStudioToast(`Cena "${id}" criada.`);
    return id;
}

function duplicateScene(sourceId) {
    const src = studio.screens[sourceId];
    if (!src) return;
    const newId = generateUniqueSceneId(`${sourceId}_copia`);
    const copy = structuredClone(src);
    copy.id = newId;
    copy.title = `${src.title || sourceId} (Cópia)`;
    studio.screens[newId] = copy;
    syncStoryFilesList();
    studio.selectedTarget = newId;
    markDirty({ renderMain: true, renderSidebar: true });
    showStudioToast(`Cena duplicada como "${newId}".`);
}

function deleteScene(targetId) {
    const ids = Object.keys(studio.screens);
    if (ids.length <= 1) {
        showStudioToast("A história precisa ter pelo menos uma cena.");
        return;
    }
    delete studio.screens[targetId];
    studio.project.story_files = (studio.project.story_files || []).filter(id => id !== targetId);
    if (studio.project.start_screen_id === targetId) {
        studio.project.start_screen_id = studio.project.story_files[0] || "";
    }
    if (studio.selectedTarget === targetId) {
        studio.selectedTarget = "__project__";
    }
    markDirty({ renderMain: true, renderSidebar: true });
    showStudioToast(`Cena "${targetId}" excluída.`);
}

function renameSceneId(oldId, rawNewId) {
    const newId = sanitizeSceneId(rawNewId);
    if (!newId || newId === oldId) return false;
    if (studio.screens[newId]) {
        showStudioToast(`Já existe uma cena com o ID "${newId}".`);
        return false;
    }

    const screen = studio.screens[oldId];
    if (!screen) return false;

    delete studio.screens[oldId];
    screen.id = newId;
    studio.screens[newId] = screen;

    studio.project.story_files = (studio.project.story_files || []).map(id =>
        id === oldId ? newId : id
    );
    if (studio.project.start_screen_id === oldId) {
        studio.project.start_screen_id = newId;
    }

    for (const scr of Object.values(studio.screens)) {
        if (!Array.isArray(scr.options)) continue;
        for (const opt of scr.options) {
            if (opt.next_screen_id === oldId) opt.next_screen_id = newId;
            if (opt.destiny === oldId) opt.destiny = newId;
        }
    }

    if (studio.customPositions[oldId]) {
        studio.customPositions[newId] = studio.customPositions[oldId];
        delete studio.customPositions[oldId];
    }

    studio.selectedTarget = newId;
    markDirty({ renderMain: true, renderSidebar: true });
    showStudioToast(`Cena renomeada para "${newId}".`);
    return true;
}

function collectLocalAssetPaths() {
    const paths = new Set();
    const addPath = raw => {
        if (typeof raw !== "string") return;
        const trimmed = raw.trim();
        if (!trimmed) return;
        const lower = trimmed.toLowerCase();
        if (
            lower.startsWith("http://") ||
            lower.startsWith("https://") ||
            lower.startsWith("data:") ||
            lower.startsWith("preset:") ||
            lower.startsWith("ambient:")
        ) {
            return;
        }
        paths.add(trimmed);
    };

    const addImage = img => {
        if (typeof img === "string") addPath(img);
        else if (img && typeof img === "object") addPath(img.src);
    };

    addImage(studio.project?.cover_image);
    addImage(studio.project?.title_screen?.cover_image);
    addPath(studio.project?.title_screen?.bgm);
    addPath(studio.project?.audio?.bgm);

    for (const screen of Object.values(studio.screens)) {
        addImage(screen.image);
        addPath(screen.audio?.bgm);
        addPath(screen.audio?.sfx);
        for (const opt of screen.options || []) {
            addPath(opt?.sfx);
        }
    }

    return [...paths];
}

function normalizeAssetZipPath(rawPath) {
    let clean = rawPath.trim().replace(/\\/g, "/");
    if (clean.startsWith("./")) clean = clean.slice(2);
    if (clean.startsWith("/")) clean = clean.slice(1);
    if (!clean.startsWith("data/")) {
        clean = `data/${clean}`;
    }
    return clean;
}

async function exportZipPackage() {
    syncStoryFilesList();
    const entries = [];

    entries.push({
        path: "data/project.json",
        data: JSON.stringify(studio.project, null, 4) + "\n",
    });

    for (const id of studio.project.story_files || []) {
        const screen = studio.screens[id];
        if (!screen) continue;
        entries.push({
            path: `data/story_files/${id}.json`,
            data: JSON.stringify(screen, null, 4) + "\n",
        });
    }

    let assetCount = 0;
    let missingAssets = 0;

    if (studio.includeAssetsInZip) {
        const assetPaths = collectLocalAssetPaths();
        for (const rawPath of assetPaths) {
            try {
                const fetchUrl = rawPath.startsWith("./") || rawPath.startsWith("/") ? rawPath : `./${rawPath}`;
                const resp = await fetch(fetchUrl);
                if (!resp.ok) {
                    missingAssets += 1;
                    continue;
                }
                const buffer = await resp.arrayBuffer();
                entries.push({
                    path: normalizeAssetZipPath(rawPath),
                    data: new Uint8Array(buffer),
                });
                assetCount += 1;
            } catch {
                missingAssets += 1;
            }
        }
    }

    const blob = createZipBlob(entries);
    const filename = `${slugify(studio.project?.title)}-data.zip`;
    downloadBlob(blob, filename);

    const extra = missingAssets > 0 ? ` (${missingAssets} ativo(s) não encontrado(s))` : "";
    showStudioToast(
        `Exportado ${filename}: ${(studio.project.story_files || []).length} cena(s), ${assetCount} ativo(s)${extra}.`
    );
}

function sendPreviewData(opts = {}) {
    const iframe = document.getElementById("studio-preview-iframe");
    if (!iframe || !iframe.contentWindow) return;

    syncStoryFilesList();
    iframe.contentWindow.postMessage(
        {
            type: "af-preview-load",
            project: structuredClone(studio.project),
            screens: structuredClone(studio.screens),
            startScreenId: opts.startScreenId ?? null,
            showTitle: Boolean(opts.showTitle),
        },
        window.location.origin
    );
}

function openPreviewAt(opts = {}) {
    studio.pendingPreviewOpts = opts;
    studio.activeTab = "preview";
    renderStudioShell();
    if (studio.previewReady) {
        sendPreviewData(opts);
    }
}

function renderStudioShell() {
    if (graphController) {
        graphController.destroy();
        graphController = null;
    }

    const app = document.createElement("div");
    app.className = "studio-app";

    // Topbar
    const topbar = document.createElement("header");
    topbar.className = "studio-topbar";

    const brand = document.createElement("div");
    brand.className = "studio-brand";

    const brandName = document.createElement("strong");
    brandName.textContent = "AdventureForge Studio";

    const projBadge = document.createElement("span");
    projBadge.id = "studio-project-badge";
    projBadge.className = "studio-project-badge";
    projBadge.textContent = studio.project?.title || "Sem título";

    brand.append(brandName, projBadge);

    const navTabs = document.createElement("nav");
    navTabs.className = "studio-nav-tabs";
    navTabs.setAttribute("role", "tablist");

    const errCount = studio.validationReport.errors.length;
    const warnCount = studio.validationReport.warnings.length;
    const totalIssues = errCount + warnCount;

    [
        { id: "editor", label: "Editor" },
        { id: "graph", label: "Grafo" },
        { id: "preview", label: "Testar ao Vivo" },
        {
            id: "validation",
            label: "Validação",
            badge: totalIssues > 0 ? String(totalIssues) : "OK",
            badgeErr: errCount > 0,
        },
    ].forEach(tab => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "studio-tab-btn";
        btn.setAttribute("role", "tab");
        btn.setAttribute("aria-selected", String(studio.activeTab === tab.id));
        btn.dataset.studioTab = tab.id;
        btn.textContent = tab.label;

        if (tab.badge) {
            const b = document.createElement("span");
            b.id = tab.id === "validation" ? "studio-validation-badge" : "";
            b.className = tab.badgeErr
                ? "studio-tab-badge studio-tab-badge-err"
                : "studio-tab-badge";
            b.textContent = tab.badge;
            btn.appendChild(b);
        }

        navTabs.appendChild(btn);
    });

    const topActions = document.createElement("div");
    topActions.className = "studio-topbar-actions";

    const newProjBtn = createTopBtn("Novo Projeto", "new-project");
    const reloadBtn = createTopBtn("Recarregar ./data/", "reload-data");
    const importBtn = createTopBtn("Importar JSON", "import-json");
    const assetLabel = document.createElement("label");
    assetLabel.className = "studio-checkbox-row";
    assetLabel.title = "Incluir arquivos de data/assets/ no pacote .zip";
    const assetCheck = document.createElement("input");
    assetCheck.type = "checkbox";
    assetCheck.checked = studio.includeAssetsInZip;
    assetCheck.addEventListener("change", () => {
        studio.includeAssetsInZip = assetCheck.checked;
    });
    const assetText = document.createElement("span");
    assetText.textContent = "Ativos";
    assetText.style.fontSize = "0.78rem";
    assetLabel.append(assetCheck, assetText);

    const exportZipBtn = createTopBtn("Exportar .zip", "export-zip", true);

    const playLink = document.createElement("a");
    playLink.href = "./index.html";
    playLink.target = "_blank";
    playLink.rel = "noopener";
    playLink.className = "toolbar-btn";
    playLink.textContent = "Abrir Player";

    topActions.append(newProjBtn, reloadBtn, importBtn, assetLabel, exportZipBtn, playLink);
    topbar.append(brand, navTabs, topActions);
    app.appendChild(topbar);

    if (studio.draftBannerData) {
        const banner = document.createElement("div");
        banner.className = "studio-draft-banner";

        const msg = document.createElement("span");
        msg.textContent = `Rascunho salvo localmente encontrado (${new Date(
            studio.draftBannerData.savedAt
        ).toLocaleString()}).`;

        const acts = document.createElement("div");
        acts.className = "studio-draft-actions";

        const restoreBtn = document.createElement("button");
        restoreBtn.type = "button";
        restoreBtn.className = "modal-btn modal-btn-primary";
        restoreBtn.textContent = "Restaurar rascunho";
        restoreBtn.addEventListener("click", () => {
            studio.project = studio.draftBannerData.project;
            studio.screens = studio.draftBannerData.screens;
            studio.draftBannerData = null;
            studio.selectedTarget =
                studio.project.start_screen_id && studio.screens[studio.project.start_screen_id]
                    ? studio.project.start_screen_id
                    : "__project__";
            revalidate();
            renderStudioShell();
            showStudioToast("Rascunho restaurado.");
        });

        const discardBtn = document.createElement("button");
        discardBtn.type = "button";
        discardBtn.className = "modal-btn";
        discardBtn.textContent = "Descartar";
        discardBtn.addEventListener("click", () => {
            clearSavedDraft();
            studio.draftBannerData = null;
            renderStudioShell();
        });

        acts.append(restoreBtn, discardBtn);
        banner.append(msg, acts);
        app.appendChild(banner);
    }

    const workspace = document.createElement("div");
    workspace.id = "studio-workspace";
    workspace.className = "studio-workspace";
    app.appendChild(workspace);

    const toastRegion = document.createElement("div");
    toastRegion.id = "studio-toast-region";
    toastRegion.className = "toast-region";
    toastRegion.setAttribute("role", "status");
    toastRegion.setAttribute("aria-live", "polite");

    document.body.replaceChildren(app, toastRegion);

    navTabs.querySelectorAll("[data-studio-tab]").forEach(btn => {
        btn.addEventListener("click", () => {
            studio.activeTab = btn.dataset.studioTab;
            if (studio.activeTab === "preview" && !studio.pendingPreviewOpts) {
                studio.pendingPreviewOpts = { showTitle: true };
            }
            renderStudioShell();
        });
    });

    renderWorkspace();
}

function createTopBtn(label, action, primary = false) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = primary ? "toolbar-btn" : "toolbar-btn";
    if (primary) {
        btn.style.backgroundColor = "var(--af-accent)";
        btn.style.borderColor = "var(--af-accent)";
        btn.style.color = "var(--af-accent-text)";
    }
    btn.textContent = label;
    btn.addEventListener("click", () => handleTopAction(action));
    return btn;
}

function handleTopAction(action) {
    switch (action) {
        case "new-project": {
            const tpl = createEmptyTemplate();
            studio.project = tpl.project;
            studio.screens = tpl.screens;
            studio.selectedTarget = "start";
            studio.customPositions = {};
            markDirty();
            renderStudioShell();
            showStudioToast("Novo projeto em branco criado.");
            return;
        }
        case "reload-data":
            loadFromDataDirectory()
                .then(() => {
                    clearSavedDraft();
                    studio.draftBannerData = null;
                    renderStudioShell();
                    showStudioToast("Projeto recarregado de ./data/.");
                })
                .catch(err => showStudioToast(`Erro ao recarregar: ${err.message}`));
            return;
        case "import-json":
            triggerJsonImport();
            return;
        case "export-zip":
            exportZipPackage().catch(err =>
                showStudioToast(`Falha ao exportar ZIP: ${err.message}`)
            );
            return;
        default:
            return;
    }
}

function triggerJsonImport() {
    if (!fileInputEl) {
        fileInputEl = document.createElement("input");
        fileInputEl.type = "file";
        fileInputEl.accept = ".json,application/json";
        fileInputEl.multiple = true;
        fileInputEl.hidden = true;
        fileInputEl.addEventListener("change", async () => {
            const files = Array.from(fileInputEl.files || []);
            fileInputEl.value = "";
            if (files.length === 0) return;

            let importedProject = null;
            const importedScreens = {};

            for (const file of files) {
                try {
                    const data = JSON.parse(await file.text());
                    if (data && data.project && data.screens) {
                        importedProject = data.project;
                        Object.assign(importedScreens, data.screens);
                    } else if (data && Array.isArray(data.story_files)) {
                        importedProject = data;
                    } else if (data && typeof data.id === "string") {
                        importedScreens[data.id] = data;
                    }
                } catch {
                    showStudioToast(`JSON inválido em "${file.name}".`);
                }
            }

            if (importedProject) {
                studio.project = importedProject;
            }
            if (Object.keys(importedScreens).length > 0) {
                if (importedProject) {
                    studio.screens = importedScreens;
                } else {
                    Object.assign(studio.screens, importedScreens);
                }
            }
            syncStoryFilesList();
            studio.selectedTarget =
                studio.project.start_screen_id && studio.screens[studio.project.start_screen_id]
                    ? studio.project.start_screen_id
                    : "__project__";
            markDirty();
            renderStudioShell();
            showStudioToast("Arquivos JSON importados.");
        });
        document.body.appendChild(fileInputEl);
    }
    fileInputEl.click();
}

function updateTopbarBadges() {
    const projBadge = document.getElementById("studio-project-badge");
    if (projBadge) {
        projBadge.textContent = studio.project?.title || "Sem título";
    }
    const valBadge = document.getElementById("studio-validation-badge");
    if (valBadge) {
        const errCount = studio.validationReport.errors.length;
        const warnCount = studio.validationReport.warnings.length;
        const total = errCount + warnCount;
        valBadge.textContent = total > 0 ? String(total) : "OK";
        valBadge.className = errCount > 0
            ? "studio-tab-badge studio-tab-badge-err"
            : "studio-tab-badge";
    }
}

function renderWorkspace() {
    const workspace = document.getElementById("studio-workspace");
    if (!workspace) return;
    workspace.replaceChildren();

    if (studio.activeTab === "editor") {
        const sidebar = document.createElement("aside");
        sidebar.id = "studio-sidebar";
        sidebar.className = "studio-sidebar";

        const main = document.createElement("main");
        main.id = "studio-main";
        main.className = "studio-main";

        workspace.append(sidebar, main);
        renderSidebarPane();
        renderEditorMainPane();
        return;
    }

    if (studio.activeTab === "graph") {
        const pane = document.createElement("div");
        pane.className = "studio-full-pane";
        const host = document.createElement("div");
        host.style.flex = "1 1 auto";
        host.style.minHeight = "0";
        pane.appendChild(host);
        workspace.appendChild(pane);

        graphController = renderStoryGraph(host, {
            project: studio.project,
            screens: studio.screens,
            currentScreenId:
                studio.selectedTarget !== "__project__" ? studio.selectedTarget : null,
            selectedScreenId:
                studio.selectedTarget !== "__project__"
                    ? studio.selectedTarget
                    : studio.project?.start_screen_id,
            mode: "studio",
            allowDrag: true,
            customPositions: studio.customPositions,
            onCreateScene: () => createScene(),
            onActionNode: screenId => {
                studio.selectedTarget = screenId;
                studio.activeTab = "editor";
                renderStudioShell();
            },
            onSecondaryActionNode: screenId => {
                openPreviewAt({ startScreenId: screenId, showTitle: false });
            },
        });
        return;
    }

    if (studio.activeTab === "preview") {
        renderPreviewPane(workspace);
        return;
    }

    if (studio.activeTab === "validation") {
        renderValidationPane(workspace);
    }
}

function renderSidebarPane() {
    const sidebar = document.getElementById("studio-sidebar");
    if (!sidebar) return;

    const top = document.createElement("div");
    top.className = "studio-sidebar-top";

    const projBtn = document.createElement("button");
    projBtn.type = "button";
    projBtn.className =
        studio.selectedTarget === "__project__" ? "modal-btn modal-btn-primary" : "modal-btn";
    projBtn.textContent = "Configurações do Projeto";
    projBtn.addEventListener("click", () => {
        studio.selectedTarget = "__project__";
        renderSidebarPane();
        renderEditorMainPane();
    });

    const row = document.createElement("div");
    row.className = "studio-sidebar-row";

    const filterInput = document.createElement("input");
    filterInput.type = "search";
    filterInput.className = "studio-input";
    filterInput.placeholder = "Buscar cena...";
    filterInput.value = studio.sceneFilter;
    filterInput.addEventListener("input", () => {
        studio.sceneFilter = filterInput.value;
        renderSceneListItems(listEl);
    });

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "modal-btn modal-btn-primary";
    addBtn.textContent = "+ Cena";
    addBtn.addEventListener("click", () => createScene());

    row.append(filterInput, addBtn);
    top.append(projBtn, row);

    const listEl = document.createElement("ul");
    listEl.className = "studio-scene-list";
    renderSceneListItems(listEl);

    sidebar.replaceChildren(top, listEl);
}

function renderSceneListItems(listEl) {
    listEl.replaceChildren();
    const q = studio.sceneFilter.trim().toLowerCase();
    const ids = studio.project?.story_files || Object.keys(studio.screens);

    ids.forEach(id => {
        const screen = studio.screens[id];
        if (!screen) return;
        const title = screen.title || id;
        if (q && !id.toLowerCase().includes(q) && !title.toLowerCase().includes(q)) {
            return;
        }

        const li = document.createElement("li");
        li.className =
            studio.selectedTarget === id
                ? "studio-scene-item is-selected"
                : "studio-scene-item";

        const mainBtn = document.createElement("button");
        mainBtn.type = "button";
        mainBtn.className = "studio-scene-item-main";
        mainBtn.addEventListener("click", () => {
            studio.selectedTarget = id;
            renderSidebarPane();
            renderEditorMainPane();
        });

        const tSpan = document.createElement("span");
        tSpan.className = "studio-scene-item-title";
        tSpan.textContent = title;

        const idSpan = document.createElement("span");
        idSpan.className = "studio-scene-item-id";
        idSpan.textContent = id;

        mainBtn.append(tSpan, idSpan);

        const badges = document.createElement("div");
        badges.className = "studio-scene-badges";

        if (id === studio.project?.start_screen_id) {
            const b = document.createElement("span");
            b.className = "studio-mini-tag studio-mini-tag-start";
            b.textContent = "Início";
            badges.appendChild(b);
        }
        if (screen.ending) {
            const b = document.createElement("span");
            b.className = "studio-mini-tag studio-mini-tag-end";
            b.textContent = "Final";
            badges.appendChild(b);
        }

        const hasBroken = (screen.options || []).some(opt => {
            const t = opt?.next_screen_id ?? opt?.destiny;
            return !t || !studio.screens[t];
        });
        if (hasBroken) {
            const b = document.createElement("span");
            b.className = "studio-mini-tag studio-mini-tag-warn";
            b.title = "Possui destino quebrado";
            b.textContent = "!";
            badges.appendChild(b);
        }

        const dupBtn = document.createElement("button");
        dupBtn.type = "button";
        dupBtn.className = "debug-mini-btn";
        dupBtn.title = "Duplicar cena";
        dupBtn.textContent = "⧉";
        dupBtn.addEventListener("click", e => {
            e.stopPropagation();
            duplicateScene(id);
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "debug-mini-btn debug-mini-danger";
        delBtn.title = "Excluir cena";
        delBtn.textContent = "×";
        delBtn.addEventListener("click", e => {
            e.stopPropagation();
            deleteScene(id);
        });

        li.append(mainBtn, badges, dupBtn, delBtn);
        listEl.appendChild(li);
    });
}

function createLabeledField(labelText, inputEl) {
    const wrap = document.createElement("label");
    wrap.className = "studio-field";
    const span = document.createElement("span");
    span.className = "studio-field-label";
    span.textContent = labelText;
    wrap.append(span, inputEl);
    return wrap;
}

function createTextInput(value, onChange, placeholder = "") {
    const input = document.createElement("input");
    input.type = "text";
    input.className = "studio-input";
    input.value = value ?? "";
    input.placeholder = placeholder;
    input.addEventListener("input", () => onChange(input.value));
    return input;
}

function createCheckboxField(labelText, checked, onChange) {
    const label = document.createElement("label");
    label.className = "studio-checkbox-row";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = Boolean(checked);
    cb.addEventListener("change", () => onChange(cb.checked));
    label.append(cb, document.createTextNode(labelText));
    return label;
}

function renderEditorMainPane() {
    const main = document.getElementById("studio-main");
    if (!main) return;
    main.replaceChildren();

    if (studio.selectedTarget === "__project__" || !studio.screens[studio.selectedTarget]) {
        renderProjectForm(main);
    } else {
        renderSceneForm(main, studio.screens[studio.selectedTarget]);
    }
}

function renderProjectForm(container) {
    const p = studio.project;
    if (!p.title_screen || typeof p.title_screen !== "object") {
        p.title_screen = { enabled: p.title_screen !== false };
    }
    if (!p.audio || typeof p.audio !== "object") {
        p.audio = { bgm: "", volume: 0.6, muted: false };
    }
    if (!p.initial_state || typeof p.initial_state !== "object") {
        p.initial_state = {};
    }
    if (!Array.isArray(p.initial_inventory)) {
        p.initial_inventory = [];
    }
    if (!Array.isArray(p.status_bar)) {
        p.status_bar = [];
    }
    if (!p.theme || typeof p.theme !== "object") {
        p.theme = { default_mode: "dark", allow_toggle: true, light: {}, dark: {}, fonts: {} };
    }

    // 1. General
    const generalCard = document.createElement("section");
    generalCard.className = "studio-card";
    generalCard.innerHTML = "";
    const gHeader = document.createElement("div");
    gHeader.className = "studio-card-header";
    const gTitle = document.createElement("h2");
    gTitle.textContent = "Configurações Gerais do Projeto";
    const testTitleBtn = document.createElement("button");
    testTitleBtn.type = "button";
    testTitleBtn.className = "modal-btn modal-btn-primary";
    testTitleBtn.textContent = "Testar desde o Menu";
    testTitleBtn.addEventListener("click", () => openPreviewAt({ showTitle: true }));
    gHeader.append(gTitle, testTitleBtn);
    generalCard.appendChild(gHeader);

    const gGrid = document.createElement("div");
    gGrid.className = "studio-grid-2";

    gGrid.appendChild(
        createLabeledField(
            "Título do Jogo",
            createTextInput(p.title, val => {
                p.title = val;
                markDirty();
            })
        )
    );
    gGrid.appendChild(
        createLabeledField(
            "Subtítulo",
            createTextInput(p.subtitle || "", val => {
                p.subtitle = val;
                p.title_screen.subtitle = val;
                markDirty();
            })
        )
    );
    gGrid.appendChild(
        createLabeledField(
            "Idioma (lang)",
            createTextInput(p.lang || "pt-BR", val => {
                p.lang = val;
                markDirty();
            })
        )
    );

    const startSelect = document.createElement("select");
    startSelect.className = "studio-select";
    (p.story_files || []).forEach(id => {
        const opt = document.createElement("option");
        opt.value = id;
        opt.textContent = `${id} — ${studio.screens[id]?.title || id}`;
        opt.selected = id === p.start_screen_id;
        startSelect.appendChild(opt);
    });
    startSelect.addEventListener("change", () => {
        p.start_screen_id = startSelect.value;
        markDirty({ renderSidebar: true });
    });
    gGrid.appendChild(createLabeledField("Cena Inicial (start_screen_id)", startSelect));

    generalCard.appendChild(gGrid);

    const coverCfg = normalizeImageConfig(p.cover_image);
    generalCard.appendChild(
        createLabeledField(
            "Imagem de Capa (cover_image)",
            createTextInput(coverCfg?.src || "", val => {
                if (!val.trim()) {
                    p.cover_image = "";
                } else if (typeof p.cover_image === "object" && p.cover_image) {
                    p.cover_image.src = val;
                } else {
                    p.cover_image = val;
                }
                markDirty();
            }, "./data/assets/images/capa.jpg")
        )
    );

    const synArea = document.createElement("textarea");
    synArea.className = "studio-textarea studio-textarea-sm";
    synArea.value = p.title_screen.synopsis || p.synopsis || "";
    synArea.addEventListener("input", () => {
        p.title_screen.synopsis = synArea.value;
        markDirty();
    });
    generalCard.appendChild(createLabeledField("Sinopse (Tela de Título)", synArea));

    generalCard.appendChild(
        createLabeledField(
            "Créditos",
            createTextInput(p.title_screen.credits || p.credits || "", val => {
                p.title_screen.credits = val;
                markDirty();
            })
        )
    );

    container.appendChild(generalCard);

    // 2. UX & Engine flags
    const uxCard = document.createElement("section");
    uxCard.className = "studio-card";
    const uxHeader = document.createElement("div");
    uxHeader.className = "studio-card-header";
    const uxTitle = document.createElement("h3");
    uxTitle.textContent = "Recursos do Motor & UX";
    uxHeader.appendChild(uxTitle);
    uxCard.appendChild(uxHeader);

    const flagsGrid = document.createElement("div");
    flagsGrid.className = "studio-grid-3";
    flagsGrid.append(
        createCheckboxField("Tela de Título (title_screen)", p.title_screen.enabled !== false, v => {
            p.title_screen.enabled = v;
            markDirty();
        }),
        createCheckboxField("Mostrar Inventário", p.show_inventory !== false, v => {
            p.show_inventory = v;
            markDirty();
        }),
        createCheckboxField("Autosave", p.autosave !== false, v => {
            p.autosave = v;
            markDirty();
        }),
        createCheckboxField("Permitir Desfazer (Undo)", p.allow_undo !== false, v => {
            p.allow_undo = v;
            markDirty();
        }),
        createCheckboxField("Mostrar Histórico", p.show_history !== false, v => {
            p.show_history = v;
            markDirty();
        }),
        createCheckboxField("Transições suaves", p.transitions !== false, v => {
            p.transitions = v;
            markDirty();
        }),
        createCheckboxField("Modo Debug habilitado", p.debug === true, v => {
            p.debug = v;
            markDirty();
        })
    );
    uxCard.appendChild(flagsGrid);

    const twObj =
        p.typewriter && typeof p.typewriter === "object"
            ? p.typewriter
            : { enabled: Boolean(p.typewriter), speed: 18 };
    const audioRow = document.createElement("div");
    audioRow.className = "studio-grid-3";

    const slotsInput = document.createElement("input");
    slotsInput.type = "number";
    slotsInput.min = "1";
    slotsInput.max = "10";
    slotsInput.className = "studio-input";
    slotsInput.value = String(p.save_slots ?? 3);
    slotsInput.addEventListener("change", () => {
        const val = Math.min(10, Math.max(1, Number(slotsInput.value) || 3));
        p.save_slots = val;
        markDirty();
    });

    const twSpeedInput = document.createElement("input");
    twSpeedInput.type = "number";
    twSpeedInput.min = "5";
    twSpeedInput.max = "200";
    twSpeedInput.className = "studio-input";
    twSpeedInput.value = String(twObj.speed ?? 18);
    twSpeedInput.addEventListener("change", () => {
        const speed = Math.min(200, Math.max(5, Number(twSpeedInput.value) || 18));
        p.typewriter = { enabled: twObj.enabled !== false, speed };
        markDirty();
    });

    audioRow.append(
        createLabeledField("Slots de Save (1-10)", slotsInput),
        createLabeledField(
            "BGM Padrão (audio.bgm)",
            createTextInput(p.audio.bgm || "", val => {
                p.audio.bgm = val;
                markDirty();
            }, "./data/assets/audio/tema.wav ou ambient:mist")
        ),
        createLabeledField("Velocidade Typewriter (ms)", twSpeedInput)
    );
    uxCard.appendChild(audioRow);
    container.appendChild(uxCard);

    // 3. Initial State & Inventory & Status Bar
    const stateCard = document.createElement("section");
    stateCard.className = "studio-card";
    const stHeader = document.createElement("div");
    stHeader.className = "studio-card-header";
    const stTitle = document.createElement("h3");
    stTitle.textContent = "Estado Inicial, Inventário e Barra de Status";
    stHeader.appendChild(stTitle);
    stateCard.appendChild(stHeader);

    // Initial state entries
    const varList = document.createElement("div");
    varList.className = "studio-subcard";
    const varSubHeader = document.createElement("div");
    varSubHeader.className = "studio-card-header";
    const varLbl = document.createElement("strong");
    varLbl.textContent = "Variáveis (initial_state)";
    const addVarBtn = document.createElement("button");
    addVarBtn.type = "button";
    addVarBtn.className = "modal-btn";
    addVarBtn.textContent = "+ Variável";
    addVarBtn.addEventListener("click", () => {
        let idx = 1;
        while (`var_${idx}` in p.initial_state) idx += 1;
        p.initial_state[`var_${idx}`] = 0;
        markDirty({ renderMain: true });
    });
    varSubHeader.append(varLbl, addVarBtn);
    varList.appendChild(varSubHeader);

    Object.entries(p.initial_state).forEach(([k, v]) => {
        const row = document.createElement("div");
        row.className = "studio-row-inline";

        const keyIn = createTextInput(k, () => {});
        keyIn.style.flex = "1 1 130px";
        keyIn.addEventListener("change", () => {
            const nextKey = keyIn.value.trim();
            if (!nextKey || nextKey === k || nextKey in p.initial_state) {
                keyIn.value = k;
                return;
            }
            const curVal = p.initial_state[k];
            delete p.initial_state[k];
            p.initial_state[nextKey] = curVal;
            markDirty({ renderMain: true });
        });

        const typeSel = document.createElement("select");
        typeSel.className = "studio-select";
        typeSel.style.width = "110px";
        const curType = typeof v === "boolean" ? "boolean" : typeof v === "number" ? "number" : "string";
        ["string", "number", "boolean"].forEach(t => {
            const opt = document.createElement("option");
            opt.value = t;
            opt.textContent = t;
            opt.selected = t === curType;
            typeSel.appendChild(opt);
        });
        typeSel.addEventListener("change", () => {
            if (typeSel.value === "number") p.initial_state[k] = Number(p.initial_state[k]) || 0;
            else if (typeSel.value === "boolean") p.initial_state[k] = Boolean(p.initial_state[k]);
            else p.initial_state[k] = String(p.initial_state[k] ?? "");
            markDirty({ renderMain: true });
        });

        let valControl;
        if (curType === "boolean") {
            valControl = createCheckboxField("true", Boolean(v), checked => {
                p.initial_state[k] = checked;
                markDirty();
            });
        } else if (curType === "number") {
            valControl = document.createElement("input");
            valControl.type = "number";
            valControl.className = "studio-input";
            valControl.style.width = "110px";
            valControl.value = String(v);
            valControl.addEventListener("input", () => {
                const n = Number(valControl.value);
                if (!Number.isNaN(n)) {
                    p.initial_state[k] = n;
                    markDirty();
                }
            });
        } else {
            valControl = createTextInput(String(v ?? ""), val => {
                p.initial_state[k] = val;
                markDirty();
            });
            valControl.style.flex = "1 1 130px";
        }

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "debug-mini-btn debug-mini-danger";
        delBtn.textContent = "×";
        delBtn.addEventListener("click", () => {
            delete p.initial_state[k];
            markDirty({ renderMain: true });
        });

        row.append(keyIn, typeSel, valControl, delBtn);
        varList.appendChild(row);
    });

    stateCard.appendChild(varList);

    // Status Bar editor
    const sbBox = document.createElement("div");
    sbBox.className = "studio-subcard";
    const sbHeader = document.createElement("div");
    sbHeader.className = "studio-card-header";
    const sbLbl = document.createElement("strong");
    sbLbl.textContent = "Barra de Status (status_bar)";
    const addSbBtn = document.createElement("button");
    addSbBtn.type = "button";
    addSbBtn.className = "modal-btn";
    addSbBtn.textContent = "+ Atributo";
    addSbBtn.addEventListener("click", () => {
        const firstVar = Object.keys(p.initial_state)[0] || "energia";
        p.status_bar.push({ var: firstVar, label: firstVar });
        markDirty({ renderMain: true });
    });
    sbHeader.append(sbLbl, addSbBtn);
    sbBox.appendChild(sbHeader);

    p.status_bar.forEach((item, idx) => {
        const row = document.createElement("div");
        row.className = "studio-row-inline";
        const varIn = createTextInput(item.var || "", val => {
            item.var = val;
            markDirty();
        }, "variável");
        varIn.style.flex = "1 1 110px";

        const lblIn = createTextInput(item.label || "", val => {
            item.label = val;
            markDirty();
        }, "rótulo");
        lblIn.style.flex = "1 1 110px";

        const maxIn = document.createElement("input");
        maxIn.type = "number";
        maxIn.className = "studio-input";
        maxIn.style.width = "85px";
        maxIn.placeholder = "max";
        maxIn.value = item.max !== undefined ? String(item.max) : "";
        maxIn.addEventListener("input", () => {
            if (maxIn.value.trim() === "") delete item.max;
            else {
                const num = Number(maxIn.value);
                if (!Number.isNaN(num)) item.max = num;
            }
            markDirty();
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "debug-mini-btn debug-mini-danger";
        delBtn.textContent = "×";
        delBtn.addEventListener("click", () => {
            p.status_bar.splice(idx, 1);
            markDirty({ renderMain: true });
        });

        row.append(varIn, lblIn, maxIn, delBtn);
        sbBox.appendChild(row);
    });

    stateCard.appendChild(sbBox);
    container.appendChild(stateCard);

    // 4. Theme editor
    const themeCard = document.createElement("section");
    themeCard.className = "studio-card";
    const thHeader = document.createElement("div");
    thHeader.className = "studio-card-header";
    const thTitle = document.createElement("h3");
    thTitle.textContent = "Tema Visual (theme)";
    thHeader.appendChild(thTitle);
    themeCard.appendChild(thHeader);

    const thTop = document.createElement("div");
    thTop.className = "studio-grid-2";
    const modeSel = document.createElement("select");
    modeSel.className = "studio-select";
    ["dark", "light", "auto"].forEach(m => {
        const opt = document.createElement("option");
        opt.value = m;
        opt.textContent = m;
        opt.selected = (p.theme.default_mode || "dark") === m;
        modeSel.appendChild(opt);
    });
    modeSel.addEventListener("change", () => {
        p.theme.default_mode = modeSel.value;
        markDirty();
    });
    thTop.append(
        createLabeledField("Modo padrão (default_mode)", modeSel),
        createCheckboxField("Permitir alternância pelo jogador", p.theme.allow_toggle !== false, v => {
            p.theme.allow_toggle = v;
            markDirty();
        })
    );
    themeCard.appendChild(thTop);

    ["dark", "light"].forEach(paletteKey => {
        if (!p.theme[paletteKey] || typeof p.theme[paletteKey] !== "object") {
            p.theme[paletteKey] = {};
        }
        const palBox = document.createElement("div");
        palBox.className = "studio-subcard";
        const palTitle = document.createElement("strong");
        palTitle.textContent = paletteKey === "dark" ? "Paleta Escura (dark)" : "Paleta Clara (light)";
        palBox.appendChild(palTitle);

        const palGrid = document.createElement("div");
        palGrid.className = "studio-grid-3";
        THEME_COLOR_KEYS.forEach(({ key, label }) => {
            const pair = document.createElement("div");
            pair.className = "studio-color-pair";

            const colorPicker = document.createElement("input");
            colorPicker.type = "color";
            const currentHex = /^#[0-9a-f]{6}$/i.test(p.theme[paletteKey][key] || "")
                ? p.theme[paletteKey][key]
                : paletteKey === "dark"
                  ? "#16202a"
                  : "#fbf8f1";
            colorPicker.value = currentHex;

            const hexInput = createTextInput(p.theme[paletteKey][key] || "", val => {
                if (val.trim()) p.theme[paletteKey][key] = val.trim();
                else delete p.theme[paletteKey][key];
                if (/^#[0-9a-f]{6}$/i.test(val.trim())) {
                    colorPicker.value = val.trim();
                }
                markDirty();
            }, "#hex");

            colorPicker.addEventListener("input", () => {
                p.theme[paletteKey][key] = colorPicker.value;
                hexInput.value = colorPicker.value;
                markDirty();
            });

            pair.append(colorPicker, hexInput);
            palGrid.appendChild(createLabeledField(label, pair));
        });
        palBox.appendChild(palGrid);
        themeCard.appendChild(palBox);
    });

    container.appendChild(themeCard);
}

function renderSceneForm(container, screen) {
    // 1. Identity & actions
    const topCard = document.createElement("section");
    topCard.className = "studio-card";

    const header = document.createElement("div");
    header.className = "studio-card-header";
    const h2 = document.createElement("h2");
    h2.textContent = `Cena: ${screen.title || screen.id}`;

    const headerBtns = document.createElement("div");
    headerBtns.className = "studio-row-inline";

    const setStartBtn = document.createElement("button");
    setStartBtn.type = "button";
    setStartBtn.className = "modal-btn";
    setStartBtn.disabled = studio.project.start_screen_id === screen.id;
    setStartBtn.textContent =
        studio.project.start_screen_id === screen.id ? "Cena Inicial" : "Definir como início";
    setStartBtn.addEventListener("click", () => {
        studio.project.start_screen_id = screen.id;
        markDirty({ renderMain: true, renderSidebar: true });
    });

    const testHereBtn = document.createElement("button");
    testHereBtn.type = "button";
    testHereBtn.className = "modal-btn modal-btn-primary";
    testHereBtn.textContent = "Testar desta cena";
    testHereBtn.addEventListener("click", () =>
        openPreviewAt({ startScreenId: screen.id, showTitle: false })
    );

    headerBtns.append(setStartBtn, testHereBtn);
    header.append(h2, headerBtns);
    topCard.appendChild(header);

    const idTitleGrid = document.createElement("div");
    idTitleGrid.className = "studio-grid-2";

    const idInput = createTextInput(screen.id, () => {});
    idInput.addEventListener("change", () => {
        if (!renameSceneId(screen.id, idInput.value)) {
            idInput.value = screen.id;
        }
    });

    const titleInput = createTextInput(screen.title || "", val => {
        screen.title = val;
        h2.textContent = `Cena: ${val || screen.id}`;
        markDirty({ renderSidebar: true });
    });

    idTitleGrid.append(
        createLabeledField("ID da Cena (Enter/blur para renomear links)", idInput),
        createLabeledField("Título da Cena", titleInput)
    );
    topCard.appendChild(idTitleGrid);

    // Narrative Text + formatting toolbar
    const formatBar = document.createElement("div");
    formatBar.className = "studio-format-bar";

    const textArea = document.createElement("textarea");
    textArea.className = "studio-textarea";
    textArea.value = Array.isArray(screen.text) ? screen.text.join("\n\n") : screen.text || "";
    textArea.addEventListener("input", () => {
        const blocks = textArea.value
            .split(/\r?\n\s*\r?\n/)
            .map(s => s.trim())
            .filter(Boolean);
        screen.text = blocks.length > 0 ? blocks : [""];
        markDirty();
    });

    const wrapSelection = (prefix, suffix) => {
        const start = textArea.selectionStart;
        const end = textArea.selectionEnd;
        const selected = textArea.value.slice(start, end) || "texto";
        textArea.setRangeText(`${prefix}${selected}${suffix}`, start, end, "select");
        textArea.dispatchEvent(new Event("input"));
        textArea.focus();
    };

    [
        { label: "Negrito", action: () => wrapSelection("**", "**") },
        { label: "Itálico", action: () => wrapSelection("*", "*") },
        { label: "Código", action: () => wrapSelection("`", "`") },
    ].forEach(item => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "debug-mini-btn";
        b.textContent = item.label;
        b.addEventListener("click", item.action);
        formatBar.appendChild(b);
    });

    const varNames = Object.keys(studio.project?.initial_state || {});
    if (varNames.length > 0) {
        const varSel = document.createElement("select");
        varSel.className = "debug-select";
        varSel.style.width = "auto";
        const placeholderOpt = document.createElement("option");
        placeholderOpt.value = "";
        placeholderOpt.textContent = "Inserir {{variável}}...";
        varSel.appendChild(placeholderOpt);
        [...varNames, "inventory"].forEach(v => {
            const opt = document.createElement("option");
            opt.value = v;
            opt.textContent = `{{${v}}}`;
            varSel.appendChild(opt);
        });
        varSel.addEventListener("change", () => {
            if (!varSel.value) return;
            const pos = textArea.selectionStart;
            textArea.setRangeText(`{{${varSel.value}}}`, pos, pos, "end");
            varSel.value = "";
            textArea.dispatchEvent(new Event("input"));
            textArea.focus();
        });
        formatBar.appendChild(varSel);
    }

    topCard.append(formatBar, createLabeledField("Texto Narrativo (separe parágrafos com linha em branco)", textArea));
    container.appendChild(topCard);

    // 2. Media (Image & Audio)
    const mediaCard = document.createElement("section");
    mediaCard.className = "studio-card";
    const mHeader = document.createElement("div");
    mHeader.className = "studio-card-header";
    const mTitle = document.createElement("h3");
    mTitle.textContent = "Ilustração e Áudio da Cena";
    mHeader.appendChild(mTitle);
    mediaCard.appendChild(mHeader);

    const imgCfg = normalizeImageConfig(screen.image);
    const imgGrid = document.createElement("div");
    imgGrid.className = "studio-grid-2";

    const previewImg = document.createElement("img");
    previewImg.className = "studio-image-preview";
    previewImg.alt = imgCfg?.alt || "";
    if (imgCfg?.src) {
        previewImg.src = imgCfg.src;
    } else {
        previewImg.hidden = true;
    }
    previewImg.addEventListener("error", () => {
        previewImg.hidden = true;
    });

    const ensureImageObj = () => {
        if (!screen.image || typeof screen.image !== "object") {
            screen.image = { src: typeof screen.image === "string" ? screen.image : "" };
        }
        return screen.image;
    };

    imgGrid.append(
        createLabeledField(
            "Imagem (src)",
            createTextInput(imgCfg?.src || "", val => {
                if (!val.trim()) {
                    screen.image = "";
                    previewImg.hidden = true;
                } else {
                    const obj = ensureImageObj();
                    obj.src = val;
                    previewImg.src = val;
                    previewImg.hidden = false;
                }
                markDirty();
            }, "./data/assets/images/cena.jpg")
        ),
        createLabeledField(
            "Legenda (caption)",
            createTextInput(imgCfg?.caption || "", val => {
                const obj = ensureImageObj();
                obj.caption = val;
                markDirty();
            })
        ),
        createLabeledField(
            "Texto Alternativo (alt)",
            createTextInput(imgCfg?.alt || "", val => {
                const obj = ensureImageObj();
                obj.alt = val;
                markDirty();
            })
        ),
        createLabeledField(
            "BGM da Cena (audio.bgm)",
            createTextInput(screen.audio?.bgm || "", val => {
                if (!screen.audio || typeof screen.audio !== "object") screen.audio = {};
                if (!val.trim()) delete screen.audio.bgm;
                else screen.audio.bgm = val.trim();
                if (Object.keys(screen.audio).length === 0) delete screen.audio;
                markDirty();
            }, "./data/assets/audio/tema.wav ou ambient:mist")
        )
    );

    mediaCard.append(imgGrid, previewImg);
    container.appendChild(mediaCard);

    // 3. Scene Effects
    const effCard = document.createElement("section");
    effCard.className = "studio-card";
    const eHeader = document.createElement("div");
    eHeader.className = "studio-card-header";
    const eTitle = document.createElement("h3");
    eTitle.textContent = `Efeitos ao Entrar na Cena (${(screen.effects || []).length})`;
    const addEffBtn = document.createElement("button");
    addEffBtn.type = "button";
    addEffBtn.className = "modal-btn";
    addEffBtn.textContent = "+ Efeito";
    addEffBtn.addEventListener("click", () => {
        if (!Array.isArray(screen.effects)) screen.effects = [];
        screen.effects.push({ op: "add", var: "passos", value: 1 });
        markDirty({ renderMain: true });
    });
    eHeader.append(eTitle, addEffBtn);
    effCard.appendChild(eHeader);

    if (Array.isArray(screen.effects) && screen.effects.length > 0) {
        effCard.appendChild(renderEffectsListEditor(screen.effects, () => markDirty({ renderMain: true })));
    }
    container.appendChild(effCard);

    // 4. Options
    if (!Array.isArray(screen.options)) screen.options = [];
    const optsCard = document.createElement("section");
    optsCard.className = "studio-card";
    const oHeader = document.createElement("div");
    oHeader.className = "studio-card-header";
    const oTitle = document.createElement("h3");
    oTitle.textContent = `Escolhas / Opções (${screen.options.length})`;
    const addOptBtn = document.createElement("button");
    addOptBtn.type = "button";
    addOptBtn.className = "modal-btn modal-btn-primary";
    addOptBtn.textContent = "+ Adicionar Opção";
    addOptBtn.addEventListener("click", () => {
        screen.options.push({
            text: "Nova escolha",
            next_screen_id: studio.project.start_screen_id || screen.id,
        });
        markDirty({ renderMain: true, renderSidebar: true });
    });
    oHeader.append(oTitle, addOptBtn);
    optsCard.appendChild(oHeader);

    screen.options.forEach((opt, idx) => {
        optsCard.appendChild(renderOptionEditor(screen, opt, idx));
    });
    container.appendChild(optsCard);

    // 5. Ending
    const endCard = document.createElement("section");
    endCard.className = "studio-card";
    const endHeader = document.createElement("div");
    endHeader.className = "studio-card-header";
    const endTitle = document.createElement("h3");
    endTitle.textContent = "Encerramento (ending)";
    endHeader.appendChild(endTitle);
    endCard.appendChild(endHeader);

    const hasEnding = Boolean(screen.ending);
    endCard.appendChild(
        createCheckboxField("Esta cena é um Final da história", hasEnding, checked => {
            if (checked) {
                screen.ending = {
                    id: screen.id,
                    type: "good",
                    badge: "Final",
                    title: screen.title || "Fim da Aventura",
                    summary: "",
                };
            } else {
                delete screen.ending;
            }
            markDirty({ renderMain: true, renderSidebar: true });
        })
    );

    if (screen.ending && typeof screen.ending === "object") {
        const endGrid = document.createElement("div");
        endGrid.className = "studio-grid-2";

        const typeSel = document.createElement("select");
        typeSel.className = "studio-select";
        ENDING_TYPES.forEach(t => {
            const opt = document.createElement("option");
            opt.value = t;
            opt.textContent = t;
            opt.selected = (screen.ending.type || "neutral") === t;
            typeSel.appendChild(opt);
        });
        typeSel.addEventListener("change", () => {
            screen.ending.type = typeSel.value;
            markDirty();
        });

        endGrid.append(
            createLabeledField("Tipo", typeSel),
            createLabeledField(
                "Selo (badge)",
                createTextInput(screen.ending.badge || "", val => {
                    screen.ending.badge = val;
                    markDirty();
                })
            ),
            createLabeledField(
                "Título do Modal",
                createTextInput(screen.ending.title || "", val => {
                    screen.ending.title = val;
                    markDirty();
                })
            ),
            createLabeledField(
                "Resumo do Desfecho",
                createTextInput(screen.ending.summary || "", val => {
                    screen.ending.summary = val;
                    markDirty();
                })
            )
        );
        endCard.appendChild(endGrid);
    }
    container.appendChild(endCard);

    // 6. Collapsible JSON preview/editor
    const jsonCard = document.createElement("section");
    jsonCard.className = "studio-card";
    const jsonHeader = document.createElement("div");
    jsonHeader.className = "studio-card-header";
    const jsonTitle = document.createElement("h3");
    jsonTitle.textContent = "JSON da Cena";
    const toggleJsonBtn = document.createElement("button");
    toggleJsonBtn.type = "button";
    toggleJsonBtn.className = "modal-btn";
    toggleJsonBtn.textContent = studio.showSceneJson ? "Ocultar JSON" : "Ver / Editar JSON";
    toggleJsonBtn.addEventListener("click", () => {
        studio.showSceneJson = !studio.showSceneJson;
        renderEditorMainPane();
    });
    jsonHeader.append(jsonTitle, toggleJsonBtn);
    jsonCard.appendChild(jsonHeader);

    if (studio.showSceneJson) {
        const jsonArea = document.createElement("textarea");
        jsonArea.className = "studio-textarea";
        jsonArea.value = JSON.stringify(screen, null, 4);

        const applyJsonBtn = document.createElement("button");
        applyJsonBtn.type = "button";
        applyJsonBtn.className = "modal-btn modal-btn-primary";
        applyJsonBtn.textContent = "Aplicar JSON";
        applyJsonBtn.addEventListener("click", () => {
            try {
                const parsed = JSON.parse(jsonArea.value);
                if (!parsed || typeof parsed !== "object" || typeof parsed.id !== "string") {
                    showStudioToast("JSON inválido: campo 'id' obrigatório.");
                    return;
                }
                const oldId = screen.id;
                if (parsed.id !== oldId) {
                    delete studio.screens[oldId];
                    studio.project.story_files = (studio.project.story_files || []).map(x =>
                        x === oldId ? parsed.id : x
                    );
                    if (studio.project.start_screen_id === oldId) {
                        studio.project.start_screen_id = parsed.id;
                    }
                    studio.selectedTarget = parsed.id;
                }
                studio.screens[parsed.id] = parsed;
                markDirty({ renderMain: true, renderSidebar: true });
                showStudioToast("JSON da cena aplicado.");
            } catch (err) {
                showStudioToast(`Erro de sintaxe JSON: ${err.message}`);
            }
        });

        jsonCard.append(jsonArea, applyJsonBtn);
    }

    container.appendChild(jsonCard);
}

function renderOptionEditor(screen, opt, idx) {
    const box = document.createElement("div");
    box.className = "studio-subcard";

    const topRow = document.createElement("div");
    topRow.className = "studio-card-header";
    const lbl = document.createElement("strong");
    lbl.textContent = `Opção #${idx + 1}`;

    const btnGroup = document.createElement("div");
    btnGroup.className = "studio-row-inline";

    const upBtn = document.createElement("button");
    upBtn.type = "button";
    upBtn.className = "debug-mini-btn";
    upBtn.disabled = idx === 0;
    upBtn.textContent = "↑";
    upBtn.addEventListener("click", () => {
        const tmp = screen.options[idx - 1];
        screen.options[idx - 1] = opt;
        screen.options[idx] = tmp;
        markDirty({ renderMain: true });
    });

    const downBtn = document.createElement("button");
    downBtn.type = "button";
    downBtn.className = "debug-mini-btn";
    downBtn.disabled = idx === screen.options.length - 1;
    downBtn.textContent = "↓";
    downBtn.addEventListener("click", () => {
        const tmp = screen.options[idx + 1];
        screen.options[idx + 1] = opt;
        screen.options[idx] = tmp;
        markDirty({ renderMain: true });
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "debug-mini-btn debug-mini-danger";
    delBtn.textContent = "Remover";
    delBtn.addEventListener("click", () => {
        screen.options.splice(idx, 1);
        markDirty({ renderMain: true, renderSidebar: true });
    });

    btnGroup.append(upBtn, downBtn, delBtn);
    topRow.append(lbl, btnGroup);
    box.appendChild(topRow);

    const grid = document.createElement("div");
    grid.className = "studio-grid-2";

    grid.appendChild(
        createLabeledField(
            "Texto do Botão",
            createTextInput(opt.text || "", val => {
                opt.text = val;
                markDirty();
            })
        )
    );

    const targetWrap = document.createElement("div");
    targetWrap.className = "studio-row-inline";

    const targetSel = document.createElement("select");
    targetSel.className = "studio-select";
    targetSel.style.flex = "1 1 160px";

    const currentTarget = opt.next_screen_id ?? opt.destiny ?? "";
    const allIds = studio.project?.story_files || Object.keys(studio.screens);
    allIds.forEach(id => {
        const o = document.createElement("option");
        o.value = id;
        o.textContent = `${id} — ${studio.screens[id]?.title || id}`;
        o.selected = id === currentTarget;
        targetSel.appendChild(o);
    });
    if (currentTarget && !studio.screens[currentTarget]) {
        const brokenOpt = document.createElement("option");
        brokenOpt.value = currentTarget;
        brokenOpt.textContent = `${currentTarget} [QUEBRADO]`;
        brokenOpt.selected = true;
        targetSel.appendChild(brokenOpt);
    }
    targetSel.addEventListener("change", () => {
        opt.next_screen_id = targetSel.value;
        delete opt.destiny;
        markDirty({ renderSidebar: true });
    });

    const newTargetBtn = document.createElement("button");
    newTargetBtn.type = "button";
    newTargetBtn.className = "debug-mini-btn";
    newTargetBtn.title = "Criar nova cena e conectar aqui";
    newTargetBtn.textContent = "+ Nova";
    newTargetBtn.addEventListener("click", () => {
        const newId = generateUniqueSceneId(opt.text || "cena");
        studio.screens[newId] = {
            id: newId,
            title: opt.text || "Nova Cena",
            text: ["Continuação da história..."],
            image: "",
            options: [],
        };
        opt.next_screen_id = newId;
        syncStoryFilesList();
        markDirty({ renderMain: true, renderSidebar: true });
        showStudioToast(`Cena "${newId}" criada e conectada.`);
    });

    targetWrap.append(targetSel, newTargetBtn);
    grid.appendChild(createLabeledField("Destino (next_screen_id)", targetWrap));
    box.appendChild(grid);

    // Conditions & Effects quick buttons
    const subRow = document.createElement("div");
    subRow.className = "studio-row-inline";

    const addCondBtn = document.createElement("button");
    addCondBtn.type = "button";
    addCondBtn.className = "debug-mini-btn";
    addCondBtn.textContent = `+ Condição (${(opt.conditions || []).length})`;
    addCondBtn.addEventListener("click", () => {
        if (!Array.isArray(opt.conditions)) opt.conditions = [];
        const firstVar = Object.keys(studio.project?.initial_state || {})[0] || "pistas";
        opt.conditions.push({ var: firstVar, op: ">=", value: 1 });
        markDirty({ renderMain: true });
    });

    const addEffBtn = document.createElement("button");
    addEffBtn.type = "button";
    addEffBtn.className = "debug-mini-btn";
    addEffBtn.textContent = `+ Efeito (${(opt.effects || []).length})`;
    addEffBtn.addEventListener("click", () => {
        if (!Array.isArray(opt.effects)) opt.effects = [];
        opt.effects.push({ op: "add", var: "passos", value: 1 });
        markDirty({ renderMain: true });
    });

    const sfxInput = createTextInput(opt.sfx || "", val => {
        if (!val.trim()) delete opt.sfx;
        else opt.sfx = val.trim();
        markDirty();
    }, "sfx (ex: preset:pickup)");
    sfxInput.style.flex = "1 1 160px";

    subRow.append(addCondBtn, addEffBtn, sfxInput);
    box.appendChild(subRow);

    if (Array.isArray(opt.conditions) && opt.conditions.length > 0) {
        const condModeRow = document.createElement("div");
        condModeRow.className = "studio-grid-2";

        const modeSel = document.createElement("select");
        modeSel.className = "studio-select";
        ["hide", "disable"].forEach(m => {
            const o = document.createElement("option");
            o.value = m;
            o.textContent = m === "hide" ? "Ocultar quando falsa (hide)" : "Desabilitar quando falsa (disable)";
            o.selected = (opt.condition_mode || "hide") === m;
            modeSel.appendChild(o);
        });
        modeSel.addEventListener("change", () => {
            opt.condition_mode = modeSel.value;
            markDirty({ renderMain: true });
        });

        condModeRow.appendChild(createLabeledField("Modo da Condição", modeSel));
        if (opt.condition_mode === "disable") {
            condModeRow.appendChild(
                createLabeledField(
                    "Texto quando desabilitada",
                    createTextInput(opt.disabled_text || "", val => {
                        opt.disabled_text = val;
                        markDirty();
                    })
                )
            );
        }
        box.appendChild(condModeRow);
        box.appendChild(
            renderConditionsListEditor(opt.conditions, () => markDirty({ renderMain: true }))
        );
    }

    if (Array.isArray(opt.effects) && opt.effects.length > 0) {
        box.appendChild(
            renderEffectsListEditor(opt.effects, () => markDirty({ renderMain: true }))
        );
    }

    return box;
}

function renderEffectsListEditor(effects, onStructChange) {
    const wrap = document.createElement("div");
    wrap.className = "studio-vars-list";
    wrap.style.display = "flex";
    wrap.style.flexDirection = "column";
    wrap.style.gap = "0.4rem";

    effects.forEach((eff, idx) => {
        const row = document.createElement("div");
        row.className = "studio-row-inline";

        const opSel = document.createElement("select");
        opSel.className = "studio-select";
        opSel.style.width = "165px";
        EFFECT_OPS.forEach(item => {
            const o = document.createElement("option");
            o.value = item.op;
            o.textContent = item.label;
            o.selected = eff.op === item.op;
            opSel.appendChild(o);
        });
        opSel.addEventListener("change", () => {
            eff.op = opSel.value;
            onStructChange();
        });
        row.appendChild(opSel);

        if (["set", "add", "subtract", "remove"].includes(eff.op)) {
            const varIn = createTextInput(eff.var || "", val => {
                eff.var = val;
                markDirty();
            }, "variável");
            varIn.style.flex = "1 1 110px";
            row.appendChild(varIn);

            if (eff.op !== "remove") {
                const valIn = createTextInput(
                    eff.value !== undefined ? String(eff.value) : "",
                    val => {
                        const trimmed = val.trim();
                        if (trimmed === "true") eff.value = true;
                        else if (trimmed === "false") eff.value = false;
                        else if (trimmed !== "" && !Number.isNaN(Number(trimmed))) eff.value = Number(trimmed);
                        else eff.value = val;
                        markDirty();
                    },
                    "valor"
                );
                valIn.style.flex = "1 1 90px";
                row.appendChild(valIn);
            }
        } else if (["add_item", "remove_item"].includes(eff.op)) {
            const itemIn = createTextInput(eff.item || "", val => {
                eff.item = val;
                markDirty();
            }, "nome do item");
            itemIn.style.flex = "1 1 140px";
            row.appendChild(itemIn);
        }

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "debug-mini-btn debug-mini-danger";
        delBtn.textContent = "×";
        delBtn.addEventListener("click", () => {
            effects.splice(idx, 1);
            onStructChange();
        });

        row.appendChild(delBtn);
        wrap.appendChild(row);
    });

    return wrap;
}

function renderConditionsListEditor(conditions, onStructChange) {
    const wrap = document.createElement("div");
    wrap.style.display = "flex";
    wrap.style.flexDirection = "column";
    wrap.style.gap = "0.4rem";

    conditions.forEach((cond, idx) => {
        const row = document.createElement("div");
        row.className = "studio-row-inline";

        const kind = "has_item" in cond ? "has_item" : "missing_item" in cond ? "missing_item" : "var";
        const kindSel = document.createElement("select");
        kindSel.className = "studio-select";
        kindSel.style.width = "130px";
        [
            { k: "var", l: "Variável" },
            { k: "has_item", l: "Tem item" },
            { k: "missing_item", l: "Sem item" },
        ].forEach(it => {
            const o = document.createElement("option");
            o.value = it.k;
            o.textContent = it.l;
            o.selected = kind === it.k;
            kindSel.appendChild(o);
        });
        kindSel.addEventListener("change", () => {
            const nextKind = kindSel.value;
            Object.keys(cond).forEach(k => delete cond[k]);
            if (nextKind === "var") {
                cond.var = "pistas";
                cond.op = ">=";
                cond.value = 1;
            } else {
                cond[nextKind] = "Chave";
            }
            onStructChange();
        });
        row.appendChild(kindSel);

        if (kind === "var") {
            const varIn = createTextInput(cond.var || "", val => {
                cond.var = val;
                markDirty();
            }, "variável");
            varIn.style.flex = "1 1 100px";

            const opSel = document.createElement("select");
            opSel.className = "studio-select";
            opSel.style.width = "90px";
            CONDITION_OPS.forEach(op => {
                const o = document.createElement("option");
                o.value = op;
                o.textContent = op;
                o.selected = (cond.op || "==") === op;
                opSel.appendChild(o);
            });
            opSel.addEventListener("change", () => {
                cond.op = opSel.value;
                onStructChange();
            });

            row.append(varIn, opSel);

            if (cond.op !== "truthy" && cond.op !== "falsy") {
                const valIn = createTextInput(
                    cond.value !== undefined ? String(cond.value) : "",
                    val => {
                        const t = val.trim();
                        if (t === "true") cond.value = true;
                        else if (t === "false") cond.value = false;
                        else if (t !== "" && !Number.isNaN(Number(t))) cond.value = Number(t);
                        else cond.value = val;
                        markDirty();
                    },
                    "valor"
                );
                valIn.style.flex = "1 1 80px";
                row.appendChild(valIn);
            }
        } else {
            const itemIn = createTextInput(cond[kind] || "", val => {
                cond[kind] = val;
                markDirty();
            }, "nome do item");
            itemIn.style.flex = "1 1 150px";
            row.appendChild(itemIn);
        }

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "debug-mini-btn debug-mini-danger";
        delBtn.textContent = "×";
        delBtn.addEventListener("click", () => {
            conditions.splice(idx, 1);
            onStructChange();
        });

        row.appendChild(delBtn);
        wrap.appendChild(row);
    });

    return wrap;
}

function renderPreviewPane(workspace) {
    studio.previewReady = false;

    const pane = document.createElement("div");
    pane.className = "studio-full-pane";

    const bar = document.createElement("div");
    bar.className = "studio-preview-bar";

    const leftControls = document.createElement("div");
    leftControls.className = "studio-row-inline";

    const startMenuBtn = document.createElement("button");
    startMenuBtn.type = "button";
    startMenuBtn.className = "modal-btn modal-btn-primary";
    startMenuBtn.textContent = "Reiniciar do Início";
    startMenuBtn.addEventListener("click", () => sendPreviewData({ showTitle: true }));

    const testSelBtn = document.createElement("button");
    testSelBtn.type = "button";
    testSelBtn.className = "modal-btn";
    testSelBtn.disabled = studio.selectedTarget === "__project__";
    testSelBtn.textContent =
        studio.selectedTarget !== "__project__"
            ? `Testar Cena (${studio.selectedTarget})`
            : "Selecione uma cena";
    testSelBtn.addEventListener("click", () =>
        sendPreviewData({ startScreenId: studio.selectedTarget, showTitle: false })
    );

    const refreshBtn = document.createElement("button");
    refreshBtn.type = "button";
    refreshBtn.className = "modal-btn";
    refreshBtn.textContent = "Atualizar Preview";
    refreshBtn.addEventListener("click", () =>
        sendPreviewData(studio.pendingPreviewOpts || { showTitle: true })
    );

    const debugToggleBtn = document.createElement("button");
    debugToggleBtn.type = "button";
    debugToggleBtn.className = "modal-btn";
    debugToggleBtn.textContent = "Alternar Debug";
    debugToggleBtn.addEventListener("click", () => {
        const iframe = document.getElementById("studio-preview-iframe");
        iframe?.contentWindow?.postMessage(
            { type: "af-preview-toggle-debug" },
            window.location.origin
        );
    });

    leftControls.append(startMenuBtn, testSelBtn, refreshBtn, debugToggleBtn);

    const rightControls = document.createElement("div");
    rightControls.className = "studio-row-inline";

    const deskBtn = document.createElement("button");
    deskBtn.type = "button";
    deskBtn.className = studio.previewDevice === "desktop" ? "modal-btn modal-btn-primary" : "modal-btn";
    deskBtn.textContent = "Desktop";
    deskBtn.addEventListener("click", () => {
        studio.previewDevice = "desktop";
        iframe.classList.remove("is-mobile");
        deskBtn.className = "modal-btn modal-btn-primary";
        mobBtn.className = "modal-btn";
    });

    const mobBtn = document.createElement("button");
    mobBtn.type = "button";
    mobBtn.className = studio.previewDevice === "mobile" ? "modal-btn modal-btn-primary" : "modal-btn";
    mobBtn.textContent = "Mobile (412px)";
    mobBtn.addEventListener("click", () => {
        studio.previewDevice = "mobile";
        iframe.classList.add("is-mobile");
        mobBtn.className = "modal-btn modal-btn-primary";
        deskBtn.className = "modal-btn";
    });

    rightControls.append(deskBtn, mobBtn);
    bar.append(leftControls, rightControls);

    const frameWrap = document.createElement("div");
    frameWrap.className = "studio-preview-frame-wrap";

    const iframe = document.createElement("iframe");
    iframe.id = "studio-preview-iframe";
    iframe.className =
        studio.previewDevice === "mobile"
            ? "studio-preview-iframe is-mobile"
            : "studio-preview-iframe";
    iframe.title = "Preview ao vivo do AdventureForge";
    iframe.src = "./index.html?preview=studio&debug=1";

    frameWrap.appendChild(iframe);
    pane.append(bar, frameWrap);
    workspace.appendChild(pane);
}

function renderValidationPane(workspace) {
    revalidate();

    const pane = document.createElement("div");
    pane.className = "studio-validation-pane";

    const summaryCard = document.createElement("section");
    summaryCard.className = "studio-card";
    const report = studio.validationReport;
    const header = document.createElement("div");
    header.className = "studio-card-header";
    const title = document.createElement("h2");
    title.textContent = `Relatório de Validação — ${report.errors.length} erro(s), ${report.warnings.length} aviso(s)`;
    header.appendChild(title);
    summaryCard.appendChild(header);

    const renderList = (heading, items, tone) => {
        const sub = document.createElement("div");
        sub.className = "studio-subcard";
        const h = document.createElement("strong");
        h.textContent = heading;
        sub.appendChild(h);

        const ul = document.createElement("ul");
        ul.className = "debug-msg-list";
        items.forEach(msg => {
            const li = document.createElement("li");
            li.className = `debug-msg-item debug-msg-${tone}`;
            const span = document.createElement("span");
            span.textContent = msg;
            li.appendChild(span);

            const match = msg.match(/"([^"]+)"/);
            const cand = match?.[1];
            if (cand && studio.screens[cand]) {
                const goBtn = document.createElement("button");
                goBtn.type = "button";
                goBtn.className = "debug-mini-btn";
                goBtn.textContent = "Editar";
                goBtn.addEventListener("click", () => {
                    studio.selectedTarget = cand;
                    studio.activeTab = "editor";
                    renderStudioShell();
                });
                li.appendChild(goBtn);
            }
            ul.appendChild(li);
        });
        sub.appendChild(ul);
        return sub;
    };

    if (report.errors.length > 0) {
        summaryCard.appendChild(renderList("Erros", report.errors, "err"));
    }
    if (report.warnings.length > 0) {
        summaryCard.appendChild(renderList("Avisos", report.warnings, "warn"));
    }
    if (report.errors.length === 0 && report.warnings.length === 0) {
        const ok = document.createElement("p");
        ok.className = "debug-status-ok";
        ok.textContent = "Validação OK: nenhum erro ou aviso encontrado.";
        summaryCard.appendChild(ok);
    }

    pane.appendChild(summaryCard);

    // Copyable project.json preview
    const jsonCard = document.createElement("section");
    jsonCard.className = "studio-card";
    const jHeader = document.createElement("div");
    jHeader.className = "studio-card-header";
    const jTitle = document.createElement("h3");
    jTitle.textContent = "Preview de data/project.json";
    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "modal-btn";
    copyBtn.textContent = "Copiar JSON";
    copyBtn.addEventListener("click", () => {
        navigator.clipboard?.writeText(JSON.stringify(studio.project, null, 4))
            .then(() => showStudioToast("project.json copiado."))
            .catch(() => {});
    });
    jHeader.append(jTitle, copyBtn);

    const pre = document.createElement("pre");
    pre.className = "studio-code-preview";
    pre.textContent = JSON.stringify(studio.project, null, 4);

    jsonCard.append(jHeader, pre);
    pane.appendChild(jsonCard);
    workspace.appendChild(pane);
}

window.addEventListener("message", event => {
    if (event.origin !== window.location.origin) return;
    if (event.data && event.data.type === "af-preview-ready") {
        studio.previewReady = true;
        if (studio.activeTab === "preview") {
            sendPreviewData(studio.pendingPreviewOpts || { showTitle: true });
        }
    }
});

// Bootstrap Studio
(async () => {
    const savedDraft = loadSavedDraft();
    if (savedDraft) {
        studio.draftBannerData = savedDraft;
    }

    try {
        await loadFromDataDirectory();
    } catch {
        const tpl = createEmptyTemplate();
        studio.project = tpl.project;
        studio.screens = tpl.screens;
        studio.selectedTarget = "start";
        revalidate();
    }

    renderStudioShell();
})();
