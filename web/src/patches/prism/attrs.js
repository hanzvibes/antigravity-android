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
