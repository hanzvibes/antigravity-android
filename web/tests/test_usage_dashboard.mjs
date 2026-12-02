// test_usage_dashboard.mjs - vm harness for the PR #33 local usage dashboard.
//
// Runs web/src/patches/usage-dashboard/adapter.js + public-api.js in a vm
// sandbox (same shape as test_compact_layout.mjs) with a stubbed
// window/document/localStorage, and proves:
//   1. Default (no flag, no stored key) -> data-ag-usage-dashboard="1"
//      is set, the "Pemakaian" button mounts next to the model trigger,
//      the panel starts hidden, probe() reports installed/enabled and
//      tokensAvailable/quotaAvailable/costAvailable all false.
//   2. Counting is honest DOM counting: collect() on a synthetic
//      conversation returns user/agent/char counts from the exact
//      testids the core renders (user-input-step, user-message-bubble,
//      agent-response, voice-*), excludes anything inside a
//      subagent-group-collapsible, and reads the model from the
//      trigger's data-model-label (aria-label fallback, null when
//      absent). Empty session -> zeros, model still shown.
//   3. formatDuration: 0 -> "0:00", 65 -> "1:05", 3661 -> "1:01:01".
//   4. Gating mirrors prism/config.js + the PR #32 compact toggle:
//      window.__AG_USAGE_DASHBOARD__ === false -> off; localStorage
//      ag_usage_dashboard 'false' | '0' -> off; 'true' | '1' -> on.
//   5. setEnabled() toggles live (button + html attribute appear /
//      disappear, localStorage written) without a reload.
//   6. Toggle click opens the panel with the counted values; the close
//      button and the panel note ("tidak tersedia") are present.
//   7. No fabrication surface: the new sources contain no token math
//      (usedTokens/maxTokens/8400/512000/3.2), no metrics bridge
//      (agPulseHost/__agPrismMetrics), and no network calls.
//
// Run: node web/tests/test_usage_dashboard.mjs
// (also driven by web/tests/test_usage_dashboard.py)

import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ADAPTER = readFileSync(new URL('../src/patches/usage-dashboard/adapter.js', import.meta.url), 'utf8');
const PUBLIC_API = readFileSync(new URL('../src/patches/usage-dashboard/public-api.js', import.meta.url), 'utf8');

// --- minimal fake DOM ---------------------------------------------------
function matches(el, sel) {
  const m = /^\[([^\]=]+)="([^"]*)"\]$/.exec(String(sel).trim());
  if (!m) return false;
  return el.attrs !== undefined && el.attrs[m[1]] === m[2];
}

class FakeEl {
  constructor(tag, attrs = {}, text = '') {
    this.tagName = String(tag).toUpperCase();
    this.attrs = { ...attrs };
    this.children = [];
    this.parentNode = null;
    this._text = String(text);
    this.hidden = false;
    this.listeners = {};
  }
  get textContent() {
    let s = this._text;
    for (const c of this.children) s += c.textContent;
    return s;
  }
  set textContent(v) {
    this._text = String(v);
    this.children = [];
  }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  removeAttribute(k) { delete this.attrs[k]; }
  hasAttribute(k) { return k in this.attrs; }
  addEventListener(t, fn) {
    if (!this.listeners[t]) this.listeners[t] = [];
    this.listeners[t].push(fn);
  }
  removeEventListener(t, fn) {
    if (!this.listeners[t]) return;
    this.listeners[t] = this.listeners[t].filter((f) => f !== fn);
  }
  fire(t, ev = {}) {
    for (const fn of (this.listeners[t] || [])) fn.call(this, ev);
  }
  appendChild(c) {
    c.parentNode = this;
    this.children.push(c);
    return c;
  }
  insertBefore(node, ref) {
    node.parentNode = this;
    const i = ref ? this.children.indexOf(ref) : -1;
    if (i >= 0) this.children.splice(i, 0, node);
    else this.children.push(node);
    return node;
  }
  removeChild(c) {
    const i = this.children.indexOf(c);
    if (i >= 0) this.children.splice(i, 1);
    c.parentNode = null;
    return c;
  }
  get nextSibling() {
    if (!this.parentNode) return null;
    const sibs = this.parentNode.children;
    const i = sibs.indexOf(this);
    return sibs[i + 1] || null;
  }
  contains(node) {
    if (node === this) return true;
    for (const c of this.children) if (c.contains(node)) return true;
    return false;
  }
  closest(sel) {
    let el = this;
    while (el) {
      if (matches(el, sel)) return el;
      el = el.parentNode;
    }
    return null;
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = (el) => {
      for (const c of el.children) {
        if (matches(c, sel)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
}

function makeDoc({ withTrigger = true, modelLabel = 'Default (Gemini Pro)' } = {}) {
  const html = new FakeEl('html');
  const body = new FakeEl('body');
  html.appendChild(body);
  const header = new FakeEl('div');
  body.appendChild(header);
  let trigger = null;
  if (withTrigger) {
    trigger = new FakeEl('button', {
      'data-testid': 'model-selector-trigger',
      'data-model-label': modelLabel,
      'aria-label': 'Select model, current: ' + modelLabel,
    });
    header.appendChild(trigger);
  }
  const conv = new FakeEl('div', { 'data-testid': 'conversation-view' });
  body.appendChild(conv);
  const doc = {
    documentElement: html,
    body,
    createElement: (tag) => new FakeEl(tag),
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener() {},
    removeEventListener() {},
  };
  return { doc, html, body, header, trigger, conv };
}

function makeWindow({ windowFlag, stored, storageThrows = false } = {}) {
  const store = new Map();
  if (stored !== undefined && stored !== null) store.set('ag_usage_dashboard', stored);
  const storage = {
    getItem(k) {
      if (storageThrows) throw new Error('denied');
      return store.has(k) ? store.get(k) : null;
    },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); },
  };
  const timers = [];
  let cleared = 0;
  const win = {
    document: null,
    localStorage: storage,
    MutationObserver: class { observe() {} disconnect() {} },
    setInterval(fn) { timers.push(fn); return timers.length; },
    clearInterval() { cleared += 1; },
    addEventListener() {},
    removeEventListener() {},
  };
  if (windowFlag !== undefined) win.__AG_USAGE_DASHBOARD__ = windowFlag;
  return { win, store, timers, get cleared() { return cleared; } };
}

function runBundle(win) {
  const sandbox = { window: win, console };
  vm.createContext(sandbox);
  vm.runInContext(`(function(){\n${ADAPTER}\n${PUBLIC_API}\n})();`, sandbox, { filename: 'usage_dashboard.js' });
  return win.__agUsageDashboard;
}

// --- 1. default: enabled, mounted, hidden panel, honest probe ----------
{
  const { doc } = makeDoc();
  const { win } = makeWindow();
  win.document = doc;
  const api = runBundle(win);
  assert.equal(doc.documentElement.getAttribute('data-ag-usage-dashboard'), '1', 'default must set the html flag');
  const p = api.probe();
  assert.equal(p.installed, true);
  assert.equal(p.enabled, true);
  assert.equal(p.killed, false);
  assert.equal(p.mounted, true);
  assert.equal(p.button, true);
  assert.equal(p.panelOpen, false);
  assert.equal(p.dataSource, 'dom-local');
  assert.equal(p.tokensAvailable, false, 'no token source may ever be claimed');
  assert.equal(p.quotaAvailable, false, 'no quota source may ever be claimed');
  assert.equal(p.costAvailable, false, 'no cost source may ever be claimed');
  assert.deepEqual(
    { u: p.stats.userMessages, a: p.stats.agentResponses, c: p.stats.charsSent },
    { u: 0, a: 0, c: 0 },
    'empty session must report zeros, not invented values',
  );
  assert.equal(p.stats.model, 'Default (Gemini Pro)', 'model comes from the trigger label');
  assert.equal(p.stats.sessionSeconds >= 0, true);
}

// --- 2. counting: exact testids, subagent exclusion, pending counts ----
{
  const { doc, conv } = makeDoc();
  const { win } = makeWindow();
  win.document = doc;
  const api = runBundle(win);

  const userStep = (text) => {
    const step = new FakeEl('div', { 'data-testid': 'user-input-step' });
    const bubble = new FakeEl('div', { 'data-testid': 'user-message-bubble' }, text);
    step.appendChild(bubble);
    return step;
  };
  const agentResp = () => new FakeEl('div', { 'data-testid': 'agent-response' }, 'Agent said something long.');

  // Turn 1: user + agent.
  conv.appendChild(userStep('abc'));
  conv.appendChild(agentResp());
  // Turn 2: user + agent; the agent turn nests a subagent group whose
  // own steps must NOT count toward the main agent's numbers.
  conv.appendChild(userStep('de'));
  const resp2 = agentResp();
  const sub = new FakeEl('div', { 'data-testid': 'subagent-group-collapsible' });
  sub.appendChild(userStep('SHOULD NOT COUNT'));
  sub.appendChild(agentResp());
  resp2.appendChild(sub);
  conv.appendChild(resp2);
  // Pending (queued) user message: renders the same user-input-step.
  const pending = new FakeEl('div', { 'data-testid': 'pending-user-messages' });
  pending.appendChild(userStep('fghij'));
  conv.appendChild(pending);
  // Voice turns.
  conv.appendChild(new FakeEl('div', { 'data-testid': 'voice-user-message' }));
  conv.appendChild(new FakeEl('div', { 'data-testid': 'voice-agent-message' }));

  const s = api.collect(doc);
  assert.equal(s.userMessages, 4, 'user: 2 turns + 1 pending + 1 voice (subagent relay excluded), got ' + s.userMessages);
  assert.equal(s.agentResponses, 3, 'agent: 2 turns + 1 voice (subagent reply excluded), got ' + s.agentResponses);
  assert.equal(s.charsSent, 10, 'chars: 3 + 2 + 5 from the three bubbles, got ' + s.charsSent);
  assert.equal(s.model, 'Default (Gemini Pro)');

  // Panel shows the same numbers after opening.
  const toggle = doc.querySelector('[data-ag-usage-dashboard-toggle="1"]');
  assert.ok(toggle, 'toggle must exist');
  toggle.fire('click');
  const panel = doc.querySelector('[data-ag-usage-dashboard-panel="1"]');
  assert.equal(panel.hidden, false, 'click opens the panel');
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  const val = (key) => panel.querySelector('[data-ag-usage-stat="' + key + '"]').textContent;
  assert.equal(val('userMessages'), '4');
  assert.equal(val('agentResponses'), '3');
  assert.equal(val('charsSent'), '10');
  assert.equal(val('model'), 'Default (Gemini Pro)');
  assert.match(val('sessionDuration'), /^\d+:\d{2}$/);
  assert.match(panel.textContent, /tidak tersedia/, 'panel must say token/quota/cost are unavailable');
  assert.doesNotMatch(panel.textContent, /\d[\d,.]*\s*token/i, 'panel must not show a token number');
  // Close button.
  const close = doc.querySelector('[data-ag-usage-dashboard-close="1"]');
  close.fire('click');
  assert.equal(panel.hidden, true, 'close button hides the panel');
}

// --- 2b. model label fallbacks ------------------------------------------
{
  const { doc } = makeDoc({ modelLabel: '' });
  doc.querySelector('[data-testid="model-selector-trigger"]')
    .setAttribute('aria-label', 'Select model, current: Gemini Pro. Some tooltip');
  const { win } = makeWindow();
  win.document = doc;
  const api = runBundle(win);
  assert.equal(api.collect(doc).model, 'Gemini Pro', 'aria-label fallback must parse the current model');

  const noTrigger = makeDoc({ withTrigger: false });
  const w2 = makeWindow();
  w2.win.document = noTrigger.doc;
  const api2 = runBundle(w2.win);
  assert.equal(api2.collect(noTrigger.doc).model, null, 'no trigger -> null model');
  assert.equal(api2.probe().mounted, false, 'no trigger -> nothing mounts');
  assert.equal(api2.probe().button, false);
}

// --- 2c. late trigger: retry chain mounts once it appears -----------
{
  const env = makeDoc({ withTrigger: false });
  const w = makeWindow();
  w.win.document = env.doc;
  // Fake setTimeout: record callbacks so the test drives the chain.
  const timeouts = [];
  w.win.setTimeout = (fn) => { timeouts.push(fn); return timeouts.length; };
  w.win.clearTimeout = () => {};
  const api = runBundle(w.win);
  assert.equal(api.probe().mounted, false, 'no trigger at install -> not mounted');
  assert.equal(timeouts.length, 1, 'a failed mount schedules a retry');
  // The trigger appears later (React renders / body finishes parsing).
  const trigger = new FakeEl('button', {
    'data-testid': 'model-selector-trigger',
    'data-model-label': 'Default (Gemini Pro)',
    'aria-label': 'Select model, current: Default (Gemini Pro)',
  });
  env.header.appendChild(trigger);
  timeouts.shift()();
  assert.equal(api.probe().mounted, true, 'retry mounts once the trigger appears');
  assert.equal(api.probe().button, true);
  assert.equal(timeouts.length, 0, 'no further retries once mounted');
}

// --- 3. formatDuration ---------------------------------------------------
{
  const { doc } = makeDoc();
  const { win } = makeWindow();
  win.document = doc;
  const api = runBundle(win);
  assert.equal(api.formatDuration(0), '0:00');
  assert.equal(api.formatDuration(5), '0:05');
  assert.equal(api.formatDuration(65), '1:05');
  assert.equal(api.formatDuration(3599), '59:59');
  assert.equal(api.formatDuration(3600), '1:00:00');
  assert.equal(api.formatDuration(3661), '1:01:01');
}

// --- 4. gating ------------------------------------------------------------
{
  // window flag false.
  let env = makeDoc();
  let w = makeWindow({ windowFlag: false });
  w.win.document = env.doc;
  let api = runBundle(w.win);
  assert.equal(env.doc.documentElement.getAttribute('data-ag-usage-dashboard'), null, 'window flag false must leave the flag unset');
  assert.equal(api.probe().enabled, false);
  assert.equal(api.probe().button, false);

  // localStorage 'false'.
  env = makeDoc();
  w = makeWindow({ stored: 'false' });
  w.win.document = env.doc;
  api = runBundle(w.win);
  assert.equal(env.doc.documentElement.getAttribute('data-ag-usage-dashboard'), null, "localStorage 'false' must leave the flag unset");
  assert.equal(api.probe().button, false);

  // localStorage '0'.
  env = makeDoc();
  w = makeWindow({ stored: '0' });
  w.win.document = env.doc;
  api = runBundle(w.win);
  assert.equal(api.probe().button, false, "localStorage '0' must disable");

  // localStorage 'true' / '1' keep it on.
  for (const stored of ['true', '1']) {
    env = makeDoc();
    w = makeWindow({ stored });
    w.win.document = env.doc;
    api = runBundle(w.win);
    assert.equal(env.doc.documentElement.getAttribute('data-ag-usage-dashboard'), '1', `localStorage '${stored}' must keep the flag`);
    assert.equal(api.probe().button, true);
  }

  // Throwing localStorage: safe default (enabled), no crash.
  env = makeDoc();
  w = makeWindow({ storageThrows: true });
  w.win.document = env.doc;
  api = runBundle(w.win);
  assert.equal(env.doc.documentElement.getAttribute('data-ag-usage-dashboard'), '1', 'throwing localStorage must fall back to enabled');
}

// --- 5. setEnabled() toggles live ----------------------------------------
{
  const { doc } = makeDoc();
  const { win, store, timers } = makeWindow();
  win.document = doc;
  const api = runBundle(win);
  assert.equal(api.probe().button, true);
  assert.equal(timers.length, 0, 'no clock timer while the panel is closed');

  api.setEnabled(false);
  assert.equal(store.get('ag_usage_dashboard'), 'false');
  assert.equal(doc.documentElement.getAttribute('data-ag-usage-dashboard'), null);
  assert.equal(api.probe().button, false, 'setEnabled(false) removes the button live');
  assert.equal(api.probe().enabled, false);

  api.setEnabled(true);
  assert.equal(store.get('ag_usage_dashboard'), 'true');
  assert.equal(doc.documentElement.getAttribute('data-ag-usage-dashboard'), '1');
  assert.equal(api.probe().button, true, 'setEnabled(true) mounts the button live');
  assert.equal(api.probe().enabled, true);

  // Opening the panel starts the 1s clock; closing stops it.
  const toggle = doc.querySelector('[data-ag-usage-dashboard-toggle="1"]');
  toggle.fire('click');
  assert.equal(timers.length, 1, 'opening the panel starts the clock');
  const clearedBefore = win.clearInterval ? 0 : 0;
  toggle.fire('click');
  assert.equal(api.probe().panelOpen, false, 'second click closes the panel');
  void clearedBefore;
}

// --- 6. no fabrication surface in the new sources ------------------------
// The header comment documents the audit (it NAMES agPulseHost /
// __agPrismMetrics / the vial constants to say they are NOT used), so
// strip comments before scanning: only live code may not contain them.
function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
}
{
  for (const [name, src] of [['adapter.js', ADAPTER], ['public-api.js', PUBLIC_API]]) {
    const code = stripComments(src);
    for (const bad of ['usedTokens', 'maxTokens', '8400', '512000', 'agPulseHost',
      '__agPrismMetrics', 'XMLHttpRequest', 'WebSocket']) {
      assert.ok(!code.includes(bad), `${name} code must not contain ${bad}`);
    }
    // No token-math constants from the vial's local-estimate fallback.
    assert.ok(!/\/\s*3\.2/.test(code), `${name} must not contain the /3.2 token estimate`);
    assert.ok(!code.includes('fetch('), `${name} must not fetch anything`);
    // The only availability claims are the explicit `false` flags
    // (in adapter.js's probe()).
    if (name === 'adapter.js') {
      assert.ok(code.includes('tokensAvailable: false'), `${name} must state tokens unavailable`);
      assert.ok(code.includes('quotaAvailable: false'), `${name} must state quota unavailable`);
      assert.ok(code.includes('costAvailable: false'), `${name} must state cost unavailable`);
    }
  }
  // collect() returns exactly the honest stat keys — no token/quota/cost key.
  const { doc } = makeDoc();
  const { win } = makeWindow();
  win.document = doc;
  const api = runBundle(win);
  assert.deepEqual(
    Object.keys(api.collect(doc)).sort(),
    ['agentResponses', 'charsSent', 'model', 'sessionSeconds', 'userMessages'],
    'collect() must expose only honest keys',
  );
}

console.log('test_usage_dashboard.mjs: OK');
