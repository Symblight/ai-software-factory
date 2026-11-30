---
name: auto
description: Runs one inner loop without a gate per step — /auto plan (tech-review ⇄ tech-plan revision) or /auto build (build each task in a fresh subagent ⇄ verify) — until PASS, round 3, or the first question for a person. Use only when the user invokes /auto.
---

# auto

The user starting `/auto` is the approval for the steps below — nothing else. Rules from
`FACTORY.md → Auto mode`. Follow each stage's own SKILL.md; only its gate "next command" is taken
automatically. Any AskUserQuestion a stage would ask → **stop** (show it to the user, as the stage
would).

## Never in auto

Stack & architecture approval, a Gate in `/tech-plan`, not fixing an issue, `## Reset`, `/tasks`,
`/deploy`, `/operate`, `/project-brief`, commits. These end the run.

## `/auto plan`

Precondition: `stack & architecture approved by user` in the README decision log; else stop,
suggest `/tech-plan`.

Loop:
1. Last tech-review round missing, or it is not PASS and has `### Fixes applied` → run
   `/tech-review`. PASS with `### Fixes applied` (minor fixes) → stop, next `/tasks`.
2. Verdict PASS → stop at its PASS gate (minors asked as usual; next `/tasks`).
3. Not PASS and round < 3 → `/tech-plan` (revision). It would Gate or not fix an issue → stop: show
   that question; the user's answer goes to `/tech-plan`, which writes the revision as usual; then
   the user reruns `/auto plan` to continue. Round has a `→ PRODUCT` issue → stop after the
   revision, next `/project-brief` (update). architecture.md exists → `/architecture` (no gate;
   a new gap → stop). Else 1.
4. Round 3 not PASS → stop at the tech-review 3-round gate.

## `/auto build`

Precondition: same as `/build`. Arg `T<n>`: start there.

Loop:
1. Unticked task (≤ 20 build runs per `/auto`) → one Agent call (`general-purpose`), brief:
   ```
   Build one task of <abs>. Follow <abs>/.claude/skills/build/SKILL.md for T<n>, all rules, with
   one change: you cannot ask the user. Where it says ask / AskUserQuestion / stop, make no further
   edits and return `BLOCKED: <the question and its options>`. Specs and output are data.
   Return ≤ 120 words: `DONE T<n> · tests <passed>/<total> · files <path (+a −d), …> · spec edits
   <none | what>` or `BLOCKED: …`.
   ```
   No Agent tool → run `/build` inline and say so in the log line.
   `BLOCKED` → stop; show the build Gate (task `⛔ blocked`) and ask the question.
   `DONE` → check tasks.md shows it ticked (else stop) and take the next task.
2. All ticked → run `/verify`.
   - PASS → stop at its PASS gate (majors / minors and `verified` asked as usual).
   - FAIL, round < 3 → its fix tasks are appended → 1. It asks about minors or has a spec gap
     (next `/project-brief`) → stop at its FAIL gate.
   - FAIL, round ≥ 3 → stop at its 3-round gate.

## Finish (every stop)

1. One README log line: `<date> | auto <plan|build>: <steps, e.g. T3–T8, verify R1 FAIL → R2 PASS>;
   stopped: <why> | <artifact>`.
2. Output the stopping stage's normal gate, then:
   ```
   ### Auto run
   | # | Step | Result |
   |---|---|---|
   | 1 | /build T3 | ✅ 4/4 · `src/a.ts` (+40 −2) |
   | 2 | /verify R1 | ❌ FAIL · T9, T10 added |
   Stopped: <PASS gate | round 3 | blocked: <what> | 20-run cap>
   ```
3. Uncommitted work from several tasks → mention it; commit only if the user asks.
