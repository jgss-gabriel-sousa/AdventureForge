# AdventureForge — Regras e Contexto do Projeto

## Visão Geral
AdventureForge é uma engine leve de ficção interativa / aventura em texto executada diretamente no navegador, construída com **HTML5, CSS3 e JavaScript (ES Modules) puros**, sem dependências externas ou etapa de build.

## Estrutura do Projeto
- `index.html` — Ponto de entrada do player; carrega `styles/main.css` e `scripts/main.js` (`type="module"`).
- `studio.html` — Ponto de entrada do **AdventureForge Studio** (Editor Web visual); carrega `styles/main.css`, `styles/studio.css` e `scripts/studio.js` (`type="module"`).
- `data/project.json` — Metadados do jogo (`title`, `lang`, lista `story_files`, `start_screen_id` e flag opcional `debug`).
- `data/story_files/*.json` — Arquivos individuais de tela/cena da história.
- `scripts/main.js` — Mantém o estado global exportado (`game`: `screens`, `project`, `actualScreen`, `view`, `state`, `inventory`, `history`, `undoStack`, `themeMode`, `audioMuted`, `audioVolume`, `audioAutoplayBlocked`, `debugEnabled`, `debugOpen`, `previewMode`, `validationReport`, `preferences`), orquestra `showTitleScreen`, `continueGame`, `navigateTo`, `jumpToScreen`, `startNewGame`, `restoreSaveData`, `undoLastStep`, `restartGame` e o protocolo `?preview=studio`, registra eventos (`setupEvents`) e inicializa o jogo (`projectSetup`).
- `scripts/debug.js` — Painel lateral do Modo Debug / Inspetor (`?debug=1`, `Ctrl+Shift+D` ou `"debug": true`), para inspecionar/editar `game.state` e `game.inventory`, avaliar condições, validar em tempo real e saltar para qualquer cena.
- `scripts/graph.js` — Analisador de grafo (`analyzeStoryGraph`, `computeGraphLayout`) e renderizador SVG interativo (`renderStoryGraph`) compartilhado entre o Player e o Studio.
- `scripts/zip.js` — Gerador de arquivos `.zip` sem dependências (CRC-32 IEEE 802.3 + STORE + UTF-8).
- `scripts/studio.js` — Controlador do AdventureForge Studio (importa apenas `validator.js`, `utils.js`, `graph.js` e `zip.js`, sem importar `main.js`).
- `scripts/preferences.js` — Gerencia preferências de leitura do jogador (`fontSize`, `typewriterEnabled`, `typewriterSpeed`) e aplica `--af-narrative-size`.
- `scripts/state.js` — Gerencia `game.state` e `game.inventory` (`initState`, `resetState`, `applyEffects` retornando deltas, `evaluateConditions`, `interpolateText`).
- `scripts/storage.js` — Gerencia persistência local (`localStorage` com fallback em memória): autosave (`hasAutoSaveProgress`), múltiplos slots (`save_slots`), finais desbloqueados (`loadUnlockedEndings`, `recordUnlockedEnding`) e preferências por projeto.
- `scripts/history.js` — Gerencia o log cronológico da aventura (`game.history`) e a pilha de desfazer (`game.undoStack`, respeitando `allow_undo`).
- `scripts/theme.js` — Aplica tema claro/escuro (`data-theme`) e variáveis CSS customizadas (`--af-*`) a partir de `project.json` (`theme`).
- `scripts/audio.js` — Gerencia trilha de fundo (`bgm`) com crossfade suave e camadas `ambient:*`, controle de volume persistido, detecção/desbloqueio de autoplay bloqueado, efeitos sonoros (`sfx` / `preset:*`) e mudo.
- `scripts/setup.js` — Carrega `project.json`, inicializa tema, preferências, áudio, estado/inventário e histórico, configura `document.title` e `lang`, carrega todas as telas em `game.screens`, executa `validateStory` e pré-carrega imagens (`cover_image`, `title_screen.cover_image`, `screen.image`).
- `scripts/render.js` — Renderiza estados de carregamento/erro (incluindo detecção de `file://`), Menu Inicial (`title_screen`), HUD (`status_bar`, inventário, feedback de consequências), imagens com fallback elegante, narrativa com typewriter seguro, encerramento (`ending`) e modais acessíveis (Saves, Histórico, Reinício, Ajustes, Finais Desbloqueados, Sobre e Resumo do Final).
- `scripts/events.js` — Centraliza delegação de eventos de clique (`data-next-screen`, `data-action`) e teclado (atalhos `1`–`9`, setas, `Ctrl+Z`, `Escape`, trap de foco em modais).
- `scripts/validator.js` — Valida em runtime a estrutura de `project.json` (incluindo `theme`, `audio`, `typewriter`, `save_slots`, flags de UX) e das telas carregadas (IDs duplicados, destinos quebrados, telas órfãs).
- `scripts/utils.js` — Utilitários compartilhados (`readFromFile` via `fetch` com checagem de `response.ok` e `preloadImages`).
- `tools/validate_story.py` — Script CLI sem dependências (Python 3) para validar toda a pasta `data/`.
- `styles/main.css` — Layout responsivo, temas claro/escuro via CSS Custom Properties (`--af-*`), transições, foco visível, estilos dos modais, painel Debug e grafo SVG.
- `styles/studio.css` — Layout em painéis, formulários, grafo e preview ao vivo do AdventureForge Studio.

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
