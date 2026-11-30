---
name: project-brief
description: Writes specs/BUSINESS.md (why) and specs/PRODUCT.md (what — features with testable EARS criteria) from specs/IDEA.md, or makes targeted versioned edits when scope changes. Use after factory-start, or to change features, users, metrics or constraints.
---

# project-brief

Reads `specs/IDEA.md`. Writes `specs/BUSINESS.md` (≤ 40 lines) and
`specs/PRODUCT.md` (≤ 90 lines) from `specs/templates/`.

BUSINESS = why (problem, users, value, metrics, goal, constraints). PRODUCT = what (features,
criteria, scenario, scope). Tech choices stay in tech-overview — reference,
don't copy.

## Preconditions

- No IDEA.md, or its `## Problem` and `## Must-have` are both `TODO` → stop, ask for the idea.
- BUSINESS.md / PRODUCT.md exist → **update mode**, else **create mode**.

## Create mode

1. Ask ≤ 5 questions (AskUserQuestion, ≤ 4 per call), only what `specs/` doesn't answer and that
   changes the product: primary user + context; MVP success metric (number + timeframe); goal /
   monetization; hard constraints (budget, deadline, platform, data / ToS). Unanswered → `TODO:`.
2. **BUSINESS.md**, header `_v1 · <date>_`. Assumptions: `Riskiest:` = the assumption most
   likely to kill the MVP + a ≤ 1-day test with Pass / Kill, marked `(assumed)`; nothing risky → `none`.
3. **PRODUCT.md**, header `_v1 · <date>_`: one-liner; ≤ 5 features from IDEA must-haves,
   nothing else. Each: one story line + EARS criteria `F<n>.<m>`:
   `THE SYSTEM SHALL …` · `WHEN <trigger> THE SYSTEM SHALL …` · `WHILE <state> THE SYSTEM SHALL …` ·
   `IF <condition> THEN THE SYSTEM SHALL …`. Testable: concrete values, no "fast" / "etc.".
   Unknown threshold → `NEEDS CLARIFICATION: <what>`. Any value or convention you pick that IDEA and
   the answers don't state (threshold, format, length, formula, load model) → mark it `(assumed)`.
   Then main scenario, Out of scope (item — reason), After MVP.
4. README: one-liner; stage **briefed**; `IDEA.md` `confirmed`, both files `draft`; log lines for decisions from the answers.
5. **Gate:** show one-liner, feature names, Out of scope, every `TODO` / `NEEDS CLARIFICATION`.
   Each `(assumed)` → a numbered question, your value as Recommended (AskUserQuestion, ≤ 4 per call;
   more → numbered text list); answers replace the marker. Then AskUserQuestion: Confirm
   (Recommended) / Edit. Edit → apply, ask again. Confirm → both `confirmed`.
   Next: `/tech-plan`.

## Update mode

1. Edit only the affected sections; bump `_vN+1 · <date>_` in each changed file. Removed features →
   Out of scope with the reason, never silently deleted.
2. README log: `<date> | <what changed, why> | <file>`.
3. Downstream (only for files that exist):
   - tech-overview affected (features, data, constraints, APIs) → `tech-overview.md`, `tech-review.md`,
     `tasks.md` = `outdated`; append `## Reset · <date> · scope change: <what>` to tech-review.md;
     stage → **briefed**; next `/tech-plan` → `/tech-review` → `/tasks`.
   - Only EARS criteria changed → `tasks.md` = `outdated`; stage **verified** / **shipped** /
     **operating** → **tasked**, else unchanged; next `/tasks` (update). New ids → add them to
     tech-overview Components "Serves" (targeted edit, bump `_vN+1_`); a new component needed → the
     tech-overview-affected case instead.
   - Either case: `verify.md` = `outdated`, append the same `## Reset` line to it (a verify spec-gap
     fix → `## Reset · <date> · spec gap: <ids>`, keeps verify's round count); README ship /
     operate rows not `—` → `outdated` (a `skipped` ship stays `skipped`).
4. Gate: show the change summary, ask to confirm.

Never start `/tech-plan` yourself.
