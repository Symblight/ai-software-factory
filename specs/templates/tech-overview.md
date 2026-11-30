# Tech overview — how

_v1 · YYYY-MM-DD_

## Summary

TODO: ≤ 3 lines — what, on what, where it runs.

## Context

- Runtime: TODO · Storage: TODO · Type: TODO (CLI / bot / web / service) · Scale: TODO
- Constraints: BUSINESS.md → Constraints

## Dependencies

| Package | Version | Why | Docs |
|---|---|---|---|
| TODO | TODO | TODO | URL |

## Components

Flow: `TODO source → component → storage → output`

| Component | Responsibility | Serves |
|---|---|---|
| TODO | TODO | F1 |

## External APIs

| API | Auth | Rate limit | Price | Docs |
|---|---|---|---|---|
| — | | | | |

## Data model

- TODO: entity — fields, keys

## Interfaces

- TODO: CLI commands / endpoints / message formats

## Run & deploy

- Commands: AGENTS.md → Stack & commands
- Secrets (`.env` keys, never committed): TODO
- Deploy target: TODO (one, or `none` for a local tool)
- Prod smoke: TODO (what it proves on the deployed target)
- Rollback: TODO (how the previous version comes back)
- Logs: TODO (where errors and metric data are read)

## Testing

- Unit: TODO · Smoke: TODO (what it proves)

## Build order

1. Riskiest-assumption test (BUSINESS.md → Assumptions → Riskiest): TODO
2. TODO (F1)
3. Smoke test passes → `/verify`

## Human checks

- none (checks only a person can do — never in Build order or tasks)

## Decisions

- ADR-1 TODO: chose X over Y, Z — why (one line)

## Deviations

- none

## Open questions

- none
