---
name: quick-outline
description: Get fast symbol/section line-range outlines for large files via the `quick_outline` MCP tool before reading them, so exploration reads only the ranges that matter. Use when mapping an unknown file or several files at once; use built-in `read_file` directly for 1-2 small files or known line ranges.
---

# Quick Outline (`quick_outline` MCP tool)

Antigravity for Android pre-configures the `android-device` stdio MCP server (`$PREFIX/bin/agy-mcp-android`). Its `quick_outline` tool returns flat symbol/section maps — `[startLine, endLine]` per symbol — for several files in one call, so you can explore a codebase without dumping whole files into context.

## 1. When to use `quick_outline` vs `read_file`

| Situation | Do this |
| :--- | :--- |
| Unknown large file(s), or 3+ files at once | `quick_outline` first, then ranged `read_file(StartLine, EndLine)` on only the symbols you need |
| 1–2 small files, or a known line range | Built-in `read_file` directly (parallel calls) — no outline needed |
| You already have the outline | Ranged `read_file` on the symbol spans — never re-read the whole file |

The tool is lazy-loaded like the other `android-device` tools: call it with `call_mcp_tool` when the task above applies. There is no `toolSummary` requirement — that rule belongs to desktop plugin installs only and does not apply here.

## 2. The tool

`quick_outline` — arguments:

| Argument | Meaning |
| :--- | :--- |
| `paths` (required) | Files to outline, relative to `cwd` or absolute inside it. 1–40 files per call; prefer 10–20, the 8.8 KB response cap splits thinly past 20 |
| `cwd` (optional) | Workspace directory the paths resolve against. Defaults to `$AGY_WORKSPACE`, else the server working directory. Pass the project directory explicitly when you know it |
| `maxChars` (optional) | Maximum outline characters, 1000–8800 (default 8500); the response is also capped at 8800 UTF-8 bytes total |

It returns one `## Outline: <relpath> (<N> lines)` section per file, with one line per symbol:

```
L28-L32 [function] get_prefix
L69-L204 [class] _MockGatewayHandler
  L75-L81 [method] _send_json
L1-L179 [h1] Antigravity Android Agent Rules & Environment Guidelines
```

A file with no detectable symbols reports `(no top-level symbols detected)`. A file that cannot be read reports `ERROR: <reason>` inside its own section and does not fail the rest of the call.

## 3. Languages and limits (heuristic, not AST)

Covered: Python (`.py`, `.pyi`), Java/Kotlin (`.java`, `.kt`, `.kts`), TypeScript/JavaScript (`.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`, `.mts`, `.cts`), Markdown (`.md`, `.mdx`). Other extensions fall back to the TS/JS extractor; extensionless files with a `python` shebang use the Python extractor.

Outlines are regex/lexical heuristics, **not AST output**: complex macros, dynamic syntax, multi-line signatures and decorators can omit or misplace symbols. Treat an outline as a map, then verify by reading the ranges it points to — never quote code from an outline alone.

## 4. Boundaries (read-only)

`quick_outline` only reads. Every path must stay inside the workspace: `../` escapes, absolute paths outside the workspace, symlink escapes, and `.git` internals are refused with an `ERROR:` section for that file. There is no opt-out. A single call is capped at 40 files and one file at 10 MB.
