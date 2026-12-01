/**
 * patches/prism/config.js - Prism theme-core config, guard and kill-switch.
 *
 * First fragment: if the patch already installed, exit the whole IIFE.
 * If the kill-switch is off, exit the whole IIFE with zero injection
 * (no style element, no attributes, no observers, no __agPrism).
 *
 * Kill-switch (ship ENABLED, two off-ramps, either disables the slice):
 *   - window.__AG_PRISM__ === false (boolean guard, read at install time)
 *   - localStorage 'ag_prism_enabled' === 'false' | '0' (following the
 *     ag_desktop_mode precedent in patch_main.py: getItem/setItem in
 *     try/catch, safe default). Absent key = enabled.
 * Re-enable by clearing the off-ramp and reloading the page (the bundle
 * runs once per page load).
 *
 * Upstream: RMvdesi/obsidian-prism @ bf64fdc (v1.0.9-beta.2), GPL-3.0-only.
 * Config keys/values below mirror src/config/schema.cjs defaults for the
 * slice-A subset; the rest of the schema arrives with later slices.
 */
'use strict';

if (window.__agPrism && window.__agPrism.__installed) {
  return;
}

var PRISM_VERSION = '1.0.9-beta.2+fork-a1';
var PRISM_KILLED = false;
try {
  if (window.__AG_PRISM__ === false) PRISM_KILLED = true;
} catch (e) { /* ignore */ }
try {
  var _prismEnabledStored = window.localStorage && window.localStorage.getItem('ag_prism_enabled');
  if (_prismEnabledStored === 'false' || _prismEnabledStored === '0') PRISM_KILLED = true;
} catch (e) { /* ignore */ }

if (PRISM_KILLED) {
  return;
}

var doc = window.document;

/* Upstream schema defaults (slice-A subset). palette 'obsidian' is the
 * upstream default; it defines the full host-var set itself, so the theme
 * works even before the fork app mounts. 'host' follows the fork's own
 * tokens instead (see host-vars.js). */
var DEFAULT_PRISM_CFG = {
  palette: 'obsidian',
  lightPreset: 'crystal',
  motionLevel: 'ultra',
  performanceMode: 'balanced',
  accentTone: 'follow',
  cornerStyle: 'balanced',
  codeFont: 'default',
  codeLigatures: false,
  ambientIntensity: '100',
  ignoreReducedMotion: false,
  /* Slice B: 2D model picker. Default 'off' (the design-doc exception
   * — the picker ships DISABLED until the touch_model_menu collision
   * is proven resolved on-device); 'on' mounts it. The picker bundle
   * reads this via __agPrism.getConfig().picker; setConfig({picker})
   * syncs it with the ag_prism_picker localStorage flag. */
  picker: 'off',
  /* Slice C: context vial + telemetry bar (upstream Ch13
   * telemetryModule, default 'auto'). The fork default is 'off': the
   * vial ships DISABLED because its only data source on Android is
   * the local-estimate fallback (DOM char counts — demo-only, NOT
   * real quota), so fake quota numbers must not appear unasked.
   * 'auto' | 'on' mounts bar + vial (see prism-vial/adapter.js);
   * setConfig({telemetryModule}) syncs it with the ag_prism_vial
   * localStorage flag. */
  telemetryModule: 'off',
  /* Slice D: mascots (upstream Ch10 mascot, default 'crab').
   * Unlike the picker (touch_model_menu collision) and the vial
   * (fake quota), the mascots ship ENABLED: they collide with
   * nothing, fabricate nothing, and their perf guards hold
   * (heartbeat pauses when hidden/blurred/dozing/reduced-motion,
   * VRAM reclaim on hide, DPR cap 2). 'crab' | 'minis' | 'quad' |
   * 'quad-minis' | 'dual' (= 'crab') | 'off' | 'r:...' custom spec
   * (see prism-mascots/adapter.js); setConfig({mascot}) syncs it
   * with the ag_prism_mascot localStorage flag. The octopath tavern
   * stage stays OUT of this slice (WebGL2-only, no 2D fallback). */
  mascot: 'crab'
};

var PRISM_CONFIG_KEY = 'ag_prism_config';

var state = {
  installed: false,
  cfg: {},
  cssHash: null,
  lastTheme: null,
  lastPalette: null,
  observer: null
};
for (var _k in DEFAULT_PRISM_CFG) state.cfg[_k] = DEFAULT_PRISM_CFG[_k];
