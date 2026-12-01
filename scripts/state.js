import { game } from "./main.js";

const INTERPOLATION_PATTERN = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;

let initialStateSnapshot = {};
let initialInventorySnapshot = [];

export function initState(project) {
    initialStateSnapshot = isPlainObject(project?.initial_state)
        ? structuredClone(project.initial_state)
        : {};
    initialInventorySnapshot = Array.isArray(project?.initial_inventory)
        ? [...project.initial_inventory]
        : [];

    resetState();
}

export function resetState() {
    game.state = structuredClone(initialStateSnapshot);
    game.inventory = [...initialInventorySnapshot];
}

export function applyEffects(effects) {
    if (!effects) return;
    const list = Array.isArray(effects) ? effects : [effects];

    for (const effect of list) {
        if (!isPlainObject(effect)) continue;

        switch (effect.op) {
            case "set":
                if (typeof effect.var === "string" && effect.var) {
                    game.state[effect.var] = effect.value;
                }
                break;

            case "add":
                if (typeof effect.var === "string" && effect.var) {
                    const current = Number(game.state[effect.var] ?? 0);
                    const delta = Number(effect.value ?? 1);
                    if (!Number.isNaN(current) && !Number.isNaN(delta)) {
                        game.state[effect.var] = current + delta;
                    }
                }
                break;

            case "subtract":
                if (typeof effect.var === "string" && effect.var) {
                    const current = Number(game.state[effect.var] ?? 0);
                    const delta = Number(effect.value ?? 1);
                    if (!Number.isNaN(current) && !Number.isNaN(delta)) {
                        game.state[effect.var] = current - delta;
                    }
                }
                break;

            case "remove":
                if (typeof effect.var === "string" && effect.var) {
                    delete game.state[effect.var];
                }
                break;

            case "add_item":
                if (typeof effect.item === "string" && effect.item.trim() !== "") {
                    if (effect.allow_duplicates || !game.inventory.includes(effect.item)) {
                        game.inventory.push(effect.item);
                    }
                }
                break;

            case "remove_item":
                if (typeof effect.item === "string" && effect.item.trim() !== "") {
                    const index = game.inventory.indexOf(effect.item);
                    if (index !== -1) {
                        game.inventory.splice(index, 1);
                    }
                }
                break;

            case "reset":
                resetState();
                break;

            default:
                console.warn(`[AdventureForge State] Operação de efeito desconhecida: "${effect.op}"`);
        }
    }
}

export function evaluateConditions(conditions) {
    if (!conditions) return true;
    const list = Array.isArray(conditions) ? conditions : [conditions];

    return list.every(condition => evaluateSingleCondition(condition));
}

function evaluateSingleCondition(condition) {
    if (!isPlainObject(condition)) return true;

    if (typeof condition.has_item === "string") {
        return game.inventory.includes(condition.has_item);
    }

    if (typeof condition.missing_item === "string") {
        return !game.inventory.includes(condition.missing_item);
    }

    if (typeof condition.var === "string") {
        const actual = game.state[condition.var];
        const op = condition.op ?? "==";
        const expected = condition.value;

        switch (op) {
            case "==":
                return actual === expected;
            case "!=":
                return actual !== expected;
            case ">":
                return Number(actual) > Number(expected);
            case ">=":
                return Number(actual) >= Number(expected);
            case "<":
                return Number(actual) < Number(expected);
            case "<=":
                return Number(actual) <= Number(expected);
            case "truthy":
                return Boolean(actual);
            case "falsy":
                return !actual;
            default:
                console.warn(`[AdventureForge State] Operador de condição desconhecido: "${op}"`);
                return false;
        }
    }

    return true;
}

export function interpolateText(text) {
    if (typeof text !== "string") return "";

    return text.replace(INTERPOLATION_PATTERN, (_, key) => {
        if (key === "inventory") {
            return game.inventory.length > 0 ? game.inventory.join(", ") : "vazio";
        }
        const value = game.state[key];
        return value === undefined || value === null ? "" : String(value);
    });
}

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}
