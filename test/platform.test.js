'use strict';

/** Testes de lib/platform.js: monitores, DPI, autostart, caminhos e AppUserModelId. */

const assert = require('assert');
const path = require('path');
const p = require('../lib/platform');
const pkg = require('../package.json');
const { suite } = require('./_harness');

const s = suite('platform (Windows + Linux)');

// Cenário Windows típico: notebook 1920x1080 a 150% (principal) e monitor externo
// 2560x1440 a 100% posicionado À ESQUERDA (coordenadas negativas).
const laptop = { id: 2528732444, scaleFactor: 1.5, bounds: { x: 0, y: 0, width: 1280, height: 720 } };
const external = { id: 2779098405, scaleFactor: 1, bounds: { x: -2560, y: -360, width: 2560, height: 1440 } };
const displays = [laptop, external];
// desktopCapturer no Windows devolve display_id como string e em ordem própria.
const winSources = [
  { name: 'Screen 1', display_id: '2779098405', size: { width: 2560, height: 1440 } },
  { name: 'Screen 2', display_id: '2528732444', size: { width: 1920, height: 1080 } },
];

s.test('physicalSize: 150% => 1920x1080 físicos', () => {
  assert.deepStrictEqual(p.physicalSize(laptop), { width: 1920, height: 1080 });
});

s.test('physicalSize: escalas fracionadas 125%/175% arredondam certo', () => {
  assert.deepStrictEqual(p.physicalSize({ scaleFactor: 1.25, bounds: { width: 1536, height: 864 } }), { width: 1920, height: 1080 });
  assert.deepStrictEqual(p.physicalSize({ scaleFactor: 1.75, bounds: { width: 1463, height: 823 } }), { width: 2560, height: 1440 });
});

s.test('pickScreenSource: casa display_id mesmo fora de ordem (monitor à esquerda, x<0)', () => {
  const r = p.pickScreenSource(winSources, external, displays);
  assert.strictEqual(r.method, 'display_id');
  assert.strictEqual(r.source.name, 'Screen 1');
  const r2 = p.pickScreenSource(winSources, laptop, displays);
  assert.strictEqual(r2.source.name, 'Screen 2');
});

s.test('pickScreenSource: display.id numérico x display_id string', () => {
  assert.strictEqual(p.pickScreenSource(winSources, { ...laptop, id: 2528732444 }, displays).method, 'display_id');
});

s.test('pickScreenSource: sem display_id (Wayland) usa proporção única', () => {
  const ultrawide = { id: 1, scaleFactor: 1, bounds: { x: 0, y: 0, width: 3440, height: 1440 } };
  const normal = { id: 2, scaleFactor: 1, bounds: { x: 3440, y: 0, width: 1920, height: 1080 } };
  const sources = [
    { name: 'A', display_id: '', size: { width: 1920, height: 1080 } },
    { name: 'B', display_id: '', size: { width: 3440, height: 1440 } },
  ];
  const r = p.pickScreenSource(sources, ultrawide, [ultrawide, normal]);
  assert.deepStrictEqual([r.method, r.source.name], ['aspect', 'B']);
});

s.test('pickScreenSource: proporções iguais caem na ordem dos monitores', () => {
  const a = { id: 10, bounds: { x: 0, y: 0, width: 1920, height: 1080 } };
  const b = { id: 11, bounds: { x: 1920, y: 0, width: 1920, height: 1080 } };
  const sources = [{ name: 'A', size: { width: 1920, height: 1080 } }, { name: 'B', size: { width: 1920, height: 1080 } }];
  const r = p.pickScreenSource(sources, b, [a, b]);
  assert.deepStrictEqual([r.method, r.source.name], ['index', 'B']);
});

s.test('pickScreenSource: fonte única e lista vazia', () => {
  assert.strictEqual(p.pickScreenSource([{ name: 'X' }], laptop, displays).method, 'single');
  assert.strictEqual(p.pickScreenSource([], laptop, displays), null);
});

s.test('sameBounds: tolera 1 px de arredondamento de DPI', () => {
  assert.strictEqual(p.sameBounds({ x: -2560, y: -360, width: 2560, height: 1440 }, external.bounds), true);
  assert.strictEqual(p.sameBounds({ x: -2560, y: -360, width: 2561, height: 1439 }, external.bounds), true);
  assert.strictEqual(p.sameBounds({ x: -2560, y: -360, width: 1707, height: 960 }, external.bounds), false);
});

s.test('autostart Linux: XDG, também em dev', () => {
  assert.deepStrictEqual(p.autostartSupport({ platform: 'linux', isPackaged: false, execPath: '/x/electron' }), {
    available: true,
    mechanism: 'xdg',
  });
});

s.test('autostart Windows dev: desativado (não registra electron.exe)', () => {
  const r = p.autostartSupport({ platform: 'win32', isPackaged: false, execPath: 'C:\\x\\electron.exe' });
  assert.strictEqual(r.available, false);
});

s.test('autostart Windows instalado: usa o próprio .exe', () => {
  const exe = 'C:\\Users\\ana\\AppData\\Local\\Programs\\GlyphGrab\\glyphgrab.exe';
  const r = p.autostartSupport({ platform: 'win32', isPackaged: true, execPath: exe, env: {} });
  assert.deepStrictEqual([r.available, r.path, r.portable], [true, exe, false]);
});

s.test('autostart Windows portátil: usa o .exe original, não a pasta temporária', () => {
  const r = p.autostartSupport({
    platform: 'win32',
    isPackaged: true,
    execPath: 'C:\\Users\\ana\\AppData\\Local\\Temp\\2abc\\glyphgrab.exe',
    env: { PORTABLE_EXECUTABLE_FILE: 'D:\\Apps\\GlyphGrab-1.0.0-portable-x64.exe' },
  });
  assert.deepStrictEqual([r.path, r.portable], ['D:\\Apps\\GlyphGrab-1.0.0-portable-x64.exe', true]);
});

s.test('tessdataCandidates: separadores do Windows', () => {
  const r = p.tessdataCandidates({
    resourcesPath: 'C:\\Program Files\\GlyphGrab\\resources',
    appDir: 'C:\\Program Files\\GlyphGrab\\resources\\app.asar',
    pathImpl: path.win32,
  });
  assert.deepStrictEqual(r, [
    'C:\\Program Files\\GlyphGrab\\resources\\tessdata',
    'C:\\Program Files\\GlyphGrab\\resources\\app.asar\\tessdata',
  ]);
});

s.test('tessdataCandidates: Linux e modo dev sem resourcesPath', () => {
  assert.deepStrictEqual(p.tessdataCandidates({ resourcesPath: '/opt/GlyphGrab/resources', appDir: '/opt/x', pathImpl: path.posix })[0],
    '/opt/GlyphGrab/resources/tessdata');
  assert.deepStrictEqual(p.tessdataCandidates({ resourcesPath: undefined, appDir: '/proj', pathImpl: path.posix }), ['/proj/tessdata']);
});

s.test('AppUserModelId = build.appId do package.json (senão notificações viram "Electron")', () => {
  assert.strictEqual(p.APP_ID, pkg.build.appId);
  assert.strictEqual(p.appUserModelId({ isPackaged: true, execPath: 'x' }), pkg.build.appId);
  assert.strictEqual(p.appUserModelId({ isPackaged: false, execPath: 'C:\\e\\electron.exe' }), 'C:\\e\\electron.exe');
});

s.test('trayIconSizes: Windows cobre 100%..300% começando em 16 px', () => {
  const sizes = p.trayIconSizes('win32');
  assert.deepStrictEqual(sizes[0], [16, 1]);
  for (const sf of [1.25, 1.5, 1.75, 2]) assert.ok(sizes.some(([, f]) => f === sf), `falta escala ${sf}`);
  for (const [px, sf] of sizes) assert.strictEqual(px, Math.round(16 * sf));
});

s.test('package.json: alvos Windows nsis + portable com nomes distintos e .ico', () => {
  const targets = pkg.build.win.target.map((t) => t.target);
  assert.deepStrictEqual(targets, ['nsis', 'portable']);
  assert.strictEqual(pkg.build.win.icon, 'build/icon.ico');
  assert.notStrictEqual(pkg.build.nsis.artifactName, pkg.build.portable.artifactName);
  assert.strictEqual(pkg.build.nsis.perMachine, false);
  assert.strictEqual(pkg.build.nsis.oneClick, false);
  assert.ok(pkg.build.extraResources.some((r) => r.from === 'tessdata' && r.to === 'tessdata'));
});

s.test('scripts do package.json: sem flags reservadas do Node (Electron sai com código 9)', () => {
  for (const [name, cmd] of Object.entries(pkg.scripts)) {
    assert.ok(!/(^|\s)--(debug|debug-brk)(\s|$)/.test(cmd), `script "${name}" usa --debug`);
    assert.ok(!/^[A-Z_]+=\S+\s/.test(cmd), `script "${name}" usa VAR=valor (não funciona no cmd/PowerShell)`);
  }
});

// Notebook com Hyprland, escala 1 e text-scaling-factor 1.15 no GNOME: o Chromium multiplicava a
// escala do texto no devicePixelRatio (1.15625), a página ficava maior que a janela e o overlay
// mostrava a tela com zoom, cortando a borda direita e a de baixo.
s.test('Wayland: ignora o text-scaling-factor do GSettings (overlay 1:1 com a tela)', () => {
  assert.deepStrictEqual(p.textScaleEnv({ isWayland: true, env: {} }), { GSETTINGS_BACKEND: 'memory' });
});

s.test('X11, Windows e macOS: nada muda (a escala do texto já entra nos tamanhos da janela)', () => {
  assert.strictEqual(p.textScaleEnv({ isWayland: false, env: {} }), null);
});

s.test('Wayland com GSETTINGS_BACKEND definido pelo usuário: respeita o valor', () => {
  assert.strictEqual(p.textScaleEnv({ isWayland: true, env: { GSETTINGS_BACKEND: 'keyfile' } }), null);
});

s.run();
