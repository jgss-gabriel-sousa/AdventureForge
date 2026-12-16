# Convenções de Git e Commits

## Commits Atômicos
- **Nunca agrupe mudanças de naturezas diferentes em um único commit.**
- Separe alterações em commits pequenos, coesos e independentes (ex.: motor/código, validador/ferramentas, conteúdo de história em `data/`, documentação, configurações em `.agents/`).
- Cada commit deve deixar o repositório em um estado funcional e consistente.

## Conventional Commits
Use o padrão **Conventional Commits** (`<tipo>(<escopo opcional>): <descrição concisa>`):

- `feat`: nova funcionalidade (ex.: `feat(validator): add CLI story validator`).
- `fix`: correção de bug ou inconsistência (ex.: `fix(engine): replace inline onclick with event delegation`).
- `docs`: alterações apenas em documentação (`README.md`, `ROADMAP.md`, comentários).
- `style`: ajustes puramente visuais/formatação sem mudança de lógica (`styles/main.css`).
- `refactor`: refatoração de código sem alterar comportamento externo.
- `test`: adição ou atualização de testes.
- `chore`: tarefas de manutenção, configuração, `.gitignore`, `.agents/`.

### Escopos sugeridos no AdventureForge
- `engine` (`index.html`, `scripts/main.js`, `scripts/state.js`, `scripts/storage.js`, `scripts/history.js`, `scripts/theme.js`, `scripts/audio.js`, `scripts/setup.js`, `scripts/render.js`, `scripts/events.js`, `scripts/utils.js`)
- `validator` (`scripts/validator.js`, `tools/validate_story.py`)
- `story` (`data/project.json`, `data/story_files/*.json`)
- `styles` (`styles/`)
- `agents` (`.agents/`)
