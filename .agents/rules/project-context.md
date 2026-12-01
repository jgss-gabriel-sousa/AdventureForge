# AdventureForge — Regras e Contexto do Projeto

## Visão Geral
AdventureForge é uma engine leve de ficção interativa / aventura em texto executada diretamente no navegador, construída com **HTML5, CSS3 e JavaScript (ES Modules) puros**, sem dependências externas ou etapa de build.

## Estrutura do Projeto
- `index.html` — Ponto de entrada; carrega `styles/main.css` e `scripts/main.js` (`type="module"`).
- `data/project.json` — Metadados do jogo (`title`, `lang`, lista `story_files` e `start_screen_id`).
- `data/story_files/*.json` — Arquivos individuais de tela/cena da história.
- `scripts/main.js` — Mantém o estado global exportado (`game`: `screens`, `project`, `actualScreen`, `state`, `inventory`), orquestra `navigateTo` (aplicando `effects` de opção e de cena antes de renderizar), registra eventos (`setupEvents`) e inicializa o jogo (`projectSetup`).
- `scripts/state.js` — Gerencia `game.state` e `game.inventory` (`initState`, `resetState`, `applyEffects`, `evaluateConditions`, `interpolateText`).
- `scripts/setup.js` — Carrega `project.json`, inicializa estado/inventário, configura `document.title` e `lang`, carrega todas as telas em `game.screens`, executa `validateStory` e pré-carrega imagens.
- `scripts/render.js` — Renderiza a tela atual e o painel de inventário no DOM de forma segura (via APIs DOM + `textContent`), com suporte a interpolação `{{variavel}}`, múltiplos parágrafos (`string` ou `string[]`), formatação inline controlada (`**negrito**`, `*itálico*`, `` `código` ``), opções condicionais (`hide`/`disable`) e fallback para telas não encontradas.
- `scripts/events.js` — Gerencia interações por delegação de eventos (`button[data-next-screen]`).
- `scripts/validator.js` — Valida em runtime a estrutura de `project.json` e das telas carregadas (IDs duplicados, destinos quebrados, telas órfãs).
- `scripts/utils.js` — Utilitários compartilhados (`readFromFile` via `fetch` com checagem de `response.ok` e `preloadImages`).
- `tools/validate_story.py` — Script CLI sem dependências (Python 3) para validar toda a pasta `data/`.
- `styles/main.css` — Estilos globais da interface (`header`, `main`, `main img`, `footer`, `button`).

## Contratos de Dados

### `data/project.json`
```json
{
  "title": "AdventureForge",
  "lang": "pt-BR",
  "story_files": ["start", "left", "right", "endgame"],
  "start_screen_id": "start"
}
```
- `story_files`: nomes-base (sem `.json`) dos arquivos dentro de `data/story_files/`.
- `start_screen_id`: deve corresponder ao `id` de uma tela carregada.

### Tela de História (`data/story_files/<id>.json`)
```json
{
  "id": "start",
  "title": "Título da Cena",
  "text": "Texto narrativo exibido no corpo principal.",
  "image": "",
  "options": [
    {
      "text": "Texto do botão",
      "next_screen_id": "id_da_proxima_tela"
    }
  ]
}
```
- O campo padrão para destino é `next_screen_id` (`render.js` mantém fallback para `destiny` por compatibilidade).

## Diretrizes de Desenvolvimento
1. **Zero dependências por padrão**: mantenha HTML, CSS e JS vanilla com ES Modules (`import`/`export`), a menos que o usuário peça explicitamente bibliotecas ou bundlers.
2. **Escopo de ES Modules**: evite handlers inline no HTML (`onclick="..."`); centralize interações via delegação de eventos em `scripts/events.js`.
3. **Segurança no DOM**: construa elementos com `document.createElement` e `textContent` ao exibir dados vindos de JSON, evitando injeção de HTML acidental.
4. **Carregamento via HTTP**: `readFromFile` usa `fetch("./data/...")`, portanto o projeto precisa ser aberto via servidor HTTP local (não via `file://`).
5. **Integridade da história**: toda nova tela deve ser registrada em `data/project.json` e todos os `next_screen_id` devem apontar para telas existentes.
