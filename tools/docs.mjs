// Собирает docs/ из снимков demo.cjs: node tools/docs.mjs <временная папка>
import sharp from 'sharp'; import fs from 'fs';
const d = process.argv[2] + '/', W = 1000, save = (s, n) => s.png({ palette: true, quality: 90 }).toFile('docs/' + n + '.png');
for (const n of ['editor', 'export', 'dark', 'quick', 'presets', 'train']) await save(sharp(d + n + '.png'), n);
for (const n of ['photo', 'scan']) await sharp(d + n + '.jpg').resize(1000).webp({ quality: 86 }).toFile(`docs/${n}.webp`);
const m = await sharp(d + 'photo.jpg').metadata(); await sharp(d + 'photo.jpg').extract({ left: Math.round(m.width * .06), top: Math.round(m.height * .04), width: Math.round(m.width * .8), height: Math.round(m.height * .2) }).webp({ quality: 90 }).toFile('docs/closeup.webp');
const f = fs.readdirSync(d + 'fr').sort(), b = []; for (const n of f) b.push(await sharp(d + 'fr/' + n).resize(W).png().toBuffer());
await sharp(b, { join: { animated: true } }).gif({ delay: f.map((n, i) => i > f.length - 4 ? 1300 : i > f.length - 8 ? 900 : 140), loop: 0, colours: 128, effort: 8, interFrameMaxError: 4 }).toFile('docs/demo.gif');
