// Перевод фотографии рукописного текста в линии пера. Работает с {data,w,h} (RGBA) без DOM.

/** Скользящее среднее по квадрату (2r+1) через интегральное изображение. */
export function boxMean(src, w, h, r) {
  const I = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = 0; x < w; x++) { s += src[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + s; }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      out[y * w + x] = (I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
    }
  }
  return out;
}

/**
 * Маска чернил. Синяя паста почти не отражает красный, а серая клетка отражает,
 * поэтому сравниваем красный канал с местным фоном.
 * sens 0..1: выше — берёт более бледные линии (и может захватить клетку).
 */
export function inkMask(img, sens = 0.5) {
  const { data, w, h } = img, red = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) red[i] = data[i * 4] * 0.8 + data[i * 4 + 1] * 0.2;
  const sm = boxMean(red, w, h, 1);
  const r = Math.max(12, Math.round(Math.min(w, h, 1600) / 45));
  const mean = boxMean(red, w, h, r);
  // фон = среднее только по светлым точкам
  const num = new Float32Array(w * h), den = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) if (red[i] >= mean[i] * 0.97) { num[i] = red[i]; den[i] = 1; }
  const n = boxMean(num, w, h, r), d = boxMean(den, w, h, r);
  const k = 0.45 + sens * 0.35, mask = new Uint8Array(w * h), dark = new Float32Array(w * h), sharp = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const bg = Math.max(40, d[i] > 0.01 ? n[i] / d[i] : mean[i]);
    const v = sm[i] / bg; dark[i] = Math.max(0, 1 - v); sharp[i] = Math.max(0, 1 - red[i] / bg); mask[i] = v < k ? 1 : 0;
  }
  return { mask, dark, sharp, w, h };
}

/** Связные области (8-соседство). */
export function components(mask, w, h, minArea = 12) {
  const lab = new Int32Array(w * h), list = [], st = [];
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || lab[s]) continue;
    const id = list.length + 1, c = { id, x0: w, y0: h, x1: 0, y1: 0, area: 0, sx: 0, sy: 0 };
    lab[s] = id; st.push(s);
    while (st.length) {
      const p = st.pop(), x = p % w, y = (p / w) | 0;
      c.area++; c.sx += x; c.sy += y;
      if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const q = Y * w + X; if (mask[q] && !lab[q]) { lab[q] = id; st.push(q); }
      }
    }
    c.cx = c.sx / c.area; c.cy = c.sy / c.area; list.push(c);
  }
  return { lab, list: list.filter(c => c.area >= minArea) };
}

/** Расстояние до края маски (chamfer 3-4). */
export function distance(mask, w, h) {
  const D = new Float32Array(w * h), a = 1, b = 1.414;
  for (let i = 0; i < w * h; i++) D[i] = mask[i] ? 1e6 : 0;
  const g = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : D[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (D[i]) D[i] = Math.min(D[i], g(x - 1, y) + a, g(x, y - 1) + a, g(x - 1, y - 1) + b, g(x + 1, y - 1) + b); }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (D[i]) D[i] = Math.min(D[i], g(x + 1, y) + a, g(x, y + 1) + a, g(x + 1, y + 1) + b, g(x - 1, y + 1) + b); }
  return D;
}

/** Скелет Чжана–Суэня. */
export function thin(src, w, h) {
  const m = Uint8Array.from(src);
  for (let x = 0; x < w; x++) m[x] = m[(h - 1) * w + x] = 0;
  for (let y = 0; y < h; y++) m[y * w] = m[y * w + w - 1] = 0;
  let ch = true;
  while (ch) {
    ch = false;
    for (let pass = 0; pass < 2; pass++) {
      const del = [];
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const i = y * w + x; if (!m[i]) continue;
        const p = [m[i - w], m[i - w + 1], m[i + 1], m[i + w + 1], m[i + w], m[i + w - 1], m[i - 1], m[i - w - 1]];
        let B = 0, A = 0; for (let k = 0; k < 8; k++) { B += p[k]; if (!p[k] && p[(k + 1) & 7]) A++; }
        if (B < 2 || B > 6 || A !== 1) continue;
        if (pass ? (p[0] && p[2] && p[6]) || (p[0] && p[4] && p[6]) : (p[0] && p[2] && p[4]) || (p[2] && p[4] && p[6])) continue;
        del.push(i);
      }
      if (del.length) ch = true; for (const i of del) m[i] = 0;
    }
  }
  return m;
}

/** Скелет -> ломаные. Через перекрёстки линия продолжается в самом прямом направлении, как идёт перо. */
export function skeletonToLines(sk, w, h, D, spur = 1.2) {
  const N = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  const at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && sk[y * w + x];
  const nb = i => {
    const x = i % w, y = (i / w) | 0, r = [];
    for (const [dx, dy] of N) if (at(x + dx, y + dy)) {
      if (dx && dy && (at(x + dx, y) || at(x, y + dy))) continue; // без лишних диагоналей
      r.push((y + dy) * w + x + dx);
    }
    return r;
  };
  const px = []; for (let i = 0; i < w * h; i++) if (sk[i]) px.push(i);
  const deg = new Map(px.map(i => [i, nb(i)]));
  // узлы: концы и кластеры перекрёстков
  const node = new Map(), nodes = [];
  for (const i of px) {
    if (node.has(i)) continue; const d = deg.get(i).length;
    if (d >= 3) {
      const st = [i], cl = []; node.set(i, nodes.length);
      while (st.length) { const p = st.pop(); cl.push(p); for (const q of deg.get(p)) if (!node.has(q) && deg.get(q).length >= 3) { node.set(q, nodes.length); st.push(q); } }
      nodes.push({ x: cl.reduce((s, p) => s + p % w, 0) / cl.length, y: cl.reduce((s, p) => s + ((p / w) | 0), 0) / cl.length, j: true, e: [] });
    } else if (d <= 1) { node.set(i, nodes.length); nodes.push({ x: i % w, y: (i / w) | 0, j: false, e: [] }); }
  }
  const edges = [], seen = new Set();
  const walk = (s, f) => {
    const path = [s]; let p = s, q = f;
    while (true) { path.push(q); if (node.has(q)) break; seen.add(q); const nx = deg.get(q).filter(t => t !== p); if (!nx.length) break; p = q; q = nx[0]; if (q === s) { path.push(q); break; } if (path.length > 1e5) break; }
    return path;
  };
  const toPts = p => p.map(i => [i % w, (i / w) | 0, D[i]]);
  const add = (pts, a, b) => { const e = { pts, a, b, used: false }; edges.push(e); if (a != null) nodes[a].e.push(e); if (b != null) nodes[b].e.push(e); };
  const dots = [];
  for (const [i, n] of node) {
    if (!deg.get(i).length) { dots.push([[i % w, (i / w) | 0, D[i]]]); continue; }
    for (const q of deg.get(i)) {
      if (node.get(q) === n) continue;
      if (node.has(q)) { if (n < node.get(q)) add([[nodes[n].x, nodes[n].y, D[i]], [nodes[node.get(q)].x, nodes[node.get(q)].y, D[q]]], n, node.get(q)); continue; }
      if (seen.has(q)) continue;
      const path = walk(i, q), e = path[path.length - 1], b = node.get(e) ?? null, pts = toPts(path);
      if (nodes[n].j) pts[0] = [nodes[n].x, nodes[n].y, pts[0][2]];
      if (b != null && nodes[b].j) pts[pts.length - 1] = [nodes[b].x, nodes[b].y, pts[pts.length - 1][2]];
      add(pts, n, b);
    }
  }
  for (const i of px) if (!node.has(i) && !seen.has(i)) { seen.add(i); add(toPts(walk(i, deg.get(i)[0])), null, null); }
  // убираем «усики» — короткие тупики у перекрёстков
  const L = e => { let s = 0; for (let i = 1; i < e.pts.length; i++) s += Math.hypot(e.pts[i][0] - e.pts[i - 1][0], e.pts[i][1] - e.pts[i - 1][1]); return s; };
  for (const e of edges) {
    if (e.a == null || e.b == null) continue;
    const A = nodes[e.a], B = nodes[e.b], j = A.j && !B.j ? A : B.j && !A.j ? B : null;
    if (j && j.e.filter(o => !o.used).length > 2 && L(e) < spur * 2 * e.pts[j === A ? 0 : e.pts.length - 1][2]) e.used = true;
  }
  const out = [];
  const dirAt = (pts, end) => { // направление движения к концу
    const n = pts.length, k = Math.min(n - 1, 7);
    return end ? [pts[n - 1][0] - pts[n - 1 - k][0], pts[n - 1][1] - pts[n - 1 - k][1]] : [pts[k][0] - pts[0][0], pts[k][1] - pts[0][1]];
  };
  const grow = e => {
    e.used = true; let pts = e.pts.slice(), cur = e.b;
    for (let side = 0; side < 2; side++) {
      while (cur != null && nodes[cur].j) {
        const d = dirAt(pts, true), ld = Math.hypot(...d) || 1; let best = null, bs = 0.35;
        for (const o of nodes[cur].e) {
          if (o.used) continue;
          const f = o.a === cur ? o.pts : o.pts.slice().reverse(), v = dirAt(f, false), c = (d[0] * v[0] + d[1] * v[1]) / (ld * (Math.hypot(...v) || 1));
          if (c > bs) { bs = c; best = { o, f }; }
        }
        if (!best) break;
        best.o.used = true; pts = pts.concat(best.f.slice(1)); cur = best.o.a === cur ? best.o.b : best.o.a;
      }
      pts.reverse(); cur = e.a;
    }
    out.push(pts);
  };
  // сначала от свободных концов, слева направо
  const start = edges.filter(e => !e.used).sort((p, q) => Math.min(p.pts[0][0], p.pts.at(-1)[0]) - Math.min(q.pts[0][0], q.pts.at(-1)[0]));
  for (const e of start) if (!e.used && ((e.a != null && !nodes[e.a].j) || (e.b != null && !nodes[e.b].j))) grow(e);
  for (const e of start) if (!e.used) grow(e);
  return out.concat(dots);
}

/** Сглаживание и прореживание ломаной. */
export function smooth(pts, it = 3, step = 2.2) {
  if (pts.length < 3) return pts.map(p => p.slice());
  let a = pts.map(p => p.slice());
  for (let k = 0; k < it; k++) a = a.map((p, i) => i && i < a.length - 1 ? [0, 1, 2].map(j => (a[i - 1][j] + 2 * p[j] + a[i + 1][j]) / 4) : p);
  const o = [a[0]]; let last = a[0];
  for (let i = 1; i < a.length - 1; i++) if (Math.hypot(a[i][0] - last[0], a[i][1] - last[1]) >= step) { o.push(a[i]); last = a[i]; }
  o.push(a[a.length - 1]); return o;
}

/** Маска -> линии [x,y,полутолщина] в пикселях маски. */
export function traceMask(mask, w, h, opt = {}) {
  const P = 2, W = w + 2 * P, H = h + 2 * P, m = new Uint8Array(W * H);
  for (let y = 0; y < h; y++) m.set(mask.subarray(y * w, y * w + w), (y + P) * W + P);
  const D = distance(m, W, H), sk = thin(m, W, H);
  return skeletonToLines(sk, W, H, D, opt.spur).map(l => smooth(l, opt.smooth ?? 4, opt.step ?? 2.2).map(p => [p[0] - P, p[1] - P, p[2]]));
}

/**
 * Порог, который не заливает мелкие петли букв: просвет внутри «е» темнее бумаги,
 * но светлее линий вокруг, поэтому сравниваем точку с темнотой её ближайших соседей.
 */
export function openLoops(d, w, h, r, thr, rel = 0.72) {
  const big = boxMean(d, w, h, r), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; let mx = 0;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h) mx = Math.max(mx, d[Y * w + X]); }
    o[i] = d[i] - Math.max(thr, Math.min(mx * rel, big[i] * 1.0 + 0.08));
  }
  return o;
}

/** Увеличение карты «темноты» вдвое с порогом: ровнее края при мелком тексте. */
export function upsample(dark, w, h, box, k, thr) {
  const bw = box.x1 - box.x0 + 1, bh = box.y1 - box.y0 + 1, W = bw * k, H = bh * k, m = new Uint8Array(W * H);
  const g = (x, y) => dark[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const fx = box.x0 + (x + .5) / k - .5, fy = box.y0 + (y + .5) / k - .5, X = Math.floor(fx), Y = Math.floor(fy), a = fx - X, b = fy - Y;
    m[y * W + x] = (g(X, Y) * (1 - a) + g(X + 1, Y) * a) * (1 - b) + (g(X, Y + 1) * (1 - a) + g(X + 1, Y + 1) * a) * b > thr ? 1 : 0;
  }
  return { mask: m, w: W, h: H };
}

/** Чистка маски: убирает крошки и заливает точечные дырки внутри толстых линий. */
export function tidy(mask, w, h, minBlob, minHole) {
  const a = components(mask, w, h, 0), small = new Set(a.list.filter(c => c.area < minBlob).map(c => c.id));
  if (small.size) for (let i = 0; i < mask.length; i++) if (small.has(a.lab[i])) mask[i] = 0;
  const inv = mask.map(v => v ? 0 : 1), b = components(inv, w, h, 0), holes = new Set(b.list.filter(c => c.area < minHole).map(c => c.id));
  if (holes.size) for (let i = 0; i < mask.length; i++) if (holes.has(b.lab[i])) mask[i] = 1;
  return mask;
}

/** Слово из фото -> линии пера в пикселях фото. d — карта темноты слова. */
export function traceWord(d, w, h, thr, k = 4) {
  const u = upsample(openLoops(d, w, h, 3, thr, 0.68), w, h, { x0: 0, y0: 0, x1: w - 1, y1: h - 1 }, k, 0);
  tidy(u.mask, u.w, u.h, 14 * k * k, 5 * k * k);
  return traceMask(u.mask, u.w, u.h, { smooth: 7, step: k * 1.2, spur: 1.9 }).map(s => s.map(q => [q[0] / k, q[1] / k, q[2] / k])).filter(s => s.length > 2 || s[0][2] > 1.2);
}
