'use strict';

/**
 * Gera os ícones a partir do desenho em lib/icon.js (sem dependências nativas):
 *   build/icon.png  512x512  — Linux (AppImage/pacman)
 *   build/icon.ico  16..256  — Windows (exe, instalador NSIS, atalhos)
 *   assets/icon.png 64x64    — Tray no Linux
 * Uso: node scripts/gen-icon.js
 */

const fs = require('fs');
const path = require('path');
const { renderIconPNG, renderIconICO, parseICO, ICO_SIZES } = require('../lib/icon');

const root = path.join(__dirname, '..');

function write(rel, data, note) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  console.log(`[icon] ${rel} (${note}, ${data.length} bytes)`);
}

write(path.join('build', 'icon.png'), renderIconPNG(512), '512x512');
write(path.join('assets', 'icon.png'), renderIconPNG(64), '64x64');

const ico = renderIconICO(ICO_SIZES);
// Valida o que acabou de gerar antes de entregar ao electron-builder.
const entries = parseICO(ico);
const got = entries.map((e) => e.width).join(',');
if (got !== ICO_SIZES.join(',') || entries.some((e) => e.innerWidth !== e.width || e.innerHeight !== e.height)) {
  throw new Error(`icon.ico inconsistente: ${JSON.stringify(entries)}`);
}
write(path.join('build', 'icon.ico'), ico, entries.map((e) => `${e.width}${e.format === 'png' ? 'png' : ''}`).join('/'));
