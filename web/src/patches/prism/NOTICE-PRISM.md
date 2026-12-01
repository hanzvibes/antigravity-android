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

## What is NOT included in this slice

- Prism's absorbed MIT-licensed upstream components (`agy-claude-style`,
  `antigrative-dashboard`, effort slider, `antigravity-chinese` — see
  upstream `NOTICE` §2 / `THIRD_PARTY_NOTICES.md`) are **not** vendored
  here: slice A uses only Obsidian Prism's own GPL-3.0 modules above.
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
