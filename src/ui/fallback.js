// Буквы, которых ещё нет в почерке: знаки рисуем сами, остальное обводим по рукописному шрифту Windows.
import { symbol } from '../core/symbols.js';
import { traceMask } from '../core/trace.js';
export const missing = new Set();
export function fallback(c) {
  const s = symbol(c); if (s) return s; if (!c.trim()) return null; missing.add(c);
  const Z = 120, cv = new OffscreenCanvas(Z * 3, Z * 3), x = cv.getContext('2d', { willReadFrequently: true }); x.font = `${Z}px "Segoe Print","Ink Free","Segoe UI Symbol",sans-serif`;
  const xh = x.measureText('x').actualBoundingBoxAscent || Z * .5, X0 = Z * .6, Y0 = Z * 1.9; x.fillText(c, X0, Y0);
  const d = x.getImageData(0, 0, cv.width, cv.height).data, m = new Uint8Array(cv.width * cv.height); let n = 0; for (let i = 0; i < m.length; i++) if (d[i * 4 + 3] > 110) { m[i] = 1; n++; } if (!n) return null;
  const sl = .3, st = traceMask(m, cv.width, cv.height, { smooth: 6, step: 4, spur: 1.6 }).map(l => l.map(p => { const y = (p[1] - Y0) / xh; return [(p[0] - X0) / xh - y * sl * .6, y, 1, 0]; })), u = st.flat().map(p => p[0] + p[1] * sl);
  return { text: c, slant: sl, strokes: st, cuts: [Math.min(...u) - .12, Math.max(...u) + .12] };
}
