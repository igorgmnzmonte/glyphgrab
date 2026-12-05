'use strict';

/** Testes do ícone: PNG e ICO multi-resolução gerados sem dependências nativas. */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { renderIconPNG, renderIconICO, parseICO, ICO_SIZES } = require('../lib/icon');
const { suite } = require('./_harness');

const s = suite('ícones (PNG + ICO)');

s.test('ICO contém 16, 32, 48 e 256 (+24 e 64)', () => {
  const sizes = parseICO(renderIconICO()).map((e) => e.width);
  for (const n of [16, 32, 48, 256]) assert.ok(sizes.includes(n), `falta ${n}x${n}`);
  assert.deepStrictEqual(sizes, ICO_SIZES);
});

s.test('ICO: pequenos em BMP 32 bpp, 256 em PNG, dimensões internas corretas', () => {
  for (const e of parseICO(renderIconICO())) {
    assert.strictEqual(e.bpp, 32);
    assert.strictEqual(e.format, e.width >= 256 ? 'png' : 'bmp');
    assert.deepStrictEqual([e.innerWidth, e.innerHeight], [e.width, e.height]);
    if (e.format === 'bmp') assert.strictEqual(e.innerBpp, 32);
  }
});

s.test('ICO: offsets contíguos e tamanho total consistente', () => {
  const buf = renderIconICO();
  const entries = parseICO(buf);
  let expected = 6 + 16 * entries.length;
  for (const e of entries) {
    assert.strictEqual(e.offset, expected);
    expected += e.bytes;
  }
  assert.strictEqual(expected, buf.length);
});

s.test('ICO: BMP 16x16 tem pixels opacos e máscara AND presente', () => {
  const buf = renderIconICO([16]);
  const [e] = parseICO(buf);
  const data = buf.subarray(e.offset, e.offset + e.bytes);
  const maskBytes = Math.ceil(16 / 32) * 4 * 16;
  assert.strictEqual(data.length, 40 + 16 * 16 * 4 + maskBytes);
  let opaque = 0;
  for (let i = 40 + 3; i < 40 + 16 * 16 * 4; i += 4) if (data[i] === 255) opaque++;
  assert.ok(opaque > 150, `poucos pixels opacos: ${opaque}`);
});

s.test('ICO: rejeita tamanhos inválidos e arquivos que não são ICO', () => {
  assert.throws(() => renderIconICO([0]), RangeError);
  assert.throws(() => renderIconICO([300]), RangeError);
  assert.throws(() => parseICO(Buffer.from('nada')), /não é um arquivo ICO/);
});

s.test('PNG: assinatura, IHDR e IDAT descompactável', () => {
  const png = renderIconPNG(32);
  assert.ok(png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])));
  assert.deepStrictEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [32, 32]);
  const idatLen = png.readUInt32BE(33);
  const raw = zlib.inflateSync(png.subarray(41, 41 + idatLen));
  assert.strictEqual(raw.length, (32 * 4 + 1) * 32);
});

s.test('gen-icon gerou build/icon.ico válido e igual ao do código atual', () => {
  const file = path.join(__dirname, '..', 'build', 'icon.ico');
  assert.ok(fs.existsSync(file), 'rode: node scripts/gen-icon.js');
  const disk = fs.readFileSync(file);
  assert.deepStrictEqual(parseICO(disk).map((e) => e.width), ICO_SIZES);
  assert.ok(disk.equals(renderIconICO()), 'build/icon.ico desatualizado: rode node scripts/gen-icon.js');
});

s.run();
