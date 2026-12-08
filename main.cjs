const { app, BrowserWindow, ipcMain, dialog, protocol, net, shell, Menu, nativeTheme } = require('electron');
const path = require('path'), fs = require('fs'), fsp = fs.promises, { pathToFileURL } = require('url');

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
if (process.env.RUKOPIS_DATA) app.setPath('userData', process.env.RUKOPIS_DATA);
if (!app.requestSingleInstanceLock()) app.quit();
const data = (...p) => path.join(app.getPath('userData'), ...p), profiles = () => data('profiles');
let win;

/** Запись через временный файл: сбой посреди записи не испортит старую версию. */
const busy = new Map(); // записи одного файла идут по очереди
function write(file, content) { const go = async () => { await fsp.mkdir(path.dirname(file), { recursive: true }); const t = file + '.tmp'; await fsp.writeFile(t, content); await fsp.rename(t, file); }, p = (busy.get(file) || Promise.resolve()).catch(() => {}).then(go), end = () => { if (busy.get(file) === p) busy.delete(file); }; busy.set(file, p); p.then(end, end); return p; }
const safe = (id, dir = profiles()) => { if (!/^[\w-]+$/.test(id)) throw new Error('Неверное имя'); return path.join(dir, id + '.json'); }, presets = () => data('presets');
// страница может писать и показывать только то, что пользователь сам выбрал в окне Windows
const may = new Set(), allow = p => { may.add(path.resolve(p)); return p; }, check = p => { if (typeof p !== 'string' || !may.has(path.resolve(p))) throw new Error('Нет доступа к файлу'); return p; };
const SITE = 'https://github.com/skailHZ/Rukopis', HOME = 'app://x/src/ui/index.html', dev = !app.isPackaged;

app.whenReady().then(() => {
  protocol.handle('app', q => {
    const f = path.normalize(path.join(__dirname, decodeURIComponent(new URL(q.url).pathname)));
    if (![path.join('src', path.sep), path.join('node_modules', 'jszip', 'dist', path.sep)].some(d => f.startsWith(path.join(__dirname, d)))) return new Response('', { status: 403 });
    return net.fetch(pathToFileURL(f).toString()).catch(() => { console.log('нет файла', path.relative(__dirname, f)); return new Response('', { status: 404 }); });
  });
  Menu.setApplicationMenu(null); try { nativeTheme.themeSource = theme(fs.readFileSync(data('theme.txt'), 'utf8')); } catch { /* тема ещё не выбрана */ }
  win = new BrowserWindow({ width: 1500, height: 940, minWidth: 700, minHeight: 480, backgroundColor: nativeTheme.shouldUseDarkColors ? '#14171c' : '#dfe3e8', title: 'Рукопись', icon: path.join(__dirname, 'assets', 'icon.png'), webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, devTools: dev || process.argv.some(a => a.startsWith('--remote-debugging-port')), spellcheck: true } });
  const ses = win.webContents.session; ses.setPermissionRequestHandler((_, __, f) => f(false)); ses.setPermissionCheckHandler(() => false); ses.webRequest.onBeforeRequest((q, f) => f({ cancel: !/^(app|data|blob|devtools|file):/.test(q.url) })); // документы не уходят в сеть
  win.maximize(); win.loadURL(HOME);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.webContents.on('will-navigate', e => e.preventDefault()); win.webContents.on('will-attach-webview', e => e.preventDefault());
  win.webContents.on('before-input-event', (_, i) => { if (dev && i.type === 'keyDown' && i.key === 'F12') win.webContents.toggleDevTools(); });
  // меню текстовых полей рисует страница, отсюда приходят подсказки по ошибкам
  win.webContents.on('context-menu', (_, p) => { if (p.isEditable) win.webContents.send('textmenu', { x: p.x, y: p.y, word: p.misspelledWord, tips: p.dictionarySuggestions.slice(0, 5), some: !!p.selectionText, paste: p.editFlags.canPaste }); });
  // перед выходом страница досохраняет черновик
  let ready = false; win.on('close', e => { if (ready) return; e.preventDefault(); win.webContents.send('closing'); setTimeout(() => { ready = true; win.destroy(); }, 4000); }); ipcMain.on('closed', () => { ready = true; win.destroy(); });
});
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());

const theme = s => ['light', 'dark'].includes(s) ? s : 'system';
const H = {
  async theme(_, s) { if (s) { nativeTheme.themeSource = theme(s); await write(data('theme.txt'), theme(s)); } return nativeTheme.themeSource; },
  edit(_, { act, text }) { const w = win.webContents; if (act === 'fix') w.replaceMisspelling(text); else if (act === 'learn') w.session.addWordToSpellCheckerDictionary(text); else if (['cut', 'copy', 'paste', 'selectAll'].includes(act)) w[act](); },
  async open(_, { filters, multi }) { const r = await dialog.showOpenDialog(win, { filters, properties: multi ? ['openFile', 'multiSelections'] : ['openFile'] }); for (const p of r.filePaths) if ((await fsp.stat(p)).size > 400e6) throw new Error('Файл больше 400 МБ'); return Promise.all(r.filePaths.map(async p => ({ path: allow(p), name: path.basename(p), data: await fsp.readFile(p) }))); },
  async saveAs(_, { name, filters, content }) { const r = await dialog.showSaveDialog(win, { defaultPath: name, filters }); if (r.canceled) return null; await write(r.filePath, content); return allow(r.filePath); },
  // сюда можно писать только файл проекта, который выбрал сам пользователь
  async save(_, { path: p, content }) { if (!/\.rkp$/i.test(p)) throw new Error('Можно сохранять только проект .rkp'); await write(check(p), content); return p; },
  async folder() { const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] }); return r.filePaths[0] ? allow(r.filePaths[0]) : null; },
  async put(_, { dir, name, content }) { const f = path.join(check(dir), path.basename(name)); if (!/\.(jpg|png)$/i.test(f)) throw new Error('Неверный тип файла'); await write(f, content); return allow(f); },
  reveal(_, p) { shell.showItemInFolder(check(p)); },
  site() { return shell.openExternal(SITE); },
  info() { return { version: app.getVersion(), dev, site: SITE }; },
  async draftRead() { try { return await fsp.readFile(data('draft.rkp'), 'utf8'); } catch { return null; } },
  // картинки и снимки листов лежат отдельно: при правке текста их не нужно переписывать
  async draftAssets() { try { return await fsp.readFile(data('draft-assets.json'), 'utf8'); } catch { return '{}'; } },
  async draftWrite(_, { doc, assets }) { if (assets) await write(data('draft-assets.json'), assets); await write(data('draft.rkp'), doc); },
  async presets() { await fsp.mkdir(presets(), { recursive: true }); const o = []; for (const f of await fsp.readdir(presets())) if (/^[\w-]+\.json$/.test(f) && !f.endsWith('-img.json')) try { o.push({ ...JSON.parse(await fsp.readFile(path.join(presets(), f), 'utf8')), id: f.slice(0, -5) }); } catch { /* испорченный пресет пропускаем */ } return o; },
  async presetImages(_, id) { try { return await fsp.readFile(safe(id + '-img', presets()), 'utf8'); } catch { return '{}'; } },
  async presetWrite(_, { id, s, images }) { const f = safe(id, presets()); if (images) await write(safe(id + '-img', presets()), images); await write(f, s); },
  async presetDelete(_, id) { await shell.trashItem(safe(id, presets())); await shell.trashItem(safe(id + '-img', presets())).catch(() => {}); },
  async profiles() {
    await fsp.mkdir(profiles(), { recursive: true }); const l = (await fsp.readdir(profiles())).filter(f => f.endsWith('.json'));
    return l.map(f => f.slice(0, -5));
  },
  async profileRead(_, id) { return fsp.readFile(safe(id), 'utf8'); },
  async profileWrite(_, { id, s }) { await write(safe(id), s); },
  async profileDelete(_, id) { await shell.trashItem(safe(id)); }
};
for (const k in H) ipcMain.handle(k, (e, a) => { if (e.senderFrame?.url !== HOME) throw new Error('Чужая страница'); return H[k](e, a); });
