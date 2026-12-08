// Поиск границ букв в написанном слове, если известно, что написано.
// Образец: {text, slant, strokes:[[ [x,y,w,letter], ...], ...], cuts:[n+1]}
// Единица длины — высота строчной буквы, линия строки y=0, ось y вниз.

export const DESC = new Set('рудзфцщДЦЩgjpqy,;(„)/{}[]ηβγμρφχψ'.split(''));
export const ASC = new Set('бвфйё123456789бdfhkltbij!?()/"\'“”{}[]'.split(''));
export const DOTTED = new Set('йёЙЁij'.split(''));
export const isCyr = c => /[а-яё]/i.test(c);
export const isUp = c => c !== c.toLowerCase() || /\d/.test(c);
export const slantOf = t => (isCyr(t) || /[а-яё]/i.test(t) ? 0.5 : 0.28);

const WID = { ' ': 1.6, '.': .5, ',': .5, ':': .5, ';': .5, '!': .6, "'": .4, '"': .6, '-': 1, '(': .6, ')': .6, '/': .8, i: .6, j: .7, l: .6, r: 1, t: 1, f: 1, m: 1.9, w: 2, s: .9, 'о': 1.2, 'с': 1, 'е': 1, 'ь': 1, 'г': .9, 'з': .9, 'ж': 2, 'м': 1.8, 'ш': 2, 'щ': 2.1, 'ы': 1.8, 'ю': 1.9, 'т': 1.9, 'ф': 1.7, 'р': 1.3 };
export const prior = c => WID[c] ?? (/\d/.test(c) ? 1 : c === c.toUpperCase() && /\p{L}/u.test(c) ? 1.8 : 1.35);

const R = 14, TOP = 2.6, BOT = 1.8, Z = [[-2.6, -1.25], [-1.25, -.75], [-.75, -.3], [-.3, .2], [.2, 1.8]], K = 6;

/** Колонки признаков слова в «выпрямленных» координатах. */
export function columns(strokes, slant) {
  let x0 = 1e9, x1 = -1e9; for (const s of strokes) for (const p of s) { const u = p[0] + p[1] * slant; x0 = Math.min(x0, u); x1 = Math.max(x1, u); }
  const n = Math.max(2, Math.ceil((x1 - x0) * R) + 1), F = Array.from({ length: n }, () => new Float32Array(Z.length)), cross = new Float32Array(n), cy = new Float32Array(n).fill(-9);
  for (const s of strokes) for (let i = 0; i < s.length; i++) {
    const a = s[i], b = s[Math.min(i + 1, s.length - 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.ceil(L * R * 2));
    for (let k = 0; k < m; k++) {
      const t = k / m, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, c = Math.round((x + y * slant - x0) * R);
      const z = Z.findIndex(q => y >= q[0] && y < q[1]); if (c < 0 || c >= n) continue;
      if (z >= 0) F[c][z] += L / m; if (y > -1.2 && y < .3) { cross[c] += L / m * R; cy[c] = Math.max(cy[c], y); }
    }
  }
  return { F, cross, cy, n, x0 };
}

const seg = (P, a, b) => { const o = new Float32Array(K * Z.length), w = b - a; for (let k = 0; k < K; k++) { const i0 = a + k * w / K, i1 = a + (k + 1) * w / K; let c = 0; for (let i = Math.floor(i0); i < Math.max(i0 + .01, i1); i++) { c++; for (let z = 0; z < Z.length; z++) o[k * Z.length + z] += P[Math.min(P.length - 1, i)][z]; } for (let z = 0; z < Z.length; z++) o[k * Z.length + z] *= R / c; } return o; };

/** Границы букв. model: {символ:{w,sd,t:Float32Array}} или null — тогда только по ожидаемой ширине. */
export function findCuts(strokes, text, slant, model) {
  const C = columns(strokes, slant), L = [...text], n = C.n, m = L.length;
  if (m === 1) return [C.x0, C.x0 + (n - 1) / R];
  const W = L.map(c => model?.[c]?.w ?? prior(c)), scale = model ? Math.min(1.3, Math.max(.75, (n / R) / W.reduce((a, b) => a + b, 0))) : (n / R) / W.reduce((a, b) => a + b, 0);
  const cut = new Float32Array(n + 1);
  for (let x = 1; x < n; x++) { const c = Math.min(C.cross[x], C.cross[x - 1]); cut[x] = c < .01 ? -.5 : Math.max(0, c - 1.3) * .5 + (C.cy[x] < -.6 && c > 0 ? .15 : 0); }
  let best = new Float64Array(n + 1).fill(1e9); best[0] = 0; const back = [];
  for (let i = 0; i < m; i++) {
    const nx = new Float64Array(n + 1).fill(1e9), bk = new Int32Array(n + 1), w = W[i] * scale, M = model?.[L[i]];
    const lo = Math.max(2, Math.floor(w * R * .45)), hi = Math.ceil(w * R * 1.75);
    for (let a = 0; a < n; a++) if (best[a] < 1e8) for (let d = lo; d <= hi && a + d <= n; d++) {
      const b = a + d; if (i === m - 1 && b !== n) continue;
      const q = Math.log(d / R / w) / .3; let c = best[a] + q * q * .5 + (b < n ? cut[b] : 0);
      if (c > nx[b]) continue;
      if (M?.t) { const s = seg(C.F, a, b); let e = 0; for (let k = 0; k < s.length; k++) { const t = s[k] - M.t[k]; e += Math.min(9, t * t); } c += e * .09; }
      if (c < nx[b]) { nx[b] = c; bk[b] = a; }
    }
    best = nx; back.push(bk);
  }
  if (best[n] > 1e8) { const o = [C.x0], S = W.reduce((a, b) => a + b, 0); let s = 0; for (const w of W) { s += w; o.push(C.x0 + s / S * n / R); } return o; }
  const o = [n]; for (let i = m - 1; i >= 0; i--) o.unshift(back[i][o[0]]);
  const r = o.map(x => C.x0 + x / R); r.cost = best[n] / m; return r;
}

/** Средние формы букв по размеченным образцам. */
export function buildModel(samples) {
  const A = {};
  for (const s of samples) {
    const C = columns(s.strokes, s.slant);
    [...s.text].forEach((c, i) => {
      const a = Math.round((s.cuts[i] - C.x0) * R), b = Math.round((s.cuts[i + 1] - C.x0) * R); if (b - a < 1) return;
      (A[c] ??= []).push({ w: (b - a) / R, t: seg(C.F, Math.max(0, a), b) });
    });
  }
  const M = {};
  for (const c in A) {
    const g = A[c], k = g.length, t = new Float32Array(K * Z.length); for (const e of g) for (let i = 0; i < t.length; i++) t[i] += e.t[i] / k;
    const ws = g.map(e => e.w).sort((a, b) => a - b); M[c] = { w: (ws[k >> 1] * k + prior(c) * 1.5) / (k + 1.5), t: k >= 3 ? t : null, n: k };
  }
  return M;
}

/** Раздаёт точки линий буквам. Хвосты под строкой и петли над ней не режутся, а целиком идут «своей» букве. */
export function assign(s) {
  const L = [...s.text], { cuts, slant } = s, n = L.length, at = u => { let i = 0; while (i < n - 1 && u >= cuts[i + 1]) i++; return i; }, mid = i => (cuts[i] + cuts[i + 1]) / 2;
  const near = (u, ok) => { let b = -1, d = 1.5; L.forEach((c, i) => { if (!ok(c)) return; const e = u < cuts[i] ? cuts[i] - u : u > cuts[i + 1] ? u - cuts[i + 1] : 0; if (e < d) { d = e; b = i; } }); return b; };
  for (const st of s.strokes) {
    const u = p => p[0] + p[1] * slant, ys = st.map(p => p[1]), len = Math.max(...st.map(p => p[0])) - Math.min(...st.map(p => p[0]));
    if (len < 1.4 && Math.max(...ys) < (L.some(x => DOTTED.has(x)) ? -.95 : -1.12)) { // надстрочный знак
      const c = st.reduce((a, p) => a + u(p), 0) / st.length; let j = near(c, x => DOTTED.has(x)); if (j < 0) j = near(c, x => ASC.has(x) || isUp(x)); if (j < 0) j = at(c); st.forEach(p => p[3] = j); continue;
    }
    for (let i = 0; i < st.length;) {
      const z = st[i][1] > .35 ? 1 : st[i][1] < -1.35 ? -1 : 0; let e = i; while (e < st.length && (st[e][1] > .35 ? 1 : st[e][1] < -1.35 ? -1 : 0) === z) e++;
      if (!z) for (let k = i; k < e; k++) st[k][3] = at(u(st[k]));
      else {
        const ends = [st[Math.max(0, i - 1)], st[Math.min(st.length - 1, e)]], c = (u(ends[0]) + u(ends[1])) / 2;
        let j = near(c, z > 0 ? x => DESC.has(x) : x => ASC.has(x) || isUp(x)); if (j < 0) j = at(c); for (let k = i; k < e; k++) st[k][3] = j;
      }
      i = e;
    }
    // хвост, вернувшийся в строку, не должен прыгать через букву
    for (let i = 1; i < st.length; i++) if (Math.abs(st[i][3] - st[i - 1][3]) > 1) st[i][3] = st[i - 1][3] + Math.sign(st[i][3] - st[i - 1][3]);
    // короткие обрывки в 1–2 точки отдаём соседям
    for (let i = 0; i < st.length;) { let e = i; while (e < st.length && st[e][3] === st[i][3]) e++; if (e - i < 3 && i > 0 && e < st.length && st[i - 1][3] === st[e][3]) for (let k = i; k < e; k++) st[k][3] = st[i - 1][3]; i = e; }
  }
  return s;
}

const LOOPED = new Set('eеaаoоdbpgqяюбвОO0689ъьы'.split(''));
/** Есть ли у буквы замкнутая петля (рисуем буквы крупными точками и ищем дырку). */
function hasLoop(s, k) {
  const P = s.strokes.map(l => l.filter(p => p[3] === k)).filter(l => l.length > 1); if (!P.length) return false;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const l of P) for (const p of l) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  const Q = 13, w = Math.ceil((x1 - x0) * Q) + 6, h = Math.ceil((y1 - y0) * Q) + 6, m = new Uint8Array(w * h);
  for (const l of P) for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * Q * 2) + 1; for (let j = 0; j <= n; j++) { const x = Math.round((a[0] + (b[0] - a[0]) * j / n - x0) * Q) + 2, y = Math.round((a[1] + (b[1] - a[1]) * j / n - y0) * Q) + 2; m[y * w + x] = m[y * w + x + 1] = m[(y + 1) * w + x] = 1; } }
  const st = [0]; m[0] = 2; while (st.length) { const p = st.pop(), x = p % w; for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < w * h && !m[q]) { m[q] = 2; st.push(q); } }
  let n = 0; for (const v of m) if (!v) n++; return n >= 3;
}

/** Насколько каждая буква образца похожа на типичную: 0 — обычная, 1 и больше — странная. */
export function quality(samples, M = buildModel(samples)) {
  const all = {};
  for (const s of samples) {
    const C = columns(s.strokes, s.slant);
    s.q = [...s.text].map((c, i) => {
      const m = M[c]; if (!m?.t) return .4; const a = Math.round((s.cuts[i] - C.x0) * R), b = Math.max(a + 1, Math.round((s.cuts[i + 1] - C.x0) * R)), v = seg(C.F, Math.max(0, a), b);
      let e = 0; for (let k = 0; k < v.length; k++) e += Math.min(9, (v[k] - m.t[k]) ** 2); e += (Math.log((b - a) / R / m.w) / .25) ** 2 * 2; (all[c] ??= []).push(e); return e;
    });
  }
  for (const c in all) all[c].sort((a, b) => a - b);
  for (const s of samples) s.q = s.q.map((e, i) => { const c = [...s.text][i], g = all[c]; return g ? Math.round(Math.min(2, g.indexOf(e) / g.length) * 100) / 100 : e; });
  for (const s of samples) [...s.text].forEach((c, i) => { if (LOOPED.has(c) && !hasLoop(s, i)) s.q[i] = Math.round((s.q[i] + .7) * 100) / 100; });
}

/** Буквы без хвостика, написанные на экране чуть выше или ниже строки, ставим ровно на строку. */
const SITS = /^[абвгеёжийклмнопстхчшъыьэюяАБВГЕЁЖЗИЙКЛМНОПРСТУФХЧШЪЫЬЭЮЯabcdehiklmnorstuvwxA-IK-PR-Z0-9]$/;
export function seat(s) {
  if (s.src !== 'screen' || !SITS.test(s.text)) return s; const b = Math.max(...s.strokes.flat().map(p => p[1])); if (Math.abs(b) < .02 || Math.abs(b) > .6) return s;
  for (const l of s.strokes) for (const p of l) p[1] = Math.round((p[1] - b) * 1e3) / 1e3; s.cuts = s.cuts.map(u => u - b * s.slant); return s;
}

const MID = /^[авгежиклмнопрстухцчшщъыьэюяacemnopqrsuvwxyz]$/, script = s => (/[а-яё]/i.test(s.text) ? 'r' : /[a-z]/i.test(s.text) ? 'e' : 'o');
const solo = s => s.src === 'screen' && [...s.text].length === 1;
/** Настоящий наклон письма: куда смотрят движения пера вниз. */
export function leanOf(samples) {
  const v = []; let sum = 0; for (const s of samples) for (const l of s.strokes) for (let i = 1; i < l.length; i++) { const dx = l[i][0] - l[i - 1][0], dy = l[i][1] - l[i - 1][1]; if (dy > Math.abs(dx) * 1.1) { v.push([-dx / dy, dy]); sum += dy; } }
  if (sum < 1) return null; v.sort((a, b) => a[0] - b[0]); let c = 0; for (const [k, w] of v) if ((c += w) >= sum / 2) return Math.round(Math.max(0, Math.min(.8, k)) * 100) / 100; return null;
}
/** Привычки руки на экране: наклон каждого языка и высота строчных. */
export function habits(samples) {
  const S = samples.filter(s => !s.off && solo(s)), lean = {}, h = []; for (const k of ['r', 'e', 'o']) { const g = S.filter(s => script(s) === k); lean[k] = g.length >= 8 ? leanOf(g) : null; }
  for (const s of S) if (MID.test(s.text)) h.push(-Math.min(...s.strokes.flat().map(p => p[1]))); h.sort((a, b) => a - b);
  return { lean, xh: h.length >= 8 ? Math.max(.6, Math.min(1.5, h[h.length >> 1])) : 1 };
}
export const screenSlant = (text, samples) => habits(samples).lean[script({ text })] ?? slantOf(text);
/** Готовит написанное на экране к работе; сами образцы не меняются. size — привести строчные к высоте 1, как у образцов с фото. */
export function tune(samples, size = true) {
  const H = habits(samples), k = size ? 1 / H.xh : 1;
  return samples.map(s => {
    if (s.src !== 'screen') return s; if (!solo(s)) return k === 1 ? s : { ...s, strokes: s.strokes.map(l => l.map(p => [p[0] * k, p[1] * k, p[2], p[3]])), cuts: s.cuts.map(u => u * k) };
    const slant = H.lean[script(s)] ?? s.slant, b = Math.max(...s.strokes.flat().map(p => p[1])), up = /[\p{L}\d]/u.test(s.text) && b < 0 && b > -.6 ? b : 0; // буква повисла над строкой
    const strokes = s.strokes.map(l => l.map(p => [p[0] * k, (p[1] - up) * k, p[2], p[3]])), all = strokes.flat(), body = all.filter(p => p[1] < .3), u = (body.length ? body : all).map(p => p[0] + p[1] * slant), m = isCyr(s.text) ? .05 : .1;
    return { ...s, slant, strokes, cuts: [Math.min(...u) - m, Math.max(...u) + m] };
  });
}
