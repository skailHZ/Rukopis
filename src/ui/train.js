// Окно «Мой почерк»: письмо на экране, загрузка с фото, просмотр и чистка образцов.
import { findCuts, buildModel, assign, quality, slantOf, isCyr, seat, screenSlant, tune } from '../core/align.js';
import { inkMask, components, traceWord } from '../core/trace.js';
import { uid, bbox, clamp } from '../core/util.js';
import { drawInk } from '../core/ink.js';
import { onMenu, titled } from './menu.js';

const SETS = { 'Русские строчные': 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя', 'Русские заглавные': 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ', 'Английские строчные': 'abcdefghijklmnopqrstuvwxyz', 'Английские заглавные': 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'Цифры и знаки': '0123456789.,:;!?-()"+=%/№' };
const WORDS = 'съезд объём подъезд юбилей щётка цифра эффект физика хлеб школа шифр щедрый чашка цель царь вьюга ёлка жужжит зонт эхо экзамен объект функция хорошо площадь вещь центр процесс процент характеристика экономика юность люблю ключ общество существует предприятие управление исследование разработка информация программа система данные анализ результат необходимо the quick brown fox jumps over lazy dog quality zero size analysis question maximum exam project system because which language'.split(' ');

const EX = Object.fromEntries(('арбуз банк вода газ дом ель ёлка жук зима игра йод кот лес мир нос окно парк рука сок том ум фон хлеб цена час шар щука юг яма это '
  + 'Анна Борис Вера Галя Дима Егор Женя Зоя Иван Йод Катя Лена Москва Нина Ольга Пётр Россия Сочи Таня Урал Фёдор Химки Цирк Чехов Шура Щука Элла Юля Яна '
  + 'apple book cat dog egg fish game hat ice jam key lamp moon nose open pen queen rain sun tea use voice water xerox yes zoo '
  + 'Apple Book Cat Dog Egg Fish Game Hat Ice Jam Key Lamp Moon Nose Open Pen Queen Rain Sun Tea Use Voice Water Xerox Yes Zoo').split(' ').map(w => [w[0], w])); Object.assign(EX, { ъ: 'объём', ы: 'рыба', ь: 'день', Ё: 'Ёлка', Ъ: 'ОБЪЁМ', Ы: 'РЫБА', Ь: 'ДЕНЬ' });
const PRESET = [{ name: 'Почерк', extensions: ['pocherk', 'json'] }];
const isRu = c => /[а-яё]/i.test(c), isEn = c => /[a-z]/i.test(c);
/** Язык и вид буквы словами: русская «А» и английская «A» на вид одинаковы. */
function describe(t) {
  const ru = isRu(t), en = isEn(t), lang = ru ? 'РУССКАЯ' : en ? 'АНГЛИЙСКАЯ' : 'ЗНАК'; if ([...t].length > 1) return { cls: ru ? 'ru' : 'en', lang: ru ? 'РУССКОЕ СЛОВО' : 'АНГЛИЙСКОЕ СЛОВО', kind: '' };
  return { cls: ru ? 'ru' : en ? 'en' : '', lang: /\d/.test(t) ? 'ЦИФРА' : lang, kind: ru || en ? `${t === t.toLowerCase() ? 'строчная' : 'ЗАГЛАВНАЯ'}, как в слове «${EX[t]}»` : '' };
}
/** Какую часть разлиновки занимает буква: top — вверх от строки, low — вниз (в высотах строчной). */
function zone(c) {
  const up = /[A-ZА-ЯЁ0-9]/.test(c), tall = /[бвbdfhkl]/.test(c), both = c === 'ф', tail = /[дзруgpqyj]/.test(c);
  if (up) return { top: 2, low: 0, say: (/\d/.test(c) ? 'Цифра' : 'Заглавная') + ': от толстой линии до оранжевой.' + (/[ЙЁ]/.test(c) ? ' Значок сверху — над оранжевой.' : /[ЦЩ]/.test(c) ? ' Хвостик чуть ниже строки.' : '') };
  if (both) return { top: 1.6, low: 1, say: 'Строчная с палочкой: кружки в полосе строчных, палочка выходит выше синей линии и ниже строки.' };
  if (c === 't') return { top: 1.5, low: 0, say: 'Строчная повыше: палочка чуть выше синей линии, но не до оранжевой. Перекладина у синей линии.' };
  if (tall) return { top: 2, low: 0, say: 'Строчная с верхней петлёй: сама буква до синей линии, петля или палочка до оранжевой.' };
  if (tail) return { top: 1, low: 1.6, say: 'Строчная с хвостиком: сама буква между толстой и синей линиями, хвостик вниз до серой.' };
  if (isRu(c) || isEn(c)) return { top: 1, low: 0, say: 'Строчная: между толстой и синей линиями.' + (/[йёi]/.test(c) ? ' Значок сверху ставьте над синей.' : /[цщ]/.test(c) ? ' Хвостик чуть ниже строки.' : '') };
  return { top: 1, low: 0, say: 'Знак: ставьте на той высоте, где пишете его в строке.' };
}

export function openTraining({ profile, dialog, el, btn, status, setProfile }) {
  let P = { ...profile, samples: profile.samples.slice() }, dirty = false, view = 'lib', model = null, pending = null;
  const getModel = () => model ??= P.samples.length > 15 ? buildModel(tune(P.samples, false).filter(s => !s.off)) : null;
  const push = s => { P.samples.push(s); dirty = true; model = null; };
  const body = el('div', { className: 'body' }), tabs = el('div', { className: 'tabs' }), V = { lib: ['Мои буквы', lib], screen: ['Писать на экране', screen], photo: ['Загрузить с фото', photo], prof: ['Почерки', prof] };
  const go = v => { view = v; pending = null; tabs.replaceChildren(...Object.entries(V).map(([k, [n]]) => btn(n, () => go(k), { className: k === v ? 'on' : '' }))); body.replaceChildren(); V[v][1](); };
  const note = t => el('p', { className: 'note', textContent: t });

  /** Образец из линий: единица — высота строчной, y=0 — строка. Буквы ищем сами. */
  function make(strokes, text, src) {
    const s = { id: uid(), text, slant: src === 'screen' ? screenSlant(text, P.samples) : slantOf(text), src, strokes: strokes.map(l => l.map(p => p.map(v => Math.round(v * 1e3) / 1e3))) };
    if ([...text].length === 1) { const u = s.strokes.flat().map(p => p[0] + p[1] * s.slant), m = isCyr(text) ? .05 : .14; s.cuts = [Math.min(...u) - m, Math.max(...u) + m]; s.strokes.forEach(l => l.forEach(p => p[3] = 0)); seat(s); } else { s.cuts = [...findCuts(s.strokes, text, s.slant, getModel())]; assign(s); } return s;
  }
  function draw(c, s, k, color) { // миниатюра, буквы разными цветами
    const x = c.getContext('2d'), b = bbox(s.strokes), L = ['#22349a', '#c2410c', '#15803d', '#7e22ce', '#0e7490'], ox = 8 - Math.min(b.x0, s.cuts[0] + .3) * k, oy = 8 + Math.max(2.3, -b.y0) * k; x.clearRect(0, 0, c.width, c.height); x.strokeStyle = '#d5dae2'; x.lineWidth = 1; for (const y of [0, -1]) { x.beginPath(); x.moveTo(0, oy + y * k); x.lineTo(c.width, oy + y * k); x.stroke(); }
    x.lineCap = 'round'; x.lineWidth = Math.max(1.5, k * .13); for (const l of s.strokes) { if (l.length === 1) { x.fillStyle = L[0]; x.beginPath(); x.arc(ox + l[0][0] * k, oy + l[0][1] * k, k * .1, 0, 7); x.fill(); } for (let i = 1; i < l.length; i++) { x.strokeStyle = color || L[(l[i][3] || 0) % 5]; x.beginPath(); x.moveTo(ox + l[i - 1][0] * k, oy + l[i - 1][1] * k); x.lineTo(ox + l[i][0] * k, oy + l[i][1] * k); x.stroke(); } } return { ox, oy };
  }
  const thumb = (s, k = 18) => { const b = bbox(s.strokes), c = el('canvas', { width: Math.ceil((b.x1 - Math.min(b.x0, s.cuts[0] + .3)) * k + 20), height: Math.ceil((Math.max(2.3, -b.y0) + Math.max(1.2, b.y1)) * k + 16) }); draw(c, s, k); return c; };
  /** Правка границ букв: линии-разделители двигаются мышью. */
  function cutEditor(s) {
    const b = bbox(s.strokes), k = Math.min(46, 1000 / (b.x1 - b.x0 + 2)), c = el('canvas', { width: Math.ceil((b.x1 - b.x0 + 1) * k + 30), height: Math.ceil((Math.max(2.3, -b.y0) + Math.max(1.4, b.y1)) * k + 40) }), x = c.getContext('2d'); let o;
    const dr = () => { o = draw(c, s, k); x.setLineDash([4, 3]); x.lineWidth = 1; x.fillStyle = '#5c6878'; x.font = '14px Segoe UI'; s.cuts.forEach((u, i) => { if (i && i < s.cuts.length - 1) { x.strokeStyle = '#e02040'; x.beginPath(); x.moveTo(o.ox + (u + 1.6 * s.slant) * k, o.oy - 1.6 * k); x.lineTo(o.ox + (u - .6 * s.slant) * k, o.oy + .6 * k); x.stroke(); } if (i < s.text.length) x.fillText([...s.text][i], o.ox + (u + s.cuts[i + 1]) / 2 * k - 4, c.height - 8); }); x.setLineDash([]); }; dr();
    c.onpointerdown = e => { const f = v => { const r = c.getBoundingClientRect(), X = (v.clientX - r.left) * c.width / r.width, Y = (v.clientY - r.top) * c.height / r.height; return (X - o.ox) / k + (Y - o.oy) / k * s.slant; }, u = f(e); let j = -1; for (let i = 1; i < s.cuts.length - 1; i++) if (Math.abs(s.cuts[i] - u) < .45 && (j < 0 || Math.abs(s.cuts[i] - u) < Math.abs(s.cuts[j] - u))) j = i; if (j < 0) return; c.setPointerCapture(e.pointerId); c.onpointermove = v => { s.cuts[j] = clamp(f(v), s.cuts[j - 1] + .1, s.cuts[j + 1] - .1); assign(s); dr(); }; c.onpointerup = () => c.onpointermove = null; }; return c;
  }

  // ---- мои буквы ----
  function lib(only) {
    const cnt = {}; for (const s of P.samples) if (!s.off) for (const c of s.text) cnt[c] = (cnt[c] || 0) + 1; const left = Object.values(SETS).join('').split('').filter(c => !cnt[c]);
    body.replaceChildren(...(P.samples.length ? [] : [el('h3', { textContent: 'Здесь пока нет почерка' }), el('div', { className: 'wrap' }, btn('Загрузить почерк из файла', load, { className: 'primary' }), btn('Написать на экране', () => go('screen')), btn('Взять с фото', () => go('photo')))]), note(`Образцов: ${P.samples.filter(s => !s.off).length}. Число под буквой — сколько раз она встречается. Жёлтых букв ещё нет${left.length ? '' : ', всё готово'}.`));
    const out = el('div'), show = c => { const L = P.samples.filter(s => s.text.includes(c)).sort((a, b) => a.text.length - b.text.length || (a.q?.[[...a.text].indexOf(c)] ?? 0) - (b.q?.[[...b.text].indexOf(c)] ?? 0)); out.replaceChildren(el('h3', { textContent: `${c} — ${describe(c).lang.toLowerCase()} ${describe(c).kind}. Образцов: ${L.length}` }), el('div', { className: 'wrap' }, btn(`Написать «${c}» на экране`, () => { pending = c; view = 'screen'; go2(c); }, { className: 'primary' })), el('div', { className: 'samples' }, ...L.slice(0, 80).map(s => { const f = el('figure', {}, thumb(s), el('figcaption')), up = () => { f.style.opacity = s.off ? .35 : 1; f.lastChild.replaceChildren(s.text + ' ', btn(s.off ? 'вернуть' : 'не использовать', flip)); }, flip = () => { s.off = !s.off; dirty = true; model = null; up(); }; up(); return onMenu(f, () => [[s.off ? 'Вернуть образец' : 'Не использовать образец', flip], ['Написать ещё такую букву', () => go2(c)]]); }))); out.scrollIntoView({ behavior: 'smooth' }); };
    for (const n in SETS) body.append(el('h3', { textContent: n }), el('div', { className: 'chars' }, ...[...SETS[n]].map(c => { const b = btn(c, () => show(c), { className: cnt[c] ? '' : 'no' }); b.append(el('small', { textContent: cnt[c] || 'нет' })); return onMenu(b, () => [['Показать образцы', () => show(c), { off: !cnt[c] }], [`Написать «${c}» на экране`, () => go2(c)]]); }))); body.append(out); if (typeof only === 'string') show(only);
  }
  const go2 = c => { go('screen'); setTimeout(() => body.start?.(c)); };

  // ---- письмо на экране ----
  function screen() {
    const W = 1080, H = 330, G = 236, X0 = 74, B = 182, TOP = 2, LOW = 1.6, GAP = 12, c = el('canvas', { width: W * 2, height: H * 2 }), x = c.getContext('2d'), head = el('div', { className: 'letter' }), info = el('p', { className: 'hint' }), pv = el('div'), bar = el('div', { className: 'wrap' }); c.style.width = '100%'; c.style.cursor = 'crosshair'; x.scale(2, 2);
    let list = [], i = 0, st = [], now = null, X = X0; const one = () => [...list[i]].length === 1, N = () => one() ? 4 : 1, cw = () => (W - G + GAP) / N() - GAP, cx = k => G + k * (cw() + GAP);
    const line = (y, col, w, dash = []) => { x.strokeStyle = col; x.lineWidth = w; x.setLineDash(dash); for (let k = -1; k < N(); k++) { const a = k < 0 ? 108 : cx(k), b = k < 0 ? G - GAP : cx(k) + cw(); x.beginPath(); x.moveTo(a, y); x.lineTo(b, y); x.stroke(); } x.setLineDash([]); };
    const dr = () => {
      const z = one() ? zone(list[i]) : { top: TOP, low: LOW }, full = !one(), Y = u => B - u * X; x.clearRect(0, 0, W, H);
      for (let k = 0; k < N(); k++) { x.fillStyle = '#fff'; x.strokeStyle = '#7f8aa0'; x.lineWidth = 1.5; x.beginPath(); x.roundRect(cx(k) + 1, 1, cw() - 2, H - 2, 8); x.fill(); x.stroke(); x.fillStyle = full ? '#eaf0ff' : '#dfe8ff'; const t = full ? 1 : z.top, l = full ? 0 : z.low; x.fillRect(cx(k) + 2, Y(t), cw() - 4, (t + l) * X); if (N() > 1) { x.fillStyle = '#7f8aa0'; x.font = '600 13px Segoe UI'; x.textAlign = 'left'; x.fillText(`${k + 1}-й вариант`, cx(k) + 10, 18); } }
      line(Y(TOP), '#d9622b', 1.3, [6, 4]); line(Y(1), '#3b6fe0', 1.3, [6, 4]); line(B, '#22349a', 2.4); line(Y(-LOW), '#8a94a6', 1.2, [3, 4]);
      x.textAlign = 'left'; x.font = '12.5px Segoe UI'; for (const [u, q, t] of [[TOP, '#b84a17', ['верх', 'заглавных']], [1, '#2857c4', ['верх', 'строчных']], [0, '#22349a', ['СТРОКА']], [-LOW, '#5c6878', ['низ', 'хвостиков']]]) { x.fillStyle = q; t.forEach((s, j) => x.fillText(s, 4, Y(u) + 4 + (j - (t.length - 1) / 2) * 15)); }
      if (one()) example(list[i], z, Y); x.save(); x.beginPath(); x.rect(G, 0, W - G, H); x.clip(); for (const l of now ? st.concat([now]) : st) drawInk(x, [l], { width: X * .13, color: '#22349a', fine: false }); x.restore();
    };
    /** Бледный образец слева: показывает, какой высоты должна быть буква. */
    const example = (ch, z, Y) => {
      if (ch === 'д') ch = 'g'; // рукописная «д» — та же форма, в шрифте она печатная
      x.save(); x.font = '100px "Segoe Script","Segoe Print",cursive'; x.textAlign = 'left'; x.fillStyle = '#9aa6c8'; const m = x.measureText(ch), up = m.actualBoundingBoxAscent, dn = m.actualBoundingBoxDescent, xh = x.measureText('x').actualBoundingBoxAscent, r = x.measureText({ Й: 'И', Ё: 'Е' }[ch] || ch).actualBoundingBoxAscent, big = /[A-ZА-ЯЁ0-9]/.test(ch);
      // высоты шрифта -> высоты разлиновки; каждую зону тянем отдельно, чтобы тело буквы стояло на строке
      const s0 = big ? 2 / r : 1 / xh, Q = [[-dn, z.low ? -z.low : -dn * s0], [0, 0]]; if (ch === 'f') Q.splice(0, 2, [-dn, 0], [up, 2]); else if (big) { Q.push([r, 2]); if (up > r + 5) Q.push([up, 2.42]); } else if (z.top > 1) Q.push([xh, 1], [up, z.top]); else Q.push([up, up * s0]);
      const kx = Math.min(X / xh * 1.15, big ? X * s0 : X / xh, 100 / (m.actualBoundingBoxLeft + m.actualBoundingBoxRight)), w = (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) * kx;
      for (let k = 1; k < Q.length; k++) { const [a, A] = Q[k - 1], [b, C] = Q[k], v = (C - A) / (b - a); if (!(b - a > .5)) continue; x.save(); x.beginPath(); x.rect(100, Y(C) - (k === Q.length - 1 ? 3 : 0), G - 100, Y(A) - Y(C) + .6 + (k === Q.length - 1 ? 3 : 0)); x.clip(); x.translate(166 - w / 2, Y(A - a * v)); x.scale(kx, v * X); x.fillText(ch, 0, 0); x.restore(); }
      x.restore(); x.fillStyle = '#7f8aa0'; x.font = '600 13px Segoe UI'; x.textAlign = 'center'; x.fillText('образец высоты', 166, H - 8);
    };
    const start = (L, b) => { if (b) for (const q of bar.children) q.classList.toggle('primary', q === b); list = L; i = 0; next(0); }, next = d => {
      i = clamp(i + d, 0, list.length); st = []; pv.replaceChildren(); if (i >= list.length) { head.replaceChildren(el('b', { textContent: 'Готово' })); info.textContent = 'Выберите следующий набор или закройте окно кнопкой «Сохранить почерк».'; x.clearRect(0, 0, W, H); return; }
      X = one() ? X0 : Math.min(62, (W - G) / ([...list[i]].length * 1.5 + 1)); const d1 = describe(list[i]); head.className = 'letter ' + d1.cls; head.replaceChildren(el('b', { textContent: list[i] }), el('span', { className: 'lang', textContent: d1.lang }), el('span', { textContent: d1.kind }), el('span', { className: 'n', textContent: `${i + 1} из ${list.length}` }));
      info.textContent = one() ? zone(list[i]).say + ' Напишите до четырёх вариантов, по одному в рамке: чем их больше, тем живее текст.' : 'Напишите слово слитно, как в тетради: буквы стоят на толстой линии, строчные занимают голубую полосу.'; dr();
    };
    const take = () => { // что написано -> образцы
      if (!st.length) return []; const un = (l, o = G) => l.map(p => [(p[0] - o) / X, (p[1] - B) / X, p[2]]);
      if (!one()) return [make(st.map(l => un(l)), list[i], 'screen')]; const g = [[], [], [], []]; for (const l of st) { const k = clamp(Math.floor((l.reduce((s, p) => s + p[0], 0) / l.length - G) / (cw() + GAP)), 0, 3); g[k].push(un(l, cx(k))); } return g.filter(q => q.length).map(q => make(q, list[i], 'screen'));
    };
    const ok = () => { if (i >= list.length) return; if (!st.length) return next(1); const r = take(); if (!one() && !pv.s) { pv.s = r[0]; pv.replaceChildren(note('Цвета показывают, где программа разделила буквы. Если неточно, подвиньте красные линии и нажмите «Дальше» ещё раз.'), cutEditor(r[0])); pv.scrollIntoView({ block: 'nearest' }); return; } (pv.s ? [pv.s] : r).forEach(push); pv.s = null; next(1); };
    c.onpointerdown = e => { if (e.button || i >= list.length) return; const f = v => { const b = c.getBoundingClientRect(); return [(v.clientX - b.left) * W / b.width, (v.clientY - b.top) * H / b.height, v.pointerType === 'mouse' || !v.pressure ? 1 : clamp(.5 + v.pressure, .6, 1.5)]; }; if (f(e)[0] < G) return status('Слева образец, пишите в рамках справа'); pv.s = null; pv.replaceChildren(); c.setPointerCapture(e.pointerId); now = [f(e)]; c.onpointermove = v => { for (const q of v.getCoalescedEvents?.() || [v]) { const p = f(q), a = now[now.length - 1]; if (Math.hypot(p[0] - a[0], p[1] - a[1]) > X * .05) now.push([a[0] * .3 + p[0] * .7, a[1] * .3 + p[1] * .7, a[2] * .6 + p[2] * .4]); } dr(); }; c.onpointerup = c.onpointercancel = () => { c.onpointermove = null; if (now) st.push(now); now = null; dr(); }; };
    const wipe = () => { st = []; pv.s = null; pv.replaceChildren(); dr(); }, back = () => { st.pop(); pv.s = null; pv.replaceChildren(); dr(); }; onMenu(c, () => i < list.length && [['Убрать последнюю линию', back, { off: !st.length }], ['Стереть всё', wipe, { off: !st.length }], null, ['Дальше', ok], ['Пропустить', () => { pv.s = null; next(1); }], ['Назад', () => { pv.s = null; next(-1); }, { off: !i }]]);
    const cnt = {}; for (const s of P.samples) if (!s.off) for (const q of s.text) cnt[q] = (cnt[q] || 0) + 1; const few = k => Object.keys(SETS).filter(n => n.startsWith(k)).flatMap(n => [...SETS[n]]).filter(q => (cnt[q] || 0) < 3), first = [];
    for (const [k, n] of [['Русские', 'Не хватает русских'], ['Английские', 'Не хватает английских'], ['Цифры', 'Не хватает знаков']]) { const m = few(k); if (m.length) { const b = btn(`${n} (${m.length})`, () => start(m, b)); bar.append(b); first.push([m, b]); } } for (const n in SETS) { const b = btn(n, () => start([...SETS[n]], b)); bar.append(b); } const wb = btn('Слова', () => start(WORDS, wb)); bar.append(wb);
    body.append(bar, head, info, c, el('div', { className: 'wrap' }, btn('Дальше', ok, { className: 'primary' }), btn('Стереть', wipe), btn('Убрать последнюю линию', back), btn('Пропустить', () => { pv.s = null; next(1); }), btn('Назад', () => { pv.s = null; next(-1); })), pv); body.start = q => start([q]); start(...(first[0] || [WORDS, wb]));
  }

  // ---- загрузка с фото ----
  function photo() {
    const c = el('canvas'), x = c.getContext('2d'), side = el('div'), bar = el('div', { className: 'wrap' }); let im, K, C, words = [], act = null, xh = 26, sens = .35; side.style.cssText = 'margin-top:10px'; c.style.maxWidth = 'none';
    const wrap = el('div', {}, c); wrap.style.cssText = 'overflow:auto;max-height:330px;border:1px solid var(--line);border-radius:6px'; wrap.hidden = true;
    const dr = () => { x.putImageData(im, 0, 0); x.lineWidth = 2; for (const w of words) { x.strokeStyle = w === act ? '#e02040' : w.done ? '#15803d' : '#8794d6'; x.strokeRect(w.x0 - 3, w.y0 - 3, w.x1 - w.x0 + 6, w.y1 - w.y0 + 6); } };
    const scan = () => {
      const { width: w, height: h } = im; K = inkMask({ data: im.data, w, h }, sens); C = components(K.mask, w, h, 25); const L = C.list.filter(q => q.x0 > 3 && q.y0 > 3 && q.x1 < w - 3 && q.y1 < h - 3 && q.y1 - q.y0 < 170 && q.x1 - q.x0 < 700), par = L.map((_, i) => i), f = i => par[i] === i ? i : par[i] = f(par[i]);
      for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const a = L[i], b = L[j], gx = Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1), oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0), m = Math.min(a.y1 - a.y0, b.y1 - b.y0); if (gx < 20 && (oy > m * .35 || (m < 14 && gx < 4 && oy > -22)) && Math.abs(a.cy - b.cy) < 48) par[f(i)] = f(j); }
      const G = {}; L.forEach((q, i) => (G[f(i)] ??= []).push(q)); words = Object.values(G).map(g => ({ c: g, x0: Math.min(...g.map(q => q.x0)), x1: Math.max(...g.map(q => q.x1)), y0: Math.min(...g.map(q => q.y0)), y1: Math.max(...g.map(q => q.y1)) })).filter(q => q.x1 - q.x0 > 8 || q.y1 - q.y0 > 12); act = null; dr();
      side.replaceChildren(note(`Найдено слов: ${words.length}. Щёлкните по слову и напечатайте, что в нём написано. Зажмите Shift, чтобы соединить части одного слова.`));
    };
    const lines = w => { const ids = new Set(w.c.map(q => q.id)), W = im.width, bw = w.x1 - w.x0 + 7, bh = w.y1 - w.y0 + 7, d = new Float32Array(bw * bh); for (let y = 0; y < bh; y++) for (let X = 0; X < bw; X++) { const q = (w.y0 - 3 + y) * W + w.x0 - 3 + X; let ok = false; for (let a = -1; a < 2 && !ok; a++) for (let b = -1; b < 2; b++) if (ids.has(C.lab[q + a * W + b])) { ok = true; break; } if (ok) d[y * bw + X] = K.sharp[q]; } return traceWord(d, bw, bh, 1 - (.45 + sens * .35)); };
    const open = w => {
      act = w; dr(); const raw = lines(w), P0 = raw.flat(); if (!P0.length) return side.replaceChildren(note('Здесь не нашлось линий')); const ws = P0.map(p => p[2]).sort((a, b) => a - b), mw = ws[ws.length >> 1], y0 = Math.min(...P0.map(p => p[1])), y1 = Math.max(...P0.map(p => p[1])), x0 = Math.min(...P0.map(p => p[0])); let b = y1, best = -1; const pr = {}; for (const p of P0) pr[Math.round(p[1])] = (pr[Math.round(p[1])] || 0) + 1;
      if (y1 - y0 > xh * 1.25) for (let k = Math.floor(y0 + xh * .6); k <= y1 + 1; k++) { let s = 0; for (let y = Math.round(k - xh); y <= k + 1; y++) s += pr[y] || 0; s += ((pr[k] || 0) + (pr[k - 1] || 0)) * .7; if (s > best) { best = s; b = k; } }
      const t = el('input', { type: 'text', placeholder: 'Что здесь написано?' }), pv = el('div'); t.style.width = '320px'; let s = null; const up = () => { const v = t.value.replace(/\s+/g, ''); s = v ? make(raw.map(l => l.map(p => [(p[0] - x0) / xh, (p[1] - b) / xh, clamp(p[2] / mw, .6, 1.5)])), v, 'photo') : null; pv.replaceChildren(...(s ? [cutEditor(s)] : [])); };
      t.oninput = up; const save = () => { if (!s) return status('Сначала напечатайте, что написано'); push(s); w.done = true; const n = words.slice(words.indexOf(w) + 1).find(q => !q.done); side.replaceChildren(note(`Добавлено: «${s.text}». Выберите следующее слово.`)); act = null; dr(); if (n && Math.abs(n.y0 - w.y0) < 200) open(n); }; t.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); save(); } };
      side.replaceChildren(el('div', { className: 'wrap' }, t, btn('Добавить', save, { className: 'primary' }), btn('Строка выше', () => { b -= 1; up(); }), btn('Строка ниже', () => { b += 1; up(); }), btn('Буквы крупнее', () => { xh -= 1; up(); }), btn('Буквы мельче', () => { xh += 1; up(); })), pv, note('Две серые линии должны обнимать строчные буквы. Красные разделители можно двигать. Enter — добавить.')); t.focus();
    };
    c.onclick = e => { const r = c.getBoundingClientRect(), X = (e.clientX - r.left) * c.width / r.width, Y = (e.clientY - r.top) * c.height / r.height, w = words.filter(q => X > q.x0 - 4 && X < q.x1 + 4 && Y > q.y0 - 4 && Y < q.y1 + 4).sort((a, b) => (a.x1 - a.x0) * (a.y1 - a.y0) - (b.x1 - b.x0) * (b.y1 - b.y0))[0]; if (!w) return; if (e.shiftKey && act && act !== w) { act.c.push(...w.c); for (const [k, f] of [['x0', 'min'], ['y0', 'min'], ['x1', 'max'], ['y1', 'max']]) act[k] = Math[f](act[k], w[k]); words.splice(words.indexOf(w), 1); open(act); } else open(w); };
    const use = async blob => { const b = await createImageBitmap(blob), k = Math.min(1.5, 1480 / b.width); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); x.imageSmoothingQuality = 'high'; x.drawImage(b, 0, 0, c.width, c.height); im = x.getImageData(0, 0, c.width, c.height); wrap.hidden = false; scan(); };
    bar.append(btn('Выбрать фото или PDF', async () => {
      const [f] = await api.open({ filters: [{ name: 'Фото и сканы', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'pdf'] }] }); if (!f) return; pages.replaceChildren(); status('Ищу слова…', 2000);
      try { if (!/\.pdf$/i.test(f.name)) return await use(new Blob([f.data])); const im = pdfImages(f.data); if (!im.length) return side.replaceChildren(note('В этом PDF нет снимков JPEG. Сохраните страницу картинкой.')); im.forEach((q, i) => pages.append(btn('Стр. ' + (i + 1), () => use(q)))); await use(im[0]); } catch (e) { side.replaceChildren(note('Не удалось открыть: ' + e.message)); }
    }, { className: 'primary' }), btn('Захватывать бледные линии', () => { if (im) { sens = Math.min(.8, sens + .1); scan(); } }), btn('Меньше мусора', () => { if (im) { sens = Math.max(.1, sens - .1); scan(); } }));
    const pages = el('div', { className: 'wrap' }); body.append(bar, pages, wrap, side); side.append(note('Подойдёт фото тетради при ровном свете или скан. Лучше всего читается синяя паста.'));
  }
  function pdfImages(d) { const o = [], S = new TextDecoder('latin1').decode(d); for (let i = 0; (i = S.indexOf('stream', i)) >= 0; i += 6) { if (S.slice(i - 3, i) === 'end') continue; let a = i + 6; while (S[a] === '\r' || S[a] === '\n') a++; if (d[a] !== 255 || d[a + 1] !== 216) continue; const e = S.indexOf('endstream', a); o.push(new Blob([d.slice(a, e)], { type: 'image/jpeg' })); i = e; } return o; }

  // ---- профили ----
  const create = async (name, samples) => { await flush(); P = { id: 'p' + uid(), name, samples }; model = null; await setProfile(P); go('prof'); };
  const load = async () => { const [f] = await api.open({ filters: PRESET }); if (!f) return; try { const p = JSON.parse(new TextDecoder().decode(f.data)); if (!Array.isArray(p.samples) || !p.samples.every(s => typeof s.text === 'string' && Array.isArray(s.strokes) && Array.isArray(s.cuts))) throw new Error('это не файл почерка'); await create(p.name || 'Почерк', p.samples); status(`Почерк загружен, образцов ${p.samples.length}`); } catch (e) { status('Не удалось загрузить: ' + e.message, 0); } };
  async function prof() {
    const ids = await api.profiles(), L = el('div'); if (view !== 'prof') return; for (const id of ids) { let p; try { p = id === P.id ? P : { id, ...JSON.parse(await api.profileRead(id)) }; } catch { continue; } L.append(el('div', { className: 'layer' + (id === P.id ? ' on' : '') }, el('span', { className: 'n', textContent: `${p.name} — образцов ${p.samples.length}` }), ...(id === P.id ? [] : [btn('Выбрать', async () => { await flush(); P = p; dirty = false; model = null; await setProfile(P, false); go('prof'); }), btn('Удалить', async e => { if (e.target.textContent === 'Удалить') { e.target.textContent = 'Точно? В корзину'; return; } await api.profileDelete(id); go('prof'); })]))); }
    const n = el('input', { type: 'text', placeholder: 'Название нового почерка' }); n.style.width = '260px';
    body.replaceChildren(L, el('div', { className: 'wrap' }, n, btn('Создать пустой', () => create(n.value.trim() || 'Новый почерк', []))), el('div', { className: 'wrap' }, btn('Сохранить почерк в файл', async () => { try { const f = await api.saveAs({ name: P.name + '.pocherk', filters: PRESET, content: JSON.stringify({ name: P.name, samples: P.samples }) }); if (f) status('Почерк сохранён: ' + f); } catch (e) { status('Не удалось сохранить: ' + e.message, 0); } }, { className: 'primary' }), btn('Загрузить почерк из файла', load)), note('Почерк хранится отдельно от программы, в ней самой его нет. Файл .pocherk — это предустановка: сохраните её как запасную копию или для другого компьютера. Не выкладывайте её вместе с программой.'));
  }
  const flush = async () => { if (!dirty) return; const on = P.samples.filter(s => !s.off); if (on.length > 15) { quality(on); for (const s of on) if (s.src === 'screen') s.q = s.q.map(v => v * .4); } await setProfile(P); dirty = false; }; // написанное на экране предпочтительнее фото
  return new Promise(r => { dialog.className = 'train'; dialog.replaceChildren(titled(dialog, 'Мой почерк'), tabs, body, el('div', { className: 'foot' }, btn('Сохранить почерк', () => dialog.close(), { className: 'primary' }))); dialog.onclose = async () => { try { await flush(); status('Почерк сохранён'); } catch (e) { status('Почерк не сохранён: ' + e.message, 0); } r(); }; dialog.showModal(); dialog.querySelector('.foot .primary').focus({ preventScroll: true }); go('lib'); });
}
