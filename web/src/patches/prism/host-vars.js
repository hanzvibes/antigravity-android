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
