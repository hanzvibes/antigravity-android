/**
 * patches/touch_model_menu/public-api.js - expose probe and start.
 */
window.__agTouchModelMenu = {
  __installed: true,
  config: CONFIG,
  /* Slice B (Prism picker) coordination: suspend() stops this patch
   * arming its panel observer and registering rows while the Prism
   * picker owns the model trigger; resume() restores stock behaviour
   * (re-scanning if the native panel is open). No-op safe when the
   * panel is closed. Default: not suspended. */
  suspend: function () {
    state.suspended = true;
    try { disconnectObserver(); } catch (_) {}
  },
  resume: function () {
    state.suspended = false;
    if (isPanelOpen()) armPanelObserver();
  },
  probe: function () {
    var groups = 0;
    var options = 0;
    try { groups = document.querySelectorAll(CONFIG.effortGroup).length; } catch (_) {}
    try { options = document.querySelectorAll(CONFIG.effortOption).length; } catch (_) {}
    return {
      installed: state.installed,
      hasTouch: state.hasTouch,
      suspended: state.suspended,
      rows: state.rows,
      groups: groups,
      options: options,
      submenuOpen: options > 0,
      opens: state.opens
    };
  }
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', install);
} else {
  install();
}
