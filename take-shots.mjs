// Kestrel Deep — screenshot driver. Serves game/ on a local port, opens
// each ?shot= staging in headless Chromium over CDP, waits for
// __shotReady, and saves a real 1280x720 JPEG render per shot.
// Node stdlib only (global WebSocket + child_process). No Playwright.
import { spawn } from 'node:child_process';
import { writeFileSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.SHOT_PORT || 8092);
const CHROME = process.env.CHROME_BIN
  || `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;

const shots = JSON.parse(readFileSync(join(here, 'shots.json'), 'utf8'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitHttp(url, tries = 40) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url); if (r.ok) return true; } catch { /* not up yet */ }
    await sleep(250);
  }
  throw new Error(`server did not come up: ${url}`);
}

// Minimal CDP client over the global WebSocket.
class Cdp {
  constructor(wsUrl) { this.ws = new WebSocket(wsUrl); this.id = 0; this.pending = new Map(); this.events = []; }
  async connect() {
    await new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; });
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id !== undefined && this.pending.has(m.id)) {
        const { res, rej } = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) rej(new Error(JSON.stringify(m.error))); else res(m.result);
      } else if (m.method) { this.events.push(m); }
    };
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('eval failed: ' + JSON.stringify(r.exceptionDetails).slice(0, 400));
    return r.result.value;
  }
  close() { try { this.ws.close(); } catch { /* already closed */ } }
}

const server = spawn('node', ['serve.ts', '--port', String(PORT)], { cwd: here, stdio: 'pipe' });
let chrome = null;
try {
  await waitHttp(`http://127.0.0.1:${PORT}/index.html`);
  chrome = spawn(CHROME, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
    '--window-size=1280,720', '--remote-debugging-port=9223', '--user-data-dir=/tmp/kestrel-shots-profile',
    'about:blank',
  ], { stdio: 'pipe' });
  await sleep(2500);
  const targets = await (await fetch('http://127.0.0.1:9223/json/list')).json();
  const page = targets.find((t) => t.type === 'page');
  if (!page) throw new Error('no page target');
  const cdp = new Cdp(page.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

  for (const shot of shots) {
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html${shot.query}` });
    let ready = false;
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      try { ready = await cdp.eval('window.__shotReady === true'); } catch { ready = false; }
      if (ready) break;
    }
    if (!ready) console.error(`WARN: ${shot.name} __shotReady never fired`);
    await sleep(400); // let the frame settle
    const errors = cdp.events.filter((e) =>
      (e.method === 'Runtime.exceptionThrown')
      || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error'));
    if (errors.length) console.error(`WARN: ${shot.name} had ${errors.length} console/page errors`, JSON.stringify(errors).slice(0, 500));
    const img = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
    const buf = Buffer.from(img.data, 'base64');
    writeFileSync(join(here, 'screenshots', shot.name), buf);
    console.log(`${shot.name}: ${buf.length} bytes (ready=${ready}, errors=${errors.length})`);
  }
  cdp.close();
} finally {
  if (chrome) chrome.kill();
  server.kill();
}
console.log('done');
