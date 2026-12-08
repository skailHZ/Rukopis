// Замеры скорости: electron tools/bench.cjs <папка> [почерк] [снимки листов…]
const { app, BrowserWindow, dialog } = require('electron'), fs = require('fs'), path = require('path'), [out, hand, ...photos] = process.argv.slice(2);
process.env.RUKOPIS_DATA = path.join(out, 'bench'); fs.rmSync(process.env.RUKOPIS_DATA, { recursive: true, force: true }); fs.mkdirSync(path.join(out, 'bench', 'profiles'), { recursive: true }); if (hand) fs.copyFileSync(hand, path.join(out, 'bench', 'profiles', 'main.json'));
for (const s of ['disable-renderer-backgrounding', 'disable-backgrounding-occluded-windows']) app.commandLine.appendSwitch(s); app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion'); require('../main.cjs');
const wait = ms => new Promise(r => setTimeout(r, ms));
app.whenReady().then(async () => {
  await wait(1500); const wc = BrowserWindow.getAllWindows()[0].webContents, js = s => wc.executeJavaScript(`(async()=>{${s}})()`), say = async (n, s) => console.log(n, JSON.stringify(await js(s)));
  // самая долгая остановка окна за время работы
  const lag = s => `let m=0,t=performance.now(),go=1;const c=new MessageChannel();c.port1.onmessage=()=>{const n=performance.now();m=Math.max(m,n-t);t=n;if(go)setTimeout(()=>c.port2.postMessage(0),4)};c.port2.postMessage(0);const t0=performance.now();${s};const all=performance.now()-t0;await new Promise(r=>setTimeout(r,30));go=0;return {всего:Math.round(all),замирание:Math.round(m)}`;
  wc.on('console-message', e => { if (e.level === 'error') console.log('КОНСОЛЬ', e.message, e.lineNumber); }); const t0 = Date.now(); while (!await wc.executeJavaScript('!!window.rk')) await wait(100); console.log('запуск, мс', Date.now() - t0 + 1500);
  try {
    await js(`let s='';for(let i=0;i<60;i++)s+='# Раздел '+(i+1)+'\\n'+'Информационная система предприятия обеспечивает сбор, хранение и обработку данных о заказах и клиентах. '.repeat(5)+'\\n';window.T=s;rk.setText(s);rk.commit()`); await wait(1500);
    await say('страниц', 'return rk.doc.pages.length'); await say('правка текста, мс', `const a=[];for(let i=0;i<5;i++){const t=performance.now();rk.setText(T+'слово '.repeat(i+1));a.push(Math.round(performance.now()-t))}return a`);
    await say('перерисовка видимых, мс', `const a=[];for(let i=0;i<5;i++){const t=performance.now();rk.sel=[];document.querySelector('.page canvas').getContext('2d').getImageData(0,0,1,1);a.push(Math.round(performance.now()-t))}return a`);
    await say('запись черновика и отмена, мс', `const a=[];for(let i=0;i<3;i++){rk.doc.style.seed++;const t=performance.now();rk.commit();a.push(Math.round(performance.now()-t))}return a`);
    if (photos.length) { dialog.showOpenDialog = async () => ({ filePaths: photos }); await js(`document.querySelector('[data-tab=paper]').click()`); await say('загрузка листов', lag(`[...document.querySelectorAll('#panel button')].find(b=>b.textContent==='Загрузить листы').click();while(rk.doc.paper.sheets.length<${photos.length})await new Promise(r=>setTimeout(r,20))`)); await wait(2500); }
    const D = `{...rk.doc.look,dent:{on:{press:1,under:1,back:1},press:.5,under:.5,back:.5,light:'l'}}`; await js(`await rk.render(1,${D})`); for (const n of [2, 3]) await say('страница экспорта', lag(`await rk.render(${n},${D})`)); await say('страница просмотра', lag(`await rk.render(4,{...${D},dpi:130})`)); await wait(1500); console.log('память, МБ', app.getAppMetrics().map(p => p.type + ' ' + Math.round(p.memory.workingSetSize / 1024)).join(', '));
    await wait(15000); console.log('память в покое, МБ', app.getAppMetrics().map(p => p.type + ' ' + Math.round(p.memory.workingSetSize / 1024)).join(', ')); await say('новая раскладка 64 страниц, мс', `rk.doc.style.size+=.1;const t=performance.now();rk.setText(T);return Math.round(performance.now()-t)`);
  } catch (e) { console.log('ОШИБКА', e); } app.exit(0);
});
