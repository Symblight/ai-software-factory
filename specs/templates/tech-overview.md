# Tech overview — how

_v1 · YYYY-MM-DD_

## Summary

TODO: ≤ 3 lines — what, on what, where it runs.

## Context

- Product type: app | agent (PRODUCT.md) · Runtime: TODO · Storage: TODO · Interface: TODO (CLI / bot / web / service) · Scale: TODO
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

## LLM

- Model: TODO provider / model id (pinned) · price in / out per 1M tokens · context · rate limit · URL
- Prompts: `prompts/<name>.md` in git; prompt version logged with every call
- Tools: TODO tool → component → limit enforced in code (allowlist, approval), not only in the prompt
- Evals: TODO runner · datasets `evals/E<n>.jsonl` (≥ M cases each) · judge (rule / model) · E ids
- Tracing: per call — prompt version, model, tokens, cost, latency, tool calls, errors
- Cost: TODO est. per task vs BUSINESS.md → Constraints (LLM spend limit)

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

- Unit: TODO · Smoke: TODO (what it proves) · Evals: TODO (agent; LLM mocked in unit tests)

## Build order

1. Riskiest-assumption test (BUSINESS.md → Assumptions → Riskiest): TODO
2. TODO (F1)
3. Smoke test passes (agent: and evals meet thresholds) → `/verify`

## Human checks

- none (checks only a person can do — never in Build order or tasks)

## Decisions

- ADR-1 TODO: chose X over Y, Z — why (one line)

## Deviations

- none

## Open questions

- none
