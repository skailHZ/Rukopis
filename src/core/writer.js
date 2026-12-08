// Сборка слов из кусков настоящего письма (подбор самых длинных подходящих фрагментов).
import { rng, hash, noise1, bbox } from './util.js';
import { isCyr, isUp, DOTTED, tune } from './align.js';

const LOOK = { 'А': 'A', 'Е': 'E', 'О': 'O', 'С': 'C', 'Т': 'T', 'М': 'M', 'В': 'B', 'К': 'K', 'Н': 'H', 'Х': 'X', A: 'А', B: 'В', C: 'С', E: 'Е', K: 'К', M: 'М', O: 'О', X: 'Х', x: 'х', c: 'с', '0': 'O', '—': '-', '–': '-', '−': '-', '‐': '-', '‑': '-', '’': "'", '‘': "'", '`': "'", '“': '"', '”': '"', '«': '"', '»': '"', '×': 'x', 'Ё': 'Е' };
const GROW = new Set('ИЛМЦШЩЖУХЗЮОСЪЬЫVWXZSUPKJOCM'.split(''));

export class Writer {
  /** fallback(ch) -> образец для буквы, которой нет в почерке */
  constructor(profile, fallback) { this.fallback = fallback; this.load(profile); }
  load(profile) {
    this.profile = profile; this.idx = new Map(); this.cache = new Map(); this.old = new Map(); this.extra = new Map(); this.S = [];
    for (const s of tune(profile.samples)) if (!s.off) this.add(s);
  }
  add(s) {
    const L = [...s.text], links = [];
    for (let i = 0; i < L.length - 1; i++) links.push(linkAt(s, i));
    const o = { s, L, links, n: this.S.length }; this.S.push(o);
    const ink = new Set(s.strokes.flatMap(l => l.map(p => p[3] ?? 0)));
    L.forEach((c, k) => { if (c === ' ' || !ink.has(k)) return; let a = this.idx.get(c); if (!a) this.idx.set(c, a = []); a.push([o, k]); });
    return o;
  }
  has(c) { return this.idx.has(c); }
  /** Образцы для символа; при отсутствии — похожая буква, увеличенная строчная или системный шрифт. */
  cands(c) {
    if (this.idx.has(c)) return this.idx.get(c);
    if (this.extra.has(c)) return this.extra.get(c);
    let r = null;
    if (LOOK[c] && this.idx.has(LOOK[c])) r = this.idx.get(LOOK[c]);
    else if (GROW.has(c) && this.idx.has(c.toLowerCase())) r = this.idx.get(c.toLowerCase()).slice().sort((a, b) => (a[0].s.q?.[a[1]] ?? .3) - (b[0].s.q?.[b[1]] ?? .3)).slice(0, 12).map(([o, k]) => { const t = scaled(pick(o, k), c, 1.65); return this.wrap(t); });
    else { const f = this.fallback?.(c); if (f) r = [this.wrap(f)]; }
    this.extra.set(c, r || []); return r || [];
  }
  wrap(s) { return [{ s, L: [...s.text], links: [], n: -1 }, 0]; }

  /**
   * Пишет слово. seed делает результат повторяемым, avoid — образцы, которых лучше избегать.
   * Возвращает {strokes, w, used} в высотах строчной буквы.
   */
  word(text, seed, o = {}) {
    const key = text + '|' + seed + '|' + (o.vary ?? .5) + '|' + (o.clear ?? .5) + '|' + (o.avoid?.join() ?? ''); const hit = this.cache.get(key) || this.old.get(key); if (hit) { if (!this.cache.has(key)) this.keep(key, hit); return hit; }
    const clear = o.clear ?? .5, r = rng(seed), T = [...text], noise = new Map(), av = new Set(o.avoid || []);
    const nz = s => { let v = noise.get(s); if (v === undefined) noise.set(s, v = r() * .9 + (av.has(s) ? 1.1 : 0)); return v; };
    const C = T.map((c, i) => {
      let a = this.cands(c); if (a.length <= 60) return a;
      const good = [], rest = []; for (const e of a) ((i + 1 < T.length && e[0].L[e[1] + 1] === T[i + 1]) || (i && e[0].L[e[1] - 1] === T[i - 1]) ? good : rest).push(e);
      while (good.length > 70) good.splice(Math.floor(r() * good.length), 1); for (let k = 0; k < 14 && rest.length; k++) good.push(rest.splice(Math.floor(r() * rest.length), 1)[0]); return good;
    });
    let cost = null; const back = [];
    for (let i = 0; i < T.length; i++) {
      if (!C[i].length) { back.push(null); cost = null; continue; }
      const cur = new Float64Array(C[i].length), bk = new Int32Array(C[i].length).fill(-1);
      const P = cost && C[i - 1], n = P ? P.length : 0, cyr = cost && isCyr(T[i - 1]) && isCyr(T[i]), ay = new Float64Array(n), ab = new Float64Array(n); // ay — высота соединения слева (NaN: его нет)
      for (let q = 0; q < n; q++) { const [o1, k1] = P[q], l = o1.links[k1]; ay[q] = l ? l.y : NaN; ab[q] = cost[q] + (o1.L[k1 + 1] === T[i] ? -.3 : 0); }
      C[i].forEach(([o2, k], j) => {
        let v = nz(o2.n) * .5 + ((o2.s.q?.[k] ?? .3) ** 2) * clear * 2.4 + (i === 0 && k ? .35 : 0) + (i === T.length - 1 && k !== o2.L.length - 1 ? .25 : 0);
        if (cost) {
          let b = 1e9; const lb = k > 0 ? o2.links[k - 1] : null, by = lb ? lb.y : 0, base = 1 + (k > 0 && o2.L[k - 1] === T[i - 1] ? -.3 : 0), one = cyr ? 1 : .5, none = cyr ? .6 : 0;
          for (let q = 0; q < n; q++) { // цена стыка двух кусков: высота соединения и знакомое соседство
            const y = ay[q], has = y === y; let t = ab[q] + base + (has && lb ? Math.abs(y - by) * 2.2 : has || lb ? one : none);
            if (t >= b && cost[q] >= b) continue; if (P[q][0] === o2 && P[q][1] + 1 === k) t = cost[q];
            if (t < b) { b = t; bk[j] = q; }
          } v += b;
        } cur[j] = v;
      }); cost = cur; back.push(bk);
    }
    // обратный ход
    const path = new Array(T.length); let j = -1;
    for (let i = T.length - 1; i >= 0; i--) {
      if (!back[i]) { j = -1; continue; }
      if (j < 0) { if (i === T.length - 1 || !back[i + 1]) { if (i === T.length - 1) { j = 0; for (let q = 1; q < cost.length; q++) if (cost[q] < cost[j]) j = q; } else j = Math.floor(r() * C[i].length); } }
      path[i] = C[i][j]; j = back[i][j];
    }
    const res = this.build(T, path, r, o); this.keep(key, res); return res;
  }

  /** Два поколения: недавние слова не выпадают все разом, иначе большой документ каждый раз собирался бы заново. */
  keep(key, v) { this.cache.set(key, v); if (this.cache.size > 25000) { this.old = this.cache; this.cache = new Map(); } }

  build(T, path, r, o) {
    const runs = []; // непрерывные куски одного образца
    for (let i = 0; i < T.length; i++) {
      const p = path[i]; if (!p) continue; const l = runs[runs.length - 1];
      if (l && l.o === p[0] && l.k1 + 1 === p[1] && l.i1 === i - 1) { l.k1 = p[1]; l.i1 = i; } else runs.push({ o: p[0], k0: p[1], k1: p[1], i0: i, i1: i });
    }
    let cur = 0, prev = null, out = []; const used = runs.map(q => q.o.n), v = o.vary ?? .5;
    for (const q of runs) {
      const s = q.o.s, k = 1 + r.n() * .05 * v * 2, dx = -s.cuts[q.k0];
      const pieces = cutOut(s, q.k0, q.k1).map(l => l.map(p => [(p[0] + dx) * k + cur, p[1] * k, p[2]]));
      const w = (s.cuts[q.k1 + 1] - s.cuts[q.k0]) * k, sl = s.slant, cyr = isCyr(T[q.i0]), solo = q.o.L.length === 1;
      const B = { pieces, sl, left: side(pieces, cur, sl, -1), lk: q.k0 > 0 && !!q.o.links[q.k0 - 1] };
      if (prev && (solo || prev.solo)) { // буква, написанная отдельно: ставим на глаз и соединяем, только если так повела бы рука
        const A = prev, both = A.cyr && cyr, a = both && A.low ? tail(A.raw, A.sl, A.solo) : null, b0 = a && !TOUCH.has(T[q.i0]) && !OPEN.has(T[q.i0]) ? head(pieces, sl, solo) : null, b = b0 && b0.p[1] > a.p[1] - .45 ? b0 : null; // к высокому началу линию не тянем: у самой палочки она замкнулась бы в лишнюю петлю, хвостик дотягиваем до палочки
        const d = fit(A.raw, pieces, (A.sl + sl) / 2, a ? (b ? .1 : b0 ? .2 : OPEN.has(T[q.i0]) ? .1 : .02) : both ? (A.low ? .2 : .27) : .31, isUp(T[q.i0]) && isUp(T[q.i0 - 1] || '')); for (const l of pieces) for (const p of l) p[0] += d; cur += d;
        B.raw = copy(pieces); if (b) link(A.pieces, a, b, out); else if (b0) reach(A.pieces, a, .19);
      } else if (prev) {
        const A = prev, both = A.cyr && cyr, gap = both ? (A.rk && B.lk ? 0 : .04) : .12;
        if (gap) { for (const l of pieces) for (const p of l) p[0] += gap; cur += gap; }
        const a = side(A.pieces, cur - gap, A.sl, 1), b = side(pieces, cur, sl, -1);
        if (both && a && b && A.low && a.d < (A.rk ? .2 : .55) && b.d < (B.lk ? .2 : .5)) join(a, b, out, sl, A.rk && B.lk);
      }
      out.push(...pieces); cur += w;
      prev = { pieces: out.slice(-pieces.length), raw: B.raw || copy(pieces), solo, sl, cyr, rk: !!q.o.links[q.k1], low: !/[А-ЯЁ]/.test(T[q.i1]) || !!q.o.links[q.k1] };
    }
    // живое искажение: плавные сдвиги всего слова, чтобы повторов не было даже у одинаковых кусков
    out = out.filter(l => l.length);
    const n1 = noise1(Math.floor(r() * 1e9)), n2 = noise1(Math.floor(r() * 1e9)), n3 = noise1(Math.floor(r() * 1e9)), sh = r.n() * .07 * v, a = .16 * v;
    for (const l of out) for (const p of l) { const x = p[0], y = p[1]; p[0] = x - y * sh + n1(x * .8 + y * .5) * a * .7; p[1] = y * (1 + n3(x * .5) * .12 * v) + n2(x * .7 + y * .35) * a * .6; }
    return { strokes: out, w: cur, used };
  }
}

function linkAt(s, i) { // где линия переходит из буквы i в i+1
  for (const st of s.strokes) for (let k = 1; k < st.length; k++) { const a = st[k - 1][3], b = st[k][3]; if ((a === i && b === i + 1) || (a === i + 1 && b === i)) { const y = (st[k][1] + st[k - 1][1]) / 2; if (y > -1.3 && y < .4) return { y }; } }
  return null;
}
export function cutOut(s, k0, k1) {
  const out = []; for (const st of s.strokes) { let c = null; for (const p of st) { const i = p[3] ?? 0; if (i >= k0 && i <= k1) { if (!c) out.push(c = []); c.push(p); } else c = null; } }
  // обрывки и точки оставляем только там, где они бывают: й, ё, i, знаки
  const L = [...s.text].slice(k0, k1 + 1), dots = L.map((c, i) => [i + k0, DOTTED.has(c) || !/[\p{L}\d]/u.test(c)]).filter(e => e[1]).map(e => e[0]);
  return out.filter(l => { if (dots.includes(l[0][3] ?? 0)) return true; let d = 0; for (let i = 1; i < l.length; i++) d += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); return d > .22; });
}
function pick(o, k) { return { text: o.L[k], slant: o.s.slant, strokes: cutOut(o.s, k, k).map(l => l.map(p => [p[0], p[1], p[2], 0])), cuts: [o.s.cuts[k], o.s.cuts[k + 1]] }; }
function scaled(s, c, f) { const b = bbox(s.strokes), u = Math.min(0, b.y0) < -1.3 ? 1.2 : f; return { ...s, text: c, strokes: s.strokes.map(l => l.map(p => [p[0] * u * .85, p[1] * (p[1] > 0 ? 1 : u), p[2], 0])), cuts: s.cuts.map(x => x * u * .85) }; }
/** Конец линии, ближайший к границе u=x: {l линия, e конец, d расстояние} */
function side(pieces, x, sl, dir) {
  let best = null;
  for (const l of pieces) { if (l.length < 2) continue; for (const e of [0, 1]) { const p = l[e ? l.length - 1 : 0]; if (p[1] < -1.15 || p[1] > .35) continue; const d = Math.abs(p[0] + p[1] * sl - x); if (!best || d < best.d) best = { l, e, d, p }; } }
  return best;
}
const copy = P => P.map(l => l.map(p => p.slice())), TOUCH = new Set('абдосф'.split('')), OPEN = new Set('хжэз'.split('')); // к овалу подводят линию сбоку, в начало не попадают
const span = (P, sl, top = -1.05) => { let a = 1e9, b = -1e9; for (const l of P) for (const p of l) if (p[1] > top && p[1] < .15) { const u = p[0] + p[1] * sl; a = Math.min(a, u); b = Math.max(b, u); } return a < 1e8 ? [a, b] : null; };
/** Хвостик, которым буква уходит вправо. */
function tail(P, sl, solo) {
  const s = span(P, sl); let r = null; if (!s) return null;
  P.forEach((l, i) => { if (l.length < 3) return; for (const e of solo ? [1] : [1, 0]) { const n = l.length, p = l[e ? n - 1 : 0], q = l[e ? Math.max(0, n - 4) : Math.min(n - 1, 3)], d = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1; if (p[1] < -.85 || p[1] > .3 || p[0] + p[1] * sl < s[1] - .15 || (p[0] - q[0]) / d < .3) continue; if (!r || p[0] > r.p[0]) r = { i, e, p }; } }); return r;
}
/** Начало буквы у её левого края. */
function head(P, sl, solo) {
  const s = span(P, sl); let r = null; if (!s) return null;
  P.forEach((l, i) => { if (l.length < 3) return; for (const e of solo ? [0] : [0, 1]) { const p = l[e ? l.length - 1 : 0]; if (p[1] < -1.25 || p[1] > .3 || p[0] + p[1] * sl > s[0] + .2) continue; if (!r || p[0] < r.p[0]) r = { l, i, e, p }; } }); return r;
}
/** На сколько сдвинуть B, чтобы просвет между буквами на одной высоте был gap. */
function fit(A, B, sl, gap, caps) {
  const N = 48, R = new Float64Array(N).fill(-1e9), L = new Float64Array(N).fill(1e9), put = (P, f) => { for (const l of P) for (let i = 0; i < l.length; i++) { const a = l[Math.max(0, i - 1)], b = l[i], n = Math.ceil(Math.abs(b[1] - a[1]) * 20) + 1; for (let j = 0; j <= n; j++) { const y = a[1] + (b[1] - a[1]) * j / n, c = Math.round((y + 2.8) * 10); if (c >= 0 && c < N) f(c, a[0] + (b[0] - a[0]) * j / n); } } };
  put(A, (c, x) => { for (let k = Math.max(0, c - 1); k <= Math.min(N - 1, c + 1); k++) R[k] = Math.max(R[k], x); }); put(B, (c, x) => { L[c] = Math.min(L[c], x); });
  let m = 1e9; for (let c = 0; c < N; c++) if (R[c] > -1e8 && L[c] < 1e8) m = Math.min(m, L[c] - R[c]);
  const a = span(A, sl, caps ? -9 : -1.05), b = span(B, sl, caps ? -9 : -1.05), all = P => P.flat().map(p => p[0] + p[1] * sl), over = a && b ? b[0] - a[1] + (caps ? .05 : .18) : Math.min(...all(B)) - Math.max(...all(A)) + .05; // буква не заезжает под соседнюю слишком далеко
  return gap - Math.min(m, over + gap * .5);
}
const lineOf = (P, a) => P.find(l => l.length && (q => Math.hypot(q[0] - a.p[0], q[1] - a.p[1]) < 1e-6)(l[a.e ? l.length - 1 : 0]));
function reach(P, a, d) { const l = lineOf(P, a), p = a.p; if (l) for (const k of [.5, 1]) l[a.e ? 'push' : 'unshift']([p[0] + d * k, p[1] - d * .45 * k * k, p[2]]); }
function link(P, a, b, out) {
  const l = lineOf(P, a); if (!l || l === b.l) return;
  const A = a.p, B = b.l[b.e ? b.l.length - 1 : 0], L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (L > 1.3 || B[0] < A[0] - .15) return;
  const dir = (l, e) => { const n = l.length, p = l[e ? n - 1 : 0], q = l[e ? Math.max(0, n - 4) : Math.min(n - 1, 3)], m = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1; return [(p[0] - q[0]) / m, (p[1] - q[1]) / m]; };
  const ta = dir(l, a.e), to = [(A[0] - B[0]) / (L || 1), (A[1] - B[1]) / (L || 1)], t0 = dir(b.l, b.e), tb = t0[0] * to[0] + t0[1] * to[1] > .5 ? t0 : to, m = L * .33, c = [];
  if (L > .03) for (let i = 1; i < 8; i++) { const t = i / 8, u = 1 - t; c.push([0, 1].map(j => u * u * u * A[j] + 3 * u * u * t * (A[j] + ta[j] * m) + 3 * u * t * t * (B[j] + tb[j] * m) + t * t * t * B[j]).concat((A[2] * u + B[2] * t) * .92)); }
  const all = (a.e ? l : l.slice().reverse()).concat(c, b.e ? b.l.slice().reverse() : b.l); b.l.length = 0; b.l.push(...all); const i = out.indexOf(l); if (i >= 0) out.splice(i, 1);
}
function shift(l, e, dx, dy, R = .7) { let d = 0; const n = l.length; for (let i = 0; i < n; i++) { const p = l[e ? n - 1 - i : i]; if (i) { const q = l[e ? n - i : i - 1]; d += Math.hypot(p[0] - q.ox, p[1] - q.oy); } p.ox = p[0]; p.oy = p[1]; const t = Math.max(0, 1 - d / R), k = t * t * (3 - 2 * t); p[0] += dx * k; p[1] += dy * k; if (d > R) break; } }
function join(a, b, out, sl, tight) {
  const pa = a.p.slice(), pb = b.p.slice(), dx = pb[0] - pa[0], dy = pb[1] - pa[1]; if (a.l === b.l) return;
  const k = tight ? .5 : Math.abs(dy) > .5 ? .2 : .12; shift(a.l, a.e, dx * k, dy * k); shift(b.l, b.e, -dx * k, -dy * k);
  const A = a.l[a.e ? a.l.length - 1 : 0], B = b.l[b.e ? b.l.length - 1 : 0], L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (L < .02) return glue();
  if (L > 1.1) return;
  const tan = (l, e) => { const n = l.length, p = l[e ? n - 1 : 0], q = l[e ? Math.max(0, n - 4) : Math.min(n - 1, 3)], m = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1; return [(p[0] - q[0]) / m, (p[1] - q[1]) / m]; };
  const ta = tan(a.l, a.e), tb = tan(b.l, b.e), m = L * .38, c = [];
  for (let i = 1; i < 8; i++) { const t = i / 8, u = 1 - t; c.push([0, 1].map(j => u * u * u * A[j] + 3 * u * u * t * (A[j] + ta[j] * m) + 3 * u * t * t * (B[j] + tb[j] * m) + t * t * t * B[j]).concat((A[2] * u + B[2] * t) * .92)); }
  return glue(c);
  function glue(mid = []) { // одна непрерывная линия пера
    const first = a.e ? a.l : a.l.slice().reverse(), second = b.e ? b.l.slice().reverse() : b.l.slice();
    const all = first.concat(mid, second); b.l.length = 0; b.l.push(...all); const i = out.indexOf(a.l); if (i >= 0) out.splice(i, 1); else a.l.length = 0;
  }
}
