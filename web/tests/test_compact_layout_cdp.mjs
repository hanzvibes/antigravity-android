// test_compact_layout_cdp.mjs - REAL-browser verification for PR #32.
//
// Serves the fixture (/tmp/compact-layout-fixture.html) plus the repo's
// real web/jetbox.css, web/compiled_tailwind.css and generated
// web_optimizations.js over HTTP, drives headless Chrome over CDP with
// Node 24's built-in global WebSocket (same pattern as ~/workspace/cdp.mjs),
// and measures getComputedStyle before/after the compact flag at tablet 900,
// mobile 390 and desktop 1280 widths.
//
// Asserts (all values in px, 16px root):
//   CHANGED by compact mode:
//     agent markdown root line-height   22.75 -> 19.6  (text-base 14px, 1.625 -> 1.4)
//     agent p+p margin-top               8 -> 4
//     agent h1 margin-top               24 -> 16 (font-size 20 unchanged)
//     agent h3 margin-top               12 -> 8  (font-size 16 unchanged)
//     agent hr margins                  24 -> 16
//     user text (text-base) line-height 20 -> 19.6 (font-size 14 unchanged)
//     user text (plain, inherited)      20 -> 19.6 (body is 14px/20px in the
//       core: compiled_tailwind sets body font-size text-base, line-height
//       1.25/0.875 — so plain user text inherits 20px, not 24px)
//     first/last turn padding-top       24 -> 12
//     pending mt-3.5                    14 -> 8
//     pending mt-[22px]                 22 -> 12
//     subagent content padding           4 -> 2
//     composer card padding              4 -> 2
//   UNCHANGED by compact mode:
//     code pre line-height 22.4 (1.6), token keyword colour, .code-block
//     line-height 16.5 (leading-snug 1.375), user bubble padding 6,
//     middle-turn padding-top 2, subagent row height 32, min-h-7 tool
//     row height 28, composer input padding, welcome line-height 22.75
//     + welcome space-y (Tailwind v4 puts it on the FIRST child's
//     margin-bottom: 12px; second child's margin-top stays 0),
//     model-picker item padding/line-height.
//   Toggle (real generated bundle):
//     default load sets data-ag-compact="1"; ?off=window leaves it unset;
//     localStorage 'false' | '0' leaves it unset after reload; clearing
//     the key restores it.
//   0 JS errors / page exceptions throughout.
//
// FAILS LOUDLY if Chrome is unavailable (exit 2) — never silently passes.
//
// Run: node web/tests/test_compact_layout_cdp.mjs
// (also driven by web/tests/test_compact_layout.py)

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const WEB = path.join(ROOT, 'web');
// Fixture lives in /tmp (kept out of the repo); a backup copy is kept at
// ~/workspace/antigravity-android-work/compact-layout-fixture.html
// because /tmp is wiped on VM restarts (the original was lost that way
// on 2026-12-03 and reconstructed from the PR #32 session record).
const FIXTURE_CANDIDATES = [
  '/tmp/compact-layout-fixture.html',
  path.join(os.homedir(), 'workspace', 'antigravity-android-work', 'compact-layout-fixture.html'),
];
const FIXTURE = FIXTURE_CANDIDATES.find((p) => fs.existsSync(p));
if (!FIXTURE) {
  console.error('FATAL: fixture missing: ' + FIXTURE_CANDIDATES.join(', '));
  process.exit(2);
}

const CHROME_CANDIDATES = [
  path.join(os.homedir(), '.cache/ms-playwright/chromium-1255/chrome-linux/chrome'),
  '/opt/meta-chromium/chrome',
];
const CHROME = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!CHROME) {
  console.error('FATAL: no Chrome found at: ' + CHROME_CANDIDATES.join(', '));
  process.exit(2);
}

const failures = [];
function check(cond, msg) {
  if (!cond) failures.push(msg);
  else console.log('  ok: ' + msg);
}
function px(v) { return parseFloat(String(v).replace('px', '')); }
function approx(a, b, tol = 0.05) { return Math.abs(a - b) <= tol; }

// --- tiny static server: fixture + repo web/ dir -----------------------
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

// --- launch Chrome ------------------------------------------------------
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-compact-cdp.'));
const CDP_PORT = 19333;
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

const MEASURE_FN = `(() => {
  const cs = (el) => {
    const s = getComputedStyle(el);
    return { fontSize: s.fontSize, lineHeight: s.lineHeight,
      marginTop: s.marginTop, marginBottom: s.marginBottom,
      paddingTop: s.paddingTop, paddingBottom: s.paddingBottom,
      paddingLeft: s.paddingLeft, paddingRight: s.paddingRight,
      color: s.color, height: el.offsetHeight };
  };
  const g = (id) => document.getElementById(id);
  return {
    flag: document.documentElement.getAttribute('data-ag-compact'),
    mdRoot: cs(g('m-md-root')),
    mdP2: cs(g('m-md-p2')),
    mdH1: cs(g('m-md-h1')),
    mdH3: cs(g('m-md-h3')),
    mdHr: cs(g('m-md-hr')),
    mdInlineCode: cs(g('m-md-inline-code')),
    mdPre: cs(g('m-md-pre')),
    mdCode: cs(g('m-md-code')),
    mdToken: cs(g('m-md-token')),
    codeBlock: cs(g('m-code-block')),
    userTextPlain: cs(g('m-user-text-plain')),
    userTextBase: cs(g('m-user-text-base')),
    userBubble: cs(g('m-user-bubble')),
    userStep1: cs(g('m-user-step-1')),
    userStep2: cs(g('m-user-step-2')),
    pending1: cs(g('m-pending-1')),
    pending2: cs(g('m-pending-2')),
    subagentContent: cs(g('m-subagent-content')),
    subagentRow1: cs(g('m-subagent-row-1')),
    toolRow: cs(g('m-tool-row')),
    composerCard: cs(g('m-composer-card')),
    composerInput: cs(g('m-composer-input')),
    welcome: cs(g('m-welcome')),
    welcomeP1: cs(g('m-welcome-p1')),
    welcomeP2: cs(g('m-welcome-p2')),
    pickerItem: cs(g('m-picker-item')),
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
    const m0 = await evaluate(MEASURE_FN);
    check(m0.flag === '1', `[${width}] default load: generated bundle sets data-ag-compact="1" (got ${m0.flag})`);

    // OFF: remove the attribute, measure the core's own values.
    await evaluate(`document.documentElement.removeAttribute('data-ag-compact'); 'ok'`);
    const off = await evaluate(MEASURE_FN);
    // ON: set it back, measure the compact values.
    await evaluate(`document.documentElement.setAttribute('data-ag-compact', '1'); 'ok'`);
    const on = await evaluate(MEASURE_FN);

    const eq = (label, a, b) => check(a === b, `[${width}] ${label} unchanged OFF=${a} ON=${b}`);
    const ch = (label, gotOff, wantOff, gotOn, wantOn) => {
      check(approx(px(gotOff), wantOff), `[${width}] ${label} OFF=${gotOff} (want ${wantOff})`);
      check(approx(px(gotOn), wantOn), `[${width}] ${label} ON=${gotOn} (want ${wantOn})`);
    };

    // --- CHANGED ---
    ch('md root line-height', off.mdRoot.lineHeight, 22.75, on.mdRoot.lineHeight, 19.6);
    eq('md root font-size', off.mdRoot.fontSize, on.mdRoot.fontSize);
    check(off.mdRoot.fontSize === '14px', `[${width}] md root font-size is 14px (got ${off.mdRoot.fontSize})`);
    ch('md p+p margin-top', off.mdP2.marginTop, 8, on.mdP2.marginTop, 4);
    ch('md h1 margin-top', off.mdH1.marginTop, 24, on.mdH1.marginTop, 16);
    eq('md h1 font-size', off.mdH1.fontSize, on.mdH1.fontSize);
    check(off.mdH1.fontSize === '20px', `[${width}] md h1 font-size is 20px (got ${off.mdH1.fontSize})`);
    ch('md h3 margin-top', off.mdH3.marginTop, 12, on.mdH3.marginTop, 8);
    eq('md h3 font-size', off.mdH3.fontSize, on.mdH3.fontSize);
    ch('md hr margin-top', off.mdHr.marginTop, 24, on.mdHr.marginTop, 16);
    ch('md hr margin-bottom', off.mdHr.marginBottom, 24, on.mdHr.marginBottom, 16);
    ch('user text-base line-height', off.userTextBase.lineHeight, 20, on.userTextBase.lineHeight, 19.6);
    eq('user text-base font-size', off.userTextBase.fontSize, on.userTextBase.fontSize);
    ch('user plain line-height', off.userTextPlain.lineHeight, 20, on.userTextPlain.lineHeight, 19.6);
    eq('user plain font-size', off.userTextPlain.fontSize, on.userTextPlain.fontSize);
    check(off.userTextPlain.fontSize === '14px', `[${width}] user plain font-size is 14px (got ${off.userTextPlain.fontSize})`);
    ch('first/last turn padding-top', off.userStep1.paddingTop, 24, on.userStep1.paddingTop, 12);
    ch('pending mt-3.5', off.pending1.marginTop, 14, on.pending1.marginTop, 8);
    ch('pending mt-[22px]', off.pending2.marginTop, 22, on.pending2.marginTop, 12);
    ch('subagent content padding-top', off.subagentContent.paddingTop, 4, on.subagentContent.paddingTop, 2);
    ch('subagent content padding-bottom', off.subagentContent.paddingBottom, 4, on.subagentContent.paddingBottom, 2);
    ch('composer card padding-top', off.composerCard.paddingTop, 4, on.composerCard.paddingTop, 2);
    ch('composer card padding-left', off.composerCard.paddingLeft, 4, on.composerCard.paddingLeft, 2);

    // --- UNCHANGED ---
    ch('code pre line-height (1.6)', off.mdPre.lineHeight, 22.4, on.mdPre.lineHeight, 22.4);
    ch('code element line-height (1.6)', off.mdCode.lineHeight, 22.4, on.mdCode.lineHeight, 22.4);
    eq('token keyword colour', off.mdToken.color, on.mdToken.color);
    ch('code-block line-height (snug)', off.codeBlock.lineHeight, 16.5, on.codeBlock.lineHeight, 16.5);
    eq('inline code follows message line-height', on.mdInlineCode.lineHeight, on.mdP2.lineHeight);
    ch('user bubble padding', off.userBubble.paddingTop, 6, on.userBubble.paddingTop, 6);
    ch('middle-turn padding-top stays 2', off.userStep2.paddingTop, 2, on.userStep2.paddingTop, 2);
    check(off.subagentRow1.height === 32 && on.subagentRow1.height === 32,
      `[${width}] subagent row height stays 32 (OFF=${off.subagentRow1.height} ON=${on.subagentRow1.height})`);
    check(off.toolRow.height === 28 && on.toolRow.height === 28,
      `[${width}] min-h-7 tool row height stays 28 (OFF=${off.toolRow.height} ON=${on.toolRow.height})`);
    eq('composer input padding-top', off.composerInput.paddingTop, on.composerInput.paddingTop);
    eq('composer input padding-left', off.composerInput.paddingLeft, on.composerInput.paddingLeft);
    ch('welcome line-height', off.welcome.lineHeight, 22.75, on.welcome.lineHeight, 22.75);
    ch('welcome p1 margin-bottom (space-y-3)', off.welcomeP1.marginBottom, 12, on.welcomeP1.marginBottom, 12);
    ch('welcome p2 margin-top stays 0', off.welcomeP2.marginTop, 0, on.welcomeP2.marginTop, 0);
    eq('picker item padding-top', off.pickerItem.paddingTop, on.pickerItem.paddingTop);
    eq('picker item line-height', off.pickerItem.lineHeight, on.pickerItem.lineHeight);

    if (width === 900) {
      console.log(`  -- measured values @900 (OFF -> ON) --`);
      console.log(`  mdRoot lh ${off.mdRoot.lineHeight} -> ${on.mdRoot.lineHeight}; p+p mt ${off.mdP2.marginTop} -> ${on.mdP2.marginTop}; h1 mt ${off.mdH1.marginTop} -> ${on.mdH1.marginTop}; h3 mt ${off.mdH3.marginTop} -> ${on.mdH3.marginTop}; hr mt ${off.mdHr.marginTop} -> ${on.mdHr.marginTop}`);
      console.log(`  userBase lh ${off.userTextBase.lineHeight} -> ${on.userTextBase.lineHeight}; turn pt ${off.userStep1.paddingTop} -> ${on.userStep1.paddingTop}; pending ${off.pending1.marginTop}/${off.pending2.marginTop} -> ${on.pending1.marginTop}/${on.pending2.marginTop}`);
      console.log(`  pre lh ${off.mdPre.lineHeight} -> ${on.mdPre.lineHeight}; token ${off.mdToken.color} -> ${on.mdToken.color}; codeBlock lh ${off.codeBlock.lineHeight} -> ${on.codeBlock.lineHeight}`);
      console.log(`  subagent row h ${off.subagentRow1.height} -> ${on.subagentRow1.height}; tool row h ${off.toolRow.height} -> ${on.toolRow.height}; welcome lh ${off.welcome.lineHeight} -> ${on.welcome.lineHeight}`);
    }
  }

  // --- off-ramps (real bundle, real reloads) ---
  console.log('\n== off-ramps ==');
  await navigate(`${ORIGIN}/fixture.html?off=window`);
  let flag = await evaluate(`document.documentElement.getAttribute('data-ag-compact')`);
  check(flag === null, `window.__AG_COMPACT_LAYOUT__=false leaves flag unset (got ${flag})`);

  await navigate(`${ORIGIN}/fixture.html`);
  await evaluate(`localStorage.setItem('ag_compact_layout', 'false'); 'ok'`);
  await navigate(`${ORIGIN}/fixture.html`);
  flag = await evaluate(`document.documentElement.getAttribute('data-ag-compact')`);
  check(flag === null, `localStorage 'false' leaves flag unset after reload (got ${flag})`);

  await evaluate(`localStorage.setItem('ag_compact_layout', '0'); 'ok'`);
  await navigate(`${ORIGIN}/fixture.html`);
  flag = await evaluate(`document.documentElement.getAttribute('data-ag-compact')`);
  check(flag === null, `localStorage '0' leaves flag unset after reload (got ${flag})`);

  await evaluate(`localStorage.removeItem('ag_compact_layout'); 'ok'`);
  await navigate(`${ORIGIN}/fixture.html`);
  flag = await evaluate(`document.documentElement.getAttribute('data-ag-compact')`);
  check(flag === '1', `clearing the key restores the flag (got ${flag})`);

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
  console.error(`\ntest_compact_layout_cdp.mjs: FAIL (${failures.length} failures)`);
  for (const f of failures) console.error('  FAIL: ' + f);
  process.exit(1);
}
console.log('\ntest_compact_layout_cdp.mjs: OK');
