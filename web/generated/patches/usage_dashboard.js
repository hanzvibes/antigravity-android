(function(){
/**
 * patches/usage-dashboard/adapter.js - fork-side local usage dashboard (PR #33).
 *
 * Idea only from WhiteBr1ck/agy-powertools ("local usage dashboard"):
 * show session stats locally in the UI. Implemented from scratch in the
 * fork — NO powertools code fetched, cloned, downloaded or read (an
 * earlier README fetch of that repo did not pass a safety check).
 *
 * DATA-SOURCE AUDIT (done first, 2026-12-03, evidence in web/main.js):
 * the fork has NO real quota/token/cost data source, and this dashboard
 * MUST NOT invent one. Evidence:
 *   - web/main.js contains zero occurrences of agPulseHost,
 *     __agPrismMetrics*, context-tokens or context-percent (the only
 *     hits for "usage"/"quota" are the core's own Settings quota screen:
 *     "quota-progress-circle", "Refresh quota and credits data",
 *     "No quota information available", USER_QUOTA_FETCH_FAILED
 *     telemetry — all server-fetched inside the core's React state,
 *     with no fork-accessible API, window global, or gateway endpoint
 *     exposing the numbers);
 *   - bridge.core.js exposes no usage/quota data (transport/config only);
 *   - the Prism context vial (PR #21) runs on a LOCAL-ESTIMATE fallback
 *     (last-4-bubbles chars/3.2 + 8,400, clamped 4,200-512,000) that is
 *     demo-only fabrication — it is NOT reused here, and none of its
 *     constants appear in this slice.
 * What IS honestly measurable locally, from the rendered DOM:
 *   - user messages: [data-testid="user-input-step"] (1 render site in
 *     main.js — the user step component, used by the turn, step-list
 *     and pending paths) + [data-testid="voice-user-message"];
 *   - agent replies: [data-testid="agent-response"] (2 render sites,
 *     sr-only h6 "Agent said" / "Agent working") +
 *     [data-testid="voice-agent-message"];
 *   - characters sent: textContent length of
 *     [data-testid="user-message-bubble"] (the bubble inside each user
 *     step; text messages only — media-only messages have no bubble);
 *   - session duration: Date.now() since this bundle loaded (page
 *     load — the bundle runs synchronously, before deferred main.js);
 *   - current model: the model trigger's own data-model-label
 *     attribute ([data-testid="model-selector-trigger"], e.g.
 *     "Default (Gemini Pro)") — the label the UI itself shows.
 * Counts are scoped to [data-testid="conversation-view"] when present
 * (else the whole document) and EXCLUDE anything inside a
 * [data-testid="subagent-group-collapsible"] (subagent trajectories
 * re-render their own steps; "pesan kamu" means the user's messages
 * to the main agent). Counts reflect what is currently RENDERED: if
 * the core unmounts old turns, they stop counting — the panel says
 * so ("dihitung lokal dari pesan yang tampil di halaman ini").
 * Token / quota / cost are NOT shown as numbers anywhere: the panel
 * says plainly "tidak tersedia di perangkat ini". probe() reports
 * tokensAvailable/quotaAvailable/costAvailable all false.
 *
 * SURFACE: a small "Pemakaian" button inserted right after the model
 * selector trigger in the header (the core's own quota affordance
 * lives next to the model picker), opening a dropdown panel. No new
 * top-level navigation, no Settings UI, no composer/model-picker
 * changes. The button mounts only in a conversation (or wherever the
 * trigger renders); on the home screen with no trigger, nothing is
 * injected. A MutationObserver (same shape as prism-vial's) re-mounts
 * when React re-renders the header and drops our anchor, plus a short
 * setTimeout retry chain (100/500/1500/4000 ms) for the mount race
 * the observer alone cannot cover: the bundle loads in <head> before
 * the body parses, so the first observer sync can run before the
 * trigger exists, and the observer's 1s throttle would then drop the
 * remaining parse mutations. No perpetual timer — the chain ends
 * once mounted or the delays run out.
 *
 * GATING (default ON — unlike the vial, this slice fabricates nothing,
 * and the user chose the feature; two off-ramps, mirroring
 * patches/prism/config.js and the PR #32 compact toggle exactly):
 *   - window.__AG_USAGE_DASHBOARD__ === false, or
 *   - localStorage 'ag_usage_dashboard' === 'false' | '0'
 * Absent key = enabled. Sets data-ag-usage-dashboard="1" on <html>
 * (the jetbox.css section is scoped under it). Re-enable by clearing
 * the off-ramp and reloading, or live via
 * __agUsageDashboard.setEnabled(true) (mounts immediately, no reload
 * needed — the panel is JS-managed, unlike the CSS-only compact flag).
 *
 * READ-ONLY, LOCAL-ONLY: no network calls, no new permissions, no
 * credentials, no account/entitlement access, no Java/gateway/native
 * code, no core binary or auth touch. Nothing leaves the device; the
 * only new localStorage key is the on/off flag itself.
 */
'use strict';

if (window.__agUsageDashboard && window.__agUsageDashboard.__installed) {
  return;
}

var USAGE_DASHBOARD_VERSION = '1.0.0+fork';
var USAGE_DASHBOARD_KEY = 'ag_usage_dashboard';

/* Page-load instant: the bundle loads synchronously, before deferred
 * main.js, so this is the session start for the duration counter. */
var USAGE_DASHBOARD_LOADED_AT_MS = Date.now();

var USAGE_DASHBOARD_KILLED = false;
try {
  if (window.__AG_USAGE_DASHBOARD__ === false) USAGE_DASHBOARD_KILLED = true;
} catch (e) { /* ignore */ }
try {
  var _usageStored = window.localStorage && window.localStorage.getItem(USAGE_DASHBOARD_KEY);
  if (_usageStored === 'false' || _usageStored === '0') USAGE_DASHBOARD_KILLED = true;
} catch (e) { /* ignore */ }

/* Set the CSS gate at load (same moment the compact fragment sets its
 * flag): jetbox.css rules live under html[data-ag-usage-dashboard="1"]. */
try {
  if (!USAGE_DASHBOARD_KILLED && window.document && window.document.documentElement) {
    window.document.documentElement.setAttribute('data-ag-usage-dashboard', '1');
  }
} catch (e) { /* ignore */ }

var USAGE_STATE = {
  installed: false,
  mounted: false,
  open: false,
  anchor: null,
  panel: null,
  toggle: null,
  observer: null,
  lastRecoverAt: 0,
  lastVerifyAt: 0,
  clockTimer: null
};

var doc = null;
try { doc = window.document || null; } catch (e) { /* ignore */ }

/* Subagent trajectories re-render their own steps inside the collapsible
 * group; those are not the user's messages to the main agent, so they
 * are excluded from every count. */
function isInsideSubagentGroup(el) {
  try {
    return !!(el && el.closest && el.closest('[data-testid="subagent-group-collapsible"]'));
  } catch (e) {
    return false;
  }
}

function countInScope(scope, selectors) {
  var n = 0;
  for (var i = 0; i < selectors.length; i++) {
    var list = null;
    try { list = scope.querySelectorAll(selectors[i]); } catch (e) { list = null; }
    if (!list) continue;
    for (var j = 0; j < list.length; j++) {
      if (!isInsideSubagentGroup(list[j])) n++;
    }
  }
  return n;
}

/* The honest counting core. Every number traces to a rendered DOM node
 * (or the page-load clock); nothing here estimates tokens, quota or
 * cost. `doc` is a parameter so the vm harness can pass a stub
 * document. */
function collectUsageStats(docRef) {
  var d = docRef || doc;
  var empty = {
    userMessages: 0,
    agentResponses: 0,
    charsSent: 0,
    sessionSeconds: 0,
    model: null
  };
  if (!d || typeof d.querySelector !== 'function') return empty;
  var scope = d;
  try {
    scope = d.querySelector('[data-testid="conversation-view"]') || d;
  } catch (e) { scope = d; }
  empty.userMessages = countInScope(scope, [
    '[data-testid="user-input-step"]',
    '[data-testid="voice-user-message"]'
  ]);
  empty.agentResponses = countInScope(scope, [
    '[data-testid="agent-response"]',
    '[data-testid="voice-agent-message"]'
  ]);
  var chars = 0;
  var bubbles = null;
  try { bubbles = scope.querySelectorAll('[data-testid="user-message-bubble"]'); } catch (e) { bubbles = null; }
  if (bubbles) {
    for (var i = 0; i < bubbles.length; i++) {
      if (isInsideSubagentGroup(bubbles[i])) continue;
      try { chars += (bubbles[i].textContent || '').length; } catch (e) { /* ignore */ }
    }
  }
  empty.charsSent = chars;
  try {
    empty.sessionSeconds = Math.max(0, Math.floor((Date.now() - USAGE_DASHBOARD_LOADED_AT_MS) / 1000));
  } catch (e) { empty.sessionSeconds = 0; }
  empty.model = readModelLabel(d);
  return empty;
}

/* The model label the UI itself shows on the trigger. data-model-label
 * is the computed label ("Default (Gemini Pro)"); the aria-label
 * ("Select model, current: X") is the fallback. Returns null when the
 * trigger is absent or carries no label — the panel then shows "—". */
function readModelLabel(docRef) {
  var trigger = null;
  try {
    trigger = docRef.querySelector('[data-testid="model-selector-trigger"]');
  } catch (e) { trigger = null; }
  if (!trigger) return null;
  try {
    var label = trigger.getAttribute('data-model-label');
    if (label && label.trim()) return label.trim();
  } catch (e) { /* ignore */ }
  try {
    var aria = trigger.getAttribute('aria-label') || '';
    var m = aria.match(/Select model, current:\s*(.+?)(?:\.\s|$)/);
    if (m && m[1] && m[1].trim()) return m[1].trim();
  } catch (e) { /* ignore */ }
  return null;
}

function formatDuration(totalSeconds) {
  var s = Math.max(0, Math.floor(totalSeconds || 0));
  var h = Math.floor(s / 3600);
  var m = Math.floor((s % 3600) / 60);
  var sec = s % 60;
  var ss = sec < 10 ? '0' + sec : String(sec);
  if (h > 0) return h + ':' + (m < 10 ? '0' + m : String(m)) + ':' + ss;
  return String(m) + ':' + ss;
}

function isUsageDashboardEnabled() {
  if (USAGE_DASHBOARD_KILLED) return false;
  try {
    if (window.__AG_USAGE_DASHBOARD__ === true) return true;
  } catch (e) { /* ignore */ }
  try {
    if (window.localStorage) {
      var v = window.localStorage.getItem(USAGE_DASHBOARD_KEY);
      if (v === 'true' || v === '1') return true;
      if (v === 'false' || v === '0') return false;
    }
  } catch (e) { /* ignore */ }
  return true;
}

function findModelTrigger() {
  try {
    if (!doc || !doc.querySelector) return null;
    return doc.querySelector('[data-testid="model-selector-trigger"]');
  } catch (e) {
    return null;
  }
}

function findUsageAnchor() {
  try {
    if (!doc || !doc.querySelector) return null;
    return doc.querySelector('[data-ag-usage-dashboard-anchor="1"]');
  } catch (e) {
    return null;
  }
}

/* Build the anchor + toggle + panel once. All strings are set via
 * textContent (the model label comes from the core's own DOM, but it
 * is still never injected as HTML). */
function buildUsagePanel() {
  var anchor = doc.createElement('span');
  anchor.setAttribute('data-ag-usage-dashboard-anchor', '1');

  var toggle = doc.createElement('button');
  toggle.setAttribute('type', 'button');
  toggle.setAttribute('data-ag-usage-dashboard-toggle', '1');
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-haspopup', 'true');
  toggle.setAttribute('title', 'Pemakaian sesi ini');
  toggle.textContent = 'Pemakaian';
  toggle.addEventListener('click', function () { setUsagePanelOpen(!USAGE_STATE.open); });

  var panel = doc.createElement('div');
  panel.setAttribute('data-ag-usage-dashboard-panel', '1');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Pemakaian sesi ini');
  panel.hidden = true;

  var head = doc.createElement('div');
  head.setAttribute('data-ag-usage-dashboard-head', '1');
  var title = doc.createElement('span');
  title.textContent = 'Pemakaian sesi ini';
  var close = doc.createElement('button');
  close.setAttribute('type', 'button');
  close.setAttribute('data-ag-usage-dashboard-close', '1');
  close.setAttribute('aria-label', 'Tutup panel pemakaian');
  close.textContent = '\u00d7';
  close.addEventListener('click', function () { setUsagePanelOpen(false); });
  head.appendChild(title);
  head.appendChild(close);
  panel.appendChild(head);

  var list = doc.createElement('dl');
  list.setAttribute('data-ag-usage-dashboard-list', '1');
  var rows = [
    ['userMessages', 'Pesan kamu'],
    ['agentResponses', 'Balasan agen'],
    ['charsSent', 'Karakter terkirim'],
    ['sessionDuration', 'Durasi sesi'],
    ['model', 'Model']
  ];
  for (var i = 0; i < rows.length; i++) {
    var row = doc.createElement('div');
    row.setAttribute('data-ag-usage-dashboard-row', '1');
    var dt = doc.createElement('dt');
    dt.textContent = rows[i][1];
    var dd = doc.createElement('dd');
    dd.setAttribute('data-ag-usage-stat', rows[i][0]);
    dd.textContent = rows[i][0] === 'sessionDuration' ? '0:00' : (rows[i][0] === 'model' ? '\u2014' : '0');
    row.appendChild(dt);
    row.appendChild(dd);
    list.appendChild(row);
  }
  panel.appendChild(list);

  var note = doc.createElement('p');
  note.setAttribute('data-ag-usage-dashboard-note', '1');
  note.textContent = 'Dihitung lokal dari pesan yang tampil di halaman ini. ' +
    'Token, kuota & biaya: tidak tersedia di perangkat ini \u2014 fork ini tidak punya sumber data kuota/token.';
  panel.appendChild(note);

  anchor.appendChild(toggle);
  anchor.appendChild(panel);
  USAGE_STATE.anchor = anchor;
  USAGE_STATE.toggle = toggle;
  USAGE_STATE.panel = panel;
  return anchor;
}

function refreshUsagePanel() {
  if (!USAGE_STATE.panel) return;
  var stats = collectUsageStats(doc);
  var set = function (key, value) {
    try {
      var el = USAGE_STATE.panel.querySelector('[data-ag-usage-stat="' + key + '"]');
      if (el) el.textContent = value;
    } catch (e) { /* ignore */ }
  };
  set('userMessages', String(stats.userMessages));
  set('agentResponses', String(stats.agentResponses));
  set('charsSent', String(stats.charsSent));
  set('sessionDuration', formatDuration(stats.sessionSeconds));
  set('model', stats.model || '\u2014');
}

function startUsageClock() {
  stopUsageClock();
  try {
    if (typeof window.setInterval === 'function') {
      USAGE_STATE.clockTimer = window.setInterval(function () {
        if (USAGE_STATE.open) refreshUsagePanel();
      }, 1000);
    }
  } catch (e) { /* ignore */ }
}

function stopUsageClock() {
  try {
    if (USAGE_STATE.clockTimer !== null && typeof window.clearInterval === 'function') {
      window.clearInterval(USAGE_STATE.clockTimer);
    }
  } catch (e) { /* ignore */ }
  USAGE_STATE.clockTimer = null;
}

function setUsagePanelOpen(open) {
  if (!USAGE_STATE.panel || !USAGE_STATE.toggle) return;
  USAGE_STATE.open = !!open;
  try { USAGE_STATE.panel.hidden = !USAGE_STATE.open; } catch (e) { /* ignore */ }
  try { USAGE_STATE.toggle.setAttribute('aria-expanded', USAGE_STATE.open ? 'true' : 'false'); } catch (e) { /* ignore */ }
  if (USAGE_STATE.open) {
    refreshUsagePanel();
    startUsageClock();
  } else {
    stopUsageClock();
  }
}

function onUsageDocumentPointerDown(ev) {
  try {
    if (!USAGE_STATE.open || !USAGE_STATE.anchor) return;
    var t = ev && ev.target;
    if (t && USAGE_STATE.anchor.contains && USAGE_STATE.anchor.contains(t)) return;
    setUsagePanelOpen(false);
  } catch (e) { /* ignore */ }
}

function onUsageDocumentKeyDown(ev) {
  try {
    if (USAGE_STATE.open && ev && ev.key === 'Escape') setUsagePanelOpen(false);
  } catch (e) { /* ignore */ }
}

function mountUsageDashboard() {
  var trigger = findModelTrigger();
  if (!trigger || !trigger.parentNode) return false;
  if (findUsageAnchor()) {
    USAGE_STATE.mounted = true;
    return true;
  }
  var anchor = USAGE_STATE.anchor || buildUsagePanel();
  try {
    trigger.parentNode.insertBefore(anchor, trigger.nextSibling);
  } catch (e) {
    return false;
  }
  USAGE_STATE.mounted = true;
  return true;
}

function destroyUsageDashboardController() {
  setUsagePanelOpen(false);
  try {
    if (USAGE_STATE.anchor && USAGE_STATE.anchor.parentNode) {
      USAGE_STATE.anchor.parentNode.removeChild(USAGE_STATE.anchor);
    }
  } catch (e) { /* ignore */ }
  USAGE_STATE.mounted = false;
  /* Keep the built nodes for a later re-mount (same shape as the
   * vial's bridge reuse); the anchor reference stays valid. */
}

function syncUsageDashboard() {
  /* NOTE: no early return on USAGE_DASHBOARD_KILLED here on purpose.
   * isUsageDashboardEnabled() already folds the killed flag in, so the
   * disabled branch below still runs the teardown (attribute removal
   * + unmount) when the dashboard is turned off live via
   * setEnabled(false). An early return would leave a stale button
   * behind. */
  if (!USAGE_STATE.installed) return false;
  if (isUsageDashboardEnabled()) {
    try {
      if (doc && doc.documentElement) {
        doc.documentElement.setAttribute('data-ag-usage-dashboard', '1');
      }
    } catch (e) { /* ignore */ }
    if (USAGE_STATE.mounted && findUsageAnchor()) {
      if (USAGE_STATE.open) refreshUsagePanel();
      return true;
    }
    var ok = mountUsageDashboard();
    if (!ok) scheduleUsageRetry(0);
    return ok;
  }
  try {
    if (doc && doc.documentElement) {
      doc.documentElement.removeAttribute('data-ag-usage-dashboard');
    }
  } catch (e) { /* ignore */ }
  if (USAGE_STATE.mounted) destroyUsageDashboardController();
  return false;
}

var USAGE_OBSERVER = null;
var USAGE_LAST_RECOVER_AT = 0;
var USAGE_LAST_VERIFY_AT = 0;

/* Retry chain for the mount race the observer alone cannot cover: the
 * bundle loads in <head>, before the body parses, so the first
 * mutation-triggered sync can run while the model trigger is still
 * unparsed — and the observer's 1s recover throttle then drops the
 * next mutations. If parsing then finishes with NO further mutations,
 * nothing would ever retry. The chain re-attempts at 100/500/1500/
 * 4000 ms after a failed mount (only while unmounted; at most one
 * chain pending at a time). React-rendered triggers are still caught
 * by the observer (a render is always mutations). No perpetual timer:
 * the chain ends once mounted or the delays run out. */
var USAGE_RETRY_TIMER = null;
var USAGE_RETRY_DELAYS = [100, 500, 1500, 4000];

function scheduleUsageRetry(attempt) {
  if (USAGE_RETRY_TIMER !== null) return;
  if (attempt >= USAGE_RETRY_DELAYS.length) return;
  try {
    if (typeof window.setTimeout !== 'function') return;
    USAGE_RETRY_TIMER = window.setTimeout(function () {
      USAGE_RETRY_TIMER = null;
      if (!USAGE_STATE.installed || USAGE_STATE.mounted) return;
      if (!isUsageDashboardEnabled()) return;
      if (!syncUsageDashboard() && !USAGE_STATE.mounted) scheduleUsageRetry(attempt + 1);
    }, USAGE_RETRY_DELAYS[attempt]);
  } catch (e) {
    USAGE_RETRY_TIMER = null;
  }
}

function clearUsageRetryTimer() {
  try {
    if (USAGE_RETRY_TIMER !== null && typeof window.clearTimeout === 'function') {
      window.clearTimeout(USAGE_RETRY_TIMER);
    }
  } catch (e) { /* ignore */ }
  USAGE_RETRY_TIMER = null;
}

function onUsageDomChanged() {
  try {
    if (!USAGE_STATE.installed) return;
    if (!isUsageDashboardEnabled()) return;
    var now = Date.now();
    if (USAGE_STATE.mounted && findUsageAnchor()) {
      if (now - USAGE_LAST_VERIFY_AT < 5000) return;
      USAGE_LAST_VERIFY_AT = now;
      if (USAGE_STATE.open) refreshUsagePanel();
      return;
    }
    if (now - USAGE_LAST_RECOVER_AT < 1000) return;
    USAGE_LAST_RECOVER_AT = now;
    syncUsageDashboard();
  } catch (e) { /* ignore */ }
}

function armUsageObserver() {
  if (USAGE_OBSERVER || !window.MutationObserver || !doc) return;
  try {
    USAGE_OBSERVER = new MutationObserver(function () { onUsageDomChanged(); });
    var root = doc.body || doc.documentElement;
    USAGE_OBSERVER.observe(root, { childList: true, subtree: true });
  } catch (e) {
    USAGE_OBSERVER = null;
  }
}

function disarmUsageObserver() {
  try {
    if (USAGE_OBSERVER) USAGE_OBSERVER.disconnect();
  } catch (e) { /* ignore */ }
  USAGE_OBSERVER = null;
}

function installUsageDashboard() {
  /* Unlike the Prism kill-switch (zero injection when killed), the
   * dashboard installs its observer + listeners even when disabled at
   * load: the off-ramp here is a user preference, and setEnabled(true)
   * must be able to mount live without a reload. When disabled, the
   * install mounts nothing (no button, no panel, no html attribute
   * beyond the load-time gate above). */
  if (USAGE_STATE.installed) return true;
  USAGE_STATE.installed = true;
  armUsageObserver();
  try {
    if (doc) {
      doc.addEventListener('pointerdown', onUsageDocumentPointerDown, true);
      doc.addEventListener('keydown', onUsageDocumentKeyDown, true);
    }
  } catch (e) { /* ignore */ }
  if (isUsageDashboardEnabled()) {
    /* A failed mount (trigger not parsed/rendered yet) schedules the
     * retry chain — see scheduleUsageRetry. */
    if (!mountUsageDashboard()) scheduleUsageRetry(0);
  }
  return true;
}

function setUsageDashboardEnabled(on) {
  var want = on === true || on === 'on' || on === '1' || on === 1;
  try {
    if (window.localStorage) {
      window.localStorage.setItem(USAGE_DASHBOARD_KEY, want ? 'true' : 'false');
    }
  } catch (e) { /* ignore */ }
  if (!want) USAGE_DASHBOARD_KILLED = true;
  else {
    /* A live re-enable after a window-flag kill is impossible (the
     * flag is read once at load); only the localStorage off-ramp is
     * reversible live. Clear the killed marker when the caller
     * explicitly turns it back on via localStorage. */
    try {
      if (window.__AG_USAGE_DASHBOARD__ !== false) USAGE_DASHBOARD_KILLED = false;
    } catch (e) { /* ignore */ }
  }
  return syncUsageDashboard();
}

function destroyUsageDashboard() {
  destroyUsageDashboardController();
  disarmUsageObserver();
  clearUsageRetryTimer();
  try {
    if (doc) {
      doc.removeEventListener('pointerdown', onUsageDocumentPointerDown, true);
      doc.removeEventListener('keydown', onUsageDocumentKeyDown, true);
    }
  } catch (e) { /* ignore */ }
  USAGE_STATE.installed = false;
}

/* probe(): what the dashboard can honestly report. The three
 * *Available flags are always false on Android — there is no local
 * source for them, and the panel says so instead of showing numbers. */
function probeUsageDashboard() {
  var stats = collectUsageStats(doc);
  return {
    installed: USAGE_STATE.installed,
    enabled: isUsageDashboardEnabled(),
    killed: USAGE_DASHBOARD_KILLED,
    version: USAGE_DASHBOARD_VERSION,
    mounted: !!USAGE_STATE.mounted,
    button: !!findUsageAnchor(),
    panelOpen: !!USAGE_STATE.open,
    observer: !!USAGE_OBSERVER,
    stats: stats,
    dataSource: 'dom-local',
    tokensAvailable: false,
    quotaAvailable: false,
    costAvailable: false
  };
}

/**
 * patches/usage-dashboard/public-api.js - public surface for the fork-side
 * local usage dashboard (PR #33). Exposes window.__agUsageDashboard and
 * installs the dashboard (mounts the "Pemakaian" button next to the model
 * selector trigger once React renders it).
 */
'use strict';

window.__agUsageDashboard = {
  installed: true,
  version: USAGE_DASHBOARD_VERSION,
  probe: probeUsageDashboard,
  collect: collectUsageStats,
  formatDuration: formatDuration,
  setEnabled: setUsageDashboardEnabled,
  sync: syncUsageDashboard,
  isEnabled: isUsageDashboardEnabled,
  destroy: destroyUsageDashboard
};

installUsageDashboard();


})();
