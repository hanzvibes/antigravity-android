/**
 * patches/prism/loader.js - fork-side loader, mirroring the upstream
 * channel-builder IIFE shape (host guard -> live-cfg check ->
 * __prismCodeHash reuse -> eval -> .sync(); teardown per
 * REMOVE_EXPRESSION), adapted to the fork:
 *
 *  - Host guard: the kill-switch in config.js (window.__AG_PRISM__ /
 *    localStorage ag_prism_enabled) already exited the bundle when off;
 *    install() re-checks PRISM_KILLED and is a no-op when set.
 *  - Live-cfg check: sync() re-reads the fork theme (body/html classes)
 *    and the live cfg on every call; later slices read the same live
 *    cfg via __agPrism.getState().cfg.
 *  - __prismCodeHash reuse: the vendored code ships as bundle fragments
 *    (no eval — avoids CSP/eval and keeps stack traces readable), so the
 *    hash applies to the injected CSS: a <style id="ag-prism-theme-css">
 *    stamped with data-prism-code-hash; sync() skips rewriting it when
 *    the hash matches. Bump PRISM_HOST_VARS_VERSION in host-vars.js or
 *    regenerate theme-css.js (new PRISM_THEME_CSS_HASH) to invalidate.
 *  - .sync(): applyRootAttrs() + CSS hash check + theme observation.
 *  - Teardown (destroy()): remove the style element, remove the
 *    data-ag-cs-* / data-ag-prism attributes, disconnect the observer,
 *    clear state. Mirrors *_REMOVE_EXPRESSION (destroy -> remove owned
 *    DOM/CSS -> delete globals); the __agPrism namespace itself stays
 *    so install() can run again (with __installed: false).
 */

var PRISM_CSS_ID = 'ag-prism-theme-css';
var PRISM_CODE_HASH = PRISM_THEME_CSS_HASH + '/' + PRISM_HOST_VARS_VERSION;

function prismCssText() {
  return PRISM_THEME_CSS + '\n' + PRISM_HOST_VARS_CSS;
}

function injectPrismCss() {
  if (!doc || !doc.head) return false;
  var el = null;
  try {
    el = doc.getElementById ? doc.getElementById(PRISM_CSS_ID) : null;
  } catch (e) { /* ignore */ }
  if (el) {
    try {
      if (el.getAttribute('data-prism-code-hash') === PRISM_CODE_HASH) {
        state.cssHash = PRISM_CODE_HASH;
        return true; /* hash reuse: already injected, same code */
      }
    } catch (e) { /* ignore */ }
  }
  if (!el) {
    try {
      el = doc.createElement('style');
      el.setAttribute('id', PRISM_CSS_ID);
      el.setAttribute('data-ag-prism-css', '1');
      doc.head.appendChild(el);
    } catch (e) {
      return false;
    }
  }
  try {
    el.setAttribute('data-prism-code-hash', PRISM_CODE_HASH);
    el.textContent = prismCssText();
  } catch (e) {
    return false;
  }
  state.cssHash = PRISM_CODE_HASH;
  return true;
}

function removePrismCss() {
  try {
    var el = doc && doc.getElementById ? doc.getElementById(PRISM_CSS_ID) : null;
    if (!el) return;
    if (el.parentNode && typeof el.parentNode.removeChild === 'function') {
      el.parentNode.removeChild(el);
    } else if (typeof el.remove === 'function') {
      el.remove();
    }
  } catch (e) { /* ignore */ }
}

/* Re-observe the fork theme: theme_sync flips body.theme-light/dark (and
 * theme-bootstrap sets html light/dark at boot); our own setter never
 * touches class attributes, so this cannot self-trigger. */
function armThemeObserver() {
  if (state.observer || !window.MutationObserver || !doc || !doc.documentElement) return;
  try {
    state.observer = new MutationObserver(function () { syncPrism(); });
    state.observer.observe(doc.documentElement, { attributes: true, attributeFilter: ['class'] });
    if (doc.body) {
      state.observer.observe(doc.body, { attributes: true, attributeFilter: ['class'] });
    } else if (doc.addEventListener) {
      doc.addEventListener('DOMContentLoaded', function () {
        try {
          if (state.observer && doc.body) {
            state.observer.observe(doc.body, { attributes: true, attributeFilter: ['class'] });
          }
        } catch (e) { /* ignore */ }
        syncPrism();
      }, { once: true });
    }
  } catch (e) {
    state.observer = null;
  }
}

function loadPersistedConfig() {
  try {
    if (!window.localStorage) return;
    var raw = window.localStorage.getItem(PRISM_CONFIG_KEY);
    if (!raw) return;
    var parsed = JSON.parse(raw);
    var next = validatePrismConfig(parsed);
    for (var k in next) state.cfg[k] = next[k];
  } catch (e) { /* ignore: corrupt stored config falls back to defaults */ }
}

function persistConfig() {
  try {
    if (!window.localStorage) return;
    window.localStorage.setItem(PRISM_CONFIG_KEY, JSON.stringify(state.cfg));
  } catch (e) { /* ignore */ }
}

function installPrism() {
  if (PRISM_KILLED) return false;
  if (state.installed) return true;
  loadPersistedConfig();
  try { injectPrismCss(); } catch (e) { /* ignore */ }
  try { applyRootAttrs(); } catch (e) { /* ignore */ }
  try { armThemeObserver(); } catch (e) { /* ignore */ }
  state.installed = true;
  notifyPrismPicker();
  notifyPrismVial();
  notifyPrismMascots();
  return true;
}

function syncPrism() {
  if (PRISM_KILLED || !state.installed) return false;
  try { injectPrismCss(); } catch (e) { /* ignore */ }
  try { applyRootAttrs(); } catch (e) { /* ignore */ }
  notifyPrismPicker();
  notifyPrismVial();
  notifyPrismMascots();
  return true;
}

/* Slice B coordination: the picker lives in its own bundle
 * (patches/prism-picker.js), which loads AFTER this one, so
 * __agPrismPicker may not exist yet at install time — the picker
 * bundle reads the same flag on its own install. Once it exists,
 * every theme sync re-syncs it (setConfig({picker}) flows through
 * here), and theme destroy tears it down with the theme. All calls
 * are defensive: a missing picker is a no-op, never an error. */
function notifyPrismPicker() {
  try {
    var pk = window.__agPrismPicker;
    if (pk && typeof pk.sync === 'function') pk.sync();
  } catch (e) { /* ignore */ }
}

/* Slice C coordination: same shape as the picker. The vial lives in
 * its own bundle (patches/prism-vial.js), which loads AFTER this one,
 * so __agPrismVial may not exist yet at install time — the vial
 * bundle reads the same flag on its own install. Once it exists,
 * every theme sync re-syncs it (setConfig({telemetryModule}) flows
 * through here), and theme destroy tears it down with the theme. */
function notifyPrismVial() {
  try {
    var vl = window.__agPrismVial;
    if (vl && typeof vl.sync === 'function') vl.sync();
  } catch (e) { /* ignore */ }
}

/* Slice D coordination: same shape as the picker/vial. The mascots
 * live in their own bundle (patches/prism-mascots.js), which loads
 * AFTER this one, so __agPrismMascots may not exist yet at install
 * time — the mascots bundle reads the same flag on its own install.
 * Once it exists, every theme sync re-syncs it (setConfig({mascot})
 * flows through here), and theme destroy tears it down with the
 * theme. */
function notifyPrismMascots() {
  try {
    var mc = window.__agPrismMascots;
    if (mc && typeof mc.sync === 'function') mc.sync();
  } catch (e) { /* ignore */ }
}

function setPrismConfig(patch) {
  var next = validatePrismConfig(patch);
  var changed = false;
  for (var k in next) {
    if (state.cfg[k] !== next[k]) {
      state.cfg[k] = next[k];
      changed = true;
    }
  }
  if (changed) {
    persistConfig();
    if (state.installed) syncPrism();
  }
  return state.cfg;
}

function destroyPrism() {
  try {
    if (state.observer) {
      state.observer.disconnect();
      state.observer = null;
    }
  } catch (e) { /* ignore */ }
  try { removePrismCss(); } catch (e) { /* ignore */ }
  try { removeRootAttrs(); } catch (e) { /* ignore */ }
  /* Slice B: the picker reads the theme attrs this just removed, so
   * it goes down with the theme (re-install re-syncs it). */
  try {
    var pk = window.__agPrismPicker;
    if (pk && typeof pk.destroy === 'function') pk.destroy();
  } catch (e) { /* ignore */ }
  /* Slice C: the vial reads the same theme attrs + live cfg, so it
   * goes down with the theme too (re-install re-syncs it). */
  try {
    var vl = window.__agPrismVial;
    if (vl && typeof vl.destroy === 'function') vl.destroy();
  } catch (e) { /* ignore */ }
  /* Slice D: the mascots read the same theme attrs + live cfg, so
   * they go down with the theme too (re-install re-syncs them). */
  try {
    var mc = window.__agPrismMascots;
    if (mc && typeof mc.destroy === 'function') mc.destroy();
  } catch (e) { /* ignore */ }
  state.installed = false;
  state.cssHash = null;
  state.lastTheme = null;
  state.lastPalette = null;
}

function getPrismState() {
  return {
    installed: state.installed,
    enabled: !PRISM_KILLED,
    version: PRISM_VERSION,
    codeHash: PRISM_CODE_HASH,
    theme: state.lastTheme,
    palette: getEffectivePalette(),
    cfg: state.cfg,
    crystal: !!window.__agCrystalPrismCore,
    cssHash: state.cssHash
  };
}
