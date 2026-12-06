---
name: repo
description: Opens the project's git repository (the `origin` remote) in the browser. Not a stage. Use when the user types /sf:repo or asks to open the repo in the browser.
disable-model-invocation: true
---

# repo

`factory` not on PATH → `node "${CLAUDE_PLUGIN_ROOT}/runtime/factory.mjs"` in its place.

Not a stage: changes nothing, writes no artifact (F4.11).

```bash
factory repo open
```

- Exit 0 → one line: `Opened <the URL it printed>`.
- Exit 1 → show its error line as is and stop (no `origin` remote, or no browser: the URL is printed to open by hand).
