# AdventureForge

> Uma engine leve, simples e sem dependências para criar jogos de ficção interativa e aventuras em texto diretamente no navegador.

![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=flat-square&logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-1572B6?style=flat-square&logo=css3&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-ES%20Modules-F7DF1E?style=flat-square&logo=javascript&logoColor=black)
![License: MIT](https://img.shields.io/badge/License-MIT-green?style=flat-square)

---

## Sobre o Projeto

O **AdventureForge** separa completamente o **motor do jogo** (HTML, CSS e JavaScript puro) do **conteúdo narrativo** (arquivos JSON simples). Isso permite escrever histórias ramificadas, prototipar RPGs textuais e publicar jogos estáticos em qualquer servidor web — sem bundlers, sem frameworks e sem instalação de pacotes.

### Recursos Atuais
- **Narrativa orientada a dados**: configure o projeto em `data/project.json` e escreva cada cena em seu próprio arquivo JSON.
- **Múltiplos parágrafos e formatação básica**: `text` aceita string (separada por linhas em branco) ou array de strings, com suporte seguro a `**negrito**`, `*itálico*` e `` `código` ``.
- **Validação automática de histórias**: checagem em tempo de execução (`scripts/validator.js`) e via CLI (`python tools/validate_story.py`) para JSON inválido, IDs duplicados, destinos quebrados e telas órfãs.
- **Carregamento paralelo de cenas**: todas as telas são carregadas na inicialização com `Promise.all`.
- **Suporte a imagens por cena**: exibição opcional de imagem em cada tela com pré-carregamento automático.
- **Renderização segura**: construção de interface via DOM APIs (`textContent`) e navegação por delegação de eventos em ES Modules.
- **Tratamento de telas ausentes**: fallback amigável para retornar ao início caso um destino inválido seja acionado.

---

## Estrutura do Projeto

```text
AdventureForge/
├── index.html                  # Ponto de entrada da aplicação
├── data/
│   ├── project.json            # Metadados do jogo e lista de cenas
│   └── story_files/            # Cenas individuais da história
│       ├── start.json
│       ├── left.json
│       ├── right.json
│       └── endgame.json
├── scripts/
│   ├── main.js                 # Estado global e inicialização
│   ├── setup.js                # Carregamento do projeto, cenas e imagens
│   ├── render.js               # Renderização das telas no DOM
│   ├── events.js               # Delegação de eventos de navegação
│   ├── validator.js            # Validador de integridade das cenas (runtime)
│   └── utils.js                # Utilitários (fetch JSON e preload de imagens)
├── styles/
│   └── main.css                # Estilos da interface
├── tools/
│   └── validate_story.py       # Validador CLI de histórias (Python 3)
├── ROADMAP.md                  # Planejamento de progressão do projeto
└── LICENSE                     # Licença MIT
```

---

## Como Executar Localmente

Como o jogo carrega os arquivos JSON via `fetch()`, é necessário servi-lo por meio de um servidor HTTP local (abrir `index.html` diretamente via `file://` será bloqueado pelo navegador).

Escolha qualquer uma das opções abaixo na raiz do projeto:

```bash
# Usando Python 3
python -m http.server 8000

# Ou usando Node.js (npx)
npx serve . -l 8000
```

Depois, abra `http://localhost:8000` no navegador.

---

## Como Criar sua Própria História

### 1. Configure `data/project.json`
Defina o título, idioma, tela inicial e os nomes dos arquivos de cena (sem a extensão `.json`):

```json
{
    "title": "Minha Aventura",
    "lang": "pt-BR",
    "story_files": [
        "start",
        "floresta",
        "caverna"
    ],
    "start_screen_id": "start"
}
```

### 2. Crie as cenas em `data/story_files/<id>.json`
Cada cena segue este formato:

```json
{
    "id": "start",
    "title": "A Entrada da Floresta",
    "text": "O vento sopra forte entre as árvores antigas. Qual caminho você escolhe?",
    "image": "",
    "options": [
        {
            "text": "Entrar na floresta",
            "next_screen_id": "floresta"
        },
        {
            "text": "Explorar a caverna",
            "next_screen_id": "caverna"
        }
    ]
}
```

| Campo | Tipo | Descrição |
| :--- | :--- | :--- |
| `id` | `string` | Identificador único da cena (deve corresponder ao nome do arquivo). |
| `title` | `string` | Título exibido no cabeçalho da tela. |
| `text` | `string \| string[]` | Texto principal da cena (aceita múltiplos parágrafos e `**negrito**`, `*itálico*`, `` `código` ``). |
| `image` | `string` | URL ou caminho relativo para uma imagem da cena (opcional; deixe `""` se não usar). |
| `options` | `array` | Lista de escolhas com `text` (rótulo do botão) e `next_screen_id` (ID da próxima cena). |

### 3. Valide sua história
Antes de publicar ou testar, execute o validador CLI para garantir que não há JSON inválido, IDs duplicados, destinos quebrados ou cenas órfãs:

```bash
python tools/validate_story.py
```

---

## Planejamento

Consulte o [ROADMAP.md](./ROADMAP.md) para acompanhar as próximas fases de evolução do AdventureForge (variáveis de estado, inventário, sistema de save/load, temas, áudio e editor visual).

## Licença

Distribuído sob a licença **MIT**. Veja [LICENSE](./LICENSE) para mais informações.
