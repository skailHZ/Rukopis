const { contextBridge, ipcRenderer } = require('electron');
const api = {}; for (const k of ['open', 'saveAs', 'save', 'folder', 'put', 'reveal', 'draftRead', 'draftWrite', 'profiles', 'profileRead', 'profileWrite', 'profileDelete', 'theme', 'edit', 'site', 'info', 'draftAssets', 'presets', 'presetImages', 'presetWrite', 'presetDelete']) api[k] = a => ipcRenderer.invoke(k, a);
api.onClose = f => ipcRenderer.on('closing', async () => { try { await f(); } finally { ipcRenderer.send('closed'); } });
api.onTextMenu = f => ipcRenderer.on('textmenu', (_, p) => f(p));
contextBridge.exposeInMainWorld('api', api);
