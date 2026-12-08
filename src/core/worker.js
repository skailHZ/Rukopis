// Тяжёлая обработка снимков в отдельном потоке, чтобы окно не замирало.
import { SIZES, shoot } from './paper.js';
import { analyze, flatten, inkOnSheet } from './sheet.js';
import { slopes, emboss, spread } from './relief.js';
import { penFx, camFx, scanSheet } from './effects.js';

/** Снимок из окна в точки, уменьшенный до max по длинной стороне. */
function read({ bmp, max }) { const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k)), x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, c.width, c.height); bmp.close(); return x.getImageData(0, 0, c.width, c.height); }
const JOBS = {
  analyze: ({ im, opt }) => analyze(read(im), SIZES, opt),
  flat: ({ im, sh, w, h, k }) => flatten(read(im), sh, w, h, w * k, h * k),
  /** Готовая страница: чернила на снимке листа (photo) или на нарисованной бумаге (paper). */
  page({ ink, photo: shot, paper, parts, kr, sh, w, h, k, look, seed }) {
    const photo = shot && read(shot), W = ink.width, H = ink.height, on = look.fx?.on || {}, light = look.dent?.light, R = parts.length ? slopes(parts, kr) : null;
    if (on.fade || on.smear || on.blot) penFx(ink, look.fx, seed, k);
    if (photo) { const scan = look.sheet === 'scan', o = camFx(inkOnSheet(photo, ink, sh, w, h, R, (a, b) => emboss(photo, a, b, light, k)), look.fx, seed, !scan); return scan ? scanSheet(o, sh.q, W, H) : o; }
    if (R) { const g = spread(R, W, H); emboss(paper, g.gx, g.gy, light, k); }
    const d = paper.data, s = ink.data; for (let i = 0; i < d.length; i += 4) if (s[i] < 255 || s[i + 1] < 255 || s[i + 2] < 255) { d[i] = d[i] * s[i] / 255; d[i + 1] = d[i + 1] * s[i + 1] / 255; d[i + 2] = d[i + 2] * s[i + 2] / 255; }
    const o = shoot(paper, look.kind, seed, look.strength); return look.kind === 'photo' ? camFx(o, look.fx, seed) : look.kind === 'scan' && on.blur ? camFx(o, { ...look.fx, on: { blur: true } }, seed, false) : o;
  }
};
onmessage = ({ data: { id, type, job } }) => { try { const r = JOBS[type](job); postMessage({ id, r }, r instanceof ImageData ? [r.data.buffer] : []); } catch (e) { postMessage({ id, e: e.message }); } };
