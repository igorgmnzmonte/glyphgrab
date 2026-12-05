'use strict';

/**
 * Testes seguros (não capturam a tela, não abrem janelas visíveis, não mexem
 * no clipboard nem no autostart). Rodam o Electron real em modo offscreen.
 * Uso: pnpm test
 */

const { spawnSync } = require('child_process');
const path = require('path');

const root = path.join(__dirname, '..');
const electron = require('electron'); // caminho do binário quando executado via Node
const fx = (f) => path.join(__dirname, 'fixtures', f);
const EXPECT = ['Configuração do servidor: ação concluída', 'sudo systemctl restart nginx.service', 'ERROR 403: access denied'];

const cases = [
  { name: 'OCR direto (main.js --ocr-file, tema escuro)', args: ['.', `--ocr-file=${fx('terminal-dark.png')}`], expect: EXPECT },
  { name: 'Overlay: arrastar + recortar + pré-processar', args: ['test/overlay-harness.js', `--fixture=${fx('screen.png')}`, '--scenario=drag'], expect: ['hint: Arraste para selecionar o texto · Esc ou botão direito para cancelar', 'ipc-uint8 true', 'RESULT submit', ...EXPECT] },
  { name: 'Overlay: HiDPI 150%', args: ['test/overlay-harness.js', `--fixture=${fx('screen.png')}`, '--scenario=drag', '--scale=1.5', '--rect=590,390,1230,515'], expect: ['RESULT submit', ...EXPECT] },
  { name: 'Overlay: seleção < 10x10 cancela', args: ['test/overlay-harness.js', `--fixture=${fx('screen.png')}`, '--scenario=tiny'], expect: ['RESULT cancel'] },
  { name: 'Overlay: ESC cancela', args: ['test/overlay-harness.js', `--fixture=${fx('screen.png')}`, '--scenario=esc'], expect: ['RESULT cancel'] },
  { name: 'Overlay: botão direito cancela', args: ['test/overlay-harness.js', `--fixture=${fx('screen.png')}`, '--scenario=rightclick'], expect: ['RESULT cancel'] },
];

let failed = 0;

// 1) Suítes unitárias em Node puro (rápidas, multiplataforma): plataforma/Windows, ícones, Hyprland, i18n.
for (const file of ['platform.test.js', 'icon.test.js', 'hyprland.test.js', 'i18n.test.js']) {
  const r = spawnSync(process.execPath, [path.join(__dirname, file)], { cwd: root, encoding: 'utf8', timeout: 60000 });
  process.stdout.write(r.stdout || '');
  if (r.status !== 0) {
    failed++;
    console.log(`FAIL  suíte ${file} (status=${r.status})\n${r.stderr || ''}`);
  }
}

// 2) Electron real em modo offscreen: OCR e overlay.
console.log('# electron (OCR + overlay, offscreen)');
for (const c of cases) {
  const r = spawnSync(electron, c.args, {
    cwd: root,
    encoding: 'utf8',
    timeout: 90000,
    env: { ...process.env, GLYPHGRAB_NO_GLOBAL_SHORTCUT: '1', ELECTRON_ENABLE_LOGGING: '' },
  });
  const outText = `${r.stdout || ''}`;
  const missing = c.expect.filter((e) => !outText.includes(e));
  const ok = r.status === 0 && missing.length === 0;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.name}`);
  if (!ok) {
    failed++;
    console.log(`      status=${r.status} faltando=${JSON.stringify(missing)}\n${outText}${r.stderr || ''}`);
  }
}
console.log(failed ? `\n${failed} teste(s) falharam` : '\nTodos os testes passaram');
process.exit(failed ? 1 : 0);
