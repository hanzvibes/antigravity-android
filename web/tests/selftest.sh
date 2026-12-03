#!/usr/bin/env bash
# Build web assets on a disposable copy and prove upstream main.js stays intact.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TMP_DIR="${TMPDIR:-${HOME:-.}/.tmp}"
mkdir -p "$TMP_DIR"
TMP="$(mktemp -d "$TMP_DIR/agy-web-test.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
cp -a "$ROOT/web" "$TMP/web"
before="$(sha256sum "$TMP/web/main.js" | cut -d' ' -f1)"
bash "$TMP/web/build.sh"
after="$(sha256sum "$TMP/web/main.js" | cut -d' ' -f1)"
[ "$before" = "$after" ] || { echo "web/build.sh modified source main.js" >&2; exit 1; }
[ -s "$TMP/web/generated/main.js" ] || { echo "generated/main.js missing" >&2; exit 1; }
[ -s "$TMP/web/generated/patches/mobile_bridge.js" ] || { echo "generated/patches/mobile_bridge.js missing" >&2; exit 1; }
grep -Fq 'src="./generated/patches/mobile_bridge.js"' "$TMP/web/index.html"
grep -Fq 'src="./generated/main.js"' "$TMP/web/index.html"

# Verify no double IIFE wrappers in generated bundles (excluding vendor main.js)
for f in "$TMP"/web/generated/boot/*.js "$TMP"/web/generated/patches/*.js; do
    [ -f "$f" ] || continue
    if awk '
        BEGIN { iife_opens = 0; in_block = 0 }
        {
            line = $0
            if (in_block) {
                if (line ~ /\*\//) { sub(/^.*\*\//, "", line); in_block = 0 }
                else next
            }
            if (line ~ /\/\*/) { sub(/\/\*.*$/, "", line); in_block = 1 }
            sub(/^[ \t]+/, "", line)
            if (line ~ /^\(function/) iife_opens++
        }
        END { if (iife_opens > 1) exit 0; exit 1 }
    ' "$f"; then
        echo "Double IIFE wrapper detected in $f" >&2
        exit 1
    fi
done

# Android has no desktop sandboxing: no permission preset in the patched
# bundle may enable it, or every first run_command fails with
# "fork/exec .../libloader.so: invalid argument" (upstream #40/#41).
if grep -Fq 'sandboxMode:!0' "$TMP/web/generated/main.js"; then
    echo "generated main.js still enables desktop sandboxMode" >&2; exit 1
fi

python3 "$ROOT/web/tests/test_patch_main_sandbox.py"
python3 "$ROOT/web/tests/test_patch_main_skill_md.py"
python3 "$ROOT/web/tests/test_stream_recovery.py"
python3 "$ROOT/web/tests/test_signin_resume.py"
python3 "$ROOT/web/tests/test_code_readability.py"
python3 "$ROOT/web/tests/test_compact_layout.py"
python3 "$ROOT/web/tests/test_tablet_scale.py"
python3 "$ROOT/web/tests/test_perf_patch.py"
python3 "$ROOT/web/tests/test_csrf_cache.py"
python3 "$ROOT/web/tests/test_web_optimizations_bundle.py"
python3 "$ROOT/web/tests/test_theme_sync_touch_menu.py"
python3 "$ROOT/web/tests/test_startup_ready.py"
python3 "$ROOT/web/tests/test_core_polish.py"
python3 "$ROOT/web/tests/test_stop_button.py"
python3 "$ROOT/web/tests/test_prism_theme.py"
python3 "$ROOT/web/tests/test_clipboard_paste.py"
python3 "$ROOT/web/tests/test_rich_approvals.py"
python3 "$ROOT/web/tests/test_voice_mode.py"
python3 "$ROOT/web/tests/test_mcp_slice.py"
python3 "$ROOT/env/tests/test_mcp_android.py"
python3 "$ROOT/env/tests/test_executor.py"

echo "web build selftest: OK"
python3 "$ROOT/web/tests/test_prism_picker.py"
python3 "$ROOT/web/tests/test_prism_vial.py"
python3 "$ROOT/web/tests/test_prism_mascots.py"
python3 "$ROOT/web/tests/test_usage_dashboard.py"
