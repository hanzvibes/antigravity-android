/**
 * patches/prism-vial/public-api.js - expose probe and start immediately.
 *
 * The vial reads the live model through the same host bridge the picker
 * uses, and the live config through __agPrism.getState().cfg (slice A).
 * setEnabled() is the only writer: persist the ag_prism_vial flag
 * (+ mirror into __agPrism config) -> sync. destroy() tears down per
 * REMOVE_EXPRESSION (bridge destroy -> telemetry destroy -> remove
 * owned DOM/CSS) and leaves the namespace so install() can run again.
 * The vendored module globals (__agVialCore, __agPrismCapsuleSkin,
 * __agCsPulseVialBridge, __agPrismTelemetry) stay loaded across a
 * destroy, like the picker's module globals — only the mounted
 * instance, bar host and vial canvas go.
 */
window.__agPrismVial = {
  __installed: true,
  version: PRISM_VIAL_VERSION,
  isEnabled: isPrismVialEnabled,
  setEnabled: setPrismVialEnabled,
  sync: syncPrismVial,
  install: installPrismVial,
  destroy: destroyPrismVial,
  probe: probePrismVial,
  getDebugState: getPrismVialDebug,
  getSnapshot: getPrismVialSnapshot,
  getDataSource: probePrismVialDataSource
};

installPrismVial();
