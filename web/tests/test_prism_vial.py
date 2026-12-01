#!/usr/bin/env python3
"""Tests for the Obsidian Prism context vial slice (C).

web/src/patches/prism-vial/* ports upstream Channel 13 ("Telemetry Bar
& Physical Vial") from RMvdesi/obsidian-prism @ bf64fdc
(v1.0.9-beta.2, GPL-3.0-only) into a fork patch bundle:
  - vial-core.js, capsule-skin.js, pulse-vial-bridge.js,
    inline-fallback.js vendored VERBATIM (only a fork provenance
    header added above the original content);
  - the Node sidecar server (vendor/pulse-dashboard/sidecars/panel/)
    NOT vendored and NOT fetched: in-page code never sees it upstream
    either (the desktop host injects results via agPulseHost.getMetrics
    or the __agPrismMetricsCall string bridge);
  - adapter.js + public-api.js are fork-side originals: gating
    (default OFF via localStorage ag_prism_vial / shared config
    telemetryModule / window.__AG_PRISM_VIAL__), bar-first mount order
    (the vial attaches into the telemetry bar's shadow DOM), a
    MutationObserver that mounts once the conversation renders (the
    bundles run before React does), and probe().dataSource
    (external vs local-estimate vs none).

Data source on Android is the vendored inline-fallback's
LOCAL-ESTIMATE mode only: model from the trigger aria-label,
usedTokens from the last 4 message bubbles (chars/3.2 + 8,400, clamp
4,200-512,000, maxTokens 512,000), tps/ttft null, connection
'local-estimate'. There is no native metrics bridge to build from:
web/main.js contains zero occurrences of agPulseHost,
__agPrismMetrics*, context-tokens or context-percent, and
bridge.core.js exposes no usage/quota data. Local-estimate is
demo-only, NOT real quota; probe().dataSource reports it and the vial
ships DISABLED by default for exactly that reason. A host-provided
agPulseHost.getMetrics / __agPrismMetricsCall wins automatically when
present (external snapshots beat local-estimate).

Checks:
  1. The node runtime test (test_prism_vial.mjs) proves the
     mechanisms with stubbed DOMs: vial off by default (zero
     injection); setEnabled() mounts the bar + the 96x220 vial canvas
     (only once the context card is open — upstream pt() returns early
     while the card is hidden); localStorage enable mounts via the DOM
     observer once the conversation renders; setConfig() cross-bundle
     mount; local-estimate math on a synthetic DOM (4x320 chars ->
     8,800; empty -> 8,400; huge -> capped 512,000; no label ->
     'Gemini 4'); a real agPulseHost.getMetrics wins (external fill
     0.5 / model); a hanging host times out (1,800 ms) and a rejecting
     host is retried once, both degrading to local-estimate; the
     __agPrismMetricsCall string bridge times out at 4.5 s and a
     resolving call wins; idempotent re-run; destroy() removes the
     bar/canvas/instance and reinstall works; slice-A kill-switch kills
     the vial; prefers-reduced-motion / motionLevel off force motion
     tier 'off'.
  2. The source fragments carry the ported markers, the vendored files
     are verbatim below their fork headers, and the sidecar files are
     absent (no fetch/XHR/WebSocket/localhost in any vendored file).
  3. The committed generated/patches/prism-vial.js carries the same
     markers (the bundle must be regenerated with web/build.sh).

Run: python3 web/tests/test_prism_vial.py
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
    "vial-core.js": "ffa11cb4d618d3b9",
    "capsule-skin.js": "a66c9d8d377f257b",
    "pulse-vial-bridge.js": "b43827f50a2c7778",
    "inline-fallback.js": "2c6b7d1849df9bda",
}

UPSTREAM_PATHS = {
    "vial-core.js": "vial-core.js",
    "capsule-skin.js": "vendor/pulse-dashboard/capsule-skin.js",
    "pulse-vial-bridge.js": "pulse-vial-bridge.js",
    "inline-fallback.js": "vendor/pulse-dashboard/inline-fallback.js",
}

# First line of the ORIGINAL upstream file (right below the fork header).
ORIGINAL_FIRST_LINES = {
    "vial-core.js": "(function (root, factory) {",
    "capsule-skin.js": "(function (root, factory) {",
    "pulse-vial-bridge.js": "(function(r,f){typeof exports==='object'?module.exports=f(r,require(",
    "inline-fallback.js": "(function(root,factory){",
}


def _read(rel):
    with open(os.path.join(WEB, rel), encoding="utf-8", errors="ignore") as f:
        return f.read()


class PrismVialTest(unittest.TestCase):
    def test_node_harness(self):
        proc = subprocess.run(
            ["node", os.path.join(WEB, "tests", "test_prism_vial.mjs")],
            capture_output=True,
            text=True,
        )
        self.assertEqual(proc.returncode, 0, "node test failed:\n%s\n%s" % (proc.stdout, proc.stderr))
        self.assertIn("test_prism_vial.mjs: OK", proc.stdout)

    def test_vendored_verbatim(self):
        for name, sha_prefix in VENDORED.items():
            src = _read("src/patches/prism-vial/%s" % name)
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
            self.assertNotIn("__agPrismVial", src, name)
            self.assertNotIn("ag_prism_vial", src, name)
            self.assertNotIn("__agTouchModelMenu", src, name)
            # No network surface: the sidecar is a Node process the
            # page never fetches (see the module docstring).
            self.assertNotIn("sidecar", src, name)
            self.assertNotIn("127.0.0.1", src, name)
            self.assertNotIn("localhost", src, name)
            self.assertNotIn("XMLHttpRequest", src, name)
            self.assertNotIn("WebSocket", src, name)

    def test_no_sidecar(self):
        vial_dir = os.path.join(WEB, "src", "patches", "prism-vial")
        names = set(os.listdir(vial_dir))
        self.assertNotIn("sidecars", names, "sidecar server must NOT be vendored")
        self.assertEqual(
            names,
            set(VENDORED) | {"adapter.js", "public-api.js"},
            "unexpected files in prism-vial/",
        )

    def test_adapter_markers(self):
        adapter = _read("src/patches/prism-vial/adapter.js")
        self.assertIn("ag_prism_vial", adapter)
        self.assertIn("window.__AG_PRISM_VIAL__ === true", adapter)
        self.assertIn("function isPrismVialEnabled() {", adapter)
        self.assertIn("function mountPrismVial() {", adapter)
        self.assertIn("function destroyPrismVialController() {", adapter)
        self.assertIn("function mirrorVialConfig() {", adapter, "flag/config mirror (bridge idles on data-ag-cs-telemetry off)")
        self.assertIn("function armVialObserver() {", adapter, "DOM observer for late-rendered conversations")
        self.assertIn("function probePrismVialDataSource() {", adapter)
        self.assertIn("LOCAL-ESTIMATE", adapter)
        self.assertIn("local-estimate", adapter)
        self.assertIn("telemetryModule: 'on'", adapter, "bar sync forces immediate mount")
        self.assertIn("canvas[data-vial-canvas=\"true\"]", adapter)
        public_api = _read("src/patches/prism-vial/public-api.js")
        self.assertIn("window.__agPrismVial = {", public_api)
        self.assertIn("probe: probePrismVial,", public_api)
        self.assertTrue(public_api.rstrip().endswith("installPrismVial();"))

    def test_slice_a_telemetry_flag(self):
        config = _read("src/patches/prism/config.js")
        self.assertIn("telemetryModule: 'off'", config, "telemetryModule must default OFF in the shared config")
        palette = _read("src/patches/prism/palette.js")
        self.assertIn("if (patch.telemetryModule !== undefined) {", palette)
        self.assertIn("pickOf(patch.telemetryModule, 'auto|on|off', state.cfg.telemetryModule)", palette)
        self.assertIn("function getTelemetryModule() {", palette)
        loader = _read("src/patches/prism/loader.js")
        self.assertIn("function notifyPrismVial() {", loader)
        self.assertIn("notifyPrismVial();", loader)
        attrs = _read("src/patches/prism/attrs.js")
        self.assertIn("'telemetry'", attrs, "data-ag-cs-telemetry must be set for the bridge off-check")
        self.assertIn("'telemetry': getTelemetryModule()", attrs)

    def test_manifest_and_index(self):
        manifest = _read("src.manifest")
        self.assertIn("bundle iife patches/prism-vial.js", manifest)
        self.assertIn("src/patches/prism-vial/vial-core.js", manifest)
        self.assertIn("src/patches/prism-vial/capsule-skin.js", manifest)
        self.assertIn("src/patches/prism-vial/pulse-vial-bridge.js", manifest)
        self.assertIn("src/patches/prism-vial/inline-fallback.js", manifest)
        self.assertIn("src/patches/prism-vial/adapter.js", manifest)
        self.assertIn("src/patches/prism-vial/public-api.js", manifest)
        # Load order: Ch13 order (vial-core -> capsule-skin -> bridge
        # -> fallback), vendored files before the adapter, adapter
        # before public-api, whole vial bundle after slice B and
        # before startup_ready.
        self.assertLess(manifest.index("prism-vial/vial-core.js"),
                        manifest.index("prism-vial/capsule-skin.js"))
        self.assertLess(manifest.index("prism-vial/capsule-skin.js"),
                        manifest.index("prism-vial/pulse-vial-bridge.js"))
        self.assertLess(manifest.index("prism-vial/pulse-vial-bridge.js"),
                        manifest.index("prism-vial/inline-fallback.js"))
        self.assertLess(manifest.index("prism-vial/inline-fallback.js"),
                        manifest.index("prism-vial/adapter.js"))
        self.assertLess(manifest.index("prism-vial/adapter.js"),
                        manifest.index("prism-vial/public-api.js"))
        self.assertLess(manifest.index("patches/prism-picker.js"),
                        manifest.index("patches/prism-vial.js"))
        self.assertLess(manifest.index("patches/prism-vial.js"),
                        manifest.index("patches/startup_ready.js"))
        index = _read("index.html")
        self.assertIn('<script src="./generated/patches/prism-vial.js"></script>', index)
        self.assertLess(index.index("generated/patches/prism-picker.js"),
                        index.index("generated/patches/prism-vial.js"))
        self.assertLess(index.index("generated/patches/prism-vial.js"),
                        index.index("generated/bridge.core.js"))

    def test_notice_extended(self):
        notice = _read("src/patches/prism/NOTICE-PRISM.md")
        self.assertIn("slice C", notice)
        self.assertIn("vial-core.js", notice)
        self.assertIn("capsule-skin.js", notice)
        self.assertIn("pulse-vial-bridge.js", notice)
        self.assertIn("inline-fallback.js", notice)
        self.assertIn("ffa11cb4d618d3b9", notice)
        self.assertIn("local-estimate", notice)
        self.assertIn("sidecar", notice)

    def test_generated_bundle_carries_markers(self):
        bundle = _read("generated/patches/prism-vial.js")
        self.assertIn("window.__agPrismVial", bundle)
        self.assertIn("ag_prism_vial", bundle)
        self.assertIn("__agVialCore", bundle)
        self.assertIn("__agPrismCapsuleSkin", bundle)
        self.assertIn("__agCsPulseVialBridge", bundle)
        self.assertIn("__agPrismTelemetry", bundle)
        self.assertIn("mountPhysicalWaterVial", bundle)
        self.assertIn("ag-pulse-status-bar", bundle)
        self.assertIn("local-estimate", bundle)
        self.assertIn("data-vial-canvas", bundle)
        # The adapter's own header discusses the sidecar exclusion, so
        # check for actual sidecar module names instead of the path.
        self.assertNotIn("delegated-usage", bundle, "sidecar server must NOT be vendored")
        self.assertNotIn("background-worker", bundle, "sidecar server must NOT be vendored")
        self.assertTrue(bundle.startswith("(function(){"), "bundle must be IIFE-wrapped once")
        self.assertEqual(bundle.count("(function(){"), 1, "no double IIFE wrapper")


if __name__ == "__main__":
    unittest.main(verbosity=2)
