// Готовые наборы настроек. Свои пресеты лежат в папке программы рядом с почерками.
const fx = (...k) => Object.fromEntries(k.map(q => [q, true]));
export const BUILTIN = [
  { id: '@scan', name: 'Конспект в клетку, скан' },
  { id: '@line', name: 'Тетрадь в линейку, скан', paper: { size: 'TET', kind: 'line', lineStep: 8, holes: false, redline: true }, style: { line: 8, size: 2.3 } },
  { id: '@phone', name: 'Снято на телефон', look: { kind: 'photo', fx: { on: fx('fade', 'blur', 'light', 'shadow', 'noise'), often: .5 }, dent: { on: fx('press', 'back'), press: .5, under: .5, back: .4, light: 'l' } } },
  { id: '@a4', name: 'Чистый лист A4, скан', paper: { size: 'A4', kind: 'blank', holes: false, mirror: false, l: 25, r: 12, t: 15, b: 15 }, style: { line: 9, size: 2.7 } },
  { id: '@neat', name: 'Аккуратный почерк', style: { clear: 1, vary: .2, wobble: .1, slope: .05, ragged: .2, fatigue: 0 } }
];
/** Накладывает пресет на настройки по умолчанию. Зерно почерка остаётся от документа. */
export function settings(base, p, seed) { return { style: { ...base.style, ...p.style, seed }, paper: structuredClone({ ...base.paper, ...p.paper }), look: structuredClone({ ...base.look, ...p.look }) }; }
