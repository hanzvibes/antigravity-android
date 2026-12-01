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
