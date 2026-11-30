# FACTORY.md

Source of truth for factory commands. Skills and `AGENTS.md` must match it.

## Phases & tracks

| Phase | Commands | Ends at (gate) |
|---|---|---|
| 1. Plan (specs: what + how) | `factory-start`, `/project-brief`, `/tech-plan`, `/architecture`, `/tech-review`, `/tasks` | `tasks.md` confirmed; inner loop `/auto plan` |
| 2. Build (code + proof) | `/build`, `/verify` | `/verify` PASS + user marks `verified`; inner loop `/auto build` |
| 3. Run (release + feedback) | `/deploy`, `/operate` ↻ | each operate round feeds a track below |

Cross-cutting, not a phase: `/auto`, `factory-upgrade`.

Tracks — every track changes specs before code.

| Track | Plan | Build | Run |
|---|---|---|---|
| New project | `factory-start` → `/project-brief` → `/tech-plan` → `/architecture` ⇄ `/tech-review` → `/tasks` | `/build` ⇄ `/verify` | `/deploy` → `/operate` |
| Feature | `/project-brief` (update) → stack / components / data model affected? yes → `/tech-plan` → `/architecture` ⇄ `/tech-review`; EARS-only → skip → `/tasks` (update) | same | same |
| Bug | `/tasks fix "<bug>"` — EARS id covers it (code wrong) → fix task `(fix · bug · <EARS ids>)`, regression test named with that id; no EARS id (spec gap) → `/project-brief` (update) first, then `/tasks fix` | `/build T<n>` ⇄ `/verify` | `/deploy` → `/operate` |

Bugs also arrive as fix tasks from `/verify` FAIL, `/deploy`, `/operate` — they skip Plan.

## Stages

| Stage after | Command | Reads | Writes (line budget) | Gate (human) |
|---|---|---|---|---|
| `idea` | `factory-start` (global) | idea source | project folder, `specs/sources/`, `IDEA.md` (≤ 30) | name; then runs `project-brief` with its gate |
| `briefed` | `/project-brief` | `IDEA.md` | `BUSINESS.md` (≤ 40), `PRODUCT.md` (≤ 90; type `app` \| `agent` — agent adds guardrails + `E<n>` evals) | confirm `PRODUCT.md` (type, features, evals) |
| `tech-planned` | `/tech-plan` | `PRODUCT.md`; sections of `BUSINESS.md`; last review round; README decision log | `tech-overview.md` (≤ 110; agent ≤ 130 with `## LLM`), `AGENTS.md → Stack & commands` (agent: `Evals`) | user approves stack + architecture (before writing) → `/tech-review` |
| (`tech-planned`) | `/architecture` | `tech-overview.md`; `PRODUCT.md` header, features, `## Agent behavior` | `architecture.md` (≤ 100; agent ≤ 130) — Mermaid view of tech-overview, no own facts; gaps → `/tech-plan` | confirm diagrams → `/tech-review`; gaps / plan change → `/tech-plan`, then `/architecture` |
| `tech-approved` | `/tech-review` | subagent: `BUSINESS.md`, `PRODUCT.md`, `tech-overview.md`, `architecture.md`, `AGENTS.md` | `tech-review.md` + `## Round N` (report ≤ 25 lines) | PASS → `/tasks` (minors to fix → `/tech-plan` revision first, no new round); else `/tech-plan` (max 3 rounds, then user decides); issue tagged `→ PRODUCT` (spec gap) → also `/project-brief` |
| `tasked` | `/tasks` (`/tasks fix "<bug>"`) | EARS ids (agent: + `E<n>`) of `PRODUCT.md`, `tech-overview.md → Build order, Components`, `BUSINESS.md → Assumptions` (riskiest) | `tasks.md` (≤ 3 lines per task) | confirm `tasks.md` (coverage N/N; agent: evals N/N); fix mode: confirm fix task → `/build T<n>`; spec gap → `/project-brief` first |
| `building` | `/build` (`/build T<n>`) | one task + the spec lines it references | code + tests, ticked task | review each task; drift → specs first |
| `verified` | `/verify` | subagent: `PRODUCT.md`, `tech-overview.md`, `tasks.md`, `AGENTS.md`, code | `verify.md` + `## Round N` (report ≤ 25 lines; agent: + evals at threshold, prompt injection); FAIL → fix tasks | PASS → fixes chosen → `/build`, `/verify`; none → user marks `verified` → `/deploy` (not yet → `/verify` later); FAIL → `/build`; blocker no EARS id covers → `/project-brief` (spec gap); FAIL in round ≥ 3 (a `spec gap` Reset keeps the count) → user decides |
| `deployed` | `/deploy` | `AGENTS.md → Stack & commands` (Deploy, Prod smoke, Rollback, Logs; agent: + Evals); `tech-overview.md → Run & deploy` (agent: + `## LLM`, last verify round) | deploy, `deploy.md` + `## Round N` (≤ 15 lines) | Deploy `none` → deploy `skipped`, next `/operate`; missing keys → asked (Deploy config); deploy approved before it runs; agent: check 8 passed, prod smoke + eval sample (no real external writes), release = sha + prompts + model; smoke fail → rollback / keep (agent: restores all three); rollback fail → restore / offline / keep; not DEPLOYED → cause: config (`/deploy`) / code (fix task → `/build`) / environment; DEPLOYED → `/operate` |
| `operating` | `/operate` | `AGENTS.md → Logs`; `BUSINESS.md → MVP success metrics`; `specs/sources/feedback/`; `PRODUCT.md` EARS ids; last deploy / operate round timestamps (agent: + Evals, `## LLM`, last release + eval scores) | `operate.md` + `## Round N` (≤ 25 lines; agent: + quality, cost/task, latency, eval drift); fix tasks; Logs set → `AGENTS.md → Logs`, `tech-overview.md → Run & deploy` | user picks actions: fix → `/build`; new behaviour → `/project-brief`; metric miss → keep / iterate / rethink scope (`/project-brief`); agent: model changed → re-run Evals (full / sample asked), drop → fix task; eval gap → cases (expected from user) or `/project-brief`; cost over → keep / `/tech-plan` / `/project-brief` |

Every stage updates `specs/README.md` and suggests the next command. Line budgets are caps, not
targets; over budget → cut prose, not facts. Round budgets cover the report only, not the
`### Fixes applied` / `### Minor decisions` lines added under it.

Factory upgrade: inside a project, `/factory-upgrade` (global) brings skills, templates, `FACTORY.md`,
`CLAUDE.md` and `AGENTS.md` rules to the last commit on the factory's git `origin` and appends new
`.gitignore` lines.
Project specs and code are never touched; `## Stack & commands` only gains missing keys as `TODO`.

## Auto mode (`/auto plan` · `/auto build`)

Optional; the user starts it per run — never a stored flag. Runs the inner loop without a gate per
step and stops at the first point that needs a person:
- `plan`: `/tech-review` → not PASS → `/tech-plan` (revision) → `/architecture` (if it exists, no gate) →
  `/tech-review` … Stops on PASS, round 3,
  any Gate (stack, components, storage, deploy, external API), any issue not fixed or tagged `→ PRODUCT`.
- `build`: `/build` per unticked task, each in a fresh subagent → `/verify` → FAIL → fix tasks → … Stops
  on PASS, round 3, any Stop-and-ask or drift-guard question, ≤ 20 build runs per `/auto`.
- Never (ends the run): stack & architecture approval, a Gate in `/tech-plan`, not fixing an issue, `## Reset`,
  `/tasks`, `/deploy`, `/operate`, `/project-brief`, commits. One decision-log line per run.

## Artifact statuses (`specs/README.md`)

`—` not started · `draft` written, not confirmed · `confirmed` approved by the user · `skipped` skipped by the user · `outdated` needs rerun after a scope change

## What to fill in by hand

Only `specs/IDEA.md`, if you do not use `factory-start`. Then run `/project-brief`.
