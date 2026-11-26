---
name: run-local-preview
description: >-
  Use esta skill quando precisar servir o AdventureForge localmente em um servidor
  HTTP para testar o jogo no navegador, já que fetch("./data/...") não funciona
  via protocolo file://.
---

# Executar Preview Local do AdventureForge

O AdventureForge carrega `data/project.json` e `data/story_files/*.json` via `fetch()`, o que exige um servidor HTTP estático na raiz do repositório.

## Passos

1. **Inicie um servidor HTTP estático na raiz do projeto** (`d:\Git\AdventureForge`) usando uma das ferramentas disponíveis no ambiente:
   - Python: `python -m http.server 8000`
   - Node.js: `npx --yes serve . -l 8000` (ou `npx --yes http-server -p 8000`)

2. **Acesse no navegador**:
   - Abra `http://localhost:8000/`.

3. **Checklist de verificação**:
   - O título da aba e o atributo `lang` da tag `<html>` refletem `data/project.json`.
   - A tela inicial (`start_screen_id`) renderiza sem erros no console.
   - Clicar nas opções navega corretamente para as próximas telas sem `ReferenceError` ou `TypeError`.
   - Nenhuma requisição em Network retorna `404` (incluindo `data/project.json`, `data/story_files/*.json` e imagens).
