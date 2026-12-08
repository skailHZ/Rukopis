// Меню правой кнопки и шапка окон: заголовок, крестик, перетаскивание.
const el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
let box = null, off = null;
export const closeMenu = () => { off?.(); box?.remove(); box = off = null; };

/** list: [название, действие, {key, off, on, red}] или null — черта. Фокус остаётся, где был. */
export function menu(x, y, list) {
  closeMenu(); list = list.filter((q, i, a) => q || (i && a[i - 1] && a.slice(i).some(Boolean))); if (!list.length) return;
  box = el('div', { className: 'menu', popover: 'manual' }); box.setAttribute('role', 'menu'); let at = -1;
  const rows = []; for (const q of list) {
    if (!q) { box.append(el('hr')); continue; } const [t, f, o = {}] = q, b = el('button', { disabled: !!o.off, className: (o.red ? 'red ' : '') + (o.on ? 'tick' : ''), tabIndex: -1 }, el('span', { textContent: t }), el('kbd', { textContent: o.key || '' }));
    b.setAttribute('role', 'menuitem'); b.onclick = e => { e.stopPropagation(); closeMenu(); f(); }; b.onpointermove = () => mark(rows.indexOf(b)); box.append(b); if (!o.off) rows.push(b);
  }
  const mark = i => { at = i; rows.forEach((b, j) => b.classList.toggle('hot', j === i)); };
  // у модального окна всё снаружи заблокировано, поэтому меню живёт внутри него
  (document.querySelector('dialog[open]') || document.body).append(box); box.showPopover(); const r = box.getBoundingClientRect(); box.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 4)) + 'px'; box.style.top = Math.max(4, y + r.height > innerHeight - 4 ? Math.min(y - r.height, innerHeight - r.height - 4) : y) + 'px';
  box.onpointerdown = e => e.preventDefault(); box.onmousedown = e => e.preventDefault(); box.oncontextmenu = e => { e.preventDefault(); e.stopPropagation(); };
  const out = e => { if (!box?.contains(e.target)) closeMenu(); }, key = e => {
    e.preventDefault(); e.stopPropagation(); if (e.key === 'ArrowDown') mark((at + 1) % rows.length); else if (e.key === 'ArrowUp') mark((at - 1 + rows.length) % rows.length); else if (e.key === 'Enter') (rows[at] || { click: closeMenu }).click(); else if (!/^(Shift|Control|Alt|ContextMenu)$/.test(e.key)) closeMenu();
  };
  addEventListener('pointerdown', out, true); addEventListener('keydown', key, true); addEventListener('wheel', out, true); addEventListener('resize', closeMenu); addEventListener('blur', closeMenu);
  off = () => { removeEventListener('pointerdown', out, true); removeEventListener('keydown', key, true); removeEventListener('wheel', out, true); removeEventListener('resize', closeMenu); removeEventListener('blur', closeMenu); };
}
/** Вешает меню на элемент. f(e) возвращает список пунктов. */
export const onMenu = (e, f) => { e.addEventListener('contextmenu', v => { if (v.target.closest('textarea,input[type=text]')) return; v.preventDefault(); v.stopPropagation(); if (v.buttons & 1) return; const l = f(v); if (l) menu(v.clientX, v.clientY, l); }); return e; };

/** Шапка окна. Окно открывается по центру, за шапку его можно двигать. */
export function titled(d, title) {
  const x = el('button', { className: 'x', title: 'Закрыть (Esc)', ariaLabel: 'Закрыть', onclick: () => d.close() }, '✕'), h = el('div', { className: 'title' }, el('h2', { textContent: title }), x); let px = 0, py = 0; d.style.translate = '';
  const put = (a, b) => { // шапка с крестиком всегда остаётся в пределах программы
    const r = d.getBoundingClientRect(), l = r.left - px, t = r.top - py; px = Math.max(90 - l - r.width, Math.min(innerWidth - 90 - l, a)); py = Math.max(-t, Math.min(innerHeight - 48 - t, b)); d.style.translate = `${px}px ${py}px`;
  };
  h.onpointerdown = e => { if (e.button || e.target.closest('button')) return; const ax = e.clientX - px, ay = e.clientY - py; h.setPointerCapture(e.pointerId); h.onpointermove = v => put(v.clientX - ax, v.clientY - ay); h.onpointerup = h.onpointercancel = () => h.onpointermove = null; };
  h.ondblclick = e => { if (!e.target.closest('button')) put(0, 0); };
  const fix = () => h.isConnected ? (px || py) && put(px, py) : removeEventListener('resize', fix); addEventListener('resize', fix); return h;
}
