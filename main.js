'use strict';

/**
 * GlyphGrab — processo principal.
 *
 * Fluxo: Tray/atalho/CLI (--capture) -> captura do monitor sob o cursor ->
 * overlay de recorte -> recorte + pré-processamento no renderer -> OCR
 * (worker tesseract.js reutilizado) -> área de transferência -> notificação.
 */

const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  globalShortcut,
  screen,
  desktopCapturer,
  clipboard,
  Notification,
  nativeImage,
  ipcMain,
  session,
} = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { fileURLToPath } = require('url');
const { renderIconPNG } = require('./lib/icon');
const hyprland = require('./lib/hyprland');
const platform = require('./lib/platform');
const i18n = require('./lib/i18n');

// ---------------------------------------------------------------------------
// Constantes e detecção de ambiente
// ---------------------------------------------------------------------------

const APP_NAME = 'GlyphGrab';
const SHORTCUT = 'CommandOrControl+Shift+X';
const SHORTCUT_LABEL = 'Ctrl+Shift+X';
const OCR_LANGS = ['eng', 'por'];
const MAX_CROP_BYTES = 64 * 1024 * 1024; // limite defensivo para o PNG vindo do renderer
const OVERLAY_READY_TIMEOUT_MS = 8000;
const OVERLAY_SUBMIT_TIMEOUT_MS = 10000;
const OCR_INIT_TIMEOUT_MS = 90000;
// Worker OCR ocioso por este tempo é encerrado para devolver ~90-190 MB ao sistema.
// 0 = nunca liberar (comportamento antigo). Recriar leva ~0,3 s com os modelos locais.
const OCR_IDLE_RELEASE_MS = (() => {
  const v = Number(process.env.GLYPHGRAB_OCR_IDLE_MS);
  return Number.isFinite(v) && v >= 0 ? v : 2 * 60 * 1000;
})();
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const IS_LINUX = process.platform === 'linux';
const IS_WINDOWS = process.platform === 'win32';
const SESSION_TYPE = (process.env.XDG_SESSION_TYPE || '').toLowerCase();
const IS_WAYLAND = IS_LINUX && (SESSION_TYPE === 'wayland' || Boolean(process.env.WAYLAND_DISPLAY));
const IS_X11 = IS_LINUX && !IS_WAYLAND;
// Antes de qualquer janela: o Chromium lê o GSettings ao criar a primeira (ver platform.textScaleEnv).
Object.assign(process.env, platform.textScaleEnv({ isWayland: IS_WAYLAND, env: process.env }) || {});
const DESKTOP = (process.env.XDG_CURRENT_DESKTOP || '').toLowerCase();
const IS_HYPRLAND = IS_LINUX && Boolean(process.env.HYPRLAND_INSTANCE_SIGNATURE);
const IS_KDE = DESKTOP.includes('kde');
const DEBUG = process.env.GLYPHGRAB_DEBUG === '1' || process.argv.includes('--glyphgrab-debug');

const OVERLAY_FILE = path.join(__dirname, 'overlay.html');

function log(...args) {
  if (DEBUG) console.log('[GlyphGrab]', ...args);
}

function warn(...args) {
  console.warn('[GlyphGrab]', ...args);
}

const hasFlag = (argv, flag) => Array.isArray(argv) && argv.includes(flag);
const getFlagValue = (argv, name) => {
  const prefix = `${name}=`;
  const hit = (argv || []).find((a) => typeof a === 'string' && a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
};

// Flags do Chromium para Linux moderno (equivalentes às dos scripts do package.json).
// Precisam ser definidas antes do evento "ready"; só adicionamos se não vieram na linha de comando.
if (IS_LINUX) {
  if (!process.argv.some((a) => a.startsWith('--ozone-platform'))) {
    app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
  }
  if (!process.argv.some((a) => a.startsWith('--enable-features'))) {
    app.commandLine.appendSwitch('enable-features', 'WaylandWindowDecorations,GlobalShortcutsPortal');
  }
}

// ---------------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------------

let tray = null;
let appIcon = null;
let overlayWin = null;
let overlayReadyTimer = null;
let pendingCapture = null; // { png: Buffer, display }
let capturing = false;
let captureQueued = false;
let lastText = '';
let shortcutRegistered = false;
let workerPromise = null;
let workerIdleTimer = null;
let ocrJobs = 0;
let escapeArmed = false;

// ---------------------------------------------------------------------------
// Utilidades de processo (sempre execFile/spawn sem shell => sem injeção)
// ---------------------------------------------------------------------------

const whichCache = new Map();
function which(cmd) {
  if (whichCache.has(cmd)) return whichCache.get(cmd);
  let found = null;
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, cmd);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      if (fs.statSync(candidate).isFile()) {
        found = candidate;
        break;
      }
    } catch {
      // não está neste diretório
    }
  }
  whichCache.set(cmd, found);
  return found;
}

function run(cmd, args, { timeout = 10000, encoding = 'utf8', maxBuffer = 256 * 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, encoding, maxBuffer, windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        err.message = `${cmd}: ${err.message}${stderr ? ` | ${String(stderr).trim()}` : ''}`;
        reject(err);
      } else {
        resolve(stdout);
      }
    });
  });
}

/** Escreve `text` no stdin de um utilitário (wl-copy/xclip). */
function pipeTo(cmd, args, text, timeout = 4000) {
  return new Promise((resolve, reject) => {
    // stdout/stderr ignorados: wl-copy e xclip fazem fork e o filho segura os pipes.
    const child = spawn(cmd, args, { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`${cmd}: timeout`));
    }, timeout);
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`${cmd}: exit code ${code}`));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(text, 'utf8');
  });
}

// ---------------------------------------------------------------------------
// Ícone / notificações
// ---------------------------------------------------------------------------

function loadAppIcon() {
  // Windows: uma representação por escala comum (100%..300%), para a bandeja do
  // Windows 11 não reamostrar o ícone e deixá-lo borrado em DPI fracionado.
  if (IS_WINDOWS) {
    const [[base, baseScale], ...rest] = platform.trayIconSizes('win32');
    const img = nativeImage.createFromBuffer(renderIconPNG(base), { scaleFactor: baseScale });
    for (const [px, scaleFactor] of rest) img.addRepresentation({ scaleFactor, buffer: renderIconPNG(px) });
    return img;
  }

  const candidates = [
    path.join(__dirname, 'assets', 'icon.png'),
    path.join(__dirname, 'icon.png'),
    process.resourcesPath ? path.join(process.resourcesPath, 'icon.png') : null,
  ].filter(Boolean);

  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const img = nativeImage.createFromPath(file);
    if (!img.isEmpty()) {
      log('ícone carregado de', file);
      return img.resize({ width: 32, height: 32, quality: 'best' });
    }
  }

  // Sem arquivo físico: gera em memória (1x e 2x para telas HiDPI).
  log('icon.png não encontrado, gerando ícone em memória');
  const img = nativeImage.createFromBuffer(renderIconPNG(32), { scaleFactor: 1 });
  img.addRepresentation({ scaleFactor: 2, buffer: renderIconPNG(64) });
  return img;
}

let translate = null;

/** Texto traduzido para o idioma do sistema (inglês por padrão; GLYPHGRAB_LANG força). */
function t(key, vars) {
  if (!translate) {
    let preferred = [];
    try {
      preferred = app.getPreferredSystemLanguages();
    } catch {
      /* versões/plataformas sem a API */
    }
    if (!preferred || !preferred.length) preferred = [app.getLocale()];
    const lang = i18n.resolveLanguage(preferred, process.env.GLYPHGRAB_LANG);
    log('idioma da interface:', lang, preferred);
    translate = i18n.createTranslator(lang);
  }
  return translate(key, vars);
}

function notify(title, body = '') {
  log('notificação:', title, '|', body);
  if (!Notification.isSupported()) return;
  try {
    new Notification({ title, body, icon: appIcon || undefined, silent: true }).show();
  } catch (err) {
    warn('falha ao exibir notificação:', err.message);
  }
}

function oneLine(text, max) {
  const flat = String(text).replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

// ---------------------------------------------------------------------------
// Iniciar com o sistema
// ---------------------------------------------------------------------------
// No Linux o Electron NÃO implementa app.setLoginItemSettings (só macOS/Windows),
// então usamos o padrão XDG: ~/.config/autostart/glyphgrab.desktop.

function autostartFile() {
  const configHome = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(configHome, 'autostart', 'glyphgrab.desktop');
}

function desktopExecQuote(arg) {
  // Especificação Desktop Entry: aspas duplas, escapando " ` $ \ dentro delas.
  return `"${String(arg).replace(/(["`$\\])/g, '\\$1')}"`;
}

function autostartExecLine() {
  if (process.env.APPIMAGE) return desktopExecQuote(process.env.APPIMAGE);
  if (app.isPackaged) return desktopExecQuote(process.execPath);
  // Modo dev: electron + caminho do projeto.
  return [process.execPath, app.getAppPath()].map(desktopExecQuote).join(' ');
}

function getAutostartSupport() {
  return platform.autostartSupport({
    platform: process.platform,
    isPackaged: app.isPackaged,
    execPath: process.execPath,
    env: process.env,
  });
}

function isAutostartEnabled() {
  const support = getAutostartSupport();
  if (!support.available) return false;
  if (support.mechanism === 'xdg') return fs.existsSync(autostartFile());
  try {
    // No Windows a consulta precisa do mesmo caminho usado no registro.
    return app.getLoginItemSettings({ path: support.path }).openAtLogin;
  } catch {
    return false;
  }
}

function setAutostart(enabled) {
  const support = getAutostartSupport();
  if (!support.available) {
    refreshTrayMenu();
    return;
  }
  try {
    if (support.mechanism === 'xdg') {
      const file = autostartFile();
      if (enabled) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const content = [
          '[Desktop Entry]',
          'Type=Application',
          `Name=${APP_NAME}`,
          'Comment=Screen-area OCR to the clipboard',
          'Comment[pt_BR]=OCR de áreas da tela para a área de transferência',
          `Exec=${autostartExecLine()}`,
          'Terminal=false',
          'X-GNOME-Autostart-enabled=true',
          '',
        ].join('\n');
        fs.writeFileSync(file, content, { mode: 0o644 });
      } else if (fs.existsSync(file)) {
        fs.unlinkSync(file);
      }
    } else {
      // Windows: HKCU\Software\Microsoft\Windows\CurrentVersion\Run apontando para o .exe instalado (ou o portátil original).
      app.setLoginItemSettings({ openAtLogin: enabled, path: support.path, args: [] });
      log('início automático:', enabled, support.path, support.portable ? '(portátil)' : '');
    }
  } catch (err) {
    warn('falha ao alterar início automático:', err.message);
    notify(APP_NAME, t('notify.autostartFailed', { error: err.message }));
  }
  refreshTrayMenu();
}

// ---------------------------------------------------------------------------
// Tray
// ---------------------------------------------------------------------------

function escapeMenuLabel(text) {
  // "&" é mnemônico em menus do Windows/GTK.
  return text.replace(/&/g, '&&');
}

function buildTrayMenu() {
  const lastLabel = lastText
    ? t('tray.copyLast', { text: escapeMenuLabel(oneLine(lastText, 32)) })
    : t('tray.copyLastEmpty');

  return Menu.buildFromTemplate([
    { label: t('tray.capture', { shortcut: SHORTCUT_LABEL }), click: () => triggerCapture('tray') },
    {
      label: lastLabel,
      enabled: Boolean(lastText),
      click: async () => {
        try {
          const method = await copyToClipboard(lastText);
          notify(t('notify.copied'), oneLine(lastText, 80));
          log('cópia repetida via', method);
        } catch (err) {
          notify(APP_NAME, t('notify.copyFailed', { error: err.message }));
        }
      },
    },
    { type: 'separator' },
    (() => {
      const support = getAutostartSupport();
      return {
        label: support.available
          ? t('tray.autostart')
          : t('tray.autostartUnavailable', { reason: t(`autostart.reason.${support.reason}`) }),
        type: 'checkbox',
        enabled: support.available,
        checked: isAutostartEnabled(),
        click: (item) => setAutostart(item.checked),
      };
    })(),
    { label: t('tray.quit'), click: () => app.quit() },
  ]);
}

function refreshTrayMenu() {
  if (!tray) return;
  // No Linux (StatusNotifier/AppIndicator) o menu precisa ser re-atribuído a cada mudança.
  tray.setContextMenu(buildTrayMenu());
}

function setTrayStatus(status) {
  if (tray) tray.setToolTip(status ? `${APP_NAME} — ${status}` : APP_NAME);
}

function createTray() {
  tray = new Tray(appIcon);
  setTrayStatus('');
  refreshTrayMenu();
  // Clique simples (Windows/X11 com bandeja XEmbed). No AppIndicator o clique abre o menu.
  tray.on('click', () => triggerCapture('tray-click'));
}

// ---------------------------------------------------------------------------
// Atalho global
// ---------------------------------------------------------------------------

// Estado persistente mínimo (ex.: dicas já exibidas) em ~/.config/GlyphGrab/state.json.
function stateFile() {
  return path.join(app.getPath('userData'), 'state.json');
}

function readState() {
  try {
    const data = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

function writeState(patch) {
  try {
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true });
    fs.writeFileSync(stateFile(), JSON.stringify({ ...readState(), ...patch }, null, 2));
  } catch (err) {
    warn('falha ao salvar estado:', err.message);
  }
}

/** Comando que um atalho do sistema deve executar para disparar a captura. */
function captureCommand() {
  const q = (p) => (/^[\w./+@:,-]+$/.test(p) ? p : `"${p.replace(/(["`$\\])/g, '\\$1')}"`);
  if (process.env.APPIMAGE) return `${q(process.env.APPIMAGE)} --capture`;
  if (app.isPackaged) return which('glyphgrab') ? 'glyphgrab --capture' : `${q(process.execPath)} --capture`;
  return `${q(process.execPath)} ${q(app.getAppPath())} --capture`;
}

/**
 * Hyprland: o portal GlobalShortcuts não entrega o atalho registrado pelo Electron
 * (register() retorna true, mas a tecla nunca dispara). Em vez de fingir que funcionou,
 * orientamos o usuário a criar o bind no próprio Hyprland — uma única vez, e só se
 * Ctrl+Shift+X ainda não estiver ocupado. A config do usuário nunca é editada.
 */
async function maybeShowHyprlandHint() {
  const { kind, file } = hyprland.detectConfig(os.homedir());
  const line = hyprland.bindLine(kind, captureCommand());

  if (which('hyprctl')) {
    try {
      const binds = await run('hyprctl', ['binds', '-j'], { timeout: 2000 });
      if (hyprland.hasCtrlShiftXBind(binds)) {
        log('Hyprland: já existe um bind em Ctrl+Shift+X; nenhuma dica necessária');
        return;
      }
    } catch (err) {
      log('hyprctl binds falhou:', err.message);
    }
  }

  // Sempre útil no terminal; a notificação aparece só na primeira vez.
  warn(`Hyprland: o atalho global do Electron não funciona aqui. Adicione em ${file}:\n  ${line}`);
  if (readState().hyprlandHintShown) return;

  const shortFile = file.replace(os.homedir(), '~');
  notify(t('notify.hyprlandTitle', { shortcut: SHORTCUT_LABEL }), t('notify.hyprlandBody', { file: shortFile, line }));
  writeState({ hyprlandHintShown: true });
}

function registerShortcut() {
  if (process.env.GLYPHGRAB_NO_GLOBAL_SHORTCUT === '1') {
    log('atalho global desativado por GLYPHGRAB_NO_GLOBAL_SHORTCUT=1');
    return;
  }
  if (IS_HYPRLAND) {
    log('Hyprland detectado: atalho via portal não é registrado (o compositor não o entrega)');
    maybeShowHyprlandHint().catch((err) => warn('falha ao preparar dica do Hyprland:', err.message));
    return;
  }
  try {
    shortcutRegistered = globalShortcut.register(SHORTCUT, () => triggerCapture('shortcut'));
  } catch (err) {
    shortcutRegistered = false;
    warn('erro ao registrar atalho global:', err.message);
  }

  if (!shortcutRegistered) {
    warn(`atalho ${SHORTCUT} indisponível (sessão: ${SESSION_TYPE || 'desconhecida'}).`);
    notify(t('notify.inTray', { app: APP_NAME }), t('notify.shortcutFailed', { shortcut: SHORTCUT_LABEL }));
  } else {
    log(`atalho ${SHORTCUT} registrado`, IS_WAYLAND ? '(via GlobalShortcuts portal, se disponível)' : '');
  }
}

// ---------------------------------------------------------------------------
// Captura de tela
// ---------------------------------------------------------------------------

async function getCursorPoint() {
  // No Wayland o Electron não enxerga o cursor fora das próprias janelas;
  // no Hyprland perguntamos ao compositor.
  if (IS_HYPRLAND && which('hyprctl')) {
    try {
      const out = await run('hyprctl', ['cursorpos'], { timeout: 1500 });
      const m = String(out).match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
      if (m) return { x: Math.round(Number(m[1])), y: Math.round(Number(m[2])) };
    } catch (err) {
      log('hyprctl cursorpos falhou:', err.message);
    }
  }
  return screen.getCursorScreenPoint();
}

async function getHyprlandMonitorAt(point) {
  const out = await run('hyprctl', ['monitors', '-j'], { timeout: 1500 });
  const monitors = JSON.parse(out);
  const contains = (m) => {
    const scale = Number(m.scale) || 1;
    const rotated = Number(m.transform) % 2 === 1;
    const w = (rotated ? m.height : m.width) / scale;
    const h = (rotated ? m.width : m.height) / scale;
    return point.x >= m.x && point.x < m.x + w && point.y >= m.y && point.y < m.y + h;
  };
  return monitors.find(contains) || monitors.find((m) => m.focused) || monitors[0] || null;
}

function isPng(buf) {
  return Buffer.isBuffer(buf) && buf.length > PNG_MAGIC.length && buf.subarray(0, 8).equals(PNG_MAGIC);
}

async function captureWithGrim(display, cursor) {
  if (!which('grim')) throw new Error(t('error.grimMissing'));
  let args;
  if (IS_HYPRLAND && which('hyprctl')) {
    const mon = await getHyprlandMonitorAt(cursor);
    if (!mon || typeof mon.name !== 'string' || !/^[\w.\-:]+$/.test(mon.name)) {
      throw new Error(t('error.hyprlandMonitor'));
    }
    args = ['-t', 'png', '-l', '1', '-o', mon.name, '-'];
  } else {
    const { x, y, width, height } = display.bounds;
    args = ['-t', 'png', '-l', '1', '-s', String(display.scaleFactor), '-g', `${x},${y} ${width}x${height}`, '-'];
  }
  const png = await run('grim', args, { timeout: 8000, encoding: 'buffer' });
  if (!isPng(png)) throw new Error(t('error.grimInvalid'));
  return png;
}

async function captureWithSpectacle() {
  if (!which('spectacle')) throw new Error(t('error.spectacleMissing'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glyphgrab-'));
  const file = path.join(dir, 'shot.png');
  try {
    // -b background, -n sem notificação, -m monitor atual (sob o cursor), -o saída
    await run('spectacle', ['-b', '-n', '-m', '-o', file], { timeout: 10000 });
    const png = fs.readFileSync(file);
    if (!isPng(png)) throw new Error(t('error.spectacleInvalid'));
    return png;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function captureWithDesktopCapturer(display) {
  // thumbnailSize em pixels FÍSICOS do monitor alvo => imagem nítida em 125%/150%/175%.
  const thumbnailSize = platform.physicalSize(display);
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize });
  if (!sources.length) throw new Error(t('error.noScreens'));

  // Vários monitores com resoluções/escalas diferentes: casa pela display_id
  // (Windows/X11) e só recorre a heurísticas quando ela não vem (Wayland).
  const picked = platform.pickScreenSource(
    sources.map((s) => ({ ref: s, display_id: s.display_id, size: s.thumbnail.getSize() })),
    display,
    screen.getAllDisplays(),
  );
  const source = picked ? picked.source.ref : null;
  if (!source || source.thumbnail.isEmpty()) throw new Error(t('error.emptyCapture'));

  const got = source.thumbnail.getSize();
  log(`desktopCapturer: fonte "${source.name}" via ${picked.method}, ${got.width}x${got.height}`,
    `(esperado ${thumbnailSize.width}x${thumbnailSize.height})`);
  return source.thumbnail.toPNG();
}

async function captureDisplay(display, cursor) {
  const forced = (process.env.GLYPHGRAB_CAPTURE_BACKEND || '').toLowerCase();
  const backends = [];
  if (forced) {
    backends.push(forced);
  } else if (IS_WAYLAND) {
    // Wayland: desktopCapturer passa pelo portal (PipeWire) e pode abrir um seletor
    // a cada captura. Preferimos ferramentas nativas silenciosas quando existirem.
    if (!IS_KDE) backends.push('grim');
    if (IS_KDE) backends.push('spectacle');
    backends.push('desktop');
  } else {
    backends.push('desktop');
  }

  const errors = [];
  for (const backend of backends) {
    try {
      const started = Date.now();
      let png;
      if (backend === 'grim') png = await captureWithGrim(display, cursor);
      else if (backend === 'spectacle') png = await captureWithSpectacle();
      else if (backend === 'desktop') png = await captureWithDesktopCapturer(display);
      else throw new Error(`backend desconhecido: ${backend}`);
      log(`captura via ${backend} em ${Date.now() - started} ms (${png.length} bytes)`);
      return png;
    } catch (err) {
      log(`backend ${backend} falhou:`, err.message);
      errors.push(`${backend}: ${err.message}`);
    }
  }
  throw new Error(errors.join(' | '));
}

async function triggerCapture(source) {
  if (!app.isReady()) {
    captureQueued = true;
    return;
  }
  if (capturing) {
    log('captura já em andamento, ignorando gatilho de', source);
    return;
  }
  capturing = true;
  log('captura disparada por', source);

  // Carrega o OCR em paralelo enquanto o usuário seleciona a área (~0,3 s, imperceptível).
  getWorker()
    .then(() => scheduleWorkerRelease())
    .catch((err) => warn('pré-carregamento do OCR falhou (nova tentativa no recorte):', err.message));

  try {
    // Disparo pelo menu da bandeja: espera o menu terminar de fechar (o Windows anima o
    // fade-out) para ele não sair congelado na captura.
    if (source === 'tray') await new Promise((r) => setTimeout(r, IS_WINDOWS ? 250 : 120));
    const cursor = await getCursorPoint();
    const display = screen.getDisplayNearestPoint(cursor);
    log('cursor', cursor, 'monitor', display.id, display.bounds, 'scale', display.scaleFactor);
    const png = await captureDisplay(display, cursor);
    openOverlay(display, png);
  } catch (err) {
    capturing = false;
    warn('falha na captura:', err.message);
    notify(t('notify.captureFailed'), oneLine(err.message, 160));
  }
}

// ---------------------------------------------------------------------------
// Overlay de recorte
// ---------------------------------------------------------------------------

function openOverlay(display, png) {
  pendingCapture = { png, display };
  const { x, y, width, height } = display.bounds;

  overlayWin = new BrowserWindow({
    x,
    y,
    width,
    height,
    title: 'GlyphGrab Overlay',
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: true,
    hasShadow: false,
    enableLargerThanScreen: true,
    autoHideMenuBar: true,
    // Windows 11 arredonda os cantos de janelas e thickFrame adiciona borda/sombra do DWM:
    // ambos deixariam frestas no overlay de tela inteira.
    ...(IS_WINDOWS ? { roundedCorners: false, thickFrame: false } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      backgroundThrottling: false,
      devTools: !app.isPackaged,
    },
  });

  const win = overlayWin;
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setMenu(null);

  // Renderer caiu/travou: libera o estado para não bloquear capturas futuras.
  win.webContents.on('render-process-gone', (_e, details) => {
    warn('renderer do overlay encerrou:', details.reason);
    if (overlayWin === win) closeOverlay();
  });
  win.on('unresponsive', () => {
    warn('overlay não responde; fechando');
    if (overlayWin === win) closeOverlay();
  });

  win.on('closed', () => {
    disarmEscape();
    if (overlayWin === win) overlayWin = null;
    clearTimeout(overlayReadyTimer);
    pendingCapture = null;
    capturing = false;
  });

  // Se o renderer não ficar pronto, nunca deixar uma janela invisível "presa".
  overlayReadyTimer = setTimeout(() => {
    if (overlayWin === win && !win.isVisible()) {
      warn('overlay não ficou pronto a tempo; cancelando');
      closeOverlay();
      notify(t('notify.captureFailed'), t('notify.overlayTimeout'));
    }
  }, OVERLAY_READY_TIMEOUT_MS);

  win.loadFile(OVERLAY_FILE).catch((err) => {
    warn('falha ao carregar overlay:', err.message);
    closeOverlay();
  });
}

/**
 * Windows: ESC global enquanto o overlay está aberto. A proteção contra roubo de foco
 * do Windows pode deixar a janela visível porém sem foco de teclado (comum quando o
 * gatilho veio da bandeja); com o atalho global, ESC cancela mesmo assim.
 */
function armEscape() {
  if (!IS_WINDOWS || escapeArmed) return;
  try {
    escapeArmed = globalShortcut.register('Escape', () => {
      log('ESC global: cancelando overlay');
      closeOverlay();
    });
  } catch (err) {
    log('ESC global indisponível:', err.message);
  }
}

function disarmEscape() {
  if (!escapeArmed) return;
  escapeArmed = false;
  try {
    globalShortcut.unregister('Escape');
  } catch {
    // já liberado
  }
}

function showOverlay() {
  if (!overlayWin || !pendingCapture) return;
  clearTimeout(overlayReadyTimer);
  const { bounds } = pendingCapture.display;
  overlayWin.setBounds(bounds);
  overlayWin.show();
  // Wayland ignora posição de janela: em tela cheia o compositor cobre o monitor
  // em foco (no Hyprland/KDE é o monitor sob o cursor por padrão).
  if (IS_WAYLAND) overlayWin.setFullScreen(true);
  if (IS_WINDOWS) {
    // Monitores com DPI diferentes: ao entrar no monitor alvo o Windows reescala a janela
    // (WM_DPICHANGED) e o primeiro setBounds pode sair com tamanho do DPI anterior.
    // Reaplicar depois de visível corrige; confere com tolerância de arredondamento.
    if (!platform.sameBounds(overlayWin.getBounds(), bounds)) overlayWin.setBounds(bounds);
    if (!platform.sameBounds(overlayWin.getBounds(), bounds)) {
      log('overlay: bounds divergentes após ajuste', overlayWin.getBounds(), bounds);
    }
  }
  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  overlayWin.focus();
  if (IS_WINDOWS) overlayWin.moveTop();
  overlayWin.webContents.focus();
  armEscape();
  if (DEBUG) logOverlayGeometry(overlayWin, bounds);
}

/** Diagnóstico (GLYPHGRAB_DEBUG=1): o que a janela e a página do overlay acham do próprio tamanho. */
function logOverlayGeometry(win, bounds) {
  setTimeout(async () => {
    if (win.isDestroyed()) return;
    try {
      const page = await win.webContents.executeJavaScript(
        'JSON.stringify({ inner: [innerWidth, innerHeight], dpr: devicePixelRatio, screen: [screen.width, screen.height], img: [document.getElementById("shot").naturalWidth, document.getElementById("shot").naturalHeight], vv: visualViewport && [visualViewport.width, visualViewport.height, visualViewport.scale] })',
      );
      log('overlay geometria: alvo', bounds, 'janela', win.getBounds(), 'conteúdo', win.getContentBounds(), 'fullscreen', win.isFullScreen(), 'zoom', win.webContents.getZoomFactor(), 'página', page);
    } catch (err) {
      log('overlay geometria: falhou', err.message);
    }
  }, 900);
}

function closeOverlay() {
  clearTimeout(overlayReadyTimer);
  disarmEscape();
  const win = overlayWin;
  overlayWin = null;
  pendingCapture = null;
  capturing = false;
  if (win && !win.isDestroyed()) win.destroy();
}

function isOverlayUrl(url) {
  try {
    // Compara caminhos (não strings de URL) para não depender de como acentos/espaços são codificados.
    return path.resolve(fileURLToPath(url)) === path.resolve(OVERLAY_FILE);
  } catch {
    return false;
  }
}

/** Garante que a mensagem IPC veio da janela de overlay carregando overlay.html. */
function fromOverlay(event) {
  return Boolean(
    overlayWin &&
      !overlayWin.isDestroyed() &&
      event.sender === overlayWin.webContents &&
      event.senderFrame &&
      isOverlayUrl(event.senderFrame.url),
  );
}

function registerIpc() {
  ipcMain.handle('overlay:get-capture', (event) => {
    if (!fromOverlay(event) || !pendingCapture) throw new Error('não autorizado');
    const { png, display } = pendingCapture;
    return {
      png,
      scaleFactor: display.scaleFactor,
      width: display.bounds.width,
      height: display.bounds.height,
      strings: { select: t('overlay.select'), cancel: t('overlay.cancel') },
    };
  });

  ipcMain.on('overlay:ready', (event) => {
    if (fromOverlay(event)) showOverlay();
  });

  ipcMain.on('overlay:cancel', (event) => {
    if (fromOverlay(event)) closeOverlay();
  });

  // Esconde a janela imediatamente ao soltar o mouse; o recorte termina em segundo plano.
  ipcMain.on('overlay:hide', (event) => {
    if (!fromOverlay(event)) return;
    const win = overlayWin;
    disarmEscape();
    win.hide();
    // Se o recorte nunca chegar, não deixar uma janela oculta bloqueando novas capturas.
    clearTimeout(overlayReadyTimer);
    overlayReadyTimer = setTimeout(() => {
      if (overlayWin === win) {
        warn('recorte não recebido a tempo; descartando');
        closeOverlay();
      }
    }, OVERLAY_SUBMIT_TIMEOUT_MS);
  });

  ipcMain.on('overlay:submit', (event, data) => {
    if (!fromOverlay(event)) return;
    closeOverlay();

    if (!(data instanceof Uint8Array) || data.byteLength === 0 || data.byteLength > MAX_CROP_BYTES) {
      warn('recorte recebido com formato/tamanho inválido');
      return;
    }
    const png = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    if (!isPng(png)) {
      warn('recorte recebido não é PNG');
      return;
    }
    processCrop(png);
  });
}

// ---------------------------------------------------------------------------
// OCR (worker tesseract.js reutilizado)
// ---------------------------------------------------------------------------

function findBundledTessdata() {
  const candidates = platform.tessdataCandidates({ resourcesPath: process.resourcesPath, appDir: __dirname });
  return (
    candidates.find((dir) => OCR_LANGS.every((l) => fs.existsSync(path.join(dir, `${l}.traineddata.gz`)))) || null
  );
}

function withTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function createOcrWorker() {
  const { createWorker, OEM, PSM } = require('tesseract.js');
  const cachePath = path.join(app.getPath('userData'), 'tessdata-cache');
  fs.mkdirSync(cachePath, { recursive: true });

  const options = {
    cachePath, // modelos descompactados ficam aqui => execuções seguintes não baixam nem descompactam
    gzip: true,
    errorHandler: (err) => warn('tesseract:', err && err.message ? err.message : err),
  };
  const bundled = findBundledTessdata();
  if (bundled) options.langPath = bundled; // offline; sem isso cai no CDN do jsdelivr na 1ª execução
  if (DEBUG) options.logger = (m) => log('tesseract', m.status, m.progress != null ? m.progress.toFixed(2) : '');

  const started = Date.now();
  // Se o worker não subir (ex.: módulo ausente no pacote), createWorker nunca rejeita:
  // o timeout evita que a captura fique pendurada para sempre.
  const worker = await withTimeout(
    createWorker(OCR_LANGS, OEM.LSTM_ONLY, options),
    OCR_INIT_TIMEOUT_MS,
    'tempo esgotado ao iniciar o OCR (sem rede para baixar os modelos?)',
  );
  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SINGLE_BLOCK, // recortes de UI/terminal = um bloco de texto
    preserve_interword_spaces: '1', // mantém alinhamento de código/colunas
    user_defined_dpi: '300',
  });
  log(`worker OCR pronto em ${Date.now() - started} ms (langPath: ${bundled || 'CDN'})`);
  return worker;
}

function getWorker() {
  clearTimeout(workerIdleTimer);
  workerIdleTimer = null;
  if (!workerPromise) {
    workerPromise = createOcrWorker().catch((err) => {
      workerPromise = null; // permite nova tentativa na próxima captura
      throw err;
    });
  }
  return workerPromise;
}

function cleanText(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+|\n+$/g, '');
}

function scheduleWorkerRelease() {
  clearTimeout(workerIdleTimer);
  workerIdleTimer = null;
  if (OCR_IDLE_RELEASE_MS > 0 && workerPromise) {
    workerIdleTimer = setTimeout(releaseWorker, OCR_IDLE_RELEASE_MS);
  }
}

async function releaseWorker() {
  workerIdleTimer = null;
  if (!workerPromise) return;
  if (ocrJobs > 0 || capturing) {
    scheduleWorkerRelease(); // em uso: tenta de novo mais tarde
    return;
  }
  const pending = workerPromise;
  workerPromise = null; // uma nova captura a partir daqui cria outro worker
  try {
    const worker = await pending;
    await worker.terminate();
    log('worker OCR liberado por inatividade');
  } catch {
    // worker que nem chegou a iniciar: nada a liberar
  }
}

async function recognize(png) {
  ocrJobs++;
  try {
    const worker = await getWorker();
    const { data } = await worker.recognize(png);
    return cleanText(data.text);
  } finally {
    ocrJobs--;
    scheduleWorkerRelease();
  }
}

async function processCrop(png) {
  setTrayStatus(t('tray.recognizing'));
  const started = Date.now();
  try {
    const text = await recognize(png);
    log(`OCR em ${Date.now() - started} ms: ${text.length} caracteres`);
    if (!text.trim()) {
      notify(t('notify.noText'));
      return;
    }
    const method = await copyToClipboard(text);
    log('texto copiado via', method);
    lastText = text;
    refreshTrayMenu();
    notify(t('notify.copied'), oneLine(text, 80));
  } catch (err) {
    warn('falha no OCR/cópia:', err.message);
    notify(t('notify.noText'), oneLine(t('notify.errorDetail', { error: err.message }), 160));
  } finally {
    setTrayStatus('');
  }
}

// ---------------------------------------------------------------------------
// Área de transferência
// ---------------------------------------------------------------------------

async function copyToClipboard(text) {
  let nativeOk = false;
  try {
    clipboard.writeText(text);
    nativeOk = clipboard.readText() === text;
  } catch (err) {
    log('clipboard nativo falhou:', err.message);
  }

  if (IS_LINUX) {
    // No Wayland, uma app sem janela focada pode ter a escrita ignorada pelo compositor,
    // e o readText() ainda devolve o valor local (falso positivo). Por isso, se houver
    // wl-copy, ele também é usado para garantir o conteúdo no clipboard do sistema.
    if (IS_WAYLAND && which('wl-copy')) {
      try {
        await pipeTo('wl-copy', ['--type', 'text/plain;charset=utf-8'], text);
        return 'wl-copy';
      } catch (err) {
        warn('wl-copy falhou:', err.message);
      }
    }
    if (!nativeOk && which('xclip')) {
      await pipeTo('xclip', ['-selection', 'clipboard', '-in'], text);
      return 'xclip';
    }
  }
  if (!nativeOk) throw new Error(t('error.clipboard'));
  return 'electron';
}

// ---------------------------------------------------------------------------
// Endurecimento de segurança
// ---------------------------------------------------------------------------

function hardenSecurity() {
  // Nenhuma permissão web (câmera, microfone, notificações web, etc.) é concedida.
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  session.defaultSession.setPermissionCheckHandler(() => false);

  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (e, url) => {
      if (!isOverlayUrl(url)) e.preventDefault();
    });
    contents.on('will-attach-webview', (e) => e.preventDefault());
  });
}

// ---------------------------------------------------------------------------
// Modo de teste: OCR de um arquivo, sem UI (útil para validar build/pacote)
//   glyphgrab --ocr-file=/caminho/imagem.png
// ---------------------------------------------------------------------------

async function runOcrFileMode(file) {
  try {
    const abs = path.resolve(file);
    const png = fs.readFileSync(abs);
    const text = await recognize(png);
    process.stdout.write(`${text}\n`);
    clearTimeout(workerIdleTimer);
    const worker = await workerPromise;
    if (worker) await worker.terminate();
    app.exit(text.trim() ? 0 : 2);
  } catch (err) {
    console.error(`[GlyphGrab] erro: ${err.message}`);
    app.exit(1);
  }
}

// ---------------------------------------------------------------------------
// Inicialização
// ---------------------------------------------------------------------------

const ocrFileArg = getFlagValue(process.argv, '--ocr-file');

if (ocrFileArg) {
  // Modo de teste não disputa o lock de instância única nem cria Tray.
  app.whenReady().then(() => runOcrFileMode(ocrFileArg));
} else if (!app.requestSingleInstanceLock({ capture: hasFlag(process.argv, '--capture') })) {
  // Já existe uma instância: ela recebe "second-instance" (com --capture, se houver).
  app.quit();
} else {
  app.on('second-instance', (_event, argv, _cwd, additionalData) => {
    if (hasFlag(argv, '--capture') || (additionalData && additionalData.capture === true)) {
      triggerCapture('cli');
    } else {
      notify(APP_NAME, t('notify.alreadyRunning', { shortcut: SHORTCUT_LABEL }));
    }
  });

  // Fechar o overlay não encerra o app: ele vive na bandeja.
  app.on('window-all-closed', () => {});

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    clearTimeout(workerIdleTimer);
    if (workerPromise) {
      workerPromise.then((w) => w.terminate()).catch(() => {});
    }
  });

  // Notificações do Windows 10/11 com nome e ícone do app (e não "Electron").
  if (IS_WINDOWS) {
    app.setAppUserModelId(platform.appUserModelId({ isPackaged: app.isPackaged, execPath: process.execPath }));
  }

  app.whenReady().then(() => {
    log(`sessão: ${SESSION_TYPE || 'n/d'} | desktop: ${DESKTOP || 'n/d'} | wayland=${IS_WAYLAND} x11=${IS_X11}`);
    hardenSecurity();
    registerIpc();
    appIcon = loadAppIcon();
    createTray();
    registerShortcut();

    // O worker OCR NÃO é carregado aqui: em repouso o app fica sem o Tesseract na memória.
    // Ele é criado no gatilho da captura e liberado após OCR_IDLE_RELEASE_MS sem uso.

    if (captureQueued || hasFlag(process.argv, '--capture')) {
      captureQueued = false;
      setTimeout(() => triggerCapture('startup'), 300);
    }
  });
}

