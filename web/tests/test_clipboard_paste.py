#!/usr/bin/env python3
"""Tests for the clipboard paste slice (refresh #42 Slice 3 / PR #25).

Ports upstream PR #37's clipboard image paste onto the fork's 2.35.2 base,
clipboard subset only — no /swarm, no Rich Approvals, no MCP server
(slice B), no Share Sheet, no Extra-Keys, no Quick Controls. (Voice Mode
landed later as refresh #42 Slice 5 / PR #27, so the voice-absence guards
this suite originally carried are superseded — see the PR #27 notes in
test_source_fragments_carry_paste_markers,
test_generated_bundle_carry_markers_voice_present_share_absent and
test_manifest_and_index_wiring. MCP slice A (browser_auto + torch
gateway cases) landed later as PR #28; the "no MCP" scope note above
now means the MCP server, not the gateway cases.)

Native path: AgyWebView advertises image/* to IMEs (commitContent API 25+,
OnReceiveContentListener API 31+) and delegates to ClipboardImageReader
(12 MiB cap, refuses private-app file:// URIs); AndroidBridge exposes
hasClipboardImage / readClipboardImage (@JavascriptInterface, the read is
token-gated). WebViewFactory now builds an AgyWebView.

JS path: web/src/patches/mobile_bridge/ (config.js + composer.js +
clipboard_image.js + public-api.js) builds generated/patches/mobile_bridge.js,
loaded from index.html after theme_sync.js and before bridge.core.js.
Native delivers via window.__agDeliverPastedImage(base64, mime, name);
the JS side fires a synthetic ClipboardEvent('paste') on the Lexical
composer (drop + <input type="file"> fallbacks, no-double-paste guard),
and an empty WebView paste event falls back to
Android.readClipboardImage(token).

Adaptations from #37's 2.34.0 code (all documented in the files):
  1. ClipboardImageReader.java no longer calls
     SharePayloadExtractor.sanitizeFileName() (Share Sheet slice, not
     ported) — it carries a local sanitizeFileName() with the same
     contract. MainActivity.activeActivity already exists in the fork
     (MainActivity.java:59), so no adaptation was needed there.
  2. config.js is trimmed to the paste path: only the __installed guard,
     the desktopMode storage key, and the state the paste path touches.
     Voice / share / extra-keys / preview / remote-portal state and
     helpers were dropped, not left inert.
  3. public-api.js is a clipboard-only rewrite: #37's version also wired
     installVoiceWebSocketHook() / installMicTrackObserver() /
     mountQuickControls() and exposed share / voice / extra-keys globals;
     this one installs only the clipboard interceptor + focus tracking.
  4. AndroidBridge in the fork keeps the app context as a constructor
     local; the slice adds a private final appContext field (as #37's
     version had) for the new methods.
  5. Composer selectors re-verified against the 2.35.2 bundle
     (web/main.js): data-lexical-editor="true" still present (3x),
     [data-media-drop-scope] still present (10x), [role="textbox"]
     still rendered — the generic selectors needed no change.

Fail-closed wiring: the build must fail loudly if the bundle or its
index.html reference goes missing — selftest.sh asserts both (see
test_selftest_wiring below, which re-checks the same markers), and
this suite asserts the bundle carries the paste markers and none of
the share/controls wiring. (Voice wiring IS present now — PR #27.)

Checks:
  1. The node harness (test_clipboard_paste.mjs) proves the mechanisms
     with a stub DOM: direct delivery, empty-paste fallback, no duplicate
     Android read, synthetic-paste guard, text-only vs text+image paste,
     drop and file-input fallbacks, empty / non-image clipboard,
     invalid base64, object payload, install guard.
  2. Source fragments + generated bundle carry the paste markers, and
     the bundle carries none of the share/controls wiring (code-form
     assertions — the explanatory header comments in public-api.js name
     the dropped #37 functions, so assertions use the call form
     "name();" / "name(" which comments do not contain). Voice wiring
     is present since PR #27 (see the renamed test below).
  3. web/src.manifest lists the mobile_bridge bundle (clipboard
     fragments only) and index.html references it after theme_sync.js
     and before bridge.core.js.
  4. Java markers: AgyWebView + ClipboardImageReader sources, the
     WebViewFactory switch, the AndroidBridge clipboard methods.

Run: python3 web/tests/test_clipboard_paste.py
(also driven by web/tests/selftest.sh)
"""

import os
import subprocess
import sys
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
WEB = os.path.join(ROOT, "web")
APP = os.path.join(ROOT, "app", "src", "main", "java", "com", "agy")


def _read_web(rel):
    with open(os.path.join(WEB, rel), encoding="utf-8", errors="ignore") as f:
        return f.read()


def _read_app(rel):
    with open(os.path.join(APP, rel), encoding="utf-8", errors="ignore") as f:
        return f.read()


class ClipboardPasteTest(unittest.TestCase):
    def test_node_harness(self):
        proc = subprocess.run(
            ["node", os.path.join(WEB, "tests", "test_clipboard_paste.mjs")],
            capture_output=True,
            text=True,
        )
        self.assertEqual(proc.returncode, 0, "node test failed:\n%s\n%s" % (proc.stdout, proc.stderr))
        self.assertIn("test_clipboard_paste.mjs: OK", proc.stdout)

    def test_source_fragments_carry_paste_markers(self):
        clipboard = _read_web("src/patches/mobile_bridge/clipboard_image.js")
        self.assertIn("function deliverPastedImage(", clipboard)
        self.assertIn("function installClipboardImageInterceptor(", clipboard)
        self.assertIn("function pasteImageFromNativeClipboard(", clipboard)
        self.assertIn("createSyntheticClipboardPasteEvent", clipboard)
        self.assertIn("__agSyntheticPaste", clipboard)
        self.assertIn('[data-media-drop-scope]', clipboard)
        composer = _read_web("src/patches/mobile_bridge/composer.js")
        self.assertIn("function findComposer(", composer)
        self.assertIn('[role="textbox"]', composer)
        config = _read_web("src/patches/mobile_bridge/config.js")
        self.assertIn("__agMobileBridge", config)
        self.assertIn("__installed", config)
        self.assertIn("function getAndroid(", config)
        self.assertIn("function getNativeToken(", config)
        # Trimmed config: no share/extra-keys/preview state or helpers
        # (assert on code forms — the header comment names the dropped
        # #37 helpers, so bare names would false-positive).
        self.assertNotIn("var PREVIEW_PRESETS", config)
        self.assertNotIn("function triggerLocalPreview(", config)
        self.assertNotIn("function triggerRemotePortal(", config)
        self.assertNotIn("function getExtraKeysState(", config)
        self.assertNotIn("pendingShare:", config)
        # PR #27 (Voice Mode) added the voice state keys to this config;
        # they are expected now, not a paste-slice leak.
        self.assertIn("voiceDeliveries:", config)
        self.assertIn("voiceServiceActive:", config)
        self.assertIn("activeVoiceSockets:", config)
        public_api = _read_web("src/patches/mobile_bridge/public-api.js")
        self.assertIn("__agDeliverPastedImage = deliverPastedImage;", public_api)
        self.assertIn("installClipboardImageInterceptor();", public_api)
        self.assertIn("installFocusTracking();", public_api)
        self.assertIn("pasteImageFromClipboard: pasteImageFromNativeClipboard,", public_api)

    def test_generated_bundle_carry_markers_voice_present_share_absent(self):
        bundle = _read_web("generated/patches/mobile_bridge.js")
        self.assertIn("__agDeliverPastedImage", bundle)
        self.assertIn("installClipboardImageInterceptor", bundle)
        self.assertIn("pasteImageFromNativeClipboard", bundle)
        self.assertIn("function findComposer(", bundle)
        self.assertIn('[data-media-drop-scope]', bundle)
        # PR #27 (Voice Mode) landed after this slice: the voice wiring
        # is expected in the bundle now. What must still be absent is
        # the share/controls/preview/portal wiring (code-form asserts —
        # header comments name the dropped functions, so assert on the
        # call form, which comments do not contain).
        self.assertIn("installVoiceWebSocketHook();", bundle)
        self.assertIn("installMicTrackObserver();", bundle)
        self.assertIn("__agDeliverVoiceText", bundle)
        self.assertNotIn("mountQuickControls();", bundle)
        self.assertNotIn("dispatchExtraKey(", bundle)
        self.assertNotIn("openLocalPreview(", bundle)
        self.assertNotIn("openRemotePortal(", bundle)
        self.assertNotIn("function deliverSharedPayload(", bundle)
        self.assertNotIn("function mountQuickControls(", bundle)

    def test_manifest_and_index_wiring(self):
        manifest = _read_web("src.manifest")
        self.assertIn("bundle iife patches/mobile_bridge.js", manifest)
        self.assertIn("src/patches/mobile_bridge/config.js", manifest)
        self.assertIn("src/patches/mobile_bridge/composer.js", manifest)
        self.assertIn("src/patches/mobile_bridge/clipboard_image.js", manifest)
        self.assertIn("src/patches/mobile_bridge/public-api.js", manifest)
        # Clipboard subset + voice (PR #27) fragments; no
        # controls/share/extra_keys fragments.
        self.assertIn("mobile_bridge/voice.js", manifest)
        self.assertLess(manifest.index("mobile_bridge/voice.js"),
                        manifest.index("mobile_bridge/clipboard_image.js"))
        self.assertNotIn("mobile_bridge/controls.js", manifest)
        self.assertNotIn("mobile_bridge/share.js", manifest)
        self.assertNotIn("mobile_bridge/extra_keys.js", manifest)
        index = _read_web("index.html")
        self.assertIn('src="./generated/patches/mobile_bridge.js"', index)
        theme_pos = index.index('src="./generated/patches/theme_sync.js"')
        bridge_pos = index.index('src="./generated/patches/mobile_bridge.js"')
        core_pos = index.index('src="./generated/bridge.core.js"')
        self.assertLess(theme_pos, bridge_pos,
                        "mobile_bridge.js must load after theme_sync.js")
        self.assertLess(bridge_pos, core_pos,
                        "mobile_bridge.js must load before bridge.core.js")

    def test_selftest_wiring(self):
        selftest = _read_web("tests/selftest.sh")
        self.assertIn("generated/patches/mobile_bridge.js", selftest)
        self.assertIn('src="./generated/patches/mobile_bridge.js"', selftest)
        self.assertIn("test_clipboard_paste.py", selftest)

    def test_java_markers(self):
        webview = _read_app("ui/webview/AgyWebView.java")
        self.assertIn("class AgyWebView extends WebView", webview)
        self.assertIn("commitContent", webview)
        self.assertIn("setOnReceiveContentListener", webview)
        self.assertIn("contentMimeTypes", webview)
        reader = _read_app("ui/extra/ClipboardImageReader.java")
        self.assertIn("MAX_IMAGE_BYTES = 12 * 1024 * 1024", reader)
        self.assertIn("refusing private app file URI", reader)
        self.assertIn("private static String sanitizeFileName(", reader)
        # No Share Sheet dependency: the import form would only appear if
        # the file still called the #37 class (the header comment names it,
        # so assert on the import, which comments do not contain).
        self.assertNotIn("SharePayloadExtractor;", reader)
        factory = _read_app("ui/webview/WebViewFactory.java")
        self.assertIn("new AgyWebView(context)", factory)
        self.assertNotIn("new WebView(context)", factory)
        bridge = _read_app("bridge/AndroidBridge.java")
        self.assertIn("public boolean hasClipboardImage()", bridge)
        self.assertIn("public String readClipboardImage(String token)", bridge)
        self.assertIn("ClipboardImageReader.hasClipboardImage(appContext)", bridge)
        self.assertIn("ClipboardImageReader.readClipboardImageJson(appContext)", bridge)


if __name__ == "__main__":
    unittest.main(verbosity=2)
