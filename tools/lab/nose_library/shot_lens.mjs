// node shot.mjs <url> <outPrefix> <x0,y0,x1,y1 fractions> [extraJsBeforeShot]
// Headless Chrome via CDP: waits for the lens page to render, saves new + original crops (PNG).
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, out, cropArg = '0,0,1,1', extra = ''] = process.argv.slice(2);
const crop = cropArg.split(',').map(Number);
const port = 9333;
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'cdp'))}`,
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--window-size=900,1200', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
try {
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(300);
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page'); } catch {}
  }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown' && !globalThis.__ex) { globalThis.__ex = 1; console.log('EXC', JSON.stringify(m.params.exceptionDetails).slice(0, 600)); } if (m.method === 'Runtime.consoleAPICalled' && /mask|rror/.test(JSON.stringify(m.params.args))) console.log('LOG', JSON.stringify(m.params.args).slice(0, 300)); if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  const send = (method, params = {}) => new Promise((r) => { pending.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
  await send('Runtime.enable');
  await send('Page.navigate', { url });
  let ok = false;
  for (let i = 0; i < 120 && !ok; i++) { await sleep(500); ok = await evaluate(`/فریم|ثابت|بچرخانید/.test(document.getElementById('status')?.textContent || '')`); }
  console.log('status:', await evaluate(`document.getElementById('status').textContent`));
  await sleep(1500);
  if (extra) { await evaluate(extra); await sleep(1500); }
  const grab = `(() => { const c = document.getElementById('view'); const [a, b, e, f] = ${JSON.stringify(crop)};
    const x = a * c.width, y = b * c.height, w = (e - a) * c.width, h = (f - b) * c.height;
    const o = document.createElement('canvas'); o.width = Math.round(w); o.height = Math.round(h);
    o.getContext('2d').drawImage(c, x, y, w, h, 0, 0, o.width, o.height); return o.toDataURL('image/png'); })()`;
  const save = async (name) => writeFileSync(name, Buffer.from((await evaluate(grab)).split(',')[1], 'base64'));
  await save(`${out}_new.png`);
  if (process.env.DUMP) writeFileSync(`${out}_dbg.json`, await evaluate('JSON.stringify(window.__dbg)'));
  await evaluate(`document.getElementById('original').click()`);
  await sleep(1500);
  await save(`${out}_old.png`);
  console.log('logs:', await evaluate(`document.getElementById('status').textContent`));
} finally {
  ws?.close();
  chrome.kill();
}
