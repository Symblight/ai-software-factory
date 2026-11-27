# FACTORY.md

Source of truth for factory commands. `factory-start` reads this file; skills and `AGENTS.md` must match it.

## Stages

| Stage after | Command | Input | Output | Gate (human) |
|---|---|---|---|---|
| `idea` | `factory-start` ("start the factory" / `/factory-start <source>`) | idea source: file, `~/ideas/inbox`, link, or chat text | new project folder, `specs/sources/`, `specs/IDEA.md` | runs `validate-idea`, then `project-brief`, each with its own gate |
| `validated` | `/validate-idea` | `specs/IDEA.md` | `specs/validation/01..04-*.md`, `specs/validation.md` | verdict GO / PIVOT / KILL + open questions → `## Decisions` |
| `briefed` | `/project-brief` | `specs/IDEA.md`, `specs/validation.md` | `specs/BUSINESS.md`, `specs/PRODUCT.md` | user confirms `PRODUCT.md` |
| `tech-planned` | `/tech-plan` | `specs/BUSINESS.md`, `specs/PRODUCT.md`, `specs/validation.md` (+ `specs/tech-review.md` on revision) | `specs/tech-overview.md`, `## Stack & commands` in `AGENTS.md` | user reviews key decisions → `/tech-review` |
| `tech-approved` | `/tech-review` | `specs/validation.md`, `specs/BUSINESS.md`, `specs/PRODUCT.md`, `specs/tech-overview.md` | `specs/tech-review.md` (new `## Round N`) | PASS → build; otherwise `/tech-plan` (max 3 rounds, then user decides) |
| `building` | — (follow `## Build order` in `specs/tech-overview.md`) | all of `specs/` | code, ticked build steps | smoke test + every EARS criterion checked → user sets stage `done` in `specs/README.md` |
| `done` | — | — | working MVP | — |

Every stage updates `specs/README.md` (stage, artifact status, decision log) and suggests the next command.

Scope change at any stage → `/project-brief` (update mode); if `tech-overview.md` is affected, rerun `/tech-plan` + `/tech-review`.

## Artifact statuses (`specs/README.md`)

`—` not started · `draft` written, not confirmed · `confirmed` approved by the user · `skipped` skipped by the user · `outdated` needs rerun after a scope change

## What to fill in by hand

- `specs/IDEA.md` — only if you do not use the inbox / `factory-start` (sections: Problem, For whom, Must-have, Not doing, Stack, Source). Then run `/validate-idea`.
- Nothing else: every other artifact is produced by a stage and confirmed at its gate.
