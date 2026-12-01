#!/usr/bin/env python3
"""Tests for the spurious sign-in screen on resume (upstream issue #20).

The reporter was signed in and using the app when it suddenly showed
"Welcome to Antigravity App / Continue with Google", while the OAuth
token file was byte-identical before and after and removing the app from
Recents restored everything without re-signing in. Root cause in the
vendored web UI: the auth validator `zJ` (LsAuthService) signs the user
out the moment `getAuthStatus` returns `hasValidAuth:false` with no
`failureDetails` -- even for a live signed-in session, with zero retries:
the ambiguous shape misses upstream's narrow `generalError` carve-out
and falls through `Aib -> AJ -> xJ` to SIGN_OUT. The core returns that
ambiguous shape when its own auth checks cannot reach Google
(reporter's core.log: peopleInfo/profile-picture fetches failing on DNS
in the minute the welcome screen appeared). The fix, applied by
web/patch_main.py:

  - `zJ`: the ambiguous branch retries with the existing backoff, and
    once retries are spent keeps a live session (boot still signs out
    via `Aib`).
  - `checkCurrentAuthStatus()`: retry budget 0 -> 3, so the mid-session
    re-validation (ToS-violation RPC interceptor / tosViolation error
    notifications) no longer signs out on the first bad reply.

Checks:
  1. The rebuilt generated/main.js contains the patched hunks and no
     longer contains the old ambiguous-sign-out ternary.
  2. The node runtime test (test_signin_resume.mjs) passes against the
     rebuilt bundle: a signed-in session survives an ambiguous auth
     result, retries recover, and boot behaviour is unchanged.
  3. Negative control: the same node test FAILS against pristine
     web/main.js, proving it detects the unfixed bug.
  4. patch_main.py is idempotent for the new hunks.

Run: python3 web/tests/test_signin_resume.py
(also driven by web/tests/selftest.sh)
"""

import hashlib
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
WEB = os.path.join(ROOT, "web")

# New code that must be present in the patched bundle.
PATCHED_MARKERS = [
    "Qg.AUTH_STATUS_VALIDATION_FAILED",  # zJ: ambiguous result recorded
    "getAuthStatus: hasValidAuth false without failureDetails; keeping current session",
    "zJ(this,3)",  # checkCurrentAuthStatus retry budget
    'if(l==="uninitialized")d(await c(Aib(a,n,k,g)))',  # boot still signs out when spent
]

# The old wrong trigger: ambiguous result -> immediate SIGN_OUT via Aib.
OLD_TRIGGER = (
    '}else n&&!n.hasValidAuth&&n.failureDetails?.case==="generalError"'
    '&&n.uiMessage&&xib(n.uiMessage)&&(l==="signedIn"||l==="uninitialized"'
    '&&k.hasToken&&(!k.isGcpTos||k.projectId))?(l==="uninitialized"&&zib(a,k),'
    'a.recordError(Qg.AUTH_STATUS_VALIDATION_FAILED,n?.uiMessage))'
    ':d(await c(Aib(a,n,k,g)))'
)


def _sha256(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def _rebuild_web_copy(tmp):
    """Copy web/ to tmp and run build.sh there; return the copy's path."""
    dest = os.path.join(tmp, "web")
    shutil.copytree(WEB, dest)
    subprocess.run(
        ["bash", os.path.join(dest, "build.sh")],
        check=True,
        capture_output=True,
        text=True,
    )
    return dest


class GeneratedBundleTest(unittest.TestCase):
    def test_rebuilt_bundle_contains_signin_fix(self):
        tmp = tempfile.mkdtemp(prefix="agy-signin-test.")
        try:
            dest = _rebuild_web_copy(tmp)
            with open(os.path.join(dest, "generated", "main.js")) as f:
                bundle = f.read()
            for marker in PATCHED_MARKERS:
                self.assertIn(marker, bundle, "missing marker: %s" % marker)
            self.assertNotIn(
                OLD_TRIGGER,
                bundle,
                "old ambiguous-sign-out ternary still present",
            )
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


class NodeRuntimeTest(unittest.TestCase):
    def _run_mjs(self, bundle_path):
        return subprocess.run(
            ["node", os.path.join(WEB, "tests", "test_signin_resume.mjs"), bundle_path],
            capture_output=True,
            text=True,
        )

    def test_node_runtime_patched(self):
        tmp = tempfile.mkdtemp(prefix="agy-signin-test.")
        try:
            dest = _rebuild_web_copy(tmp)
            proc = self._run_mjs(os.path.join(dest, "generated", "main.js"))
            self.assertEqual(
                proc.returncode,
                0,
                "node test failed on patched bundle:\n%s\n%s"
                % (proc.stdout, proc.stderr),
            )
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    def test_node_runtime_unpatched_fails(self):
        # Negative control: the pristine bundle must fail scenario 1
        # (ambiguous result signs out a live session).
        proc = self._run_mjs(os.path.join(WEB, "main.js"))
        self.assertNotEqual(
            proc.returncode,
            0,
            "node test unexpectedly passed on the UNPATCHED bundle",
        )
        self.assertIn("ambiguous result must NOT sign out", proc.stderr)


class PatchIdempotencyTest(unittest.TestCase):
    def test_patch_main_idempotent(self):
        tmp = tempfile.mkdtemp(prefix="agy-signin-test.")
        try:
            target = os.path.join(tmp, "main.js")
            shutil.copyfile(os.path.join(WEB, "main.js"), target)
            patch = os.path.join(WEB, "patch_main.py")
            subprocess.run(
                [sys.executable, patch, target],
                check=True,
                capture_output=True,
                text=True,
            )
            first = _sha256(target)
            proc = subprocess.run(
                [sys.executable, patch, target],
                check=True,
                capture_output=True,
                text=True,
            )
            self.assertEqual(
                _sha256(target),
                first,
                "second patch_main.py run changed the bundle",
            )
            self.assertIn("0 applied, 2 already present", proc.stdout)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    unittest.main(verbosity=2)
