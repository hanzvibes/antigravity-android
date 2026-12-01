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

## Still not included (slices A+B)

- Prism's absorbed MIT-licensed upstream components (`agy-claude-style`,
  `antigrative-dashboard`, effort slider, `antigravity-chinese` — see
  upstream `NOTICE` §2 / `THIRD_PARTY_NOTICES.md`) are **not** vendored
  here: slices A+B use only Obsidian Prism's own GPL-3.0 modules above.
- The Node compiler (`~510 KB` of `.cjs` infra), `ui-runtime.js`
  (151 KB), the 2D/3D picker, the context vial, and the mascots are not
  part of this slice; they arrive (or not) with slices B/C/D.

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
