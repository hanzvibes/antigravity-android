/**
 * patches/prism-vial/adapter.js - fork-side adapter for the vendored
 * Obsidian Prism context vial (slice C).
 *
 * Upstream: RMvdesi/obsidian-prism @ bf64fdc (v1.0.9-beta.2), GPL-3.0-only.
 * Vendored files in this bundle (verbatim, only a fork header added):
 * vial-core.js, capsule-skin.js, pulse-vial-bridge.js,
 * inline-fallback.js — the whole upstream Channel 13 ("Telemetry Bar &
 * Physical Vial", src/channels/registry.cjs files list, in that order).
 * The Node sidecar server (vendor/pulse-dashboard/sidecars/panel/*.mjs)
 * is NOT vendored and NOT fetched: in-page code never sees it upstream
 * either — the desktop host injects results via agPulseHost.getMetrics
 * or the __agPrismMetricsCall string bridge.
 *
 * DATA SOURCE (the work of this slice — decided on evidence, 2026-12-01):
 * there is NO native metrics bridge on Android. Evidence:
 *   - this fork's web/main.js contains zero occurrences of agPulseHost,
 *     __agPrismMetrics*, context-tokens or context-percent (the only
 *     hits are inside the vendored prism-picker files themselves, which
 *     read those testids optionally);
 *   - the fork's bridge.core.js exposes no usage/quota data
 *     (window.__agBridgeCore is transport/config only);
 *   - no Java/Kotlin side exists that could serve getMetrics, and
 *     inventing quota numbers from network traffic would be fabrication.
 * So this slice ships on the vendored inline-fallback's LOCAL-ESTIMATE
 * mode: the fallback itself installs window.agPulseHost.__prismFallback
 * (getMetrics backed by its own resolver) and
 * window.__agPrismMetricsResolve/Bridge, and the vial bridge's first
 * data priority (agPulseHost.getMetrics, 1,800 ms timeout, retry once
 * on error) resolves through it to the local estimate:
 *   model from the model-trigger aria-label (default 'Gemini 4'),
 *   usedTokens from the last 4 message bubbles (chars/3.2 + 8,400,
 *   clamped 4,200-512,000, maxTokens 512,000), tps/ttft null,
 *   connection 'local-estimate', cached 5 s.
 * LOCAL-ESTIMATE IS DEMO-ONLY: it fabricates usage from DOM char
 * counts. It is NOT real quota, NOT real context usage, and must never
 * be presented as such — probe().dataSource reports 'local-estimate'
 * and the PR body says so prominently. If a real host ever provides
 * agPulseHost.getMetrics (or __agPrismMetricsCall), the bridge prefers
 * it automatically (external snapshots win over local-estimate, cached
 * in window.__agPrismMetricsLast) — no adapter change needed.
 * The bridge's other fallbacks stay as upstream: a hanging host times
 * out at 1,800 ms (retry once on error, 600 ms) and degrades to the
 * fallback metrics bridge; a hanging __agPrismMetricsCall times out at
 * 4.5 s (10 s forced) and resolves to local-estimate.
 *
 * MOUNT ORDER (upstream ui-runtime.js ensurePulseBridge, mirrored):
 * the vial attaches INTO the telemetry bar's shadow DOM (the bridge
 * looks up #context-card inside the bar host's shadowRoot and mounts
 * the 96x220 canvas there), so the adapter syncs the telemetry bar
 * FIRST (__agPrismTelemetry.sync, mode 'on' = mount our own bar
 * immediately — no external bar exists on Android, and 'auto' would
 * wait 1,500 ms + 3,500 ms grace for one), then mounts the bridge via
 * __agCsPulseVialBridge.mountPulseVialBridge({ win, doc }). The bridge
 * re-attaches on its own poll ticks if the bar is not there yet (e.g.
 * the user is on the home screen, not a conversation), and its poll
 * loop keeps retrying until a conversation view appears.
 * Anchor: the bridge positions the vial container against
 * .surface-composer-card / [data-testid="agent-input-box"] — the
 * composer; agent-input-box exists 1x in this fork's web/main.js.
 * The fallback bar mounts only on conversation pages (its isConv:
 * pathname /c/<uuid> or a [data-testid="conversation-view"] present;
 * conversation-view exists 4x in web/main.js).
 * The vial CANVAS mounts only when the context card is OPEN
 * (upstream pt() returns early while the card is hidden): the bar is
 * a compact strip until the user taps a chip, which opens the card
 * (pinned) and the bridge paints the canvas into it on its next poll
 * tick. probe().cardOpen reports this; the tablet test must tap the
 * bar first or there is no vial to see.
 * The fork has no ui-runtime sync loop calling syncTelemetry() on
 * every render, and the bundles run before React renders the
 * conversation — so a vial enabled at load would never mount if the
 * adapter only ran once. A lightweight MutationObserver (same shape
 * as touch_model_menu's #root observer) re-syncs when the DOM
 * changes: at most one recovery attempt per second while down, and a
 * bar-presence verification every 5 s while up.
 *
 * GATING (default OFF — the local-estimate caveat decides it: fake
 * quota numbers must not appear unasked): the vial mounts only when
 * enabled by one of, in precedence order:
 *   - window.__AG_PRISM_VIAL__ === true, or
 *   - localStorage 'ag_prism_vial' === 'true' | '1', or
 *   - the shared Prism config telemetryModule !== 'off'
 *     (__agPrism.getConfig().telemetryModule, slice A foundation).
 * localStorage 'false' | '0' explicitly disables even if the config
 * says otherwise. The slice-A kill-switch also kills this slice:
 * window.__AG_PRISM__ === false or localStorage 'ag_prism_enabled'
 * === 'false' | '0' means the vial never mounts. setEnabled() writes
 * the localStorage flag and mirrors into __agPrism.setConfig() when
 * slice A is present (telemetryModule 'auto' when on, 'off' when off —
 * 'auto' is the upstream default; the adapter forces 'on' only for the
 * immediate bar sync at mount time). When disabled, this bundle
 * injects NOTHING: no bar host, no vial canvas, no document listeners
 * from the bridge, no __agCsPulseBridgeInst, no fallback agPulseHost.
 * (The vendored module globals __agVialCore / __agPrismCapsuleSkin /
 * __agCsPulseVialBridge / __agPrismTelemetry load with the bundle, as
 * the picker's module globals do when it is off — they mount nothing.)
 * Re-enable by clearing the off-ramp and reloading, or live via
 * __agPrismVial.setEnabled(true) / __agPrism.setConfig(
 * { telemetryModule: 'auto' }).
 *
 * MOTION: the bridge reads the data-ag-cs-motion attribute slice A
 * sets (motionLevel) plus prefers-reduced-motion, and passes
 * reduceMotion to vial-core's mountPhysicalWaterVial; WebGL2 is tried
 * first with the 2D canvas fallback + context-loss swap (per the
 * mapping). The dedicated __agPrismReducedMotion guard ships with
 * slice D (reduced-motion-guard.js); until then the bridge falls back
 * to matchMedia directly, which is correct.
 *
 * Wiring into slice A: the vial reads the data-ag-cs-* attributes and
 * __agPrism.getState().cfg that PR #19 provides, and reuses the
 * loader's notifyPrismVial() hook (theme sync re-syncs the vial,
 * theme destroy tears it down). This bundle duplicates nothing; if
 * slice A was killed, the vial still mounts on its own flag but with
 * default theming.
 */
'use strict';

if (window.__agPrismVial && window.__agPrismVial.__installed) {
  return;
}

var PRISM_VIAL_VERSION = '1.0.9-beta.2+fork-c1';
var PRISM_VIAL_KEY = 'ag_prism_vial';

/* Slice-A kill-switch, mirrored: if the theme core is killed, the
 * vial (a Prism slice) is killed too. */
var PRISM_VIAL_KILLED = false;
try {
  if (window.__AG_PRISM__ === false) PRISM_VIAL_KILLED = true;
} catch (e) { /* ignore */ }
try {
  var _vialEnabledStored = window.localStorage && window.localStorage.getItem('ag_prism_enabled');
  if (_vialEnabledStored === 'false' || _vialEnabledStored === '0') PRISM_VIAL_KILLED = true;
} catch (e) { /* ignore */ }

var VIAL_STATE = {
  installed: false,
  bridge: null,
  telemetry: null,
  /* True once mountPrismVial has seen the bar host in the DOM. The
   * observer below re-verifies it every 5 s and clears it when the
   * bar is gone, so a removed bar recovers instead of staying stale. */
  barSeen: false,
  /* Re-entrancy guard (same shape as the picker's): a destroy that
   * syncs slice A must not re-mount the vial mid-destroy. While
   * destroying is true, syncPrismVial() is a no-op; a later explicit
   * install()/sync() re-mounts normally. */
  destroying: false
};

var doc = null;
try { doc = window.document || null; } catch (e) { /* ignore */ }

/* The fork has no ui-runtime sync loop calling syncTelemetry() on
 * every render, and the bundles run before React renders the
 * conversation — so a vial enabled at load would never mount if the
 * adapter only ran once. A lightweight MutationObserver (same shape
 * as touch_model_menu's #root observer) re-syncs when the DOM
 * changes: at most one recovery attempt per second while down, and a
 * bar-presence verification every 5 s while up; between those the
 * callback is only timestamp/flag checks. */
var VIAL_OBSERVER = null;
var VIAL_LAST_RECOVER_AT = 0;
var VIAL_LAST_VERIFY_AT = 0;

function onVialDomChanged() {
  try {
    if (!VIAL_STATE.installed || VIAL_STATE.destroying) return;
    if (!isPrismVialEnabled()) return;
    var now = Date.now();
    if (VIAL_STATE.bridge && VIAL_STATE.barSeen) {
      if (now - VIAL_LAST_VERIFY_AT < 5000) return;
      VIAL_LAST_VERIFY_AT = now;
      if (findVialBarHost()) return;
      VIAL_STATE.barSeen = false;
    }
    if (now - VIAL_LAST_RECOVER_AT < 1000) return;
    VIAL_LAST_RECOVER_AT = now;
    syncPrismVial();
  } catch (e) { /* ignore */ }
}

function armVialObserver() {
  if (VIAL_OBSERVER || !window.MutationObserver || !doc) return;
  try {
    VIAL_OBSERVER = new MutationObserver(function () { onVialDomChanged(); });
    var root = doc.body || doc.documentElement;
    VIAL_OBSERVER.observe(root, { childList: true, subtree: true });
  } catch (e) {
    VIAL_OBSERVER = null;
  }
}

function disarmVialObserver() {
  try {
    if (VIAL_OBSERVER) VIAL_OBSERVER.disconnect();
  } catch (e) { /* ignore */ }
  VIAL_OBSERVER = null;
}

function isPrismVialEnabled() {
  if (PRISM_VIAL_KILLED) return false;
  try {
    if (window.__AG_PRISM_VIAL__ === true) return true;
  } catch (e) { /* ignore */ }
  try {
    if (window.localStorage) {
      var v = window.localStorage.getItem(PRISM_VIAL_KEY);
      if (v === 'true' || v === '1') return true;
      if (v === 'false' || v === '0') return false;
    }
  } catch (e) { /* ignore */ }
  try {
    if (window.__agPrism && typeof window.__agPrism.getConfig === 'function') {
      if (window.__agPrism.getConfig().telemetryModule !== 'off') return true;
    }
  } catch (e) { /* ignore */ }
  return false;
}

/* Keep the shared config and the flag from disagreeing (the picker
 * does the same in setEnabled). This matters beyond tidiness: the
 * bridge idles itself when data-ag-cs-telemetry is 'off' (its tZ()),
 * and slice A sets that attribute from the shared config — so a vial
 * enabled by the localStorage flag alone, with the config still
 * 'off', would mount a bridge that never attaches. Mirroring here
 * (enabled -> 'auto', explicit flag 'false' -> 'off') makes the attr
 * follow the effective state. setConfig only syncs when the value
 * changes, so the notify->sync re-entry below terminates. */
function mirrorVialConfig() {
  try {
    var prism = window.__agPrism;
    if (!prism || typeof prism.getConfig !== 'function' || typeof prism.setConfig !== 'function') return;
    var cfgVal = prism.getConfig().telemetryModule;
    if (isPrismVialEnabled()) {
      if (cfgVal === 'off') prism.setConfig({ telemetryModule: 'auto' });
      return;
    }
    var flag = null;
    try {
      flag = window.localStorage ? window.localStorage.getItem(PRISM_VIAL_KEY) : null;
    } catch (e) { /* ignore */ }
    if ((flag === 'false' || flag === '0') && cfgVal !== 'off') {
      prism.setConfig({ telemetryModule: 'off' });
    }
  } catch (e) { /* ignore */ }
}

function getPrismTelemetry() {
  try {
    var tel = window.__agPrismTelemetry;
    if (tel && typeof tel.sync === 'function') return tel;
  } catch (e) { /* ignore */ }
  return null;
}

/* The bar host the fallback mounts: [data-ag-prism-fallback="1"] (its
 * host carries no id; the bridge finds it by that attribute too). */
function findVialBarHost() {
  try {
    if (!window.document || !window.document.querySelector) return null;
    return window.document.querySelector(
      '#ag-pulse-status-bar,[data-ag-prism-pulse-bar],[data-ag-prism-fallback="1"]');
  } catch (e) {
    return null;
  }
}

function findVialCanvas() {
  var host = findVialBarHost();
  try {
    if (host && host.shadowRoot && typeof host.shadowRoot.querySelector === 'function') {
      var inShadow = host.shadowRoot.querySelector('canvas[data-vial-canvas="true"]');
      if (inShadow) return inShadow;
    }
  } catch (e) { /* ignore */ }
  try {
    if (window.document && window.document.querySelector) {
      return window.document.querySelector('canvas[data-vial-canvas="true"]');
    }
  } catch (e) { /* ignore */ }
  return null;
}

function mountPrismVial() {
  var tel = getPrismTelemetry();
  if (!tel) return false;
  /* 1. Telemetry bar FIRST: the vial attaches into its shadow DOM.
   * Mode 'on' mounts our own bar immediately (no external bar exists
   * on Android; 'auto' would wait 1,500 ms + 3,500 ms grace for one).
   * The shared config keeps the user's 'auto'/'on' value; only this
   * sync call forces 'on'. Runs on every mount attempt (cheap when
   * the bar already exists: sync re-uses it). */
  try {
    tel.sync({ telemetryModule: 'on' });
  } catch (e) { /* ignore */ }
  VIAL_STATE.barSeen = !!findVialBarHost();
  if (VIAL_STATE.bridge) return true;
  /* 2. Vial bridge (mounts the 96x220 canvas via __agVialCore; its
   * poll loop re-attaches when the bar/conversation appears). */
  var mod = null;
  try {
    mod = window.__agCsPulseVialBridge || null;
  } catch (e) { /* ignore */ }
  if (!mod || typeof mod.mountPulseVialBridge !== 'function') return false;
  var inst = null;
  try {
    inst = mod.mountPulseVialBridge({ win: window, doc: window.document });
  } catch (e) {
    inst = null;
  }
  if (!inst || typeof inst.destroy !== 'function') return false;
  VIAL_STATE.bridge = inst;
  VIAL_STATE.telemetry = tel;
  return true;
}

function destroyPrismVialController() {
  var br = VIAL_STATE.bridge;
  VIAL_STATE.bridge = null;
  VIAL_STATE.barSeen = false;
  if (br) {
    VIAL_STATE.destroying = true;
    try {
      if (typeof br.destroy === 'function') br.destroy();
    } catch (e) { /* ignore */ }
    VIAL_STATE.destroying = false;
  }
  var tel = VIAL_STATE.telemetry;
  VIAL_STATE.telemetry = null;
  if (tel) {
    try {
      if (typeof tel.destroy === 'function') tel.destroy();
    } catch (e) { /* ignore */ }
  }
  /* Belt-and-braces: upstream's Ch13 teardown also removes fallback
   * bar hosts; run it again in case the telemetry destroy died
   * mid-teardown (the bridge destroy already removed its own DOM). */
  try {
    if (window.document && window.document.querySelectorAll) {
      var hosts = window.document.querySelectorAll('[data-ag-prism-fallback="1"]');
      for (var i = 0; i < hosts.length; i++) {
        try {
          if (hosts[i].parentNode && typeof hosts[i].parentNode.removeChild === 'function') {
            hosts[i].parentNode.removeChild(hosts[i]);
          } else if (typeof hosts[i].remove === 'function') {
            hosts[i].remove();
          }
        } catch (e2) { /* ignore */ }
      }
    }
  } catch (e) { /* ignore */ }
}

function installPrismVial() {
  if (PRISM_VIAL_KILLED) return false;
  if (VIAL_STATE.installed) return true;
  VIAL_STATE.installed = true;
  armVialObserver();
  if (isPrismVialEnabled()) {
    mirrorVialConfig();
    mountPrismVial();
  }
  return true;
}

function syncPrismVial() {
  if (PRISM_VIAL_KILLED || !VIAL_STATE.installed) return false;
  /* Re-entrancy guard (see VIAL_STATE.destroying): never re-mount
   * mid-destroy. */
  if (VIAL_STATE.destroying) return false;
  if (isPrismVialEnabled()) {
    /* Mirror first: the bridge idles on data-ag-cs-telemetry 'off',
     * which slice A sets from the shared config (see
     * mirrorVialConfig). */
    mirrorVialConfig();
    /* Already up (bridge + bar present): light refresh only — the
     * bridge re-reads the data-ag-cs-* attrs and re-attaches if the
     * bar moved. Otherwise mount (which re-syncs the bar first). */
    if (VIAL_STATE.bridge && findVialBarHost()) {
      try {
        var br0 = VIAL_STATE.bridge;
        if (br0 && typeof br0.sync === 'function') br0.sync();
      } catch (e) { /* ignore */ }
      return true;
    }
    if (!mountPrismVial()) return false;
    /* Refresh the bridge after the app renders or the theme
     * changes (slice A calls us on every sync): the bridge re-reads
     * the data-ag-cs-* attrs and re-attaches if the bar moved. */
    try {
      var br = VIAL_STATE.bridge;
      if (br && typeof br.sync === 'function') br.sync();
    } catch (e) { /* ignore */ }
    return true;
  }
  mirrorVialConfig();
  if (VIAL_STATE.bridge || VIAL_STATE.telemetry) destroyPrismVialController();
  return false;
}

function setPrismVialEnabled(on) {
  var want = on === true || on === 'on' || on === '1' || on === 1;
  try {
    if (window.localStorage) {
      window.localStorage.setItem(PRISM_VIAL_KEY, want ? 'true' : 'false');
    }
  } catch (e) { /* ignore */ }
  /* Mirror into the shared Prism config so
   * __agPrism.getConfig().telemetryModule and the flag never disagree
   * (slice A persists ag_prism_config). 'auto' is the upstream
   * default for "on"; the adapter forces 'on' only for the immediate
   * bar sync at mount time. */
  try {
    if (window.__agPrism && typeof window.__agPrism.setConfig === 'function') {
      window.__agPrism.setConfig({ telemetryModule: want ? 'auto' : 'off' });
    }
  } catch (e) { /* ignore */ }
  return syncPrismVial();
}

function destroyPrismVial() {
  destroyPrismVialController();
  disarmVialObserver();
  VIAL_STATE.installed = false;
}

/* What feeds the vial right now? 'external' = a real host snapshot
 * (agPulseHost.getMetrics / __agPrismMetricsCall) is cached in
 * __agPrismMetricsLast with a non-local-estimate connection;
 * 'local-estimate' = the fallback's DOM-char-count estimate;
 * 'none' = no snapshot yet. */
function probePrismVialDataSource() {
  try {
    var last = window.__agPrismMetricsLast;
    if (last && typeof last.forEach === 'function') {
      var found = null;
      last.forEach(function (entry) {
        if (found) return;
        var snap = entry && entry.snap;
        if (snap && snap.connection && snap.connection !== 'local-estimate') found = snap.connection;
      });
      if (found) return 'external';
    } else if (last && typeof last.get === 'function') {
      /* Map-like without forEach in a minimal host: check values. */
      try {
        var vals = last.values ? last.values() : null;
        if (vals) {
          var it = vals.next ? vals.next() : null;
          while (it && !it.done) {
            var s2 = it.value && it.value.snap;
            if (s2 && s2.connection && s2.connection !== 'local-estimate') return 'external';
            it = vals.next();
          }
        }
      } catch (e) { /* ignore */ }
    }
  } catch (e) { /* ignore */ }
  try {
    var tel = window.__agPrismTelemetry;
    if (tel && typeof tel.getLatestSnapshot === 'function') {
      var snap = tel.getLatestSnapshot();
      if (snap && snap.connection) return snap.connection === 'local-estimate' ? 'local-estimate' : 'external';
      if (snap) return 'local-estimate';
    }
  } catch (e) { /* ignore */ }
  return 'none';
}

function getPrismVialDebug() {
  var br = VIAL_STATE.bridge;
  if (br && typeof br.getDebugState === 'function') {
    try { return br.getDebugState(); } catch (e) { /* ignore */ }
  }
  return null;
}

function getPrismVialSnapshot() {
  try {
    var tel = window.__agPrismTelemetry;
    if (tel && typeof tel.getLatestSnapshot === 'function') return tel.getLatestSnapshot();
  } catch (e) { /* ignore */ }
  return null;
}

function probePrismVial() {
  var dbg = getPrismVialDebug();
  var snap = getPrismVialSnapshot();
  var canvas = findVialCanvas();
  return {
    installed: VIAL_STATE.installed,
    enabled: isPrismVialEnabled(),
    killed: PRISM_VIAL_KILLED,
    version: PRISM_VIAL_VERSION,
    telemetryModule: isPrismVialEnabled() ? 'on' : 'off',
    mounted: !!VIAL_STATE.bridge,
    bar: !!findVialBarHost(),
    observer: !!VIAL_OBSERVER,
    vialCanvas: !!canvas,
    vialCanvasSize: canvas ? (canvas.getAttribute('width') + 'x' + canvas.getAttribute('height')) : null,
    /* dataSource is the honest label: 'local-estimate' means the
     * numbers are fabricated from DOM char counts (demo-only, NOT
     * real quota). Never present them as real usage. */
    dataSource: probePrismVialDataSource(),
    snapshotConnection: snap && snap.connection ? snap.connection : null,
    /* The vial paints the bridge's ingested model, which wins over
     * the bar's own snapshot when a real host is present. */
    snapshotModel: (dbg && dbg.model) || (snap && snap.speed && snap.speed.model) || null,
    usedFraction: dbg && typeof dbg.usedFraction === 'number' ? dbg.usedFraction : null,
    usedTokens: dbg && typeof dbg.usedTokens === 'number' ? dbg.usedTokens : null,
    attached: !!(dbg && dbg.attached),
    /* The vial canvas mounts only when the context card is OPEN
     * (upstream pt() returns early while the card is hidden); the
     * user opens it by tapping a bar chip. */
    cardOpen: !!(dbg && dbg.cardOpen),
    mode: dbg && dbg.mode ? dbg.mode : null,
    motionTier: dbg && dbg.motionTier ? dbg.motionTier : null,
    telemetry: !!window.__agPrismTelemetry,
    vialCore: !!window.__agVialCore,
    capsuleSkin: !!window.__agPrismCapsuleSkin,
    bridge: !!window.__agCsPulseVialBridge,
    bridgeInst: !!window.__agCsPulseBridgeInst,
    fallbackHost: !!(window.agPulseHost && window.agPulseHost.__prismFallback)
  };
}
