// Kestrel Deep — headless play-test: real keyboard/mouse input over CDP,
// 16 checks on the live game. Exits 0 only if every check passes.
// Node stdlib only.
import { spawn } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.TEST_PORT || 8093);
const CHROME = process.env.CHROME_BIN
  || `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitHttp(url, tries = 40) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url); if (r.ok) return true; } catch { /* not up */ }
    await sleep(250);
  }
  throw new Error('server did not come up');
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
  async key(key, code, type) {
    await this.send('Input.dispatchKeyEvent', {
      type, key, code,
      text: type === 'keyDown' ? key : undefined,
      windowsVirtualKeyCode: key.charCodeAt(0),
    });
  }
  async tap(key, code) { await this.key(key, code, 'keyDown'); await sleep(60); await this.key(key, code, 'keyUp'); }
  async hold(key, code, ms) { await this.key(key, code, 'keyDown'); await sleep(ms); await this.key(key, code, 'keyUp'); }
  async click(x, y) {
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await sleep(50);
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  }
  close() { try { this.ws.close(); } catch { /* closed */ } }
}

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
}

// Where a body is right now (planets orbit, anomalies sit still).
function bodyPosExpr(id) {
  return `(() => { const s = window.__game.state; const t = [...s.planets, s.station, ...s.anomalies].find(b => b.id === '${id}'); if (t.orbit !== undefined) { const a = t.angle0 + t.orbitSpeed * s.time; return {x: Math.cos(a)*t.orbit, y: Math.sin(a)*t.orbit, r: t.radius}; } return {x: t.x + (t.driftX||0)*s.time, y: t.y + (t.driftY||0)*s.time, r: t.radius}; })()`;
}

const server = spawn('node', ['serve.ts', '--port', String(PORT)], { cwd: here, stdio: 'pipe' });
let chrome = null;
try {
  await waitHttp(`http://127.0.0.1:${PORT}/index.html`);
  chrome = spawn(CHROME, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
    '--window-size=1280,720', '--remote-debugging-port=9224', '--user-data-dir=/tmp/kestrel-test-profile',
    'about:blank',
  ], { stdio: 'pipe' });
  await sleep(2500);
  const targets = await (await fetch('http://127.0.0.1:9224/json/list')).json();
  const page = targets.find((t) => t.type === 'page');
  const cdp = new Cdp(page.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html?seed=1` });
  await sleep(2000);

  check('1. loads: __game present', (await cdp.eval('!!window.__game')) === true);
  check('2. title phase on load', (await cdp.eval('window.__game.state.phase')) === 'title');

  // Click starts the game.
  await cdp.click(640, 360);
  await sleep(500);
  check('3. click starts game (phase play)', (await cdp.eval('window.__game.state.phase')) === 'play');

  // Thrust builds speed and burns fuel.
  const b4 = JSON.parse(await cdp.eval('JSON.stringify({sp: Math.hypot(window.__game.state.ship.vx, window.__game.state.ship.vy), fuel: window.__game.state.ship.fuel})'));
  await cdp.hold('w', 'KeyW', 1500);
  const a4 = JSON.parse(await cdp.eval('JSON.stringify({sp: Math.hypot(window.__game.state.ship.vx, window.__game.state.ship.vy), fuel: window.__game.state.ship.fuel})'));
  check('4. thrust: speed rises, fuel burns', a4.sp > b4.sp + 30 && a4.fuel < b4.fuel,
    `speed ${b4.sp.toFixed(0)}→${a4.sp.toFixed(0)}, fuel ${b4.fuel.toFixed(1)}→${a4.fuel.toFixed(1)}`);

  // Steering changes heading.
  const ang0 = await cdp.eval('window.__game.state.ship.angle');
  await cdp.hold('a', 'KeyA', 700);
  const ang1 = await cdp.eval('window.__game.state.ship.angle');
  check('5. steering turns the ship', Math.abs(ang1 - ang0) > 0.5, `angle ${ang0.toFixed(2)}→${ang1.toFixed(2)}`);

  // Brake slows the ship.
  const sp0 = await cdp.eval('Math.hypot(window.__game.state.ship.vx, window.__game.state.ship.vy)');
  await cdp.hold('s', 'KeyS', 1200);
  const sp1 = await cdp.eval('Math.hypot(window.__game.state.ship.vx, window.__game.state.ship.vy)');
  check('6. brake slows the ship', sp1 < sp0 * 0.6, `speed ${sp0.toFixed(0)}→${sp1.toFixed(0)}`);

  // Autopilot flies toward a waypoint.
  const p0 = JSON.parse(await cdp.eval('JSON.stringify({x: window.__game.state.ship.x, y: window.__game.state.ship.y})'));
  await cdp.eval('window.__game.setWaypoint(0, 0, "VERIDIA")');
  await sleep(2500);
  const p1 = JSON.parse(await cdp.eval('JSON.stringify({x: window.__game.state.ship.x, y: window.__game.state.ship.y, ap: window.__game.state.autopilot})'));
  const moved = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  check('7. autopilot flies toward waypoint', p1.ap === true && moved > 100, `moved ${moved.toFixed(0)} units, autopilot=${p1.ap}`);

  // Scan surveys a planet: teleport next to Thalassa, press E.
  await cdp.eval(`(() => { const g = window.__game; const th = ${bodyPosExpr('thalassa')}; g.teleport(th.x + 120, th.y - 60); g.state.ship.angle = Math.atan2(th.y - g.state.ship.y, th.x - g.state.ship.x); })()`);
  await sleep(300);
  const data0 = await cdp.eval('window.__game.state.data');
  const log0 = await cdp.eval('window.__game.state.log.length');
  await cdp.tap('e', 'KeyE');
  await sleep(600);
  const data1 = await cdp.eval('window.__game.state.data');
  const log1 = await cdp.eval('window.__game.state.log.length');
  check('8. scan surveys planet: data +1, log grows', data1 === data0 + 1 && log1 > log0, `data ${data0}→${data1}, log ${log0}→${log1}`);

  // Landing mines ore: teleport onto Pyrrha, slow, press L, wait out the timer.
  await cdp.eval(`(() => { const g = window.__game; const p = ${bodyPosExpr('pyrrha')}; g.teleport(p.x, p.y - p.r - 18); })()`);
  await sleep(300);
  const ore0 = await cdp.eval('window.__game.state.ore');
  await cdp.tap('l', 'KeyL');
  await sleep(300);
  const landed = await cdp.eval('window.__game.state.landed');
  await sleep(2600);
  const ore1 = await cdp.eval('window.__game.state.ore');
  check('9. landing mines ore', landed === 'pyrrha' && ore1 === ore0 + 40, `landed=${landed}, ore ${ore0}→${ore1}`);

  // Docking + fuel purchase at Bastion.
  await cdp.eval(`(() => { const g = window.__game; const s = g.state; const st = ${bodyPosExpr('bastion')}; g.teleport(st.x + 60, st.y); s.ship.fuel = 50; s.credits = 50; })()`);
  await sleep(600);
  const buyR = JSON.parse(await cdp.eval(`(() => { const g = window.__game; const s = g.state; if (!s.docked) return JSON.stringify({docked: false}); const n = g.buyFuel(10); return JSON.stringify({docked: true, n, fuel: s.ship.fuel, cr: s.credits}); })()`));
  check('10. docked at Bastion, fuel purchase works',
    buyR.docked === true && buyR.n === 10 && buyR.fuel === 60 && buyR.cr === 40,
    `docked=${buyR.docked}, bought ${buyR.n}, fuel→${buyR.fuel}, credits→${buyR.cr}`);

  // Selling ore credits the account.
  const sellR = JSON.parse(await cdp.eval(`(() => { const g = window.__game; const s = g.state; s.ore = 40; s.credits = 40; const ok = g.sellOre(); return JSON.stringify({ok, ore: s.ore, cr: s.credits}); })()`));
  check('11. selling ore: ore→0, credits rise', sellR.ok === true && sellR.ore === 0 && sellR.cr === 80,
    `sold, ore→${sellR.ore}, credits→${sellR.cr}`);

  // Star heat damages the hull.
  await cdp.eval('window.__game.teleport(0, 300)');
  await cdp.eval('window.__game.state.ship.invuln = 0');
  const hull0 = await cdp.eval('window.__game.state.ship.hull');
  await sleep(2000);
  const hull1 = await cdp.eval('window.__game.state.ship.hull');
  check('12. corona heat damages hull', hull1 < hull0, `hull ${hull0.toFixed(1)}→${hull1.toFixed(1)}`);

  // Pause / resume.
  await cdp.tap('p', 'KeyP');
  await sleep(300);
  const paused = await cdp.eval('window.__game.state.phase');
  await cdp.tap('p', 'KeyP');
  await sleep(300);
  const resumed = await cdp.eval('window.__game.state.phase');
  check('13. P pauses and resumes', paused === 'pause' && resumed === 'play', `${paused}→${resumed}`);

  // Surveying everything wins the game.
  await cdp.eval(`(() => { const g = window.__game; const s = g.state;
    const posOf = (t) => { if (t.orbit !== undefined) { const a = t.angle0 + t.orbitSpeed * s.time; return {x: Math.cos(a)*t.orbit, y: Math.sin(a)*t.orbit}; } return {x: t.x + (t.driftX||0)*s.time, y: t.y + (t.driftY||0)*s.time}; };
    for (const t of [...s.planets, s.station, ...s.anomalies]) { if (t.surveyed) continue; const pos = posOf(t); g.teleport(pos.x + 100, pos.y); s.scanCooldown = 0; g.scan(); } })()`);
  await sleep(500);
  const phaseWin = await cdp.eval('window.__game.state.phase');
  const dataFinal = await cdp.eval('window.__game.state.data');
  check('14. charting all 10 discoveries wins', phaseWin === 'win' && dataFinal === 10, `phase=${phaseWin}, data=${dataFinal}`);

  // R restarts from the end screen.
  await cdp.tap('r', 'KeyR');
  await sleep(500);
  const rr = JSON.parse(await cdp.eval('JSON.stringify({phase: window.__game.state.phase, data: window.__game.state.data, fuel: Math.round(window.__game.state.ship.fuel)})'));
  check('15. R restarts a fresh run', rr.phase === 'play' && rr.data === 0 && rr.fuel === 100, JSON.stringify(rr));

  // Zero console/page errors and no external network requests.
  const pageErrors = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown');
  const consoleErrors = cdp.events.filter((e) => e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error');
  const extReqs = cdp.events.filter((e) => e.method === 'Network.requestWillBeSent'
    && e.params.request && e.params.request.url
    && !e.params.request.url.startsWith(`http://127.0.0.1:${PORT}`) && !e.params.request.url.startsWith('data:'));
  check('16. zero console/page errors, no external requests',
    pageErrors.length === 0 && consoleErrors.length === 0 && extReqs.length === 0,
    `pageErrors=${pageErrors.length}, consoleErrors=${consoleErrors.length}, external=${extReqs.length}`);

  cdp.close();
} finally {
  if (chrome) chrome.kill();
  server.kill();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
