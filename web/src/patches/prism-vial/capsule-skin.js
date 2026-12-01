/**
 * patches/prism-vial/capsule-skin.js - Obsidian Prism capsule skin (vial palettes). Required by pulse-vial-bridge.js (its 2nd UMD argument).
 *
 * VENDORED VERBATIM, UNMODIFIED, from RMvdesi/obsidian-prism
 * vendor/pulse-dashboard/capsule-skin.js @ bf64fdc (v1.0.9-beta.2), GPL-3.0-only.
 * Vendored 2026-12-01 (slice C). Original file header + license intact
 * below; only this fork provenance header was added above the original
 * content. See NOTICE-PRISM.md for attribution and the fork-side
 * adaptations (local-estimate data source, fork adapter gating).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.__agPrismCapsuleSkin = factory();
})(globalThis, function () {
  'use strict';

  const colors = {
    mono: ['475569 94a3b8 cbd5e1', '334155 475569 64748b'],
    iris: ['5b21b6 8b5cf6 c084fc', '5b21b6 7c3aed a855f7'],
    amber: ['92400e f59e0b fcd34d', '92400e d97706 ea580c'],
    cobalt: ['1b49b2 3186ff 5cc6fc', '1d4ed8 2563eb 0284c7'],
    critical: ['c75714 f59e0b ffdb47', '7c3aed ea580c f59e0b'],
  };

  function palette(dark, theme, accent, critical) {
    const tone = critical ? 'critical' : accent === 'follow' ? (theme === 'warm' ? 'amber' : 'cobalt') : accent;
    return (colors[tone] || colors.cobalt)[dark ? 0 : 1].split(' ').map(hex => '#' + hex);
  }

  function isDark(host, doc) {
    const scheme = host?.getAttribute?.('data-pulse-theme') || doc?.documentElement?.getAttribute?.('data-ag-cs-theme') ||
      host?.style?.getPropertyValue?.('--pulse-scheme')?.trim?.();
    if (scheme === 'light' || scheme === 'dark') return scheme === 'dark';
    return !/(?:^|\s)(?:theme-light|light-theme|light)(?:\s|$)/.test([doc?.body, doc?.documentElement].map(el => el?.getAttribute?.('class')).join(' '));
  }

  // Only the inactive chip's original ring is painted. The host owns its metrics and hit target.
  const capsule = '#context-ring{display:inline-block!important;position:relative;width:18px!important;height:5px!important;flex:none;border-radius:999px!important;overflow:hidden;box-shadow:inset 0 1px 1.5px #0006;transform:none!important;transition:none!important;will-change:auto!important;background:var(--pulse-track,#94a3b840)!important}' +
    '#context-ring::after{content:"";position:absolute;inset:0 auto 0 0;height:100%;border-radius:inherit;background:linear-gradient(90deg,var(--capsule-base),var(--capsule-tint))!important;width:var(--capsule-fill)}';

  function createStaticSkins(doc, theme, accent) {
    const skins = new Map();
    function remove(host) {
      const entry = skins.get(host);
      entry?.style?.remove?.();
      skins.delete(host);
      return entry;
    }
    function paint(host, fraction, warn) {
      const root = host?.shadowRoot;
      if (!root) return;
      const pctEl = root.getElementById?.('context-percent') || root.querySelector?.('#context-percent');
      const label = pctEl?.textContent;
      let skin = skins.get(host);
      if (!skin) {
        if (!doc?.createElement) return;
        const style = doc.createElement('style');
        style.setAttribute('data-pv-static', '1');
        root.appendChild(style);
        skin = { style, fraction: 0 };
        skins.set(host, skin);
      }
      if (fraction != null) skin.fraction = fraction;
      else if (label !== skin.label) skin.fraction = (parseFloat(label) || 0) / 100;
      skin.label = label;
      skin.warn = warn ?? (skin.warn ? skin.fraction > .78 : skin.fraction >= .8);
      const [base, tint] = palette(isDark(host, doc), theme(), accent(), skin.warn);
      const pct = Math.max(0, Math.min(100, skin.fraction * 100)).toFixed(1);
      const css = capsule + '#context-ring{--capsule-base:' + base + ';--capsule-tint:' + tint + ';--capsule-fill:' + pct + '%}';
      if (skin.style.textContent !== css) skin.style.textContent = css;
    }
    function reconcile(hosts, selected, previous, visible) {
      const list = Array.isArray(hosts) ? hosts : [];
      for (const host of skins.keys()) {
        if (!list.includes(host) || !visible(host)) remove(host);
      }
      for (const host of list) {
        if (host !== selected && host !== previous && visible(host)) paint(host);
      }
    }
    function refresh() {
      for (const host of skins.keys()) {
        if (host.isConnected === false) remove(host);
        else paint(host);
      }
    }
    function clear() {
      for (const host of skins.keys()) remove(host);
    }
    return { paint, remove, clear, refresh, reconcile };
  }

  return { palette, isDark, createStaticSkins };
});
