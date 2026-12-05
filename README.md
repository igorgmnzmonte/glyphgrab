# GlyphGrab

Utilitário de bandeja: selecione uma área da tela (sessão Guacamole, VM, terminal…), o texto é
reconhecido por OCR (`eng+por`, tesseract.js 7) e vai direto para a área de transferência.

## 1. Estrutura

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
├── scripts/
│   ├── gen-icon.js         # gera build/icon.png, build/icon.ico e assets/icon.png
│   └── fetch-tessdata.js   # baixa eng/por .traineddata.gz para ./tessdata
├── assets/icon.png         # (gerado) ícone do tray — opcional, há fallback em memória
├── build/icon.png          # (gerado) ícone do pacote Linux
├── build/icon.ico          # (gerado) ícone do Windows: 16/24/32/48/64 BMP + 256 PNG
├── tessdata/               # (gerado) modelos OCR embutidos no pacote
└── test/
    ├── run-tests.js        # pnpm test (suítes unitárias + Electron offscreen)
    ├── platform.test.js    # multi-monitor, DPI, autostart, caminhos Windows
    ├── icon.test.js        # PNG e ICO
    ├── hyprland.test.js
    ├── overlay-harness.js  # overlay em janela offscreen com captura falsa
    └── fixtures/           # imagens sintéticas de teste
```

## 2. Preparação do sistema (CachyOS / Arch)

```bash
# Node + gerenciador de pacotes (pnpm; npm também funciona)
sudo pacman -S --needed nodejs pnpm

# Bandeja (AppIndicator/StatusNotifier), notificações e clipboard
sudo pacman -S --needed libappindicator-gtk3 libnotify wl-clipboard xclip

# Captura silenciosa no Wayland
sudo pacman -S --needed grim          # Hyprland / Sway / wlroots
# KDE Plasma já traz o spectacle; no GNOME é usado o portal (desktopCapturer)
```

> **Hyprland:** o tray só aparece se a sua barra tiver bandeja (ex.: módulo `tray` do Waybar).

Dependências do projeto:

```bash
git clone https://github.com/igorgmnzmonte/glyphgrab.git
cd glyphgrab
pnpm install
pnpm run prepare-assets   # ícones + modelos OCR locais (opcional em dev; sem eles o
                          # tesseract baixa do CDN jsdelivr na 1ª execução e guarda em cache)
```

## 3. Rodar em modo dev

```bash
pnpm start              # normal (fica só na bandeja)
pnpm dev                # com logs detalhados (--glyphgrab-debug)
pnpm dev:nosandbox      # só se o sandbox do Chromium falhar no seu sistema
pnpm run capture        # dispara captura na instância já aberta (single-instance)
pnpm test               # testes seguros (não capturam tela nem tocam o clipboard)
```

Uso: `Ctrl+Shift+X` (ou menu da bandeja), arraste com o botão esquerdo, solte.
`Esc` ou botão direito cancelam; seleções menores que 10×10 px são ignoradas.

Variáveis úteis:

| Variável | Efeito |
|---|---|
| `GLYPHGRAB_DEBUG=1` (ou a flag `--glyphgrab-debug`) | logs no terminal |
| `GLYPHGRAB_NO_GLOBAL_SHORTCUT=1` | não registra `Ctrl+Shift+X` (use o atalho do DE) |
| `GLYPHGRAB_CAPTURE_BACKEND=grim\|spectacle\|desktop` | força o método de captura |
| `GLYPHGRAB_OCR_IDLE_MS=120000` | libera o worker OCR após N ms sem uso (padrão 2 min; `0` = nunca) |

Teste de OCR sem interface: `./node_modules/.bin/electron . --ocr-file=/caminho/imagem.png` ou, empacotado,
`glyphgrab --ocr-file=/caminho/imagem.png` (imprime o texto e sai).

## 4. Atalho no Wayland

O app tenta registrar `Ctrl+Shift+X` (no Wayland, via portal `GlobalShortcuts`). Se o
compositor não entregar o atalho, vincule um atalho do sistema ao comando com `--capture`:
a instância que já está na bandeja recebe o evento e abre o recorte na hora.

No **Hyprland** o app nem tenta o portal (ele aceita o registro, mas nunca entrega a tecla).
Na primeira execução, se `Ctrl+Shift+X` estiver livre, uma notificação mostra a linha exata
para colar na sua config (Lua ou clássica, detectada automaticamente). A config nunca é
editada pelo app.

Comando: `glyphgrab --capture` (pacote instalado) — em dev, use
`/caminho/glyphgrab/node_modules/.bin/electron /caminho/glyphgrab --capture`.

**Hyprland** — o portal GlobalShortcuts do Hyprland não recebe o atalho registrado pelo Electron,
então crie o bind no próprio Hyprland.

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

## 5. Gerar instaladores

```bash
pnpm run dist:linux     # dist/GlyphGrab-1.0.0-x86_64.AppImage e dist/GlyphGrab-1.0.0-x64.pacman
sudo pacman -U dist/GlyphGrab-1.0.0-x64.pacman      # instala em /opt/GlyphGrab + /usr/bin/glyphgrab
# ou: chmod +x dist/GlyphGrab-*.AppImage && ./dist/GlyphGrab-*.AppImage

pnpm run dist:win       # instalador NSIS + .exe portátil (no Linux exige wine para ícone/metadados)
pnpm run pack           # só a pasta dist/linux-unpacked, para testar rápido
```

Os modelos `eng`/`por` são copiados para `resources/tessdata` (`extraResources`), então o OCR
funciona offline logo após instalar. Os modelos descompactados ficam em cache em
`~/.config/GlyphGrab/tessdata-cache`.


## 6. Windows 10 / 11

Pré-requisitos (PowerShell):

```powershell
winget install OpenJS.NodeJS.LTS
winget install pnpm.pnpm          # ou: npm install -g pnpm
git clone https://github.com/igorgmnzmonte/glyphgrab.git
cd glyphgrab
pnpm install
pnpm run prepare-assets           # ícones (.png/.ico) + modelos OCR locais
```

Modo dev e testes (PowerShell ou CMD — os scripts não dependem de variáveis no estilo `VAR=1`):

```powershell
pnpm start                        # fica na bandeja; Ctrl+Shift+X ou clique no ícone
pnpm dev                          # o mesmo, com logs (--glyphgrab-debug)
pnpm test                         # 40 testes: unitários + Electron offscreen
.\node_modules\.bin\electron . --ocr-file=test\fixtures\terminal-dark.png   # OCR sem UI
```

Gerar os executáveis (em `dist\`):

```powershell
pnpm run dist:win                 # os dois alvos abaixo
#   GlyphGrab-Setup-1.0.0-x64.exe       instalador NSIS, por usuário, escolhe a pasta
#   GlyphGrab-1.0.0-portable-x64.exe    executável único, sem instalação
pnpm run pack:win                 # só a pasta dist\win-unpacked, para testar rápido
```

Comportamento específico do Windows:

- **Vários monitores / DPI misto:** a captura usa o monitor sob o cursor, em pixels físicos
  (`bounds × scaleFactor`), e é associada à fonte do `desktopCapturer` pela `display_id`
  (funciona com monitores à esquerda/acima do principal, com coordenadas negativas). O overlay
  é reposicionado depois de visível, porque o Windows reescala a janela ao trocar de DPI.
- **Foco/ESC:** o overlay vem para frente com prioridade `screen-saver` e, enquanto está aberto,
  `Esc` é registrado como atalho global — cancela mesmo se o Windows negar o foco à janela.
- **Notificações:** o AppUserModelId é o mesmo `appId` do instalador, então o Windows mostra
  "GlyphGrab" e o ícone na Central de Ações. Em modo dev (sem atalho no Menu Iniciar) o Windows
  pode exibir o remetente como "electron.exe".
- **Iniciar com o Sistema:** usa `HKCU\...\Run` via `app.setLoginItemSettings`. Fica desativado em
  modo dev (registraria o `electron.exe` genérico). No portátil, aponta para o `.exe` original,
  não para a pasta temporária em que ele se extrai.
- **Bandeja:** ícone com representações de 16 px (100%) a 48 px (300%), com desenho simplificado
  nos tamanhos pequenos para não ficar borrado.
- O SmartScreen pode avisar na primeira execução, porque o executável não é assinado
  digitalmente ("Mais informações" → "Executar assim mesmo").

## 7. Como funciona por plataforma

| Ambiente | Captura | Monitor sob o cursor | Clipboard |
|---|---|---|---|
| Hyprland / Sway | `grim` (silencioso, resolução nativa) | `hyprctl cursorpos` / Electron | nativo + `wl-copy` |
| KDE Wayland | `spectacle -b -m` | spectacle (monitor atual) | nativo + `wl-copy` |
| GNOME Wayland | `desktopCapturer` (portal pode pedir confirmação) | Electron | nativo + `wl-copy` |
| X11 / Windows | `desktopCapturer` com `thumbnailSize` em px físicos | Electron | nativo (fallback `xclip`) |

No Wayland uma janela não escolhe a própria posição: o overlay abre em tela cheia no monitor
em foco (no Hyprland/KDE, por padrão, o monitor sob o cursor).

## 8. Segurança

- Renderer com `contextIsolation`, `sandbox`, sem `nodeIntegration`; preload expõe 5 funções.
- CSP sem rede e sem scripts inline; navegação, `window.open` e `<webview>` bloqueados;
  todas as permissões web negadas.
- IPC aceito apenas da janela de overlay ativa (caminho de `overlay.html` conferido);
  o recorte é validado (tipo, tamanho máx. 64 MB, assinatura PNG).
- Comandos externos via `execFile`/`spawn` sem shell; nome do monitor validado antes de ir ao `grim`.
- A captura fica só em memória (o spectacle usa um diretório temporário apagado em seguida).
- "Iniciar com o Sistema" no Linux cria/remove apenas `~/.config/autostart/glyphgrab.desktop`
  (o Electron não implementa `setLoginItemSettings` no Linux).
