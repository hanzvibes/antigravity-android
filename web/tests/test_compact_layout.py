#!/usr/bin/env python3
"""Tests for the compact layout (fork, PR #32) in web/jetbox.css +
web/src/patches/web_optimizations/bundle.js.

Idea only from WhiteBr1ck/agy-powertools ("compact layout"): tighten
line-height to ~1.4, paragraph/message spacing, tool-row and composer
padding. Implemented from scratch in the fork — NO powertools code used.

What the slice does (all rules scoped under html[data-ag-compact="1"],
set by bundle.js, ON by default; off via window.__AG_COMPACT_LAYOUT__
=== false or localStorage ag_compact_layout === 'false' | '0'):
  A.  Message line-height ~1.4: [data-testid="user-message"] /
      [data-testid="agent-response"] (inheritance) + [data-markdown-root]
      (core: text-base leading-relaxed = 1.625) + the .leading-relaxed /
      .leading-normal / .leading-7 / .leading-6 / .text-base utilities
      used on message text. Code keeps line-height 1.6 (guard rule).
  B.  Paragraph/message spacing: markdown p+p margin-top 8 -> 4px;
      h1/h2 margin-top 24 -> 16px, h3/h4 12 -> 8px; hr margins 24 ->
      16px; first/last user turn padding-top 24 -> 12px (middle turns
      stay pt-0.5 = 2px); pending mt-3.5 14 -> 8px, mt-[22px] 22 -> 12px.
  C.  Subagent-group content padding py-1 4 -> 2px (rows keep the
      core's min-h-8 = 32px; nothing here shrinks a tap target below
      the core's lowest interactive height, min-h-7 = 28px).
  D.  Composer card outer padding p-1 4 -> 2px (composer input itself
      untouched).

Deliberately NOT touched: font sizes anywhere; the PR #5 Okaidia
palette / code line-height 1.6; the welcome screen
([data-testid="coordinator-welcome"]); the model picker /
touch_model_menu; the composer input; Prism theme/host vars; the
tablet viewport/scale mechanism.

Checks:
  1. Compact section present, every rule scoped under
     html[data-ag-compact="1"], no font-size, no forbidden selectors.
  2. Exact values: line-height 1.4 (x2) + 1.6 code guard (x1), the
     spacing values above, exactly 4 !important declarations (headings
     + dividers — the core sets those with !important utilities in
     @layer utilities, so B2/B3 live in @layer ag-compact, declared
     here before Tailwind's layers: for !important the EARLIEST layer
     wins; the other rules stay unlayered so they beat the utilities
     as normal declarations).
  3. Okaidia palette guards still hold (same list as
     test_code_readability.py); Prism sections + host vars + NOTICE
     untouched vs the pre-slice base main @ a0b1c38; tablet-scale.js
     byte-identical to base. src.manifest and index.html carry ONLY
     the PR #33 usage_dashboard wiring delta vs base (asserted
     exactly in test_host_vars_untouched — the compact section
     slicing also ends at the next banner-delimited fork section
     instead of EOF, so PR #33's appended CSS section is not
     counted as compact rules).
  4. Toggle fragment in bundle.js mirrors prism/config.js (both
     off-ramps, absent key = enabled); rebuilt generated bundle
     carries it; the ONLY generated file that differs from base is
     web/generated/patches/web_optimizations.js.
  5. Node harnesses: test_compact_layout.mjs (vm toggle off-ramps)
     and test_compact_layout_cdp.mjs (real Chrome computed styles
     before/after at 900/390/1280, 0 JS errors).
  6. Negative control: the pre-slice base has no compact marker and
     no toggle.

Run: python3 web/tests/test_compact_layout.py
(also driven by web/tests/selftest.sh)
"""

import os
import re
import subprocess
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
WEB = os.path.join(ROOT, "web")
JETBOX = os.path.join(WEB, "jetbox.css")
BUNDLE_SRC = os.path.join(
    WEB, "src", "patches", "web_optimizations", "bundle.js")
BUNDLE_GEN = os.path.join(WEB, "generated", "patches", "web_optimizations.js")

# Pre-slice base: main @ a0b1c38 (PR #31 merged). The negative control
# pins this SHA instead of the moving `main` branch (same pattern as
# test_rich_approvals.py).
PRE_SLICE_BASE = "a0b1c3806c905156beb2b1e374255ad37d151272"

MARKER = "/* Compact layout (fork, PR #32)"

# Palette values that must NOT change (copied from
# test_code_readability.py — same guards, same values).
PALETTE_GUARDS = [
    "--syntax-keyword: #66d9ef;",  # dark okaidia
    "--syntax-string: #a6e22e;",
    "--syntax-function: #e6db74;",
    "--syntax-keyword: #07a;",  # light prism default
    "--syntax-string: #5c8a00;",
    "--syntax-inserted: #5c8a00;",
    "--syntax-attr-name: #5c8a00;",
    "--syntax-builtin: #5c8a00;",
    "--syntax-function: #dd4a68;",
]

TOGGLE_MARKERS = [
    "__AG_COMPACT_LAYOUT__",
    "ag_compact_layout",
    "data-ag-compact",
    "setAttribute('data-ag-compact', '1')",
]


def _read(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8", errors="ignore") as f:
        return f.read()


def _git_show_at(sha, rel):
    proc = subprocess.run(
        ["git", "show", "%s:%s" % (sha, rel)],
        cwd=ROOT, capture_output=True, text=True,
    )
    return proc.stdout if proc.returncode == 0 else None


def _strip_comments(css):
    return re.sub(r"/\*.*?\*/", "", css, flags=re.S)


def _compact_section():
    css = _read("web/jetbox.css")
    start = css.index(MARKER)
    # The section ends at the next banner-delimited fork section
    # (PR #33's usage dashboard starts with a `/* ===` banner) or at
    # EOF when this is still the last section. Slicing to EOF broke
    # when PR #33 appended its section: the dashboard rules (scoped
    # under data-ag-usage-dashboard, with their own font-sizes) were
    # counted as compact rules.
    end = css.find("\n/* ===", start)
    if end == -1:
        end = len(css)
    return css[start:end], css[:start]


class CompactSectionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.section, cls.before = _compact_section()
        cls.code = _strip_comments(cls.section)

    def test_section_present_and_scoped(self):
        self.assertIn('html[data-ag-compact="1"]', self.section)
        # Every rule selector in the section (except the @layer wrapper
        # line) must carry the compact attribute scope.
        for line in self.code.splitlines():
            s = line.strip()
            if s.endswith("{") and not s.startswith("@layer"):
                self.assertIn('html[data-ag-compact="1"]', s,
                              "unscoped rule in compact section: %s" % s)
        self.assertGreaterEqual(
            self.code.count('html[data-ag-compact="1"]'), 10,
            "expected >= 10 scoped selectors in the compact section")

    def test_no_font_size_in_compact_section(self):
        self.assertNotIn("font-size", self.code,
                         "compact section must never change font sizes")

    def test_no_forbidden_areas(self):
        for bad in ("coordinator-welcome", "touch_model_menu",
                    "model-selector", "tablet-scale", ".style.zoom",
                    "prism", "ag_prism"):
            self.assertNotIn(bad, self.code.lower(),
                             "compact section touches a forbidden area: %s" % bad)

    def test_line_height_values(self):
        self.assertEqual(self.code.count("line-height: 1.4;"), 2,
                         "expected exactly 2 line-height: 1.4 rules (A1 + A2)")
        self.assertEqual(self.code.count("line-height: 1.6;"), 1,
                         "expected exactly 1 line-height: 1.6 rule (code guard)")
        for bad in ("line-height: 1.5;", "line-height: 1.625;",
                    "line-height: 1.625", "line-height: 1.375;"):
            self.assertNotIn(bad, self.code)

    def test_spacing_values(self):
        for want in ("margin-top: 4px;", "margin-top: 16px !important;",
                     "margin-top: 8px !important;",
                     "margin-top: 1rem !important;",
                     "margin-bottom: 1rem !important;",
                     "padding-top: 12px;", "margin-top: 8px;",
                     "margin-top: 12px;", "padding-top: 2px;",
                     "padding-bottom: 2px;", "padding: 2px;"):
            self.assertIn(want, self.code, "missing compact rule: %s" % want)

    def test_important_only_for_headings_and_dividers(self):
        # Exactly 4 !important declarations, all inside @layer
        # ag-compact (headings h1-h4 + hr). The layer matters: the
        # core's !important utilities live in @layer utilities, and
        # for !important the EARLIEST layer wins.
        self.assertEqual(self.code.count("!important"), 4,
                         "expected exactly 4 !important declarations")
        self.assertIn("@layer ag-compact", self.code)
        layer_start = self.code.index("@layer ag-compact")
        layer_end = self.code.index("}", self.code.index(
            "margin-bottom: 1rem !important;", layer_start)) + 1
        layer_block = self.code[layer_start:layer_end]
        self.assertEqual(layer_block.count("!important"), 4,
                         "all !important declarations must be in @layer ag-compact")
        for frag in ("[data-markdown-root] h1", "[data-markdown-root] h2",
                     "[data-markdown-root] h3", "[data-markdown-root] h4",
                     ".md-divider-spacing hr"):
            self.assertIn(frag, layer_block, "missing from layer: %s" % frag)

    def test_braces_balanced(self):
        css = _read("web/jetbox.css")
        self.assertEqual(css.count("{"), css.count("}"),
                         "unbalanced braces in jetbox.css")
        self.assertEqual(self.section.count("{"), self.section.count("}"),
                         "unbalanced braces in compact section")

    def test_palette_untouched(self):
        css = _read("web/jetbox.css")
        for guard in PALETTE_GUARDS:
            self.assertIn(guard, css, "palette changed: %s" % guard)
        # Code line-height 1.6 still appears exactly twice (light +
        # dark Prism themes) outside the compact section.
        self.assertEqual(self.before.count("line-height: 1.6;"), 2)


class UntouchedVsBaseTest(unittest.TestCase):
    def test_prism_sections_untouched(self):
        # Everything before the compact marker must be byte-identical
        # to the pre-slice base (Prism themes + all vendored CSS),
        # ignoring the blank line(s) the append itself added directly
        # before the marker.
        base = _git_show_at(PRE_SLICE_BASE, "web/jetbox.css")
        self.assertIsNotNone(base, "base jetbox.css not found")
        _, before = _compact_section()
        self.assertEqual(before.rstrip("\n"), base.rstrip("\n"),
                         "jetbox.css before the compact marker differs from base")

    def test_host_vars_untouched(self):
        for rel in ("web/src/patches/prism/theme-css.js",
                    "web/src/patches/prism/host-vars.js",
                    "web/src/patches/web_optimizations/tablet-scale.js"):
            base = _git_show_at(PRE_SLICE_BASE, rel)
            self.assertIsNotNone(base, "base %s not found" % rel)
            self.assertEqual(_read(rel), base,
                             "%s differs from the pre-slice base" % rel)
        # src.manifest and index.html are NOT byte-identical to base
        # anymore: PR #33 wires the usage_dashboard bundle into both.
        # The ONLY delta vs base must be that wiring (asserted exactly
        # below), so an unrelated edit still fails this test.
        base_manifest = _git_show_at(PRE_SLICE_BASE, "web/src.manifest")
        self.assertIsNotNone(base_manifest, "base manifest not found")
        expected_manifest = base_manifest.replace(
            "src/patches/prism-mascots/public-api.js\n"
            "\n"
            "bundle iife patches/startup_ready.js",
            "src/patches/prism-mascots/public-api.js\n"
            "\n"
            "bundle iife patches/usage_dashboard.js\n"
            "src/patches/usage-dashboard/adapter.js\n"
            "src/patches/usage-dashboard/public-api.js\n"
            "\n"
            "bundle iife patches/startup_ready.js")
        self.assertEqual(_read("web/src.manifest"), expected_manifest,
                         "src.manifest differs from base by more than the usage_dashboard wiring")
        base_index = _git_show_at(PRE_SLICE_BASE, "web/index.html")
        self.assertIsNotNone(base_index, "base index.html not found")
        expected_index = base_index.replace(
            "prism-mascots.js -> bridge.core.js",
            "prism-mascots.js -> usage_dashboard.js -> bridge.core.js")
        expected_index = expected_index.replace(
            '    <script src="./generated/patches/prism-mascots.js"></script>\n'
            '    <script src="./generated/bridge.core.js"></script>',
            '    <script src="./generated/patches/prism-mascots.js"></script>\n'
            '    <!-- Local usage dashboard (fork, PR #33): "Pemakaian" button next\n'
            '         to the model selector trigger, dropdown panel with session\n'
            '         stats counted locally from the rendered DOM (messages, agent\n'
            '         replies, characters sent, session duration, current model).\n'
            '         ON by default (ag_usage_dashboard); token/quota/cost are NOT\n'
            '         shown — the fork has no source for them, and the panel says\n'
            '         so. No network, no credentials, no Java/gateway code. -->\n'
            '    <script src="./generated/patches/usage_dashboard.js"></script>\n'
            '    <script src="./generated/bridge.core.js"></script>')
        self.assertEqual(_read("web/index.html"), expected_index,
                         "index.html differs from base by more than the usage_dashboard wiring")
        # Host-var counts, before/after (theme-css.js carries the
        # obsidian + warm host-var sets).
        theme_css = _read("web/src/patches/prism/theme-css.js")
        self.assertEqual(theme_css.count("--background:"), 6)
        self.assertEqual(theme_css.count("--foreground:"), 6)
        host_vars = _read("web/src/patches/prism/host-vars.js")
        self.assertIn("--background:#101010;--foreground:#cccccc;--primary:#007acc;",
                      host_vars)

    def test_prism_notice_intact(self):
        notice = _read("web/src/patches/prism/NOTICE-PRISM.md")
        self.assertIn("RMvdesi", notice)
        self.assertIn("GPL-3.0", notice)
        self.assertIn("bf64fdc", notice)


class ToggleFragmentTest(unittest.TestCase):
    def test_bundle_source_markers(self):
        src = _read("web/src/patches/web_optimizations/bundle.js")
        for marker in TOGGLE_MARKERS:
            self.assertIn(marker, src, "missing toggle marker: %s" % marker)
        # Both off-ramps, mirroring prism/config.js exactly.
        self.assertIn("window.__AG_COMPACT_LAYOUT__ === false", src)
        self.assertIn("getItem('ag_compact_layout')", src)
        self.assertIn("=== 'false'", src)
        self.assertIn("=== '0'", src)
        # The flag is set before React renders: the fragment sits
        # before the event-optimization installers, in the synchronous
        # bundle (index.html loads it without defer, before main.js).
        self.assertLess(src.index("data-ag-compact"),
                        src.index("installEventOptimizations(global, doc)"))
        index = _read("web/index.html")
        self.assertIn('<script src="./generated/patches/web_optimizations.js"></script>',
                      index)
        self.assertNotIn('defer src="./generated/patches/web_optimizations.js"',
                         index)

    def test_generated_bundle_carries_flag(self):
        bundle = _read("web/generated/patches/web_optimizations.js")
        for marker in TOGGLE_MARKERS:
            self.assertIn(marker, bundle, "missing marker: %s" % marker)
        # Tablet scale still in the same generated bundle (no churn
        # in the fragment order).
        self.assertIn("installTabletScale", bundle)
        self.assertNotIn(".style.zoom", bundle)

    def test_no_other_generated_churn(self):
        proc = subprocess.run(
            ["git", "diff", "--name-only", PRE_SLICE_BASE, "--", "web/generated"],
            cwd=ROOT, capture_output=True, text=True,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        changed = [ln for ln in proc.stdout.splitlines() if ln.strip()]
        self.assertEqual(changed, ["web/generated/patches/web_optimizations.js"],
                         "unexpected generated churn: %s" % changed)


class NodeRuntimeTest(unittest.TestCase):
    def _run_node(self, name):
        proc = subprocess.run(
            ["node", os.path.join(WEB, "tests", name)],
            capture_output=True, text=True,
        )
        self.assertEqual(
            proc.returncode, 0,
            "node test %s failed:\n%s\n%s" % (name, proc.stdout, proc.stderr),
        )

    def test_node_vm_toggle(self):
        self._run_node("test_compact_layout.mjs")

    def test_node_cdp_computed_styles(self):
        self._run_node("test_compact_layout_cdp.mjs")


class SelftestWiringTest(unittest.TestCase):
    def test_selftest_wiring(self):
        selftest = _read("web/tests/selftest.sh")
        self.assertIn('python3 "$ROOT/web/tests/test_compact_layout.py"',
                      selftest)


class NegativeControlTest(unittest.TestCase):
    def test_negative_control_base_lacks_slice(self):
        base_css = _git_show_at(PRE_SLICE_BASE, "web/jetbox.css")
        self.assertIsNotNone(base_css)
        self.assertNotIn("Compact layout (fork, PR #32)", base_css)
        self.assertNotIn("data-ag-compact", base_css)
        base_bundle = _git_show_at(
            PRE_SLICE_BASE, "web/src/patches/web_optimizations/bundle.js")
        self.assertIsNotNone(base_bundle)
        self.assertNotIn("ag_compact_layout", base_bundle)
        self.assertNotIn("__AG_COMPACT_LAYOUT__", base_bundle)


if __name__ == "__main__":
    unittest.main(verbosity=2)
