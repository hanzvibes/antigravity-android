/**
 * patches/prism-picker/public-api.js - expose probe and start immediately.
 *
 * Later slices read the picker through __agPrismPicker (status, open,
 * close); the context vial (slice C) reads the live model through the
 * same host bridge. setEnabled() is the only writer: persist the
 * ag_prism_picker flag (+ mirror into __agPrism config) -> sync.
 * destroy() tears down per REMOVE_EXPRESSION (controller destroy ->
 * remove owned DOM/CSS -> delete globals -> resume touch_model_menu)
 * and leaves the namespace so install() can run again.
 */
window.__agPrismPicker = {
  __installed: true,
  version: PRISM_PICKER_VERSION,
  getStatus: getPrismPickerStatus,
  isEnabled: isPrismPickerEnabled,
  setEnabled: setPrismPickerEnabled,
  sync: syncPrismPicker,
  install: installPrismPicker,
  destroy: destroyPrismPicker,
  probe: probePrismPicker,
  open: function (btn) {
    try {
      var api = PICKER_STATE.api;
      if (api && typeof api.open === 'function') return api.open(btn);
    } catch (e) { /* ignore */ }
    return false;
  },
  close: function (immediate) {
    try {
      var api = PICKER_STATE.api;
      if (api && typeof api.close === 'function') api.close(immediate);
    } catch (e) { /* ignore */ }
  }
};

installPrismPicker();
