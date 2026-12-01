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

export function logValidationReport(report) {
    for (const warning of report.warnings) {
        console.warn(`[AdventureForge Validator] ${warning}`);
    }
    for (const error of report.errors) {
        console.error(`[AdventureForge Validator] ${error}`);
    }
}
