# NOTICE — Obsidian Prism (vendored in `web/src/patches/prism/`)

This directory vendors code from **Obsidian Prism (黑曜棱镜) — Optical UI,
Motion & Thought Suite for Antigravity**:

- Project: Obsidian Prism
- Author: RMvdesi
- Source: https://github.com/RMvdesi/obsidian-prism
- Upstream commit: `bf64fdc` (v1.0.9-beta.2)
- License: **GNU General Public License v3.0-only (GPL-3.0-only)** — see the
  `LICENSE` file in the upstream repository.

## What is vendored in this slice (slice A — theme core)

| File | Upstream source | Change |
| --- | --- | --- |
| `crystal-core.js` | `crystal-prism-core.js` (46,560 B) | **None — vendored verbatim, unmodified** (only this fork provenance header was added above the original content). |
| `theme-css.js` (`PRISM_THEME_CSS`) | `style.css` (203,267 B) | **MODIFIED 2026-12-01:** trimmed to the theme-token layer only (custom properties + `color-scheme` + html/body theme properties, 46,227 B, 51 flat rules + 3 `@property` rules) and `&` nesting flattened to absolute selectors. All component rules dropped — see below. Regenerate with `extract_prism_tokens.py` in `antigravity-android-work/`. |
| `config.js`, `palette.js`, `attrs.js`, `loader.js`, `public-api.js`, `host-vars.js` | — (no upstream file) | **Fork-side original code** written for this port: kill-switch + config, a reimplementation of the `ui-runtime.js` palette getters (`getEffectivePalette` etc. — `ui-runtime.js` itself, 151,344 B, was NOT vendored), the `data-ag-cs-*` attribute setter (no setter exists in Prism's in-page files), the loader, and the fork host-token shim. |

## Why style.css was trimmed (not shipped whole)

Only ~46 KB of the 203 KB monolith is theme tokens. The rest is component
rules for Prism-owned components (home panel, step plan, thought overlays,
nav outline, ctx menu, settings section) and `.agy-*` host selectors that
do not exist in this fork's bundle — mostly dead weight here, plus a broad
`!important` restyle surface on anchors that do exist. The fork UI consumes
the host vars directly (`var(--background)` 17×, `var(--foreground)` 18×,
`var(--primary)` 7×, `var(--card)` 5×, `var(--sidebar)` 13×,
`var(--muted)` 17×, `var(--border)` 23× in `web/main.js`), so the token
layer alone produces a real visible theme. Component rules travel with the
slices that own their components (slice B: model menu, etc.).

## What is vendored in this slice (slice B — 2D model picker)

Slice B adds a second vendored directory, `web/src/patches/prism-picker/`
(own bundle `generated/patches/prism-picker.js`, ~283 KB vendored), plus
the fork-side `adapter.js` / `public-api.js` in the same directory and
the `picker` flag in the shared slice-A config (`config.js` /
`palette.js` / `loader.js`).

| File | Upstream source | Change |
| --- | --- | --- |
| `model-catalog.js` | `vendor/periodic-picker/model-catalog.js` (70,612 B) | **None — vendored verbatim, unmodified** (only the fork provenance header was added). Hardcoded 90-slot table + aux presets + 2026Q4 benchmark DB, no fetch — clean as-is. sha256 (original): `e8740b4b13bc895a…` |
| `host-bridge.js` | `vendor/periodic-picker/host-bridge.js` (72,878 B) | **None — vendored verbatim, unmodified.** The Android blocker, rebound by evidence, not by edits: its fiber-first reader matches prop names that literally exist in this fork's `web/main.js` (`setModelConfigByLabelForConversation` 3×, `setCurrentModelConfigByLabel` 2×, `visibleModelConfigs` 8×, `getModelConfigForConversation` 3×, `effortIndex` 3×, `modelOptions` 4×, `selectedModel` 16×, `currentModelConfig` 27×, `setIsOpen` 29×, `setSelectedModel` 15×). The names that do NOT exist are bridge-internal (`onSelectModel` 0× — the reader never sets `ctx.onSelectModel`, so that branch is dead upstream too; `orchestratorPlanners` 0× — the orchestrator-planner path is dead in this bundle). The guaranteed commit path is the DOM fallback: click the `[data-testid="model-selector-panel"]` item whose text equals the label — the fork's own model menu commits on exactly that click. sha256 (original): `336c772c727217e6…` |
| `orch-live-badge.js` | `vendor/periodic-picker/orch-live-badge.js` (10,075 B) | **None — vendored verbatim, unmodified.** sha256 (original): `f71df1932e7ee3ea…` |
| `periodic-2d-style.js` | `vendor/periodic-picker/periodic-2d-style.js` (38,153 B) | **None — vendored verbatim, unmodified.** sha256 (original): `b741f276b7a3f850…` |
| `periodic-2d-view.js` | `vendor/periodic-picker/periodic-2d-view.js` (39,730 B) | **None — vendored verbatim, unmodified.** sha256 (original): `0054de6827d9e0c2…` |
| `periodic-2d-sync.js` | `vendor/periodic-picker/periodic-2d-sync.js` (16,439 B) | **None — vendored verbatim, unmodified.** sha256 (original): `6a1225903119ee81…` |
| `periodic-2d-picker.js` | `vendor/periodic-picker/periodic-2d-picker.js` (35,461 B) | **None — vendored verbatim, unmodified.** Pure DOM controller (0 WebGL2, 0 Canvas, 0 continuous rAF). sha256 (original): `d27ead289b452268…` |
| `adapter.js`, `public-api.js` | — (no upstream file) | **Fork-side original code**: gating (default OFF), mount/destroy, `touch_model_menu` suspend/resume coordination, `probe().hostContext` (which commit path the bridge resolves to on the live page). |

## What is vendored in this slice (slice C — context vial)

Slice C adds a third vendored directory, `web/src/patches/prism-vial/`
(own bundle `generated/patches/prism-vial.js`, ~167 KB vendored), plus
the fork-side `adapter.js` / `public-api.js` in the same directory and
the `telemetryModule` flag in the shared slice-A config (`config.js` /
`palette.js` / `loader.js`). It vendors the whole upstream Channel 13
("Telemetry Bar & Physical Vial", `src/channels/registry.cjs` files
list, in that order) — vial-core, capsule-skin, pulse-vial-bridge,
inline-fallback — because the vial attaches INTO the telemetry bar's
shadow DOM (`#context-card` inside the bar host), so the bar and the
vial are one module, not two.

| File | Upstream source | Change |
| --- | --- | --- |
| `vial-core.js` | `vial-core.js` (74,664 B) | **None — vendored verbatim, unmodified** (only the fork provenance header was added). WebGL2 first with 2D canvas fallback + context-loss swap; 96×220 canvas via `__agVialCore.mountPhysicalWaterVial`. sha256 (original): `ffa11cb4d618d3b9…` |
| `capsule-skin.js` | `vendor/pulse-dashboard/capsule-skin.js` (4,034 B) | **None — vendored verbatim, unmodified.** Vial palettes; required by `pulse-vial-bridge.js` (its 2nd UMD argument). sha256 (original): `a66c9d8d377f257b…` |
| `pulse-vial-bridge.js` | `pulse-vial-bridge.js` (30,983 B) | **None — vendored verbatim, unmodified.** Mounts the vial canvas beside the composer (`.surface-composer-card` / `[data-testid="agent-input-box"]`); data priority `agPulseHost.getMetrics` (1,800 ms timeout, retry once on error) → `__agPrismMetricsCall` string bridge (4.5 s timeout) → DOM scrape / local-estimate. sha256 (original): `b43827f50a2c7778…` |
| `inline-fallback.js` | `vendor/pulse-dashboard/inline-fallback.js` (58,117 B) | **None — vendored verbatim, unmodified.** Exports `__agPrismTelemetry`; mounts the shadow-DOM status bar (`#ag-pulse-status-bar`, `data-ag-prism-fallback="1"`); installs the `__prismFallback` `agPulseHost.getMetrics` bridge + `__agPrismMetricsResolve`/`__agPrismMetricsBridge` backed by its own resolver; local-estimate math (model from trigger aria-label, usedTokens from last 4 message bubbles chars/3.2 + 8,400, clamp 4,200–512,000, maxTokens 512,000). sha256 (original): `2c6b7d1849df9bda…` |
| `adapter.js`, `public-api.js` | — (no upstream file) | **Fork-side original code**: gating (default OFF), mount order (telemetry bar first, vial bridge second — the vial attaches into the bar's shadow DOM), `probe()` incl. `dataSource` (external vs local-estimate vs none), `getDebugState()` / `getSnapshot()` passthroughs. The upstream mount caller this replaces is `ui-runtime.js` `ensurePulseBridge()` / `syncTelemetry()` (151 KB, NOT vendored). |

## What is NOT included in slice C

- The Node sidecar server `vendor/pulse-dashboard/sidecars/panel/*.mjs`
  is **not** vendored and **not** fetched: in-page code never sees it
  upstream either (it is a Node process speaking 127.0.0.1 RPC to the
  renderer/language-server); the desktop host injects results via
  `agPulseHost.getMetrics` or `__agPrismMetricsCall`. No `fetch` / XHR /
  WebSocket / localhost reference exists in any vendored slice-C file.
- No native metrics bridge is built in this slice: this fork's
  `web/main.js` contains zero occurrences of `agPulseHost`,
  `__agPrismMetrics*`, `context-tokens` or `context-percent`, and
  `bridge.core.js` exposes no usage/quota data, so there is nothing
  clean for a Java/Kotlin-backed `agPulseHost.getMetrics` to serve
  without inventing data. The vial therefore runs on the vendored
  local-estimate fallback (see the data-source note below).
- The dedicated `__agPrismReducedMotion` guard
  (`reduced-motion-guard.js`, 5,569 B) is **not** vendored: the bridge
  reads `data-ag-cs-motion` (slice A) plus `prefers-reduced-motion`
  directly, which is correct; the guard ships with slice D.

## What is vendored in this slice (slice D — mascots)

Slice D adds a fourth vendored directory,
`web/src/patches/prism-mascots/` (own bundle
`generated/patches/prism-mascots.js`, ~274 KB vendored), plus the
fork-side `adapter.js` / `public-api.js` in the same directory and
the `mascot` flag in the shared slice-A config (`config.js` /
`palette.js` / `loader.js`). It vendors the whole upstream Channel
10 ("Dual Mascot Rig", `src/channels/registry.cjs` files list, in
that order) — hop transition, dual rig — with the reduced-motion
guard first (the Ch1 part both the rig and the hop module read).
This completes all four slices of the Prism port.

| File | Upstream source | Change |
| --- | --- | --- |
| `reduced-motion-guard.js` | `src/runtime/reduced-motion-guard.js` (5,569 B) | **None — vendored verbatim, unmodified** (only the fork provenance header was added). Priority `data-ag-cs-motion=off` → `data-ag-cs-ignore-rm=1` → `prefers-reduced-motion`; installs `window.__agPrismReducedMotion` / `__agPrismApplyIgnoreReducedMotion` / `__agPrismReducedMotionGuard`; dispatches `ag-prism-rm-change`. The slice-C vial bridge reads `W.__agPrismReducedMotion?.()` first, so it now goes through this guard too. sha256 (original): `3eac5a052c5b9e4c…` |
| `mascot-hop-transition.js` | `src/runtime/mascot-hop-transition.js` (40,768 B) | **None — vendored verbatim, unmodified.** CSS keyframes only, no canvas/rAF; hop states dive-out\|pop-in\|hop-up\|gravity-land × full\|subtle (140–380 ms); subtle = the reduced-motion variant; injects its own `<style id="ag-prism-mascot-hop-style">`. sha256 (original): `e1aa6a65089724b1…` |
| `dual-mascot-rig.js` | `dual-mascot-rig.js` (227,883 B) | **None — vendored verbatim, unmodified.** 2D canvas only; pixel art inline string grids (PX=3, palettes hardcoded); main 96×84 CSS, minis 40×32, DPR cap 2 (1 in perf mode); `setInterval` heartbeat 100 ms (DOZE 400 ms), rAF only for resize flush; frame-key dedup; VRAM reclaim on hidden/park/host-sleep/detached (`canvas.width=0`, re-mount on wake); perf gates (perf-mode performance\|eco, win-blur, chat mode, picker-open+perf); heartbeat pauses when hidden/blurred/dozing/reduced-motion. Exports `__agDualMascotRig` / `__agPrismMascotArt`; mount entry `mountDualMascotStage(hostEl, { mascot, reducedMotion })` returning `{ setState, notify, dispose, syncPowerState, getDebugState, ... }`. sha256 (original): `9bddc7a044c07881…` |
| `adapter.js`, `public-api.js` | — (no upstream file) | **Fork-side original code**: gating (default ON, upstream preset `'crab'`), mount (composer anchor `[data-testid="agent-input-box"]`, takeover hop), the fork-side stage CSS (adapted from upstream `style.css:337, 540-550` — the trimmed slice-A theme CSS does not carry the crab rules), `probe()` incl. heartbeat/VRAM state from the rig's own `getDebugState().perf`. The upstream mount caller this replaces is `ui-runtime.js` `syncCrab()` (151 KB, NOT vendored). |

## What is NOT included in slice D

- The octopath tavern stage `vendor/clawd-mascot/octopath-stage-webgl.js`
  (83,926 B) + `tavern-atlas-data.js` (236,452 B inline atlas) are
  **not** vendored: WebGL2-ONLY with no 2D fallback and no internal
  rAF (caller-driven render), and Android WebView WebGL2 is still
  unverified. Gate any future inclusion behind `isSupported()` and
  do not vendor the 236 KB atlas until a device proves WebGL2 works.
  No reference from `dual-mascot-rig.js` to the octopath stage exists
  upstream, so the rig works without it. Note
  `vendor/clawd-mascot/*` is upstream Ch9 (settings), NOT Ch10 — it
  must not be vendored as part of the rig.
- The vertical roof hop (`hop-up` / `gravity-land` for the queued
  composer) is **not** wired: it needs the queued-composer roof
  height upstream tracks, which the fork has no equivalent of — the
  stage hops between the composer and takeover anchors only.
- Upstream `syncCrab` inputs the fork has no equivalent of are **not**
  wired: streaming / streamTier / hasError / orchestrator /
  yieldMode / popover widths / camp — the rig runs on its own timers
  (idle patrol, doze, theater duets, pointer activity). The mascots
  therefore do NOT react to stream start/stop or effort-tier changes.
  Composer pointerdown notifies the rig (`'activity'`) so a tap wakes
  a dozing mascot. The crystal rim light (`rig.setRimLight`) is not
  wired either — the rim canvas is slice A's unmounted companion
  module.
- `data-ag-prism-mode` is never set by the fork, so the rig's
  host-sleep gate (`data-ag-prism-mode='chat'`) is dormant; likewise
  `data-ag-cs-win-blur` is never set, so win-blur gating falls back
  to the rig's own window blur listener + `document.hidden`.
- `ui-runtime.js` (151,344 B) is still **not** vendored: only its
  `syncCrab` mount sequence (stage creation, anchor commit, hop
  transfer, rig mount) is reimplemented in `adapter.js`.

## Slice D known gaps (also in the PR body)

- **Ships ENABLED by default** (upstream preset `'crab'`) — the
  design-doc default, and unlike the picker (collision) and the vial
  (fake quota) there is no reason to ship dark: no collision, no
  fabricated data, perf guards hold. Off-ramps:
  `__agPrismMascots.setEnabled(false)`,
  `localStorage.setItem('ag_prism_mascot', 'false')` + reload, or
  `__agPrism.setConfig({ mascot: 'off' })`. The stage sits above the
  composer (84 px tall, overlapping the bottom of the conversation
  view) — that is the feature, not a bug, but confirm on the tablet
  that it does not cover anything the user needs to read.
- **WebGL2 in Android WebView unverified.** The rig is 2D-canvas-only
  so it does not need WebGL2 — but the deferred octopath stage does,
  and the vial (slice C) also tries WebGL2 first. The tablet test
  should note the renderer only for the vial
  (`__agPrismVial.getDebugState().rendererMode`).
- **No stream/effort reactivity.** See "not wired" above: mascots
  idle/patrol/doze on their own timers and do not react to stream
  start/stop, errors, or effort-tier changes.
- **No device test yet** — see the PR body. No APK built for this PR.
- `ui-runtime.js` (151,344 B) is still **not** vendored: only its
  `ensurePulseBridge` / `syncTelemetry` mount sequence is reimplemented
  in `adapter.js`.

## Slice C data source — read before merging

The vial's numbers on Android are **local-estimate only (demo-only,
NOT real quota)**: the model comes from the model-trigger aria-label
(default "Gemini 4") and usedTokens from the last 4 message bubbles
(chars/3.2 + 8,400, clamped 4,200–512,000, maxTokens 512,000). The
numbers are fabricated from DOM char counts and must never be
presented as real context usage or real quota. `probe().dataSource`
reports `local-estimate` while this is the case, and the vial ships
DISABLED by default for exactly this reason. If a real host ever
provides `agPulseHost.getMetrics` (or `__agPrismMetricsCall`), the
vendored bridge prefers it automatically — external snapshots win
over local-estimate and are cached in `__agPrismMetricsLast` — with no
adapter change needed.

## Slice C known gaps (also in the PR body)

- **Local-estimate is the only data source.** See the note above.
  There is no native metrics bridge, and none can be built cleanly
  from data the WebView already has (no usage/quota surface exists in
  `web/main.js` or `bridge.core.js`).
- **Local-estimate bubble coverage is thin on this fork.** Its bubble
  scan looks for `[data-testid="planner-response-text"]` (1× in
  `web/main.js`), `[data-testid="agent-response"]` (0×) and
  `[data-testid="user-message-bubble"]` (0×); with no bubbles it falls
  back to the whole conversation-view text. Expect the estimate to
  move with whatever text the conversation view holds.
- **WebGL2 in Android WebView unverified.** `vial-core.js` tries
  WebGL2 first and falls back to the 2D canvas renderer (with a
  context-loss swap); the 2D path is the guaranteed one. The tablet
  test should note which renderer is live
  (`__agPrismVial.getDebugState().rendererMode`).
- **No device test yet** — see the PR body. No APK built for this PR.

## What is NOT included in slice B

- The stub `periodic-picker-stub.js` (2,045 B) is **not** vendored: its
  two-phase load exists to lazy-load the 3D picker through a
  `__agPrismSetting("request-periodic-picker")` channel the fork does
  not have; the full 2D set ships in this bundle and the controller's
  own `syncBadges()` provides the trigger keycap glyphs.
- The 3D files `periodic-picker.js` (312,729 B) and `keyboard-3d-gl.js`
  (571,967 B) are **not** vendored — 2D only, by design.
- The `model-glyph-crystal.js` bar mount (slice A vendored the crystal
  core for it) is still not wired: the picker grid does not mount a
  crystal bar on the model-selector panel in this slice.
- Prism's absorbed MIT-licensed upstream components (see slice A note
  above) are still not vendored.

## Slice B known gaps (also in the PR body)

- **Element grid vs real fork labels.** `model-catalog.js` maps a host
  label to a periodic-table slot only when the label contains an
  element name ("Gemini Carbon" → Z=6). A static grep of this fork's
  `web/main.js` finds NO element names at all (Carbon/Neon/Argon/Iron/
  Krypton/Xenon/Hydrogen: 0×); real runtime labels look like "Gemini 3
  Pro" / "Gemini 2.5 Flash", which `parseElementModelLabel` returns
  `null` for. Unknown labels still appear — as neutral custom aux
  slots (and "Flash"/"Claude …" map to their aux groups) — so the
  picker degrades to an aux-only grid, not an empty one. Whether the
  live model provider serves element-named labels at runtime must be
  confirmed on-device.
- **Fiber commit path unverified at runtime.** Static grep proves the
  prop names exist in the bundle; it cannot prove the fiber walk from
  the trigger element reaches them. If it does not, the DOM-fallback
  click is the commit path. `__agPrismPicker.probe().hostContext`
  reports which one resolved live.
- **Orchestrator planner dead.** `orchestratorPlanners` is 0× in
  `web/main.js`, so the orchestrator-latching branch of the picker
  cannot trigger on this fork; the Orchestrator aux slot can still
  appear if the host serves that label.
- **Collision coordination is suspension, not a merge.** While the
  picker is active, `touch_model_menu` is fully suspended (its
  capture handlers never arm); the picker's own effort UI replaces
  the native effort submenu. If the native panel somehow opens while
  the picker is active, both handlers are live for that panel — the
  residual risk, named in the PR body.

## Still not included (slices A+B+C+D — all four slices done)

- Prism's absorbed MIT-licensed upstream components (`agy-claude-style`,
  `antigrative-dashboard`, effort slider, `antigravity-chinese` — see
  upstream `NOTICE` §2 / `THIRD_PARTY_NOTICES.md`) are **not** vendored
  here: slices A+B+C+D use only Obsidian Prism's own GPL-3.0 modules above.
- The Node compiler (`~510 KB` of `.cjs` infra) and `ui-runtime.js`
  (151 KB) are **not** vendored: each slice reimplements only the mount
  sequence it needs in its own fork-side adapter.

## License note (read before merging)

Upstream's `NOTICE` §1(a) requires derivative distributions to be licensed
as a whole under GPL-3.0 with complete corresponding source. This fork
repository is currently licensed under **Apache 2.0** (`LICENSE`). Vendoring
GPL-3.0-only code into an Apache-2.0 repo therefore raises a licensing
question for the combined work: the combined distribution would need to
satisfy GPL-3.0 terms. This is flagged in the slice-A PR body for the
maintainer to decide at merge time; the attribution and modification
marking in this file satisfy the NOTICE §1(b)–(c) requirements
independently of that decision.

Obsidian Prism is an independent open-source project and is not affiliated
with or endorsed by Google LLC. "Antigravity" and "Google" are trademarks
or product names of Google LLC, referenced solely to describe
compatibility. This port is not an official Obsidian Prism release and
must not be presented as one.
