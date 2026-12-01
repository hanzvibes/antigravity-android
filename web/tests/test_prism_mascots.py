#!/usr/bin/env python3
"""Tests for the Obsidian Prism mascots slice (D).

web/src/patches/prism-mascots/* ports upstream Channel 10 ("Dual
Mascot Rig") from RMvdesi/obsidian-prism @ bf64fdc (v1.0.9-beta.2,
GPL-3.0-only) into a fork patch bundle:
  - reduced-motion-guard.js, mascot-hop-transition.js,
    dual-mascot-rig.js vendored VERBATIM (only a fork provenance
    header added above the original content);
  - the octopath tavern stage (vendor/clawd-mascot/octopath-
    stage-webgl.js + tavern-atlas-data.js, 236 KB inline atlas) NOT
    vendored: WebGL2-only with no 2D fallback, and Android WebView
    WebGL2 is unverified — gated behind isSupported() when it ever
    lands. No reference from dual-mascot-rig.js to the octopath
    stage exists upstream, so the rig works without it;
  - adapter.js + public-api.js are fork-side originals: gating
    (default ON, upstream preset 'crab', localStorage
    ag_prism_mascot / shared config mascot / window
    .__AG_PRISM_MASCOTS__), mount on the composer anchor
    ([data-testid="agent-input-box"], 1x in web/main.js) with hop
    transfer to the takeover card ([data-testid=
    "interaction-takeover-card"], 1x), a MutationObserver that mounts
    once the composer renders (the bundles run before React does),
    the fork-side stage CSS (adapted from upstream style.css:337,
    540-550 — the trimmed slice-A theme CSS does not carry the crab
    rules), and probe() incl. heartbeat/VRAM state from the rig's own
    getDebugState().perf.

The reduced-motion guard ships HERE (slice C deferred it): the rig
and the hop module read it, and the slice-C vial bridge calls
W.__agPrismReducedMotion?.() first, so the vial now goes through
the guard too.

Checks:
  1. The node runtime test (test_prism_mascots.mjs) proves the
     mechanisms with stubbed DOMs: on-by-default with no composer
     (nothing mounted, observer armed); observer mount once the
     composer renders (2 actors, 96x84 canvases, 100 ms heartbeat);
     mount at load; setEnabled(false) unmounts everything and
     setEnabled(true) mounts again; slice-A kill-switch kills the
     mascots; explicit localStorage 'false' wins over the config;
     setMascot presets live (quad -> 4 actors, minis -> 3 mini
     canvases, dual -> crab, bogus rejected, r: spec accepted, off
     unmounts); DPR cap 2 (192x168 at DPR 2) and cap 1 in a perf
     mode; hiding the document pauses the heartbeat AND reclaims
     VRAM (canvas.width 0), showing restores both; window blur
     pauses the heartbeat without reclaiming VRAM, focus resumes;
     motionLevel off forces reduced motion (guard + heartbeat
     paused + hop profile off), subtle gives the subtle hop profile;
     system prefers-reduced-motion forces reduced motion and the
     guard's ignore flag wins over it; takeover card hops the stage
     composer -> takeover -> composer (animated), and with motion
     off the transfer commits directly; idempotent re-run; destroy()
     removes stage/CSS/attrs/heartbeat and reinstall works; anchor
     loss disposes the rig and a fresh mount follows when the
     composer reappears.
  2. The source fragments carry the ported markers, the vendored
     files are verbatim below their fork headers, and the octopath
     files are absent (no WebGL2-only stage, no 236 KB atlas).
  3. The committed generated/patches/prism-mascots.js carries the
     same markers (the bundle must be regenerated with web/build.sh).

Run: python3 web/tests/test_prism_mascots.py
(also driven by web/tests/selftest.sh)
"""

import hashlib
import os
import subprocess
import sys
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
WEB = os.path.join(ROOT, "web")
UPSTREAM = "/home/hatch/workspace/antigravity-android-work/obsidian-prism"

# sha256 of the ORIGINAL upstream files (below the fork header).
VENDORED = {
    "reduced-motion-guard.js": "3eac5a052c5b9e4c",
    "mascot-hop-transition.js": "e1aa6a65089724b1",
    "dual-mascot-rig.js": "9bddc7a044c07881",
}

UPSTREAM_PATHS = {
    "reduced-motion-guard.js": "src/runtime/reduced-motion-guard.js",
    "mascot-hop-transition.js": "src/runtime/mascot-hop-transition.js",
    "dual-mascot-rig.js": "dual-mascot-rig.js",
}

# First line of the ORIGINAL upstream file (right below the fork header).
ORIGINAL_FIRST_LINES = {
    "reduced-motion-guard.js": "// 纯页内减弱动效守卫（Issue #101）",
    "mascot-hop-transition.js": "// 桌宠跨窗格注意力聚焦判定与「翻身潜入 ->",
    "dual-mascot-rig.js": "(function (root, factory) {",
}


def _read(rel):
    with open(os.path.join(WEB, rel), encoding="utf-8", errors="ignore") as f:
        return f.read()


class PrismMascotsTest(unittest.TestCase):
    def test_node_harness(self):
        proc = subprocess.run(
            ["node", os.path.join(WEB, "tests", "test_prism_mascots.mjs")],
            capture_output=True,
            text=True,
        )
        self.assertEqual(proc.returncode, 0, "node test failed:\n%s\n%s" % (proc.stdout, proc.stderr))
        self.assertIn("test_prism_mascots.mjs: OK", proc.stdout)

    def test_vendored_verbatim(self):
        for name, sha_prefix in VENDORED.items():
            src = _read("src/patches/prism-mascots/%s" % name)
            self.assertIn("VENDORED VERBATIM, UNMODIFIED", src, name)
            self.assertIn("bf64fdc", src, name)
            # The fork header is the leading /** ... */ comment block;
            # everything after its closing line must be byte-identical
            # to upstream (checked against the reference clone when
            # present, else against the recorded sha256 prefix).
            header_end = src.index("\n */\n") + len("\n */\n")
            original = src[header_end:]
            self.assertTrue(
                original.startswith(ORIGINAL_FIRST_LINES[name]),
                "%s must start with its original first line" % name,
            )
            self.assertEqual(
                hashlib.sha256(original.encode("utf-8")).hexdigest()[:16],
                sha_prefix,
                "%s is not byte-identical to upstream below the fork header" % name,
            )
            if os.path.isdir(UPSTREAM):
                with open(os.path.join(UPSTREAM, UPSTREAM_PATHS[name]), encoding="utf-8") as f:
                    self.assertEqual(original, f.read(), "%s differs from the clone" % name)
            # No fork edits inside vendored files: the fork's own patch
            # namespaces must not appear in them.
            self.assertNotIn("__agPrismMascots", src, name)
            self.assertNotIn("ag_prism_mascot", src, name)
            self.assertNotIn("__agTouchModelMenu", src, name)
            # No network surface in any vendored slice-D file.
            self.assertNotIn("127.0.0.1", src, name)
            self.assertNotIn("localhost", src, name)
            self.assertNotIn("XMLHttpRequest", src, name)
            self.assertNotIn("WebSocket", src, name)

    def test_no_octopath(self):
        mascots_dir = os.path.join(WEB, "src", "patches", "prism-mascots")
        names = set(os.listdir(mascots_dir))
        self.assertNotIn("octopath-stage-webgl.js", names, "octopath stage must NOT be vendored (WebGL2-only)")
        self.assertNotIn("tavern-atlas-data.js", names, "tavern atlas must NOT be vendored (236 KB)")
        self.assertEqual(
            names,
            set(VENDORED) | {"adapter.js", "public-api.js"},
            "unexpected files in prism-mascots/",
        )
        bundle = _read("generated/patches/prism-mascots.js")
        # The adapter's header comment names the deferred files, so
        # check for atlas/stage CONTENT markers instead of filenames:
        # wallDataUrl (the atlas's inline webp) and the stage global
        # exist only in the real vendored files.
        self.assertNotIn("wallDataUrl", bundle, "tavern atlas content must NOT be in the bundle")
        self.assertNotIn("__agOctopathTavernAtlas", bundle, "octopath atlas global must NOT be in the bundle")

    def test_adapter_markers(self):
        adapter = _read("src/patches/prism-mascots/adapter.js")
        self.assertIn("ag_prism_mascot", adapter)
        self.assertIn("window.__AG_PRISM_MASCOTS__ === true", adapter)
        self.assertIn("function isPrismMascotsEnabled() {", adapter)
        self.assertIn("function mountPrismMascots() {", adapter)
        self.assertIn("function transferMascotsStage(anchor) {", adapter, "hop transfer composer <-> takeover")
        self.assertIn("function destroyPrismMascotsController() {", adapter)
        self.assertIn("function mirrorMascotsConfig() {", adapter, "flag/config mirror")
        self.assertIn("function armMascotsObserver() {", adapter, "DOM observer for late-rendered composers")
        self.assertIn("function isPrismMascotsReducedMotion() {", adapter, "reduced-motion guard read")
        self.assertIn("ag-prism-rm-change", adapter, "guard change event re-syncs the rig")
        self.assertIn("agent-input-box", adapter, "composer anchor")
        self.assertIn("interaction-takeover-card", adapter, "takeover anchor")
        self.assertIn("octopath", adapter.lower(), "octopath deferral must be documented in the adapter")
        self.assertIn("ag-prism-mascot-css", adapter, "fork-side stage CSS id")
        self.assertIn("ag-cs-dual-stage", adapter, "upstream stage class")
        public_api = _read("src/patches/prism-mascots/public-api.js")
        self.assertIn("window.__agPrismMascots = {", public_api)
        self.assertIn("probe: probePrismMascots,", public_api)
        self.assertIn("setMascot: setPrismMascotPreset,", public_api)
        self.assertTrue(public_api.rstrip().endswith("installPrismMascots();"))

    def test_slice_a_mascot_flag(self):
        config = _read("src/patches/prism/config.js")
        self.assertIn("mascot: 'crab'", config, "mascot must default 'crab' (ON) in the shared config")
        palette = _read("src/patches/prism/palette.js")
        self.assertIn("if (patch.mascot !== undefined) {", palette)
        self.assertIn("function normalizeMascotConfig(raw) {", palette)
        self.assertIn("function getMascot() {", palette)
        loader = _read("src/patches/prism/loader.js")
        self.assertIn("function notifyPrismMascots() {", loader)
        self.assertIn("notifyPrismMascots();", loader)

    def test_manifest_and_index(self):
        manifest = _read("src.manifest")
        self.assertIn("bundle iife patches/prism-mascots.js", manifest)
        self.assertIn("src/patches/prism-mascots/reduced-motion-guard.js", manifest)
        self.assertIn("src/patches/prism-mascots/mascot-hop-transition.js", manifest)
        self.assertIn("src/patches/prism-mascots/dual-mascot-rig.js", manifest)
        self.assertIn("src/patches/prism-mascots/adapter.js", manifest)
        self.assertIn("src/patches/prism-mascots/public-api.js", manifest)
        # Load order: guard first (the rig and the hop module read
        # it), then Ch10 order (hop -> rig), vendored files before
        # the adapter, adapter before public-api, whole mascots
        # bundle after slice C and before startup_ready.
        self.assertLess(manifest.index("prism-mascots/reduced-motion-guard.js"),
                        manifest.index("prism-mascots/mascot-hop-transition.js"))
        self.assertLess(manifest.index("prism-mascots/mascot-hop-transition.js"),
                        manifest.index("prism-mascots/dual-mascot-rig.js"))
        self.assertLess(manifest.index("prism-mascots/dual-mascot-rig.js"),
                        manifest.index("prism-mascots/adapter.js"))
        self.assertLess(manifest.index("prism-mascots/adapter.js"),
                        manifest.index("prism-mascots/public-api.js"))
        self.assertLess(manifest.index("patches/prism-vial.js"),
                        manifest.index("patches/prism-mascots.js"))
        self.assertLess(manifest.index("patches/prism-mascots.js"),
                        manifest.index("patches/startup_ready.js"))
        index = _read("index.html")
        self.assertIn('<script src="./generated/patches/prism-mascots.js"></script>', index)
        self.assertLess(index.index("generated/patches/prism-vial.js"),
                        index.index("generated/patches/prism-mascots.js"))
        self.assertLess(index.index("generated/patches/prism-mascots.js"),
                        index.index("generated/bridge.core.js"))

    def test_notice_extended(self):
        notice = _read("src/patches/prism/NOTICE-PRISM.md")
        self.assertIn("slice D", notice)
        self.assertIn("reduced-motion-guard.js", notice)
        self.assertIn("mascot-hop-transition.js", notice)
        self.assertIn("dual-mascot-rig.js", notice)
        self.assertIn("3eac5a052c5b9e4c", notice)
        self.assertIn("e1aa6a65089724b1", notice)
        self.assertIn("9bddc7a044c07881", notice)
        self.assertIn("octopath", notice)
        self.assertIn("tavern-atlas-data.js", notice)

    def test_generated_bundle_carries_markers(self):
        bundle = _read("generated/patches/prism-mascots.js")
        self.assertIn("window.__agPrismMascots", bundle)
        self.assertIn("ag_prism_mascot", bundle)
        self.assertIn("__agDualMascotRig", bundle)
        self.assertIn("__agPrismMascotArt", bundle)
        self.assertIn("__agPrismMascotHop", bundle)
        self.assertIn("__agPrismReducedMotion", bundle)
        self.assertIn("mountDualMascotStage", bundle)
        self.assertIn("ag-cs-dual-stage", bundle)
        self.assertIn("ag-prism-mascot-hop-style", bundle)
        self.assertIn("octopath", bundle.lower(), "the deferral note must be in the bundle")
        self.assertTrue(bundle.startswith("(function(){"), "bundle must be IIFE-wrapped once")
        self.assertEqual(bundle.count("(function(){"), 1, "no double IIFE wrapper")


if __name__ == "__main__":
    unittest.main(verbosity=2)
