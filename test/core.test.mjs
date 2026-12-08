import test from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import { Writer } from '../src/core/writer.js';
import { symbol } from '../src/core/symbols.js';
import { layout, hyphens, rekey, parseBlocks } from '../src/core/layout.js';
import { layoutMath } from '../src/core/math.js';
import { shapeStrokes, SHAPES } from '../src/core/shapes.js';

import { seat } from '../src/core/align.js';
// Искусственный почерк: личных образцов в репозитории нет. Настоящий можно подставить через POCHERK=файл
const fake = { name: 'тест', samples: [...'абвгдеёжзийклмнопрстуфхцчшщъыьэюяАБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЭЮЯabcdefghijklmnopqrstuvwxyz0123456789.,-()'].flatMap((c, n) => [0, 1, 2, 3].map(k => ({ id: `${n}-${k}`, text: c, slant: .3, src: 'screen', q: [k * .1], cuts: [-.1, .8], strokes: [Array.from({ length: 6 + k }, (_, i) => [i * .7 / (5 + k) + (i % 2) * .05, i % 2 ? -1 : 0, 1, 0])] }))) };
const W = new Writer(process.env.POCHERK ? JSON.parse(fs.readFileSync(process.env.POCHERK)) : fake, symbol);
test('буква с экрана садится на строку, хвостатая не двигается', () => { const m = text => seat({ text, src: 'screen', slant: .3, cuts: [0, 1], strokes: [[[0, -1.8, 1], [.5, -.3, 1]]] }).strokes[0][1][1]; assert.equal(m('А'), 0); assert.equal(m('у'), -.3); });
test('пустой почерк не ломает вёрстку', () => { const r = layout('# Тема\nтекст a+b', new Writer({ samples: [] }, symbol), {}, () => ({ x: 15, y: 15, w: 120, h: 180 })); assert.ok(r.words.length); });
const fr = () => ({ x: 15, y: 15, w: 120, h: 180 });
const ok = s => s.every(l => l.every(p => p.slice(0, 3).every(Number.isFinite)));

test('слово повторяемо и без NaN', () => { const a = W.word('предприятие', 5), b = W.word('предприятие', 5); assert.ok(a.strokes.length && ok(a.strokes)); assert.deepEqual(a.strokes, b.strokes); });
test('повторы одного слова различаются', () => { const r = layout('работа работа работа', W, {}, fr); assert.equal(new Set(r.pages[0].items.map(i => JSON.stringify(i.strokes.map(l => l.length)))).size, 3); });
test('переносы', () => { const f = w => hyphens(w).map(i => w.slice(0, i) + '-' + w.slice(i)); assert.ok(f('работа').includes('рабо-та')); assert.equal(f('день').length, 0); assert.ok(!f('подъезд').includes('под-ъезд')); });
test('длинный текст делится на страницы и не теряет слов', () => {
  const r = layout(Array.from({ length: 500 }, (_, i) => 'слово' + i % 10).join(' '), W, {}, fr);
  assert.ok(r.pages.length > 2); assert.equal(new Set(r.pages.flatMap(p => p.items.map(i => i.word))).size, 500);
  for (const p of r.pages) for (const i of p.items) { assert.ok(i.box.x1 < 142, 'x ' + i.box.x1); assert.ok(i.box.y1 < 207, 'y ' + i.box.y1); }
});
test('сверхдлинное слово не зацикливает', () => { const r = layout('до ' + 'x'.repeat(150) + ' после', W, {}, fr); assert.equal(r.words.at(-1), 'после'); for (const i of r.pages[0].items) assert.ok(i.box.x1 < 145, 'x ' + i.box.x1); });
test('формулы, в том числе кривые', () => { for (const f of ['\\frac{a+b}{\\sqrt{x^2+1}}', '\\sum_{i=1}^{n} x_i^2 = 10,5', '\\left(\\frac{1}{2}\\right)^2', '\\matrix{1&2\\\\3&4}', '\\int_0^1 xdx', '}{^_', '\\frac', '\\']) { const g = layoutMath(f, W, 1); assert.ok(ok(g.strokes) && g.w >= 0, f); } });
test('таблица, список, рисунок', () => {
  const r = layout('# Тема\n- один\n2) два\n| a | b |\n|---|---|\n| $x|y$ | текст в ячейке длинный |\n[место:3]\n[рис:q:40]\nконец', W, {}, fr, { imgs: { q: { w: 4, h: 3 } } });
  assert.equal(parseBlocks('| a | $x|y$ |')[0].rows[0].length, 2); const all = r.pages.flatMap(p => p.items); assert.ok(all.some(i => i.img)); assert.ok(all.some(i => i.text === 'конец'));
});
test('сдвиги слов переживают правку', () => assert.deepEqual(rekey({ 0: 1, 3: 2 }, ['a', 'b', 'c', 'd'], ['a', 'b', 'x', 'c', 'd']), { 0: 1, 4: 2 }));
test('фигуры', () => { for (const k in SHAPES) for (const style of ['hand', 'ruler']) assert.ok(ok(shapeStrokes({ kind: k, w: 40, h: 25, style, hatch: true })), k); });

test('лист с фото: клетка, края и изгиб находятся сами', async () => {
  const { analyze, place } = await import('../src/core/sheet.js'), { SIZES } = await import('../src/core/paper.js'), w = 1000, h = 1400, k = 6, data = new Uint8ClampedArray(w * h * 4), bend = x => 14 * Math.sin(x / 260);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const X = (x - 56) / k, Y = (y - 70 - bend(x)) / k, p = (y * w + x) * 4, on = X > 0 && X < 148 && Y > 0 && Y < 210, d = v => Math.abs(v - Math.round(v / 5) * 5) < .2; data.fill(!on ? 60 : d(X - 2.5) || d(Y) ? 175 : 228, p, p + 3); data[p + 3] = 255; }
  const r = analyze({ data, width: w, height: h }, SIZES); assert.equal(r.kind, 'grid'); assert.equal(r.size, 'A5');
  for (const [x, y] of [[22.5, 30], [72.5, 100], [127.5, 180]]) { const q = place(r.mesh, x, y), X = 56 + x * k, Y = 70 + y * k + bend(X); assert.ok(Math.hypot(q[0] * w - X, q[1] * h - Y) < 2.5, `${x},${y}: ${q[0] * w - X} ${q[1] * h - Y}`); }
});
