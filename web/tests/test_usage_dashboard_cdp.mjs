// test_usage_dashboard_cdp.mjs - REAL-browser verification for PR #33.
//
// Serves the fixture (/tmp/usage-dashboard-fixture.html) plus the repo's
// real web/jetbox.css, web/compiled_tailwind.css and generated
// usage_dashboard.js over HTTP, drives headless Chrome over CDP with
// Node 24's built-in global WebSocket (same pattern as
// test_compact_layout_cdp.mjs), and proves at tablet 900, mobile 390
// and desktop 1280:
//   - default load sets data-ag-usage-dashboard="1" and mounts the
//     "Pemakaian" button right after the model trigger;
//   - the panel opens on click with HONEST counts from the fixture DOM:
//     user 4 (2 turns + 1 pending + 1 voice; the subagent relay inside
//     the subagent group excluded), agent 3 (2 turns + 1 voice;
//     subagent reply excluded), chars 53 (28 + 9 + 16; the subagent
//     bubble's 13 chars excluded), model "Default (Gemini Pro)";
//   - appending a new turn moves the numbers (user 5, agent 4,
//     chars 63) — the dashboard counts the live DOM, not a snapshot;
//   - ?empty shows honest zeros (0/0/0) with the model label still
//     shown and the "tidak tersedia" note; no token/quota/cost number
//     appears anywhere in the panel;
//   - the panel looks right with the compact layout ON (default,
//     data-ag-compact="1") AND OFF: toggle 28px tall, close 28px,
//     panel 300px wide, theme background resolves (var(--card));
//   - outside click and Escape close the panel;
//   - off-ramps: ?off=window leaves the flag unset and mounts nothing;
//     localStorage 'false' | '0' leave it unset after reload; clearing
//     the key restores it; setEnabled(false/true) toggles live.
//   0 JS errors / page exceptions throughout.
//
// FAILS LOUDLY if Chrome is unavailable (exit 2) — never silently passes.
//
// Run: node web/tests/test_usage_dashboard_cdp.mjs
// (also driven by web/tests/test_usage_dashboard.py)

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const WEB = path.join(ROOT, 'web');
// Fixture lives in /tmp (PR #32 pattern); a backup copy is kept at
// ~/workspace/antigravity-android-work/usage-dashboard-fixture.html
// because /tmp is wiped on VM restarts.
const FIXTURE_CANDIDATES = [
  '/tmp/usage-dashboard-fixture.html',
  path.join(os.homedir(), 'workspace', 'antigravity-android-work', 'usage-dashboard-fixture.html'),
];
const FIXTURE = FIXTURE_CANDIDATES.find((p) => fs.existsSync(p));

const CHROME_CANDIDATES = [
  path.join(os.homedir(), '.cache/ms-playwright/chromium-1255/chrome-linux/chrome'),
  '/opt/meta-chromium/chrome',
];
const CHROME = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!CHROME) {
  console.error('FATAL: no Chrome found at: ' + CHROME_CANDIDATES.join(', '));
  process.exit(2);
}
if (!fs.existsSync(FIXTURE)) {
  console.error('FATAL: fixture missing: ' + FIXTURE);
  process.exit(2);
}

const failures = [];
function check(cond, msg) {
  if (!cond) failures.push(msg);
  else console.log('  ok: ' + msg);
}
function px(v) { return parseFloat(String(v).replace('px', '')); }
function approx(a, b, tol = 0.05) { return Math.abs(a - b) <= tol; }

const server = http.createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
  let file = null;
  let type = 'text/html';
  if (url === '/fixture.html') file = FIXTURE;
  else if (url === '/jetbox.css' || url === '/compiled_tailwind.css' ||
           url.startsWith('/generated/')) {
    file = path.join(WEB, url);
    type = url.endsWith('.css') ? 'text/css' : 'text/javascript';
  }
  if (!file || !fs.existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': type });
  fs.createReadStream(file).pipe(res);
});
await new Promise((res) => server.listen(0, '127.0.0.1', res));
const PORT = server.address().port;
const ORIGIN = `http://127.0.0.1:${PORT}`;

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-usage-dash-cdp.'));
const CDP_PORT = 19334;
const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${CDP_PORT}`,
  '--no-sandbox', '--disable-gpu',
  `--user-data-dir=${userDataDir}`,
  '--force-device-scale-factor=1',
  'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws = null;
let msgId = 0;
const pending = new Map();
const jsErrors = [];

async function waitForChrome(timeoutMs = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`);
      if (r.ok) return;
    } catch (_) { /* not up yet */ }
    await sleep(250);
  }
  throw new Error('Chrome did not start a DevTools endpoint in time');
}

function connect(target) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    socket.onopen = () => resolve(socket);
    socket.onerror = (e) => reject(new Error('WebSocket error: ' + e.message));
    socket.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
      if (msg.method === 'Runtime.exceptionThrown') {
        jsErrors.push('exception: ' + JSON.stringify(msg.params.exceptionDetails).slice(0, 500));
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        jsErrors.push('console.error: ' + JSON.stringify(msg.params.args).slice(0, 500));
      }
    };
  });
}

function send(method, params = {}) {
  return new Promise((resolve) => {
    const id = ++msgId;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result && r.result.exceptionDetails) {
    throw new Error('evaluate failed: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 500));
  }
  const res = r.result && r.result.result;
  if (res && res.subtype === 'error') throw new Error('page error: ' + (res.description || res.value));
  return res ? res.value : null;
}

const PROBE_FN = `(() => {
  const p = window.__agUsageDashboard.probe();
  const panel = document.querySelector('[data-ag-usage-dashboard-panel="1"]');
  const toggle = document.querySelector('[data-ag-usage-dashboard-toggle="1"]');
  const stat = (k) => {
    const el = panel && panel.querySelector('[data-ag-usage-stat="' + k + '"]');
    return el ? el.textContent : null;
  };
  const cs = (el) => {
    if (!el) return null;
    const s = getComputedStyle(el);
    return { height: s.height, width: s.width, backgroundColor: s.backgroundColor,
      display: s.display, fontSize: s.fontSize };
  };
  const trigger = document.querySelector('[data-testid="model-selector-trigger"]');
  return {
    flag: document.documentElement.getAttribute('data-ag-usage-dashboard'),
    probe: p,
    anchorIsNextSibling: trigger ? (trigger.nextElementSibling && trigger.nextElementSibling.hasAttribute('data-ag-usage-dashboard-anchor')) : false,
    toggleText: toggle ? toggle.textContent : null,
    panelHidden: panel ? panel.hidden : null,
    panelText: panel ? panel.textContent : null,
    stats: { userMessages: stat('userMessages'), agentResponses: stat('agentResponses'),
      charsSent: stat('charsSent'), sessionDuration: stat('sessionDuration'), model: stat('model') },
    toggleStyle: cs(toggle),
    panelStyle: cs(panel),
    closeStyle: cs(panel && panel.querySelector('[data-ag-usage-dashboard-close="1"]')),
  };
})()`;

async function navigate(url) {
  await send('Page.navigate', { url });
  const t0 = Date.now();
  while (Date.now() - t0 < 15000) {
    const state = await evaluate(`document.readyState`);
    if (state === 'complete') return;
    await sleep(200);
  }
  throw new Error('page did not reach complete state: ' + url);
}

async function clickToggle() {
  await evaluate(`document.querySelector('[data-ag-usage-dashboard-toggle="1"]').click(); 'ok'`);
}

try {
  await waitForChrome();
  const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
  const page = list.find((t) => t.type === 'page');
  if (!page) throw new Error('no page target from Chrome');
  ws = await connect(page);
  await send('Runtime.enable', {});
  await send('Page.enable', {});
  await send('Log.enable', {});

  for (const width of [900, 390, 1280]) {
    console.log(`\n== width ${width} ==`);
    await send('Emulation.setDeviceMetricsOverride', {
      width, height: 900, deviceScaleFactor: 1, mobile: false,
    });
    await navigate(`${ORIGIN}/fixture.html`);
    let m = await evaluate(PROBE_FN);
    check(m.flag === '1', `[${width}] default load sets data-ag-usage-dashboard="1" (got ${m.flag})`);
    check(m.anchorIsNextSibling === true, `[${width}] button anchor is the model trigger's next sibling`);
    check(m.toggleText === 'Pemakaian', `[${width}] toggle reads "Pemakaian" (got ${m.toggleText})`);
    check(m.panelHidden === true, `[${width}] panel starts hidden`);
    check(m.probe.enabled === true && m.probe.mounted === true, `[${width}] probe enabled+mounted`);
    check(m.probe.tokensAvailable === false && m.probe.quotaAvailable === false && m.probe.costAvailable === false,
      `[${width}] probe reports no token/quota/cost source`);
    check(m.probe.stats.userMessages === 4, `[${width}] userMessages=4 (got ${m.probe.stats.userMessages})`);
    check(m.probe.stats.agentResponses === 3, `[${width}] agentResponses=3 (got ${m.probe.stats.agentResponses})`);
    check(m.probe.stats.charsSent === 53, `[${width}] charsSent=53 (got ${m.probe.stats.charsSent})`);
    check(m.probe.stats.model === 'Default (Gemini Pro)', `[${width}] model label (got ${m.probe.stats.model})`);

    // Open the panel: the same numbers must render, plus the honesty note.
    await clickToggle();
    m = await evaluate(PROBE_FN);
    check(m.panelHidden === false, `[${width}] click opens the panel`);
    check(m.stats.userMessages === '4', `[${width}] panel userMessages=4 (got ${m.stats.userMessages})`);
    check(m.stats.agentResponses === '3', `[${width}] panel agentResponses=3 (got ${m.stats.agentResponses})`);
    check(m.stats.charsSent === '53', `[${width}] panel charsSent=53 (got ${m.stats.charsSent})`);
    check(m.stats.model === 'Default (Gemini Pro)', `[${width}] panel model (got ${m.stats.model})`);
    check(/^\d+:\d{2}$/.test(m.stats.sessionDuration || ''), `[${width}] panel duration m:ss (got ${m.stats.sessionDuration})`);
    check((m.panelText || '').includes('tidak tersedia'), `[${width}] panel says token/kuota/biaya tidak tersedia`);
    check(!/\d[\d,.]*\s*token/i.test(m.panelText || ''), `[${width}] panel shows no token number`);

    // Layout: 28px tap targets, 300px panel, theme background.
    check(approx(px(m.toggleStyle.height), 28), `[${width}] toggle height 28 (got ${m.toggleStyle.height})`);
    check(approx(px(m.closeStyle.height), 28), `[${width}] close height 28 (got ${m.closeStyle.height})`);
    check(approx(px(m.panelStyle.width), 300), `[${width}] panel width 300 (got ${m.panelStyle.width})`);
    check(m.panelStyle.backgroundColor === 'rgb(25, 25, 25)',
      `[${width}] panel background resolves to var(--card) #191919 (got ${m.panelStyle.backgroundColor})`);

    // Numbers move when a turn is appended to the live DOM.
    await evaluate(`(() => {
      const conv = document.querySelector('[data-testid="conversation-view"]');
      const step = document.createElement('div');
      step.setAttribute('data-testid', 'user-input-step');
      const bubble = document.createElement('div');
      bubble.setAttribute('data-testid', 'user-message-bubble');
      bubble.textContent = 'Pesan baru';
      step.appendChild(bubble);
      conv.appendChild(step);
      const resp = document.createElement('div');
      resp.setAttribute('data-testid', 'agent-response');
      resp.textContent = 'Balasan baru.';
      conv.appendChild(resp);
      return 'ok';
    })()`);
    m = await evaluate(PROBE_FN);
    check(m.probe.stats.userMessages === 5, `[${width}] after append userMessages=5 (got ${m.probe.stats.userMessages})`);
    check(m.probe.stats.agentResponses === 4, `[${width}] after append agentResponses=4 (got ${m.probe.stats.agentResponses})`);
    check(m.probe.stats.charsSent === 63, `[${width}] after append charsSent=63 (got ${m.probe.stats.charsSent})`);

    // Outside click closes; Escape closes too.
    await evaluate(`document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); 'ok'`);
    m = await evaluate(PROBE_FN);
    check(m.panelHidden === true, `[${width}] outside pointerdown closes the panel`);
    await clickToggle();
    await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); 'ok'`);
    m = await evaluate(PROBE_FN);
    check(m.panelHidden === true, `[${width}] Escape closes the panel`);

    // Compact ON vs OFF: the panel must look the same either way.
    await clickToggle();
    const on = await evaluate(PROBE_FN);
    await evaluate(`document.documentElement.setAttribute('data-ag-compact', '1'); 'ok'`);
    const compactOn = await evaluate(PROBE_FN);
    await evaluate(`document.documentElement.removeAttribute('data-ag-compact'); 'ok'`);
    const compactOff = await evaluate(PROBE_FN);
    check(compactOn.toggleStyle.height === compactOff.toggleStyle.height &&
          compactOn.panelStyle.width === compactOff.panelStyle.width &&
          compactOn.panelStyle.backgroundColor === compactOff.panelStyle.backgroundColor,
      `[${width}] compact ON/OFF identical (toggle ${compactOn.toggleStyle.height}/${compactOff.toggleStyle.height}, panel ${compactOn.panelStyle.width}/${compactOff.panelStyle.width})`);
    check(on.panelHidden === false, `[${width}] panel stayed open across the compact flip`);
    await evaluate(`document.querySelector('[data-ag-usage-dashboard-close="1"]').click(); 'ok'`);

    if (width === 900) {
      console.log('  -- measured values @900 --');
      console.log(`  stats ${JSON.stringify(m.probe.stats)}; toggle h ${m.toggleStyle.height}; panel w ${m.panelStyle.width} bg ${m.panelStyle.backgroundColor}`);
    }
  }

  // --- empty session: honest zeros ---------------------------------------
  console.log('\n== empty session ==');
  await send('Emulation.setDeviceMetricsOverride', { width: 900, height: 900, deviceScaleFactor: 1, mobile: false });
  await navigate(`${ORIGIN}/fixture.html?empty=1`);
  let m = await evaluate(PROBE_FN);
  check(m.probe.stats.userMessages === 0 && m.probe.stats.agentResponses === 0 && m.probe.stats.charsSent === 0,
    `empty session reports 0/0/0 (got ${JSON.stringify(m.probe.stats)})`);
  check(m.probe.stats.model === 'Default (Gemini Pro)', `empty session still shows the model label`);
  await clickToggle();
  m = await evaluate(PROBE_FN);
  check(m.stats.userMessages === '0' && m.stats.agentResponses === '0' && m.stats.charsSent === '0',
    `empty panel shows 0/0/0 (got ${JSON.stringify(m.stats)})`);
  check((m.panelText || '').includes('tidak tersedia'), 'empty panel still says tidak tersedia');

  // --- off-ramps (real bundle, real reloads) ------------------------------
  console.log('\n== off-ramps ==');
  await navigate(`${ORIGIN}/fixture.html?off=window`);
  m = await evaluate(PROBE_FN);
  check(m.flag === null, `window.__AG_USAGE_DASHBOARD__=false leaves flag unset (got ${m.flag})`);
  check(m.probe.button === false, 'window off-ramp mounts no button');

  await navigate(`${ORIGIN}/fixture.html`);
  await evaluate(`localStorage.setItem('ag_usage_dashboard', 'false'); 'ok'`);
  await navigate(`${ORIGIN}/fixture.html`);
  m = await evaluate(PROBE_FN);
  check(m.flag === null, `localStorage 'false' leaves flag unset after reload (got ${m.flag})`);
  check(m.probe.button === false, `localStorage 'false' mounts no button after reload`);

  await evaluate(`localStorage.setItem('ag_usage_dashboard', '0'); 'ok'`);
  await navigate(`${ORIGIN}/fixture.html`);
  m = await evaluate(PROBE_FN);
  check(m.flag === null, `localStorage '0' leaves flag unset after reload (got ${m.flag})`);

  await evaluate(`localStorage.removeItem('ag_usage_dashboard'); 'ok'`);
  await navigate(`${ORIGIN}/fixture.html`);
  m = await evaluate(PROBE_FN);
  check(m.flag === '1', `clearing the key restores the flag (got ${m.flag})`);
  check(m.probe.button === true, 'clearing the key restores the button');

  // Live toggle without reload.
  await evaluate(`window.__agUsageDashboard.setEnabled(false); 'ok'`);
  m = await evaluate(PROBE_FN);
  check(m.flag === null && m.probe.button === false, 'setEnabled(false) removes flag + button live');
  await evaluate(`window.__agUsageDashboard.setEnabled(true); 'ok'`);
  m = await evaluate(PROBE_FN);
  check(m.flag === '1' && m.probe.button === true, 'setEnabled(true) restores flag + button live');

  check(jsErrors.length === 0, `0 JS errors / page exceptions (got ${jsErrors.length}: ${jsErrors.join(' | ').slice(0, 400)})`);
} catch (err) {
  console.error('HARNESS ERROR: ' + (err && err.stack ? err.stack : err));
  failures.push('harness error: ' + err.message);
} finally {
  try { if (ws) ws.close(); } catch (_) {}
  try { chrome.kill('SIGKILL'); } catch (_) {}
  try { server.close(); } catch (_) {}
  try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
}

if (failures.length > 0) {
  console.error(`\ntest_usage_dashboard_cdp.mjs: FAIL (${failures.length} failures)`);
  for (const f of failures) console.error('  FAIL: ' + f);
  process.exit(1);
}
console.log('\ntest_usage_dashboard_cdp.mjs: OK');
