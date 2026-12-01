/**
 * patches/prism-mascots/public-api.js - expose probe and start immediately.
 *
 * The mascots read the live preset through the same shared config the
 * picker and vial use, and the live reduced-motion state through the
 * vendored guard (window.__agPrismReducedMotion). setEnabled() is the
 * on/off writer: persist the ag_prism_mascot flag (+ mirror into
 * __agPrism config) -> sync. setMascot(preset) changes the roster
 * live (crab|minis|quad|quad-minis|dual|off, plus upstream 'r:...'
 * custom specs). destroy() tears down per REMOVE_EXPRESSION (rig
 * dispose -> hop cancel -> remove stage + stage/hop CSS -> sweep
 * orphaned stage nodes) and leaves the namespace so install() can
 * run again. The vendored module globals (__agDualMascotRig,
 * __agPrismMascotArt, __agPrismMascotHop, __agPrismReducedMotion*)
 * stay loaded across a destroy, like the picker/vial module globals
 * — only the mounted instance, stage and CSS go.
 */
window.__agPrismMascots = {
  __installed: true,
  version: PRISM_MASCOTS_VERSION,
  isEnabled: isPrismMascotsEnabled,
  setEnabled: setPrismMascotsEnabled,
  setMascot: setPrismMascotPreset,
  sync: syncPrismMascots,
  install: installPrismMascots,
  destroy: destroyPrismMascots,
  probe: probePrismMascots,
  getDebugState: getPrismMascotsDebug,
  isReducedMotion: isPrismMascotsReducedMotion,
  normalizeMascot: normalizeMascotValue
};

installPrismMascots();
