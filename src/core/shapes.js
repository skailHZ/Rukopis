// Фигуры -> линии пера. style: hand (от руки) | ruler (по линейке)
import { noise1, rng } from './util.js';
export const SHAPES = { line: 'Линия', arrow: 'Стрелка', arrow2: 'Двойная стрелка', dash: 'Пунктир', rect: 'Прямоугольник', round: 'Скруглённый блок', ellipse: 'Овал', diamond: 'Ромб (условие)', tri: 'Треугольник', para: 'Параллелограмм', cyl: 'База данных', actor: 'Человечек', axes: 'Оси графика', brace: 'Скобка }', grid: 'Таблица' };
export const isLine = k => ['line', 'arrow', 'arrow2', 'dash'].includes(k);
/** Линия от руки между точками: лёгкая дуга и дрожание. */
export function seg(a, b, r, hand = 1) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(2, Math.ceil(L / 1.6)), nx = -(b[1] - a[1]) / (L || 1), ny = (b[0] - a[0]) / (L || 1), f = noise1(Math.floor(r() * 1e9)), bow = hand * r.n() * Math.min(1.1, L * .018), o = [];
  for (let i = 0; i <= n; i++) { const t = i / n, d = bow * Math.sin(Math.PI * t) + hand * f(t * L * .16) * Math.min(.3, L * .02) + f(t * L * .9 + 9) * .035; o.push([a[0] + (b[0] - a[0]) * t + nx * d, a[1] + (b[1] - a[1]) * t + ny * d, 1 + f(t * 4 + 33) * .12]); } return o;
}
function curve(fn, r, hand, over = 0) { const f = noise1(Math.floor(r() * 1e9)), g = noise1(Math.floor(r() * 1e9)), o = []; for (let i = 0, n = 48; i <= n + over; i++) { const t = i / n, p = fn(t); o.push([p[0] + hand * f(t * 5) * .45, p[1] + hand * g(t * 5) * .45, 1]); } return o; }
export function shapeStrokes({ kind, w, h, style = 'hand', seed = 1, rows = 3, cols = 3, hatch }) {
  const r = rng(seed), H = style === 'ruler' ? .12 : 1, j = () => r.n() * .5 * H, S = (a, b) => seg(a, b, r, H);
  // углы многоугольника немного не сходятся или перехлёстываются, как у живого рисунка
  const poly = p => p.map((a, i) => { const b = p[(i + 1) % p.length]; return S([a[0] + j(), a[1] + j()], [b[0] + j(), b[1] + j()]); });
  const head = (x, y, an) => { const l = 2.6 + r.n() * .5; return [S([x - Math.cos(an - .42) * l, y - Math.sin(an - .42) * l], [x, y]), S([x, y], [x - Math.cos(an + .46) * l, y - Math.sin(an + .46) * l])]; };
  const an = Math.atan2(h, w); let o;
  switch (kind) {
    case 'line': o = [S([0, 0], [w, h])]; break;
    case 'arrow': o = [S([0, 0], [w, h]), ...head(w, h, an)]; break;
    case 'arrow2': o = [S([0, 0], [w, h]), ...head(w, h, an), ...head(0, 0, an + Math.PI)]; break;
    case 'dash': { const L = Math.hypot(w, h), n = Math.max(1, Math.round(L / 3.4)); o = []; for (let i = 0; i < n; i++) { const a = (i + r.n() * .08 * H) / n, b = a + .58 / n; o.push(S([w * a, h * a], [w * b, h * b])); } break; }
    case 'round': { const q = Math.min(Math.abs(w), Math.abs(h)) * .28, f = t => { const P = 2 * (w + h - 4 * q) + 2 * Math.PI * q; let s = t % 1 * P; const A = [[w - 2 * q, q, 0, 1, 0], [w - q, q, -Math.PI / 2], [h - 2 * q, w, q, 0, 1], [w - q, h - q, 0], [w - 2 * q, w - q, h, -1, 0], [q, h - q, Math.PI / 2], [h - 2 * q, 0, h - q, 0, -1], [q, q, Math.PI]];
      for (let i = 0; i < 8; i++) { const e = A[i], l = i % 2 ? Math.PI / 2 * q : e[0]; if (s <= l || i === 7) return i % 2 ? [e[0] + q * Math.cos(e[2] + s / q), e[1] + q * Math.sin(e[2] + s / q)] : [e[1] + e[3] * s, e[2] + e[4] * s]; s -= l; } }; o = [curve(f, r, H * .8, H > .5 ? 1 : 0)]; break; }
    case 'ellipse': { const a0 = -2 + r.n() * .3; o = [curve(t => { const a = a0 + t * Math.PI * 2, k = 1 + (t - .5) * .03 * H; return [w / 2 + w / 2 * k * Math.cos(a), h / 2 + h / 2 * k * Math.sin(a)]; }, r, H, H > .5 ? 3 : 0)]; break; }
    case 'diamond': o = poly([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]); break;
    case 'tri': o = poly([[w / 2, 0], [w, h], [0, h]]); break;
    case 'para': o = poly([[w * .18, 0], [w, 0], [w * .82, h], [0, h]]); break;
    case 'cyl': { const e = Math.min(h * .14, 5); o = [curve(t => [w / 2 + w / 2 * Math.cos(t * 6.283), e + e * Math.sin(t * 6.283)], r, H * .6), S([0, e], [0, h - e]), S([w, e], [w, h - e]), curve(t => [w / 2 - w / 2 * Math.cos(t * Math.PI), h - e + e * Math.sin(t * Math.PI)], r, H * .6)]; break; }
    case 'actor': { const c = w / 2, q = h * .14; o = [curve(t => [c + q * Math.cos(t * 6.283 - 1.5), q + q * Math.sin(t * 6.283 - 1.5)], r, H * .4, 2), S([c, 2 * q], [c, h * .64]), S([0, h * .4], [w, h * .4]), S([c, h * .64], [w * .1, h]), S([c, h * .64], [w * .9, h])]; break; }
    case 'axes': o = [S([0, h], [w, h]), ...head(w, h, 0), S([0, h], [0, 0]), ...head(0, 0, -Math.PI / 2)]; break;
    case 'brace': o = [curve(t => { const y = t * h, b = Math.tanh(t * 14) * Math.tanh((1 - t) * 14), m = Math.exp(-(((t - .5) * 9) ** 2)); return [w * (.5 * b + .5 * m), y]; }, r, H * .4)]; break;
    case 'grid': o = []; for (let i = 0; i <= rows; i++) o.push(S([j(), h * i / rows], [w + j(), h * i / rows + j() * .5])); for (let i = 0; i <= cols; i++) o.push(S([w * i / cols, j()], [w * i / cols + j() * .5, h + j()])); break;
    default: o = poly([[0, 0], [w, 0], [w, h], [0, h]]);
  }
  if (hatch && ['rect', 'round'].includes(kind)) { const x0 = Math.min(0, w), y0 = Math.min(0, h), W = Math.abs(w), Q = Math.abs(h); for (let d = 2.5; d < W + Q; d += 2.5) o.push(S([x0 + Math.max(0, d - Q), y0 + Math.min(Q, d)], [x0 + Math.min(W, d), y0 + Math.max(0, d - W)])); }
  return o;
}
