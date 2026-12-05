'use strict';

/**
 * Overlay de recorte do GlyphGrab (renderer em sandbox, sem Node).
 * Comunicação com o main apenas via window.glyphgrab (preload.js).
 */
(() => {
  const api = window.glyphgrab;
  const MIN_SIZE = 10; // seleções menores que 10x10 (px lógicos) só cancelam
  const CONTRAST = 1.4; // leve aumento de contraste
  const MAX_OCR_PIXELS = 24e6; // limite de pixels após ampliação (memória/tempo)

  const shot = document.getElementById('shot');
  const dim = document.getElementById('dim');
  const selection = document.getElementById('selection');
  const badge = document.getElementById('badge');

  let ready = false;
  let finished = false;
  let drag = null; // { pointerId, x0, y0, x1, y1 }

  // ------------------------------------------------------------------ util

  const clamp = (v, min, max) => Math.min(Math.max(v, min), max);

  /** Proporção pixels-da-imagem / pixels-CSS (cobre DPI 125%, 150%, 200%...). */
  function imageScale() {
    return {
      x: shot.naturalWidth / window.innerWidth,
      y: shot.naturalHeight / window.innerHeight,
    };
  }

  function currentRect() {
    const x = Math.min(drag.x0, drag.x1);
    const y = Math.min(drag.y0, drag.y1);
    return { x, y, w: Math.abs(drag.x1 - drag.x0), h: Math.abs(drag.y1 - drag.y0) };
  }

  function cancel() {
    if (finished) return;
    finished = true;
    document.body.classList.add('done');
    api.cancel();
  }

  // ------------------------------------------------------------ desenho

  function render(cursorX, cursorY) {
    const r = currentRect();
    selection.hidden = false;
    dim.hidden = true; // a sombra da seleção passa a escurecer o resto
    selection.style.left = `${r.x}px`;
    selection.style.top = `${r.y}px`;
    selection.style.width = `${r.w}px`;
    selection.style.height = `${r.h}px`;

    const s = imageScale();
    badge.textContent = `${Math.round(r.w * s.x)} x ${Math.round(r.h * s.y)} px`;
    badge.hidden = false;

    // Badge ao lado do cursor, sem sair da tela.
    const bw = badge.offsetWidth;
    const bh = badge.offsetHeight;
    let bx = cursorX + 14;
    let by = cursorY + 14;
    if (bx + bw > window.innerWidth - 4) bx = cursorX - bw - 14;
    if (by + bh > window.innerHeight - 4) by = cursorY - bh - 14;
    badge.style.left = `${clamp(bx, 4, window.innerWidth - bw - 4)}px`;
    badge.style.top = `${clamp(by, 4, window.innerHeight - bh - 4)}px`;
  }

  // ---------------------------------------------- recorte + pré-processamento

  /**
   * Recorta a região em resolução nativa num canvas offscreen e aplica:
   * - ampliação 2x em telas de baixa densidade (o Tesseract prefere letras maiores);
   * - escala de cinza;
   * - inversão automática se o fundo for escuro (terminais/temas dark);
   * - leve aumento de contraste.
   */
  async function cropAndPreprocess(rect) {
    const s = imageScale();
    const sx = clamp(Math.round(rect.x * s.x), 0, shot.naturalWidth - 1);
    const sy = clamp(Math.round(rect.y * s.y), 0, shot.naturalHeight - 1);
    const sw = clamp(Math.round(rect.w * s.x), 1, shot.naturalWidth - sx);
    const sh = clamp(Math.round(rect.h * s.y), 1, shot.naturalHeight - sy);

    let up = s.x < 1.5 ? 2 : 1;
    if (sw * sh * up * up > MAX_OCR_PIXELS) up = 1;
    const w = sw * up;
    const h = sh * up;

    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(shot, sx, sy, sw, sh, 0, 0, w, h);

    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) {
      const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      d[i] = g;
      sum += g;
    }
    const invert = sum / (w * h) < 128;
    for (let i = 0; i < d.length; i += 4) {
      let v = invert ? 255 - d[i] : d[i];
      v = (v - 128) * CONTRAST + 128; // Uint8ClampedArray limita a 0..255
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
      d[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);

    const blob = await canvas.convertToBlob({ type: 'image/png' });
    return new Uint8Array(await blob.arrayBuffer());
  }

  async function finish() {
    const rect = currentRect();
    drag = null;
    if (rect.w < MIN_SIZE || rect.h < MIN_SIZE) {
      cancel(); // clique acidental
      return;
    }
    finished = true;
    document.body.classList.add('done');
    api.hide(); // some da tela na hora; o recorte continua aqui em segundo plano
    try {
      const png = await cropAndPreprocess(rect);
      api.submit(png);
    } catch (err) {
      console.error('falha no recorte:', err);
      api.cancel();
    }
  }

  // ---------------------------------------------------------------- eventos

  window.addEventListener('pointerdown', (e) => {
    if (finished) return;
    if (e.button === 2) {
      e.preventDefault();
      cancel();
      return;
    }
    if (e.button !== 0 || !ready || drag) return;
    e.preventDefault();
    document.documentElement.setPointerCapture(e.pointerId);
    drag = { pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY };
    document.body.classList.add('selecting');
    render(e.clientX, e.clientY);
  });

  window.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    drag.x1 = clamp(e.clientX, 0, window.innerWidth);
    drag.y1 = clamp(e.clientY, 0, window.innerHeight);
    render(e.clientX, e.clientY);
  });

  window.addEventListener('pointerup', (e) => {
    if (!drag || e.pointerId !== drag.pointerId || e.button !== 0) return;
    drag.x1 = clamp(e.clientX, 0, window.innerWidth);
    drag.y1 = clamp(e.clientY, 0, window.innerHeight);
    finish();
  });

  window.addEventListener('pointercancel', () => cancel());

  window.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    cancel();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    }
  });

  window.addEventListener('dragstart', (e) => e.preventDefault());

  // ------------------------------------------------------------------ init

  /** Dica no idioma do sistema (o main envia os textos; o HTML traz o inglês como padrão). */
  function applyStrings(strings) {
    if (!strings || typeof strings.select !== 'string' || typeof strings.cancel !== 'string') return;
    const hint = document.getElementById('hint');
    const kbd = document.createElement('kbd');
    kbd.textContent = 'Esc';
    hint.replaceChildren(`${strings.select} \u00b7 `, kbd, ` ${strings.cancel}`);
  }

  async function init() {
    try {
      const capture = await api.getCapture();
      applyStrings(capture.strings);
      const url = URL.createObjectURL(new Blob([capture.png], { type: 'image/png' }));
      shot.src = url;
      await shot.decode();
      ready = true;
      // Espera um frame pintado antes de pedir para exibir a janela (evita flash).
      requestAnimationFrame(() => requestAnimationFrame(() => api.ready()));
    } catch (err) {
      console.error('falha ao carregar a captura:', err);
      cancel();
    }
  }

  init();
})();
