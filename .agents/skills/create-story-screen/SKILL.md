---
name: create-story-screen
description: >-
  Use esta skill quando o usuário pedir para criar, editar ou expandir cenas/telas
  de história no AdventureForge, ou validar a integridade dos links entre telas em
  data/story_files/ e data/project.json.
---

# Criar e Validar Telas de História

Siga este procedimento ao adicionar ou modificar cenas da história no AdventureForge.

## Passos

1. **Verifique o contrato atual de opções**
   - Leia [render.js](../../../scripts/render.js) e [start.json](../../../data/story_files/start.json) para confirmar qual chave de destino está ativa (`destiny` ou `next_screen_id`) e mantenha consistência entre código e JSON.

2. **Crie ou edite o arquivo da tela**
   - Salve em `data/story_files/<id>.json`.
   - Use o mesmo valor para o nome do arquivo (sem `.json`) e o campo `"id"`, em `snake_case` ou `kebab-case` minúsculo.
   - Campos esperados:
     - `id` (string): identificador único da tela.
     - `title` (string): título exibido no `<header>`.
     - `text` (string): texto narrativo exibido no `<main>`.
     - `image` (string): caminho/URL da imagem (ou `""` se não houver).
     - `options` (array): lista de escolhas `{ "text": "...", "<chave_destino>": "<id_destino>" }`. Para telas finais, use `[]` ou uma opção para reiniciar apontando para `start_screen_id`.

3. **Registre a tela em `data/project.json`**
   - Adicione o nome-base do arquivo (sem `.json`) ao array `story_files` em [project.json](../../../data/project.json), sem duplicatas.

4. **Valide a integridade do grafo da história**
   - Execute o validador CLI na raiz do projeto:
     `python tools/validate_story.py`
   - Confirme que não há erros (JSON inválido, IDs duplicados, `start_screen_id` ausente ou destinos quebrados) nem avisos indesejados (telas órfãs ou arquivos não registrados).
