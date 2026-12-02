// test_compact_layout.mjs - vm harness for the PR #32 compact-layout flag.
//
// Runs ONLY web/src/patches/web_optimizations/bundle.js in a vm sandbox
// (same shape as test_web_optimizations_bundle.mjs) with a stubbed
// window/document/localStorage, and proves the toggle (which mirrors
// patches/prism/config.js exactly):
//   1. Default (no flag, no stored key) -> data-ag-compact="1" is set.
//   2. window.__AG_COMPACT_LAYOUT__ === false -> flag NOT set.
//   3. localStorage ag_compact_layout === 'false' -> flag NOT set.
//   4. localStorage ag_compact_layout === '0' -> flag NOT set.
//   5. localStorage ag_compact_layout === 'true' -> flag IS set.
//   6. localStorage.getItem throws -> flag IS set (safe default, no crash).
//   7. No documentElement -> no crash, nothing set.
//   8. The rest of bundle.js still installs (BASE_UI_ANIMATIONS_DISABLED).
//
// Run: node web/tests/test_compact_layout.mjs
// (also driven by web/tests/test_compact_layout.py)

import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const BUNDLE = readFileSync(new URL('../src/patches/web_optimizations/bundle.js', import.meta.url), 'utf8');

function makeWindow({ windowFlag, stored, storageThrows = false, withDocumentElement = true } = {}) {
  const attrs = {};
  const docEl = withDocumentElement
    ? { style: { setProperty() {} }, attrs, setAttribute(k, v) { this.attrs[k] = v; } }
    : null;
  const storage = {
    getItem(k) {
      if (storageThrows) throw new Error('denied');
      return k === 'ag_compact_layout' ? stored ?? null : null;
    },
  };
  function EventTarget() {}
  EventTarget.prototype.addEventListener = function () {};
  function HTMLElement() {}
  HTMLElement.prototype.focus = function () {};
  function OrigAudioContext() { this.state = 'running'; }
  OrigAudioContext.prototype.suspend = function () { return Promise.resolve(); };
  OrigAudioContext.prototype.resume = function () { return Promise.resolve(); };
  const documentStub = {
    querySelector() { return null; },
    querySelectorAll() { return []; },
    createElement() {
      return { setAttribute() {}, set textContent(v) {}, get textContent() { return ''; } };
    },
    head: { appendChild() {} },
    documentElement: docEl,
    addEventListener() {},
  };
  const win = {
    document: documentStub,
    navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36' },
    innerWidth: 900,
    addEventListener() {},
    EventTarget,
    HTMLElement,
    AudioContext: OrigAudioContext,
    localStorage: storage,
  };
  if (windowFlag !== undefined) win.__AG_COMPACT_LAYOUT__ = windowFlag;
  return { win, attrs };
}

function runBundle(win) {
  const sandbox = { window: win, console };
  vm.createContext(sandbox);
  // bundle.js uses top-level `return` for its install guards: run it the
  // way build.sh emits it, inside one IIFE.
  vm.runInContext(`(function(){\n${BUNDLE}\n})();`, sandbox, { filename: 'bundle.js' });
  return win;
}

// 1. Default: flag set.
let env = makeWindow();
runBundle(env.win);
assert.equal(env.attrs['data-ag-compact'], '1', 'default must set data-ag-compact="1"');

// 2. Window flag off.
env = makeWindow({ windowFlag: false });
runBundle(env.win);
assert.equal(env.attrs['data-ag-compact'], undefined, 'window flag false must leave the flag unset');

// 3. localStorage 'false'.
env = makeWindow({ stored: 'false' });
runBundle(env.win);
assert.equal(env.attrs['data-ag-compact'], undefined, "localStorage 'false' must leave the flag unset");

// 4. localStorage '0'.
env = makeWindow({ stored: '0' });
runBundle(env.win);
assert.equal(env.attrs['data-ag-compact'], undefined, "localStorage '0' must leave the flag unset");

// 5. localStorage 'true' still sets the flag.
env = makeWindow({ stored: 'true' });
runBundle(env.win);
assert.equal(env.attrs['data-ag-compact'], '1', "localStorage 'true' must keep the flag set");

// 6. localStorage throws: safe default (enabled), no crash.
env = makeWindow({ storageThrows: true });
runBundle(env.win);
assert.equal(env.attrs['data-ag-compact'], '1', 'throwing localStorage must fall back to enabled');

// 7. No documentElement: no crash.
env = makeWindow({ withDocumentElement: false });
runBundle(env.win);
assert.equal(env.attrs['data-ag-compact'], undefined, 'missing documentElement must not crash or set anything');

// 8. The rest of bundle.js still installs alongside the flag.
env = makeWindow();
runBundle(env.win);
assert.equal(env.win.BASE_UI_ANIMATIONS_DISABLED, true, 'BASE_UI_ANIMATIONS_DISABLED must still be set');
assert.equal(env.win.__agWebOptimizations.installed, true, '__agWebOptimizations must still install');

console.log('test_compact_layout.mjs: OK');
