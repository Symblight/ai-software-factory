---
name: tasks
description: Splits the approved tech-overview Build order into specs/tasks.md — ≤ 15 ordered tasks traced to PRODUCT.md EARS ids (and eval ids E<n> for an AI agent). Use after tech-review PASS, or when tasks.md is outdated.
---

# tasks

Reads ids from `specs/PRODUCT.md` (`grep -oE '^- (F[0-9]+\.[0-9]+|E[0-9]+)' specs/PRODUCT.md`,
`head -3` for `type: app | agent` — ids only, not the full file), `specs/tech-overview.md → ## Components, ## Build order`, `specs/BUSINESS.md →
## Assumptions` (the `Riskiest:` line). Writes `specs/tasks.md` (template `specs/templates/tasks.md`).

## Preconditions

- tech-overview not `confirmed` → stop, suggest `/tech-plan` / `/tech-review`.
- Mode — first match wins:
  1. tasks.md = `outdated` → **update**: change only tasks hit by README decision-log entries since
     its version; removed → `~~T5 …~~ removed: <reason>`; a ticked task whose criteria changed → unticked, say so.
     Bump the version.
  2. tasks.md exists → ask: revise tasks (Recommended) / regenerate (only if nothing is ticked).
  3. Otherwise → **create**.

## Rules

1. Header: `- [ ] T<n> (step <k> · <EARS ids>) <title>`. No ids only for setup, T1 (riskiest
   assumption; no such task if it is `none` or in `## Human checks`), the last task (smoke) and
   ops-only tasks (components serving `ops` / `deploy`): `(step <k> · ops)`.
2. Every EARS id appears in ≥ 1 header. Missing → stop and report.
   Agent: every `E<n>` too. Eval tasks: `(step <k> · E1, E2) Eval dataset + scorer`, `Files:
   evals/E<n>.jsonl`, …, `Done when: Evals command runs → baseline per id recorded` (below threshold
   is fine). Tasks that build the behaviour list the `E<n>` they move. The last task: smoke +
   `Evals` at threshold.
3. Nothing outside PRODUCT / tech-overview, nothing out of scope; `## Human checks` never become
   tasks. Gap → `NEEDS CLARIFICATION` at
   the gate.
4. ≤ 15 tasks, ≤ 3 per Build order step, in order; one task = one reviewable diff.
5. ≤ 3 lines per task: only `Files:`, plus `Done when:` if not "test command green". Never copy
   criteria text.

## Finish

1. README: tasks = `draft`; stage **tasked** (create, or update with nothing ticked); update with any
   task ticked → **building**. Log: `<date> | tasks vN: <N tasks / what changed> | tasks.md`.
2. Gate: output exactly this (no narration, no raw tasks.md; titles ≤ 60 chars; app → no evals
   count, no `E` rows), then
   AskUserQuestion: Confirm (Recommended) / Edit. Confirm → `confirmed`.
   ```
   ## Tasks · vN · <N> tasks · EARS coverage <covered>/<total> · evals <covered>/<total>

   | # | Step | Task | EARS | Files | Status |
   |---|---|---|---|---|---|
   | T1 | 1 | <title> | riskiest assumption | `path`, … | ⬜ todo |
   | T2 | 2 | <title> | F1.1, F1.2 | `path` | ✅ done |
   | T5 | 3 | ~~<title>~~ | F2.1 | — | 🗑 removed: <reason> |

   | EARS | Tasks |
   |---|---|
   | F1.1 | T2 |
   | F1.2 | T2, T3 |
   | E1 | T4, T6 |

   Changed (update mode only): <+ added, ~ changed, − removed, ↺ unticked> · or omit
   Needs clarification: <items> · or omit
   ```
3. Next: `/build`. Never start it yourself.
