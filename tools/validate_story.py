#!/usr/bin/env python3
"""Validador automático de histórias do AdventureForge.

Verifica:
- Sintaxe JSON válida em data/project.json e data/story_files/*.json
- Configuração de initial_state, initial_inventory, show_inventory, title_screen, status_bar
- Arquivos ausentes ou não registrados em project.json
- IDs duplicados e campos obrigatórios (id, title, text, options)
- Efeitos (effects), condições (conditions, condition_mode) e finais (ending)
- Destinos quebrados (next_screen_id / destiny)
- Telas órfãs (inalcançáveis a partir de start_screen_id)
- Existência no disco de caminhos locais de imagens e áudio
"""

from collections import deque
import json
from pathlib import Path
import sys

VALID_EFFECT_OPS = {"set", "add", "subtract", "remove", "add_item", "remove_item", "reset"}
VALID_CONDITION_OPS = {"==", "!=", ">", ">=", "<", "<=", "truthy", "falsy"}
VALID_CONDITION_MODES = {"hide", "disable"}
VALID_THEME_MODES = {"light", "dark", "auto"}
VALID_THEME_COLORS = {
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
}
VALID_THEME_FONTS = {"ui", "narrative"}
VALID_IMAGE_FITS = {"cover", "contain"}
VALID_ENDING_TYPES = {"true", "secret", "good", "neutral", "bad"}


def is_number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def is_local_media_path(raw: str) -> bool:
    trimmed = raw.strip()
    if not trimmed:
        return False
    lower = trimmed.lower()
    if lower.startswith(("http://", "https://", "data:", "preset:", "ambient:")):
        return False
    return True


def check_local_asset(project_root: Path, rel_path: str, context: str, errors: list[str]) -> None:
    if not is_local_media_path(rel_path):
        return
    clean = rel_path.strip()
    if clean.startswith("./"):
        clean = clean[2:]
    elif clean.startswith("/"):
        clean = clean[1:]
    target = (project_root / clean).resolve()
    if not target.is_file():
        errors.append(f"{context}: arquivo local não encontrado ({rel_path!r}).")


def load_json(path: Path, errors: list[str]):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        errors.append(f"Arquivo não encontrado: {path}")
    except json.JSONDecodeError as exc:
        errors.append(f"JSON inválido em {path}: linha {exc.lineno}, coluna {exc.colno} ({exc.msg})")
    return None


def validate_image_field(image, context: str, project_root: Path, errors: list[str]) -> None:
    if image is None:
        return
    if isinstance(image, str):
        check_local_asset(project_root, image, context, errors)
        return
    if not isinstance(image, dict):
        errors.append(f"{context}: deve ser string, null ou objeto {{ src, alt?, caption?, fit?, position? }}.")
        return

    src = image.get("src")
    if not isinstance(src, str) or not src.strip():
        errors.append(f"{context}: objeto de imagem exige campo 'src' não vazio.")
    else:
        check_local_asset(project_root, src, context, errors)

    if "alt" in image and not isinstance(image["alt"], str):
        errors.append(f"{context}: 'alt' deve ser string.")
    if "caption" in image and not isinstance(image["caption"], str):
        errors.append(f"{context}: 'caption' deve ser string.")
    if "fit" in image and image["fit"] not in VALID_IMAGE_FITS:
        errors.append(f"{context}: 'fit' inválido ({image['fit']!r}). Use 'cover' ou 'contain'.")
    if "position" in image and not isinstance(image["position"], str):
        errors.append(f"{context}: 'position' deve ser string.")


def validate_title_screen(title_screen, project_root: Path, errors: list[str]) -> None:
    if title_screen is None or isinstance(title_screen, bool):
        return
    if not isinstance(title_screen, dict):
        errors.append("project.json: 'title_screen' deve ser booleano ou objeto JSON.")
        return

    if "enabled" in title_screen and not isinstance(title_screen["enabled"], bool):
        errors.append("project.json: 'title_screen.enabled' deve ser booleano.")
    for field in ("subtitle", "synopsis", "credits"):
        if field in title_screen and not isinstance(title_screen[field], str):
            errors.append(f"project.json: 'title_screen.{field}' deve ser string.")
    if "bgm" in title_screen and title_screen["bgm"] is not None:
        if not isinstance(title_screen["bgm"], str):
            errors.append("project.json: 'title_screen.bgm' deve ser string ou null.")
        else:
            check_local_asset(project_root, title_screen["bgm"], "project.json -> title_screen.bgm", errors)
    if "cover_image" in title_screen:
        validate_image_field(
            title_screen["cover_image"],
            "project.json -> title_screen.cover_image",
            project_root,
            errors,
        )


def validate_status_bar(status_bar, errors: list[str]) -> None:
    if status_bar is None:
        return
    items = None
    if isinstance(status_bar, list):
        items = status_bar
    elif isinstance(status_bar, dict):
        if "enabled" in status_bar and not isinstance(status_bar["enabled"], bool):
            errors.append("project.json: 'status_bar.enabled' deve ser booleano.")
        if "items" in status_bar:
            if not isinstance(status_bar["items"], list):
                errors.append("project.json: 'status_bar.items' deve ser um array.")
                return
            items = status_bar["items"]
    else:
        errors.append("project.json: 'status_bar' deve ser um array ou objeto { enabled?, items? }.")
        return

    if items is None:
        return
    for idx, item in enumerate(items):
        ctx = f"project.json -> status_bar[{idx}]"
        if not isinstance(item, dict):
            errors.append(f"{ctx}: deve ser um objeto.")
            continue
        var_name = item.get("var")
        if not isinstance(var_name, str) or not var_name.strip():
            errors.append(f"{ctx}: exige campo 'var' (string não vazia).")
        for str_field in ("label", "prefix", "suffix", "icon"):
            if str_field in item and not isinstance(item[str_field], str):
                errors.append(f"{ctx}: '{str_field}' deve ser string.")
        if "max" in item and not is_number(item["max"]):
            errors.append(f"{ctx}: 'max' deve ser numérico.")


def validate_ending(ending, context: str, errors: list[str]) -> None:
    if ending is None or isinstance(ending, bool):
        return
    if not isinstance(ending, dict):
        errors.append(f"{context}: 'ending' deve ser booleano ou objeto JSON.")
        return

    if "type" in ending and ending["type"] not in VALID_ENDING_TYPES:
        errors.append(
            f"{context}: 'ending.type' inválido ({ending['type']!r}). Use true, secret, good, neutral ou bad."
        )
    for str_field in ("id", "badge", "title", "summary"):
        if str_field in ending and not isinstance(ending[str_field], str):
            errors.append(f"{context}: 'ending.{str_field}' deve ser string.")
    if "stats" in ending:
        if not isinstance(ending["stats"], list):
            errors.append(f"{context}: 'ending.stats' deve ser um array.")
        else:
            for idx, stat in enumerate(ending["stats"]):
                if not isinstance(stat, dict):
                    errors.append(f"{context}: 'ending.stats[{idx}]' deve ser um objeto.")


def validate_effects(effects, context: str, errors: list[str]) -> None:
    if effects is None:
        return
    if not isinstance(effects, list):
        errors.append(f"{context}: 'effects' deve ser um array.")
        return

    for idx, effect in enumerate(effects, start=1):
        if not isinstance(effect, dict):
            errors.append(f"{context} -> effect #{idx}: deve ser um objeto.")
            continue
        op = effect.get("op")
        if op not in VALID_EFFECT_OPS:
            errors.append(f"{context} -> effect #{idx}: operação inválida {op!r}.")
            continue
        if op in {"set", "add", "subtract", "remove"}:
            var_name = effect.get("var")
            if not isinstance(var_name, str) or not var_name.strip():
                errors.append(f"{context} -> effect #{idx}: '{op}' exige campo 'var'.")
        if op in {"add_item", "remove_item"}:
            item_name = effect.get("item")
            if not isinstance(item_name, str) or not item_name.strip():
                errors.append(f"{context} -> effect #{idx}: '{op}' exige campo 'item'.")


def validate_conditions(conditions, context: str, errors: list[str]) -> None:
    if conditions is None:
        return
    if not isinstance(conditions, list):
        errors.append(f"{context}: 'conditions' deve ser um array.")
        return

    for idx, cond in enumerate(conditions, start=1):
        if not isinstance(cond, dict):
            errors.append(f"{context} -> condition #{idx}: deve ser um objeto.")
            continue
        has_item = isinstance(cond.get("has_item"), str) and bool(cond["has_item"].strip())
        missing_item = isinstance(cond.get("missing_item"), str) and bool(cond["missing_item"].strip())
        has_var = isinstance(cond.get("var"), str) and bool(cond["var"].strip())

        if not (has_item or missing_item or has_var):
            errors.append(f"{context} -> condition #{idx}: deve definir 'var', 'has_item' ou 'missing_item'.")
            continue

        if has_var and "op" in cond and cond["op"] not in VALID_CONDITION_OPS:
            errors.append(f"{context} -> condition #{idx}: operador inválido {cond['op']!r}.")


def validate_typewriter(typewriter, context: str, errors: list[str]) -> None:
    if typewriter is None:
        return
    if isinstance(typewriter, bool):
        return
    if not isinstance(typewriter, dict):
        errors.append(f"{context}: 'typewriter' deve ser booleano ou objeto.")
        return

    if "enabled" in typewriter and not isinstance(typewriter["enabled"], bool):
        errors.append(f"{context}: 'typewriter.enabled' deve ser booleano.")

    if "speed" in typewriter:
        speed = typewriter["speed"]
        if not is_number(speed) or speed < 5 or speed > 200:
            errors.append(f"{context}: 'typewriter.speed' deve ser um número entre 5 e 200.")


def validate_theme(theme, errors: list[str]) -> None:
    if theme is None:
        return
    if not isinstance(theme, dict):
        errors.append("project.json: 'theme' deve ser um objeto JSON.")
        return

    if "default_mode" in theme and theme["default_mode"] not in VALID_THEME_MODES:
        errors.append(
            f"project.json: 'theme.default_mode' inválido ({theme['default_mode']!r}). Use 'light', 'dark' ou 'auto'."
        )

    if "allow_toggle" in theme and not isinstance(theme["allow_toggle"], bool):
        errors.append("project.json: 'theme.allow_toggle' deve ser booleano.")

    for color_group in ("colors", "light", "dark"):
        if color_group not in theme:
            continue
        group_val = theme[color_group]
        if not isinstance(group_val, dict):
            errors.append(f"project.json: 'theme.{color_group}' deve ser um objeto JSON.")
            continue
        for key, value in group_val.items():
            if key not in VALID_THEME_COLORS:
                errors.append(f"project.json: chave de cor desconhecida em 'theme.{color_group}': '{key}'.")
            elif not isinstance(value, str) or not value.strip():
                errors.append(f"project.json: 'theme.{color_group}.{key}' deve ser uma string não vazia.")

    if "fonts" in theme:
        fonts = theme["fonts"]
        if not isinstance(fonts, dict):
            errors.append("project.json: 'theme.fonts' deve ser um objeto JSON.")
        else:
            for key, value in fonts.items():
                if key not in VALID_THEME_FONTS:
                    errors.append(f"project.json: chave de fonte desconhecida em 'theme.fonts': '{key}'.")
                elif not isinstance(value, str) or not value.strip():
                    errors.append(f"project.json: 'theme.fonts.{key}' deve ser uma string não vazia.")


def validate_project_audio(audio, project_root: Path, errors: list[str]) -> None:
    if audio is None:
        return
    if not isinstance(audio, dict):
        errors.append("project.json: 'audio' deve ser um objeto JSON.")
        return

    if "bgm" in audio and audio["bgm"] is not None:
        if not isinstance(audio["bgm"], str):
            errors.append("project.json: 'audio.bgm' deve ser uma string ou null.")
        else:
            check_local_asset(project_root, audio["bgm"], "project.json -> audio.bgm", errors)

    if "volume" in audio:
        vol = audio["volume"]
        if not is_number(vol) or vol < 0 or vol > 1:
            errors.append("project.json: 'audio.volume' deve ser um número entre 0 e 1.")

    if "muted" in audio and not isinstance(audio["muted"], bool):
        errors.append("project.json: 'audio.muted' deve ser booleano.")


def validate_scene_audio(audio, context: str, project_root: Path, errors: list[str]) -> None:
    if audio is None:
        return
    if not isinstance(audio, dict):
        errors.append(f"{context}: 'audio' deve ser um objeto JSON.")
        return

    if "bgm" in audio and audio["bgm"] is not None:
        if not isinstance(audio["bgm"], str):
            errors.append(f"{context}: 'audio.bgm' deve ser uma string ou null.")
        else:
            check_local_asset(project_root, audio["bgm"], f"{context} -> audio.bgm", errors)

    if "sfx" in audio:
        if not isinstance(audio["sfx"], str) or not audio["sfx"].strip():
            errors.append(f"{context}: 'audio.sfx' deve ser uma string não vazia.")
        else:
            check_local_asset(project_root, audio["sfx"], f"{context} -> audio.sfx", errors)


def validate_data_dir(data_dir: Path) -> tuple[list[str], list[str], int]:
    errors: list[str] = []
    warnings: list[str] = []

    project_root = data_dir.parent
    project_path = data_dir / "project.json"
    story_dir = data_dir / "story_files"

    project = load_json(project_path, errors)
    if not isinstance(project, dict):
        if project is not None:
            errors.append("data/project.json deve conter um objeto JSON.")
        return errors, warnings, 0

    if "initial_state" in project and not isinstance(project["initial_state"], dict):
        errors.append("project.json: 'initial_state' deve ser um objeto JSON.")

    if "initial_inventory" in project:
        inv = project["initial_inventory"]
        if not isinstance(inv, list) or not all(isinstance(i, str) for i in inv):
            errors.append("project.json: 'initial_inventory' deve ser um array de strings.")

    if "show_inventory" in project and not isinstance(project["show_inventory"], bool):
        errors.append("project.json: 'show_inventory' deve ser booleano.")

    for bool_field in ("autosave", "allow_undo", "show_history", "transitions", "debug"):
        if bool_field in project and not isinstance(project[bool_field], bool):
            errors.append(f"project.json: '{bool_field}' deve ser booleano.")

    for text_field in ("subtitle", "synopsis", "credits"):
        if text_field in project and not isinstance(project[text_field], str):
            errors.append(f"project.json: '{text_field}' deve ser uma string.")

    if "save_slots" in project:
        slots = project["save_slots"]
        if not isinstance(slots, int) or isinstance(slots, bool) or slots < 1 or slots > 10:
            errors.append("project.json: 'save_slots' deve ser um inteiro entre 1 e 10.")

    if "cover_image" in project:
        validate_image_field(project["cover_image"], "project.json -> cover_image", project_root, errors)
    if "title_screen" in project:
        validate_title_screen(project["title_screen"], project_root, errors)
    if "status_bar" in project:
        validate_status_bar(project["status_bar"], errors)
    if "typewriter" in project:
        validate_typewriter(project["typewriter"], "project.json", errors)
    if "theme" in project:
        validate_theme(project["theme"], errors)
    if "audio" in project:
        validate_project_audio(project["audio"], project_root, errors)

    story_files = project.get("story_files")
    if not isinstance(story_files, list) or len(story_files) == 0:
        errors.append("project.json deve conter um array não vazio em 'story_files'.")
        story_files = []

    seen_files: set[str] = set()
    for name in story_files:
        if not isinstance(name, str) or not name.strip():
            errors.append(f"Entrada inválida em story_files: {name!r}")
            continue
        if name in seen_files:
            warnings.append(f"Arquivo duplicado em project.json -> story_files: '{name}'.")
        seen_files.add(name)

    if story_dir.is_dir():
        disk_files = {p.stem for p in story_dir.glob("*.json")}
        unregistered = sorted(disk_files - seen_files)
        for name in unregistered:
            warnings.append(f"Arquivo não registrado em project.json: data/story_files/{name}.json")
    else:
        errors.append(f"Diretório de histórias não encontrado: {story_dir}")

    screens: dict[str, dict] = {}
    for name in seen_files:
        screen_path = story_dir / f"{name}.json"
        screen = load_json(screen_path, errors)
        if screen is None:
            continue
        if not isinstance(screen, dict):
            errors.append(f"Cena '{name}.json' deve conter um objeto JSON.")
            continue

        screen_id = screen.get("id")
        if not isinstance(screen_id, str) or not screen_id.strip():
            errors.append(f"Cena '{name}.json' não possui um campo 'id' válido.")
            continue

        if screen_id in screens:
            errors.append(f"ID duplicado '{screen_id}' encontrado em '{name}.json'.")
            continue

        if screen_id != name:
            warnings.append(f"Cena '{name}.json' declara id '{screen_id}' diferente do nome do arquivo.")

        if not isinstance(screen.get("title"), str):
            errors.append(f"Cena '{screen_id}' deve possuir 'title' como string.")

        text = screen.get("text")
        valid_text = isinstance(text, str) or (
            isinstance(text, list) and all(isinstance(p, str) for p in text)
        )
        if not valid_text:
            errors.append(f"Cena '{screen_id}' deve possuir 'text' como string ou array de strings.")

        options = screen.get("options", [])
        if not isinstance(options, list):
            errors.append(f"Cena '{screen_id}' possui 'options' inválido (esperado array).")

        if "image" in screen:
            validate_image_field(screen["image"], f"cena '{screen_id}' -> image", project_root, errors)
        if "ending" in screen:
            validate_ending(screen["ending"], f"cena '{screen_id}'", errors)
        validate_effects(screen.get("effects"), f"cena '{screen_id}'", errors)
        if "typewriter" in screen:
            validate_typewriter(screen["typewriter"], f"cena '{screen_id}'", errors)
        if "audio" in screen:
            validate_scene_audio(screen["audio"], f"cena '{screen_id}'", project_root, errors)

        if isinstance(options, list) and len(options) == 0 and not screen.get("ending"):
            warnings.append(
                f"Cena '{screen_id}' não possui opções e não declara 'ending' (possível beco sem saída)."
            )

        screens[screen_id] = screen

    start_id = project.get("start_screen_id")
    if not isinstance(start_id, str) or start_id not in screens:
        errors.append(f"start_screen_id '{start_id}' não corresponde a nenhuma cena carregada.")

    for screen_id, screen in screens.items():
        options = screen.get("options", [])
        if not isinstance(options, list):
            continue
        for idx, opt in enumerate(options, start=1):
            ctx = f"opção #{idx} em '{screen_id}'"
            if not isinstance(opt, dict):
                errors.append(f"Opção #{idx} em '{screen_id}' deve ser um objeto.")
                continue
            if not isinstance(opt.get("text"), str) or not opt["text"].strip():
                warnings.append(f"Opção #{idx} em '{screen_id}' está sem texto.")
            target = opt.get("next_screen_id") or opt.get("destiny")
            if not isinstance(target, str) or not target.strip():
                errors.append(f"Opção #{idx} em '{screen_id}' não define 'next_screen_id'.")
            elif target not in screens:
                errors.append(f"Destino quebrado em '{screen_id}': '{target}' não existe.")

            if "condition_mode" in opt and opt["condition_mode"] not in VALID_CONDITION_MODES:
                errors.append(f"{ctx}: 'condition_mode' inválido ({opt['condition_mode']!r}).")

            if "sfx" in opt:
                if not isinstance(opt["sfx"], str) or not opt["sfx"].strip():
                    errors.append(f"{ctx}: 'sfx' deve ser uma string não vazia.")
                else:
                    check_local_asset(project_root, opt["sfx"], f"{ctx} -> sfx", errors)

            validate_effects(opt.get("effects"), ctx, errors)
            validate_conditions(opt.get("conditions"), ctx, errors)

    if isinstance(start_id, str) and start_id in screens:
        reachable: set[str] = {start_id}
        queue: deque[str] = deque([start_id])
        while queue:
            current_id = queue.popleft()
            options = screens[current_id].get("options", [])
            if not isinstance(options, list):
                continue
            for opt in options:
                if not isinstance(opt, dict):
                    continue
                target = opt.get("next_screen_id") or opt.get("destiny")
                if isinstance(target, str) and target in screens and target not in reachable:
                    reachable.add(target)
                    queue.append(target)

        for screen_id in sorted(screens.keys()):
            if screen_id not in reachable:
                warnings.append(f"Tela órfã (inalcançável a partir de '{start_id}'): '{screen_id}'.")

    return errors, warnings, len(screens)


def main() -> int:
    default_data_dir = Path(__file__).resolve().parent.parent / "data"
    data_dir = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else default_data_dir

    errors, warnings, screen_count = validate_data_dir(data_dir)

    for warning in warnings:
        print(f"[AVISO] {warning}")
    for error in errors:
        print(f"[ERRO]  {error}")

    if errors:
        print(f"\nValidação falhou: {len(errors)} erro(s), {len(warnings)} aviso(s) ({screen_count} cena(s) analisada(s)).")
        return 1

    print(f"Validação OK: {screen_count} cena(s) verificada(s), 0 erros, {len(warnings)} aviso(s).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
