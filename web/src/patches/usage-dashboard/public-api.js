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
