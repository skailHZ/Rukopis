// Очередь заданий для фоновых потоков. На слабых машинах поток один.
const cores = navigator.hardwareConcurrency || 2, weak = (navigator.deviceMemory || 8) <= 4;
export const POOL = weak ? 1 : Math.max(1, Math.min(3, Math.floor(cores / 3)));
const pool = [], wait = new Map(); let n = 0, idle;
const rest = () => { clearTimeout(idle); if (!wait.size) idle = setTimeout(() => { if (!wait.size) for (const p of pool.splice(0)) p.w.terminate(); }, 12000); }; // без работы потоки закрываем, память возвращается системе
function spawn() {
  const w = new Worker(new URL('../core/worker.js', import.meta.url), { type: 'module' }), me = { w, load: 0 };
  w.onmessage = ({ data: { id, r, e } }) => { const q = wait.get(id); if (!q) return; wait.delete(id); me.load--; rest(); e ? q.no(new Error(e)) : q.ok(r); };
  w.onerror = e => { pool.splice(pool.indexOf(me), 1); w.terminate(); for (const [id, q] of wait) if (q.me === me) { wait.delete(id); q.no(new Error(e.message || 'сбой обработки')); } };
  pool.push(me); return me;
}
/** Запускает задание. Картинки передаются без копирования, после вызова ими пользоваться нельзя. */
export function run(type, job, move = []) {
  let me = pool.reduce((a, b) => !a || b.load < a.load ? b : a, null); if (!me || (me.load && pool.length < POOL)) me = spawn();
  clearTimeout(idle); return new Promise((ok, no) => { const id = ++n; me.load++; wait.set(id, { ok, no, me }); me.w.postMessage({ id, type, job }, move.map(i => i.bmp || i.data.buffer)); });
}
