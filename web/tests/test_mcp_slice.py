#!/usr/bin/env python3
"""Tests for the MCP slice A (refresh #42 / PR #28): browser automation + torch.

Ports upstream PR #37's gateway surface onto the fork's 2.35.2 base,
slice A only — no MCP server (slice B: agy-mcp-android, seeding,
skills), no daemon executor (slice C), no /swarm, no Share Sheet,
no Extra-Keys, no Local Preview, no Remote Portal.

What lands:
  * NEW WebBrowserAutomationHandler: offscreen WebView automation
    backing the `android_browser_automate` tool's 8 actions
    (navigate, eval, click, type, get_text, screenshot,
    console_logs, close). 814 lines, verbatim from #37 @ 4b233c8.
  * GatewayDispatcher: +7 lines / 5 hunks (handler field + ctor
    init, `case "browser_auto"`, `case "torch"`, close() in
    releaseResources() — first, before wakelocks and the voice stop).
    Three-way merge: the fork's approvals (subagent_notify,
    approval_poll) and voice (voice_service) cases are preserved.
  * DeviceHandler.handleTorch (+24 lines, verbatim; fork file was
    byte-identical to #37 base): parses `enabled` / `state`
    (on/off/1/0/true/false) and calls the pre-existing
    TorchReceiver.setTorchMode. No new torch implementation.
    CAMERA permission + receiver registration already in the fork
    manifest.

Security notes (asserted where statically checkable; see PR body):
  * The gateway binds loopback-only (127.0.0.1:45160) and has NO
    token/header auth anywhere — the loopback bind is the sole
    boundary and any on-device app can reach it.
  * WebBrowserAutomationHandler has zero cookie-isolation code
    (no Cookie/CookieManager) — the offscreen WebView shares the
    app-wide cookie store by Android platform default (inference,
    NOT device-proven; needs the on-device check in the PR body).

Checks:
  1. New handler file exists with all 8 actions + guards.
  2. Dispatcher + DeviceHandler carry the slice-A hunks, with
     approvals/voice wiring intact and the release order right.
  3. TorchReceiver + manifest prerequisites pre-exist.
  4. Gateway is loopback-only (bind assertion) with no auth header.
  5. No mobile_bridge.js / web changes (MCP adds no JS).
  6. Slice B/C surface is absent (negative control for scope).
  7. Negative control: the same marker checks fail against main
     (pre-slice) file contents, so the suite is not vacuous.
  8. selftest.sh drives this suite (+ env/tests/test_mcp_android.py).

Run: python3 web/tests/test_mcp_slice.py
(also driven by web/tests/selftest.sh)
"""

import os
import subprocess
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
WEB = os.path.join(ROOT, "web")
APP = os.path.join(ROOT, "app", "src", "main", "java", "com", "agy")
ENV = os.path.join(ROOT, "env")

# Pre-slice base: main @ 0ac1140 (PR #27 merged, before PR #28). The
# negative control pins this SHA instead of the moving `main` branch:
# once PR #28 merges, `main` itself contains the slice, so comparing
# against `main` would fail forever. Same pattern as
# test_rich_approvals.py (pins 1e115d5) and test_voice_mode.py
# (pins 4ccc3c5).
PRE_SLICE_BASE = "0ac11406b145b36aee02245ef6db1cf4bc2196ee"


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


class McpSliceATest(unittest.TestCase):
    def test_browser_automation_handler_actions(self):
        handler = _read_app("gateway/handlers/WebBrowserAutomationHandler.java")
        self.assertIn("public final class WebBrowserAutomationHandler", handler)
        self.assertIn("public JSONObject handle(JSONObject payload)", handler)
        self.assertIn("public void close()", handler)
        for action in ("navigate", "eval", "click", "type", "get_text",
                       "screenshot", "console_logs", "close"):
            self.assertIn('case "%s":' % action, handler)
        for method in ("handleNavigate", "handleEval", "handleClick",
                       "handleType", "handleGetText", "handleScreenshot",
                       "handleConsoleLogs", "handleClose"):
            self.assertIn("private JSONObject %s(" % method, handler)
        self.assertIn("new WebView(appContext)", handler)
        # 814 lines verbatim from #37 @ 4b233c8.
        self.assertEqual(len(handler.splitlines()), 814)

    def test_browser_automation_handler_guards(self):
        handler = _read_app("gateway/handlers/WebBrowserAutomationHandler.java")
        # Strict http/https allowlist, enforced on navigate + redirects.
        self.assertIn("static boolean isAllowedUrl(String url)", handler)
        self.assertIn('"http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)',
                      handler)
        self.assertIn("invalid or disallowed url (only http/https allowed)", handler)
        # No JS bridge into Android code: the only occurrence of the
        # name is the doc comment stating there are zero bindings.
        self.assertNotIn("addJavascriptInterface", handler)
        self.assertIn("Zero {@code @JavascriptInterface} bindings", handler)
        self.assertEqual(handler.count("AndroidBridge"), 1)
        self.assertIn("(no AndroidBridge)", handler)
        # Hardened WebView settings.
        self.assertIn("setJavaScriptEnabled(true)", handler)
        self.assertIn("setAllowFileAccess(false)", handler)
        self.assertIn("setGeolocationEnabled(false)", handler)
        self.assertIn("setSaveFormData(false)", handler)
        # Screenshot paths confined via PathSafety.
        self.assertIn("PathSafety.isInside", handler)
        self.assertIn("resolveScreenshotFile", handler)
        # Zero cookie-isolation code: the offscreen WebView shares the
        # app-wide cookie store by Android platform default (see the
        # PR body — inference, needs on-device verification).
        self.assertNotIn("Cookie", handler)
        self.assertNotIn("CookieManager", handler)

    def test_gateway_dispatcher_wiring(self):
        disp = _read_app("gateway/GatewayDispatcher.java")
        self.assertIn("private final WebBrowserAutomationHandler "
                      "webBrowserAutomationHandler;", disp)
        self.assertIn("this.webBrowserAutomationHandler = "
                      "new WebBrowserAutomationHandler(context);", disp)
        self.assertIn('case "browser_auto":', disp)
        self.assertIn("return webBrowserAutomationHandler.handle(payload);", disp)
        self.assertIn('case "torch":', disp)
        self.assertIn("return deviceHandler.handleTorch(payload);", disp)
        # Release order (assessment §7.2): close the browser handler
        # first, then wakelocks, then stop voice if active.
        self.assertLess(disp.index("webBrowserAutomationHandler.close();"),
                        disp.index("powerHandler.releaseAll();"))
        self.assertLess(disp.index("powerHandler.releaseAll();"),
                        disp.index("VoiceForegroundService.stop(appContext);"))
        # Approvals (PR #26) + voice (PR #27) cases still intact.
        self.assertIn('case "approval_poll":', disp)
        self.assertIn('case "subagent_notify":', disp)
        self.assertIn('case "voice_service":', disp)
        self.assertIn('case "clipboard":', disp)
        self.assertIn('case "system_info":', disp)

    def test_device_handler_torch(self):
        handler = _read_app("gateway/handlers/DeviceHandler.java")
        self.assertIn("public JSONObject handleTorch(JSONObject payload)", handler)
        self.assertIn('payload.optBoolean("enabled", true)', handler)
        self.assertIn('payload.has("state")', handler)
        self.assertIn("com.agy.runtime.TorchReceiver.setTorchMode(context, enabled)",
                      handler)
        self.assertIn('resp.put("enabled", enabled);', handler)
        # Pre-existing handlers untouched.
        self.assertIn("public JSONObject handleSystemInfo()", handler)
        self.assertIn("public JSONObject handleVibrate(JSONObject payload)", handler)
        self.assertIn("public JSONObject handleToast(JSONObject payload)", handler)

    def test_torch_receiver_and_manifest_prerequisites(self):
        recv = _read_app("runtime/TorchReceiver.java")
        self.assertIn("public static void setTorchMode(Context context, boolean enabled)",
                      recv)
        self.assertIn("camManager.setTorchMode(id, enabled)", recv)
        self.assertIn('"com.agy.ACTION_TORCH"', recv)
        manifest = _read_root("app/src/main/AndroidManifest.xml")
        self.assertIn("android.permission.CAMERA", manifest)
        self.assertIn("com.agy.runtime.TorchReceiver", manifest)

    def test_gateway_loopback_only_no_auth(self):
        server = _read_app("gateway/SystemGatewayServer.java")
        self.assertIn('InetAddress.getByName("127.0.0.1")', server)
        self.assertIn("DEFAULT_PORT = 45160", server)
        self.assertNotIn('getByName("0.0.0.0")', server)
        # No token/header auth anywhere on the gateway: the loopback
        # bind is the sole boundary (see PR body security section).
        self.assertNotIn("Authorization", server)
        self.assertNotIn("getHeader(", server)

    def test_no_web_or_bundle_changes(self):
        # MCP adds no mobile_bridge.js code and touches no web file.
        with open(os.path.join(WEB, "generated", "patches", "mobile_bridge.js"),
                  encoding="utf-8", errors="ignore") as f:
            bundle = f.read()
        self.assertNotIn("browser_auto", bundle)
        self.assertNotIn("agy-mcp", bundle)
        self.assertNotIn("WebBrowserAutomationHandler", bundle)
        manifest = _read_root("web/src.manifest")
        self.assertNotIn("browser_auto", manifest)
        self.assertNotIn("mcp", manifest)

    def test_slice_b_c_surface_absent(self):
        # Slice B (MCP server + seeding + skills) and slice C (daemon
        # executor) must NOT have leaked into this slice.
        self.assertFalse(os.path.exists(
            os.path.join(ENV, "overlay", "bin", "agy-mcp-android")))
        self.assertFalse(os.path.exists(
            os.path.join(ENV, "tests", "test_executor.py")))
        seeder = _read_app("runtime/OnboardingSeeder.java")
        self.assertNotIn("seedMcpConfigs", seeder)
        self.assertNotIn("mcp_config.json", seeder)
        self.assertFalse(os.path.exists(
            os.path.join(ROOT, "modules", "core", "seed", "skills", "android-device")))
        self.assertFalse(os.path.exists(
            os.path.join(ENV, "overlay", "etc", "antigravity", "skills", "android-device")))

    def test_prism_notice_intact(self):
        notice = _read_root("web/src/patches/prism/NOTICE-PRISM.md")
        self.assertIn("GPL-3.0", notice)

    def test_selftest_wiring(self):
        selftest = _read_root("web/tests/selftest.sh")
        self.assertIn("test_mcp_slice.py", selftest)
        self.assertIn("env/tests/test_mcp_android.py", selftest)

    def test_negative_control_base_lacks_slice(self):
        """The suite must fail on a tree without the slice (pre-slice base).

        The handler file does not exist at the pre-slice base and the
        dispatcher / DeviceHandler carry no browser_auto / torch.
        """
        self.assertIsNone(_git_show_base(
            "app/src/main/java/com/agy/gateway/handlers/WebBrowserAutomationHandler.java"))
        main_disp = _git_show_base(
            "app/src/main/java/com/agy/gateway/GatewayDispatcher.java")
        self.assertIsNotNone(main_disp)
        self.assertNotIn("browser_auto", main_disp)
        self.assertNotIn("WebBrowserAutomationHandler", main_disp)
        self.assertNotIn('"torch"', main_disp)
        main_handler = _git_show_base(
            "app/src/main/java/com/agy/gateway/handlers/DeviceHandler.java")
        self.assertIsNotNone(main_handler)
        self.assertNotIn("handleTorch", main_handler)
        self.assertNotIn("TorchReceiver", main_handler)


if __name__ == "__main__":
    unittest.main(verbosity=2)
