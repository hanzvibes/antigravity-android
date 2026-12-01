#!/usr/bin/env python3
"""Tests for the Obsidian Prism 2D model picker slice (B).

web/src/patches/prism-picker/* ports the 2D picker from
RMvdesi/obsidian-prism @ bf64fdc (v1.0.9-beta.2, GPL-3.0-only) into a
fork patch bundle:
  - model-catalog.js, host-bridge.js, orch-live-badge.js,
    periodic-2d-style.js, periodic-2d-view.js, periodic-2d-sync.js,
    periodic-2d-picker.js vendored VERBATIM (only a fork provenance
    header added above the original content);
  - periodic-picker-stub.js NOT vendored: its two-phase load needs a
    __agPrismSetting("request-periodic-picker") channel the fork does
    not have, and the full 2D set ships in this bundle anyway;
  - periodic-picker.js (312 KB) + keyboard-3d-gl.js (571 KB) NOT
    vendored: 2D only, by design;
  - adapter.js + public-api.js are fork-side originals: gating
    (default OFF via localStorage ag_prism_picker / shared config
    picker / window.__AG_PRISM_PICKER__), mount/destroy, and the
    touch_model_menu suspend/resume coordination (the picker owns the
    model trigger while mounted; the fork's touch_model_menu arms
    nothing and registers no rows in that window).

Host-bridge rebind (evidence, not edits): host-bridge.js is verbatim
because its fiber-first reader matches prop names that literally exist
in this fork's web/main.js (setModelConfigByLabelForConversation 3x,
setCurrentModelConfigByLabel 2x, visibleModelConfigs 8x,
getModelConfigForConversation 3x, effortIndex 3x, modelOptions 4x,
selectedModel 16x, currentModelConfig 27x, setIsOpen 29x,
setSelectedModel 15x). The guaranteed commit path is the DOM fallback
(click the [data-testid="model-selector-panel"] item by exact label);
probe().hostContext reports which path resolves live.

Checks:
  1. The node runtime test (test_prism_picker.mjs) proves the
     mechanisms with stubbed DOMs: picker off by default (zero
     injection, touch_model_menu untouched); localStorage enable mounts
     CSS + marker + controller + suspends touch_model_menu;
     setEnabled() runtime toggle + persistence + resume; setConfig()
     cross-bundle mount; DOM-fallback commit clicks the native menu
     item; fiber-shaped mock commit calls
     setModelConfigByLabelForConversation; catalog maps a known label
     to a slot (and real fork labels stay aux-only); open() mounts the
     2D grid root, close() removes it; idempotent re-run; destroy()
     removes owned DOM/CSS/globals and resumes touch_model_menu;
     slice-A kill-switch kills the picker too; touch suspend/resume.
  2. The source fragments carry the ported markers, the vendored files
     are verbatim below their fork headers, and the 3D/stub files are
     absent.
  3. The committed generated/patches/prism-picker.js carries the same
     markers (the bundle must be regenerated with web/build.sh).

Run: python3 web/tests/test_prism_picker.py
(also driven by web/tests/selftest.sh)
"""

import hashlib
import os
import subprocess
import sys
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
WEB = os.path.join(ROOT, "web")
UPSTREAM = "/home/hatch/workspace/antigravity-android-work/obsidian-prism/vendor/periodic-picker"

# sha256 of the ORIGINAL upstream files (below the fork header).
VENDORED = {
    "model-catalog.js": "e8740b4b13bc895a",
    "host-bridge.js": "336c772c727217e6",
    "orch-live-badge.js": "f71df1932e7ee3ea",
    "periodic-2d-style.js": "b741f276b7a3f850",
    "periodic-2d-view.js": "0054de6827d9e0c2",
    "periodic-2d-sync.js": "6a1225903119ee81",
    "periodic-2d-picker.js": "d27ead289b452268",
}

# First line of the ORIGINAL upstream file (right below the fork header).
ORIGINAL_FIRST_LINES = {
    "model-catalog.js": "/**",
    "host-bridge.js": "/**",
    "orch-live-badge.js": "/**",
    "periodic-2d-style.js": "// Obsidian Prism - Standard 2D Periodic Model Picker Styles",
    "periodic-2d-view.js": "// Obsidian Prism - Standard 2D Periodic Table View",
    "periodic-2d-sync.js": "// Obsidian Prism - Standard 2D Periodic Picker DOM",
    "periodic-2d-picker.js": "// Obsidian Prism - Standard 2D Periodic Model Picker Controller",
}


def _read(rel):
    with open(os.path.join(WEB, rel), encoding="utf-8", errors="ignore") as f:
        return f.read()


class PrismPickerTest(unittest.TestCase):
    def test_node_harness(self):
        proc = subprocess.run(
            ["node", os.path.join(WEB, "tests", "test_prism_picker.mjs")],
            capture_output=True,
            text=True,
        )
        self.assertEqual(proc.returncode, 0, "node test failed:\n%s\n%s" % (proc.stdout, proc.stderr))
        self.assertIn("test_prism_picker.mjs: OK", proc.stdout)

    def test_vendored_verbatim(self):
        for name, sha_prefix in VENDORED.items():
            src = _read("src/patches/prism-picker/%s" % name)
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
                with open(os.path.join(UPSTREAM, name), encoding="utf-8") as f:
                    self.assertEqual(original, f.read(), "%s differs from the clone" % name)
            # No fork edits inside vendored files: the fork's own patch
            # namespaces must not appear in them.
            self.assertNotIn("__agTouchModelMenu", src, name)
            self.assertNotIn("__agPrismPicker", src, name)
            self.assertNotIn("ag_prism_picker", src, name)

    def test_no_3d_no_stub(self):
        picker_dir = os.path.join(WEB, "src", "patches", "prism-picker")
        names = set(os.listdir(picker_dir))
        self.assertNotIn("periodic-picker.js", names, "3D picker must NOT be vendored")
        self.assertNotIn("keyboard-3d-gl.js", names, "3D GL must NOT be vendored")
        self.assertNotIn("periodic-picker-stub.js", names, "stub must NOT be vendored")
        self.assertEqual(
            names,
            set(VENDORED) | {"adapter.js", "public-api.js"},
            "unexpected files in prism-picker/",
        )

    def test_adapter_markers(self):
        adapter = _read("src/patches/prism-picker/adapter.js")
        self.assertIn("ag_prism_picker", adapter)
        self.assertIn("window.__AG_PRISM_PICKER__ === true", adapter)
        self.assertIn("function isPrismPickerEnabled() {", adapter)
        self.assertIn("function suspendTouchModelMenu() {", adapter)
        self.assertIn("function resumeTouchModelMenu() {", adapter)
        self.assertIn("function mountPrismPicker() {", adapter)
        self.assertIn("function destroyPrismPickerController() {", adapter)
        self.assertIn("destroying", adapter, "re-entrancy guard for close()->sync() re-mount")
        self.assertIn("function probePrismPickerHostContext() {", adapter)
        self.assertIn("setModelConfigByLabelForConversation", adapter)
        self.assertIn("HOST-BRIDGE REBIND", adapter)
        self.assertIn("TOUCH_MODEL_MENU COLLISION", adapter)
        public_api = _read("src/patches/prism-picker/public-api.js")
        self.assertIn("window.__agPrismPicker = {", public_api)
        self.assertIn("probe: probePrismPicker,", public_api)
        self.assertTrue(public_api.rstrip().endswith("installPrismPicker();"))

    def test_slice_a_picker_flag(self):
        config = _read("src/patches/prism/config.js")
        self.assertIn("picker: 'off'", config, "picker must default OFF in the shared config")
        palette = _read("src/patches/prism/palette.js")
        self.assertIn("if (patch.picker !== undefined) {", palette)
        self.assertIn("pickOf(patch.picker, 'on|off', state.cfg.picker)", palette)
        loader = _read("src/patches/prism/loader.js")
        self.assertIn("function notifyPrismPicker() {", loader)
        self.assertIn("notifyPrismPicker();", loader)

    def test_touch_menu_suspend_markers(self):
        state = _read("src/patches/touch_model_menu/state.js")
        self.assertIn("suspended: false", state)
        install = _read("src/patches/touch_model_menu/install.js")
        self.assertIn("if (state.suspended) return;", install)
        scan = _read("src/patches/touch_model_menu/scan.js")
        self.assertIn("if (state.suspended) {", scan)
        self.assertIn("if (state.suspended) return;", scan)
        public_api = _read("src/patches/touch_model_menu/public-api.js")
        self.assertIn("suspend: function () {", public_api)
        self.assertIn("resume: function () {", public_api)
        self.assertIn("suspended: state.suspended,", public_api)

    def test_manifest_and_index(self):
        manifest = _read("src.manifest")
        self.assertIn("bundle iife patches/prism-picker.js", manifest)
        self.assertIn("src/patches/prism-picker/model-catalog.js", manifest)
        self.assertIn("src/patches/prism-picker/host-bridge.js", manifest)
        self.assertIn("src/patches/prism-picker/periodic-2d-view.js", manifest)
        self.assertIn("src/patches/prism-picker/periodic-2d-sync.js", manifest)
        self.assertIn("src/patches/prism-picker/periodic-2d-picker.js", manifest)
        self.assertIn("src/patches/prism-picker/adapter.js", manifest)
        self.assertIn("src/patches/prism-picker/public-api.js", manifest)
        # Load order: view before sync (sync attaches __sync to the view),
        # vendored files before the adapter, adapter before public-api,
        # whole picker bundle after slice A and before startup_ready.
        self.assertLess(manifest.index("periodic-2d-view.js"),
                        manifest.index("periodic-2d-sync.js"))
        self.assertLess(manifest.index("periodic-2d-picker.js"),
                        manifest.index("prism-picker/adapter.js"))
        self.assertLess(manifest.index("prism-picker/adapter.js"),
                        manifest.index("prism-picker/public-api.js"))
        self.assertLess(manifest.index("patches/prism.js"),
                        manifest.index("patches/prism-picker.js"))
        self.assertLess(manifest.index("patches/prism-picker.js"),
                        manifest.index("patches/startup_ready.js"))
        index = _read("index.html")
        self.assertIn('<script src="./generated/patches/prism-picker.js"></script>', index)
        self.assertLess(index.index("generated/patches/prism.js"),
                        index.index("generated/patches/prism-picker.js"))
        self.assertLess(index.index("generated/patches/prism-picker.js"),
                        index.index("generated/bridge.core.js"))

    def test_notice_extended(self):
        notice = _read("src/patches/prism/NOTICE-PRISM.md")
        self.assertIn("slice B", notice)
        self.assertIn("model-catalog.js", notice)
        self.assertIn("host-bridge.js", notice)
        self.assertIn("periodic-picker-stub.js", notice)
        self.assertIn("keyboard-3d-gl.js", notice)
        self.assertIn("Element grid vs real fork labels", notice)

    def test_generated_bundle_carries_markers(self):
        bundle = _read("generated/patches/prism-picker.js")
        self.assertIn("window.__agPrismPicker", bundle)
        self.assertIn("ag_prism_picker", bundle)
        self.assertIn("__agPeriodicModelCatalog", bundle)
        self.assertIn("__agPeriodicHostBridge", bundle)
        self.assertIn("__agPrismPeriodicPickerFactory", bundle)
        self.assertIn("mountPeriodicPicker", bundle)
        self.assertIn("commitModelOption", bundle)
        self.assertIn("ag-prism-periodic-picker-css", bundle)
        self.assertIn("ag-prism-periodic-picker-root", bundle)
        self.assertNotIn("__agPrismKeyboard3D", bundle, "3D keyboard GL must NOT be vendored")
        self.assertNotIn("__agPrismPeriodicKeyboard3D", bundle, "3D picker must NOT be vendored")
        self.assertNotIn("__agPrismPeriodicStub", bundle, "stub must NOT be vendored")
        self.assertTrue(bundle.startswith("(function(){"), "bundle must be IIFE-wrapped once")
        self.assertEqual(bundle.count("(function(){"), 1, "no double IIFE wrapper")


if __name__ == "__main__":
    unittest.main(verbosity=2)
