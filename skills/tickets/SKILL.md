---
name: tickets
description: Lists every ticket grouped by status (Todo, In progress, In review, Done) from specs/tickets.md or the GitHub Projects board set in AGENTS.md. Read-only, not a stage. Use when the user types /sf:tickets or asks to see all tickets.
disable-model-invocation: true
---

# tickets

`factory` not on PATH → `node "${CLAUDE_PLUGIN_ROOT}/runtime/factory.mjs"` in its place.

Not a stage: read-only, changes no status (F6.15). Source: AGENTS.md → Stack & commands → `Tickets:`.

`Tickets: local` →

```bash
factory ticket list
```

Show its output as is. Exit 1 → its error line (no `specs/tickets.md`: "no tickets yet").

`Tickets: github <owner> <number>` → `gh project item-list <number> --owner <owner> --format json --limit 300`
→ the same four groups by the item's `Status`, each item `#<number> <title>`; items with another status under
`Other`. `gh` missing or not logged in → one line: `Tickets: not readable — gh auth login`.

`Tickets:` missing or `TODO` → one line: "Ticket source not set — `factory-start` asks it".

End with one line: take one with `/sf:ticket <id>`.
