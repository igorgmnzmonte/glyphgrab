'use strict';

/**
 * Gerador de ícone 100% em código (sem assets externos).
 *
 * Por que não um SVG em DataURL? `nativeImage.createFromDataURL` só decodifica
 * PNG/JPEG no Linux e no Windows: um SVG retornaria uma imagem vazia e o Tray
 * ficaria invisível. Então o ícone é desenhado aqui (vetorial, com antialiasing
 * por supersampling) e codificado como PNG usando apenas `zlib` do Node.
 *
 * Desenho: quadrado arredondado escuro, cantos de seleção ciano (#00E5FF)
 * e três "linhas de texto" brancas.
 */

const zlib = require('zlib');

const BG = [11, 18, 32];        // #0B1220
const ACCENT = [0, 229, 255];   // #00E5FF
const TEXT = [235, 242, 250];   // quase branco

// ---------- formas (coordenadas normalizadas 0..1) ----------

function inRoundedRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

function inRect(x, y, x0, y0, x1, y1) {
  return x >= x0 && x <= x1 && y >= y0 && y <= y1;
}

/** Cantos em "L" que lembram uma área de seleção. */
function inCornerBrackets(x, y) {
  const inset = 0.15;
  const len = 0.24;
  const t = 0.075;
  const a = inset;
  const b = 1 - inset;
  const corners = [
    // [x0, y0, x1, y1] horizontais e verticais de cada canto
    [a, a, a + len, a + t], [a, a, a + t, a + len],             // sup. esq.
    [b - len, a, b, a + t], [b - t, a, b, a + len],             // sup. dir.
    [a, b - t, a + len, b], [a, b - len, a + t, b],             // inf. esq.
    [b - len, b - t, b, b], [b - t, b - len, b, b],             // inf. dir.
  ];
  return corners.some(([x0, y0, x1, y1]) => inRect(x, y, x0, y0, x1, y1));
}

function inTextLines(x, y) {
  const h = 0.075;
  const lines = [
    [0.30, 0.355, 0.70],
    [0.30, 0.4625, 0.62],
    [0.30, 0.57, 0.66],
  ];
  return lines.some(([x0, yc, x1]) => inRoundedRect(x, y, x0, yc, x1, yc + h, h / 2));
}

/** Retorna [r,g,b,a] (0..255, a em 0..1) do ponto normalizado. */
function sample(x, y) {
  if (!inRoundedRect(x, y, 0.02, 0.02, 0.98, 0.98, 0.22)) return null;
  if (inCornerBrackets(x, y)) return ACCENT;
  if (inTextLines(x, y)) return TEXT;
  return BG;
}

// ---------- rasterização ----------

/** Renderiza o ícone como buffer RGBA (não pré-multiplicado). */
function renderIconRGBA(size) {
  const ss = 4; // 4x4 subamostras por pixel => antialiasing
  const out = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let hits = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const c = sample((px + (sx + 0.5) / ss) / size, (py + (sy + 0.5) / ss) / size);
          if (c) {
            r += c[0];
            g += c[1];
            b += c[2];
            hits++;
          }
        }
      }
      const i = (py * size + px) * 4;
      if (hits > 0) {
        out[i] = Math.round(r / hits);
        out[i + 1] = Math.round(g / hits);
        out[i + 2] = Math.round(b / hits);
        out[i + 3] = Math.round((hits / (ss * ss)) * 255);
      }
    }
  }
  return out;
}

// ---------- codificador PNG mínimo ----------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData), 0);
  return Buffer.concat([len, typeAndData, crc]);
}

function encodePNG(rgba, width, height) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filtro "None"
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** PNG quadrado do ícone, no tamanho pedido (px). */
function renderIconPNG(size) {
  const s = Math.max(16, Math.min(1024, Math.round(size)));
  return encodePNG(renderIconRGBA(s), s, s);
}

module.exports = { renderIconPNG, renderIconRGBA, encodePNG };
