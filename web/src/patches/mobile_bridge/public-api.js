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
