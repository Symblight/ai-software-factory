---
name: verify
description: Independent check that the code matches the specs — every EARS id has a passing test, smoke passes, no drift, dependency audit and access checks; for an AI agent also evals at threshold, a red-team set, cost and latency — appending PASS/FAIL to specs/verify.md. Use after all tasks are built.
---

# verify

`factory` not on PATH → `node "${CLAUDE_PLUGIN_ROOT}/runtime/factory.mjs"` in its place.

Appends `## Round N` (≤ 25 lines) to `specs/verify.md` (new file = `${CLAUDE_PLUGIN_ROOT}/templates/verify.md`, a title only; round format: **2. Record**);
FAIL → fix tasks in `specs/tasks.md`. The main thread reads only the tasks.md headers.

## Preconditions

- tech-overview or tasks = `outdated` → stop.
- Unticked tasks → warn, ask whether to continue.
- `N` = `## Round` headings after the last `scope change` `## Reset` (a `spec gap` Reset keeps N;
  no file → 0) + 1. `Max` = 3 rounds (PRODUCT header `size: small` → 2).

## 1. Check — one subagent

One Agent call (`subagent_type: sf:factory-verifier`; missing → `general-purpose`); the prompt is only these lines plus the
packet (command output pasted verbatim, never your own words) — never paste the brief:

```
Read ${CLAUDE_PLUGIN_ROOT}/skills/verify/brief.md and follow it exactly.
Root: <abs> · Round: <N> · Type: <app | agent> · Size: <small | standard>
Packet: <grep -nE '^- (F|E)[0-9]' specs/PRODUCT.md> · <git ls-files -co --exclude-standard -- . ':!specs' (uncommitted code too; no git → find, deps skipped)>
Probes: <the `Probes:` line of the sweep round — round 1 after the last `scope change` Reset>
Recheck: <every blocker / major line of the previous round, never its accepted minors | none>
Accepted: <every minor accepted in an earlier round (README log, `### Accepted by user`) | none>
```

`Probes:` / `Recheck:` / `Accepted:` only when N ≥ 2; type / size from `head -3 specs/PRODUCT.md`. No Agent tool →
follow the brief yourself, heading suffix `· self-check (not independent)`.

## 2. Record

Append `## Round N · <date> · PRODUCT vN · tech-overview vN · tasks vN` + the report as returned: never cut or
reword a finding; text after the issues list other than one `Verified:` line → dropped. A line > 160 chars → re-wrap it
at a space; still > 25 lines → keep it whole, heading suffix `· over budget`. A check-7 finding outside the brief's classes rated
above minor → `[minor] … (off-list) (corrected)`. A verdict contradicting its issues (FAIL = any
blocker not tagged `(late)`) → rewrite only the first line: `Verdict: FAIL (corrected: <why>)`.
Round ≥ 2: `(late)` issues never set the verdict — severity unchanged; `(late)` blockers / majors are copied under the
round as `### Late findings` (the user decides, **Gate**); a `(late)` minor is handled like any minor.
Stale `from tech-overview vN` in the tasks.md header → fix it.

## 3. Gate

Output exactly this first, from the recorded round (no narration, no raw report):

```
## Verify · Round N · PASS | FAIL

| # | Check | Result |
|---|---|---|
| 1 | EARS ids have tests | ✅ 9/9 · ❌ 7/9 (F1.2, F2.3) |
| 2 | Test command | ✅ 24/24 green |
| 3 | Smoke | ✅ <key output line> |
| 4 | Drift code → spec | ✅ none · ❌ <what> |
| 5 | Drift spec → code | ✅ none |
| 6 | All tasks ticked | ✅ 8/8 |
| 7 | Hostile inputs + hand-computed case | ✅ · ❌ <input → failure> |
| 8 | Evals + red team · cost · latency | ✅ 3/3 ≥ threshold, redteam 12/12 · ❌ E2 81%/90% · ❌ <injection → tool called> |
| 9 | Security: audit, secrets, access | ✅ · ❌ <CVE / secret / open endpoint> |

| EARS | Status |
|---|---|
| F1.1 | ✅ |
| F1.2 | ❌ no test |
| E1 | ✅ 92% / 90% |

| # | Severity | Issue → fix | Where | Action |
|---|---|---|---|---|
| 1 | blocker | <what> → <fix> | `file:line` | T9 added · spec gap |
| 2 | major / minor | <what> → <fix> | `file:line` | ask: fix / accept |
```

App → no row 8, no `E` rows. Agent → also `agent.md → ## Gate` (this folder). Then (no issues → omit the issues table):

- **Ask** → majors on PASS, minors on PASS and FAIL: fix (Recommended for a major, or a minor a
  user can hit with normal input) / accept (Recommended for every other minor) — ≤ 4 per
  AskUserQuestion, more → numbered list; minors may be one question "accept all <n>"; accepted
  ones → one README log line. Fix →
  `- [ ] T<next> (fix · major | minor · <EARS ids | E ids | ops | drift>) <title>` + `Files:` in tasks.md.
  An `(off-list)` minor: accept Recommended; fix with no criterion covering the input → a
  `### Spec gap` line (as FAIL below) — only on that answer, never by itself.
- **Late findings** → per `(late)` blocker / major: fix / accept — no Recommended option. Fix → a fix task as above
  (verify = `draft`); accept → a line under `### Accepted by user`.
- **PASS** → any fix → verify = `draft`. Nothing to fix → `factory status verify.md confirmed verified`, log `<date> | verified (round N) | verify.md` — no
  question; report `Try it: <Run locally command>` (AGENTS.md → Stack & commands) — a test is
  a claim until the user runs it. tech-overview `## Human checks` (not `none`) never block: show them as the user's
  to-do; README `- Human checks: open` under `## Stage`, unless `done <date>` (set when the user says so).
- **FAIL** → per blocker / major append `- [ ] T<next> (fix · <EARS ids | E ids | drift>) <title>` +
  `Files:` to tasks.md; verify = `draft`, stage stays **building**. One task per issue; issues
  with the same fix → one task. A check-7 issue: PRODUCT decides, never the verifier's `→ <fix>`
  — split its inputs. Inputs a criterion states the behaviour for (its values cover the
  failure) → one task with that id that fixes the class at the boundary (one top-level handler
  / one validator), a test per listed input — never one task per input. Inputs no criterion
  covers → no task and no invented error behaviour, spec gap: append under the round `### Spec gap` +
  `- <issue #> <what>` (`/sf:brief` reads this line: the missing `IF … THEN` error criterion).
  N ≥ Max → ask, no Recommended option: keep fixing / cut scope / (`size: small`) switch to standard — Next `/sf:brief`,
  brief → Size escalation / accept with
  known issues (this round's fix tasks → `~~T9 …~~ accepted`; append under the round
  `### Accepted by user` + one line per issue `- <issue #> (check n) <what>`; verify = `confirmed`,
  stage **verified**, the PASS log line + the issues). A committed secret or a
  successful injection (checks 8, 9) cannot be accepted.

## 4. Factory scores and feedback

Only when verify becomes `confirmed` (PASS with nothing to fix, or accepted with known issues). The main thread, not
the subagent — it saw the run. Append both blocks under the round (not in the round's 25 lines); show them after the gate.

Scores: each `${CLAUDE_PLUGIN_ROOT}/scorers/*/scorer.md` whose `stages` ran in this cycle, or with `scopeMode: task`.
Read its frontmatter and rubric; take the counts from `factory board`; pick one label by the rubric, never a value
between two labels. One row per scorer:

```
### Factory scores · self-graded
| Scorer | Label | Score | Pass | Evidence |
|---|---|---|---|---|
| <name> | <label value> | <its score> | yes / no (score ≥ passingScore) | <one fact of this run> |
```

Feedback, ≤ 5 lines; a score below its `passingScore` → at least one line for it:

```
### Factory feedback
- factory | project · <skill / rule / template / AGENTS.md line> · missing context | wrong assumption | stale rule
  · <what happened in this run> → <suggested change>
```

- Each line names a concrete event of this run (a guess, a question the specs should have answered, a step that
  misled, a rule that cost context and never mattered); no event → no line. Never `[blocker]` / `[major]` tags.
- `- None` is a valid and expected answer — never invent a suggestion to fill the block.
- `factory` = the plugin's skills, templates, blueprint; `project` = this project's AGENTS.md, specs conventions.
- Suggestions only: never edit a skill, AGENTS.md, `blueprint.json` or a template from here — the user decides.

README `Metrics:` line → set `verify rounds <n>` (all `## Round` headings in verify.md, Resets ignored — not N) and
`fix tasks <fix tasks> / <tasks>` (missing → add it under `## Stage`). tasks.md or verify status changed → board sync (Rule 14).

Next: [`/clear`, then ]the command `factory next verify` prints whose condition holds (`/clear` only at a
Rule 2 boundary: PASS, `size: standard`); never start it.
