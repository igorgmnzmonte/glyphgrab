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

// Geometria normal (>= 32 px) e simplificada para ícones minúsculos (<= 24 px, ex.: bandeja
// do Windows a 100%), alinhada à grade de 16 px: traços de 2 px e só duas linhas de texto.
const DETAILED = {
  inset: 0.15, len: 0.24, t: 0.075, radius: 0.22, lineH: 0.075,
  lines: [[0.30, 0.355, 0.70], [0.30, 0.4625, 0.62], [0.30, 0.57, 0.66]],
};
const SMALL = {
  inset: 1 / 16, len: 5 / 16, t: 2 / 16, radius: 0.16, lineH: 2 / 16,
  lines: [[5 / 16, 5 / 16, 11 / 16], [5 / 16, 9 / 16, 10 / 16]],
};
const SMALL_MAX = 24;

/** Cantos em "L" que lembram uma área de seleção. */
function inCornerBrackets(x, y, g) {
  const { inset, len, t } = g;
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

function inTextLines(x, y, g) {
  const h = g.lineH;
  return g.lines.some(([x0, yc, x1]) => inRoundedRect(x, y, x0, yc, x1, yc + h, g === SMALL ? 0 : h / 2));
}

/** Retorna [r,g,b] do ponto normalizado, ou null se fora do ícone. */
function sample(x, y, g) {
  const edge = g === SMALL ? 0 : 0.02;
  if (!inRoundedRect(x, y, edge, edge, 1 - edge, 1 - edge, g.radius)) return null;
  if (inCornerBrackets(x, y, g)) return ACCENT;
  if (inTextLines(x, y, g)) return TEXT;
  return BG;
}

// ---------- rasterização ----------

/** Renderiza o ícone como buffer RGBA (não pré-multiplicado). */
function renderIconRGBA(size) {
  const geo = size <= SMALL_MAX ? SMALL : DETAILED;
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
          const c = sample((px + (sx + 0.5) / ss) / size, (py + (sy + 0.5) / ss) / size, geo);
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

// ---------- codificador ICO (Windows) ----------
//
// Formato canônico: tamanhos pequenos como DIB/BMP 32 bpp (com canal alfa) e 256 px como
// PNG comprimido. PNG dentro de ICO em tamanhos pequenos quebra algumas ferramentas
// (inclusive o compilador do NSIS); BMP em 256 px infla o arquivo à toa.

const ICO_SIZES = [16, 24, 32, 48, 64, 256];
const ICO_PNG_MIN = 256; // a partir deste tamanho a entrada vai como PNG

/** DIB 32 bpp (BGRA, de baixo para cima) + máscara AND, como o ICO espera. */
function encodeIcoBMP(rgba, size) {
  const header = Buffer.alloc(40);
  const maskStride = Math.ceil(size / 32) * 4; // linhas da máscara 1 bpp alinhadas a 4 bytes
  const pixelBytes = size * size * 4;
  const maskBytes = maskStride * size;
  header.writeUInt32LE(40, 0); // biSize
  header.writeInt32LE(size, 4); // biWidth
  header.writeInt32LE(size * 2, 8); // biHeight: XOR + AND
  header.writeUInt16LE(1, 12); // biPlanes
  header.writeUInt16LE(32, 14); // biBitCount
  header.writeUInt32LE(0, 16); // BI_RGB
  header.writeUInt32LE(pixelBytes + maskBytes, 20); // biSizeImage

  const pixels = Buffer.alloc(pixelBytes);
  for (let y = 0; y < size; y++) {
    const srcRow = (size - 1 - y) * size * 4; // BMP é de baixo para cima
    for (let x = 0; x < size; x++) {
      const s = srcRow + x * 4;
      const d = (y * size + x) * 4;
      pixels[d] = rgba[s + 2]; // B
      pixels[d + 1] = rgba[s + 1]; // G
      pixels[d + 2] = rgba[s]; // R
      pixels[d + 3] = rgba[s + 3]; // A
    }
  }
  // Máscara AND toda zero: a transparência vem do canal alfa (Windows XP+).
  return Buffer.concat([header, pixels, Buffer.alloc(maskBytes)]);
}

/**
 * Monta um .ico com várias resoluções.
 * @param {number[]} sizes tamanhos em px (1..256)
 */
function renderIconICO(sizes = ICO_SIZES) {
  const images = sizes.map((size) => {
    if (!Number.isInteger(size) || size < 1 || size > 256) throw new RangeError(`tamanho de ICO inválido: ${size}`);
    const data = size >= ICO_PNG_MIN ? renderIconPNG(size) : encodeIcoBMP(renderIconRGBA(size), size);
    return { size, data };
  });

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reservado
  header.writeUInt16LE(1, 2); // tipo 1 = ícone
  header.writeUInt16LE(images.length, 4);

  let offset = 6 + 16 * images.length;
  const entries = images.map(({ size, data }) => {
    const e = Buffer.alloc(16);
    e[0] = size === 256 ? 0 : size; // 0 significa 256
    e[1] = size === 256 ? 0 : size;
    e[2] = 0; // paleta
    e[3] = 0; // reservado
    e.writeUInt16LE(1, 4); // planos
    e.writeUInt16LE(32, 6); // bits por pixel
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    return e;
  });

  return Buffer.concat([header, ...entries, ...images.map((i) => i.data)]);
}

/** Lê o diretório de um .ico (usado nos testes e para validar o arquivo gerado). */
function parseICO(buf) {
  if (buf.length < 6 || buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) {
    throw new Error('não é um arquivo ICO');
  }
  const count = buf.readUInt16LE(4);
  const entries = [];
  for (let i = 0; i < count; i++) {
    const o = 6 + i * 16;
    const width = buf[o] || 256;
    const height = buf[o + 1] || 256;
    const bytes = buf.readUInt32LE(o + 8);
    const offset = buf.readUInt32LE(o + 12);
    if (offset + bytes > buf.length) throw new Error(`entrada ${i} ultrapassa o fim do arquivo`);
    const data = buf.subarray(offset, offset + bytes);
    const isPng = data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const entry = { width, height, bpp: buf.readUInt16LE(o + 6), bytes, offset, format: isPng ? 'png' : 'bmp' };
    if (isPng) {
      entry.innerWidth = data.readUInt32BE(16); // IHDR
      entry.innerHeight = data.readUInt32BE(20);
    } else {
      entry.innerWidth = data.readInt32LE(4);
      entry.innerHeight = data.readInt32LE(8) / 2; // biHeight inclui a máscara
      entry.innerBpp = data.readUInt16LE(14);
    }
    entries.push(entry);
  }
  return entries;
}

module.exports = { renderIconPNG, renderIconRGBA, encodePNG, renderIconICO, parseICO, ICO_SIZES };
