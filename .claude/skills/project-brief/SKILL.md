---
name: project-brief
description: Turns a validated idea into specs/BUSINESS.md (why) and specs/PRODUCT.md (what — user stories with testable EARS criteria), or makes targeted versioned edits to them when scope changes. Use after validate-idea returns GO, or when the user wants to change features, users, metrics or constraints of the project.
---

# project-brief

Input: `specs/IDEA.md`, `specs/validation.md` (incl. `## Decisions`), `specs/sources/` if needed.
Output: `specs/BUSINESS.md`, `specs/PRODUCT.md`, updated `specs/README.md`.
Templates: `specs/templates/BUSINESS.md`, `specs/templates/PRODUCT.md`.

Reply in the user's language (default: Russian), briefly.

## Preconditions

- `specs/validation.md` missing → stop, suggest `/validate-idea`.
- Verdict **KILL** → stop, show the rationale.
- Verdict **PIVOT** without a pivot decision in `## Decisions` → stop, suggest `/validate-idea` to decide it.
- `BUSINESS.md` / `PRODUCT.md` already exist → **update mode**; otherwise **create mode**.

## Separation (no duplicated facts)

- `BUSINESS.md` = **why**: problem, users, value, success metrics, goal, constraints, risks.
- `PRODUCT.md` = **what**: features, acceptance criteria, scenario, scope.
- Evidence (APIs, limits, competitors) stays in `validation.md` — link to it, don't copy.
- No technology choices here: that is `tech-overview.md`.

## Create mode

1. **Read** IDEA.md and validation.md. List what is already known vs. missing.
2. **Ask ≤ 5 questions** (AskUserQuestion, up to 4 per call), only about things that change the product
   and are not already answered in `specs/`:
   - primary user and their context;
   - MVP success metric (measurable: number + timeframe);
   - project goal / monetization (pet project, portfolio, internal tool, paid…);
   - hard constraints: budget, deadline, platform, data/ToS limits.
   Unanswered → `TODO:`. Never fill gaps with plausible guesses.
3. **Write `specs/BUSINESS.md`** from the template, header `_v1 · <YYYY-MM-DD>_`.
   Risks & assumptions: reference `validation.md → Riskiest assumption` (don't copy it); add rows only
   for new assumptions.
4. **Write `specs/PRODUCT.md`** from the template, header `_v1 · <YYYY-MM-DD>_`:
   - one-liner;
   - 3–5 features taken from validation.md MVP scope + IDEA.md must-haves — nothing else;
   - each feature: user story (`As a <user>, I want <action>, so that <value>`) + EARS criteria:
     - `THE SYSTEM SHALL <response>` (always)
     - `WHEN <trigger> THE SYSTEM SHALL <response>`
     - `WHILE <state> THE SYSTEM SHALL <response>`
     - `IF <unwanted condition> THEN THE SYSTEM SHALL <response>`
     Every criterion must be testable: concrete values, no "fast", "user-friendly", "etc.".
     Unknown thresholds → `NEEDS CLARIFICATION: <what>`;
   - main scenario (numbered steps);
   - Out of scope — each item with a reason;
   - After MVP.
5. **AGENTS.md**: if it lacks the line pointing to `specs/README.md`, add it at the top.
6. **specs/README.md**: one-liner; stage **briefed**; `BUSINESS.md` = `draft`, `PRODUCT.md` = `draft`;
   decision-log lines for decisions taken from the answers.
7. **Gate**: show the one-liner, the features list, Out of scope and all `TODO` / `NEEDS CLARIFICATION`.
   AskUserQuestion: "Confirm PRODUCT.md?" — Confirm (Recommended) / Edit.
   - Edit → apply the edits, ask again.
   - Confirm → both files `confirmed` in README. Next: `/tech-plan`.

## Update mode

1. Make a **targeted edit** of only the affected sections; do not regenerate the files.
2. Bump the header: `_vN+1 · <YYYY-MM-DD>_` in each changed file.
3. Removed features move to **Out of scope** with the reason (never silently deleted).
4. `specs/README.md`: decision-log line `<date> | <what changed and why> | <file>`.
5. If `specs/tech-overview.md` exists and the change affects it (features, data, constraints, APIs):
   set `tech-overview.md` and `tech-review.md` = `outdated` in README; if `specs/tech-review.md`
   exists, append `## Reset · <date> · scope change: <what>` (starts a new review cycle).
   Also set `tasks.md` = `outdated` if it exists.
   Tell the user `/tech-plan`, `/tech-review`, then `/tasks` must be rerun. Stage goes back to **briefed**.
   EARS criteria changed but tech-overview unaffected (e.g. a threshold) → only `tasks.md` = `outdated`;
   next `/tasks` (update), stage stays as is.
   Either case, if `specs/verify.md` exists: `verify.md` = `outdated`, append
   `## Reset · <date> · scope change: <what>` to it.
6. Gate: show the diff summary, ask to confirm.

Never start `tech-plan` on your own.
