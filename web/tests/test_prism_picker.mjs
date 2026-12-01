// test_prism_picker.mjs — node harness for the Prism 2D model picker slice (B).
//
// web/src/patches/prism-picker/*: vendored 2D picker (model-catalog,
// host-bridge, orch-live-badge, periodic-2d-style/view/sync/picker) +
// fork adapter (gating default OFF, touch_model_menu suspend/resume,
// probe().hostContext) + public API. Slice A (prism.js) provides the
// data-ag-cs-* attrs + __agPrism.getState().cfg the picker reads; the
// touch_model_menu bundle provides the patch the picker suspends.
//
// Run: node web/tests/test_prism_picker.mjs
// (also driven by web/tests/test_prism_picker.py)
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const WEB = new URL('..', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, WEB), 'utf8');

const TOUCH_FRAGS = [
  'src/patches/touch_model_menu/config.js',
  'src/patches/touch_model_menu/state.js',
  'src/patches/touch_model_menu/detect.js',
  'src/patches/touch_model_menu/synth.js',
  'src/patches/touch_model_menu/open.js',
  'src/patches/touch_model_menu/register.js',
  'src/patches/touch_model_menu/scan.js',
  'src/patches/touch_model_menu/install.js',
  'src/patches/touch_model_menu/public-api.js',
];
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
const PICKER_FRAGS = [
  'src/patches/prism-picker/model-catalog.js',
  'src/patches/prism-picker/host-bridge.js',
  'src/patches/prism-picker/orch-live-badge.js',
  'src/patches/prism-picker/periodic-2d-style.js',
  'src/patches/prism-picker/periodic-2d-view.js',
  'src/patches/prism-picker/periodic-2d-sync.js',
  'src/patches/prism-picker/periodic-2d-picker.js',
  'src/patches/prism-picker/adapter.js',
  'src/patches/prism-picker/public-api.js',
];
const TOUCH_SRC = TOUCH_FRAGS.map(read).join('\n');
const PRISM_SRC = PRISM_FRAGS.map(read).join('\n');
const PICKER_SRC = PICKER_FRAGS.map(read).join('\n');

// ---------------------------------------------------------------- fake DOM
// Small selector engine: comma groups, descendant chains, and simple
// compounds (tag, #id, .class, [attr], [attr="v"]) — everything the
// vendored picker, the bridge, and touch_model_menu query for.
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
  return {
    _props: props,
    setProperty(k, v) { props[k] = String(v); },
    removeProperty(k) { delete props[k]; },
    getPropertyValue(k) { return props[k] || ''; },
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
    _children: [],
    _attrs: attrs,
    _listeners: listeners,
    _text: '',
    _clicked: 0,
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
    get clientWidth() { return 200; },
    get clientHeight() { return 24; },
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
  constructor(cb) { this.cb = cb; FakeMutationObserver.created.push(this); }
  observe(target, opts) { FakeMutationObserver.observed.push({ target, opts }); }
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

function makeSandbox(opts = {}) {
  const { agPrismFlag, storageInit = {}, bodyClasses = [] } = opts;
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
    createElement: (tag) => fakeEl(tag),
    createElementNS: (ns, tag) => fakeEl(tag, { namespaceURI: ns }),
    getElementById: (id) => {
      const walk = (el) => {
        if (el.getAttribute('id') === id) return el;
        for (const c of el._children) {
          const hit = walk(c);
          if (hit) return hit;
        }
        return null;
      };
      return walk(htmlEl);
    },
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
    document,
    localStorage: storage,
    navigator: { maxTouchPoints: 1 },
    matchMedia: () => ({
      matches: false, media: '',
      addEventListener() {}, removeEventListener() {},
    }),
    setTimeout: (...a) => clock.setTimeout(...a),
    clearTimeout: (...a) => clock.clearTimeout(...a),
    setInterval: (...a) => clock.setInterval(...a),
    clearInterval: (...a) => clock.clearInterval(...a),
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    getComputedStyle: () => ({ backgroundColor: 'rgb(11, 11, 14)' }),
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
  // Real page order: touch_model_menu -> prism (slice A) -> prism-picker.
  runBundle(TOUCH_SRC, 'touch_model_menu.js');
  runBundle(PRISM_SRC, 'prism.js');
  runBundle(PICKER_SRC, 'prism-picker.js');
  return {
    sandbox, htmlEl, bodyEl, headEl, docListeners, storage, clock,
    picker: () => sandbox.__agPrismPicker,
    prism: () => sandbox.__agPrism,
    touchMenu: () => sandbox.__agTouchModelMenu,
    probe: () => sandbox.__agPrismPicker.probe(),
    styleEl: () => document.getElementById('ag-prism-periodic-picker-css'),
    rootEl: () => document.getElementById('ag-prism-periodic-picker-root'),
    rerunPicker: () => runBundle(PICKER_SRC, 'prism-picker.js'),
    rerunAll: () => {
      runBundle(TOUCH_SRC, 'touch_model_menu.js');
      runBundle(PRISM_SRC, 'prism.js');
      runBundle(PICKER_SRC, 'prism-picker.js');
    },
  };
}

function makeTrigger(t, label) {
  const btn = t.sandbox.document.createElement('button');
  btn.setAttribute('data-testid', 'model-selector-trigger');
  btn.setAttribute('aria-label', label);
  btn.textContent = label;
  t.bodyEl.appendChild(btn);
  return btn;
}

function makeNativePanel(t, labels) {
  const panel = t.sandbox.document.createElement('div');
  panel.setAttribute('data-testid', 'model-selector-panel');
  const items = labels.map((label) => {
    const item = t.sandbox.document.createElement('button');
    item.setAttribute('role', 'menuitem');
    item.setAttribute('data-testid', 'model-selector-item');
    item.textContent = label;
    panel.appendChild(item);
    return item;
  });
  t.bodyEl.appendChild(panel);
  return { panel, items };
}

// Mock host in the shape the fork's own model provider exposes through
// the React fiber (see adapter.js): modelOptions + the
// setModelConfigByLabelForConversation commit function.
function makeMockHost(t, labels, selectedLabel) {
  const calls = [];
  const modelOptions = labels.map((label) => ({ label, modelId: '' }));
  const mock = {
    modelOptions,
    selectedModel: { label: selectedLabel, modelId: '' },
    conversationId: 'conv-1',
    setModelConfigByLabelForConversation: (label, conversationId, flag) => {
      calls.push([label, conversationId, flag]);
    },
  };
  t.sandbox.__agPeriodicMockHost = mock;
  return { mock, calls };
}

// ---------------------------------------------------------------- off by default
// 1. Picker off by default: zero injection, touch_model_menu untouched.
{
  const t = makeSandbox();
  makeTrigger(t, 'Gemini 3 Pro');
  assert.equal(t.picker().__installed, true, 'adapter public API must exist even when off');
  assert.equal(t.probe().installed, true);
  assert.equal(t.probe().enabled, false, 'picker must ship DISABLED by default');
  assert.equal(t.probe().picker, 'off');
  assert.equal(t.probe().mounted, false);
  assert.equal(t.styleEl(), null, 'off: no picker CSS must be injected');
  assert.equal(t.rootEl(), null, 'off: no picker root must exist');
  assert.equal(t.htmlEl.getAttribute('data-ag-prism-periodic-picker'), null, 'off: no picker marker attr');
  assert.equal(t.sandbox.__agPrismPeriodicPicker, undefined, 'off: no controller global');
  assert.equal(t.sandbox.document.querySelectorAll('.ag-pp-mini-keycap').length, 0, 'off: no keycap glyphs');
  assert.equal(t.touchMenu().probe().installed, true);
  assert.equal(t.touchMenu().probe().suspended, false, 'off: touch_model_menu must NOT be suspended');
  assert.equal(t.touchMenu().probe().rows, 0, 'off: touch_model_menu must register no rows');
  assert.equal(t.probe().hostContext, 'none', 'no open panel + no trigger fiber = no host context');
  assert.equal(t.probe().catalog, true, 'catalog must load even when off');
  assert.equal(t.probe().bridge, true, 'bridge must load even when off');
  assert.equal(t.probe().factory, true, 'picker factory must load even when off');
}

// ---------------------------------------------------------------- enable paths
// 2. localStorage ag_prism_picker='true' mounts at load: CSS + marker +
//    controller + touch_model_menu suspended.
{
  const t = makeSandbox({ storageInit: { ag_prism_picker: 'true' } });
  // 'Gemini Carbon' (not 'Gemini 3 Pro'): only labels the catalog
  // recognises get a keycap — element-named or aux-known ones.
  const trigger = makeTrigger(t, 'Gemini Carbon');
  // The trigger was added after mount; syncBadges runs on the mount-time
  // trigger set, so re-sync to decorate this one.
  t.picker().sync();
  assert.equal(t.probe().enabled, true);
  assert.equal(t.probe().mounted, true);
  assert.equal(t.probe().status, 'active');
  assert.ok(t.styleEl(), 'enabled: picker CSS must be injected');
  assert.ok(t.styleEl().textContent.includes('#ag-prism-periodic-picker-root'), 'picker CSS must target the grid root');
  assert.equal(t.htmlEl.getAttribute('data-ag-prism-periodic-picker'), '1', 'enabled: marker attr must be set');
  assert.equal(typeof t.sandbox.__agPrismPeriodicPicker.getStatus, 'function');
  assert.equal(t.sandbox.__agPrismPeriodicPicker.getStatus().mode, 'on');
  assert.equal(t.touchMenu().probe().suspended, true, 'enabled: touch_model_menu must be suspended');
  assert.equal(t.touchMenu().probe().rows, 0, 'enabled: no touch rows may register');
  // The trigger carries a mini keycap glyph once badges sync.
  t.clock.flush();
  assert.equal(t.sandbox.document.querySelectorAll('.ag-pp-mini-keycap').length, 1, 'enabled: trigger must get a keycap glyph');
  void trigger;
}
// 3. setEnabled(true/false) toggles at runtime + persists + resumes.
{
  const t = makeSandbox();
  makeTrigger(t, 'Gemini 3 Pro');
  assert.equal(t.picker().setEnabled(true), true, 'setEnabled(true) must mount');
  assert.equal(t.probe().mounted, true);
  assert.equal(t.storage.getItem('ag_prism_picker'), 'true', 'setEnabled must persist the flag');
  assert.equal(t.prism().getConfig().picker, 'on', 'setEnabled must mirror into the shared config');
  assert.equal(t.touchMenu().probe().suspended, true);
  assert.equal(t.picker().setEnabled(false), false, 'setEnabled(false) must unmount');
  assert.equal(t.probe().mounted, false);
  assert.equal(t.styleEl(), null, 'disabled: picker CSS must be removed');
  assert.equal(t.rootEl(), null, 'disabled: picker root must be removed');
  assert.equal(t.htmlEl.getAttribute('data-ag-prism-periodic-picker'), null, 'disabled: marker attr must be removed');
  assert.equal(t.sandbox.__agPrismPeriodicPicker, undefined, 'disabled: controller global must go');
  assert.equal(t.storage.getItem('ag_prism_picker'), 'false');
  assert.equal(t.prism().getConfig().picker, 'off');
  assert.equal(t.touchMenu().probe().suspended, false, 'disabled: touch_model_menu must resume');
  assert.equal(t.sandbox.document.querySelectorAll('.ag-pp-mini-keycap').length, 0, 'disabled: keycaps must be removed');
}
// 4. setConfig({picker:'on'}) via slice A mounts (cross-bundle sync).
{
  const t = makeSandbox();
  makeTrigger(t, 'Gemini 3 Pro');
  t.prism().setConfig({ picker: 'on' });
  assert.equal(t.probe().mounted, true, 'slice-A setConfig picker on must mount the picker');
  assert.equal(t.touchMenu().probe().suspended, true);
  t.prism().setConfig({ picker: 'bogus' });
  assert.equal(t.probe().mounted, true, 'invalid picker value must be dropped, current kept');
  t.prism().setConfig({ picker: 'off' });
  assert.equal(t.probe().mounted, false, 'slice-A setConfig picker off must unmount');
  assert.equal(t.touchMenu().probe().suspended, false);
}

// ---------------------------------------------------------------- commit paths
// 5. DOM fallback (the fork-bound commit): no fiber, no mock — the bridge
//    reads the native panel and clicks the item by exact label.
{
  const t = makeSandbox({ storageInit: { ag_prism_picker: 'true' } });
  const trigger = makeTrigger(t, 'Gemini 3 Pro');
  const { items } = makeNativePanel(t, ['Gemini 2.5 Flash', 'Gemini 3 Pro', 'Claude Sonnet 4.5']);
  const br = t.sandbox.__agPeriodicHostBridge;
  const ctx = br.readHostModelContext(trigger, t.sandbox, t.sandbox.document);
  assert.ok(ctx, 'bridge must read a host context from the native panel');
  assert.equal(ctx._isDomMenuCtx, true, 'without fiber the context must be the DOM-menu one');
  assert.equal(ctx.modelOptions.length, 3);
  assert.equal(t.probe().hostContext, 'dom', 'probe must report the DOM commit path');
  const ok = br.commitModelOption(ctx, { label: 'Gemini 2.5 Flash' }, t.sandbox.document);
  assert.equal(ok, true, 'DOM-fallback commit must succeed');
  assert.equal(items[0]._clicked, 1, 'commit must click the native menu item by exact label');
  assert.equal(items[1]._clicked, 0, 'commit must not click other items');
  assert.equal(items[2]._clicked, 0);
}
// 6. Fiber-shaped mock (the fork's provider function): commit calls
//    setModelConfigByLabelForConversation(label, conversationId, true).
{
  const t = makeSandbox({ storageInit: { ag_prism_picker: 'true' } });
  const trigger = makeTrigger(t, 'Gemini 3 Pro');
  const { calls } = makeMockHost(t, ['Gemini 2.5 Flash', 'Gemini 3 Pro'], 'Gemini 3 Pro');
  const br = t.sandbox.__agPeriodicHostBridge;
  const ctx = br.readHostModelContext(trigger, t.sandbox, t.sandbox.document);
  assert.equal(typeof ctx.setModelConfigByLabelForConversation, 'function');
  assert.equal(t.probe().hostContext, 'mock', 'probe must report the mock host in tests');
  const ok = br.commitModelOption(ctx, { label: 'Gemini 2.5 Flash' }, t.sandbox.document);
  assert.equal(ok, true, 'fiber-path commit must succeed');
  assert.deepEqual(calls, [['Gemini 2.5 Flash', 'conv-1', true]], 'commit must call the provider fn with (label, conversationId, true)');
}

// ---------------------------------------------------------------- catalog
// 7. Catalog maps a known label to a slot; real fork labels stay aux-only.
{
  const t = makeSandbox();
  const cat = t.sandbox.__agPeriodicModelCatalog;
  assert.equal(typeof cat.parseElementModelLabel, 'function');
  assert.equal(typeof cat.matchGoogleElementModels, 'function');
  assert.equal(typeof cat.classifyNonElementOption, 'function');
  const carbon = cat.parseElementModelLabel({ label: 'Gemini Carbon' });
  assert.ok(carbon, 'Gemini Carbon must parse');
  assert.equal(carbon.slotZ, 6, 'Gemini Carbon must map to slot Z=6');
  assert.equal(carbon.symbol, 'C');
  const iron = cat.parseElementModelLabel('Gemini Iron');
  assert.equal(iron.slotZ, 26, 'Gemini Iron must map to slot Z=26');
  const els = cat.matchGoogleElementModels(
    [{ label: 'Gemini Carbon' }, { label: 'Gemini Iron' }, { label: 'Gemini 2.5 Flash' }],
    null,
  );
  assert.equal(els.length, 2, 'only element-named labels land in the periodic grid');
  assert.equal(els.byZ.get(6).symbol, 'C');
  const flash = cat.classifyNonElementOption({ label: 'Gemini 2.5 Flash' }, '');
  assert.equal(flash.groupKey, 'flash', 'Gemini 2.5 Flash must classify as aux flash');
  const sonnet = cat.classifyNonElementOption({ label: 'Claude Sonnet 4.5' }, '');
  assert.equal(sonnet.groupKey, 'claude-sonnet');
  // Honest gap: the fork's real runtime labels carry no element name.
  assert.equal(cat.parseElementModelLabel('Gemini 3 Pro'), null, 'Gemini 3 Pro has no element name — grid stays aux-only for real labels');
  assert.equal(cat.parseElementModelLabel({ label: 'Gemini 3 Pro' }), null);
}

// ---------------------------------------------------------------- open/close
// 8. open() mounts the 2D grid root; close(true) removes it.
{
  const t = makeSandbox({ storageInit: { ag_prism_picker: 'true' } });
  const trigger = makeTrigger(t, 'Gemini Carbon');
  makeMockHost(t, ['Gemini Carbon', 'Gemini Iron', 'Gemini 2.5 Flash', 'Claude Sonnet 4.5'], 'Gemini Carbon');
  assert.equal(t.picker().open(trigger), true, 'open(trigger) must succeed');
  const root = t.rootEl();
  assert.ok(root, 'open must mount #ag-prism-periodic-picker-root');
  assert.equal(root.getAttribute('data-open'), '1');
  assert.equal(t.probe().open, true);
  assert.equal(t.sandbox.__agPrismPeriodicPicker.getStatus().availableCount, 2, 'two element-named mock models must be available');
  assert.equal(t.sandbox.__agPrismPeriodicPicker.getStatus().selectedZ, 6, 'selected model Gemini Carbon must select Z=6');
  t.picker().close(true);
  assert.equal(t.rootEl(), null, 'close(true) must remove the grid root');
  assert.equal(t.probe().open, false);
  assert.ok(t.styleEl(), 'close must keep the picker CSS (only the grid goes)');
}

// ---------------------------------------------------------------- idempotency
// 9. Re-running the bundles is a no-op: one style element, still mounted.
{
  const t = makeSandbox({ storageInit: { ag_prism_picker: 'true' } });
  makeTrigger(t, 'Gemini 3 Pro');
  const el = t.styleEl();
  assert.ok(el);
  t.rerunAll();
  assert.equal(t.styleEl(), el, 're-run must not duplicate the picker CSS');
  assert.equal(t.probe().mounted, true);
  assert.equal(t.probe().installed, true);
  t.picker().sync();
  t.picker().sync();
  assert.equal(t.styleEl(), el, 'double sync must not duplicate the picker CSS');
}

// ---------------------------------------------------------------- teardown
// 10. destroy() removes owned DOM/CSS/globals and resumes touch_model_menu;
//     install() + setEnabled(true) brings it back.
{
  const t = makeSandbox({ storageInit: { ag_prism_picker: 'true' } });
  const trigger = makeTrigger(t, 'Gemini Carbon');
  makeMockHost(t, ['Gemini Carbon', 'Gemini 2.5 Flash'], 'Gemini Carbon');
  assert.equal(t.picker().open(trigger), true);
  t.clock.flush();
  assert.equal(t.sandbox.document.querySelectorAll('.ag-pp-mini-keycap').length, 1);
  t.picker().destroy();
  assert.equal(t.styleEl(), null, 'destroy must remove the picker CSS');
  assert.equal(t.rootEl(), null, 'destroy must remove the grid root');
  assert.equal(t.sandbox.document.querySelectorAll('.ag-pp-mini-keycap').length, 0, 'destroy must remove keycap glyphs');
  assert.equal(t.htmlEl.getAttribute('data-ag-prism-periodic-picker'), null, 'destroy must remove the marker attr');
  assert.equal(t.sandbox.__agPrismPeriodicPicker, undefined, 'destroy must delete the controller global');
  assert.equal(t.probe().installed, false);
  assert.equal(t.probe().mounted, false);
  assert.equal(t.touchMenu().probe().suspended, false, 'destroy must resume touch_model_menu');
  assert.equal(t.picker().install(), true, 'install after destroy must work');
  assert.equal(t.probe().installed, true);
  assert.equal(t.picker().setEnabled(true), true, 're-enable after destroy must mount');
  assert.equal(t.probe().mounted, true);
  assert.ok(t.styleEl(), 're-install must re-inject the CSS');
  assert.equal(t.touchMenu().probe().suspended, true);
}

// ---------------------------------------------------------------- kill-switch
// 11. Slice-A kill-switch also kills the picker, even when enabled.
{
  const t = makeSandbox({ agPrismFlag: false, storageInit: { ag_prism_picker: 'true' } });
  assert.equal(t.prism(), undefined, 'slice-A kill must leave no __agPrism');
  assert.equal(t.probe().killed, true);
  assert.equal(t.probe().enabled, false);
  assert.equal(t.probe().mounted, false);
  assert.equal(t.styleEl(), null);
  const u = makeSandbox({ storageInit: { ag_prism_enabled: 'false', ag_prism_picker: 'true' } });
  assert.equal(u.prism(), undefined);
  assert.equal(u.probe().killed, true);
  assert.equal(u.probe().mounted, false);
}

// ---------------------------------------------------------------- touch menu
// 12. touch_model_menu suspend()/resume() directly + probe field.
{
  const t = makeSandbox();
  assert.equal(t.touchMenu().probe().suspended, false);
  t.touchMenu().suspend();
  assert.equal(t.touchMenu().probe().suspended, true);
  t.touchMenu().suspend();
  assert.equal(t.touchMenu().probe().suspended, true, 'double suspend must be idempotent');
  t.touchMenu().resume();
  assert.equal(t.touchMenu().probe().suspended, false);
  t.touchMenu().resume();
  assert.equal(t.touchMenu().probe().suspended, false, 'double resume must be idempotent');
}

console.log('test_prism_picker.mjs: OK');
