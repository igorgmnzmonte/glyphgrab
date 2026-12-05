'use strict';

/**
 * Teste do overlay SEM tocar na tela real: carrega overlay.html + preload.js
 * numa janela offscreen invisível, entrega uma "captura" falsa (PNG fixture),
 * injeta eventos de mouse/teclado e verifica o resultado.
 *
 * Uso:
 *   electron test/overlay-harness.js --fixture=img.png --scenario=drag|tiny|esc|rightclick \
 *     [--rect=x0,y0,x1,y1] [--scale=1] [--out=crop.png]
 *
 * Saída: "RESULT submit <bytes>" (+ texto OCR) ou "RESULT cancel". Exit 0 = ok.
 */

const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const arg = (name, def) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : def;
};

const fixture = arg('fixture');
const scenario = arg('scenario', 'drag');
const scale = Number(arg('scale', '1'));
const out = arg('out', null);
const [x0, y0, x1, y1] = arg('rect', '95,95,730,215').split(',').map(Number);

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const finish = (code, msg) => {
  console.log(msg);
  app.exit(code);
};

app.whenReady().then(() => {
  const png = fs.readFileSync(fixture);
  const width = Math.round(1280 / scale);
  const height = Math.round(720 / scale);
  const win = new BrowserWindow({
    width,
    height,
    show: false,
    enableLargerThanScreen: true,
    webPreferences: {
      preload: path.join(root, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      offscreen: true,
    },
  });

  const timer = setTimeout(() => finish(1, 'RESULT timeout'), 30000);

  // Textos em português, como o main enviaria num sistema pt-BR: a dica deve ser trocada.
  const strings = { select: 'Arraste para selecionar o texto', cancel: 'ou botão direito para cancelar' };
  ipcMain.handle('overlay:get-capture', () => ({ png, scaleFactor: scale, width, height, strings }));
  ipcMain.on('overlay:hide', () => console.log('event hide'));
  ipcMain.on('overlay:cancel', () => {
    clearTimeout(timer);
    finish(scenario === 'drag' ? 1 : 0, 'RESULT cancel');
  });

  ipcMain.on('overlay:submit', async (_e, data) => {
    clearTimeout(timer);
    // main.js valida "data instanceof Uint8Array": confirma o tipo que chega via IPC.
    console.log(`ipc-uint8 ${data instanceof Uint8Array}`);
    const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    if (out) fs.writeFileSync(out, buf);
    console.log(`RESULT submit ${buf.length} bytes`);
    const { createWorker } = require('tesseract.js');
    const worker = await createWorker(['eng', 'por'], 1, { langPath: path.join(root, 'tessdata'), gzip: true, cachePath: path.join(app.getPath('temp'), 'glyphgrab-test-cache') });
    await worker.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
    const { data: r } = await worker.recognize(buf);
    await worker.terminate();
    finish(scenario === 'drag' ? 0 : 1, `--- OCR ---\n${r.text.trim()}`);
  });

  ipcMain.on('overlay:ready', async () => {
    const wc = win.webContents;
    const metrics = await wc.executeJavaScript('({w: innerWidth, h: innerHeight})');
    console.log(`event ready (viewport ${metrics.w}x${metrics.h})`);
    const hint = await wc.executeJavaScript('document.getElementById("hint").textContent');
    console.log(`hint: ${hint}`);
    // Fixture em px da imagem; eventos em px CSS da janela real. Usar o viewport medido (e não
    // 1280/scale) mantém o teste correto quando o SO encolhe a janela para caber na tela
    // (ex.: runner Windows do CI com tela de 1024x768).
    const imgW = png.readUInt32BE(16);
    const imgH = png.readUInt32BE(20);
    const sx = (v) => Math.round((v * metrics.w) / imgW);
    const sy = (v) => Math.round((v * metrics.h) / imgH);
    await wait(50);
    if (scenario === 'esc') {
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
      return;
    }
    if (scenario === 'rightclick') {
      wc.sendInputEvent({ type: 'mouseDown', x: 200, y: 200, button: 'right', clickCount: 1 });
      wc.sendInputEvent({ type: 'mouseUp', x: 200, y: 200, button: 'right', clickCount: 1 });
      return;
    }
    const end = scenario === 'tiny' ? [x0 + 5, y0 + 4] : [x1, y1];
    wc.sendInputEvent({ type: 'mouseDown', x: sx(x0), y: sy(y0), button: 'left', clickCount: 1 });
    for (let i = 1; i <= 10; i++) {
      await wait(10);
      const mx = sx(x0 + ((end[0] - x0) * i) / 10);
      const my = sy(y0 + ((end[1] - y0) * i) / 10);
      wc.sendInputEvent({ type: 'mouseMove', x: mx, y: my, button: 'left', modifiers: ['leftButtonDown'] });
    }
    await wait(30);
    const badge = await wc.executeJavaScript('document.getElementById("badge").textContent');
    console.log(`badge: ${badge}`);
    wc.sendInputEvent({ type: 'mouseUp', x: sx(end[0]), y: sy(end[1]), button: 'left', clickCount: 1 });
  });

  win.loadFile(path.join(root, 'overlay.html'));
});
