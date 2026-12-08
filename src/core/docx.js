// Word (.docx) -> текст с разметкой редактора. JSZip и DOMParser передаются снаружи.
const kids = (n, name) => [...(n?.childNodes || [])].filter(c => c.nodeType === 1 && (!name || c.localName === name));
const kid = (n, name) => kids(n, name)[0];
const all = (n, name) => [...n.getElementsByTagNameNS('*', name)];
const at = (n, a) => { for (const x of n?.attributes || []) if (x.localName === a) return x.value; return null; };
const uni = { 'α': 'alpha', 'β': 'beta', 'γ': 'gamma', 'δ': 'delta', 'ε': 'epsilon', 'θ': 'theta', 'λ': 'lambda', 'μ': 'mu', 'π': 'pi', 'ρ': 'rho', 'σ': 'sigma', 'τ': 'tau', 'φ': 'phi', 'ω': 'omega' };

/** Формула Word (OMML) -> запись в стиле LaTeX. */
export function omml(n) {
  const inner = e => kids(e).map(omml).join(''), g = (e, name) => `{${inner(kid(e, name))}}`, pr = (e, p, k) => at(kid(kid(e, p), k), 'val');
  switch (n.localName) {
    case 'r': return all(n, 't').map(t => t.textContent).join('').replace(/[{}%#&\\$]/g, c => c === '$' ? '' : '\\' + c).replace(/[α-ω]/g, c => uni[c] ? `\\${uni[c]} ` : c);
    case 'f': return pr(n, 'fPr', 'type') === 'lin' ? `${g(n, 'num')}/${g(n, 'den')}` : `\\frac${g(n, 'num')}${g(n, 'den')}`;
    case 'rad': { const d = inner(kid(n, 'deg')); return `\\sqrt${d ? `[${d}]` : ''}${g(n, 'e')}`; }
    case 'sSup': return `${g(n, 'e')}^${g(n, 'sup')}`;
    case 'sSub': return `${g(n, 'e')}_${g(n, 'sub')}`;
    case 'sSubSup': return `${g(n, 'e')}_${g(n, 'sub')}^${g(n, 'sup')}`;
    case 'sPre': return `{}_${g(n, 'sub')}^${g(n, 'sup')}${g(n, 'e')}`;
    case 'nary': { const c = pr(n, 'naryPr', 'chr') || '∫', a = inner(kid(n, 'sub')), b = inner(kid(n, 'sup')); return c + (a ? `_{${a}}` : '') + (b ? `^{${b}}` : '') + inner(kid(n, 'e')); }
    case 'd': {
      const dp = kid(n, 'dPr'), b = kid(dp, 'begChr') ? at(kid(dp, 'begChr'), 'val') ?? '' : '(', e = kid(dp, 'endChr') ? at(kid(dp, 'endChr'), 'val') ?? '' : ')', body = kids(n, 'e').map(inner).join(',');
      if (b === '{' && !e) { const m = body.match(/^\\matrix(\{.*\})$/s); return m ? `\\cases${m[1]}` : `\\cases{${body}}`; }
      if (b === '(' && /^\\matrix\{/.test(body)) return body; const q = c => c === '{' || c === '}' ? '\\' + c : c; return q(b) + body + q(e);
    }
    case 'm': return `\\matrix{${kids(n, 'mr').map(r => kids(r, 'e').map(inner).join('&')).join('\\\\')}}`;
    case 'eqArr': return `\\matrix{${kids(n, 'e').map(e => inner(e).replace(/\\&/g, '')).join('\\\\')}}`;
    case 'func': return `\\text{${inner(kid(n, 'fName')).trim()}}\\,${g(n, 'e')}`;
    case 'limLow': return `${inner(kid(n, 'e')).trim() === 'lim' ? '\\text{lim}' : g(n, 'e')}_${g(n, 'lim')}`;
    case 'limUpp': return `${g(n, 'e')}^${g(n, 'lim')}`;
    case 'acc': { const c = pr(n, 'accPr', 'chr'); return (c === '⃗' || c === '→' ? '\\vec' : c === '̇' ? '\\dot' : c === '̅' || c === '̄' ? '\\bar' : '\\hat') + g(n, 'e'); }
    case 'bar': return `\\overline${g(n, 'e')}`;
    case 'e': case 'num': case 'den': case 'sup': case 'sub': case 'oMath': case 'oMathPara': case 'box': case 'borderBox': case 'groupChr': case 'ins': case 'sdt': case 'sdtContent': case 'fName': case 'lim': return inner(n);
    default: return '';
  }
}

export async function readDocx(buf, { JSZip, DOMParser, addImage }) {
  const zip = await JSZip.loadAsync(buf); let sum = 0; zip.forEach((_, f) => sum += f._data?.uncompressedSize || 0); if (sum > 1e9) throw new Error('слишком большой документ'); // защита от архивов-ловушек
  const xml = async p => { const f = zip.file(p); return f ? new DOMParser().parseFromString(await f.async('string'), 'application/xml') : null; };
  const doc = await xml('word/document.xml'); if (!doc) throw new Error('Это не документ Word (.docx)');
  const num = await xml('word/numbering.xml'), sty = await xml('word/styles.xml'), rel = await xml('word/_rels/document.xml.rels'), warn = new Set();
  const R = {}; if (rel) for (const r of all(rel, 'Relationship')) R[at(r, 'Id')] = at(r, 'Target');
  const styles = {}; if (sty) for (const s of all(sty, 'style')) styles[at(s, 'styleId')] = { name: (at(kid(s, 'name'), 'val') || '').toLowerCase(), based: at(kid(s, 'basedOn'), 'val'), lvl: at(kid(kid(s, 'pPr'), 'outlineLvl'), 'val'), num: kid(kid(s, 'pPr'), 'numPr') };
  const abs = {}, nums = {}, count = {};
  if (num) {
    for (const a of all(num, 'abstractNum')) { abs[at(a, 'abstractNumId')] = {}; for (const l of kids(a, 'lvl')) abs[at(a, 'abstractNumId')][at(l, 'ilvl')] = { fmt: at(kid(l, 'numFmt'), 'val'), text: at(kid(l, 'lvlText'), 'val') || '', start: +(at(kid(l, 'start'), 'val') ?? 1) }; }
    for (const n of all(num, 'num')) nums[at(n, 'numId')] = abs[at(kid(n, 'abstractNumId'), 'val')];
  }
  const roman = n => [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']].reduce((s, [v, c]) => { while (n >= v) { s += c; n -= v; } return s; }, ''), RU = 'абвгдежзиклмнопрстуфхцчшщэюя';
  const fmt = (f, n) => f === 'lowerLetter' ? String.fromCharCode(96 + n) : f === 'upperLetter' ? String.fromCharCode(64 + n) : f === 'russianLower' ? RU[n - 1] || n : f === 'upperRoman' ? roman(n) : f === 'lowerRoman' ? roman(n).toLowerCase() : n;
  // бывает, что стилем заголовка набран обычный текст: такой стиль заголовком не считаем
  const use = {}; for (const p of all(doc, 'p')) { const id = at(kid(kid(p, 'pPr'), 'pStyle'), 'val'), n = all(p, 't').reduce((s, t) => s + t.textContent.length, 0); if (id && n) { const u = use[id] ??= [0, 0]; u[0]++; if (n > 160) u[1]++; } }
  const abused = id => use[id]?.[1] > 2 && use[id][1] / use[id][0] > .1;
  const isToc = p => /^(toc|оглавление)/.test(styles[at(kid(kid(p, 'pPr'), 'pStyle'), 'val')]?.name || '') || all(p, 'instrText').some(i => /PAGEREF/.test(i.textContent)) || all(p, 'hyperlink').some(h => /^_Toc/.test(at(h, 'anchor') || ''));
  const pics = [];

  async function picture(id) {
    const t = R[id]; if (!t) return; const p = t.startsWith('/') ? t.slice(1) : 'word/' + t.replace(/^\.\//, ''), f = zip.file(p), ext = p.split('.').pop().toLowerCase();
    if (!f || !/^(png|jpe?g|gif|bmp|webp|svg)$/.test(ext)) { warn.add(`рисунок ${p.split('/').pop()} в формате, который нельзя прочитать`); pics.push(null); return; }
    pics.push(await addImage(`data:image/${ext === 'jpg' ? 'jpeg' : ext === 'svg' ? 'svg+xml' : ext};base64,` + await f.async('base64')));
  }
  /** Содержимое абзаца; картинки складываются в pics и встают после него. */
  async function inline(p) {
    let s = ''; const esc = t => t.replace(/\$/g, '').replace(/ /g, ' ').replace(/[­​]/g, '').replace(/__|~~/g, '');
    const run = async r => {
      const rp = kid(r, 'rPr'), on = k => { const e = kid(rp, k); return e && !['0', 'false', 'none'].includes(at(e, 'val')); }; if (on('vanish')) return '';
      let t = ''; for (const c of kids(r)) {
        if (c.localName === 't') t += esc(c.textContent); else if (c.localName === 'tab') t += ' '; else if (c.localName === 'noBreakHyphen') t += '-'; else if (c.localName === 'sym') t += '•'; else if (c.localName === 'br' || c.localName === 'cr') t += at(c, 'type') === 'page' ? '\n[страница]\n' : '\n';
        else if (['drawing', 'pict', 'object', 'AlternateContent'].includes(c.localName)) {
          const src = c.localName === 'AlternateContent' ? kid(c, 'Choice') || c : c, b = all(src, 'blip')[0] || all(src, 'imagedata')[0];
          if (b) await picture(at(b, 'embed') || at(b, 'id')); else if (all(src, 'txbxContent').length) { warn.add('фигуры Word не перенесены, перенесён только их текст'); for (const q of all(all(src, 'txbxContent')[0], 't')) t += ' ' + esc(q.textContent); } else if (all(src, 'chart').length) warn.add('диаграммы Word не переносятся: вставьте их картинкой'); else warn.add('некоторые фигуры Word не перенесены');
        }
      }
      const va = at(kid(rp, 'vertAlign'), 'val'); if (t.trim() && (va === 'superscript' || va === 'subscript') && !/\n/.test(t)) return `\u0001${va === 'superscript' ? '^' : '_'}${t.trim()}\u0002`;
      const wrap = (q, m) => q.replace(/^(\s*)(.*?)(\s*)$/s, (_, a, b, c) => b && !b.includes('\n') ? a + m + b + m + c : q); if (on('strike')) t = wrap(t, '~~'); if (on('u')) t = wrap(t, '__'); return t;
    };
    const walk = async n => { for (const c of kids(n)) { if (c.localName === 'r') s += await run(c); else if (c.localName === 'oMath') s += ` $${omml(c).replace(/\$/g, '')}$ `; else if (c.localName === 'oMathPara') s += kids(c, 'oMath').map(m => ` $${omml(m).replace(/\$/g, '')}$ `).join(''); else if (['hyperlink', 'ins', 'smartTag', 'sdt', 'sdtContent', 'fldSimple'].includes(c.localName)) await walk(c); } };
    await walk(p);
    // x² и H₂O, набранные индексом, становятся маленькими формулами
    s = s.replace(/([\p{L}\d)]*)((?:\u0001[\^_][^\u0002]*\u0002)+)/gu, (_, b, i) => `$${b.length > 1 ? `\\text{${b}}` : b || '{}'}${i.replace(/\u0001([\^_])([^\u0002]*)\u0002/g, '$1{$2}')}$`).replace(/____|~~~~/g, '');
    return s.replace(/ +\$ ?([.,;:!?)])/g, '$$$1').replace(/[ \t]+/g, ' ').trim();
  }
  const numbering = (pp, st) => {
    const np = kid(pp, 'numPr') || st?.num; if (!np) return null; const id = at(kid(np, 'numId'), 'val'), l = +(at(kid(np, 'ilvl'), 'val') || 0), N = nums[id]?.[l]; if (!N || id === '0' || N.fmt === 'none') return null;
    const c = count[id] ??= {}; c[l] = (c[l] ?? N.start - 1) + 1; for (const k in c) if (+k > l) delete c[k];
    return { l, mark: N.fmt === 'bullet' ? '-' : N.text.replace(/%(\d)/g, (_, k) => fmt(nums[id][k - 1]?.fmt, c[k - 1] ?? nums[id][k - 1]?.start ?? 1)) };
  };
  async function para(p, cell) {
    const pp = kid(p, 'pPr'), st = styles[at(kid(pp, 'pStyle'), 'val')], n = numbering(pp, st); let t = await inline(p); const im = pics.splice(0);
    if (cell) { if (im.length) warn.add('рисунки внутри таблиц не перенесены'); return ((n && t ? n.mark + ' ' : '') + t).replace(/\n/g, ' ').replace(/\|/g, '/'); }
    const lvl = st ? st.lvl ?? (/^(heading|заголовок) (\d)/.exec(st.name)?.[2] - 1) : NaN, h = t.length > 160 || abused(at(kid(pp, 'pStyle'), 'val')) ? -1 : /^(title|название)$/.test(st?.name || '') ? 0 : lvl === null || Number.isNaN(+lvl) ? -1 : +lvl, o = [];
    if (t) {
      const m = t.match(/^\$([^$]+)\$$/);
      if (m) o.push(`$$${m[1]}$$`); else if (h >= 0) t.split('[страница]').forEach((q, i) => { q = q.replace(/\n/g, ' ').replace(/__/g, '').trim(); if (i) o.push('[страница]'); if (q) o.push(`${h === 0 ? '#' : '##'} ${n && n.mark !== '-' ? n.mark + ' ' : ''}${q}`); }); else if (n) o.push('  '.repeat(n.l) + (/^(-|\d{1,3}[.)]|[a-zа-я]\))$/i.test(n.mark) ? n.mark : n.mark) + ' ' + t); else o.push(t);
    }
    for (const i of im) if (i) o.push(`[рис:${i}]`); return o.join('\n');
  }
  const out = [];
  async function body(n) {
    for (const c of kids(n)) {
      if (c.localName === 'p') { if (!isToc(c)) out.push(await para(c)); }
      else if (c.localName === 'tbl') { const rows = []; for (const r of kids(c, 'tr')) { const q = []; for (const d of kids(r, 'tc')) { const ps = []; for (const p of all(d, 'p')) ps.push(await para(p, true)); q.push(ps.filter(Boolean).join(' ')); const sp = +(at(kid(kid(d, 'tcPr'), 'gridSpan'), 'val') || 1); for (let i = 1; i < sp; i++) q.push(''); } rows.push(`| ${q.join(' | ')} |`); } out.push(rows.join('\n')); }
      else if (['sdt', 'sdtContent', 'ins'].includes(c.localName)) await body(c);
    }
  }
  await body(all(doc, 'body')[0]);
  return { text: out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\s+$/g, ''), warnings: [...warn] };
}
