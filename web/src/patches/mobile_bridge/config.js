/**
 * patches/mobile_bridge/config.js - guard, state, and native bridge helpers
 * (clipboard-paste slice ONLY, refresh #42 Slice 3 / PR #25).
 *
 * Trimmed from upstream PR #37's config.js (HuHguZ, v2.34.0). The #37 file
 * also carried voice / share / extra-keys / local-preview / remote-portal
 * state and helpers (PREVIEW_PRESETS, triggerLocalPreview,
 * triggerRemotePortal, get/setExtraKeysState, voice/dictation fields);
 * none of that is ported here — those slices are queued behind this one
 * (Rich Approvals, Voice, MCP) and their state must not ride along as
 * dead weight. What survives is exactly what the paste path needs:
 *
 *   - the __agMobileBridge.__installed guard (first fragment owns it;
 *     re-running the bundle is a no-op),
 *   - global/doc bindings,
 *   - STORAGE_KEYS.desktopMode (the bridge still exposes
 *     isDesktopMode/setDesktopMode, which the fork's AndroidBridge
 *     already implements),
 *   - the minimal state the paste path touches (installed,
 *     lastEditable for composer discovery, imagePastes counter,
 *     pasteInterceptorInstalled guard),
 *   - getAndroid() / getNativeToken() / storage helpers.
 *
 * Refresh #42 Slice 5 (PR #27, Voice Mode) adds the voice state keys
 * voice.js needs (voiceDeliveries, dictating, voiceInterim,
 * voiceServiceActive/Muted, activeVoiceSockets, activeMicTracks).
 * Nothing else from #37's config.js is taken: no drawer/share/
 * extra-keys/preview/remote-portal state or helpers.
 *
 * Zero dependency on minified identifiers inside upstream main.js.
 */
'use strict';

if (window.__agMobileBridge && window.__agMobileBridge.__installed) {
  return;
}

var global = window;
var doc = global.document;

var STORAGE_KEYS = {
  desktopMode: 'ag_desktop_mode'
};

var state = {
  installed: false,
  lastEditable: null,
  imagePastes: 0,
  pasteInterceptorInstalled: false,
  voiceDeliveries: 0,
  dictating: false,
  voiceInterim: '',
  voiceServiceActive: false,
  voiceServiceMuted: false,
  activeVoiceSockets: [],
  activeMicTracks: []
};

function getAndroid() {
  try {
    return global.Android || global.AndroidBridge || null;
  } catch (_) {
    return null;
  }
}

function getNativeToken() {
  try {
    return typeof global.__AG_NATIVE_BRIDGE_TOKEN__ === 'string'
      ? global.__AG_NATIVE_BRIDGE_TOKEN__
      : '';
  } catch (_) {
    return '';
  }
}

function readStorage(key) {
  try {
    return global.localStorage ? global.localStorage.getItem(key) : null;
  } catch (_) {
    return null;
  }
}

function writeStorage(key, val) {
  try {
    if (global.localStorage) global.localStorage.setItem(key, String(val));
  } catch (_) {}
}

function getDesktopModeState() {
  var android = getAndroid();
  try {
    if (android && typeof android.isDesktopMode === 'function') {
      return !!android.isDesktopMode();
    }
  } catch (_) {}
  return readStorage(STORAGE_KEYS.desktopMode) === 'true';
}

function setDesktopModeState(enabled) {
  var next = !!enabled;
  writeStorage(STORAGE_KEYS.desktopMode, next);
  var android = getAndroid();
  try {
    if (android && typeof android.setDesktopMode === 'function') {
      android.setDesktopMode(next);
      return true;
    }
  } catch (e) {
    try { console.warn('[agMobileBridge] setDesktopMode failed:', e); } catch (_) {}
  }
  return false;
}
