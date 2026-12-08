// Текст с простой разметкой -> слова на страницах (координаты в миллиметрах).
import { rng, noise1, hash, bbox } from './util.js';
import { layoutMath } from './math.js';
import { seg } from './shapes.js';

export const STYLE = { size: 2.6, line: 10, wordGap: 5, letter: 1, vary: .5, clear: .6, wobble: .4, slope: .3, ragged: .5, fatigue: .2, typos: 0, hyph: true, indent: 12, headCenter: true, color: '#22349a', pen: 'ball', width: .42, seed: 1 };

const V = 'аеёиоуыэюя', hasV = s => /[аеёиоуыэюя]/.test(s);
/** Возможные места переноса русского слова; у слов с дефисом — по дефису. */
export function hyphens(w) {
  const l = w.toLowerCase(), o = [];
  if (!/^[^а-яё]*[а-яё]+[^а-яё]*$/.test(l)) { for (let i = 2; i < l.length - 1; i++) if (l[i - 1] === '-') o.push(i); return o; }
  const a = l.search(/[а-яё]/), b = l.length - [...l].reverse().findIndex(c => /[а-яё]/.test(c)), v = i => V.includes(l[i]);
  for (let i = a + 2; i <= b - 2; i++) {
    if ('ьъйы'.includes(l[i]) || !hasV(l.slice(a, i)) || !hasV(l.slice(i, b))) continue;
    if ('ьъй'.includes(l[i - 1])) o.push(i);
    else if (v(i - 1) && !v(i) && v(i + 1)) o.push(i);
    else if (!v(i - 1) && !v(i) && v(i - 2) && (v(i + 1) || v(i + 2))) o.push(i);
  }
  return o;
}

/** base — место строки s в документе: у каждого слова остаются его границы a..b. */
export function parseInline(s, base = 0) {
  const out = []; let u = false, x = false, glue = false;
  for (const m of s.matchAll(/\$([^$]+)\$|(__)|(~~)|\[\[(.+?)\]\]|(\s+)|((?:(?!__|~~|\[\[)[^\s$])+)|(.)/gu)) {
    if (m[5]) { glue = false; continue; } if (m[2]) { u = !u; continue; } if (m[3]) { x = !x; continue; }
    const a = base + m.index, b = a + m[0].length; out.push(m[1] ? { t: 'math', s: m[1], glue, u, a, b } : { t: 'word', s: m[4] || m[6] || m[7], box: !!m[4], glue, u, x, a, b }); glue = true;
  }
  return out;
}

/** Строка таблицы -> ячейки {s, a}; base — место строки в документе. */
const splitRow = (l, base) => { const o = [], q = l.replace(/\|\s*$/, ''); let d = false, i = q.search(/\S|$/); if (q[i] === '|') i++; let a = i; for (; i <= q.length; i++) { if (q[i] === '$') d = !d; if (i === q.length || (q[i] === '|' && !d)) { const s = q.slice(a, i); o.push({ s: s.trim(), a: base + a + s.search(/\S|$/) }); a = i + 1; } } return o; };
export function parseBlocks(text) {
  const L = text.split('\n'), B = [], P = []; let m, pos = 0; for (const l of L) { P.push(pos); pos += l.length + 1; }
  for (let i = 0; i < L.length; i++) {
    const l = L[i], t = l.trim(), a = P[i], b = a + l.length, tail = s => b - (l.length - l.trimEnd().length) - s.length;
    if (!t) { B.push({ t: 'empty', a, b }); continue; }
    if (t.startsWith('|')) { const rows = [], pos = []; while (i < L.length && L[i].trim().startsWith('|')) { const c = splitRow(L[i], P[i]); if (!c.every(q => /^:?-{2,}:?$/.test(q.s))) { rows.push(c.map(q => q.s)); pos.push(c.map(q => q.a)); } i++; } i--; if (rows.length) B.push({ t: 'table', rows, pos, a, b: P[i] + L[i].length }); continue; }
    if ((m = t.match(/^(#{1,2})\s+(.*)/))) B.push({ t: 'head', lvl: m[1].length, s: m[2], at: tail(m[2]), a, b });
    else if ((m = t.match(/^\$\$(.+)\$\$$/))) B.push({ t: 'math', s: m[1], a, b });
    else if ((m = t.match(/^\[рис:([\w-]+)(?::([\d.]+))?\]$/i))) B.push({ t: 'img', id: m[1], w: +m[2] || 0, a, b });
    else if ((m = t.match(/^\[место:(\d+)\]$/i))) B.push({ t: 'space', n: +m[1], a, b });
    else if (/^\[страница\]$/i.test(t)) B.push({ t: 'page', a, b });
    else if ((m = l.match(/^(\s*)([-•–*]|\d{1,3}[.)]|[a-zа-я]\))\s+(.*)/i))) B.push({ t: 'list', lvl: Math.min(3, Math.floor(m[1].length / 2)), mark: /^[-•–*]$/.test(m[2]) ? '-' : m[2], s: m[3], ma: a + m[1].length, mb: a + m[1].length + m[2].length, at: b - m[3].length, a, b });
    else B.push({ t: 'p', s: t, at: tail(t), a, b });
  }
  return B;
}

/**
 * frame(i) -> {x,y,w,h} область текста страницы i. imgs: {id:{w,h}} — пропорции картинок.
 * Возвращает {pages:[{items, at, hard}], words, src, blocks}; item: {strokes, word, text, box} или {img, x,y,w,h, word, box}.
 * at — с какого знака текста начинается страница, hard — границы строки [страница] перед ней; src[i] — границы слова i;
 * blocks — абзацы, таблицы, картинки: {t, a, b, w0, w1} (слова w0..w1-1). У таблицы слово w0 — сама сетка.
 */
/** Написанное на странице. Линии и рамка считаются, когда понадобятся: в документе на сотни страниц видно две. */
class Ink { constructor(make, word, text) { this.make = make; this.word = word; this.text = text; } get strokes() { return this._s ??= this.make(); } set strokes(v) { this._s = v; } get box() { return this._b ??= bbox(this.strokes); } set box(v) { this._b = v; } }
export function layout(text, W, style, frame, { tweaks = {}, imgs = {}, single = false } = {}) {
  text = text.replace(/\r/g, ''); const S = { ...STYLE, ...style }, words = [], src = [], blocks = [], pages = [{ items: [], at: 0 }], seen = new Map(), opt = { vary: S.vary, clear: S.clear }, marg = noise1(S.seed * 31 + 7);
  let pg = 0, F = frame(0), y = F.y + S.line * .75, lineNo = 0;
  const tired = () => S.fatigue * Math.min(1, lineNo / 60);
  const scale = (g, kx, ky) => g.strokes.map(l => l.map(p => [p[0] * kx, p[1] * ky, p[2]]));

  function compose(tok) { // слово или формула -> {strokes,w,up,dn,i}
    const i = words.length; words.push(tok.s); src.push([tok.a, tok.b]);
    const X = S.size * tok.size, n = (seen.get(tok.s)?.n || 0) + 1, sd = `${S.seed}|${tok.s}|${n}|${tweaks[i]?.seed || 0}`, r = rng(sd);
    if (tok.t === 'math') { seen.set(tok.s, { n }); const g = layoutMath(tok.s, W, hash(sd), { vary: Math.min(.4, S.vary), clear: 1 }); return { i, src: g.strokes, kx: X, ky: X, w: g.w * X, up: g.up * X, dn: g.dn * X, math: true }; }
    const g = W.word(tok.s, hash(sd), { vary: Math.round((S.vary + tired() * .8) * 10) / 10, clear: S.clear, avoid: seen.get(tok.s)?.used }); seen.set(tok.s, { n, used: [...(seen.get(tok.s)?.used || []).slice(-16), ...g.used] });
    const k = X * (1 + r.n() * .14 * S.vary + tired() * .08), kx = k * S.letter, o = { i, key: tok.s + '|' + n, src: g.strokes, kx, ky: k, w: g.w * kx, up: 0, dn: 0 };
    if (S.typos && r() < S.typos * .06 && tok.s.length > 4) { // помарка: начал, зачеркнул, написал заново
      const b = W.word(tok.s.slice(0, 2 + Math.floor(r() * 2)) + 'аеиоу'[Math.floor(r() * 5)], hash(sd + 'x'), opt), bw = b.w * k, st = scale(b, k, k);
      for (let q = 0; q < 2; q++) st.push(seg([-.3 * k, -(.35 + q * .25) * k], [bw + .2 * k, -(.6 + q * .1) * k], r));
      o.src = st.concat(scale(g, kx, k).map(l => l.map(p => [p[0] + bw + X, p[1], p[2]]))); o.kx = o.ky = 1; o.w += bw + X;
    }
    return o;
  }

  /** Разбивает текст на строки заданной ширины. */
  function lines(tokens, width, first = 0, size = 1, hyph = S.hyph) {
    const out = [], r = rng(`${S.seed}|${words.length}|${tokens.length}`), X = S.size * size, Q = tokens.map(t => ({ ...t, size })); let cur;
    const start = ind => { cur = { parts: [], w: ind, up: 0, dn: 0 }; out.push(cur); }; start(first);
    const add = (g, t, sp) => { cur.w += sp; cur.parts.push({ ...g, x: cur.w, t, sp }); cur.w += g.w; cur.up = Math.max(cur.up, g.up); cur.dn = Math.max(cur.dn, g.dn); };
    const bit = (s, { i, key }) => { const g = W.word(s, hash(`${S.seed}|${s}|${key}`), opt); return { i, key, src: g.strokes, kx: X * S.letter, ky: X, w: g.w * X * S.letter, up: 0, dn: 0 }; };
    for (let q = 0; q < Q.length; q++) {
      const t = Q[q], g = t.pre || compose(t), sp = !cur.parts.length ? 0 : t.glue ? S.size * .15 : Math.max(S.size * .7, S.wordGap * (1 + r.n() * .45) * Math.min(1, size)), free = width - cur.w - sp;
      if (g.w <= free) { add(g, t, sp); continue; }
      if (g.w * .93 <= free && !g.math) { const f = free / g.w; add({ ...g, kx: g.kx * f, w: free }, t, sp); continue; } // буквы жмутся к краю
      const plain = t.t === 'word' && !t.box;
      let cuts = plain && (hyph || g.w > width) ? hyphens(t.s) : [];
      if (plain && !cuts.length && g.w > width) cuts = Array.from({ length: t.s.length - 1 }, (_, c) => c + 1);
      const c = cuts.reverse().find(c => { const a = t.s.slice(0, c), p = bit(a.endsWith('-') ? a : a + '-', g); if (p.w > free) return false; add(p, t, sp); return true; });
      if (c) { start(0); const s = t.s.slice(c); Q.splice(q + 1, 0, { ...t, s, glue: false, rest: true, pre: bit(s, g) }); continue; }
      if (cur.parts.length || cur.w) { start(0); Q.splice(q + 1, 0, { ...t, glue: false, pre: g }); continue; }
      if (g.w > width) { const f = width / g.w; add({ ...g, kx: g.kx * f, ky: g.ky * f, w: width, up: g.up * f, dn: g.dn * f }, t, 0); } else add(g, t, 0); // не помещается даже в пустую строку
    }
    return out;
  }

  const newPage = () => { pg++; pages.push({ items: [] }); F = frame(pg); y = F.y + S.line * .75; };
  const need = h => { if (!single && y + h > F.y + F.h + .01 && pages[pg].items.length) newPage(); };
  /** Сколько места сверх обычной строки занимает высокая формула. */
  const extra = (l, k) => [Math.max(0, Math.ceil((l.up - k * .95) / k * 2) / 2) * k, Math.max(0, Math.ceil((l.dn - k * .45) / k * 2) / 2) * k];

  /** Ставит строку на страницу: наклон строки, дрожание, неровное поле. */
  function place(l, x0, width, o = {}) {
    const k = S.line * (o.k || 1), [up, dn] = extra(l, k), r = rng(`${S.seed}L${lineNo}`); if (!o.cell) { need(up + dn); pages[pg].at ??= o.at; } y += up; lineNo++;
    const rag = o.cell || o.center ? 0 : (marg(lineNo * .45) * 2.2 + r.n() * 1.4) * S.ragged, sl = (r.n() * .011 - .002) * S.slope * 2, n = noise1(Math.floor(r() * 1e9)), off = r.n() * .5 * S.wobble;
    const X = x0 + (o.center ? Math.max(0, (width - l.w) / 2) : Math.max(-2.5, Math.min(rag, Math.max(0, width - l.w + 2))));
    l.parts.forEach((p, j) => {
      const px = X + p.x, yy = y + off + n(p.x * .03) * 1.1 * S.wobble + r.n() * .35 * S.wobble - p.x * sl, ink = () => p.src.map(q => q.map(a => [a[0] * p.kx + px, a[1] * p.ky + yy - a[0] * p.kx * sl, a[2]])), st = [], nx = l.parts[j + 1], t = p.t;
      if (t.u) st.push(seg([px - .3, yy + S.size * .5], [px + p.w + (nx?.t.u ? nx.sp : .5), yy + S.size * .45], r));
      if (t.x) st.push(seg([px - .4, yy - S.size * .45], [px + p.w + (nx?.t.x ? nx.sp : .5), yy - S.size * .6], r));
      if (t.box) { const b = bbox(ink().concat(st)), m = 1.2, c = [[b.x0 - m, b.y0 - m], [b.x1 + m, b.y0 - m], [b.x1 + m, b.y1 + m], [b.x0 - m, b.y1 + m]], z = () => r.n() * .5; c.forEach((a, q) => { const e = c[(q + 1) % 4]; st.push(seg([a[0] + z(), a[1] + z()], [e[0] + z(), e[1] + z()], r)); }); }
      pages[pg].items.push(new Ink(() => ink().concat(st), p.i, t.s));
    });
    y += k + dn;
  }

  /** Начало строки в тексте. Хвост перенесённого слова остаётся в тексте прошлой страницы. */
  const lineAt = l => { const t = l.parts[0]?.t; if (!t) return text.length; let a = t.a; if (t.rest) { a = t.b; while (/\s/.test(text[a] || '')) a++; } return a; };
  for (const b of parseBlocks(text)) { const w0 = words.length; block(b); if (words.length > w0) blocks.push({ t: b.t, a: b.a, b: b.b, w0, w1: words.length }); }
  function block(b) {
    if (b.t === 'empty') { if (pages[pg].items.length) y += S.line; return; }
    if (b.t === 'page') { if (!single) { newPage(); pages[pg].at = Math.min(b.b + 1, text.length); pages[pg].hard = [b.a, b.b]; } return; }
    if (b.t === 'space') { need((b.n - 1) * S.line); pages[pg].at ??= b.a; y += b.n * S.line; return; }
    if (b.t === 'table') { table(b); return; }
    if (b.t === 'img') {
      const im = imgs[b.id], i = words.length; words.push('[рис]'); src.push([b.a, b.b]); if (!im) return;
      let w = Math.min(F.w, b.w || F.w * .8), h = w * im.h / im.w; const mx = F.h - S.line; if (!single && h > mx) { w *= mx / h; h = mx; }
      need(h - S.line * .7); pages[pg].at ??= b.a; pages[pg].items.push({ img: b.id, x: F.x + (F.w - w) / 2, y: y - S.line * .7, w, h, word: i, text: '[рис]' }); y += Math.ceil((h + 2) / S.line) * S.line; return;
    }
    const ind = b.t === 'list' ? 5 + b.lvl * 6 : 0, o = {}; let L;
    if (b.t === 'head') { o.center = S.headCenter; L = lines(parseInline(b.s, b.at).map(t => ({ ...t, u: t.u || b.lvl === 1 })), F.w * (o.center ? .9 : 1), 0, b.lvl === 1 ? 1.18 : 1.08, false); }
    else if (b.t === 'math') { o.center = true; L = lines([{ t: 'math', s: b.s, a: b.a, b: b.b }], F.w); }
    else if (b.t === 'list') L = lines([{ t: 'word', s: b.mark, a: b.ma, b: b.mb }, ...parseInline(b.s, b.at)], F.w - ind);
    else L = lines(parseInline(b.s, b.at), F.w, Math.min(S.indent, F.w * .3));
    L.forEach((l, j) => { need(0); place(l, F.x + ind, F.w - ind, { ...o, at: j ? lineAt(l) : b.a }); });
  }

  function table({ rows, pos, a, b }) { // сетка на каждой странице — одна вещь, чтобы её можно было выделить
    const tw = words.length; let grid = []; words.push('[таблица]'); src.push([a, b]); const flush = () => { if (!grid.length) return; const g = grid, i = new Ink(() => g, tw, ''); i.table = true; pages[pg].items.push(i); grid = []; };
    const C = Math.max(...rows.map(r => r.length)), k = .85, kl = S.line * .8, pad = 1.6, sq = Array.from({ length: C }, (_, j) => Math.sqrt(Math.max(3, ...rows.map(r => Math.min(40, (r[j] || '').length))))), sum = sq.reduce((a, b) => a + b, 0), cw = sq.map(v => F.w * v / sum), gap = S.wordGap, r = rng(S.seed * 77 + lineNo);
    S.wordGap = gap * .6; y -= S.line * .6; let fresh = true;
    for (const [ri, row] of rows.entries()) {
      const cells = cw.map((w, j) => lines(parseInline(row[j] || '', pos[ri][j]), Math.max(4, w - 2 * pad), 0, k)), h = Math.max(S.line, ...cells.map(c => c.reduce((s, l) => { const e = extra(l, kl); return s + kl + e[0] + e[1]; }, 0))) + 1.5;
      if (!single && y + h > F.y + F.h + S.line * .4 && (pages[pg].items.length || grid.length)) { flush(); newPage(); y = F.y + 1; fresh = true; } pages[pg].at ??= ri ? text.lastIndexOf('\n', pos[ri][0] - 1) + 1 : a;
      const top = y, it = []; let x = F.x; if (fresh) it.push(seg([F.x, top], [F.x + F.w, top + r.n() * .4], r, .35)); fresh = false;
      for (let j = 0; j <= C; j++) { it.push(seg([x + r.n() * .2, top - .3], [x + r.n() * .2, top + h + r.n() * .4], r, .35)); if (j < C) { y = top + S.line * .72; for (const l of cells[j]) place(l, x + pad, cw[j] - 2 * pad, { cell: true, k: .8 }); x += cw[j]; } }
      it.push(seg([F.x + r.n() * .3, top + h], [F.x + F.w + r.n() * .3, top + h + r.n() * .3], r, .35)); grid.push(...it); y = top + h;
    }
    flush(); S.wordGap = gap; y += S.line * 1.1;
  }

  for (const p of pages) p.at ??= text.length;
  for (const p of pages) for (const it of p.items) { if (it.img) it.box = { x0: it.x, y0: it.y, x1: it.x + it.w, y1: it.y + it.h }; const T = tweaks[it.word]; if (T) applyTweak(it, T); }
  return { pages, words, src, blocks, height: y - S.line * .75 - frame(0).y };
}
export function applyTweak(it, T) {
  if (T.hide) { it.hide = true; return; }
  const b = it.box, cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, s = T.s || 1, c = Math.cos(T.r || 0) * s, q = Math.sin(T.r || 0) * s, dx = T.dx || 0, dy = T.dy || 0;
  if (it.img) { it.x = cx - it.w * s / 2 + dx; it.y = cy - it.h * s / 2 + dy; it.w *= s; it.h *= s; it.box = { x0: it.x, y0: it.y, x1: it.x + it.w, y1: it.y + it.h }; return; }
  it.strokes = it.strokes.map(l => l.map(p => { const x = p[0] - cx, y = p[1] - cy; return [cx + x * c - y * q + dx, cy + x * q + y * c + dy, p[2]]; })); it.box = bbox(it.strokes);
}
/** После правки текста переносит ручные сдвиги на те же слова. */
export function rekey(tweaks, a, b) {
  let p = 0, e = 0; while (p < a.length && p < b.length && a[p] === b[p]) p++;
  while (e < a.length - p && e < b.length - p && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const o = {}; for (const k in tweaks) { const i = +k; if (i < p) o[i] = tweaks[k]; else if (i >= a.length - e) o[i + b.length - a.length] = tweaks[k]; } return o;
}
