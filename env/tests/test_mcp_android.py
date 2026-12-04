#!/usr/bin/env python3
"""
Unit & stdio protocol integration tests for the Android MCP gateway
surface (refresh #42, MCP slices A + B / PR #28 + PR #29).

Ported from upstream PR #37 at pinned SHA
4b233c8af29f59813890df956d4ddb3e3c3f0925
(HuHguZ/antigravity-android, feat/v2.34-swarm-voice-mcp-approvals),
env/tests/test_mcp_android.py (501 lines).

Slice-A scope (PR #28):
  * _MockGatewayHandler — ported VERBATIM from upstream. It is the mock
    of SystemGatewayServer used by the MCP server tests; its `torch`
    and `browser_auto` branches model exactly the two gateway cases
    slice A adds (GatewayDispatcher `case "torch"` ->
    DeviceHandler.handleTorch; `case "browser_auto"` ->
    WebBrowserAutomationHandler.handle).
  * TestSliceAGatewayContract — NEW, runs now. Drives the mock gateway
    directly over HTTP for the slice-A commands (torch on/off, all 8
    browser_auto actions, unknown-command error) plus the pre-existing
    gateway surface the mock also covers.

Slice-B scope (PR #29):
  * TestMcpAndroidServer (upstream handshake + error-handling tests) —
    ported VERBATIM; the skipUnless that gated them until slice B is
    dropped now that `env/overlay/bin/agy-mcp-android` exists, so
    both tests RUN. They spawn the real stdio server via
    [sys.executable, MCP_SCRIPT] with temp HOME/PREFIX, a mock `rish`,
    the real `agy-daemon` in temp HOME, and the mock gateway.
  * TestPackSeedSkills (upstream) — ported VERBATIM. Asserts
    pack_seed.py copies `skills/{android-device,android-browser,
    android-daemon}/SKILL.md` (with YAML frontmatter) into the seed
    bundle. The fork's android-browser skill is the trimmed twin
    (Local Preview §2 removed, PR #29) — the frontmatter + name
    assertions still hold.

Fork delta vs the upstream 501-line file (604 lines here): the
_module docstring above, the 4-test TestSliceAGatewayContract class,
and the (now removed) skipUnless gate. The mock handler differs by
one blank line only. TestMcpAndroidServer + TestPackSeedSkills are
byte-for-byte the upstream classes.

PR #35 (quick_outline, INK-Q/agy-fast @ 55160df, MIT):
  * TestMcpAndroidServer's tools/list expectation grows 13 -> 14 tools
    (quick_outline joins the android-device server).
  * TestPackSeedSkills also expects the new `quick-outline` skill twin.
  * TestQuickOutline (NEW): unit tests of the Python quick_outline
    implementation — extractors on fixtures incl. the fork's own
    Java/Python sources, boundary rejections, caps and budget.
  * TestQuickOutlineStdio (NEW): the tool end-to-end over the real
    stdio server (handshake, tools/list shows 14 tools, outline call,
    boundary rejection, cap). No gateway is needed: quick_outline is
    pure file reads, so no mock gateway is spawned here.

Both the mock and the contract tests use Python http.server mocks, so
they run on this VM with plain `python3 env/tests/test_mcp_android.py`
(no device, no Shizuku, no JVM). Wired into web/tests/selftest.sh.

Run: python3 env/tests/test_mcp_android.py
"""

import os
import re
import sys
import json
import shutil
import tempfile
import threading
import subprocess
import unittest
import urllib.request
import urllib.error
from http.server import BaseHTTPRequestHandler, HTTPServer

TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
ENV_DIR = os.path.dirname(TESTS_DIR)
REPO_ROOT = os.path.dirname(ENV_DIR)
MCP_SCRIPT = os.path.join(ENV_DIR, "overlay", "bin", "agy-mcp-android")
DAEMON_SCRIPT = os.path.join(ENV_DIR, "overlay", "bin", "agy-daemon")


class _MockGatewayHandler(BaseHTTPRequestHandler):
    recorded = []
    clipboard_value = "initial clip"
    approval_polls = {}
    voice_state = {"active": False, "muted": False, "status_text": ""}

    def _send_json(self, obj, status=200):
        raw = json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.path.startswith("/gateway/status"):
            self._send_json({"ok": True, "status": "online"})
            return
        self._send_json({"ok": False, "error": "not found"}, status=404)

    def do_POST(self):
        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length).decode("utf-8", errors="replace") if length else "{}"
        req = json.loads(body)
        cmd = req.get("command", "")
        payload = req.get("payload") or {}
        self.__class__.recorded.append({"command": cmd, "payload": payload})

        if cmd == "system_info":
            self._send_json({
                "ok": True,
                "battery": 84,
                "charging": True,
                "network": "wifi",
                "storage_free_mb": 24576,
                "memory_free_mb": 1024,
            })
        elif cmd == "notify":
            self._send_json({
                "ok": True,
                "tag": payload.get("tag", "agy_task"),
                "id": payload.get("id", 42),
                "request_id": payload.get("request_id"),
            })
        elif cmd == "approval_poll":
            req_id = payload.get("id", "")
            count = self.__class__.approval_polls.get(req_id, 0) + 1
            self.__class__.approval_polls[req_id] = count
            if count >= 2:
                if req_id == "req_comment_99":
                    self._send_json({
                        "ok": True,
                        "id": req_id,
                        "status": "decided",
                        "decision": "deny_with_comment",
                        "comment": "Wait until CI turns green",
                        "cascade_id": "casc_77",
                        "decided_at": 1700000123456,
                    })
                else:
                    self._send_json({
                        "ok": True,
                        "id": req_id,
                        "status": "decided",
                        "decision": "approve",
                        "comment": None,
                        "decided_at": 1700000123456,
                    })
            else:
                self._send_json({
                    "ok": True,
                    "id": req_id,
                    "status": "pending",
                    "decision": None,
                    "comment": None,
                })
        elif cmd == "subagent_notify":
            self._send_json({
                "ok": True,
                "tag": payload.get("tag", "subagent_1"),
                "id": payload.get("id", 77),
                "channel": "agy_subagents",
                "subagent_id": payload.get("subagent_id"),
                "request_id": payload.get("request_id"),
            })
        elif cmd == "voice_service":
            act = payload.get("action", "status")
            st = self.__class__.voice_state
            if act == "start":
                st["active"] = True
                st["muted"] = False
                st["status_text"] = payload.get("status_text", "Voice active")
            elif act == "stop":
                st["active"] = False
                st["muted"] = False
                st["status_text"] = ""
            elif act == "mute":
                st["muted"] = True
            elif act == "unmute":
                st["muted"] = False
            elif act == "toggle_mute":
                st["muted"] = not st["muted"]
            self._send_json({"ok": True, **st})
        elif cmd == "clipboard":
            if payload.get("action") == "get":
                self._send_json({"ok": True, "text": self.__class__.clipboard_value})
            else:
                self.__class__.clipboard_value = payload.get("text", "")
                self._send_json({"ok": True, "length": len(self.__class__.clipboard_value)})
        elif cmd == "toast":
            self._send_json({"ok": True})
        elif cmd == "vibrate":
            self._send_json({"ok": True})
        elif cmd == "torch":
            self._send_json({"ok": True, "enabled": bool(payload.get("enabled"))})
        elif cmd == "browser_auto":
            action = payload.get("action")
            if action == "navigate":
                self._send_json({"ok": True, "url": payload.get("url"), "title": "Example Page", "status": 200})
            elif action == "screenshot":
                self._send_json({"ok": True, "path": payload.get("path") or "/tmp/browser_auto/1.png", "width": 1080, "height": 1920})
            elif action == "get_text":
                self._send_json({"ok": True, "text": "Hello World", "url": "https://example.com", "title": "Example Page"})
            elif action == "eval":
                self._send_json({"ok": True, "result": "42"})
            elif action == "console_logs":
                self._send_json({"ok": True, "logs": ["[LOG] ready"]})
            elif action == "close":
                self._send_json({"ok": True, "closed": True})
            else:
                self._send_json({"ok": True, "action": action})
        else:
            self._send_json({"ok": False, "error": f"unknown command: {cmd}"})

    def log_message(self, format, *args):
        pass



class TestSliceAGatewayContract(unittest.TestCase):
    """Slice-A gateway contract, exercised against the mock gateway.

    The mock models the fork gateway's JSON contract for the two new
    commands (see _MockGatewayHandler above, verbatim from upstream).
    The real Android handlers are covered statically by
    web/tests/test_mcp_slice.py (markers + javac) and end-to-end on
    device (see the PR body tablet steps) — a WebView cannot run here.
    """

    def setUp(self):
        _MockGatewayHandler.recorded = []
        _MockGatewayHandler.clipboard_value = "initial clip"
        _MockGatewayHandler.approval_polls = {}
        _MockGatewayHandler.voice_state = {"active": False, "muted": False, "status_text": ""}
        self.server = HTTPServer(("127.0.0.1", 0), _MockGatewayHandler)
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def _post(self, command, payload=None):
        body = json.dumps({"command": command, "payload": payload or {}}).encode("utf-8")
        req = urllib.request.Request(
            "http://127.0.0.1:%d/gateway" % self.port, data=body,
            headers={"Content-Type": "application/json; charset=utf-8"})
        with urllib.request.urlopen(req, timeout=5) as resp:
            return json.loads(resp.read().decode("utf-8"))

    def test_torch_on_off(self):
        on = self._post("torch", {"enabled": True})
        self.assertTrue(on["ok"])
        self.assertTrue(on["enabled"])
        off = self._post("torch", {"enabled": False})
        self.assertTrue(off["ok"])
        self.assertFalse(off["enabled"])
        # The mock records the command exactly as the MCP server sends it.
        self.assertEqual(_MockGatewayHandler.recorded[-2]["command"], "torch")
        self.assertEqual(_MockGatewayHandler.recorded[-1]["payload"], {"enabled": False})

    def test_browser_auto_all_actions(self):
        nav = self._post("browser_auto", {
            "action": "navigate", "url": "https://example.com",
            "width": 1080, "height": 1920})
        self.assertTrue(nav["ok"])
        self.assertEqual(nav["title"], "Example Page")
        self.assertEqual(nav["status"], 200)
        text = self._post("browser_auto", {"action": "get_text"})
        self.assertTrue(text["ok"])
        self.assertEqual(text["text"], "Hello World")
        ev = self._post("browser_auto", {"action": "eval", "script": "1+1"})
        self.assertTrue(ev["ok"])
        self.assertEqual(ev["result"], "42")
        logs = self._post("browser_auto", {"action": "console_logs"})
        self.assertTrue(logs["ok"])
        self.assertEqual(logs["logs"], ["[LOG] ready"])
        shot = self._post("browser_auto", {"action": "screenshot"})
        self.assertTrue(shot["ok"])
        self.assertEqual(shot["width"], 1080)
        self.assertEqual(shot["height"], 1920)
        # click / type are accepted and echoed by the mock.
        click = self._post("browser_auto", {"action": "click", "selector": "#ok"})
        self.assertTrue(click["ok"])
        self.assertEqual(click["action"], "click")
        typed = self._post("browser_auto", {"action": "type", "selector": "#q", "text": "hi"})
        self.assertTrue(typed["ok"])
        self.assertEqual(typed["action"], "type")
        close = self._post("browser_auto", {"action": "close"})
        self.assertTrue(close["ok"])
        self.assertTrue(close["closed"])
        actions = [r["payload"].get("action")
                   for r in _MockGatewayHandler.recorded
                   if r["command"] == "browser_auto"]
        self.assertEqual(actions, ["navigate", "get_text", "eval", "console_logs",
                                   "screenshot", "click", "type", "close"])

    def test_unknown_command_errors(self):
        res = self._post("no_such_command", {})
        self.assertFalse(res["ok"])
        self.assertIn("unknown command", res["error"])

    def test_pre_existing_gateway_surface_still_mocked(self):
        info = self._post("system_info", {})
        self.assertTrue(info["ok"])
        self.assertEqual(info["battery"], 84)
        self.assertTrue(info["charging"])
        set_res = self._post("clipboard", {"action": "set", "text": "hello mcp"})
        self.assertEqual(set_res["length"], 9)
        get_res = self._post("clipboard", {"action": "get"})
        self.assertEqual(get_res["text"], "hello mcp")


class TestMcpAndroidServer(unittest.TestCase):
    def setUp(self):
        self.tmp_dir = tempfile.mkdtemp(prefix="agy_mcp_test_")
        self.home_dir = os.path.join(self.tmp_dir, "files")
        self.prefix_dir = os.path.join(self.home_dir, "usr")
        os.makedirs(os.path.join(self.home_dir, "logs"), exist_ok=True)
        os.makedirs(os.path.join(self.prefix_dir, "bin"), exist_ok=True)

        _MockGatewayHandler.recorded = []
        _MockGatewayHandler.clipboard_value = "initial clip"
        _MockGatewayHandler.approval_polls = {}
        self.server = HTTPServer(("127.0.0.1", 0), _MockGatewayHandler)
        self.port = self.server.server_address[1]
        self.server_thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.server_thread.start()

        # Write HOME/logs/gateway.port to test automatic port discovery
        with open(os.path.join(self.home_dir, "logs", "gateway.port"), "w", encoding="utf-8") as f:
            f.write(f"{self.port}\n")

        # Create a small mock rish executable (cross-platform .cmd on Windows, sh on POSIX)
        if os.name == "nt":
            self.mock_rish = os.path.join(self.prefix_dir, "bin", "mock_rish.cmd")
            with open(self.mock_rish, "w", encoding="utf-8") as f:
                f.write("@echo off\r\necho MOCK_RISH_OK %*\r\n")
        else:
            self.mock_rish = os.path.join(self.prefix_dir, "bin", "mock_rish.sh")
            with open(self.mock_rish, "w", encoding="utf-8") as f:
                f.write("#!/bin/sh\necho \"MOCK_RISH_OK $*\"\n")
            os.chmod(self.mock_rish, 0o755)

        env = os.environ.copy()
        env["HOME"] = self.home_dir
        env["PREFIX"] = self.prefix_dir
        env["AGY_RISH_BIN"] = self.mock_rish
        env["AGY_DAEMON_BIN"] = DAEMON_SCRIPT
        env.pop("AGY_GATEWAY_PORT", None)

        self.proc = subprocess.Popen(
            [sys.executable, MCP_SCRIPT],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            env=env,
        )

    def tearDown(self):
        if self.proc.poll() is None:
            try:
                self.proc.stdin.close()
                self.proc.wait(timeout=5)
            except Exception:
                self.proc.kill()
                self.proc.wait(timeout=5)
        for stream in (self.proc.stdin, self.proc.stdout, self.proc.stderr):
            try:
                if stream and not stream.closed:
                    stream.close()
            except Exception:
                pass
        self.server.shutdown()
        self.server.server_close()
        shutil.rmtree(self.tmp_dir, ignore_errors=True)

    def _rpc(self, msg):
        self.proc.stdin.write(json.dumps(msg) + "\n")
        self.proc.stdin.flush()
        if "id" not in msg or str(msg.get("method", "")).startswith("notifications/"):
            return None
        line = self.proc.stdout.readline()
        if not line:
            self.fail(f"MCP server closed stdout unexpectedly; stderr={self.proc.stderr.read()}")
        return json.loads(line)

    def _call_tool(self, req_id, name, arguments=None):
        resp = self._rpc({
            "jsonrpc": "2.0",
            "id": req_id,
            "method": "tools/call",
            "params": {"name": name, "arguments": arguments or {}},
        })
        self.assertNotIn("error", resp, f"Unexpected JSON-RPC error: {resp}")
        result = resp["result"]
        text = result["content"][0]["text"]
        return json.loads(text), result.get("isError", False)

    def test_handshake_tools_list_and_all_calls(self):
        # 1. initialize
        init_resp = self._rpc({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2024-11-05",
                "capabilities": {},
                "clientInfo": {"name": "test-client", "version": "1.0"},
            },
        })
        self.assertEqual(init_resp["id"], 1)
        self.assertEqual(init_resp["result"]["protocolVersion"], "2024-11-05")
        self.assertEqual(init_resp["result"]["serverInfo"]["name"], "android-device")

        # 2. notifications/initialized (must produce no response)
        self._rpc({"jsonrpc": "2.0", "method": "notifications/initialized"})

        # 3. ping
        ping_resp = self._rpc({"jsonrpc": "2.0", "id": 2, "method": "ping"})
        self.assertEqual(ping_resp["result"], {})

        # 4. tools/list
        list_resp = self._rpc({"jsonrpc": "2.0", "id": 3, "method": "tools/list"})
        tools = list_resp["result"]["tools"]
        names = {t["name"] for t in tools}
        expected_tools = {
            "android_device_info",
            "android_notify",
            "android_wait_approval",
            "android_subagent_notify",
            "android_voice_service",
            "android_clipboard_get",
            "android_clipboard_set",
            "android_toast",
            "android_vibrate",
            "android_torch",
            "android_shizuku_exec",
            "android_browser_automate",
            "quick_outline",
            "android_schedule_task",
        }
        self.assertEqual(names, expected_tools)
        for t in tools:
            self.assertEqual(t["inputSchema"]["type"], "object")
            self.assertIn("properties", t["inputSchema"])

        # 5. android_device_info
        data, is_err = self._call_tool(4, "android_device_info")
        self.assertFalse(is_err)
        self.assertEqual(data["battery"], 84)
        self.assertTrue(data["charging"])

        # 6. android_notify with Approve/Reject actions + android_wait_approval
        notify_data, is_err = self._call_tool(5, "android_notify", {
            "title": "Confirm Deploy",
            "message": "Ship build #12?",
            "channel": "agy_alerts",
            "request_id": "req_deploy_12",
            "actions": [
                {"id": "approve", "label": "Approve"},
                {"id": "reject", "label": "Reject"},
            ],
        })
        self.assertFalse(is_err)
        self.assertEqual(notify_data["request_id"], "req_deploy_12")
        last_gw = _MockGatewayHandler.recorded[-1]
        self.assertEqual(last_gw["command"], "notify")
        self.assertEqual(len(last_gw["payload"]["actions"]), 2)

        wait_data, is_err = self._call_tool(6, "android_wait_approval", {
            "request_id": "req_deploy_12",
            "timeout_sec": 5,
            "poll_interval_ms": 200,
        })
        self.assertFalse(is_err)
        self.assertEqual(wait_data["status"], "decided")
        self.assertEqual(wait_data["decision"], "approve")

        # 6b. android_notify approval preset + Deny w/ Comment inline RemoteInput result
        preset_notify, is_err = self._call_tool(61, "android_notify", {
            "approval": True,
            "title": "Run DB Migration?",
            "message": "Drop legacy table",
            "request_id": "req_comment_99",
            "cascade_id": "casc_77",
            "reply_label": "Why deny?",
        })
        self.assertFalse(is_err)
        self.assertEqual(preset_notify["request_id"], "req_comment_99")
        last_gw = _MockGatewayHandler.recorded[-1]
        self.assertTrue(last_gw["payload"]["approval"])
        self.assertEqual(last_gw["payload"]["cascade_id"], "casc_77")
        self.assertEqual(last_gw["payload"]["reply_label"], "Why deny?")

        comment_wait, is_err = self._call_tool(62, "android_wait_approval", {
            "request_id": "req_comment_99",
            "timeout_sec": 5,
            "poll_interval_ms": 200,
        })
        self.assertFalse(is_err)
        self.assertEqual(comment_wait["decision"], "deny_with_comment")
        self.assertEqual(comment_wait["comment"], "Wait until CI turns green")
        self.assertEqual(comment_wait["cascade_id"], "casc_77")

        # 6c. android_subagent_notify
        sub_res, is_err = self._call_tool(63, "android_subagent_notify", {
            "action": "post",
            "subagent_id": "worker-1",
            "cascade_id": "casc_sub_1",
            "role": "verifier",
            "message": "Running tests 3/5",
            "progress": 60,
            "max": 100,
            "cancellable": True,
        })
        self.assertFalse(is_err)
        self.assertEqual(sub_res["channel"], "agy_subagents")
        self.assertEqual(sub_res["subagent_id"], "worker-1")

        # 6d. android_voice_service (start -> mute -> status -> stop)
        vs_start, is_err = self._call_tool(64, "android_voice_service", {
            "action": "start",
            "status_text": "Listening...",
            "speakerphone": True,
        })
        self.assertFalse(is_err)
        self.assertTrue(vs_start["active"])
        self.assertFalse(vs_start["muted"])

        vs_mute, is_err = self._call_tool(65, "android_voice_service", {"action": "mute"})
        self.assertFalse(is_err)
        self.assertTrue(vs_mute["muted"])

        vs_stop, is_err = self._call_tool(66, "android_voice_service", {"action": "stop"})
        self.assertFalse(is_err)
        self.assertFalse(vs_stop["active"])

        # 7. clipboard set & get
        set_res, is_err = self._call_tool(7, "android_clipboard_set", {"text": "hello mcp"})
        self.assertFalse(is_err)
        self.assertEqual(set_res["length"], 9)
        get_res, is_err = self._call_tool(8, "android_clipboard_get")
        self.assertFalse(is_err)
        self.assertEqual(get_res["text"], "hello mcp")

        # 8. toast, vibrate, torch
        _, is_err = self._call_tool(9, "android_toast", {"message": "Saved", "duration": "short"})
        self.assertFalse(is_err)
        _, is_err = self._call_tool(10, "android_vibrate", {"duration_ms": 150})
        self.assertFalse(is_err)
        torch_res, is_err = self._call_tool(11, "android_torch", {"enabled": True})
        self.assertFalse(is_err)
        self.assertTrue(torch_res["enabled"])

        # 9. android_browser_automate (navigate, get_text, screenshot, eval, close)
        nav_res, is_err = self._call_tool(12, "android_browser_automate", {
            "action": "navigate",
            "url": "https://example.com",
            "width": 1080,
            "height": 1920,
        })
        self.assertFalse(is_err)
        self.assertEqual(nav_res["title"], "Example Page")

        shot_res, is_err = self._call_tool(13, "android_browser_automate", {"action": "screenshot"})
        self.assertFalse(is_err)
        self.assertEqual(shot_res["width"], 1080)

        close_res, is_err = self._call_tool(14, "android_browser_automate", {"action": "close"})
        self.assertFalse(is_err)
        self.assertTrue(close_res["closed"])

        # 10. android_shizuku_exec
        shiz_res, is_err = self._call_tool(15, "android_shizuku_exec", {"command": "dumpsys battery"})
        self.assertFalse(is_err)
        self.assertIn("MOCK_RISH_OK", shiz_res["stdout"])

        # 11. android_schedule_task (add -> list -> pause -> remove)
        add_res, is_err = self._call_tool(16, "android_schedule_task", {
            "action": "add",
            "name": "Check CI",
            "interval": "15m",
            "prompt": "Check CI status & report",
        })
        self.assertFalse(is_err)
        self.assertEqual(add_res["status"], "success")
        task_id = add_res["task"]["id"]

        list_res, is_err = self._call_tool(17, "android_schedule_task", {"action": "list"})
        self.assertFalse(is_err)
        self.assertEqual(len(list_res["tasks"]), 1)
        self.assertEqual(list_res["tasks"][0]["id"], task_id)

        pause_res, is_err = self._call_tool(18, "android_schedule_task", {"action": "pause", "id": task_id})
        self.assertFalse(is_err)
        self.assertEqual(pause_res["status"], "success")

        rm_res, is_err = self._call_tool(19, "android_schedule_task", {"action": "remove", "id": task_id})
        self.assertFalse(is_err)
        self.assertEqual(rm_res["status"], "success")

    def test_error_handling(self):
        # Unknown method
        err_resp = self._rpc({"jsonrpc": "2.0", "id": 100, "method": "nonexistent/method"})
        self.assertEqual(err_resp["error"]["code"], -32601)

        # Unknown tool
        bad_tool = self._rpc({
            "jsonrpc": "2.0",
            "id": 101,
            "method": "tools/call",
            "params": {"name": "no_such_tool", "arguments": {}},
        })
        self.assertEqual(bad_tool["error"]["code"], -32602)

        # Malformed JSON
        self.proc.stdin.write("{not valid json\n")
        self.proc.stdin.flush()
        parse_err = json.loads(self.proc.stdout.readline())
        self.assertEqual(parse_err["error"]["code"], -32700)


class TestPackSeedSkills(unittest.TestCase):
    def test_pack_seed_includes_nested_skills(self):
        bundle_dir = os.path.join(REPO_ROOT, "modules", "core", "bundle")
        if bundle_dir not in sys.path:
            sys.path.insert(0, bundle_dir)
        import pack_seed  # noqa: E402

        src_seed = os.path.join(REPO_ROOT, "modules", "core", "seed")
        tmp_out = tempfile.mkdtemp(prefix="agy_seed_test_")
        try:
            copied = pack_seed.pack_seed(src_seed, tmp_out)
            self.assertIn("AGENTS.md", copied)
            for skill in ("android-device", "android-browser", "android-daemon",
                          "quick-outline"):
                rel = f"skills/{skill}/SKILL.md"
                self.assertIn(rel, copied)
                full = os.path.join(tmp_out, "skills", skill, "SKILL.md")
                self.assertTrue(os.path.isfile(full))
                with open(full, "r", encoding="utf-8") as f:
                    text = f.read()
                self.assertTrue(text.startswith("---\n"), f"{rel} missing YAML frontmatter")
                self.assertIn(f"name: {skill}", text)
        finally:
            shutil.rmtree(tmp_out, ignore_errors=True)


def _load_mcp_module():
    """Load env/overlay/bin/agy-mcp-android as a module (no .py suffix)."""
    import importlib.machinery
    import importlib.util
    loader = importlib.machinery.SourceFileLoader("agy_mcp_android", MCP_SCRIPT)
    spec = importlib.util.spec_from_loader("agy_mcp_android", loader)
    mod = importlib.util.module_from_spec(spec)
    loader.exec_module(mod)
    return mod


_SAMPLE_PY = '''"""Module docstring with a fake def inside it.

def not_a_symbol():
    pass
"""

import os


@decorator
def top_function(a, b):
    return a + b


class Widget:
    """A widget."""

    def __init__(self):
        self.x = 1

    @app.get("/items")
    def list_items(self):
        return []


async def fetch_all():
    await asyncio.sleep(0)


def _private_helper():
    pass
'''

_SAMPLE_JAVA = '''package com.example;

import java.util.List;

public class Greeter {
    private final String name;

    public Greeter(String name) {
        this.name = name;
    }

    public String greet() {
        return "hi " + name;
    }

    static void helper() {
    }
}
'''

_SAMPLE_TS = '''export interface Shape {
  area(): number;
}

export class Circle implements Shape {
  constructor(private r: number) {}

  area(): number {
    return Math.PI * this.r * this.r;
  }
}

export const makeCircle = (r: number) => new Circle(r);

describe("circle", () => {
  it("computes area", () => {
    expect(new Circle(1).area()).toBeCloseTo(Math.PI);
  });
});
'''

_SAMPLE_MD = '''# Title

Some intro.

## Section One

Text here.

```python
# Not a heading
def not_a_symbol():
    pass
```

### Subsection

More text.

## Section Two

End.
'''


class TestQuickOutline(unittest.TestCase):
    """PR #35: quick_outline unit tests (direct handler calls)."""

    def setUp(self):
        self.mod = _load_mcp_module()
        self.tmp_dir = tempfile.mkdtemp(prefix="agy_outline_test_")
        self.ws = os.path.join(self.tmp_dir, "ws")
        os.makedirs(self.ws)
        self.outside = os.path.join(self.tmp_dir, "outside.py")
        with open(self.outside, "w", encoding="utf-8") as f:
            f.write("def escaped():\n    pass\n")
        for name, content in (("sample.py", _SAMPLE_PY),
                              ("Sample.java", _SAMPLE_JAVA),
                              ("sample.ts", _SAMPLE_TS),
                              ("notes.md", _SAMPLE_MD)):
            with open(os.path.join(self.ws, name), "w", encoding="utf-8") as f:
                f.write(content)
        os.makedirs(os.path.join(self.ws, ".git"))
        with open(os.path.join(self.ws, ".git", "config"), "w", encoding="utf-8") as f:
            f.write("[core]\n")
        # Symlink inside the workspace pointing outside it.
        os.symlink(self.outside, os.path.join(self.ws, "link_out.py"))
        # Symlink to a file that stays inside the workspace (allowed).
        os.symlink(os.path.join(self.ws, "sample.py"),
                   os.path.join(self.ws, "link_in.py"))

    def tearDown(self):
        shutil.rmtree(self.tmp_dir, ignore_errors=True)

    def _outline(self, paths, **kwargs):
        args = {"cwd": self.ws, "paths": paths}
        args.update(kwargs)
        res = self.mod.handle_quick_outline(args)
        self.assertTrue(res["ok"], res)
        return res["outline"]

    def _symbols(self, text):
        """Parse outline lines back into (kind, name, start, end, depth)."""
        out = []
        for line in text.splitlines():
            m = re.match(r"^( *)L(\d+)(?:-L(\d+))? \[(\w+)\] (.+)$", line)
            if m:
                out.append((m.group(4), m.group(5),
                            int(m.group(2)),
                            int(m.group(3) or m.group(2)),
                            len(m.group(1)) // 2))
        return out

    def test_python_outline(self):
        syms = self._symbols(self._outline(["sample.py"]))
        by_name = {s[1]: s for s in syms}
        # Fake def inside the module docstring is NOT a symbol.
        self.assertNotIn("not_a_symbol", by_name)
        self.assertEqual(by_name["top_function"][0], "function")
        self.assertEqual(by_name["top_function"][4], 0)
        # Decorator folds into the span: def is on line 11, @decorator 10.
        self.assertEqual(by_name["top_function"][2], 10)
        self.assertEqual(by_name["Widget"][0], "class")
        self.assertEqual(by_name["__init__"][0], "method")
        self.assertEqual(by_name["__init__"][4], 1)
        # Route decorator becomes a detail on the method line.
        text = self._outline(["sample.py"])
        self.assertIn("[method] list_items GET /items", text)
        self.assertEqual(by_name["fetch_all"][0], "function")
        self.assertEqual(by_name["_private_helper"][0], "function")

    def test_java_outline(self):
        syms = self._symbols(self._outline(["Sample.java"]))
        by_name = {s[1]: s for s in syms}
        # The class entry: the constructor ALSO matches upstream's
        # C-method regex as a method named Greeter (same as upstream),
        # so look it up in the list, not the name-keyed dict.
        classes = [s for s in syms if s[0] == "class" and s[1] == "Greeter"]
        self.assertEqual(len(classes), 1)
        self.assertEqual(classes[0][2], 5)
        self.assertEqual(classes[0][3], 18)
        self.assertEqual(by_name["greet"][0], "method")
        self.assertEqual(by_name["greet"][4], 1)
        self.assertIn("helper", by_name)

    def test_ts_outline(self):
        syms = self._symbols(self._outline(["sample.ts"]))
        by_name = {s[1]: s for s in syms}
        self.assertEqual(by_name["Shape"][0], "interface")
        self.assertEqual(by_name["Circle"][0], "class")
        self.assertEqual(by_name["area"][0], "method")
        self.assertEqual(by_name["makeCircle"][0], "function")
        self.assertEqual(by_name["circle"][0], "suite")
        self.assertEqual(by_name["computes area"][0], "test")
        self.assertEqual(by_name["computes area"][4], 1)

    def test_markdown_outline(self):
        syms = self._symbols(self._outline(["notes.md"]))
        by_name = {s[1]: s for s in syms}
        self.assertEqual(by_name["Title"][0], "h1")
        self.assertEqual(by_name["Section One"][0], "h2")
        self.assertEqual(by_name["Subsection"][0], "h3")
        self.assertEqual(by_name["Section Two"][0], "h2")
        # Heading inside the fenced block is NOT a symbol.
        self.assertNotIn("Not a heading", by_name)
        # "Section One" ends the line before "Section Two" (line 19).
        self.assertEqual(by_name["Section One"][3], 18)

    def test_fork_own_sources(self):
        """Outlines are correct on the fork's own Java + Python sources."""
        res = self.mod.handle_quick_outline({
            "cwd": REPO_ROOT,
            "paths": ["app/src/main/java/com/agy/runtime/OnboardingSeeder.java",
                      "env/overlay/bin/agy-mcp-android"],
        })
        self.assertTrue(res["ok"], res)
        text = res["outline"]
        self.assertIn("[class] OnboardingSeeder", text)
        self.assertIn("[method] seedSkills", text)
        self.assertIn("[function] handle_quick_outline", text)
        self.assertIn("[function] handle_device_info", text)

    def test_boundary_rejections_are_per_file_errors(self):
        text = self._outline(["../outside.py", "/etc/passwd",
                              ".git/config", "sample.py"])
        self.assertIn("refusing to read outside workspace", text)
        self.assertIn("refusing to read Git internal metadata path (.git)", text)
        # The good file still outlines in the same call.
        self.assertIn("[class] Widget", text)
        # Symlink escaping the workspace is refused; an in-workspace
        # symlink resolves and outlines fine.
        esc = self._outline(["link_out.py"])
        self.assertIn("refusing to read outside workspace", esc)
        ok = self._outline(["link_in.py"])
        self.assertIn("[class] Widget", ok)

    def test_missing_and_directory_are_per_file_errors(self):
        text = self._outline(["nope.py", "."])
        self.assertIn("ERROR: no such file: nope.py", text)
        self.assertIn("ERROR: not a regular file: .", text)

    def test_caps(self):
        res = self.mod.handle_quick_outline(
            {"cwd": self.ws, "paths": [f"f{i}.py" for i in range(41)]})
        self.assertFalse(res["ok"])
        self.assertIn("max 40 paths", res["error"])
        res = self.mod.handle_quick_outline({"cwd": self.ws, "paths": []})
        self.assertFalse(res["ok"])
        self.assertIn("provide at least one file path", res["error"])
        res = self.mod.handle_quick_outline({"cwd": self.ws})
        self.assertFalse(res["ok"])
        res = self.mod.handle_quick_outline(
            {"cwd": self.ws, "paths": ["sample.py", 42]})
        self.assertFalse(res["ok"])
        self.assertIn("paths[1]", res["error"])

    def test_budget_and_footer(self):
        # 30 copies of the same file blow the default budget: the
        # response stays within maxChars/maxBytes.
        res = self.mod.handle_quick_outline(
            {"cwd": self.ws, "paths": ["sample.py"] * 30, "maxChars": 1000})
        self.assertTrue(res["ok"], res)
        text = res["outline"]
        self.assertLessEqual(len(text), 1000)
        self.assertLessEqual(len(text.encode("utf-8")), 8800)
        # A single symbol-rich file over a small budget names the omission
        # instead of silently dropping symbols.
        res = self.mod.handle_quick_outline(
            {"cwd": REPO_ROOT, "paths": ["env/overlay/bin/agy-mcp-android"],
             "maxChars": 1000})
        self.assertTrue(res["ok"], res)
        text = res["outline"]
        self.assertLessEqual(len(text), 1000)
        self.assertLessEqual(len(text.encode("utf-8")), 8800)
        self.assertIn("omitted", text)
        # maxChars below the 1000 floor clamps up (upstream clamps
        # [1000, 8800]); the call still succeeds.
        res = self.mod.handle_quick_outline(
            {"cwd": self.ws, "paths": ["sample.py"], "maxChars": 100})
        self.assertTrue(res["ok"], res)
        self.assertLessEqual(len(res["outline"]), 1000)

    def test_unknown_extension_falls_back_to_ts_js(self):
        with open(os.path.join(self.ws, "weird.txt"), "w", encoding="utf-8") as f:
            f.write("class Plain {\n  run() {\n  }\n}\n")
        text = self._outline(["weird.txt"])
        self.assertIn("[class] Plain", text)

    def test_absolute_path_inside_workspace_ok(self):
        abs_path = os.path.join(self.ws, "sample.py")
        text = self._outline([abs_path])
        self.assertIn("[class] Widget", text)
        self.assertIn("## Outline: sample.py", text)


class TestQuickOutlineStdio(unittest.TestCase):
    """PR #35: quick_outline end-to-end over the real stdio server."""

    def setUp(self):
        self.tmp_dir = tempfile.mkdtemp(prefix="agy_outline_stdio_")
        self.ws = os.path.join(self.tmp_dir, "ws")
        os.makedirs(self.ws)
        with open(os.path.join(self.ws, "sample.py"), "w", encoding="utf-8") as f:
            f.write(_SAMPLE_PY)
        home_dir = os.path.join(self.tmp_dir, "files")
        os.makedirs(os.path.join(home_dir, "logs"), exist_ok=True)
        env = os.environ.copy()
        env["HOME"] = home_dir
        env["PREFIX"] = os.path.join(home_dir, "usr")
        env.pop("AGY_WORKSPACE", None)
        env.pop("AGY_GATEWAY_PORT", None)
        self.proc = subprocess.Popen(
            [sys.executable, MCP_SCRIPT],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            cwd=self.ws,
            env=env,
        )

    def tearDown(self):
        if self.proc.poll() is None:
            try:
                self.proc.stdin.close()
                self.proc.wait(timeout=5)
            except Exception:
                self.proc.kill()
                self.proc.wait(timeout=5)
        for stream in (self.proc.stdin, self.proc.stdout, self.proc.stderr):
            try:
                if stream and not stream.closed:
                    stream.close()
            except Exception:
                pass
        shutil.rmtree(self.tmp_dir, ignore_errors=True)

    def _rpc(self, msg):
        self.proc.stdin.write(json.dumps(msg) + "\n")
        self.proc.stdin.flush()
        if "id" not in msg or str(msg.get("method", "")).startswith("notifications/"):
            return None
        line = self.proc.stdout.readline()
        if not line:
            self.fail(f"MCP server closed stdout; stderr={self.proc.stderr.read()}")
        return json.loads(line)

    def _call_tool(self, req_id, name, arguments=None):
        resp = self._rpc({
            "jsonrpc": "2.0", "id": req_id, "method": "tools/call",
            "params": {"name": name, "arguments": arguments or {}},
        })
        self.assertNotIn("error", resp, f"Unexpected JSON-RPC error: {resp}")
        result = resp["result"]
        return json.loads(result["content"][0]["text"]), result.get("isError", False)

    def test_stdio_outline_end_to_end(self):
        init = self._rpc({
            "jsonrpc": "2.0", "id": 1, "method": "initialize",
            "params": {"protocolVersion": "2024-11-05", "capabilities": {},
                       "clientInfo": {"name": "test-client", "version": "1.0"}},
        })
        self.assertEqual(init["result"]["serverInfo"]["name"], "android-device")
        self._rpc({"jsonrpc": "2.0", "method": "notifications/initialized"})
        listed = self._rpc({"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
        names = {t["name"] for t in listed["result"]["tools"]}
        self.assertEqual(len(names), 14)
        self.assertIn("quick_outline", names)

        data, is_err = self._call_tool(3, "quick_outline", {
            "cwd": self.ws, "paths": ["sample.py"]})
        self.assertFalse(is_err)
        self.assertTrue(data["ok"])
        self.assertEqual(data["files"], 1)
        self.assertIn("[class] Widget", data["outline"])
        self.assertIn("[method] list_items GET /items", data["outline"])

        # Boundary rejection over stdio: per-file ERROR, call still ok.
        data, is_err = self._call_tool(4, "quick_outline", {
            "cwd": self.ws, "paths": ["../escape.py", "sample.py"]})
        self.assertFalse(is_err)
        self.assertTrue(data["ok"])
        self.assertIn("refusing to read outside workspace", data["outline"])
        self.assertIn("[class] Widget", data["outline"])

        # Cap over stdio: whole-call error.
        data, is_err = self._call_tool(5, "quick_outline", {
            "cwd": self.ws, "paths": [f"f{i}.py" for i in range(41)]})
        self.assertTrue(is_err)
        self.assertFalse(data["ok"])
        self.assertIn("max 40 paths", data["error"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
