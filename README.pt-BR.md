# GlyphGrab

[English](README.md) · **Português** · [Site](https://igorgmnzmonte.github.io/glyphgrab/)

Utilitário de bandeja: selecione uma área da tela (sessão Guacamole, VM, terminal…), o texto é
reconhecido por OCR (`eng+por`, tesseract.js 7) e vai direto para a área de transferência.
Funciona offline, no **Windows 10/11** e no **Linux** (Wayland e X11).

## Como usar

1. Deixe o GlyphGrab aberto: ele fica só na bandeja do sistema, sem janela.
2. Pressione `Ctrl+Shift+X` (ou use o menu da bandeja → *Capturar Texto*).
3. Arraste com o botão esquerdo sobre o texto e solte.
4. O texto já está na área de transferência — uma notificação mostra o início dele.

`Esc` ou o botão direito cancelam. Seleções menores que 10×10 px são ignoradas.
O menu da bandeja também tem *Copiar Último Texto* e *Iniciar com o Sistema*.

A interface (menu, notificações, instalador) segue o idioma do sistema: português quando o
sistema está em português, inglês nos demais casos. Para forçar, use `GLYPHGRAB_LANG=pt` ou `en`.

---

## Windows 10 / 11

### Baixar

Baixe a versão mais recente na página de
**[Releases](https://github.com/igorgmnzmonte/glyphgrab/releases/latest)** (não precisa de conta no GitHub):

| Arquivo | Para quê |
|---|---|
| `GlyphGrab-Setup-<versão>-x64.exe` | instalador: só para o seu usuário, sem pedir administrador; permite escolher a pasta; cria atalho no Menu Iniciar |
| `GlyphGrab-<versão>-portable-x64.exe` | executável único, sem instalação (ex.: pendrive) |

Builds de desenvolvimento (de cada atualização, antes de virar versão) ficam na aba
[Actions](https://github.com/igorgmnzmonte/glyphgrab/actions) → execução com ✅ → **Artifacts**
(exige login no GitHub; expiram em 30 dias).

O Windows SmartScreen pode avisar na primeira execução, porque o executável não é assinado
digitalmente: clique em **Mais informações** → **Executar assim mesmo**.

### Como funciona no Windows

- **Vários monitores e escala de tela (100%, 125%, 150%, 175%…):** a captura vem do monitor
  onde está o cursor, na resolução real dele, mesmo com monitores de escalas diferentes ou
  posicionados à esquerda/acima do principal.
- **`Esc` sempre cancela:** enquanto o recorte está aberto, `Esc` funciona mesmo que o Windows
  não tenha dado foco à janela.
- **Notificações** aparecem como "GlyphGrab", com ícone, na Central de Ações.
- **Iniciar com o Sistema** registra o app na inicialização do seu usuário. No portátil, aponta
  para o próprio `.exe` (deixe-o sempre na mesma pasta).
- **Ícone da bandeja** nítido de 100% a 300% de escala.

### Desenvolver no Windows

Pré-requisitos (PowerShell):

```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
winget install pnpm.pnpm          # ou: npm install -g pnpm
git clone https://github.com/igorgmnzmonte/glyphgrab.git
cd glyphgrab
pnpm install
pnpm run prepare-assets           # ícones (.png/.ico) + modelos OCR locais
```

Modo dev e testes (PowerShell ou CMD):

```powershell
pnpm start                        # fica na bandeja; Ctrl+Shift+X ou clique no ícone
pnpm dev                          # o mesmo, com logs (--glyphgrab-debug)
pnpm test                         # testes unitários + Electron offscreen
.\node_modules\.bin\electron . --ocr-file=test\fixtures\terminal-dark.png   # OCR sem interface
```

Gerar os executáveis (saem em `dist\`):

```powershell
pnpm run dist:win                 # instalador NSIS + .exe portátil
pnpm run pack:win                 # só a pasta dist\win-unpacked, para testar rápido
```

Em modo dev, *Iniciar com o Sistema* fica desativado (registraria o `electron.exe` genérico) e as
notificações podem aparecer como "electron.exe" — no app instalado ambos funcionam normalmente.

---

## Linux (CachyOS / Arch — Wayland e X11)

### Preparação do sistema

```bash
# Node + gerenciador de pacotes (pnpm; npm também funciona)
sudo pacman -S --needed nodejs pnpm

# Bandeja (AppIndicator/StatusNotifier), notificações e clipboard
sudo pacman -S --needed libappindicator-gtk3 libnotify wl-clipboard xclip

# Captura silenciosa no Wayland
sudo pacman -S --needed grim          # Hyprland / Sway / wlroots
# KDE Plasma já traz o spectacle; no GNOME é usado o portal (desktopCapturer)
```

> **Hyprland:** o ícone só aparece se a sua barra tiver bandeja (ex.: módulo `tray` do Waybar).

Dependências do projeto:

```bash
git clone https://github.com/igorgmnzmonte/glyphgrab.git
cd glyphgrab
pnpm install
pnpm run prepare-assets   # ícones + modelos OCR locais (opcional em dev; sem eles o
                          # tesseract baixa do CDN jsdelivr na 1ª execução e guarda em cache)
```

### Rodar em modo dev

```bash
pnpm start              # normal (fica só na bandeja)
pnpm dev                # com logs detalhados (--glyphgrab-debug)
pnpm dev:nosandbox      # só se o sandbox do Chromium falhar no seu sistema
pnpm run capture        # dispara captura na instância já aberta (single-instance)
pnpm test               # testes seguros (não capturam tela nem tocam o clipboard)
```

### Atalho no Wayland

O app tenta registrar `Ctrl+Shift+X` (no Wayland, via portal `GlobalShortcuts`). Se o
compositor não entregar o atalho, vincule um atalho do sistema ao comando com `--capture`:
a instância que já está na bandeja recebe o evento e abre o recorte na hora.

Comando: `glyphgrab --capture` (pacote instalado) — em dev, use
`/caminho/glyphgrab/node_modules/.bin/electron /caminho/glyphgrab --capture`.

**Hyprland** — o portal GlobalShortcuts do Hyprland aceita o registro do Electron, mas nunca
entrega a tecla; por isso o app nem tenta e, na primeira execução, se `Ctrl+Shift+X` estiver
livre, uma notificação mostra a linha exata para colar na sua config (Lua ou clássica,
detectada automaticamente). A config nunca é editada pelo app.

Config em Lua (Hyprland 0.55+, ex.: dotfiles Caelestia em `~/.config/caelestia/hypr-user.lua`):

```lua
hl.bind("CTRL + SHIFT + X", hl.dsp.exec_cmd("glyphgrab --capture"))
hl.on("hyprland.start", function() hl.exec_cmd("glyphgrab") end)   -- iniciar com a sessão
```

Config clássica (`~/.config/hypr/hyprland.conf`):

```ini
exec-once = glyphgrab                              # Hyprland não lê ~/.config/autostart (a menos que use uwsm)
bind = CTRL SHIFT, X, exec, glyphgrab --capture
```

Se a animação de abertura atrasar o overlay, desative animações para a janela de título
`GlyphGrab Overlay` com uma window rule (a sintaxe muda entre versões do Hyprland — veja a wiki).

**KDE Plasma:** Configurações do Sistema → Teclado → Atalhos → *Adicionar novo* → *Comando ou
script* → `glyphgrab --capture` → defina `Ctrl+Shift+X`.

**GNOME:** Configurações → Teclado → Atalhos personalizados → comando `glyphgrab --capture`.

### Gerar pacotes

O AppImage e o `.pacman` prontos também estão nos
[Releases](https://github.com/igorgmnzmonte/glyphgrab/releases/latest). Para gerar localmente:


```bash
pnpm run dist:linux     # dist/GlyphGrab-<versão>-x86_64.AppImage e dist/GlyphGrab-<versão>-x64.pacman
sudo pacman -U dist/GlyphGrab-*-x64.pacman      # instala em /opt/GlyphGrab + /usr/bin/glyphgrab
# ou: chmod +x dist/GlyphGrab-*.AppImage && ./dist/GlyphGrab-*.AppImage
pnpm run pack           # só a pasta dist/linux-unpacked, para testar rápido
```

`pnpm run dist:win` também funciona no Linux (exige `wine`), mas consome bastante memória;
prefira os executáveis gerados pelo GitHub Actions.

---

## Referência

### Variáveis e flags

| Variável / flag | Efeito |
|---|---|
| `--glyphgrab-debug` (ou `GLYPHGRAB_DEBUG=1`) | logs no terminal |
| `--capture` | abre o recorte (na instância já aberta, se houver) |
| `--ocr-file=imagem.png` | faz OCR de um arquivo, imprime o texto e sai (sem interface) |
| `GLYPHGRAB_NO_GLOBAL_SHORTCUT=1` | não registra `Ctrl+Shift+X` (use o atalho do sistema) |
| `GLYPHGRAB_CAPTURE_BACKEND=grim\|spectacle\|desktop` | força o método de captura |
| `GLYPHGRAB_LANG=en\|pt` | força o idioma da interface (padrão: idioma do sistema; inglês se não for português) |
| `GLYPHGRAB_OCR_IDLE_MS=120000` | libera o OCR da memória após N ms sem uso (padrão 2 min; `0` = nunca) |

Os modelos `eng`/`por` vêm dentro do instalador (`resources/tessdata`), então o OCR funciona
offline. A versão descompactada fica em cache em `%APPDATA%\GlyphGrab\tessdata-cache` (Windows)
ou `~/.config/GlyphGrab/tessdata-cache` (Linux).

### Como funciona por plataforma

| Ambiente | Captura | Monitor sob o cursor | Clipboard |
|---|---|---|---|
| Windows 10/11 | `desktopCapturer` em px físicos, casado pela `display_id` | Electron | nativo |
| X11 | `desktopCapturer` em px físicos | Electron | nativo (fallback `xclip`) |
| Hyprland / Sway | `grim` (silencioso, resolução nativa) | `hyprctl cursorpos` / Electron | nativo + `wl-copy` |
| KDE Wayland | `spectacle -b -m` | spectacle (monitor atual) | nativo + `wl-copy` |
| GNOME Wayland | `desktopCapturer` (portal pode pedir confirmação) | Electron | nativo + `wl-copy` |

No Wayland uma janela não escolhe a própria posição: o overlay abre em tela cheia no monitor
em foco (no Hyprland/KDE, por padrão, o monitor sob o cursor). No Windows o overlay cobre
exatamente o monitor e é reajustado depois de aparecer, porque o Windows reescala a janela ao
mudar de monitor com outra escala.

### Publicar uma versão

1. Atualize `"version"` no `package.json` (ex.: `1.1.0`) e faça commit.
2. Crie e envie a tag correspondente:
   ```bash
   git tag v1.1.0
   git push origin v1.1.0
   ```
3. O GitHub Actions testa no Linux e no Windows, gera os 4 pacotes e publica o Release com
   `SHA256SUMS.txt`. Se a tag não bater com a versão do `package.json`, a publicação é recusada.

### Estrutura do projeto

```
glyphgrab/
├── LICENSE                 # MIT
├── package.json            # scripts + configuração do electron-builder
├── pnpm-workspace.yaml     # aprovação de build scripts do pnpm
├── main.js                 # processo principal: tray, atalho, captura, OCR, clipboard
├── preload.js              # ponte contextBridge mínima (overlay <-> main)
├── overlay.html            # janela de recorte (CSP restritiva)
├── overlay.css
├── overlay.js              # seleção, recorte nativo, pré-processamento
├── lib/icon.js             # ícone desenhado em código (PNG e ICO gerados sem deps nativas)
├── lib/platform.js         # monitores/DPI, autostart, caminhos, AppUserModelId (testável)
├── lib/hyprland.js         # dica de bind do Hyprland (testável)
├── lib/i18n.js             # textos da interface em inglês e português
├── scripts/
│   ├── gen-icon.js         # gera build/icon.png, build/icon.ico e assets/icon.png
│   └── fetch-tessdata.js   # baixa eng/por .traineddata.gz para ./tessdata
├── assets/icon.png         # (gerado) ícone da bandeja no Linux — há fallback em memória
├── build/icon.png          # (gerado) ícone do pacote Linux
├── build/icon.ico          # (gerado) ícone do Windows: 16/24/32/48/64 BMP + 256 PNG
├── tessdata/               # modelos OCR embutidos no pacote
├── site/                   # site de apresentação (GitHub Pages)
├── .github/workflows/      # CI: testes, pacotes, Release e deploy do site
└── test/
    ├── run-tests.js        # pnpm test (suítes unitárias + Electron offscreen)
    ├── platform.test.js    # multi-monitor, DPI, autostart, caminhos Windows
    ├── icon.test.js        # PNG e ICO
    ├── hyprland.test.js
    ├── i18n.test.js        # escolha de idioma e paridade dos catálogos
    ├── overlay-harness.js  # overlay em janela offscreen com captura falsa
    └── fixtures/           # imagens sintéticas de teste
```

### Segurança

- Renderer com `contextIsolation`, `sandbox`, sem `nodeIntegration`; preload expõe 5 funções.
- CSP sem rede e sem scripts inline; navegação, `window.open` e `<webview>` bloqueados;
  todas as permissões web negadas.
- IPC aceito apenas da janela de overlay ativa (caminho de `overlay.html` conferido);
  o recorte é validado (tipo, tamanho máx. 64 MB, assinatura PNG).
- Comandos externos via `execFile`/`spawn` sem shell; nome do monitor validado antes de ir ao `grim`.
- A captura fica só em memória (o spectacle usa um diretório temporário apagado em seguida).
- "Iniciar com o Sistema" mexe só na inicialização do usuário atual: no Windows, a chave
  `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`; no Linux,
  `~/.config/autostart/glyphgrab.desktop` (o Electron não implementa `setLoginItemSettings` no Linux).
