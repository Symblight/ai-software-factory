---
name: repo
description: Opens the project's git repository (the `origin` remote) in the browser. Not a stage. Use when the user types /repo or asks to open the repo in the browser.
disable-model-invocation: true
---

# repo

Not a stage: changes nothing, writes no artifact (F4.11).

```bash
node .claude/hooks/factory.mjs repo open
```

- Exit 0 → one line: `Opened <the URL it printed>`.
- Exit 1 → show its error line as is and stop (no `origin` remote, or no browser: the URL is printed to open by hand).
