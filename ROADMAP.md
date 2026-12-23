# Planejamento de Progressão — AdventureForge

Este documento define o roadmap evolutivo do **AdventureForge**, partindo de um protótipo funcional mínimo até uma engine completa e acessível para criação e publicação de ficção interativa no navegador.

---

## Fase 1 — Fundação Estável (MVP Jogável) — Concluída
**Objetivo:** garantir uma base sólida, previsível e livre de erros para rodar histórias ramificadas simples.

- [x] Padronização do contrato JSON (`next_screen_id` em opções e `story_files` em `project.json`).
- [x] Navegação desacoplada via delegação de eventos em `scripts/events.js`.
- [x] Renderização segura no DOM com suporte a imagens e pré-carregamento (`preloadImages`).
- [x] Fallback de tela não encontrada e cenas de exemplo completas (`start`, `left`, `right`, `endgame`).
- [x] Validador automático de histórias (`scripts/validator.js` no navegador e `tools/validate_story.py` via CLI para checar JSON inválido, IDs duplicados, telas órfãs e destinos quebrados).
- [x] Suporte a múltiplos parágrafos (`text` como string ou array de strings) e formatação básica controlada (`**negrito**`, `*itálico*`, `` `código` `` e quebras de linha).

---

## Fase 2 — Narrativa Dinâmica e Estado de Jogo — Concluída
**Objetivo:** permitir que escolhas tenham consequências reais ao longo da aventura.

- [x] **Estado do jogador (`game.state`)**: suporte a variáveis booleanas, numéricas e de texto via `initial_state` em `project.json` e módulo `scripts/state.js`.
- [x] **Efeitos em cenas e escolhas (`effects`)**: modificar variáveis e inventário ao entrar em uma cena ou clicar em uma opção (`set`, `add`, `subtract`, `remove`, `add_item`, `remove_item`, `reset`).
- [x] **Opções condicionais (`conditions`)**: ocultar (`condition_mode: "hide"`) ou desabilitar (`condition_mode: "disable"`) escolhas com base em variáveis (`==`, `!=`, `>`, `>=`, `<`, `<=`, `truthy`, `falsy`) ou itens (`has_item`, `missing_item`).
- [x] **Sistema de inventário simples**: painel opcional (`show_inventory` e `initial_inventory`) para listar itens coletados durante a história.
- [x] **Interpolação de texto**: suporte a variáveis e inventário no texto, título e botões (ex.: `"Olá, {{playerName}}"`, `"{{inventory}}"`).

---

## Fase 3 — Experiência do Jogador (UX & Apresentação) — Concluída
**Objetivo:** elevar a imersão, acessibilidade e polimento visual sem perder a leveza.

- [x] **Save / Load local (`localStorage`)**: salvamento automático do progresso (`autosave`), múltiplos slots manuais (`save_slots` via `scripts/storage.js`) e botão de reiniciar história com confirmação acessível.
- [x] **Histórico / Log da aventura**: registro cronológico de decisões em modal (`show_history` via `scripts/history.js`) e opção de desfazer o último passo (`allow_undo`, botão `Desfazer` e atalho `Ctrl+Z`).
- [x] **Layout responsivo e temas CSS**: suporte a tema claro/escuro (`scripts/theme.js`) e personalização de cores e fontes via `project.json` (`theme` com CSS Custom Properties `--af-*`).
- [x] **Acessibilidade e teclado**: navegação completa por teclado (atalhos numéricos `1`–`9` para escolhas, setas, `Escape`, trap de foco em modais, foco visível `:focus-visible`, atributos ARIA e suporte a `prefers-reduced-motion`).
- [x] **Transições e áudio opcional**: fade suave entre cenas (`transitions`), efeito opcional de digitação (`typewriter`) com skip instantâneo e suporte a trilha/efeitos sonoros por projeto, cena ou opção (`scripts/audio.js` com `bgm`, `sfx` e botão de mudo).

---

## Fase 3.5 — Polimento de UX, Fluxo Completo e Mídia — Concluída
**Objetivo:** fechar as lacunas de experiência entre o motor funcional e um jogo pronto para o jogador, estruturando o ciclo completo da aventura (menu inicial → gameplay com HUD e mídia → encerramento).

- [x] **Menu Inicial (Tela de Título)**: tela de abertura configurável via `project.json` (título, subtítulo/sinopse, imagem de capa e créditos) com ações **Continuar** (quando existir autosave com progresso), **Nova Aventura**, **Carregar Jogo**, **Finais Desbloqueados** e **Sobre / Controles**, além de botão para retornar ao menu na barra superior.
- [x] **Sistema de Encerramento e Modal de Final (`ending`)**: modelar finais como metadados nativos da cena JSON (`ending`: tipo, selo, título, resumo explicativo do desfecho e estatísticas da jornada), exibindo um **modal resumido de encerramento** com progresso de finais descobertos (persistido em `localStorage`) e botões de sistema (**Jogar Novamente**, **Desfazer Último Passo**, **Carregar Save**, **Ver Histórico** e **Menu Inicial**) — removendo controles como `"Jogar novamente"` das opções narrativas da história.
- [x] **Suporte Completo a Imagens e Ilustrações na História Base**: evoluir o suporte visual de cenas (`image` como string ou objeto com `src`, `alt`, `caption` e enquadramento), capa do projeto (`cover_image`), carregamento suave com fallback elegante em caso de erro (`onerror`), validação de caminhos locais em `tools/validate_story.py` e adição de ilustrações reais em `data/assets/images/` para a aventura base **O Farol de Valenmar**.
- [x] **Trilha Sonora Real, Áudio Ambiente e Controles de Som**: incorporar músicas/paisagens sonoras reais por área/cena na história base (`data/assets/audio/` e/ou camadas musicais ambientes contínuas via Web Audio API), **crossfade suave** na troca de `bgm`, controle de **volume** (slider persistido em `localStorage`), indicação discreta de autoplay bloqueado pelo navegador e validação de arquivos locais de áudio no CLI.
- [x] **Barra de Status / Atributos (`status_bar`) e Feedback de Consequências**: painel opcional configurável em `project.json` para exibir atributos do jogador (como `Origem`, `Energia`, `Pistas`, `Passos`) separados do texto narrativo, acompanhado de feedback visual sutil quando variáveis mudam ou itens entram/saem do inventário.
- [x] **Preferências de Leitura do Jogador**: painel/modal de configurações na barra superior para ajustar tamanho da fonte, velocidade ou ativação do efeito `typewriter`, volume do áudio e tema claro/escuro, com persistência em `localStorage`.
- [x] **Estados de Carregamento, Erros Amigáveis e Favicon**: tela de carregamento inicial, tratamento visual amigável para falhas de carregamento de JSON (incluindo detecção do protocolo `file://` com instruções de uso via servidor HTTP local, em vez de tela em branco) e inclusão de `favicon` real no `index.html` para eliminar o erro `404`.

---

## Fase 4 — Ferramentas de Autoria (Forge) — Concluída
**Objetivo:** tornar a criação de histórias acessível mesmo para quem não edita JSON manualmente.

- [x] **Modo Debug / Inspetor**: painel ativável para visualizar `actualScreen`, variáveis de estado e saltar diretamente para qualquer cena.
- [x] **Visualização em grafo**: exibir o mapa de conexões entre cenas para identificar finais mortos ou caminhos inacessíveis.
- [x] **Editor Web (AdventureForge Studio)**: interface visual no navegador para criar/editar cenas, testar a história ao vivo e exportar o pacote `data/` em `.zip`.

---

## Fase 5 — Ecossistema e Publicação
**Objetivo:** facilitar o compartilhamento e a reutilização da engine pela comunidade.

- [ ] **Suporte a múltiplos projetos / seletor de histórias**: carregar diferentes pacotes de história via parâmetro de URL ou menu inicial.
- [ ] **Internacionalização (i18n)**: textos da interface (botões de sistema, erros, save/load) adaptados ao `lang` do projeto.
- [ ] **Templates prontos**: modelos iniciais de aventura (fantasia, mistério, ficção científica) para acelerar novos projetos.
- [ ] **Empacotamento para publicação**: guia e script para publicar jogos diretamente no GitHub Pages, Netlify ou itch.io.

---

## Princípios Técnicos ao Longo do Roadmap
1. **Simplicidade primeiro**: priorizar Web APIs nativas e zero dependências no runtime do jogador.
2. **Retrocompatibilidade**: evoluir o esquema JSON de forma aditiva para não quebrar histórias antigas.
3. **Separação clara**: manter motor (`scripts/`, `styles/`) independente do conteúdo (`data/`).
