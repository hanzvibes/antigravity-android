#!/usr/bin/env python3
"""Tests for the stop-button fix (upstream issue #23).

Tapping Stop while the executor is already dead fails with "Executor is
not currently running" (server-side text, not in the bundle). The old
catch only toasted "Failed to stop agent" and cleared nothing, so the
streamed agent state stayed RUNNING and the UI stayed stuck on
"Working". The patch (web/patch_main.py, STOP_HUNKS, re-derived for the
2.35.2 bundle in PR #24 Slice 2) distinguishes that error in both stop
handlers:
  - Jad (composer stop button): "Agent already stopped" toast + a
    requestPageUpdate re-sync through the agent-state provider (captured
    at render time from the xK step-handler context), so the display can
    correct itself if the server no longer reports RUNNING; any other
    error keeps the "Failed to stop agent" toast, no re-sync.
  - ea (conversation-list item stop): the same toast distinction (it
    renders outside the conversation's cascade context, so it has no
    provider handle to re-sync with).

Mitigation, not a proven cure: the re-sync only helps if the server's
stored status is no longer RUNNING (or the server pushes fresh state on
the stream in response). If the core itself keeps the cascade RUNNING
after the executor dies, only a core fix clears it — the toast
correction is the guaranteed part. Caveat: on the main path an
"already canceling" rejection is swallowed inside Iad before it can
reach the Jad catch, so the toast+resync branch fires for the
forceStop branch and for dead-executor text; the main-path "already
canceling" case stays silent. No force-stop fallback: on a dead
executor there is nothing left to force-stop, and on a live one it
would kill background tasks the user did not ask to kill.

Checks:
  1. The node runtime test (test_stop_button.mjs) extracts the real
     patched Jad and ea statements from the generated bundle and drives
     them in a vm with stubbed RPCs: already-stopped toast + one
     re-sync, gRPC-prefixed error still matches, other errors keep the
     failure toast without re-sync, failed re-sync is logged not
     re-toasted, starting-conversation path stays local, main-path
     "already canceling" stays silent (Iad's swallow, modelled in the
     harness), and the ea handler gets the same toast distinction.
  2. The committed generated/main.js carries the new branch (and still
     carries the old failure toasts for other errors).
  3. Rebuilding in a disposable copy produces the same markers and
     passes node --check (the patcher runs as part of web/build.sh).
  4. The patcher is idempotent on the real bundle and fails closed on
     a corrupted anchor (no silent half-patch).

Run: python3 web/tests/test_stop_button.py
(also driven by web/tests/selftest.sh)
"""

import importlib.util
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
WEB = os.path.join(ROOT, "web")


def load_patcher():
    spec = importlib.util.spec_from_file_location(
        "patch_main", os.path.join(WEB, "patch_main.py")
    )
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class NodeRuntimeTest(unittest.TestCase):
    def test_node_runtime(self):
        proc = subprocess.run(
            ["node", os.path.join(WEB, "tests", "test_stop_button.mjs")],
            capture_output=True,
            text=True,
        )
        self.assertEqual(
            proc.returncode,
            0,
            "node test failed:\n%s\n%s" % (proc.stdout, proc.stderr),
        )
        self.assertIn("test_stop_button.mjs: OK", proc.stdout)


class GeneratedBundleTest(unittest.TestCase):
    def test_committed_bundle_carry_markers(self):
        with open(os.path.join(WEB, "generated", "main.js"), encoding="utf-8", errors="ignore") as f:
            bundle = f.read()
        # New branch (both handlers) + re-sync plumbing.
        self.assertEqual(bundle.count("Agent already stopped"), 2)
        self.assertEqual(bundle.count("executor is not currently running"), 2)
        self.assertIn("conversation_stop_resync_failed", bundle)
        self.assertIn("stopStateProvider=(0,E.useContext)(xK)?.cascadeContext.state.agentStateProvider", bundle)
        self.assertIn("stopStateProvider.requestPageUpdate()", bundle)
        # Old failure toasts stay for other errors.
        self.assertEqual(bundle.count("Failed to stop agent"), 1)
        self.assertEqual(bundle.count("Failed to stop conversation"), 1)
        # The old un-branched Jad catch is gone.
        self.assertNotIn(
            '}catch(v){r(),n(Qg.CONVERSATION_STOP_FAILED,v),p({title:"Failed to stop agent",\nmessage:Jo(v),tag:"stop-conversation-error"})}}}finally{q()}},[a,c,d,f,g,h,k,l,m,n,p])',
            bundle,
        )

    def test_rebuild_produces_same_markers(self):
        tmp = tempfile.mkdtemp(prefix="agy-stop-test.")
        try:
            shutil.copytree(WEB, os.path.join(tmp, "web"))
            subprocess.run(
                ["bash", os.path.join(tmp, "web", "build.sh")],
                check=True,
                capture_output=True,
                text=True,
            )
            with open(os.path.join(tmp, "web", "generated", "main.js"), encoding="utf-8", errors="ignore") as f:
                bundle = f.read()
            self.assertEqual(bundle.count("Agent already stopped"), 2)
            self.assertIn("stopStateProvider.requestPageUpdate()", bundle)
            # The rebuilt bundle drives the vm harness too.
            proc = subprocess.run(
                [
                    "node",
                    os.path.join(WEB, "tests", "test_stop_button.mjs"),
                    os.path.join(tmp, "web", "generated", "main.js"),
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(
                proc.returncode,
                0,
                "node test failed on rebuilt bundle:\n%s\n%s" % (proc.stdout, proc.stderr),
            )
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


class PatcherTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="agy-stop-patcher.")
        self.patcher = load_patcher()
        self.hunks = self.patcher.STOP_HUNKS
        self.assertEqual(len(self.hunks), 3, "STOP_HUNKS must have 3 entries")

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def _copy_main(self, name="main.js"):
        dst = os.path.join(self.tmp, name)
        shutil.copyfile(os.path.join(WEB, "main.js"), dst)
        return dst

    def _run_patcher(self, path):
        return subprocess.run(
            [sys.executable, os.path.join(WEB, "patch_main.py"), path],
            capture_output=True,
            text=True,
        )

    def test_all_hunks_apply_exactly_once(self):
        dst = self._copy_main()
        proc = self._run_patcher(dst)
        self.assertEqual(proc.returncode, 0, "patcher failed:\n%s\n%s" % (proc.stdout, proc.stderr))
        with open(dst, encoding="utf-8", errors="ignore") as f:
            patched = f.read()
        for name, old, new in self.hunks:
            self.assertEqual(patched.count(old), 0, "%s: old string still present" % name)
            self.assertEqual(patched.count(new), 1, "%s: new string not present exactly once" % name)

    def test_idempotent(self):
        dst = self._copy_main()
        first = self._run_patcher(dst)
        self.assertEqual(first.returncode, 0)
        with open(dst, encoding="utf-8", errors="ignore") as f:
            once = f.read()
        second = self._run_patcher(dst)
        self.assertEqual(second.returncode, 0, "second run failed:\n%s\n%s" % (second.stdout, second.stderr))
        with open(dst, encoding="utf-8", errors="ignore") as f:
            twice = f.read()
        self.assertEqual(once, twice, "second run changed the bundle")
        self.assertIn("0 applied, 3 already present", second.stdout)

    def test_fails_closed_on_missing_hunk(self):
        dst = self._copy_main()
        with open(dst, encoding="utf-8", errors="ignore") as f:
            content = f.read()
        name, old, _new = self.hunks[1]  # stop-us
        self.assertEqual(content.count(old), 1)
        content = content.replace(old, "XXCORRUPTXX" + old[12:], 1)
        with open(dst, "w", encoding="utf-8") as f:
            f.write(content)
        proc = self._run_patcher(dst)
        self.assertNotEqual(proc.returncode, 0, "patcher must fail when %s is missing" % name)
        self.assertIn(name, proc.stderr)

    def test_hunk_functions_on_fixtures(self):
        # The patcher applies to a minimal fixture carrying all three old
        # strings (joined), and is a no-op once applied.
        fixture = "\n".join(old for _, old, _ in self.hunks) + "\n"
        out = self.patcher._apply_stop_button_patch(fixture)
        self.assertIsNotNone(out, "patch failed on the joint fixture")
        for name, old, new in self.hunks:
            self.assertIn(new, out, "%s: new string missing" % name)
            self.assertNotIn(old, out, "%s: old string still present" % name)
        out2 = self.patcher._apply_stop_button_patch(out)
        self.assertEqual(out, out2, "second application changed the fixture")
        # A fixture with no stop handler at all skips cleanly (like the
        # PERF patch on a minimal bundle): nothing to rewrite.
        fixture2 = "var x = 1;\n"
        self.assertEqual(self.patcher._apply_stop_button_patch(fixture2), fixture2)
        # A fixture with only one hunk present is half-patched and must
        # fail closed instead of shipping a partial fix.
        partial = self.hunks[0][1] + "\n"
        self.assertIsNone(self.patcher._apply_stop_button_patch(partial))


if __name__ == "__main__":
    unittest.main(verbosity=2)
