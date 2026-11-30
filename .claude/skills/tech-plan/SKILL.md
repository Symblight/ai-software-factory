---
name: tech-plan
description: Writes specs/tech-overview.md — the minimal tech plan (stack, components, APIs, data model, build order, key decisions) for a confirmed PRODUCT.md, from current docs — and fills Stack & commands in AGENTS.md. Use after project-brief, or to fix tech-review issues.
---

# tech-plan

Reads `specs/PRODUCT.md` in full; from `specs/BUSINESS.md` only `## MVP success metrics`, `## Goal / monetization`,
`## Constraints`, `## Assumptions`; from `specs/tech-review.md` only the last `## Round`; the README
decision log in modes 1 and 3. Writes `specs/tech-overview.md` (template `specs/templates/tech-overview.md`,
≤ 110 lines; agent ≤ 130) and `AGENTS.md → ## Stack & commands`.

## Preconditions

- No PRODUCT.md → stop, suggest `/project-brief`. Not `confirmed` → warn, ask whether to continue.
- Mode — first match wins:
  1. tech-overview = `outdated` → **scope update**: change only sections hit by the decision-log
     entries since its version; bump version; **Finish**.
  2. Last `## Round` in tech-review.md (after the last `scope change` `## Reset`; a `new cycle`
     `## Reset` hides nothing) has no `### Fixes applied` and
     either a verdict other than exactly `Verdict: PASS`, or `→ fix` lines under `### Minor decisions`
     → **revision**.
  3. tech-overview exists → ask: revise parts (Recommended) / regenerate; plus "approve as is" when
     the README log has no `stack & architecture approved` line for its version (→ **Gate**, log,
     next `/architecture`). Revise = targeted edit + version bump → **Finish**.
  4. Otherwise → **create**.
  Modes 1 and 3: if tasks.md exists → `outdated` in README. Any version bump: if architecture.md
  exists → `outdated` in README.
  Modes 1–3: a change to stack, components, storage, deploy or an external API → **Gate** on the
  changed parts before writing (new runtime, package, storage, target or service → Gate; same
  runtime with a new version floor, or a test / smoke command edit → no Gate).

## Type

From the PRODUCT.md header `type: app | agent` (missing → `app`).
- **app** → delete `## LLM` from tech-overview; `Evals: none` in AGENTS.md.
- **agent** → fill `## LLM` and follow rules 8–11; `Evals:` = one command that runs every
  `E<n>` dataset and prints per-id pass rate vs. threshold, exit ≠ 0 below any threshold.

## Rules

1. Constraints first: fill `## Context` before choosing tools.
2. Default stack: TypeScript/Node or Python (Python for AI / data). Rust / Go only if asked.
3. Boring MVP: one service, SQLite or files, one deploy target, one-command local run. At most one
   novel technology; every deviation → `## Deviations` with a reason.
   Containers: one Dockerfile only if the deploy target needs an image or (agent) a tool runs
   untrusted code / shell and needs a sandbox — reason in `## Deviations`. Never Compose for prod,
   Kubernetes or Helm. Local run stays one command without Docker when possible.
4. Versions, endpoints, limits, prices from docs (Context7 MCP, else official docs / npm / PyPI),
   each with a URL; unverified → `UNVERIFIED`.
5. Every component names the feature ids it serves (ops components — deploy wrapper, logging — may
   serve `deploy` / `ops`); no component without one; nothing out of scope.
6. `## Decisions`: 2–4 real choices (provider, runtime, storage, deploy), one line each:
   `ADR-n <title>: chose X over Y — <why>`.
7. Missing info → `NEEDS CLARIFICATION: <what>` in `## Open questions`. Reference requirements by id,
   never copy them. Commands live only in AGENTS.md.

Agent only:

8. Official provider SDK, one model; no agent framework (LangChain, CrewAI …) and no vector DB
   unless a feature needs it — reason in `## Deviations`. Model id, prices, limits from the
   provider's docs with a URL; model choice is an ADR.
9. Prompts are files in `prompts/`, never inline strings; every call logs prompt version + model.
10. Guardrail EARS ids are enforced in code (tool allowlist, approval step, input / output checks)
    and tested as unit tests with the LLM mocked. Only `E<n>` go to evals.
11. Every `E<n>` maps to a component (`Serves`) and a dataset in `## LLM → Evals`. Cost per task
    within the BUSINESS spend limit, else `NEEDS CLARIFICATION`.

## Create

1. Ask (AskUserQuestion, ≤ 3) only what `specs/` can't decide (language, deploy target, paid API budget;
   agent: model provider, LLM spend limit if BUSINESS lacks it).
2. Look up current docs for each dependency and external API (agent: the model and eval runner too).
3. **Gate** — the user approves stack and architecture before any file is written.
4. Write tech-overview.md `_v1 · <date>_`. `## Build order`: ≤ 10 milestones tagged with feature ids,
   no checkboxes — riskiest-assumption test first (BUSINESS.md Riskiest is `none` → no such step), smoke test → `/verify` last. Checks only a person
   can do (playtest, real-user feedback, a riskiest assumption that code can't test) →
   `## Human checks`, never Build order. Agent: an early milestone builds the eval runner and
   datasets and records a baseline; the last milestone is smoke + evals at threshold → `/verify`.
5. Fill AGENTS.md `## Stack & commands`: runtime, install, run, test, evals, smoke, deploy, prod smoke,
   rollback, logs — commands only. No deploy target → `Deploy: none`; Prod smoke / Rollback
   `—`; Logs = the local log command if the plan has one, else `—`; the same in tech-overview
   `## Run & deploy`.
   → **Finish**.

## Gate (stack & architecture)

One AskUserQuestion, 2 questions, before writing (never skip, never approve for the user):
1. **Stack** — 2–3 options (runtime + key packages + storage + deploy; agent: + model + eval
   runner), Recommended first, each with a one-line why and cost (agent: est. LLM cost per task); `preview` = the stack line + ADR lines.
2. **Architecture** — approve / change; `preview` = components → feature ids, data model, external
   APIs, data flow in ≤ 15 lines.
"Other" / change → apply, show the gate again. Approved → remember the choice for **Finish**.

## Revision

1. Fix only the issues in the last round (on a PASS round: only the minors marked `→ fix`); nothing
   else. Bump `_vN+1 · <date>_`.
2. Append under that round in tech-review.md, one line per issue:
   ```
   ### Fixes applied
   - <issue #> → <change, section>   |   <issue #> → not fixed: <reason (user agreed)>
   ```
   Issue tagged `→ PRODUCT` → `not fixed: PRODUCT (→ /project-brief)`, no OK needed. Not fixing any
   other issue needs the user's OK (AskUserQuestion).
3. Update AGENTS.md commands if they changed. Round verdict was PASS → keep stage **tech-approved**
   and statuses, log line, next `/tasks` (architecture.md exists → `/architecture` first); otherwise → **Finish**.

## Finish

1. README: stage **tech-planned**; tech-overview = `draft`; one summary log line
   (`<date> | tech-overview vN: <n> ADRs — <titles> | tech-overview.md`), plus
   `<date> | stack & architecture approved by user (vN) | tech-overview.md` after the **Gate**.
2. Show open questions; ask to confirm or correct.
3. Next: `/architecture` (diagrams), then `/tech-review`; a `not fixed: PRODUCT` line → `/project-brief` (update) first. Never start
   it yourself.
