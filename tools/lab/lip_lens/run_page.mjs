// Runs the lip lens page end to end in the installed Chrome with a recorded clip as its camera.
//
// Usage:  node tools/lab/lip_lens/run_page.mjs <clip.mjpeg> <out prefix> <steps.json | -> [query]
// steps: [{ "cdp": [method, params] } | { "wait": ms } | { "set": {...} } | { "click": "#id" } | { "eval": "js" } | { "shot": "name" } | { "stats": "label" }
//         | { "bench": {...see bench.js}, "label": "name" } | { "clip": "another.mjpeg" }]   the last one is for bench only: many faces in one browser
// LIPS_URL=https://... tests a published copy instead of the local one; LIPS_WAIT=80000 gives it time to load.
// LIPS_FLAGS="--enable-unsafe-webgpu": more switches for Chrome.
// LIPS_PAGE=nose opens another page of pwa/.
// Uses its own temporary Chrome profile; the clip stays on this computer.
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const patience = Number(process.env.LIPS_WAIT || 25000); // ms until the first face; more for a published copy over a slow line
const [clip, prefix, stepsFile = '-', query = 'stats'] = process.argv.slice(2);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../pwa');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.ttf': 'font/ttf' };
const cut = (file) => {
  const raw = readFileSync(file), all = [];
  for (let i = raw.indexOf(Buffer.from([0xff, 0xd8, 0xff])); i >= 0;) { const n = raw.indexOf(Buffer.from([0xff, 0xd8, 0xff]), i + 3); all.push(raw.subarray(i, n < 0 ? raw.length : n)); i = n; }
  return all;
};
let frames = cut(clip);
const bench = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bench.js');
const server = http.createServer((q, r) => {
  const one = /^\/clip\/(\d+)\.jpg$/.exec(q.url);
  if (one) { r.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store' }).end(frames[one[1] % frames.length]); return; }
  if (q.url === '/bench.js') { r.writeHead(200, { 'content-type': 'text/javascript' }).end(readFileSync(bench)); return; }
  const f = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  if (!f.startsWith(root) || !existsSync(f) || statSync(f).isDirectory()) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream', 'content-length': statSync(f).size });
  createReadStream(f).pipe(r);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const { port } = server.address();

const profile = mkdtempSync(path.join(tmpdir(), 'lips-'));
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/opt/pw-browsers/chromium'].find(existsSync);
const chrome = spawn(exe, ['--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--mute-audio', '--ignore-gpu-blocklist', ...(process.env.LIPS_FLAGS || '').split(' ').filter(Boolean),
  '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${path.resolve(clip)}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((ok, bad) => {
  let text = '';
  chrome.stderr.on('data', (d) => { text += d; const m = /DevTools listening on (ws:\S+)/.exec(text); if (m) ok(m[1]); });
  chrome.on('exit', () => bad(new Error(`chrome ended: ${text.slice(-400)}`)));
});
const hostPort = new URL(wsUrl).host;
const hard = setTimeout(() => { console.log('timed out'); chrome.kill(); process.exit(2); }, 25000 + patience);
const page = (await (await fetch(`http://${hostPort}/json`)).json()).find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok) => { ws.onopen = ok; });
let id = 0;
const waiting = new Map();
ws.onmessage = ({ data }) => {
  const m = JSON.parse(data);
  if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); }
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) console.log('console', m.params.type, m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300));
  if (m.method === 'Runtime.exceptionThrown') console.log('exception', JSON.stringify(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 500));
};
const send = (method, params = {}) => new Promise((ok, bad) => {
  waiting.set(++id, ok);
  setTimeout(() => bad(new Error(`${method} got no answer`)), 44000).unref();
  ws.send(JSON.stringify({ id, method, params }));
});
const js = async (expression) => {
  const { result } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (result?.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result?.result?.value;
};
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const until = async (expression, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js(expression)) return true; await sleep(100); } return false; };

let code = 0;
// what the person sees, taken from the canvas itself: page screenshots of a running camera stall in headless mode
const picture = `(async () => { const c = document.getElementById('view'), d = document.createElement('canvas'); d.width = c.width; d.height = c.height;
  d.getContext('2d').drawImage(c, 0, 0); return d.toDataURL('image/png').split(',')[1]; })()`;
try {
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 892, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: `${process.env.LIPS_URL || `http://127.0.0.1:${port}/${process.env.LIPS_PAGE || 'lips'}/`}?${query}` });
  await until("document.readyState === 'complete' && !!window.lensSet", 8000);
  const shot = async (name) => { const { result } = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${prefix}${name}.png`, Buffer.from(result.data, 'base64')); };
  const steps = stepsFile === '-' ? [{ shot: 'intro' }, { start: 1 }, { wait: 4000 }, { stats: 'run' }, { shot: 'live' }] : JSON.parse(readFileSync(stepsFile, 'utf8'));
  for (const s of steps) {
    if (s.start) {
      const t = Date.now();
      await js("document.getElementById('start').click()");
      if (!await until('window.lensStats?.face', patience)) { console.log('no face:', await js("document.getElementById('problem').textContent + ' | ' + JSON.stringify(window.lensStats || null)")); code = 1; await shot('failed'); break; }
      console.log('first face after', Date.now() - t, 'ms');
    }
    if (s.cdp) await send(...s.cdp);
    if (s.clip) { frames = cut(s.clip); await js('globalThis.landmarks = {}'); }
    if (s.wait) await sleep(s.wait);
    if (s.until) console.log(s.until.slice(0, 60), await until(s.until, s.ms || 5000));
    if (s.set) await js(`lensSet(${JSON.stringify(s.set)})`);
    if (s.click) await js(`document.querySelector(${JSON.stringify(s.click)}).click()`);
    if (s.eval) { const v = await js(s.eval); if (s.text) writeFileSync(`${prefix}${s.text}`, v); else if (s.save) writeFileSync(`${prefix}${s.save}`, Buffer.from(v, 'base64')); else console.log(s.label || 'eval', JSON.stringify(v)); }
    if (s.shot) await shot(s.shot);
    if (s.canvas) writeFileSync(`${prefix}${s.canvas}.png`, Buffer.from(await js(picture), 'base64'));
    if (s.bench) {
      const v = await js(`import('/bench.js').then((m) => m.run(${JSON.stringify(s.bench)}))`);
      if (v.picture) { writeFileSync(`${prefix}${s.label}.jpg`, Buffer.from(v.picture, 'base64')); delete v.picture; }
      console.log(s.label, JSON.stringify(v));
    }
    if (s.stats) console.log(s.stats, JSON.stringify(await js('window.lensStats')));
  }
} catch (e) { console.log('failed', e.message); code = 1; }
clearTimeout(hard);
const gone = new Promise((ok) => chrome.on('exit', ok));
send('Browser.close').catch(() => {});
await Promise.race([gone, sleep(2500)]);
chrome.kill();
server.close();
server.closeAllConnections?.();
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch { /* Chrome may still hold a file; it is in the temp folder */ }
process.exit(code);
