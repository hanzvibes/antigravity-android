#!/usr/bin/env python3
"""Tests for the Rich Approvals slice (refresh #42 Slice 4 / PR #26).

Ports upstream PR #37's Rich Approvals onto the fork's 2.35.2 base,
approvals subset only — no /swarm, no MCP, no clipboard
paste (already merged as PR #25), no Share Sheet, no Extra-Keys.
(Voice Mode landed later as refresh #42 Slice 5 / PR #27, so the
voice-absence guards this suite originally carried are superseded —
see the PR #27 notes in test_gateway_dispatcher_wiring,
test_gateway_server_approval_endpoint and
test_manifest_receiver_and_voice_service.)

What lands:
  * NEW ApprovalActionReceiver: BroadcastReceiver (manifest
    exported=false) with RemoteInput inline reply; registerPending /
    recordDecision / handlePoll / poll; decisions + comments persisted
    in memory and files/logs/approvals.json; forwards
    HandleCascadeUserInteraction / CancelCascadeInvocation via
    ConnectRPC when cascade_id/interaction_id present; loopback-only
    callback guard (isLoopbackCallbackUrl).
  * NEW CoreEventWatcher: watches core stdout/stderr for lifecycle /
    approval / subagent events, journals to files/.gemini/events.jsonl
    (2 MiB cap, 240-char messages), rate-limited native notifications
    (default 10 s, approval 5 s, subagent progress 1.5 s).
  * NotificationHandler: approval:true / type:"tool_approval" with
    Approve, Deny, Deny w/ Comment (RemoteInput, API 31+ FLAG_MUTABLE);
    low-importance agy_subagents channel (subagent_notify) with
    progress bar + Cancel action; deny_with_comment decision value.
  * GatewayDispatcher: subagent_notify -> handleSubagent,
    approval_poll -> ApprovalActionReceiver.handlePoll.
  * SystemGatewayServer: GET /gateway/approval?id=...&wait_ms=... ->
    ApprovalActionReceiver.poll; getPort() / static getActivePort();
    client socket timeout 3 s -> 30 s; worker pool 4 -> 8 threads;
    doc comment port 45158 -> 45160.
  * CoreProcessSupervisor: new ctor taking CoreEventWatcher (old ctor
    delegates); CORE_STATE_REL_PATH = "logs/core.state.json";
    clearCoreStateFile() on stop / run-loop entry/exit / readiness
    failure; writeCoreStateFile() on readiness.
  * CoreServerService: constructs CoreEventWatcher, passes it to the
    supervisor; sets PREFIX env for the daemon start/stop; clears the
    core-state file on termination/destroy.
  * AndroidManifest: registers ApprovalActionReceiver (exported=false).
    No new permissions.

Three-way-merge note (NotificationHandler): the fork's
NotificationHandler.java at main @ 1e115d5 is BYTE-IDENTICAL to #37's
base b315e3c (verified with cmp), so #37's version applies cleanly —
there is no fork-side Java behaviour in this file to preserve. The
fork's turn-notifier + clickable-notification behaviour does NOT live
in this file: it lives in env/overlay/lib/daemon/scheduler.py, which
posts via notify() -> the AgyClickableNotify DEX helper, not via
NotificationHandler.handle(). That file is untouched by this slice
(asserted below), and #37's postOrCancel() keeps the plain-post path
scheduler-style callers use (same title/message/progress/ongoing
defaults, CHANNEL_TASKS default for posts without actions or an
approval flag, cancel action).

Timeout/pool justification (SystemGatewayServer): the approval
endpoint is a long poll — ApprovalActionReceiver.poll() blocks on a
wait lock for up to MAX_POLL_WAIT_MS (25 s) — so the old 3 s client
socket timeout would kill the gateway connection before the poll
could return; 30 s covers the max wait. Each long poll occupies one
pool thread for up to 25 s, so 4 threads would starve all other
gateway traffic during concurrent polls; 8 gives headroom.
getActivePort() exists because CoreProcessSupervisor.writeCoreStateFile
records gateway_port in core.state.json, which
ApprovalActionReceiver.loadCoreEndpoint() reads back.

Excluded (MCP / share — asserted absent below):
  * ShareReceiverActivity (share-sheet / MCP slice).
  * GatewayDispatcher browser_auto / torch cases:
    browser_auto needs the MCP WebBrowserAutomationHandler, and torch
    needs a DeviceHandler.handleTorch — both landed later as
    refresh #42 MCP slice A / PR #28, so they are expected now
    (see the PR #28 notes in test_gateway_dispatcher_wiring).
  * (Voice Mode was excluded here when this suite was written, but it
    landed later as refresh #42 Slice 5 / PR #27: GET
    /gateway/voice/status + VoiceForegroundService + the voice_service
    gateway case + RECORD_AUDIO / MODIFY_AUDIO_SETTINGS are expected
    now — see the PR #27 notes at the tests below.)
  * The word "swarm" still appears in CoreEventWatcher /
    NotificationHandler only as core-stdout marker strings
    ("[swarm:start]" etc.) and a channel description — matching the
    core's own subagent/swarm log lines, not the /swarm UI slice.

RPC verification (done by hand, not in this suite — it needs the
216 MB core binary): both ConnectRPC names were verified against
the fork's 2.35.2 language server by running strings over
build/staging/assets/runtime/bin/liblanguage_server.so
(CORE_VERSION=2.35.2 per modules/core/spec/version.env): the full
path /exa.language_server_pb.LanguageServerService/
HandleCascadeUserInteraction and .../CancelCascadeInvocation are
both present, plus the HandleCascadeUserInteractionRequest/Response
and CancelCascadeInvocationRequest/Response proto symbols. The URL
ApprovalActionReceiver builds (baseUrl + "/" +
"exa.language_server_pb.LanguageServerService" + "/" + method)
matches those registered paths exactly.

Checks:
  1. New files exist with their key markers.
  2. Modified files carry the approvals hunks (and only those hunks
     where #37 mixed slices — see the absence checks).
  3. MCP / share pieces are absent from the slice files (Voice pieces
     are expected since PR #27 — see the notes at those tests).
  4. The fork's plain-notification behaviour + turn-notifier
     (scheduler.py) survived.
  5. Negative control: the same marker checks fail against main
     (pre-slice) file contents, so the suite is not vacuous.
  6. selftest.sh drives this suite.

Run: python3 web/tests/test_rich_approvals.py
(also driven by web/tests/selftest.sh)
"""

import os
import re
import subprocess
import sys
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
WEB = os.path.join(ROOT, "web")
APP = os.path.join(ROOT, "app", "src", "main", "java", "com", "agy")
ENV = os.path.join(ROOT, "env", "overlay", "lib", "daemon")

# Pre-slice base: main @ 1e115d5 (PR #25 merged, before PR #26). The
# negative control pins this SHA instead of the moving `main` branch:
# once PR #26 merged, `main` itself contains the slice, so comparing
# against `main` would fail forever. Same pattern as test_voice_mode.py
# (which pins 4ccc3c5, the pre-Voice base).
PRE_SLICE_BASE = "1e115d5942e0134610dc509a75fddcd14440dcbd"

# Pre-fix base for PR #31 (CoreEventWatcher false alarm): main @ 2fdf592
# (PR #30 merged). The watcher there still matches the bare "sigill"
# substring, so the regression tests below fail on it — the suite is
# non-vacuous with respect to the fix.
PRE_FIX_BASE = "2fdf5927ad795929ae0c292e7a26c86ca69c9359"


def _read_app(rel):
    with open(os.path.join(APP, rel), encoding="utf-8", errors="ignore") as f:
        return f.read()


def _read_root(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8", errors="ignore") as f:
        return f.read()


def _git_show_at(sha, rel):
    """File contents at a pinned commit; None if absent there."""
    proc = subprocess.run(
        ["git", "show", "%s:%s" % (sha, rel)],
        cwd=ROOT, capture_output=True, text=True,
    )
    return proc.stdout if proc.returncode == 0 else None


def _git_show_base(rel):
    """File contents at the pre-slice base; None if absent there."""
    return _git_show_at(PRE_SLICE_BASE, rel)


def _fatal_rule_literals(java_source):
    """(exclusions, positives) of isFatalErrorLine, read from the source.

    Parses the helper method body: literals in the early-return `false`
    block are benign exclusions; literals in the final `return` are
    positive crash signatures. Raises (KeyError/ValueError) if the
    method is absent, so a future rewrite that drops the helper fails
    loudly instead of silently passing with empty literal sets — and
    the classification test below errors, rather than passes, on the
    pre-fix code.
    """
    start = java_source.index(
        "private static boolean isFatalErrorLine(String lower)")
    body_start = java_source.index("{", start)
    depth = 0
    end = body_start
    while end < len(java_source):
        ch = java_source[end]
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                break
        end += 1
    body = java_source[body_start:end + 1]
    false_at = body.index("return false;")
    exclusion_part = body[:false_at]
    positive_part = body[false_at:]
    exclusions = re.findall(r'lower\.contains\("([^"]+)"\)', exclusion_part)
    positives = re.findall(r'lower\.contains\("([^"]+)"\)', positive_part)
    return exclusions, positives


def _classify_fatal(line, exclusions, positives):
    """What isFatalErrorLine would return for one core log line.

    Mirrors the helper exactly: exclusions first (a lifecycle
    announcement is never fatal, whatever else it contains), then any
    positive crash signature. The input is lower-cased here just as
    handleStreamLine lower-cases the line before calling the helper.
    """
    lower = line.lower()
    if any(e in lower for e in exclusions):
        return False
    return any(p in lower for p in positives)


class RichApprovalsTest(unittest.TestCase):
    def test_approval_action_receiver(self):
        recv = _read_app("core/ApprovalActionReceiver.java")
        self.assertIn("class ApprovalActionReceiver extends BroadcastReceiver", recv)
        self.assertIn("ACTION_APPROVAL_DECISION", recv)
        self.assertIn("KEY_APPROVAL_COMMENT", recv)
        self.assertIn("RemoteInput", recv)
        self.assertIn("APPROVALS_REL_PATH = \"logs/approvals.json\"", recv)
        self.assertIn("public static void registerPending(", recv)
        self.assertIn("public static ApprovalRecord recordDecision(", recv)
        self.assertIn("public static JSONObject handlePoll(", recv)
        self.assertIn("public static JSONObject poll(", recv)
        self.assertIn("MAX_POLL_WAIT_MS = 25000L", recv)
        self.assertIn("static boolean isLoopbackCallbackUrl(", recv)
        self.assertIn("LANGUAGE_SERVER_SERVICE = \"exa.language_server_pb.LanguageServerService\"",
                      recv)
        self.assertIn("HandleCascadeUserInteraction", recv)
        self.assertIn("CancelCascadeInvocation", recv)
        self.assertIn("postConnectRpc", recv)
        self.assertIn("CoreEventWatcher.appendEventLine", recv)
        self.assertIn("agent.approval.decided", recv)
        self.assertIn("CoreProcessSupervisor.CORE_STATE_REL_PATH", recv)

    def test_core_event_watcher(self):
        watcher = _read_app("core/CoreEventWatcher.java")
        self.assertIn("public final class CoreEventWatcher", watcher)
        self.assertIn("public void handleStreamLine(", watcher)
        self.assertIn("public static void appendEventLine(", watcher)
        self.assertIn(".gemini", watcher)
        self.assertIn("events.jsonl", watcher)
        self.assertIn("MAX_EVENTS_FILE_BYTES = 2L * 1024L * 1024L", watcher)
        self.assertIn("MAX_MESSAGE_CHARS = 240", watcher)
        self.assertIn("DEFAULT_COOLDOWN_MS = 10_000L", watcher)
        self.assertIn("APPROVAL_COOLDOWN_MS = 5_000L", watcher)
        self.assertIn("SUBAGENT_PROGRESS_COOLDOWN_MS = 1_500L", watcher)
        self.assertIn("[approval:request]", watcher)
        self.assertIn("ANTIGRAVITY_APPROVAL_REQUIRED", watcher)
        self.assertIn("handleSubagent", watcher)
        self.assertIn("agent.approval.requested", watcher)
        # No Voice/MCP dependency: the watcher only talks to the
        # notification handler + the event journal.
        self.assertNotIn("VoiceForegroundService", watcher)
        self.assertNotIn("WebBrowserAutomationHandler", watcher)

    def test_watcher_fatal_rule_excludes_lse_compat_announcements(self):
        """PR #31: the lse_compat INIT/SUCCESS lines must NOT be fatal.

        First device report (2026-12-02, Xiaomi Pad 6): the watcher
        posted an "Antigravity Core Error" notification for
        "[lse_compat] INIT: installing kernel SIGILL handler" — a normal
        startup announcement from liblse_compat (env/liblse_compat/
        liblse_compat.c:791), because the old fatal branch matched the
        bare substring "sigill". The matching SUCCESS announcement
        (liblse_compat.c:810) false-positived the same way. The rule is
        now factored into isFatalErrorLine: lifecycle announcements are
        excluded first, and only genuine crash signatures match.
        """
        watcher = _read_app("core/CoreEventWatcher.java")
        # The bare "sigill" substring must be gone from the fatal rule —
        # it is the false-positive root.
        self.assertNotIn('lower.contains("sigill")', watcher)
        # The rule is a helper, wired into handleStreamLine.
        self.assertIn("if (isFatalErrorLine(lower)) {", watcher)
        self.assertIn("private static boolean isFatalErrorLine(String lower)", watcher)
        # Benign lifecycle announcements are excluded first.
        self.assertIn('"[lse_compat] init:"', watcher)
        self.assertIn('"[lse_compat] success:"', watcher)
        # Genuine SIGILL crash signatures are still matched.
        self.assertIn('"unhandled sigill"', watcher)
        self.assertIn('"sigill:"', watcher)
        # The other crash clauses survived unchanged.
        self.assertIn('"panic:"', watcher)
        self.assertIn('"fatal error:"', watcher)
        self.assertIn('"sigsegv"', watcher)

    def test_watcher_fatal_rule_classifies_real_lines(self):
        """PR #31: replay the exact log lines through the rule.

        Extracts the isFatalErrorLine literals from CoreEventWatcher.java
        and classifies real lines with them: the lse_compat INIT/SUCCESS
        announcements must NOT be fatal; the genuine unhandled-SIGILL
        line, a Go runtime SIGILL crash header, and the panic /
        fatal-error / SIGSEGV lines MUST be fatal. The stream path is
        the real one: liblse_compat log_raw writes to fd 2 (stderr),
        CoreLauncher merges stderr into stdout
        (redirectErrorStream(true)), and streamLog feeds every merged
        line to handleStreamLine — so these lines reach the rule exactly
        as classified here. If the rule matches nothing, the genuine
        crash probes fail — the test is fail-closed, not vacuous.
        """
        watcher = _read_app("core/CoreEventWatcher.java")
        exclusions, positives = _fatal_rule_literals(watcher)
        self.assertTrue(exclusions, "fatal rule has no benign exclusions")
        self.assertTrue(positives, "fatal rule has no positive clauses")
        fatal = [
            # Genuine unhandled SIGILL, liblse_compat.c:742.
            "[lse_compat] FATAL: unhandled SIGILL at PC=0x0000000000000000 INSN=0x0000000000000000",
            # Go runtime crash header for an illegal instruction.
            "SIGILL: illegal instruction",
            "panic: runtime error: invalid memory address or nil pointer dereference",
            "fatal error: all goroutines are asleep - deadlock!",
            "FATAL ERROR: This binary was compiled with lse enabled",
            "SIGSEGV: segmentation violation",
        ]
        benign = [
            # The reported false alarm, liblse_compat.c:791.
            "[lse_compat] INIT: installing kernel SIGILL handler",
            # The matching SUCCESS announcement, liblse_compat.c:810.
            "[lse_compat] SUCCESS: SIGILL handler active in Linux kernel",
            "core ready on 127.0.0.1:45160",
            "[approval:request] request_id=abc123",
        ]
        for line in fatal:
            self.assertTrue(_classify_fatal(line, exclusions, positives),
                            "expected fatal: %r" % line)
        for line in benign:
            self.assertFalse(_classify_fatal(line, exclusions, positives),
                             "expected benign: %r" % line)

    def test_negative_control_pre_fix_watcher_matches_bare_sigill(self):
        """PR #31: the regression tests are non-vacuous.

        At the pre-fix base (main @ 2fdf592, PR #30 merged) the watcher
        still matches the bare "sigill" substring and has no
        isFatalErrorLine helper, so the INIT line would false-positive
        there — and the classification test above errors on that file
        (no helper to parse) instead of passing.
        """
        pre_fix = _git_show_at(
            PRE_FIX_BASE, "app/src/main/java/com/agy/core/CoreEventWatcher.java")
        self.assertIsNotNone(pre_fix)
        self.assertIn('lower.contains("sigill")', pre_fix)
        self.assertNotIn("isFatalErrorLine", pre_fix)
        self.assertNotIn('"[lse_compat] init:"', pre_fix)
        self.assertNotIn('"unhandled sigill"', pre_fix)

    def test_notification_handler_approvals(self):
        handler = _read_app("gateway/handlers/NotificationHandler.java")
        self.assertIn("CHANNEL_SUBAGENTS = \"agy_subagents\"", handler)
        self.assertIn("public JSONObject handleSubagent(", handler)
        self.assertIn("\"tool_approval\"", handler)
        self.assertIn("deny_with_comment", handler)
        self.assertIn("FLAG_MUTABLE", handler)
        self.assertIn("RemoteInput", handler)
        self.assertIn("buildDefaultToolApprovalActions", handler)
        self.assertIn("\"Approve\"", handler)
        self.assertIn("\"Deny w/ Comment\"", handler)
        self.assertIn("ApprovalActionReceiver.registerPending(", handler)
        self.assertIn("ACTION_APPROVAL_DECISION", handler)
        self.assertIn("Antigravity Subagents", handler)
        self.assertIn("IMPORTANCE_LOW", handler)
        # Subagent cancel flows through the same receiver.
        self.assertIn("cancel_subagent", handler)

    def test_fork_notification_behaviour_preserved(self):
        """The pre-slice plain-post path + the turn-notifier survived.

        Fork main's NotificationHandler.java == #37 base b315e3c
        (byte-identical, cmp-verified), so the merge keeps the base
        handle() behaviour: plain posts still default to CHANNEL_TASKS
        with the same title/message/progress/ongoing handling and the
        cancel action. The turn-notifier itself lives in scheduler.py
        (notify() -> AgyClickableNotify DEX helper), which this slice
        does not touch — assert it is unmodified and intact.
        """
        handler = _read_app("gateway/handlers/NotificationHandler.java")
        self.assertIn("public JSONObject handle(JSONObject payload)", handler)
        self.assertIn("CHANNEL_TASKS", handler)
        self.assertIn("\"cancel\".equalsIgnoreCase(action)", handler)
        self.assertIn("setContentTitle(title)", handler)
        self.assertIn("setProgress(", handler)
        self.assertIn("setOngoing(ongoing)", handler)
        self.assertIn("setAutoCancel(!ongoing)", handler)
        self.assertIn("String defaultChannel = (isToolApproval || hasActions)"
                      " ? CHANNEL_ALERTS : CHANNEL_TASKS;", handler)
        proc = subprocess.run(
            ["git", "status", "--short", "env/overlay/lib/daemon/scheduler.py"],
            cwd=ROOT, capture_output=True, text=True,
        )
        self.assertEqual(proc.stdout.strip(), "",
                         "scheduler.py must be untouched by this slice")
        with open(os.path.join(ENV, "scheduler.py"), encoding="utf-8") as f:
            scheduler = f.read()
        self.assertIn("def _post_gateway_notification(", scheduler)
        self.assertIn("notify(title, message, tag=tag)", scheduler)
        self.assertIn("notified_steps", scheduler)
        self.assertIn("ask_question", scheduler)

    def test_gateway_dispatcher_wiring(self):
        disp = _read_app("gateway/GatewayDispatcher.java")
        self.assertIn("import com.agy.core.ApprovalActionReceiver;", disp)
        self.assertIn("case \"subagent_notify\":", disp)
        self.assertIn("return notificationHandler.handleSubagent(payload);", disp)
        self.assertIn("case \"approval_poll\":", disp)
        self.assertIn("return ApprovalActionReceiver.handlePoll(appContext, payload);",
                      disp)
        self.assertIn("private final Context appContext;", disp)
        # The voice_service case was excluded here when this suite was
        # written, but Voice Mode landed later as PR #27 — it is
        # expected now; the voice suite owns its markers.
        self.assertIn("case \"voice_service\":", disp)
        # MCP slice A landed later as PR #28 (browser_auto + torch),
        # and the MCP server itself (agy-mcp-android, seeding, skills)
        # landed as slice B, PR #29 — both cases are expected now.
        self.assertIn("case \"browser_auto\":", disp)
        self.assertIn("return webBrowserAutomationHandler.handle(payload);", disp)
        self.assertIn("case \"torch\":", disp)
        self.assertIn("return deviceHandler.handleTorch(payload);", disp)
        self.assertIn("WebBrowserAutomationHandler", disp)
        # Release order (PR #28): close the browser handler first,
        # then wakelocks, then stop voice if active.
        self.assertLess(disp.index("webBrowserAutomationHandler.close();"),
                        disp.index("powerHandler.releaseAll();"))

    def test_gateway_server_approval_endpoint(self):
        server = _read_app("gateway/SystemGatewayServer.java")
        self.assertIn("/gateway/approval", server)
        self.assertIn("parseQueryParam(path, \"id\")", server)
        self.assertIn("parseLongQueryParam(path, \"wait_ms\", 0L)", server)
        self.assertIn("ApprovalActionReceiver.poll(context, id, waitMs)", server)
        self.assertIn("public int getPort()", server)
        self.assertIn("public static int getActivePort()", server)
        self.assertIn("CLIENT_SOCKET_TIMEOUT_MS = 30_000", server)
        self.assertIn("client.setSoTimeout(CLIENT_SOCKET_TIMEOUT_MS)", server)
        self.assertIn("newFixedThreadPool(8)", server)
        self.assertIn("127.0.0.1:45160", server)
        self.assertIn("private static String parseQueryParam(", server)
        self.assertIn("private static long parseLongQueryParam(", server)
        # Voice endpoint landed later as PR #27; it is expected now.
        self.assertIn("/gateway/voice/status", server)
        self.assertIn("VoiceForegroundService", server)
        self.assertNotIn("setSoTimeout(3000)", server)
        self.assertNotIn("newFixedThreadPool(4)", server)

    def test_core_supervisor_and_service(self):
        sup = _read_app("core/CoreProcessSupervisor.java")
        self.assertIn("CORE_STATE_REL_PATH = \"logs/core.state.json\"", sup)
        self.assertIn("private final CoreEventWatcher coreEventWatcher;", sup)
        self.assertIn("CoreEventWatcher coreEventWatcher,", sup)
        self.assertIn("new CoreEventWatcher(context)", sup)
        self.assertIn("public static void clearCoreStateFile(", sup)
        self.assertIn("static void writeCoreStateFile(", sup)
        self.assertIn("SystemGatewayServer.getActivePort()", sup)
        self.assertIn("coreEventWatcher.handleStreamLine(line)", sup)
        self.assertIn("clearCoreStateFile(appContext.getFilesDir())", sup)
        self.assertNotIn("VoiceForegroundService", sup)
        svc = _read_app("core/CoreServerService.java")
        self.assertIn("private CoreEventWatcher coreEventWatcher;", svc)
        self.assertIn("coreEventWatcher = new CoreEventWatcher(this);", svc)
        self.assertIn("CoreProcessSupervisor(this, runtime, openUrlWatcher,"
                      " coreEventWatcher, logBuffer,", svc)
        self.assertIn("pb.environment().put(\"PREFIX\",", svc)
        self.assertIn("CoreProcessSupervisor.clearCoreStateFile(getFilesDir());", svc)

    def test_manifest_receiver_and_voice_service(self):
        manifest = _read_root("app/src/main/AndroidManifest.xml")
        self.assertIn("com.agy.core.ApprovalActionReceiver", manifest)
        self.assertIn("android:exported=\"false\"", manifest)
        # Voice service + permissions landed later as PR #27; expected now.
        self.assertIn("RECORD_AUDIO", manifest)
        self.assertIn("MODIFY_AUDIO_SETTINGS", manifest)
        self.assertIn("VoiceForegroundService", manifest)
        # Share Sheet activity belongs to a later slice.
        self.assertNotIn("ShareReceiverActivity", manifest)
        # The receiver block itself is exported=false (grep the block).
        idx = manifest.index("com.agy.core.ApprovalActionReceiver")
        block = manifest[max(0, idx - 120):idx + 120]
        self.assertIn("android:exported=\"false\"", block)

    def test_prism_notice_intact(self):
        notice = _read_root("web/src/patches/prism/NOTICE-PRISM.md")
        self.assertIn("GPL-3.0", notice)

    def test_selftest_wiring(self):
        selftest = _read_root("web/tests/selftest.sh")
        self.assertIn("test_rich_approvals.py", selftest)

    def test_negative_control_base_lacks_slice(self):
        """The suite must fail on a tree without the slice (pre-slice base).

        ApprovalActionReceiver / CoreEventWatcher do not exist at the
        pre-slice base, the approval endpoint / gateway commands /
        watcher wiring are absent, and the manifest has no
        ApprovalActionReceiver.
        """
        self.assertIsNone(
            _git_show_base("app/src/main/java/com/agy/core/ApprovalActionReceiver.java"))
        self.assertIsNone(
            _git_show_base("app/src/main/java/com/agy/core/CoreEventWatcher.java"))
        main_server = _git_show_base(
            "app/src/main/java/com/agy/gateway/SystemGatewayServer.java")
        self.assertIsNotNone(main_server)
        self.assertNotIn("/gateway/approval", main_server)
        self.assertNotIn("getActivePort", main_server)
        main_disp = _git_show_base(
            "app/src/main/java/com/agy/gateway/GatewayDispatcher.java")
        self.assertIsNotNone(main_disp)
        self.assertNotIn("approval_poll", main_disp)
        self.assertNotIn("subagent_notify", main_disp)
        main_handler = _git_show_base(
            "app/src/main/java/com/agy/gateway/handlers/NotificationHandler.java")
        self.assertIsNotNone(main_handler)
        self.assertNotIn("tool_approval", main_handler)
        self.assertNotIn("agy_subagents", main_handler)
        main_manifest = _git_show_base("app/src/main/AndroidManifest.xml")
        self.assertIsNotNone(main_manifest)
        self.assertNotIn("ApprovalActionReceiver", main_manifest)
        main_sup = _git_show_base(
            "app/src/main/java/com/agy/core/CoreProcessSupervisor.java")
        self.assertIsNotNone(main_sup)
        self.assertNotIn("CoreEventWatcher", main_sup)
        self.assertNotIn("core.state.json", main_sup)


if __name__ == "__main__":
    unittest.main(verbosity=2)
