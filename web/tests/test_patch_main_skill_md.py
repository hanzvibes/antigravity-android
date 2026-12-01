#!/usr/bin/env python3
"""Unit tests for the skill.md attachment patch in web/patch_main.py.

Regression tests for upstream issue #25 ("can't input skill.md via
media"): the attachment validator's text-file detector (``vNa``) accepts
a file as text only when its MIME type is in ``rNa`` (which does include
``text/markdown``) or its extension is in the ``uNa`` map (``{ts, tsx,
py}`` only). Android's file/media picker supplies no usable MIME type
for ``.md`` files -- its ``MimeTypeMap`` has no ``md`` entry -- so a
picked ``skill.md`` arrives with an empty or ``application/octet-stream``
type, ``vNa`` returns undefined, and the file falls through every
branch (PDF / document / zip / text / video / audio / image) to the
"Unsupported file format" error. The native file chooser is not at
fault: it hands the picked file to the WebView fine (the attach input
sets no ``accept`` filter), and the page reads it through the File API
-- the page's own extension map just has no ``md`` entry. The patch
adds ``md``/``markdown`` to ``uNa`` so extension-based detection
accepts Markdown files even when the picker supplies no MIME type.

NOTE (refresh #42, 2026-12-02): upstream fixed #25 in 2.35.2 — the
tables are renamed (``uNa`` -> ``vPa``, ``vNa`` -> ``DPa``) and ``vPa``
already maps ``md``/``markdown``. The patcher is now a no-op guard on
the new bundle; the legacy ``uNa`` path is kept for old bundles.

Run: python3 web/tests/test_patch_main_skill_md.py
(also driven by web/tests/selftest.sh)
"""

import os
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import patch_main  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
WEB = os.path.join(ROOT, "web")

# Faithful excerpt of the attachment validator's tables + detector from
# the minified bundle (only the uNa map matters for the patch; rNa/vNa
# are included so the node harness can exercise the real logic). The
# unit tests below call _apply_skill_md_patch directly; the full
# patch_main() path is covered by test_node_harness_on_real_bundle.
ATTACH_UNPATCHED = (
    '/* Desktop Mode */\n'
    'rNa="text/plain text/csv text/markdown text/html text/css '
    'text/javascript text/x-typescript text/x-python application/json".split(" "),'
    'uNa={ts:"text/x-typescript",tsx:"text/x-typescript",py:"text/x-python"};'
    'function vNa(a,b){b=b.split(";")[0].trim().toLowerCase();'
    'if(rNa.includes(b))return b;'
    'a=a.slice(a.lastIndexOf(".")+1).toLowerCase();return uNa[a]}'
)


class SkillMdPatchTest(unittest.TestCase):
    def test_adds_md_and_markdown(self):
        out = patch_main._apply_skill_md_patch(ATTACH_UNPATCHED)
        self.assertIsNotNone(out)
        self.assertIn(
            'uNa={ts:"text/x-typescript",tsx:"text/x-typescript",py:"text/x-python",'
            'md:"text/markdown",markdown:"text/markdown"}',
            out,
        )
        self.assertNotIn(
            'uNa={ts:"text/x-typescript",tsx:"text/x-typescript",py:"text/x-python"}',
            out,
        )
        # Everything else must be untouched.
        self.assertIn('rNa="text/plain text/csv text/markdown', out)
        self.assertIn('function vNa(a,b){b=b.split(";")[0].trim().toLowerCase();', out)

    def test_idempotent(self):
        out = patch_main._apply_skill_md_patch(ATTACH_UNPATCHED)
        self.assertIsNotNone(out)
        out2 = patch_main._apply_skill_md_patch(out)
        self.assertIsNotNone(out2)
        self.assertEqual(out, out2)

    def test_already_patched_is_ok(self):
        already = ATTACH_UNPATCHED.replace(
            'uNa={ts:"text/x-typescript",tsx:"text/x-typescript",py:"text/x-python"}',
            'uNa={ts:"text/x-typescript",tsx:"text/x-typescript",py:"text/x-python",'
            'md:"text/markdown",markdown:"text/markdown"}',
        )
        out = patch_main._apply_skill_md_patch(already)
        self.assertIsNotNone(out)
        self.assertEqual(already, out)

    def test_upstream_fixed_vpa_is_noop(self):
        # 2.35.2 renamed the tables (uNa -> vPa, vNa -> DPa) and upstream
        # fixed #25 itself: vPa already maps md/markdown. The patcher
        # must accept that as-is and change nothing.
        vpa_fixed = (
            'sPa="text/plain text/csv text/markdown text/html".split(" "),'
            'vPa={txt:"text/plain",md:"text/markdown",markdown:"text/markdown",'
            'ts:"text/x-typescript",py:"text/x-python"};'
            'function DPa(a,b){b=b.split(";")[0].trim().toLowerCase();'
            'if(sPa.includes(b))return b;'
            'b=a.lastIndexOf(".");if(!(b<=0))return vPa[a.slice(b+1).toLowerCase()]}'
        )
        out = patch_main._apply_skill_md_patch(vpa_fixed)
        self.assertIsNotNone(out)
        self.assertEqual(vpa_fixed, out)

    def test_missing_pattern_fails_closed(self):
        # No uNa map at all: patching must fail, not silently pass, so
        # the build stops instead of shipping a bundle that still
        # rejects skill.md.
        self.assertIsNone(
            patch_main._apply_skill_md_patch('var x = "Desktop Mode";\n')
        )

    def test_node_harness_on_real_bundle(self):
        # End-to-end on the real upstream bundle: patch a temp copy with
        # the full patch_main() and prove the extracted vNa detector
        # accepts skill.md with the MIME types Android actually supplies.
        with open(os.path.join(WEB, "main.js"), encoding="utf-8") as f:
            src = f.read()
        with tempfile.NamedTemporaryFile(
            "w", suffix=".js", delete=False, encoding="utf-8"
        ) as f:
            f.write(src)
            path = f.name
        try:
            self.assertTrue(patch_main.patch_main(path))
            proc = subprocess.run(
                ["node", os.path.join(WEB, "tests", "test_patch_main_skill_md.mjs"), path],
                capture_output=True,
                text=True,
            )
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            self.assertIn("OK", proc.stdout)
        finally:
            os.unlink(path)

    def test_generated_bundle_carries_patch(self):
        # The committed generated bundle must be regenerated with
        # web/build.sh after any patch_main.py change. On 2.35.2 the
        # md entries come from upstream's own vPa map (no uNa exists).
        with open(os.path.join(WEB, "generated", "main.js"), encoding="utf-8") as f:
            generated = f.read()
        self.assertIn('md:"text/markdown",markdown:"text/markdown"', generated)
        self.assertIn('vPa={txt:"text/plain"', generated)


if __name__ == "__main__":
    unittest.main(verbosity=2)
