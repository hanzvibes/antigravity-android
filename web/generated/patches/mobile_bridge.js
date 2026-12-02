(function(){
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

/**
 * patches/mobile_bridge/composer.js - composer discovery & React-safe insertion.
 *
 * Ported verbatim from upstream PR #37 (HuHguZ, v2.34.0) for refresh #42
 * Slice 3 (PR #25, clipboard paste only). Selectors re-verified against
 * the 2.35.2 bundle (see clipboard_image.js header): the generic
 * textarea / [contenteditable="true"] / [role="textbox"] discovery still
 * matches the Lexical composer, so no change was needed.
 */
function isOwnBridgeElement(el) {
  if (!el || el.nodeType !== 1) return false;
  try {
    if (el.closest && el.closest('[data-ag-mobile-bridge="true"]')) return true;
  } catch (_) {}
  return false;
}

function isTerminalElement(el) {
  if (!el || el.nodeType !== 1) return false;
  try {
    if (el.classList && el.classList.contains('xterm-helper-textarea')) return true;
    if (el.closest && el.closest('.xterm, .xterm-screen, [data-terminal="true"]')) return true;
  } catch (_) {}
  return false;
}

function isEditableElement(el) {
  if (!el || el.nodeType !== 1) return false;
  if (isOwnBridgeElement(el) || isTerminalElement(el)) return false;
  var tag = (el.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA') {
    return !el.disabled && !el.readOnly;
  }
  if (tag === 'INPUT') {
    if (el.disabled || el.readOnly) return false;
    var t = (el.type || 'text').toLowerCase();
    return t === 'text' || t === 'search' || t === 'url' || t === 'email';
  }
  if (el.isContentEditable || el.getAttribute('contenteditable') === 'true') {
    return true;
  }
  if (el.getAttribute('role') === 'textbox' && el.getAttribute('aria-readonly') !== 'true') {
    return true;
  }
  return false;
}

function isElementVisible(el) {
  if (!el || !el.isConnected) return false;
  try {
    var style = global.getComputedStyle ? global.getComputedStyle(el) : null;
    if (style && (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0')) {
      return false;
    }
    var rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    if (!rect) return true;
    return rect.width > 8 && rect.height > 8;
  } catch (_) {
    return true;
  }
}

function scoreComposerCandidate(el) {
  var score = 0;
  var tag = (el.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA') score += 30;
  else if (el.isContentEditable || el.getAttribute('contenteditable') === 'true') score += 35;
  else if (el.getAttribute('role') === 'textbox') score += 25;
  else score += 5;

  var attrs = (
    (el.getAttribute('placeholder') || '') + ' ' +
    (el.getAttribute('aria-label') || '') + ' ' +
    (el.getAttribute('data-testid') || '') + ' ' +
    (el.getAttribute('data-placeholder') || '') + ' ' +
    (el.className && typeof el.className === 'string' ? el.className : '')
  ).toLowerCase();

  if (/ask|message|prompt|chat|composer|cascade|agent|send/.test(attrs)) score += 40;
  if (/search|filter|find/.test(attrs)) score -= 25;

  try {
    var rect = el.getBoundingClientRect();
    if (rect.width >= 160) score += 15;
    if (rect.height >= 24) score += 10;
    if (global.innerHeight && rect.bottom > global.innerHeight * 0.45) score += 15;
  } catch (_) {}

  if (el === doc.activeElement) score += 50;
  if (el === state.lastEditable) score += 20;
  return score;
}

function findComposer() {
  if (!doc) return null;
  var active = doc.activeElement;
  if (isEditableElement(active) && isElementVisible(active)) {
    return active;
  }
  if (state.lastEditable && isEditableElement(state.lastEditable) && isElementVisible(state.lastEditable)) {
    return state.lastEditable;
  }
  var selector = 'textarea, [contenteditable="true"], [role="textbox"], input[type="text"], input:not([type])';
  var nodes = [];
  try {
    nodes = doc.querySelectorAll(selector);
  } catch (_) {
    return null;
  }
  var best = null;
  var bestScore = -9999;
  for (var i = 0; i < nodes.length; i++) {
    var el = nodes[i];
    if (!isEditableElement(el) || !isElementVisible(el)) continue;
    var s = scoreComposerCandidate(el);
    if (s > bestScore) {
      bestScore = s;
      best = el;
    }
  }
  return best;
}

function dispatchInputEvents(el, insertedText) {
  try {
    if (typeof global.InputEvent === 'function') {
      el.dispatchEvent(new InputEvent('input', {
        bubbles: true,
        cancelable: false,
        composed: true,
        inputType: 'insertText',
        data: insertedText
      }));
    } else {
      el.dispatchEvent(new Event('input', { bubbles: true, cancelable: false }));
    }
  } catch (_) {
    try {
      el.dispatchEvent(new Event('input', { bubbles: true, cancelable: false }));
    } catch (_) {}
  }
  try {
    el.dispatchEvent(new Event('change', { bubbles: true, cancelable: false }));
  } catch (_) {}
}

function setNativeControlValue(el, nextValue) {
  var tag = (el.tagName || '').toUpperCase();
  var proto = tag === 'TEXTAREA'
    ? (global.HTMLTextAreaElement && global.HTMLTextAreaElement.prototype)
    : (global.HTMLInputElement && global.HTMLInputElement.prototype);
  var desc = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
  if (desc && typeof desc.set === 'function') {
    desc.set.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
}

function insertIntoTextControl(el, text, separatorIfNonEmpty) {
  try { el.focus(); } catch (_) {}
  var current = typeof el.value === 'string' ? el.value : '';
  var start = typeof el.selectionStart === 'number' ? el.selectionStart : current.length;
  var end = typeof el.selectionEnd === 'number' ? el.selectionEnd : current.length;
  if (start < 0 || start > current.length) start = current.length;
  if (end < start || end > current.length) end = start;

  var insert = text;
  if (separatorIfNonEmpty && start > 0 && !/\s$/.test(current.slice(0, start))) {
    insert = separatorIfNonEmpty + insert;
  }
  var nextValue = current.slice(0, start) + insert + current.slice(end);
  setNativeControlValue(el, nextValue);
  var caret = start + insert.length;
  try {
    if (typeof el.setSelectionRange === 'function') {
      el.setSelectionRange(caret, caret);
    }
  } catch (_) {}
  dispatchInputEvents(el, insert);
  return true;
}

function insertIntoContentEditable(el, text, separatorIfNonEmpty) {
  try { el.focus(); } catch (_) {}
  var existing = (el.textContent || '');
  var insert = text;
  if (separatorIfNonEmpty && existing.length > 0 && !/\s$/.test(existing)) {
    insert = separatorIfNonEmpty + insert;
  }

  // Ensure selection is inside el before inserting.
  var sel = global.getSelection ? global.getSelection() : null;
  if (sel) {
    var inside = sel.rangeCount > 0 && el.contains(sel.anchorNode);
    if (!inside) {
      try {
        var endRange = doc.createRange();
        endRange.selectNodeContents(el);
        endRange.collapse(false);
        sel.removeAllRanges();
        sel.addRange(endRange);
      } catch (_) {}
    }
  }

  var beforeText = el.textContent || '';
  var execOk = false;
  try {
    if (typeof doc.execCommand === 'function') {
      execOk = doc.execCommand('insertText', false, insert);
    }
  } catch (_) {
    execOk = false;
  }

  if (execOk && (el.textContent || '') !== beforeText) {
    return true;
  }

  // Fallback for rich editors that ignore execCommand: dispatch beforeinput + Range insertion + input.
  try {
    if (typeof global.InputEvent === 'function') {
      var bi = new InputEvent('beforeinput', {
        bubbles: true,
        cancelable: true,
        composed: true,
        inputType: 'insertText',
        data: insert
      });
      if (!el.dispatchEvent(bi)) {
        // Editor handled beforeinput directly (e.g. Lexical / Slate / ProseMirror).
        return true;
      }
    }
  } catch (_) {}

  try {
    if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
      var range = sel.getRangeAt(0);
      range.deleteContents();
      var node = doc.createTextNode(insert);
      range.insertNode(node);
      range.setStartAfter(node);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    } else {
      el.appendChild(doc.createTextNode(insert));
    }
    dispatchInputEvents(el, insert);
    return true;
  } catch (_) {
    return false;
  }
}

function insertTextIntoEditable(el, text, separatorIfNonEmpty) {
  if (!el || !text) return false;
  var tag = (el.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'INPUT') {
    return insertIntoTextControl(el, text, separatorIfNonEmpty);
  }
  return insertIntoContentEditable(el, text, separatorIfNonEmpty);
}

/**
 * patches/mobile_bridge/voice.js - native Android Voice Service & Dictation bridge.
 *
 * - Exposes window.__agDeliverVoiceText(text, isFinal) for Android SpeechRecognizer.
 * - Exposes window.__agVoiceServiceStateChanged({active, muted}) for VoiceForegroundService.
 * - Non-invasively observes window.WebSocket for /voice/ws sessions so Live Voice
 *   Call automatically starts/stops VoiceForegroundService (AudioFocus + notification).
 *
 * Fork adaptation (refresh #42 Slice 5 / PR #27): the no-composer fallback in
 * deliverVoiceText() calls deliverSharedPayload() only when it exists — that
 * function belongs to the Share Sheet slice (share.js), which is NOT ported
 * here. Everything else is verbatim from #37 @ 4b233c8. Calls to
 * syncDrawerState()/showBridgeToast() were already typeof-guarded upstream
 * (they live in the unported controls.js); their absence only means no
 * Quick Controls drawer/toast feedback, never a throw.
 */
function isVoiceServiceActiveNative() {
  var android = getAndroid();
  try {
    if (android && typeof android.isVoiceServiceActive === 'function') {
      return !!android.isVoiceServiceActive();
    }
  } catch (_) {}
  return !!state.voiceServiceActive;
}

function isVoiceMutedNative() {
  var android = getAndroid();
  try {
    if (android && typeof android.isVoiceMuted === 'function') {
      return !!android.isVoiceMuted();
    }
  } catch (_) {}
  return !!state.voiceServiceMuted;
}

function isVoiceDictatingNative() {
  var android = getAndroid();
  try {
    if (android && typeof android.isVoiceDictating === 'function') {
      return !!android.isVoiceDictating();
    }
  } catch (_) {}
  return !!state.dictating;
}

function startNativeVoiceService() {
  var android = getAndroid();
  try {
    if (android && typeof android.startVoiceService === 'function') {
      var res = android.startVoiceService(getNativeToken());
      if (res === false) return { ok: false, reason: 'native_rejected' };
      state.voiceServiceActive = true;
      if (typeof syncDrawerState === 'function') syncDrawerState();
      return { ok: true };
    }
  } catch (e) {
    try { console.warn('[agMobileBridge] startVoiceService failed:', e); } catch (_) {}
    return { ok: false, reason: 'bridge_error' };
  }
  return { ok: false, reason: 'bridge_unavailable' };
}

function stopNativeVoiceService() {
  var android = getAndroid();
  try {
    if (android && typeof android.stopVoiceService === 'function') {
      var res = android.stopVoiceService(getNativeToken());
      if (res === false) return { ok: false, reason: 'native_rejected' };
      state.voiceServiceActive = false;
      state.voiceServiceMuted = false;
      if (typeof syncDrawerState === 'function') syncDrawerState();
      return { ok: true };
    }
  } catch (e) {
    try { console.warn('[agMobileBridge] stopVoiceService failed:', e); } catch (_) {}
    return { ok: false, reason: 'bridge_error' };
  }
  return { ok: false, reason: 'bridge_unavailable' };
}

function setNativeVoiceMuted(muted) {
  var next = !!muted;
  applyMicTracksMute(next);
  var android = getAndroid();
  try {
    if (android && typeof android.setVoiceMuted === 'function') {
      var res = android.setVoiceMuted(getNativeToken(), next);
      if (res === false) return { ok: false, reason: 'native_rejected' };
      state.voiceServiceMuted = next;
      if (typeof syncDrawerState === 'function') syncDrawerState();
      return { ok: true, muted: next };
    }
  } catch (e) {
    try { console.warn('[agMobileBridge] setVoiceMuted failed:', e); } catch (_) {}
    return { ok: false, reason: 'bridge_error' };
  }
  state.voiceServiceMuted = next;
  if (typeof syncDrawerState === 'function') syncDrawerState();
  return { ok: false, reason: 'bridge_unavailable' };
}

function startNativeVoiceDictation() {
  var android = getAndroid();
  try {
    if (android && typeof android.startVoiceDictation === 'function') {
      var res = android.startVoiceDictation(getNativeToken());
      if (res === false) return { ok: false, reason: 'native_rejected' };
      state.dictating = true;
      state.voiceInterim = '';
      if (typeof syncDrawerState === 'function') syncDrawerState();
      if (typeof showBridgeToast === 'function') showBridgeToast('Listening\u2026');
      return { ok: true };
    }
  } catch (e) {
    try { console.warn('[agMobileBridge] startVoiceDictation failed:', e); } catch (_) {}
    return { ok: false, reason: 'bridge_error' };
  }
  return { ok: false, reason: 'bridge_unavailable' };
}

function stopNativeVoiceDictation() {
  var android = getAndroid();
  state.dictating = false;
  state.voiceInterim = '';
  try {
    if (android && typeof android.stopVoiceDictation === 'function') {
      android.stopVoiceDictation(getNativeToken());
      if (typeof syncDrawerState === 'function') syncDrawerState();
      return { ok: true };
    }
  } catch (e) {
    try { console.warn('[agMobileBridge] stopVoiceDictation failed:', e); } catch (_) {}
    if (typeof syncDrawerState === 'function') syncDrawerState();
    return { ok: false, reason: 'bridge_error' };
  }
  if (typeof syncDrawerState === 'function') syncDrawerState();
  return { ok: false, reason: 'bridge_unavailable' };
}

function applyMicTracksMute(muted) {
  var alive = [];
  for (var i = 0; i < state.activeMicTracks.length; i++) {
    var tr = state.activeMicTracks[i];
    if (!tr || tr.readyState === 'ended') continue;
    try { tr.enabled = !muted; } catch (_) {}
    alive.push(tr);
  }
  state.activeMicTracks = alive;
}

function deliverVoiceText(text, isFinal) {
  var str = typeof text === 'string' ? text.trim() : '';
  var finalFlag = isFinal !== false;

  if (!finalFlag) {
    state.dictating = true;
    state.voiceInterim = str;
    if (typeof syncDrawerState === 'function') syncDrawerState();
    if (str && typeof showBridgeToast === 'function') {
      showBridgeToast('\ud83c\udfa4 ' + (str.length > 64 ? str.slice(0, 61) + '\u2026' : str));
    }
    return { ok: true, interim: true, text: str };
  }

  state.dictating = false;
  state.voiceInterim = '';
  if (typeof syncDrawerState === 'function') syncDrawerState();

  if (!str) {
    return { ok: false, reason: 'empty_transcript' };
  }

  state.voiceDeliveries++;
  var composer = findComposer();
  if (composer && insertTextIntoEditable(composer, str, ' ')) {
    if (typeof showBridgeToast === 'function') {
      showBridgeToast('Voice text inserted');
    }
    return { ok: true, inserted: true, text: str };
  }

  // No composer mounted yet: in #37 this reuses the Share Sheet buffer
  // banner (deliverSharedPayload, share.js) so text is never lost. The
  // fork has no share slice yet (PR #27 is voice-only), so guard the call:
  // use the buffer when it exists, otherwise report no_composer instead
  // of throwing a ReferenceError that would kill the dictation callback.
  if (typeof deliverSharedPayload === 'function') {
    return deliverSharedPayload({ text: str });
  }
  if (typeof showBridgeToast === 'function') {
    showBridgeToast('Voice text received but no composer open');
  }
  return { ok: false, reason: 'no_composer' };
}

function onVoiceDictationStateChanged(payload) {
  var info = payload;
  if (typeof payload === 'string') {
    try { info = JSON.parse(payload); } catch (_) { info = null; }
  }
  if (!info || typeof info !== 'object') return;
  state.dictating = !!info.listening;
  if (!state.dictating) {
    state.voiceInterim = '';
  }
  if (typeof syncDrawerState === 'function') syncDrawerState();
  if (info.error && typeof showBridgeToast === 'function') {
    showBridgeToast('Voice dictation: ' + String(info.error));
  }
}

function onVoiceServiceStateChanged(payload) {
  var info = payload;
  if (typeof payload === 'string') {
    try { info = JSON.parse(payload); } catch (_) { info = null; }
  }
  if (!info || typeof info !== 'object') return;

  var active = !!info.active;
  var muted = !!info.muted;
  var wasActive = state.voiceServiceActive;
  state.voiceServiceActive = active;
  state.voiceServiceMuted = active ? muted : false;

  applyMicTracksMute(state.voiceServiceMuted);

  // If the user tapped "Stop Voice" in the Android notification shade, close active /voice/ws sockets.
  if (!active && wasActive && state.activeVoiceSockets.length > 0) {
    var sockets = state.activeVoiceSockets.slice();
    state.activeVoiceSockets = [];
    for (var i = 0; i < sockets.length; i++) {
      try {
        if (sockets[i] && sockets[i].readyState <= 1) {
          sockets[i].close(1000, 'stopped_from_notification');
        }
      } catch (_) {}
    }
  }

  if (typeof syncDrawerState === 'function') syncDrawerState();
  try {
    if (typeof global.CustomEvent === 'function') {
      global.dispatchEvent(new CustomEvent('ag-voice-service-state', {
        detail: { active: state.voiceServiceActive, muted: state.voiceServiceMuted }
      }));
    }
  } catch (_) {}
}

function isVoiceWebSocketUrl(url) {
  if (!url) return false;
  return /\/voice\/ws(?:[?#]|$)/i.test(String(url));
}

function trackVoiceSocket(ws) {
  if (!ws) return;
  var cleaned = false;
  function onOpen() {
    if (cleaned) return;
    if (state.activeVoiceSockets.indexOf(ws) === -1) {
      state.activeVoiceSockets.push(ws);
    }
    if (state.activeVoiceSockets.length === 1) {
      startNativeVoiceService();
    }
  }
  function onDone() {
    if (cleaned) return;
    cleaned = true;
    var idx = state.activeVoiceSockets.indexOf(ws);
    if (idx >= 0) state.activeVoiceSockets.splice(idx, 1);
    if (state.activeVoiceSockets.length === 0 && state.voiceServiceActive) {
      stopNativeVoiceService();
    }
  }
  try {
    ws.addEventListener('open', onOpen);
    ws.addEventListener('close', onDone);
    ws.addEventListener('error', onDone);
  } catch (_) {}
}

function installVoiceWebSocketHook() {
  var NativeWS = global.WebSocket;
  if (typeof NativeWS !== 'function' || NativeWS.__agVoiceWrapped) return;

  function WrappedWebSocket(url, protocols) {
    var ws;
    if (typeof Reflect === 'object' && typeof Reflect.construct === 'function') {
      ws = arguments.length > 1
        ? Reflect.construct(NativeWS, [url, protocols], new.target || WrappedWebSocket)
        : Reflect.construct(NativeWS, [url], new.target || WrappedWebSocket);
    } else {
      ws = arguments.length > 1 ? new NativeWS(url, protocols) : new NativeWS(url);
    }
    if (isVoiceWebSocketUrl(url)) {
      trackVoiceSocket(ws);
    }
    return ws;
  }

  WrappedWebSocket.prototype = NativeWS.prototype;
  WrappedWebSocket.CONNECTING = NativeWS.CONNECTING;
  WrappedWebSocket.OPEN = NativeWS.OPEN;
  WrappedWebSocket.CLOSING = NativeWS.CLOSING;
  WrappedWebSocket.CLOSED = NativeWS.CLOSED;
  WrappedWebSocket.__agVoiceWrapped = true;

  try {
    global.WebSocket = WrappedWebSocket;
  } catch (_) {}
}

function installMicTrackObserver() {
  try {
    var md = global.navigator && global.navigator.mediaDevices;
    if (!md || typeof md.getUserMedia !== 'function' || md.getUserMedia.__agVoiceWrapped) return;
    var origGum = md.getUserMedia.bind(md);
    var wrappedGum = function (constraints) {
      var promise = origGum(constraints);
      if (promise && typeof promise.then === 'function' && constraints && constraints.audio) {
        promise.then(function (stream) {
          if (!stream || typeof stream.getAudioTracks !== 'function') return;
          var tracks = stream.getAudioTracks();
          for (var i = 0; i < tracks.length; i++) {
            var tr = tracks[i];
            if (!tr) continue;
            if (state.voiceServiceMuted) {
              try { tr.enabled = false; } catch (_) {}
            }
            if (state.activeMicTracks.indexOf(tr) === -1) {
              state.activeMicTracks.push(tr);
            }
            try {
              tr.addEventListener('ended', function (ev) {
                var idx = state.activeMicTracks.indexOf(ev.target);
                if (idx >= 0) state.activeMicTracks.splice(idx, 1);
              });
            } catch (_) {}
          }
        }, function () {});
      }
      return promise;
    };
    wrappedGum.__agVoiceWrapped = true;
    md.getUserMedia = wrappedGum;
  } catch (_) {}
}

/**
 * patches/mobile_bridge/clipboard_image.js - Android clipboard & IME image paste.
 *
 * Ported verbatim from upstream PR #37 (HuHguZ, v2.34.0) for refresh #42
 * Slice 3 (PR #25, clipboard paste only). Composer selectors re-verified
 * against the fork's 2.35.2 bundle (web/main.js): the Lexical composer
 * still sets data-lexical-editor="true" (3x), [data-media-drop-scope]
 * still exists (10x), and [role="textbox"] is still rendered — the
 * generic selectors below (contenteditable / [role="textbox"] / textarea /
 * input[type=file], drop target [data-media-drop-scope] || body) still
 * match, so no selector change was needed.
 *
 * Handles screenshots/images pasted via:
 *   1. IME commitContent / OnReceiveContentListener -> window.__agDeliverPastedImage(base64, mime, filename)
 *   2. Android ClipboardManager fallback on empty WebView `paste` events
 *   3. One-tap "Paste Image" button in Quick Controls
 *
 * Targets v2.34.0's verified attachment paths cleanly without double-attaching:
 *   - Primary: ClipboardEvent('paste') on active Lexical composer (PASTE_COMMAND checks clipboardData.items[kind==='file'])
 *   - Fallback 1: DragEvent('drop') on composer / [data-media-drop-scope] (window drop listener)
 *   - Fallback 2: <input type="file"> FileList setter + change event
 */
var MIME_TO_EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'image/avif': 'avif',
  'image/heic': 'heic',
  'image/heif': 'heif'
};

function sanitizeImageMime(rawMime) {
  var m = typeof rawMime === 'string' ? rawMime.trim().toLowerCase() : '';
  if (!m || m.indexOf('image/') !== 0 || m === 'image/*') return 'image/png';
  var semi = m.indexOf(';');
  if (semi > 0) m = m.slice(0, semi).trim();
  return m || 'image/png';
}

function sanitizeImageFilename(rawName, mime) {
  var ext = MIME_TO_EXT[mime] || 'png';
  var name = typeof rawName === 'string' ? rawName.trim() : '';
  if (!name) return 'pasted-' + Date.now() + '.' + ext;
  name = name.replace(/[/\\:*?"<>|]+/g, '_');
  if (name.indexOf('.') === -1) name += '.' + ext;
  return name;
}

function base64ToUint8Array(rawBase64) {
  var b64 = String(rawBase64 || '').trim();
  if (!b64) return null;
  var comma = b64.indexOf(',');
  if (b64.indexOf('data:') === 0 && comma !== -1) {
    b64 = b64.slice(comma + 1);
  }
  b64 = b64.replace(/\s+/g, '');
  if (!b64) return null;
  try {
    var bin = global.atob(b64);
    var len = bin.length;
    var out = new Uint8Array(len);
    for (var i = 0; i < len; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch (_) {
    return null;
  }
}

function buildDataTransferWithFile(file) {
  if (typeof global.DataTransfer === 'function') {
    try {
      var dt = new global.DataTransfer();
      dt.items.add(file);
      return dt;
    } catch (_) {}
  }
  // Minimal DataTransfer fallback for environments lacking full DataTransfer constructor.
  var fakeItem = {
    kind: 'file',
    type: file.type,
    getAsFile: function () { return file; }
  };
  return {
    types: ['Files'],
    files: [file],
    items: [fakeItem],
    dropEffect: 'copy',
    getData: function () { return ''; },
    setData: function () {}
  };
}

function createSyntheticClipboardPasteEvent(dt) {
  var ev;
  if (typeof global.ClipboardEvent === 'function') {
    try {
      ev = new global.ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        composed: true,
        clipboardData: dt
      });
    } catch (_) {
      ev = new global.ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        composed: true
      });
    }
  } else {
    ev = new global.Event('paste', { bubbles: true, cancelable: true, composed: true });
  }
  // Some Android WebView / Chromium builds ignore constructor clipboardData; force-attach dt.
  try {
    var hasFiles = ev.clipboardData && ev.clipboardData.files && ev.clipboardData.files.length > 0;
    var hasItems = ev.clipboardData && ev.clipboardData.items && ev.clipboardData.items.length > 0;
    if (!hasFiles && !hasItems) {
      Object.defineProperty(ev, 'clipboardData', {
        value: dt,
        configurable: true
      });
    }
  } catch (_) {}
  ev.__agSyntheticPaste = true;
  return ev;
}

function createSyntheticDropEvent(dt) {
  var ev;
  var Ctor = typeof global.DragEvent === 'function' ? global.DragEvent : global.Event;
  try {
    ev = new Ctor('drop', {
      bubbles: true,
      cancelable: true,
      composed: true,
      dataTransfer: dt
    });
  } catch (_) {
    ev = new global.Event('drop', { bubbles: true, cancelable: true, composed: true });
  }
  try {
    var hasFiles = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files.length > 0;
    if (!hasFiles) {
      Object.defineProperty(ev, 'dataTransfer', {
        value: dt,
        configurable: true
      });
    }
  } catch (_) {}
  ev.__agSyntheticDrop = true;
  return ev;
}

function findMediaFileInput() {
  if (!doc) return null;
  var inputs = [];
  try {
    inputs = doc.querySelectorAll('input[type="file"]');
  } catch (_) {
    return null;
  }
  var fallback = null;
  for (var i = 0; i < inputs.length; i++) {
    var inp = inputs[i];
    if (!inp || inp.disabled || isOwnBridgeElement(inp)) continue;
    var accept = (inp.getAttribute('accept') || '').toLowerCase();
    if (!accept || accept.indexOf('image') !== -1 || accept.indexOf('*/*') !== -1) {
      return inp;
    }
    if (!fallback) fallback = inp;
  }
  return fallback;
}

function deliverPastedImage(rawBase64, rawMime, rawFilename) {
  // Also accept object payload {base64, mime, name} if called that way.
  if (rawBase64 && typeof rawBase64 === 'object') {
    var obj = rawBase64;
    rawBase64 = obj.base64;
    rawMime = obj.mime || obj.mimeType;
    rawFilename = obj.name || obj.filename;
  }

  var mime = sanitizeImageMime(rawMime);
  var filename = sanitizeImageFilename(rawFilename, mime);
  var bytes = base64ToUint8Array(rawBase64);
  if (!bytes || bytes.length === 0) {
    return { ok: false, reason: 'invalid_base64' };
  }

  var FileCtor = global.File;
  var file;
  if (typeof FileCtor === 'function') {
    file = new FileCtor([bytes], filename, { type: mime, lastModified: Date.now() });
  } else {
    file = { name: filename, type: mime, size: bytes.length, bytes: bytes };
  }

  var dt = buildDataTransferWithFile(file);
  var composer = findComposer();

  // 1. Primary: synthetic ClipboardEvent('paste') on focused composer (Lexical PASTE_COMMAND).
  if (composer) {
    try { composer.focus(); } catch (_) {}
    var pasteEv = createSyntheticClipboardPasteEvent(dt);
    composer.dispatchEvent(pasteEv);
    if (pasteEv.defaultPrevented) {
      state.imagePastes++;
      if (typeof showBridgeToast === 'function') {
        showBridgeToast('Image pasted: ' + filename);
      }
      return { ok: true, method: 'paste', name: filename, mime: mime, size: bytes.length };
    }
  }

  // 2. Fallback 1: synthetic DragEvent('drop') targeting composer or [data-media-drop-scope].
  var dropTarget = composer;
  if (!dropTarget && doc) {
    try {
      dropTarget = doc.querySelector('[data-media-drop-scope]') || doc.body;
    } catch (_) {
      dropTarget = doc.body;
    }
  }
  if (dropTarget) {
    var dropEv = createSyntheticDropEvent(dt);
    dropTarget.dispatchEvent(dropEv);
    if (!dropEv.defaultPrevented && dropTarget !== global && typeof global.dispatchEvent === 'function') {
      // If mock/detached target didn't bubble to window, dispatch directly on window only when not prevented.
      try {
        if (!dropTarget.isConnected) {
          global.dispatchEvent(dropEv);
        }
      } catch (_) {}
    }
    if (dropEv.defaultPrevented) {
      state.imagePastes++;
      if (typeof showBridgeToast === 'function') {
        showBridgeToast('Image attached: ' + filename);
      }
      return { ok: true, method: 'drop', name: filename, mime: mime, size: bytes.length };
    }
  }

  // 3. Fallback 2: hidden <input type="file"> upload input.
  var fileInput = findMediaFileInput();
  if (fileInput) {
    try {
      try {
        fileInput.files = dt.files;
      } catch (_) {
        Object.defineProperty(fileInput, 'files', { value: dt.files, configurable: true });
      }
      fileInput.dispatchEvent(new global.Event('change', { bubbles: true }));
      state.imagePastes++;
      if (typeof showBridgeToast === 'function') {
        showBridgeToast('Image attached: ' + filename);
      }
      return { ok: true, method: 'file_input', name: filename, mime: mime, size: bytes.length };
    } catch (_) {}
  }

  if (typeof showBridgeToast === 'function') {
    showBridgeToast('Open a chat to paste image');
  }
  return { ok: false, reason: 'no_target', name: filename, mime: mime };
}

function readNativeClipboardImage() {
  var android = getAndroid();
  if (!android || typeof android.readClipboardImage !== 'function') {
    return { ok: false, reason: 'bridge_unavailable' };
  }
  try {
    var raw = android.readClipboardImage(getNativeToken());
    if (!raw) return { ok: false, reason: 'empty' };
    var parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!parsed || !parsed.ok || !parsed.base64) {
      return { ok: false, reason: (parsed && parsed.error) || 'no_image' };
    }
    return parsed;
  } catch (e) {
    try { console.warn('[agMobileBridge] readClipboardImage failed:', e); } catch (_) {}
    return { ok: false, reason: 'bridge_error' };
  }
}

function hasNativeClipboardImage() {
  var android = getAndroid();
  try {
    if (android && typeof android.hasClipboardImage === 'function') {
      return !!android.hasClipboardImage();
    }
  } catch (_) {}
  return false;
}

function pasteImageFromNativeClipboard() {
  var img = readNativeClipboardImage();
  if (!img.ok) {
    if (typeof showBridgeToast === 'function') {
      showBridgeToast(img.reason === 'bridge_unavailable'
        ? 'Clipboard image bridge unavailable'
        : 'No image in clipboard');
    }
    return img;
  }
  return deliverPastedImage(img.base64, img.mime, img.name);
}

function clipboardEventHasImage(ev) {
  var cd = ev && ev.clipboardData;
  if (!cd) return false;
  var files = cd.files;
  if (files && files.length > 0) {
    for (var i = 0; i < files.length; i++) {
      if (files[i] && typeof files[i].type === 'string' && files[i].type.indexOf('image/') === 0) {
        return true;
      }
    }
  }
  var items = cd.items;
  if (items && items.length > 0) {
    for (var j = 0; j < items.length; j++) {
      var it = items[j];
      if (it && it.kind === 'file' && typeof it.type === 'string' && it.type.indexOf('image/') === 0) {
        return true;
      }
    }
  }
  return false;
}

function clipboardEventHasText(ev) {
  var cd = ev && ev.clipboardData;
  if (!cd || typeof cd.getData !== 'function') return false;
  try {
    if (cd.getData('text/plain')) return true;
    if (cd.getData('text/html')) return true;
  } catch (_) {}
  return false;
}

function installClipboardImageInterceptor() {
  if (!doc || state.pasteInterceptorInstalled) return;
  state.pasteInterceptorInstalled = true;

  doc.addEventListener('paste', function (ev) {
    if (!ev || ev.__agSyntheticPaste) return;
    if (ev.target && isOwnBridgeElement(ev.target)) return;
    if (ev.target && isTerminalElement(ev.target)) return;
    // WebView already supplied an image — let normal handling run untouched.
    if (clipboardEventHasImage(ev)) return;

    var hasText = clipboardEventHasText(ev);
    var nativeHasImg = hasNativeClipboardImage();
    // If WebView delivered text and native clipboard does not hold an image, let normal text paste run.
    if (hasText && !nativeHasImg) return;

    var android = getAndroid();
    if (!android || typeof android.readClipboardImage !== 'function') return;

    var img = readNativeClipboardImage();
    if (!img.ok) return;

    ev.preventDefault();
    ev.stopImmediatePropagation();
    deliverPastedImage(img.base64, img.mime, img.name);
  }, true);
}

/**
 * patches/mobile_bridge/public-api.js - clipboard-paste wiring ONLY
 * (refresh #42 Slice 3 / PR #25).
 *
 * This is a deliberately trimmed rewrite of upstream PR #37's public-api.js
 * (HuHguZ, v2.34.0). The #37 file CANNOT be taken as-is: its
 * installMobileBridge() also called installVoiceWebSocketHook(),
 * installMicTrackObserver() and mountQuickControls(), and it exposed
 * deliverSharedPayload / dispatchExtraKey / deliverVoiceText /
 * startVoiceDictation / openLocalPreview / openRemotePortal and friends —
 * all voice / share / extra-keys / preview / remote-portal wiring that
 * belongs to later #37 slices, not this one. None of those functions exist
 * in this bundle, so wiring them here would throw at load.
 *
 * What this file installs, and nothing else:
 *   - installClipboardImageInterceptor() (clipboard_image.js): empty
 *     WebView `paste` events fall back to Android.readClipboardImage(),
 *     with the no-double-paste guard;
 *   - installFocusTracking(): tracks the last editable element so
 *     findComposer() (composer.js) can find the Lexical composer.
 *
 * Globals exposed (top-level, before main.js / onUiReady, as in #37):
 *   - window.__agDeliverPastedImage(base64, mime, name): the native
 *     entry point — AgyWebView (commitContent / OnReceiveContentListener)
 *     and ClipboardImageReader deliver through it;
 *   - window.__agMobileBridge: { __installed, deliverPastedImage,
 *     pasteImageFromClipboard, isDesktopMode, setDesktopMode, probe }.
 *
 * Refresh #42 Slice 5 (PR #27, Voice Mode) adds, voice-only:
 *   - installVoiceWebSocketHook() + installMicTrackObserver() in
 *     installMobileBridge() and immediately at load (as in #37, so a
 *     /voice/ws opened before DOMContentLoaded is still observed);
 *   - window.__agDeliverVoiceText / __agVoiceDictationStateChanged /
 *     __agVoiceServiceStateChanged globals, the matching
 *     __agMobileBridge methods (deliverVoiceText, start/stopVoiceDictation,
 *     start/stopVoiceService, setVoiceMuted, isVoiceServiceActive, ...),
 *     and the voice fields in probe().
 * Still NOT wired (later #37 slices): deliverSharedPayload /
 * dispatchExtraKey / openLocalPreview / openRemotePortal, the Quick
 * Controls drawer (mountQuickControls / syncDrawerState / showBridgeToast
 * live in the unported controls.js — voice.js typeof-guards those calls),
 * and the __AG_PENDING_SHARED_PAYLOAD__ drain.
 *
 * No __AG_PENDING_SHARED_PAYLOAD__ drain: that stash belongs to the Share
 * Sheet slice. Native paste delivery guards with
 * `window.__agDeliverPastedImage && ...` (ClipboardImageReader.
 * deliverPastedImageToWebView), so a payload arriving before this bundle
 * loads is dropped, never queued — the paste path needs no drain.
 */

function installFocusTracking() {
  if (!doc) return;
  doc.addEventListener('focusin', function (ev) {
    var el = ev.target;
    if (!el || isOwnBridgeElement(el)) return;
    if (isTerminalElement(el)) return;
    if (isEditableElement(el)) {
      state.lastEditable = el;
    }
  }, true);
}

function installMobileBridge() {
  if (state.installed) return;
  state.installed = true;
  state.voiceServiceActive = isVoiceServiceActiveNative();
  state.voiceServiceMuted = isVoiceMutedNative();
  state.dictating = isVoiceDictatingNative();
  installVoiceWebSocketHook();
  installMicTrackObserver();
  installClipboardImageInterceptor();
  installFocusTracking();
}

// Install WebSocket/mic hooks immediately so early voice connections are observed.
installVoiceWebSocketHook();
installMicTrackObserver();

// Expose the native callback hook immediately (before main.js / onUiReady).
global.__agDeliverPastedImage = deliverPastedImage;
global.__agDeliverVoiceText = deliverVoiceText;
global.__agVoiceDictationStateChanged = onVoiceDictationStateChanged;
global.__agVoiceServiceStateChanged = onVoiceServiceStateChanged;

global.__agMobileBridge = {
  __installed: true,
  deliverPastedImage: deliverPastedImage,
  pasteImageFromClipboard: pasteImageFromNativeClipboard,
  deliverVoiceText: deliverVoiceText,
  onVoiceDictationStateChanged: onVoiceDictationStateChanged,
  onVoiceServiceStateChanged: onVoiceServiceStateChanged,
  startVoiceDictation: startNativeVoiceDictation,
  stopVoiceDictation: stopNativeVoiceDictation,
  startVoiceService: startNativeVoiceService,
  stopVoiceService: stopNativeVoiceService,
  setVoiceMuted: setNativeVoiceMuted,
  isVoiceServiceActive: isVoiceServiceActiveNative,
  isDesktopMode: getDesktopModeState,
  setDesktopMode: setDesktopModeState,
  probe: function () {
    return {
      installed: state.installed,
      imagePastes: state.imagePastes,
      pasteInterceptorInstalled: state.pasteInterceptorInstalled,
      voiceDeliveries: state.voiceDeliveries,
      dictating: state.dictating,
      voiceServiceActive: state.voiceServiceActive || isVoiceServiceActiveNative(),
      voiceServiceMuted: state.voiceServiceMuted,
      activeVoiceSockets: state.activeVoiceSockets.length,
      desktopMode: getDesktopModeState(),
      hasComposer: !!findComposer(),
      hasAndroid: !!getAndroid()
    };
  }
};

if (doc && doc.readyState === 'loading') {
  doc.addEventListener('DOMContentLoaded', installMobileBridge);
} else {
  installMobileBridge();
}


})();
