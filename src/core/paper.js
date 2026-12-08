// Бумага и «съёмка» готовой страницы.
import { rng, clamp } from './util.js';

export const SIZES = { A5: [148, 210, 'A5 (сменный блок)'], TET: [165, 205, 'Школьная тетрадь'], A4: [210, 297, 'A4'] };
export const KINDS = { grid: 'Клетка', line: 'Линейка', blank: 'Чистый лист' };
export const LOOKS = { scan: 'Скан (как в CamScanner)', photo: 'Фото на телефон', clean: 'Чистая страница' };

/** Разметка листа. Координаты ctx — миллиметры. odd — лицевая сторона (дырки слева). */
export function drawPaper(ctx, P, odd = true) {
  const [w, h] = SIZES[P.size]; ctx.fillStyle = '#fbfbf8'; ctx.fillRect(0, 0, w, h);
  ctx.lineWidth = .14; ctx.strokeStyle = '#a9b9cf'; ctx.beginPath();
  if (P.kind === 'grid') { for (let x = 2.5; x < w; x += 5) { ctx.moveTo(x, 0); ctx.lineTo(x, h); } for (let y = 5; y < h; y += 5) { ctx.moveTo(0, y); ctx.lineTo(w, y); } }
  if (P.kind === 'line') for (let y = 15; y < h - 6; y += P.lineStep || 8) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
  ctx.stroke();
  if (P.redline) { const x = odd ? w - 20 : 20; ctx.strokeStyle = '#d98a8f'; ctx.lineWidth = .2; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  if (P.holes) { const x = odd ? 6 : w - 6; ctx.fillStyle = '#4b4742'; for (const y of holeYs(h)) { ctx.beginPath(); ctx.arc(x, y, 2.7, 0, 7); ctx.fill(); } }
}
export const holeYs = h => h > 250 ? [108.5, 188.5] : [h / 2 - 79.5, h / 2 - 35, h / 2 + 35, h / 2 + 79.5];

/** Матрица перспективы: единичный квадрат -> четырёхугольник q. */
export function homography(q) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q, dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3, d = dx1 * dy2 - dx2 * dy1 || 1e-9, g = (sx * dy2 - dx2 * sy) / d, h = (dx1 * sy - sx * dy1) / d;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
}
export function invert(m) { const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, D = a * A + b * B + c * C || 1e-12; return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map(v => v / D); }

/** Плавный двумерный шум, сетка n×m, интерполяция косинусом. */
function field(r, n, m) { const g = Array.from({ length: (n + 2) * (m + 2) }, () => r() * 2 - 1); return (u, v) => { const x = clamp(u, 0, 1) * n, y = clamp(v, 0, 1) * m, i = x | 0, j = y | 0, a = x - i, b = y - j, s = a * a * (3 - 2 * a), t = b * b * (3 - 2 * b), k = n + 2; return (g[j * k + i] * (1 - s) + g[j * k + i + 1] * s) * (1 - t) + (g[(j + 1) * k + i] * (1 - s) + g[(j + 1) * k + i + 1] * s) * t; }; }

/**
 * page — готовая страница (RGBA ImageData). Возвращает ImageData с эффектом съёмки.
 * strength 0..1 — сила искажений.
 */
export function shoot(page, look, seed, strength = .5) {
  if (look === 'clean') return page;
  const r = rng(seed), W = page.width, H = page.height, photo = look === 'photo', k = strength * 2, src = page.data;
  const m = photo ? .035 : .004, OW = photo ? Math.round(W * 1.02) : W, OH = photo ? Math.round(H * 1.02) : H, out = new ImageData(OW, OH), o = out.data;
  const j = (a, b) => r.r(a, b) * k, e = photo ? .02 : .0035;
  const q = [[m + j(-e, e), m + j(-e, e)], [1 - m + j(-e, e), m + j(-e, e)], [1 - m + j(-e, e), 1 - m + j(-e, e)], [m + j(-e, e), 1 - m + j(-e, e)]], I = invert(homography(q));
  const bend = field(r, 3, 4), wrinkle = field(r, 9, 13), small = field(r, 34, 48), light = field(r, 2, 3), la = r.r(0, 6.28), lx = Math.cos(la), ly = Math.sin(la), tone = photo ? [1, .985 - r() * .02, .95 - r() * .04] : [1, 1, 1], tv = r.r(70, 125), table = [tv, tv * .8, tv * .62], wood = field(r, 3, 90);
  // рельеф считаем на редкой сетке, потом растягиваем
  const gs = 6, gw = Math.ceil(OW / gs) + 2, gh = Math.ceil(OH / gs) + 2, hgt = new Float32Array(gw * gh); for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const u = x * gs / OW, v = y * gs / OH; hgt[y * gw + x] = bend(u, v) * 2.2 + wrinkle(u, v) * (photo ? .12 : .5) + small(u, v) * (photo ? .012 : .07); }
  let n = seed | 1; const rnd = () => ((n = Math.imul(n, 1103515245) + 12345 | 0) >>> 16 & 255) / 255 - .5;
  for (let y = 0; y < OH; y++) for (let x = 0; x < OW; x++) {
    const X = (x + .5) / OW, Y = (y + .5) / OH, w = I[6] * X + I[7] * Y + I[8]; let u = (I[0] * X + I[1] * Y + I[2]) / w, v = (I[3] * X + I[4] * Y + I[5]) / w; const p = (y * OW + x) * 4;
    if (u < 0 || v < 0 || u > 1 || v > 1) { // стол и тень листа
      const d = Math.max(-u, u - 1, (-v) * H / W, (v - 1) * H / W), s = photo ? 1 - .45 * Math.exp(-d * 60) : .35; const g = photo ? wood(X, Y) * 7 + rnd() * 9 : rnd() * 6; for (let c = 0; c < 3; c++) o[p + c] = table[c] * s + g; o[p + 3] = 255; continue;
    }
    const gx = x / gs | 0, gy = y / gs | 0, fx = x / gs - gx, fy = y / gs - gy, i = gy * gw + gx, h0 = hgt[i], hx = (hgt[i + 1] - h0) * (1 - fy) + (hgt[i + gw + 1] - hgt[i + gw]) * fy, hy = (hgt[i + gw] - h0) * (1 - fx) + (hgt[i + gw + 1] - hgt[i + 1]) * fx;
    u += bend(v, u) * .0016 * k; v += bend(u, v) * .0016 * k;
    const sx = clamp(u * W - .5, 0, W - 1.01), sy = clamp(v * H - .5, 0, H - 1.01), ix = sx | 0, iy = sy | 0, a = sx - ix, b = sy - iy, t = (iy * W + ix) * 4, t2 = t + W * 4;
    const shade = photo ? .8 + light(u, v) * .1 * k + clamp((hx * lx + hy * ly) * 1.7 * k, -.22, .16) - ((X - .5) ** 2 + (Y - .5) ** 2) * .22 : 1 + clamp((hx * lx + hy * ly) * .5 * k, -.05, .03), grain = rnd() * (photo ? 11 : 5);
    for (let c = 0; c < 3; c++) {
      let z = (src[t + c] * (1 - a) + src[t + 4 + c] * a) * (1 - b) + (src[t2 + c] * (1 - a) + src[t2 + 4 + c] * a) * b;
      z = photo ? z * shade * tone[c] + 6 : (z * shade - 128) * 1.28 + 148; // скан-приложение вытягивает контраст
      o[p + c] = z + grain;
    } o[p + 3] = 255;
  }
  return photo ? soften(out) : out;
}
/** Лёгкая нерезкость камеры. */
function soften(im) { const { width: w, height: h, data: d } = im, s = new Uint8ClampedArray(d); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const p = (y * w + x) * 4; for (let c = 0; c < 3; c++) d[p + c] = (s[p + c] * 4 + s[p + c - 4] + s[p + c + 4] + s[p + c - w * 4] + s[p + c + w * 4]) / 8; } return im; }

/** PDF из JPEG-страниц. pages: [{jpg:Uint8Array,w,h (px),mmW,mmH}] */
export function makePdf(pages) {
  const E = new TextEncoder(), parts = [], off = []; let len = 0; const put = x => { const b = typeof x === 'string' ? E.encode(x) : x; parts.push(b); len += b.length; }, obj = (n, f) => { off[n] = len; put(`${n} 0 obj\n`); f(); put('\nendobj\n'); };
  put('%PDF-1.4\n'); obj(1, () => put('<</Type/Catalog/Pages 2 0 R>>')); obj(2, () => put(`<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`));
  pages.forEach((p, i) => { const n = 3 + i * 3, w = (p.mmW * 72 / 25.4).toFixed(2), h = (p.mmH * 72 / 25.4).toFixed(2), c = `q ${w} 0 0 ${h} 0 0 cm /I Do Q`; obj(n, () => put(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${h}]/Resources<</XObject<</I ${n + 2} 0 R>>>>/Contents ${n + 1} 0 R>>`)); obj(n + 1, () => put(`<</Length ${c.length}>>stream\n${c}\nendstream`)); obj(n + 2, () => { put(`<</Type/XObject/Subtype/Image/Width ${p.w}/Height ${p.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${p.jpg.length}>>stream\n`); put(p.jpg); put('\nendstream'); }); });
  const x = len, n = 3 + pages.length * 3; put(`xref\n0 ${n}\n0000000000 65535 f \n` + off.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer<</Size ${n}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`);
  const out = new Uint8Array(len); let o = 0; for (const b of parts) { out.set(b, o); o += b.length; } return out;
}
