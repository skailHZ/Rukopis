// Формулы в записи, похожей на LaTeX, -> рукописные линии. Единица — высота строчной буквы.
import { rng, bbox } from './util.js';
const CMD = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω', sum: '∑', prod: '∏', int: '∫', cdot: '·', times: '×', div: '÷', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', pm: '±', infty: '∞', to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒', partial: '∂', nabla: '∇', in: '∈', ldots: '…', dots: '…', cdots: '…', circ: '°', '%': '%', '{': '{', '}': '}', '|': '|', '_': '_', '#': '#', '&': '&' };
const REL = new Set('=<>≤≥≠≈→←⇒∈'.split('')), BIN = new Set('+−×·÷±'.split('')), BIG = new Set('∑∏∫'.split(''));

export function parseMath(src) {
  const T = src.match(/\\[a-zA-Z]+|\\.|\s+|[^\s]/gu) || []; let i = 0;
  const skip = () => { while (/^\s/.test(T[i] || '')) i++; };
  const arg = () => { skip(); if (T[i] === '{') { i++; const r = row('}'); i++; return r; } return atom() || { t: 'row', a: [] }; };
  const raw = () => { skip(); if (T[i] !== '{') return T[i++] || ''; let d = 1, s = ''; i++; while (i < T.length) { if (T[i] === '{') d++; if (T[i] === '}' && !--d) break; s += T[i++]; } i++; return s; };
  function atom() {
    const t = T[i++]; if (t === undefined) return null; if (/^\s/.test(t)) return { t: 'sp' }; if (t === '{') { const r = row('}'); i++; return r; }
    if (t[0] === '\\' && t.length > 1) {
      const c = t.slice(1);
      if (c === 'frac' || c === 'dfrac') return { t: 'frac', n: arg(), d: arg() };
      if (c === 'sqrt') { let k = null; if (T[i] === '[') { i++; k = row(']'); i++; } return { t: 'sqrt', k, a: arg() }; }
      if (c === 'text' || c === 'mathrm' || c === 'operatorname') return { t: 'txt', s: raw() };
      if (['vec', 'overline', 'bar', 'hat', 'dot', 'tilde'].includes(c)) return { t: 'acc', k: c, a: arg() };
      if (c === 'matrix' || c === 'cases') return { t: 'mat', rows: raw().split(/\\\\/).map(r => r.split('&').map(x => parseMath(x))), open: c === 'cases' };
      if (c === 'left' || c === 'right') { if (T[i] === '.') i++; return { t: 'row', a: [], skip: true }; }
      if (['quad', ',', ';', ' ', '!'].includes(c)) return { t: 'gap' };
      return CMD[c] ? { t: 'ch', c: CMD[c] } : { t: 'txt', s: c };
    }
    return { t: 'ch', c: t === '-' ? '−' : t === '*' ? '·' : t };
  }
  function row(end) {
    const a = [];
    while (i < T.length && T[i] !== end) {
      if (T[i] === '^' || T[i] === '_') { const k = T[i++], v = arg(); let b = a[a.length - 1]; if (!b || b.t !== 'scr' || b[k]) { b = { t: 'scr', b: a.pop() || { t: 'row', a: [] } }; a.push(b); } b[k] = v; continue; }
      const x = atom(); if (x && x.t !== 'sp' && !x.skip) a.push(x);
    }
    const out = []; // цифры подряд — одним числом
    for (const x of a) {
      const l = out[out.length - 1];
      if (x.t === 'ch' && /[\d.,]/.test(x.c) && l?.t === 'num') l.s += x.c;
      else if (x.t === 'ch' && /\d/.test(x.c)) out.push({ t: 'num', s: x.c });
      else if (x.t === 'scr' && x.b.t === 'ch' && /\d/.test(x.b.c) && l?.t === 'num') { x.b = { t: 'num', s: l.s + x.b.c }; out[out.length - 1] = x; }
      else out.push(x);
    }
    return { t: 'row', a: out };
  }
  return row(null);
}

/** W — Writer. Возвращает {strokes,w,up,dn}: ширина, высота над и под линией строки. */
export function layoutMath(src, W, seed, o = {}) {
  const r = rng(seed); let k = 0;
  const E = () => ({ s: [], w: 0, up: .9, dn: .1 });
  const put = (A, B, x, y, m = 1) => { for (const l of B.s) A.s.push(l.map(p => [p[0] * m + x, p[1] * m + y, p[2]])); A.up = Math.max(A.up, B.up * m - y); A.dn = Math.max(A.dn, B.dn * m + y); return A; };
  const word = t => { let x = 0; const A = E(); for (const q of t.split(/\s+/).filter(Boolean)) { const g = W.word(q, `${seed}#${k++}`, o), b = bbox(g.strokes); put(A, { s: g.strokes, up: Math.max(.9, -b.y0), dn: Math.max(.05, b.y1) }, x, 0); x += Math.max(g.w, b.x1) + .05; A.w = x; x += .8; } return A; };
  const bar = (x0, x1, y) => { const n = Math.max(3, Math.ceil((x1 - x0) / .4)), a = r.n() * .05, l = []; for (let i = 0; i <= n; i++) l.push([x0 + (x1 - x0) * i / n, y + a * Math.sin(i / n * 3) + r.n() * .012 - .03 * i / n, 1]); return l; };
  const seg = p => { const l = []; for (let i = 0; i < p.length - 1; i++) { const a = p[i], b = p[i + 1], n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / .3)); for (let j = 0; j < n; j++) l.push([a[0] + (b[0] - a[0]) * j / n + r.n() * .015, a[1] + (b[1] - a[1]) * j / n + r.n() * .015, 1]); } l.push([...p[p.length - 1], 1]); return l; };
  const stretch = (g, h, dn) => { const b = bbox(g.s), f = h / (b.y1 - b.y0 || 1), q = Math.min(1.5, Math.sqrt(f)); return { s: g.s.map(l => l.map(p => [p[0] * q, (p[1] - b.y1) * f + dn, p[2]])), w: g.w * q, up: h - dn, dn }; };
  function go(n) {
    switch (n.t) {
      case 'num': case 'txt': return word(n.s);
      case 'gap': return { s: [], w: .7, up: .5, dn: 0 };
      case 'ch': { const g = word(n.c), p = REL.has(n.c) ? .4 : BIN.has(n.c) ? .28 : 0; return p ? { ...g, s: g.s.map(l => l.map(q => [q[0] + p, q[1], q[2]])), w: g.w + 2 * p } : g; }
      case 'row': {
        const A = E(), it = n.a.map(go), st = []; let x = 0;
        n.a.forEach((e, i) => { // скобки растут под содержимое
          const c = e.t === 'ch' ? e.c : e.t === 'scr' && e.b.t === 'ch' ? e.b.c : ''; if (!c) return;
          if ('([{'.includes(c)) st.push(i);
          else if (')]}'.includes(c) && st.length) {
            const a = st.pop(), m = it.slice(a + 1, i), u = Math.max(1.2, ...m.map(q => q.up)), d = Math.max(.2, ...m.map(q => q.dn)); if (u + d <= 2.6) return;
            it[a] = stretch(word(n.a[a].c), u + d, d); const close = stretch(word(c), u + d, d);
            if (e.t === 'ch') it[i] = close; else { const B = put(E(), close, 0, 0); B.w = close.w; if (e['^']) { const q = go(e['^']); put(B, q, close.w, -u + .4, .62); B.w += q.w * .62; } if (e._) put(B, go(e._), close.w, d, .62); it[i] = B; }
          }
        });
        it.forEach(g => { put(A, g, x, r.n() * .04); x += g.w + .1; }); A.w = x; return A;
      }
      case 'frac': { const a = go(n.n), b = go(n.d), m = .86, w = Math.max(a.w, b.w) * m + .5, A = E(); put(A, a, (w - a.w * m) / 2, -.78 - a.dn * m, m); put(A, b, (w - b.w * m) / 2, -.15 + b.up * m, m); A.s.push(bar(0, w, -.47)); A.w = w + .25; return A; }
      case 'sqrt': { const a = go(n.a), h = a.up + .35, A = E(), x = .95; put(A, a, x, 0); A.s.push(seg([[-.02, -.55], [.2, -.75], [.5, a.dn], [.85, -h], [x + a.w + .1, -h - .06]])); A.up = h + .1; if (n.k) put(A, go(n.k), 0, -1, .5); A.w = x + a.w + .25; return A; }
      case 'scr': {
        const b = go(n.b), A = E(), big = n.b.t === 'ch' && BIG.has(n.b.c), lim = n.b.t === 'txt' && n.b.s === 'lim', m = .62, u = n['^'] && go(n['^']), d = n._ && go(n._);
        if ((big && n.b.c !== '∫') || lim) { const w = Math.max(b.w, (u?.w || 0) * m, (d?.w || 0) * m); put(A, b, (w - b.w) / 2, 0); if (u) put(A, u, (w - u.w * m) / 2, -b.up - .25 - u.dn * m, m); if (d) put(A, d, (w - d.w * m) / 2, b.dn + .3 + d.up * m, m); A.w = w + .2; return A; }
        put(A, b, 0, 0); let w = b.w;
        if (u) { put(A, u, b.w + .02, big ? -b.up + .5 : -Math.max(.85, b.up - .55), m); w = Math.max(w, b.w + u.w * m); }
        if (d) { put(A, d, b.w - .05, Math.max(.35, b.dn + (big ? 0 : .2)), m); w = Math.max(w, b.w + d.w * m); } A.w = w + .08; return A;
      }
      case 'acc': { const a = go(n.a), y = -a.up - .25, A = put(E(), a, 0, 0); A.w = a.w; if (n.k === 'dot') A.s.push([[a.w / 2, y, 1.1]]); else if (n.k === 'hat') A.s.push(seg([[a.w * .2, y], [a.w * .5, y - .3], [a.w * .85, y]])); else { A.s.push(bar(0, a.w, y)); if (n.k === 'vec') A.s.push(seg([[a.w - .25, y - .2], [a.w, y], [a.w - .25, y + .2]])); } A.up += .55; return A; }
      case 'mat': {
        const g = n.rows.map(q => q.map(go)), C = Math.max(...g.map(q => q.length)), cw = Array.from({ length: C }, (_, j) => Math.max(...g.map(q => q[j]?.w || 0))), H = g.map(q => [Math.max(...q.map(e => e.up)), Math.max(...q.map(e => e.dn))]), T = H.reduce((s, h) => s + h[0] + h[1] + .5, -.5), A = E(), x0 = .8, d = T / 2 - .3; let y = -.5 - T / 2;
        g.forEach((q, i) => { y += H[i][0]; let x = x0; q.forEach((e, j) => { put(A, e, x, y); x += cw[j] + .9; }); y += H[i][1] + .5; });
        const w = x0 + cw.reduce((a, b) => a + b + .9, -.9); put(A, stretch(word(n.open ? '{' : '('), T + .4, d), 0, 0); if (!n.open) put(A, stretch(word(')'), T + .4, d), w + .1, 0); A.w = w + (n.open ? .2 : 1); return A;
      }
    }
    return E();
  }
  const g = go(parseMath(src)); return { strokes: g.s.filter(l => l.length), w: g.w, up: g.up, dn: g.dn };
}
