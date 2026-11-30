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

1. README stage → **building**.
2. **Read narrowly.** `grep -nF -- '- F1.1 '` (per EARS id) in PRODUCT.md and the related headings in
   tech-overview.md; Read only those lines plus the code the task touches.
3. **Test first.** One test per EARS id, named with the id, asserting the criterion's values. Run
   it; it fails for the right reason. Tests of a task without EARS ids (setup, T1, ops, smoke) are
   named `T<n> …` / `test_T<n>_…`; already green (smoke / setup) → say so in Tests, not a
   test-first failure.
4. **Implement** the minimum to pass, following tech-overview. Test command green; nothing else breaks.
5. Tick the task.

## Stop and ask — never work around

- T1 (riskiest assumption) fails → log line; suggest `/project-brief` (update scope).
- Tests won't go green, or an external blocker (API key, quota, access) → report, ask. Never weaken
  or skip a test. Missing `.env` keys → ask; never invent values.

## Drift guard — specs change before code

- Behaviour not in PRODUCT.md (a task tagged with its EARS ids, fix tasks included, or `ops` for a
  tech-overview ops component, is in spec),
  or a wrong / untestable criterion → don't code it; suggest `/project-brief` (update).
- Technical change vs tech-overview (library, component, endpoint, command, env key, data model) →
  AskUserQuestion: update tech-overview (Recommended) / adapt code to the plan. Update = targeted
  edit + version bump, `from tech-overview vN` in the tasks.md header, log line, AGENTS.md commands
  if changed. New service, storage or deploy
  target → stop; tech-overview `outdated`; suggest `/tech-plan`.
- Fix task `(fix · drift)` → AskUserQuestion: remove the code (Recommended) / record it in
  tech-overview (update path above) / new behaviour → `/project-brief`.

## Gate

Output exactly this, nothing else (no narration, no code dumps; titles from tasks.md, ≤ 60 chars):

```
## Build · T<n> done · <ticked>/<total> tasks

| # | Task | EARS | Status |
|---|---|---|---|
| T1 | <title> | — | ✅ done |
| T<n> | <title> | F1.1, F1.2 | ✅ done (now) |
| T<n+1> | <title> | F2.1 | ⏭ next |
| T<n+2> | <title> | F2.2 | ⬜ todo |

### T<n> result
| Item | Value |
|---|---|
| Tests | <passed>/<total> green · new: `F1.1 …`, `F1.2 …` |
| Files | `path` (+a −d), … |
| Spec edits | none / `tech-overview vN → vN+1: <what>` |

Next: `/build` (T<n+1>) · or `/verify` when all are ticked · commit? (only if asked)
```

Blocked / stopped (Stop and ask, Drift guard) → same progress table, the task's status `⛔ blocked`,
then `### Blocker` with one line: what, why, and the choice asked.
