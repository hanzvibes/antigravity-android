#!/usr/bin/env python3
"""Tests for the Obsidian Prism theme-core slice (A).

web/src/patches/prism/* ports the theme core from RMvdesi/obsidian-prism
@ bf64fdc (v1.0.9-beta.2, GPL-3.0-only) into a fork patch bundle:
  - style.css trimmed to the theme-token layer (203,267 B -> 46,227 B
    flattened, 51 rules + 3 @property) by
    ~/workspace/antigravity-android-work/extract_prism_tokens.py
    (component rules for Prism-owned components and .agy-* anchors
    dropped; they travel with the slices that own them);
  - crystal-prism-core.js vendored verbatim (46,560 B);
  - ui-runtime.js (151,344 B) NOT vendored: the palette getters it
    owns (getEffectivePalette etc.) are reimplemented fork-side in
    palette.js, and the data-ag-cs-* attribute setter (which exists
    only in desktop ui-runtime.js) is written fork-side in attrs.js;
  - loader mirrors the upstream channel-builder shape (host guard ->
    live-cfg check -> __prismCodeHash-style CSS reuse -> .sync();
    teardown per REMOVE_EXPRESSION), with vendored code as bundle
    fragments instead of eval;
  - kill-switch: window.__AG_PRISM__ === false or localStorage
    ag_prism_enabled === 'false' | '0' disables the slice with zero
    injection (following the ag_desktop_mode precedent).

Checks:
  1. The node runtime test (test_prism_theme.mjs) proves the
     mechanisms with stubbed DOMs: kill-switch off (both off-ramps)
     = zero injection; default install (obsidian/dark, token CSS +
     host shim, live cfg, crystal exposed); setConfig validation +
     persistence + claude->warm map; theme follows fork body/html
     classes; second install is a no-op (hash reuse, one CSS write);
     destroy() removes CSS/attrs/observer and install() brings it
     back; crystal core falls back to 2D when WebGL2 is absent.
  2. The source fragments carry the ported markers, the trimmed CSS
     carries no component leakage, and the vendored crystal core is
     intact.
  3. The committed generated/patches/prism.js carries the same
     markers (the bundle must be regenerated with web/build.sh).

Run: python3 web/tests/test_prism_theme.py
(also driven by web/tests/selftest.sh)
"""

import os
import subprocess
import sys
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
WEB = os.path.join(ROOT, "web")


def _read(rel):
    with open(os.path.join(WEB, rel), encoding="utf-8", errors="ignore") as f:
        return f.read()


class PrismThemeTest(unittest.TestCase):
    def test_node_harness(self):
        proc = subprocess.run(
            ["node", os.path.join(WEB, "tests", "test_prism_theme.mjs")],
            capture_output=True,
            text=True,
        )
        self.assertEqual(proc.returncode, 0, "node test failed:\n%s\n%s" % (proc.stdout, proc.stderr))
        self.assertIn("test_prism_theme.mjs: OK", proc.stdout)

    def test_source_markers(self):
        config = _read("src/patches/prism/config.js")
        self.assertIn("ag_prism_enabled", config)
        self.assertIn("window.__AG_PRISM__ === false", config)
        self.assertIn("PRISM_VERSION = '1.0.9-beta.2+fork-a1';", config)
        palette = _read("src/patches/prism/palette.js")
        self.assertIn("function getEffectivePalette() {", palette)
        self.assertIn("pickOf(p, 'obsidian|warm|host', 'obsidian')", palette)
        self.assertIn("ui-runtime.js is 151,344 B and is NOT vendored", palette)
        self.assertIn("function isDarkTheme() {", palette)
        theme_css = _read("src/patches/prism/theme-css.js")
        self.assertIn("var PRISM_THEME_CSS = ", theme_css)
        self.assertIn("var PRISM_THEME_CSS_HASH = ", theme_css)
        self.assertIn("bf64fdc", theme_css)
        self.assertNotIn("&[data-ag-cs-", theme_css)
        host_vars = _read("src/patches/prism/host-vars.js")
        self.assertIn("--background:#101010;--foreground:#cccccc;--primary:#007acc;", host_vars)
        self.assertIn("PRISM_HOST_VARS_VERSION = 'host-v1';", host_vars)
        crystal = _read("src/patches/prism/crystal-core.js")
        self.assertIn("VENDORED VERBATIM, UNMODIFIED", crystal)
        self.assertIn("mountCrystalPrismBar", crystal)
        self.assertIn("root.__agCrystalPrismCore = factory();", crystal)
        attrs = _read("src/patches/prism/attrs.js")
        self.assertIn("function applyRootAttrs() {", attrs)
        self.assertIn("theme_sync (the theme authority)", attrs)
        loader = _read("src/patches/prism/loader.js")
        self.assertIn("data-prism-code-hash", loader)
        self.assertIn("function destroyPrism() {", loader)
        public_api = _read("src/patches/prism/public-api.js")
        self.assertIn("window.__agPrism = {", public_api)
        self.assertIn("getState: getPrismState,", public_api)
        self.assertTrue(public_api.rstrip().endswith("installPrism();"))
        notice = _read("src/patches/prism/NOTICE-PRISM.md")
        self.assertIn("RMvdesi", notice)
        self.assertIn("GPL-3.0", notice)
        self.assertIn("bf64fdc", notice)

    def test_trimmed_css_has_no_component_leakage(self):
        # The trimmed token CSS is a JSON string inside theme-css.js; check
        # the decoded CSS for selectors/properties that belong to component
        # rules (they must have been dropped by the extractor).
        import json
        import re

        src = _read("src/patches/prism/theme-css.js")
        m = re.search(r"var PRISM_THEME_CSS = (\".*?\");\n", src, re.S)
        self.assertIsNotNone(m, "PRISM_THEME_CSS string not found")
        css = json.loads(m.group(1))
        for bad in (".agy-", "data-testid", ".ag-cs-home", "step-plan",
                    "[role=", "::before", "::after", "conv-seat"):
            self.assertNotIn(bad, css, "trimmed CSS leaks component rule: %s" % bad)
        self.assertNotIn("&", css, "trimmed CSS must be flattened (no & left)")
        self.assertEqual(css.count("{"), css.count("}"), "unbalanced braces")
        # every host var the fork consumes is defined under obsidian + warm
        for palette in ("obsidian", "warm"):
            scope = "".join(
                part for part in css.split("}")
                if 'palette="%s"' % palette in part
            )
            for var in ("--background:", "--foreground:", "--primary:",
                        "--card:", "--sidebar:", "--muted:", "--border:"):
                self.assertIn(var, scope, "%s palette must define %s" % (palette, var))

    def test_manifest_and_index(self):
        manifest = _read("src.manifest")
        self.assertIn("bundle iife patches/prism.js", manifest)
        self.assertIn("src/patches/prism/public-api.js", manifest)
        self.assertLess(manifest.index("patches/prism.js"),
                        manifest.index("patches/startup_ready.js"))
        index = _read("index.html")
        self.assertIn('<script src="./generated/patches/prism.js"></script>', index)
        self.assertLess(index.index("generated/patches/prism.js"),
                        index.index("generated/bridge.core.js"))
        self.assertLess(index.index("generated/patches/theme_sync.js"),
                        index.index("generated/patches/prism.js"))

    def test_generated_bundle_carries_markers(self):
        bundle = _read("generated/patches/prism.js")
        self.assertIn("window.__agPrism", bundle)
        self.assertIn("ag_prism_enabled", bundle)
        self.assertIn("function getEffectivePalette() {", bundle)
        self.assertIn("--background:#0B0B0E", bundle)
        self.assertIn("--background:#101010", bundle)
        self.assertIn("mountCrystalPrismBar", bundle)
        self.assertTrue(bundle.startswith("(function(){"), "bundle must be IIFE-wrapped once")
        self.assertEqual(bundle.count("(function(){"), 1, "no double IIFE wrapper")


if __name__ == "__main__":
    unittest.main(verbosity=2)
