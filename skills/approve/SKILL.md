---
name: approve
description: Records the user's approval of a hard gate — `/sf:approve product | stack | deploy` — when no hook saw the answer to the gate question. Typed by the user only; the hook writes the approval, the agent never does. Use only when the user types /sf:approve.
disable-model-invocation: true
---

# approve

`factory` not on PATH → `node "${CLAUDE_PLUGIN_ROOT}/runtime/factory.mjs"` in its place.

`/sf:approve <product | stack | deploy>` — the fallback for a hard gate (`blueprint.json`: gates with
`hard: true`) whose answer no hook observed. Writes nothing itself.

| Gate | Asked by | Approval bound to |
|---|---|---|
| `product` | `brief` → Gate (PRODUCT confirmed) | content of `specs/PRODUCT.md` |
| `stack` | `tech-plan` → Gate (stack & architecture) | the gated sections of `specs/tech-overview.md` |
| `deploy` | `deploy` → Deploy gate | the git commit |

## Rules

- Typed by the user only. The plugin hook (`hooks/factory.sh` → `runtime/factory.mjs`) records gate, UTC time and bound
  state in `specs/journal.jsonl` when the command is typed. An agent-invoked `approve` is denied.
- Never invoke this skill yourself, never write, edit or imitate an approval or a journal line,
  never answer a gate question for the user — a missing approval is shown to the user, who decides.
- The bound content or commit changes after the approval → the approval is void; the gate is
  asked again.

## Steps

1. Relay the hook's message for this command, changing no file: recorded, or refused (unknown or
   not-open gate → nothing recorded; show the open gates it lists).
2. No hook message (hooks not installed, no Node.js) → say that nothing was recorded; the gate
   question of the skill in the table is then the approval.
3. What follows the gate: `factory next <the gate's stage>` — never start it yourself.
