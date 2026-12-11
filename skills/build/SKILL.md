---
name: build
description: Implements the next task in specs/tasks.md (or /sf:build T<n>) test-first (AI agent: plus eval datasets and runs), ticks it and stops for review; never codes what the specs don't cover. Use to build the project after tasks.md is confirmed.
---

# build

`factory` not on PATH → `node "${CLAUDE_PLUGIN_ROOT}/runtime/factory.mjs"` in its place.

One task of `specs/tasks.md` → code + tests, ticked task.

## Preconditions

- tech-overview `outdated` → stop.
- tasks.md missing / `outdated` / not `confirmed` → stop.
- AGENTS.md Stack & commands still `TODO` → stop.
- Task = the given id, else the first `[~]`, else the first `[ ]`. Earlier ones unchecked → warn, ask
  (`default_when` (`factory gates build`) holds → no question). All ticked → nothing to build; stop.
  Every stop here and below: the stage that follows → `factory next build`.

## Steps

1. `head -3 specs/PRODUCT.md` → type, size (a fresh session knows neither). README stage → **building**
   (`factory status tasks.md confirmed building`); the task's marker → `- [~]`; board sync (Rule 14).
2. **Read narrowly.** `grep -nF -- '- F1.1 '` (per EARS id) in PRODUCT.md plus its continuation lines (up to the next `- ` item),
   the related headings of tech-overview.md, `tasks.md → ## Notes` (if any) and the code the task touches — those lines only.
3. **Test first.** One test per EARS id, its name starting with the id (`F1.2 …` / `test_F1_2_…`), asserting the criterion's values. Run it
   (every Test run: `<Test> 2>&1 | tail -n 30`; pass / fail from the runner's summary, not the pipe's exit code; a cause or
   red line cut off → re-run only that test file); it fails because
   the behaviour is missing, in whatever form (assertion, missing module, the entry point's usage error or exit code) —
   never a test that passes, or fails for an unrelated cause. **Red evidence:** keep each new test's failing line from
   that run for the gate's `Red first` row — no line, no proof the test came first. Tests of a task without EARS ids
   (setup, riskiest assumption, ops) are named `T<n> …` / `test_T<n>_…`; already green (setup) → say so in Tests, not a
   test-first failure. A smoke task needs no new test: done = its `Done when` command passes.
   An `(existing)` id (brownfield `Map tests` task): green on the current code is expected — **Red evidence** = one run
   with the asserted value flipped (then restored), proving the test can fail; never a change to the existing code.
   A task with `F<n> e2e` in `Done when`: that test, named `F<n> e2e …` / `test_F<n>_e2e_…`, starts the real program
   (subprocess; pty for an interactive prompt) — nothing mocked except the network (LLM / external API faked at the HTTP boundary).
   **Property test:** ≤ 1 per feature, for its invariant criterion = the one with the widest input class (parser, sort,
   sum, round-trip); no such criterion → none. `<id> property …` / `test_F1_2_property_…`: ≥ 100 generated inputs, fixed
   seed, the failing input printed. A property library already in tech-overview Dependencies → use it; else a seeded loop
   in the test framework — never a new dependency for this.
4. **Implement** the minimum to pass, following tech-overview. Test command green; nothing else breaks. An earlier task's
   test goes red: edit it only if this task's EARS ids changed the spec'd output it asserts (e.g. an exact-output e2e) —
   set the expected value to the new spec'd output, keep every assertion, name it in Tests; otherwise it is a regression
   → fix the code. **Attempt limit:** one test still red after 3 attempts (attempt = a code change + a Test run) → Stop
   and ask; never a 4th.
   **Probes** — only on the last task of a feature (no later task carries its `F` ids — never earlier) that reads input: run each class of
   `${CLAUDE_PLUGIN_ROOT}/skills/verify/brief.md → ## Input classes` that applies, through the real entry point. A crash or an
   unclear error = its channel's `IF … THEN` criterion fails → fix here, test first; no criterion covers it → Drift guard.
5. **Review** — a task with `F` ids only; skipped (`Review: skipped (<why>)`) for `size: small` or
   no Agent tool. Fix tasks `(fix · …)` of one verify round → ONE review after the last of them (Task: their ids,
   Files: all their paths); the earlier ones `Review: batched with T<last>`. One Agent call (`subagent_type:
   sf:factory-task-reviewer`; missing → `general-purpose`). The prompt is these lines plus the packet — command output
   pasted verbatim, never your own summary of the work; a diff > 400 lines → no diff in the packet:
   ```
   Read ${CLAUDE_PLUGIN_ROOT}/skills/build/review.md and follow it exactly.
   Root: <abs> · Task: T<n> · Files: <paths this task changed>
   Packet: <the task's lines of tasks.md> · <grep of its F ids in PRODUCT.md> · <git diff HEAD -- Files; new files whole>
   ```
   `FIX` → fix every `fix` finding inside this task (test first; one that contradicts PRODUCT is
   dropped, say so), Test green, then one re-review with `Recheck: <the fix lines>` — ≤ 2
   reviewer calls per task. Still `FIX` → Stop and ask. A `note` reporting an unhandled error at
   an input boundary the change adds → `fix (corrected)`, verdict `FIX` — the one binding class
   (review.md B). Other `note` findings → the gate, no action.
6. Agent task with `E<n>` ids → `agent.md → ## Evals` (this folder).
   **Note** (optional, ≤ 1 per task): a fact a later task's builder needs that neither the specs nor a quick `grep` of
   the code gives (test helper, fixture, gotcha) → `- T<n>: <fact>` under `## Notes` at the end of tasks.md. ≤ 10 lines
   in all — at the cap replace the stalest. Never a product or technical decision — those go through the Drift guard.
7. **Tick** — only after steps 4–6 (probes included) pass: `- [x]`, append ` · tests <total>` (the Test command's
   total) to the task header, then board sync (Rule 14). Blocked / stopped → the task stays `[~]`.

## Stop and ask — never work around

- The riskiest-assumption task (header `· riskiest assumption`, not any other T1) fails its `Done
  when` → log line; stop: the scope needs a change.
- Last task: an `E<n>` or `redteam` below threshold or not run on a real model → `agent.md → ## Eval gate`.
- Review still `FIX` after its re-review → show the open findings; ask: fix again (Recommended) /
  tick with them listed in the gate.
- Tests won't go green (step 4 attempt limit), or an external blocker (API key, quota, access; agent evals →
  `agent.md`) → report what was tried, ask. Never weaken or skip a test. Missing `.env` keys → ask; never
  invent values.

## Drift guard — specs change before code

- Behaviour not in PRODUCT.md (a task tagged with its EARS ids, fix tasks included, or `ops` for a tech-overview ops
  component, is in spec; a fix task with neither is not), or a wrong / untestable criterion → don't code it; stop: PRODUCT changes first.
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
| Tests | <passed>/<total> green · new: `F1.1 …`, `F1.2 …` · probes: <n> classes clean / fixed: <what> |
| Red first | `F1.1` <its failing line, ≤ 60 chars> · `F1.2` … |
| Evals | E1 72% / 90% (baseline, model: <id>) · E2 95% / 90% ✅ · E3 pending: model access |
| Review | ✅ OK · ⚠ notes: <what> · skipped (<why>) |
| Files | `path` (+a −d), … |
| Spec edits | none / `tech-overview vN → vN+1: <what>` |

Next: [/clear, then ]<the command `factory next build` prints whose condition holds> · commit? (only if asked)
```

`/clear, then` only at a Rule 2 boundary (`size: standard`: every 3rd ticked task, or the last one before `/sf:verify`).

Status `🔄 in progress` for a `[~]` task. `Board:` line (`/sf:board`) under the gate if `Board: github …`.

App or a task without `E` ids → omit the Evals row. No new test (smoke, already-green setup) →
`Red first` = `— (<why>)`.
Blocked / stopped (Stop and ask, Drift guard) → same progress table, the task's status `⛔ blocked`,
then `### Blocker` with one line: what, why, and the choice asked.
