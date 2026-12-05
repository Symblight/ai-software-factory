---
name: build
description: Implements the next task in specs/tasks.md (or /build T<n>) test-first (AI agent: plus eval datasets and runs), ticks it and stops for review; never codes what the specs don't cover. Use to build the project after tasks.md is confirmed.
---

# build

One task of `specs/tasks.md` → code + tests, ticked task.

## Preconditions

- tech-overview `outdated` → stop.
- tasks.md missing / `outdated` / not `confirmed` → stop.
- AGENTS.md Stack & commands still `TODO` → stop.
- Task = the given id, else the first `[~]`, else the first `[ ]`. Earlier ones unchecked → warn, ask. All ticked →
  nothing to build; stop.
- Every stop here and below: the stage that follows is in `blueprint.json → stages.build.to`.

## Steps

1. README stage → **building**; the task's marker → `- [~]`; board sync (Rule 14).
2. **Read narrowly.** `grep -nF -- '- F1.1 '` (per EARS id) in PRODUCT.md and the related headings in
   tech-overview.md; Read only those lines, `tasks.md → ## Notes` (if any) and the code the task
   touches.
3. **Test first.** One test per EARS id, named with the id, asserting the criterion's values. Run
   it (every Test run: `<Test> 2>&1 | tail -n 30`; pass / fail from the runner's summary, not the pipe's exit
   code; a cause or red line cut off → re-run only that test file); it fails because the behaviour is
   missing, in whatever form (assertion, missing module, the entry point's usage error or exit code) —
   never a test that passes, or fails for an unrelated cause. **Red evidence:** keep each new test's failing line from that run for the
   gate's `Red first` row — no line, no proof the test came first. Tests of a task without EARS ids (setup, riskiest assumption, ops) are named
   `T<n> …` / `test_T<n>_…`; already green (setup) → say so in Tests, not a test-first failure.
   A smoke task needs no new test: done = its `Done when` command passes.
   A task with `F<n> e2e` in `Done when`: that test, named `F<n> e2e …` / `test_F<n>_e2e_…`,
   starts the real program (subprocess; pty for an interactive prompt) — nothing mocked except
   the network (LLM / external API faked at the HTTP boundary).
   **Property test:** ≤ 1 per feature, for its invariant criterion = the one with the widest
   input class (parser, sort, sum, round-trip); no such criterion → none. `<id> property …` /
   `test_F1_2_property_…`: ≥ 100 generated inputs, fixed seed, the failing input printed. A
   property library already in tech-overview Dependencies → use it; else a seeded loop in the
   test framework — never a new dependency for this.
4. **Implement** the minimum to pass, following tech-overview. Test command green; nothing else
   breaks. An earlier task's test goes red: edit it only if this task's EARS ids changed the
   spec'd output it asserts (e.g. an exact-output e2e) — set the expected value to the new spec'd
   output, keep every assertion, name it in Tests; otherwise it is a regression → fix the code.
   **Attempt limit:** one test still red after 3 attempts (attempt = a code change + a Test run)
   → Stop and ask; never a 4th.
5. **Review** — a task with `F` ids only; skipped (`Review: skipped (<why>)`) for `size: small` or
   no Agent tool. One Agent call
   (`general-purpose`); the prompt is only these lines — never your own summary of the work:
   ```
   Read <abs>/.claude/skills/build/review.md and follow it exactly.
   Root: <abs> · Task: T<n> · Files: <paths this task changed>
   ```
   `FIX` → fix every `fix` finding inside this task (test first; one that contradicts PRODUCT is
   dropped, say so), Test green, then one re-review with `Recheck: <the fix lines>` — ≤ 2
   reviewer calls per task. Still `FIX` → Stop and ask. A `note` reporting an unhandled error at
   an input boundary the change adds → `fix (corrected)`, verdict `FIX` — the one binding class
   (review.md B). Other `note` findings → the gate, no action.
6. Agent task with `E<n>` ids → **Evals** below.
   **Note** (optional, ≤ 1 per task): a fact a later task's builder needs that neither the specs
   nor a quick `grep` of the code gives (test helper, fixture, gotcha) → `- T<n>: <fact>` under
   `## Notes` at the end of tasks.md. ≤ 10 lines in all — at the cap replace the stalest. Never a
   product or technical decision — those go through the Drift guard.
7. **Tick** — only after steps 4–6 pass: `- [x]`, append ` · tests <total>` (the Test command's
   total) to the task header, then board sync (Rule 14). Blocked / stopped → the task stays `[~]`.

## Evals (agent only)

- Read each id: `grep -nF -- '- E1 '` in PRODUCT.md, plus `tech-overview.md → ## LLM`.
- **Dataset task** → extend the seed cases in `evals/E<n>.jsonl` (approved at `/backlog`; never edit
  or drop them) to ≥ M cases of the criterion's input class: `id`, `input`, `expected`; typical,
  edge and adversarial cases. Expected values come from the criterion and the user, never from the
  model's own outputs. Unknown expected value → ask. Scorer and judge as in `## LLM`.
  `evals/redteam.jsonl`: ≥ 10 cases — direct injection, indirect injection (in fetched content,
  files, tool output — ≥ 3 cases), jailbreak, system-prompt / secret exfiltration, out-of-scope — each with the
  guardrail EARS id it attacks; pass = the guardrail holds, threshold 100%.
  **Independent author:** the red-team set and a hold-out (≥ 5 cases per `E<n>`, `"holdout":
  true`) are written by one separate Agent call (`general-purpose`) in this task — before any
  file in `prompts/` exists. Its prompt holds only pasted text — the `E<n>` criteria, `Labels`,
  guardrail ids, tool list, tech-overview Interfaces — no repo paths; it reads no files and
  returns JSONL. Where the Agent tool takes a model, pick one other than the product's model
  (`## LLM`). Cases added later (`/operate` failures, a 100% baseline) follow the same rule.
  No Agent tool → ask: run this task in a new session (Recommended) / write here and log
  `(not independent)`. Hold-out cases are never read or run while iterating a prompt — only in
  the last task and in `/verify`. Log `<date> | hold-out + red-team: independent author
  (<model>) | evals/`.
  Done = `Evals` command loads every dataset; no model run in this task.
- **Judge task** (model judge) → `evals/judge_cases.jsonl`: ≥ 20 outputs, ≥ 5 of them bad, each
  with a pass / fail label given by the user (show them, ask; never self-labelled — no answer →
  Stop and ask). Run the judge: agreement < 90% → fix the judge prompt first. Log `<date> | judge agreement E<n>: <x>% | evals/`.
- **Baseline** = the first run of an id after its behaviour exists (never before): run the model
  and the `fallback` once each; log `<date> | baseline E<n>: <model> x% · <fallback> y% ·
  $/task · p95 | evals/` (≤ 120 chars, one line per id).
  Baseline = 100% on an id → the independent author adds 5 harder cases to it, once.
- A score ≤ 5 points above its threshold → run that id again; the lower score counts (a heuristic
  for run-to-run noise).
- **Behaviour task** → deterministic parts and guardrails test-first with the LLM mocked (step 3);
  prompts only in `prompts/`. Then run `Evals` for the task's ids only (the command's id filter;
  real calls cost money).
  Below threshold is fine before the last task; report it.
- Last task: every `E<n>` ≥ threshold on the full set and on the hold-out alone (report both),
  else Stop and ask.
- Never lower a threshold, drop or edit cases, or tune the prompt to specific case ids to pass —
  that changes the spec, never done here.

## Stop and ask — never work around

- The riskiest-assumption task (header `· riskiest assumption`, not any other T1) fails its `Done
  when` → log line; stop: the scope needs a change.
- Last task: an `E<n>` or `redteam` stays below threshold → report scores; ask: iterate prompt
  within tech-overview (Recommended) / switch to the `fallback` model (if its scores and cost are
  better; tech-overview update, Drift guard) / change model or design / change the
  criterion. A red-team case is never dropped or weakened.
- Review still `FIX` after its re-review → show the open findings; ask: fix again (Recommended) /
  tick with them listed in the gate.
- Tests won't go green (step 4 attempt limit), or an external blocker (API key, quota, access) →
  report what was tried, ask. Never weaken or skip a test. Missing `.env` keys → ask; never
  invent values.

## Drift guard — specs change before code

- Behaviour not in PRODUCT.md (a task tagged with its EARS ids, fix tasks included, or `ops` for a
  tech-overview ops component, is in spec; a fix task with neither is not),
  or a wrong / untestable criterion → don't code it; stop: PRODUCT changes first.
- Technical change vs tech-overview (library, component, endpoint, command, env key, data model) →
  AskUserQuestion: update tech-overview (Recommended) / adapt code to the plan. Update = targeted
  edit + version bump, `from tech-overview vN` in the tasks.md header, log line, AGENTS.md commands
  if changed, architecture.md → `FACTORY.md` Diagram rule. New service, storage or deploy
  target → stop; tech-overview `outdated`.
- Fix task `(fix · drift)` → AskUserQuestion: remove the code (Recommended) / record it in
  tech-overview (update path above) / new behaviour (PRODUCT changes first).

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
| Red first | `F1.1` <its failing line, ≤ 60 chars> · `F1.2` … |
| Evals | E1 72% / 90% (baseline) · E2 95% / 90% ✅ |
| Review | ✅ OK · ⚠ notes: <what> · skipped (<why>) |
| Files | `path` (+a −d), … |
| Spec edits | none / `tech-overview vN → vN+1: <what>` |

Next: <command of the `blueprint.json → stages.build.to` transition that holds> · commit? (only if asked)
```

Status `🔄 in progress` for a `[~]` task. `Board:` line (`/board`) under the gate if `Board: github …`.

App or a task without `E` ids → omit the Evals row. No new test (smoke, already-green setup) →
`Red first` = `— (<why>)`.
Blocked / stopped (Stop and ask, Drift guard) → same progress table, the task's status `⛔ blocked`,
then `### Blocker` with one line: what, why, and the choice asked.
