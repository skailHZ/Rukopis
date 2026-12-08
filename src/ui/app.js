// Редактор: документ, страницы, слои, инструменты.
import { Writer } from '../core/writer.js';
import { layout, rekey, STYLE } from '../core/layout.js';
import { drawInk, PENS } from '../core/ink.js';
import { shapeStrokes, SHAPES, isLine } from '../core/shapes.js';
import { SIZES, KINDS, LOOKS, drawPaper, makePdf } from '../core/paper.js';
import { DENTS, LIGHTS } from '../core/relief.js';
import { FX } from '../core/effects.js';
import { inkMask, traceMask, tidy } from '../core/trace.js';
import { readDocx } from '../core/docx.js';
import { seat } from '../core/align.js';
import { uid, bbox, clamp, hash } from '../core/util.js';
import { fallback, missing } from './fallback.js';
import { openTraining } from './train.js';
import { menu, onMenu, titled } from './menu.js';
import { run, POOL } from './jobs.js';
import { BUILTIN, settings } from './presets.js';

const $ = s => document.querySelector(s), el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
const status = (t, ms = 5000) => { $('#status').textContent = t; clearTimeout(status.t); if (ms) status.t = setTimeout(() => $('#status').textContent = '', ms); };
const COLORS = ['#22349a', '#1d55b8', '#24242c', '#b3262e', '#1e7a3c', '#6a6a70'];

// ---------- документ ----------
const newLayer = (name, kind = 'normal') => ({ id: uid(), name, kind, visible: true, locked: false, opacity: 1, objects: [] });
const newPage = () => ({ id: uid(), layers: [newLayer('Текст', 'flow'), newLayer('Рисунки')] });
const newDoc = () => ({ v: 2, text: '', tweaks: {}, style: { ...STYLE, seed: 1 + Math.floor(Math.random() * 1e6) }, paper: { size: 'A5', kind: 'grid', l: 14, r: 7, t: 8, b: 9, mirror: true, holes: true, redline: false, sheets: [], order: 'lr' }, look: { kind: 'scan', sheet: 'photo', strength: .5, dpi: 250, fx: { on: {}, often: .5 }, dent: { on: {}, press: .5, under: .5, back: .5, light: 'l' } }, pages: [newPage()], assets: {} });
let doc = newDoc(), file = null, flow = { pages: [{ items: [], at: 0 }], words: [], src: [], blocks: [] }, writer, profile = { id: 'main', name: 'Мой почерк', samples: [] };
let zoom = 4, cur = 0, curLayer = null, tool = 'select', sel = [], tab = 'layers', hist = [], hi = -1, clip = null;
const pen = { color: COLORS[0], width: .42, ruler: false };
const images = new Map(); // id -> HTMLImageElement

const dims = () => SIZES[doc.paper.size], odd = i => { const s = sheetAt(i); return s?.side ? s.side === 'r' : !doc.paper.mirror || i % 2 === 0; };
/** Лист с фото для страницы: {id, side} или null. Свой у страницы важнее общего чередования. */
function sheetAt(i) {
  const own = doc.pages[i]?.sheet, D = doc.paper, all = (D.sheets || []).filter(s => doc.assets[s.id]?.sheet); if (own === 'none') return null; if (own && doc.assets[own]?.sheet) return all.find(s => s.id === own) || { id: own, side: doc.assets[own].sheet.side }; if (!all.length) return null;
  if (D.order !== 'list') { const want = (i % 2 === 0) === (D.order === 'lr') ? 'l' : 'r', P = all.filter(s => !s.side || s.side === want); if (P.length && P.length < all.length) return P[(i >> 1) % P.length]; } return all[i % all.length];
}
const sheetData = i => { const s = sheetAt(i); return s && doc.assets[s.id].sheet; };
function frame(i) { // область текста; первая строка попадает на линейку листа
  const P = doc.paper, [w, h] = dims(), L = doc.style.line, S = sheetData(i)?.area; let l = odd(i) ? P.l : P.r, r = odd(i) ? P.r : P.l, t = P.t, e = P.b; if (S) { const q = sheetAt(i).side; l = Math.max(l, S.x0 + (q === 'r' ? 17 : 6)); r = Math.max(r, w - S.x1 + (q === 'l' ? 17 : 6)); t = Math.max(t, S.y0 + 4); e = Math.max(e, h - S.y1 + 6); } let b = t + L * .7;
  if (P.kind === 'grid') b = Math.ceil(b / 5) * 5 - .5; if (P.kind === 'line') { const s = P.lineStep || 8; b = 15 + Math.max(0, Math.ceil((b - 15) / s)) * s - .5; }
  return { x: l, y: b - L * .75, w: w - l - r, h: h - e - b + L * .75 };
}
const snapshot = () => JSON.stringify({ ...doc, assets: undefined });
function commit() { const s = snapshot(); if (hist[hi] === s) return; hist.length = hi + 1; hist.push(s); let n = 0, k = hist.length; while (k && n < 8e7 && hist.length - k < 100) n += hist[--k].length; hist.splice(0, Math.min(k, hist.length - 2)); hi = hist.length - 1; draftSoon(); }
function travel(d) { flush(); if (hi + d < 0 || hi + d >= hist.length) return; hi += d; doc = { ...JSON.parse(hist[hi]), assets: doc.assets }; sel = []; relayout(); draftSoon(); }
let draftT, sent = null; const keepAssets = () => { const used = new Set([...doc.paper.sheets.map(s => s.id), ...doc.pages.map(p => p.sheet)]); return Object.fromEntries(Object.entries(doc.assets).filter(([k, a]) => !a.sheet || used.has(k))); }, serial = () => JSON.stringify({ ...doc, assets: keepAssets() });
async function saveDraft() { const A = keepAssets(), key = Object.entries(A).map(([k, a]) => k + a.src.length + (a.sheet ? JSON.stringify([a.sheet.q, a.sheet.size, a.sheet.kind, a.sheet.hand]) : '')).join(); const fresh = key !== sent; await api.draftWrite({ doc: JSON.stringify({ ...doc, assets: undefined, split: true }), assets: fresh ? JSON.stringify(A) : null }); if (fresh) sent = key; }
const draftSoon = () => { clearTimeout(draftT); draftT = setTimeout(() => saveDraft().catch(e => status('Черновик не сохранён: ' + e.message, 0)), 1500); };
/** Открывает проект. Если файл испорчен, остаётся прежний документ. */
async function load(json, path = null) {
  const was = [doc, file, hist, hi, cur, flow], pics = new Map(images);
  try { await open1(json, path); } catch (e) { [doc, file, hist, hi, cur, flow] = was; images.clear(); for (const [k, v] of pics) images.set(k, v); flats.clear(); sel = []; if (writer && hist.length) relayout(); throw e; }
}
async function open1(json, path) {
  const d = JSON.parse(json); if (!Array.isArray(d.pages) || !d.pages.length || !d.pages.every(p => Array.isArray(p?.layers) && p.layers.every(l => Array.isArray(l?.objects))) || !d.style || typeof d.text !== 'string') throw new Error('Файл не похож на проект «Рукопись»');
  if (d.split) d.assets = JSON.parse(await api.draftAssets()); delete d.split; d.assets = Object.fromEntries(Object.entries(d.assets || {}).filter(([, a]) => /^data:image\//.test(a?.src))); if (d.paper && !Object.hasOwn(SIZES, d.paper.size)) delete d.paper.size;
  const n = newDoc(); doc = { ...n, ...d, style: { ...n.style, ...d.style }, paper: { ...n.paper, ...d.paper }, look: { ...n.look, ...d.look } }; file = path; images.clear(); flats.clear(); epoch++; await Promise.all(Object.keys(doc.assets).map(loadImage)); doc.look.fx = { on: {}, often: .5, ...doc.look.fx }; if (doc.paper.sheet) { const s = doc.paper.sheet; if (images.get(s.asset)) { doc.assets[s.asset].sheet = await readSheet(s.asset, { q: s.q, size: doc.paper.size }); doc.paper.sheets = [{ id: s.asset, side: null }]; } } delete doc.paper.sheet;
  sel = []; cur = 0; curLayer = null; hist = []; hi = -1; dirty = false; doc.text = doc.text.replace(/\r/g, ''); if ((d.v || 1) < 2) upgrade(); relayout(); $('#stage').scrollTop = 0; commit();
}
const loadImage = id => new Promise(ok => { const i = new Image(); i.onload = async () => { await i.decode().catch(() => {}); images.set(id, i); ok(i); }; i.onerror = () => ok(null); i.src = doc.assets[id].src; });
async function addAsset(src) { // большие снимки уменьшаем, чтобы проект не распухал
  const id = uid(); doc.assets[id] = { src, w: 1, h: 1 }; let im = await loadImage(id); if (!im) { delete doc.assets[id]; return null; }
  const k = Math.min(1, 2600 / Math.max(im.naturalWidth, im.naturalHeight)); if (k < 1) { const c = el('canvas', { width: im.naturalWidth * k, height: im.naturalHeight * k }); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); doc.assets[id].src = c.toDataURL('image/jpeg', .92); im = await loadImage(id); }
  doc.assets[id].w = im.naturalWidth || 400; doc.assets[id].h = im.naturalHeight || 300; return id;
}
const dataUrl = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; const e = f.name.split('.').pop().toLowerCase(); r.readAsDataURL(new Blob([f.data], { type: 'image/' + (e === 'jpg' ? 'jpeg' : e === 'svg' ? 'svg+xml' : e) })); });

// ---------- вёрстка и рисование ----------
function relayout(ready) {
  flush(); flow = ready || layout(doc.text, writer, doc.style, frame, { tweaks: doc.tweaks, imgs: doc.assets });
  while (doc.pages.length < flow.pages.length) doc.pages.push(newPage());
  while (doc.pages.length > Math.max(1, flow.pages.length) && doc.pages.at(-1).layers.every(l => !l.objects.length) && !doc.pages.at(-1).keep) doc.pages.pop();
  cur = clamp(cur, 0, doc.pages.length - 1); sel = sel.filter(s => s.page < doc.pages.length); geomCache.clear(); build(); panel(); warnMissing(); showText();
}
/** Новый текст документа. page — страница, где шла правка: рисунки дальше неё остаются со своим текстом. */
function setText(t, page = null) {
  let ready; const old = flow; dirty = false; doc.text = t.replace(/\r/g, ''); sel = sel.filter(s => s.obj); if (Object.keys(doc.tweaks).length || page !== null) { const n = layout(doc.text, writer, doc.style, frame, { imgs: doc.assets }); doc.tweaks = rekey(doc.tweaks, old.words, n.words); if (page !== null) realign(old, n, page); if (!Object.keys(doc.tweaks).length && !doc.pages.some(p => p.sheet)) ready = n; } relayout(ready);
}
/** Текст на одной странице стал длиннее или короче: сдвигаем листы, которые начинаются после разрыва. */
function realign(old, now, page) {
  const starts = f => f.pages.flatMap((p, i) => p.hard ? [i] : []), a = starts(old), b = starts(now), n = a.filter(i => i <= page).length, dc = b.length - a.length, pairs = a.flatMap((v, j) => j >= n && j + dc >= n ? [[v, b[j + dc]]] : []);
  if (page < old.pages.length && doc.pages.length > old.pages.length) pairs.push([old.pages.length, now.pages.length]); let shift = 0;
  for (const [x, y] of pairs) { const at = x + shift, d = y - at; if (d > 0) doc.pages.splice(at, 0, ...Array.from({ length: d }, newPage)); else if (d < 0) { if (doc.pages.slice(at + d, at).some(p => p.layers.some(l => l.objects.length))) continue; doc.pages.splice(at + d, -d); } shift += d; }
}

// ---------- текст открытой страницы ----------
let dirty = false; // в поле есть набранное, но ещё не перенесённое в документ
const pageEnd = i => { const n = flow.pages[i + 1], p = flow.pages[i]; return !n ? doc.text.length : n.hard ? Math.max(p.at, n.hard[0] - 1) : n.at; };
const pageText = i => i < flow.pages.length ? doc.text.slice(flow.pages[i].at, pageEnd(i)) : '';
const pageAt = (pos, like) => like >= 0 && like < flow.pages.length && pos >= flow.pages[like].at && pos <= pageEnd(like) ? like : Math.max(0, flow.pages.findLastIndex(p => p.at <= pos));
function showText(caret) {
  if (dirty) return; const T = $('#text'), v = pageText(cur), a = caret ?? T.selectionStart, top = T.scrollTop; if (T.value !== v) { T.value = v; T.setSelectionRange(a, a); T.scrollTop = top; } else if (caret !== undefined) T.setSelectionRange(a, a);
  $('#pgname').textContent = `Текст страницы ${cur + 1} из ${doc.pages.length}`; $('#join').hidden = !flow.pages[cur]?.hard;
}
/** Переносит набранное в документ. Если текст перетёк на следующий лист, идём за курсором. */
function flush() {
  if (!dirty) return; dirty = false; clearTimeout(tt); const T = $('#text'), i = cur, n = flow.pages.length; let v = T.value, pre, post; if (v === pageText(i)) return;
  if (i < n) { const was = pageText(i); pre = doc.text.slice(0, flow.pages[i].at); post = doc.text.slice(pageEnd(i)); if (v && post && !flow.pages[i + 1]?.hard && !/\s$/.test(v)) v += was.match(/\s*$/)[0]; } // не склеиваем слова на стыке страниц
  else { pre = doc.text + (doc.text && !doc.text.endsWith('\n') ? '\n' : '') + '[страница]\n'.repeat(i - n + 1); post = ''; }
  if (/\[страница\]$/i.test(pre)) pre += '\n'; if (/^\[страница\]/i.test(post)) post = '\n' + post;
  const pos = pre.length + T.selectionStart, on = document.activeElement === T; setText(pre + v + post, i); if (on) { const p = pageAt(pos, i); if (p !== cur) goPage(p, true); showText(pos - (flow.pages[p]?.at || 0)); } commit();
}
/** Делает страницу текущей: её текст слева, её слои справа. */
function goPage(p, scroll) {
  flush(); p = clamp(p, 0, doc.pages.length - 1); if (p !== cur) { cur = p; curLayer = null; for (const e of $('#pages').children) e.classList.toggle('cur', +e.dataset.i === cur); showText(0); $('#text').scrollTop = 0; panel(); }
  if (scroll) { quiet = performance.now() + 400; $('#pages').children[p]?.scrollIntoView({ block: 'start' }); }
}
let quiet = 0;

// ---------- удаление из текста ----------
const blockOf = w => flow.blocks.find(b => w >= b.w0 && w < b.w1), isTable = w => { const b = blockOf(w); return b?.t === 'table' && b.w0 === w; };
const wordsOn = (page, b) => [...new Set((flow.pages[page]?.items || []).filter(i => !i.hide && i.word >= b.w0 && i.word < b.w1).map(i => i.word))].map(word => ({ page, word }));
/** Щелчок по сетке берёт всю таблицу. */
const whole = t => t.obj || !isTable(t.word) ? [t] : wordsOn(t.page, blockOf(t.word));
/** Убирает слова из самого текста, а не прячет их на листе. */
function dropWords(list) {
  const del = new Set(list), R = []; if (!del.size) return; const T = doc.text;
  for (const b of flow.blocks) {
    const W = []; for (let w = b.w0; w < b.w1; w++) W.push(w); const hit = W.filter(w => del.has(w)); if (!hit.length) continue;
    const all = b.t === 'table' ? del.has(b.w0) : W.every(w => del.has(w) || (b.t === 'list' && w === b.w0 && W.length > 1));
    if (all) { W.forEach(w => del.add(w)); R.push(b.b < T.length ? [b.a, b.b + 1] : [Math.max(0, b.a - 1), b.b]); } else for (const w of hit) { const [a, e] = flow.src[w]; R.push(T[e] === ' ' ? [a, e + 1] : T[a - 1] === ' ' ? [a - 1, e] : [a, e]); }
  }
  let out = '', p = 0; for (const [a, b] of R.sort((x, y) => x[0] - y[0])) { if (a > p) out += T.slice(p, a); p = Math.max(p, b); } doc.text = (out + T.slice(p)).replace(/____|~~~~/g, '');
  const old = flow, rm = [...del].sort((a, b) => a - b), tw = {}; for (const k in doc.tweaks) if (!del.has(+k)) tw[k - rm.filter(w => w < k).length] = doc.tweaks[k]; doc.tweaks = tw;
  const now = layout(doc.text, writer, doc.style, frame, { imgs: doc.assets }); realign(old, now, Math.max(0, old.pages.findIndex(q => q.items.some(i => del.has(i.word))))); flow = now;
}
/** Откреплённое слово удалили с листа — убираем его и из текста. */
function dropOrphans() { const ids = new Set(doc.pages.flatMap(p => p.layers.flatMap(l => l.objects.map(o => o.id)))); dropWords(Object.keys(doc.tweaks).filter(k => doc.tweaks[k].out && !ids.has(doc.tweaks[k].out)).map(Number)); }
/** Старые проекты: удалённые слова были только спрятаны, а сетка таблицы не считалась словом. */
function upgrade() {
  flow = layout(doc.text, writer, doc.style, frame, { imgs: doc.assets }); const grid = new Set(flow.blocks.filter(b => b.t === 'table').map(b => b.w0)), map = flow.words.map((_, i) => i).filter(i => !grid.has(i)), ink = doc.pages.flatMap(p => p.layers.flatMap(l => l.objects.filter(o => o.type === 'ink'))), tw = {}, del = new Set();
  for (const k in doc.tweaks) { const w = map[k], t = doc.tweaks[k]; if (w === undefined) continue; if (!t.hide) { tw[w] = t; continue; } const o = ink.find(o => o.seed === (flow.words[w] === '[рис]' ? 5 : +k + 2)); if (o) tw[w] = { ...t, out: o.id }; else del.add(w); }
  for (const b of flow.blocks) if (b.t === 'table' && b.w1 - b.w0 > 1) { let all = true; for (let w = b.w0 + 1; w < b.w1; w++) all &&= del.has(w); if (all) del.add(b.w0); } doc.tweaks = tw; dropWords(del); doc.v = 2;
}
function warnMissing() { const all = doc.text.replace(/\$\$([^$]*)\$\$|\$([^$\n]*)\$/g, '$1$2') + doc.pages.flatMap(p => p.layers.flatMap(l => l.objects.map(o => (o.text || '') + (o.label || '')))).join(''), m = [...missing].filter(c => c.trim() && all.includes(c)); $('#warn').textContent = !profile.samples.length ? 'Своего почерка пока нет, текст показан шрифтом. Откройте «Мой почерк»: загрузите файл почерка или напишите буквы.' : m.length ? `Нет в вашем почерке: ${m.slice(0, 40).map(c => c + (/[a-z]/i.test(c) ? ' (англ.)' : /[а-яё]/i.test(c) ? ' (рус.)' : '')).join(', ')}. Пока взяты из шрифта. Напишите их в «Мой почерк».` : ''; }

const geomCache = new Map();
/** Линии объекта в его собственных координатах. */
function geom(o) {
  const key = o.type === 'ink' ? 'ink' + o.strokes.length + (o.rev || 0) : JSON.stringify({ ...o, x: 0, y: 0, s: 0, r: 0 }), c = geomCache.get(o.id); if (c?.key === key) return c.g; let g;
  if (o.type === 'ink') g = { strokes: o.strokes, box: bbox(o.strokes) };
  else if (o.type === 'image') g = { img: o.asset, strokes: [], box: { x0: 0, y0: 0, x1: o.w, y1: o.h } };
  else if (o.type === 'text') { const st = { ...doc.style, size: o.size || doc.style.size, line: (o.size || doc.style.size) / doc.style.size * doc.style.line, seed: o.seed, indent: 0, ragged: 0, headCenter: true }, f = layout(o.text, writer, st, () => ({ x: 0, y: 0, w: o.w, h: 1e6 }), { single: true, imgs: {} }); const s = f.pages[0].items.flatMap(i => i.strokes || []), b = s.length ? bbox(s) : { x0: 0, y0: 0, x1: 10, y1: st.line }; g = { strokes: s, box: b }; }
  else {
    const s = shapeStrokes(o); g = { box: { x0: Math.min(0, o.w), y0: Math.min(0, o.h), x1: Math.max(0, o.w), y1: Math.max(0, o.h) } };
    if (o.label) { const W = Math.abs(o.w), k = o.kind === 'diamond' || o.kind === 'tri' ? .62 : .88, sz = o.size || doc.style.size * .85, st = { ...doc.style, size: sz, line: sz * 3.1, wordGap: sz * 1.3, seed: o.seed, indent: 0, ragged: 0, wobble: .2 }, w = isLine(o.kind) ? 60 : Math.max(8, W * k), f = layout(o.label.split('\n').map(l => '## ' + l).join('\n'), writer, { ...st, headCenter: true }, () => ({ x: 0, y: 0, w, h: 1e6 }), { single: true }), t = f.pages[0].items.flatMap(i => i.strokes || []), b = bbox(t), cx = (g.box.x0 + g.box.x1) / 2 - w / 2, cy = isLine(o.kind) ? (g.box.y0 + g.box.y1) / 2 - b.y1 - 1.5 : (g.box.y0 + g.box.y1) / 2 - (b.y0 + b.y1) / 2 + (o.kind === 'tri' ? Math.abs(o.h) * .15 : 0); s.push(...t.map(l => l.map(p => [p[0] + cx, p[1] + cy, p[2]]))); } g.strokes = s;
  }
  geomCache.set(o.id, { key, g }); return g;
}
const mid = b => [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
function toPage(o, p) { const [cx, cy] = mid(geom(o).box), s = o.s || 1, c = Math.cos(o.r || 0) * s, q = Math.sin(o.r || 0) * s, x = p[0] - cx, y = p[1] - cy; return [o.x + cx + x * c - y * q, o.y + cy + x * q + y * c]; }
function toLocal(o, p) { const [cx, cy] = mid(geom(o).box), s = o.s || 1, x = (p[0] - o.x - cx) / s, y = (p[1] - o.y - cy) / s, c = Math.cos(-(o.r || 0)), q = Math.sin(-(o.r || 0)); return [cx + x * c - y * q, cy + x * q + y * c]; }
function objBox(o) { const b = geom(o).box; return bbox([[[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]].map(p => toPage(o, p))]); }
function drawObj(x, o, fine) {
  const g = geom(o), [cx, cy] = mid(g.box); x.save(); x.translate(o.x + cx, o.y + cy); x.rotate(o.r || 0); x.scale(o.s || 1, o.s || 1); x.translate(-cx, -cy);
  if (g.img) { const i = images.get(g.img); if (i) { x.globalCompositeOperation = 'multiply'; x.drawImage(i, 0, 0, o.w, o.h); x.globalCompositeOperation = 'source-over'; } }
  drawInk(x, g.strokes, { color: o.color || doc.style.color, width: (o.width || doc.style.width) / (o.s || 1), pen: doc.style.pen, seed: o.seed || 1, fine }); x.restore();
}
/** Рисует чернила страницы. skip(тип, вещь) — что пропустить. */
function drawPage(x, i, { fine = true, skip } = {}) {
  for (const l of doc.pages[i].layers) {
    if (!l.visible) continue; const items = l.kind === 'flow' ? (flow.pages[i]?.items || []).filter(it => !it.hide && !skip?.(it)) : [], objs = l.objects.filter(o => !o.hidden && !skip?.(o)); if (!items.length && !objs.length) continue;
    // полупрозрачный слой рисуем целиком в стороне: иначе линия темнеет на каждом стыке отрезков
    const c = l.opacity < 1 ? new OffscreenCanvas(x.canvas.width, x.canvas.height) : null, y = c ? c.getContext('2d') : x; if (c) y.setTransform(x.getTransform());
    for (const it of items) drawItem(y, it, fine); for (const o of objs) drawObj(y, o, fine);
    if (c) { x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = l.opacity; if (items.some(q => q.img) || objs.some(o => o.type === 'image')) x.globalCompositeOperation = 'multiply'; x.drawImage(c, 0, 0); x.restore(); }
  }
}
/** Масштаб: лист, который помещался по ширине, остаётся виден целиком и в узком окне. */
let want = 4, fits = true; const fitW = () => clamp(($('#stage').clientWidth - 64) / dims()[0], 1, 12);
function setZoom(z) { want = clamp(z, 1, 12); fits = want <= fitW() + .01; rezoom(); }
function rezoom() { const S = $('#stage'), z = fits ? Math.min(want, fitW()) : want; if (Math.abs(z - zoom) < .005) return; const k = S.scrollHeight ? (S.scrollTop + S.clientHeight / 2) / S.scrollHeight : 0; quiet = performance.now() + 400; zoom = z; build(); S.scrollTop = k * S.scrollHeight - S.clientHeight / 2; }
let dpr = devicePixelRatio; addEventListener('resize', () => { if (dpr !== devicePixelRatio) { dpr = devicePixelRatio; repaint(); } });
let io;
function build() { // по холсту на страницу, рисуем только видимые
  const P = $('#pages'), [w, h] = dims(); io?.disconnect(); io = new IntersectionObserver(es => es.forEach(e => { e.target.vis = e.isIntersecting; if (!e.isIntersecting) { const c = e.target.firstChild; c.width = c.height = 0; e.target.pic = null; e.target.dirty = true; } else if (e.target.dirty) paint(+e.target.dataset.i); }), { root: $('#stage'), rootMargin: '300px' });
  while (P.children.length > doc.pages.length) P.lastChild.remove();
  while (P.children.length < doc.pages.length) { const i = P.children.length, c = el('canvas'), e = el('div', { className: 'page' }, c, el('span', { textContent: i + 1 })); e.dataset.i = i; c.addEventListener('pointerdown', down); c.addEventListener('dblclick', dbl); c.addEventListener('pointermove', hover); P.append(e); }
  for (const e of P.children) { const c = e.firstChild; c.style.width = w * zoom + 'px'; c.style.height = h * zoom + 'px'; e.dirty = true; e.classList.toggle('cur', +e.dataset.i === cur); io.observe(e); if (e.vis) paint(+e.dataset.i); }
  $('#zoom').textContent = Math.round(zoom / 4 * 100) + '%';
}
const canvasOf = i => $('#pages').children[i].firstChild;
function paint(i, base) {
  const e = $('#pages').children[i]; if (!e) return; const c = e.firstChild, x = c.getContext('2d'), k = zoom * devicePixelRatio, W = Math.round(dims()[0] * k), H = Math.round(dims()[1] * k); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } e.dirty = false; x.setTransform(1, 0, 0, 1, 0, 0);
  if (base) { x.drawImage(base, 0, 0); x.setTransform(k, 0, 0, k, 0, 0); for (const s of sel) if (s.page === i) s.obj ? drawObj(x, s.obj, true) : items(s).forEach(it => drawItem(x, it)); }
  else { // готовую страницу держим картинкой: выделение и рамка не перерисовывают чернила
    const key = look1(i, W); if (e.key !== key || !e.pic) { e.pic ??= new OffscreenCanvas(W, H); if (e.pic.width !== W || e.pic.height !== H) { e.pic.width = W; e.pic.height = H; } const y = e.pic.getContext('2d'); y.setTransform(k, 0, 0, k, 0, 0); drawBack(y, i); drawPage(y, i); e.key = key; } x.drawImage(e.pic, 0, 0); x.setTransform(k, 0, 0, k, 0, 0);
  }
  if (tool === 'select') drawSel(x, i);
}
let epoch = 0; // растёт, когда меняется почерк или документ
/** Отпечаток всего, что видно на странице. */
function look1(i, W) { const s = sheetAt(i), L = doc.pages[i].layers; let n = 0, pics = ''; for (const it of flow.pages[i]?.items || []) { if (it.hide) continue; const b = it.box; n = (n * 31 + b.x0 * 7 + b.y0 * 13 + b.x1 * 17 + b.y1 * 19 + it.word * 3 + (it.strokes?.length || 0)) % 1e9; if (it.img) pics += it.img + images.has(it.img); if (doc.tweaks[it.word]) pics += JSON.stringify(doc.tweaks[it.word]); } return [epoch, W, n, pics, s?.id, s && flats.has(fkey(s.id)), odd(i), JSON.stringify([doc.paper.size, doc.paper.kind, doc.paper.lineStep, doc.paper.holes, doc.paper.redline, doc.paper.mirror, doc.paper.l, doc.paper.r, doc.style, L])].join('|'); }
function drawBack(x, i) { const s = sheetAt(i); if (!s) return drawPaper(x, doc.paper, odd(i)); const c = flat(s.id), [w, h] = dims(); if (!c) { x.fillStyle = '#e9e8e3'; x.fillRect(0, 0, w, h); return; } x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, w, h); }
const flats = new Map();
/** Распрямлённый снимок листа: в редакторе клетка ровная, изгибы появляются при экспорте. */
const fkey = id => id + doc.paper.size, asked = new Set();
function flat(id) {
  const key = fkey(id), c = flats.get(key); if (c || asked.has(key) || !images.get(id)) return c; const [w, h] = dims(), k = 7, sh = doc.assets[id].sheet; asked.add(key);
  pixels(id, 1900).then(im => run('flat', { im, sh, w, h, k }, [im])).then(r => { asked.delete(key); if (doc.assets[id]?.sheet !== sh || key !== fkey(id)) return repaint(); const o = new OffscreenCanvas(r.width, r.height); o.getContext('2d').putImageData(r, 0, 0); if (flats.size > 23) flats.delete(flats.keys().next().value); flats.set(key, o); repaint(); }, e => { asked.delete(key); status('Не удалось показать лист: ' + e.message); });
}
/** Снимок для фонового потока: {bmp, max}. Уменьшает и читает точки уже сам поток. */
const pixels = async (id, max) => ({ bmp: await createImageBitmap(images.get(id)), max });
const readSheet = async (id, opt = {}) => { const im = await pixels(id, 1400); return run('analyze', { im, opt }, [im]); };
function drawItem(x, it, fine = true) {
  if (!it.img) return drawInk(x, it.strokes, { ...doc.style, color: doc.tweaks[it.word]?.color || doc.style.color, seed: it.word + 2, fine });
  const im = images.get(it.img); if (im) { x.globalCompositeOperation = 'multiply'; x.drawImage(im, it.x, it.y, it.w, it.h); x.globalCompositeOperation = 'source-over'; } // белый фон картинки не закрывает клетку
}
const repaint = () => { for (const e of $('#pages').children) { e.dirty = true; e.classList.toggle('cur', +e.dataset.i === cur); if (e.vis) paint(+e.dataset.i); } };

// ---------- выделение ----------
const items = s => (flow.pages[s.page]?.items || []).filter(i => i.word === s.word);
const boxOf = s => s.obj ? objBox(s.obj) : items(s).reduce((b, i) => ({ x0: Math.min(b.x0, i.box.x0), y0: Math.min(b.y0, i.box.y0), x1: Math.max(b.x1, i.box.x1), y1: Math.max(b.y1, i.box.y1) }), { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 });
function selBox() { if (!sel.length) return null; const b = sel.map(boxOf); return { x0: Math.min(...b.map(q => q.x0)) - 1, y0: Math.min(...b.map(q => q.y0)) - 1, x1: Math.max(...b.map(q => q.x1)) + 1, y1: Math.max(...b.map(q => q.y1)) + 1 }; }
const solo = () => sel.length === 1 && sel[0].obj;
function handles() {
  const b = selBox(), o = solo(); if (!b) return [];
  if (o?.type === 'shape' && isLine(o.kind)) return [['p0', ...toPage(o, [0, 0])], ['p1', ...toPage(o, [o.w, o.h])]];
  const h = [['rot', (b.x0 + b.x1) / 2, b.y0 - 6], ['scale', b.x1, b.y1]]; if (o && !o.r && o.type === 'shape') h[1][0] = 'size'; if (o && !o.r && o.type === 'text') h.push(['width', b.x1, (b.y0 + b.y1) / 2]); return h;
}
function drawSel(x, i) {
  if (marq?.page === i) { x.strokeStyle = '#3550d0'; x.lineWidth = 1 / zoom; x.setLineDash([4 / zoom, 3 / zoom]); x.strokeRect(marq.x0, marq.y0, marq.x1 - marq.x0, marq.y1 - marq.y0); x.setLineDash([]); }
  if (!sel.length || sel[0].page !== i) return; const b = selBox(), r = 4 / zoom; x.strokeStyle = '#3550d0'; x.lineWidth = 1.2 / zoom; if (!(solo()?.type === 'shape' && isLine(solo().kind))) x.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
  for (const [k, X, Y] of handles()) { x.fillStyle = '#fff'; x.beginPath(); k === 'rot' || k[0] === 'p' ? x.arc(X, Y, r * 1.15, 0, 7) : x.rect(X - r, Y - r, 2 * r, 2 * r); x.fill(); x.stroke(); }
}
const layerOf = (page, o) => doc.pages[page].layers.find(l => l.objects.includes(o));
function hit(page, p) {
  const inB = (b, m = .8) => p[0] > b.x0 - m && p[0] < b.x1 + m && p[1] > b.y0 - m && p[1] < b.y1 + m; let soft = null;
  for (const l of doc.pages[page].layers.slice().reverse()) {
    if (!l.visible || l.locked) continue;
    for (const o of l.objects.slice().reverse()) { if (o.hidden || !inB(objBox(o), 1.5)) continue; const q = toLocal(o, p), near = geom(o).strokes.some(s => s.some((a, i) => Math.hypot(a[0] - q[0], a[1] - q[1]) < 1.6 || (i && dist(q, s[i - 1], a) < 1.4))); if (near || o.type === 'image' || o.type === 'text') return { page, obj: o }; if (!isLine(o.kind)) soft ??= { page, obj: o }; }
    if (l.kind === 'flow') { const c = (flow.pages[page]?.items || []).filter(i => i.word >= 0 && !i.hide && inB(i.box)); if (c.length) { const d = i => Math.abs((i.box.y0 + i.box.y1) / 2 - p[1]) + Math.abs((i.box.x0 + i.box.x1) / 2 - p[0]) * .2 + (i.img || i.table ? 50 : 0); return { page, word: c.sort((a, b) => d(a) - d(b))[0].word }; } }
  } return soft;
}
const dist = (p, a, b) => { const x = b[0] - a[0], y = b[1] - a[1], t = clamp(((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x * x + y * y || 1), 0, 1); return Math.hypot(p[0] - a[0] - x * t, p[1] - a[1] - y * t); };
const same = (a, b) => a && b && a.page === b.page && a.obj === b.obj && a.word === b.word;

/** Сдвиг, масштаб и поворот выделенного вокруг точки. start — исходные параметры. */
function transform(start, dx, dy, s, r, [px, py]) {
  for (const q of start) { const c = Math.cos(r) * s, n = Math.sin(r) * s, x = q.cx - px, y = q.cy - py, mx = px + x * c - y * n + dx - q.cx, my = py + x * n + y * c + dy - q.cy; if (q.sel.obj) { const o = q.sel.obj; o.x = q.x + mx; o.y = q.y + my; o.s = q.s * s; o.r = q.r + r; } else doc.tweaks[q.sel.word] = { ...q.t, dx: (q.t.dx || 0) + mx, dy: (q.t.dy || 0) + my, s: (q.t.s || 1) * s, r: (q.t.r || 0) + r }; }
  if (start.some(q => !q.sel.obj)) for (const q of start) if (q.its) q.its.forEach(([it, o]) => { const cx = (o.b.x0 + o.b.x1) / 2, cy = (o.b.y0 + o.b.y1) / 2, T = doc.tweaks[q.sel.word], ddx = T.dx - (q.t.dx || 0), ddy = T.dy - (q.t.dy || 0), c = Math.cos(r) * s, n = Math.sin(r) * s; if (it.img) { it.w = o.w * s; it.h = o.h * s; it.x = cx - it.w / 2 + ddx; it.y = cy - it.h / 2 + ddy; it.box = { x0: it.x, y0: it.y, x1: it.x + it.w, y1: it.y + it.h }; } else { it.strokes = o.st.map(l => l.map(p => { const X = p[0] - cx, Y = p[1] - cy; return [cx + X * c - Y * n + ddx, cy + X * n + Y * c + ddy, p[2]]; })); it.box = bbox(it.strokes); } });
}
const grab = () => sel.map(s => { const b = boxOf(s), o = s.obj; if (o) { const m = mid(geom(o).box); return { sel: s, cx: o.x + m[0], cy: o.y + m[1], x: o.x, y: o.y, s: o.s || 1, r: o.r || 0 }; } return { sel: s, cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2, t: { ...doc.tweaks[s.word] }, its: items(s).map(it => [it, { b: { ...it.box }, st: it.strokes, w: it.w, h: it.h }]) }; });

// ---------- мышь и перо ----------
let marq = null, inkLast = null;
const pos = (e, c) => { const b = c.getBoundingClientRect(); return [(e.clientX - b.left) / zoom, (e.clientY - b.top) / zoom]; };
function target() { // слой, куда рисуем
  const L = doc.pages[cur].layers; let l = L.find(q => q.id === curLayer); if (!l || l.kind === 'flow') l = L.slice().reverse().find(q => q.kind !== 'flow' && !q.locked); if (!l) { l = newLayer('Рисунки'); L.push(l); } if (l.locked) { status('Слой закрыт замком'); return null; } if (!l.visible) l.visible = true; curLayer = l.id; return l;
}
function drag(c, move, up) { const m = e => move(e), u = e => { removeEventListener('pointermove', m); removeEventListener('pointerup', u); removeEventListener('pointercancel', u); up(e); }; addEventListener('pointermove', m); addEventListener('pointerup', u); addEventListener('pointercancel', u); }
function hover(e) { const c = e.currentTarget, i = +c.parentNode.dataset.i; if (tool !== 'select') { c.style.cursor = 'crosshair'; return; } const p = pos(e, c), h = sel[0]?.page === i && handles().find(h => Math.hypot(h[1] - p[0], h[2] - p[1]) < 8 / zoom); c.style.cursor = h ? h[0] === 'rot' ? 'grab' : h[0] === 'width' ? 'ew-resize' : h[0][0] === 'p' ? 'move' : 'nwse-resize' : hit(i, p) ? 'move' : 'default'; }
function down(e) {
  if (e.button) return; const c = e.currentTarget, page = +c.parentNode.dataset.i, p = pos(e, c); document.activeElement?.blur?.(); goPage(page);
  if (tool === 'select') return selectDown(e, c, page, p); if (tool === 'erase') return eraseDown(c, page, p); const l = target(); if (!l) return; const x = c.getContext('2d');
  if (tool === 'pen') {
    const pr = q => q.pointerType === 'mouse' || !q.pressure ? 1 : .55 + q.pressure * .9, s = [[...p, pr(e)]];
    drag(c, v => { for (const q of v.getCoalescedEvents?.() || [v]) { const n = pos(q, c), a = s[s.length - 1]; if (v.shiftKey) s.splice(1, s.length, [...n, 1]); else if (Math.hypot(n[0] - a[0], n[1] - a[1]) > .25) s.push([a[0] * .35 + n[0] * .65, a[1] * .35 + n[1] * .65, a[2] * .6 + pr(q) * .4]); } if (v.shiftKey) paint(page); drawInk(x, [v.shiftKey ? s : s.slice(-3)], { ...pen, fine: false }); },
      () => { const t = Date.now(); if (inkLast && t - inkLast.t < 1600 && l.objects.includes(inkLast.o) && inkLast.o.color === pen.color && inkLast.o.width === pen.width) { inkLast.o.strokes.push(s); inkLast.o.rev = (inkLast.o.rev || 0) + 1; inkLast.t = t; } else { const o = { id: uid(), type: 'ink', x: 0, y: 0, strokes: [s], color: pen.color, width: pen.width, seed: t % 1e6 }; l.objects.push(o); inkLast = { o, t }; } paint(page); commit(); panel(); }); return;
  }
  if (tool === 'text') { drag(c, () => {}, () => putText(p)); return; }
  const o = { id: uid(), type: 'shape', kind: tool, x: p[0], y: p[1], w: .1, h: .1, style: pen.ruler ? 'ruler' : 'hand', color: pen.color, width: pen.width, seed: Date.now() % 1e6 }; l.objects.push(o);
  drag(c, v => { const q = pos(v, c); fit(o, p, q, v.shiftKey); paint(page); }, () => { if (Math.hypot(o.w, o.h) < 3) { if (isLine(o.kind)) o.w = 30, o.h = 0; else o.w = 36, o.h = 20; } setTool('select'); sel = [{ page, obj: o }]; tab = 'props'; repaint(); commit(); panel(); });
}
function fit(o, a, b, sq) { let w = b[0] - a[0], h = b[1] - a[1]; if (isLine(o.kind)) { if (sq || Math.abs(h) < 1) { if (Math.abs(w) > Math.abs(h)) h = 0; else w = 0; } else if (Math.abs(w) < 1) w = 0; o.x = a[0]; o.y = a[1]; o.w = w; o.h = h; } else { if (sq) h = Math.sign(h || 1) * Math.abs(w); o.x = Math.min(a[0], a[0] + w); o.y = Math.min(a[1], a[1] + h); o.w = Math.max(2, Math.abs(w)); o.h = Math.max(2, Math.abs(h)); } }
function add(l, o) { o = { id: uid(), seed: Math.floor(Math.random() * 1e6), ...o }; l.objects.push(o); setTool('select'); sel = [{ page: cur, obj: o }]; tab = 'props'; repaint(); commit(); panel(); return o; }
function eraseDown(c, page, p) {
  let ch = false; const go = q => { for (const l of doc.pages[page].layers) if (l.visible && !l.locked) for (const o of l.objects.slice()) if (o.type === 'ink' && !o.hidden) { const b = toLocal(o, q), n = o.strokes.filter(s => !s.some((a, i) => dist(b, s[Math.max(0, i - 1)], a) < 1.5)); if (n.length !== o.strokes.length) { const keep = toPage(o, [0, 0]); o.strokes = n; o.rev = (o.rev || 0) + 1; if (n.length) { const k = toPage(o, [0, 0]); o.x += keep[0] - k[0]; o.y += keep[1] - k[1]; } else l.objects.splice(l.objects.indexOf(o), 1); ch = true; paint(page); } } }; go(p); drag(c, e => go(pos(e, c)), () => { if (ch) { sel = []; dropOrphans(); relayout(); commit(); } else status('Ластик стирает линии, нарисованные пером. Слова и фигуры удаляются клавишей Delete.'); });
}
function selectDown(e, c, page, p) {
  const h = sel[0]?.page === page && handles().find(h => Math.hypot(h[1] - p[0], h[2] - p[1]) < 8 / zoom);
  let t, had; if (!h) {
    t = hit(page, p); had = t && sel.some(s => same(s, t));
    if (e.shiftKey && t) { const g = whole(t); sel = sel.filter(s => s.page === page && !g.some(q => same(q, s))).concat(had ? [] : g); repaint(); panel(); return; }
    if (!t) { if (!e.shiftKey) sel = []; repaint(); panel(); marq = { page, x0: p[0], y0: p[1], x1: p[0], y1: p[1] }; drag(c, v => { const q = pos(v, c); marq.x1 = q[0]; marq.y1 = q[1]; paint(page); }, () => { const m = { x0: Math.min(marq.x0, marq.x1), x1: Math.max(marq.x0, marq.x1), y0: Math.min(marq.y0, marq.y1), y1: Math.max(marq.y0, marq.y1) }; marq = null; const inside = b => { const x = (b.x0 + b.x1) / 2, y = (b.y0 + b.y1) / 2; return x > m.x0 && x < m.x1 && y > m.y0 && y < m.y1; }; if (m.x1 - m.x0 > 1) { const set = new Set(); for (const l of doc.pages[page].layers) if (l.visible && !l.locked) { if (l.kind === 'flow') for (const i of flow.pages[page]?.items || []) if (i.word >= 0 && !i.hide && inside(i.box) && !set.has(i.word)) { set.add(i.word); sel.push({ page, word: i.word }); } for (const o of l.objects) if (!o.hidden && inside(objBox(o))) sel.push({ page, obj: o }); } } repaint(); panel(); }); return; }
    if (!had) { sel = whole(t); repaint(); panel(); }
    if (t.obj) curLayer = layerOf(page, t.obj).id;
  }
  const start = grab(), b = selBox(), o = solo(), C = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2], k = zoom * devicePixelRatio, base = new OffscreenCanvas(c.width, c.height), x = base.getContext('2d'), words = new Set(sel.filter(s => !s.obj).map(s => s.word)), objs = new Set(sel.map(s => s.obj)); x.setTransform(k, 0, 0, k, 0, 0); drawBack(x, page); drawPage(x, page, { skip: q => objs.has(q) || (q.word !== undefined && words.has(q.word)) }); let moved = false; const o0 = o && { ...o }, right = o?.type === 'text' ? geom(o).box.x1 : 0, ends = o?.type === 'shape' && isLine(o.kind) && [toPage(o, [0, 0]), toPage(o, [o.w, o.h])];
  drag(c, v => {
    const q = pos(v, c), dx = q[0] - p[0], dy = q[1] - p[1]; if (!moved && Math.hypot(dx, dy) * zoom < 3) return; moved = true;
    if (!h) { let X = dx, Y = dy; if (v.shiftKey) Math.abs(dx) > Math.abs(dy) ? Y = 0 : X = 0; transform(start, X, Y, 1, 0, C); }
    else if (h[0] === 'rot') { let a = Math.atan2(q[1] - C[1], q[0] - C[0]) - Math.atan2(p[1] - C[1], p[0] - C[0]); if (v.shiftKey) a = Math.round(a / (Math.PI / 12)) * Math.PI / 12; transform(start, 0, 0, 1, a, C); }
    else if (h[0] === 'scale') { const A = [b.x0, b.y0]; transform(start, 0, 0, clamp(Math.hypot(q[0] - A[0], q[1] - A[1]) / Math.hypot(p[0] - A[0], p[1] - A[1]), .1, 10), 0, A); }
    else if (h[0] === 'size') { const s = o.s || 1, l = [o0.x, o0.y]; o.w = Math.max(2, o0.w + dx / s); o.h = Math.max(2, v.shiftKey ? o.w * o0.h / o0.w : o0.h + dy / s); o.x = l[0] - (o.w - o0.w) / 2 * (1 - s); o.y = l[1] - (o.h - o0.h) / 2 * (1 - s); }
    else if (h[0] === 'width') { const n = right + dx / (o.s || 1); o.w = Math.max(10, dx > 0 ? Math.max(o0.w, n) : n); } else { const e2 = ends.slice(); e2[h[0] === 'p0' ? 0 : 1] = q; o.s = 1; o.r = 0; fit(o, ...e2, v.shiftKey); }
    paint(page, base);
  }, v => {
    if (!moved) { if (had && sel.length > 1) { sel = whole(t); repaint(); panel(); } return; }
    if (!h) { const to = document.elementsFromPoint(v.clientX, v.clientY).find(q => q.parentNode?.className?.startsWith?.('page')), n = to ? +to.parentNode.dataset.i : page; if (n !== page) { const A = c.getBoundingClientRect(), B = to.getBoundingClientRect(); for (const s of sel) if (s.obj) { const l = layerOf(page, s.obj); l.objects.splice(l.objects.indexOf(s.obj), 1); const d = doc.pages[n].layers.slice().reverse().find(q => q.kind !== 'flow') || doc.pages[n].layers[0]; d.objects.push(s.obj); s.obj.x += (A.left - B.left) / zoom; s.obj.y += (A.top - B.top) / zoom; s.page = n; } sel = sel.filter(s => s.obj); cur = n; } }
    repaint(); commit(); panel();
  });
}
async function dbl(e) {
  if (tool !== 'select' || space) return; const t = hit(+e.currentTarget.parentNode.dataset.i, pos(e, e.currentTarget)); if (!t) return;
  if (t.obj) return editObj(t.obj);
  showWord(t.word);
}
/** Показывает место слова в тексте слева. */
function showWord(w) {
  side('l', true); const [a, b] = flow.src[w], p = pageAt(a, cur), o = flow.pages[p].at, T = $('#text'); if (p !== cur) goPage(p, true); T.focus(); T.setSelectionRange(a - o, b - o); T.scrollTop = Math.max(0, T.value.slice(0, a - o).split('\n').reduce((s, l) => s + Math.max(1, Math.ceil(l.length / 38)), 0) * 21 - 150);
}
async function editObj(o) { if (o.type === 'text') { const t = await ask('Надпись от руки', o.text); if (t) o.text = t; else return; } else if (o.type === 'shape') { const t = await ask('Подпись в фигуре', o.label || ''); if (t === null) return; o.label = t; } else return; repaint(); commit(); panel(); }

// ---------- действия с выделенным ----------
function remove() { flush(); if (!sel.length) return; const w = sel.filter(s => !s.obj).map(s => s.word); for (const s of sel) if (s.obj) { const l = layerOf(s.page, s.obj); l?.objects.splice(l.objects.indexOf(s.obj), 1); } sel = []; dropWords(w); dropOrphans(); relayout(); commit(); }
const cloneObj = (o, d = 4) => ({ ...structuredClone(o), id: uid(), x: o.x + d, y: o.y + d });
function paste(list, d) { const l = target(); if (!l || !list?.length) return; sel = list.map(o => { const n = cloneObj(o, d); l.objects.push(n); return { page: cur, obj: n }; }); repaint(); commit(); panel(); }
function copySel() { clip = sel.map(s => s.obj ? structuredClone(s.obj) : inkFromWord(s)); }
const inkFromWord = s => { const st = items(s).flatMap(i => i.strokes || []); return { id: uid(), type: 'ink', x: 0, y: 0, strokes: structuredClone(st), color: doc.tweaks[s.word]?.color || doc.style.color, width: doc.style.width, seed: s.word + 2 }; };
function detach() { const w = sel.filter(s => !s.obj && items(s).some(i => i.strokes)), l = w.length && target(); if (!l) return; sel = w.map(s => { const o = inkFromWord(s); l.objects.push(o); doc.tweaks[s.word] = { ...doc.tweaks[s.word], hide: true, out: o.id }; return { page: s.page, obj: o }; }); relayout(); commit(); }
function reroll() { for (const s of sel) if (s.obj) s.obj.seed = Math.floor(Math.random() * 1e6); else doc.tweaks[s.word] = { ...doc.tweaks[s.word], seed: Math.floor(Math.random() * 1e6) }; relayout(); commit(); }
function order(d) { for (const s of sel) if (s.obj) { const a = layerOf(s.page, s.obj).objects; a.splice(a.indexOf(s.obj), 1); d > 0 ? a.push(s.obj) : a.unshift(s.obj); } repaint(); commit(); }
/** Картинка со схемой -> линии ручкой. */
function redraw(o) {
  const im = images.get(o.asset); if (!im) return; const k = Math.min(1, 1500 / Math.max(im.naturalWidth, im.naturalHeight)), w = Math.round(im.naturalWidth * k), h = Math.round(im.naturalHeight * k), c = new OffscreenCanvas(w, h), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(im, 0, 0, w, h);
  const m = inkMask({ data: x.getImageData(0, 0, w, h).data, w, h }, .75); tidy(m.mask, w, h, 8, 2); const f = o.w / w, j = hash(o.id), st = traceMask(m.mask, w, h, { smooth: 3, step: 4 }).filter(l => l.length > 1).map(l => l.map(p => [p[0] * f + Math.sin(p[1] * .021 + j) * .18 + Math.sin(p[0] * .05) * .07, p[1] * f + Math.sin(p[0] * .019 + j) * .18 + Math.sin(p[1] * .047) * .07, 1]));
  if (!st.length) return status('На картинке не нашлось линий'); const b0 = objBox(o), n = { id: o.id, type: 'ink', x: 0, y: 0, strokes: st, color: pen.color, width: pen.width, seed: 5 }, l = layerOf(sel[0].page, o); l.objects.splice(l.objects.indexOf(o), 1, n); n.s = o.s || 1; n.r = o.r || 0; const b = objBox(n); n.x = (b0.x0 + b0.x1 - b.x0 - b.x1) / 2; n.y = (b0.y0 + b0.y1 - b.y0 - b.y1) / 2; sel = [{ page: sel[0].page, obj: n }]; repaint(); commit(); panel();
}

// ---------- панели ----------
const btn = (t, f, p = {}) => el('button', { textContent: t, onclick: f, ...p });
const range = (t, v, a, b, st, f, done = commit) => { const o = el('output', { textContent: v }), i = el('input', { type: 'range', min: a, max: b, step: st, value: v, ariaLabel: t }); let q; i.oninput = () => { o.textContent = i.value; clearTimeout(q); q = setTimeout(() => f(+i.value), 60); }; i.onchange = () => { clearTimeout(q); f(+i.value); done(); }; return el('div', { className: 'row' }, el('label', { textContent: t }), i, o); };
const select = (t, v, opts, f) => { const s = el('select', { ariaLabel: t }); for (const k in opts) s.append(el('option', { value: k, textContent: opts[k] })); s.value = v; s.onchange = () => f(s.value); return el('div', { className: 'row' }, el('label', { textContent: t }), s); };
const check = (t, v, f) => { const i = el('input', { type: 'checkbox', checked: v }); i.onchange = () => f(i.checked); return el('div', { className: 'row' }, el('label', {}, i, ' ' + t)); };
const colors = (v, f) => { const d = el('div', { className: 'sw' }); for (const c of COLORS) { const b = btn('', () => f(c), { className: c === v ? 'on' : '', title: c, ariaLabel: 'Цвет ' + c }); b.style.background = c; d.append(b); } const i = el('input', { type: 'color', value: v, title: 'Другой цвет' }); i.onchange = () => f(i.value); d.append(i); return d; };
function panel() {
  if (!$('#panel')) return; const P = $('#panel'), top = P.scrollTop; P.replaceChildren(); document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === tab)); ({ layers: layersPanel, props: propsPanel, hand: handPanel, paper: paperPanel })[tab](P); P.scrollTop = top; document.querySelector('[data-a=undo]').disabled = hi < 1; document.querySelector('[data-a=redo]').disabled = hi >= hist.length - 1;
}
const ic = (k, title, f, cls = '') => { const b = btn('', f, { title, ariaLabel: title, className: 'ic ' + cls }); b.innerHTML = `<svg viewBox="0 0 24 24"><path d="${{ eye: 'M2 12c3-5 6-7 10-7s7 2 10 7c-3 5-6 7-10 7s-7-2-10-7zM9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0', eyeoff: 'M2 12c3-5 6-7 10-7s7 2 10 7c-3 5-6 7-10 7s-7-2-10-7zM4 21L20 3', lock: 'M5 11h14v9H5zM8 11V7a4 4 0 0 1 8 0v4', unlock: 'M5 11h14v9H5zM8 11V7a4 4 0 0 1 7.500-2', del: 'M6 6l12 12M18 6L6 18', open: 'M6 9l6 6 6-6', shut: 'M9 6l6 6-6 6', prev: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7' }[k]}"/></svg>`; return b; };
const short = t => { t = t.replace(/\[\[|\]\]|__|~~|\$/g, '').replace(/\s+/g, ' ').trim(); return t ? ` «${t.length > 26 ? t.slice(0, 25) + '…' : t}»` : ''; }, closed = new Set();
const objName = o => o.type === 'ink' ? 'Рисунок пером' : o.type === 'image' ? 'Картинка' : o.type === 'text' ? 'Надпись' + short(o.text) : SHAPES[o.kind] + short(o.label || '');
const blockName = b => { const s = doc.text.slice(b.a, b.b); return b.t === 'table' ? 'Таблица' + short(s.split('|').map(q => q.trim()).find(Boolean) || '') : b.t === 'img' ? 'Картинка' : { head: 'Заголовок', p: 'Абзац', list: 'Пункт', math: 'Формула' }[b.t] + short(s.replace(b.t === 'head' ? /^\s*#+/ : b.t === 'list' ? /^\s*[-•–*]/ : /^$/, '')); };
/** Слои открытой страницы, внутри каждого — всё, что на нём лежит. */
function layersPanel(P) {
  const pg = doc.pages[cur], upd = () => { repaint(); commit(); panel(); }; if (!pg.layers.some(l => l.id === curLayer)) curLayer = pg.layers.findLast(l => l.kind !== 'flow')?.id || null;
  P.append(el('div', { className: 'pgnav' }, ic('prev', 'Предыдущая страница', () => goPage(cur - 1, true)), el('h3', { textContent: `Страница ${cur + 1} из ${doc.pages.length}` }), ic('next', 'Следующая страница', () => goPage(cur + 1, true))));
  const rows0 = []; /** Перенос слоя мышью: над серединой строки — выше неё, под серединой — ниже. */
  const drag = (d, l) => d.onpointerdown = e => {
    if (e.button || e.target.closest('button')) return; const y0 = e.clientY; let to = null, on = false; const mark = () => rows0.forEach(q => { q.d.classList.toggle('drop', !!on && to?.q === q && to.up); q.end.classList.toggle('dropb', !!on && to?.q === q && !to.up); });
    const move = v => { if (!on && Math.abs(v.clientY - y0) < 6) return; if (!on) { on = true; d.classList.add('lift'); d.setPointerCapture(e.pointerId); } const q = rows0.findLast(q => q.d.getBoundingClientRect().top <= v.clientY) || rows0[0], r = q.d.getBoundingClientRect(); to = { q, up: v.clientY < r.top + r.height / 2 }; mark(); };
    const end = v => { removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); const was = on; on = false; mark(); d.classList.remove('lift'); if (!was || !to || v.type !== 'pointerup' || to.q.l === l) return; const L = pg.layers, old = L.slice(); L.splice(L.indexOf(l), 1); L.splice(L.indexOf(to.q.l) + (to.up ? 1 : 0), 0, l); if (L.some((q, i) => q !== old[i])) { curLayer = l.id; setTimeout(upd); } };
    addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  };
  const ops = {
    copy(l) { if (!l || l.kind === 'flow') return status('Выберите обычный слой'); const n = { ...structuredClone(l), id: uid(), name: l.name + ' копия' }; n.objects.forEach(o => o.id = uid()); pg.layers.splice(pg.layers.indexOf(l) + 1, 0, n); curLayer = n.id; upd(); },
    merge(l) { const i = pg.layers.indexOf(l), t = pg.layers[i - 1]; if (i < 1 || l.kind === 'flow') return status('Снизу нет слоя для слияния'); if (l.locked || t.locked) return status('Слой закрыт замком'); t.objects.push(...l.objects); pg.layers.splice(i, 1); curLayer = t.id; upd(); },
    del(l) { if (!l || l.kind === 'flow') return status('Слой текста удалить нельзя, его можно скрыть'); if (l.locked) return status('Слой закрыт замком'); pg.layers.splice(pg.layers.indexOf(l), 1); curLayer = null; sel = []; dropOrphans(); relayout(); commit(); },
    all(l) { if (!l) return; if (l.locked || !l.visible) return status(l.locked ? 'Слой закрыт замком' : 'Слой скрыт'); const w = l.kind === 'flow' ? [...new Set((flow.pages[cur]?.items || []).filter(i => i.word >= 0 && !i.hide).map(i => i.word))].map(word => ({ page: cur, word })) : []; sel = w.concat(l.objects.filter(o => !o.hidden).map(obj => ({ page: cur, obj }))); setTool('select'); },
    move(l, d) { const i = pg.layers.indexOf(l); pg.layers.splice(i, 1); pg.layers.splice(i + d, 0, l); curLayer = l.id; upd(); }
  };
  const layerMenu = l => { const i = pg.layers.indexOf(l), text = l.kind === 'flow'; curLayer = l.id; document.querySelectorAll('#panel .layer').forEach((q, j) => q.classList.toggle('on', rows0[j].l === l)); opac(); return [['Переименовать', () => rename(l)], [l.visible ? 'Скрыть слой' : 'Показать слой', () => { l.visible = !l.visible; sel = []; upd(); }], [l.locked ? 'Снять замок' : 'Закрыть замком', () => { l.locked = !l.locked; sel = []; upd(); }], ['Выделить всё на слое', () => ops.all(l), { off: l.locked || !l.visible }], null, ['Поднять выше', () => ops.move(l, 1), { off: i === pg.layers.length - 1 }], ['Опустить ниже', () => ops.move(l, -1), { off: !i }], null, ['Копия слоя', () => ops.copy(l), { off: text }], ['Слить вниз', () => ops.merge(l), { off: text || !i || l.locked || pg.layers[i - 1].locked }], ['Удалить слой', () => ops.del(l), { off: text || l.locked, red: true }]]; }, rename = async l => { const t = await ask('Название слоя', l.name, '', true); if (t) { l.name = t; upd(); } };
  for (const l of pg.layers.slice().reverse()) {
    const blocks = l.kind === 'flow' ? flow.blocks.map(b => [b, wordsOn(cur, b)]).filter(e => e[1].length) : [], count = blocks.length + l.objects.length;
    const d = el('div', { className: 'layer' + (l.id === curLayer ? ' on' : '') }), n = el('span', { className: 'n', textContent: `${l.name} (${count})`, title: 'Двойной щелчок — переименовать' });
    n.ondblclick = () => rename(l); onMenu(d, () => layerMenu(l)); d.onclick = e => { if (!e.target.closest('button') && curLayer !== l.id) { curLayer = l.id; document.querySelectorAll('.layer').forEach(q => q.classList.toggle('on', q === d)); opac(); } };
    const rec = { d, l, end: d }; rows0.push(rec); drag(d, l);
    const shut = closed.has(l.id); d.append(ic(shut ? 'shut' : 'open', shut ? 'Показать содержимое' : 'Свернуть', () => { shut ? closed.delete(l.id) : closed.add(l.id); panel(); }), n, ic(l.locked ? 'lock' : 'unlock', l.locked ? 'Разрешить изменения' : 'Запретить изменения', () => { l.locked = !l.locked; sel = []; upd(); }, l.locked ? '' : 'off'), ic(l.visible ? 'eye' : 'eyeoff', l.visible ? 'Скрыть слой' : 'Показать слой', () => { l.visible = !l.visible; sel = []; upd(); }, l.visible ? '' : 'off')); P.append(d); if (shut) continue;
    const box = el('div', { className: 'subs' + (l.visible ? '' : ' dim') }), free = f => () => l.locked ? status('Слой закрыт замком') : f(), pick = list => free(() => { if (!l.visible) return status('Слой скрыт'); curLayer = l.id; if (tool !== 'select') setTool('select'); sel = list; repaint(); panel(); }), on = list => list.length && list.every(q => sel.some(s => same(s, q)));
    const row = (name, list, hidden, ...b) => { const t = btn(name, pick(list), { className: 'n', title: name }); return onMenu(el('div', { className: 'sub' + (on(list) ? ' on' : '') + (hidden ? ' dim' : '') }, t, ...b), () => { if (l.locked || !l.visible || !list.length) return [[hidden ? 'Показать' : 'Выделить', () => (hidden ? b[0] : t).click()]]; pick(list)(); return selMenu(); }); }, rows = [];
    for (const o of l.objects.slice().reverse()) { const one = [{ page: cur, obj: o }]; rows.push(row(objName(o), o.hidden ? [] : one, o.hidden, ic(o.hidden ? 'eyeoff' : 'eye', o.hidden ? 'Показать' : 'Скрыть', free(() => { o.hidden = !o.hidden; sel = sel.filter(s => s.obj !== o); upd(); }), o.hidden ? 'off' : ''), ic('del', 'Удалить', free(() => { sel = one; remove(); })))); }
    for (const [b, w] of blocks) rows.push(row(blockName(b), w, false, ic('del', 'Удалить из текста', free(() => { sel = []; dropWords(Array.from({ length: b.w1 - b.w0 }, (_, i) => b.w0 + i)); dropOrphans(); relayout(); commit(); }))));
    box.append(...rows.slice(0, 80)); if (rows.length > 80) box.append(el('p', { className: 'note', textContent: `и ещё ${rows.length - 80}` })); if (!rows.length) box.append(el('p', { className: 'note', textContent: 'пусто' })); P.append(box); rec.end = box;
  }
  const box = el('div'), act = () => pg.layers.find(l => l.id === curLayer), opac = () => { const l = act(); box.replaceChildren(); if (l) box.append(range(`Непрозрачность «${l.name}»`, l.opacity, .1, 1, .05, v => { l.opacity = v; repaint(); })); };
  P.append(el('div', { className: 'wrap' }, btn('+ Слой', () => { let k = pg.layers.length; while (pg.layers.some(l => l.name === 'Слой ' + k)) k++; const l = newLayer('Слой ' + k); pg.layers.push(l); curLayer = l.id; upd(); }),
    btn('Копия', () => ops.copy(act())), btn('Слить вниз', () => ops.merge(act())), btn('Удалить слой', () => ops.del(act())), btn('Выделить всё на слое', () => ops.all(act()))), box); opac();
  P.append(el('h3', { textContent: 'Страницы' }), el('div', { className: 'wrap' }, btn('+ Пустая страница', addPage), btn(`Удалить страницу ${cur + 1}`, dropPage)), el('p', { className: 'note', textContent: 'У каждой страницы свои слои. Верхний в списке лежит поверх остальных, порядок меняется мышью.' }));
}
function addPage() { flush(); const p = newPage(); p.keep = true; doc.pages.push(p); sel = []; relayout(); commit(); goPage(doc.pages.length - 1, true); }
/** Удаляет открытую страницу вместе с её текстом и рисунками. */
function dropPage() {
  flush(); const i = cur, p = flow.pages[i], T = doc.text; sel = [];
  if (p) { const e = pageEnd(i), n = flow.pages[i + 1], t = p.hard ? T.slice(0, Math.max(0, p.hard[0] - 1)) + T.slice(e) : i === 0 && n?.hard ? T.slice(n.at) : T.slice(0, p.at) + T.slice(e), w = layout(t, writer, doc.style, frame, { imgs: doc.assets }).words; doc.tweaks = rekey(doc.tweaks, flow.words, w); doc.text = t; }
  doc.pages.splice(i, 1); if (!doc.pages.length) doc.pages.push(newPage()); curLayer = null; flow = layout(doc.text, writer, doc.style, frame, { imgs: doc.assets }); dropOrphans(); relayout(); commit(); goPage(cur, true); status(`Страница ${i + 1} удалена. Ctrl+Z вернёт её`);
}
function propsPanel(P) {
  const ch = f => v => { for (const s of sel) if (s.obj) f(s.obj, v); repaint(); };
  if (!sel.length) { P.append(el('h3', { textContent: 'Перо и фигуры' }), colors(pen.color, c => { pen.color = c; panel(); }), range('Толщина, мм', pen.width, .2, 1.2, .02, v => pen.width = v, () => {}), check('По линейке', pen.ruler, v => pen.ruler = v), el('p', { className: 'note', textContent: 'Щёлкните по слову или фигуре, чтобы изменить. Рамкой выделяется несколько сразу. С Shift линии ровные. Пробел + мышь двигает лист.' })); return; }
  const o = solo(), words = sel.filter(s => !s.obj);
  P.append(el('h3', { textContent: sel.length > 1 ? (words.length === sel.length && words.some(s => isTable(s.word)) && words.every(s => blockOf(s.word) === blockOf(words[0].word)) ? 'Таблица' : `Выделено: ${sel.length}`) : o ? { ink: 'Рисунок пером', text: 'Надпись', image: 'Картинка', shape: SHAPES[o.kind] }[o.type] : isTable(words[0].word) ? 'Таблица' : `Слово «${flow.words[words[0].word]}»` }));
  P.append(colors(o?.color || doc.tweaks[words[0]?.word]?.color || doc.style.color, c => { for (const s of sel) if (s.obj) s.obj.color = c; else doc.tweaks[s.word] = { ...doc.tweaks[s.word], color: c }; repaint(); commit(); panel(); }));
  if (sel.some(s => s.obj && s.obj.type !== 'image')) P.append(range('Толщина, мм', o?.width || doc.style.width, .2, 1.2, .02, ch((q, v) => q.width = v)));
  if (o?.type === 'text' || o?.type === 'shape') P.append(range('Размер букв, мм', o.size || +(doc.style.size * (o.type === 'shape' ? .85 : 1)).toFixed(1), 1.4, 6, .1, ch((q, v) => q.size = v)), el('div', { className: 'wrap' }, btn(o.type === 'text' ? 'Изменить текст' : 'Подпись внутри', () => editObj(o), { className: 'primary' })));
  if (o?.type === 'shape') { P.append(check('По линейке', o.style === 'ruler', v => { o.style = v ? 'ruler' : 'hand'; repaint(); commit(); })); if (['rect', 'round'].includes(o.kind)) P.append(check('Штриховка', !!o.hatch, v => { o.hatch = v; repaint(); commit(); })); if (o.kind === 'grid') P.append(range('Строк', o.rows || 3, 1, 20, 1, ch((q, v) => q.rows = v)), range('Столбцов', o.cols || 3, 1, 12, 1, ch((q, v) => q.cols = v))); }
  const W = el('div', { className: 'wrap' }), pic = words.length === 1 && sel.length === 1 && items(words[0]).find(i => i.img);
  if (pic) W.append(btn('Перерисовать ручкой', () => { const l = target(); if (!l) return; const n = { id: uid(), type: 'image', asset: pic.img, x: pic.x, y: pic.y, w: pic.w, h: pic.h, seed: 1 }; l.objects.push(n); doc.tweaks[pic.word] = { ...doc.tweaks[pic.word], hide: true, out: n.id }; sel = [{ page: cur, obj: n }]; const s = sel; relayoutKeep(); sel = s; redraw(n); }, { className: 'primary' }));
  if (o?.type === 'image') W.append(btn('Перерисовать ручкой', () => redraw(o), { className: 'primary' })); if (o?.type !== 'ink' && o?.type !== 'image' && !pic) W.append(btn('Написать иначе', reroll)); if (words.length) W.append(btn('Открепить от текста', detach), btn('Вернуть на место', () => { for (const s of words) delete doc.tweaks[s.word]; relayout(); commit(); }));
  if (sel.some(s => s.obj)) W.append(btn('Наверх', () => order(1)), btn('Вниз', () => order(-1)), btn('Копия', () => paste(sel.filter(s => s.obj).map(s => s.obj)))); W.append(btn('Удалить', remove)); P.append(W);
  if (sel.some(s => s.obj)) { const L = {}; for (const l of doc.pages[sel[0].page].layers) L[l.id] = l.name; P.append(select('Слой', layerOf(sel[0].page, sel.find(s => s.obj).obj)?.id, L, id => { const t = doc.pages[sel[0].page].layers.find(l => l.id === id); for (const s of sel) if (s.obj) { const l = layerOf(s.page, s.obj); l.objects.splice(l.objects.indexOf(s.obj), 1); t.objects.push(s.obj); } repaint(); commit(); })); }
}
function handPanel(P) {
  const S = doc.style, set = k => v => { S[k] = v; relayoutKeep(); }, pc = k => [Math.round(S[k] * 100), 0, 100, 5, v => { S[k] = v / 100; relayoutKeep(); }];
  P.append(el('h3', { textContent: 'Ручка' }), colors(S.color, c => { S.color = c; geomCache.clear(); repaint(); commit(); panel(); }), select('Тип', S.pen, Object.fromEntries(Object.entries(PENS).map(([k, v]) => [k, v.name])), v => { S.pen = v; S.width = PENS[v].width; repaint(); commit(); panel(); }), range('Толщина, мм', S.width, .25, .9, .01, v => { S.width = v; repaint(); }),
    el('h3', { textContent: 'Размер и расстояния' }), range('Высота букв, мм', S.size, 1.4, 5, .1, set('size')), range('Шаг строк, мм', S.line, 5, 16, .5, set('line')), range('Между словами, мм', S.wordGap, 2, 10, .5, set('wordGap')), range('Ширина букв', S.letter, .7, 1.3, .05, set('letter')), range('Красная строка, мм', S.indent, 0, 30, 1, set('indent')),
    el('h3', { textContent: 'Живость, %' }), range('Разборчивость', ...pc('clear')), range('Разнообразие букв', ...pc('vary')), range('Дрожание строки', ...pc('wobble')), range('Наклон строк', ...pc('slope')), range('Неровное поле', ...pc('ragged')), range('Усталость руки', ...pc('fatigue')), range('Помарки', ...pc('typos')), check('Переносить слова', S.hyph, v => { S.hyph = v; relayoutKeep(); commit(); }), check('Заголовки по центру', S.headCenter, v => { S.headCenter = v; relayoutKeep(); commit(); }),
    el('div', { className: 'wrap' }, btn('Переписать всё заново', () => { S.seed = 1 + Math.floor(Math.random() * 1e6); relayout(); commit(); }), btn('Вернуть обычные', () => { Object.assign(S, STYLE, { seed: S.seed }); relayout(); commit(); })));
}
function relayoutKeep() { flush(); const f = document.activeElement; flow = layout(doc.text, writer, doc.style, frame, { tweaks: doc.tweaks, imgs: doc.assets }); while (doc.pages.length < flow.pages.length) doc.pages.push(newPage()); while (doc.pages.length > Math.max(1, flow.pages.length) && doc.pages.at(-1).layers.every(l => !l.objects.length) && !doc.pages.at(-1).keep) doc.pages.pop(); cur = Math.min(cur, doc.pages.length - 1); sel = sel.filter(s => s.page < doc.pages.length && (s.obj || items(s).length)); geomCache.clear(); build(); showText(); f?.focus?.(); }
function paperPanel(P) {
  const D = doc.paper, up = () => { relayout(); commit(); };
  P.append(el('h3', { textContent: 'Лист' }), select('Размер', D.size, Object.fromEntries(Object.entries(SIZES).map(([k, v]) => [k, v[2]])), async v => { D.size = v; if (v === 'TET') D.holes = false; D.redline = v === 'TET'; for (const k in doc.assets) if (doc.assets[k].sheet && images.get(k)) doc.assets[k].sheet = { ...await readSheet(k, { size: v, ...(doc.assets[k].sheet.hand ? { q: doc.assets[k].sheet.q } : {}) }), hand: doc.assets[k].sheet.hand }; flats.clear(); up(); }), select('Разметка', D.kind, KINDS, v => { D.kind = v; doc.style.line = v === 'line' ? D.lineStep || 8 : 10; up(); }));
  if (D.kind === 'line') P.append(select('Линейка', D.lineStep || 8, { 8: '8 мм', 7: '7 мм', 10: '10 мм' }, v => { D.lineStep = +v; doc.style.line = +v; up(); }));
  P.append(check('Отверстия под кольца', D.holes, v => { D.holes = v; up(); }), check('Красные поля', D.redline, v => { D.redline = v; up(); }), check('Чётные страницы зеркально', D.mirror, v => { D.mirror = v; up(); }), el('h3', { textContent: 'Отступы, мм' }));
  for (const [k, t] of [['l', 'У корешка'], ['r', 'Снаружи'], ['t', 'Сверху'], ['b', 'Снизу']]) P.append(range(t, D[k], 2, 40, 1, v => { D[k] = v; relayoutKeep(); }));
  const some = D.sheets.length, pg = doc.pages[cur], strip = el('div', { className: 'sheets' }); const name = s => `Лист ${D.sheets.indexOf(s) + 1}${s.side ? s.side === 'l' ? ', левый' : ', правый' : ''}`;
  D.sheets.forEach((s, i) => { const im = images.get(s.id), c = im && thumb(im); if (!c) return;
    const go = d => { D.sheets.splice(i, 1); D.sheets.splice(i + d, 0, s); up(); }, drop = () => { D.sheets.splice(i, 1); up(); }, flip = v => () => { s.side = v; up(); };
    strip.append(onMenu(el('div', { className: 'sheet' + (sheetAt(cur)?.id === s.id ? ' on' : '') }, btn('', () => sheetDlg(s.id), { title: 'Границы и клетка' }), el('span', { textContent: `${i + 1}. ${s.side ? s.side === 'l' ? 'левый' : 'правый' : 'лист'}` }), ic('del', 'Убрать лист', drop)), () => [['Границы и клетка', () => sheetDlg(s.id)], [`Поставить на страницу ${cur + 1}`, () => { pg.sheet = s.id; up(); }], null, ['Левая страница', flip('l'), { on: s.side === 'l' }], ['Правая страница', flip('r'), { on: s.side === 'r' }], ['Без стороны', flip(null), { on: !s.side }], null, ['Раньше', () => go(-1), { off: !i }], ['Позже', () => go(1), { off: i === some - 1 }], null, ['Убрать лист', drop, { red: true }]])); strip.lastChild.firstChild.append(c); });
  P.append(el('h3', { textContent: 'Фото настоящих листов' }), el('p', { className: 'note', textContent: some ? 'Щёлкните по листу, чтобы проверить границы. Правая кнопка меняет сторону и порядок.' : 'Снимите пустые листы на телефон и загрузите сразу несколько. Края, клетка и изгибы найдутся сами.' }), strip, el('div', { className: 'wrap' }, btn(some ? 'Добавить листы' : 'Загрузить листы', () => loadSheets(), { className: some ? '' : 'primary' }), btn(`Лист для страницы ${cur + 1}`, () => loadSheets(true)), ...(some ? [btn('Убрать все', () => { D.sheets = []; up(); })] : [])));
  if (some > 1) P.append(select('Порядок', D.order, { lr: 'Левый, правый', rl: 'Правый, левый', list: 'Как в списке' }, v => { D.order = v; up(); }));
  if (some || (pg.sheet && pg.sheet !== 'none')) P.append(select(`Страница ${cur + 1}`, pg.sheet || '', { '': some ? 'По порядку' : 'Обычная бумага', ...Object.fromEntries(D.sheets.map(s => [s.id, name(s)])), ...(pg.sheet && pg.sheet !== 'none' && !D.sheets.some(s => s.id === pg.sheet) ? { [pg.sheet]: 'Свой лист' } : {}), ...(some ? { none: 'Обычная бумага' } : {}) }, v => { if (v) pg.sheet = v; else delete pg.sheet; up(); }));
  if (pg.sheet && pg.sheet !== 'none' && !D.sheets.some(s => s.id === pg.sheet)) P.append(el('div', { className: 'wrap' }, btn('Границы своего листа', () => sheetDlg(pg.sheet))));
  P.append(...fxUI(() => commit()));
}
/** Галочки случайных эффектов: в «Бумаге» и в экспорте. */
function fxUI(done) { const F = doc.look.fx, N = doc.look.dent; return [el('h3', { textContent: 'Вмятины на бумаге при экспорте' }), ...Object.entries(DENTS).flatMap(([k, n]) => [check(n, !!N.on[k], v => { N.on[k] = v; done(); }), range('Сила', Math.round(N[k] * 100), 10, 100, 5, v => N[k] = v / 100, done)]), select('Свет', N.light, LIGHTS, v => { N.light = v; done(); }), el('h3', { textContent: 'Случайные эффекты при экспорте' }), ...Object.entries(FX).map(([k, n]) => check(n, !!F.on[k], v => { F.on[k] = v; done(); })), range('Как часто', Math.round(F.often * 100), 0, 100, 5, v => F.often = v / 100, done)]; }
const thumbs = new WeakMap(); // уменьшать большой снимок при каждом обновлении панели дорого
function thumb(im) { let c = thumbs.get(im); if (!c) { c = el('canvas', { width: 100, height: 136 }); const k = Math.max(100 / im.naturalWidth, 136 / im.naturalHeight), x = c.getContext('2d'); x.imageSmoothingQuality = 'medium'; x.drawImage(im, 50 - im.naturalWidth * k / 2, 68 - im.naturalHeight * k / 2, im.naturalWidth * k, im.naturalHeight * k); thumbs.set(im, c); } return c; }
/** Загружает снимки: набором для всего документа или один на открытую страницу. */
async function loadSheets(own) {
  const page = doc.pages[cur], files = await api.open({ filters: IMG, multi: !own }), D = doc.paper, got = []; let bad = 0; if (!files.length) return;
  files.sort((a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true })); const first = !D.sheets.length && !doc.pages.some(p => p.sheet && p.sheet !== 'none');
  for (const [n, f] of files.entries()) { status(`Разбираю лист ${n + 1} из ${files.length}…`, 0); await tick(); const id = await addAsset(await dataUrl(f)); if (!id) { bad++; continue; } try { doc.assets[id].sheet = await readSheet(id, first && !got.length ? { like: D.size } : { size: first ? doc.assets[got[0]].sheet.size : D.size }); got.push(id); } catch { delete doc.assets[id]; bad++; } } if (!got.length) return status('Не удалось прочитать снимки', 0);
  const S = got.map(id => doc.assets[id].sheet); if (first) { D.size = S[0].size; D.kind = S[0].kind; if (S[0].kind === 'line') { D.lineStep = S[0].step; doc.style.line = S[0].step; } else doc.style.line = 10; Object.assign(doc.look.fx.on, { fade: true, blur: true, frame: true, light: true }); }
  if (own) page.sheet = got[0]; else D.sheets.push(...got.map(id => ({ id, side: doc.assets[id].sheet.side }))); relayout(); commit();
  const c = k => S.filter(k).length; status(`Листов: ${got.length}, левых ${c(s => s.side === 'l')}, правых ${c(s => s.side === 'r')}. Клетка или линейка найдена: ${c(s => s.kind !== 'blank')}${bad ? `. Не прочитано: ${bad}` : ''}`, 12000);
}
/** Границы листа: найденная сетка поверх снимка, углы можно поправить мышью. */
async function sheetDlg(id) {
  const a = doc.assets[id], old = { ...a }; let s = a.sheet, q = s.q.map(p => p.slice()), hand = !!s.hand, kind = ''; const c = el('canvas'), x = c.getContext('2d'), say = el('p', { className: 'note' }), k = () => Math.min(820 / images.get(id).naturalWidth, innerHeight * .62 / images.get(id).naturalHeight);
  const dr = () => { const im = images.get(id), M = s.mesh, P = (i, j) => [M.pts[(j * M.n + i) * 2] * c.width, M.pts[(j * M.n + i) * 2 + 1] * c.height]; c.width = im.naturalWidth * k(); c.height = im.naturalHeight * k(); x.drawImage(im, 0, 0, c.width, c.height); x.save(); x.beginPath(); q.forEach((p, i) => x[i ? 'lineTo' : 'moveTo'](p[0] * c.width, p[1] * c.height)); x.closePath(); x.save(); x.clip(); x.strokeStyle = '#e02040a0'; x.lineWidth = 1; const ln = (n, f) => { x.beginPath(); for (let t = 0; t < n; t++) x[t ? 'lineTo' : 'moveTo'](...f(t)); x.stroke(); }; if (s.kind !== 'blank') for (let j = 0; j < M.m; j += s.kind === 'line' ? 2 : 1) ln(M.n, i => P(i, s.kind === 'line' ? Math.min(M.m - 1, j + Math.round((15 - M.y0) / M.dy) % 2) : j)); if (s.kind === 'grid') for (let i = 0; i < M.n; i++) ln(M.m, j => P(i, j)); x.restore(); x.beginPath(); q.forEach((p, i) => x[i ? 'lineTo' : 'moveTo'](p[0] * c.width, p[1] * c.height)); x.closePath(); x.strokeStyle = '#12a150'; x.lineWidth = 2.5; x.stroke(); x.fillStyle = '#fff'; for (const p of q) { x.beginPath(); x.arc(clamp(p[0] * c.width, 9, c.width - 9), clamp(p[1] * c.height, 9, c.height - 9), 8, 0, 7); x.fill(); x.stroke(); } x.restore(); say.textContent = `${{ grid: 'Клетка найдена, красные линии должны совпадать с клеткой на снимке.', line: 'Линейка найдена, красные линии должны совпадать со строками.', blank: 'Разметка не найдена, текст ляжет по углам листа.' }[s.kind]} Если край неверный, потяните угол мышью.`; };
  let last = Promise.resolve(), turnNo = 0; const again = () => last = (async () => { const me = ++turnNo, h = hand, r = await readSheet(id, { size: doc.paper.size, ...(h ? { q } : {}), ...(kind ? { kind } : {}) }); if (me !== turnNo) return; s = r; s.hand = h; if (!h) q = s.q.map(p => p.slice()); dr(); })().catch(e => status('Не удалось разобрать снимок: ' + e.message));
  c.onpointerdown = e => { if (e.button) return; const g = v => { const b = c.getBoundingClientRect(); return [clamp((v.clientX - b.left) / b.width, 0, 1), clamp((v.clientY - b.top) / b.height, 0, 1)]; }, p = g(e), i = q.reduce((m, v, j) => Math.hypot(v[0] - p[0], v[1] - p[1]) < Math.hypot(q[m][0] - p[0], q[m][1] - p[1]) ? j : m, 0); if (Math.hypot(q[i][0] - p[0], q[i][1] - p[1]) > .12) return; drag(c, v => { q[i] = g(v); dr(); }, () => { hand = true; again(); }); };
  const turn = async () => { const im = images.get(id), o = el('canvas', { width: im.naturalHeight, height: im.naturalWidth }), z = o.getContext('2d'); z.translate(o.width, 0); z.rotate(Math.PI / 2); z.drawImage(im, 0, 0); a.src = o.toDataURL('image/jpeg', .93); a.w = o.width; a.h = o.height; await loadImage(id); hand = false; await again(); }; dr();
  const yes = await modal('Границы и клетка', [say, c, el('div', { className: 'wrap' }, btn('Найти автоматически', () => { hand = false; kind = ''; again(); }), btn('Повернуть снимок', turn)), select('Разметка', kind, { '': 'Автоматически', grid: 'Клетка', line: 'Линейка', blank: 'Чистый лист' }, v => { kind = v; again(); })], 'Готово');
  await last; if (yes) { a.sheet = s; const l = doc.paper.sheets.find(q => q.id === id); if (l && !l.side) l.side = s.side; } else if (a.src !== old.src) { Object.assign(a, old); await loadImage(id); } flats.clear(); relayout(); commit();
}

// ---------- диалоги ----------
export function modal(title, body, ok = 'ОК', cls = '') { const d = $('#dlg'); d.className = cls; return new Promise(r => { let v = false; d.replaceChildren(titled(d, title), el('div', { className: 'dbody' }, ...body), el('div', { className: 'foot' }, btn('Отмена', () => d.close()), btn(ok, () => { v = true; d.close(); }, { className: 'primary' }))); d.onclose = () => r(v); d.showModal(); (d.querySelector('.dbody input[type=text],.dbody textarea') || d.querySelector('.primary')).focus({ preventScroll: true }); }); }
async function ask(title, val = '', note = '', one = false) { const t = el(one ? 'input' : 'textarea', { value: val, rows: 5, spellcheck: true }); if (one) t.type = 'text'; t.style.width = '440px'; t.onkeydown = e => { if (e.key === 'Enter' && (one || e.ctrlKey)) { e.preventDefault(); $('#dlg .primary').click(); } }; setTimeout(() => { t.focus(); t.select(); }, 30); return await modal(title, [t, ...(note ? [el('p', { className: 'note', textContent: note })] : [])]) ? t.value.trim() : null; }
async function askFormula() {
  const t = el('input', { type: 'text', value: '\\frac{a+b}{\\sqrt{x^2+1}} = \\sum_{i=1}^{n} x_i' }), c = el('canvas', { width: 700, height: 190 }), g = el('div', { className: 'wrap' }); const dr = async () => { const x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, 700, 190); const f = layout(`$$${t.value.replace(/\$/g, '') || ' '}$$`, writer, { ...doc.style, ragged: 0 }, () => ({ x: 0, y: 0, w: 130, h: 1e5 }), { single: true }), s = f.pages[0].items.flatMap(i => i.strokes), b = bbox(s), k = Math.min(5.4, 170 / (b.y1 - b.y0 || 1)); x.setTransform(k, 0, 0, k, 350 - (b.x0 + b.x1) / 2 * k, 95 - (b.y0 + b.y1) / 2 * k); drawInk(x, s, doc.style); }; t.oninput = dr;
  for (const [n, s] of [['дробь', '\\frac{a}{b}'], ['корень', '\\sqrt{x}'], ['степень', '^{2}'], ['индекс', '_{i}'], ['∑', '\\sum_{i=1}^{n}'], ['∫', '\\int_{a}^{b}'], ['предел', '\\text{lim}_{x\\to 0}'], ['матрица', '\\matrix{a&b\\\\c&d}'], ['система', '\\cases{x+y=1\\\\x-y=0}'], ['вектор', '\\vec{a}'], ...'α β γ δ λ μ π σ φ ω ≤ ≥ ≠ ≈ ± ∞ · × → ∂ ∈'.split(' ').map(q => [q, q])]) g.append(btn(n, () => { t.setRangeText(s, t.selectionStart, t.selectionEnd, 'end'); t.focus(); dr(); })); dr(); return await modal('Формула', [t, g, c], 'Вставить') ? t.value.replace(/\$/g, '').trim() : null;
}

// ---------- экспорт ----------
const tick = () => new Promise(r => setTimeout(r, 0));
/** Что вминает бумагу: строки страницы, два прошлых листа той же стороны и текст с оборота. */
function dents(i, N, k, seed) {
  const [w, h] = dims(), W = Math.round(w * k), H = Math.round(h * k), parts = [], add = (j, amp, blur, flip) => { const c = new OffscreenCanvas(W, H), x = c.getContext('2d', { willReadFrequently: true }); x.scale(k, k); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); drawPage(x, j, { fine: false, skip: o => o.img || o.type === 'image' }); parts.push({ im: x.getImageData(0, 0, W, H), amp, blur, flip, seed: seed + j * 17 }); };
  if (N.on.press) add(i, N.press * 2.5, .2); if (N.on.under) for (let j = i - 1, n = 0; j >= 0 && n < 2; j--) if (odd(j) === odd(i)) add(j, N.under * (n++ ? .45 : 1.1), n > 1 ? .4 : .24);
  if (N.on.back) { const j = odd(i) ? i + 1 : i - 1; if (doc.pages[j] && odd(j) !== odd(i)) add(j, -N.back * 1.3, .24, true); } return parts;
}
/** Страница в том виде, в каком она попадёт в файл. Чернила рисуем здесь, всё остальное считает фоновый поток. */
async function render(i, look = doc.look) {
  const [w, h] = dims(), S = sheetAt(i), seed = doc.style.seed * 13 + i * 101, im = S && images.get(S.id), small = look.dpi < 150, max = im && (small ? h * look.dpi / 25.4 : 2600), k = im ? Math.min(max, Math.max(im.naturalWidth, im.naturalHeight)) / h : look.dpi / 25.4, W = Math.round(w * k), H = Math.round(h * k), N = look.dent, kr = Math.min(k, 8);
  const grab1 = f => { const c = new OffscreenCanvas(W, H), x = c.getContext('2d', { willReadFrequently: true }); x.scale(k, k); f(x); return x.getImageData(0, 0, W, H); }, ink = grab1(x => { x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); drawPage(x, i); }), parts = N && (im || look.kind !== 'clean') ? dents(i, N, kr, seed) : [];
  const photo = im && await pixels(S.id, max), paper = im ? null : grab1(x => drawPaper(x, doc.paper, odd(i))), { kind, sheet, strength, fx, dent } = look;
  const r = await run('page', { ink, photo, paper, parts, kr, sh: im && doc.assets[S.id].sheet, w, h, k, look: { kind, sheet, strength, fx, dent }, seed }, [ink, ...(photo ? [photo] : [paper]), ...parts.map(p => p.im)]);
  const o = new OffscreenCanvas(r.width, r.height); o.getContext('2d').putImageData(r, 0, 0); return o;
}
async function exportDlg(one = null) {
  flush();
  const L = doc.look, shots = el('div', { className: 'shots' }), num = el('p', { className: 'note' }); let fmt = 'pdf', all = one === null, grid = false, gen = 0, busy = false, figs = [], z = 1, tier = 130, later, hold = null; one ??= cur;
  // рисуем только то, что видно: в документе могут быть сотни страниц
  const work = async () => { if (busy) return; busy = true; try { for (let f; (f = figs.find(q => q.vis && q.done !== gen));) { const g = gen, o = await render(f.i, { ...L, dpi: tier || L.dpi }); if (!f.vis) continue; const c = f.c; f.done = g; c.width = o.width; c.height = o.height; c.getContext('2d').drawImage(o, 0, 0); await tick(); } } catch (e) { status('Не удалось показать страницу: ' + e.message, 0); } finally { busy = false; } };
  const eye = new IntersectionObserver(es => { for (const e of es) { const f = e.target.shot; f.vis = e.isIntersecting; if (!f.vis) { f.done = -1; f.c.width = f.c.height = 0; } } work(); }, { root: shots, rootMargin: '400px' });
  const size = () => { const W = shots.offsetWidth - 65, H = shots.offsetHeight - 62; let big = 0; for (const f of figs) { const s = L.sheet !== 'scan' && sheetAt(f.i), im = s && images.get(s.id), [w, h] = im ? [im.naturalWidth, im.naturalHeight] : dims(), k = z * (grid ? Math.max(120, Math.min(W, (W - 28) / 3)) / w : Math.min(W / w, Math.max(H / h, 480 / w))); f.c.style.width = w * k + 'px'; f.c.style.height = h * k + 'px'; big = Math.max(big, w * k); }
    // чем ближе, тем подробнее рисуем; вблизи показываем ровно то, что попадёт в файл
    pct.textContent = Math.round(z * 100) + '%'; shots.classList.toggle('near', z >= 2); const need = big * devicePixelRatio / (dims()[0] / 25.4), t = need < 80 ? 75 : need < 175 ? 130 : 0; clearTimeout(later); if (t !== tier) later = setTimeout(() => { tier = t; dr(); }, figs.some(f => f.c.width) ? 220 : 0); };
  const pct = btn('100%', () => zoom(1), { title: 'Вернуть обычный размер' }), where = el('span');
  /** Меняет масштаб так, чтобы точка под мышью осталась на месте. */
  const zoom = (v, x, y) => { const b = shots.getBoundingClientRect(); x ??= b.left + shots.clientWidth / 2; y ??= b.top + shots.clientHeight / 2; v = clamp(v, .4, 10); if (Math.abs(v - 1) < .04) v = 1; const gap = f => { const r = f.c.getBoundingClientRect(); return Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom)); }, same = hold && hold.x === x && hold.y === y && hold.f.e.isConnected, f = same ? hold.f : figs.reduce((m, q) => gap(q) < gap(m) ? q : m, figs[0]); if (!f || v === z) return; const r = f.c.getBoundingClientRect(); if (!same) hold = { x, y, f, u: (x - r.left) / r.width, w: (y - r.top) / r.height }; const { u, w } = hold; z = v; size(); const n = f.c.getBoundingClientRect(); shots.scrollLeft += n.left + u * n.width - x; shots.scrollTop += n.top + w * n.height - y; };
  const seen = () => { const m = shots.getBoundingClientRect(), y = m.top + m.height * .4; return Math.max(0, figs.findIndex(f => f.e.getBoundingClientRect().bottom > y)); }, turn = d => { hold = null; const f = figs[clamp(seen() + d, 0, figs.length - 1)]; if (f) shots.scrollTop += f.e.getBoundingClientRect().top - shots.getBoundingClientRect().top - 14; };
  shots.onscroll = () => { where.textContent = figs.length ? `${figs[seen()].i + 1} из ${doc.pages.length}` : ''; };
  shots.addEventListener('wheel', e => { if (!e.ctrlKey) { hold = null; return; } e.preventDefault(); zoom(z * Math.exp(-clamp(e.deltaY, -240, 240) * .0018), e.clientX, e.clientY); }, { passive: false });
  shots.onpointerdown = e => { const b = shots.getBoundingClientRect(); if (e.button || e.clientX > b.left + 1 + shots.clientWidth || e.clientY > b.top + 1 + shots.clientHeight) return; const page = e.target.closest('canvas'), x = e.clientX, y = e.clientY, l = shots.scrollLeft, t = shots.scrollTop; let moved = false; hold = null; shots.setPointerCapture(e.pointerId); const end = () => { shots.onpointermove = shots.onpointerup = shots.onpointercancel = null; shots.classList.remove('drag'); };
    shots.onpointermove = v => { if (!moved && Math.hypot(v.clientX - x, v.clientY - y) < 4) return; moved = true; shots.classList.add('drag'); shots.scrollLeft = l + x - v.clientX; shots.scrollTop = t + y - v.clientY; }; shots.onpointercancel = end; shots.onpointerup = v => { end(); if (!moved && page) zoom(z >= 2 ? 1 : 3, v.clientX, v.clientY); }; };
  const fill = () => { eye.disconnect(); gen++; figs = (all ? doc.pages.map((_, i) => i) : [one]).map(i => { const c = el('canvas', { width: 0, height: 0 }), e = el('figure', {}, c, el('figcaption', { textContent: `Страница ${i + 1}` })), f = { i, c, e, vis: false, done: -1 }; e.shot = f; onMenu(e, () => [all ? ['Сохранить только эту страницу', () => { one = i; which.lastChild.value = 'cur'; all = false; fill(); }] : ['Сохранить все страницы', () => { which.lastChild.value = 'all'; all = true; fill(); }], [grid ? 'Показать крупно' : 'Показать сеткой', () => { one = i; grid = !grid; z = 1; how.lastChild.value = grid ? 'grid' : 'big'; fill(); }], ['Перейти к странице в редакторе', () => { $('#dlg').close(); goPage(i, true); }]]); return f; }); shots.replaceChildren(...figs.map(f => f.e)); size(); figs.forEach(f => eye.observe(f.e)); num.textContent = all ? `Будет сохранено страниц: ${doc.pages.length}` : `Будет сохранена страница ${one + 1} из ${doc.pages.length}`; const at = figs.find(f => f.i === one); shots.scrollLeft = 0; shots.scrollTop = at && all && one ? at.e.offsetTop - shots.offsetTop - 14 : 0; shots.onscroll(); };
  const dr = () => { gen++; work(); }, which = select('Страницы', all ? 'all' : 'cur', { all: 'Все', cur: 'Только одна' }, v => { all = v === 'all'; if (!all) { const m = shots.getBoundingClientRect(), f = figs.find(q => q.e.getBoundingClientRect().bottom > m.top + m.height * .4); one = f ? f.i : one; } fill(); }), how = select('Просмотр', 'big', { big: 'Крупно', grid: 'Сеткой' }, v => { grid = v === 'grid'; z = 1; fill(); });
  const opts = el('aside', {}, which, how, ...(doc.pages.some((_, i) => sheetAt(i)) ? [select('Листы с фото', L.sheet, { photo: 'Фото с телефона', scan: 'Скан-приложение' }, v => { L.sheet = v; size(); dr(); })] : []), ...(doc.pages.every((_, i) => sheetAt(i)) ? [] : [select('Вид', L.kind, LOOKS, v => { L.kind = v; dr(); }), range('Искажения', L.strength, 0, 1, .05, v => { L.strength = v; dr(); }, () => {})]), select('Качество', L.dpi, { 200: 'Обычное', 250: 'Хорошее', 300: 'Высокое' }, v => { L.dpi = +v; if (!tier) dr(); }), select('Формат', fmt, { pdf: 'PDF одним файлом', jpg: 'JPG в папку', png: 'PNG в папку' }, v => fmt = v), num, ...fxUI(() => dr()));
  const ro = new ResizeObserver(() => requestAnimationFrame(size)), shown = modal('Экспорт', [el('div', { className: 'ex' }, el('div', { className: 'look' }, shots, el('div', { className: 'loupe' }, btn('−', () => zoom(z / 1.4), { title: 'Отдалить', ariaLabel: 'Отдалить' }), pct, btn('+', () => zoom(z * 1.4), { title: 'Приблизить', ariaLabel: 'Приблизить' }), el('small', { textContent: 'Колёсико листает, Ctrl + колёсико или щелчок приближает. Тяните мышью, чтобы двигать.' }), btn('‹', () => turn(-1), { title: 'Предыдущая страница', ariaLabel: 'Предыдущая страница' }), where, btn('›', () => turn(1), { title: 'Следующая страница', ariaLabel: 'Следующая страница' }))), opts)], 'Сохранить', 'exp'); fill(); ro.observe(shots); const yes = await shown; clearTimeout(later); eye.disconnect(); ro.disconnect(); figs = []; if (!yes) return; commit(); const nums = all ? doc.pages.map((_, i) => i) : [one], name = (file?.split(/[\\/]/).pop().replace(/\.rkp$/i, '') || 'Конспект'), dir = fmt !== 'pdf' && await api.folder(); if (fmt !== 'pdf' && !dir) return;
  try {
    const pg = [], bar = el('progress', { max: nums.length, value: 0 }), say = el('p', { className: 'note', textContent: `Страниц: ${nums.length}` }); let last, at = 0, n = 0, stop = false, ready = false; const D = $('#dlg'); modal('Сохраняю страницы', [bar, say], 'Прервать').then(() => stop = !ready); D.querySelector('.foot').firstChild.remove();
    const line = async () => { while (at < nums.length && !stop) { const j = at++, i = nums[j], o = await render(i), t = fmt === 'png' ? 'image/png' : 'image/jpeg', u = new Uint8Array(await (await o.convertToBlob({ type: t, quality: .93 })).arrayBuffer()); if (stop) return; if (dir) last = await api.put({ dir, name: `${name} ${String(i + 1).padStart(2, '0')}.${fmt}`, content: u }); else { const [w] = dims(); pg[j] = { jpg: u, w: o.width, h: o.height, mmW: w, mmH: w * o.height / o.width }; } bar.value = ++n; say.textContent = `Готово ${n} из ${nums.length}`; } };
    try { await Promise.all(Array.from({ length: Math.min(POOL, nums.length) }, line)); } catch (e) { stop = true; throw e; } finally { ready = !stop; if (D.querySelector('progress') === bar) D.close(); } if (stop) return status('Экспорт прерван');
    if (!dir) last = await api.saveAs({ name: name + '.pdf', filters: [{ name: 'PDF', extensions: ['pdf'] }], content: makePdf(pg) }); status(last ? 'Готово: ' + last : 'Экспорт отменён'); if (last) api.reveal(last);
  } catch (e) { status('Не удалось сохранить: ' + e.message, 0); }
}

// ---------- пресеты ----------
let mine = []; // свои пресеты, без картинок
const allPresets = async () => { mine = (await api.presets()).sort((a, b) => a.name.localeCompare(b.name, 'ru')); return [...BUILTIN, ...mine]; };
/** Применяет пресет: ручка, бумага, листы с фото, вид экспорта и почерк. Текст не меняется. */
async function applyPreset(p, quiet) {
  flush(); if (!BUILTIN.includes(p)) { const im = JSON.parse(await api.presetImages(p.id)); for (const [k, a] of Object.entries(im)) if (/^data:image\//.test(a?.src)) { doc.assets[k] = a; await loadImage(k); } }
  Object.assign(doc, settings(newDoc(), p, doc.style.seed)); doc.paper.sheets = doc.paper.sheets.filter(s => images.get(s.id) && doc.assets[s.id]?.sheet); doc.preset = p.id; localStorage.preset = p.id; flats.clear();
  if (p.profile && p.profile !== profile.id && (await api.profiles()).includes(p.profile)) await setProfile({ id: p.profile, ...JSON.parse(await api.profileRead(p.profile)) }, false); else relayout(); commit(); if (!quiet) status(`Пресет «${p.name}»`);
}
/** Новый документ начинается с последнего выбранного пресета. */
async function lastPreset() { const p = localStorage.preset && (await allPresets()).find(q => q.id === localStorage.preset); if (p) await applyPreset(p, true); }
async function storePreset(id, name) { const { seed, ...style } = doc.style, ids = doc.paper.sheets.map(s => s.id); await api.presetWrite({ id, s: JSON.stringify({ name, style, paper: doc.paper, look: doc.look, profile: profile.id }), images: JSON.stringify(Object.fromEntries(ids.map(k => [k, doc.assets[k]]))) }); doc.preset = localStorage.preset = id; commit(); status(`Пресет «${name}» сохранён`); }
async function newPreset() { const n = await ask('Сохранить настройки', 'Мой пресет', 'Запомнятся почерк, ручка, бумага, листы с фото и вид экспорта.', true); if (n) await storePreset(uid(), n).catch(e => status('Не удалось сохранить: ' + e.message, 0)); }
async function presetMenu() { const l = await allPresets(), r = $('#presets').getBoundingClientRect(), row = p => [p.name, () => applyPreset(p).catch(e => status('Не удалось применить: ' + e.message, 0)), { on: doc.preset === p.id }]; menu(r.left, r.bottom + 4, [...mine.map(row), null, ...BUILTIN.map(row), null, ['Сохранить текущие настройки', newPreset], ['Изменить мои пресеты', presetDlg, { off: !mine.length }]]); }
async function presetDlg() {
  await allPresets(); const box = el('div'), safely = f => async () => { try { await f(); } catch (e) { status('Не получилось: ' + e.message, 0); } }, fill = () => box.replaceChildren(...mine.map(p => el('div', { className: 'prow' }, el('span', { textContent: p.name, title: p.name }), btn('Переименовать', safely(async () => { const n = await ask('Название пресета', p.name, '', true); if (n) { const { id, ...q } = p; await api.presetWrite({ id, s: JSON.stringify({ ...q, name: n }) }); } presetDlg(); })), btn('Обновить', safely(() => storePreset(p.id, p.name)), { title: 'Записать в пресет текущие настройки' }), btn('Удалить', safely(async () => { await api.presetDelete(p.id); await allPresets(); fill(); }), { title: 'Убрать в корзину Windows' })))); fill(); await modal('Мои пресеты', [box], 'Готово');
}
/** Текст или Word сразу в рукопись: выбрать пресет, и открывается экспорт. */
async function quickDlg() {
  flush(); const l = await allPresets(), T = el('textarea', { rows: 9, placeholder: 'Вставьте текст сюда или возьмите файл Word' }), name = el('span', { className: 'note' }); let f = null, id = l.some(p => p.id === localStorage.preset) ? localStorage.preset : l[0].id; T.style.width = 'min(560px, 80vw)';
  const yes = await modal('Быстрый перевод', [T, el('div', { className: 'wrap' }, btn('Взять Word или txt', async () => { const [q] = await api.open({ filters: DOCS }); if (q) { f = q; name.textContent = q.name; T.disabled = true; } }), name), select('Пресет', id, Object.fromEntries(l.map(p => [p.id, p.name])), v => id = v), ...(doc.text.trim() ? [el('p', { className: 'note', textContent: 'Откроется новый документ. Нынешний закроется, несохранённое пропадёт.' })] : [])], 'В рукописный текст'); if (!yes) return; if (!f && !T.value.trim()) return status('Нет текста для перевода');
  status('Перевожу…', 0); try { if (f && /\.docx$/i.test(f.name)) await readDocx(f.data, { JSZip, DOMParser, addImage: async () => null }); await load(JSON.stringify(newDoc())); await applyPreset(l.find(p => p.id === id), true); const r = f ? await readFile1(f) : { text: T.value, warnings: [] }; setText(r.text); commit(); status(r.warnings.length ? r.warnings.join('. ') : `Готово, страниц: ${doc.pages.length}`, 9000); exportDlg(); } catch (e) { status('Не удалось перевести: ' + e.message, 0); }
}
async function aboutDlg() { const i = await api.info(); await modal('О программе', [el('p', { textContent: `Рукопись ${i.version}` }), el('p', { textContent: 'Автор: skailHZ' }), el('p', { className: 'note', textContent: 'Почерк, документы и снимки хранятся только на этом компьютере.' }), el('div', { className: 'wrap' }, btn('Страница на GitHub', () => api.site()))], 'Закрыть'); }

// ---------- команды ----------
const DOCS = [{ name: 'Word и текст', extensions: ['docx', 'txt'] }], readFile1 = async f => /\.txt$/i.test(f.name) ? { text: new TextDecoder().decode(f.data), warnings: [] } : readDocx(f.data, { JSZip, DOMParser, addImage: addAsset });
const IMG = [{ name: 'Картинки', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'svg'] }], RKP = [{ name: 'Проект Рукопись', extensions: ['rkp'] }];
function insert(s, block) { const T = $('#text'); let a = T.selectionStart; if (block) { const ls = T.value.lastIndexOf('\n', a - 1) + 1, has = T.value.slice(ls, a).trim(); s = (has ? '\n' : '') + s + '\n'; } T.focus(); T.setRangeText(s, T.selectionStart, T.selectionEnd, 'end'); T.dispatchEvent(new Event('input')); }
const A = {
  async new() { if (doc.text.trim() && !await modal('Новый документ', [el('p', { textContent: 'Текущий документ закроется. Несохранённые изменения пропадут.' })], 'Создать новый')) return; await load(JSON.stringify(newDoc())); await lastPreset(); },
  quick: () => quickDlg(), presets: () => presetMenu(), about: () => aboutDlg(),
  async open() { const [f] = await api.open({ filters: RKP }); if (f) try { await load(new TextDecoder().decode(f.data), f.path); status('Открыто: ' + f.name); } catch (e) { status('Не удалось открыть: ' + e.message, 0); } },
  async save() { flush(); try { const p = file ? await api.save({ path: file, content: serial() }) : await api.saveAs({ name: 'Конспект.rkp', filters: RKP, content: serial() }); if (p) { file = p; status('Сохранено: ' + p); } } catch (e) { status('Не удалось сохранить: ' + e.message, 0); } },
  async word() {
    const [f] = await api.open({ filters: DOCS }); if (!f) return; status('Читаю документ…', 0);
    try { const r = await readFile1(f); if (!r.text.trim()) return status('В документе не нашлось текста'); flush(); const add = doc.text.trim() ? doc.text.trimEnd() + '\n[страница]\n' : ''; setText(add + r.text); commit(); goPage(pageAt(add.length, -1), true); status(`Загружено: ${f.name}, страниц ${doc.pages.length}`); if (r.warnings.length) modal('Загружено с замечаниями', r.warnings.map(w => el('p', { textContent: '• ' + w })), 'Понятно'); } catch (e) { status('Не удалось прочитать: ' + e.message, 0); }
  },
  undo: () => travel(-1), redo: () => travel(1), zoomIn: () => setZoom(zoom * 1.2), zoomOut: () => setZoom(zoom / 1.2), zoomFit: () => setZoom(fitW()), export: () => exportDlg(), sideL: () => side('l'), sideR: () => side('r'),
  async train() { await openTraining({ profile, dialog: $('#dlg'), el, btn, status, setProfile }); },
  async formula() { const T = $('#text'), s = T.selectionStart, f = await askFormula(); if (f) { T.setSelectionRange(s, s); insert(`$${f}$`); } },
  table: () => insert('| Показатель | Значение |\n| первый | 10 |\n| второй | 20 |', true), space: () => insert('[место:6]', true),
  async flowImage() { const [f] = await api.open({ filters: IMG }); if (!f) return; const id = await addAsset(await dataUrl(f)); if (id) insert(`[рис:${id}:90]`, true); },
  async image() { const [f] = await api.open({ filters: IMG }), l = f && target(); if (!l) return; const id = await addAsset(await dataUrl(f)); if (!id) return status('Не удалось прочитать картинку'); const a = doc.assets[id], w = Math.min(90, dims()[0] * .6); add(l, { type: 'image', asset: id, x: 20, y: 25, w, h: w * a.h / a.w }); }
};
async function setProfile(p, save = true) { missing.clear(); p.samples.forEach(seat); profile = p; epoch++; if (save) await api.profileWrite({ id: p.id, s: JSON.stringify({ name: p.name, samples: p.samples }) }); localStorage.profile = p.id; writer = new Writer(p, fallback); relayout(); }
const I = { select: 'M5 3l12 9-6 1-3 6z', pen: 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4', erase: 'M8 19l-5-5L13 4l7 7-8 8zM8 9l7 7M6 20h14', text: 'M5 6V4h14v2M12 4v16M9 20h6', image: 'M3 5h18v14H3zM3 16l5-5 5 5 3-3 5 4M15 9h.1', line: 'M4 20L20 4', arrow: 'M4 12h16M14 6l6 6-6 6', arrow2: 'M3 12h18M8 7l-5 5 5 5M16 7l5 5-5 5', dash: 'M3 12h4M10 12h4M17 12h4', rect: 'M3 6h18v12H3z', round: 'M7 6h10a4 4 0 0 1 4 4v4a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4v-4a4 4 0 0 1 4-4z', ellipse: 'M3 12a9 6 0 1 0 18 0a9 6 0 1 0-18 0', diamond: 'M12 3l9 9-9 9-9-9z', tri: 'M12 4l9 16H3z', para: 'M7 6h14l-4 12H3z', cyl: 'M5 6a7 3 0 1 0 14 0a7 3 0 1 0-14 0v12a7 3 0 0 0 14 0V6', actor: 'M9 6a3 3 0 1 0 6 0a3 3 0 1 0-6 0M12 9v6M6 11h12M12 15l-4 6M12 15l4 6', axes: 'M4 3v17h17M2 6l2-3 2 3M18 18l3 2-3 2', brace: 'M9 3c4 0 2 9 6 9c-4 0-2 9-6 9', grid: 'M3 5h18v14H3zM3 12h18M9 5v14M15 5v14' };
function setTool(t) { tool = t; inkLast = null; if (t !== 'select') { sel = []; if (tab !== 'layers') tab = 'props'; } document.querySelectorAll('#tools button').forEach(b => b.classList.toggle('on', b.dataset.t === t)); repaint(); panel(); }
for (const [k, n] of Object.entries({ select: 'Выделение (V)', pen: 'Перо (P)', erase: 'Ластик (E)', text: 'Надпись (T)', image: 'Картинка', ...SHAPES })) { if (k === 'line') $('#tools').append(el('hr')); const b = btn('', () => k === 'image' ? A.image() : setTool(k), { title: n, ariaLabel: n }); b.dataset.t = k; b.innerHTML = `<svg viewBox="0 0 24 24"><path d="${I[k]}"/></svg>`; $('#tools').append(b); }
document.addEventListener('click', e => { const b = e.target.closest('[data-a],[data-tab],[data-m],[data-w]'); if (!b) return; const d = b.dataset; if (d.a) A[d.a](); else if (d.tab) { tab = d.tab; panel(); } else if (d.m) { const T = $('#text'); if (d.m[0] === '[') insert(d.m, true); else { const a = T.value.lastIndexOf('\n', T.selectionStart - 1) + 1; T.setSelectionRange(a, a); insert(d.m); T.setSelectionRange(T.value.indexOf('\n', a) < 0 ? T.value.length : T.value.indexOf('\n', a), T.value.indexOf('\n', a) < 0 ? T.value.length : T.value.indexOf('\n', a)); } } else { const T = $('#text'), s = T.value.slice(T.selectionStart, T.selectionEnd); if (!s.trim()) return status('Сначала выделите слова в тексте'); insert(d.w + s + (d.w === '[[' ? ']]' : d.w)); } });
let tt, pause = 180; $('#text').addEventListener('input', () => { clearTimeout(tt); dirty = true; tt = setTimeout(() => { const t = performance.now(); flush(); pause = clamp((performance.now() - t) * 2, 180, 900); }, pause); }); // в большом документе ждём дольше $('#text').addEventListener('blur', () => flush());
$('#text').addEventListener('keydown', e => { const T = e.target; if (e.key !== 'Backspace' || T.selectionStart || T.selectionEnd || !cur) return; flush(); e.preventDefault(); if (flow.pages[cur]?.hard) joinPage(); else { goPage(cur - 1, true); showText($('#text').value.length); } }); // Backspace в начале страницы, как в Word
function joinPage() { flush(); const h = flow.pages[cur]?.hard; if (!h) return; const i = cur, T = doc.text, a = Math.max(0, h[0] - 1), rest = T.slice(h[1]), pos = a + (rest ? 1 : 0); setText(T.slice(0, a) + (a ? rest : rest.slice(1)), i - 1); commit(); const p = pageAt(a ? pos : 0, i - 1); goPage(p, true); $('#text').focus(); showText((a ? pos : 0) - flow.pages[p].at); }
$('#join').onclick = joinPage; document.addEventListener('pointerdown', () => flush(), true);
let spy; $('#stage').addEventListener('scroll', () => { cancelAnimationFrame(spy); spy = requestAnimationFrame(() => { // открыта та страница, на которую смотрим
  const S = $('#stage'), P = $('#pages').children; if (performance.now() < quiet || P.length < 2) return; const y = S.scrollTop + S.clientHeight * S.scrollTop / Math.max(1, S.scrollHeight - S.clientHeight), h = P[1].offsetTop - P[0].offsetTop; goPage(Math.floor((y - P[0].offsetTop + S.offsetTop * (P[0].offsetParent !== S)) / h)); }); });
// пробел или средняя кнопка + мышь: двигаем лист, как в фотошопе
const S = $('#stage'); let space = false; const pan = v => { space = v; S.classList.toggle('pan', v); };
S.addEventListener('pointerdown', e => { if (!(space && e.button === 0) && e.button !== 1) return; e.preventDefault(); e.stopPropagation(); const x = e.clientX + S.scrollLeft, y = e.clientY + S.scrollTop, held = space; S.classList.add('pan'); drag(null, v => { S.scrollLeft = x - v.clientX; S.scrollTop = y - v.clientY; }, () => { if (!space || !held) S.classList.toggle('pan', space); }); }, true);
S.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });
addEventListener('keyup', e => { if (e.code === 'Space' && space) { e.preventDefault(); pan(false); } }); addEventListener('blur', () => pan(false));
$('#stage').addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.1 : .91)); }, { passive: false });
addEventListener('keydown', e => {
  if ($('#dlg').open) return; const c = e.ctrlKey || e.metaKey, k = e.code, typing = /TEXTAREA|SELECT/.test(e.target.tagName) || (e.target.tagName === 'INPUT' && e.target.type !== 'range' && e.target.type !== 'checkbox');
  if (c && k === 'KeyS') { e.preventDefault(); A.save(); return; } if (c && k === 'KeyO') { e.preventDefault(); A.open(); return; } if (c && (k === 'KeyZ' || k === 'KeyY')) { e.preventDefault(); travel(k === 'KeyY' || e.shiftKey ? 1 : -1); return; } if (typing) return; if (k === 'Space') { e.preventDefault(); if (!space) pan(true); return; }
  if (k === 'Delete' || k === 'Backspace') remove(); else if (k === 'Escape') { sel = []; setTool('select'); } else if (c && k === 'KeyC') copySel(); else if (c && k === 'KeyX') { copySel(); remove(); } else if (c && k === 'KeyV') paste(clip); else if (c && k === 'KeyD') { e.preventDefault(); paste(sel.map(s => s.obj || inkFromWord(s))); } else if (c && k === 'KeyA') { e.preventDefault(); selectAll(); }
  else if (!c && { KeyV: 'select', KeyP: 'pen', KeyE: 'erase', KeyT: 'text' }[k]) { e.preventDefault(); setTool({ KeyV: 'select', KeyP: 'pen', KeyE: 'erase', KeyT: 'text' }[k]); }
  else if (/^Arrow/.test(k) && sel.length && e.target.type !== 'range') { e.preventDefault(); const d = e.shiftKey ? 5 : .5; transform(grab(), k === 'ArrowLeft' ? -d : k === 'ArrowRight' ? d : 0, k === 'ArrowUp' ? -d : k === 'ArrowDown' ? d : 0, 1, 0, [0, 0]); repaint(); commit(); }
});
// ---------- меню правой кнопки ----------
const selectAll = () => { sel = [...new Set((flow.pages[cur]?.items || []).filter(i => i.word >= 0 && !i.hide).map(i => i.word))].map(word => ({ page: cur, word })).concat(doc.pages[cur].layers.filter(l => l.visible && !l.locked).flatMap(l => l.objects.filter(o => !o.hidden).map(obj => ({ page: cur, obj })))); setTool('select'); };
/** Пункты для того, что выделено. */
function selMenu() {
  const o = solo(), words = sel.filter(s => !s.obj), objs = sel.filter(s => s.obj), w = sel.length === 1 && words[0], pic = w && items(w).some(i => i.img);
  return [...(o?.type === 'text' ? [['Изменить текст', () => editObj(o)]] : o?.type === 'shape' ? [['Подпись внутри', () => editObj(o)]] : o?.type === 'image' ? [['Перерисовать ручкой', () => redraw(o)]] : w ? [['Показать в тексте', () => showWord(w.word)]] : []),
    ...(o?.type !== 'ink' && o?.type !== 'image' && !pic ? [['Написать иначе', reroll]] : []), ['Цвет и размер', () => { tab = 'props'; side('r', true); panel(); }], null,
    ['Вырезать', () => { copySel(); remove(); }, { key: 'Ctrl+X' }], ['Копировать', copySel, { key: 'Ctrl+C' }], ['Вставить', () => paste(clip), { key: 'Ctrl+V', off: !clip?.length }], ['Дублировать', () => paste(sel.map(s => s.obj || inkFromWord(s))), { key: 'Ctrl+D' }], null,
    ...(words.length ? [['Открепить от текста', detach, { off: pic }], ['Вернуть на место', () => { for (const s of words) delete doc.tweaks[s.word]; relayout(); commit(); }, { off: !words.some(s => doc.tweaks[s.word]) }], null] : []), ...(objs.length ? [['На передний план', () => order(1)], ['На задний план', () => order(-1)], null] : []), ['Удалить', remove, { key: 'Delete', red: true }]];
}
async function putText(p) { const l = target(); if (!l) return; const t = await ask('Надпись от руки', '', 'Можно писать формулы $x^2$ и списки.'); if (t) add(l, { type: 'text', text: t, x: p[0], y: p[1] - doc.style.line * .6, w: Math.min(70, Math.max(20, dims()[0] - p[0] - 5)), color: pen.color }); }
onMenu($('#stage'), e => {
  const c = e.target.closest('.page canvas'), p = c && pos(e, c); if (c) { const i = +c.parentNode.dataset.i, t = hit(i, p); goPage(i); if (t) { if (!sel.some(s => same(s, t))) { sel = whole(t); if (t.obj) curLayer = layerOf(i, t.obj).id; } if (tool !== 'select') { const s = sel; setTool('select'); sel = s; } repaint(); panel(); return selMenu(); } sel = []; repaint(); panel(); }
  return [...(c ? [['Вставить', () => paste(clip), { key: 'Ctrl+V', off: !clip?.length }], ['Выделить всё', selectAll, { key: 'Ctrl+A' }], null, ['Надпись здесь', () => putText(p)], ['Картинка', () => A.image()], null] : []), ['Отменить', () => travel(-1), { key: 'Ctrl+Z', off: hi < 1 }], ['Вернуть', () => travel(1), { key: 'Ctrl+Y', off: hi >= hist.length - 1 }], null, ['Лист по ширине окна', A.zoomFit], ['Масштаб 100%', () => setZoom(4)], null, ...(c ? [[`Лист с фото для страницы ${cur + 1}`, () => loadSheets(true)]] : []), ['Пустая страница в конце', addPage], ...(c ? [[`Сохранить страницу ${cur + 1}`, () => exportDlg(cur)], [`Удалить страницу ${cur + 1}`, dropPage, { red: true }]] : [])];
});
// поля ввода: правка, подсказки по ошибкам, для текста страницы ещё и оформление
api.onTextMenu(q => {
  const T = document.activeElement === $('#text') && !$('#dlg').open, act = (n, text) => () => api.edit({ act: n, text }), tap = s => () => $(s).click();
  menu(q.x, q.y, [...(q.word ? [...(q.tips.length ? q.tips.map(w => [w, act('fix', w)]) : [['Нет подсказок', () => {}, { off: true }]]), ['Добавить в словарь', act('learn', q.word)], null] : []), ['Вырезать', act('cut'), { key: 'Ctrl+X', off: !q.some }], ['Копировать', act('copy'), { key: 'Ctrl+C', off: !q.some }], ['Вставить', act('paste'), { key: 'Ctrl+V', off: !q.paste }], ['Выделить всё', act('selectAll'), { key: 'Ctrl+A' }],
    ...(T ? [null, ['Подчеркнуть', tap('[data-w="__"]'), { off: !q.some }], ['Зачеркнуть', tap('[data-w="~~"]'), { off: !q.some }], ['Обвести рамкой', tap('[data-w="[["]'), { off: !q.some }], null, ['Сделать заголовком', tap('[data-m="# "]')], ['Сделать пунктом списка', tap('[data-m="- "]')], ['Вставить формулу', () => A.formula()], ['Вставить таблицу', () => A.table()], ['Вставить рисунок', () => A.flowImage()], ['Разрыв страницы', tap('[data-m="[страница]"]')]] : [])]);
});

// ---------- панели по бокам и тема ----------
const open = { l: localStorage.sideL !== '0', r: localStorage.sideR !== '0' }; let slim = 'l'; // в узком окне помещается одна панель
const narrow = () => innerWidth < 1150;
function sides() { const v = k => narrow() ? slim === k : open[k]; for (const k of ['l', 'r']) { document.body.classList.toggle('no' + k, !v(k)); $(`[data-a=side${k.toUpperCase()}]`).classList.toggle('no', !v(k)); } }
function side(k, on) { if (narrow()) slim = on || slim !== k ? k : ''; else { open[k] = on || !open[k]; localStorage['side' + k.toUpperCase()] = open[k] ? '1' : '0'; } sides(); }
addEventListener('resize', sides); sides(); new ResizeObserver(() => requestAnimationFrame(rezoom)).observe($('#stage'));
$('#theme').onclick = async e => { const r = e.currentTarget.getBoundingClientRect(), now = await api.theme(); menu(r.left, r.bottom + 4, [...[['system', 'Как в Windows'], ['light', 'Светлая'], ['dark', 'Тёмная']].map(([k, n]) => [n, () => api.theme(k), { on: k === now }]), null, ['О программе', () => aboutDlg()]]); };
api.onClose(async () => { flush(); clearTimeout(draftT); await saveDraft(); });

// ---------- запуск ----------
(async () => {
  const ids = await api.profiles(), id = ids.includes(localStorage.profile) ? localStorage.profile : ids[0]; if (id) try { profile = { id, ...JSON.parse(await api.profileRead(id)) }; } catch (e) { status('Почерк повреждён: ' + e.message, 0); }
  profile.samples.forEach(seat); writer = new Writer(profile, fallback); const d = await api.draftRead(); try { await load(d || JSON.stringify(newDoc())); } catch { await load(JSON.stringify(newDoc())); status('Черновик повреждён, открыт пустой документ', 0); } setTool('select');
  if ((await api.info()).dev) window.rk = { goPage, sheetAt, flush, get cur() { return cur; }, get doc() { return doc; }, get flow() { return flow; }, get sel() { return sel; }, A, setText, render, commit, readDocx, addAsset, load, applyPreset, set sel(v) { sel = v; panel(); repaint(); } };
})();
