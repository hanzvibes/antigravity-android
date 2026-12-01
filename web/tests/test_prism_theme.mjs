// test_prism_theme.mjs — node harness for the Prism theme-core slice (A).
//
// web/src/patches/prism/*: kill-switch, palette reimplementation,
// trimmed+flattened theme tokens, fork host-var shim, vendored
// crystal-prism-core.js, data-ag-cs-* attribute setter, loader with
// __prismCodeHash-style CSS reuse, __agPrism public API.
//
// Run: node web/tests/test_prism_theme.mjs
// (also driven by web/tests/test_prism_theme.py)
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
const PRISM_SRC = PRISM_FRAGS.map(read).join('\n');

// ---------------------------------------------------------------- fake DOM
class FakeClassList {
  constructor(classes = []) { this._set = new Set(classes); }
  contains(c) { return this._set.has(c); }
  add(c) { this._set.add(c); }
  remove(c) { this._set.delete(c); }
}

function fakeEl(name, extra = {}) {
  const attrs = {};
  const listeners = {};
  const el = {
    __name: name,
    tagName: (name || '').toUpperCase(),
    classList: new FakeClassList(extra.classes || []),
    style: {},
    dataset: {},
    parentNode: null,
    _children: [],
    _attrs: attrs,
    _listeners: listeners,
    getAttribute(k) { return k in attrs ? attrs[k] : null; },
    setAttribute(k, v) { attrs[k] = String(v); },
    hasAttribute(k) { return k in attrs; },
    removeAttribute(k) { delete attrs[k]; },
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    appendChild(child) {
      child.parentNode = el;
      el._children.push(child);
      return child;
    },
    removeChild(child) {
      const i = el._children.indexOf(child);
      if (i >= 0) el._children.splice(i, 1);
      child.parentNode = null;
      return child;
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 24 }),
  };
  // textContent with a write counter (hash-reuse test counts injections).
  let text = '';
  let writes = 0;
  Object.defineProperty(el, 'textContent', {
    get() { return text; },
    set(v) { text = String(v); writes++; },
  });
  Object.defineProperty(el, '_textWrites', { get() { return writes; } });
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

function makePrismSandbox(opts = {}) {
  const {
    agPrismFlag, storageInit = {}, bodyClasses = [], htmlClasses = [],
    withBody = true,
  } = opts;
  FakeMutationObserver.reset();
  const htmlEl = fakeEl('html', { classes: htmlClasses });
  const bodyEl = withBody ? fakeEl('body', { classes: bodyClasses }) : null;
  const headEl = fakeEl('head');
  const docListeners = {};
  const document = {
    documentElement: htmlEl,
    body: bodyEl,
    head: headEl,
    readyState: 'complete',
    createElement: (tag) => fakeEl(tag),
    getElementById: (id) => {
      const walk = (el) => {
        if (el.getAttribute('id') === id) return el;
        for (const c of el._children) {
          const hit = walk(c);
          if (hit) return hit;
        }
        return null;
      };
      return walk(headEl);
    },
    addEventListener: (type, fn) => { (docListeners[type] ||= []).push(fn); },
  };
  const storage = fakeStorage(storageInit);
  // window IS the vm global here (like a real WebView): the crystal core
  // UMD sets globalThis.__agCrystalPrismCore, and the fragments read it
  // back via window.__agCrystalPrismCore.
  const sandbox = {
    console,
    MutationObserver: FakeMutationObserver,
    document,
    localStorage: storage,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  if (agPrismFlag !== undefined) sandbox.__AG_PRISM__ = agPrismFlag;
  vm.createContext(sandbox);
  vm.runInContext('(function(){\n' + PRISM_SRC + '\n})();', sandbox, { filename: 'prism.js' });
  return {
    sandbox, htmlEl, bodyEl, headEl, docListeners, storage,
    prism: () => sandbox.__agPrism,
    probe: () => sandbox.__agPrism.probe(),
    styleEl: () => document.getElementById('ag-prism-theme-css'),
    rerun: () => vm.runInContext('(function(){\n' + PRISM_SRC + '\n})();', sandbox, { filename: 'prism.js' }),
  };
}

// ---------------------------------------------------------------- kill-switch
// 1. window.__AG_PRISM__ === false: zero injection, no namespace.
{
  const t = makePrismSandbox({ agPrismFlag: false });
  assert.equal(t.prism(), undefined, 'killed bundle must not define __agPrism');
  assert.equal(t.styleEl(), null, 'killed bundle must not inject CSS');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-style'), null);
  assert.equal(FakeMutationObserver.created.length, 0, 'killed bundle must not observe');
}
// 2. localStorage ag_prism_enabled === 'false': same zero injection.
{
  const t = makePrismSandbox({ storageInit: { ag_prism_enabled: 'false' } });
  assert.equal(t.prism(), undefined);
  assert.equal(t.styleEl(), null);
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-style'), null);
}
// 3. localStorage '0' also kills; 'true' does not.
{
  const t = makePrismSandbox({ storageInit: { ag_prism_enabled: '0' } });
  assert.equal(t.prism(), undefined);
  const u = makePrismSandbox({ storageInit: { ag_prism_enabled: 'true' } });
  assert.equal(u.probe().installed, true);
}

// ---------------------------------------------------------------- install
// 4. Default install: obsidian, dark (no theme classes -> upstream default
//    dark), style element with the token CSS + host shim, live cfg.
{
  const t = makePrismSandbox();
  assert.equal(t.probe().installed, true);
  assert.equal(t.probe().enabled, true);
  assert.equal(t.probe().palette, 'obsidian');
  assert.equal(t.probe().theme, 'dark');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-style'), '1');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-theme'), 'dark');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-palette'), 'obsidian');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-light-preset'), 'crystal');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-motion'), 'ultra');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-perf-mode'), 'balanced');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-accent'), 'follow');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-corners'), 'balanced');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-ambient'), '1');
  assert.equal(t.htmlEl.getAttribute('data-ag-prism'), '1.0.9-beta.2+fork-a1');
  const css = t.styleEl().textContent;
  assert.ok(css.includes('--background:#0B0B0E'), 'obsidian dark tokens must be injected');
  assert.ok(css.includes('--background:#101010'), 'fork host shim must be injected');
  assert.ok(!css.includes('.agy-'), 'trimmed CSS must not carry .agy- rules');
  assert.ok(!css.includes('data-testid'), 'trimmed CSS must not carry testid rules');
  assert.equal(t.prism().getState().cfg.palette, 'obsidian', 'getState().cfg must be the live cfg');
  assert.equal(t.prism().crystal, t.sandbox.__agCrystalPrismCore, 'crystal core must be exposed');
  assert.equal(t.probe().crystalMount, true);
  assert.equal(t.probe().observer, 1);
}

// ---------------------------------------------------------------- attr setter
// 5. setConfig validates + applies attrs; invalid values keep the current one.
{
  const t = makePrismSandbox();
  t.prism().setConfig({ palette: 'warm' });
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-palette'), 'warm');
  assert.equal(t.prism().getState().cfg.palette, 'warm');
  t.prism().setConfig({ palette: 'nope' });
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-palette'), 'warm', 'invalid palette must be dropped');
  t.prism().setConfig({ palette: 'obsidian' });
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-palette'), 'obsidian');
  t.prism().setConfig({ palette: 'claude' });
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-palette'), 'warm', 'upstream claude->warm map must apply');
  t.prism().setConfig({ palette: 'host', accentTone: 'cobalt', cornerStyle: 'sharp', motionLevel: 'off' });
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-palette'), 'host');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-accent'), 'cobalt');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-corners'), 'sharp');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-motion'), 'off');
  t.prism().setConfig({ ambientIntensity: '35' });
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-ambient'), '0.35');
  t.prism().setConfig({ unknownKey: 'x', palette: 'obsidian' });
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-palette'), 'obsidian', 'unknown keys must be ignored');
  // persisted: a fresh install in a sandbox sharing the same storage reloads it.
  const stored = JSON.parse(t.storage.getItem('ag_prism_config'));
  assert.equal(stored.palette, 'obsidian');
  assert.equal(stored.accentTone, 'cobalt');
}
// 6. Theme follows fork body/html classes (theme_sync is the authority).
{
  const t = makePrismSandbox({ bodyClasses: ['theme-light'] });
  assert.equal(t.probe().theme, 'light');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-theme'), 'light');
  t.bodyEl.classList.remove('theme-light');
  t.bodyEl.classList.add('theme-dark');
  t.prism().sync();
  assert.equal(t.probe().theme, 'dark');
  const u = makePrismSandbox({ htmlClasses: ['light'] });
  assert.equal(u.probe().theme, 'light', 'theme-bootstrap html light class must be read');
}

// ---------------------------------------------------------------- idempotency
// 7. Second install is a no-op: one style element, one CSS write, attrs kept.
{
  const t = makePrismSandbox();
  const el = t.styleEl();
  assert.equal(el._textWrites, 1, 'install must write the CSS exactly once');
  t.prism().sync();
  t.prism().sync();
  assert.equal(el._textWrites, 1, 'hash reuse: sync must not rewrite identical CSS');
  assert.equal(t.styleEl(), el, 'sync must not create a second style element');
  t.rerun();
  assert.equal(t.headEl._children.length, 1, 're-running the bundle must not duplicate the style element');
  assert.equal(t.probe().installed, true);
  assert.equal(el._textWrites, 1, 're-run guard must keep the CSS write count at 1');
}

// ---------------------------------------------------------------- teardown
// 8. destroy() removes CSS + attrs + observer; install() brings it back.
{
  const t = makePrismSandbox();
  t.prism().destroy();
  assert.equal(t.styleEl(), null, 'destroy must remove the style element');
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-style'), null);
  assert.equal(t.htmlEl.getAttribute('data-ag-cs-palette'), null);
  assert.equal(t.htmlEl.getAttribute('data-ag-prism'), null);
  assert.equal(t.probe().installed, false);
  assert.ok(FakeMutationObserver.disconnected >= 1, 'destroy must disconnect the observer');
  assert.equal(t.prism().install(), true, 'install after destroy must work');
  assert.equal(t.probe().installed, true);
  assert.ok(t.styleEl(), 're-install must re-inject the CSS');
}

// ---------------------------------------------------------------- crystal core
function fakeCanvas({ webgl2 = null, ctx2d = null } = {}) {
  return {
    width: 200,
    height: 24,
    getContext: (kind) => (kind === 'webgl2' ? webgl2 : kind === '2d' ? ctx2d : null),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 24 }),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
}
// 9. WebGL2 absent -> 2D fallback; both absent -> null.
{
  const t = makePrismSandbox();
  const core = t.sandbox.__agCrystalPrismCore;
  assert.equal(typeof core.mountCrystalPrismBar, 'function');
  const bar = core.mountCrystalPrismBar(fakeCanvas({ ctx2d: {} }), { force2D: false });
  assert.ok(bar, 'mount must succeed with a 2d context');
  assert.equal(bar.getDebugState().rendererMode, '2d', 'no webgl2 must fall back to 2d');
  assert.equal(typeof bar.dispose, 'function');
  bar.dispose();
  const forced = core.mountCrystalPrismBar(fakeCanvas({ webgl2: {}, ctx2d: {} }), { force2D: true });
  assert.equal(forced.getDebugState().rendererMode, '2d', 'force2D must stay 2d even with webgl2');
  forced.dispose();
  assert.equal(core.mountCrystalPrismBar(fakeCanvas({}), {}), null, 'no context at all must return null');
}
// 10. Pure helpers: accent codes + proximity factor.
{
  const t = makePrismSandbox();
  const core = t.sandbox.__agCrystalPrismCore;
  assert.equal(core.resolveCrystalAccentCode('cobalt'), 2);
  assert.equal(core.resolveCrystalAccentCode('iris'), 3);
  assert.equal(core.resolveCrystalAccentCode('amber'), 4);
  assert.equal(core.resolveCrystalAccentCode('mono'), 5);
  assert.equal(core.resolveCrystalAccentCode('warm'), 1);
  assert.equal(core.resolveCrystalAccentCode('default'), 0);
  assert.equal(core.computeProximityFactor(100, 12, 200, 24), 1, 'pointer dead-centre must be full proximity');
  assert.equal(core.computeProximityFactor(10000, 12, 200, 24), 0, 'pointer far away must be zero proximity');
}

console.log('test_prism_theme.mjs: OK');
