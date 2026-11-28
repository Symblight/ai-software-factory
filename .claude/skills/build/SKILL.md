---
name: build
description: Implements the next task in specs/tasks.md (or /build T<n>) test-first, ticks it and stops for review; never codes what the specs don't cover. Use to build the project after tasks.md is confirmed.
---

# build

One task of `specs/tasks.md` → code + tests, ticked task.

## Preconditions

- tech-overview `outdated` → stop, suggest `/tech-plan` → `/tech-review` → `/tasks`.
- tasks.md missing / `outdated` / not `confirmed` → stop, suggest `/tasks`.
- AGENTS.md Stack & commands still `TODO` → stop, suggest `/tech-plan`.
- Task = the given id, else the first unchecked. Earlier ones unchecked → warn, ask. All ticked →
  suggest `/verify`.

## Steps

1. README stage → **building**. Follow the `ub-mode` skill for steps 3–4 (AGENTS.md rule 12).
2. **Read narrowly.** `grep -nF -- '- F1.1 '` (per EARS id) in PRODUCT.md and the related headings in
   tech-overview.md; Read only those lines plus the code the task touches.
3. **Test first.** One test per EARS id, named with the id, asserting the criterion's values. Run
   it; it fails for the right reason.
4. **Implement** the minimum to pass, following tech-overview. Test command green; nothing else breaks.
5. Tick the task.

## Stop and ask — never work around

- T1 (riskiest assumption) fails → log line; suggest `/validate-idea` (PIVOT) or `/project-brief`.
- Tests won't go green, or an external blocker (API key, quota, access) → report, ask. Never weaken
  or skip a test. Missing `.env` keys → ask; never invent values.

## Drift guard — specs change before code

- Behaviour not in PRODUCT.md, or a wrong / untestable criterion → don't code it; suggest
  `/project-brief` (update).
- Technical change vs tech-overview (library, component, endpoint, command, env key, data model) →
  AskUserQuestion: update tech-overview (Recommended) / adapt code to the plan. Update = targeted
  edit + version bump, `from tech-overview vN` in the tasks.md header, log line, AGENTS.md commands
  if changed. New service, storage or deploy
  target → stop; tech-overview `outdated`; suggest `/tech-plan`.
- Fix task `(fix · drift)` → AskUserQuestion: remove the code (Recommended) / record it in
  tech-overview (update path above) / new behaviour → `/project-brief`.

## Gate

Show: task, files changed, tests passed/total, spec edits, short ub-mode log, next task. Suggest a
commit (commit only if asked). Next: `/build`, or `/verify` when all are ticked.
