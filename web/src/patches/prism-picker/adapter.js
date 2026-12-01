/**
 * patches/prism-picker/adapter.js - fork-side adapter for the vendored
 * Obsidian Prism 2D model picker (slice B).
 *
 * Upstream: RMvdesi/obsidian-prism @ bf64fdc (v1.0.9-beta.2), GPL-3.0-only.
 * Vendored files in this bundle (verbatim, only a fork header added):
 * model-catalog.js, host-bridge.js, orch-live-badge.js,
 * periodic-2d-style.js, periodic-2d-view.js, periodic-2d-sync.js,
 * periodic-2d-picker.js. The stub periodic-picker-stub.js is NOT
 * vendored: its two-phase load exists to lazy-load the 312 KB 3D picker
 * via a __agPrismSetting("request-periodic-picker") channel the fork
 * does not have; the full 2D set ships in this bundle and the
 * controller's own syncBadges() provides the trigger keycap glyphs.
 * The 3D files (periodic-picker.js 312 KB, keyboard-3d-gl.js 571 KB)
 * are NOT vendored — 2D only, by design.
 *
 * HOST-BRIDGE REBIND (the Android blocker, resolved on evidence):
 * host-bridge.js is vendored VERBATIM — no fork edits — because its
 * fiber-first reader matches prop names that literally exist in this
 * fork's own web/main.js bundle (the fork ships the same Antigravity
 * web app; JSX prop names survive minification):
 *   setModelConfigByLabelForConversation 3x, setCurrentModelConfigByLabel 2x,
 *   visibleModelConfigs 8x, getModelConfigForConversation 3x, effortIndex 3x,
 *   modelOptions 4x, selectedModel 16x, currentModelConfig 27x,
 *   setIsOpen 29x, setSelectedModel 15x.
 * Its reader walks the trigger's React fiber for exactly those shapes
 * (props.value with effortIndex Map + modelOptions array; props with
 * setIsOpen + setSelectedModel + modelOptions; props.value with
 * setModelConfigByLabelForConversation), and commitModelOption() then
 * calls setModelConfigByLabelForConversation(label, conversationId,
 * true) and ALSO clicks the native menu item. The names that do NOT
 * exist in main.js are the bridge-internal ones (onSelectModel 0x —
 * the fiber reader never sets ctx.onSelectModel, so that branch is
 * dead upstream too; unwrappedSetSelectedModel 0x — that is the ctx
 * field name for props.setSelectedModel, which DOES exist 15x;
 * orchestratorPlanners 0x — the orchestrator-planner path is dead in
 * this bundle). The guaranteed commit path is the DOM fallback:
 * triggerDomMenuItemIfPresent() clicks the
 * [data-testid="model-selector-panel"] item whose text equals the
 * label — the fork's own model menu commits on exactly that click
 * (touch_model_menu never changes commit semantics; it only opens the
 * effort submenu). probe().hostContext reports which path the bridge
 * actually resolves to on this page ('fiber' | 'dom' | 'mock' |
 * 'none' | 'no-bridge'): static grep cannot prove the fiber walk
 * reaches those props at runtime, so the tablet test must confirm it
 * (see the PR body). No fiber function is ever called blindly: the
 * bridge checks typeof === 'function' before every call.
 *
 * TOUCH_MODEL_MENU COLLISION (HIGH, from mapping — resolved by
 * suspension, not co-install): the fork's touch_model_menu arms a
 * MutationObserver on #root when the user touches the model trigger
 * or panel, scans for [data-testid="model-selector-effort-group"],
 * and registers capture-phase pointerdown/mousedown/click handlers
 * on the effort row (400 ms reopen guard + 70/260 ms retries). The
 * Prism picker owns the same trigger (hold 420 ms opens the 2D grid,
 * 650 ms click-suppression window) and dismisses the native menu on
 * open. Co-installing both live would double-handle trigger taps.
 * Coordination: while the Prism picker is mounted, the adapter calls
 * window.__agTouchModelMenu.suspend() (added in this slice — a flag
 * checked in onInteract/scan/armPanelObserver; see
 * touch_model_menu/public-api.js). Suspended, touch_model_menu arms
 * nothing and registers no rows; the picker's own effort UI
 * (per-cell effort buttons) replaces the native effort submenu, so
 * nothing is lost. On picker destroy, resume() re-arms it (and
 * re-scans if the panel is open). When the picker is OFF (the
 * default), suspend() is never called and touch_model_menu behaves
 * exactly as stock — proven by the test suite.
 *
 * GATING (default OFF — the design-doc exception for slice B):
 * the picker mounts only when enabled by one of, in precedence order:
 *   - window.__AG_PRISM_PICKER__ === true, or
 *   - localStorage 'ag_prism_picker' === 'true' | '1', or
 *   - the shared Prism config picker === 'on'
 *     (__agPrism.getConfig().picker, slice A foundation).
 * localStorage 'false' | '0' explicitly disables even if the config
 * says 'on'. The slice-A kill-switch also kills this slice:
 * window.__AG_PRISM__ === false or localStorage 'ag_prism_enabled'
 * === 'false' | '0' means the picker never mounts. setEnabled()
 * writes the localStorage flag and mirrors into __agPrism.setConfig()
 * when slice A is present, so the two stay in sync. When disabled,
 * this bundle injects NOTHING: no style element, no grid root, no
 * keycap glyphs, no document listeners, no __agPrismPeriodicPicker.
 * Re-enable by clearing the off-ramp and reloading, or live via
 * __agPrismPicker.setEnabled(true) / __agPrism.setConfig({picker:'on'}).
 *
 * Wiring into slice A: the picker reads the data-ag-cs-* attributes
 * and __agPrism.getState().cfg that PR #19's loader/public-api
 * provide (its style module resolves the theme profile from those
 * attributes; the controller calls __agPrism.sync() on close). This
 * bundle reuses them and duplicates nothing; if slice A was killed,
 * the picker still mounts on its own flag but with default theming.
 */
'use strict';

if (window.__agPrismPicker && window.__agPrismPicker.__installed) {
  return;
}

var PRISM_PICKER_VERSION = '1.0.9-beta.2+fork-b1';
var PRISM_PICKER_KEY = 'ag_prism_picker';

/* Slice-A kill-switch, mirrored: if the theme core is killed, the
 * picker (a Prism slice) is killed too. */
var PRISM_PICKER_KILLED = false;
try {
  if (window.__AG_PRISM__ === false) PRISM_PICKER_KILLED = true;
} catch (e) { /* ignore */ }
try {
  var _pickerEnabledStored = window.localStorage && window.localStorage.getItem('ag_prism_enabled');
  if (_pickerEnabledStored === 'false' || _pickerEnabledStored === '0') PRISM_PICKER_KILLED = true;
} catch (e) { /* ignore */ }

var PICKER_STATE = {
  installed: false,
  api: null,
  suspendedTouchMenu: false,
  /* Re-entrancy guard: destroying the controller closes the grid, and
   * close() calls __agPrism.sync() (slice A), which notifies this
   * adapter to sync — while the enable flag is still on, that sync
   * would instantly re-mount the controller mid-destroy. While
   * destroying is true, syncPrismPicker() is a no-op; a later explicit
   * install()/sync() re-mounts normally. */
  destroying: false
};

function isPrismPickerEnabled() {
  if (PRISM_PICKER_KILLED) return false;
  try {
    if (window.__AG_PRISM_PICKER__ === true) return true;
  } catch (e) { /* ignore */ }
  try {
    if (window.localStorage) {
      var v = window.localStorage.getItem(PRISM_PICKER_KEY);
      if (v === 'true' || v === '1') return true;
      if (v === 'false' || v === '0') return false;
    }
  } catch (e) { /* ignore */ }
  try {
    if (window.__agPrism && typeof window.__agPrism.getConfig === 'function') {
      if (window.__agPrism.getConfig().picker === 'on') return true;
    }
  } catch (e) { /* ignore */ }
  return false;
}

function suspendTouchModelMenu() {
  try {
    var tmm = window.__agTouchModelMenu;
    if (tmm && typeof tmm.suspend === 'function') {
      tmm.suspend();
      PICKER_STATE.suspendedTouchMenu = true;
    }
  } catch (e) { /* ignore: older build without suspend() */ }
}

function resumeTouchModelMenu() {
  if (!PICKER_STATE.suspendedTouchMenu) return;
  PICKER_STATE.suspendedTouchMenu = false;
  try {
    var tmm = window.__agTouchModelMenu;
    if (tmm && typeof tmm.resume === 'function') tmm.resume();
  } catch (e) { /* ignore */ }
}

function mountPrismPicker() {
  if (PICKER_STATE.api) return true;
  var factory = null;
  try {
    factory = window.__agPrismPeriodicPickerFactory || null;
  } catch (e) { /* ignore */ }
  if (!factory || typeof factory.mountPeriodicPicker !== 'function') return false;
  /* Suspend FIRST: touch_model_menu must not arm its observer or
   * register capture handlers on rows while the picker owns the trigger. */
  suspendTouchModelMenu();
  var api = null;
  try {
    api = factory.mountPeriodicPicker({ root: window, doc: window.document, mode: 'on' });
  } catch (e) {
    api = null;
  }
  if (!api || typeof api.getStatus !== 'function') {
    resumeTouchModelMenu();
    return false;
  }
  PICKER_STATE.api = api;
  return true;
}

function destroyPrismPickerController() {
  var api = PICKER_STATE.api;
  PICKER_STATE.api = null;
  if (api) {
    PICKER_STATE.destroying = true;
    try {
      if (typeof api.destroy === 'function') api.destroy();
    } catch (e) { /* ignore */ }
    PICKER_STATE.destroying = false;
  }
  /* Belt-and-braces: upstream destroy() already runs
   * cleanupUiResiduals (style element, grid root, keycaps, marker
   * attrs); run it again in case the controller died mid-mount. */
  try {
    var sty = window.__agPeriodic2dStyle;
    if (sty && typeof sty.cleanupUiResiduals === 'function') {
      sty.cleanupUiResiduals(window.document);
    }
  } catch (e) { /* ignore */ }
  resumeTouchModelMenu();
}

function installPrismPicker() {
  if (PRISM_PICKER_KILLED) return false;
  if (PICKER_STATE.installed) return true;
  PICKER_STATE.installed = true;
  if (isPrismPickerEnabled()) mountPrismPicker();
  return true;
}

function syncPrismPicker() {
  if (PRISM_PICKER_KILLED || !PICKER_STATE.installed) return false;
  /* Re-entrancy guard (see PICKER_STATE.destroying): a close() inside
   * destroy() syncs slice A, which notifies us — never re-mount
   * mid-destroy. */
  if (PICKER_STATE.destroying) return false;
  if (isPrismPickerEnabled()) {
    if (!mountPrismPicker()) return false;
    /* Refresh the trigger keycap glyphs: the controller only syncs
     * them at mount, but triggers mount/unmount with the React app,
     * so a sync after the app renders (or after a theme change, via
     * slice A's syncPrism) must re-decorate them. */
    try {
      var api = PICKER_STATE.api;
      if (api && typeof api.syncBadges === 'function') api.syncBadges();
    } catch (e) { /* ignore */ }
    return true;
  }
  if (PICKER_STATE.api) destroyPrismPickerController();
  return false;
}

function setPrismPickerEnabled(on) {
  var want = on === true || on === 'on' || on === '1' || on === 1;
  try {
    if (window.localStorage) {
      window.localStorage.setItem(PRISM_PICKER_KEY, want ? 'true' : 'false');
    }
  } catch (e) { /* ignore */ }
  /* Mirror into the shared Prism config so __agPrism.getConfig().picker
   * and the flag never disagree (slice A persists ag_prism_config). */
  try {
    if (window.__agPrism && typeof window.__agPrism.setConfig === 'function') {
      window.__agPrism.setConfig({ picker: want ? 'on' : 'off' });
    }
  } catch (e) { /* ignore */ }
  return syncPrismPicker();
}

function destroyPrismPicker() {
  destroyPrismPickerController();
  PICKER_STATE.installed = false;
}

/* Which commit path would the bridge take on this page right now?
 * 'mock' = the bridge test hook __agPeriodicMockHost is set (tests);
 * 'fiber' = the fiber reader found a host commit function
 * (setModelConfigByLabelForConversation / setSelectedModel);
 * 'dom' = only the DOM-menu fallback (click the native menu item);
 * 'none' = no host context at all (no trigger, no open panel);
 * 'no-bridge' = host-bridge.js did not load. */
function probePrismPickerHostContext() {
  try {
    if (window.__agPeriodicMockHost) return 'mock';
    var br = window.__agPeriodicHostBridge;
    if (!br || typeof br.readHostModelContext !== 'function') return 'no-bridge';
    var trig = null;
    try {
      trig = window.document && window.document.querySelector
        ? window.document.querySelector('[data-testid="model-selector-trigger"]')
        : null;
    } catch (e) { /* ignore */ }
    var ctx = br.readHostModelContext(trig, window, window.document);
    if (!ctx) return 'none';
    if (ctx._isDomMenuCtx) return 'dom';
    if (typeof ctx.setModelConfigByLabelForConversation === 'function') return 'fiber';
    if (typeof ctx.unwrappedSetSelectedModel === 'function') return 'fiber';
    if (typeof ctx.setCurrentModelConfigByLabel === 'function') return 'fiber';
    if (ctx.modelOptions && ctx.modelOptions.length) return 'dom';
    return 'unknown';
  } catch (e) {
    return 'error';
  }
}

function getPrismPickerStatus() {
  var api = PICKER_STATE.api;
  if (api && typeof api.getStatus === 'function') {
    try { return api.getStatus(); } catch (e) { /* ignore */ }
  }
  return {
    status: 'off', mode: 'off', pickerVariant: 'standard',
    rendererMode: '2d-dom', open: false, orchLatched: false,
    motionTier: 'off'
  };
}

function probePrismPicker() {
  var st = getPrismPickerStatus();
  var tmmSuspended = false;
  try {
    var tmm = window.__agTouchModelMenu;
    if (tmm && typeof tmm.probe === 'function') tmmSuspended = !!tmm.probe().suspended;
  } catch (e) { /* ignore */ }
  return {
    installed: PICKER_STATE.installed,
    enabled: isPrismPickerEnabled(),
    killed: PRISM_PICKER_KILLED,
    version: PRISM_PICKER_VERSION,
    picker: isPrismPickerEnabled() ? 'on' : 'off',
    mounted: !!PICKER_STATE.api,
    status: st.status,
    mode: st.mode,
    open: !!st.open,
    availableCount: typeof st.availableCount === 'number' ? st.availableCount : null,
    selectedZ: typeof st.selectedZ === 'number' ? st.selectedZ : null,
    touchMenuSuspended: tmmSuspended,
    hostContext: probePrismPickerHostContext(),
    catalog: !!window.__agPeriodicModelCatalog,
    bridge: !!window.__agPeriodicHostBridge,
    style: !!window.__agPeriodic2dStyle,
    view: !!window.__agPeriodic2dView,
    factory: !!window.__agPrismPeriodicPickerFactory
  };
}
