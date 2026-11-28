---
name: tech-plan
description: Writes specs/tech-overview.md — the minimal tech plan (stack, components, APIs, data model, build order, key decisions) for a confirmed PRODUCT.md, from current docs — and fills Stack & commands in AGENTS.md. Use after project-brief, or to fix tech-review issues.
---

# tech-plan

Reads `specs/PRODUCT.md` in full; from `specs/BUSINESS.md` only `## MVP success metrics`, `## Goal`,
`## Constraints`; from `specs/validation.md` only `## Findings`, `## Riskiest assumption`,
`## MVP scope`, `## Decisions`; from `specs/tech-review.md` only the last `## Round`; the README
decision log in modes 1 and 3. Writes `specs/tech-overview.md` (template `specs/templates/tech-overview.md`,
≤ 110 lines) and `AGENTS.md → ## Stack & commands`.

## Preconditions

- No PRODUCT.md → stop, suggest `/project-brief`. Not `confirmed` → warn, ask whether to continue.
- Mode — first match wins:
  1. tech-overview = `outdated` → **scope update**: change only sections hit by the decision-log
     entries since its version; bump version; **Finish**.
  2. Last `## Round` in tech-review.md (after the last `## Reset`) has no `### Fixes applied` and
     either a verdict other than exactly `Verdict: PASS`, or `→ fix` lines under `### Minor decisions`
     → **revision**.
  3. tech-overview exists → ask: revise parts (Recommended) / regenerate. Revise = targeted edit +
     version bump → **Finish**.
  4. Otherwise → **create**.
  Modes 1 and 3: if tasks.md exists → `outdated` in README.

## Rules

1. Constraints first: fill `## Context` before choosing tools.
2. Default stack: TypeScript/Node or Python (Python for AI / data). Rust / Go only if asked.
3. Boring MVP: one service, SQLite or files, one deploy target, one-command local run. At most one
   novel technology; every deviation → `## Deviations` with a reason.
4. Versions, endpoints, limits, prices from docs (Context7 MCP, else official docs / npm / PyPI),
   each with a URL; unverified → `UNVERIFIED`.
5. Every component names the feature ids it serves; no component without one; nothing out of scope.
6. `## Decisions`: 2–4 real choices (provider, runtime, storage, deploy), one line each:
   `ADR-n <title>: chose X over Y — <why>`.
7. Missing info → `NEEDS CLARIFICATION: <what>` in `## Open questions`. Reference requirements by id,
   never copy them. Commands live only in AGENTS.md.

## Create

1. Ask (AskUserQuestion, ≤ 3) only what `specs/` can't decide (language, deploy target, paid API budget).
2. Look up current docs for each dependency and external API.
3. Write tech-overview.md `_v1 · <date>_`. `## Build order`: 5–10 milestones tagged with feature ids,
   no checkboxes — riskiest-assumption test first, smoke test → `/verify` last. Checks only a person
   can do (playtest, real-user feedback, a riskiest assumption that code can't test) →
   `## Human checks`, never Build order.
4. Fill AGENTS.md `## Stack & commands`: runtime, install, run, test, smoke, deploy — commands only.
   → **Finish**.

## Revision

1. Fix only the issues in the last round (on a PASS round: only the minors marked `→ fix`); nothing
   else. Bump `_vN+1 · <date>_`.
2. Append under that round in tech-review.md, one line per issue:
   ```
   ### Fixes applied
   - <issue #> → <change, section>   |   <issue #> → not fixed: <reason (user agreed)>
   ```
   Not fixing an issue needs the user's OK (AskUserQuestion).
3. Update AGENTS.md commands if they changed. Round verdict was PASS → keep stage **tech-approved**
   and statuses, log line, next `/tasks`; otherwise → **Finish**.

## Finish

1. README: stage **tech-planned**; tech-overview = `draft`; one log line per decision
   (`<date> | ADR-n <decision> | tech-overview.md`).
2. Gate: show the stack line, decisions, open questions; ask to confirm or correct.
3. Next: `/tech-review`. Never start it yourself.
