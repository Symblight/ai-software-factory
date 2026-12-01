---
name: verify
description: Independent check that the code matches the specs — every EARS id has a passing test, smoke passes, no drift, dependency audit and access checks; for an AI agent also evals at threshold, a red-team set, cost and latency — appending PASS/FAIL to specs/verify.md. Use after all tasks are built.
---

# verify

Appends `## Round N` (≤ 25 lines) to `specs/verify.md` (template `specs/templates/verify.md`);
FAIL → fix tasks in `specs/tasks.md`. The main thread reads only the tasks.md headers.

## Preconditions

- tech-overview or tasks = `outdated` → stop, suggest the rerun (`/tech-plan` →
  `/tech-review` → `/backlog`, or only `/backlog`).
- Unticked tasks → warn, ask whether to continue.
- `N` = `## Round` headings after the last `scope change` `## Reset` (a `spec gap` Reset keeps N;
  no file → 0) + 1. `Max` = 3 rounds (PRODUCT header `size: small` → 2).

## 1. Check — one subagent

One Agent call (`general-purpose`); the prompt is only these lines — never paste the brief:

```
Read <abs>/.claude/skills/verify/brief.md and follow it exactly.
Root: <abs> · Round: <N> · Type: <app | agent> · Size: <small | standard>
Probes: <the `Probes:` line of the sweep round — round 1 after the last `scope change` Reset>
Recheck: <every blocker / major line of the previous round, never its accepted minors | none>
```

`Probes:` / `Recheck:` only when N ≥ 2; type / size from `head -3 specs/PRODUCT.md`. No Agent
tool → follow the brief yourself, heading suffix `· self-check (not independent)`.

## 2. Record

Append `## Round N · <date> · PRODUCT vN · tech-overview vN · tasks vN` + the report as returned:
never cut or reword a finding. A line > 160 chars → re-wrap it at a space; still > 25 lines →
keep it whole, heading suffix `· over budget`. A check-7 finding outside the brief's classes rated
above minor → `[minor] … (off-list) (corrected)`. A verdict contradicting its issues (FAIL = any
blocker not tagged `(late)`) → rewrite only the first line: `Verdict: FAIL (corrected: <why>)`.
Round ≥ 2: `(late)` issues never set the verdict — severity unchanged; `(late)` blockers / majors
are copied under the round as `### Late findings` (the user decides, **Gate**); a `(late)` minor
is handled like any minor.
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
| 1 | blocker | <what> → <fix> | `file:line` | T9 added · spec gap → `/brief` |
| 2 | major / minor | <what> → <fix> | `file:line` | ask: fix / accept |
```

App → no row 8, no `E` rows. Then (no issues → omit the issues table):

- **Ask** → majors on PASS, minors on PASS and FAIL: fix (Recommended for a major, or a minor a
  user can hit with normal input) / accept (Recommended for every other minor) — ≤ 4 per
  AskUserQuestion, more → numbered list; minors may be one question "accept all <n>"; accepted
  ones → one README log line. Fix →
  `- [ ] T<next> (fix · major | minor · <EARS ids | E ids | ops | drift>) <title>` + `Files:` in tasks.md.
  An `(off-list)` minor: accept Recommended; fix with no criterion covering the input → a
  `### Spec gap` line (as FAIL below) — only on that answer, never by itself.
  Lines under `### Deferred minors` of earlier rounds (`/auto build`) without a `→` → asked here
  too; decided → append `→ fix T<n>` / `→ accept` to the line.
- **Late findings** → per `(late)` blocker / major: fix / accept — no Recommended option. Fix →
  a fix task as above (verify = `draft`, next `/build`, `/verify`); accept → a line under
  `### Accepted by user`.
- **PASS** → any fix → verify = `draft`, next `/build` then `/verify`. Nothing to fix → README
  verify = `confirmed`, stage **verified**, log `<date> | verified (round N) | verify.md`, next
  `/deploy` — no question. tech-overview `## Human checks` (not `none`) never block: show them as the user's
  to-do; README `- Human checks: open` under `## Stage`, unless `done <date>` (set when the user says so).
- **FAIL** → per blocker / major append `- [ ] T<next> (fix · <EARS ids | E ids | drift>) <title>` +
  `Files:` to tasks.md; verify = `draft`, stage stays **building**. One task per issue; issues
  with the same fix → one task. A check-7 issue: PRODUCT decides, never the verifier's `→ <fix>`
  — split its inputs. Inputs a criterion states the behaviour for (its values cover the
  failure) → one task with that id that fixes the class at the boundary (one top-level handler
  / one validator), a test per listed input — never one task per input. Inputs no criterion
  covers → no task and no invented error behaviour, spec gap: append under the round `### Spec gap` +
  `- <issue #> <what>` (`/brief` reads this line); next `/brief` (update: add an `IF … THEN`
  error criterion) → `/backlog` → `/build` → `/verify`. N < Max → next `/build` (or that path), then
  `/verify`. N ≥ Max → ask: keep fixing (Recommended) / cut scope (`/brief`) / accept with
  known issues (this round's fix tasks → `~~T9 …~~ accepted`; append under the round
  `### Accepted by user` + one line per issue `- <issue #> (check n) <what>`; verify = `confirmed`,
  stage **verified**, the PASS log line + the issues, next `/deploy`). A committed secret or a
  successful injection (checks 8, 9) cannot be accepted.

README `Metrics:` line → set `verify rounds <n>` (all `## Round` headings in verify.md, Resets ignored
— not N) and `fix tasks <fix tasks> / <tasks>` (line missing → add it under `## Stage`). After
tasks.md or the verify status changes → `/board` sync (`## Called from a stage`).

Never start the next stage yourself.
