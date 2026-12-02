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
  installClipboardImageInterceptor();
  installFocusTracking();
}

// Expose the native callback hook immediately (before main.js / onUiReady).
global.__agDeliverPastedImage = deliverPastedImage;

global.__agMobileBridge = {
  __installed: true,
  deliverPastedImage: deliverPastedImage,
  pasteImageFromClipboard: pasteImageFromNativeClipboard,
  isDesktopMode: getDesktopModeState,
  setDesktopMode: setDesktopModeState,
  probe: function () {
    return {
      installed: state.installed,
      imagePastes: state.imagePastes,
      pasteInterceptorInstalled: state.pasteInterceptorInstalled,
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
