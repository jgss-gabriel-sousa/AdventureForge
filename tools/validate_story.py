#!/usr/bin/env python3
"""Validador automático de histórias do AdventureForge.

Verifica:
- Sintaxe JSON válida em data/project.json e data/story_files/*.json
- Arquivos ausentes ou não registrados em project.json
- IDs duplicados e campos obrigatórios (id, title, text, options)
- Destinos quebrados (next_screen_id / destiny)
- Telas órfãs (inalcançáveis a partir de start_screen_id)
"""

from collections import deque
import json
from pathlib import Path
import sys


def load_json(path: Path, errors: list[str]):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        errors.append(f"Arquivo não encontrado: {path}")
    except json.JSONDecodeError as exc:
        errors.append(f"JSON inválido em {path}: linha {exc.lineno}, coluna {exc.colno} ({exc.msg})")
    return None


def validate_data_dir(data_dir: Path) -> tuple[list[str], list[str], int]:
    errors: list[str] = []
    warnings: list[str] = []

    project_path = data_dir / "project.json"
    story_dir = data_dir / "story_files"

    project = load_json(project_path, errors)
    if not isinstance(project, dict):
        if project is not None:
            errors.append("data/project.json deve conter um objeto JSON.")
        return errors, warnings, 0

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

        screens[screen_id] = screen

    start_id = project.get("start_screen_id")
    if not isinstance(start_id, str) or start_id not in screens:
        errors.append(f"start_screen_id '{start_id}' não corresponde a nenhuma cena carregada.")

    for screen_id, screen in screens.items():
        options = screen.get("options", [])
        if not isinstance(options, list):
            continue
        for idx, opt in enumerate(options, start=1):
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
