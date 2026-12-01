// test_prism_vial.mjs — node harness for the Prism context vial slice (C).
//
// web/src/patches/prism-vial/*: vendored Channel 13 (vial-core,
// capsule-skin, pulse-vial-bridge, inline-fallback) + fork adapter
// (gating default OFF, bar-first mount order, probe().dataSource) +
// public API. Slice A (prism.js) provides the data-ag-cs-* attrs +
// __agPrism.getState().cfg the vial reads.
//
// Data source on Android is the vendored inline-fallback's
// LOCAL-ESTIMATE mode only (see adapter.js): model from the trigger
// aria-label, usedTokens from the last 4 message bubbles (chars/3.2 +
// 8,400, clamp 4,200-512,000, maxTokens 512,000), tps/ttft null,
// connection 'local-estimate'. There is no native metrics bridge;
// a host-provided agPulseHost.getMetrics / __agPrismMetricsCall wins
// automatically when present (external snapshots beat local-estimate).
//
// Run: node web/tests/test_prism_vial.mjs
// (also driven by web/tests/test_prism_vial.py)
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const WEB = new URL('..', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, WEB), 'utf8');

const PRISM_FRAGS = [
  'src/patches/prism/config.js',
  'src/patches/prism/palette.js',
  'src/patches/prism/theme-css.js',
  'src/patches/prism/host-vars.js',
  'src/patches/prism/crystal-core.js',
  'src/patches/prism/attrs.js',
  'src/patches/prism/loader.js',
  'src/patches/prism/public-api.js',
];
const VIAL_FRAGS = [
  'src/patches/prism-vial/vial-core.js',
  'src/patches/prism-vial/capsule-skin.js',
  'src/patches/prism-vial/pulse-vial-bridge.js',
  'src/patches/prism-vial/inline-fallback.js',
  'src/patches/prism-vial/adapter.js',
  'src/patches/prism-vial/public-api.js',
];
const PRISM_SRC = PRISM_FRAGS.map(read).join('\n');
const VIAL_SRC = VIAL_FRAGS.map(read).join('\n');

// ---------------------------------------------------------------- fake DOM
// Small selector engine: comma groups, descendant chains, and simple
// compounds (tag, #id, .class, [attr], [attr="v"]) — everything the
// vendored vial, the bridge, and the fallback query for. Same engine
// as test_prism_picker.mjs, plus shadow roots (the fallback bar lives
// in one) and canvas 2D contexts (vial-core's WebGL2-first/2D-fallback
// renderer renders one frame at mount).
function matchesSimple(el, part) {
  if (!el || el.nodeType !== 1) return false;
  let rest = part.trim();
  if (rest === '*') return true;
  const tagM = /^([a-zA-Z][a-zA-Z0-9]*)/.exec(rest);
  if (tagM) {
    if (el.tagName.toLowerCase() !== tagM[1].toLowerCase()) return false;
    rest = rest.slice(tagM[1].length);
  }
  while (rest.length) {
    if (rest[0] === '#') {
      const m = /^#([a-zA-Z0-9_-]+)/.exec(rest);
      if (!m || el.getAttribute('id') !== m[1]) return false;
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '.') {
      const m = /^\.([a-zA-Z0-9_-]+)/.exec(rest);
      if (!m || !el.classList.contains(m[1])) return false;
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '[') {
      const m = /^\[([a-zA-Z0-9_-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/.exec(rest);
      if (!m) return false;
      const v = el.getAttribute(m[1]);
      if (v === null || v === undefined) return false;
      const want = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4];
      if (want !== undefined && v !== want) return false;
      rest = rest.slice(m[0].length);
    } else {
      return false;
    }
  }
  return true;
}

function matchesSelector(el, selector) {
  for (const group of String(selector).split(',')) {
    const parts = group.trim().split(/\s+/).filter(Boolean);
    if (!parts.length) continue;
    let cur = el;
    let ok = true;
    for (let i = parts.length - 1; i >= 0; i--) {
      if (i === parts.length - 1) {
        if (!matchesSimple(cur, parts[i])) { ok = false; break; }
      } else {
        let found = false;
        let a = cur.parentNode;
        while (a) {
          if (matchesSimple(a, parts[i])) { found = true; cur = a; break; }
          a = a.parentNode;
        }
        if (!found) { ok = false; break; }
      }
    }
    if (ok) return true;
  }
  return false;
}

function queryAllFrom(root, selector) {
  const out = [];
  const walk = (el) => {
    for (const c of el._children) {
      if (matchesSelector(c, selector)) out.push(c);
      walk(c);
    }
  };
  walk(root);
  return out;
}

function getByIdFrom(root, id) {
  const walk = (el) => {
    if (el.getAttribute && el.getAttribute('id') === id) return el;
    for (const c of el._children) {
      const hit = walk(c);
      if (hit) return hit;
    }
    return null;
  };
  return walk(root);
}

class FakeClassList {
  constructor(owner) { this._owner = owner; this._set = new Set(); }
  contains(c) { return this._set.has(c); }
  add(...cs) { for (const c of cs) this._set.add(c); }
  remove(...cs) { for (const c of cs) this._set.delete(c); }
  toggle(c, force) {
    const want = force === undefined ? !this._set.has(c) : !!force;
    if (want) this._set.add(c); else this._set.delete(c);
    return want;
  }
}

function makeFakeStyle() {
  const props = {};
  const style = {
    _props: props,
    setProperty(k, v) { props[k] = String(v); },
    removeProperty(k) { delete props[k]; },
    getPropertyValue(k) { return props[k] || ''; },
  };
  Object.defineProperty(style, 'cssText', {
    get() { return Object.entries(props).map(([k, v]) => `${k}:${v}`).join(';'); },
    set(v) { /* parse-free: record raw, getters still work per-property */ },
  });
  return style;
}

// Minimal 2D context: vial-core renders one frame at mount (2D fallback
// path — getContext('webgl2') returns null here, as in a WebView
// without WebGL2). Every method is a no-op; gradients record stops.
function makeFake2dCtx(canvas) {
  const grad = () => ({ addColorStop() {} });
  return {
    canvas,
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '',
    textBaseline: '', globalAlpha: 1, globalCompositeOperation: 'source-over',
    lineCap: 'butt', lineJoin: 'miter', shadowBlur: 0, shadowColor: '',
    save() {}, restore() {}, setTransform() {}, resetTransform() {},
    clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, arcTo() {},
    quadraticCurveTo() {}, bezierCurveTo() {}, arc() {}, ellipse() {},
    closePath() {}, fill() {}, stroke() {}, clip() {}, translate() {},
    rotate() {}, scale() {}, fillRect() {}, strokeRect() {}, fillText() {},
    strokeText() {}, drawImage() {}, setLineDash() {}, getLineDash: () => [],
    measureText: () => ({ width: 0 }),
    createLinearGradient: grad, createRadialGradient: grad,
    createPattern: () => null,
    getImageData: () => ({ data: [] }), putImageData() {},
  };
}

class FakeShadowRoot {
  constructor(host) {
    this.host = host;
    this.nodeType = 11;
    this.parentNode = null;
    this._children = [];
    this.mode = 'open';
  }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this._children.push(child);
    return child;
  }
  insertBefore(child, ref) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    const i = ref ? this._children.indexOf(ref) : -1;
    if (i >= 0) this._children.splice(i, 0, child);
    else this._children.push(child);
    return child;
  }
  removeChild(child) {
    const i = this._children.indexOf(child);
    if (i >= 0) this._children.splice(i, 1);
    child.parentNode = null;
    return child;
  }
  querySelector(sel) {
    const all = this.querySelectorAll(sel);
    return all.length ? all[0] : null;
  }
  querySelectorAll(sel) { return queryAllFrom(this, sel); }
  getElementById(id) { return getByIdFrom(this, id); }
  get children() { return this._children.slice(); }
  get childNodes() { return this._children.slice(); }
  get firstChild() { return this._children[0] || null; }
  get lastChild() { return this._children[this._children.length - 1] || null; }
  get firstElementChild() { return this._children[0] || null; }
  get lastElementChild() { return this._children[this._children.length - 1] || null; }
  get textContent() { return this._children.map((c) => c.textContent).join(''); }
  get isConnected() { return !!this.host && this.host.isConnected; }
}

function fakeEl(tag, extra = {}) {
  const attrs = {};
  const listeners = {};
  const el = {
    __name: tag,
    nodeType: 1,
    tagName: (tag || '').toUpperCase(),
    namespaceURI: extra.namespaceURI || null,
    parentNode: null,
    _children: [],
    _attrs: attrs,
    _listeners: listeners,
    _text: '',
    _clicked: 0,
    _shadowRoot: null,
    style: makeFakeStyle(),
    dataset: {},
    hidden: false,
    disabled: false,
    classList: null,
    getAttribute(k) { return k in attrs ? attrs[k] : null; },
    setAttribute(k, v) { attrs[k] = String(v); },
    hasAttribute(k) { return k in attrs; },
    removeAttribute(k) { delete attrs[k]; },
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    removeEventListener(type, fn) {
      const list = listeners[type];
      if (!list) return;
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
    dispatchEvent(ev) {
      const list = (listeners[ev.type] || []).slice();
      for (const fn of list) fn.call(el, ev);
      return true;
    },
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = el;
      el._children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = el;
      const i = ref ? el._children.indexOf(ref) : -1;
      if (i >= 0) el._children.splice(i, 0, child);
      else el._children.push(child);
      return child;
    },
    removeChild(child) {
      const i = el._children.indexOf(child);
      if (i >= 0) el._children.splice(i, 1);
      child.parentNode = null;
      return child;
    },
    replaceChild(child, old) {
      const i = el._children.indexOf(old);
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = el;
      if (i >= 0) el._children.splice(i, 1, child);
      else el._children.push(child);
      if (old) old.parentNode = null;
      return old;
    },
    remove() { if (el.parentNode) el.parentNode.removeChild(el); },
    click() {
      el._clicked++;
      el.dispatchEvent({
        type: 'click', button: 0, bubbles: true, cancelable: true,
        preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {},
      });
    },
    focus() {},
    blur() {},
    attachShadow(opts) {
      if (!el._shadowRoot) {
        el._shadowRoot = new FakeShadowRoot(el);
        if (opts && opts.mode) el._shadowRoot.mode = opts.mode;
      }
      return el._shadowRoot;
    },
    getContext(type) {
      if (el.tagName !== 'CANVAS') return null;
      if (type === '2d') {
        if (!el._ctx2d) el._ctx2d = makeFake2dCtx(el);
        return el._ctx2d;
      }
      return null; // no WebGL2 in the harness: forces the 2D fallback
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 24, right: 200, bottom: 24 }),
    querySelector(sel) {
      const all = el.querySelectorAll(sel);
      return all.length ? all[0] : null;
    },
    querySelectorAll(sel) { return queryAllFrom(el, sel); },
    closest(sel) {
      let n = el;
      while (n) {
        if (matchesSelector(n, sel)) return n;
        n = n.parentNode;
      }
      return null;
    },
    matches(sel) { return matchesSelector(el, sel); },
    get children() { return el._children.slice(); },
    get childNodes() { return el._children.slice(); },
    get firstChild() { return el._children[0] || null; },
    get lastChild() { return el._children[el._children.length - 1] || null; },
    get firstElementChild() { return el._children[0] || null; },
    get lastElementChild() { return el._children[el._children.length - 1] || null; },
    get parentElement() { return el.parentNode && el.parentNode.nodeType === 1 ? el.parentNode : null; },
    get nextElementSibling() {
      if (!el.parentNode) return null;
      const sibs = el.parentNode._children || [];
      return sibs[sibs.indexOf(el) + 1] || null;
    },
    get previousElementSibling() {
      if (!el.parentNode) return null;
      const sibs = el.parentNode._children || [];
      return sibs[sibs.indexOf(el) - 1] || null;
    },
    get clientWidth() { return 200; },
    get clientHeight() { return 24; },
    get offsetWidth() { return 200; },
    get offsetHeight() { return 24; },
    get shadowRoot() { return el._shadowRoot; },
    get isConnected() {
      let n = el;
      while (n) {
        if (n.__isDocRoot) return true;
        n = n.parentNode;
      }
      return false;
    },
  };
  el.classList = new FakeClassList(el);
  for (const c of (extra.classes || [])) el.classList.add(c);
  Object.defineProperty(el, 'className', {
    get() { return [...el.classList._set].join(' '); },
    set(v) { el.classList._set = new Set(String(v || '').split(/\s+/).filter(Boolean)); },
  });
  Object.defineProperty(el, 'textContent', {
    get() { return el._text + el._children.map((c) => c.textContent).join(''); },
    set(v) { el._text = String(v === undefined || v === null ? '' : v); },
  });
  Object.defineProperty(el, 'innerText', {
    get() { return el.textContent; },
    set(v) { el.textContent = v; },
  });
  Object.defineProperty(el, 'id', {
    get() { return el.getAttribute('id') || ''; },
    set(v) { el.setAttribute('id', v); },
  });
  return el;
}

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    _map: map,
  };
}

class FakeMutationObserver {
  constructor(cb) { this.cb = cb; this.observed = []; FakeMutationObserver.created.push(this); }
  observe(target, opts) {
    this.observed.push({ target, opts });
    FakeMutationObserver.observed.push({ target, opts });
  }
  disconnect() { FakeMutationObserver.disconnected++; }
}
FakeMutationObserver.created = [];
FakeMutationObserver.observed = [];
FakeMutationObserver.disconnected = 0;
FakeMutationObserver.reset = () => {
  FakeMutationObserver.created = [];
  FakeMutationObserver.observed = [];
  FakeMutationObserver.disconnected = 0;
};

// Fake clock: timers never fire on their own (deterministic); flush()
// runs pending timeouts once, in order. Intervals never fire.
function makeClock() {
  let nextId = 1;
  const timers = new Map();
  return {
    setTimeout(fn, ms) { const id = nextId++; timers.set(id, { fn, kind: 'timeout' }); return id; },
    clearTimeout(id) { timers.delete(id); },
    setInterval(fn, ms) { const id = nextId++; timers.set(id, { fn, kind: 'interval' }); return id; },
    clearInterval(id) { timers.delete(id); },
    flush() {
      const due = [...timers.entries()]
        .filter(([, t]) => t.kind === 'timeout')
        .sort((a, b) => a[0] - b[0]);
      for (const [id, t] of due) { timers.delete(id); t.fn(); }
    },
    pendingTimeouts() { return [...timers.values()].filter((t) => t.kind === 'timeout').length; },
  };
}

class FakeEvent {
  constructor(type, init = {}) {
    this.type = type;
    Object.assign(this, init);
    this.defaultPrevented = false;
  }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() {}
  stopImmediatePropagation() {}
}
class FakeCustomEvent extends FakeEvent {
  constructor(type, init = {}) {
    super(type, init);
    this.detail = init.detail;
  }
}

function makeSandbox(opts = {}) {
  const { agPrismFlag, storageInit = {}, bodyClasses = [], reduceMotion = false } = opts;
  const pathname = opts.pathname || '/c/123e4567-e89b-12d3-a456-426614174000';
  FakeMutationObserver.reset();
  const clock = makeClock();
  const htmlEl = fakeEl('html');
  htmlEl.__isDocRoot = true;
  const bodyEl = fakeEl('body', { classes: bodyClasses });
  const headEl = fakeEl('head');
  htmlEl.appendChild(headEl);
  htmlEl.appendChild(bodyEl);
  const docListeners = {};
  const document = {
    documentElement: htmlEl,
    body: bodyEl,
    head: headEl,
    readyState: 'complete',
    activeElement: null,
    hidden: false,
    visibilityState: 'visible',
    createElement: (tag) => fakeEl(tag),
    createElementNS: (ns, tag) => fakeEl(tag, { namespaceURI: ns }),
    getElementById: (id) => getByIdFrom(htmlEl, id),
    querySelector: (sel) => {
      const all = document.querySelectorAll(sel);
      return all.length ? all[0] : null;
    },
    querySelectorAll: (sel) => queryAllFrom(htmlEl, sel),
    addEventListener: (type, fn) => { (docListeners[type] ||= []).push(fn); },
    removeEventListener: (type, fn) => {
      const list = docListeners[type];
      if (!list) return;
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
    dispatchEvent: (ev) => {
      const list = (docListeners[ev.type] || []).slice();
      for (const fn of list) fn.call(document, ev);
      return true;
    },
  };
  const storage = fakeStorage(storageInit);
  const winListeners = {};
  const sandbox = {
    console,
    MutationObserver: FakeMutationObserver,
    Event: FakeEvent,
    CustomEvent: FakeCustomEvent,
    document,
    localStorage: storage,
    navigator: { maxTouchPoints: 1 },
    location: {
      href: 'https://antigravity.google' + pathname,
      pathname,
      hash: '',
      search: '',
    },
    performance: { now: () => Date.now() },
    devicePixelRatio: 1,
    matchMedia: (query) => ({
      matches: reduceMotion && String(query).includes('prefers-reduced-motion'),
      media: String(query),
      addEventListener() {}, removeEventListener() {},
    }),
    setTimeout: (...a) => clock.setTimeout(...a),
    clearTimeout: (...a) => clock.clearTimeout(...a),
    setInterval: (...a) => clock.setInterval(...a),
    clearInterval: (...a) => clock.clearInterval(...a),
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    getComputedStyle: () => ({
      backgroundColor: 'rgb(11, 11, 14)',
      getPropertyValue: () => '',
    }),
    innerWidth: 1024,
    innerHeight: 800,
    addEventListener: (type, fn) => { (winListeners[type] ||= []).push(fn); },
    removeEventListener: (type, fn) => {
      const list = winListeners[type];
      if (!list) return;
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  if (agPrismFlag !== undefined) sandbox.__AG_PRISM__ = agPrismFlag;
  vm.createContext(sandbox);
  document.defaultView = sandbox;
  const runBundle = (src, filename) =>
    vm.runInContext('(function(){\n' + src + '\n})();', sandbox, { filename });
  // Real page order: prism (slice A) -> prism-vial.
  runBundle(PRISM_SRC, 'prism.js');
  runBundle(VIAL_SRC, 'prism-vial.js');
  return {
    sandbox, htmlEl, bodyEl, headEl, docListeners, storage, clock,
    vial: () => sandbox.__agPrismVial,
    prism: () => sandbox.__agPrism,
    telemetry: () => sandbox.__agPrismTelemetry,
    probe: () => sandbox.__agPrismVial.probe(),
    // The adapter's DOM observer: the one observing a subtree
    // (slice A's theme observer observes attributes only).
    vialObserver: () => FakeMutationObserver.created.find((o) =>
      (o.observed || []).some((e) => e.opts && e.opts.subtree)) || null,
    barHost: () => document.querySelector('[data-ag-prism-fallback="1"]'),
    vialCanvas: () => {
      const host = document.querySelector('[data-ag-prism-fallback="1"]');
      if (host && host.shadowRoot) {
        const inShadow = host.shadowRoot.querySelector('canvas[data-vial-canvas="true"]');
        if (inShadow) return inShadow;
      }
      return document.querySelector('canvas[data-vial-canvas="true"]');
    },
    rerunVial: () => runBundle(VIAL_SRC, 'prism-vial.js'),
    rerunAll: () => {
      runBundle(PRISM_SRC, 'prism.js');
      runBundle(VIAL_SRC, 'prism-vial.js');
    },
  };
}

// Drain microtasks, then run pending fake-clock timeouts, then drain
// again — the bridge + fallback resolve through promise chains whose
// timers (1,800 ms host timeout, 4.5 s string-bridge timeout) live on
// the fake clock.
async function tick(n = 20) {
  for (let i = 0; i < n; i++) await Promise.resolve();
}
async function flushAsync(t, rounds = 3) {
  for (let i = 0; i < rounds; i++) {
    await tick();
    t.clock.flush();
    await tick();
  }
}

// A conversation page: conversation view (the local-estimate scope)
// holding message bubbles, plus the composer + model trigger.
function makeConversation(t, label = 'Gemini 3 Pro') {
  const view = t.sandbox.document.createElement('div');
  view.setAttribute('data-testid', 'conversation-view');
  t.bodyEl.appendChild(view);
  const composer = t.sandbox.document.createElement('div');
  composer.setAttribute('data-testid', 'agent-input-box');
  t.bodyEl.appendChild(composer);
  const trigger = t.sandbox.document.createElement('button');
  trigger.setAttribute('data-testid', 'model-selector-trigger');
  trigger.setAttribute('aria-label', label);
  trigger.textContent = label;
  t.bodyEl.appendChild(trigger);
  return { view, composer, trigger };
}

function makeBubbles(t, view, texts) {
  return texts.map((text) => {
    const b = t.sandbox.document.createElement('div');
    b.setAttribute('data-testid', 'planner-response-text');
    b.textContent = text;
    view.appendChild(b);
    return b;
  });
}

// The vial canvas mounts only when the context card is OPEN (upstream
// pt() returns early while the card is hidden). The card opens when
// the user taps a bar chip — click the context chip, as a user would.
function openContextCard(t) {
  const host = t.barHost();
  assert.ok(host, 'bar must be mounted before opening the card');
  const chip = host.shadowRoot.querySelector('[data-card="context"]');
  assert.ok(chip, 'context chip must exist in the bar shadow DOM');
  chip.click();
  return chip;
}

async function enableAndOpen(t) {
  t.vial().setEnabled(true);
  await flushAsync(t);
  openContextCard(t);
  await flushAsync(t);
}

// ---------------------------------------------------------------- off by default
// 1. Vial off by default: zero injection, slice A untouched.
{
  const t = makeSandbox();
  makeConversation(t, 'Gemini 3 Pro');
  assert.equal(t.vial().__installed, true, 'adapter public API must exist even when off');
  assert.equal(t.probe().installed, true);
  assert.equal(t.probe().enabled, false, 'vial must ship DISABLED by default');
  assert.equal(t.probe().telemetryModule, 'off');
  assert.equal(t.probe().mounted, false);
  assert.equal(t.barHost(), null, 'off: no telemetry bar must be mounted');
  assert.equal(t.vialCanvas(), null, 'off: no vial canvas must exist');
  assert.equal(t.sandbox.__agCsPulseBridgeInst, undefined, 'off: no bridge instance');
  assert.equal(t.sandbox.agPulseHost, undefined, 'off: no fallback agPulseHost must be installed');
  assert.equal(t.sandbox.__agPrismMetricsLast, undefined, 'off: no metrics cache');
  assert.equal(t.prism().__installed, true, 'off: slice A must still install');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-telemetry'), 'off', 'off: data-ag-cs-telemetry must be off');
  assert.equal(t.probe().dataSource, 'none', 'off: no snapshot, no data source');
  assert.equal(t.telemetry().__installed, undefined, 'telemetry module global is the fallback api, not the adapter');
}

// ---------------------------------------------------------------- enable paths
// 2. setEnabled(true) mounts the bar + the 96x220 vial canvas, on
//    local-estimate (the only data source on Android).
{
  const t = makeSandbox();
  const { view } = makeConversation(t, 'Gemini 3 Pro');
  makeBubbles(t, view, ['x'.repeat(320), 'x'.repeat(320), 'x'.repeat(320), 'x'.repeat(320)]);
  assert.equal(t.vial().setEnabled(true), true, 'setEnabled(true) must mount');
  assert.equal(t.storage.getItem('ag_prism_vial'), 'true', 'setEnabled must persist the flag');
  assert.equal(t.prism().getConfig().telemetryModule, 'auto', 'setEnabled must mirror into the shared config');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-telemetry'), 'auto', 'shared config must set the telemetry attr');
  await flushAsync(t);
  assert.equal(t.probe().mounted, true, 'enabled: bridge must be mounted');
  assert.equal(t.probe().bar, true, 'enabled: telemetry bar must be mounted');
  assert.ok(t.barHost(), 'enabled: bar host must exist');
  assert.equal(t.barHost().getAttribute('data-ag-prism-fallback'), '1', 'bar must be the fallback bar');
  // Upstream behaviour: the vial canvas mounts only when the context
  // card is OPEN — with the card closed the bridge attaches and
  // ingests, but paints no canvas.
  assert.equal(t.probe().cardOpen, false, 'card must start closed');
  assert.equal(t.vialCanvas(), null, 'closed card: no vial canvas yet');
  openContextCard(t);
  await flushAsync(t);
  assert.equal(t.probe().cardOpen, true, 'tapping the context chip must open the card');
  const canvas = t.vialCanvas();
  assert.ok(canvas, 'enabled: vial canvas must be mounted');
  assert.equal(canvas.tagName, 'CANVAS');
  assert.equal(canvas.getAttribute('width'), '96', 'vial canvas must be 96 wide');
  assert.equal(canvas.getAttribute('height'), '220', 'vial canvas must be 220 tall');
  assert.equal(t.probe().vialCanvasSize, '96x220');
  assert.ok(t.sandbox.__agCsPulseBridgeInst, 'enabled: bridge instance global must exist');
  assert.ok(t.sandbox.agPulseHost && t.sandbox.agPulseHost.__prismFallback, 'enabled: fallback agPulseHost must be installed');
  assert.equal(t.probe().dataSource, 'local-estimate', 'enabled: data source must be local-estimate');
  assert.equal(t.probe().snapshotConnection, 'local-estimate');
  assert.equal(t.probe().attached, true, 'enabled: bridge must attach to the bar');
  assert.equal(t.probe().mode, 'vial', 'enabled: default mode must be vial');
  const dbg = t.vial().getDebugState();
  assert.ok(dbg, 'debug state must exist');
  assert.equal(dbg.attached, true);
  assert.equal(dbg.vialMounted, true, 'vial-core must be mounted');
  assert.equal(dbg.vialDebug.rendererMode, '2d', 'no WebGL2 in harness: renderer must be the 2D fallback');
  assert.equal(typeof dbg.usedFraction, 'number');
  assert.ok(Number.isFinite(dbg.usedFraction), 'fill must be finite');
}

// 3. localStorage ag_prism_vial='true' mounts at load — but the
//    bundles run BEFORE the conversation renders, so the adapter's
//    MutationObserver must mount it once the conversation appears.
{
  const t = makeSandbox({ storageInit: { ag_prism_vial: 'true' }, pathname: '/' });
  assert.equal(t.probe().bar, false, 'before the conversation renders: no bar to mount');
  assert.equal(t.probe().attached, false, 'before the conversation renders: bridge cannot attach');
  assert.equal(t.barHost(), null);
  assert.equal(t.probe().observer, true, 'the DOM observer must be armed at install');
  makeConversation(t, 'Gemini 3 Pro');
  // The fake MutationObserver never fires on its own: drive the
  // recorded vial callback the way a real DOM mutation would.
  const obs = t.vialObserver();
  assert.ok(obs, 'test must find the vial observer');
  obs.cb([]);
  await flushAsync(t);
  assert.equal(t.probe().enabled, true);
  assert.equal(t.probe().mounted, true);
  openContextCard(t);
  await flushAsync(t);
  assert.ok(t.vialCanvas(), 'localStorage enable must mount the vial canvas once the conversation appears');
}

// 4. setConfig({telemetryModule}) via slice A mounts/unmounts;
//    invalid values are dropped, current kept.
{
  const t = makeSandbox();
  makeConversation(t, 'Gemini 3 Pro');
  t.prism().setConfig({ telemetryModule: 'auto' });
  await flushAsync(t);
  assert.equal(t.probe().mounted, true, 'slice-A setConfig telemetryModule auto must mount the vial');
  openContextCard(t);
  await flushAsync(t);
  assert.ok(t.vialCanvas());
  t.prism().setConfig({ telemetryModule: 'bogus' });
  assert.equal(t.probe().mounted, true, 'invalid telemetryModule must be dropped, current kept');
  t.prism().setConfig({ telemetryModule: 'off' });
  assert.equal(t.probe().mounted, false, 'slice-A setConfig telemetryModule off must unmount');
  assert.equal(t.barHost(), null, 'off: bar host must be removed');
  assert.equal(t.vialCanvas(), null, 'off: vial canvas must be removed');
  assert.equal(t.sandbox.__agCsPulseBridgeInst, undefined, 'off: bridge instance must go');
}

// ---------------------------------------------------------------- local-estimate math
// 5. Local-estimate math on a synthetic DOM: 4 bubbles x 320 chars
//    -> usedTokens 8,800 (round(1280/3.2) + 8,400), model from the
//    trigger aria-label, connection 'local-estimate'.
{
  const t = makeSandbox();
  const { view } = makeConversation(t, 'Gemini 3 Pro');
  makeBubbles(t, view, ['x'.repeat(320), 'x'.repeat(320), 'x'.repeat(320), 'x'.repeat(320)]);
  t.vial().setEnabled(true);
  await flushAsync(t);
  const snap = await t.telemetry().refresh();
  assert.ok(snap, 'refresh must return a snapshot');
  assert.equal(snap.connection, 'local-estimate');
  assert.equal(snap.speed.model, 'Gemini 3 Pro', 'model must come from the trigger aria-label');
  assert.equal(snap.speed.context.model, 'Gemini 3 Pro');
  assert.equal(snap.speed.context.usedTokens, 8800, '4x320 chars -> round(1280/3.2)+8400 = 8800');
  assert.equal(snap.speed.context.maxTokens, 512000);
  assert.equal(snap.speed.tps, null, 'local-estimate has no tps');
  assert.equal(snap.speed.ttftSeconds, null, 'local-estimate has no ttft');
  assert.equal(snap.speed.context.usedFraction, Math.min(0.98, 8800 / 512000));
  assert.equal(snap.groups.length, 0, 'local-estimate has no quota groups');
  const dbg = t.vial().getDebugState();
  assert.equal(dbg.usedTokens, 8800, 'bridge must ingest the same local-estimate');
  assert.equal(dbg.model, 'Gemini 3 Pro');
  assert.equal(t.probe().dataSource, 'local-estimate');
}
// 6. Local-estimate clamps: empty conversation -> the +8,400 base
//    (8,400); huge text -> capped at 512,000.
{
  const empty = makeSandbox();
  makeConversation(empty, 'Gemini 3 Pro');
  empty.vial().setEnabled(true);
  await flushAsync(empty);
  const snapEmpty = await empty.telemetry().refresh();
  assert.equal(snapEmpty.speed.context.usedTokens, 8400, 'empty conversation -> 0/3.2 + 8400');
  assert.equal(snapEmpty.speed.model, 'Gemini 3 Pro');

  const huge = makeSandbox();
  const { view } = makeConversation(huge, 'Gemini 3 Pro');
  makeBubbles(huge, view, ['x'.repeat(2000000), 'x'.repeat(2000000), 'x'.repeat(2000000), 'x'.repeat(2000000)]);
  huge.vial().setEnabled(true);
  await flushAsync(huge);
  const snapHuge = await huge.telemetry().refresh();
  assert.equal(snapHuge.speed.context.usedTokens, 512000, 'huge text must cap at 512,000');
  assert.equal(snapHuge.speed.context.usedFraction, 0.98, 'capped fraction must clamp to 0.98');
}
// 7. No bubbles at all + empty trigger label -> default model 'Gemini 4'.
//    (The trigger itself must exist: the bar anchors to the model
//    trigger's parent when there is no composer footer.)
{
  const t = makeSandbox();
  makeConversation(t, '');
  t.vial().setEnabled(true);
  await flushAsync(t);
  const snap = await t.telemetry().refresh();
  assert.equal(snap.speed.model, 'Gemini 4', 'no trigger label -> default model Gemini 4');
  assert.equal(snap.speed.context.usedTokens, 8400);
}

// ---------------------------------------------------------------- host bridge paths
// 8. A real agPulseHost.getMetrics wins over local-estimate: the bridge
//    ingests the external snapshot (fill 0.5, model 'Gemini Test').
{
  const t = makeSandbox();
  const { view } = makeConversation(t, 'Gemini 3 Pro');
  makeBubbles(t, view, ['x'.repeat(320), 'x'.repeat(320), 'x'.repeat(320), 'x'.repeat(320)]);
  const calls = [];
  t.sandbox.agPulseHost = {
    getMetrics: (input) => {
      calls.push(input);
      return Promise.resolve({
        connection: 'renderer-proxy',
        quotaContext: { id: 'qc-1' },
        speed: {
          model: 'Gemini Test', tps: 42, latestTps: 40, ttftSeconds: 0.5,
          rounds: 3, cacheHitRate: 0.5, totalTokens: 256000,
          context: {
            model: 'Gemini Test', usedTokens: 256000, maxTokens: 512000,
            usedFraction: 0.5, sampledAt: Date.now(),
          },
        },
        groups: [],
      });
    },
  };
  t.vial().setEnabled(true);
  await flushAsync(t);
  assert.ok(calls.length >= 1, 'bridge must call the host getMetrics');
  assert.equal(calls[0].conversationId, '123e4567-e89b-12d3-a456-426614174000', 'host gets the /c/ conversation id');
  const dbg = t.vial().getDebugState();
  assert.equal(dbg.model, 'Gemini Test', 'bridge must ingest the external model, not the trigger label');
  assert.equal(dbg.usedFraction, 0.5, 'bridge must ingest the external fill');
  assert.equal(dbg.usedTokens, 256000, 'bridge must ingest the external token count');
  assert.equal(t.probe().dataSource, 'external', 'probe must report the external data source');
  assert.equal(t.probe().snapshotModel, 'Gemini Test', 'probe model must be the external one');
}
// 9. A hanging host times out cleanly (1,800 ms) and degrades to
//    local-estimate; a rejecting host is retried once (600 ms) and
//    then degrades the same way. (Call counts are >=, not exact: the
//    bridge's poll loop re-calls getMetrics on its own ticks.)
{
  const hanging = makeSandbox();
  const { view } = makeConversation(hanging, 'Gemini 3 Pro');
  makeBubbles(hanging, view, ['x'.repeat(320), 'x'.repeat(320), 'x'.repeat(320), 'x'.repeat(320)]);
  let hangingCalls = 0;
  hanging.sandbox.agPulseHost = { getMetrics: () => { hangingCalls++; return new Promise(() => {}); } };
  hanging.vial().setEnabled(true);
  await flushAsync(hanging);
  assert.ok(hangingCalls >= 1, 'hanging host must be called');
  const dbgH = hanging.vial().getDebugState();
  assert.equal(dbgH.model, 'Gemini 3 Pro', 'hanging host must degrade to local-estimate');
  assert.equal(dbgH.usedTokens, 8800);
  assert.equal(hanging.probe().dataSource, 'local-estimate');

  const rejecting = makeSandbox();
  const { view: view2 } = makeConversation(rejecting, 'Gemini 3 Pro');
  makeBubbles(rejecting, view2, ['x'.repeat(320), 'x'.repeat(320), 'x'.repeat(320), 'x'.repeat(320)]);
  let rejectingCalls = 0;
  rejecting.sandbox.agPulseHost = {
    getMetrics: () => { rejectingCalls++; return Promise.reject(new Error('boom')); },
  };
  rejecting.vial().setEnabled(true);
  await flushAsync(rejecting);
  assert.ok(rejectingCalls >= 2, 'rejecting host: initial call + at least one retry');
  const dbgR = rejecting.vial().getDebugState();
  assert.equal(dbgR.model, 'Gemini 3 Pro', 'rejecting host must degrade to local-estimate');
  assert.equal(dbgR.usedTokens, 8800);
}
// 10. The __agPrismMetricsCall string bridge: a hanging call times out
//     at 4.5 s and resolves to local-estimate; a resolving call wins
//     with its external snapshot.
{
  const t = makeSandbox();
  makeConversation(t, 'Gemini 3 Pro');
  t.vial().setEnabled(true);
  await flushAsync(t);
  const bridgeApi = t.sandbox.__agPrismMetricsBridge;
  assert.ok(bridgeApi && typeof bridgeApi.getMetrics === 'function', 'fallback must install __agPrismMetricsBridge');
  t.sandbox.__agPrismMetricsCall = () => {};
  const hangingP = bridgeApi.getMetrics({ conversationId: 'x' });
  await flushAsync(t);
  const hangingSnap = await hangingP;
  assert.equal(hangingSnap.connection, 'local-estimate', 'hanging string bridge must time out to local-estimate');

  t.sandbox.__agPrismMetricsCall = (json) => {
    const { id } = JSON.parse(json);
    t.sandbox.__agPrismMetricsResolve(id, {
      connection: 'renderer-proxy',
      speed: {
        model: 'Gemini Ext', tps: 10, latestTps: 9, ttftSeconds: 0.2,
        rounds: 1, cacheHitRate: null, totalTokens: 100000,
        context: {
          model: 'Gemini Ext', usedTokens: 100000, maxTokens: 512000,
          usedFraction: 100000 / 512000, sampledAt: Date.now(),
        },
      },
      groups: [],
    });
  };
  const extSnap = await bridgeApi.getMetrics({ conversationId: 'y', force: true });
  assert.equal(extSnap.connection, 'renderer-proxy', 'resolving string bridge must win');
  assert.equal(extSnap.speed.model, 'Gemini Ext');
  assert.equal(extSnap.speed.context.usedTokens, 100000);
}

// ---------------------------------------------------------------- idempotency
// 11. Double sync / double setEnabled mounts exactly one bar + canvas.
{
  const t = makeSandbox();
  makeConversation(t, 'Gemini 3 Pro');
  t.vial().setEnabled(true);
  await flushAsync(t);
  t.vial().sync();
  t.vial().sync();
  t.vial().setEnabled(true);
  await flushAsync(t);
  openContextCard(t);
  await flushAsync(t);
  assert.equal(t.sandbox.document.querySelectorAll('[data-ag-prism-fallback="1"]').length, 1, 'double sync must not duplicate the bar');
  const canvases = t.sandbox.document.querySelectorAll('canvas[data-vial-canvas="true"]').length
    + (t.barHost() && t.barHost().shadowRoot
      ? t.barHost().shadowRoot.querySelectorAll('canvas[data-vial-canvas="true"]').length : 0);
  assert.equal(canvases, 1, 'double sync must not duplicate the vial canvas');
  assert.equal(t.probe().mounted, true);
}
// 12. Re-running the bundles is a no-op for the adapter guard; one
//     sync afterwards leaves exactly one bar + one canvas.
{
  const t = makeSandbox();
  makeConversation(t, 'Gemini 3 Pro');
  t.vial().setEnabled(true);
  await flushAsync(t);
  const bar = t.barHost();
  assert.ok(bar);
  t.rerunAll();
  assert.equal(t.vial().__installed, true, 're-run must keep the adapter installed');
  assert.equal(t.probe().mounted, true, 're-run must keep the bridge mounted');
  t.vial().sync();
  await flushAsync(t);
  assert.equal(t.sandbox.document.querySelectorAll('[data-ag-prism-fallback="1"]').length, 1, 're-run + sync must leave one bar');
  assert.equal(t.probe().mounted, true);
}

// ---------------------------------------------------------------- teardown
// 13. destroy() removes the bar, the canvas and the bridge instance;
//     install() + setEnabled(true) brings them back.
{
  const t = makeSandbox({ storageInit: { ag_prism_vial: 'true' } });
  makeConversation(t, 'Gemini 3 Pro');
  // Enabled at load, before the trigger existed: drive the observer
  // callback once so the adapter mounts now that it can.
  t.vialObserver().cb([]);
  await flushAsync(t);
  openContextCard(t);
  await flushAsync(t);
  assert.ok(t.vialCanvas(), 'pre-destroy: canvas must exist');
  t.vial().destroy();
  assert.equal(t.barHost(), null, 'destroy must remove the bar host');
  assert.equal(t.vialCanvas(), null, 'destroy must remove the vial canvas');
  assert.equal(t.sandbox.__agCsPulseBridgeInst, undefined, 'destroy must clear the bridge instance global');
  assert.equal(t.probe().installed, false);
  assert.equal(t.probe().mounted, false);
  assert.equal(t.probe().bar, false);
  assert.equal(t.vial().install(), true, 'install after destroy must work');
  assert.equal(t.probe().installed, true);
  assert.equal(t.vial().setEnabled(true), true, 're-enable after destroy must mount');
  await flushAsync(t);
  assert.equal(t.probe().mounted, true);
  openContextCard(t);
  await flushAsync(t);
  assert.ok(t.vialCanvas(), 're-install must re-mount the vial canvas');
  assert.ok(t.barHost(), 're-install must re-mount the bar');
}

// ---------------------------------------------------------------- kill-switch
// 14. Slice-A kill-switch also kills the vial, even when enabled.
{
  const t = makeSandbox({ agPrismFlag: false, storageInit: { ag_prism_vial: 'true' } });
  assert.equal(t.prism(), undefined, 'slice-A kill must leave no __agPrism');
  assert.equal(t.probe().killed, true);
  assert.equal(t.probe().enabled, false);
  assert.equal(t.probe().mounted, false);
  assert.equal(t.barHost(), null);
  const u = makeSandbox({ storageInit: { ag_prism_enabled: 'false', ag_prism_vial: 'true' } });
  assert.equal(u.prism(), undefined);
  assert.equal(u.probe().killed, true);
  assert.equal(u.probe().mounted, false);
}

// ---------------------------------------------------------------- motion
// 15. prefers-reduced-motion (and slice-A motionLevel 'off') put the
//     vial in motion tier 'off'.
{
  const t = makeSandbox({ reduceMotion: true });
  makeConversation(t, 'Gemini 3 Pro');
  t.vial().setEnabled(true);
  await flushAsync(t);
  assert.equal(t.probe().motionTier, 'off', 'prefers-reduced-motion must force motion tier off');

  const u = makeSandbox();
  makeConversation(u, 'Gemini 3 Pro');
  u.vial().setEnabled(true);
  await flushAsync(u);
  assert.notEqual(u.probe().motionTier, 'off', 'default motion must not be off');
  u.prism().setConfig({ motionLevel: 'off' });
  assert.equal(u.htmlEl.getAttribute('data-ag-cs-motion'), 'off', 'slice A must set the motion attr');
  assert.equal(u.probe().motionTier, 'off', 'motionLevel off must force motion tier off');
}

console.log('test_prism_vial.mjs: OK');
