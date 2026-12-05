'use strict';

/**
 * Gera build/icon.png (512x512) e assets/icon.png (64x64) a partir do
 * ícone desenhado em lib/icon.js. Usado pelo electron-builder e pelo Tray.
 * Uso: node scripts/gen-icon.js
 */

const fs = require('fs');
const path = require('path');
const { renderIconPNG } = require('../lib/icon');

const root = path.join(__dirname, '..');
const targets = [
  { file: path.join(root, 'build', 'icon.png'), size: 512 },
  { file: path.join(root, 'assets', 'icon.png'), size: 64 },
];

for (const { file, size } of targets) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, renderIconPNG(size));
  console.log(`[icon] ${path.relative(root, file)} (${size}x${size})`);
}
