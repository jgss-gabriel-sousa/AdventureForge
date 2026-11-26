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

        screensById.set(screen.id, screen);
    }

    const startId = project.start_screen_id;
    if (typeof startId !== "string" || !screensById.has(startId)) {
        errors.push(`start_screen_id "${startId}" não corresponde a nenhuma cena carregada.`);
    }

    for (const [screenId, screen] of screensById.entries()) {
        const options = Array.isArray(screen.options) ? screen.options : [];
        options.forEach((option, index) => {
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

export function logValidationReport(report) {
    for (const warning of report.warnings) {
        console.warn(`[AdventureForge Validator] ${warning}`);
    }
    for (const error of report.errors) {
        console.error(`[AdventureForge Validator] ${error}`);
    }
}
