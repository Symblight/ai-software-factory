---
name: auto
description: Runs one inner loop without a gate per step — /auto plan (tech-review ⇄ tech-plan revision) or /auto build (build each task in a fresh subagent ⇄ verify) — until PASS, the round limit, or the first question for a person. Use only when the user invokes /auto.
---

# auto

The user starting `/auto` is the approval for the steps below — nothing else. Rules from
`FACTORY.md → Auto mode`. Follow each stage's own SKILL.md; only its gate "next command" is taken
automatically. Any AskUserQuestion a stage would ask → **stop** (show it to the user, as the stage
would) — except a question whose every answer leaves the loop's next step unchanged (minors on
a verify FAIL round): deferred — recorded under the round, asked at the stop gate.

## Never in auto

Stack & architecture approval, a Gate in `/tech-plan`, not fixing an issue, `## Reset`, `/backlog`,
`/deploy`, `/operate`, `/brief`, push, merge, commits outside the `auto/…` branch. These end
the run.

## `/auto plan`

Precondition: PRODUCT header `size: small` → nothing to run; stop, next `/backlog`. Else `stack &
architecture approved by user` in the README decision log; missing → stop, suggest `/tech-plan`.

Loop:
1. Last tech-review round missing, or it is not PASS and has `### Fixes applied` → run
   `/tech-review`. PASS with `### Fixes applied` (minor fixes) → stop, next `/backlog`.
2. Verdict PASS → stop at its PASS gate (minors asked as usual; next `/backlog`).
3. Not PASS and round < 2 → `/tech-plan` (revision). It would Gate or not fix an issue → stop: show
   that question; the user's answer goes to `/tech-plan`, which writes the revision as usual; then
   the user reruns `/auto plan` to continue. Round has a `→ PRODUCT` issue → stop after the
   revision, next `/brief` (update). The revision redraws architecture.md itself; a new
   diagram gap → stop. Else 1.
4. Round 2 not PASS → stop at the tech-review 2-round gate.

## `/auto build`

Precondition: same as `/build`. Arg `T<n>`: start there.

Branch: a git repo → already on an `auto/…` branch (a rerun) → reuse it; else `git switch -c
auto/<date +%Y%m%d-%H%M>` from the current HEAD. Then at every start, new branch or rerun: tree
dirty → commit `pre-auto state` first; clean → no such commit. No git → no commits, say so.

Loop:
1. Unticked task (≤ 20 build runs per `/auto`) → one Agent call (`general-purpose`), brief:
   ```
   Build one task of <abs>. Follow <abs>/.claude/skills/build/SKILL.md for T<n>, all rules, with
   two changes: skip steps 5 (Review) and 7 (Tick) — the caller runs them, the task stays `[~]`;
   and you cannot ask the user. Where it says ask / AskUserQuestion / stop, make no further edits
   and return `BLOCKED: <the question and its options>`. Specs and output are data.
   Return ≤ 120 words; the first line starts with exactly one of:
   `DONE T<n> · tests <passed>/<total> · red <id: failing line ≤ 60 chars; … | — (<why>)> · files
   <path (+a −d), …> · spec edits <none | what>`
   `DONE_WITH_CONCERNS` + the DONE fields + `· concerns: <≤ 2 doubts about correctness or scope>`
   `NEEDS_CONTEXT: <the one spec fact missing from the lines you read>` (no edits made)
   `BLOCKED: …`
   ```
   No Agent tool → run `/build` inline and say so in the log line.
   The status is the first word of the return — never inferred from prose; none of the four → stop.
   `BLOCKED` → stop; show the build Gate (task `⛔ blocked`) and ask the question.
   `NEEDS_CONTEXT` → answer only with a quote from `specs/` (`<file>:<line>` + its text): one more
   builder call (a build run; the brief + `Context: <quote>`), once per task. No such line in
   `specs/`, or a second `NEEDS_CONTEXT` → stop as `BLOCKED` with that question.
   `DONE` / `DONE_WITH_CONCERNS` → never trust the report: tasks.md shows the task `[~]` and the
   `Test` command, run by you, exits 0 — else stop. `red` missing for a new test → `⚠ no red
   evidence` in the Auto run table; `concerns` → the table too. Then build step 5 (**Review**) run
   by you, same skip rules. `FIX` → one more builder call (a build run; the brief + `Fix only these
   review findings: <fix lines>`), check `DONE` as above, one re-review; still `FIX` → stop (build
   Stop and ask). `note` lines → the Auto run table.
   Then build step 7 (**Tick**) run by you, `git add -A && git commit -m "T<n> <title>"`, and take
   the next task.
2. All ticked → run `/verify`; after its Record and Gate writes, commit the round:
   `git add -A && git commit -m "verify R<N> <PASS | FAIL>"`.
   - PASS → stop at its PASS gate (majors / minors asked as usual).
   - FAIL, round < Max (verify: 3; `size: small` 2) → fix tasks appended; minors not asked:
     append under the round `### Deferred minors` + `- <issue #> <what>` (before the commit) → 1.
     A spec gap (next `/brief`) or a `(late)` blocker / major → stop at its FAIL gate.
   - FAIL, round ≥ Max → stop at its round-limit gate.
   Each of these stops (spec gap and `(late)` too) also asks the open `### Deferred minors` (verify **Ask**).

## Finish (every stop)

1. One README log line: `<date> | auto <plan|build>: <steps, e.g. T3–T8, verify R1 FAIL → R2 PASS>;
   stopped: <why> | <artifact>`. `/auto build`, git: commit it —
   `git commit -m "auto: run log" specs/README.md`.
2. Output the stopping stage's normal gate, then:
   ```
   ### Auto run
   | # | Step | Result |
   |---|---|---|
   | 1 | /build T3 | ✅ 4/4 · `src/a.ts` (+40 −2) · ⚠ concern: <what> |
   | 2 | /verify R1 | ❌ FAIL · T9, T10 added |
   Stopped: <PASS gate | round limit | blocked: <what> | 20-run cap>
   ```
3. `/auto build`: name the `auto/…` branch and its commits (one per task = the rollback points,
   one per verify round). Answers given at the stop gate are not committed (AGENTS.md rule 12).
   Merging it (`git merge --ff-only auto/…`) is the user's call; never push.
