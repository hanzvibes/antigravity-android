/**
 * patches/touch_model_menu/state.js - mutable patch state.
 */
var state = {
  installed: false,
  hasTouch: false,
  rows: 0,
  groups: 0,
  lastOpenAt: 0,
  opens: 0,
  observer: null,
  scanTimer: 0,
  /* Slice B (Prism picker) coordination: while the Prism 2D picker is
   * mounted it calls __agTouchModelMenu.suspend(); suspended, this
   * patch arms nothing and registers no rows, so the two pickers never
   * fight over the same trigger/panel. Default false = stock behaviour. */
  suspended: false
};
