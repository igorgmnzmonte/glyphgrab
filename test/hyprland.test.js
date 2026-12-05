'use strict';

/** Testes unitários de lib/hyprland.js (Node puro, sem Electron). Uso: node test/hyprland.test.js */

const assert = require('assert');
const path = require('path');
const { detectConfig, bindLine, hasCtrlShiftXBind, luaString } = require('../lib/hyprland');

const home = '/home/teste';
const only = (...files) => (f) => files.includes(f);
const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('detectConfig: prefere o hypr-user.lua do Caelestia', () => {
  const user = path.join(home, '.config/caelestia/hypr-user.lua');
  const main = path.join(home, '.config/hypr/hyprland.lua');
  assert.deepStrictEqual(detectConfig(home, only(user, main)), { kind: 'lua', file: user });
});

test('detectConfig: hyprland.lua sem Caelestia', () => {
  const main = path.join(home, '.config/hypr/hyprland.lua');
  assert.deepStrictEqual(detectConfig(home, only(main)), { kind: 'lua', file: main });
});

test('detectConfig: cai para hyprland.conf clássico', () => {
  assert.deepStrictEqual(detectConfig(home, only()), { kind: 'conf', file: path.join(home, '.config/hypr/hyprland.conf') });
});

test('bindLine: sintaxe Lua', () => {
  assert.strictEqual(bindLine('lua', 'glyphgrab --capture'), 'hl.bind("CTRL + SHIFT + X", hl.dsp.exec_cmd("glyphgrab --capture"))');
});

test('bindLine: sintaxe clássica', () => {
  assert.strictEqual(bindLine('conf', 'glyphgrab --capture'), 'bind = CTRL SHIFT, X, exec, glyphgrab --capture');
});

test('luaString: escapa aspas e barras de caminhos', () => {
  assert.strictEqual(luaString('"/a b/x" --capture'), '"\\"/a b/x\\" --capture"');
  assert.strictEqual(luaString('C:\\x'), '"C:\\\\x"');
});

test('hasCtrlShiftXBind: formato Hyprland 0.57 (arg numérico)', () => {
  const json = JSON.stringify([
    { modmask: 64, key: 'X', submap: '', dispatcher: 'HL.Dispatcher(resize)', arg: '179' },
    { modmask: 5, key: 'X', submap: '', dispatcher: 'HL.Dispatcher(exec_cmd)', arg: '324' },
  ]);
  assert.strictEqual(hasCtrlShiftXBind(json), true);
});

test('hasCtrlShiftXBind: outras combinações não contam', () => {
  assert.strictEqual(hasCtrlShiftXBind([{ modmask: 64, key: 'X' }, { modmask: 4, key: 'X' }, { modmask: 5, key: 'C' }]), false);
});

test('hasCtrlShiftXBind: bind dentro de submap não conta', () => {
  assert.strictEqual(hasCtrlShiftXBind([{ modmask: 5, key: 'x', submap: 'resize' }]), false);
});

test('hasCtrlShiftXBind: entrada inválida não quebra', () => {
  assert.strictEqual(hasCtrlShiftXBind('não é json'), false);
  assert.strictEqual(hasCtrlShiftXBind(null), false);
  assert.strictEqual(hasCtrlShiftXBind({}), false);
});

let failed = 0;
for (const t of tests) {
  try {
    t.fn();
    console.log(`PASS  ${t.name}`);
  } catch (err) {
    failed++;
    console.log(`FAIL  ${t.name}\n      ${err.message}`);
  }
}
process.exit(failed ? 1 : 0);
