// Проверка распознавания листов: node tools/sheets.mjs <папка вывода> <снимки…>
import sharp from 'sharp'; import { analyze, flatten } from '../src/core/sheet.js'; import { SIZES } from '../src/core/paper.js';
globalThis.ImageData ??= class { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } };
const [, , out, ...files] = process.argv; let n = 0;
for (const f of files) {
  const { data, info } = await sharp(f).rotate().resize(1400, 1400, { fit: 'inside' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true }), w = info.width, h = info.height, t = Date.now(), r = analyze({ data, width: w, height: h }, SIZES), ms = Date.now() - t, M = r.mesh, P = (i, j) => [M.pts[(j * M.n + i) * 2] * w, M.pts[(j * M.n + i) * 2 + 1] * h]; let g = '';
  for (let j = 0; j < M.m; j++) g += `<polyline points="${Array.from({ length: M.n }, (_, i) => P(i, j)).join(' ')}"/>`; for (let i = 0; i < M.n; i++) g += `<polyline points="${Array.from({ length: M.m }, (_, j) => P(i, j)).join(' ')}"/>`;
  console.log(f.split(/[\/]/).pop(), ms + ' мс', r.kind, r.size, 'сторона', r.side, 'узлов', r.nodes, 'клеток', r.cells?.map(v => v.toFixed(1)).join('×'), 'видно', Object.values(r.area).map(v => Math.round(v)).join(' '));
  await sharp(data, { raw: { width: w, height: h, channels: 4 } }).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><g fill="none" stroke="#f00" stroke-width="1" opacity=".75">${g}</g><polygon points="${r.q.map(p => [p[0] * w, p[1] * h]).join(' ')}" fill="none" stroke="#0a0" stroke-width="4"/></svg>`) }]).png().toFile(`${out}/s${n}.png`);
  const [W, H] = SIZES[r.size], F = flatten({ data, width: w, height: h }, r, W, H, W * 5, H * 5); await sharp(F.data, { raw: { width: W * 5, height: H * 5, channels: 4 } }).png().toFile(`${out}/f${n++}.png`);
}
