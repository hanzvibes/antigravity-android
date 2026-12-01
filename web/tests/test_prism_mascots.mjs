// test_prism_mascots.mjs — node harness for the Prism mascots slice (D).
//
// web/src/patches/prism-mascots/*: vendored Channel 10
// (reduced-motion-guard, mascot-hop-transition, dual-mascot-rig) +
// fork adapter (gating default ON, composer/takeover anchors, hop
// transfer, probe().heartbeat*) + public API. Slice A (prism.js)
// provides the data-ag-cs-* attrs + __agPrism.getState().cfg the
// mascots read. The octopath tavern stage is DEFERRED (WebGL2-only,
// no 2D fallback) and must NOT be vendored — see adapter.js.
//
// The rig is 2D-canvas-only: the fake canvas returns a 2D context
// (getContext('webgl2') is null, as in a WebView without WebGL2) and
// the mount renders one frame immediately, then starts the 100 ms
// heartbeat (400 ms DOZE). Heartbeat / VRAM assertions read the fake
// clock's intervals and the actor canvases' width attributes.
//
// Run: node web/tests/test_prism_mascots.mjs
// (also driven by web/tests/test_prism_mascots.py)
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
const MASCOTS_FRAGS = [
  'src/patches/prism-mascots/reduced-motion-guard.js',
  'src/patches/prism-mascots/mascot-hop-transition.js',
  'src/patches/prism-mascots/dual-mascot-rig.js',
  'src/patches/prism-mascots/adapter.js',
  'src/patches/prism-mascots/public-api.js',
];
const PRISM_SRC = PRISM_FRAGS.map(read).join('\n');
const MASCOTS_SRC = MASCOTS_FRAGS.map(read).join('\n');

// ---------------------------------------------------------------- fake DOM
// Small selector engine: comma groups, descendant chains, and simple
// compounds (tag, #id, .class, [attr], [attr="v"]) — everything the
// vendored rig, the hop module, and the adapter query for. Same engine
// as test_prism_vial.mjs, plus canvas 2D contexts (the rig draws pixel
// art with fillRect/drawImage at mount) and ownerDocument on created
// elements (the rig resolves its doc/win from hostEl.ownerDocument).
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

// Minimal 2D context: the rig renders pixel art at mount (fillRect /
// drawImage / clip paths). Every method is a no-op; gradients record
// stops. Note ctx.rect: the vial harness lacks it, the rig calls it.
function makeFake2dCtx(canvas) {
  const grad = () => ({ addColorStop() {} });
  return {
    canvas,
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '',
    textBaseline: '', globalAlpha: 1, globalCompositeOperation: 'source-over',
    lineCap: 'butt', lineJoin: 'miter', shadowBlur: 0, shadowColor: '',
    imageSmoothingEnabled: true,
    save() {}, restore() {}, setTransform() {}, resetTransform() {},
    clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, arcTo() {},
    quadraticCurveTo() {}, bezierCurveTo() {}, arc() {}, ellipse() {},
    rect() {}, closePath() {}, fill() {}, stroke() {}, clip() {}, translate() {},
    rotate() {}, scale() {}, fillRect() {}, strokeRect() {}, fillText() {},
    strokeText() {}, drawImage() {}, setLineDash() {}, getLineDash: () => [],
    measureText: () => ({ width: 0 }),
    createLinearGradient: grad, createRadialGradient: grad,
    createPattern: () => null,
    getImageData: () => ({ data: [] }), putImageData() {},
  };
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
    ownerDocument: null,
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
      return null; // no WebGL2 in the harness: the rig is 2D-only anyway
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
// runs pending timeouts once, in order. Intervals never fire — but
// they are COUNTED: the heartbeat test asserts the rig's setInterval
// is created on mount and cleared on hide/blur/reduced-motion.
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
    pendingIntervals() { return [...timers.values()].filter((t) => t.kind === 'interval').length; },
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
    createElement: (tag) => {
      const el = fakeEl(tag);
      el.ownerDocument = document;
      return el;
    },
    createElementNS: (ns, tag) => {
      const el = fakeEl(tag, { namespaceURI: ns });
      el.ownerDocument = document;
      return el;
    },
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
  htmlEl.ownerDocument = document;
  bodyEl.ownerDocument = document;
  headEl.ownerDocument = document;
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
    devicePixelRatio: opts.devicePixelRatio || 1,
    matchMedia: (query) => ({
      matches: reduceMotion && String(query).includes('prefers-reduced-motion'),
      media: String(query),
      addEventListener() {}, removeEventListener() {},
      addListener() {}, removeListener() {},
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
    // The reduced-motion guard dispatches 'ag-prism-rm-change' on the
    // window (and the document); the adapter listens on the window.
    dispatchEvent: (ev) => {
      const list = (winListeners[ev.type] || []).slice();
      for (const fn of list) fn.call(sandbox, ev);
      return true;
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  if (agPrismFlag !== undefined) sandbox.__AG_PRISM__ = agPrismFlag;
  vm.createContext(sandbox);
  document.defaultView = sandbox;
  const runBundle = (src, filename) =>
    vm.runInContext('(function(){\n' + src + '\n})();', sandbox, { filename });
  // Optional pre-DOM: build the conversation before the bundles run,
  // so the test can prove the mount-at-load path (the real path is
  // observer-after-React, tested separately).
  if (typeof opts.preDom === 'function') {
    opts.preDom({ document, bodyEl, htmlEl, headEl });
  }
  // Real page order: prism (slice A) -> prism-mascots.
  runBundle(PRISM_SRC, 'prism.js');
  runBundle(MASCOTS_SRC, 'prism-mascots.js');
  return {
    sandbox, htmlEl, bodyEl, headEl, docListeners, winListeners, storage, clock,
    mascots: () => sandbox.__agPrismMascots,
    prism: () => sandbox.__agPrism,
    rig: () => sandbox.__agDualMascotRig,
    hop: () => sandbox.__agPrismMascotHop,
    guard: () => sandbox.__agPrismReducedMotionGuard,
    probe: () => sandbox.__agPrismMascots.probe(),
    // The adapter's DOM observer: the one observing a subtree
    // (slice A's theme observer observes attributes only).
    mascotsObserver: () => FakeMutationObserver.created.find((o) =>
      (o.observed || []).some((e) => e.opts && e.opts.subtree)) || null,
    stageEl: () => document.querySelector('.ag-cs-dual-stage'),
    stageCss: () => document.getElementById('ag-prism-mascot-css'),
    hopCss: () => document.getElementById('ag-prism-mascot-hop-style'),
    actorCanvases: () => {
      const stage = document.querySelector('.ag-cs-dual-stage');
      return stage ? stage.querySelectorAll('canvas.ag-v2-mascot-canvas') : [];
    },
    miniCanvases: () => {
      const stage = document.querySelector('.ag-cs-dual-stage');
      return stage ? stage.querySelectorAll('canvas.ag-v2-mini-crab-canvas') : [];
    },
    dispatchDoc: (type) => document.dispatchEvent(new FakeEvent(type)),
    dispatchWin: (type) => {
      const list = (winListeners[type] || []).slice();
      for (const fn of list) fn.call(sandbox, new FakeEvent(type));
    },
    rerunMascots: () => runBundle(MASCOTS_SRC, 'prism-mascots.js'),
    rerunAll: () => {
      runBundle(PRISM_SRC, 'prism.js');
      runBundle(MASCOTS_SRC, 'prism-mascots.js');
    },
  };
}

// Drain microtasks, then run pending fake-clock timeouts, then drain
// again — the rig's later() timers and the hop's dive/pop timers live
// on the fake clock.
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

// A conversation page: conversation view + the composer anchor the
// mascots mount on. Rects are distinct per anchor so the hop module
// sees a real move (its coincident check needs |dx|>2 or |dy|>2).
function makeConversation(t, opts = {}) {
  const view = t.sandbox.document.createElement('div');
  view.setAttribute('data-testid', 'conversation-view');
  t.bodyEl.appendChild(view);
  const composer = t.sandbox.document.createElement('div');
  composer.setAttribute('data-testid', 'agent-input-box');
  composer.getBoundingClientRect = () => ({ left: 0, top: 700, width: 800, height: 120, right: 800, bottom: 820 });
  t.bodyEl.appendChild(composer);
  return { view, composer };
}

function addTakeover(t) {
  const tk = t.sandbox.document.createElement('div');
  tk.setAttribute('data-testid', 'interaction-takeover-card');
  tk.getBoundingClientRect = () => ({ left: 0, top: 100, width: 800, height: 200, right: 800, bottom: 300 });
  t.bodyEl.appendChild(tk);
  return tk;
}

// Fire the adapter's DOM observer the way a real DOM mutation would:
// the fake MutationObserver never fires on its own.
function fireObserver(t) {
  const ob = t.mascotsObserver();
  assert.ok(ob, 'mascots observer must be armed');
  ob.cb();
}

async function enableViaObserver(t) {
  fireObserver(t);
  await flushAsync(t);
}

// ---------------------------------------------------------------- off by default? NO — on by default
// 1. No composer yet: nothing mounted, but the adapter is installed
//    and the observer is armed (bundles run before React renders).
{
  const t = makeSandbox();
  assert.equal(t.mascots().__installed, true, 'adapter public API must exist even with no composer');
  assert.equal(t.probe().installed, true);
  assert.equal(t.probe().enabled, true, 'mascots ship ENABLED by default (upstream preset crab)');
  assert.equal(t.probe().mascot, 'crab');
  assert.equal(t.probe().mounted, false, 'no composer: no rig must be mounted');
  assert.equal(t.stageEl(), null, 'no composer: no stage must exist');
  assert.equal(t.stageCss(), null, 'no composer: no stage CSS must be injected');
  assert.equal(t.hopCss(), null, 'no composer: no hop CSS must be injected');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-has-crab'), null, 'no composer: no has-crab attr');
  assert.equal(t.probe().guard, true, 'reduced-motion guard global must be installed');
  assert.equal(t.probe().hop, true, 'hop module global must be installed');
  assert.equal(t.probe().rig, true, 'rig module global must be installed (mounts nothing while off-anchor)');
  assert.equal(t.probe().octopath, 'deferred', 'octopath stage must stay deferred');
  assert.equal(t.sandbox.__agOctopathTavernAtlas, undefined, 'no tavern atlas global');
  assert.equal(t.probe().observer, true, 'DOM observer must be armed while down');
  assert.equal(t.clock.pendingIntervals(), 0, 'no composer: no heartbeat interval');
}

// 2. Composer appears later: the observer mounts the stage on it
//    (the real path — bundles run before React renders).
{
  const t = makeSandbox();
  const { composer } = makeConversation(t);
  await enableViaObserver(t);
  assert.equal(t.probe().mounted, true, 'composer present: rig must be mounted');
  assert.equal(t.probe().anchor, 'composer', 'stage must anchor to the composer');
  assert.equal(t.probe().anchorTestId, 'agent-input-box');
  assert.ok(t.stageEl(), 'stage div must exist');
  assert.equal(t.stageEl().parentNode, composer, 'stage must be a child of the composer');
  assert.equal(composer.getAttribute('data-ag-cs-crab-anchor'), 'composer', 'composer must carry the anchor attr');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-has-crab'), '1', 'html must carry has-crab');
  assert.ok(t.stageCss(), 'stage CSS must be injected');
  assert.ok(t.hopCss(), 'hop CSS must be injected by the hop module');
  assert.equal(t.probe().actors, 2, 'crab preset: cat + clawd actors');
  assert.equal(t.probe().actorIds.join(','), 'cat,clawd', 'roster order k -> c (upstream mount order)');
  assert.equal(t.probe().minis, 0, 'crab preset: no mini pile');
  assert.equal(t.actorCanvases().length, 2, 'two actor canvases');
  assert.equal(t.probe().canvasSize, '96x84', 'actor canvas 96x84 at DPR 1');
  assert.equal(t.probe().heartbeatMs, 100, 'heartbeat must tick at 100 ms');
  assert.equal(t.probe().heartbeatPaused, false, 'heartbeat must run while visible');
  assert.equal(t.probe().vramReclaimed, false, 'VRAM must be live while visible');
  assert.equal(t.clock.pendingIntervals(), 1, 'exactly one heartbeat interval');
  assert.equal(t.probe().reducedMotion, false, 'no reduced motion by default');
  assert.equal(t.probe().hopMode, 'full', 'hop profile full at motionLevel ultra');
  assert.equal(t.probe().dozing, false, 'not dozing at mount');
}

// 3. Mount at load: composer already in the DOM when the bundles run.
{
  const t = makeSandbox({
    preDom: ({ document, bodyEl }) => {
      const composer = document.createElement('div');
      composer.setAttribute('data-testid', 'agent-input-box');
      composer.getBoundingClientRect = () => ({ left: 0, top: 700, width: 800, height: 120, right: 800, bottom: 820 });
      bodyEl.appendChild(composer);
    },
  });
  assert.equal(t.probe().mounted, true, 'composer at load: must mount without waiting for the observer');
  assert.equal(t.probe().anchor, 'composer');
  assert.equal(t.actorCanvases().length, 2);
}

// ---------------------------------------------------------------- gating
// 4. setEnabled(false) unmounts everything; setEnabled(true) mounts again.
{
  const t = makeSandbox();
  const { composer } = makeConversation(t);
  await enableViaObserver(t);
  assert.equal(t.probe().mounted, true);
  assert.equal(t.mascots().setEnabled(false), false, 'setEnabled(false) must unmount');
  assert.equal(t.storage.getItem('ag_prism_mascot'), 'false', 'setEnabled must persist the flag');
  assert.equal(t.prism().getConfig().mascot, 'off', 'setEnabled(false) must mirror into the shared config');
  assert.equal(t.probe().mounted, false, 'disabled: rig must be gone');
  assert.equal(t.stageEl(), null, 'disabled: stage must be gone');
  assert.equal(t.stageCss(), null, 'disabled: stage CSS must be gone');
  assert.equal(t.hopCss(), null, 'disabled: hop CSS must be gone');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-has-crab'), null, 'disabled: has-crab attr must be gone');
  assert.equal(composer.getAttribute('data-ag-cs-crab-anchor'), null, 'disabled: anchor attr must be gone');
  assert.equal(t.clock.pendingIntervals(), 0, 'disabled: heartbeat interval must be cleared');
  assert.equal(t.mascots().setEnabled(true), true, 'setEnabled(true) must mount again');
  assert.equal(t.storage.getItem('ag_prism_mascot'), 'true');
  assert.equal(t.prism().getConfig().mascot, 'crab', 'setEnabled(true) must mirror back to crab');
  assert.equal(t.probe().mounted, true, 're-enabled: rig must be back');
  assert.equal(t.probe().actors, 2);
}

// 5. Slice-A kill-switch kills the mascots too (install returns
//    before arming the observer, so there is no observer to fire).
{
  const t = makeSandbox({ agPrismFlag: false });
  makeConversation(t);
  await flushAsync(t);
  assert.equal(t.probe().killed, true, 'kill-switch: mascots must report killed');
  assert.equal(t.probe().installed, false, 'kill-switch: adapter must not install');
  assert.equal(t.probe().enabled, false);
  assert.equal(t.probe().mounted, false, 'kill-switch: nothing must mount');
  assert.equal(t.probe().observer, false, 'kill-switch: no observer must be armed');
  assert.equal(t.stageEl(), null);
  assert.equal(t.prism(), undefined, 'kill-switch: slice A itself must not install');
}

// 6. localStorage flag 'false' disables even with config 'crab'.
{
  const t = makeSandbox({ storageInit: { ag_prism_mascot: 'false' } });
  makeConversation(t);
  fireObserver(t);
  await flushAsync(t);
  assert.equal(t.probe().enabled, false, 'explicit flag false must win over the config');
  assert.equal(t.probe().mounted, false);
  assert.equal(t.prism().getConfig().mascot, 'off', 'explicit flag false must mirror into the config');
}

// ---------------------------------------------------------------- presets
// 7. setMascot changes the roster live: quad -> 4 actors, minis ->
//    mini pile, dual normalises to crab, bogus is rejected, off unmounts.
{
  const t = makeSandbox();
  makeConversation(t);
  await enableViaObserver(t);
  assert.equal(t.mascots().setMascot('quad'), true, 'setMascot(quad) must apply');
  assert.equal(t.prism().getConfig().mascot, 'quad');
  assert.equal(t.probe().actors, 4, 'quad preset: 4 actors');
  assert.equal(t.probe().actorIds.join(','), 'cat,clawd,dragon,whale');
  assert.equal(t.actorCanvases().length, 4);
  assert.equal(t.mascots().setMascot('minis'), true, 'setMascot(minis) must apply');
  assert.equal(t.probe().actors, 2, 'minis preset: 2 main actors');
  assert.equal(t.probe().minis, 3, 'minis preset: 3 mini crabs');
  assert.equal(t.miniCanvases().length, 3, 'three mini canvases');
  assert.equal(t.miniCanvases()[0].width, 40, 'mini canvas 40 wide');
  assert.equal(t.miniCanvases()[0].height, 32, 'mini canvas 32 high');
  assert.equal(t.mascots().setMascot('dual'), true, 'setMascot(dual) must apply');
  assert.equal(t.prism().getConfig().mascot, 'crab', 'dual normalises to crab (upstream)');
  assert.equal(t.probe().actors, 2);
  assert.equal(t.probe().minis, 0);
  assert.equal(t.mascots().setMascot('bogus'), false, 'invalid preset must be rejected');
  assert.equal(t.prism().getConfig().mascot, 'crab', 'invalid preset must not change the config');
  assert.equal(t.probe().mounted, true, 'invalid preset must leave the rig mounted');
  assert.equal(t.mascots().setMascot('r:c1,k1+m'), true, 'r: custom spec must apply');
  assert.equal(t.probe().actors, 2, 'r:c1,k1+m: 2 main actors');
  assert.equal(t.probe().minis, 3, 'r:c1,k1+m: mini pile on');
  assert.equal(t.mascots().setMascot('off'), false, 'setMascot(off) must unmount');
  assert.equal(t.probe().mounted, false, 'mascot off: rig must be gone');
  assert.equal(t.stageEl(), null);
}

// ---------------------------------------------------------------- perf: DPR cap
// 8. DPR cap 2: at devicePixelRatio 2 the canvases are 192x168; in a
//    perf mode (performance|eco) the cap drops to 1 (96x84).
{
  const t = makeSandbox({ devicePixelRatio: 2 });
  makeConversation(t);
  await enableViaObserver(t);
  assert.equal(t.probe().canvasSize, '192x168', 'DPR 2: canvas must be 192x168 (cap 2)');
  const t2 = makeSandbox({
    devicePixelRatio: 2,
    storageInit: { ag_prism_config: JSON.stringify({ performanceMode: 'performance' }) },
  });
  makeConversation(t2);
  await enableViaObserver(t2);
  assert.equal(t2.htmlEl.getAttribute('data-ag-cs-perf-mode'), 'performance', 'persisted perf mode must reach the attr');
  assert.equal(t2.probe().canvasSize, '96x84', 'perf mode: DPR cap must drop to 1');
}

// ---------------------------------------------------------------- perf: heartbeat pause + VRAM reclaim
// 9. Hiding the document pauses the heartbeat AND reclaims VRAM
//    (canvas.width reset to 0); showing it again restores both.
{
  const t = makeSandbox();
  makeConversation(t);
  await enableViaObserver(t);
  assert.equal(t.clock.pendingIntervals(), 1, 'visible: heartbeat must run');
  assert.equal(t.actorCanvases()[0].width, 96, 'visible: canvas must be 96 wide');
  t.sandbox.document.hidden = true;
  t.sandbox.document.visibilityState = 'hidden';
  t.dispatchDoc('visibilitychange');
  assert.equal(t.clock.pendingIntervals(), 0, 'hidden: heartbeat interval must be cleared');
  assert.equal(t.actorCanvases()[0].width, 0, 'hidden: VRAM reclaim must zero the canvas width');
  assert.equal(t.actorCanvases()[0].height, 0, 'hidden: VRAM reclaim must zero the canvas height');
  assert.equal(t.probe().heartbeatPaused, true, 'hidden: probe must report the heartbeat paused');
  assert.equal(t.probe().vramReclaimed, true, 'hidden: probe must report VRAM reclaimed');
  assert.equal(t.probe().heartbeatMs, 0, 'hidden: heartbeat interval ms must be 0');
  t.sandbox.document.hidden = false;
  t.sandbox.document.visibilityState = 'visible';
  t.dispatchDoc('visibilitychange');
  assert.equal(t.clock.pendingIntervals(), 1, 'visible again: heartbeat must resume');
  assert.equal(t.actorCanvases()[0].width, 96, 'visible again: VRAM must be restored');
  assert.equal(t.probe().heartbeatPaused, false, 'visible again: probe must report running');
  assert.equal(t.probe().vramReclaimed, false, 'visible again: probe must report VRAM live');
}

// 10. Window blur pauses the heartbeat (no VRAM reclaim — blur is
//     not a VRAM-sleep state); focus resumes it.
{
  const t = makeSandbox();
  makeConversation(t);
  await enableViaObserver(t);
  assert.equal(t.clock.pendingIntervals(), 1);
  t.dispatchWin('blur');
  assert.equal(t.clock.pendingIntervals(), 0, 'blurred: heartbeat interval must be cleared');
  assert.equal(t.actorCanvases()[0].width, 96, 'blurred: canvases must NOT be zeroed (blur is not VRAM sleep)');
  assert.equal(t.probe().heartbeatPaused, true, 'blurred: probe must report the heartbeat paused');
  t.dispatchWin('focus');
  assert.equal(t.clock.pendingIntervals(), 1, 'focused: heartbeat must resume');
  assert.equal(t.probe().heartbeatPaused, false);
}

// ---------------------------------------------------------------- reduced motion
// 11. motionLevel 'off' forces reduced motion: the guard reports it,
//     the heartbeat pauses, the hop profile is off (no hop — the
//     transfer commits directly). motionLevel 'subtle' gives the
//     subtle hop profile instead.
{
  const t = makeSandbox();
  makeConversation(t);
  await enableViaObserver(t);
  assert.equal(t.clock.pendingIntervals(), 1, 'ultra: heartbeat must run');
  t.prism().setConfig({ motionLevel: 'off' });
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-motion'), 'off', 'config must set the motion attr');
  assert.equal(t.sandbox.__agPrismReducedMotion(), true, 'guard must report reduced motion at motionLevel off');
  assert.equal(t.probe().reducedMotion, true, 'probe must report reduced motion');
  assert.equal(t.clock.pendingIntervals(), 0, 'motion off: heartbeat must pause');
  assert.equal(t.probe().hopMode, 'off', 'motion off: hop profile must be off');
  assert.equal(t.probe().hopEnabled, false, 'motion off: hop must be disabled');
  t.prism().setConfig({ motionLevel: 'subtle' });
  assert.equal(t.sandbox.__agPrismReducedMotion(), false, 'guard must clear at motionLevel subtle');
  assert.equal(t.probe().reducedMotion, false);
  assert.equal(t.clock.pendingIntervals(), 1, 'subtle: heartbeat must resume');
  assert.equal(t.probe().hopMode, 'subtle', 'subtle: hop profile must be subtle (140/170 ms)');
  assert.equal(t.probe().hopEnabled, true);
  t.prism().setConfig({ motionLevel: 'ultra' });
  assert.equal(t.probe().hopMode, 'full', 'ultra: hop profile must be full again');
}

// 12. prefers-reduced-motion (system) also forces reduced motion,
//     and the guard's ignore flag wins over it.
{
  const t = makeSandbox({ reduceMotion: true });
  makeConversation(t);
  await enableViaObserver(t);
  assert.equal(t.sandbox.__agPrismReducedMotion(), true, 'system reduced motion must be reported');
  assert.equal(t.probe().reducedMotion, true);
  assert.equal(t.clock.pendingIntervals(), 0, 'system reduced motion: heartbeat must pause');
  assert.equal(t.sandbox.__agPrismApplyIgnoreReducedMotion(true), true, 'ignore-rm must apply');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-ignore-rm'), '1', 'ignore-rm attr must be set');
  assert.equal(t.sandbox.__agPrismReducedMotion(), false, 'ignore-rm must beat the system setting');
  assert.equal(t.probe().reducedMotion, false, 'probe must follow the guard after ignore-rm');
  assert.equal(t.clock.pendingIntervals(), 1, 'ignore-rm: heartbeat must resume');
  assert.equal(t.sandbox.__agPrismApplyIgnoreReducedMotion(false), false, 'ignore-rm must clear');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-ignore-rm'), null, 'ignore-rm attr must be removed');
  assert.equal(t.sandbox.__agPrismReducedMotion(), true, 'clearing ignore-rm must restore system reduced motion');
}

// ---------------------------------------------------------------- hop transfer
// 13. Takeover card appears: the stage hops composer -> takeover
//     (dive-out -> commit -> pop-in); when it goes away, it hops back.
{
  const t = makeSandbox();
  const { composer } = makeConversation(t);
  await enableViaObserver(t);
  assert.equal(t.probe().anchor, 'composer');
  const tk = addTakeover(t);
  fireObserver(t);
  await flushAsync(t);
  assert.equal(t.probe().anchor, 'queued', 'takeover present: stage must hop to the takeover card');
  assert.equal(t.stageEl().parentNode, tk, 'stage must be a child of the takeover card');
  assert.equal(tk.getAttribute('data-ag-cs-crab-anchor'), 'queued', 'takeover must carry the queued anchor attr');
  assert.equal(composer.getAttribute('data-ag-cs-crab-anchor'), null, 'composer anchor attr must be cleared');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-has-crab'), '1', 'has-crab must stay set across the hop');
  assert.equal(t.probe().mounted, true, 'hop must not remount the rig');
  assert.equal(t.clock.pendingIntervals(), 1, 'hop must not stop the heartbeat');
  tk.remove();
  fireObserver(t);
  await flushAsync(t);
  assert.equal(t.probe().anchor, 'composer', 'takeover gone: stage must hop back to the composer');
  assert.equal(t.stageEl().parentNode, composer, 'stage must be back on the composer');
  assert.equal(composer.getAttribute('data-ag-cs-crab-anchor'), 'composer');
}

// 14. With motion off, the same transfer commits directly (no hop):
//     the hop module reports motion-disabled and the adapter commits.
{
  const t = makeSandbox();
  const { composer } = makeConversation(t);
  await enableViaObserver(t);
  t.prism().setConfig({ motionLevel: 'off' });
  const tk = addTakeover(t);
  fireObserver(t);
  await flushAsync(t);
  assert.equal(t.probe().anchor, 'queued', 'motion off: stage must still move, by direct commit');
  assert.equal(t.stageEl().parentNode, tk);
  assert.equal(t.hop().getTransitionState().active, false, 'motion off: no hop transition must be active');
  tk.remove();
  fireObserver(t);
  await flushAsync(t);
  assert.equal(t.probe().anchor, 'composer');
  assert.equal(t.stageEl().parentNode, composer);
}

// ---------------------------------------------------------------- lifecycle
// 15. Idempotent re-run: re-running the bundle keeps exactly one
//     stage, one rig, one heartbeat interval.
{
  const t = makeSandbox();
  makeConversation(t);
  await enableViaObserver(t);
  const stageBefore = t.stageEl();
  t.rerunMascots();
  assert.equal(t.stageEl(), stageBefore, 're-run: the same stage must survive');
  assert.equal(t.sandbox.document.querySelectorAll('.ag-cs-dual-stage').length, 1, 're-run: exactly one stage');
  assert.equal(t.clock.pendingIntervals(), 1, 're-run: exactly one heartbeat interval');
  assert.equal(t.probe().mounted, true);
  assert.equal(t.probe().actors, 2);
}

// 16. destroy() removes the stage, CSS, attrs and heartbeat — and
//     install() mounts again. Module globals stay loaded (fork
//     convention, as with the picker/vial).
{
  const t = makeSandbox();
  const { composer } = makeConversation(t);
  await enableViaObserver(t);
  assert.equal(t.probe().mounted, true);
  t.mascots().destroy();
  assert.equal(t.probe().installed, false, 'destroy: adapter must report uninstalled');
  assert.equal(t.probe().mounted, false, 'destroy: rig must be gone');
  assert.equal(t.stageEl(), null, 'destroy: stage must be gone');
  assert.equal(t.stageCss(), null, 'destroy: stage CSS must be gone');
  assert.equal(t.hopCss(), null, 'destroy: hop CSS must be gone');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-has-crab'), null, 'destroy: has-crab attr must be gone');
  assert.equal(composer.getAttribute('data-ag-cs-crab-anchor'), null, 'destroy: anchor attr must be gone');
  assert.equal(t.clock.pendingIntervals(), 0, 'destroy: heartbeat interval must be cleared');
  assert.equal(t.sandbox.document.querySelectorAll('canvas.ag-v2-mascot-canvas').length, 0, 'destroy: no actor canvases');
  assert.ok(t.rig(), 'destroy: rig module global stays loaded (fork convention)');
  assert.ok(t.hop(), 'destroy: hop module global stays loaded');
  assert.ok(t.guard(), 'destroy: guard module global stays loaded');
  assert.equal(t.mascots().install(), true, 'install() must work after destroy()');
  assert.equal(t.probe().installed, true);
  assert.equal(t.probe().mounted, true, 'install: rig must mount again');
  assert.equal(t.probe().actors, 2);
}

// 17. Anchor loss disposes the rig; a fresh mount follows when the
//     composer reappears (navigation away and back).
{
  const t = makeSandbox();
  const { composer } = makeConversation(t);
  await enableViaObserver(t);
  assert.equal(t.probe().mounted, true);
  composer.remove();
  fireObserver(t);
  await flushAsync(t);
  assert.equal(t.probe().mounted, false, 'anchor gone: rig must be disposed');
  assert.equal(t.stageEl(), null, 'anchor gone: stage must be gone');
  assert.equal(t.clock.pendingIntervals(), 0, 'anchor gone: heartbeat must stop');
  const again = makeConversation(t);
  /* The recovery throttle allows one attempt per second while down:
   * the dispose above ran on this second's attempt, so wait it out
   * (real time) before driving the observer again. */
  await new Promise((r) => setTimeout(r, 1100));
  fireObserver(t);
  await flushAsync(t);
  assert.equal(t.probe().mounted, true, 'anchor back: rig must mount fresh');
  assert.equal(t.stageEl().parentNode, again.composer, 'fresh mount must attach to the new composer');
  assert.equal(t.probe().actors, 2);
}

console.log('test_prism_mascots.mjs: OK');
