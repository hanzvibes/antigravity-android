---
name: android-browser
description: Automate an isolated headless Android WebView via `android_browser_automate` for web scraping, DOM interaction, JS evaluation, console log inspection, and PNG screenshots.
---

# Android Browser Automation

Antigravity for Android automates an isolated headless Android WebView
without requiring desktop Chrome or Puppeteer, through the
`android_browser_automate` MCP tool.

## Headless Automation (`android_browser_automate`)

All actions share a single lazy-initialized offscreen WebView session (default viewport `1080x1920`).

### Supported Actions
| Action | Required / Optional Args | Returns |
| :--- | :--- | :--- |
| `navigate` | `url`, `timeout_ms?`, `width?`, `height?` | `{ok, url, title, status}` |
| `get_text` | `selector?`, `max_chars?` | `{ok, text, url, title}` |
| `click` | `selector` | `{ok, clicked}` |
| `type` | `selector`, `text`, `clear?` | `{ok, typed}` |
| `eval` | `script` | `{ok, result}` |
| `screenshot` | `path?` (defaults to `cacheDir/browser_auto/<ts>.png`) | `{ok, path, width, height}` |
| `console_logs` | `clear?` | `{ok, logs}` |
| `close` | *(none)* | `{ok, closed}` |

### Recommended Workflow
1. **Navigate:** `android_browser_automate(action="navigate", url="http://127.0.0.1:5173", width=1080, height=1920)`
2. **Verify content & console errors:**
   - `android_browser_automate(action="get_text", max_chars=8000)`
   - `android_browser_automate(action="console_logs")`
3. **Interact & assert:**
   - `android_browser_automate(action="type", selector="input[name='q']", text="hello", clear=true)`
   - `android_browser_automate(action="click", selector="button[type='submit']")`
   - `android_browser_automate(action="eval", script="document.querySelectorAll('.result').length")`
4. **Capture visual evidence:**
   - `android_browser_automate(action="screenshot")` -> inspect the returned PNG path.
5. **Release memory when done:**
   - Always finish with `android_browser_automate(action="close")` so the offscreen WebView does not linger in RAM.
