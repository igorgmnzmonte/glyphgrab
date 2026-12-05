'use strict';

/**
 * Baixa os modelos do Tesseract (eng + por, LSTM "best_int", gzip) para ./tessdata.
 * Esses arquivos são embutidos no instalador (extraResources) para o OCR
 * funcionar offline logo após a instalação.
 *
 * Uso: node scripts/fetch-tessdata.js [--force]
 *
 * Segurança: só baixa de um host fixo (cdn.jsdelivr.net) via HTTPS, segue no
 * máximo 5 redirecionamentos HTTPS, limita o tamanho e valida o cabeçalho gzip
 * antes de gravar (grava num .part e renomeia só no final).
 */

const fs = require('fs');
const https = require('https');
const path = require('path');

const LANGS = ['eng', 'por'];
const BASE = 'https://cdn.jsdelivr.net/npm/@tesseract.js-data';
const VERSION = '4.0.0_best_int';
const MAX_BYTES = 40 * 1024 * 1024;
const OUT_DIR = path.join(__dirname, '..', 'tessdata');
const force = process.argv.includes('--force');

function download(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (!url.startsWith('https://')) return reject(new Error(`URL não-HTTPS recusada: ${url}`));
    const req = https.get(url, { timeout: 30000, headers: { 'User-Agent': 'glyphgrab-fetch-tessdata' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (redirects >= 5) return reject(new Error('Redirecionamentos demais'));
        return resolve(download(new URL(res.headers.location, url).toString(), redirects + 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode} em ${url}`));
      }
      const chunks = [];
      let total = 0;
      res.on('data', (c) => {
        total += c.length;
        if (total > MAX_BYTES) {
          req.destroy(new Error('Arquivo maior que o limite permitido'));
          return;
        }
        chunks.push(c);
      });
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error(`Timeout baixando ${url}`)));
    req.on('error', reject);
  });
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const lang of LANGS) {
    const file = path.join(OUT_DIR, `${lang}.traineddata.gz`);
    if (!force && fs.existsSync(file) && fs.statSync(file).size > 0) {
      console.log(`[tessdata] ${lang}: já existe, pulando (use --force para baixar de novo)`);
      continue;
    }
    const url = `${BASE}/${lang}/${VERSION}/${lang}.traineddata.gz`;
    console.log(`[tessdata] baixando ${url}`);
    const data = await download(url);
    if (data.length < 1024 || data[0] !== 0x1f || data[1] !== 0x8b) {
      throw new Error(`${lang}: conteúdo inesperado (não é gzip)`);
    }
    const tmp = `${file}.part`;
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, file);
    console.log(`[tessdata] ${lang}: ${(data.length / 1024 / 1024).toFixed(1)} MB`);
  }
}

main().catch((err) => {
  console.error(`[tessdata] erro: ${err.message}`);
  process.exit(1);
});
