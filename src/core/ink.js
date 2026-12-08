// Рисование чернил на canvas. Координаты линий в миллиметрах.
import { noise1 } from './util.js';
export const PENS = {
  ball: { name: 'Шариковая', width: .42, dens: .22, gap: .05 },
  gel: { name: 'Гелевая', width: .5, dens: .07, gap: 0 },
  fountain: { name: 'Перьевая', width: .55, dens: .16, gap: 0, nib: .45 },
  pencil: { name: 'Карандаш', width: .45, dens: .4, gap: .16 }
};
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
/** Рисует линии: толщина и густота пасты плавно «дышат», начала штрихов чуть плотнее. */
export function drawInk(ctx, strokes, { color = '#1f2f8f', width = .42, pen = 'ball', seed = 1, fine = true } = {}) {
  const P = PENS[pen] || PENS.ball, c = rgb(color), tone = [], step = width * .05; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  strokes.forEach((s, si) => {
    if (!s.length) return;
    const n = noise1((seed * 7919 + si * 104729) | 0), w = i => width * (.55 + .45 * (s[i][2] ?? 1));
    if (s.length === 1) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(s[0][0], s[0][1], w(0) * .62, 0, 7); ctx.fill(); return; }
    if (!fine) { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); path(ctx, s); ctx.stroke(); return; }
    let q0 = -1, w0 = 0, d = 0, px = s[0][0], py = s[0][1], cx = px, cy = py;
    for (let i = 1; i < s.length; i++) { // отрезки квадратичной кривой с разной толщиной
      const a = s[i], last = i === s.length - 1, mx = last ? a[0] : (a[0] + s[i + 1][0]) / 2, my = last ? a[1] : (a[1] + s[i + 1][1]) / 2, L = Math.hypot(mx - px, my - py);
      const k = Math.max(1, Math.min(6, Math.ceil(L / .5))); cx = a[0]; cy = a[1];
      const ox = px, oy = py;
      for (let j = 1; j <= k; j++) {
        const t = j / k, u = 1 - t, x = u * u * ox + 2 * u * t * cx + t * t * mx, y = u * u * oy + 2 * u * t * cy + t * t * my; d += L / k;
        const v = n(d * .55) * .6 + n(d * 2.3 + 50) * .4, start = d < .5 ? .12 : 0; let dens = 1 - P.dens * (.5 + .5 * v) + start; if (P.gap && v > 1 - P.gap * 2) dens -= .3;
        let lw = w(i) * (1 + v * .1); if (P.nib) { const an = Math.atan2(y - py, x - px); lw *= 1 - P.nib * Math.abs(Math.cos(an + .7)); }
        const q = Math.round(Math.max(.35, Math.min(1, dens)) * 24); lw = Math.round(lw / step) * step;
        if (q !== q0 || lw !== w0) { if (q0 >= 0) ctx.stroke(); ctx.strokeStyle = tone[q] ??= `rgb(${c.map(z => Math.round(z + (235 - z) * (1 - q / 24) * .75)).join()})`; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(px, py); q0 = q; w0 = lw; } ctx.lineTo(x, y); px = x; py = y;
      }
    }
    if (q0 >= 0) ctx.stroke();
  });
}
function path(ctx, s) { ctx.moveTo(s[0][0], s[0][1]); for (let i = 1; i < s.length - 1; i++) ctx.quadraticCurveTo(s[i][0], s[i][1], (s[i][0] + s[i + 1][0]) / 2, (s[i][1] + s[i + 1][1]) / 2); const e = s[s.length - 1]; ctx.lineTo(e[0], e[1]); }
