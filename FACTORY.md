# FACTORY.md

Source of truth for factory commands. Skills and `AGENTS.md` must match it.

## Stages

| Stage after | Command | Reads | Writes (line budget) | Gate (human) |
|---|---|---|---|---|
| `idea` | `factory-start` (global) | idea source | project folder, `specs/sources/`, `IDEA.md` (≤ 30) | name; then runs `validate-idea`, `project-brief` with their gates |
| `validated` | `/validate-idea` | `IDEA.md` | `validation.md` (≤ 45) | GO / PIVOT / KILL + open questions → `## Decisions` |
| `briefed` | `/project-brief` | `IDEA.md`, `validation.md` | `BUSINESS.md` (≤ 40), `PRODUCT.md` (≤ 90) | confirm `PRODUCT.md` |
| `tech-planned` | `/tech-plan` | `PRODUCT.md`; sections of `BUSINESS.md`, `validation.md`; last review round; README decision log | `tech-overview.md` (≤ 110), `AGENTS.md → Stack & commands` | user approves stack + architecture (before writing) → `/tech-review` |
| `tech-approved` | `/tech-review` | subagent: `validation.md`, `BUSINESS.md`, `PRODUCT.md`, `tech-overview.md`, `AGENTS.md` | `tech-review.md` + `## Round N` (report ≤ 25 lines) | PASS → `/tasks`; else `/tech-plan` (max 3 rounds, then user decides) |
| `tasked` | `/tasks` | EARS ids of `PRODUCT.md`, `tech-overview.md → Build order, Components`, `validation.md → Riskiest assumption` | `tasks.md` (≤ 3 lines per task) | confirm `tasks.md` (coverage N/N) |
| `building` | `/build` (`/build T<n>`) | one task + the spec lines it references | code + tests, ticked task | review each task; drift → specs first |
| `done` | `/verify` | subagent: `PRODUCT.md`, `tech-overview.md`, `tasks.md`, `AGENTS.md`, code | `verify.md` + `## Round N` (report ≤ 25 lines); FAIL → fix tasks | PASS → user marks `done`; FAIL → `/build` (FAIL in round ≥ 3 → user decides) |

Every stage updates `specs/README.md` and suggests the next command. Line budgets are caps, not
targets; over budget → cut prose, not facts. Round budgets cover the report only, not the
`### Fixes applied` / `### Minor decisions` lines added under it.

Scope change at any stage → `/project-brief` (update mode); if `tech-overview.md` is affected, rerun
`/tech-plan` + `/tech-review`, then `/tasks` (update), `/build`, `/verify`. EARS-only change →
`/tasks` (update).

Factory upgrade: inside a project, `/factory-upgrade` (global) brings skills, templates, `FACTORY.md`,
`CLAUDE.md` and `AGENTS.md` rules to the factory's last commit and appends new `.gitignore` lines
(`.factory-version` = the commit the project is on).
Project specs, code and `## Stack & commands` are never touched.

## Artifact statuses (`specs/README.md`)

`—` not started · `draft` written, not confirmed · `confirmed` approved by the user · `skipped` skipped by the user · `outdated` needs rerun after a scope change

## What to fill in by hand

Only `specs/IDEA.md`, if you do not use `factory-start`. Then run `/validate-idea`.
