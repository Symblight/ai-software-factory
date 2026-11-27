---
name: tech-plan
description: Produces specs/tech-overview.md — the minimal technical plan (stack, components, data model, external APIs, run/deploy, tests, ADRs) for a confirmed PRODUCT.md, using current documentation instead of memory, and fills Stack & commands in AGENTS.md. Use after project-brief, or to fix issues listed by tech-review (revision pass).
---

# tech-plan

Input: `specs/BUSINESS.md`, `specs/PRODUCT.md`, `specs/validation.md`; `specs/tech-review.md` if it exists.
Output: `specs/tech-overview.md` (template `specs/templates/tech-overview.md`), `## Stack & commands`
in `AGENTS.md`, updated `specs/README.md`.

Reply in the user's language (default: Russian), briefly.

## Preconditions

- No `specs/PRODUCT.md` → stop, suggest `/project-brief`.
- `PRODUCT.md` not `confirmed` in `specs/README.md` → warn and ask whether to continue.
- Pick the mode — first match wins:
  1. `tech-overview.md` = `outdated` in README (scope changed) → **scope update**: change only the
     sections affected by the PRODUCT/BUSINESS changes in the decision log, bump the version; if
     `specs/tasks.md` exists, set it `outdated` in README; **Finish**.
  2. Last `## Round` in `specs/tech-review.md` (after the last `## Reset`) is FAIL or PASS-with-fixes
     and has no `### Fixes applied` yet → **revision pass**.
  3. `specs/tech-overview.md` exists → ask (AskUserQuestion): revise specific parts (Recommended) /
     regenerate from scratch. Revise = targeted edit + version bump, then **Finish**. Either way, if
     `specs/tasks.md` exists, set it `outdated` in README.
  4. Otherwise → **create pass**.

## Rules

1. **Constraints first.** Fill `## Technical context` (budget, deadline, platform, data limits, scale,
   user's known stack) from BUSINESS/validation **before** choosing any tool.
2. **Default stack**: TypeScript/Node or Python (Python for AI / data work). Rust / Go only if the
   user explicitly asks for it.
3. **One innovation token**: at most one unfamiliar / novel technology. Any other deviation from the
   defaults goes into `## Complexity tracking` with a justification.
4. **Boring MVP shape**: one service, SQLite or files, one deploy target, local run with **one command**.
5. **Facts from docs, not memory**: package names, versions, API endpoints, rate limits and prices
   come from documentation — Context7 MCP if available, otherwise web search on official docs /
   npm / PyPI. Each external fact carries a URL. Unverified → `UNVERIFIED`.
6. **Traceability**: every component names the PRODUCT.md feature(s) it serves; no component without
   a requirement; nothing from Out of scope.
7. **ADRs only for real decisions** (2–4 max, e.g. data provider, runtime, storage, deploy target).
   Each ADR: Context, Drivers, Options, Decision, Consequences (+/−) and a decision matrix:
   2–3 options × (stack familiarity, time to MVP, cost, ecosystem, deploy simplicity), scored 1–5.
8. Missing info → `NEEDS CLARIFICATION: <what>` in `## Risks & open questions`; never guess.
9. Do not copy product requirements into tech-overview — reference them (`PRODUCT.md → F2`).

## Create pass

1. Read inputs; extract features (F1…Fn) and all EARS criteria.
2. Fill Technical context.
3. Ask the user (AskUserQuestion, ≤ 3 questions) only if a decision cannot be made from `specs/`
   (e.g. preferred language, deploy target, paid API budget).
4. Look up current docs for each dependency and external API.
5. Write `specs/tech-overview.md`, header `_v1 · <YYYY-MM-DD>_`: all template sections, a mermaid
   component/data-flow diagram, one-command run, unit tests + ≥ 1 smoke test, and `## Build order`
   (5–10 numbered milestones tagged F1…Fn, no checkboxes: riskiest-assumption test first, smoke test
   → `/verify` last; `/tasks` splits them into tasks later).
6. Fill `## Stack & commands` in `AGENTS.md` (language/runtime, install, run, test, smoke, deploy) —
   commands only, no rationale (that lives in tech-overview).

## Revision pass

1. Read the **last** `## Round N` in `specs/tech-review.md`.
2. Fix **only** the listed issues. Do not redesign unrelated parts.
3. Bump the header `_vN+1 · <date>_`.
4. Append under that round in `tech-review.md`:
   ```
   ### Fixes applied (tech-plan)
   - [blocker|major|minor] <issue> → <what changed, where in tech-overview.md>
   - <issue> → not fixed: <reason>   (only if the user agreed)
   ```
   An issue you cannot or should not fix → ask the user (AskUserQuestion) before recording it as not fixed.
5. Update `AGENTS.md` Stack & commands if commands changed.

## Finish

1. `specs/README.md`: stage **tech-planned**; `tech-overview.md` = `draft`; decision-log line per ADR
   (`<date> | <decision> | tech-overview.md → ADR-N`).
2. Gate: show the summary, the stack line, the ADR decisions and open questions. Ask the user to
   confirm or correct them.
3. Next: `/tech-review`. Never start it on your own.
