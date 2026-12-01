(function(){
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

/**
 * patches/prism/palette.js - palette / theme resolution (fork-side
 * reimplementation of the ui-runtime.js logic slice A needs).
 *
 * Upstream ui-runtime.js is 151,344 B and is NOT vendored: slice A needs
 * only getEffectivePalette + the small getters below, all reimplemented
 * here with upstream semantics copied verbatim (pickOf, normPerfMode,
 * isDarkTheme class checks). Later slices extend this file, they do not
 * vendor ui-runtime.js.
 */

/* Upstream: const pickOf = (v, s, d) => { ...; return set.has(v) ? v : d; } */
function pickOf(v, allowed, fallback) {
  var set = allowed.split('|');
  for (var i = 0; i < set.length; i++) {
    if (set[i] === v) return v;
  }
  return fallback;
}

/* Upstream: const normPerfMode = (v) => (v === 'eco' || v === 'performance'
 *   ? 'performance' : v === 'quality' ? 'quality' : 'balanced'); */
function normPerfMode(v) {
  return (v === 'eco' || v === 'performance') ? 'performance'
    : (v === 'quality' ? 'quality' : 'balanced');
}

/* Upstream: const getEffectivePalette = () => pickOf(cfg.palette === 'claude'
 *   ? 'warm' : cfg.palette, 'obsidian|warm|host', 'obsidian'); */
function getEffectivePalette() {
  var p = state.cfg.palette === 'claude' ? 'warm' : state.cfg.palette;
  return pickOf(p, 'obsidian|warm|host', 'obsidian');
}

/* Upstream: const getLightPreset = () => (cfg.lightPreset === 'alabaster'
 *   ? 'alabaster' : 'crystal'); */
function getLightPreset() {
  return state.cfg.lightPreset === 'alabaster' ? 'alabaster' : 'crystal';
}

/* Upstream: const getMotionLevel = () => pickOf(cfg.motionLevel,
 *   'off|subtle|standard|ultra', 'ultra'); */
function getMotionLevel() {
  return pickOf(state.cfg.motionLevel, 'off|subtle|standard|ultra', 'ultra');
}

/* Upstream: const getAccentTone = () => pickOf(cfg.accentTone,
 *   'cobalt|iris|amber|mono', 'follow'); */
function getAccentTone() {
  return pickOf(state.cfg.accentTone, 'cobalt|iris|amber|mono', 'follow');
}

/* Upstream: const getCornerStyle = () => pickOf(cfg.cornerStyle,
 *   'sharp|soft', 'balanced'); */
function getCornerStyle() {
  return pickOf(state.cfg.cornerStyle, 'sharp|soft', 'balanced');
}

/* Upstream: const getCodeFont = () => pickOf(cfg.codeFont,
 *   'jetbrains|cascadia|sfmono|custom', 'default'); */
function getCodeFont() {
  return pickOf(state.cfg.codeFont, 'jetbrains|cascadia|sfmono|custom', 'default');
}

/* Upstream: const isCodeLigaturesEnabled = () => cfg.codeLigatures === true
 *   || cfg.codeLigatures === 'on'; */
function isCodeLigaturesEnabled() {
  return state.cfg.codeLigatures === true || state.cfg.codeLigatures === 'on';
}

/* Upstream: const getAmbientIntensitySetting = () => pickOf(
 *   String(cfg.ambientIntensity ?? '100'), '0|35|70|100', '100'); */
function getAmbientIntensitySetting() {
  return pickOf(String(state.cfg.ambientIntensity == null ? '100' : state.cfg.ambientIntensity), '0|35|70|100', '100');
}

/* Upstream isDarkTheme: checks body classes first, then <html> classes,
 * for light markers first, then dark markers; default dark. This mirrors
 * the fork too: theme-bootstrap adds class 'light'/'dark' to <html>, and
 * the app adds theme-light/theme-dark to <body>. We only READ these
 * classes — theme_sync stays the theme authority and we never set them. */
function isDarkTheme() {
  var lists = [];
  try {
    if (doc && doc.body && doc.body.classList) lists.push(doc.body.classList);
  } catch (e) { /* ignore */ }
  try {
    if (doc && doc.documentElement && doc.documentElement.classList) lists.push(doc.documentElement.classList);
  } catch (e) { /* ignore */ }
  for (var i = 0; i < lists.length; i++) {
    var l = lists[i];
    if (!l || typeof l.contains !== 'function') continue;
    try {
      if (l.contains('theme-light') || l.contains('light-theme') || l.contains('light')) return false;
      if (l.contains('theme-dark') || l.contains('dark') || l.contains('dark-theme')) return true;
    } catch (e) { /* ignore */ }
  }
  return true;
}

/* Validate one config patch against the slice-A schema. Unknown keys and
 * invalid values are dropped (current value kept). Returns the validated
 * subset only. */
function validatePrismConfig(patch) {
  var out = {};
  if (!patch || typeof patch !== 'object') return out;
  if (patch.palette !== undefined) {
    var p = patch.palette === 'claude' ? 'warm' : patch.palette;
    out.palette = pickOf(p, 'obsidian|warm|host', state.cfg.palette);
  }
  if (patch.lightPreset !== undefined) {
    out.lightPreset = pickOf(patch.lightPreset, 'crystal|alabaster', state.cfg.lightPreset);
  }
  if (patch.motionLevel !== undefined) {
    out.motionLevel = pickOf(patch.motionLevel, 'off|subtle|standard|ultra', state.cfg.motionLevel);
  }
  if (patch.performanceMode !== undefined) {
    out.performanceMode = normPerfMode(patch.performanceMode);
  }
  if (patch.accentTone !== undefined) {
    out.accentTone = pickOf(patch.accentTone, 'follow|cobalt|iris|amber|mono', state.cfg.accentTone);
  }
  if (patch.cornerStyle !== undefined) {
    out.cornerStyle = pickOf(patch.cornerStyle, 'sharp|balanced|soft', state.cfg.cornerStyle);
  }
  if (patch.codeFont !== undefined) {
    out.codeFont = pickOf(patch.codeFont, 'default|jetbrains|cascadia|sfmono|custom', state.cfg.codeFont);
  }
  if (patch.codeLigatures !== undefined) {
    out.codeLigatures = patch.codeLigatures === true || patch.codeLigatures === 'on' || patch.codeLigatures === '1';
  }
  if (patch.ambientIntensity !== undefined) {
    out.ambientIntensity = pickOf(String(patch.ambientIntensity), '0|35|70|100', state.cfg.ambientIntensity);
  }
  if (patch.ignoreReducedMotion !== undefined) {
    out.ignoreReducedMotion = patch.ignoreReducedMotion === true || patch.ignoreReducedMotion === 'on' || patch.ignoreReducedMotion === '1';
  }
  /* Slice B: 2D model picker flag. 'on' mounts the picker (see
   * prism-picker/adapter.js); 'off' (default) leaves it unmounted. */
  if (patch.picker !== undefined) {
    out.picker = pickOf(patch.picker, 'on|off', state.cfg.picker);
  }
  /* Slice C: context vial + telemetry bar. Upstream default 'auto';
   * fork default 'off' (see config.js — local-estimate only). */
  if (patch.telemetryModule !== undefined) {
    out.telemetryModule = pickOf(patch.telemetryModule, 'auto|on|off', state.cfg.telemetryModule);
  }
  /* Slice D: mascots. Upstream schema.cjs normalizeMascotConfigValue,
   * mirrored: 'dual' -> 'crab'; presets as-is; 'r:...' custom specs
   * pass the rig's grammar; anything else is dropped (current value
   * kept). */
  if (patch.mascot !== undefined) {
    var nm = normalizeMascotConfig(patch.mascot);
    if (nm !== null) out.mascot = nm;
  }
  return out;
}

/* Upstream: normalizeMascotConfigValue (src/config/schema.cjs:20-40):
 * 'dual' normalises to 'crab'; presets as-is; 'r:...' custom specs
 * must match /^r:(?:([ckdw][0-4](?:,[ckdw][0-4])*)?(\+m)?)$/. */
function normalizeMascotConfig(raw) {
  if (typeof raw !== 'string') return null;
  if (raw === 'dual') return 'crab';
  if (raw === 'off' || raw === 'crab' || raw === 'minis' || raw === 'quad' || raw === 'quad-minis') return raw;
  if (raw.indexOf('r:') !== 0 || raw.length <= 2) return null;
  if (!/^r:(?:([ckdw][0-4](?:,[ckdw][0-4])*)?(\+m)?)$/.exec(raw)) return null;
  return raw;
}

/* Upstream: telemetryModule 'auto' (default) | 'on' | 'off' — the
 * fork default is 'off' (see config.js). */
function getTelemetryModule() {
  return pickOf(state.cfg.telemetryModule, 'auto|on|off', 'off');
}

/* Upstream: mascot 'crab' (default) | 'minis' | 'quad' |
 * 'quad-minis' | 'dual' | 'off' — the fork default is 'crab'
 * (see config.js). */
function getMascot() {
  var v = normalizeMascotConfig(state.cfg.mascot);
  return v === null ? 'crab' : v;
}

/**
 * patches/prism/theme-css.js - Obsidian Prism theme-token CSS (trimmed).
 *
 * GENERATED — do not hand-edit. Regenerate with:
 *   python3 ~/workspace/antigravity-android-work/extract_prism_tokens.py
 *
 * Upstream: RMvdesi/obsidian-prism style.css @ bf64fdc (v1.0.9-beta.2), GPL-3.0-only.
 * Upstream file: 203,267 bytes / 851 lines. This trimmed, flattened
 * token layer: 46227 bytes / 54 rules (see extract_prism_tokens.py for the
 * keep rule and the evidence for trimming vs shipping the whole file).
 * MODIFIED from upstream (2026-12-01): trimmed to theme tokens only
 * (custom properties + color-scheme + html/body theme properties);
 * all component rules dropped; `&` nesting flattened to absolute
 * selectors so the CSS has no runtime nesting dependency.
 * License: GPL-3.0-only — see NOTICE-PRISM.md in this directory.
 */
'use strict';

var PRISM_THEME_CSS = "html[data-ag-cs-style]{--ag-ease-out:cubic-bezier(.16,1,.3,1);--ag-ease-standard:cubic-bezier(.2,0,0,1);--ag-ease-in:cubic-bezier(.4,0,1,1);--ag-ease-spring:cubic-bezier(.34,1.4,.64,1);--ag-spring-sidebar:cubic-bezier(.22,1.08,.36,1);--_t1:background-color .12s ease,color .12s ease;--_t2:background-color .12s ease,border-color .12s ease,color .12s ease;--_t3:background-color .14s ease,border-color .14s ease,color .14s ease;--_t4:background-color .13s ease,border-color .13s ease,color .13s ease;--_ts:transform .12s var(--ag-ease-spring);--ag-cs-r-sm:4px;--ag-cs-r-md:6px;--ag-cs-r-lg:10px;--ag-cs-r-pill:999px;--font-sans:'Google Sans Flex','Google Sans','Google Sans Text','Inter','Segoe UI Variable','PingFang SC','Noto Sans SC','Microsoft YaHei UI',system-ui,sans-serif;--ag-cs-mono-stack:var(--editor-font-family,'Google Sans Code','Cascadia Code',Consolas,ui-monospace,monospace);--ag-cs-tonal-0:#08090C;--ag-cs-tonal-1:#0D0F14;--ag-cs-tonal-2:#13161E;--ag-cs-tonal-3:#1A1E29;--ag-cs-tonal-4:#202534;--_tw:color-mix(in srgb,var(--primary,#669DF6) 8%,#0000);--ag-prism-b38:color-mix(in srgb,var(--primary) 38%,var(--ag-cs-border-2));--ag-prism-b42:color-mix(in srgb,var(--primary) 42%,var(--ag-cs-border-2));--ag-prism-g42:color-mix(in srgb,var(--primary) 42%,#0000);--ag-stream-f0:#F2F2F52E;--ag-stream-f1:#F2F2F56B;--ag-stream-f2:#F2F2F5A8;--ag-stream-f3:#F2F2F5D9;--ag-stream-f4:#F2F2F5F0;--_fh2:0 0 0 2px var(--_fr),0 0 0 4px var(--_fh);--_al:#34A8531F;--_aw2:#34A85338;--_ab:#34A853;--_dl:#EA43351F;--_dw2:#EA433538;--_db:#EA4335;--_gs:0 16px 40px -12px #00000094,0 2px 8px -2px #00000061;--_cp:0 4px 14px -4px #0000007A,0 1px 2px #00000047;--ag-prism-cobalt:#4285F4;--ag-prism-iris:#9B72CB;--ag-prism-coral:#EA4335;--ag-prism-amber:#FBBC04;--ag-ambient-mul:1;--ag-accent-prism-mul:1;--ag-prism-strength:calc(var(--ag-ambient-mul,1) * var(--ag-accent-prism-mul,1));--_lm:1;--_ps:#FFFFFFF0,var(--ag-prism-cobalt) 24%,var(--ag-prism-iris) 50%,var(--ag-prism-coral) 75%,var(--ag-prism-amber) 92%,#0000;--ag-cs-specular:#FFFFFF18;--_sp:inset 0 1px 0 #FFFFFF18;--_sh:linear-gradient(172deg,#FFFFFF0C,#A0B9F504 36%,#0A0B1033);--_sv:#FFFFFF0E;--_sr:#FFFFFF0B;--ag-cs-accent:var(--primary,#669DF6);--_ss:rgba(255,255,255,.068);--_sy:inset 0 1px 0 rgba(255,255,255,.15),inset 0 0 0 1px rgba(255,255,255,.085),0 2px 10px -4px rgba(0,0,0,.52);--_sb:linear-gradient(#5CC6FC,#3186FF);--_sg:0 0 9px #5CC6FCA6,0 0 3px #FFFFFF59;--_g0:#F2F3F7;--_g1:#0E0F14;--_g2:#FFFFFFAD;--_g3:inset 0 1px 0 #FFF,0 2px 8px #0000006B,0 0 0 1px #FFFFFF1F;--_g4:#FFFFFF12;--_g5:#F2F3F747;--_x0:#121319;--_kc:radial-gradient(120% 120% at 50% 0,#1C1E28,#101117);--_x1:#F4F5F8;--_x2:#FFF;--_x3:0 0 6px #FFFFFF52;--_x4:conic-gradient(#4285F4,#9B72CB 95deg,#EA4335 185deg,#FBBC04 275deg,#34A853 325deg,#4285F4);--_ks:0 0 12px -2px #4285F46B,0 2px 6px #00000066;--ag-cs-run-core:#0F131D;--ag-cs-run-star:#DCEEFF;--_rs:0 0 5px #5CC6FCC7;--ag-cs-run-wash:linear-gradient(90deg,#3186FF13,#5CC6FC06 55%,#0000);--_rb:linear-gradient(#FBBC04,#EA4335 16%,#9B72CB 34%,#5CC6FC 58%,#3186FF);--_rr:conic-gradient(#1B49B2,#3186FF 150deg,#5CC6FC 232deg,#9B72CB 276deg,#EA4335 308deg,#FBBC04 334deg,#EAF4FF 350deg,#1B49B2);--_ro:0 0 7px #3186FF4D;--_fs:#FFFFFF24;--_wh:#FFFFFF08;--ag-cs-thought-rule:#5CC6FC42;--_tf:color-mix(in srgb,var(--secondary-foreground) 72%,#0000);--_cb:#7CE2FF;--_cs:0 0 8px #5CC6FCD9;--_nd:color-mix(in srgb,#8AB4F8 28%,var(--muted-foreground));--_na:#5CC6FC;--_ng:0 0 7px #5CC6FC8C;--_s1:#5CC6FC6B;--_s2:#5CC6FC38;--_s3:#5CC6FC0B;--_h1:#58C4F6;--_h2:#8CE0FF;--_cw:color-mix(in srgb,var(--background,#0B0B0E) 74%,var(--card,#141418));--ag-cs-surface-sh:inset 0 1px 0 var(--ag-cs-specular),0 12px 32px -8px #0000005C;--_bs:inset 0 1px 0 var(--ag-cs-specular);--_d0:#4F8BFF;--_d1:#58C4F6;--_d2:#4CC39A;--_d3:#8E84F5;--_d4:#7AA2D4;--_d5:#E2B354;--_d6:#3B9EE8;--_d7:#6B93D6;--_d8:#5BC4BE;--_d9:#8C99B0;--_cm:max(30vw,var(--max-conversation-width,48rem));--_k0:#131418;--_k1:#090A0D;--_k2:#22232A;--_kh:#18191E;--_kb:#FFFFFF0D;--_kd:#FFFFFF10;--_ks2:inset 0 1px 0 #FFFFFF16,0 1px 4px #00000073;--_kw:inset 0 1px 2px #00000075;--ag-cs-menu-sheen:linear-gradient(#B6CEFF0C,#FFFFFF03 22%,#0000 52%);--ag-cs-menu-bd:#DCE6FF1B;--_fvl:none;--_ffs:\"calt\" 0,\"liga\" 0;}\nhtml[data-ag-cs-style][data-ag-cs-theme=\"light\"]{--_fl:linear-gradient(#FFFFFFEB,#FFFFFF52 32%,#0000 60%);--_fs2:inset 0 1px 0 #FFFFFFF5,0 0 0 1px #0F172A0F,0 18px 38px -12px #0F172A24;--_ps:var(--ag-prism-cobalt),var(--ag-prism-iris) 32%,var(--ag-prism-coral) 65%,var(--ag-prism-amber) 89%,#0000;--_k0:#FFF;--_k1:#0F172A0D;--_k2:#FFF;--_kh:#FAFBFD;--_kb:#0F172A16;--_kd:#0F172A12;--_ks2:0 1px 3px #0F172A1A,0 0 0 1px #0F172A0D;--_kw:inset 0 1px 2px #0F172A0F;--_gs:0 12px 32px -10px #0F172A24,0 2px 6px -2px #0F172A0F;--_cp:0 4px 12px -4px #0F172A26,0 1px 2px #0F172A0F;--ag-cs-specular:#FFFFFFF0;--_sp:inset 0 1px 0 #FFFFFFF0;--_fs:#2563EB24;--_wh:#0F172A0C;--ag-cs-thought-rule:rgba(37,99,235,.45);--_tf:color-mix(in srgb,var(--foreground) 76%,#0000);--_cb:#2563EB;--_cs:0 0 8px #2563EBA6;--_sh:linear-gradient(176deg,#FFFFFFF5,#F1F6FF8C);--_sv:#0F172A0F;--_sr:#0F172A0C;--_ss:#FFF;--_sy:inset 0 1px 0 #FFF,inset 0 0 0 1px #0F172A17,0 2px 8px -4px #0F172A1F;--_sb:linear-gradient(#2563EB,#4F46E5);--_sg:0 0 8px #2563EB7A;--_g0:#0F172A;--_g1:#F8FAFC;--_g2:#FFFFFF2E;--_g3:inset 0 1px 0 #FFFFFF2E,0 2px 8px #0F172A38,0 0 0 1px #0F172A1F;--_g4:#0F172A11;--_g5:#0F172A4D;--_x0:#FFF;--_kc:radial-gradient(120% 120% at 50% 0,#FFF,#EEF3FA);--_x1:#0F172A;--_x2:#1E293B;--_x3:0 1px 2px #0F172A3D;--_ks:0 0 12px -2px #2563EB57,0 2px 6px #0F172A2E;--ag-cs-run-core:#FFFFFF;--_si:#000;--ag-cs-run-star:#2563EB;--_rs:0 0 6px #2563EBA6;--ag-cs-run-wash:linear-gradient(90deg,#D9770616,#7C3AED09 55%,#0000);--_rb:linear-gradient(#D97706,#EA4335 28%,#7C3AED 62%,#2563EB);--_rr:conic-gradient(#2563EB,#7C3AED 108deg,#EA4335 212deg,#D97706 304deg,#2563EB);--_ro:0 1px 3px #0F172A1A,0 0 8px #2563EB3D;--_nd:color-mix(in srgb,#2563EB 38%,var(--muted-foreground));--_na:#2563EB;--_ng:0 0 0 2px #2563EB33,0 0 8px #2563EB7A;--_s1:#2563EB7A;--_s2:#2563EB2E;--_s3:rgba(37,99,235,.065);--_h1:#38BDF8;--_h2:#60A5FA;--_cw:color-mix(in srgb,var(--muted,#ECF1F9) 64%,#FFF);--ag-cs-surface-sh:0 1px 3px #0F172A0F,0 10px 28px -6px #1E3A8A1A,0 0 0 1px #0F172A0F;--_bs:0 1px 2px #0F172A0B,inset 0 1px 0 #FFFFFFD1;--_d0:#2563EB;--_d1:#0284C7;--_d2:#059669;--_d3:#7C3AED;--_d4:#3B66A8;--_d5:#D97706;--_d6:#1D4ED8;--_d7:#4361EE;--_d8:#0D9488;--_d9:#475569;--ag-stream-f0:#0F172A2E;--ag-stream-f1:#0F172A6B;--ag-stream-f2:#0F172AA8;--ag-stream-f3:#0F172AD9;--ag-stream-f4:#0F172AF0}\nhtml[data-ag-cs-style][data-ag-cs-palette=\"obsidian\"]:not([data-ag-cs-theme=\"light\"]){color-scheme:dark!important;--background:#0B0B0E!important;--content:#0E0E11!important;--shell:#0B0B0E!important;--body-background:#0B0B0E!important;--sidebar:#09090B!important;--sidebar-muted:#FFFFFF0B!important;--sidebar-secondary:#FFFFFF12!important;--card:#141418!important;--card-border:#DAE4FF11!important;--border:#DAE4FF0D!important;--ag-cs-tonal-0:#08090C;--ag-cs-tonal-1:#0D0F14;--ag-cs-tonal-2:#13161E;--ag-cs-tonal-3:#1A1E29;--ag-cs-tonal-4:#202534;--secondary:#1C1C22!important;--muted:#141418!important;--foreground:#F2F2F5!important;--secondary-foreground:#C4C4CE!important;--muted-foreground:#8A8A98!important;--placeholder:#626270!important;--primary:#669DF6!important;--primary-foreground:#FFF!important;--link:#8AB4F8!important;--error:#E5534B!important;--warning:#F2B84B!important;--success:#50A37B!important;--scrim:#09090BBD!important;--_cg:#14151AF7;--ag-cs-panel-bg:#131419F6;--ag-cs-popover-bg:#17181EED;--ag-cs-pill-bg:#1C1D24C7;--ag-cs-menu-bg:rgba(13,14,18,.94);--ag-cs-bubble:#FFFFFF0D;--ag-cs-ripple-ink:#92949C;--ag-cs-ripple-wave:#D6DAE4;--_cx:0 1px 2px #00000070,0 8px 20px -6px #0000007A,0 20px 44px -14px #0000009E;}\nhtml[data-ag-cs-style][data-ag-cs-palette=\"obsidian\"][data-ag-cs-theme=\"dark\"]{color-scheme:dark!important;--background:#0B0B0E!important;--content:#0E0E11!important;--shell:#0B0B0E!important;--body-background:#0B0B0E!important;--sidebar:#09090B!important;--sidebar-muted:#FFFFFF0B!important;--sidebar-secondary:#FFFFFF12!important;--card:#141418!important;--card-border:#DAE4FF11!important;--border:#DAE4FF0D!important;--ag-cs-tonal-0:#08090C;--ag-cs-tonal-1:#0D0F14;--ag-cs-tonal-2:#13161E;--ag-cs-tonal-3:#1A1E29;--ag-cs-tonal-4:#202534;--secondary:#1C1C22!important;--muted:#141418!important;--foreground:#F2F2F5!important;--secondary-foreground:#C4C4CE!important;--muted-foreground:#8A8A98!important;--placeholder:#626270!important;--primary:#669DF6!important;--primary-foreground:#FFF!important;--link:#8AB4F8!important;--error:#E5534B!important;--warning:#F2B84B!important;--success:#50A37B!important;--scrim:#09090BBD!important;--_cg:#14151AF7;--ag-cs-panel-bg:#131419F6;--ag-cs-popover-bg:#17181EED;--ag-cs-pill-bg:#1C1D24C7;--ag-cs-menu-bg:rgba(13,14,18,.94);--ag-cs-bubble:#FFFFFF0D;--ag-cs-ripple-ink:#92949C;--ag-cs-ripple-wave:#D6DAE4;--_cx:0 1px 2px #00000070,0 8px 20px -6px #0000007A,0 20px 44px -14px #0000009E;}\nhtml[data-ag-cs-style][data-ag-cs-palette=\"obsidian\"]:not([data-ag-cs-light-preset=\"alabaster\"])[data-ag-cs-theme=\"light\"]{color-scheme:light!important;--background:#F4F7FB !important;--content:#F4F7FB!important;--shell:#F4F7FB!important;--body-background:#F4F7FB!important;--sidebar:#E8EEF6 !important;--sidebar-muted:#0F172A0D!important;--sidebar-secondary:#0F172A16!important;--card:#FFF!important;--card-border:#0F172A26!important;--border:#0F172A1C!important;--ag-cs-tonal-0:#E6EDF7;--ag-cs-tonal-1:#F4F7FB;--ag-cs-tonal-2:#FFF;--ag-cs-tonal-3:#EDF3FB;--ag-cs-tonal-4:#FFF;--_al:#34A8531C;--_dl:#EA43351A;--_dw2:#EA433533;--secondary:#E9EFF8!important;--muted:#ECF1F9!important;--foreground:#0F172A!important;--secondary-foreground:#334155!important;--muted-foreground:#4B5B73 !important;--placeholder:#596880!important;--primary:#2563EB!important;--primary-foreground:#FFF!important;--link:#1D4ED8!important;--error:#DC2626!important;--warning:#D97706!important;--success:#059669!important;--scrim:#0F172A5C!important;--_cg:#FFF;--ag-cs-panel-bg:#FFFFFFF9;--ag-cs-popover-bg:#FFFFFFF5;--ag-cs-pill-bg:#EEF3FA;--ag-cs-menu-bg-l:rgba(252,253,255,.975);--ag-cs-bubble:#EAF1FB;--ag-cs-ripple-ink:#556682;--ag-cs-ripple-wave:#2563EB;--_cx:0 1px 3px #0F172A0F,0 10px 28px -6px #1E3A8A1A,0 0 0 1px #0F172A14;}\nhtml[data-ag-cs-style][data-ag-cs-palette=\"warm\"]:not([data-ag-cs-theme=\"light\"]){color-scheme:dark!important;--background:#141413!important;--content:#141413!important;--shell:#141413!important;--body-background:#141413!important;--sidebar:#10100F!important;--sidebar-muted:#F5F0E60B!important;--sidebar-secondary:#F5F0E613!important;--card:#1B1A18!important;--card-border:#F5F0E614!important;--border:#F5F0E60E!important;--ag-cs-tonal-0:#0E0D0C;--ag-cs-tonal-1:#141312;--ag-cs-tonal-2:#1B1917;--ag-cs-tonal-3:#23201D;--ag-cs-tonal-4:#2B2723;--secondary:#22201D!important;--muted:#1B1A18!important;--foreground:#F2EFE9!important;--secondary-foreground:#CEC8BC!important;--muted-foreground:#A39E93!important;--placeholder:#6E6A61!important;--primary:#D97757!important;--primary-foreground:#FFF!important;--link:#E59377!important;--error:#E5534B!important;--warning:#E5A93B!important;--success:#56A87E!important;--scrim:#000000A3!important;--_sh:linear-gradient(172deg,#FFF8EC0B,#D9775704 38%,#100F0D33);--_sb:linear-gradient(#F0A37E,#D97757);--_sg:0 0 9px #D977579E,0 0 3px #FFFFFF47;--ag-cs-thought-rule:#E593775C;--_cb:#F0A37E;--_cs:0 0 8px #D97757CC;--_x0:#191715;--_kc:radial-gradient(120% 120% at 50% 0,#24211E,#151412);--_ks:0 0 12px -2px #D9775761,0 2px 6px #0000006B;--ag-cs-run-core:#191715;--ag-cs-run-star:#FCE8DC;--_rs:0 0 5px #F0A37EC7;--ag-cs-run-wash:linear-gradient(90deg,#D9775714,#F0A37E06 55%,#0000);--_rb:linear-gradient(#F6BD60,#E59377 45%,#D97757);--_rr:conic-gradient(#8C3F27,#D97757 150deg,#F0A37E 240deg,#F6BD60 315deg,#FFF3EA 348deg,#8C3F27);--_ro:0 0 7px #D977574D;--_nd:color-mix(in srgb,#E59377 32%,var(--muted-foreground));--_na:#E59377;--_ng:0 0 7px #D9775785;--_s1:#E5937773;--_s2:#D977573D;--_s3:#D977570D;--_h1:#EE9B7A;--_h2:#F6C2A8;--_cw:color-mix(in srgb,#0F0E0D 72%,#1B1A18);--_cg:#1C1B19F7;--ag-cs-panel-bg:#1A1917F6;--ag-cs-popover-bg:#191816ED;--ag-cs-pill-bg:#23211ECC;--ag-cs-menu-bg:#181614F2;--ag-cs-menu-sheen:linear-gradient(#F0B48C0E,#FFF8EC03 24%,#0000 52%);--ag-cs-menu-bd:#F5EBDC1C;--ag-cs-dlg-bg:#151412;--ag-cs-dlg-nav-bg:#100F0D;--ag-cs-dlg-nav-hov:#1D1B18;--ag-cs-dlg-nav-act:#24211D;--ag-cs-bubble:#F5F0E60E;--ag-cs-ripple-ink:#B4AEA2;--ag-cs-ripple-wave:#D97757;--_cx:0 1px 2px #00000070,0 10px 28px -6px #00000080;--ag-stream-f0:#F2EFE92E;--ag-stream-f1:#F2EFE96B;--ag-stream-f2:#F2EFE9A8;--ag-stream-f3:#F2EFE9D9;--ag-stream-f4:#F2EFE9F0;}\nhtml[data-ag-cs-style][data-ag-cs-palette=\"warm\"][data-ag-cs-theme=\"dark\"]{color-scheme:dark!important;--background:#141413!important;--content:#141413!important;--shell:#141413!important;--body-background:#141413!important;--sidebar:#10100F!important;--sidebar-muted:#F5F0E60B!important;--sidebar-secondary:#F5F0E613!important;--card:#1B1A18!important;--card-border:#F5F0E614!important;--border:#F5F0E60E!important;--ag-cs-tonal-0:#0E0D0C;--ag-cs-tonal-1:#141312;--ag-cs-tonal-2:#1B1917;--ag-cs-tonal-3:#23201D;--ag-cs-tonal-4:#2B2723;--secondary:#22201D!important;--muted:#1B1A18!important;--foreground:#F2EFE9!important;--secondary-foreground:#CEC8BC!important;--muted-foreground:#A39E93!important;--placeholder:#6E6A61!important;--primary:#D97757!important;--primary-foreground:#FFF!important;--link:#E59377!important;--error:#E5534B!important;--warning:#E5A93B!important;--success:#56A87E!important;--scrim:#000000A3!important;--_sh:linear-gradient(172deg,#FFF8EC0B,#D9775704 38%,#100F0D33);--_sb:linear-gradient(#F0A37E,#D97757);--_sg:0 0 9px #D977579E,0 0 3px #FFFFFF47;--ag-cs-thought-rule:#E593775C;--_cb:#F0A37E;--_cs:0 0 8px #D97757CC;--_x0:#191715;--_kc:radial-gradient(120% 120% at 50% 0,#24211E,#151412);--_ks:0 0 12px -2px #D9775761,0 2px 6px #0000006B;--ag-cs-run-core:#191715;--ag-cs-run-star:#FCE8DC;--_rs:0 0 5px #F0A37EC7;--ag-cs-run-wash:linear-gradient(90deg,#D9775714,#F0A37E06 55%,#0000);--_rb:linear-gradient(#F6BD60,#E59377 45%,#D97757);--_rr:conic-gradient(#8C3F27,#D97757 150deg,#F0A37E 240deg,#F6BD60 315deg,#FFF3EA 348deg,#8C3F27);--_ro:0 0 7px #D977574D;--_nd:color-mix(in srgb,#E59377 32%,var(--muted-foreground));--_na:#E59377;--_ng:0 0 7px #D9775785;--_s1:#E5937773;--_s2:#D977573D;--_s3:#D977570D;--_h1:#EE9B7A;--_h2:#F6C2A8;--_cw:color-mix(in srgb,#0F0E0D 72%,#1B1A18);--_cg:#1C1B19F7;--ag-cs-panel-bg:#1A1917F6;--ag-cs-popover-bg:#191816ED;--ag-cs-pill-bg:#23211ECC;--ag-cs-menu-bg:#181614F2;--ag-cs-menu-sheen:linear-gradient(#F0B48C0E,#FFF8EC03 24%,#0000 52%);--ag-cs-menu-bd:#F5EBDC1C;--ag-cs-dlg-bg:#151412;--ag-cs-dlg-nav-bg:#100F0D;--ag-cs-dlg-nav-hov:#1D1B18;--ag-cs-dlg-nav-act:#24211D;--ag-cs-bubble:#F5F0E60E;--ag-cs-ripple-ink:#B4AEA2;--ag-cs-ripple-wave:#D97757;--_cx:0 1px 2px #00000070,0 10px 28px -6px #00000080;--ag-stream-f0:#F2EFE92E;--ag-stream-f1:#F2EFE96B;--ag-stream-f2:#F2EFE9A8;--ag-stream-f3:#F2EFE9D9;--ag-stream-f4:#F2EFE9F0;}\nhtml[data-ag-cs-style]:is([data-ag-cs-palette=\"warm\"],[data-ag-cs-palette=\"obsidian\"][data-ag-cs-light-preset=\"alabaster\"])[data-ag-cs-theme=\"light\"]{color-scheme:light!important;--background:#F6F4EE !important;--content:#F6F4EE!important;--shell:#F6F4EE!important;--body-background:#F6F4EE!important;--sidebar:#EBE6DC !important;--sidebar-muted:#2A20140E!important;--sidebar-secondary:#2A201416!important;--card:#FFF!important;--card-border:#2A201428!important;--border:#2A20141D!important;--ag-cs-tonal-0:#EAE4D8;--ag-cs-tonal-1:#F6F4EE;--ag-cs-tonal-2:#FFF;--ag-cs-tonal-3:#F1ECE2;--ag-cs-tonal-4:#FFF;--_al:#34A8531C;--_dl:#EA43351A;--_dw2:#EA433533;--secondary:#EFECE3!important;--muted:#F1EEE6!important;--foreground:#1C1814!important;--secondary-foreground:#3F3830!important;--muted-foreground:#574F45 !important;--placeholder:#645B50!important;--primary:#C25934!important;--primary-foreground:#FFF!important;--link:#B54D28!important;--error:#DC2626!important;--warning:#D97706!important;--success:#15803D!important;--scrim:#20181057!important;--_sh:linear-gradient(176deg,#FFFFFFF7,#FAF6EE94);--_fs:#C2593424;--_sv:#2A20140F;--_sr:#2A20140C;--_sb:linear-gradient(#D97757,#B54D28);--_sg:0 0 8px #C2593475;--ag-cs-thought-rule:#C259346B;--_cb:#C25934;--_cs:0 0 8px #C2593494;--_g0:#1C1814;--_g1:#FAF8F5;--_x0:#FFF;--_kc:radial-gradient(120% 120% at 50% 0,#FFF,#F4EFE6);--_x1:#1C1814;--_x2:#2F2821;--_ks:0 0 12px -2px #C2593452,0 2px 6px #2A201429;--ag-cs-run-core:#FFF;--ag-cs-run-star:#C25934;--_rs:0 0 6px #C2593494;--ag-cs-run-wash:linear-gradient(90deg,#C2593413,#D9770608 55%,#0000);--_rb:linear-gradient(#D97706,#C25934 55%,#9A3412);--_rr:conic-gradient(#C25934,#EA580C 120deg,#D97706 245deg,#9A3412 325deg,#C25934);--_ro:0 1px 3px #2A20141A,0 0 8px #C2593438;--_nd:color-mix(in srgb,#C25934 38%,var(--muted-foreground));--_na:#C25934;--_ng:0 0 0 2px #C2593433,0 0 8px #C259346B;--_s1:#C2593475;--_s2:#C259342E;--_s3:#C259340F;--_h1:#E07A56;--_h2:#EA9A78;--_cw:color-mix(in srgb,#EDE8DD 68%,#FFF);--_cg:#FFF;--ag-cs-panel-bg:#FFFFFFF9;--ag-cs-popover-bg:#FFFFFFF5;--ag-cs-pill-bg:#F2EFE7;--ag-cs-menu-bg-l:#FDFBF7F9;--ag-cs-dlg-bg:#F5F2EA;--ag-cs-dlg-nav-bg:#ECE7DC;--ag-cs-dlg-nav-hov:#2A20140D;--ag-cs-dlg-nav-act:#FFF;--ag-cs-bubble:#EFECE2;--ag-cs-ripple-ink:#665C4E;--ag-cs-ripple-wave:#C25934;--_cx:0 1px 3px #2A20140F,0 10px 26px -6px #4434201A,0 0 0 1px #2A201413;--ag-cs-surface-sh:0 1px 3px #2A20140F,0 10px 26px -6px #4434201A,0 0 0 1px #2A201411;--_bs:0 1px 2px #2A20140D,inset 0 1px 0 #FFFFFFD6;--ag-stream-f0:#1C18142E;--ag-stream-f1:#1C18146B;--ag-stream-f2:#1C1814A8;--ag-stream-f3:#1C1814D9;--ag-stream-f4:#1C1814F0;}\nhtml[data-ag-cs-style]:is([data-ag-cs-palette=\"obsidian\"],[data-ag-cs-palette=\"warm\"]){--glass:var(--ag-cs-popover-bg,var(--card))!important;--glass-border:var(--card-border)!important;--home-glow:transparent!important;--glass-highlight:var(--ag-cs-specular) !important;--glass-shadow:var(--_gs)!important;--nux-chip-shadow:var(--_cp)!important;--onyx-frame:var(--sidebar)!important;--onyx-well:var(--content)!important;--onyx-raised:var(--card)!important;--onyx-selected:var(--_ss)!important;--onyx-key:var(--ag-cs-tonal-3)!important;--shell-canvas:var(--sidebar)!important;--card-edge:var(--card-border)!important;--fg-cursor:var(--primary)!important;--focus-ring-color:var(--ag-prism-g42)!important;--nux-focus-ring:color-mix(in srgb,var(--primary) 52%,#0000)!important;--focus-ring-offset-color:var(--background)!important;--bg-selection:color-mix(in srgb,var(--primary) 24%,#0000)!important;--rt-color-dark:var(--ag-cs-tonal-4)!important;--rt-color-white:var(--foreground)!important;--rt-color-info:#4285F4!important;--rt-color-success:#34A853!important;--rt-color-warning:#FBBC04!important;--rt-color-error:#EA4335!important;--_cv:var(--content);--ag-cs-sidebar:var(--sidebar);--_tb:color-mix(in srgb,var(--foreground) 3.4%,var(--card));--_td:color-mix(in srgb,var(--foreground) 9.5%,#0000);--_pd:var(--card-border);--ag-cs-border-1:var(--border);--ag-cs-border-2:var(--card-border);--ag-cs-hover-wash:var(--_sv);--_aw:color-mix(in srgb,var(--foreground) 9.5%,#0000);--_fr:color-mix(in srgb,var(--primary) 38%,#0000);--_fh:color-mix(in srgb,var(--primary) 14%,#0000);--ag-cs-accent:var(--primary);--_di:var(--primary);--_he:color-mix(in srgb,var(--foreground) 5.5%,#0000);--_tg:var(--foreground);--_tc:var(--background);--_s8:color-mix(in srgb,var(--foreground) 16%,#0000);--_s9:color-mix(in srgb,var(--foreground) 30%,#0000);--vscode-editor-background:var(--content)!important;--vscode-editorGutter-background:var(--content)!important;--vscode-sideBar-background:var(--sidebar)!important;--vscode-panel-background:var(--background)!important;--vscode-titleBar-activeBackground:var(--sidebar)!important;--vscode-button-background:var(--primary)!important;--vscode-textLink-foreground:var(--link)!important;--editor-diff-inserted-line-background:var(--_al)!important;--editor-diff-inserted-text-background:var(--_aw2)!important;--editor-diff-removed-line-background:var(--_dl)!important;--editor-diff-removed-text-background:var(--_dw2)!important;--vscode-diffEditor-insertedLineBackground:var(--_al)!important;--vscode-diffEditor-insertedTextBackground:var(--_aw2)!important;--vscode-diffEditor-removedLineBackground:var(--_dl)!important;--vscode-diffEditor-removedTextBackground:var(--_dw2)!important;--vscode-diffEditor-diagonalFill:#94A3B81A!important;--sash-line:var(--ag-cs-border-1)!important;--sash-glow:var(--ag-prism-g42)!important;--sdk-color-surface:var(--ag-cs-tonal-2)!important;--sdk-color-canvas:var(--ag-cs-tonal-0)!important;--sdk-toolbar-bg:var(--ag-cs-tonal-2)!important;--sdk-sidebar-bg:var(--sidebar,var(--ag-cs-tonal-1))!important;--sdk-primary:var(--primary)!important;--sdk-border:var(--ag-cs-border-1)!important;}\nhtml[data-ag-cs-style]:is([data-ag-cs-palette=\"obsidian\"],[data-ag-cs-palette=\"warm\"])>body{--glass:var(--ag-cs-popover-bg,var(--card))!important;--glass-border:var(--card-border)!important;--home-glow:transparent!important;--glass-highlight:var(--ag-cs-specular) !important;--glass-shadow:var(--_gs)!important;--nux-chip-shadow:var(--_cp)!important;--onyx-frame:var(--sidebar)!important;--onyx-well:var(--content)!important;--onyx-raised:var(--card)!important;--onyx-selected:var(--_ss)!important;--onyx-key:var(--ag-cs-tonal-3)!important;--shell-canvas:var(--sidebar)!important;--card-edge:var(--card-border)!important;--fg-cursor:var(--primary)!important;--focus-ring-color:var(--ag-prism-g42)!important;--nux-focus-ring:color-mix(in srgb,var(--primary) 52%,#0000)!important;--focus-ring-offset-color:var(--background)!important;--bg-selection:color-mix(in srgb,var(--primary) 24%,#0000)!important;--rt-color-dark:var(--ag-cs-tonal-4)!important;--rt-color-white:var(--foreground)!important;--rt-color-info:#4285F4!important;--rt-color-success:#34A853!important;--rt-color-warning:#FBBC04!important;--rt-color-error:#EA4335!important;--_cv:var(--content);--ag-cs-sidebar:var(--sidebar);--_tb:color-mix(in srgb,var(--foreground) 3.4%,var(--card));--_td:color-mix(in srgb,var(--foreground) 9.5%,#0000);--_pd:var(--card-border);--ag-cs-border-1:var(--border);--ag-cs-border-2:var(--card-border);--ag-cs-hover-wash:var(--_sv);--_aw:color-mix(in srgb,var(--foreground) 9.5%,#0000);--_fr:color-mix(in srgb,var(--primary) 38%,#0000);--_fh:color-mix(in srgb,var(--primary) 14%,#0000);--ag-cs-accent:var(--primary);--_di:var(--primary);--_he:color-mix(in srgb,var(--foreground) 5.5%,#0000);--_tg:var(--foreground);--_tc:var(--background);--_s8:color-mix(in srgb,var(--foreground) 16%,#0000);--_s9:color-mix(in srgb,var(--foreground) 30%,#0000);--vscode-editor-background:var(--content)!important;--vscode-editorGutter-background:var(--content)!important;--vscode-sideBar-background:var(--sidebar)!important;--vscode-panel-background:var(--background)!important;--vscode-titleBar-activeBackground:var(--sidebar)!important;--vscode-button-background:var(--primary)!important;--vscode-textLink-foreground:var(--link)!important;--editor-diff-inserted-line-background:var(--_al)!important;--editor-diff-inserted-text-background:var(--_aw2)!important;--editor-diff-removed-line-background:var(--_dl)!important;--editor-diff-removed-text-background:var(--_dw2)!important;--vscode-diffEditor-insertedLineBackground:var(--_al)!important;--vscode-diffEditor-insertedTextBackground:var(--_aw2)!important;--vscode-diffEditor-removedLineBackground:var(--_dl)!important;--vscode-diffEditor-removedTextBackground:var(--_dw2)!important;--vscode-diffEditor-diagonalFill:#94A3B81A!important;--sash-line:var(--ag-cs-border-1)!important;--sash-glow:var(--ag-prism-g42)!important;--sdk-color-surface:var(--ag-cs-tonal-2)!important;--sdk-color-canvas:var(--ag-cs-tonal-0)!important;--sdk-toolbar-bg:var(--ag-cs-tonal-2)!important;--sdk-sidebar-bg:var(--sidebar,var(--ag-cs-tonal-1))!important;--sdk-primary:var(--primary)!important;--sdk-border:var(--ag-cs-border-1)!important;}\nhtml[data-ag-cs-style]:is([data-ag-cs-palette=\"obsidian\"],[data-ag-cs-palette=\"warm\"])>body:not([data-has-browser-hole=\"true\"]){background:var(--body-background,var(--background))!important;color:var(--foreground)!important;font-family:var(--font-sans)!important}\nhtml[data-ag-cs-style][data-ag-cs-home=\"off\"]{--home-glow:color-mix(in srgb,var(--primary,#669DF6) 11%,transparent)!important}\nhtml[data-ag-cs-style][data-ag-cs-home=\"off\"]>body{--home-glow:color-mix(in srgb,var(--primary,#669DF6) 11%,transparent)!important}\nhtml[data-ag-cs-style][data-ag-cs-palette=\"host\"]{--_cv:var(--background,#0E0E11);--ag-cs-sidebar:var(--sidebar,#09090B);--ag-cs-tonal-0:color-mix(in srgb,var(--background,#0E0E11) 88%,#000);--ag-cs-tonal-1:var(--background,#0E0E11);--ag-cs-tonal-2:var(--card,#141418);--ag-cs-tonal-3:color-mix(in srgb,var(--foreground,#FFF) 6%,var(--card,#141418));--ag-cs-tonal-4:color-mix(in srgb,var(--foreground,#FFF) 9%,var(--card,#18181D));--onyx-key:var(--ag-cs-tonal-3);--nux-focus-ring:color-mix(in srgb,var(--primary,#669DF6) 52%,#0000);--editor-diff-inserted-line-background:var(--_al);--editor-diff-inserted-text-background:var(--_aw2);--editor-diff-removed-line-background:var(--_dl);--editor-diff-removed-text-background:var(--_dw2);--vscode-diffEditor-insertedLineBackground:var(--_al);--vscode-diffEditor-insertedTextBackground:var(--_aw2);--vscode-diffEditor-removedLineBackground:var(--_dl);--vscode-diffEditor-removedTextBackground:var(--_dw2);--_cg:color-mix(in srgb,var(--vscode-editorWidget-background,var(--card,#141418)) 97%,#0000);--ag-cs-panel-bg:color-mix(in srgb,var(--vscode-editorWidget-background,var(--card,#141418)) 96%,#0000);--ag-cs-popover-bg:color-mix(in srgb,var(--vscode-editorWidget-background,var(--card,#18181D)) 94%,#0000);--_tb:color-mix(in srgb,var(--foreground,#FFF) 3.8%,#0000);--_td:color-mix(in srgb,var(--foreground,#FFF) 9.5%,#0000);--ag-cs-pill-bg:color-mix(in srgb,var(--foreground,#FFF) 5.5%,#0000);--_pd:color-mix(in srgb,var(--foreground,#FFF) 10.5%,#0000);--ag-cs-bubble:color-mix(in srgb,var(--foreground,#FFF) 5.8%,#0000);--ag-cs-border-1:color-mix(in srgb,var(--foreground,#FFF) 9%,#0000);--ag-cs-border-2:color-mix(in srgb,var(--foreground,#FFF) 13.5%,#0000);--ag-cs-hover-wash:var(--ag-cs-pill-bg);--_aw:var(--_td);--_fr:color-mix(in srgb,var(--primary,#669DF6) 38%,#0000);--_fh:color-mix(in srgb,var(--primary,#669DF6) 14%,#0000);--_cx:0 8px 24px -6px #0000003D;--ag-cs-accent:var(--primary,#669DF6);--_di:var(--primary,#669DF6);--_he:var(--ag-cs-pill-bg);--_sb:linear-gradient(color-mix(in srgb,var(--primary,#669DF6) 82%,#FFF),var(--primary,#669DF6));--_sg:0 0 6px color-mix(in srgb,var(--primary,#669DF6) 40%,#0000);--ag-cs-thought-rule:color-mix(in srgb,var(--primary,#669DF6) 36%,#0000);--_cb:var(--primary,#669DF6);--_cs:0 0 8px color-mix(in srgb,var(--primary,#669DF6) 68%,#0000);--_nd:color-mix(in srgb,var(--primary,#669DF6) 30%,var(--muted-foreground));--_na:var(--primary,#669DF6);--_ng:0 0 7px color-mix(in srgb,var(--primary,#669DF6) 48%,#0000);--_s1:color-mix(in srgb,var(--primary,#669DF6) 44%,#0000);--_s2:color-mix(in srgb,var(--primary,#669DF6) 20%,#0000);--_s3:color-mix(in srgb,var(--primary,#669DF6) 5%,#0000);--_h1:color-mix(in srgb,var(--primary,#669DF6) 78%,#FFF);--_h2:color-mix(in srgb,var(--primary,#669DF6) 56%,#FFF);--ag-cs-ripple-ink:var(--muted-foreground,#92949C);--ag-cs-ripple-wave:var(--primary,#8AB4F8);--_tg:var(--foreground,#F2F2F5);--_tc:var(--background,#0B0B0E);--_s8:#80808847;--_s9:#8080887A;--sash-line:var(--ag-cs-border-1);--sash-glow:color-mix(in srgb,var(--primary,#669DF6) 42%,#0000);--sdk-color-surface:var(--ag-cs-tonal-2);--sdk-color-canvas:var(--ag-cs-tonal-0);--sdk-toolbar-bg:var(--ag-cs-tonal-2);--sdk-sidebar-bg:var(--ag-cs-sidebar);--sdk-primary:var(--primary,#669DF6);--sdk-border:var(--ag-cs-border-1);--ag-stream-f0:color-mix(in srgb,var(--foreground,currentColor) 18%,#0000);--ag-stream-f1:color-mix(in srgb,var(--foreground,currentColor) 42%,#0000);--ag-stream-f2:color-mix(in srgb,var(--foreground,currentColor) 66%,#0000);--ag-stream-f3:color-mix(in srgb,var(--foreground,currentColor) 85%,#0000);--ag-stream-f4:color-mix(in srgb,var(--foreground,currentColor) 94%,#0000);color-scheme:dark;}\nhtml[data-ag-cs-style][data-ag-cs-palette=\"host\"]>body{--_cv:var(--background,#0E0E11);--ag-cs-sidebar:var(--sidebar,#09090B);--ag-cs-tonal-0:color-mix(in srgb,var(--background,#0E0E11) 88%,#000);--ag-cs-tonal-1:var(--background,#0E0E11);--ag-cs-tonal-2:var(--card,#141418);--ag-cs-tonal-3:color-mix(in srgb,var(--foreground,#FFF) 6%,var(--card,#141418));--ag-cs-tonal-4:color-mix(in srgb,var(--foreground,#FFF) 9%,var(--card,#18181D));--onyx-key:var(--ag-cs-tonal-3);--nux-focus-ring:color-mix(in srgb,var(--primary,#669DF6) 52%,#0000);--editor-diff-inserted-line-background:var(--_al);--editor-diff-inserted-text-background:var(--_aw2);--editor-diff-removed-line-background:var(--_dl);--editor-diff-removed-text-background:var(--_dw2);--vscode-diffEditor-insertedLineBackground:var(--_al);--vscode-diffEditor-insertedTextBackground:var(--_aw2);--vscode-diffEditor-removedLineBackground:var(--_dl);--vscode-diffEditor-removedTextBackground:var(--_dw2);--_cg:color-mix(in srgb,var(--vscode-editorWidget-background,var(--card,#141418)) 97%,#0000);--ag-cs-panel-bg:color-mix(in srgb,var(--vscode-editorWidget-background,var(--card,#141418)) 96%,#0000);--ag-cs-popover-bg:color-mix(in srgb,var(--vscode-editorWidget-background,var(--card,#18181D)) 94%,#0000);--_tb:color-mix(in srgb,var(--foreground,#FFF) 3.8%,#0000);--_td:color-mix(in srgb,var(--foreground,#FFF) 9.5%,#0000);--ag-cs-pill-bg:color-mix(in srgb,var(--foreground,#FFF) 5.5%,#0000);--_pd:color-mix(in srgb,var(--foreground,#FFF) 10.5%,#0000);--ag-cs-bubble:color-mix(in srgb,var(--foreground,#FFF) 5.8%,#0000);--ag-cs-border-1:color-mix(in srgb,var(--foreground,#FFF) 9%,#0000);--ag-cs-border-2:color-mix(in srgb,var(--foreground,#FFF) 13.5%,#0000);--ag-cs-hover-wash:var(--ag-cs-pill-bg);--_aw:var(--_td);--_fr:color-mix(in srgb,var(--primary,#669DF6) 38%,#0000);--_fh:color-mix(in srgb,var(--primary,#669DF6) 14%,#0000);--_cx:0 8px 24px -6px #0000003D;--ag-cs-accent:var(--primary,#669DF6);--_di:var(--primary,#669DF6);--_he:var(--ag-cs-pill-bg);--_sb:linear-gradient(color-mix(in srgb,var(--primary,#669DF6) 82%,#FFF),var(--primary,#669DF6));--_sg:0 0 6px color-mix(in srgb,var(--primary,#669DF6) 40%,#0000);--ag-cs-thought-rule:color-mix(in srgb,var(--primary,#669DF6) 36%,#0000);--_cb:var(--primary,#669DF6);--_cs:0 0 8px color-mix(in srgb,var(--primary,#669DF6) 68%,#0000);--_nd:color-mix(in srgb,var(--primary,#669DF6) 30%,var(--muted-foreground));--_na:var(--primary,#669DF6);--_ng:0 0 7px color-mix(in srgb,var(--primary,#669DF6) 48%,#0000);--_s1:color-mix(in srgb,var(--primary,#669DF6) 44%,#0000);--_s2:color-mix(in srgb,var(--primary,#669DF6) 20%,#0000);--_s3:color-mix(in srgb,var(--primary,#669DF6) 5%,#0000);--_h1:color-mix(in srgb,var(--primary,#669DF6) 78%,#FFF);--_h2:color-mix(in srgb,var(--primary,#669DF6) 56%,#FFF);--ag-cs-ripple-ink:var(--muted-foreground,#92949C);--ag-cs-ripple-wave:var(--primary,#8AB4F8);--_tg:var(--foreground,#F2F2F5);--_tc:var(--background,#0B0B0E);--_s8:#80808847;--_s9:#8080887A;--sash-line:var(--ag-cs-border-1);--sash-glow:color-mix(in srgb,var(--primary,#669DF6) 42%,#0000);--sdk-color-surface:var(--ag-cs-tonal-2);--sdk-color-canvas:var(--ag-cs-tonal-0);--sdk-toolbar-bg:var(--ag-cs-tonal-2);--sdk-sidebar-bg:var(--ag-cs-sidebar);--sdk-primary:var(--primary,#669DF6);--sdk-border:var(--ag-cs-border-1);--ag-stream-f0:color-mix(in srgb,var(--foreground,currentColor) 18%,#0000);--ag-stream-f1:color-mix(in srgb,var(--foreground,currentColor) 42%,#0000);--ag-stream-f2:color-mix(in srgb,var(--foreground,currentColor) 66%,#0000);--ag-stream-f3:color-mix(in srgb,var(--foreground,currentColor) 85%,#0000);--ag-stream-f4:color-mix(in srgb,var(--foreground,currentColor) 94%,#0000);}\nhtml[data-ag-cs-style][data-ag-cs-palette=\"host\"][data-ag-cs-theme=\"light\"]{color-scheme:light;--ag-cs-tonal-0:color-mix(in srgb,var(--background,#F8FAFC) 94%,#FFF);--ag-cs-tonal-1:var(--background,#F8FAFC);--ag-cs-tonal-2:var(--card,#FFF);--ag-cs-tonal-3:color-mix(in srgb,var(--foreground,#0F172A) 4%,var(--card,#FFF));--ag-cs-tonal-4:color-mix(in srgb,var(--foreground,#0F172A) 6%,var(--card,#FFF));--ag-cs-panel-bg:color-mix(in srgb,var(--vscode-editorWidget-background,var(--card,#FFF)) 96%,transparent);--ag-cs-popover-bg:color-mix(in srgb,var(--vscode-editorWidget-background,var(--card,#FCFDFF)) 94%,transparent)}\nhtml[data-ag-cs-style][data-ag-cs-style][data-ag-cs-accent]:not([data-ag-cs-accent=\"follow\"]){--_di:var(--ag-cs-accent);--ag-cs-ripple-wave:var(--ag-cs-accent);--ag-cs-thought-rule:color-mix(in srgb,var(--ag-cs-accent) 36%,#0000);--_nd:color-mix(in srgb,var(--ag-cs-accent) 34%,var(--muted-foreground));--_s1:color-mix(in srgb,var(--ag-cs-accent) 46%,#0000);--_s2:color-mix(in srgb,var(--ag-cs-accent) 22%,#0000);--_s3:color-mix(in srgb,var(--ag-cs-accent) 5%,#0000)}\nhtml[data-ag-cs-style][data-ag-cs-style][data-ag-cs-accent]:not([data-ag-cs-accent=\"follow\"])>body{--_di:var(--ag-cs-accent);--ag-cs-ripple-wave:var(--ag-cs-accent);--ag-cs-thought-rule:color-mix(in srgb,var(--ag-cs-accent) 36%,#0000);--_nd:color-mix(in srgb,var(--ag-cs-accent) 34%,var(--muted-foreground));--_s1:color-mix(in srgb,var(--ag-cs-accent) 46%,#0000);--_s2:color-mix(in srgb,var(--ag-cs-accent) 22%,#0000);--_s3:color-mix(in srgb,var(--ag-cs-accent) 5%,#0000)}\nhtml[data-ag-cs-style][data-ag-cs-style][data-ag-cs-accent=\"cobalt\"]{--primary:#669DF6!important;--link:#8AB4F8!important;--ag-prism-cobalt:#3B82F6;--ag-prism-iris:#60A5FA;--ag-prism-coral:#38BDF8;--ag-prism-amber:#93C5FD;--ag-cs-accent:#669DF6;--_sb:linear-gradient(#5CC6FC,#3186FF);--_sg:0 0 6px #5CC6FC6B;--_cb:#7CE2FF;--_cs:0 0 8px #5CC6FCD1;--_na:#5CC6FC;--_ng:0 0 7px #5CC6FC8C;--_h1:#58C4F6;--_h2:#8CE0FF}\nhtml[data-ag-cs-style][data-ag-cs-style][data-ag-cs-accent=\"cobalt\"]>body{--primary:#669DF6!important;--link:#8AB4F8!important;--ag-prism-cobalt:#3B82F6;--ag-prism-iris:#60A5FA;--ag-prism-coral:#38BDF8;--ag-prism-amber:#93C5FD;--ag-cs-accent:#669DF6;--_sb:linear-gradient(#5CC6FC,#3186FF);--_sg:0 0 6px #5CC6FC6B;--_cb:#7CE2FF;--_cs:0 0 8px #5CC6FCD1;--_na:#5CC6FC;--_ng:0 0 7px #5CC6FC8C;--_h1:#58C4F6;--_h2:#8CE0FF}\nhtml[data-ag-cs-style][data-ag-cs-style][data-ag-cs-accent=\"iris\"]{--primary:#A58AF8!important;--link:#BBA6FF!important;--ag-prism-cobalt:#8B5CF6;--ag-prism-iris:#A78BFA;--ag-prism-coral:#C084FC;--ag-prism-amber:#DDD6FE;--ag-cs-accent:#A58AF8;--_sb:linear-gradient(#C4B5FD,#8B5CF6);--_sg:0 0 6px #A58AF870;--_cb:#C4B5FD;--_cs:0 0 8px #A58AF8CC;--_na:#B79DFB;--_ng:0 0 7px #A58AF88C;--_h1:#B79DFB;--_h2:#DDD6FE}\nhtml[data-ag-cs-style][data-ag-cs-style][data-ag-cs-accent=\"iris\"]>body{--primary:#A58AF8!important;--link:#BBA6FF!important;--ag-prism-cobalt:#8B5CF6;--ag-prism-iris:#A78BFA;--ag-prism-coral:#C084FC;--ag-prism-amber:#DDD6FE;--ag-cs-accent:#A58AF8;--_sb:linear-gradient(#C4B5FD,#8B5CF6);--_sg:0 0 6px #A58AF870;--_cb:#C4B5FD;--_cs:0 0 8px #A58AF8CC;--_na:#B79DFB;--_ng:0 0 7px #A58AF88C;--_h1:#B79DFB;--_h2:#DDD6FE}\nhtml[data-ag-cs-style][data-ag-cs-style][data-ag-cs-accent=\"amber\"]{--primary:#F2B84B!important;--primary-foreground:#14120E!important;--link:#F6CB75!important;--ag-prism-cobalt:#F59E0B;--ag-prism-iris:#FBBF24;--ag-prism-coral:#EA580C;--ag-prism-amber:#FDE68A;--ag-cs-accent:#F2B84B;--_sb:linear-gradient(#FDE68A,#F59E0B);--_sg:0 0 6px #F2B84B6B;--_cb:#FCD34D;--_cs:0 0 8px #F2B84BC7;--_na:#FBBF24;--_ng:0 0 7px #F2B84B85;--_h1:#FBBF24;--_h2:#FDE68A}\nhtml[data-ag-cs-style][data-ag-cs-style][data-ag-cs-accent=\"amber\"]>body{--primary:#F2B84B!important;--primary-foreground:#14120E!important;--link:#F6CB75!important;--ag-prism-cobalt:#F59E0B;--ag-prism-iris:#FBBF24;--ag-prism-coral:#EA580C;--ag-prism-amber:#FDE68A;--ag-cs-accent:#F2B84B;--_sb:linear-gradient(#FDE68A,#F59E0B);--_sg:0 0 6px #F2B84B6B;--_cb:#FCD34D;--_cs:0 0 8px #F2B84BC7;--_na:#FBBF24;--_ng:0 0 7px #F2B84B85;--_h1:#FBBF24;--_h2:#FDE68A}\nhtml[data-ag-cs-style][data-ag-cs-style][data-ag-cs-accent=\"mono\"]{--primary:#D4D7E0!important;--primary-foreground:#0E0F14!important;--link:#E2E5EE!important;--ag-accent-prism-mul:.32;--ag-prism-cobalt:#E2E8F0;--ag-prism-iris:#94A3B8;--ag-prism-coral:#CBD5E1;--ag-prism-amber:#F8FAFC;--ag-cs-accent:#D4D7E0;--_di:#B8BECB;--ag-cs-ripple-wave:#CBD5E1;--_sb:linear-gradient(#F2F4F8,#9BA3B4);--_sg:0 0 5px #D4D7E047;--_cb:#E5E7EB;--_cs:0 0 6px #E5E7EB8C;--_x4:conic-gradient(#525866,#9BA3B4 120deg,#F2F4F8 220deg,#7A8294 310deg,#525866);--_ks:0 0 10px -2px #D4D7E047,0 2px 6px #00000066;--ag-cs-run-star:#F2F4F8;--_rs:0 0 5px #F2F4F899;--ag-cs-run-wash:linear-gradient(90deg,#D4D7E017,#D4D7E008 55%,#0000);--_rb:linear-gradient(#F2F4F8,#8E96A8);--_rr:conic-gradient(#4A505E,#9BA3B4 160deg,#F2F4F8 260deg,#6E7687 330deg,#4A505E);--_ro:0 0 6px #D4D7E038;--_na:#E2E5EE;--_ng:0 0 6px #E2E5EE73;--_h1:#CBD5E1;--_h2:#F1F5F9}\nhtml[data-ag-cs-style][data-ag-cs-style][data-ag-cs-accent=\"mono\"]>body{--primary:#D4D7E0!important;--primary-foreground:#0E0F14!important;--link:#E2E5EE!important;--ag-accent-prism-mul:.32;--ag-prism-cobalt:#E2E8F0;--ag-prism-iris:#94A3B8;--ag-prism-coral:#CBD5E1;--ag-prism-amber:#F8FAFC;--ag-cs-accent:#D4D7E0;--_di:#B8BECB;--ag-cs-ripple-wave:#CBD5E1;--_sb:linear-gradient(#F2F4F8,#9BA3B4);--_sg:0 0 5px #D4D7E047;--_cb:#E5E7EB;--_cs:0 0 6px #E5E7EB8C;--_x4:conic-gradient(#525866,#9BA3B4 120deg,#F2F4F8 220deg,#7A8294 310deg,#525866);--_ks:0 0 10px -2px #D4D7E047,0 2px 6px #00000066;--ag-cs-run-star:#F2F4F8;--_rs:0 0 5px #F2F4F899;--ag-cs-run-wash:linear-gradient(90deg,#D4D7E017,#D4D7E008 55%,#0000);--_rb:linear-gradient(#F2F4F8,#8E96A8);--_rr:conic-gradient(#4A505E,#9BA3B4 160deg,#F2F4F8 260deg,#6E7687 330deg,#4A505E);--_ro:0 0 6px #D4D7E038;--_na:#E2E5EE;--_ng:0 0 6px #E2E5EE73;--_h1:#CBD5E1;--_h2:#F1F5F9}\nhtml[data-ag-cs-style][data-ag-cs-style][data-ag-cs-style][data-ag-cs-theme=\"light\"][data-ag-cs-accent=\"cobalt\"]{--primary:#2563EB!important;--link:#1D4ED8!important;--ag-prism-cobalt:#2563EB;--ag-prism-iris:#3B82F6;--ag-prism-coral:#0284C7;--ag-prism-amber:#60A5FA;--ag-cs-accent:#2563EB;--_sb:linear-gradient(#2563EB,#4F46E5);--_sg:0 0 6px #2563EB57;--_cb:#2563EB;--_cs:0 0 8px #2563EB9E;--_na:#2563EB;--_ng:0 0 0 2px #2563EB33,0 0 8px #2563EB7A;--_h1:#38BDF8;--_h2:#60A5FA}\nhtml[data-ag-cs-style][data-ag-cs-style][data-ag-cs-style][data-ag-cs-theme=\"light\"][data-ag-cs-accent=\"cobalt\"]>body{--primary:#2563EB!important;--link:#1D4ED8!important;--ag-prism-cobalt:#2563EB;--ag-prism-iris:#3B82F6;--ag-prism-coral:#0284C7;--ag-prism-amber:#60A5FA;--ag-cs-accent:#2563EB;--_sb:linear-gradient(#2563EB,#4F46E5);--_sg:0 0 6px #2563EB57;--_cb:#2563EB;--_cs:0 0 8px #2563EB9E;--_na:#2563EB;--_ng:0 0 0 2px #2563EB33,0 0 8px #2563EB7A;--_h1:#38BDF8;--_h2:#60A5FA}\nhtml[data-ag-cs-style][data-ag-cs-style][data-ag-cs-style][data-ag-cs-theme=\"light\"][data-ag-cs-accent=\"iris\"]{--primary:#7C3AED!important;--link:#6D28D9!important;--ag-prism-cobalt:#7C3AED;--ag-prism-iris:#8B5CF6;--ag-prism-coral:#9333EA;--ag-prism-amber:#A78BFA;--ag-cs-accent:#7C3AED;--_sb:linear-gradient(#8B5CF6,#6D28D9);--_sg:0 0 6px #7C3AED52;--_cb:#7C3AED;--_cs:0 0 8px #7C3AED94;--_na:#7C3AED;--_ng:0 0 0 2px #7C3AED33,0 0 8px #7C3AED70;--_h1:#8B5CF6;--_h2:#A78BFA}\nhtml[data-ag-cs-style][data-ag-cs-style][data-ag-cs-style][data-ag-cs-theme=\"light\"][data-ag-cs-accent=\"iris\"]>body{--primary:#7C3AED!important;--link:#6D28D9!important;--ag-prism-cobalt:#7C3AED;--ag-prism-iris:#8B5CF6;--ag-prism-coral:#9333EA;--ag-prism-amber:#A78BFA;--ag-cs-accent:#7C3AED;--_sb:linear-gradient(#8B5CF6,#6D28D9);--_sg:0 0 6px #7C3AED52;--_cb:#7C3AED;--_cs:0 0 8px #7C3AED94;--_na:#7C3AED;--_ng:0 0 0 2px #7C3AED33,0 0 8px #7C3AED70;--_h1:#8B5CF6;--_h2:#A78BFA}\nhtml[data-ag-cs-style][data-ag-cs-style][data-ag-cs-style][data-ag-cs-theme=\"light\"][data-ag-cs-accent=\"amber\"]{--primary:#D97706!important;--primary-foreground:#FFF!important;--link:#B45309!important;--ag-prism-cobalt:#D97706;--ag-prism-iris:#F59E0B;--ag-prism-coral:#EA580C;--ag-prism-amber:#B45309;--ag-cs-accent:#D97706;--_sb:linear-gradient(#F59E0B,#B45309);--_sg:0 0 6px #D9770652;--_cb:#D97706;--_cs:0 0 8px #D977068F;--_na:#D97706;--_ng:0 0 0 2px #D9770633,0 0 8px #D977066B;--_h1:#F59E0B;--_h2:#FBBF24}\nhtml[data-ag-cs-style][data-ag-cs-style][data-ag-cs-style][data-ag-cs-theme=\"light\"][data-ag-cs-accent=\"amber\"]>body{--primary:#D97706!important;--primary-foreground:#FFF!important;--link:#B45309!important;--ag-prism-cobalt:#D97706;--ag-prism-iris:#F59E0B;--ag-prism-coral:#EA580C;--ag-prism-amber:#B45309;--ag-cs-accent:#D97706;--_sb:linear-gradient(#F59E0B,#B45309);--_sg:0 0 6px #D9770652;--_cb:#D97706;--_cs:0 0 8px #D977068F;--_na:#D97706;--_ng:0 0 0 2px #D9770633,0 0 8px #D977066B;--_h1:#F59E0B;--_h2:#FBBF24}\nhtml[data-ag-cs-style][data-ag-cs-style][data-ag-cs-style][data-ag-cs-theme=\"light\"][data-ag-cs-accent=\"mono\"]{--primary:#334155!important;--primary-foreground:#F8FAFC!important;--link:#1E293B!important;--ag-prism-cobalt:#334155;--ag-prism-iris:#64748B;--ag-prism-coral:#475569;--ag-prism-amber:#0F172A;--ag-cs-accent:#334155;--_di:#475569;--_sb:linear-gradient(#475569,#0F172A);--_sg:0 0 5px #3341553D;--_cb:#334155;--_cs:0 0 6px #3341556B;--_x4:conic-gradient(#94A3B8,#475569 140deg,#0F172A 240deg,#64748B 320deg,#94A3B8);--ag-cs-run-star:#334155;--_rb:linear-gradient(#64748B,#1E293B);--_rr:conic-gradient(#94A3B8,#334155 170deg,#0F172A 280deg,#94A3B8);--_na:#1E293B;--_ng:0 0 0 2px #1E293B29,0 0 6px #1E293B52;--_h1:#64748B;--_h2:#334155}\nhtml[data-ag-cs-style][data-ag-cs-style][data-ag-cs-style][data-ag-cs-theme=\"light\"][data-ag-cs-accent=\"mono\"]>body{--primary:#334155!important;--primary-foreground:#F8FAFC!important;--link:#1E293B!important;--ag-prism-cobalt:#334155;--ag-prism-iris:#64748B;--ag-prism-coral:#475569;--ag-prism-amber:#0F172A;--ag-cs-accent:#334155;--_di:#475569;--_sb:linear-gradient(#475569,#0F172A);--_sg:0 0 5px #3341553D;--_cb:#334155;--_cs:0 0 6px #3341556B;--_x4:conic-gradient(#94A3B8,#475569 140deg,#0F172A 240deg,#64748B 320deg,#94A3B8);--ag-cs-run-star:#334155;--_rb:linear-gradient(#64748B,#1E293B);--_rr:conic-gradient(#94A3B8,#334155 170deg,#0F172A 280deg,#94A3B8);--_na:#1E293B;--_ng:0 0 0 2px #1E293B29,0 0 6px #1E293B52;--_h1:#64748B;--_h2:#334155}\nhtml[data-ag-cs-style][data-ag-cs-corners=\"sharp\"]{--ag-cs-r-sm:2px;--ag-cs-r-md:4px;--ag-cs-r-lg:6px;--nux-radius-md:8px!important;--nux-radius-lg:10px!important;--nux-radius-xl:14px!important;--nux-radius-2xl:16px!important;--nux-overlay-inset:4px!important}\nhtml[data-ag-cs-style][data-ag-cs-corners=\"sharp\"]>body{--ag-cs-r-sm:2px;--ag-cs-r-md:4px;--ag-cs-r-lg:6px;--nux-radius-md:8px!important;--nux-radius-lg:10px!important;--nux-radius-xl:14px!important;--nux-radius-2xl:16px!important;--nux-overlay-inset:4px!important}\nhtml[data-ag-cs-style][data-ag-cs-corners=\"balanced\"]{--ag-cs-r-sm:4px;--ag-cs-r-md:6px;--ag-cs-r-lg:10px;--nux-radius-md:10px!important;--nux-radius-lg:13px!important;--nux-radius-xl:16px!important;--nux-radius-2xl:18px!important;--nux-overlay-inset:4px!important}\nhtml[data-ag-cs-style][data-ag-cs-corners=\"balanced\"]>body{--ag-cs-r-sm:4px;--ag-cs-r-md:6px;--ag-cs-r-lg:10px;--nux-radius-md:10px!important;--nux-radius-lg:13px!important;--nux-radius-xl:16px!important;--nux-radius-2xl:18px!important;--nux-overlay-inset:4px!important}\nhtml[data-ag-cs-style][data-ag-cs-corners=\"soft\"]{--ag-cs-r-sm:6px;--ag-cs-r-md:10px;--ag-cs-r-lg:14px;--nux-radius-md:12px!important;--nux-radius-lg:16px!important;--nux-radius-xl:20px!important;--nux-radius-2xl:22px!important;--nux-overlay-inset:5px!important}\nhtml[data-ag-cs-style][data-ag-cs-corners=\"soft\"]>body{--ag-cs-r-sm:6px;--ag-cs-r-md:10px;--ag-cs-r-lg:14px;--nux-radius-md:12px!important;--nux-radius-lg:16px!important;--nux-radius-xl:20px!important;--nux-radius-2xl:22px!important;--nux-overlay-inset:5px!important}\nhtml[data-ag-cs-style][data-ag-cs-code-font=\"default\"][data-ag-cs-ligatures=\"1\"]{--ag-cs-mono-stack:'JetBrains Mono','Cascadia Code','Fira Code','Google Sans Code',Consolas,ui-monospace,monospace}\nhtml[data-ag-cs-style]:not([data-ag-cs-code-font])[data-ag-cs-ligatures=\"1\"]{--ag-cs-mono-stack:'JetBrains Mono','Cascadia Code','Fira Code','Google Sans Code',Consolas,ui-monospace,monospace}\nhtml[data-ag-cs-style][data-ag-cs-code-font=\"jetbrains\"]{--ag-cs-mono-stack:'JetBrains Mono','Cascadia Code','Fira Code',Consolas,ui-monospace,monospace}\nhtml[data-ag-cs-style][data-ag-cs-code-font=\"cascadia\"]{--ag-cs-mono-stack:'Cascadia Code','Cascadia Mono','Fira Code',Consolas,ui-monospace,monospace}\nhtml[data-ag-cs-style][data-ag-cs-code-font=\"sfmono\"]{--ag-cs-mono-stack:'SF Mono',SFMono-Regular,Menlo,Monaco,Consolas,ui-monospace,monospace}\nhtml[data-ag-cs-style]:is([data-ag-cs-code-font=\"jetbrains\"],[data-ag-cs-code-font=\"cascadia\"],[data-ag-cs-code-font=\"sfmono\"],[data-ag-cs-code-font=\"default\"][data-ag-cs-ligatures=\"1\"],:not([data-ag-cs-code-font])[data-ag-cs-ligatures=\"1\"]){--font-mono:var(--ag-cs-mono-stack)!important;--editor-font-family:var(--ag-cs-mono-stack)!important}\nhtml[data-ag-cs-style][data-ag-cs-ligatures=\"1\"]{--_fvl:contextual common-ligatures;--_ffs:\"calt\" 1,\"liga\" 1}\nhtml[data-ag-cs-style][data-ag-cs-ambient=\"1\"]{--ag-ambient-mul:1}\nhtml[data-ag-cs-style] ::selection{background:var(--bg-selection,color-mix(in srgb,var(--primary,#669DF6) 25%,#0000));color:inherit}\nhtml[data-ag-cs-style][data-ag-cs-accent=\"mono\"] .ag-cs-thinking-spark:not([data-state=\"error\"]){color:var(--ag-cs-accent)!important}\nhtml[data-ag-cs-style]:is([data-ag-cs-perf-mode=\"performance\"],[data-ag-cs-motion=\"off\"]){--ag-cs-panel-bg:color-mix(in srgb,var(--vscode-editorWidget-background,var(--card,#18181D)) 96%,var(--background,#0D0F14));--ag-cs-popover-bg:color-mix(in srgb,var(--vscode-editorWidget-background,var(--card,#18181D)) 98%,var(--background,#0D0F14))}\n@property --ag-origin-x{syntax:\"<length-percentage>\";inherits:false;initial-value:50%}\n@property --ag-origin-y{syntax:\"<length-percentage>\";inherits:false;initial-value:0%}\n@property --ag-row-i{syntax:\"<number>\";inherits:false;initial-value:0}\n";
var PRISM_THEME_CSS_HASH = "c94645ea48cb8357470cbb726754873a4eccdc769cb6f446e071ed2230ce4664";

/**
 * patches/prism/host-vars.js - fork host-token shim for palette="host".
 *
 * The fork WebView has no --background / --foreground / --primary / --card /
 * --sidebar vars on <html> until the app mounts: the app's React code sets
 * them inline on documentElement at runtime (documentElement.style.
 * setProperty("--background", ...)), and compiled_tailwind.css defines the
 * dark set once at :root. Prism's host palette reads those vars and does
 * NOT override them — so without this shim the host palette would be
 * undefined in the pre-React window.
 *
 * Dark values below are copied VERBATIM from web/compiled_tailwind.css
 * :root. No !important anywhere: React's inline vars must win once the
 * app mounts; this shim only fills the pre-React gap (its selector,
 * html[data-ag-cs-style][data-ag-cs-palette="host"], beats :root but
 * loses to inline styles, which is exactly the precedence we want).
 *
 * Light values: the fork bundle defines NO light --background / --primary
 * tokens (React sets them inline at runtime); the only fork-owned light
 * values are web/index.html's light skeleton (--bg-main, --text-primary,
 * --text-secondary, --accent-glow, --bg-card). The light rule below maps
 * just those five; every other var falls back to the host palette
 * block's own var() fallbacks until React mounts. Bump
 * PRISM_HOST_VARS_VERSION whenever this file changes — the loader's
 * hash-reuse check keys off it.
 */
'use strict';

var PRISM_HOST_VARS_VERSION = 'host-v1';

var PRISM_HOST_VARS_CSS = [
  'html[data-ag-cs-style][data-ag-cs-palette="host"]{',
  '--background:#101010;--foreground:#cccccc;--primary:#007acc;',
  '--primary-foreground:#ffffff;--error:#de5555;--warning:#e8975f;',
  '--link:#6a9fcb;--success:#7aae66;--secondary:#272727;',
  '--secondary-foreground:#9d9d9d;--muted:#151515;--muted-foreground:#6e6e6e;',
  '--placeholder:#484848;--border:#191919;--card:#191919;--card-border:#222222;',
  '--sidebar:#151515;--sidebar-secondary:#1b1b1b;--sidebar-muted:#151515}',
  'html[data-ag-cs-style][data-ag-cs-palette="host"][data-ag-cs-theme="light"]{',
  '--background:#ffffff;--foreground:#0f172a;--primary:#0284c7;',
  '--primary-foreground:#ffffff;--muted-foreground:#64748b;--card:#ffffff}'
].join('\n');

/**
 * patches/prism/crystal-core.js - Obsidian Prism crystal-prism-core.js
 *
 * VENDORED VERBATIM, UNMODIFIED, from RMvdesi/obsidian-prism
 * crystal-prism-core.js @ bf64fdc (v1.0.9-beta.2), GPL-3.0-only.
 * Vendored 2026-12-01. Original file carries no license header of its
 * own; the project license is GNU GPL v3.0-only — see NOTICE-PRISM.md.
 *
 * WebGL2 first (low-power in perf mode) + 2D canvas fallback +
 * contextlost/restored handlers. Exports window.__agCrystalPrismCore
 * { resolveCrystalAccentCode, computeProximityFactor,
 *   evaluateDeterministicGlints, mountCrystalPrismBar }.
 * Slice A vendors it and exposes it via __agPrism.crystal; the first
 * live mount lands in slice B (model-glyph-crystal mounts the bar on
 * the model-selector panel).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.__agCrystalPrismCore = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';
  const M = Math;

  const PROXIMITY_RADIUS_PX = 105, PROXIMITY_ATTACK_SEC = 0.045, PROXIMITY_RELEASE_SEC = 0.28, WAKE_DURATION_SEC = 0.7;

  const clamp = (v, lo, hi) => M.min(hi, M.max(lo, v));

  function resolveCrystalAccentCode(raw) {
    const k = String(raw || 'default').trim().toLowerCase();
    return k === 'mono' || k === 'monochrome' ? 5 : k === 'amber' ? 4 : k === 'iris' ? 3 : k === 'cobalt' ? 2 : k === 'warm' || k === 'claude' || k === 'alabaster' ? 1 : 0;
  }

  const FALLBACK_SPECTRA = {
    0: ['#4c8df6', '#9b72cb', '#d96570', '#f2b84b'],
    1: ['#c25934', '#d97757', '#e59377', '#f6bd60'],
    2: ['#1d4ed8', '#3186ff', '#5cc6fc', '#8ce0ff'],
    3: ['#6d28d9', '#8b5cf6', '#a58af8', '#ddd6fe'],
    4: ['#b45309', '#d97706', '#f2b84b', '#fde68a'],
    5: ['#94a3b8', '#cbd5e1', '#e2e8f0', '#f8fafc'],
  };
  const GL_SPECTRA = [
    [[0.298, 0.553, 0.965], [0.608, 0.447, 0.796], [0.851, 0.396, 0.439], [0.949, 0.722, 0.294]],
    [[0.761, 0.349, 0.204], [0.851, 0.467, 0.341], [0.898, 0.576, 0.467], [0.965, 0.741, 0.376]],
    [[0.114, 0.306, 0.847], [0.192, 0.525, 1.0], [0.361, 0.776, 0.988], [0.549, 0.878, 1.0]],
    [[0.427, 0.157, 0.851], [0.545, 0.361, 0.965], [0.647, 0.541, 0.973], [0.867, 0.839, 0.996]],
    [[0.706, 0.325, 0.035], [0.851, 0.467, 0.024], [0.949, 0.722, 0.294], [0.992, 0.902, 0.541]],
    [[0.76, 0.8, 0.865], [0.8317, 0.8617, 0.9133], [0.9033, 0.9233, 0.9617], [0.975, 0.985, 1.01]],
  ];

  // 计算鼠标局部坐标到圆角胶囊轨道的近场权重 (0..1)
  function computeProximityFactor(localX, localY, width, height, radius = PROXIMITY_RADIUS_PX) {
    if (!Number.isFinite(localX) || !Number.isFinite(localY) || localX < -2000 || localY < -2000) return 0;
    const w = M.max(2, Number(width) || 0), h = M.max(2, Number(height) || 0), r = M.max(1, Number(radius) || PROXIMITY_RADIUS_PX);
    const capR = M.min(w, h) * 0.5, cx = localX - w * 0.5, cy = localY - h * 0.5;
    const dx = M.max(0, M.abs(cx) - M.max(0, w * 0.5 - capR)), dist = M.hypot(dx, M.abs(cy)) - capR;
    if (dist <= 0) return 1;
    if (dist >= r) return 0;
    const u = 1 - dist / r;
    return u * u * (3 - 2 * u);
  }

  // 4 路异步星芒锚点（着色器与 2D 降级共用）
  const GLINT_ANCHORS = [
    { u: 0.17, v: 0.30, freq: 0.2718282, phase: 0.15, wobFreq: 0.0713, wobAmp: 0.55, wobPhase: 0.4, scale: 1.0 },
    { u: 0.41, v: 0.64, freq: 0.3819660, phase: 1.72, wobFreq: 0.0527, wobAmp: 0.62, wobPhase: 2.1, scale: 0.92 },
    { u: 0.63, v: 0.32, freq: 0.2236068, phase: 3.29, wobFreq: 0.0891, wobAmp: 0.48, wobPhase: 4.3, scale: 1.05 },
    { u: 0.83, v: 0.62, freq: 0.3141593, phase: 4.86, wobFreq: 0.0618, wobAmp: 0.58, wobPhase: 5.6, scale: 0.88 },
  ];
  const REDUCED_GLINT_INTENSITY = [0, 0.42, 0.24, 0], TWO_PI = M.PI * 2;

  // 单路星芒强度（纯函数、零分配）
  function glintIntensityAt(a, t) {
    const wob = a.wobAmp * M.sin(t * TWO_PI * a.wobFreq + a.wobPhase);
    const wave = M.sin(t * TWO_PI * a.freq + a.phase + wob);
    return wave > 0 ? M.pow(wave, 16) : 0;
  }

  /**
   * 零分配版本：把 4 路星芒强度写入调用方提供的定长缓冲（渲染循环每帧复用）。
   */
  function fillGlintIntensities(timeSec, reduceMotion, out) {
    if (reduceMotion) {
      for (let i = 0; i < 4; i++) out[i] = REDUCED_GLINT_INTENSITY[i];
      return out;
    }
    const t = M.max(0, Number(timeSec) || 0);
    for (let i = 0; i < 4; i++) out[i] = glintIntensityAt(GLINT_ANCHORS[i], t);
    return out;
  }

  /**
   * 评估 4 路异步晶体顶点星芒微闪（避免整条跑马灯式扫描）。
   * 对外导出版本每次返回全新数组（语义安全，便于测试 deepEqual 比较）；渲染循环使用 fillGlintIntensities。
   */
  function evaluateDeterministicGlints(timeSec, reduceMotion = false) {
    const t = M.max(0, Number(timeSec) || 0);
    return GLINT_ANCHORS.map((a, idx) => ({
      u: a.u,
      v: a.v,
      scale: a.scale,
      intensity: reduceMotion ? REDUCED_GLINT_INTENSITY[idx] : glintIntensityAt(a, t),
    }));
  }

  function createShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const err = gl.getShaderInfoLog(sh) || 'shader compile error';
      gl.deleteShader(sh);
      throw new Error(err);
    }
    return sh;
  }

  const VS_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

  const FS_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 u_res;         // CSS 像素尺寸
uniform float u_dpr;        // 设备像素比（用于 ~0.9px 刀锋棱线的设备级抗锯齿）
uniform float u_time;
uniform float u_dark;
uniform vec2 u_pointer;     // 相对胶囊中心的 CSS 坐标（y 轴朝上），远距为 (-9999,-9999)
uniform float u_proximity;  // 0..1，已乘 prismStrength 并经过非对称平滑
uniform float u_reduce;
uniform vec4 u_glints;      // 4 路异步星芒强度
uniform vec4 u_glintU;      // 星芒锚点 u（左原点）
uniform vec4 u_glintV;      // 星芒锚点 v（上原点）
uniform vec2 u_wake;
uniform float u_accent;
uniform float u_ambient;
uniform vec3 u_sp0;
uniform vec3 u_sp1;
uniform vec3 u_sp2;
uniform vec3 u_sp3;

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// 网格空间 Voronoi：3x3 邻域 + inversesqrt 无分支提速
void fVor(vec2 p, out vec2 cId, out vec2 nbId, out vec2 eN, out float eD) {
  vec2 n = floor(p);
  vec2 f = fract(p);
  vec2 mg = vec2(0.0);
  vec2 mr = vec2(0.0);
  float md = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = 0.12 + 0.76 * hash22(n + g);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < md) { md = d; mr = r; mg = g; }
    }
  }
  cId = n + mg;
  nbId = cId;
  eN = vec2(1.0, 0.0);
  eD = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      if (i == 0 && j == 0) continue;
      vec2 g = mg + vec2(float(i), float(j));
      vec2 o = 0.12 + 0.76 * hash22(n + g);
      vec2 r = g + o - f;
      vec2 dr = r - mr;
      float d2 = dot(dr, dr);
      if (d2 > 0.00001) {
        vec2 nn = dr * inversesqrt(d2);
        float d = dot(0.5 * (mr + r), nn);
        if (d < eD) { eD = d; eN = nn; nbId = n + g; }
      }
    }
  }
}

float sdCap(vec2 p, vec2 hs, float r) {
  vec2 q = abs(p) - (hs - vec2(r));
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float etchedLockMask(vec2 q, float halfStroke, float aa) {
  float dBody = abs(sdCap(q - vec2(0.0, -2.65), vec2(3.6, 2.45), 1.2)) - halfStroke;
  vec2 qs = q - vec2(0.0, 1.5);
  float dSh = (qs.y >= 0.0 ? abs(length(qs) - 2.25) : length(vec2(abs(qs.x) - 2.25, max(0.0, -0.2 - q.y)))) - halfStroke;
  float dKey = length(q - vec2(0.0, -2.55)) - 0.75;
  return 1.0 - smoothstep(-aa, aa, min(min(dBody, dSh), dKey));
}

// CPU 预传四色停点无分支插值
vec3 cSp(float t) {
  float s = clamp(t, 0.0, 1.0) * 3.0;
  vec3 a = mix(u_sp0, u_sp1, clamp(s, 0.0, 1.0));
  vec3 b = mix(a, u_sp2, clamp(s - 1.0, 0.0, 1.0));
  return mix(b, u_sp3, clamp(s - 2.0, 0.0, 1.0));
}

// 冰透明度梯度色带：TIR 暗渊 -> 冷钢灰 -> 冰透银白 -> 刀锋纯白
vec3 iRmp(float l, float dk) {
  vec3 a = dk > 0.5 ? vec3(0.036, 0.036, 0.044) : vec3(0.25, 0.28, 0.34);
  vec3 st = dk > 0.5 ? vec3(0.38, 0.43, 0.53) : vec3(0.63, 0.69, 0.78);
  vec3 ic = dk > 0.5 ? vec3(0.84, 0.88, 0.95) : vec3(0.90, 0.93, 0.975);
  vec3 wh = vec3(1.02, 1.03, 1.05);
  l = clamp(l, 0.0, 1.2);
  if (l < 0.42) return mix(a, st, smoothstep(0.0, 0.42, l));
  if (l < 0.85) return mix(st, ic, smoothstep(0.42, 0.85, l));
  return mix(ic, wh, clamp((l - 0.85) / 0.35, 0.0, 1.0));
}

void main() {
  vec2 cr = max(u_res, vec2(4.0));
  vec2 px = (vUv - 0.5) * cr;
  vec2 hs = cr * 0.5;
  float capR = min(hs.x, hs.y);
  float dpr = max(1.0, u_dpr);
  float dk = u_dark;

  float sdf = sdCap(px, hs, capR);
  float edgeAa = max(0.65, 0.95 / dpr);
  float alphaMask = 1.0 - smoothstep(-edgeAa, edgeAa, sdf + 0.35 / dpr);
  if (alphaMask < 0.002) {
    fragColor = vec4(0.0);
    return;
  }
  float rimD = max(0.0, -sdf);

  // ── 1. 各向异性 Voronoi 大切面 ──
  float ch = cr.y * 0.66;
  float cw = ch * 2.2;
  float sh = 0.38;
  vec2 gp = vec2(px.x / cw + (px.y / ch) * sh, px.y / ch) + vec2(3.17, 1.41);
  vec2 cId; vec2 nbId; vec2 eNg; float eDg;
  fVor(gp, cId, nbId, eNg, eDg);
  vec2 eNp = vec2(eNg.x / cw, eNg.x * sh / ch + eNg.y / ch);
  float eSc = max(length(eNp), 1e-5);
  float pxD = eDg / eSc;
  vec2 nE = eNp / eSc;

  float h1 = hash21(cId);
  float h2 = hash21(cId + vec2(17.3, 9.1));
  float h3 = hash21(cId + vec2(5.7, 31.4));

  // ── 2. 宏观主光 ──
  float yN = clamp(px.y / max(1.0, hs.y), -1.0, 1.0);
  float cEn = clamp((abs(px.x) - (hs.x - capR)) / max(1.0, capR), 0.0, 1.0);
  vec3 Nr = vec3(sign(px.x) * cEn * 0.55, yN * 0.62, 1.0);
  vec3 N = normalize(Nr + vec3((h1 - 0.5) * 1.10, (h2 - 0.5) * 0.70, 0.0));
  const vec3 V = vec3(0.0, 0.0, 1.0);
  const vec3 Lk = vec3(-0.382012, 0.623283, 0.683601);
  const vec3 Hk = vec3(-0.207807, 0.339053, 0.915843);
  const vec2 LkXY = vec2(-0.522670, 0.852535);
  vec3 rD = refract(-V, N, 1.0 / 1.54);

  float crn = smoothstep(-0.20, 0.80, yN);
  float pav = smoothstep(-0.15, -0.95, yN);
  float lit = clamp((dot(N, Lk) - 0.62) * 2.6, -1.0, 1.0);
  float inr = sin((px.x + rD.x * 42.0) * 0.040 + (px.y + rD.y * 30.0) * 0.11 + 1.3);
  float lum = 0.48 + 0.34 * crn + 0.30 * lit + 0.09 * inr - 0.10 * pav;
  float dyC = (yN - 0.58) * 5.0;
  lum += exp(-dyC * dyC) * (0.20 + 0.12 * lit);

  float tSl = smoothstep(0.50, 0.85, h3) * smoothstep(0.15, -0.35, lit + 0.2 * crn);
  float tir = clamp(pav * (0.30 + 0.75 * tSl), 0.0, 1.0);
  lum = mix(lum, lum * 0.10, tir * (dk > 0.5 ? 0.92 : 0.70));

  vec3 col = iRmp(lum, dk);
  float cZ = (1.0 - crn) * (1.0 - pav) * smoothstep(0.30, 0.70, lum);
  vec3 cT = u_accent > 4.5
    ? vec3(0.84, 0.87, 0.92)
    : (u_accent > 0.5 ? mix(vec3(0.82, 0.85, 0.90), cSp(0.55), 0.55) : vec3(0.72, 0.82, 0.97));
  col = mix(col, cT * (0.55 + 0.5 * lum), cZ * (dk > 0.5 ? 0.22 : 0.16) * (0.35 + 0.65 * u_ambient));
  float hk1 = max(dot(N, Hk), 0.0), hk2 = hk1 * hk1, hk4 = hk2 * hk2, hk8 = hk4 * hk4, hk16 = hk8 * hk8;
  col += vec3(0.92, 0.95, 1.0) * (hk16 * hk16 * hk4 * hk2) * (dk > 0.5 ? 0.42 : 0.28);

  // ── 3. 内部斜棱带 ──
  if (u_ambient > 0.01) {
    for (int k = 0; k < 3; k++) {
      float fk = float(k);
      float cx = (k == 0 ? 0.27 : (k == 1 ? 0.555 : 0.775)) - 0.5;
      float st = (k == 0 ? 1.0 : (k == 1 ? 0.78 : 0.56)) * u_ambient;
      float d = (px.x + rD.x * 16.0) - cx * cr.x - px.y * (0.80 + 0.12 * fk);
      float vf = 1.0 - smoothstep(0.55, 0.95, abs(yN));
      vec3 tn = u_accent > 4.5
        ? vec3(0.86, 0.89, 0.94)
        : (u_accent > 0.5
          ? cSp(d < 0.0 ? 0.28 : 0.72)
          : (d < 0.0 ? vec3(0.50, 0.68, 1.00) : vec3(0.68, 0.58, 0.98)));
      col = mix(col, tn * (0.62 + 0.40 * clamp(lum, 0.0, 1.0)), 0.15 * exp(-d * d / 4.5) * vf * st);
      col += vec3(0.86, 0.90, 0.98) * exp(-d * d / 1.2) * vf * st * 0.08;
    }
  }

  // ── 4. 刀锋菲涅尔棱线 ──
  vec3 Nb = normalize(vec3(nE * 0.45, 0.89) + vec3(Nr.xy * 0.12, 0.0));
  float rs1 = max(dot(Nb, Hk), 0.0), rs2 = rs1 * rs1, rs4 = rs2 * rs2;
  float rSp = rs4 * rs4 * rs4;
  float fM = 0.55 + 0.45 * yN * yN;
  float eG = mix(0.18, 1.0, step(0.32, hash21(cId + nbId)));
  float aaPx = max(0.75, 1.15 / dpr);
  float bld = 1.0 - smoothstep(max(0.0, 0.85 - aaPx), 0.85 + aaPx, pxD);
  float hr = 1.0 - smoothstep(0.0, 0.55 + aaPx, pxD);
  col += vec3(0.96, 0.98, 1.0) * bld * rSp * eG * fM * (dk > 0.5 ? 0.92 : 0.68);
  col *= 1.0 - hr * (1.0 - rSp) * eG * (dk > 0.5 ? 0.20 : 0.12);

  // ── 5. 近场追光 + 柯西色散 ──
  if (u_proximity > 0.004) {
    vec2 dp = px - u_pointer;
    float sp0 = 1.0 - smoothstep(0.0, max(cr.y * 3.0, 84.0), length(dp * vec2(0.85, 1.2)));
    float sp = sp0 * sqrt(sp0);
    float rc = u_proximity * (0.22 + 0.78 * sp);
    vec3 Lp = normalize(vec3(-dp, capR * 2.6));
    vec3 Hp = normalize(Lp + V);
    float hp1 = max(dot(N, Hp), 0.0), hp2 = hp1 * hp1, hp4 = hp2 * hp2, hp8 = hp4 * hp4;
    col += vec3(0.94, 0.97, 1.0) * ((hp8 * hp8 * hp8 * hp2) * 0.42 + sp * 0.10) * rc;
    float fiM = smoothstep(0.60, 0.95, dot(N, Lp)) * (0.30 + 0.70 * h2);
    vec3 fi = cSp(fract(h1 * 1.7 + dot(N.xy, Lp.xy) * 1.4 + 0.2));
    col = mix(col, col * mix(vec3(1.0), fi * 1.55, 0.40), fiM * rc * (u_accent > 4.5 ? 0.18 : 0.38));
    float el1 = max(dot(Nb, Hp), 0.0), el2 = el1 * el1, el4 = el2 * el2;
    float eL = el4 * el4 * el1 * eG;
    float fT = (pxD - 0.55) / 2.2;
    float fMk = smoothstep(0.0, 0.12, fT) * (1.0 - smoothstep(0.82, 1.0, fT));
    col += cSp(fT) * fMk * eL * rc * (u_accent > 4.5 ? 0.25 : 1.0) * (0.6 + 0.8 * sp) * (dk > 0.5 ? 1.70 : 1.25);
    col += vec3(1.0) * bld * eL * rc * 0.55;
  }

  // ── 6. 4 路异步冷白十字星芒 ──
  for (int i = 0; i < 4; i++) {
    float gi = u_glints[i] * u_ambient;
    if (gi > 0.01) {
      vec2 g = px - vec2((u_glintU[i] - 0.5) * cr.x, (0.5 - u_glintV[i]) * cr.y);
      vec2 rg = vec2(g.x * 0.956 - g.y * 0.292, g.x * 0.292 + g.y * 0.956);
      float sx = abs(rg.x);
      float sy = abs(rg.y);
      float spX = exp(-rg.y * rg.y * 2.4) * exp(-sx * 0.24);
      float spY = exp(-rg.x * rg.x * 2.4) * exp(-sy * 0.40);
      float co = exp(-dot(g, g) * 0.42) + exp(-length(g) * 0.55) * 0.30;
      float tM = u_accent > 4.5 ? 0.0 : 0.70;
      vec3 tX = mix(vec3(1.0), cSp(fract(sx * 0.085 + float(i) * 0.23)) * 1.25, smoothstep(2.5, 7.0, sx) * tM);
      vec3 tY = mix(vec3(1.0), cSp(fract(sy * 0.120 + float(i) * 0.31)) * 1.25, smoothstep(2.0, 5.0, sy) * tM);
      col += (vec3(0.96, 0.98, 1.0) * co * 1.20 + tX * spX * 0.78 + tY * spY * 0.62) * gi * (dk > 0.5 ? 1.15 : 0.80);
    }
  }

  // ── 7. 光学唤醒 ──
  if (u_wake.y > 0.001) {
    float d = px.x - (u_wake.x - 0.5) * cr.x - px.y * 0.55;
    col += vec3(0.90, 0.95, 1.0) * (exp(-d * d / 60.0) * 0.55 + exp(-d * d / 1.6) * 0.80) * u_wake.y;
  }

  // ── 8. 胶囊外缘：厚玻璃侧壁暗化 + 内移菲涅尔亮缘（避开 rimD<1px 半透明抗锯齿带防白毛边） ──
  vec2 rN = normalize(vec2(sign(px.x) * max(0.0, abs(px.x) - (hs.x - capR)), px.y) + vec2(0.0001));
  float rL = 0.20 + 0.80 * smoothstep(-0.3, 0.85, dot(rN, LkXY));
  float wS = 1.0 - smoothstep(0.0, 3.2, rimD);
  float rimLine = smoothstep(1.0, 1.8, rimD) * (1.0 - smoothstep(1.8, 3.0, rimD));
  if (dk > 0.5) {
    col *= 1.0 - wS * 0.42;
    col += vec3(0.88, 0.93, 1.0) * rimLine * rL * 0.34;
  } else {
    col *= 1.0 - wS * 0.20;
    col += vec3(1.0) * rimLine * rL * 0.28;
    float tL = smoothstep(0.3, 0.9, rimD) * (1.0 - smoothstep(1.1, 1.1 + aaPx, rimD));
    col = mix(col, vec3(0.47, 0.52, 0.59), tL * 0.72);
  }

  // ── 9. 可调滑块模式 ──
  if (u_reduce > 1.5) {
    float fU = clamp(u_reduce > 3.5 ? (u_reduce - 4.0) : (u_reduce - 2.0), 0.0, 1.0);
    float aM = 1.0 - smoothstep(fU - 0.012, fU + 0.012, vUv.x);
    vec3 sT = u_accent > 4.5 ? vec3(0.90, 0.95, 1.0) : cSp(clamp(vUv.x * 0.82 + 0.08, 0.0, 1.0));

    float tSh = smoothstep(0.14, 0.96, yN);
    float wSh = 1.0 - smoothstep(0.0, 5.2, rimD);
    float dBv = (yN + 0.86) / 0.14;
    float bBv = exp(-dBv * dBv);
    float dCs = max(0.0, vUv.x - fU) / 0.065;
    float kCs = exp(-dCs * dCs);
    float bW = (1.0 - smoothstep(0.0, 1.15 + aaPx, pxD)) * (0.30 + 0.50 * eG);
    float tLq = u_reduce > 3.5 ? 0.0 : u_time * 0.65;
    float w1 = sin(px.x * 0.056 - tLq * 1.15 + sin(px.y * 0.16 + tLq * 0.72) * 1.35);
    float w2 = sin(px.x * 0.094 + px.y * 0.13 + tLq * 0.84 + h1 * 1.5);
    float lFl = 0.5 + 0.5 * (w1 * 0.58 + w2 * 0.42);
    float lCs = pow(clamp(lFl, 0.0, 1.0), 2.8);
    float dBd = (yN + 0.10 - 0.16 * sin(px.x * 0.044 - tLq)) / 0.48;
    float lBd = exp(-dBd * dBd);
    float lAm = 0.32 + 0.68 * u_ambient;
    vec3 lTn = mix(vec3(0.36, 0.52, 0.82), sT, u_accent > 4.5 ? 0.15 : 0.42);
    vec3 gC;
    if (dk > 0.5) {
      gC = mix(vec3(0.092, 0.108, 0.152), vec3(0.040, 0.048, 0.072), tSh * 0.86);
      gC += vec3(0.030, 0.036, 0.054) * (h1 - 0.5);
      gC += vec3(0.28, 0.36, 0.52) * bW * (0.20 + 0.24 * lFl) * (1.0 - tSh * 0.45);
      gC += lTn * (lCs * 0.22 + lFl * 0.07) * lBd * lAm;
      gC *= 1.0 - wSh * 0.48;
      gC *= 1.0 - kCs * 0.52;
      gC += vec3(0.28, 0.35, 0.48) * bBv * 0.24 * (1.0 - kCs * 0.68);
    } else {
      gC = mix(vec3(0.75, 0.79, 0.87), vec3(0.58, 0.64, 0.74), tSh * 0.78);
      gC += vec3(0.035) * (h1 - 0.5);
      gC -= vec3(0.10, 0.12, 0.16) * bW * 0.24;
      gC += mix(vec3(0.88, 0.94, 1.0), lTn, 0.35) * lCs * lBd * 0.18 * lAm;
      gC *= 1.0 - wSh * 0.20;
      gC *= 1.0 - kCs * 0.24;
      gC += vec3(1.0) * bBv * 0.28;
    }

    float eB = 0.25 + 0.75 * fU;
    float gM = dk > 0.5 ? 1.0 : 0.72;
    vec3 aC = pow(max(col, vec3(0.0)), vec3(1.06)) * (dk > 0.5 ? 1.08 : 1.02);
    float dTr = (yN - 0.52 - N.x * 0.14) / 0.16, tBr = exp(-dTr * dTr);
    float dKn = (yN - 0.62 - N.x * 0.07) / 0.085, tKn = exp(-dKn * dKn);
    float dBn = (yN + 0.72 - N.x * 0.06) / 0.10, bBn = exp(-dBn * dBn);
    aC += vec3(0.95, 0.98, 1.0) * (tBr * 0.12 + tKn * 0.22) * gM;
    aC += mix(vec3(0.72, 0.86, 1.0), sT, 0.50) * bBn * 0.22 * eB * gM;
    aC += vec3(0.96, 0.98, 1.0) * bld * rSp * eG * (dk > 0.5 ? 0.36 : 0.24);
    aC += sT * (0.10 + 0.16 * eB) * (0.40 + 0.60 * crn) * (0.35 + 0.65 * u_ambient) * gM;
    float dEg = max(0.0, fU - vUv.x) / 0.07;
    aC += mix(vec3(0.90, 0.96, 1.0), sT, 0.42) * exp(-dEg * dEg) * aM * (dk > 0.5 ? 0.26 : 0.16);
    col = mix(gC, aC, aM);
  }

  col = max(col, vec3(0.0));
  col = col / (1.0 + col * 0.12);

  vec2 lC = vec2(hs.x - 15.5, 0.0);
  if (u_reduce < 1.5 && abs(px.x - lC.x) < 6.5 && abs(px.y) < 7.2) {
    float lAa = max(0.35, 0.68 / dpr);
    float sM = etchedLockMask(px - (lC + vec2(0.6, -0.8)), 0.625, lAa);
    col = mix(col, dk > 0.5 ? vec3(0.024, 0.031, 0.063) : vec3(0.094, 0.133, 0.227), sM * (dk > 0.5 ? 0.56 : 0.20));
    float eM = etchedLockMask(px - lC, 0.525, lAa);
    col = mix(col, dk > 0.5 ? vec3(0.933, 0.961, 1.0) : vec3(0.149, 0.188, 0.282), clamp(eM * (dk > 0.5 ? (0.54 + u_proximity * 0.28) : (0.50 + u_proximity * 0.224)), 0.0, 1.0));
  }

  col += (hash21(gl_FragCoord.xy + vec2(17.0, 59.0)) - 0.5) * (2.0 / 255.0);
  fragColor = vec4(clamp(col, 0.0, 1.0) * alphaMask, alphaMask);
}`;

  /**
   * 胶囊内壁激光微蚀刻锁印记（磨砂半透明，无任何背景圆球，直接镂刻于右侧晶体内）
   */
  function drawLaserEtchedLock(ctx, cssW, cssH, isDark, proximityFactor) {
    const cx = cssW - 15.5;
    const cy = cssH * 0.5;
    const boost = proximityFactor * 0.28;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const drawLockPath = (ox, oy) => {
      ctx.beginPath();
      // 锁环拱门
      ctx.arc(cx + ox, cy - 1.5 + oy, 2.25, M.PI, 0, false);
      ctx.lineTo(cx + 2.25 + ox, cy + 0.2 + oy);
      ctx.moveTo(cx - 2.25 + ox, cy - 1.5 + oy);
      ctx.lineTo(cx - 2.25 + ox, cy + 0.2 + oy);
      // 锁体细框
      ctx.roundRect(cx - 3.6 + ox, cy + 0.2 + oy, 7.2, 4.9, 1.2);
      ctx.stroke();
      // 微缩锁芯刻痕
      ctx.beginPath();
      ctx.arc(cx + ox, cy + 2.55 + oy, 0.75, 0, M.PI * 2);
      ctx.fill();
    };

    // 内壁微暗折射投影层
    ctx.strokeStyle = isDark ? 'rgba(6, 8, 16, 0.56)' : 'rgba(24, 34, 58, 0.20)';
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = 1.25;
    drawLockPath(0.6, 0.8);

    // 激光磨砂银白刻蚀主线
    ctx.strokeStyle = isDark
      ? `rgba(238, 245, 255, ${(0.54 + boost).toFixed(3)})`
      : `rgba(38, 48, 72, ${(0.50 + boost * 0.8).toFixed(3)})`;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = 1.05;
    drawLockPath(0, 0);

    ctx.restore();
  }

  const GC = new WeakMap();
  const addSt = (g, s) => { for (let i = 0; i < s.length; i += 2) g.addColorStop(s[i], s[i + 1]); return g; };
  const cGrad = (ctx, slot, k, fn) => {
    let c = GC.get(ctx);
    if (!c) GC.set(ctx, (c = Object.create(null)));
    const h = c[slot];
    return h && h.k === k ? h.g : (c[slot] = { k, g: fn() }).g;
  };

  function drawFallback2D(ctx, cssW, cssH, isDark, pointerLocal, proximityFactor, glintIntensities, wakeU, wakeAmp, accentCode = 0, ambientScale = 1, sliderFillRatio = -1) {
    const r = cssH * 0.5, dKey = `${cssH}|${isDark ? 1 : 0}`;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(0, 0, cssW, cssH, r);
    ctx.clip();

    // 全局明暗梯度（按高度与主题缓存）
    ctx.fillStyle = cGrad(ctx, 'b', dKey, () => addSt(ctx.createLinearGradient(0, 0, 0, cssH), isDark ? [0, '#c4ccd8', 0.22, '#dfe5ee', 0.55, '#8d97a8', 0.85, '#2a2e37', 1, '#0b0b0e'] : [0, '#e9eef5', 0.22, '#f7f9fc', 0.55, '#c9d1dd', 1, '#5d6778']));
    ctx.fillRect(0, 0, cssW, cssH);

    // 确定性斜切长切面：每列一条斜分割线，约 10~12 块
    const cols = M.max(4, M.round(cssW / 52));
    const xs = [];
    for (let i = 0; i <= cols; i++) {
      const jitter = i === 0 || i === cols ? 0 : M.sin(i * 4.7) * 0.18;
      xs.push(((i + jitter) / cols) * cssW);
    }
    const spectrum = FALLBACK_SPECTRA[accentCode] || FALLBACK_SPECTRA[0];
    const lightDirX = -0.53;
    const lightDirY = -0.85;
    const edges = [];

    const facetPoly = (pts, idx, lowerHalf) => {
      const shade = 0.5 + 0.5 * M.sin(idx * 2.37 + 0.8);
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
      ctx.closePath();
      if (shade > 0.55) {
        ctx.fillStyle = `rgba(255, 255, 255, ${((shade - 0.55) * (isDark ? 0.42 : 0.5)).toFixed(3)})`;
      } else {
        const a = (0.55 - shade) * (lowerHalf ? (isDark ? 0.9 : 0.42) : isDark ? 0.32 : 0.16);
        ctx.fillStyle = isDark ? `rgba(9, 9, 11, ${a.toFixed(3)})` : `rgba(40, 50, 70, ${a.toFixed(3)})`;
      }
      ctx.fill();

      if (pointerLocal.x > -2000 && proximityFactor > 0.02) {
        let cx = 0;
        let cy = 0;
        for (const p of pts) {
          cx += p[0];
          cy += p[1];
        }
        cx /= pts.length;
        cy /= pts.length;
        const spot = proximityFactor * M.max(0, 1 - M.hypot(cx - pointerLocal.x, cy - pointerLocal.y) / 95);
        if (spot > 0.05) {
          ctx.save();
          ctx.globalAlpha = spot * 0.22;
          ctx.fillStyle = spectrum[idx % spectrum.length];
          ctx.fill();
          ctx.restore();
        }
      }
    };

    let fIdx = 0;
    for (let i = 0; i < cols; i++) {
      const x0 = xs[i];
      const x1 = xs[i + 1];
      const midA = cssH * (0.38 + 0.24 * (0.5 + 0.5 * M.sin(i * 3.1 + 1.2)));
      const midB = cssH * (0.38 + 0.24 * (0.5 + 0.5 * M.sin((i + 1) * 3.1 + 1.2)));
      const slant = cssH * 0.35;
      facetPoly([[x0 + slant, 0], [x1 + slant, 0], [x1, midB], [x0, midA]], fIdx++, false);
      facetPoly([[x0, midA], [x1, midB], [x1 - slant, cssH], [x0 - slant, cssH]], fIdx++, true);
      edges.push([x0, midA, x1, midB]);
      edges.push([x0 + slant, 0, x0, midA]);
      edges.push([x0, midA, x0 - slant, cssH]);
    }

    // 棱线：仅朝向主光的棱亮出 ~0.9px 刀锋，其余为几乎不可见的暗细缝
    for (let e = 0; e < edges.length; e++) {
      const [ax, ay, bx, by] = edges[e];
      const len = M.hypot(bx - ax, by - ay) || 1;
      const nx = -(by - ay) / len;
      const ny = (bx - ax) / len;
      const facingLight = M.abs(nx * lightDirX + ny * lightDirY);
      const sel = 0.5 + 0.5 * M.sin(e * 5.13 + 0.7);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      if (facingLight * sel > 0.42) {
        ctx.lineWidth = 1.0;
        ctx.strokeStyle = `rgba(250, 252, 255, ${(0.22 + 0.34 * facingLight * sel).toFixed(3)})`;
      } else {
        ctx.lineWidth = 0.6;
        ctx.strokeStyle = isDark ? 'rgba(9, 9, 11, 0.16)' : 'rgba(60, 70, 90, 0.10)';
      }
      ctx.stroke();
    }

    // 2 条内部斜棱带（随 accentCode 与 ambientScale 联动）
    if (ambientScale > 0.01) {
      ctx.lineWidth = 1.6;
      const prevAlpha = ctx.globalAlpha;
      ctx.globalAlpha = 0.14 * ambientScale;
      [0.27, 0.555].forEach((u, k) => {
        const x = u * cssW;
        ctx.strokeStyle = accentCode === 5 ? '#e2e8f0' : spectrum[k === 0 ? 0 : 1];
        ctx.beginPath();
        ctx.moveTo(x + cssH * 0.4, 2);
        ctx.lineTo(x - cssH * 0.4, cssH - 2);
        ctx.stroke();
      });
      ctx.globalAlpha = prevAlpha;
    }

    // 近场追光与唤醒扫光（支持 translate 时复用原点缓存渐变）
    const hasTr = typeof ctx.translate === 'function';
    if (pointerLocal.x > -2000 && proximityFactor > 0.02) {
      const a = 0.28 * proximityFactor;
      if (hasTr) { ctx.save(); ctx.globalAlpha = a; ctx.translate(pointerLocal.x, pointerLocal.y); }
      ctx.fillStyle = hasTr
        ? cGrad(ctx, 'p', '70', () => addSt(ctx.createRadialGradient(0, 0, 0, 0, 0, 70), [0, 'rgba(240,246,255,1)', 1, 'rgba(240,246,255,0)']))
        : addSt(ctx.createRadialGradient(pointerLocal.x, pointerLocal.y, 0, pointerLocal.x, pointerLocal.y, 70), [0, `rgba(240,246,255,${a.toFixed(3)})`, 1, 'rgba(240,246,255,0)']);
      ctx.fillRect(hasTr ? -pointerLocal.x : 0, hasTr ? -pointerLocal.y : 0, cssW, cssH);
      if (hasTr) ctx.restore();
    }
    if (wakeAmp > 0.001) {
      const sx = wakeU * cssW, a = 0.55 * wakeAmp;
      if (hasTr) { ctx.save(); ctx.globalAlpha = a; ctx.translate(sx, 0); }
      ctx.fillStyle = hasTr
        ? cGrad(ctx, 'w', '32', () => addSt(ctx.createLinearGradient(-16, 0, 16, 0), [0, 'rgba(235,244,255,0)', 0.5, 'rgba(235,244,255,1)', 1, 'rgba(235,244,255,0)']))
        : addSt(ctx.createLinearGradient(sx - 16, 0, sx + 16, 0), [0, 'rgba(235,244,255,0)', 0.5, `rgba(235,244,255,${a.toFixed(3)})`, 1, 'rgba(235,244,255,0)']);
      ctx.fillRect(hasTr ? -sx : 0, 0, cssW, cssH);
      if (hasTr) ctx.restore();
    }

    // 异步星芒（尖端微分光，受 ambientScale 调制）
    for (let i = 0; i < 4; i++) {
      const inten = glintIntensities[i] * ambientScale;
      if (inten <= 0.05) continue;
      const a = GLINT_ANCHORS[i];
      const gx = a.u * cssW;
      const gy = a.v * cssH;
      ctx.save();
      ctx.globalAlpha = inten * (isDark ? 0.9 : 0.75);
      ctx.lineWidth = 1.0;
      ctx.strokeStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(gx - 4.5, gy - 1.2);
      ctx.lineTo(gx + 4.5, gy + 1.2);
      ctx.moveTo(gx - 1.2, gy + 4.5);
      ctx.lineTo(gx + 1.2, gy - 4.5);
      ctx.stroke();
      if (accentCode !== 5) {
        ctx.globalAlpha = inten * 0.5;
        ctx.fillStyle = spectrum[0];
        ctx.fillRect(gx - 7, gy - 2.1, 1, 1);
        ctx.fillStyle = spectrum[3];
        ctx.fillRect(gx + 6, gy + 1.1, 1, 1);
      }
      ctx.restore();
    }

    // 2D 降级滑块分区（按高度与主题缓存空槽与高光渐变）
    if (sliderFillRatio >= 0) {
      const splitX = clamp(sliderFillRatio, 0, 1) * cssW;
      if (splitX < cssW) {
        ctx.fillStyle = cGrad(ctx, 's', dKey, () => addSt(ctx.createLinearGradient(0, 0, 0, cssH), isDark ? [0, '#07090f', 0.45, '#10141f', 0.92, '#141a28', 1, '#263046'] : [0, '#96a2b6', 0.55, '#bcc6d6', 1, '#e4eaf4']));
        ctx.fillRect(splitX, 0, cssW - splitX, cssH);
      }
      if (splitX > 1) {
        ctx.fillStyle = cGrad(ctx, 'g', dKey, () => addSt(ctx.createLinearGradient(0, 0, 0, cssH), [0, 'rgba(255,255,255,.08)', 0.22, isDark ? 'rgba(255,255,255,.28)' : 'rgba(255,255,255,.24)', 0.42, 'rgba(255,255,255,.02)', 1, 'rgba(255,255,255,0)']));
        ctx.fillRect(0, 0, splitX, cssH);
      }
    }

    // 外缘内缩避开 clip 抗锯齿毛边带
    ctx.beginPath();
    ctx.roundRect(1.25, 1.25, cssW - 2.5, cssH - 2.5, M.max(1, r - 1.25));
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = isDark ? 'rgba(225, 235, 250, 0.20)' : 'rgba(112, 122, 138, 0.65)';
    ctx.stroke();

    ctx.restore();
  }

  /**
   * 挂载 Orchestrator 写实切割白水晶棱镜条。
   * 支持 WebGL2 实时光学着色与 2D 降级；尺寸由 ResizeObserver 缓存，支持 display:none -> visible 的懒尺寸自愈。
   */
  function mountCrystalPrismBar(canvas, options = {}) {
    if (!canvas || !canvas.getContext) return null;

    const getState = typeof options.getState === 'function' ? options.getState : () => ({ isDark: true, prismStrength: 1 });
    let reduceMotion = Boolean(options.reduceMotion);
    const force2D = Boolean(options.force2D);

    let pointerClientX = -9999, pointerClientY = -9999, pointerLocalX = -9999, pointerLocalY = -9999;
    let rectAge = 0, currentProximity = 0, targetProximity = 0, elapsedTime = 0.25, lastCssW = 0, lastCssH = 0, wakeT = -1;
    let hasDrawnFrame = false, lastDrawW = -1, lastDrawH = -1, lastDrawDpr = -1, lastDrawDark = null;
    let lastDrawStrength = -1, lastDrawAccent = -1, lastDrawAmbient = -1, lastDrawReduce = null, lastDrawHideLock = null;
    let lastDrawFillRatio = -1, fillSettleSec = 0, liquidAccumSec = 0, wasLiquidFlow = false, wasProximityActive = false;
    let wasGlintActive = false, wasWaking = false, glintAccumSec = 0, drawCount = 0, skippedCount = 0;
    const glintBuf = new Float32Array(4), lastDrawnGlint = new Float32Array(4);

    let cachedW = 0, cachedH = 0, cachedL = 0, cachedT = 0, hasRect = false, resizeObserver = null;
    const seedSizeFromRect = () => {
      const rect = typeof canvas.getBoundingClientRect === 'function' ? canvas.getBoundingClientRect() : null;
      cachedW = rect ? rect.width : canvas.width || 0;
      cachedH = rect ? rect.height : canvas.height || 0;
      if (rect && rect.width >= 10) { cachedL = rect.left; cachedT = rect.top; hasRect = true; rectAge = 0; }
      return rect;
    };
    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const box = entry.contentRect;
          cachedW = box.width;
          cachedH = box.height;
        }
        hasRect = false;
        rectAge = 999; // 布局变化后下一帧校准指针局部坐标
      });
      try {
        resizeObserver.observe(canvas);
      } catch {}
    }
    seedSizeFromRect();

    let rendererMode = '2d';
    let glState = null;
    let ctx2d = null;

    const initWebGL2 = (gl) => {
      const vs = createShader(gl, gl.VERTEX_SHADER, VS_SRC);
      const fs = createShader(gl, gl.FRAGMENT_SHADER, FS_SRC);
      const prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        const info = gl.getProgramInfoLog(prog) || 'program link error';
        gl.deleteProgram(prog);
        throw new Error(info);
      }
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

      const ul = (name) => gl.getUniformLocation(prog, name);
      return {
        gl, prog, buf,
        u: {
          res: ul('u_res'), dpr: ul('u_dpr'), time: ul('u_time'), dark: ul('u_dark'),
          pointer: ul('u_pointer'), proximity: ul('u_proximity'), reduce: ul('u_reduce'),
          glints: ul('u_glints'), glintU: ul('u_glintU'), glintV: ul('u_glintV'),
          wake: ul('u_wake'), accent: ul('u_accent'), ambient: ul('u_ambient'),
          sp0: ul('u_sp0'), sp1: ul('u_sp1'), sp2: ul('u_sp2'), sp3: ul('u_sp3'),
        },
      };
    };

    const readPerfMode = () => {
      const rw = typeof globalThis !== 'undefined' && globalThis.__agPrismRippleWorker;
      if (rw && typeof rw.getPerfMode === 'function') return rw.getPerfMode();
      const h = typeof document !== 'undefined' && document.documentElement;
      const raw = (h && ((h.dataset && h.dataset.agCsPerfMode) || (h.getAttribute && h.getAttribute('data-ag-cs-perf-mode')))) || '';
      const v = String(raw).trim().toLowerCase();
      return v === 'performance' || v === 'quality' || v === 'balanced' ? v : 'balanced';
    };
    if (!force2D) {
      try {
        const pm = readPerfMode();
        const gl = canvas.getContext('webgl2', {
          alpha: true, antialias: pm === 'quality', premultipliedAlpha: true, preserveDrawingBuffer: false,
          powerPreference: pm === 'performance' ? 'low-power' : 'default',
        });
        if (gl) { glState = initWebGL2(gl); rendererMode = 'webgl2'; }
      } catch { glState = null; }
    }

    if (!glState) {
      ctx2d = canvas.getContext('2d');
      if (!ctx2d) return null;
      rendererMode = '2d';
    }

    const onContextLost = (e) => {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
    };
    const onContextRestored = () => {
      if (glState && glState.gl) {
        try {
          glState = initWebGL2(glState.gl);
          hasDrawnFrame = false;
        } catch {}
      }
    };
    if (rendererMode === 'webgl2' && typeof canvas.addEventListener === 'function') {
      canvas.addEventListener('webglcontextlost', onContextLost);
      canvas.addEventListener('webglcontextrestored', onContextRestored);
    }

    const readPrismStrength = (st) => clamp(Number(st.prismStrength ?? 1), 0, 1);

    // 指针事件时优先复用缓存 rect，避免高频 pointermove 反复触发同步回流
    const syncPointerFromRect = (force = false) => {
      if (pointerClientX < -2000 || pointerClientY < -2000) { pointerLocalX = pointerLocalY = -9999; return; }
      if (!force && hasRect && rectAge < 0.8) { pointerLocalX = pointerClientX - cachedL; pointerLocalY = pointerClientY - cachedT; return; }
      rectAge = 0;
      const rect = typeof canvas.getBoundingClientRect === 'function' ? canvas.getBoundingClientRect() : null;
      if (!rect || rect.width < 10) { hasRect = false; pointerLocalX = pointerLocalY = -9999; return; }
      if (!resizeObserver) { cachedW = rect.width; cachedH = rect.height; }
      cachedL = rect.left; cachedT = rect.top; hasRect = true;
      pointerLocalX = pointerClientX - cachedL; pointerLocalY = pointerClientY - cachedT;
    };

    const step = (dtSec = 0.016) => {
      const dt = clamp(Number(dtSec) || 0.016, 0.001, 0.08);
      if (!reduceMotion) {
        elapsedTime += dt;
      }

      // 无 ResizeObserver 环境才逐帧读取 rect
      if (!resizeObserver) seedSizeFromRect();
      if (cachedW < 12 || cachedH < 10) {
        return false;
      }

      // 指针静止但页面滚动 / 重排时，低频校准局部坐标
      if (pointerClientX > -2000) {
        rectAge += dt;
        if (rectAge > 1.5) syncPointerFromRect(true);
      }

      const st = getState() || {};
      if (st.reduceMotion !== undefined) {
        reduceMotion = Boolean(st.reduceMotion);
      }
      const isDark = st.isDark !== false;
      const hideLock = Boolean(st.hideLock);
      const fillRatio = hideLock ? clamp(Number(st.fillRatio ?? 1), 0, 1) : -1;
      const fillChanged = M.abs(fillRatio - lastDrawFillRatio) > 0.0008;
      if (fillChanged && hasDrawnFrame) {
        fillSettleSec = 0.24;
      } else if (fillSettleSec > 0) {
        fillSettleSec = M.max(0, fillSettleSec - dt);
      }
      const ambientVal = clamp(Number(st.ambientIntensity ?? 1), 0, 1);
      const prismStrengthVal = clamp(readPrismStrength(st) * ambientVal, 0, 1);
      const accentCode = resolveCrystalAccentCode(st.accentTone ?? st.spectrum ?? 'default');
      const cssW = M.round(cachedW * 10) / 10;
      const cssH = M.round(cachedH * 10) / 10;
      lastCssW = cssW;
      lastCssH = cssH;

      targetProximity =
        !reduceMotion && ambientVal > 0.001 && pointerLocalX > -2000
          ? computeProximityFactor(pointerLocalX, pointerLocalY, cssW, cssH, PROXIMITY_RADIUS_PX) * prismStrengthVal
          : 0;
      // 非对称指数平滑：attack ≈45ms / release ≈280ms（按真实 dt；禁动效或关闭氛围光时立即收敛）
      if (reduceMotion || ambientVal <= 0.001) {
        currentProximity = 0;
      } else {
        const tau = targetProximity > currentProximity ? PROXIMITY_ATTACK_SEC : PROXIMITY_RELEASE_SEC;
        currentProximity += (targetProximity - currentProximity) * (1 - M.exp(-dt / tau));
        if (M.abs(targetProximity - currentProximity) < 0.001) {
          currentProximity = targetProximity;
        }
      }

      const maxDpr = readPerfMode() === 'performance' ? 1.0 : 1.5;
      const dpr = M.min(maxDpr, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
      const targetW = M.max(4, M.round(cssW * dpr));
      const targetH = M.max(4, M.round(cssH * dpr));

      const glintMotionOff = reduceMotion || ambientVal <= 0.001;
      fillGlintIntensities(elapsedTime, glintMotionOff, glintBuf);
      if (ambientVal <= 0.001) {
        glintBuf[0] = 0;
        glintBuf[1] = 0;
        glintBuf[2] = 0;
        glintBuf[3] = 0;
      }

      // 光学唤醒：扫光位置（u 空间）与包络，星芒随扫光依次点亮
      let wakeU = 0;
      let wakeAmp = 0;
      if (wakeT >= 0) {
        if (glintMotionOff) {
          wakeT = -1;
        } else {
          wakeT += dt;
          const p = wakeT / WAKE_DURATION_SEC;
          if (p >= 1) {
            wakeT = -1;
          } else {
            const eased = p < 0.5 ? 2 * p * p : 1 - M.pow(-2 * p + 2, 2) / 2;
            wakeU = -0.1 + 1.2 * eased;
            wakeAmp = M.pow(M.sin(M.PI * p), 0.6) * ambientVal;
            for (let i = 0; i < 4; i++) {
              const d = wakeU - GLINT_ANCHORS[i].u;
              const boost = M.exp(-(d * d) / 0.006) * 0.95;
              if (boost > glintBuf[i]) glintBuf[i] = boost;
            }
          }
        }
      }

      const maxGlint = M.max(glintBuf[0], glintBuf[1], glintBuf[2], glintBuf[3]);
      let maxGlintDelta = 0;
      for (let i = 0; i < 4; i++) {
        const gd = M.abs(glintBuf[i] - lastDrawnGlint[i]);
        if (gd > maxGlintDelta) maxGlintDelta = gd;
      }
      glintAccumSec += dt;
      liquidAccumSec += dt;
      const proximityActive = currentProximity > 0.001;
      const liquidFlowActive = hideLock && !reduceMotion && ambientVal > 0.001 && fillRatio >= 0 && fillRatio < 0.985;
      const liquidDirty = liquidFlowActive && liquidAccumSec >= 0.036;
      const glintVisible = !glintMotionOff && maxGlint > 0.015;
      const glintDirty =
        !glintMotionOff &&
        ((glintVisible && maxGlintDelta > 0.012 && glintAccumSec >= 0.030) || (!glintVisible && wasGlintActive));
      const wakingNow = wakeT >= 0 && wakeAmp > 0.001;
      const paramsChanged =
        !hasDrawnFrame ||
        canvas.width !== targetW ||
        canvas.height !== targetH ||
        cssW !== lastDrawW ||
        cssH !== lastDrawH ||
        dpr !== lastDrawDpr ||
        isDark !== lastDrawDark ||
        accentCode !== lastDrawAccent ||
        reduceMotion !== lastDrawReduce ||
        hideLock !== lastDrawHideLock ||
        fillChanged ||
        M.abs(ambientVal - lastDrawAmbient) > 0.002 ||
        M.abs(prismStrengthVal - lastDrawStrength) > 0.002;

      const needsRender =
        paramsChanged ||
        proximityActive ||
        wasProximityActive ||
        glintDirty ||
        liquidDirty ||
        wakingNow ||
        wasWaking;

      if (!needsRender) {
        skippedCount += 1;
        return false;
      }

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      if (glState) {
        const { gl, prog, u } = glState;
        gl.viewport(0, 0, targetW, targetH);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(prog);

        gl.uniform2f(u.res, cssW, cssH);
        gl.uniform1f(u.dpr, dpr);
        gl.uniform1f(u.time, elapsedTime);
        gl.uniform1f(u.dark, isDark ? 1.0 : 0.0);
        // 着色器坐标系 y 轴朝上，这里翻转指针 y
        if (pointerLocalX > -2000) {
          gl.uniform2f(u.pointer, pointerLocalX - cssW * 0.5, cssH * 0.5 - pointerLocalY);
        } else {
          gl.uniform2f(u.pointer, -9999, -9999);
        }
        gl.uniform1f(u.proximity, currentProximity);
        gl.uniform1f(u.reduce, hideLock ? (reduceMotion ? 4.0 : 2.0) + fillRatio : (reduceMotion ? 1.0 : 0.0));
        gl.uniform4f(u.glints, glintBuf[0], glintBuf[1], glintBuf[2], glintBuf[3]);
        gl.uniform4f(u.glintU, GLINT_ANCHORS[0].u, GLINT_ANCHORS[1].u, GLINT_ANCHORS[2].u, GLINT_ANCHORS[3].u);
        gl.uniform4f(u.glintV, GLINT_ANCHORS[0].v, GLINT_ANCHORS[1].v, GLINT_ANCHORS[2].v, GLINT_ANCHORS[3].v);
        gl.uniform2f(u.wake, wakeU, wakeAmp);
        gl.uniform1f(u.accent, accentCode);
        gl.uniform1f(u.ambient, ambientVal);
        const spBank = GL_SPECTRA[accentCode] || GL_SPECTRA[0];
        if (typeof gl.uniform3f === 'function') {
          gl.uniform3f(u.sp0, spBank[0][0], spBank[0][1], spBank[0][2]);
          gl.uniform3f(u.sp1, spBank[1][0], spBank[1][1], spBank[1][2]);
          gl.uniform3f(u.sp2, spBank[2][0], spBank[2][1], spBank[2][2]);
          gl.uniform3f(u.sp3, spBank[3][0], spBank[3][1], spBank[3][2]);
        }
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      } else if (ctx2d) {
        ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx2d.clearRect(0, 0, cssW, cssH);
        const localCorner =
          pointerLocalX > -2000 ? { x: pointerLocalX, y: pointerLocalY } : { x: -9999, y: -9999 };
        drawFallback2D(ctx2d, cssW, cssH, isDark, localCorner, currentProximity, glintBuf, wakeU, wakeAmp, accentCode, ambientVal, fillRatio);
        if (!hideLock) drawLaserEtchedLock(ctx2d, cssW, cssH, isDark, currentProximity);
      }

      hasDrawnFrame = true;
      lastDrawW = cssW;
      lastDrawH = cssH;
      lastDrawDpr = dpr;
      lastDrawDark = isDark;
      lastDrawStrength = prismStrengthVal;
      lastDrawAccent = accentCode;
      lastDrawAmbient = ambientVal;
      lastDrawReduce = reduceMotion;
      lastDrawHideLock = hideLock;
      lastDrawFillRatio = fillRatio;
      wasProximityActive = proximityActive;
      wasGlintActive = glintVisible;
      wasLiquidFlow = liquidFlowActive;
      wasWaking = wakingNow;
      glintAccumSec = 0;
      liquidAccumSec = 0;
      for (let i = 0; i < 4; i++) lastDrawnGlint[i] = glintBuf[i];
      drawCount += 1;
      return true;
    };

    const isIdle = () => {
      if (!hasDrawnFrame || wakeT >= 0 || fillSettleSec > 0 || currentProximity > 0.001 || targetProximity > 0.001) return false;
      if (reduceMotion || lastDrawAmbient === 0) return true;
      if (wasLiquidFlow) return false;
      fillGlintIntensities(elapsedTime, false, glintBuf);
      return M.max(glintBuf[0], glintBuf[1], glintBuf[2], glintBuf[3]) <= 0.015;
    };

    return {
      step,
      isIdle,
      isMotionHot: () => wakeT >= 0 || fillSettleSec > 0 || currentProximity > 0.001 || targetProximity > 0.001 || wasProximityActive || wasWaking || wasLiquidFlow,
      setReduceMotion(flag) {
        const next = Boolean(flag);
        if (reduceMotion !== next) {
          reduceMotion = next;
          if (next) {
            wakeT = -1;
            currentProximity = 0;
            targetProximity = 0;
          }
          hasDrawnFrame = false;
        }
      },
      invalidate() {
        hasDrawnFrame = false;
      },
      setPointerClient(clientX, clientY) {
        pointerClientX = Number.isFinite(clientX) ? clientX : -9999;
        pointerClientY = Number.isFinite(clientY) ? clientY : -9999;
        // 仅更新目标位置；近场光强由 step 中的非对称指数平滑逼近，不再瞬时覆盖
        syncPointerFromRect();
      },
      /** 光学唤醒：播放一次约 700ms 自左向右的冷白扫光，星芒依次点亮；reduceMotion 时为空操作 */
      wake() {
        if (reduceMotion) return;
        wakeT = 0;
      },
      getDebugState() {
        fillGlintIntensities(elapsedTime, reduceMotion, glintBuf);
        let active = 0;
        for (let i = 0; i < 4; i++) if (glintBuf[i] > 0.05) active++;
        return {
          rendererMode,
          zeroCopy: rendererMode === 'webgl2',
          width: lastCssW,
          height: lastCssH,
          proximityFactor: M.round(currentProximity * 1000) / 1000,
          dispersionActive: currentProximity > 0.05 && lastDrawAccent !== 5,
          accentCode: lastDrawAccent >= 0 ? lastDrawAccent : 0,
          ambientIntensity: lastDrawAmbient >= 0 ? lastDrawAmbient : 1,
          reduceMotion,
          activeGlints: active,
          waking: wakeT >= 0,
          idle: isIdle(),
          drawCount,
          skippedCount,
        };
      },
      dispose() {
        if (resizeObserver) {
          try {
            resizeObserver.disconnect();
          } catch {}
          resizeObserver = null;
        }
        if (typeof canvas.removeEventListener === 'function') {
          canvas.removeEventListener('webglcontextlost', onContextLost);
          canvas.removeEventListener('webglcontextrestored', onContextRestored);
        }
        if (glState) {
          const { gl, prog, buf } = glState;
          try {
            gl.deleteProgram(prog);
            gl.deleteBuffer(buf);
            const ext = gl.getExtension('WEBGL_lose_context');
            if (ext) ext.loseContext();
          } catch {}
          glState = null;
        }
        ctx2d = null;
      },
    };
  }

  return {
    PROXIMITY_RADIUS_PX,
    resolveCrystalAccentCode,
    computeProximityFactor,
    evaluateDeterministicGlints,
    mountCrystalPrismBar,
  };
});

/**
 * patches/prism/attrs.js - the attribute setter (fork-side).
 *
 * No setter exists in Prism's in-page files: desktop ui-runtime.js sets
 * the data-ag-cs-* attributes (applyRootAttrs). This is the fork-side
 * equivalent for the slice-A subset — only the attributes the trimmed
 * token CSS and the crystal core actually read. Later slices extend the
 * map (home, composer, telemetry, effort-slider, sidebar, ...) as their
 * CSS and modules land; they must not widen it speculatively.
 *
 * Interaction with theme_sync (the theme authority): we only READ the
 * fork theme (body/html classes, like theme_sync's fromClassList) and
 * never write theme classes. theme_sync flips body.theme-light/dark;
 * our MutationObserver on html/body class re-applies data-ag-cs-theme.
 * Palette obsidian/warm OVERRIDE the fork's --background/--foreground/
 * --primary/... via !important token rules (that is what choosing a
 * Prism palette means); palette "host" follows the fork instead.
 * If that fight is unwanted, setConfig({ palette: 'host' }).
 */

/* Upstream: const setAttrIfChanged = (el, name, val) => { if (el &&
 *   ga(el, name) !== val) sa(el, name, val); } (val stringified by sa). */
function setAttrIfChanged(el, name, val) {
  try {
    if (!el || typeof el.setAttribute !== 'function') return;
    val = String(val);
    if (el.getAttribute(name) !== val) el.setAttribute(name, val);
  } catch (e) { /* ignore */ }
}

/* Upstream: const tA = (e, k, on, v = '1') => { if (e) { if (on)
 *   setAttrIfChanged(e, k, v); else if (ha(e, k)) ra(e, k); } } */
function toggleAttr(el, name, on, val) {
  try {
    if (!el) return;
    if (on) {
      setAttrIfChanged(el, name, val === undefined ? '1' : val);
    } else if (typeof el.removeAttribute === 'function' && el.hasAttribute && el.hasAttribute(name)) {
      el.removeAttribute(name);
    }
  } catch (e) { /* ignore */ }
}

/* Slice-A subset of upstream applyRootAttrs (ui-runtime.js). The full
 * upstream map also sets home/composer/telemetry/effort-slider/sidebar/
 * lang/cjk/scroll-bottom/dark-aura/logo-ink/... — those belong to later
 * slices and are deliberately NOT set here. */
var PRISM_ROOT_ATTRS = [
  'style', 'theme', 'palette', 'light-preset', 'motion', 'perf-mode',
  'accent', 'corners', 'ambient', 'code-font', 'ligatures', 'ignore-rm',
  /* Slice C: the vial bridge reads data-ag-cs-telemetry for its own
   * off-check (tZ(): telemetry === 'off' idles the bridge). */
  'telemetry'
];

function applyRootAttrs() {
  var html = doc && doc.documentElement;
  if (!html) return;
  var dk = isDarkTheme();
  var amb = getAmbientIntensitySetting();
  var map = {
    'style': '1',
    'theme': dk ? 'dark' : 'light',
    'palette': getEffectivePalette(),
    'light-preset': getLightPreset(),
    'motion': getMotionLevel(),
    'perf-mode': normPerfMode(state.cfg.performanceMode),
    'accent': getAccentTone(),
    'corners': getCornerStyle(),
    /* Upstream: 'ambient': String(Number(amb) / 100) -> '0'|'0.35'|'0.7'|'1'. */
    'ambient': String(Number(amb) / 100),
    'code-font': getCodeFont(),
    'ligatures': isCodeLigaturesEnabled() ? '1' : '0',
    /* Slice C: upstream applyRootAttrs sets data-ag-cs-telemetry to
     * the telemetryModule mode; the vial bridge idles when it is
     * 'off' (tZ) and the fallback reads it for its mode. */
    'telemetry': getTelemetryModule()
  };
  for (var k in map) setAttrIfChanged(html, 'data-ag-cs-' + k, map[k]);
  setAttrIfChanged(html, 'data-ag-prism', PRISM_VERSION);
  toggleAttr(html, 'data-ag-cs-ignore-rm', !!state.cfg.ignoreReducedMotion);
  state.lastTheme = map.theme;
  state.lastPalette = map.palette;
}

function removeRootAttrs() {
  var html = doc && doc.documentElement;
  if (!html || typeof html.removeAttribute !== 'function') return;
  for (var i = 0; i < PRISM_ROOT_ATTRS.length; i++) {
    try { html.removeAttribute('data-ag-cs-' + PRISM_ROOT_ATTRS[i]); } catch (e) { /* ignore */ }
  }
  try { html.removeAttribute('data-ag-prism'); } catch (e) { /* ignore */ }
}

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

/**
 * patches/prism/public-api.js - expose probe and start immediately.
 *
 * Later slices read the live config via __agPrism.getState().cfg
 * (mascots/telemetry in upstream read exactly that) and mount their
 * modules through __agPrism.crystal (the vendored crystal core).
 * setConfig() is the only writer: validate -> merge -> persist ->
 * sync. destroy() tears down per REMOVE_EXPRESSION and leaves the
 * namespace so install() can run again.
 */
window.__agPrism = {
  __installed: true,
  version: PRISM_VERSION,
  codeHash: PRISM_CODE_HASH,
  crystal: window.__agCrystalPrismCore || null,
  getState: getPrismState,
  getConfig: function () { return state.cfg; },
  setConfig: setPrismConfig,
  sync: syncPrism,
  install: installPrism,
  destroy: destroyPrism,
  probe: function () {
    var crystal = window.__agCrystalPrismCore || null;
    return {
      installed: state.installed,
      enabled: !PRISM_KILLED,
      version: PRISM_VERSION,
      codeHash: PRISM_CODE_HASH,
      theme: state.lastTheme,
      palette: getEffectivePalette(),
      cssInjected: !!state.cssHash,
      crystal: !!crystal,
      crystalMount: !!(crystal && typeof crystal.mountCrystalPrismBar === 'function'),
      observer: state.observer ? 1 : 0
    };
  }
};

installPrism();


})();
