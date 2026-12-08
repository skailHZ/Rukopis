// Фото настоящего пустого листа: где края, клетка или линейка, как изогнута бумага.
import { clamp } from './util.js';
import { homography } from './paper.js';

const med = a => { const s = Float64Array.from(a).sort(); return s.length ? s[s.length >> 1] : 0; };
/** Среднее по прямоугольнику (2rx+1)×(2ry+1). */
export function box(s, w, h, rx, ry) {
  const I = new Float64Array((w + 1) * (h + 1)), o = new Float32Array(w * h), W = w + 1;
  for (let y = 0; y < h; y++) { let r = 0; for (let x = 0; x < w; x++) { r += s[y * w + x]; I[(y + 1) * W + x + 1] = I[y * W + x + 1] + r; } }
  for (let y = 0; y < h; y++) { const a = Math.max(0, y - ry), b = Math.min(h, y + ry + 1); for (let x = 0; x < w; x++) { const c = Math.max(0, x - rx), e = Math.min(w, x + rx + 1); o[y * w + x] = (I[b * W + e] - I[a * W + e] - I[b * W + c] + I[a * W + c]) / ((b - a) * (e - c)); } }
  return o;
}

/** Углы листа по яркости: светлая область вокруг середины кадра. Где лист ушёл за кадр, берём край кадра. */
export function findQuad(G, w, h) {
  const r = Math.max(3, Math.round(w / 130)), B = box(G, w, h, r, r), mid = []; for (let y = h * .35 | 0; y < h * .65; y += 7) for (let x = w * .35 | 0; x < w * .65; x += 7) mid.push(B[y * w + x]);
  const lit = box(B, w, h, w >> 3, w >> 3), m = med(mid), ok = i => B[i] > m * .5 && B[i] > lit[i] * .74, seen = new Uint8Array(w * h), st = [(h >> 1) * w + (w >> 1)]; seen[st[0]] = 1; let n = 0;
  while (st.length) { const p = st.pop(), x = p % w; n++; for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < w * h && !seen[q] && ok(q)) { seen[q] = 1; st.push(q); } }
  const full = [[0, 0], [w - 1, 0], [w - 1, h - 1], [0, h - 1]]; if (n < w * h * .12) return { q: full, sure: false };
  const S = [[], [], [], []]; for (let y = 0; y < h; y += 4) { let a = 0, b = w - 1; while (a < w && !seen[y * w + a]) a++; while (b > a && !seen[y * w + b]) b--; if (b - a > w * .15) { S[3].push([y, a]); S[1].push([y, b]); } } for (let x = 0; x < w; x += 4) { let a = 0, b = h - 1; while (a < h && !seen[a * w + x]) a++; while (b > a && !seen[b * w + x]) b--; if (b - a > h * .15) { S[0].push([x, a]); S[2].push([x, b]); } }
  // прямая v = a + b·t по большинству точек
  const line = P => { let best = [0, 0], c = -1; P = P.slice(P.length * .06 | 0, Math.ceil(P.length * .94)); for (let k = 0; k < 160; k++) { const i = (k * 7919) % P.length, j = (k * 104729 + P.length * .5 | 0) % P.length, d = P[j][0] - P[i][0]; if (Math.abs(d) < P.length * .8) continue; const b = (P[j][1] - P[i][1]) / d, a = P[i][1] - b * P[i][0]; let s = 0; for (const p of P) s += Math.max(0, 1 - Math.abs(p[1] - a - b * p[0]) / (r * 1.6)); if (s > c && Math.abs(b) < .6) { c = s; best = [a, b]; } } return best; };
  if (S.some(p => p.length < 20)) return { q: full, sure: false }; const [t, rt, b, l] = S.map(line), X = (H, V) => { const y = (H[0] + H[1] * V[0]) / (1 - H[1] * V[1]); return [clamp(V[0] + V[1] * y, 0, w - 1), clamp(y, 0, h - 1)]; };
  return { q: [X(t, l), X(t, rt), X(b, rt), X(b, l)], sure: true, mask: seen };
}

/** Шаг повторения линий: at(i, t) — отклик на полоске i. */
function period(at, strips, n, lo, hi) {
  const ac = new Float64Array(hi + 2); let zero = 0;
  for (let s = 0; s < strips; s++) { const v = new Float64Array(n); let m = 0; for (let t = 0; t < n; t++) m += v[t] = at(s, t); m /= n; for (let t = 0; t < n; t++) { v[t] -= m; zero += v[t] * v[t] / n; } for (let k = lo - 1; k <= hi + 1; k++) { let c = 0; for (let t = 0; t + k < n; t++) c += v[t] * v[t + k]; ac[k] += c / (n - k); } }
  let top = 0; for (let k = lo; k <= hi; k++) if (ac[k] >= ac[k - 1] && ac[k] >= ac[k + 1]) top = Math.max(top, ac[k]);
  for (let k = lo; k <= hi; k++) if (ac[k] >= ac[k - 1] && ac[k] >= ac[k + 1] && ac[k] > top * .6) { const a = ac[k - 1], b = ac[k + 1], d = a - 2 * ac[k] + b; return { p: k + (d ? (a - b) / 2 / d : 0), c: ac[k] / (zero || 1) }; }
  return { p: 0, c: 0 };
}

/** Поле точек по найденным узлам: ближние узлы задают наклон и место, поэтому края продолжаются плавно. */
function surface(N, p) {
  const near = (i, j, R) => { const o = []; for (let b = Math.floor(j) - R; b <= Math.ceil(j) + R; b++) for (let a = Math.floor(i) - R; a <= Math.ceil(i) + R; a++) { const q = N.get(a + ',' + b); if (q) o.push([a - i, b - j, q[0], q[1]]); } return o; };
  return (i, j, skip = false) => {
    let L = [], R = 2; for (; R < 60; R = R < 6 ? R + 1 : Math.ceil(R * 1.5)) { L = near(i, j, R); if (skip) L = L.filter(q => q[0] || q[1]); if (L.length >= 12 && L.some(q => q[0] !== L[0][0]) && L.some(q => q[1] !== L[0][1])) break; } if (L.length < 4) return null;
    let s = 0, a = 0, b = 0, aa = 0, ab = 0, bb = 0; const V = [0, 0], A = [0, 0], C = [0, 0], sg = 2 * (R / 2.2) ** 2; for (const q of L) { const w = Math.exp(-(q[0] ** 2 + q[1] ** 2) / sg) + 1e-6; s += w; a += w * q[0]; b += w * q[1]; aa += w * q[0] * q[0]; ab += w * q[0] * q[1]; bb += w * q[1] * q[1]; for (const c of [0, 1]) { V[c] += w * q[2 + c]; A[c] += w * q[0] * q[2 + c]; C[c] += w * q[1] * q[2 + c]; } }
    const Saa = aa - a * a / s, Sab = ab - a * b / s, Sbb = bb - b * b / s, D = Saa * Sbb - Sab * Sab; return [0, 1].map(c => { const y1 = A[c] - a * V[c] / s, y2 = C[c] - b * V[c] / s, k1 = D > 1e-6 ? (y1 * Sbb - y2 * Sab) / D : 0, k2 = D > 1e-6 ? (y2 * Saa - y1 * Sab) / D : 0; return V[c] / s - k1 * a / s - k2 * b / s; });
  };
}

/**
 * Разбирает снимок. im: {data,width,height} RGBA; sizes: {ключ:[мм, мм]}; opt.size — размер задан, opt.like — какой взять при равных пропорциях, opt.q — углы поставил человек (в долях).
 * Возвращает {kind, size, q, side, step, area, mesh:{x0,y0,dx,dy,n,m,pts}} — точки сетки в долях снимка, координаты листа в мм.
 */
export function analyze(im, sizes, opt = {}) {
  const { width: w, height: h, data } = im, G = new Float32Array(w * h); for (let i = 0; i < w * h; i++) G[i] = data[i * 4] * .3 + data[i * 4 + 1] * .59 + data[i * 4 + 2] * .11;
  const auto = findQuad(G, w, h), Q = opt.q ? opt.q.map(p => [p[0] * w, p[1] * h]) : auto.q, in4 = (x, y) => { if (!opt.q && grid) return true; for (let k = 0; k < 4; k++) { const a = Q[k], b = Q[(k + 1) % 4], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; if (((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / d < -(opt.q ? 2 : w * .02)) return false; } return true; };
  let grid = false; const B = box(G, w, h, 9, 9), d = new Float32Array(w * h); for (let i = 0; i < w * h; i++) d[i] = clamp((B[i] - G[i]) / (B[i] + 8), -.02, .22);
  const flat = (L, a) => { const wide = a ? box(d, w, h, 9, 4) : box(d, w, h, 4, 9); for (let i = 0; i < L.length; i++) L[i] = Math.max(0, L[i] - wide[i]); return L; }, Rh = flat(box(d, w, h, 9, 1), 1), Rv = flat(box(d, w, h, 1, 9), 0);
  const cx = Q.reduce((s, p) => s + p[0], 0) / 4, cy = Q.reduce((s, p) => s + p[1], 0) / 4, qw = Math.abs(Q[1][0] - Q[0][0]), qh = Math.abs(Q[3][1] - Q[0][1]), x0 = Math.round(cx - qw * .3), y0 = Math.round(cy - qh * .3), nx = Math.round(qw * .6), ny = Math.round(qh * .6), S = 26, lo = Math.max(9, Math.round(qh / 75)), hi = Math.round(qh / 14);
  const ph = period((s, t) => Rh[(y0 + t) * w + x0 + Math.floor(nx * s / S)], S, ny, lo, hi), pv = period((s, t) => Rv[(y0 + Math.floor(ny * s / S)) * w + x0 + t], S, nx, lo, hi);
  grid = ph.c > .12 && pv.c > .12 && Math.abs(ph.p / pv.p - 1) < .25; const kind = opt.kind || (grid ? 'grid' : ph.c > .12 ? 'line' : 'blank');
  // размер листа: по числу клеток, иначе по пропорциям
  const pick = f => Object.keys(sizes).reduce((a, b) => f(sizes[b]) < f(sizes[a]) ? b : a), sized = opt.size || (kind === 'grid' ? pick(s => Math.abs(qw / pv.p * 5 - s[0]) + Math.abs(qh / ph.p * 5 - s[1])) : pick(s => Math.abs(qw / qh - s[0] / s[1]) + (kind === 'line' ? .06 * Math.min(...[7, 8, 10].map(v => Math.abs(ph.p / qh * s[1] - v))) : s === sizes[opt.like] ? -.03 : 0))); let size = sized, [MW, MH] = sizes[size];
  const H = homography(Q), hom = (u, v) => { const z = H[6] * u + H[7] * v + 1; return [(H[0] * u + H[1] * v + H[2]) / z, (H[3] * u + H[4] * v + H[5]) / z]; };
  const out = { kind, size, side: null, step: 5, q: Q.map(p => [p[0] / w, p[1] / h]), area: { x0: 0, y0: 0, x1: MW, y1: MH }, sure: auto.sure || !!opt.q }, share = p => [Math.round(p[0] / w * 1e5) / 1e5, Math.round(p[1] / h * 1e5) / 1e5];
  const at = (R, x, y) => { const i = x | 0, j = y | 0; if (i < 0 || j < 0 || i >= w - 1 || j >= h - 1) return 0; const a = x - i, b = y - j, k = j * w + i; return (R[k] * (1 - a) + R[k + 1] * a) * (1 - b) + (R[k + w] * (1 - a) + R[k + w + 1] * a) * b; };
  let f = null, N = new Map(), L; // f(мм) -> точка снимка
  if (kind === 'grid') {
    const p = (ph.p + pv.p) / 2, SR = p * .3;
    /** Подтягивает точку к ближайшему пересечению линий; уклоны sx, sy — куда идут сами линии. */
    const snap = (x, y, sx = 0, sy = 0) => {
      const seek = (val, r) => { let b = -1, v = -1; const A = []; for (let t = -r; t <= r; t++) { const z = val(t) * (1 - .35 * (t / r) ** 2); A.push(z); if (z > v) { v = z; b = t; } } const i = b + r, l = A[i - 1] ?? 0, n = A[i + 1] ?? 0, q = l - 2 * v + n; return [b + (q ? clamp((l - n) / 2 / q, -.5, .5) : 0), v]; }, O = [-.36, -.24, .24, .36].map(k => k * p), r = Math.max(2, Math.round(SR));
      let a = seek(t => O.reduce((s, o) => s + at(Rh, x + o, y + t + o * sx), 0) / 4, r); y += a[0]; const b = seek(t => O.reduce((s, o) => s + at(Rv, x + t + o * sy, y + o), 0) / 4, r); x += b[0]; a = seek(t => O.reduce((s, o) => s + at(Rh, x + o, y + t + o * sx), 0) / 4, 2); return [x, y + a[0], Math.min(a[1], b[1])];
    };
    let seed = [0, 0, -1]; for (let a = -6; a <= 6; a += .5) for (let b = -6; b <= 6; b += .5) { const s = snap(cx + a * p, cy + b * p); if (s[2] > seed[2] && Math.hypot(s[0] - cx, s[1] - cy) < 8 * p) seed = s; }
    const DIR = [[1, 0], [-1, 0], [0, 1], [0, -1]], key = (i, j) => i + ',' + j, get = (i, j) => N.get(key(i, j)), step = (i, j, a, b) => { const c = get(i, j); for (let n = 3; n; n--) { const o = get(i - a * n, j - b * n); if (o) return [(c[0] - o[0]) / n, (c[1] - o[1]) / n]; } for (const [e, g] of b ? [[1, 0], [-1, 0]] : [[0, 1], [0, -1]]) { const o = get(i + e, j + g), r = get(i + e + a, j + g + b); if (o && r) return [r[0] - o[0], r[1] - o[1]]; } return [a * pv.p, b * ph.p]; };
    N.set('0,0', seed); const heap = [[seed[2], 0, 0]], V = [seed[2]]; let typ = seed[2] * .7;
    while (heap.length && N.size < 6000) { // растём от самых уверенных узлов
      let k = 0; for (let i = 1; i < heap.length; i++) if (heap[i][0] > heap[k][0]) k = i; const [, i, j] = heap.splice(k, 1)[0];
      for (const [a, b] of DIR) { if (N.has(key(i + a, j + b))) continue; const c = get(i, j), s = step(i, j, a, b), e = a ? s : step(i, j, 1, 0), g = b ? s : step(i, j, 0, 1), sx = e[1] / (e[0] || 1) , sy = g[0] / (g[1] || 1), q = snap(c[0] + s[0], c[1] + s[1], sx, sy); if (q[0] < 1 || q[1] < 1 || q[0] > w - 2 || q[1] > h - 2 || q[2] < typ * .33 || !in4(q[0], q[1])) continue; const l = Math.hypot(q[0] - c[0], q[1] - c[1]); if (l < p * .68 || l > p * 1.32) continue; N.set(key(i + a, j + b), q); V.push(q[2]); if (V.length === 60 || V.length % 400 === 0) typ = med(V); heap.push([q[2], i + a, j + b]); }
    }
    for (let k = 0; k < 2; k++) { const F = surface(N, p), bad = []; for (const [t, q] of N) { const [i, j] = t.split(',').map(Number), e = F(i, j, true); if (!e || Math.hypot(e[0] - q[0], e[1] - q[1]) > p * .13) bad.push(t); } bad.forEach(t => N.delete(t)); }
    { const F = surface(N, p), S2 = new Map(); for (const [t, q] of N) { const [i, j] = t.split(',').map(Number), e = F(i, j) || q; S2.set(t, [q[0] * .6 + e[0] * .4, q[1] * .6 + e[1] * .4, q[2]]); } N = S2; }
    if (N.size > 150) {
      const F = surface(N, p), I = [...N.keys()].map(t => t.split(',').map(Number)), cols = {}, rows = {}; for (const [i, j] of I) { cols[i] = (cols[i] || 0) + 1; rows[j] = (rows[j] || 0) + 1; }
      const lim = (o, n) => { const k = Object.keys(o).map(Number).filter(k => o[k] > n).sort((a, b) => a - b); return [k[0], k.at(-1)]; }, [i0, i1] = lim(cols, Math.max(...Object.values(cols)) * .4), [j0, j1] = lim(rows, Math.max(...Object.values(rows)) * .4);
      /** Край листа в клетках: от середины наружу, пока бумага не сменится тенью или кадр не кончится. Кольца задевают мало строк и не мешают. */
      const edge = (at0, dir, along, pt) => { const r = []; for (const t of along) { const s = F(...pt(t, at0)); let base = s && at(B, s[0], s[1]), k = at0, run = 0; if (!base) continue; for (; Math.abs(k - at0) < 60; k += dir * .1) { const q = F(...pt(t, k)); if (!q || q[0] < 1 || q[1] < 1 || q[0] > w - 2 || q[1] > h - 2 || !in4(q[0], q[1])) break; const g = at(G, q[0], q[1]); if (g < base * .62) { if (++run > 1) { k -= dir * .15; break; } } else { run = 0; base += (g - base) * .04; } } r.push(k); } return med(r); };
      const Js = [], Is = [], jm = (j0 + j1) / 2, im2 = (i0 + i1) / 2; for (let j = j0 + 1.5; j < j1; j += 1.5) Js.push(j); for (let i = i0 + 1.5; i < i1; i += 1.5) Is.push(i);
      let el = edge(im2, -1, Js, (t, k) => [k, t]), er = edge(im2, 1, Js, (t, k) => [k, t]); const et = edge(jm, -1, Is, (t, k) => [t, k]), eb = edge(jm, 1, Is, (t, k) => [t, k]);
      if (!opt.size) { size = pick(s => Math.abs((er - el) * 5 - s[0]) + 2.5 * Math.abs((eb - et) * 5 - s[1]) / 2); [MW, MH] = sizes[size]; out.size = size; }
      // шире листа — значит, в кадр попала соседняя страница за кольцами: свободный край виден всегда, отсчитываем от него
      const more = er - el - MW / 5; if (more > 1) { const dark = (a, s) => { let n = 0; for (const j of Js) for (let k = 0; k < more + 2; k += .2) { const q = F(a + s * k, j); if (q && at(G, q[0], q[1]) < at(B, ...F(im2, j)) * .6) n++; } return n; }; if (dark(el, 1) > dark(er, -1)) el = er - MW / 5; else er = el + MW / 5; }
      // линии листа в программе: x = 2.5 + 5i, y = 5j; целый сдвиг ставит текст точно на строки
      const a = Math.round(((MW / 2 - 2.5) / 5) - (el + er) / 2), b = Math.round(MH / 2 / 5 - (et + eb) / 2); L = { a, b }; f = (x, y) => F((x - 2.5) / 5 - a, y / 5 - b);
      const mx = i => 2.5 + 5 * (i + a), my = j => 5 * (j + b); out.area = { x0: mx(el), x1: mx(er), y0: my(et), y1: my(eb) }; out.nodes = N.size; out.cells = [er - el, eb - et];
      if (!opt.q) out.q = [[el, et], [er, et], [er, eb], [el, eb]].map(c => { const q = F(...c); return [clamp(q[0] / w, 0, 1), clamp(q[1] / h, 0, 1)]; });
    } else if (!opt.kind) return analyze(im, sizes, { ...opt, kind: ph.c > .12 ? 'line' : 'blank' });
  }
  if (kind === 'line') { // ведём каждую строку поперёк листа, столбики берём из углов
    const p = ph.p, C = 24, mm = p / qh * MH, st = [7, 8, 10].reduce((a, b) => Math.abs(b - mm) < Math.abs(a - mm) ? b : a), r = Math.max(2, Math.round(p * .2)), row = (x, y) => { let b = 0, v = -1; for (let t = -r; t <= r; t++) { const z = at(Rh, x, y + t) * (1 - .4 * (t / r) ** 2); if (z > v) { v = z; b = t; } } return [y + b, v]; };
    const V = k => hom((k + .5) / C, .5)[0], mid = C >> 1; let seed = [0, -1]; for (let t = -p / 2; t < p / 2; t++) { const z = row(V(mid), cy + t); if (z[1] > seed[1]) seed = z; } const R = [seed[0]], typ = seed[1]; const down = [], up = []; for (const [s, o] of [[1, down], [-1, up]]) { let y = seed[0], miss = 0; for (;;) { const z = row(V(mid), y + s * p); if (z[0] < 2 || z[0] > h - 3 || !in4(V(mid), z[0])) break; if (z[1] < typ * .25) { if (++miss > 1) break; y += s * p; o.push(y); continue; } miss = 0; y = z[0]; o.push(y); } while (miss-- > 0) o.pop(); }
    const ys = [...up.reverse(), ...R, ...down], pt = (u, y) => { let a = 0, b = 1; for (let k = 0; k < 18; k++) { const m = (a + b) / 2; hom(u, m)[1] < y ? a = m : b = m; } return hom(u, a)[0]; };
    ys.forEach((y, j) => { for (const s of [1, -1]) { let v = y; for (let k = mid + (s < 0 ? -1 : 0); k >= 0 && k < C; k += s) { const z = row(V(k), v); if (z[1] > typ * .2) v = z[0]; N.set(k + ',' + j, [pt((k + .5) / C, v), v]); } } });
    if (ys.length > 6) { const F = surface(N, p), top = hom(.5, 0)[1], j0 = Math.max(0, Math.round((ys[0] - top) / qh * MH / st - 15 / st)); out.step = st; f = (x, y) => F(x / MW * C - .5, (y - 15) / st - j0); out.area = { x0: 0, x1: MW, y0: Math.max(0, 15 + (j0 - (ys[0] - top) / p) * st), y1: Math.min(MH, 15 + st * (j0 + ys.length - 1) + 4) }; } else return analyze(im, sizes, { ...opt, kind: 'blank' });
  }
  if (!f) f = (x, y) => hom(x / MW, y / MH);
  const stp = kind === 'line' ? out.step / 2 : 5, X0 = kind === 'grid' ? -2.5 : 0, Y0 = kind === 'line' ? 15 - Math.ceil(15 / stp) * stp : 0, n = Math.ceil((MW - X0) / 5) + 1, m = Math.ceil((MH - Y0) / stp) + 1, pts = []; for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) pts.push(...share(f(X0 + i * 5, Y0 + j * stp) || hom((X0 + i * 5) / MW, (Y0 + j * stp) / MH)));
  out.mesh = { x0: X0, y0: Y0, dx: 5, dy: stp, n, m, pts }; out.side = rings(out, G, B, w, h, MW, MH); return out;
}
/** Где кольца или отверстия: 'r' — правая страница разворота (кольца слева), 'l' — левая. */
function rings(o, G, B, w, h, MW, MH) {
  const c = [0, 0]; for (const s of [0, 1]) for (let y = 12; y < MH - 10; y += 1) { let dark = 0; for (let x = 4; x <= 9; x += 1) { const p = place(o.mesh, s ? MW - x : x, y), i = Math.round(p[0] * w), j = Math.round(p[1] * h); if (i > 1 && j > 1 && i < w - 1 && j < h - 1 && G[j * w + i] < 95 && G[j * w + i] < refLight(B, w, h, p) * .62) dark++; } if (dark > 1) c[s]++; }
  return Math.max(...c) < 5 || Math.abs(c[0] - c[1]) < Math.max(...c) * .35 ? null : c[0] > c[1] ? 'r' : 'l';
}
const refLight = (B, w, h, p) => B[clamp(Math.round(p[1] * h), 0, h - 1) * w + clamp(Math.round((p[0] * .6 + .2) * w), 0, w - 1)];

/** Точка листа (мм) -> доли снимка. */
export function place(M, x, y) {
  const a = clamp((x - M.x0) / M.dx, 0, M.n - 1.001), b = clamp((y - M.y0) / M.dy, 0, M.m - 1.001), i = a | 0, j = b | 0, u = a - i, v = b - j, k = (j * M.n + i) * 2, l = k + M.n * 2, P = M.pts, g = c => (P[k + c] * (1 - u) + P[k + 2 + c] * u) * (1 - v) + (P[l + c] * (1 - u) + P[l + 2 + c] * u) * v; return [g(0), g(1)];
}

/** Распрямлённый лист для редактора: RGBA w×h, на котором клетка совпадает с разметкой программы. */
export function flatten(photo, sh, MW, MH, w, h) {
  const o = new ImageData(w, h), s = photo.data, W = photo.width, H = photo.height, M = sh.mesh, P = M.pts;
  for (let y = 0; y < h; y++) { const b = clamp(((y + .5) / h * MH - M.y0) / M.dy, 0, M.m - 1.001), j = b | 0, v = b - j; for (let x = 0; x < w; x++) {
    const a = clamp(((x + .5) / w * MW - M.x0) / M.dx, 0, M.n - 1.001), i = a | 0, u = a - i, k = (j * M.n + i) * 2, l = k + M.n * 2, X = clamp(((P[k] * (1 - u) + P[k + 2] * u) * (1 - v) + (P[l] * (1 - u) + P[l + 2] * u) * v) * W - .5, 0, W - 1.01), Y = clamp(((P[k + 1] * (1 - u) + P[k + 3] * u) * (1 - v) + (P[l + 1] * (1 - u) + P[l + 3] * u) * v) * H - .5, 0, H - 1.01), ix = X | 0, iy = Y | 0, fx = X - ix, fy = Y - iy, t = (iy * W + ix) * 4, r = t + W * 4, q = (y * w + x) * 4;
    for (let c = 0; c < 3; c++) o.data[q + c] = (s[t + c] * (1 - fx) + s[t + 4 + c] * fx) * (1 - fy) + (s[r + c] * (1 - fx) + s[r + 4 + c] * fx) * fy; o.data[q + 3] = 255;
  } }
  return o;
}

/** Кладёт чернила (белый фон, весь лист MW×MH) на снимок по изгибам бумаги. Меняет photo. relief {w,h,gx,gy} — вмятины, press(gx, gy) применяет их к снимку. */
export function inkOnSheet(photo, ink, sh, MW, MH, relief, press) {
  const W = photo.width, H = photo.height, o = photo.data, s = ink.data, w = ink.width, h = ink.height, M = sh.mesh, P = M.pts, K = new Float32Array(W * H * 3).fill(1), gx = relief && new Float32Array(W * H), gy = relief && new Float32Array(W * H);
  const tri = (A, B, C) => { // точка: X, Y снимка и x, y чернил
    const D = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]); if (Math.abs(D) < 1e-6) return; const y0 = Math.max(0, Math.ceil(Math.min(A[1], B[1], C[1]) - .5)), y1 = Math.min(H - 1, Math.floor(Math.max(A[1], B[1], C[1]) - .5)), x0 = Math.max(0, Math.ceil(Math.min(A[0], B[0], C[0]) - .5)), x1 = Math.min(W - 1, Math.floor(Math.max(A[0], B[0], C[0]) - .5));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const X = x + .5 - A[0], Y = y + .5 - A[1], b = (X * (C[1] - A[1]) - (C[0] - A[0]) * Y) / D, c = ((B[0] - A[0]) * Y - X * (B[1] - A[1])) / D; if (b < -1e-6 || c < -1e-6 || b + c > 1.000001) continue;
      const u = A[2] + b * (B[2] - A[2]) + c * (C[2] - A[2]) - .5, v = A[3] + b * (B[3] - A[3]) + c * (C[3] - A[3]) - .5; if (u < 0 || v < 0 || u >= w - 1 || v >= h - 1) continue; if (relief) { const a = (u + .5) / w * relief.w - .5, b = (v + .5) / h * relief.h - .5; if (a >= 0 && b >= 0 && a < relief.w - 1 && b < relief.h - 1) { const i = a | 0, j = b | 0, e = a - i, f = b - j, t = j * relief.w + i, r = t + relief.w, A = relief.gx, B = relief.gy; gx[y * W + x] = (A[t] * (1 - e) + A[t + 1] * e) * (1 - f) + (A[r] * (1 - e) + A[r + 1] * e) * f; gy[y * W + x] = (B[t] * (1 - e) + B[t + 1] * e) * (1 - f) + (B[r] * (1 - e) + B[r + 1] * e) * f; } } const i = u | 0, j = v | 0, fx = u - i, fy = v - j, t = (j * w + i) * 4, r = t + w * 4, q = (y * W + x) * 3; for (let n = 0; n < 3; n++) K[q + n] = ((s[t + n] * (1 - fx) + s[t + 4 + n] * fx) * (1 - fy) + (s[r + n] * (1 - fx) + s[r + 4 + n] * fx) * fy) / 255;
    }
  };
  const V = (i, j) => { const k = (j * M.n + i) * 2; return [P[k] * W, P[k + 1] * H, (M.x0 + i * M.dx) / MW * w, (M.y0 + j * M.dy) / MH * h]; };
  for (let j = 0; j < M.m - 1; j++) for (let i = 0; i < M.n - 1; i++) { const a = V(i, j), b = V(i + 1, j), c = V(i + 1, j + 1), d = V(i, j + 1); tri(a, b, c); tri(a, c, d); }
  // оптика телефона: чернила такие же мягкие, как сама клетка на снимке; кольца остаются поверх чернил
  const so = clamp(W / 1500, 0, 1) ** 2, Y = new Float32Array(W * H); for (let i = 0; i < W * H; i++) Y[i] = o[i * 4] * .3 + o[i * 4 + 1] * .59 + o[i * 4 + 2] * .11; const R = Math.round(W / 12), L = box(Y, W, H, R, R); if (relief) { for (let i = 0; i < W * H; i++) if (Y[i] < L[i] * .42) gx[i] = gy[i] = 0; press(gx, gy); }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, q = i * 3, edge = !x || !y || x === W - 1 || y === H - 1; if (Y[i] < L[i] * .42) continue; for (let n = 0; n < 3; n++) { const k = edge ? K[q + n] : K[q + n] * (1 - so) + so * (K[q + n] * 4 + (K[q + n - 3] + K[q + n + 3] + K[q + n - W * 3] + K[q + n + W * 3]) * 2 + K[q + n - 3 - W * 3] + K[q + n + 3 - W * 3] + K[q + n - 3 + W * 3] + K[q + n + 3 + W * 3]) / 16; if (k < .995) o[i * 4 + n] = o[i * 4 + n] * k + 5 * (1 - k); } }
  return photo;
}
