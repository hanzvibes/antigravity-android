/**
 * patches/prism-mascots/adapter.js - fork-side adapter for the vendored
 * Obsidian Prism mascots (slice D).
 *
 * Upstream: RMvdesi/obsidian-prism @ bf64fdc (v1.0.9-beta.2), GPL-3.0-only.
 * Vendored files in this bundle (verbatim, only a fork header added),
 * in Ch10 order with the reduced-motion guard first:
 * reduced-motion-guard.js, mascot-hop-transition.js, dual-mascot-rig.js
 * (upstream src/channels/registry.cjs Ch10 files list, in that order;
 * the guard is the Ch1 part the rig and the hop module both read).
 * The octopath tavern stage (vendor/clawd-mascot/octopath-stage-webgl.js
 * + tavern-atlas-data.js, 236 KB inline atlas) is NOT vendored here:
 * it is WebGL2-only with no 2D fallback, and Android WebView WebGL2 is
 * still unverified — see the octopath note below. No reference from
 * dual-mascot-rig.js to the octopath stage exists upstream, so the rig
 * works without it; the stage is gated behind isSupported() when it
 * ever lands.
 *
 * MOUNT (upstream ui-runtime.js syncCrab, mirrored, simplified):
 * the rig mounts into a stage div the adapter creates and appends to
 * the composer anchor — [data-testid="agent-input-box"] (1x in this
 * fork's web/main.js), fallback .surface-composer-card — with
 * data-ag-cs-crab-anchor="composer" on the anchor and
 * data-ag-cs-has-crab="1" on <html>. The stage is
 * div.ag-cs-crab.ag-cs-dual-stage (upstream's class), positioned by the
 * fork-side stage CSS below (adapted from upstream style.css:337,
 * 540-550 — the trimmed slice-A theme CSS does NOT carry the crab
 * rules, so the adapter ships the small subset the stage layout
 * needs). The rig itself creates the actor divs
 * (.ag-v2-mascot-actor > canvas.ag-v2-mascot-canvas, 96x84 CSS, DPR
 * cap 2 / 1 in perf mode) and the mini pile (.ag-v2-mini-pile >
 * canvas.ag-v2-mini-crab-canvas, 40x32) inside the stage, renders one
 * frame at mount, and starts the 100 ms heartbeat (400 ms DOZE).
 * The adapter passes the shared-config preset (cfg.mascot, upstream
 * default 'crab') plus the reduced-motion state from the vendored
 * guard (window.__agPrismReducedMotion()); later setState() calls
 * keep the roster / reduced-motion in sync. There is no ui-runtime
 * sync loop on the fork, so a MutationObserver (same shape as the
 * vial's) mounts once the composer renders (bundles run before React
 * does): at most one recovery attempt per second while down, and a
 * cheap per-fire anchor check while up (sync only on drift/detach). If the composer anchor
 * vanishes entirely (navigation away from a conversation) the rig is
 * disposed and the stage removed — a fresh mount on return is cheap
 * (one render + one interval) and provably correct, where a parked
 * re-attach would depend on the rig's VRAM-restore path.
 *
 * HOP TRANSFER (upstream syncCrab hop branch, mirrored): when a
 * takeover card appears ([data-testid="interaction-takeover-card"],
 * 1x in web/main.js; fallbacks .agy-takeover-frame,
 * [data-testid="side-question-panel"]) the stage hops from the
 * composer to it (anchorKind 'queued', data-ag-cs-crab-anchor=
 * "queued") via __agPrismMascotHop.runMascotHopTransition, which
 * plays dive-out -> commit -> pop-in (full 220/280 ms, subtle
 * 140/170 ms under reduced motion) and commits the move through
 * onCommitAnchor; when the card goes away the stage hops back. When
 * the hop reports animated:false (motion off / reduced motion /
 * coincident or invisible anchors) the adapter commits directly,
 * exactly as upstream does (if (!hr?.animated) reattached =
 * commitAnc()). The vertical roof hop (hop-up / gravity-land for the
 * queued composer) is NOT wired: it needs the queued-composer roof
 * height upstream tracks, which the fork has no equivalent of — the
 * stage simply hops between the two anchors.
 *
 * GATING (ship ENABLED — the design-doc default, and the upstream
 * default 'crab'): unlike the picker (touch_model_menu collision)
 * and the vial (fake quota numbers), the mascots have no reason to
 * ship dark: they collide with nothing, fabricate nothing, and their
 * perf guards hold (heartbeat pauses when hidden/blurred/dozing/
 * reduced-motion, VRAM reclaim on hide, DPR cap 2, frame-key dedup).
 * The mascots mount when enabled by one of, in precedence order:
 *   - window.__AG_PRISM_MASCOTS__ === true, or
 *   - localStorage 'ag_prism_mascot' === 'true' | '1', or
 *   - the shared Prism config mascot !== 'off'
 *     (__agPrism.getConfig().mascot, slice A foundation — default
 *     'crab').
 * localStorage 'false' | '0' explicitly disables even if the config
 * says otherwise. The slice-A kill-switch also kills this slice:
 * window.__AG_PRISM__ === false or localStorage 'ag_prism_enabled'
 * === 'false' | '0' means the mascots never mount. setEnabled()
 * writes the localStorage flag and mirrors into __agPrism.setConfig()
 * when slice A is present (enabled -> 'crab' if the config was
 * 'off', preserving a non-off preset like 'quad'; disabled -> 'off').
 * setMascot(preset) changes the roster live via rig.setState()
 * (presets crab|minis|quad|quad-minis|dual|off, plus the upstream
 * 'r:...' custom spec; 'dual' normalises to 'crab' as upstream).
 * When disabled, this bundle injects NOTHING: no stage, no canvases,
 * no hop CSS, no __agDualMascotRig instance. (The vendored module
 * globals __agDualMascotRig / __agPrismMascotArt /
 * __agPrismMascotHop / __agPrismReducedMotion* load with the bundle,
 * as the picker/vial module globals do when off — they mount nothing.)
 * Re-enable by clearing the off-ramp and reloading, or live via
 * __agPrismMascots.setEnabled(true) / __agPrism.setConfig(
 * { mascot: 'crab' }).
 *
 * PERF / MOTION (verified in the vendored code, kept as-is):
 * heartbeat setInterval 100 ms, DOZE 400 ms after 45 s idle (30 s at
 * night); isHbPaused() pauses it when the document is hidden, the
 * window blurs, the mascots doze, reduced motion is on, the picker
 * is open in a perf mode, or the host sleeps (data-ag-prism-mode=
 * 'chat' — the fork never sets that attribute, so host-sleep is
 * dormant here); syncVis() reclaims VRAM (canvas.width = 0) whenever
 * the stage is hidden/parked/detached/host-sleeping and restores it
 * on wake. The rig reads data-ag-cs-perf-mode (slice A sets it),
 * data-ag-cs-motion, data-ag-cs-ignore-rm and data-ag-cs-win-blur
 * (the fork never sets win-blur; the rig then falls back to its own
 * window blur listener + document.hidden, which is the correct
 * default). The adapter listens for the guard's 'ag-prism-rm-change'
 * event and re-syncs the rig's reducedMotion via setState() — and
 * because this bundle installs window.__agPrismReducedMotion, the
 * slice-C vial bridge (which calls W.__agPrismReducedMotion?.()
 * first, matchMedia second) now reads through the guard too.
 *
 * NOT WIRED (upstream syncCrab inputs the fork has no equivalent of):
 * streaming / streamTier / hasError / orchestrator / yieldMode /
 * popover widths / camp — the rig runs on its own timers instead
 * (idle patrol, doze, theater duets, pointer activity). The mascots
 * therefore will NOT react to stream start/stop or effort-tier
 * changes; they idle, patrol and doze on their own. Composer
 * pointerdown notifies the rig ('activity') so a tap wakes a dozing
 * mascot. The crystal rim light (rig.setRimLight) is not wired
 * either — the rim canvas is slice A's unmounted companion module.
 *
 * OCTOPATH TAVERN STAGE (deferred, NOT in this PR):
 * vendor/clawd-mascot/octopath-stage-webgl.js (83,926 B) +
 * tavern-atlas-data.js (236,452 B inline atlas) are WebGL2-ONLY with
 * no 2D fallback and no internal rAF (caller-driven render). Android
 * WebView WebGL2 is unverified, so the stage stays out until a device
 * proves WebGL2 works — gate any future inclusion behind
 * isSupported(), and do not vendor the 236 KB atlas until then. Note
 * vendor/clawd-mascot/* is upstream Ch9 (settings), NOT Ch10 — it
 * must not be vendored as part of the rig.
 *
 * Wiring into slice A: the mascots read the data-ag-cs-* attributes
 * and __agPrism.getState().cfg that PR #19 provides, and reuse the
 * loader's notifyPrismMascots() hook (theme sync re-syncs the
 * mascots, theme destroy tears them down). This bundle duplicates
 * nothing; if slice A was killed, the mascots still mount on their
 * own flag with default theming.
 */
'use strict';

if (window.__agPrismMascots && window.__agPrismMascots.__installed) {
  return;
}

var PRISM_MASCOTS_VERSION = '1.0.9-beta.2+fork-d1';
var PRISM_MASCOTS_KEY = 'ag_prism_mascot';

/* Slice-A kill-switch, mirrored: if the theme core is killed, the
 * mascots (a Prism slice) are killed too. */
var PRISM_MASCOTS_KILLED = false;
try {
  if (window.__AG_PRISM__ === false) PRISM_MASCOTS_KILLED = true;
} catch (e) { /* ignore */ }
try {
  var _mascotsEnabledStored = window.localStorage && window.localStorage.getItem('ag_prism_enabled');
  if (_mascotsEnabledStored === 'false' || _mascotsEnabledStored === '0') PRISM_MASCOTS_KILLED = true;
} catch (e) { /* ignore */ }

var MASCOTS_STATE = {
  installed: false,
  rig: null,
  stage: null,
  /* 'composer' | 'queued' | null — which anchor the stage is
   * currently attached to (upstream's anchorKind). */
  anchorKind: null,
  anchorEl: null,
  stageCss: false,
  /* Re-entrancy guard (same shape as the vial's): a destroy that
   * syncs slice A must not re-mount the mascots mid-destroy. While
   * destroying is true, syncPrismMascots() is a no-op; a later
   * explicit install()/sync() re-mounts normally. */
  destroying: false
};

var doc = null;
try { doc = window.document || null; } catch (e) { /* ignore */ }

/* The fork has no ui-runtime sync loop calling syncCrab() on every
 * render, and the bundles run before React renders the conversation
 * — so mascots enabled at load would never mount if the adapter only
 * ran once. A lightweight MutationObserver (same shape as the vial's)
 * re-syncs when the DOM changes: at most one recovery attempt per
 * second while down. While up, the callback runs a cheap per-fire
 * check (two querySelectors, sync only on anchor drift or
 * detachment) — the takeover appearing or going away is a discrete
 * attention event and the hop must follow promptly, so the live path
 * is deliberately unthrottled. */
var MASCOTS_OBSERVER = null;
var MASCOTS_LAST_RECOVER_AT = 0;

function onMascotsDomChanged() {
  try {
    if (!MASCOTS_STATE.installed || MASCOTS_STATE.destroying) return;
    if (!isPrismMascotsEnabled()) return;
    if (MASCOTS_STATE.rig && MASCOTS_STATE.stage) {
      /* Attached means connected to the document, not merely having
       * a parent: removing the composer from the page leaves the
       * stage parented to the detached composer. */
      var connected = false;
      try {
        connected = MASCOTS_STATE.stage.isConnected !== false && !!MASCOTS_STATE.stage.parentNode;
      } catch (e) {
        connected = !!MASCOTS_STATE.stage.parentNode;
      }
      if (connected) {
        /* Still attached — but the desired anchor may have moved
         * (a takeover card appeared or went away). Anchor drift is
         * a discrete event worth acting on promptly, so sync
         * directly; syncPrismMascots() itself hops (or commits) as
         * needed. */
        var desired = findDesiredAnchor();
        if (desired && desired.el !== MASCOTS_STATE.anchorEl) syncPrismMascots();
        return;
      }
      /* Detached (anchor gone): dispose now — the anchor is
       * provably gone, not merely slow to render. A fresh mount
       * follows when an anchor reappears. */
      syncPrismMascots();
      return;
    }
    var now = Date.now();
    if (now - MASCOTS_LAST_RECOVER_AT < 1000) return;
    MASCOTS_LAST_RECOVER_AT = now;
    syncPrismMascots();
  } catch (e) { /* ignore */ }
}

function armMascotsObserver() {
  if (MASCOTS_OBSERVER || !window.MutationObserver || !doc) return;
  try {
    MASCOTS_OBSERVER = new MutationObserver(function () { onMascotsDomChanged(); });
    var root = doc.body || doc.documentElement;
    MASCOTS_OBSERVER.observe(root, { childList: true, subtree: true });
  } catch (e) {
    MASCOTS_OBSERVER = null;
  }
}

function disarmMascotsObserver() {
  try {
    if (MASCOTS_OBSERVER) MASCOTS_OBSERVER.disconnect();
  } catch (e) { /* ignore */ }
  MASCOTS_OBSERVER = null;
}

/* Upstream src/config/schema.cjs normalizeMascotConfigValue, mirrored:
 * 'dual' normalises to 'crab'; presets as-is; 'r:...' custom specs
 * pass the rig's own grammar (parseMascotSpec); anything else is
 * invalid (null). */
function normalizeMascotValue(raw) {
  if (typeof raw !== 'string') return null;
  if (raw === 'dual') return 'crab';
  if (raw === 'off' || raw === 'crab' || raw === 'minis' || raw === 'quad' || raw === 'quad-minis') return raw;
  if (raw.indexOf('r:') !== 0 || raw.length <= 2) return null;
  if (!/^r:(?:([ckdw][0-4](?:,[ckdw][0-4])*)?(\+m)?)$/.exec(raw)) return null;
  return raw;
}

function getSharedMascotPreset() {
  try {
    var prism = window.__agPrism;
    if (prism && typeof prism.getConfig === 'function') {
      var v = normalizeMascotValue(prism.getConfig().mascot);
      if (v !== null) return v;
    }
  } catch (e) { /* ignore */ }
  return 'crab';
}

function isPrismMascotsEnabled() {
  if (PRISM_MASCOTS_KILLED) return false;
  try {
    if (window.__AG_PRISM_MASCOTS__ === true) return true;
  } catch (e) { /* ignore */ }
  try {
    if (window.localStorage) {
      var v = window.localStorage.getItem(PRISM_MASCOTS_KEY);
      if (v === 'true' || v === '1') return true;
      if (v === 'false' || v === '0') return false;
    }
  } catch (e) { /* ignore */ }
  /* Default ON (upstream default 'crab'): the shared config decides.
   * An explicit flag 'false' above already returned false; any other
   * stored value falls through to the config. */
  try {
    if (window.__agPrism && typeof window.__agPrism.getConfig === 'function') {
      return window.__agPrism.getConfig().mascot !== 'off';
    }
  } catch (e) { /* ignore */ }
  return true;
}

/* Keep the shared config and the flag from disagreeing (the picker
 * and vial do the same in setEnabled). Enabled -> 'crab' if the
 * config was 'off' (preserving a non-off preset like 'quad');
 * explicit flag 'false' -> 'off'. setConfig only syncs when the
 * value changes, so the notify->sync re-entry terminates. */
function mirrorMascotsConfig() {
  try {
    var prism = window.__agPrism;
    if (!prism || typeof prism.getConfig !== 'function' || typeof prism.setConfig !== 'function') return;
    var cfgVal = prism.getConfig().mascot;
    if (isPrismMascotsEnabled()) {
      if (cfgVal === 'off') prism.setConfig({ mascot: 'crab' });
      return;
    }
    var flag = null;
    try {
      flag = window.localStorage ? window.localStorage.getItem(PRISM_MASCOTS_KEY) : null;
    } catch (e) { /* ignore */ }
    if ((flag === 'false' || flag === '0') && cfgVal !== 'off') {
      prism.setConfig({ mascot: 'off' });
    }
  } catch (e) { /* ignore */ }
}

/* Reduced motion, through the vendored guard when present (this
 * bundle installs it first), else the same priority the guard
 * implements: data-ag-cs-motion=off > data-ag-cs-ignore-rm=1 >
 * prefers-reduced-motion. */
function isPrismMascotsReducedMotion() {
  try {
    if (window.__agPrismReducedMotion && typeof window.__agPrismReducedMotion === 'function') {
      return !!window.__agPrismReducedMotion();
    }
  } catch (e) { /* ignore */ }
  try {
    var html = doc && doc.documentElement;
    if (html && typeof html.getAttribute === 'function') {
      if (html.getAttribute('data-ag-cs-motion') === 'off') return true;
      if (html.getAttribute('data-ag-cs-ignore-rm') === '1') return false;
    }
  } catch (e) { /* ignore */ }
  try {
    if (window.matchMedia) return !!window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (e) { /* ignore */ }
  return false;
}

function getMascotMotionLevel() {
  try {
    var html = doc && doc.documentElement;
    if (html && typeof html.getAttribute === 'function') {
      var v = html.getAttribute('data-ag-cs-motion');
      if (v === 'off' || v === 'subtle' || v === 'standard' || v === 'ultra') return v;
    }
  } catch (e) { /* ignore */ }
  try {
    if (window.__agPrism && typeof window.__agPrism.getConfig === 'function') {
      var ml = window.__agPrism.getConfig().motionLevel;
      if (ml === 'off' || ml === 'subtle' || ml === 'standard' || ml === 'ultra') return ml;
    }
  } catch (e) { /* ignore */ }
  return 'standard';
}

/* --- anchors ------------------------------------------------------- */
/* Composer anchor: [data-testid="agent-input-box"] (1x in this fork's
 * web/main.js), fallback .surface-composer-card (upstream's primary
 * composer selector). Takeover anchor: [data-testid=
 * "interaction-takeover-card"] (1x in web/main.js), fallbacks
 * .agy-takeover-frame and [data-testid="side-question-panel"] (the
 * hop module's TAKEOVER_BOX_SEL). conversation-view (4x) and
 * autoscrollViewport bound the hop's pane scope upstream, but the
 * stage itself anchors to the composer/takeover cards, not to them. */
function findComposerAnchor() {
  try {
    if (!doc || !doc.querySelector) return null;
    return doc.querySelector('[data-testid="agent-input-box"], .surface-composer-card');
  } catch (e) {
    return null;
  }
}

function findTakeoverAnchor() {
  try {
    if (!doc || !doc.querySelector) return null;
    return doc.querySelector('[data-testid="interaction-takeover-card"], .agy-takeover-frame, [data-testid="side-question-panel"]');
  } catch (e) {
    return null;
  }
}

/* Desired anchor: the takeover card wins while it is present (the
 * mascots hop to where the user's attention is), else the composer. */
function findDesiredAnchor() {
  var tk = findTakeoverAnchor();
  if (tk) return { el: tk, kind: 'queued' };
  var cp = findComposerAnchor();
  if (cp) return { el: cp, kind: 'composer' };
  return null;
}

/* --- stage CSS ----------------------------------------------------- */
/* Fork-side stage CSS, adapted from upstream style.css:337, 540-550
 * (GPL-3.0, see NOTICE-PRISM.md): the trimmed slice-A theme CSS does
 * NOT carry the crab rules, so the adapter ships the small subset
 * the stage layout needs. The hop keyframes are NOT here — the
 * vendored hop module injects its own <style
 * id="ag-prism-mascot-hop-style"> via ensureStyle(). The rig injects
 * its own habitat-light style. Peek/clip rules for the open model
 * menu are deliberately NOT copied: the fork's model menu state is
 * the picker's business, not the mascots'. */
var MASCOTS_STAGE_CSS_ID = 'ag-prism-mascot-css';
var MASCOTS_STAGE_CSS = [
  '[data-ag-cs-crab-anchor="composer"]{position:relative!important}',
  '[data-ag-cs-crab-anchor="queued"]{position:relative!important;overflow:visible!important}',
  '.ag-cs-crab.ag-cs-dual-stage,.ag-cs-dual-stage{position:absolute;inset-inline:0;width:auto;bottom:calc(100% - 9px);height:84px;z-index:22;visibility:visible;pointer-events:none;user-select:none;overflow:visible}',
  '.ag-cs-dual-stage .ag-v2-mascot-actor{position:absolute;inset:auto auto 0 0;width:96px;height:84px;pointer-events:auto;cursor:grab;touch-action:none;outline:0}',
  '.ag-cs-dual-stage .ag-v2-mascot-actor::after{content:"";position:absolute;left:50%;bottom:5px;width:44px;height:8px;transform:translateX(-50%);border-radius:999px;background:radial-gradient(50% 50% at 50% 50%,rgba(0,0,0,.42),rgba(0,0,0,.16) 58%,transparent);pointer-events:none;z-index:0}',
  '.ag-cs-dual-stage .ag-v2-mascot-canvas{position:relative;z-index:1;width:96px;height:84px;display:block;image-rendering:pixelated;pointer-events:none}',
  '.ag-cs-dual-stage .ag-v2-mini-pile{position:absolute;left:12px;bottom:1px;height:32px;display:none;align-items:flex-end;pointer-events:none;z-index:20}',
  '.ag-cs-dual-stage .ag-v2-mini-crab-canvas{position:absolute;inset:auto auto 0 0;width:40px;height:32px;image-rendering:pixelated;pointer-events:none}'
].join('\n');

function injectMascotsStageCss() {
  if (MASCOTS_STATE.stageCss) return true;
  try {
    if (!doc || !doc.head || typeof doc.createElement !== 'function') return false;
    var el = doc.getElementById ? doc.getElementById(MASCOTS_STAGE_CSS_ID) : null;
    if (!el) {
      el = doc.createElement('style');
      el.setAttribute('id', MASCOTS_STAGE_CSS_ID);
      el.setAttribute('data-ag-owned', '1');
      doc.head.appendChild(el);
    }
    el.textContent = MASCOTS_STAGE_CSS;
    MASCOTS_STATE.stageCss = true;
    return true;
  } catch (e) {
    return false;
  }
}

function removeMascotsStageCss() {
  try {
    var el = doc && doc.getElementById ? doc.getElementById(MASCOTS_STAGE_CSS_ID) : null;
    if (!el) {
      MASCOTS_STATE.stageCss = false;
      return;
    }
    if (el.parentNode && typeof el.parentNode.removeChild === 'function') {
      el.parentNode.removeChild(el);
    } else if (typeof el.remove === 'function') {
      el.remove();
    }
  } catch (e) { /* ignore */ }
  MASCOTS_STATE.stageCss = false;
}

/* The hop module injects its own keyframe style; ensure it exists
 * from install time (runMascotHopTransition also calls it, but only
 * when a hop actually runs). */
function ensureMascotHopStyle() {
  try {
    var hop = window.__agPrismMascotHop;
    if (hop && typeof hop.ensureStyle === 'function') hop.ensureStyle(doc);
  } catch (e) { /* ignore */ }
}

/* --- mount / transfer / teardown ---------------------------------- */
function setHasCrabAttr(on) {
  try {
    var html = doc && doc.documentElement;
    if (!html || typeof html.setAttribute !== 'function') return;
    if (on) {
      if (html.getAttribute('data-ag-cs-has-crab') !== '1') html.setAttribute('data-ag-cs-has-crab', '1');
    } else if (typeof html.removeAttribute === 'function') {
      html.removeAttribute('data-ag-cs-has-crab');
    }
  } catch (e) { /* ignore */ }
}

function setAnchorAttr(el, kind) {
  try {
    if (el && typeof el.setAttribute === 'function') el.setAttribute('data-ag-cs-crab-anchor', kind);
  } catch (e) { /* ignore */ }
}

function clearAnchorAttr(el) {
  try {
    if (el && typeof el.removeAttribute === 'function') el.removeAttribute('data-ag-cs-crab-anchor');
  } catch (e) { /* ignore */ }
}

function getMascotRigModule() {
  try {
    var mod = window.__agDualMascotRig;
    if (mod && typeof mod.mountDualMascotStage === 'function') return mod;
  } catch (e) { /* ignore */ }
  return null;
}

function getMascotHopModule() {
  try {
    var hop = window.__agPrismMascotHop;
    if (hop && typeof hop.runMascotHopTransition === 'function') return hop;
  } catch (e) { /* ignore */ }
  return null;
}

/* Commit the stage to an anchor: append the stage, stamp the anchor
 * kind on it, clear the previous anchor's stamp. Returns false when
 * the anchor is gone (caller disposes instead). */
function commitStageToAnchor(anchor) {
  if (!anchor || !anchor.el || !MASCOTS_STATE.stage) return false;
  try {
    if (anchor.el.isConnected === false) return false;
  } catch (e) { /* ignore */ }
  try {
    if (MASCOTS_STATE.anchorEl && MASCOTS_STATE.anchorEl !== anchor.el) clearAnchorAttr(MASCOTS_STATE.anchorEl);
    anchor.el.appendChild(MASCOTS_STATE.stage);
    setAnchorAttr(anchor.el, anchor.kind);
    MASCOTS_STATE.anchorEl = anchor.el;
    MASCOTS_STATE.anchorKind = anchor.kind;
    setHasCrabAttr(true);
    return true;
  } catch (e) {
    return false;
  }
}

/* Mount the rig into a fresh stage on the desired anchor. Called
 * only when no live rig exists — but guard anyway: mirrorMascotsConfig()
 * below can re-enter through setConfig -> notifyPrismMascots ->
 * syncPrismMascots and mount the rig before install's own mount call
 * runs (the vial's mount has the same guard). */
function mountPrismMascots() {
  if (MASCOTS_STATE.rig && MASCOTS_STATE.stage) return true;
  var mod = getMascotRigModule();
  if (!mod) return false;
  var anchor = findDesiredAnchor();
  if (!anchor) return false;
  injectMascotsStageCss();
  ensureMascotHopStyle();
  var stage = null;
  try {
    stage = doc.createElement('div');
    stage.className = 'ag-cs-crab ag-cs-dual-stage';
    stage.setAttribute('data-mascot-stage', 'true');
    stage.setAttribute('aria-hidden', 'true');
    stage.setAttribute('data-ag-no-i18n', '');
    stage.setAttribute('data-ag-owned', '1');
  } catch (e) {
    return false;
  }
  MASCOTS_STATE.stage = stage;
  if (!commitStageToAnchor(anchor)) {
    MASCOTS_STATE.stage = null;
    return false;
  }
  var rig = null;
  try {
    rig = mod.mountDualMascotStage(stage, {
      mascot: getSharedMascotPreset(),
      reducedMotion: isPrismMascotsReducedMotion()
    });
  } catch (e) {
    rig = null;
  }
  if (!rig || typeof rig.dispose !== 'function') {
    /* Mount failed halfway: remove the empty stage so a later retry
     * starts clean. */
    try {
      if (stage.parentNode) stage.parentNode.removeChild(stage);
    } catch (e2) { /* ignore */ }
    clearAnchorAttr(anchor.el);
    setHasCrabAttr(false);
    MASCOTS_STATE.stage = null;
    MASCOTS_STATE.anchorEl = null;
    MASCOTS_STATE.anchorKind = null;
    return false;
  }
  MASCOTS_STATE.rig = rig;
  return true;
}

/* Transfer the live stage to another anchor, hopping when the hop
 * module animates, committing directly when it does not (upstream:
 * if (!hr?.animated) reattached = commitAnc()). */
function transferMascotsStage(anchor) {
  var stage = MASCOTS_STATE.stage;
  var fromAnchor = MASCOTS_STATE.anchorEl;
  if (!stage || !anchor || !anchor.el) return false;
  if (fromAnchor === anchor.el) return true;
  var hop = getMascotHopModule();
  var committed = false;
  var commit = function () {
    committed = commitStageToAnchor(anchor);
    if (committed) {
      try {
        if (MASCOTS_STATE.rig && typeof MASCOTS_STATE.rig.syncPowerState === 'function') {
          MASCOTS_STATE.rig.syncPowerState();
        }
      } catch (e) { /* ignore */ }
    }
    return committed;
  };
  if (hop) {
    var hr = null;
    try {
      hr = hop.runMascotHopTransition({
        stageEl: stage,
        fromAnchor: fromAnchor,
        toAnchor: anchor.el,
        anchorKind: anchor.kind,
        motionLevel: getMascotMotionLevel(),
        reducedMotion: isPrismMascotsReducedMotion(),
        doc: doc,
        win: window,
        onCommitAnchor: commit
      });
    } catch (e) {
      hr = null;
    }
    if (hr && hr.animated) return true;
    /* Not animated (motion off / reduced motion / coincident or
     * invisible anchors): the hop module already cancelled any
     * active transition; commit directly. */
    if (hr && hr.reason === 'same-anchor') return true;
    return commit();
  }
  return commit();
}

function destroyPrismMascotsController() {
  var rig = MASCOTS_STATE.rig;
  MASCOTS_STATE.rig = null;
  if (rig) {
    MASCOTS_STATE.destroying = true;
    try {
      if (typeof rig.dispose === 'function') rig.dispose();
    } catch (e) { /* ignore */ }
    MASCOTS_STATE.destroying = false;
  }
  try {
    var hop = window.__agPrismMascotHop;
    if (hop && typeof hop.cancelForStage === 'function' && MASCOTS_STATE.stage) {
      hop.cancelForStage(MASCOTS_STATE.stage);
    }
  } catch (e) { /* ignore */ }
  var stage = MASCOTS_STATE.stage;
  MASCOTS_STATE.stage = null;
  if (stage) {
    try {
      if (stage.parentNode && typeof stage.parentNode.removeChild === 'function') {
        stage.parentNode.removeChild(stage);
      } else if (typeof stage.remove === 'function') {
        stage.remove();
      }
    } catch (e) { /* ignore */ }
  }
  clearAnchorAttr(MASCOTS_STATE.anchorEl);
  MASCOTS_STATE.anchorEl = null;
  MASCOTS_STATE.anchorKind = null;
  setHasCrabAttr(false);
  removeMascotsStageCss();
  /* Belt-and-braces: upstream's Ch10 teardown also removes the hop
   * style element and any orphaned stage/habitat nodes; run the same
   * sweep in case the rig dispose died mid-teardown. The vendored
   * module globals (__agDualMascotRig / __agPrismMascotArt /
   * __agPrismMascotHop / __agPrismReducedMotion*) stay loaded, as
   * the picker/vial module globals do across a destroy — only the
   * mounted instance, stage and CSS go. */
  try {
    if (doc && doc.getElementById) {
      var hopStyle = doc.getElementById('ag-prism-mascot-hop-style');
      if (hopStyle) {
        if (hopStyle.parentNode && typeof hopStyle.parentNode.removeChild === 'function') {
          hopStyle.parentNode.removeChild(hopStyle);
        } else if (typeof hopStyle.remove === 'function') {
          hopStyle.remove();
        }
      }
    }
  } catch (e) { /* ignore */ }
  try {
    if (doc && doc.querySelectorAll) {
      var orphans = doc.querySelectorAll('.ag-cs-crab, .ag-cs-dual-stage, .ag-cs-crab-stage, .ag-cs-mascot-stage, .ag-v2-mascot-stage, .ag-v2-habitat-prop, .ag-prism-mascot-hop-layer');
      for (var i = 0; i < orphans.length; i++) {
        try {
          var n = orphans[i];
          if (n === stage) continue;
          if (n.__agMascotApi && typeof n.__agMascotApi.dispose === 'function') n.__agMascotApi.dispose();
          if (n.parentNode && typeof n.parentNode.removeChild === 'function') {
            n.parentNode.removeChild(n);
          } else if (typeof n.remove === 'function') {
            n.remove();
          }
        } catch (e2) { /* ignore */ }
      }
    }
  } catch (e) { /* ignore */ }
}

/* A tap on the composer wakes a dozing mascot (upstream notifies
 * 'activity' from rim pointer events; the fork has no rim, so the
 * composer pointerdown is the equivalent nudge). Delegated on the
 * document so it works for a composer rendered after install. */
var MASCOTS_ACTIVITY_ARMED = false;

function onMascotsPointerDown(ev) {
  try {
    if (!MASCOTS_STATE.rig || !ev || !ev.target) return;
    var t = ev.target;
    var el = t.nodeType === 1 ? t : (t.parentElement || t.parentNode || null);
    if (!el || typeof el.closest !== 'function') return;
    if (!el.closest('[data-testid="agent-input-box"], .surface-composer-card')) return;
    if (typeof MASCOTS_STATE.rig.notify === 'function') MASCOTS_STATE.rig.notify('activity', {});
  } catch (e) { /* ignore */ }
}

function armMascotsActivity() {
  if (MASCOTS_ACTIVITY_ARMED || !doc || typeof doc.addEventListener !== 'function') return;
  try {
    doc.addEventListener('pointerdown', onMascotsPointerDown, true);
    MASCOTS_ACTIVITY_ARMED = true;
  } catch (e) { /* ignore */ }
}

function disarmMascotsActivity() {
  if (!MASCOTS_ACTIVITY_ARMED || !doc || typeof doc.removeEventListener !== 'function') return;
  try {
    doc.removeEventListener('pointerdown', onMascotsPointerDown, true);
  } catch (e) { /* ignore */ }
  MASCOTS_ACTIVITY_ARMED = false;
}

/* The guard dispatches 'ag-prism-rm-change' when the ignore-rm flag
 * flips; the rig also watches matchMedia itself, so this is the
 * belt-and-braces path for the data-ag-cs-motion=off / ignore-rm
 * flips. */
var MASCOTS_RM_ARMED = false;

function onMascotsRmChange() {
  try {
    if (!MASCOTS_STATE.installed || MASCOTS_STATE.destroying) return;
    if (!MASCOTS_STATE.rig) return;
    if (typeof MASCOTS_STATE.rig.setState === 'function') {
      MASCOTS_STATE.rig.setState({ reducedMotion: isPrismMascotsReducedMotion() });
    }
  } catch (e) { /* ignore */ }
}

function armMascotsRmListener() {
  if (MASCOTS_RM_ARMED) return;
  try {
    if (window.addEventListener) window.addEventListener('ag-prism-rm-change', onMascotsRmChange);
    MASCOTS_RM_ARMED = true;
  } catch (e) { /* ignore */ }
}

function disarmMascotsRmListener() {
  if (!MASCOTS_RM_ARMED) return;
  try {
    if (window.removeEventListener) window.removeEventListener('ag-prism-rm-change', onMascotsRmChange);
  } catch (e) { /* ignore */ }
  MASCOTS_RM_ARMED = false;
}

function installPrismMascots() {
  if (PRISM_MASCOTS_KILLED) return false;
  if (MASCOTS_STATE.installed) return true;
  MASCOTS_STATE.installed = true;
  armMascotsObserver();
  armMascotsActivity();
  armMascotsRmListener();
  /* Mirror first, in both directions: an explicit flag 'false' must
   * land in the config at load (not only on the next theme sync),
   * and an enabled flag must lift a stale 'off' config. The mirror
   * can re-enter through setConfig -> notifyPrismMascots -> sync
   * and mount the rig already; mountPrismMascots() guards that. */
  mirrorMascotsConfig();
  if (isPrismMascotsEnabled()) {
    mountPrismMascots();
  }
  return true;
}

function syncPrismMascots() {
  if (PRISM_MASCOTS_KILLED || !MASCOTS_STATE.installed) return false;
  /* Re-entrancy guard (see MASCOTS_STATE.destroying): never re-mount
   * mid-destroy. */
  if (MASCOTS_STATE.destroying) return false;
  if (isPrismMascotsEnabled()) {
    /* Mirror first: the rig reads the shared config preset at mount
     * and via setState; the flag and the config must agree. */
    mirrorMascotsConfig();
    var anchor = findDesiredAnchor();
    if (MASCOTS_STATE.rig && MASCOTS_STATE.stage) {
      if (!anchor) {
        /* No anchor anywhere (navigated away): dispose; a fresh
         * mount follows when an anchor reappears. */
        destroyPrismMascotsController();
        return false;
      }
      /* Live: keep the roster + reduced-motion in sync, then hop
       * if the desired anchor changed (takeover appeared / went
       * away). */
      try {
        if (typeof MASCOTS_STATE.rig.setState === 'function') {
          MASCOTS_STATE.rig.setState({
            mascot: getSharedMascotPreset(),
            reducedMotion: isPrismMascotsReducedMotion()
          });
        }
      } catch (e) { /* ignore */ }
      if (MASCOTS_STATE.anchorEl !== anchor.el) transferMascotsStage(anchor);
      return true;
    }
    if (!anchor) return false;
    return mountPrismMascots();
  }
  mirrorMascotsConfig();
  if (MASCOTS_STATE.rig || MASCOTS_STATE.stage) destroyPrismMascotsController();
  return false;
}

function setPrismMascotsEnabled(on) {
  var want = on === true || on === 'on' || on === '1' || on === 1;
  try {
    if (window.localStorage) {
      window.localStorage.setItem(PRISM_MASCOTS_KEY, want ? 'true' : 'false');
    }
  } catch (e) { /* ignore */ }
  /* Mirror into the shared Prism config so
   * __agPrism.getConfig().mascot and the flag never disagree:
   * enabled -> 'crab' if the config was 'off' (preserving a
   * non-off preset); disabled -> 'off'. */
  try {
    if (window.__agPrism && typeof window.__agPrism.setConfig === 'function') {
      var cur = null;
      try { cur = window.__agPrism.getConfig().mascot; } catch (e2) { /* ignore */ }
      window.__agPrism.setConfig({ mascot: want ? (cur && cur !== 'off' ? cur : 'crab') : 'off' });
    }
  } catch (e) { /* ignore */ }
  return syncPrismMascots();
}

function setPrismMascotPreset(preset) {
  var v = normalizeMascotValue(preset);
  if (v === null) return false;
  try {
    if (window.__agPrism && typeof window.__agPrism.setConfig === 'function') {
      window.__agPrism.setConfig({ mascot: v });
    }
  } catch (e) { /* ignore */ }
  /* Without slice A there is no shared config to mirror into: drive
   * the live rig directly and persist the choice as the flag. */
  try {
    if (window.__agPrism && typeof window.__agPrism.getConfig === 'function') {
      /* Slice A present: its setConfig already syncs us (via
       * notifyPrismMascots). */
      return syncPrismMascots();
    }
  } catch (e) { /* ignore */ }
  try {
    if (window.localStorage) {
      window.localStorage.setItem(PRISM_MASCOTS_KEY, v === 'off' ? 'false' : 'true');
    }
  } catch (e) { /* ignore */ }
  if (v === 'off') {
    if (MASCOTS_STATE.rig || MASCOTS_STATE.stage) destroyPrismMascotsController();
    return false;
  }
  if (MASCOTS_STATE.rig && typeof MASCOTS_STATE.rig.setState === 'function') {
    try { MASCOTS_STATE.rig.setState({ mascot: v }); } catch (e) { /* ignore */ }
  }
  return syncPrismMascots();
}

function destroyPrismMascots() {
  destroyPrismMascotsController();
  disarmMascotsObserver();
  disarmMascotsActivity();
  disarmMascotsRmListener();
  MASCOTS_STATE.installed = false;
}

function getPrismMascotsDebug() {
  var rig = MASCOTS_STATE.rig;
  if (rig && typeof rig.getDebugState === 'function') {
    try { return rig.getDebugState(); } catch (e) { /* ignore */ }
  }
  return null;
}

function probePrismMascots() {
  var dbg = getPrismMascotsDebug();
  var stage = MASCOTS_STATE.stage;
  var canvas = null;
  try {
    if (stage && typeof stage.querySelector === 'function') {
      canvas = stage.querySelector('canvas.ag-v2-mascot-canvas');
    }
  } catch (e) { /* ignore */ }
  var hopProfile = null;
  try {
    var hop = window.__agPrismMascotHop;
    if (hop && typeof hop.resolveHopMotionProfile === 'function') {
      hopProfile = hop.resolveHopMotionProfile({
        motionLevel: getMascotMotionLevel(),
        reducedMotion: isPrismMascotsReducedMotion(),
        doc: doc,
        win: window
      });
    }
  } catch (e) { /* ignore */ }
  var perf = dbg && dbg.perf ? dbg.perf : null;
  /* Actor/mini counts from the mounted DOM, not the snapshot: the
   * rig's snapshot lists the three mini slots even when the pile is
   * off (minis:false), while the DOM only holds mounted canvases. */
  var actorCount = 0;
  var miniCount = 0;
  try {
    if (stage && typeof stage.querySelectorAll === 'function') {
      actorCount = stage.querySelectorAll('.ag-v2-mascot-actor').length;
      miniCount = stage.querySelectorAll('canvas.ag-v2-mini-crab-canvas').length;
    }
  } catch (e) { /* ignore */ }
  return {
    installed: MASCOTS_STATE.installed,
    enabled: isPrismMascotsEnabled(),
    killed: PRISM_MASCOTS_KILLED,
    version: PRISM_MASCOTS_VERSION,
    mascot: getSharedMascotPreset(),
    mounted: !!MASCOTS_STATE.rig,
    stage: !!stage,
    stageConnected: !!(stage && stage.parentNode),
    anchor: MASCOTS_STATE.anchorKind,
    anchorTestId: (function () {
      try {
        if (!MASCOTS_STATE.anchorEl) return null;
        return MASCOTS_STATE.anchorEl.getAttribute('data-testid') || null;
      } catch (e) { return null; }
    })(),
    observer: !!MASCOTS_OBSERVER,
    actors: actorCount,
    actorIds: dbg && dbg.actors ? dbg.actors.map(function (a) { return a.id; }) : [],
    minis: miniCount,
    reducedMotion: isPrismMascotsReducedMotion(),
    hopMode: hopProfile ? hopProfile.mode : null,
    hopEnabled: hopProfile ? !!hopProfile.enabled : false,
    /* Heartbeat / VRAM state, straight from the rig's own snapshot:
     * timerIntervalMs 0 = heartbeat paused, timerPaused covers
     * hidden/blurred/dozing/reduced-motion, vramReclaimed means the
     * canvases are 0x0 until wake. */
    heartbeatMs: perf && typeof perf.timerIntervalMs === 'number' ? perf.timerIntervalMs : null,
    heartbeatPaused: perf ? !!perf.timerPaused : null,
    vramReclaimed: perf ? !!perf.vramReclaimed : null,
    canvasSize: canvas ? (canvas.width + 'x' + canvas.height) : null,
    dozing: dbg ? !!dbg.dozing : null,
    stageCss: MASCOTS_STATE.stageCss,
    hopCss: (function () {
      try {
        return !!(doc && doc.getElementById && doc.getElementById('ag-prism-mascot-hop-style'));
      } catch (e) { return false; }
    })(),
    guard: !!window.__agPrismReducedMotionGuard,
    hop: !!window.__agPrismMascotHop,
    rig: !!window.__agDualMascotRig,
    rigArt: !!window.__agPrismMascotArt,
    /* The octopath tavern stage is DEFERRED (WebGL2-only, no 2D
     * fallback, WebView WebGL2 unverified): never mounted by this
     * slice. */
    octopath: 'deferred'
  };
}
