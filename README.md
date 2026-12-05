# GlyphGrab

**English** · [Português](README.pt-BR.md) · [Website](https://igorgmnzmonte.github.io/glyphgrab/)

A system tray utility: select any area of the screen (a Guacamole session, a VM, a terminal…),
the text is recognized with OCR (`eng+por`, tesseract.js 7) and goes straight to the clipboard.
Works offline, on **Windows 10/11** and **Linux** (Wayland and X11).

## Usage

1. Keep GlyphGrab running: it lives in the system tray, with no window.
2. Press `Ctrl+Shift+X` (or use the tray menu → *Capture Text*).
3. Drag with the left mouse button over the text and release.
4. The text is already on the clipboard — a notification shows how it starts.

`Esc` or the right mouse button cancel. Selections smaller than 10×10 px are ignored.
The tray menu also has *Copy Last Text* and *Launch at Startup*.

The interface (menu, notifications, installer) follows the system language: Portuguese when the
system is in Portuguese, English otherwise. To force one, set `GLYPHGRAB_LANG=en` or `pt`.

---

## Windows 10 / 11

### Download

Get the latest version from the
**[Releases](https://github.com/igorgmnzmonte/glyphgrab/releases/latest)** page (no GitHub account needed):

| File | What it is |
|---|---|
| `GlyphGrab-Setup-<version>-x64.exe` | installer: for your user only, no administrator rights; lets you pick the folder; adds a Start Menu shortcut |
| `GlyphGrab-<version>-portable-x64.exe` | single executable, no installation (e.g. on a USB drive) |

Development builds (from every change, before they become a release) are in the
[Actions](https://github.com/igorgmnzmonte/glyphgrab/actions) tab → a run with ✅ → **Artifacts**
(requires a GitHub login; they expire after 30 days).

Windows SmartScreen may warn on first launch because the executable is not code-signed:
click **More info** → **Run anyway**.

### How it behaves on Windows

- **Multiple monitors and display scaling (100%, 125%, 150%, 175%…):** the capture comes from
  the monitor under the cursor, at its real resolution, even with monitors at different scales
  or placed to the left of/above the primary one.
- **`Esc` always cancels:** while the selection is open, `Esc` works even if Windows did not
  give the window focus.
- **Notifications** show up as "GlyphGrab", with its icon, in the Action Center.
- **Launch at Startup** registers the app at your user's sign-in. For the portable build, it
  points to the `.exe` itself (keep it in the same folder).
- **Tray icon** stays sharp from 100% to 300% scaling.

### Developing on Windows

Prerequisites (PowerShell):

```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
winget install pnpm.pnpm          # or: npm install -g pnpm
git clone https://github.com/igorgmnzmonte/glyphgrab.git
cd glyphgrab
pnpm install
pnpm run prepare-assets           # icons (.png/.ico) + local OCR models
```

Dev mode and tests (PowerShell or CMD):

```powershell
pnpm start                        # stays in the tray; Ctrl+Shift+X or click the icon
pnpm dev                          # same, with logs (--glyphgrab-debug)
pnpm test                         # unit tests + offscreen Electron
.\node_modules\.bin\electron . --ocr-file=test\fixtures\terminal-dark.png   # OCR without UI
```

Build the executables (written to `dist\`):

```powershell
pnpm run dist:win                 # NSIS installer + portable .exe
pnpm run pack:win                 # just dist\win-unpacked, for a quick test
```

In dev mode, *Launch at Startup* is disabled (it would register the generic `electron.exe`) and
notifications may show up as "electron.exe" — both work normally in the installed app.

---

## Linux (CachyOS / Arch — Wayland and X11)

### System setup

```bash
# Node + package manager (pnpm; npm also works)
sudo pacman -S --needed nodejs pnpm

# Tray (AppIndicator/StatusNotifier), notifications and clipboard
sudo pacman -S --needed libappindicator-gtk3 libnotify wl-clipboard xclip

# Silent capture on Wayland
sudo pacman -S --needed grim          # Hyprland / Sway / wlroots
# KDE Plasma already ships spectacle; GNOME uses the portal (desktopCapturer)
```

> **Hyprland:** the icon only shows up if your bar has a tray (e.g. Waybar's `tray` module).

Project dependencies:

```bash
git clone https://github.com/igorgmnzmonte/glyphgrab.git
cd glyphgrab
pnpm install
pnpm run prepare-assets   # icons + local OCR models (optional in dev; without them
                          # tesseract downloads from the jsdelivr CDN on first run and caches it)
```

### Run in dev mode

```bash
pnpm start              # normal (tray only)
pnpm dev                # with detailed logs (--glyphgrab-debug)
pnpm dev:nosandbox      # only if the Chromium sandbox fails on your system
pnpm run capture        # trigger a capture in the running instance (single instance)
pnpm test               # safe tests (no screen capture, no clipboard)
```

### Shortcut on Wayland

The app tries to register `Ctrl+Shift+X` (on Wayland, through the `GlobalShortcuts` portal). If
the compositor does not deliver the shortcut, bind a system shortcut to the command with
`--capture`: the instance already in the tray receives it and opens the selection right away.

Command: `glyphgrab --capture` (installed package) — in dev, use
`/path/to/glyphgrab/node_modules/.bin/electron /path/to/glyphgrab --capture`.

**Hyprland** — Hyprland's GlobalShortcuts portal accepts Electron's registration but never
delivers the key, so the app does not even try. On first run, if `Ctrl+Shift+X` is free, a
notification shows the exact line to paste into your config (Lua or classic, detected
automatically). The app never edits your config.

Lua config (Hyprland 0.55+, e.g. Caelestia dotfiles at `~/.config/caelestia/hypr-user.lua`):

```lua
hl.bind("CTRL + SHIFT + X", hl.dsp.exec_cmd("glyphgrab --capture"))
hl.on("hyprland.start", function() hl.exec_cmd("glyphgrab") end)   -- start with the session
```

Classic config (`~/.config/hypr/hyprland.conf`):

```ini
exec-once = glyphgrab                              # Hyprland does not read ~/.config/autostart (unless you use uwsm)
bind = CTRL SHIFT, X, exec, glyphgrab --capture
```

If the opening animation delays the overlay, disable animations for the window titled
`GlyphGrab Overlay` with a window rule (the syntax changes between Hyprland versions — see the wiki).

**KDE Plasma:** System Settings → Keyboard → Shortcuts → *Add New* → *Command or Script* →
`glyphgrab --capture` → set `Ctrl+Shift+X`.

**GNOME:** Settings → Keyboard → Custom Shortcuts → command `glyphgrab --capture`.

### Building packages

The ready-made AppImage and `.pacman` are also on the
[Releases](https://github.com/igorgmnzmonte/glyphgrab/releases/latest) page. To build locally:

```bash
pnpm run dist:linux     # dist/GlyphGrab-<version>-x86_64.AppImage and dist/GlyphGrab-<version>-x64.pacman
sudo pacman -U dist/GlyphGrab-*-x64.pacman      # installs to /opt/GlyphGrab + /usr/bin/glyphgrab
# or: chmod +x dist/GlyphGrab-*.AppImage && ./dist/GlyphGrab-*.AppImage
pnpm run pack           # just dist/linux-unpacked, for a quick test
```

`pnpm run dist:win` also works on Linux (requires `wine`), but it uses a lot of memory;
prefer the executables built by GitHub Actions.

---

## Reference

### Environment variables and flags

| Variable / flag | Effect |
|---|---|
| `--glyphgrab-debug` (or `GLYPHGRAB_DEBUG=1`) | logs to the terminal |
| `--capture` | opens the selection (in the running instance, if any) |
| `--ocr-file=image.png` | runs OCR on a file, prints the text and exits (no UI) |
| `GLYPHGRAB_LANG=en\|pt` | forces the interface language (default: system language; English unless it is Portuguese) |
| `GLYPHGRAB_NO_GLOBAL_SHORTCUT=1` | does not register `Ctrl+Shift+X` (use a system shortcut) |
| `GLYPHGRAB_CAPTURE_BACKEND=grim\|spectacle\|desktop` | forces the capture method |
| `GLYPHGRAB_OCR_IDLE_MS=120000` | frees the OCR engine from memory after N ms idle (default 2 min; `0` = never) |

The `eng`/`por` models ship inside the package (`resources/tessdata`), so OCR works offline.
The unpacked copy is cached in `%APPDATA%\GlyphGrab\tessdata-cache` (Windows) or
`~/.config/GlyphGrab/tessdata-cache` (Linux).

### How it works per platform

| Environment | Capture | Monitor under the cursor | Clipboard |
|---|---|---|---|
| Windows 10/11 | `desktopCapturer` in physical px, matched by `display_id` | Electron | native |
| X11 | `desktopCapturer` in physical px | Electron | native (`xclip` fallback) |
| Hyprland / Sway | `grim` (silent, native resolution) | `hyprctl cursorpos` / Electron | native + `wl-copy` |
| KDE Wayland | `spectacle -b -m` | spectacle (current monitor) | native + `wl-copy` |
| GNOME Wayland | `desktopCapturer` (the portal may ask for confirmation) | Electron | native + `wl-copy` |

On Wayland a window cannot choose its own position: the overlay opens fullscreen on the focused
monitor (on Hyprland/KDE, by default, the one under the cursor). On Windows the overlay covers
exactly the monitor and is resized again after it appears, because Windows rescales the window
when it moves to a monitor with a different scale.

### Publishing a release

1. Bump `"version"` in `package.json` (e.g. `1.1.0`) and commit.
2. Create and push the matching tag:
   ```bash
   git tag v1.1.0
   git push origin v1.1.0
   ```
3. GitHub Actions tests on Linux and Windows, builds the 4 packages and publishes the Release
   with `SHA256SUMS.txt`. If the tag does not match the `package.json` version, publishing is refused.

### Project layout

```
glyphgrab/
├── LICENSE                 # MIT
├── package.json            # scripts + electron-builder config
├── pnpm-workspace.yaml     # pnpm build-script approvals
├── main.js                 # main process: tray, shortcut, capture, OCR, clipboard
├── preload.js              # minimal contextBridge (overlay <-> main)
├── overlay.html            # selection window (strict CSP)
├── overlay.css
├── overlay.js              # selection, native-resolution crop, preprocessing
├── lib/icon.js             # icon drawn in code (PNG and ICO with no native deps)
├── lib/platform.js         # monitors/DPI, autostart, paths, AppUserModelId (testable)
├── lib/hyprland.js         # Hyprland bind hint (testable)
├── lib/i18n.js             # interface strings in English and Portuguese
├── scripts/
│   ├── gen-icon.js         # builds build/icon.png, build/icon.ico and assets/icon.png
│   └── fetch-tessdata.js   # downloads eng/por .traineddata.gz into ./tessdata
├── assets/icon.png         # (generated) Linux tray icon — there is an in-memory fallback
├── build/icon.png          # (generated) Linux package icon
├── build/icon.ico          # (generated) Windows icon: 16/24/32/48/64 BMP + 256 PNG
├── tessdata/               # OCR models bundled with the package
├── site/                   # project website (GitHub Pages)
├── .github/workflows/      # CI: tests, packages, Release and website deploy
└── test/
    ├── run-tests.js        # pnpm test (unit suites + offscreen Electron)
    ├── platform.test.js    # multi-monitor, DPI, autostart, Windows paths
    ├── icon.test.js        # PNG and ICO
    ├── hyprland.test.js
    ├── i18n.test.js        # language selection and catalog parity
    ├── overlay-harness.js  # overlay in an offscreen window with a fake capture
    └── fixtures/           # synthetic test images
```

### Security

- Renderer with `contextIsolation`, `sandbox`, no `nodeIntegration`; the preload exposes 5 functions.
- CSP with no network and no inline scripts; navigation, `window.open` and `<webview>` are
  blocked; every web permission is denied.
- IPC is only accepted from the active overlay window (the `overlay.html` path is checked);
  the crop is validated (type, 64 MB max size, PNG signature).
- External commands run through `execFile`/`spawn` without a shell; the monitor name is
  validated before it reaches `grim`.
- The capture stays in memory (spectacle uses a temporary directory that is deleted right after).
- "Launch at Startup" only touches the current user's startup: on Windows, the
  `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` key; on Linux,
  `~/.config/autostart/glyphgrab.desktop` (Electron does not implement `setLoginItemSettings` on Linux).
