---
name: build
description: Implements the next task in specs/tasks.md (or /build T<n>) test-first (AI agent: plus eval datasets and runs), ticks it and stops for review; never codes what the specs don't cover. Use to build the project after tasks.md is confirmed.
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
5. Agent task with `E<n>` ids → **Evals** below, then tick. Otherwise tick the task.

## Evals (agent only)

- Read each id: `grep -nF -- '- E1 '` in PRODUCT.md, plus `tech-overview.md → ## LLM`.
- **Dataset task** → `evals/E<n>.jsonl`, ≥ M cases of the criterion's input class: `id`, `input`,
  `expected`; typical, edge and adversarial (prompt injection, out-of-scope) cases. Expected values
  come from the criterion and the user, never from the model's own outputs. Unknown expected value
  → ask. Scorer and judge as in `## LLM`. Done = `Evals` command runs; record the baseline.
- **Behaviour task** → deterministic parts and guardrails test-first with the LLM mocked (step 3);
  prompts only in `prompts/`. Then run `Evals` for the task's ids only (real calls cost money).
  Below threshold is fine before the last task; report it.
- Last task: every `E<n>` ≥ threshold, else Stop and ask.
- Never lower a threshold, drop or edit cases, or tune the prompt to specific case ids to pass —
  that changes the spec → `/project-brief`.

## Stop and ask — never work around

- T1 (riskiest assumption) fails → log line; suggest `/project-brief` (update scope).
- Last task: an `E<n>` stays below threshold → report scores; ask: iterate prompt / model within
  tech-overview (Recommended) / change model or design → `/tech-plan` / change the criterion →
  `/project-brief`.
- Tests won't go green, or an external blocker (API key, quota, access) → report, ask. Never weaken
  or skip a test. Missing `.env` keys → ask; never invent values.

## Drift guard — specs change before code

- Behaviour not in PRODUCT.md (a task tagged with its EARS ids, fix tasks included, or `ops` for a
  tech-overview ops component, is in spec; a fix task with neither is not),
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

| # | Task | Ids | Status |
|---|---|---|---|
| T1 | <title> | — | ✅ done |
| T<n> | <title> | F1.1, F1.2, E1 | ✅ done (now) |
| T<n+1> | <title> | F2.1 | ⏭ next |
| T<n+2> | <title> | F2.2 | ⬜ todo |

### T<n> result
| Item | Value |
|---|---|
| Tests | <passed>/<total> green · new: `F1.1 …`, `F1.2 …` |
| Evals | E1 72% / 90% (baseline) · E2 95% / 90% ✅ |
| Files | `path` (+a −d), … |
| Spec edits | none / `tech-overview vN → vN+1: <what>` |

Next: `/build` (T<n+1>) · or `/verify` when all are ticked · commit? (only if asked)
```

App or a task without `E` ids → omit the Evals row.
Blocked / stopped (Stop and ask, Drift guard) → same progress table, the task's status `⛔ blocked`,
then `### Blocker` with one line: what, why, and the choice asked.
