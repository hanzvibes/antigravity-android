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
