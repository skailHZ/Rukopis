// Рельеф бумаги: ручка вминает строки, соседние листы и оборот оставляют свой след.
import { clamp, noise1 } from './util.js';
import { box } from './sheet.js';

export const DENTS = { press: 'Ручка вминает бумагу', under: 'Вмятины с прошлых листов', back: 'Выпуклый текст с оборота' };
export const LIGHTS = { l: 'Слева', t: 'Сверху', r: 'Справа', b: 'Снизу' };
const DIR = { l: [-.88, -.47], t: [-.35, -.94], r: [.88, -.47], b: [.35, .94] };

/**
 * Наклон бумаги в каждой точке. parts: [{im, amp, blur, seed, flip}] — чернила на белом, amp > 0 вминает, amp < 0 выдавливает наружу;
 * blur в мм, flip — зеркально (оборот), k — точек на миллиметр. Все im одного размера.
 */
export function slopes(parts, k) {
  const { width: w, height: h } = parts[0].im, Z = new Float32Array(w * h);
  for (const { im, amp, blur, seed, flip } of parts) {
    const d = im.data, m = new Float32Array(w * h), nx = noise1(seed), ny = noise1(seed + 7), r = Math.max(1, Math.round(blur * k)), R = Math.round(1.1 * k);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = (y * w + (flip ? w - 1 - x : x)) * 4, v = 1 - (d[p] * .3 + d[p + 1] * .59 + d[p + 2] * .11) / 255; if (v > .02) m[y * w + x] = Math.min(1, v * 1.5) * clamp(.85 + nx(x / k * .09 + y / k * .05) * .5 + ny(y / k * .13 - x / k * .03) * .5, .15, 1.4); } // нажим неровный
    const a = box(box(m, w, h, r, r), w, h, r, r), b = box(box(m, w, h, R, R), w, h, R, R); for (let i = 0; i < w * h; i++) Z[i] -= amp * (a[i] + b[i] * 1.6); // узкая бороздка и широкая волна вокруг строки
  }
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; gx[i] = (Z[i + 1] - Z[i - 1]) * k / 2; gy[i] = (Z[i + w] - Z[i - w]) * k / 2; }
  return { w, h, gx, gy };
}

/** Освещает бумагу сбоку и чуть сдвигает её рисунок по вмятинам. gx, gy — размером со снимок, k — точек снимка на миллиметр. */
export function emboss(im, gx, gy, light, k) {
  const { width: w, height: h, data: d } = im, s = new Uint8ClampedArray(d), [lx, ly] = DIR[light] || DIR.l, mv = .07 * k;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, a = gx[i], b = gy[i]; if (Math.abs(a) + Math.abs(b) < .004) continue;
    const X = clamp(x + clamp(a, -2, 2) * mv, 0, w - 1.01), Y = clamp(y + clamp(b, -2, 2) * mv, 0, h - 1.01), X0 = X | 0, Y0 = Y | 0, u = X - X0, v = Y - Y0, p = (Y0 * w + X0) * 4, q = p + w * 4, t = -(a * lx + b * ly), f = 1 + (t > 0 ? .24 : -.3) * Math.tanh(Math.abs(t) * .75); // склон к свету светлее
    for (let c = 0; c < 3; c++) d[i * 4 + c] = ((s[p + c] * (1 - u) + s[p + 4 + c] * u) * (1 - v) + (s[q + c] * (1 - u) + s[q + 4 + c] * u) * v) * f;
  }
  return im;
}

/** Наклоны в другом размере (лист без изгибов). */
export function spread(R, W, H) {
  const o = { gx: new Float32Array(W * H), gy: new Float32Array(W * H) }; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const u = (x + .5) / W * R.w - .5, v = (y + .5) / H * R.h - .5; if (u < 0 || v < 0 || u >= R.w - 1 || v >= R.h - 1) continue; const i = u | 0, j = v | 0, a = u - i, b = v - j, t = j * R.w + i, n = y * W + x; for (const g of ['gx', 'gy']) o[g][n] = (R[g][t] * (1 - a) + R[g][t + 1] * a) * (1 - b) + (R[g][t + R.w] * (1 - a) + R[g][t + R.w + 1] * a) * b; }
  return o;
}
