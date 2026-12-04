#!/usr/bin/env python3
"""Tests for MCP slices A + B + C (refresh #42 / PR #28 + PR #29 + PR #30):
browser automation + torch, then the MCP server + seeding + skills,
then the daemon executor.

Ports upstream PR #37's gateway surface onto the fork's 2.35.2 base.
Slice A (PR #28) landed the gateway surface; slice B lands the server
itself so the core can discover and spawn it; slice C lands the daemon
executor so scheduled prompt-tasks execute real AI cascades instead of
posting a fallback notification:

What lands in slice B:
  * NEW env/overlay/bin/agy-mcp-android: stdio MCP server (13 tools),
    1,134 lines, verbatim from #37 @ 4b233c8. PR #35 adds a 14th tool,
    `quick_outline` (INK-Q/agy-fast @ 55160df, MIT, re-implemented in
    Python — see test_quick_outline_surface_present).
  * OnboardingSeeder 67 -> 304 lines, verbatim (fork file was
    byte-identical to #37 base): seedMcpConfigs (seeds ONLY
    android-device into filesDir/.gemini/antigravity-app/mcp_config.json
    + filesDir/.gemini/antigravity/mcp_config.json, non-destructive)
    + seedSkills (assets/runtime/seed/skills/**, overlay fallback).
  * 6 skill files (byte-identical twins): env/overlay/etc/antigravity/
    skills/android-{browser,daemon,device}/SKILL.md AND
    modules/core/seed/skills/android-{browser,daemon,device}/SKILL.md.
    android-browser is 40 lines, not 46: its §2 (Safe Localhost Live
    Preview via LocalPreviewDialog + Quick Controls, unported) is
    trimmed — PR #28's body promised this trim as a slice-B follow-up.
  * modules/core/bundle/pack_seed.py 38 -> 48 lines, verbatim:
    recursive os.walk copy, required for the skills to be in the
    seed bundle at all.
  * CoreEnvironment +3 lines (three-way merge; fork's selectShell
    refactor untouched): PREFIX, AGY_GATEWAY_PORT, AGY_CORE_STATE_FILE.
  * BusInstaller 41 -> 57 lines, verbatim: markScriptsExecutable
    chmods .sh/.py under the bus tree only. Optional generic infra,
    nothing to do with the MCP spawn path — included as a trivial
    clean take because it is part of the slice per the assessment §5.

What lands in slice C:
  * env/overlay/lib/daemon/executor.py 198 -> 402 lines, verbatim
    (fork file was byte-identical to #37 base): load_core_state
    (reads $HOME/logs/core.state.json), _build_ssl_context
    (loopback -> CERT_NONE, non-loopback -> default context),
    _connect_rpc_call (Connect-Protocol-Version: 1,
    x-codeium-csrf-token), execute_ai_prompt (StartCascade unless a
    conversation_id is given, then SendUserCascadeMessage),
    _build_task_env / _resolve_task_cwd (dynamic PREFIX/HOME — no
    more hardcoded /data/user/0/com.agy/files), and _run_task_worker
    routing prompt-only tasks to real ConnectRPC execution with an
    argv-list notification fallback (no shell interpolation).
  * env/overlay/bin/agy-daemon 577 -> 579 lines, verbatim (fork file
    was byte-identical to #37 base): the cmd_task_run_now --json
    ordering tweak (with --json, trigger first, then print the JSON
    status line alone — no human-readable line in machine output).
  * env/tests/test_executor.py (284 lines, 6 tests, verbatim):
    dynamic prefix/home, ConnectRPC Start+Send, conversation reuse,
    injection-safe fallback, shell commands with dynamic HOME/PREFIX.

Security notes (asserted where statically checkable; see PR body):
  * The gateway binds loopback-only (127.0.0.1:45160) and has NO
    token/header auth anywhere — the loopback bind is the sole
    boundary and any on-device app can reach it.
  * WebBrowserAutomationHandler has zero cookie-isolation code
    (no Cookie/CookieManager) — the offscreen WebView shares the
    app-wide cookie store by Android platform default (inference,
    NOT device-proven; needs the on-device check in the PR body).
  * The MCP server itself is stdio only (never listens on a socket);
    slice B makes the 13 tools reachable by the agent for the first
    time, with no per-tool approval gate. PR #35's `quick_outline`
    (14th tool) is read-only but inherits the same no-gate posture,
    so it enforces its own workspace boundary instead.

Checks:
  1. New handler file exists with all 8 actions + guards (slice A).
  2. Dispatcher + DeviceHandler carry the slice-A hunks, with
     approvals/voice wiring intact and the release order right.
  3. TorchReceiver + manifest prerequisites pre-exist.
  4. Gateway is loopback-only (bind assertion) with no auth header.
  5. No mobile_bridge.js / web changes (MCP adds no JS).
  6. Slice-B surface is PRESENT (server, seeder, skills, pack_seed,
     CoreEnvironment vars, BusInstaller); slice-C surface is PRESENT
     (executor ConnectRPC execution + daemon --json tweak +
     test_executor.py).
  7. Negative controls: the same marker checks fail against the
     pre-slice bases, so the suite is not vacuous.
  8. selftest.sh drives this suite (+ env/tests/test_mcp_android.py
     and env/tests/test_executor.py).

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
# Pre-slice-B base: main @ 47d6de3 (PR #28 merged, before PR #29).
PRE_SLICE_B_BASE = "47d6de31d54db1adf4d31a94f589baef19ce84bd"
# Pre-slice-C base: main @ da03cec (PR #29 merged, before PR #30).
PRE_SLICE_C_BASE = "da03cec5cccf8e0f1f0a8d4de4318c58047ea41d"


def _read_app(rel):
    with open(os.path.join(APP, rel), encoding="utf-8", errors="ignore") as f:
        return f.read()


def _read_root(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8", errors="ignore") as f:
        return f.read()


def _git_show_base(rel, base=PRE_SLICE_BASE):
    """File contents at the pre-slice base; None if absent there."""
    proc = subprocess.run(
        ["git", "show", "%s:%s" % (base, rel)],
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

    def test_slice_b_surface_present(self):
        # Slice B (MCP server + seeding + skills) is present.
        mcp = os.path.join(ENV, "overlay", "bin", "agy-mcp-android")
        self.assertTrue(os.path.isfile(mcp))
        with open(mcp, encoding="utf-8", errors="ignore") as f:
            server = f.read()
        # 1,134 lines verbatim from #37 @ 4b233c8, +787 lines for PR #35's
        # quick_outline (server is 1,921 lines after the slice).
        self.assertEqual(len(server.splitlines()), 1921)
        self.assertIn("#!/usr/bin/env python3", server)
        # stdio only: the server never listens on a socket.
        self.assertIn("def serve_stdio(", server)
        self.assertNotIn("socketserver", server)
        self.assertNotIn("HTTPServer", server)
        # All 14 tools declared (13 from slice B + quick_outline, PR #35).
        for tool in ("android_device_info", "android_notify",
                     "android_wait_approval", "android_subagent_notify",
                     "android_voice_service", "android_clipboard_get",
                     "android_clipboard_set", "android_toast",
                     "android_vibrate", "android_torch",
                     "android_shizuku_exec", "android_browser_automate",
                     "quick_outline",
                     "android_schedule_task"):
            self.assertIn('"%s"' % tool, server)
        # No auth anywhere on the gateway path (see PR body).
        self.assertNotIn("Authorization", server)
        # +x comes from the install-time pass, not the git mode:
        # EnvInstaller.prepareTree() runs FileModeUtil.recursiveSetExec
        # on $PREFIX/bin, and the shebang is rewritten the same way as
        # agy-daemon's identical shebang.
        installer = _read_app("install/EnvInstaller.java")
        self.assertIn("FileModeUtil.recursiveSetExec(new File(root, \"bin\"))",
                      installer)
        self.assertIn("TermuxShebangRewriter.rewrite(root, targetPrefix)",
                      installer)

    def test_quick_outline_surface_present(self):
        # PR #35: quick_outline in the MCP server + quick-outline skill
        # twins (INK-Q/agy-fast @ 55160df, MIT, re-implemented in Python).
        mcp = os.path.join(ENV, "overlay", "bin", "agy-mcp-android")
        with open(mcp, encoding="utf-8") as f:
            server = f.read()
        # Tool registration + handler + caps (40 files, 8500/8800 budget).
        self.assertIn('"quick_outline"', server)
        self.assertIn("def handle_quick_outline(", server)
        self.assertIn("QUICK_OUTLINE_MAX_FILES = 40", server)
        self.assertIn("QUICK_OUTLINE_DEFAULT_MAX_CHARS = 8500", server)
        self.assertIn("QUICK_OUTLINE_MAX_BYTES = 8800", server)
        self.assertIn('"quick_outline": handle_quick_outline', server)
        # Workspace boundary (fork addition; upstream's read path has
        # none — the boundary mirrors upstream apply-edits' helpers).
        for marker in ("def _resolve_outline_path(",
                       "def _is_git_internal_path(",
                       "def _is_within_dir(",
                       "def _canonicalize_outline_path(",
                       "refusing to read outside workspace",
                       "refusing to read Git internal metadata path (.git)"):
            self.assertIn(marker, server)
        # Extractors for the narrow language set + upstream attribution.
        for marker in ("def _extract_python_symbols(",
                       "def _extract_c_like_symbols(",
                       "def _extract_ts_js_symbols(",
                       "def _extract_markdown_symbols(",
                       "55160df9fc9ca47030f38f67d9c948fd1480025d",
                       "INK-Q/agy-fast"):
            self.assertIn(marker, server)
        # No other agy-fast tool sneaks in with this slice.
        for other in ("batch_search", "apply_edits", "read_slices",
                      "run_checks"):
            self.assertNotIn('"%s"' % other, server)
        # Skill twins: byte-identical, frontmatter, routing rule.
        for skill in ("quick-outline",):
            overlay = os.path.join(
                ENV, "overlay", "etc", "antigravity", "skills", skill,
                "SKILL.md")
            seed = os.path.join(
                ROOT, "modules", "core", "seed", "skills", skill, "SKILL.md")
            self.assertTrue(os.path.isfile(overlay), overlay)
            self.assertTrue(os.path.isfile(seed), seed)
            with open(overlay, encoding="utf-8") as f:
                overlay_text = f.read()
            with open(seed, encoding="utf-8") as f:
                seed_text = f.read()
            self.assertEqual(overlay_text, seed_text)
            self.assertTrue(overlay_text.startswith("---\n"))
            self.assertIn("name: quick-outline", overlay_text)
            self.assertIn("quick_outline", overlay_text)
            # Routing rule: outline first for unknown large files,
            # read_file directly for 1-2 small files / known ranges.
            self.assertIn("Unknown large file", overlay_text)
            self.assertIn("1–2 small files", overlay_text)
            # No toolSummary requirement (lazy calls only) and no
            # token/quota claims anywhere in the skill.
            self.assertIn("no `toolSummary` requirement", overlay_text)
            self.assertNotIn("token", overlay_text.lower())
            self.assertNotIn("quota", overlay_text.lower())
        # The seeder needs no change: seedSkills copies whole skill
        # dirs recursively (assets + overlay fallback), and pack_seed
        # is a generic recursive copy — verified by
        # TestPackSeedSkills in env/tests/test_mcp_android.py, which
        # now expects the quick-outline twin.

    def test_slice_b_seeder(self):
        seeder = _read_app("runtime/OnboardingSeeder.java")
        # 304 lines verbatim from #37 @ 4b233c8 (fork was == base).
        self.assertEqual(len(seeder.splitlines()), 304)
        self.assertIn("private static void seedMcpConfigs(", seeder)
        self.assertIn("private static void seedSkills(", seeder)
        self.assertIn('ANDROID_MCP_SERVER_KEY = "android-device"', seeder)
        # Seeds ONLY android-device; no chrome_devtools entry exists
        # at the pinned SHA (agy-mcp-browser was never ported).
        self.assertNotIn("chrome_devtools", seeder)
        self.assertNotIn("agy-mcp-browser", seeder)
        # Both seed targets: appData + sibling antigravity dir.
        self.assertIn('new File(appData, "mcp_config.json")', seeder)
        self.assertIn('new File(altDir, "mcp_config.json")', seeder)
        # Non-destructive: existing key returns early, invalid JSON
        # is left untouched.
        self.assertIn("mcpServers.has(ANDROID_MCP_SERVER_KEY)", seeder)
        self.assertIn("leaving invalid user mcp_config.json untouched", seeder)
        # Server command + env, skills from assets with overlay fallback.
        self.assertIn('new File(prefix, "bin/agy-mcp-android")', seeder)
        self.assertIn('envObj.put("HOME", homePath)', seeder)
        self.assertIn('envObj.put("PREFIX", prefixPath)', seeder)
        self.assertIn("RuntimePaths.SEED_ASSET", seeder)
        self.assertIn('"etc/antigravity/skills"', seeder)
        # seed() is called from CoreInstaller with the appData dir.
        core_installer = _read_app("runtime/CoreInstaller.java")
        self.assertIn("OnboardingSeeder.seed(ctx, rm.getAppDataDir(),",
                      core_installer)

    def test_slice_b_skills_both_trees(self):
        for skill in ("android-browser", "android-daemon", "android-device"):
            overlay = os.path.join(
                ENV, "overlay", "etc", "antigravity", "skills", skill,
                "SKILL.md")
            seed = os.path.join(
                ROOT, "modules", "core", "seed", "skills", skill, "SKILL.md")
            self.assertTrue(os.path.isfile(overlay), overlay)
            self.assertTrue(os.path.isfile(seed), seed)
            with open(overlay, encoding="utf-8") as f:
                overlay_text = f.read()
            with open(seed, encoding="utf-8") as f:
                seed_text = f.read()
            # Byte-identical twins.
            self.assertEqual(overlay_text, seed_text)
            self.assertTrue(overlay_text.startswith("---\n"))
            self.assertIn("name: %s" % skill, overlay_text)
        # android-browser is the TRIMMED twin (40 lines, not 46):
        # §2 documented the unported Local Preview UI.
        browser = os.path.join(
            ENV, "overlay", "etc", "antigravity", "skills",
            "android-browser", "SKILL.md")
        with open(browser, encoding="utf-8") as f:
            browser_text = f.read()
        self.assertEqual(len(browser_text.splitlines()), 40)
        self.assertNotIn("LocalPreviewDialog", browser_text)
        self.assertNotIn("Quick Controls", browser_text)
        self.assertNotIn("Live Localhost Preview", browser_text)
        self.assertNotIn("Safe Localhost Live Preview", browser_text)
        # The automation §1 (the MCP part) survives the trim.
        self.assertIn("android_browser_automate", browser_text)
        self.assertIn("Supported Actions", browser_text)
        # The other two twins are verbatim at their upstream counts.
        for skill, lines in (("android-daemon", 51), ("android-device", 67)):
            path = os.path.join(
                ENV, "overlay", "etc", "antigravity", "skills", skill,
                "SKILL.md")
            with open(path, encoding="utf-8") as f:
                self.assertEqual(len(f.read().splitlines()), lines)

    def test_slice_b_pack_seed_and_bus_installer(self):
        pack = _read_root("modules/core/bundle/pack_seed.py")
        # 48 lines verbatim from #37 @ 4b233c8 (fork was == base).
        self.assertEqual(len(pack.splitlines()), 48)
        self.assertIn("for root, dirs, filenames in os.walk(seed_dir):",
                      pack)
        self.assertNotIn("os.listdir(seed_dir)", pack)
        bus = _read_app("install/BusInstaller.java")
        # 57 lines verbatim from #37 @ 4b233c8 (fork was == base).
        self.assertEqual(len(bus.splitlines()), 57)
        self.assertIn("private static void markScriptsExecutable(File dir)",
                      bus)
        self.assertIn('name.endsWith(".sh") || name.endsWith(".py")', bus)
        self.assertIn("markScriptsExecutable(busDir);", bus)

    def test_slice_b_core_environment(self):
        env = _read_app("core/CoreEnvironment.java")
        self.assertIn('env.put("PREFIX", prefix.getAbsolutePath());', env)
        self.assertIn(
            'env.put("AGY_GATEWAY_PORT", String.valueOf('
            'com.agy.gateway.SystemGatewayServer.getActivePort()));', env)
        self.assertIn(
            'env.put("AGY_CORE_STATE_FILE", new File(files, '
            'CoreProcessSupervisor.CORE_STATE_REL_PATH).getAbsolutePath());',
            env)
        # The fork's selectShell refactor is preserved untouched.
        self.assertIn("static String selectShell(File runtimeBash)", env)
        self.assertIn('env.put("SHELL", selectShell(new File(bin, "bash")));',
                      env)
        # The three vars resolve against real fork symbols.
        self.assertIn("public static int getActivePort()",
                      _read_app("gateway/SystemGatewayServer.java"))
        self.assertIn('CORE_STATE_REL_PATH = "logs/core.state.json"',
                      _read_app("core/CoreProcessSupervisor.java"))

    def test_slice_c_surface_present(self):
        # Slice C (daemon executor) is present.
        test_path = os.path.join(ENV, "tests", "test_executor.py")
        self.assertTrue(os.path.isfile(test_path))
        with open(test_path, encoding="utf-8") as f:
            test_src = f.read()
        # 284 lines verbatim from #37 @ 4b233c8.
        self.assertEqual(len(test_src.splitlines()), 284)
        for method in ("test_no_hardcoded_com_agy_path_in_source",
                       "test_dynamic_prefix_home_and_app_id",
                       "test_connectrpc_ai_prompt_start_and_send",
                       "test_connectrpc_reuses_existing_conversation_id",
                       "test_prompt_quote_injection_safe_fallback_when_core_missing",
                       "test_shell_command_uses_dynamic_home_and_prefix"):
            self.assertIn("def %s(" % method, test_src)
        executor = _read_root("env/overlay/lib/daemon/executor.py")
        # 402 lines verbatim from #37 @ 4b233c8 (fork was == base).
        self.assertEqual(len(executor.splitlines()), 402)
        # ConnectRPC AI execution surface.
        self.assertIn("def load_core_state(", executor)
        self.assertIn("def _build_ssl_context(", executor)
        self.assertIn("def _connect_rpc_call(", executor)
        self.assertIn("def execute_ai_prompt(", executor)
        self.assertIn('LANGUAGE_SERVER_SERVICE = '
                      '"exa.language_server_pb.LanguageServerService"',
                      executor)
        self.assertIn('"StartCascade"', executor)
        self.assertIn('"SendUserCascadeMessage"', executor)
        self.assertIn('"Connect-Protocol-Version": "1"', executor)
        self.assertIn('"x-codeium-csrf-token"', executor)
        # Loopback SSL: CERT_NONE only for loopback hosts.
        self.assertIn("ctx.verify_mode = ssl.CERT_NONE", executor)
        self.assertIn("LOOPBACK_HOSTS", executor)
        # Dynamic PREFIX/HOME — no hardcoded app path left.
        self.assertNotIn("/data/user/0/com.agy/files", executor)
        self.assertIn("def _build_task_env(", executor)
        self.assertIn("def _resolve_task_cwd(", executor)
        # Prompt tasks dispatch via ConnectRPC; the fallback is an
        # argv-list notification, never a shell-interpolated string.
        self.assertIn("dispatched_cascade_id = execute_ai_prompt(", executor)
        self.assertIn('t["last_cascade_id"] = dispatched_cascade_id',
                      executor)
        self.assertIn("ConnectRPC unavailable", executor)
        # agy-daemon 579 lines verbatim from #37 @ 4b233c8 (fork was
        # == base): the run-now --json ordering tweak — with --json
        # the JSON status line is printed alone, after the trigger.
        daemon = _read_root("env/overlay/bin/agy-daemon")
        self.assertEqual(len(daemon.splitlines()), 579)
        self.assertIn(
            '    if getattr(args, "json", False):\n'
            '        execute_action_async(target_task)\n'
            '        print(json.dumps({"status": "triggered", '
            '"id": target_task["id"]}))\n'
            '    else:\n'
            '        print(f"[agy-daemon] Triggering immediate run for '
            'task [{target_task[\'id\']}]...")\n'
            '        execute_action_async(target_task)',
            daemon)
        # The daemon still imports the same executor names.
        self.assertIn("from daemon.executor import (", daemon)
        self.assertIn("execute_action_async,", daemon)

    def test_prism_notice_intact(self):
        notice = _read_root("web/src/patches/prism/NOTICE-PRISM.md")
        self.assertIn("GPL-3.0", notice)

    def test_selftest_wiring(self):
        selftest = _read_root("web/tests/selftest.sh")
        self.assertIn("test_mcp_slice.py", selftest)
        self.assertIn("env/tests/test_mcp_android.py", selftest)
        self.assertIn("env/tests/test_executor.py", selftest)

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

    def test_negative_control_base_lacks_slice_b(self):
        """The slice-B assertions must fail on the pre-slice-B base.

        At main @ 47d6de3 (PR #28 merged) there is no MCP server, no
        seedMcpConfigs/seedSkills, no skill trees, no pack_seed
        recursion, no CoreEnvironment MCP vars, and no
        markScriptsExecutable.
        """
        self.assertIsNone(_git_show_base(
            "env/overlay/bin/agy-mcp-android", PRE_SLICE_B_BASE))
        self.assertIsNone(_git_show_base(
            "env/overlay/etc/antigravity/skills/android-device/SKILL.md",
            PRE_SLICE_B_BASE))
        self.assertIsNone(_git_show_base(
            "modules/core/seed/skills/android-device/SKILL.md",
            PRE_SLICE_B_BASE))
        # PR #35's quick_outline + quick-outline skill are absent too.
        self.assertIsNone(_git_show_base(
            "env/overlay/etc/antigravity/skills/quick-outline/SKILL.md",
            PRE_SLICE_B_BASE))
        self.assertIsNone(_git_show_base(
            "modules/core/seed/skills/quick-outline/SKILL.md",
            PRE_SLICE_B_BASE))
        seeder = _git_show_base(
            "app/src/main/java/com/agy/runtime/OnboardingSeeder.java",
            PRE_SLICE_B_BASE)
        self.assertIsNotNone(seeder)
        self.assertNotIn("seedMcpConfigs", seeder)
        self.assertNotIn("seedSkills", seeder)
        self.assertNotIn("mcp_config.json", seeder)
        self.assertNotIn("android-device", seeder)
        pack = _git_show_base("modules/core/bundle/pack_seed.py",
                              PRE_SLICE_B_BASE)
        self.assertIsNotNone(pack)
        self.assertNotIn("os.walk(seed_dir)", pack)
        core_env = _git_show_base(
            "app/src/main/java/com/agy/core/CoreEnvironment.java",
            PRE_SLICE_B_BASE)
        self.assertIsNotNone(core_env)
        self.assertNotIn("AGY_GATEWAY_PORT", core_env)
        self.assertNotIn("AGY_CORE_STATE_FILE", core_env)
        bus = _git_show_base(
            "app/src/main/java/com/agy/install/BusInstaller.java",
            PRE_SLICE_B_BASE)
        self.assertIsNotNone(bus)
        self.assertNotIn("markScriptsExecutable", bus)

    def test_negative_control_base_lacks_slice_c(self):
        """The slice-C assertions must fail on the pre-slice-C base.

        At main @ da03cec (PR #29 merged) there is no
        test_executor.py, executor.py has no ConnectRPC execution,
        and agy-daemon is still 577 lines (no --json ordering tweak).
        """
        self.assertIsNone(_git_show_base(
            "env/tests/test_executor.py", PRE_SLICE_C_BASE))
        executor = _git_show_base(
            "env/overlay/lib/daemon/executor.py", PRE_SLICE_C_BASE)
        self.assertIsNotNone(executor)
        self.assertNotIn("load_core_state", executor)
        self.assertNotIn("StartCascade", executor)
        self.assertNotIn("execute_ai_prompt", executor)
        self.assertNotIn("_connect_rpc_call", executor)
        self.assertNotIn("_build_ssl_context", executor)
        self.assertIn("/data/user/0/com.agy/files", executor)
        daemon = _git_show_base(
            "env/overlay/bin/agy-daemon", PRE_SLICE_C_BASE)
        self.assertIsNotNone(daemon)
        self.assertEqual(len(daemon.splitlines()), 577)


if __name__ == "__main__":
    unittest.main(verbosity=2)
