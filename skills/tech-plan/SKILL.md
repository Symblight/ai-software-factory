---
name: tech-plan
description: Writes specs/tech-overview.md — the minimal tech plan (asks the stack choices — language, storage, data access, architecture, containers — into specs/stack.yml; stack, components, APIs, data model, security, build order, key decisions) for a confirmed PRODUCT.md, from current docs — draws it as Mermaid diagrams in specs/architecture.md and fills Stack & commands in AGENTS.md. Use after brief, or to fix tech-review issues.
---

# tech-plan

`factory` not on PATH → `node "${CLAUDE_PLUGIN_ROOT}/runtime/factory.mjs"` in its place.

Reads `specs/PRODUCT.md` in full; from `specs/BUSINESS.md` only `## MVP success metrics`, `## Goal / monetization`,
`## Constraints`, `## Assumptions`; from `specs/tech-review.md` only the last `## Round`; the README
decision log in modes 1 and 3; `specs/stack.yml` (**Stack interview**). Writes `specs/tech-overview.md`
(template `${CLAUDE_PLUGIN_ROOT}/templates/tech-overview.md`,
≤ 115 lines; agent ≤ 135), `specs/stack.yml`, `specs/architecture.md` (**Diagrams**) and `AGENTS.md → ## Stack & commands`.

## Preconditions

- No PRODUCT.md → stop. Not `confirmed` → warn, ask whether to continue.
- Mode — first match wins:
  1. tech-overview = `outdated` → **scope update**: change only sections hit by the decision-log
     entries since its version; bump version; **Finish**.
  2. Last `## Round` in tech-review.md (after the last `scope change` `## Reset`; a `new cycle`
     `## Reset` hides nothing) has no `### Fixes applied` and
     either a verdict other than exactly `Verdict: PASS`, or `→ fix` lines under `### Minor decisions`
     → **revision**.
  3. tech-overview exists → ask: revise parts (Recommended) / regenerate
     (`default_when` (`factory gates tech-plan`) holds → no question); plus "approve as is" when
     the README log has no approval line (**Finish**) for its version (→ **Gate**, log). Revise = targeted edit + version bump → **Finish**.
  4. Otherwise → **create**.
  Modes 1 and 3: if tasks.md exists → `outdated` in README. Any version bump → **Diagrams**.
  Data model changed and deploy.md has a DEPLOYED round → fill `## Data model → Migration`.
  Modes 1–3: **Gate** (after the write) on every stack / component change — a new or removed
  runtime, package, storage, deploy target, external service, component (agent: model). No Gate
  for anything else: a version floor,
  a component's responsibility / `Serves` ids / interface, Build order, commands, security or
  eval lines.

## Type

From the PRODUCT.md header `type: app | agent` (missing → `app`).
- **app** → delete `## LLM` from tech-overview; `Evals: none` in AGENTS.md.
- **agent** → also follow `agent.md` (this folder): `## LLM`, the `Evals` contract, rules 10–15
  (model access during build included), the agent Build order. An app never reads it.

## Size

From the PRODUCT.md header `size: small | standard` (missing → `standard`). **small** →
- tech-overview ≤ 60 lines, ≤ 2 ADRs, Build order ≤ 5 milestones. Sections kept: `## Context`
  (+ the Summary and Testing lines), `## Components`, `## Data model`, `## Interfaces`,
  `## Security`, `## Run & deploy` (Deploy target `none` → only Secrets, Deploy target, Logs),
  `## Build order`, `## Decisions`. Only if not empty / not `none`: `## Dependencies`,
  `## External APIs`, `## Human checks`, `## Deviations`, `## Open questions`. Dropped:
  `## Summary`, `## Testing`, `## LLM`. A reader that finds no section treats it as `none`.
- **Gate** previews the stack only; no **Diagrams** (architecture.md = `skipped`). A new external service or storage →
  stop before the gate, Next `/sf:brief` (brief → Size escalation).
- **Stack interview** asks only `language`, `storage` and `containers`; the other `TODO` keys = `auto`.
- **Finish** differs: tech-overview = `confirmed`, tech-review = `skipped`, stage
  **tech-approved**; summary line without the diagram counts; approval line `<date> | stack
  approved by user (vN) | tech-overview.md`; extra log line `<date> | size small: tech-review +
  diagrams skipped | tech-overview.md`.

## Rules

1. Constraints first: fill `## Context` before choosing tools.
2. The stack is the user's: `specs/stack.yml` decides (**Stack interview**). The Recommended
   option, and the value of an `auto` key, is the boring default: TypeScript/Node or Python (Python
   for AI / data), storage and layout per rule 3.
3. Boring MVP: one service, SQLite or files, one deploy target, one-command local run. At most one
   novel technology; every deviation → `## Deviations` with a reason; a value the user set in
   stack.yml → reason `user choice (stack.yml)`.
   Containers / process manager: stack.yml `containers` decides — only the files of the choice
   (**Stack interview** step 5). The deploy target needs an image, or (agent) a tool runs untrusted
   code / shell and needs a sandbox, and the choice has no Dockerfile → `NEEDS CLARIFICATION`
   (rule 7). Never a Helm chart, never Compose for prod. Local run stays one command.
4. Versions, endpoints, limits, prices from docs (Context7 MCP, else official docs / npm / PyPI),
   each with a URL; unverified → `UNVERIFIED`. Standard-library modules need no lookup. Runtime
   version floor = the oldest version the plan needs: set by a dependency → its docs URL; by the
   standard library only → name the feature, no URL (`≥ 3.11 — tomllib`), not `UNVERIFIED`.
5. Every component names the feature ids it serves (`F1`; EARS ids `F1.2` only when a feature is
   split across components) (ops components — deploy wrapper, logging — may serve `deploy` /
   `ops`); no component without one; nothing out of scope.
6. `## Decisions`: 2–4 real choices (provider, runtime, storage, deploy), one line each:
   `ADR-n <title>: chose X over Y — <why>`.
7. Missing info → `NEEDS CLARIFICATION: <what>` in `## Open questions`. Reference requirements by id,
   never copy them. Commands live only in AGENTS.md.
8. `## Security` (≤ 5 lines, both types): authn / authz per interface (`local only` if none),
   sensitive data (what, where, retention), ≤ 3 threats → mitigation in a named component. A
   mitigation that is new behaviour → `NEEDS CLARIFICATION` (a PRODUCT change), never invented.
   `Audit:` = the stack's dependency CVE scan (`npm audit --audit-level=high`, `pip-audit`); no
   third-party deps → `none`. Each external token: the minimum scope it needs. Third-party deps →
   a committed lockfile.
9. Persisted data → `## Data model → Migration`: how a schema change applies on deploy and reverts
   on rollback (`none` = no persisted data, or recreated from source). `Alert:` = one channel the
   deploy target already has (crash email, uptime ping), else `none` — no monitoring stack.

## Stack interview

`specs/stack.yml` = the user's stack choices; missing → copy `${CLAUDE_PLUGIN_ROOT}/templates/stack.yml`. Later
stages never read it — the plan in tech-overview is what holds.

1. Fill every `TODO` key the specs fix (IDEA `## Stack`, PRODUCT, BUSINESS `## Constraints`) —
   `interface` nearly always; except `containers`: always asked, never filled from the specs,
   never `auto`. Never change a value the user set.
2. Ask each key still `TODO`, in file order (AskUserQuestion, ≤ 4 questions per call, ≤ 4 options
   + Other): the options that fit the `interface` and the earlier answers, Recommended first
   (rules 2–3), a one-line trade-off each — e.g. CLI `language`: TypeScript / Python / Go / Rust,
   Other → JavaScript + JSDoc …. Skip a key an answer settles: `storage: none` → `data_access:
   none`; `interface: library` → `distribution: registry | none`.
   `containers` — mandatory, asked right after `architecture`, for every size (`size: small` too),
   never skipped, never `auto`: one question with exactly the options `none`, `docker`,
   `kubernetes`, `pm2` (Recommended: `none`); `pm2` offered only when the project's runtime is
   Node.js. A stack.yml `containers` value outside the four options (`auto`, an old or mistyped
   value) → ask again. A stack.yml `pm2` with a runtime that is not Node.js → ask again too.
3. Write the answers to stack.yml; unanswered → `auto` (`containers`: stays `TODO`). `auto` → the
   Recommended option (`configs`, `distribution`: `none`), named at the **Gate**.
4. Into the plan: `language` / `storage` → `## Context`; `data_access` → `## Dependencies` + an
   ADR; `architecture` → `## Context` Layout, and Components follow it (`layered`: interface →
   core → storage; `hexagonal`: core + ports + one adapter per external system; `single-module`:
   no layer split); `distribution` → `## Run & deploy`. `configs` / `containers` not `none` →
   `## Run & deploy → Scaffold` names each file, a `Scaffold` component serves `ops`, and it is
   Build order step 1 (after a riskiest-assumption step). Never CI workflows (AGENTS.md rule 1).
5. `containers` → `## Run & deploy → Scaffold`, the files of the choice and no other container or
   process-manager file:
   - `none` → no container file and no process-manager file.
   - `docker` → a Dockerfile and a `compose.yaml` for the local run.
   - `kubernetes` → a Dockerfile and plain manifests in `k8s/` (Deployment, Service; Ingress and a
     Secret stub when the product needs them), deployed with `kubectl apply` — never a Helm chart.
   - `pm2` → `ecosystem.config.cjs` and the `package.json` scripts `pm2:start`, `pm2:stop`,
     `pm2:restart`, `pm2:logs`; nothing installed.

Modes 1–3: a stack.yml key changed since the plan's version (the user edited it, or asks e.g.
for containers → set the key) → apply steps 3–5 for that key; **Gate**.

## Brownfield

Only when `grep -q '^- Mode: brownfield' specs/README.md`. The plan describes the code as it is, then what is added.
1. **Stack from the code** — before Stack interview step 2: fill every `TODO` key the repo fixes (manifest + lockfile
   → `language`; DB driver / ORM dependency → `storage`, `data_access`; folder layout → `architecture`; a Dockerfile,
   `compose.yaml`, `k8s/` or `ecosystem.config.cjs` → `containers` — the one case it is filled, not asked; none of them
   → asked as usual). Each filled key → `(from code: <file>)` at the **Gate**. A key the user set is never changed.
2. **Components** — the existing modules first, each with its real path and the ids it serves; a new one → `(new)`.
   Never plan a rewrite, a re-layering or a move of existing code — that is a scope change for `/sf:brief`.
3. **Build order** — Scaffold names only files that do not exist; first step (after a riskiest-assumption step):
   `Map tests` for the `(existing)` criteria; new features after it.
4. **AGENTS.md** `## Stack & commands` — the repo's own commands (package.json scripts, Makefile, README), never new ones.

## Create

1. **Stack interview** (brownfield: **Brownfield** first). Then ask (AskUserQuestion, ≤ 3) only what `specs/` still can't decide
   (deploy target, paid API budget; agent: model provider, LLM spend limit if BUSINESS lacks it).
2. Look up current docs for each dependency and external API (agent: the model and eval runner too).
3. Write tech-overview.md `_v1 · <date>_` (a draft until the **Gate**). `## Build order`: ≤ 10 milestones tagged with feature ids,
   no checkboxes — riskiest-assumption test first if code can test it (Riskiest `none`, or a test
   without code → no such step), smoke test → `/sf:verify` last. Checks only a person
   can do (playtest, real-user feedback, a riskiest assumption that code can't test) →
   `## Human checks`, never Build order. Agent: milestone order in `agent.md → ## Build order`.
4. Fill AGENTS.md `## Stack & commands`: runtime, install, run, test, evals, smoke, audit, deploy,
   prod smoke, rollback, logs — commands only. No deploy target → `Deploy: none`; Prod smoke / Rollback
   `—`; Logs = the local log command if the plan has one, else `—`; the same in tech-overview
   `## Run & deploy`, whose Logs line also names where each MVP success metric is read (a command,
   or `ask the user`).
5. **Diagrams**, then **Gate** — the user approves stack and architecture as written. → **Finish**.

## Gate (stack & architecture)

Before asking: `factory status tech-overview.md draft` (from `—` / `outdated`; Rule 8) — the hook
records the approval only for a `draft` / `confirmed` tech-overview.
Hard gate: asked on create and on every stack / component change (**Preconditions**) — never
skipped there, never approved for the user. Asked after tech-overview.md is written and the
diagrams are drawn: the hook binds the approval to the written sections.
One AskUserQuestion, one question, `header: gate:stack`; options in this order: Approve stack &
architecture / Change stack / Change architecture — no Recommended tag (a hard gate, AGENTS.md
rule 7 — intended), never invented alternatives. `preview`:
1. **Stack** — the one stack built from stack.yml (runtime + key packages + storage + data
   access + layout + deploy + configs / containers; agent: + model + eval runner) with a one-line
   why and cost (agent: est. LLM cost per task) + ADR lines. A key package with a real
   alternative (CLI parser, ORM, test runner) → name both in its ADR line.
2. **Architecture** — components → feature ids, data model, external APIs, data flow in ≤ 15 lines.
"Other" / change → edit the files (a stack change → stack.yml too), **Diagrams**, show the gate
again. Approved → the hook records the approval from the answer (no hook saw it → the user types
`/sf:approve stack`); remember the choice for **Finish**.

## Revision

1. Fix only the issues in the last round (on a PASS round: only the minors marked `→ fix`); nothing
   else. Bump `_vN+1 · <date>_`.
2. Append under that round in tech-review.md, one line per issue:
   ```
   ### Fixes applied
   - <issue #> → <change, section>   |   <issue #> → not fixed: <reason (user agreed)>
   ```
   Issue tagged `→ PRODUCT` → `not fixed: PRODUCT (→ /sf:brief)`, no OK needed; after that `/sf:brief`
   update, the plan only takes the new ids into `Serves` / `## Interfaces` (targeted edit, never a
   regenerate). Not fixing any other issue needs the user's OK (AskUserQuestion, no Recommended option).
3. A fix is a stack / component change (**Preconditions**) → **Gate** now, in this run (AskUserQuestion
   `gate:stack`), before the report; never end on a next command the stale approval blocks.
4. Update AGENTS.md commands if they changed. Round verdict was PASS → keep stage **tech-approved**
   and statuses (architecture.md with an open gap or `render UNVERIFIED` → `draft`), log
   `<date> | tech-overview vN: minor fixes <issue #s> | tech-overview.md`; otherwise → **Finish**.

## Diagrams

After every write of tech-overview.md (all modes): follow `${CLAUDE_PLUGIN_ROOT}/skills/architecture/SKILL.md →
## Steps` — no gate of its own; architecture.md = `draft`. A gap `G<n>` the specs decide → fix
tech-overview, redraw once; else → `## Open questions`.

## Finish

1. `factory status tech-overview.md draft tech-planned` (stage **tech-planned**; `draft` already set before the **Gate**); one summary log line
   (`<date> | tech-overview vN: <n> ADRs — <titles>; <k> diagrams, <g> gaps | tech-overview.md`), plus
   the approval line `<date> | stack & architecture approved by user (vN) | tech-overview.md`
   after the **Gate**.
2. Show open questions, diagram gaps and how to view the diagrams (Markdown preview of
   `specs/architecture.md`). Open questions or gaps → ask to resolve them; none → no question.
3. Next: `factory next tech-plan` → the `▶` line, else the one whose condition holds; the stack approval
   is missing or stale (the `▶` line is `/sf:tech-plan`) → **Gate** first, never a typed-command hint;
   show `Next: /<command>` (same session, Rule 2); never start it yourself.
