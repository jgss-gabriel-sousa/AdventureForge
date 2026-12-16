const VALID_EFFECT_OPS = new Set([
    "set",
    "add",
    "subtract",
    "remove",
    "add_item",
    "remove_item",
    "reset",
]);

const VALID_CONDITION_OPS = new Set([
    "==",
    "!=",
    ">",
    ">=",
    "<",
    "<=",
    "truthy",
    "falsy",
]);

const VALID_CONDITION_MODES = new Set(["hide", "disable"]);

const VALID_THEME_MODES = new Set(["light", "dark", "auto"]);
const VALID_THEME_COLORS = new Set([
    "bg",
    "surface",
    "surface_alt",
    "header_bg",
    "header_text",
    "text",
    "text_muted",
    "accent",
    "accent_hover",
    "accent_text",
    "border",
]);
const VALID_THEME_FONTS = new Set(["ui", "narrative"]);

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function validateStory(project, loadedEntries) {
    const errors = [];
    const warnings = [];
    const screensById = new Map();

    if (!project || typeof project !== "object") {
        return {
            valid: false,
            errors: ["project.json inválido ou ausente."],
            warnings,
        };
    }

    if (
        project.initial_state !== undefined &&
        (project.initial_state === null ||
            typeof project.initial_state !== "object" ||
            Array.isArray(project.initial_state))
    ) {
        errors.push("project.json: 'initial_state' deve ser um objeto JSON.");
    }

    if (
        project.initial_inventory !== undefined &&
        (!Array.isArray(project.initial_inventory) ||
            !project.initial_inventory.every(item => typeof item === "string"))
    ) {
        errors.push("project.json: 'initial_inventory' deve ser um array de strings.");
    }

    if (
        project.show_inventory !== undefined &&
        typeof project.show_inventory !== "boolean"
    ) {
        errors.push("project.json: 'show_inventory' deve ser booleano.");
    }

    for (const boolField of ["autosave", "allow_undo", "show_history", "transitions"]) {
        if (project[boolField] !== undefined && typeof project[boolField] !== "boolean") {
            errors.push(`project.json: '${boolField}' deve ser booleano.`);
        }
    }

    if (project.save_slots !== undefined) {
        if (
            typeof project.save_slots !== "number" ||
            !Number.isInteger(project.save_slots) ||
            project.save_slots < 1 ||
            project.save_slots > 10
        ) {
            errors.push("project.json: 'save_slots' deve ser um inteiro entre 1 e 10.");
        }
    }

    validateTypewriter(project.typewriter, "project.json", errors);
    validateTheme(project.theme, errors);
    validateProjectAudio(project.audio, errors);

    if (!Array.isArray(project.story_files) || project.story_files.length === 0) {
        errors.push("project.json deve declarar um array não vazio em 'story_files'.");
    }

    const seenFiles = new Set();
    for (const file of project.story_files ?? []) {
        if (seenFiles.has(file)) {
            warnings.push(`Arquivo duplicado em project.json -> story_files: "${file}".`);
        }
        seenFiles.add(file);
    }

    for (const entry of loadedEntries) {
        const { file, screen } = entry;

        if (!screen || typeof screen !== "object") {
            errors.push(`Cena "${file}" não é um objeto JSON válido.`);
            continue;
        }

        if (typeof screen.id !== "string" || screen.id.trim() === "") {
            errors.push(`Cena "${file}" não possui um campo "id" válido.`);
            continue;
        }

        if (screensById.has(screen.id)) {
            errors.push(`ID duplicado "${screen.id}" encontrado em "${file}.json".`);
            continue;
        }

        if (file && screen.id !== file) {
            warnings.push(`Cena "${file}.json" declara id "${screen.id}" diferente do nome do arquivo.`);
        }

        if (typeof screen.title !== "string") {
            errors.push(`Cena "${screen.id}" deve possuir "title" do tipo string.`);
        }

        const isValidText =
            typeof screen.text === "string" ||
            (Array.isArray(screen.text) && screen.text.every(item => typeof item === "string"));

        if (!isValidText) {
            errors.push(`Cena "${screen.id}" deve possuir "text" como string ou array de strings.`);
        }

        if (screen.options !== undefined && !Array.isArray(screen.options)) {
            errors.push(`Cena "${screen.id}" possui "options" inválido (esperado array).`);
        }

        validateEffects(screen.effects, `cena "${screen.id}"`, errors);
        validateTypewriter(screen.typewriter, `cena "${screen.id}"`, errors);
        validateSceneAudio(screen.audio, `cena "${screen.id}"`, errors);
        screensById.set(screen.id, screen);
    }

    const startId = project.start_screen_id;
    if (typeof startId !== "string" || !screensById.has(startId)) {
        errors.push(`start_screen_id "${startId}" não corresponde a nenhuma cena carregada.`);
    }

    for (const [screenId, screen] of screensById.entries()) {
        const options = Array.isArray(screen.options) ? screen.options : [];
        options.forEach((option, index) => {
            const ctx = `opção #${index + 1} em "${screenId}"`;
            if (!option || typeof option !== "object") {
                errors.push(`Opção #${index + 1} em "${screenId}" é inválida.`);
                return;
            }
            if (typeof option.text !== "string" || option.text.trim() === "") {
                warnings.push(`Opção #${index + 1} em "${screenId}" está sem texto.`);
            }
            const target = option.next_screen_id ?? option.destiny;
            if (!target) {
                errors.push(`Opção #${index + 1} em "${screenId}" não define "next_screen_id".`);
            } else if (!screensById.has(target)) {
                errors.push(`Destino quebrado em "${screenId}": "${target}" não existe.`);
            }

            if (
                option.condition_mode !== undefined &&
                !VALID_CONDITION_MODES.has(option.condition_mode)
            ) {
                errors.push(`${ctx}: 'condition_mode' inválido ("${option.condition_mode}").`);
            }

            if (
                option.sfx !== undefined &&
                (typeof option.sfx !== "string" || option.sfx.trim() === "")
            ) {
                errors.push(`${ctx}: 'sfx' deve ser uma string não vazia.`);
            }

            validateEffects(option.effects, ctx, errors);
            validateConditions(option.conditions, ctx, errors);
        });
    }

    if (typeof startId === "string" && screensById.has(startId)) {
        const reachable = new Set();
        const queue = [startId];
        reachable.add(startId);

        while (queue.length > 0) {
            const currentId = queue.shift();
            const current = screensById.get(currentId);
            const options = Array.isArray(current?.options) ? current.options : [];

            for (const option of options) {
                const target = option?.next_screen_id ?? option?.destiny;
                if (target && screensById.has(target) && !reachable.has(target)) {
                    reachable.add(target);
                    queue.push(target);
                }
            }
        }

        for (const screenId of screensById.keys()) {
            if (!reachable.has(screenId)) {
                warnings.push(`Tela órfã (inalcançável a partir de "${startId}"): "${screenId}".`);
            }
        }
    }

    return {
        valid: errors.length === 0,
        errors,
        warnings,
    };
}

function validateEffects(effects, context, errors) {
    if (effects === undefined) return;
    if (!Array.isArray(effects)) {
        errors.push(`${context}: 'effects' deve ser um array.`);
        return;
    }

    effects.forEach((effect, index) => {
        if (!effect || typeof effect !== "object" || Array.isArray(effect)) {
            errors.push(`${context} -> effect #${index + 1}: deve ser um objeto.`);
            return;
        }
        if (!VALID_EFFECT_OPS.has(effect.op)) {
            errors.push(`${context} -> effect #${index + 1}: operação inválida "${effect.op}".`);
            return;
        }
        if (["set", "add", "subtract", "remove"].includes(effect.op)) {
            if (typeof effect.var !== "string" || effect.var.trim() === "") {
                errors.push(`${context} -> effect #${index + 1}: '${effect.op}' exige campo 'var'.`);
            }
        }
        if (["add_item", "remove_item"].includes(effect.op)) {
            if (typeof effect.item !== "string" || effect.item.trim() === "") {
                errors.push(`${context} -> effect #${index + 1}: '${effect.op}' exige campo 'item'.`);
            }
        }
    });
}

function validateConditions(conditions, context, errors) {
    if (conditions === undefined) return;
    if (!Array.isArray(conditions)) {
        errors.push(`${context}: 'conditions' deve ser um array.`);
        return;
    }

    conditions.forEach((condition, index) => {
        if (!condition || typeof condition !== "object" || Array.isArray(condition)) {
            errors.push(`${context} -> condition #${index + 1}: deve ser um objeto.`);
            return;
        }
        const hasItem = typeof condition.has_item === "string" && condition.has_item.trim() !== "";
        const missingItem =
            typeof condition.missing_item === "string" && condition.missing_item.trim() !== "";
        const hasVar = typeof condition.var === "string" && condition.var.trim() !== "";

        if (!hasItem && !missingItem && !hasVar) {
            errors.push(
                `${context} -> condition #${index + 1}: deve definir 'var', 'has_item' ou 'missing_item'.`
            );
            return;
        }

        if (hasVar && condition.op !== undefined && !VALID_CONDITION_OPS.has(condition.op)) {
            errors.push(`${context} -> condition #${index + 1}: operador inválido "${condition.op}".`);
        }
    });
}

function validateTypewriter(typewriter, context, errors) {
    if (typewriter === undefined) return;
    if (typeof typewriter === "boolean") return;

    if (!isPlainObject(typewriter)) {
        errors.push(`${context}: 'typewriter' deve ser booleano ou objeto.`);
        return;
    }

    if (typewriter.enabled !== undefined && typeof typewriter.enabled !== "boolean") {
        errors.push(`${context}: 'typewriter.enabled' deve ser booleano.`);
    }

    if (typewriter.speed !== undefined) {
        if (
            typeof typewriter.speed !== "number" ||
            Number.isNaN(typewriter.speed) ||
            typewriter.speed < 5 ||
            typewriter.speed > 200
        ) {
            errors.push(`${context}: 'typewriter.speed' deve ser um número entre 5 e 200.`);
        }
    }
}

function validateTheme(theme, errors) {
    if (theme === undefined) return;
    if (!isPlainObject(theme)) {
        errors.push("project.json: 'theme' deve ser um objeto JSON.");
        return;
    }

    if (theme.default_mode !== undefined && !VALID_THEME_MODES.has(theme.default_mode)) {
        errors.push(
            `project.json: 'theme.default_mode' inválido ("${theme.default_mode}"). Use "light", "dark" ou "auto".`
        );
    }

    if (theme.allow_toggle !== undefined && typeof theme.allow_toggle !== "boolean") {
        errors.push("project.json: 'theme.allow_toggle' deve ser booleano.");
    }

    for (const colorGroup of ["colors", "light", "dark"]) {
        if (theme[colorGroup] === undefined) continue;
        if (!isPlainObject(theme[colorGroup])) {
            errors.push(`project.json: 'theme.${colorGroup}' deve ser um objeto JSON.`);
            continue;
        }
        for (const [key, value] of Object.entries(theme[colorGroup])) {
            if (!VALID_THEME_COLORS.has(key)) {
                errors.push(`project.json: chave de cor desconhecida em 'theme.${colorGroup}': "${key}".`);
            } else if (typeof value !== "string" || value.trim() === "") {
                errors.push(`project.json: 'theme.${colorGroup}.${key}' deve ser uma string não vazia.`);
            }
        }
    }

    if (theme.fonts !== undefined) {
        if (!isPlainObject(theme.fonts)) {
            errors.push("project.json: 'theme.fonts' deve ser um objeto JSON.");
        } else {
            for (const [key, value] of Object.entries(theme.fonts)) {
                if (!VALID_THEME_FONTS.has(key)) {
                    errors.push(`project.json: chave de fonte desconhecida em 'theme.fonts': "${key}".`);
                } else if (typeof value !== "string" || value.trim() === "") {
                    errors.push(`project.json: 'theme.fonts.${key}' deve ser uma string não vazia.`);
                }
            }
        }
    }
}

function validateProjectAudio(audio, errors) {
    if (audio === undefined) return;
    if (!isPlainObject(audio)) {
        errors.push("project.json: 'audio' deve ser um objeto JSON.");
        return;
    }

    if (audio.bgm !== undefined && audio.bgm !== null && typeof audio.bgm !== "string") {
        errors.push("project.json: 'audio.bgm' deve ser uma string ou null.");
    }

    if (audio.volume !== undefined) {
        if (
            typeof audio.volume !== "number" ||
            Number.isNaN(audio.volume) ||
            audio.volume < 0 ||
            audio.volume > 1
        ) {
            errors.push("project.json: 'audio.volume' deve ser um número entre 0 e 1.");
        }
    }

    if (audio.muted !== undefined && typeof audio.muted !== "boolean") {
        errors.push("project.json: 'audio.muted' deve ser booleano.");
    }
}

function validateSceneAudio(audio, context, errors) {
    if (audio === undefined) return;
    if (!isPlainObject(audio)) {
        errors.push(`${context}: 'audio' deve ser um objeto JSON.`);
        return;
    }

    if (audio.bgm !== undefined && audio.bgm !== null && typeof audio.bgm !== "string") {
        errors.push(`${context}: 'audio.bgm' deve ser uma string ou null.`);
    }

    if (audio.sfx !== undefined && (typeof audio.sfx !== "string" || audio.sfx.trim() === "")) {
        errors.push(`${context}: 'audio.sfx' deve ser uma string não vazia.`);
    }
}

export function logValidationReport(report) {
    for (const warning of report.warnings) {
        console.warn(`[AdventureForge Validator] ${warning}`);
    }
    for (const error of report.errors) {
        console.error(`[AdventureForge Validator] ${error}`);
    }
}
