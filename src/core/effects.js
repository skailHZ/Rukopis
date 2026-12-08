// Случайные мелочи живой страницы: ручка и камера телефона. Одна и та же страница всегда выглядит одинаково.
import { rng, clamp, noise1 } from './util.js';
import { box } from './sheet.js';
import { homography } from './paper.js';

export const FX = { fade: 'Ручка местами тускнеет', blot: 'Капельки пасты', smear: 'Лёгкое смазывание', blur: 'Кадр чуть размыт', frame: 'Разный наклон и кадр', light: 'Разный свет и оттенок', shadow: 'Тень от руки или телефона', noise: 'Шум камеры' };
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }, dice = (fx, seed, k, n) => { const r = rng(seed * 31 + n * 7907); return fx?.on?.[k] && r() < .15 + (fx.often ?? .5) * .85 ? r : null; };

/** Чернила (белый фон). k — точек на миллиметр. */
export function penFx(im, fx, seed, k) {
  const { width: w, height: h, data: d } = im; let r = dice(fx, seed, 'fade', 1);
  if (r) for (let n = 1 + Math.floor(r() * 3); n; n--) { // паста заканчивается на несколько слов и снова идёт
    const X = r() * w * .8, Y = r() * h * .9, W = r.r(25, 80) * k, H = r.r(5, 13) * k, a = r.r(.28, .58), s = 4 * k, n1 = noise1(Math.floor(r() * 1e9)), x1 = Math.min(w, X + W), y1 = Math.min(h, Y + H);
    for (let y = Y | 0; y < y1; y++) for (let x = X | 0; x < x1; x++) { const p = (y * w + x) * 4; if (d[p] > 252 && d[p + 2] > 252) continue; const f = a * smooth(Math.min(x - X, x1 - x) / s) * smooth(Math.min(y - Y, y1 - y) / k) * clamp(.75 + n1(x / k * 1.3 + y / k * .7) * .5, 0, 1.2); for (let c = 0; c < 3; c++) d[p + c] += (255 - d[p + c]) * f; }
  }
  if ((r = dice(fx, seed, 'smear', 2))) for (let n = 1 + Math.floor(r() * 2), go = 0; n && go < 40; go++) { // задели рукой непросохшую строку
    const X = r() * w | 0, Y = r() * h | 0, R = r.r(5, 12) * k, dx = Math.round(r.r(.8, 2) * k), a = r.r(.1, .2), x0 = Math.max(dx, X - R) | 0, x1 = Math.min(w, X + R), y0 = Math.max(0, Y - R / 2) | 0, y1 = Math.min(h, Y + R / 2); let ink = 0; const t = [];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const f = a * smooth(1.4 - 1.4 * Math.hypot((x - X) / R, (y - Y) * 2 / R)); for (let c = 0; c < 3; c++) { let m = 0; for (let j = 1; j < 5; j++) m += 255 - d[(y * w + x - Math.round(dx * j / 4)) * 4 + c]; ink += m; t.push(m / 4 * f); } }
    if (ink < (x1 - x0) * (y1 - y0) * 60) continue; n--; let i = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (let c = 0; c < 3; c++) d[(y * w + x) * 4 + c] -= t[i++];
  }
  if ((r = dice(fx, seed, 'blot', 3))) for (let n = 2 + Math.floor(r() * 5), go = 0; n && go < 60000; go++) { const x = r() * w | 0, y = r() * h | 0, p = (y * w + x) * 4; if (d[p] > 110) continue; n--; const C = [d[p], d[p + 1], d[p + 2]], R = r.r(.28, .5) * k; for (let b = Math.max(0, y - R - 1 | 0); b < Math.min(h, y + R + 2); b++) for (let a = Math.max(0, x - R - 1 | 0); a < Math.min(w, x + R + 2); a++) { const f = clamp(R - Math.hypot(a - x, (b - y) * 1.15) + .5, 0, 1), q = (b * w + a) * 4; for (let c = 0; c < 3; c++) d[q + c] = d[q + c] * (1 - f) + Math.min(d[q + c], C[c] * .9) * f; } }
  return im;
}

/** Готовый снимок. frame=false — кадр уже обрезан по листу, двигать его нельзя. */
export function camFx(im, fx, seed, frame = true) {
  const { width: w, height: h } = im; let d = im.data, r = frame && fx?.on?.frame && rng(seed * 31 + 4);
  if (r) { // чуть другой поворот, приближение и перспектива; пустых краёв не появляется
    const a = r.r(-.011, .011), z = 1 - r.r(.026, .05), c = Math.cos(a) * z, s = Math.sin(a) * z, ox = r.r(-.5, .5) * (1 - z) * .5, oy = r.r(-.5, .5) * (1 - z) * .5, e = .003, q = [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]].map(([x, y]) => [clamp(.5 + ox + x * c - y * s * h / w + r.r(-e, e), 0, 1), clamp(.5 + oy + x * s * w / h + y * c + r.r(-e, e), 0, 1)]), M = homography(q), o = new Uint8ClampedArray(d.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const X = (x + .5) / w, Y = (y + .5) / h, k = M[6] * X + M[7] * Y + 1, u = clamp((M[0] * X + M[1] * Y + M[2]) / k * w - .5, 0, w - 1.01), v = clamp((M[3] * X + M[4] * Y + M[5]) / k * h - .5, 0, h - 1.01), i = u | 0, j = v | 0, A = u - i, B = v - j, t = (j * w + i) * 4, n = t + w * 4, p = (y * w + x) * 4; for (let m = 0; m < 3; m++) o[p + m] = (d[t + m] * (1 - A) + d[t + 4 + m] * A) * (1 - B) + (d[n + m] * (1 - A) + d[n + 4 + m] * A) * B; o[p + 3] = 255; } d.set(o);
  }
  if ((r = dice(fx, seed, 'blur', 5))) { // весь кадр не в фокусе, один край или рука дрогнула
    const R = w / 1900, weak = Math.min(1, R * R * 1.4), kind = r(), rad = Math.max(1, Math.round(R * r.r(.9, 1.9))), a = r() * 6.28, cx = Math.cos(a), cy = Math.sin(a), all = kind < .4 ? r.r(.45, .8) : 0, mv = kind > .75, n = w * h;
    for (let c = 0; c < 3; c++) { let s = new Float32Array(n); for (let i = 0; i < n; i++) s[i] = d[i * 4 + c]; let b; if (mv) { b = new Float32Array(n); const L = 5, st = R * r.r(1, 1.01); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = 0; for (let j = -2; j <= 2; j++) m += s[clamp(Math.round(y + cy * j * st), 0, h - 1) * w + clamp(Math.round(x + cx * j * st), 0, w - 1)]; b[y * w + x] = m / L; } } else b = box(box(s, w, h, rad, rad), w, h, rad, rad); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, f = mv ? .85 : all || smooth(((x / w - .5) * cx + (y / h - .5) * cy) * 1.9 + .1); d[i * 4 + c] = s[i] + (b[i] - s[i]) * f * weak; } }
  }
  const L = fx?.on?.light && rng(seed * 31 + 6), T = dice(fx, seed, 'shadow', 7), N = dice(fx, seed, 'noise', 8); if (!L && !T && !N) return im;
  const ex = L ? L.r(.9, 1.12) : 1, wb = L ? L.r(-.035, .035) : 0, la = L ? L() * 6.28 : 0, lk = L ? L.r(0, .12) : 0, ta = T ? T.r(.5, 2.6) : 0, tx = Math.cos(ta), ty = Math.sin(ta), to = T ? T.r(.16, .36) : 0, tw = T ? T.r(.1, .28) : 1, tk = T ? T.r(.12, .28) : 0, wav = T && noise1(Math.floor(T() * 1e9)), nk = N ? N.r(5, 12) : 0; let g = seed | 1; const rnd = () => ((g = Math.imul(g, 1103515245) + 12345 | 0) >>> 16 & 255) / 255 - .5;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = x / w - .5, Y = y / h - .5, p = (y * w + x) * 4; let k = ex * (1 + lk * (X * Math.cos(la) + Y * Math.sin(la)) * 2); if (T) k *= 1 - tk * smooth((X * tx + Y * ty - to + wav(X * ty * 4 - Y * tx * 4) * .05) / tw + .5); const m = N ? rnd() * nk * 2 : 0;
    d[p] = d[p] * k * (1 + wb) + m; d[p + 1] = d[p + 1] * k + m * .9; d[p + 2] = d[p + 2] * k * (1 - wb) + m * 1.1;
  }
  return im;
}

/** Скан-приложение: вырезает лист по углам, выравнивает свет, добавляет контраст. */
export function scanSheet(im, q, W, H) {
  const { width: w, height: h, data: d } = im, M = homography(q), o = new ImageData(W, H), t = o.data, g = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const X = (x + .5) / W, Y = (y + .5) / H, k = M[6] * X + M[7] * Y + 1, u = clamp((M[0] * X + M[1] * Y + M[2]) / k * w - .5, 0, w - 1.01), v = clamp((M[3] * X + M[4] * Y + M[5]) / k * h - .5, 0, h - 1.01), i = u | 0, j = v | 0, A = u - i, B = v - j, a = (j * w + i) * 4, b = a + w * 4, p = (y * W + x) * 4; for (let c = 0; c < 3; c++) t[p + c] = (d[a + c] * (1 - A) + d[a + 4 + c] * A) * (1 - B) + (d[b + c] * (1 - A) + d[b + 4 + c] * A) * B; t[p + 3] = 255; g[y * W + x] = Math.max(60, t[p + 1]); }
  const R = Math.round(W / 22), L = box(g, W, H, R, R); for (let i = 0; i < W * H; i++) for (let c = 0; c < 3; c++) t[i * 4 + c] = (t[i * 4 + c] / L[i] * 214 - 128) * 1.3 + 134; return o;
}
