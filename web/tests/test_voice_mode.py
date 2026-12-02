#!/usr/bin/env python3
"""Tests for the Voice Mode slice (refresh #42 Slice 5 / PR #27).

Ports upstream PR #37's Voice Mode onto the fork's 2.35.2 base,
voice-only — no /swarm, no MCP, no clipboard paste (merged PR #25),
no Rich Approvals (merged PR #26), no Share Sheet, no Extra-Keys,
no Local Preview, no Remote Portal.

What lands:
  * NEW VoiceForegroundService: foreground service
    (foregroundServiceType="microphone", agy_voice channel), AudioManager
    focus/routing, partial wake lock, Mute/Unmute + Stop Voice
    notification actions; static handleCommand / getStatusJson /
    isActive / stop; gateway command voice_service + GET
    /gateway/voice/status.
  * NEW VoiceDictationController: native Android SpeechRecognizer
    dictation fallback with RecognizerIntent activity fallback.
  * NEW web/src/patches/mobile_bridge/voice.js: /voice/ws WebSocket
    lifecycle hook + native voice-service/dictation bridge.
  * AgyWebChromeClient: onPermissionRequest — deny non-TrustedCoreOrigin
    / non-audio; grant RESOURCE_AUDIO_CAPTURE if RECORD_AUDIO held,
    else hold pending the runtime permission result.
  * WebViewHost: new ctor with AudioPermissionCallback; passthroughs.
  * MainActivity: AudioPermissionCallback impl, REQUEST_RECORD_AUDIO =
    1003, voiceDictation + voiceServiceStateListener, onWebUiReady().
  * AndroidBridge: voice methods only (start/stopVoiceService,
    setVoiceMuted, isVoiceServiceActive/Muted, start/stopVoiceDictation,
    isVoiceDictating) + onUiReady() now calls act.onWebUiReady().
  * AppHtmlInjector CSP: new media-src + data:/blob: in connect-src.
  * SystemGatewayServer: GET /gateway/voice/status (3 lines).
  * GatewayDispatcher: voice_service case + stop-on-release.
  * AndroidManifest: RECORD_AUDIO + MODIFY_AUDIO_SETTINGS, service entry.
  * config.js voice state keys; public-api.js voice wiring only.

Two investigation claims were DISPROVEN while porting (see the PR body):
  * fetch-rewrite.js has NO voice-health change in #37: the file at the
    pinned head 4b233c8 is byte-identical to base b315e3c, and
    isVoiceHealthUrl / fetchVoiceHealthWithRetry exist nowhere in #37's
    fetch-rewrite.js or generated bridge.core.js. The 2.35.2 core bundle
    already polls /voice/health (503 retry, 60x) and opens /voice/ws, so
    the Live Voice trigger lives in the core, not in a fork patch.
    fetch-rewrite.js is therefore UNTOUCHED by this slice (asserted).
  * AppHtmlInjector's script-src / worker-src do NOT gain data: in #37
    (the investigation's +5/-3 claim overstates it). Only media-src is
    new and connect-src gains data:/blob: (+ loopback, which the fork's
    #42 CSP already had). Asserted exactly.

Excluded (asserted absent below):
  * controls.js / Quick Controls dictation button — dictation is plumbed
    (bridge + controller + JS delivery) but has NO UI trigger in this
    slice; the working path is the core UI's Live Voice button ->
    /voice/ws -> voice.js -> VoiceForegroundService.
  * deliverSharedPayload (share.js) — voice.js guards the call with
    typeof; with no composer it returns no_composer, never throws.
  * AGENTS.md seed docs — the #37 voice prose is inseparable from
    MCP/share/extra-keys/swarm text; skipped entirely, noted in PR body.
  * browser_auto / torch gateway cases (torch cannot compile: the fork's
    DeviceHandler has no handleTorch) — both landed later as refresh
    #42 MCP slice A / PR #28; the dispatcher assertions are flipped
    in test_gateway_voice_wiring, while the bundle/server assertions
    below stay valid (MCP adds no mobile_bridge.js code and doesn't
    touch SystemGatewayServer).

Checks:
  1. New files exist with their key markers; javap-level method checks
     live in the PR body (javac + javap run by hand, JDK 17).
  2. Modified files carry the voice hunks (and only those hunks where
     #37 mixed slices — see the absence checks).
  3. CSP additions present and nothing else widened.
  4. Permission flow + no-voice-by-default (no auto-start on boot/load).
  5. Voice/share/MCP wiring absent from the built mobile_bridge.js
     (only comments + the typeof-guarded share fallback).
  6. Negative control: the same marker checks fail against main
     (pre-slice) file contents, so the suite is not vacuous.
  7. selftest.sh drives this suite.

Run: python3 web/tests/test_voice_mode.py
(also driven by web/tests/selftest.sh; JS behaviour in test_voice_mode.mjs)
"""

import os
import subprocess
import sys
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
WEB = os.path.join(ROOT, "web")
APP = os.path.join(ROOT, "app", "src", "main", "java", "com", "agy")

# Pre-slice base: main @ 4ccc3c5 (PRs #23+#24+#25+#26 merged, before
# PR #27). The negative control pins this SHA instead of the moving
# `main` branch: once this slice merges, `main` itself contains it, so
# comparing against `main` would fail forever. Same pattern as
# test_rich_approvals.py (which pins 1e115d5, the pre-approvals base).
PRE_SLICE_BASE = "4ccc3c5c517b19d717110009e1592a93a54fbcb9"


def _read_app(rel):
    with open(os.path.join(APP, rel), encoding="utf-8", errors="ignore") as f:
        return f.read()


def _read_root(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8", errors="ignore") as f:
        return f.read()


def _git_show_base(rel):
    """File contents at the pre-slice base; None if absent there."""
    proc = subprocess.run(
        ["git", "show", "%s:%s" % (PRE_SLICE_BASE, rel)],
        cwd=ROOT, capture_output=True, text=True,
    )
    return proc.stdout if proc.returncode == 0 else None


class VoiceModeTest(unittest.TestCase):
    def test_voice_foreground_service(self):
        svc = _read_app("core/VoiceForegroundService.java")
        self.assertIn("public final class VoiceForegroundService extends Service", svc)
        self.assertIn("CHANNEL_VOICE = \"agy_voice\"", svc)
        self.assertIn("NOTIFICATION_ID = 1002", svc)
        self.assertIn("ACTION_VOICE_START = \"com.agy.ACTION_VOICE_START\"", svc)
        self.assertIn("ACTION_VOICE_STOP = \"com.agy.ACTION_VOICE_STOP\"", svc)
        self.assertIn("ACTION_VOICE_TOGGLE_MUTE", svc)
        self.assertIn("ACTION_VOICE_SET_MUTE", svc)
        self.assertIn("public static JSONObject handleCommand(Context context, JSONObject payload)", svc)
        self.assertIn("public static JSONObject getStatusJson()", svc)
        self.assertIn("public static boolean isActive()", svc)
        self.assertIn("public static boolean isMuted()", svc)
        self.assertIn("public static void start(Context context", svc)
        self.assertIn("public static void stop(Context context)", svc)
        self.assertIn("public static void setMuted(Context context, boolean mute)", svc)
        self.assertIn("public static void toggleMute(Context context)", svc)
        self.assertIn("public interface StateListener", svc)
        self.assertIn("FOREGROUND_SERVICE_TYPE_MICROPHONE", svc)
        self.assertIn("requestAudioFocus", svc)
        self.assertIn("MODE_IN_COMMUNICATION", svc)
        self.assertIn("setMicrophoneMute", svc)
        self.assertIn("PARTIAL_WAKE_LOCK", svc)
        self.assertIn("\"agy::voice\"", svc)
        self.assertIn("\"Mute\"", svc)
        self.assertIn("\"Unmute\"", svc)
        self.assertIn("\"Stop Voice\"", svc)
        self.assertIn("START_NOT_STICKY", svc)
        # Depends on PR #26's CoreEventWatcher for the event journal.
        self.assertIn("CoreEventWatcher.appendEventLine", svc)
        self.assertIn("PERMISSION_INTERNAL_BROADCAST", svc)
        # Voice actions are the only ones handled here.
        self.assertNotIn("ApprovalActionReceiver", svc)
        self.assertNotIn("WebBrowserAutomationHandler", svc)

    def test_voice_dictation_controller(self):
        ctl = _read_app("ui/extra/VoiceDictationController.java")
        self.assertIn("public final class VoiceDictationController", ctl)
        self.assertIn("SpeechRecognizer", ctl)
        self.assertIn("RecognizerIntent.ACTION_RECOGNIZE_SPEECH", ctl)
        self.assertIn("REQUEST_VOICE_DICTATION = 2003", ctl)
        self.assertIn("REQUEST_RECORD_AUDIO_DICTATION = 1004", ctl)
        self.assertIn("public boolean start()", ctl)
        self.assertIn("public boolean stop()", ctl)
        self.assertIn("public boolean isListening()", ctl)
        self.assertIn("public void destroy()", ctl)
        self.assertIn("public boolean handleActivityResult(", ctl)
        self.assertIn("public void onRecordAudioPermissionResult(boolean granted)", ctl)
        self.assertIn("LANGUAGE_MODEL_FREE_FORM", ctl)
        self.assertIn("EXTRA_PARTIAL_RESULTS", ctl)
        self.assertIn("\"permission_denied\"", ctl)
        self.assertIn("\"unavailable\"", ctl)
        # Pure Android SDK: no dependency on any other slice.
        self.assertNotIn("import com.agy.", ctl)

    def test_chrome_client_permission_flow(self):
        client = _read_app("ui/webview/AgyWebChromeClient.java")
        self.assertIn("public void onPermissionRequest(PermissionRequest request)", client)
        self.assertIn("public interface AudioPermissionCallback", client)
        self.assertIn("TrustedCoreOrigin.matches(origin, bridge.getEnginePort())", client)
        self.assertIn("PermissionRequest.RESOURCE_AUDIO_CAPTURE", client)
        self.assertIn("private PermissionRequest pendingAudioPermissionRequest;", client)
        self.assertIn("public void onRecordAudioPermissionResult(boolean granted)", client)
        self.assertIn("public void cancelPendingPermissions()", client)
        self.assertIn("public void onPermissionRequestCanceled(PermissionRequest request)", client)
        self.assertIn("denying WebView permission request from untrusted origin", client)
        self.assertIn("denying non-audio WebView permission request", client)
        self.assertIn("holding WebView audio permission request until runtime RECORD_AUDIO result", client)
        self.assertIn("Manifest.permission.RECORD_AUDIO", client)
        # Old 2-arg ctors delegate to the new 5-arg ctor.
        self.assertIn("public AgyWebChromeClient(Context context, AndroidBridge bridge,", client)
        self.assertIn("this(null, null, popupHandler, fileChooserCallback, null);", client)
        self.assertIn("this(null, null, popupHandler, null, null);", client)

    def test_webview_host_passthrough(self):
        host = _read_app("ui/webview/WebViewHost.java")
        self.assertIn("private final AgyWebChromeClient chromeClient;", host)
        self.assertIn("AgyWebChromeClient.AudioPermissionCallback audioPermissionCallback", host)
        self.assertIn("public void onRecordAudioPermissionResult(boolean granted)", host)
        self.assertIn("chromeClient.onRecordAudioPermissionResult(granted);", host)
        self.assertIn("public void cancelPendingPermissions()", host)
        self.assertIn("chromeClient.cancelPendingPermissions();", host)
        self.assertIn("this(context, theme, oauth, bridge, fileChooserCallback, null);", host)

    def test_main_activity_voice_wiring(self):
        act = _read_app("ui/MainActivity.java")
        self.assertIn("AgyWebChromeClient.AudioPermissionCallback", act)
        self.assertIn("private static final int REQUEST_RECORD_AUDIO = 1003;", act)
        self.assertIn("private VoiceDictationController voiceDictation;", act)
        self.assertIn("private VoiceForegroundService.StateListener voiceServiceStateListener;", act)
        self.assertIn("new WebViewHost(this, themeManager, oauthManager, androidBridge, this, this);", act)
        self.assertIn("public void onWebUiReady()", act)
        self.assertIn("VoiceForegroundService.isActive()", act)
        self.assertIn("public boolean startVoiceDictation()", act)
        self.assertIn("public boolean stopVoiceDictation()", act)
        self.assertIn("public boolean isVoiceDictating()", act)
        self.assertIn("private void deliverVoiceTextToJs(String text, boolean isFinal)", act)
        self.assertIn("window.__agDeliverVoiceText", act)
        self.assertIn("private void notifyVoiceDictationStateChanged(", act)
        self.assertIn("window.__agVoiceDictationStateChanged", act)
        self.assertIn("public void notifyVoiceServiceStateChanged(", act)
        self.assertIn("window.__agVoiceServiceStateChanged", act)
        self.assertIn("public void requestRecordAudioPermission()", act)
        self.assertIn("requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO}, REQUEST_RECORD_AUDIO);", act)
        self.assertIn("voiceDictation.destroy();", act)
        self.assertIn("VoiceForegroundService.setStateListener(null);", act)
        self.assertIn("voiceServiceStateListener = null;", act)
        self.assertIn("webViewHost.cancelPendingPermissions();", act)
        self.assertIn("voiceDictation.handleActivityResult(requestCode, resultCode, data)", act)
        self.assertIn("VoiceDictationController.REQUEST_RECORD_AUDIO_DICTATION", act)
        self.assertIn("import org.json.JSONObject;", act)
        # Other #37 slices must NOT have leaked in: no extra-keys bar,
        # no share sheet, no local preview, no remote portal, no layout
        # change (the WebView stays a direct child of rootLayout).
        self.assertNotIn("ExtraKeysBarView", act)
        self.assertNotIn("LocalPreviewDialog", act)
        self.assertNotIn("ShareReceiverActivity", act)
        self.assertNotIn("EXTRA_SHARED_PAYLOAD", act)
        self.assertNotIn("pendingSharedPayload", act)
        self.assertNotIn("openRemotePortal", act)
        self.assertNotIn("contentColumn", act)
        self.assertNotIn("FileDownloader.clearPendingTask", act)
        self.assertIn("rootLayout.addView(webViewHost.getWebView(), ViewParams.full());", act)
        # No auto-start: MainActivity never starts the voice service.
        self.assertNotIn("VoiceForegroundService.start(", act)

    def test_android_bridge_voice_methods(self):
        bridge = _read_app("bridge/AndroidBridge.java")
        self.assertIn("import com.agy.core.VoiceForegroundService;", bridge)
        self.assertIn("public boolean startVoiceDictation(String token)", bridge)
        self.assertIn("public boolean stopVoiceDictation(String token)", bridge)
        self.assertIn("public boolean isVoiceDictating()", bridge)
        self.assertIn("public boolean startVoiceService(String token)", bridge)
        self.assertIn("public boolean stopVoiceService(String token)", bridge)
        self.assertIn("public boolean setVoiceMuted(String token, boolean muted)", bridge)
        self.assertIn("public boolean isVoiceServiceActive()", bridge)
        self.assertIn("public boolean isVoiceMuted()", bridge)
        self.assertIn("VoiceForegroundService.start(appContext);", bridge)
        self.assertIn("VoiceForegroundService.stop(appContext);", bridge)
        self.assertIn("VoiceForegroundService.setMuted(appContext, muted);", bridge)
        self.assertIn("act.onWebUiReady();", bridge)
        # Token-gated starts; getters report state only.
        self.assertIn("act.startVoiceDictation();", bridge)
        self.assertIn("act.stopVoiceDictation();", bridge)
        # Other #37 slices must NOT have leaked in.
        self.assertNotIn("ExtraKeysBarView", bridge)
        self.assertNotIn("LocalPreviewDialog", bridge)
        self.assertNotIn("openRemotePortal", bridge)
        self.assertNotIn("openLocalPreview", bridge)
        # Clipboard (PR #25) still intact.
        self.assertIn("hasClipboardImage", bridge)
        self.assertIn("readClipboardImage", bridge)

    def test_gateway_voice_wiring(self):
        disp = _read_app("gateway/GatewayDispatcher.java")
        self.assertIn("import com.agy.core.VoiceForegroundService;", disp)
        self.assertIn("case \"voice_service\":", disp)
        self.assertIn("return VoiceForegroundService.handleCommand(appContext, payload);", disp)
        self.assertIn("if (VoiceForegroundService.isActive()) {", disp)
        self.assertIn("VoiceForegroundService.stop(appContext);", disp)
        # MCP slice A landed later as PR #28 (browser_auto + torch),
        # so both cases are expected now in the dispatcher. The MCP
        # server itself (agy-mcp-android, seeding, skills) is slice B.
        self.assertIn("WebBrowserAutomationHandler", disp)
        self.assertIn("browser_auto", disp)
        self.assertIn("\"torch\"", disp)
        # Approvals (PR #26) still intact.
        self.assertIn("case \"approval_poll\":", disp)
        self.assertIn("case \"subagent_notify\":", disp)
        server = _read_app("gateway/SystemGatewayServer.java")
        self.assertIn("/gateway/voice/status", server)
        self.assertIn("VoiceForegroundService.getStatusJson()", server)
        self.assertNotIn("browser_auto", server)

    def test_manifest_voice(self):
        manifest = _read_root("app/src/main/AndroidManifest.xml")
        self.assertIn("android.permission.RECORD_AUDIO", manifest)
        self.assertIn("android.permission.MODIFY_AUDIO_SETTINGS", manifest)
        self.assertIn("com.agy.core.VoiceForegroundService", manifest)
        idx = manifest.index("com.agy.core.VoiceForegroundService")
        block = manifest[max(0, idx - 200):idx + 200]
        self.assertIn("android:exported=\"false\"", block)
        self.assertIn("android:foregroundServiceType=\"microphone\"", block)
        # Share Sheet activity belongs to a later slice.
        self.assertNotIn("ShareReceiverActivity", manifest)
        # Approvals receiver (PR #26) still present.
        self.assertIn("com.agy.core.ApprovalActionReceiver", manifest)

    def test_csp_voice_additions(self):
        injector = _read_app("ui/webview/AppHtmlInjector.java")
        self.assertIn("media-src 'self' https: data: blob:; ", injector)
        self.assertIn(
            "connect-src 'self' https: wss: http://localhost:* http://127.0.0.1:* "
            "ws://localhost:* ws://127.0.0.1:* data: blob:; ", injector)
        # Loopback from #42's CSP is preserved.
        self.assertIn("frame-src https: http://localhost:* http://127.0.0.1:* data: blob:; ", injector)
        # Fail-closed: script-src and worker-src did NOT gain data: in #37
        # (the investigation overstated this) — assert exactly that.
        self.assertIn("script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; ", injector)
        self.assertIn("worker-src 'self' blob:; object-src 'none'; base-uri 'self'", injector)
        self.assertIn("img-src 'self' https: http://localhost:* http://127.0.0.1:* data: blob:; ", injector)

    def test_fetch_rewrite_untouched(self):
        """The investigation's voice-health claim is disproven: #37's
        fetch-rewrite.js is byte-identical to base b315e3c, so this slice
        does not touch it. The 2.35.2 core bundle already polls
        /voice/health with a 503 retry (see test_core_bundle_has_voice)."""
        rewrite = _read_root("web/src/core/fetch-rewrite.js")
        self.assertNotIn("isVoiceHealthUrl", rewrite)
        self.assertNotIn("fetchVoiceHealthWithRetry", rewrite)
        self.assertNotIn("voice", rewrite)
        # #42's abort/stream-recovery half is preserved.
        self.assertIn("isAborted", rewrite)
        self.assertIn("wrapStreamingFetch", rewrite)

    def test_core_bundle_has_voice(self):
        """The Live Voice trigger lives in the 2.35.2 core bundle itself:
        it opens /voice/ws when the user starts Live Voice and polls
        /voice/health (503 retry) so the icon appears on cold boot."""
        with open(os.path.join(WEB, "main.js"), encoding="utf-8", errors="ignore") as f:
            main = f.read()
        self.assertIn("/voice/ws", main)
        self.assertIn("/voice/health", main)
        self.assertIn("jetski-voice-proto", main)

    def test_mobile_bridge_voice_bundle(self):
        manifest = _read_root("web/src.manifest")
        self.assertIn("src/patches/mobile_bridge/voice.js", manifest)
        # Fragment order matches #37 (voice before clipboard_image).
        self.assertLess(
            manifest.index("src/patches/mobile_bridge/voice.js"),
            manifest.index("src/patches/mobile_bridge/clipboard_image.js"))
        self.assertLess(
            manifest.index("src/patches/mobile_bridge/composer.js"),
            manifest.index("src/patches/mobile_bridge/voice.js"))
        with open(os.path.join(WEB, "generated", "patches", "mobile_bridge.js"),
                  encoding="utf-8", errors="ignore") as f:
            bundle = f.read()
        self.assertIn("isVoiceWebSocketUrl", bundle)
        self.assertIn("installVoiceWebSocketHook", bundle)
        self.assertIn("installMicTrackObserver", bundle)
        self.assertIn("__agDeliverVoiceText", bundle)
        self.assertIn("__agVoiceDictationStateChanged", bundle)
        self.assertIn("__agVoiceServiceStateChanged", bundle)
        self.assertIn("startVoiceDictation: startNativeVoiceDictation", bundle)
        self.assertIn("startVoiceService: startNativeVoiceService", bundle)
        self.assertIn("voiceServiceActive", bundle)
        self.assertIn("activeVoiceSockets", bundle)
        # Voice/share/MCP wiring must NOT be in the bundle as code: no
        # Quick Controls drawer, no share delivery function, no extra-key
        # dispatch, no MCP. (The names appear only in comments and in the
        # typeof-guarded share fallback — assert the definitions are absent.)
        self.assertNotIn("function mountQuickControls", bundle)
        self.assertNotIn("function deliverSharedPayload", bundle)
        self.assertNotIn("function dispatchExtraKey", bundle)
        self.assertNotIn("function triggerLocalPreview", bundle)
        self.assertNotIn("function triggerRemotePortal", bundle)
        self.assertNotIn("agy-mcp", bundle)
        self.assertNotIn("browser_auto", bundle)
        # The guarded fallback itself must be present (the PR #27 adaptation).
        self.assertIn("typeof deliverSharedPayload === 'function'", bundle)
        # Clipboard (PR #25) still intact.
        self.assertIn("__agDeliverPastedImage", bundle)
        voice = _read_root("web/src/patches/mobile_bridge/voice.js")
        self.assertIn("function isVoiceWebSocketUrl", voice)
        self.assertIn("function trackVoiceSocket", voice)
        self.assertIn("function installVoiceWebSocketHook", voice)
        self.assertIn("function installMicTrackObserver", voice)
        self.assertIn("function deliverVoiceText", voice)
        self.assertIn("function onVoiceServiceStateChanged", voice)
        self.assertIn("stopped_from_notification", voice)
        config = _read_root("web/src/patches/mobile_bridge/config.js")
        for key in ("voiceDeliveries: 0", "dictating: false", "voiceInterim: ''",
                    "voiceServiceActive: false", "voiceServiceMuted: false",
                    "activeVoiceSockets: []", "activeMicTracks: []"):
            self.assertIn(key, config)

    def test_no_voice_by_default(self):
        """Nothing starts the mic without an explicit user action: the
        service is started only from the /voice/ws hook (user taps Live
        Voice in the core UI), the bridge startVoiceService (token-gated,
        called by that hook), or the gateway voice_service command.
        No onCreate / onUiReady / boot path starts it."""
        bridge = _read_app("bridge/AndroidBridge.java")
        self.assertIn("VoiceForegroundService.start(appContext);", bridge)
        # onUiReady only notifies readiness; it never starts the service.
        on_ready = bridge[bridge.index("public void onUiReady"):]
        on_ready = on_ready[:on_ready.index("public void openDirectoryPicker")]
        self.assertNotIn("startVoiceService", on_ready)
        self.assertNotIn("VoiceForegroundService.start", on_ready)
        voice = _read_root("web/src/patches/mobile_bridge/voice.js")
        # startNativeVoiceService is invoked exactly once, from the
        # socket-open hook (the function definition itself has no ';').
        self.assertEqual(voice.count("startNativeVoiceService();"), 1)
        self.assertIn("if (state.activeVoiceSockets.length === 1) {\n      startNativeVoiceService();",
                      voice)
        # The service is never started from a service / activity lifecycle.
        svc = _read_app("core/CoreServerService.java")
        self.assertNotIn("VoiceForegroundService", svc)
        sup = _read_app("core/CoreProcessSupervisor.java")
        self.assertNotIn("VoiceForegroundService", sup)

    def test_prism_notice_intact(self):
        notice = _read_root("web/src/patches/prism/NOTICE-PRISM.md")
        self.assertIn("GPL-3.0", notice)

    def test_selftest_wiring(self):
        selftest = _read_root("web/tests/selftest.sh")
        self.assertIn("test_voice_mode.py", selftest)

    def test_negative_control_base_lacks_slice(self):
        """The suite must fail on a tree without the slice (pre-slice base)."""
        self.assertIsNone(
            _git_show_base("app/src/main/java/com/agy/core/VoiceForegroundService.java"))
        self.assertIsNone(
            _git_show_base("app/src/main/java/com/agy/ui/extra/VoiceDictationController.java"))
        self.assertIsNone(
            _git_show_base("web/src/patches/mobile_bridge/voice.js"))
        main_server = _git_show_base(
            "app/src/main/java/com/agy/gateway/SystemGatewayServer.java")
        self.assertIsNotNone(main_server)
        self.assertNotIn("/gateway/voice/status", main_server)
        self.assertNotIn("VoiceForegroundService", main_server)
        main_disp = _git_show_base(
            "app/src/main/java/com/agy/gateway/GatewayDispatcher.java")
        self.assertIsNotNone(main_disp)
        self.assertNotIn("voice_service", main_disp)
        self.assertNotIn("VoiceForegroundService", main_disp)
        main_manifest = _git_show_base("app/src/main/AndroidManifest.xml")
        self.assertIsNotNone(main_manifest)
        self.assertNotIn("RECORD_AUDIO", main_manifest)
        self.assertNotIn("VoiceForegroundService", main_manifest)
        main_client = _git_show_base(
            "app/src/main/java/com/agy/ui/webview/AgyWebChromeClient.java")
        self.assertIsNotNone(main_client)
        self.assertNotIn("onPermissionRequest", main_client)
        self.assertNotIn("AudioPermissionCallback", main_client)
        main_bridge = _git_show_base(
            "app/src/main/java/com/agy/bridge/AndroidBridge.java")
        self.assertIsNotNone(main_bridge)
        self.assertNotIn("startVoiceService", main_bridge)
        self.assertNotIn("onWebUiReady", main_bridge)
        main_bundle = _git_show_base("web/generated/patches/mobile_bridge.js")
        self.assertIsNotNone(main_bundle)
        self.assertNotIn("__agDeliverVoiceText", main_bundle)
        # The name appears in main's public-api.js header comment (it
        # describes what #37's file did), so assert the definition.
        self.assertNotIn("function installVoiceWebSocketHook", main_bundle)
        self.assertNotIn("function isVoiceWebSocketUrl", main_bundle)
        main_act = _git_show_base("app/src/main/java/com/agy/ui/MainActivity.java")
        self.assertIsNotNone(main_act)
        self.assertNotIn("voiceDictation", main_act)
        self.assertNotIn("REQUEST_RECORD_AUDIO", main_act)


if __name__ == "__main__":
    unittest.main(verbosity=2)
