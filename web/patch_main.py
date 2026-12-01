#!/usr/bin/env python3
"""
web/patch_main.py - Dynamic patcher for web/main.js.

Applies four independent, idempotent patches to the staged upstream bundle:

1. Desktop Mode toggle injection in the Appearance settings block.
2. Android sandbox disable: the Default and Auto permission presets
   (the ``W1a`` preset mapper in the minified bundle) set
   ``sandboxMode: true``. On Android that makes the core's built-in Linux
   sandbox re-exec ``/proc/self/exe`` -- which resolves to the glibc
   loader (``libloader.so``, see ``RuntimeManager.coreCommand()``) -- with
   Linux namespace/seccomp flags the Android kernel and SELinux reject
   with ``EINVAL``. Every first ``run_command`` with the default presets
   then fails with::

       fork/exec .../libloader.so: invalid argument

   and the agent has to retry with ``BypassSandbox: true``. Android is
   already isolated by the Android Application Sandbox, and the seeded
   agent rules (``modules/core/seed/AGENTS.md``) already forbid desktop
   sandboxing, so the presets are flipped to ``sandboxMode: false`` here.
   Only the flag is changed; the auto-execution policies are left alone.

3. Swipe/drag performance: the gesture hook (``Exb`` in the 2.35.2
   bundle) re-renders React on every pointer move (setState for
   position, transform, direction and the swiping flag). The 32 PERF
   hunks from upstream PR #34 (re-derived for 2.35.2 in PR #24 Slice 2;
   the old 22 all match 0x there) rewrite it to write straight to the
   DOM instead (translate3d + transition:none while dragging, cleared
   on release, swiping mirrored with a data-swiping attribute).
   Behaviour is unchanged; gestures just stop re-rendering per move.
   #21 has no hunk (already native in ``sxd``); the #14 fastpath was
   dropped as obsolete; #22 adds the ``!xQ()`` guard for parity; #6 is
   a pure deletion (empty new string).

   §3.2 guard: each hunk-list patcher (PERF, sign-in/resume,
   stop-button) records (applied, already_present, total) in
   ``_APPLIED_REPORT``, and patch_main() fails the build when one
   applies 0 hunks without being fully already-present -- a silent
   skip on a full bundle must never ship again. The applier-level
   skip stays for direct calls on minimal fixtures.

4. Markdown attachments (upstream #25, "can't input skill.md via
   media"): the attachment validator's text-file detector (``vNa``)
   accepts a file as text only when its MIME type is in ``rNa`` (which
   does include ``text/markdown``) or its extension is in the ``uNa``
   map (``{ts, tsx, py}`` only). Android's file/media picker does not
   know the ``.md`` extension -- its ``MimeTypeMap`` has no ``md``
   entry -- so a picked ``skill.md`` arrives with an empty or
   ``application/octet-stream`` MIME type, ``vNa`` returns undefined,
   and the file falls through every branch (PDF / document / zip /
   text / video / audio / image) to the "Unsupported file format"
   error. The native file chooser is not at fault: it hands the picked
   file to the WebView fine (and the attach input sets no ``accept``
   filter), and the page reads it through the File API -- the page's
   own extension map just has no ``md`` entry. The fix adds
   ``md``/``markdown`` to ``uNa`` so extension-based detection accepts
   Markdown files even when the picker supplies no usable MIME type.
   Files are then read as text (1 MB limit) exactly like any other
   text attachment; nothing else changes.
5. Spurious sign-in screen on resume (upstream issue #20 remainder,
   re-derived for 2.35.2 in PR #24 Slice 2; the old `Yy`/`Wy`/`Zy`
   anchors all match 0x there): the auth validator `zJ` signs the user
   out the moment `getAuthStatus` returns `hasValidAuth:false` with no
   `failureDetails` -- even for a live signed-in session, with zero
   retries -- because the ambiguous shape misses upstream's narrow
   `generalError` carve-out and falls through `Aib -> AJ -> xJ` to
   SIGN_OUT. The core returns exactly that ambiguous result when its own
   auth checks cannot reach Google (reporter's core.log: peopleInfo
   refresh and profile-picture fetch failing on DNS `i/o timeout` /
   `server misbehaving` in the minute the welcome screen appeared,
   token file untouched), while the `catch` branch of the same
   function already treats thrown network errors as transient and never
   disturbs a live session over them. The patch makes the ambiguous
   branch match: retry with the existing backoff, and once retries are
   spent keep the current session (boot still signs out, as before, so
   a genuinely unsigned-in boot still reaches the welcome screen).
6. Stop button "already stopped" (upstream issue #23, re-derived for
   2.35.2 in PR #24 Slice 2; the old `Us`/`qa`/`Cy()`/`Jy()` anchors all
   match 0x there): the composer's stop handler (`Jad`) calls the cancel
   worker `Iad()` (parent + running subagents via Promise.allSettled)
   or, with stopTree, `forceStopCascadeTree` from the agent-service
   context (`vA()`); when the executor is already dead the core answers
   "Executor is not currently running" (server-side text, not in the
   bundle) and the catch only toasts "Failed to stop agent" — nothing
   aborts the state stream or re-syncs, so the streamed agent state
   stays RUNNING and the UI stays stuck on "Working". The patched catch
   matches the (formatted, via `Jo`) error against /already
   canceling|executor is not currently running/i: on a match it shows
   the non-alarming "Agent already stopped" toast and asks the
   agent-state provider (captured at render time from the `xK` context)
   to re-read the server's current page (`requestPageUpdate`, a
   read-only RPC) so the display can correct itself if the server no
   longer reports RUNNING; any other error keeps the old failure toast
   and does no re-sync. The conversation-list item's stop handler
   (`ea`, which calls `forceStopCascadeTree`) gets the same toast
   distinction (it renders outside the conversation's cascade context,
   so it has no provider handle to re-sync with).
   No force-stop fallback: on a dead executor there is nothing left to
   force-stop, and on a live one it would kill background tasks the user
   did not ask to kill.

   Mitigation, not a proven cure: the re-sync only helps if the server's
   stored status is no longer RUNNING (or the server pushes fresh state
   on the stream in response). If the core itself keeps the cascade
   RUNNING after the executor dies, only a core fix clears it — see
   web/tests/test_stop_button.mjs. The toast correction is the
   guaranteed part: the user is no longer told the stop "failed" when
   the agent had already stopped. Caveat: on the main path an "already
   canceling" rejection is swallowed inside `Iad` before it can reach
   the Jad catch, so the toast+resync branch fires for the `forceStop`
   branch and for dead-executor text; the main-path "already canceling"
   case stays silent (no false failure toast, but also no resync and no
   informative toast) — changing `Iad`'s contract was rejected because
   it is shared with the subagent-stop caller.

Safe, idempotent, and resilient to upstream changes. Fail-closed: if a
patch pattern is not found exactly as expected, patching fails so the
build stops instead of shipping a bundle that still breaks run_command.
"""

import sys
import os
import re

# --- Desktop Mode toggle -------------------------------------------------

def _apply_desktop_mode_patch(content):
    """Inject the Desktop Mode toggle; returns new content or None on failure."""
    if "Desktop Mode" in content or "ag_desktop_mode" in content:
        print("[web-patch] Desktop Mode toggle already present in main.js")
        return content

    # 1. State hook injection pattern in Appearance component:
    # Matches: var C=g!==3,D=g!==2,E=F=>G=>{F===t&&v(G)}; or legacy var B=f!==3,C=f!==2,D=E=>G=>{E===r&&u(G)};
    # or 2.33.0+: B=b!==3;var E=b!==2; (#42 fallback — the live path on the
    # 2.35.2 bundle: the primary comma-separated shape no longer occurs).
    hook_pattern = re.compile(r'(var\s+[A-Za-z0-9_$]+=[A-Za-z0-9_$]+!==3,\s*[A-Za-z0-9_$]+=[A-Za-z0-9_$]+!==2,\s*[A-Za-z0-9_$]+=[A-Za-z0-9_$]+=>\s*[A-Za-z0-9_$]+=>\{.*?\};)')
    hook_match = hook_pattern.search(content)
    if not hook_match:
        hook_pattern = re.compile(r'([A-Za-z0-9_$]+=[A-Za-z0-9_$]+!==3;\s*var\s+[A-Za-z0-9_$]+=[A-Za-z0-9_$]+!==2;)')
        hook_match = hook_pattern.search(content)

    # 2. JSX Theme element injection: find Theme element in Appearance
    theme_idx = content.find('{label:"Theme"')
    theme_match = None
    react_id = "A"
    if theme_idx != -1:
        # Search backwards within a reasonable window (e.g. 100 chars) for createElement
        window_start = max(0, theme_idx - 100)
        window_end = min(len(content), theme_idx + 500)
        window_text = content[window_start:window_end]
        theme_pattern = re.compile(
            r'([A-Za-z0-9_$]+)\.createElement\(([A-Za-z0-9_$]+),\{label:"Theme",.*?onSelect:[A-Za-z0-9_$]+\}\)'
        )
        theme_match = theme_pattern.search(window_text)
        if theme_match:
            react_id = theme_match.group(1)

    if not hook_match or not theme_match:
        print(f"[web-patch] patterns not matched: hook={bool(hook_match)}, theme={bool(theme_match)}", file=sys.stderr)
        return None

    orig_hook = hook_match.group(1)
    injected_hook = (
        f"var [isDesktop,setIsDesktop]=(0,{react_id}.useState)(()=>{{"
        "try{if(window.Android&&typeof window.Android.isDesktopMode==='function')return window.Android.isDesktopMode();"
        "var s=localStorage.getItem('ag_desktop_mode');return s===null?!1:s==='true'}catch(_){return !1}});"
        f"var onDesktopToggle=(0,{react_id}.useCallback)(v=>{{"
        "setIsDesktop(v);try{localStorage.setItem('ag_desktop_mode',String(v));"
        "if(window.Android&&typeof window.Android.setDesktopMode==='function')window.Android.setDesktopMode(v)}catch(_){}},[]);"
        + orig_hook
    )

    # Detect switch and setting item components
    # Look for setting item component used with rightElement or contrast setting
    item_comp = "v3"
    switch_comp = "dX"
    re_idx = content.find('rightElement:')
    if re_idx != -1:
        re_window = content[max(0, re_idx - 150):min(len(content), re_idx + 150)]
        item_m = re.search(r'([A-Za-z0-9_$]+)\.createElement\(([A-Za-z0-9_$]+),\{label:[^,]+,description:[^,]+,rightElement:', re_window)
        if item_m:
            item_comp = item_m.group(2)
        sw_m = re.search(r'rightElement:[A-Za-z0-9_$]+\.createElement\(([A-Za-z0-9_$]+),\{checked:', re_window)
        if sw_m:
            switch_comp = sw_m.group(1)

    orig_theme = theme_match.group(0)
    injected_theme = (
        orig_theme
        + f',{react_id}.createElement({item_comp},{{label:"Desktop Mode",description:"Use desktop viewport and user agent for the workspace",'
        + f'rightElement:{react_id}.createElement({switch_comp},{{checked:isDesktop,onCheckedChange:onDesktopToggle}})}})'
    )

    content = content.replace(orig_hook, injected_hook, 1)
    content = content.replace(orig_theme, injected_theme, 1)

    print("[web-patch] Successfully patched Desktop Mode toggle into main.js (mobile by default, English)")
    return content


# --- Android sandbox disable (run_command libloader.so EINVAL) -----------

# The W1a preset mapper is the only place in the bundle that enables
# desktop sandboxing: every other sandboxMode in the file is already
# false/undefined. Anchors are kept short on purpose -- the minified
# function name (W1a) changes between upstream versions, but the preset
# names ("auto" / default) and the sandboxMode flag do not.
_SANDBOX_AUTO_ON = 'case "auto":return{sandboxMode:!0'
_SANDBOX_AUTO_OFF = 'case "auto":return{sandboxMode:!1'
_SANDBOX_DEFAULT_ON = 'default:return{sandboxMode:!0'
_SANDBOX_DEFAULT_OFF = 'default:return{sandboxMode:!1'


def _apply_sandbox_patch(content):
    """Flip Default/Auto presets to sandboxMode:false; new content or None."""
    for on, off, name in (
        (_SANDBOX_AUTO_ON, _SANDBOX_AUTO_OFF, '"auto" preset'),
        (_SANDBOX_DEFAULT_ON, _SANDBOX_DEFAULT_OFF, 'default preset'),
    ):
        on_count = content.count(on)
        off_count = content.count(off)
        if on_count == 1 and off_count == 0:
            content = content.replace(on, off, 1)
            print(f"[web-patch] sandboxMode disabled for {name} (Android has no desktop sandboxing)")
        elif on_count == 0 and off_count >= 1:
            print(f"[web-patch] sandboxMode already disabled for {name}")
        else:
            print(
                f"[web-patch] sandbox pattern ambiguous for {name}: "
                f"on={on_count}, off={off_count} (expected exactly one of them)",
                file=sys.stderr,
            )
            return None
    return content


# --- Markdown attachments (upstream #25: can't input skill.md) -----------
#
# The attachment validator's text-file detector (vNa) accepts a file as
# text only when its MIME type is in rNa (which does include
# text/markdown) or its extension is in the uNa map ({ts, tsx, py}).
# Android's picker supplies no usable MIME type for .md files, so a
# picked skill.md is rejected as "Unsupported file format". Adding
# md/markdown to uNa makes extension-based detection accept it.
# Anchors are the full uNa literal: it must occur exactly once,
# fail-closed otherwise, and an already-patched bundle is a no-op.
_SKILL_MD_UNPATCHED = 'uNa={ts:"text/x-typescript",tsx:"text/x-typescript",py:"text/x-python"}'
_SKILL_MD_PATCHED = (
    'uNa={ts:"text/x-typescript",tsx:"text/x-typescript",py:"text/x-python",'
    'md:"text/markdown",markdown:"text/markdown"}'
)
# 2.35.2 renamed the tables (uNa -> vPa, vNa -> DPa, rNa -> sPa) and
# upstream fixed #25 itself: vPa already maps md/markdown.
_SKILL_MD_VPA_FIXED = 'md:"text/markdown",markdown:"text/markdown"'


def _apply_skill_md_patch(content):
    """Add md/markdown to the text-file extension map; new content or None.

    Upstream fixed #25 in 2.35.2 (vPa already carries md/markdown), so on
    the new bundle this is a no-op guard. The legacy uNa path is kept for
    old bundles. Anything else fails closed.
    """
    if _SKILL_MD_VPA_FIXED in content:
        print("[web-patch] md/markdown already in text-file extension map (upstream fixed #25 in 2.35.2)")
        return content
    on_count = content.count(_SKILL_MD_UNPATCHED)
    off_count = content.count(_SKILL_MD_PATCHED)
    if on_count == 1 and off_count == 0:
        content = content.replace(_SKILL_MD_UNPATCHED, _SKILL_MD_PATCHED, 1)
        print("[web-patch] md/markdown added to text-file extension map (upstream #25)")
    elif on_count == 0 and off_count >= 1:
        print("[web-patch] md/markdown already in text-file extension map")
    else:
        print(
            "[web-patch] skill.md pattern ambiguous: "
            f"unpatched={on_count}, patched={off_count} (expected exactly one of them)",
            file=sys.stderr,
        )
        return None
    return content


# --- §3.2 guard: applied-hunk report -------------------------------------
#
# Each hunk-list applier (PERF, sign-in/resume, stop-button) records its
# outcome here on every path, so patch_main() can fail the build when a
# required patcher silently skipped on a full bundle (its old anchors
# match 0x and its new anchors match 0x -- the 2.35.2 bundle did exactly
# this for all three, and the build still exited 0). Tuple per patcher:
# (applied, already_present, total). patch_main() enforces the guard;
# the applier-level skip stays as-is for direct calls on minimal
# fixtures.
_APPLIED_REPORT = {}


def _apply_hunks(content, hunks, skip_msg, err_label, summary_label):
    """Apply one hunk list fail-closed.

    Returns (content|None, applied, already_present, total). Skips
    cleanly (returns content unchanged, 0 applied) when the hook is
    entirely absent -- no old and no new string present. Fails closed
    (returns None) when any hunk is only partially present. A hunk
    with an empty new string is a pure deletion: it counts as already
    present iff its old string is absent (there is no new string to
    detect), and it never counts toward the skip decision.
    """
    present_old = sum(1 for _, old, _ in hunks if content.count(old) >= 1)
    present_new = sum(
        1 for _, _, new in hunks if new != "" and content.count(new) >= 1
    )
    if present_old == 0 and present_new == 0:
        print(skip_msg)
        return content, 0, 0, len(hunks)
    applied = 0
    already_present = 0
    for name, old, new in hunks:
        old_count = content.count(old)
        if new == "":
            if old_count == 1:
                content = content.replace(old, "", 1)
                applied += 1
            elif old_count == 0:
                already_present += 1  # already deleted
            else:
                print(
                    f"[web-patch] {err_label} pattern ambiguous for {name}: "
                    f"old={old_count} (deletion hunk, expected exactly one)",
                    file=sys.stderr,
                )
                return None, applied, already_present, len(hunks)
            continue
        new_count = content.count(new)
        if old_count == 1 and new_count == 0:
            content = content.replace(old, new, 1)
            applied += 1
        elif old_count == 0 and new_count >= 1:
            already_present += 1  # already applied
        else:
            print(
                f"[web-patch] {err_label} pattern ambiguous for {name}: "
                f"old={old_count}, new={new_count} (expected exactly one of them)",
                file=sys.stderr,
            )
            return None, applied, already_present, len(hunks)
    print(f"[web-patch] {summary_label} hunks: {applied} applied, "
          f"{len(hunks) - applied} already present")
    return content, applied, already_present, len(hunks)


# --- Swipe/drag performance (upstream PR #34 PERF_HUNKS, 2.35.2 redesign) --
#
# The swipe/drag gesture hook in the bundle re-renders React on every
# pointer move: each move calls setState for the position, the transform,
# the swipe direction and the swiping flag. On touch devices that is a
# React render per pointermove event, which janks swipes, drags and panel
# dismissals.
#
# These 32 hunks (upstream PR #34, werdi325-png/antigravity-android,
# re-derived for the 2.35.2 bundle in PR #24 Slice 2 -- the old 22 all
# match 0x there: the hook is now Exb, drawer #2 is ba=Exb(...)) rewrite
# the hook to write straight to the DOM instead: the dragged element's
# transform is set with translate3d() + transition:none while dragging
# and cleared on release, and the swiping flag is mirrored with a
# data-swiping attribute instead of a state update. React state is only
# touched for coarse changes (direction settled, drag dismissed).
# Behaviour is unchanged; the gesture just stops re-rendering per move.
#
# Notes on the redesign (see pr24-spec.md §1): #21 has no hunk (already
# native in sxd); the #14 fastpath was dropped as obsolete (handler
# restructured, no 1:1 insertion point); #22 adds the !xQ() guard for
# parity. Coupling: #2/#2b/#3/#4/#6, #3a+#4c and #7+#9b/#9c apply as sets
# (the applier is all-or-nothing anyway). #6 is a pure deletion (empty
# new string). #17a drops the Pxb range-input guard and #3b drops the
# S/W resets, mirroring upstream -- flagged for reviewer eyeball.
#
# Applied like the sandbox patch: each old string must occur exactly
# once (fail-closed otherwise), and an already-patched bundle is a no-op.
PERF_HUNKS = [
    ('perf#1a', 'function g($a,Xa){return BQ(PG(q.current),$a.x,$a.y)??iG(Xa)}', 'function g($a,Xa){return iG(Xa)??BQ(PG(q.current),$a.x,$a.y)}'),
    ('perf#1b', 'Yb=PG(q.current).body;Yb=gb&&Yb?h(jb,Yb):null;var lb=mb?.ignoreScrollableTarget??!1;if(Yb&&!lb)return!1;Aa.current=!(!Yb||!lb);', 'lb=mb?.ignoreScrollableTarget??!1,Yb=!lb&&gb?h(jb,PG(q.current).body):null;if(Yb&&!lb)return!1;Aa.current=lb;'),
    ('perf#2', 'Ea.current={width:gb.offsetWidth,height:gb.offsetHeight},b(H),Xa=Cxb(gb),ta.current=Xa,ka.current={x:Xa.x,y:Xa.y},ba(Xa),ha({x:Xa.x,y:Xa.y}),c({x:Xa.x,y:Xa.y},Ia.current)', 'Ea.current={width:gb.offsetWidth||1,height:gb.offsetHeight||1},b(H),Xa=Cxb(gb),ta.current=Xa,ka.current={x:Xa.x,y:Xa.y},c({x:Xa.x,y:Xa.y},Ia.current)'),
    ('perf#2b', 'B?.($a.nativeEvent);Va(!0);Y(!1);va(null);wa.current=!0;', 'B?.($a.nativeEvent);Va(!0);wa.current=!0;'),
    ('perf#3a', 'Va=LF($a=>{Ra.current!==$a&&(Ra.current=$a,U($a),D?.($a))})', 'Va=LF($a=>{Ra.current!==$a&&(Ra.current=$a,q.current&&($a?q.current.setAttribute("data-swiping",""):q.current.removeAttribute("data-swiping")),D?.($a))})'),
    ('perf#3b', 'a=E.useCallback(()=>{S(void 0);Va(!1);Y(!1);W(!1);ha({x:0,y:0});ba({x:0,y:0,scale:1});va(null);Ta(0);', 'a=E.useCallback(()=>{if(q.current){q.current.style.removeProperty("transition");q.current.style.transform="";q.current.style.pointerEvents="";}Va(!1);Ta(0);'),
    ('perf#4a', 'if(Ra.current){Va(!1);Y(!1);va(null);var jb=F?ea:ta.current;ka.current={x:jb.x,y:jb.y};ha({x:jb.x,y:jb.y});S(void 0);', 'if(Ra.current){Va(!1);var jb=F?ea:ta.current;ka.current={x:jb.x,y:jb.y};'),
    ('perf#4b', '(jb=q.current)&&Dxb(jb,$a.pointerId,"releasePointerCapture");Ta(0,{deltaX:0,deltaY:0,direction:void 0});A?.($a.nativeEvent)}return}}', '(jb=q.current)&&(jb.style.removeProperty("transition"),jb.style.transform="",Dxb(jb,$a.pointerId,"releasePointerCapture"));Ta(0,{deltaX:0,deltaY:0,direction:void 0});A?.($a.nativeEvent)}return}}'),
    ('perf#4c', 'if(!X&&pa.current){', 'if(!Ra.current&&pa.current){'),
    ('perf#5', 'if(n&&Ra.current&&(mb=iG($a.nativeEvent),!f($a)||Aa.current||!h(mb,$a.currentTarget))){', 'if(n&&Ra.current){'),
    ('perf#6', '!ca&&Math.sqrt(gb*gb+Xa*Xa)>=1&&(Y(!0),oa===null&&O&&P&&va(Math.abs(gb)>Math.abs(Xa)?"horizontal":"vertical"));', ''),
    ('perf#7', 'ka.current=\n{x:jb,y:Xa};F&&ha({x:jb,y:Xa});c({x:jb,y:Xa},EQ($a.timeStamp));', 'ka.current=\n{x:jb,y:Xa};if(F&&q.current){q.current.style.transition="none";q.current.style.transform=ta.current.scale===1?`translate3d(${jb}px,${Xa}px,0)`:`translate3d(${jb}px,${Xa}px,0) scale(${ta.current.scale})`;}c({x:jb,y:Xa},EQ($a.timeStamp));'),
    ('perf#8', 'if(fa.current&&!lb)ka.current={x:mb.x,y:mb.y},ha({x:mb.x,y:mb.y}),S(void 0),Ta(0,Yb);', 'if(fa.current&&!lb){ka.current={x:mb.x,y:mb.y};if(q.current){q.current.style.transition="";q.current.style.transform="";r?.x&&q.current.style.setProperty(r.x,"0px");r?.y&&q.current.style.setProperty(r.y,"0px");}ha({x:mb.x,y:mb.y});S(void 0);Ta(0,Yb);}'),
    ('perf#9a', 'db&&zb?(S(zb),W(!0),y?.($a.nativeEvent,{direction:zb})):(ka.current={x:mb.x,y:mb.y},ha({x:mb.x,y:mb.y}),S(void 0),Ta(0,Yb))', 'db&&zb?y?.($a.nativeEvent,{direction:zb}):(ka.current={x:mb.x,y:mb.y},q.current&&(q.current.style.removeProperty("transition"),q.current.style.transform=""),Ta(0,Yb))'),
    ('perf#9b', 'var $a=F?V:ka.current,Xa=F?ea:ta.current;', 'var $a=ka.current,Xa=ta.current;'),
    ('perf#9c', 'transform:X?`translateX(${$a.x}px) translateY(${$a.y}px) scale(${Xa.scale})`:void 0,', 'transform:X?`translate3d(${$a.x}px,${$a.y}px,0) scale(${Xa.scale})`:void 0,'),
    ('perf#10a', 'ha=LF(()=>{da(!1);m.context.popupRef.current?.removeAttribute("data-ending-style");', 'ha=LF(()=>{da(!1);var fa=m.context.popupRef.current,la=m.context.backdropRef.current;fa&&(fa.removeAttribute("data-ending-style"),fa.style.pointerEvents="",fa.style.removeProperty("transition"));la&&(la.style.pointerEvents="",la.style.opacity="",la.style.removeProperty("transition"));'),
    ('perf#10b', 'if(xa=m.context.backdropRef.current)!ta||ya<=0?(xa.style.setProperty("--drawer-swipe-progress","0"),xa.style.removeProperty("--drawer-height")):(xa.style.setProperty("--drawer-swipe-progress",`${ya}`),r>0?xa.style.setProperty("--drawer-height",`${r}px`):\nxa.style.removeProperty("--drawer-height"))', 'if(xa=m.context.backdropRef.current)xa.style.opacity=!ta||ya<=0?"":`${Math.max(0,1-ya)}`'),
    ('perf#11', 'ja=BQ(ta,ja.x,ja.y);if(!ja||!hG(xa,ja))return!1', 'ja=iG(ka.nativeEvent)??BQ(ta,ja.x,ja.y);if(!ja||!hG(xa,ja))return!1'),
    ('perf#12', 'function wa(Ea){var Ja=m.context.popupRef.current;Ja&&(ea(),da(!0),Ja.style.removeProperty("transition"),Ja.setAttribute("data-ending-style",""),gz.flushSync(()=>{R(c({direction:Ea,...pa}))}))}', 'function wa(Ea){var Ja=m.context.popupRef.current,Ba=m.context.backdropRef.current;ea();da(!0);if(Ja){Ja.style.pointerEvents="none";Ja.style.setProperty("transition","transform 80ms cubic-bezier(0.2, 0, 0, 1)","important");Ja.style.transform=Ea==="up"?"translate3d(0px,-105%,0)":Ea==="left"?"translate3d(-105%,0px,0)":Ea==="right"?"translate3d(105%,0px,0)":"translate3d(0px,105%,0)"}if(Ba){Ba.style.pointerEvents="none";Ba.style.setProperty("transition","opacity 80ms linear","important");Ba.style.opacity="0"}}'),
    ('perf#13', 'ua=ta==="left"||ta==="right"?ya:ua;if((ta==="left"||ta==="up"?-ua:ua)>=.5&&Aa>0)return wa(ta),!0;(na=Aa>na)?wa(ta):ha();', 'ua=ta==="left"||ta==="right"?(Number.isFinite(fa)&&Math.abs(fa)>Math.abs(ya)?fa:ya):(Number.isFinite(ia)&&Math.abs(ia)>Math.abs(ua)?ia:ua);if((ta==="left"||ta==="up"?-ua:ua)>=.15&&Aa>12)return wa(ta),!0;(na=Aa>na)?wa(ta):ha();'),
    ('perf#14-dismiss', 'onDismiss(ja){J?.set({swipeProgress:0,frontmostHeight:0});var ka=m.context.backdropRef.current;ka&&(ka.style.setProperty("--drawer-swipe-progress","0"),ka.style.removeProperty("--drawer-height"));ka=GF("swipe",ja);m.setOpen(!1,ka);ka.isCanceled?(ka=Q.current,ka!==void 0&&z?.(ka,GF("swipe",ja)),Q.current=void 0,S.current?.(),ha()):m.select("open")?X.request(()=>{if(m.select("open")){let xa=Q.current;xa!==void 0&&\nz?.(xa,GF("swipe",ja));Q.current=void 0;ha();S.current?.()}else Q.current=void 0}):(Q.current=void 0,da(!0))}', 'onDismiss(ja){var ka=GF("swipe",ja);setTimeout(()=>{J?.set({swipeProgress:0,frontmostHeight:0});m.setOpen(!1,ka);if(ka.isCanceled){let xa=Q.current;xa!==void 0&&z?.(xa,GF("swipe",ja));Q.current=void 0;S.current?.();ha()}else if(m.select("open")){setTimeout(()=>{if(m.select("open")){let xa=Q.current;xa!==void 0&&z?.(xa,GF("swipe",ja));Q.current=void 0;ha();S.current?.()}else Q.current=void 0},120)}else Q.current=void 0},80)}'),
    ('perf#14-gate', 'E.useEffect(()=>{var ja=H??I;if(ja){var ka=PG(ja),xa=OF(ka);return WG(ka,"touchmove",function(ta){if(!Y.current){', 'E.useEffect(()=>{var ja=H??I;if(ja&&B&&C&&!L){var ka=PG(ja),xa=OF(ka);return WG(ka,"touchmove",function(ta){if(!Y.current){'),
    ('perf#15', 'E.useEffect(()=>{B&&(va(),ha())},[ha,B,va]);', 'E.useEffect(()=>{va();ha()},[ha,B,va]);'),
    ('perf#16', 'var xa=BQ(PG(ja.currentTarget),ka.clientX,ka.clientY);Y.current=Oxb(xa);', 'var xa=iG(ja.nativeEvent)??BQ(PG(ja.currentTarget),ka.clientX,ka.clientY);Y.current=Oxb(xa);'),
    ('perf#17a', 'onTouchMove(ja){if(!Y.current&&!Pxb(ja.nativeEvent,OF(ja.currentTarget))){var ka=T.current;', 'onTouchMove(ja){if(!Y.current){var ka=T.current;'),
    ('perf#17b', 'function Mxb(a,b){return Math.max((b==="left"||b==="right"?a.offsetWidth:a.offsetHeight)*.5,10)}', 'function Mxb(a,b){return Math.min(Math.max((b==="left"||b==="right"?a.offsetWidth:a.offsetHeight)*.15,10),80)}'),
    ('perf#18', 'var [z,A]=E.useState(c===0);E.useLayoutEffect(()=>{if(!z&&!d){var B=0,C=requestAnimationFrame(()=>{B=requestAnimationFrame(()=>{A(!0)})});return()=>{cancelAnimationFrame(C);cancelAnimationFrame(B)}}},[z,\nd]);E.useLayoutEffect(()=>{', 'var z=!0;E.useLayoutEffect(()=>{'),
    ('perf#19a', 'E.useEffect(()=>{if(d){var B=setTimeout(()=>{y.current?.()},400);return()=>clearTimeout(B)}},[d]);', 'E.useEffect(()=>{if(d){var B=requestAnimationFrame(()=>{y.current?.()});return()=>cancelAnimationFrame(B)}},[d]);'),
    ('perf#19b', 'style:{transform:`translateX(${a*100}%)`}},E.createElement("div",{ref:u,onScroll:x,className:b?"flex-1 overflow-y-auto overscroll-contain":"overflow-hidden",style:{maskImage:w.top&&w.bottom?"linear-gradient(to bottom, transparent, black 12px, black calc(100% - 12px), transparent)":w.top?"linear-gradient(to bottom, transparent, black 12px)":\nw.bottom?"linear-gradient(to bottom, black calc(100% - 12px), transparent)":void 0}},', 'style:{transform:`translateX(${a*100}%)`,display:!b&&!d?"none":void 0}},E.createElement("div",{ref:u,onScroll:x,className:b?"flex-1 overflow-y-auto overscroll-contain":"overflow-hidden"},'),
    ('perf#20', 'var h=E.useContext(aPb);d=kj("w-full bg-transparent",d?"h-full overflow-y-auto":"");', 'var h=E.useContext(aPb);d=kj("w-full bg-transparent",d&&!h?"h-full":"");'),
    ('perf#22', 'return()=>{l.disconnect();h(void 0)}}}else h(void 0)}},[a,b,c,d])}', 'return()=>{l.disconnect();!xQ()&&h(void 0)}}}else !xQ()&&h(void 0)}},[a,b,c,d])}'),
]


def _apply_perf_patch(content):
    """Rewrite the swipe/drag hook to direct-DOM transforms; new content or None.

    Skips cleanly when the gesture hook is entirely absent (a minimal or
    synthetic bundle, e.g. the sandbox test fixture): there is nothing to
    rewrite, and failing there would break unrelated patches. Fails closed
    when the hook is only partially present, so a half-patched bundle can
    never ship. Records its outcome in _APPLIED_REPORT for the §3.2
    guard in patch_main().
    """
    content, applied, already_present, total = _apply_hunks(
        content, PERF_HUNKS,
        "[web-patch] swipe/drag hook not present, skipping PERF patch",
        "PERF", "swipe/drag PERF")
    _APPLIED_REPORT["perf"] = (applied, already_present, total)
    return content

# --- Spurious sign-in screen on resume (upstream issue #20 remainder) ---
#
# The wrong trigger, in the minified auth validator `zJ` (LsAuthService,
# `var Cib=class`, XState machine `Ofa` + `this._authActor=Vg(Ofa)`):
#
#     if (n?.hasValidAuth) { ... AUTH_SUCCESS ... }
#     else n&&!n.hasValidAuth&&n.failureDetails?.case==="generalError"&&...
#          ? (recordError) : d(await c(Aib(a,n,k,g)))
#
# i.e. an ambiguous `getAuthStatus` reply of `hasValidAuth:false` with no
# `failureDetails` misses upstream's narrow `generalError` carve-out and
# falls through `Aib -> AJ -> xJ` (`xJ` is the bundle's runtime sender of
# SIGN_OUT; `AJ` ends in `xJ(a,b,!1)` for unknown cases) to SIGN_OUT at
# once -- even for a live signed-in session, with zero retries.
# `checkCurrentAuthStatus` still calls `zJ(this)` with budget 0; only
# `initialize()` passes 4. Boot ("uninitialized") still signs out via
# `Aib` directly -- desired, and kept. The core returns exactly that
# ambiguous shape when its own auth checks cannot reach Google (the
# reporter's core.log: peopleInfo refresh and profile-picture fetch
# failing on DNS `i/o timeout` / `server misbehaving` in the minute the
# welcome screen appeared, token file untouched), while the `catch`
# branch of the same function already treats thrown network errors as
# transient (retries `1E3*2**(4-b)` only in "uninitialized") and never
# disturbs a live session over them. The patch makes the ambiguous
# branch match, at the `zJ` site (NOT `AJ` -- `AJ` has 4 callers, all
# `{trigger:"user"}`, where the fallthrough is correct):
#
#   hunk 1 -- in `zJ`, the ambiguous arm (`!n?.failureDetails`, covering
#             `{hasValidAuth:false}` and a missing `authResult`) retries
#             with the catch branch's own backoff formula and session
#             guards while `b>0`. Once retries are spent, a live session
#             is kept and the failure is recorded
#             (`Qg.AUTH_STATUS_VALIDATION_FAILED` + Error message text;
#             do NOT reuse the old marker `auth_status_ambiguous` --
#             `Qg` has no such key); only a boot-time ("uninitialized")
#             validation still signs out via `Aib`, so a genuinely
#             unsigned-in boot still reaches the welcome screen.
#             The `generalError` carve-out arm is kept first, unchanged.
#   hunk 2 -- `checkCurrentAuthStatus()` (the mid-session re-validation,
#             reached from the ToS-violation RPC interceptor and from
#             tosViolation error notifications) called `zJ(this)` with a
#             zero retry budget, so the ambiguous branch fired on the
#             first bad reply. It now passes 3 retries (2s/4s/8s of
#             backoff). The catch branch's retries only apply in
#             "uninitialized" state, so this changes nothing for thrown
#             errors.
#
# Deliberately NOT changed: the `hasToken:false` branch (the core
# affirmatively reporting no token -- the token file was intact in the
# report, so that branch did not fire), the `AJ` failureDetails cases
# (structured, known auth failures), and the user-initiated `logout()`.
#
# Like the PERF patch: each old string must occur exactly once
# (fail-closed otherwise), and an already-patched bundle is a no-op.
# Skips cleanly when the auth validator is entirely absent (a minimal or
# synthetic bundle with no auth code): there is nothing to rewrite.
_SIGNIN_HUNKS = [
    ('zJ ambiguous auth',
     '}else n&&!n.hasValidAuth&&n.failureDetails?.case==="generalError"&&n.uiMessage&&xib(n.uiMessage)&&(l==="signedIn"||l==="uninitialized"&&k.hasToken&&(!k.isGcpTos||k.projectId))?(l==="uninitialized"&&zib(a,k),a.recordError(Qg.AUTH_STATUS_VALIDATION_FAILED,n?.uiMessage)):d(await c(Aib(a,n,k,g)))',
     '}else if(n&&!n.hasValidAuth&&n.failureDetails?.case==="generalError"&&n.uiMessage&&xib(n.uiMessage)&&(l==="signedIn"||l==="uninitialized"&&k.hasToken&&(!k.isGcpTos||k.projectId))){l==="uninitialized"&&zib(a,k),a.recordError(Qg.AUTH_STATUS_VALIDATION_FAILED,n?.uiMessage)}else if(!n?.failureDetails&&l!=="signedOut"&&l!=="validatingLogin"){if(b>0){let v=4-b;d(await c(new Promise(w=>{setTimeout(w,1E3*2**v)})));return a.isLoggingOut||a.sessionTracker.id!==f?void 0:zJ(a,b-1)}if(l==="uninitialized")d(await c(Aib(a,n,k,g)));else a.recordError(Qg.AUTH_STATUS_VALIDATION_FAILED,new Error("getAuthStatus: hasValidAuth false without failureDetails; keeping current session"))}else d(await c(Aib(a,n,k,g)))'),
    ('checkCurrentAuthStatus retry budget',
     'async checkCurrentAuthStatus(){var a=e,b=e;try{b(await a(zJ(this)))}finally{a()}}',
     'async checkCurrentAuthStatus(){var a=e,b=e;try{b(await a(zJ(this,3)))}finally{a()}}'),
]


def _apply_signin_resume_patch(content):
    """Never sign out on an ambiguous auth validation; new content or None.

    Records its outcome in _APPLIED_REPORT for the §3.2 guard in
    patch_main()."""
    content, applied, already_present, total = _apply_hunks(
        content, _SIGNIN_HUNKS,
        "[web-patch] auth validator not present, skipping sign-in/resume patch",
        "sign-in/resume", "sign-in/resume")
    _APPLIED_REPORT["signin"] = (applied, already_present, total)
    return content

# --- Stop button: "already stopped" + re-sync (upstream issue #23) ------
#
# The composer's stop handler (`Jad`, in the AgentManagerInputBox) calls
# the cancel worker `Iad()` (parent + running subagents via
# Promise.allSettled) or, with stopTree, `forceStopCascadeTree` straight
# from the agent-service context (`vA()`). When the executor is already
# dead the core answers "Executor is not currently running" (server-side
# text, not in the bundle) and the catch only toasts "Failed to stop
# agent". The "Working" indicator is derived from the streamed agent
# state (`Jg`: status === RUNNING), which never leaves RUNNING after the
# executor dies, so the UI stays stuck on "Working" and every further
# tap on Stop fails the same way.
#
# The three hunks below (re-derived for the 2.35.2 bundle in PR #24
# Slice 2 -- the old `Us`/`qa`/`Cy()`/`Jy()` anchors all match 0x there):
#   stop-bind: capture the agent-state provider at render time via the
#     CortexStepHandler context
#     `(0,E.useContext)(xK)?.cascadeContext.state.agentStateProvider`
#     (`xK` is the module-level context; `GUc` proves the path). Do NOT
#     use `UJ(a)` -- it returns a state snapshot via useSyncExternalStore,
#     not a provider object -- and do NOT use the `??Fh` fallback: `Fh`
#     is a stub without `requestPageUpdate`.
#   stop-us: in the Jad catch, match the formatted error (`Jo`, the old
#     `gp` renamed) against /already canceling|executor is not currently
#     running/i. On a match, show the non-alarming "Agent already
#     stopped" toast and ask the provider to re-read the server's
#     current page (requestPageUpdate, a read-only RPC); a failed re-sync
#     is logged, never re-toasted. Any other error keeps the old
#     "Failed to stop agent" toast and does no re-sync.
#   stop-qa: the same toast distinction for the conversation-list
#     item's stop handler (`ea`, which calls forceStopCascadeTree). It
#     renders outside the conversation's cascade context, so it has no
#     provider handle to re-sync with -- toast only.
#
# Caveat (honest limitation, unchanged from the old patch): on the main
# path an "already canceling" rejection is swallowed inside `Iad`
# before it can reach the Jad catch, so the toast+resync branch fires
# for the `forceStop` branch and for dead-executor text -- the main-path
# "already canceling" case stays silent (no false failure toast, but
# also no resync and no informative toast). Restoring the toast there
# would require changing `Iad`'s contract, which is shared with the
# subagent-stop caller; rejected. No force-stop fallback: on a dead
# executor there is nothing left to force-stop, and on a live one it
# would kill background tasks the user did not ask to kill.
#
# Fail-closed, with the same carve-out as the PERF patch: when the stop
# handlers are entirely absent (a minimal or synthetic bundle, e.g. the
# sandbox test fixture), there is nothing to rewrite and skipping is
# safe. When any hunk is only partially present, the bundle is
# half-patched and the build must fail instead of shipping it.
STOP_HUNKS = [
    ('stop-bind',
     'function Jad(a,b){var c=b?.stopTree??!1,d=b?.isRunning??!0,f=tl(),g=sl(),h=$Z(zp),{forceStopCascadeTree:k}=vA(),l=Iad(),{logEvent:m}=rL(),n=wE(),p=Mn();',
     'function Jad(a,b){var c=b?.stopTree??!1,d=b?.isRunning??!0,f=tl(),g=sl(),h=$Z(zp),{forceStopCascadeTree:k}=vA(),l=Iad(),{logEvent:m}=rL(),n=wE(),p=Mn(),stopStateProvider=(0,E.useContext)(xK)?.cascadeContext.state.agentStateProvider;'),
    ('stop-us',
     '}catch(v){r(),n(Qg.CONVERSATION_STOP_FAILED,v),p({title:"Failed to stop agent",\nmessage:Jo(v),tag:"stop-conversation-error"})}}}finally{q()}},[a,c,d,f,g,h,k,l,m,n,p])',
     '}catch(v){r(),n(Qg.CONVERSATION_STOP_FAILED,v);if(/already canceling|executor is not currently running/i.test(Jo(v))){p({title:"Agent already stopped",message:Jo(v),tag:"stop-conversation-error"});try{r(await q(stopStateProvider.requestPageUpdate()))}catch(ra){n("conversation_stop_resync_failed",ra)}}else p({title:"Failed to stop agent",message:Jo(v),tag:"stop-conversation-error"})}}}finally{q()}},[a,c,d,f,g,h,k,l,m,n,p,stopStateProvider])'),
    ('stop-qa',
     'ea=(0,E.useCallback)(async Z=>{var ba=e,oa=e;try{Z?.stopPropagation();H1(z).cancel(a,"stopped");try{oa(await ba(h({conversationId:a})))}catch(qa){oa(),c(Qg.CONVERSATION_STOP_FAILED,qa),n({title:"Failed to stop conversation",tag:"stop-conversation-error"})}}finally{ba()}},[a,z,h,n,c])',
     'ea=(0,E.useCallback)(async Z=>{var ba=e,oa=e;try{Z?.stopPropagation();H1(z).cancel(a,"stopped");try{oa(await ba(h({conversationId:a})))}catch(qa){oa(),c(Qg.CONVERSATION_STOP_FAILED,qa);if(/already canceling|executor is not currently running/i.test(Jo(qa))){n({title:"Agent already stopped",message:Jo(qa),tag:"stop-conversation-error"})}else n({title:"Failed to stop conversation",tag:"stop-conversation-error"})}}finally{ba()}},[a,z,h,n,c])'),
]


def _apply_stop_button_patch(content):
    """Distinguish 'executor already dead' from 'stop failed' in the two
    stop handlers; new content or None. Skips cleanly when the stop
    handlers are entirely absent (a minimal or synthetic bundle, e.g.
    the sandbox test fixture): there is nothing to rewrite, and failing
    there would break unrelated patches. Fails closed when any hunk is
    only partially present, so a half-patched bundle can never ship.
    Records its outcome in _APPLIED_REPORT for the §3.2 guard in
    patch_main()."""
    content, applied, already_present, total = _apply_hunks(
        content, STOP_HUNKS,
        "[web-patch] stop handlers not present, skipping stop-button patch",
        "stop-button", "stop-button")
    _APPLIED_REPORT["stop"] = (applied, already_present, total)
    return content
def patch_main(file_path, *, enforce_required=True):
    """Patch a bundle in place; True on success.

    enforce_required controls the §3.2 guard: with the default True,
    the build fails when a required hunk-list patcher (PERF /
    sign-in/resume / stop-button) silently skips. Only unit tests of a
    single patcher on minimal fixtures -- which by design contain none
    of the other patchers' anchors -- may pass False. The build and
    CLI entry point below always use the default; never pass False
    outside a fixture test.
    """
    if not os.path.isfile(file_path):
        print(f"[web-patch] file not found: {file_path}", file=sys.stderr)
        return False

    with open(file_path, "r", encoding="utf-8") as f:
        content = f.read()

    # The two patches are independent: a bundle that already carries the
    # Desktop Mode toggle must still get the sandbox fix (an earlier
    # version returned early here and skipped it).
    content = _apply_desktop_mode_patch(content)
    if content is None:
        return False
    content = _apply_sandbox_patch(content)
    if content is None:
        return False
    content = _apply_skill_md_patch(content)
    if content is None:
        return False
    content = _apply_perf_patch(content)
    if content is None:
        return False
    content = _apply_signin_resume_patch(content)
    if content is None:
        return False
    content = _apply_stop_button_patch(content)
    if content is None:
        return False

    # §3.2 guard: a required hunk-list patcher that applied 0 hunks
    # without being fully already-present silently skipped -- its anchors
    # match neither the old nor the new bundle -- so fail the build
    # instead of shipping an unpatched bundle. (0 applied, total already
    # present) is fine: an idempotent second run. Skipped only for
    # minimal-fixture unit tests (enforce_required=False), which contain
    # none of these patchers' anchors by design.
    if enforce_required:
        for _key, _display in (("perf", "PERF"),
                               ("signin", "sign-in/resume"),
                               ("stop", "stop-button")):
            _report = _APPLIED_REPORT.get(_key)
            if _report is None:
                print(f"[web-patch] {_display} patcher did not record an "
                      f"outcome; refusing to ship an unpatched bundle",
                      file=sys.stderr)
                return False
            _applied, _already, _total = _report
            if _applied == 0 and _already < _total:
                print(f"[web-patch] {_display} patcher applied 0 hunks "
                      f"({_already}/{_total} already present); refusing to "
                      f"ship an unpatched bundle", file=sys.stderr)
                return False

    with open(file_path, "w", encoding="utf-8") as f:
        f.write(content)

    print("[web-patch] main.js patched (Desktop Mode toggle + sandboxMode off for Default/Auto + md/markdown attachments + swipe/drag PERF + sign-in/resume ambiguous-auth guard + stop-button already-stopped)")
    return True

if __name__ == "__main__":
    path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "main.js")
    if not patch_main(path):
        sys.exit(1)
