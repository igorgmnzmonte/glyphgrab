'use strict';

/** Testes de lib/i18n.js: escolha de idioma, tradução e paridade entre os catálogos. */

const assert = require('assert');
const i18n = require('../lib/i18n');
const { suite } = require('./_harness');

const s = suite('i18n (en/pt)');

s.test('resolveLanguage: português em qualquer variante', () => {
  assert.strictEqual(i18n.resolveLanguage(['pt-BR']), 'pt');
  assert.strictEqual(i18n.resolveLanguage(['pt_BR.UTF-8']), 'pt');
  assert.strictEqual(i18n.resolveLanguage(['pt-PT']), 'pt');
  assert.strictEqual(i18n.resolveLanguage(['PT']), 'pt');
});

s.test('resolveLanguage: inglês por padrão (sem preferência, C/POSIX ou idioma sem tradução)', () => {
  assert.strictEqual(i18n.resolveLanguage([]), 'en');
  assert.strictEqual(i18n.resolveLanguage(undefined), 'en');
  assert.strictEqual(i18n.resolveLanguage(['C']), 'en');
  assert.strictEqual(i18n.resolveLanguage(['fr-FR', 'de-DE']), 'en');
  assert.strictEqual(i18n.resolveLanguage(['en-US', 'pt-BR']), 'en');
});

s.test('resolveLanguage: primeiro idioma suportado da lista de preferência', () => {
  assert.strictEqual(i18n.resolveLanguage(['fr-FR', 'pt-BR', 'en-US']), 'pt');
  assert.strictEqual(i18n.resolveLanguage(['', null, 'pt-BR']), 'pt');
});

s.test('resolveLanguage: GLYPHGRAB_LANG força o idioma; valor inválido é ignorado', () => {
  assert.strictEqual(i18n.resolveLanguage(['pt-BR'], 'en'), 'en');
  assert.strictEqual(i18n.resolveLanguage(['en-US'], 'pt-BR'), 'pt');
  assert.strictEqual(i18n.resolveLanguage(['pt-BR'], 'klingon'), 'pt');
  assert.strictEqual(i18n.resolveLanguage(['pt-BR'], ''), 'pt');
});

s.test('translator: interpola variáveis', () => {
  const en = i18n.createTranslator('en');
  const pt = i18n.createTranslator('pt');
  assert.strictEqual(en('tray.capture', { shortcut: 'Ctrl+Shift+X' }), 'Capture Text (Ctrl+Shift+X)');
  assert.strictEqual(pt('tray.capture', { shortcut: 'Ctrl+Shift+X' }), 'Capturar Texto (Ctrl+Shift+X)');
  assert.strictEqual(pt('tray.quit'), 'Sair');
});

s.test('translator: interpolação literal (sem padrões especiais de replace)', () => {
  const en = i18n.createTranslator('en');
  assert.strictEqual(en('notify.copyFailed', { error: "$& $' $1" }), "Copy failed: $& $' $1");
});

s.test('translator: chave desconhecida volta a própria chave; idioma desconhecido usa inglês', () => {
  assert.strictEqual(i18n.createTranslator('en')('nao.existe'), 'nao.existe');
  assert.strictEqual(i18n.createTranslator('xx')('tray.quit'), 'Quit');
});

s.test('catálogos: mesmas chaves e mesmos placeholders em en e pt', () => {
  const { en, pt } = i18n.MESSAGES;
  assert.deepStrictEqual(Object.keys(pt).sort(), Object.keys(en).sort());
  const vars = (str) => (str.match(/\{\w+\}/g) || []).sort();
  for (const key of Object.keys(en)) {
    assert.deepStrictEqual(vars(pt[key]), vars(en[key]), `placeholders diferentes em "${key}"`);
    assert.ok(en[key].trim() && pt[key].trim(), `texto vazio em "${key}"`);
  }
});

s.test('motivos do autostart de lib/platform têm tradução', () => {
  const p = require('../lib/platform');
  const reasons = [
    p.autostartSupport({ platform: 'win32', isPackaged: false, execPath: 'x' }).reason,
    p.autostartSupport({ platform: 'freebsd', isPackaged: true, execPath: 'x' }).reason,
  ];
  for (const r of reasons) {
    assert.ok(i18n.MESSAGES.en[`autostart.reason.${r}`], `sem tradução para o motivo "${r}"`);
  }
});

s.run();
