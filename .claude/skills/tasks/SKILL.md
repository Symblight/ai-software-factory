---
name: tasks
description: Splits the approved tech-overview Build order into specs/tasks.md — 5–15 ordered tasks, each traced to PRODUCT.md EARS ids. Use after tech-review PASS, or when tasks.md is outdated.
---

# tasks

Input: `specs/PRODUCT.md`, `specs/tech-overview.md` (`## Build order`, components), `specs/validation.md`
(Riskiest assumption). Output: `specs/tasks.md` (template `specs/templates/tasks.md`), `specs/README.md`.

Reply in the user's language (default: Russian), briefly.

## Preconditions

- `tech-overview.md` not `confirmed` in README → stop, suggest `/tech-plan` / `/tech-review`.
- Mode — first match wins:
  1. `tasks.md` = `outdated` → **update**: change only tasks affected by the decision-log entries
     since the tasks version; removed → `~~T5 …~~ removed: <reason>` (never deleted); untick a ticked
     task whose EARS criteria changed and say so. Bump the version.
  2. `tasks.md` exists → ask (AskUserQuestion): revise specific tasks (Recommended) / regenerate
     (only if nothing is ticked).
  3. Otherwise → **create**. Project already built partly under the old flow (Build order steps ticked
     `[x]` in tech-overview, code exists) → create their tasks ticked; `/verify` will check them.

## Rules

1. Each task header: `- [ ] T<n> (step <k> · <EARS ids>) <title>`. Tasks without ids only for setup,
   the riskiest-assumption test (T1) and the smoke test (last).
2. Every EARS id in PRODUCT.md appears in ≥ 1 task header. Missing id → stop and report; don't finish.
3. Nothing outside PRODUCT.md / tech-overview.md; nothing from Out of scope. A plan gap →
   `NEEDS CLARIFICATION` at the gate, not an invented task.
4. 5–15 tasks, 1–3 per Build order step, in step order; one task = one reviewable diff.
5. Per task only `Files:`; add `Done when:` only if it is not "AGENTS.md test command green".

## Finish

1. README: `tasks.md` = `draft`; stage **tasked** (create, or update with nothing ticked — else stage
   stays **building**). Decision log: `<date> | tasks vN: <N tasks / what changed> | tasks.md`.
2. Gate: show the task headers, coverage `N/N` EARS ids, any `NEEDS CLARIFICATION`.
   AskUserQuestion: Confirm (Recommended) / Edit. Confirm → `tasks.md` = `confirmed`.
3. Next: `/build`. Never start it on your own.
