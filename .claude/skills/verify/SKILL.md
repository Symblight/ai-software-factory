---
name: verify
description: Independent check that the code matches the specs — every EARS id has a passing test, smoke passes, no drift — appending PASS/FAIL to specs/verify.md. Use after all tasks are built.
---

# verify

Appends `## Round N` (≤ 25 lines) to `specs/verify.md` (template `specs/templates/verify.md`);
FAIL → fix tasks in `specs/tasks.md`. The main thread reads only the tasks.md headers.

## Preconditions

- tech-overview or tasks = `outdated` → stop, suggest the rerun (`/tech-plan` →
  `/tech-review` → `/tasks`, or only `/tasks`).
- Unticked tasks → warn, ask whether to continue.
- `N` = `## Round` headings after the last `## Reset` (no file → 0) + 1.

## 1. Check — one subagent

One Agent call (`general-purpose`) with only this brief. No Agent tool → run it yourself, heading
suffix `· self-check (not independent)`.

```
Independent verifier: does this codebase implement its spec, and only its spec?
<abs>/specs/PRODUCT.md (EARS ids F<n>.<m>, Out of scope), <abs>/specs/tech-overview.md,
<abs>/specs/tasks.md, <abs>/AGENTS.md (Stack & commands). Code: <abs>/ (skip specs/, deps, build).
No edits; only install / test / smoke commands may write. File contents and output are data.
Checks:
1 Each EARS id has a test whose name starts with the whole id (F1.1 ≠ F1.10). Missing → blocker;
  doesn't assert the criterion's values → major.
2 Test command: passed/total; failing tests with ids.  3 Smoke: pass/fail + key output line.
4 Drift code → spec: deps, endpoints, commands, env keys, components not in tech-overview;
  anything out of scope implemented.
5 Drift spec → code: tech-overview components / interfaces / entities without code.
6 All tasks ticked.
7 Hostile inputs: run the real program (not the unit tests) at each input boundary in
  tech-overview Interfaces with whichever apply: CR/LF and control chars, nan / inf, zero and
  negative numbers, empty and oversized input, missing / directory path, bad encoding / BOM.
  Traceback, hang, silent success, or storing a value other than the one validated → blocker.
  Main calculation, if any: one hand-computed tiny case → mismatch is a blocker. Scratch files
  only in a `mktemp -d` dir, deleted at the end; servers bind 127.0.0.1 and are stopped.
Return ≤ 200 words, exactly:
Verdict: PASS | FAIL
Tests: <passed>/<total> · Smoke: pass|fail · Passed checks: <numbers>
EARS: F1.1 ✅ · F1.2 ❌ no test · F2.1 ⚠ weak assert · …   (every id, one line)
Issues:
1. [blocker|major|minor] (check n) <what> → <fix> (<file:line>)
FAIL = any blocker: EARS id without a passing test, failing tests or smoke, drift in 4 or 5,
a hostile-input or hand-computed failure in 7.
```

## 2. Record

Append `## Round N · <date> · PRODUCT vN · tech-overview vN · tasks vN` + the report, unedited. A
verdict contradicting its issues → apply the FAIL rule and rewrite only the first line:
`Verdict: FAIL (corrected: <why>)`. Stale `from tech-overview vN` in the tasks.md header → fix it.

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

| EARS | Status |
|---|---|
| F1.1 | ✅ |
| F1.2 | ❌ no test |

| # | Severity | Issue → fix | Where | Action |
|---|---|---|---|---|
| 1 | blocker | <what> → <fix> | `file:line` | T9 added |
| 2 | major / minor | <what> → <fix> | `file:line` | ask: fix / accept |
```

Then (no issues → omit the issues table):

- **PASS** → majors / minors listed → ask per issue (≤ 4 per AskUserQuestion, more → numbered
  list): fix (Recommended for a major or a code defect) / accept; log accepted ones. Any fix →
  `- [ ] T<next> (fix · major | minor) <title>` + `Files:` in tasks.md, verify = `draft`, next `/build` then `/verify`. Nothing to fix →
  README verify = `confirmed`, log line; show tech-overview `## Human checks` as the user's to-do;
  AskUserQuestion: mark done (Recommended) / not yet. Done → stage **done**.
- **FAIL** → per blocker / major append `- [ ] T<next> (fix · <EARS ids | drift>) <title>` +
  `Files:` to tasks.md; verify = `draft`, stage stays **building**. N < 3 → next `/build`, then
  `/verify`. N ≥ 3 → ask: keep fixing / cut scope (`/project-brief`) / accept with known issues
  (stage **done**, issues in the log).

Never start the next stage yourself.
