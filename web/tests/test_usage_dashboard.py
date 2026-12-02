#!/usr/bin/env python3
"""Tests for the local usage dashboard (fork, PR #33) in
web/src/patches/usage-dashboard/* + web/jetbox.css.

Idea only from WhiteBr1ck/agy-powertools ("local usage dashboard"):
implemented from scratch in the fork — NO powertools code used.

DATA-SOURCE AUDIT (evidence in web/main.js, pinned by
test_audit_anchors below): the fork has NO real quota/token/cost
source. The core's own quota screen ("quota-progress-circle",
"Refresh quota and credits data", USER_QUOTA_FETCH_FAILED) is
server-fetched inside the core's React state, with no fork-accessible
API, window global, or gateway endpoint; bridge.core.js exposes no
usage data; and the Prism vial's local-estimate fallback (chars/3.2 +
8,400, clamped 4,200-512,000) is demo-only fabrication, NOT reused
here. What IS honestly measurable, from the rendered DOM:
  - user messages: [data-testid="user-input-step"] (1 render site)
    + [data-testid="voice-user-message"];
  - agent replies: [data-testid="agent-response"] (2 render sites)
    + [data-testid="voice-agent-message"];
  - characters sent: textContent length of
    [data-testid="user-message-bubble"];
  - session duration: Date.now() since the bundle loaded;
  - current model: the trigger's data-model-label.
Counts are scoped to [data-testid="conversation-view"] and exclude
[subagent-group-collapsible] descendants. Token/quota/cost are NOT
shown as numbers anywhere: the panel says "tidak tersedia", and
probe() reports tokensAvailable/quotaAvailable/costAvailable false.

What the slice does:
  - new bundle patches/usage_dashboard.js (adapter.js + public-api.js)
    from src/patches/usage-dashboard/, loaded in index.html after
    prism-mascots.js and before bridge.core.js;
  - a "Pemakaian" button inserted right after the model selector
    trigger, opening a dropdown panel with the five honest stats +
    the "tidak tersedia" note; MutationObserver + a short setTimeout
    retry chain (100/500/1500/4000 ms) cover the mount race (the
    bundle loads in <head> before the body parses);
  - ON by default, two off-ramps (window.__AG_USAGE_DASHBOARD__ ===
    false, localStorage ag_usage_dashboard 'false' | '0'), mirroring
    prism/config.js and the PR #32 compact toggle; setEnabled()
    toggles live without a reload;
  - a CSS section appended at the END of web/jetbox.css, scoped under
    html[data-ag-usage-dashboard="1"], using the app's own theme vars
    (--card, --foreground, --card-border, --muted-foreground);
    toggle + close buttons 28px (PR #32 tap-target floor), panel
    300px wide.

Deliberately NOT touched: the Okaidia code palette (PR #5), Prism
theme/host vars, the tablet viewport/scale mechanism (PR #7), the
model picker / touch_model_menu, the composer input, any Java /
gateway / native code, the core binary, auth.

Checks:
  1. The audit anchors exist in web/main.js with the exact counts
     (and agPulseHost / __agPrismMetrics are absent — no metrics
     bridge to build from).
  2. Adapter markers (gating, counting, mount, observer, retry
     chain, probe flags) and the public API; the new sources contain
     no fabrication surface (no token math, no metrics bridge, no
     network) once comments are stripped.
  3. CSS section present, every rule scoped under
     html[data-ag-usage-dashboard="1"], 28px tap targets, 300px
     panel, no forbidden selectors (no core DOM, no Prism, no
     composer/picker/tablet-scale).
  4. Manifest + index.html wiring and load order; the generated
     bundle carries the markers and is the ONLY generated file that
     differs from the pre-slice base (main @ 8cf90ef).
  5. Palette guards + Prism NOTICE + host vars untouched vs base;
     jetbox.css before the dashboard marker byte-identical to base.
  6. Node harnesses: test_usage_dashboard.mjs (vm counting/gating/
     live toggle/no-fabrication) and test_usage_dashboard_cdp.mjs
     (real Chrome: numbers move when a turn is appended, empty
     session shows zeros, compact ON/OFF identical, 0 JS errors).
  7. Negative control: the pre-slice base has no dashboard marker.

Run: python3 web/tests/test_usage_dashboard.py
(also driven by web/tests/selftest.sh)
"""

import os
import re
import subprocess
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
WEB = os.path.join(ROOT, "web")

# Pre-slice base: main @ 8cf90ef (PR #32 merged).
PRE_SLICE_BASE = "8cf90ef205f43c1a7ac89464d6486f98ef387a8c"

MARKER = "Usage dashboard (fork, PR #33)"

ADAPTER = os.path.join(WEB, "src", "patches", "usage-dashboard", "adapter.js")
PUBLIC_API = os.path.join(WEB, "src", "patches", "usage-dashboard", "public-api.js")
BUNDLE_GEN = os.path.join(WEB, "generated", "patches", "usage_dashboard.js")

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


def _read(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8", errors="ignore") as f:
        return f.read()


def _git_show_at(sha, rel):
    proc = subprocess.run(
        ["git", "show", "%s:%s" % (sha, rel)],
        cwd=ROOT, capture_output=True, text=True,
    )
    return proc.stdout if proc.returncode == 0 else None


def _strip_comments(src):
    src = re.sub(r"/\*.*?\*/", "", src, flags=re.S)
    src = re.sub(r"(?m)(^|\s)//.*$", r"\1", src)
    return src


def _dashboard_section():
    css = _read("web/jetbox.css")
    idx = css.index(MARKER)
    # The marker sits inside the section's opening banner comment;
    # back up to the comment's opening line.
    start = css.rfind("/*", 0, idx)
    return css[start:], css[:start]


class AuditAnchorsTest(unittest.TestCase):
    """The data-source audit, pinned to evidence in web/main.js."""

    def test_counting_anchors_exist(self):
        main = _read("web/main.js")
        # Quoted-key form, as it appears in the minified bundle.
        self.assertEqual(main.count('"data-testid":"user-input-step"'), 1,
                         "user step anchor must occur exactly once")
        self.assertEqual(main.count('"data-testid":"agent-response"'), 2,
                         "agent response anchor must occur exactly twice")
        self.assertEqual(main.count('"data-testid":"user-message-bubble"'), 1,
                         "user bubble anchor must occur exactly once")
        # Voice testids appear only inside a querySelectorAll selector
        # string (not as createElement props), so match that form.
        self.assertEqual(main.count('[data-testid="voice-user-message"]'), 1)
        self.assertEqual(main.count('[data-testid="voice-agent-message"]'), 1)
        self.assertEqual(main.count('data-testid="conversation-view"'), 6,
                         "conversation-view anchor in selector strings")
        self.assertEqual(main.count('"data-testid":"model-selector-trigger"'), 1)
        self.assertIn('"data-model-label"', main,
                      "trigger must carry the model label")
        # Rendered via the dataTestId React prop (becomes data-testid
        # in the DOM); the exclusion selector targets the DOM form.
        self.assertIn('dataTestId:"subagent-group-collapsible"', main)

    def test_no_metrics_bridge_in_core(self):
        main = _read("web/main.js")
        self.assertNotIn("agPulseHost", main)
        self.assertNotIn("__agPrismMetrics", main)
        self.assertNotIn("context-tokens", main)
        self.assertNotIn("context-percent", main)

    def test_quota_is_core_internal_only(self):
        # The core HAS a quota screen — but it is server-fetched inside
        # the core's React state (telemetry + a refresh button), with no
        # fork-accessible API. Pin the evidence so a future reader does
        # not mistake it for a usable source.
        main = _read("web/main.js")
        self.assertIn("quota-progress-circle", main)
        self.assertIn("Refresh quota and credits data", main)
        self.assertIn("No quota information available", main)
        self.assertIn("user_quota_fetch_failed", main)


class AdapterTest(unittest.TestCase):
    def test_markers(self):
        adapter = _read("web/src/patches/usage-dashboard/adapter.js")
        for marker in (
            "USAGE_DASHBOARD_VERSION = '1.0.0+fork'",
            "ag_usage_dashboard",
            "window.__AG_USAGE_DASHBOARD__ === false",
            "function isUsageDashboardEnabled() {",
            "function collectUsageStats(docRef) {",
            "function readModelLabel(docRef) {",
            "function formatDuration(totalSeconds) {",
            "function mountUsageDashboard() {",
            "function scheduleUsageRetry(attempt) {",
            "USAGE_RETRY_DELAYS = [100, 500, 1500, 4000]",
            "function probeUsageDashboard() {",
            "tokensAvailable: false",
            "quotaAvailable: false",
            "costAvailable: false",
            "dataSource: 'dom-local'",
            "tidak tersedia",
            "subagent-group-collapsible",
        ):
            self.assertIn(marker, adapter, "missing adapter marker: %s" % marker)
        public_api = _read("web/src/patches/usage-dashboard/public-api.js")
        self.assertIn("window.__agUsageDashboard = {", public_api)
        self.assertIn("probe: probeUsageDashboard,", public_api)
        self.assertIn("collect: collectUsageStats,", public_api)
        self.assertIn("setEnabled: setUsageDashboardEnabled,", public_api)
        self.assertTrue(public_api.rstrip().endswith("installUsageDashboard();"))

    def test_no_fabrication_surface(self):
        for rel in ("web/src/patches/usage-dashboard/adapter.js",
                    "web/src/patches/usage-dashboard/public-api.js"):
            code = _strip_comments(_read(rel))
            for bad in ("usedTokens", "maxTokens", "8400", "512000",
                        "agPulseHost", "__agPrismMetrics", "XMLHttpRequest",
                        "WebSocket", "fetch("):
                self.assertNotIn(bad, code, "%s code contains %s" % (rel, bad))
            self.assertFalse(re.search(r"/\s*3\.2", code),
                             "%s contains the /3.2 token estimate" % rel)
        adapter = _strip_comments(
            _read("web/src/patches/usage-dashboard/adapter.js"))
        # The honest stat keys are exactly these five — no token/quota/cost.
        for key in ("userMessages", "agentResponses", "charsSent",
                    "sessionSeconds", "model"):
            self.assertIn(key, adapter)
        self.assertNotIn("tokens", adapter.replace("tokensAvailable", ""))
        self.assertNotIn("quota", adapter.replace("quotaAvailable", ""))
        self.assertNotIn("cost", adapter.replace("costAvailable", ""))

    def test_gating_mirrors_compact_toggle(self):
        adapter = _read("web/src/patches/usage-dashboard/adapter.js")
        self.assertIn("getItem(USAGE_DASHBOARD_KEY)", adapter)
        self.assertIn("=== 'false'", adapter)
        self.assertIn("=== '0'", adapter)
        self.assertIn("setAttribute('data-ag-usage-dashboard', '1')", adapter)
        # Default ON: absent key enables (isUsageDashboardEnabled falls
        # through to `return true`).
        self.assertIn("  return true;\n}", adapter)


class CssSectionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.section, cls.before = _dashboard_section()
        cls.code = re.sub(r"/\*.*?\*/", "", cls.section, flags=re.S)

    def test_section_present_and_scoped(self):
        self.assertIn('html[data-ag-usage-dashboard="1"]', self.section)
        for line in self.code.splitlines():
            s = line.strip()
            if s.endswith("{"):
                self.assertIn('html[data-ag-usage-dashboard="1"]', s,
                              "unscoped rule in dashboard section: %s" % s)
        self.assertGreaterEqual(
            self.code.count('html[data-ag-usage-dashboard="1"]'), 10,
            "expected >= 10 scoped selectors in the dashboard section")

    def test_layout_values(self):
        # "height: 28px;" is a substring of min-/line-height, so count
        # the exact declarations instead of the substring.
        self.assertEqual(self.code.count("\n  height: 28px;"), 1,
                         "toggle must be exactly 28px tall")
        self.assertEqual(self.code.count("min-height: 28px;"), 3,
                         "toggle + close + panel head must all be >= 28px")
        self.assertEqual(self.code.count("line-height: 28px;"), 1,
                         "close button line-height 28px")
        self.assertIn("width: 300px;", self.code)
        self.assertIn("max-width: min(86vw, 320px);", self.code)
        self.assertIn("background-color: var(--card", self.code,
                      "panel must use the app theme var --card")
        self.assertIn("color: var(--foreground", self.code)
        self.assertIn("[hidden] {\n  display: none;\n}", self.code,
                      "panel [hidden] must hide even without preflight")

    def test_no_forbidden_areas(self):
        for bad in ("conversation-view", "user-message", "agent-response",
                    "model-selector", "touch_model_menu", "tablet-scale",
                    "surface-composer-card", "coordinator-welcome",
                    "prism", "ag_prism", "data-ag-compact"):
            self.assertNotIn(bad, self.code.lower(),
                             "dashboard CSS touches a forbidden area: %s" % bad)

    def test_braces_balanced(self):
        css = _read("web/jetbox.css")
        self.assertEqual(css.count("{"), css.count("}"),
                         "unbalanced braces in jetbox.css")
        self.assertEqual(self.section.count("{"), self.section.count("}"),
                         "unbalanced braces in dashboard section")

    def test_palette_untouched(self):
        css = _read("web/jetbox.css")
        for guard in PALETTE_GUARDS:
            self.assertIn(guard, css, "palette changed: %s" % guard)


class UntouchedVsBaseTest(unittest.TestCase):
    def test_jetbox_before_marker_identical_to_base(self):
        base = _git_show_at(PRE_SLICE_BASE, "web/jetbox.css")
        self.assertIsNotNone(base, "base jetbox.css not found")
        _, before = _dashboard_section()
        self.assertEqual(before.rstrip("\n"), base.rstrip("\n"),
                         "jetbox.css before the dashboard marker differs from base")

    def test_host_vars_and_notice_untouched(self):
        for rel in ("web/src/patches/prism/theme-css.js",
                    "web/src/patches/prism/host-vars.js",
                    "web/src/patches/web_optimizations/tablet-scale.js",
                    "web/src/patches/web_optimizations/bundle.js"):
            base = _git_show_at(PRE_SLICE_BASE, rel)
            self.assertIsNotNone(base, "base %s not found" % rel)
            self.assertEqual(_read(rel), base,
                             "%s differs from the pre-slice base" % rel)
        notice = _read("web/src/patches/prism/NOTICE-PRISM.md")
        self.assertIn("RMvdesi", notice)
        self.assertIn("GPL-3.0", notice)
        self.assertIn("bf64fdc", notice)


class WiringTest(unittest.TestCase):
    def test_manifest_and_index(self):
        manifest = _read("web/src.manifest")
        self.assertIn("bundle iife patches/usage_dashboard.js", manifest)
        self.assertIn("src/patches/usage-dashboard/adapter.js", manifest)
        self.assertIn("src/patches/usage-dashboard/public-api.js", manifest)
        self.assertLess(manifest.index("patches/prism-mascots.js"),
                        manifest.index("patches/usage_dashboard.js"))
        self.assertLess(manifest.index("patches/usage_dashboard.js"),
                        manifest.index("patches/startup_ready.js"))
        self.assertLess(manifest.index("usage-dashboard/adapter.js"),
                        manifest.index("usage-dashboard/public-api.js"))
        index = _read("web/index.html")
        self.assertIn('<script src="./generated/patches/usage_dashboard.js"></script>', index)
        self.assertLess(index.index("generated/patches/prism-mascots.js"),
                        index.index("generated/patches/usage_dashboard.js"))
        self.assertLess(index.index("generated/patches/usage_dashboard.js"),
                        index.index("generated/bridge.core.js"))
        self.assertIn("prism-mascots.js -> usage_dashboard.js -> bridge.core.js", index)
        self.assertNotIn('defer src="./generated/patches/usage_dashboard.js"', index)

    def test_generated_bundle_carries_markers(self):
        bundle = _read("web/generated/patches/usage_dashboard.js")
        for marker in ("window.__agUsageDashboard", "ag_usage_dashboard",
                       "__AG_USAGE_DASHBOARD__", "collectUsageStats",
                       "tokensAvailable: false", "tidak tersedia",
                       "data-ag-usage-dashboard-panel"):
            self.assertIn(marker, bundle, "missing marker: %s" % marker)
        self.assertTrue(bundle.startswith("(function(){"), "bundle must be IIFE-wrapped once")
        self.assertEqual(bundle.count("(function(){"), 1, "no double IIFE wrapper")
        # The header comment NAMES the fabrication sources to say they
        # are not used, so strip comments before the absence checks.
        code = _strip_comments(bundle)
        self.assertNotIn("usedTokens", code)
        self.assertNotIn("agPulseHost", code)

    def test_no_other_generated_churn(self):
        # The new bundle is UNTRACKED, so `git diff` alone cannot see
        # it — use status --porcelain, which lists untracked files too.
        proc = subprocess.run(
            ["git", "status", "--porcelain", "--", "web/generated"],
            cwd=ROOT, capture_output=True, text=True,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        changed = [ln for ln in proc.stdout.splitlines() if ln.strip()]
        self.assertEqual(changed, ["?? web/generated/patches/usage_dashboard.js"],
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

    def test_node_vm_counting(self):
        self._run_node("test_usage_dashboard.mjs")

    def test_node_cdp_real_browser(self):
        self._run_node("test_usage_dashboard_cdp.mjs")


class SelftestWiringTest(unittest.TestCase):
    def test_selftest_wiring(self):
        selftest = _read("web/tests/selftest.sh")
        self.assertIn('python3 "$ROOT/web/tests/test_usage_dashboard.py"',
                      selftest)


class NegativeControlTest(unittest.TestCase):
    def test_negative_control_base_lacks_slice(self):
        base_css = _git_show_at(PRE_SLICE_BASE, "web/jetbox.css")
        self.assertIsNotNone(base_css)
        self.assertNotIn("Usage dashboard (fork, PR #33)", base_css)
        self.assertNotIn("data-ag-usage-dashboard", base_css)
        base_index = _git_show_at(PRE_SLICE_BASE, "web/index.html")
        self.assertIsNotNone(base_index)
        self.assertNotIn("usage_dashboard", base_index)
        base_manifest = _git_show_at(PRE_SLICE_BASE, "web/src.manifest")
        self.assertIsNotNone(base_manifest)
        self.assertNotIn("usage-dashboard", base_manifest)


if __name__ == "__main__":
    unittest.main(verbosity=2)
