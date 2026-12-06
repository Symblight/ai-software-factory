# Tech overview — how

_v1 · YYYY-MM-DD_

## Summary

TODO: ≤ 3 lines — what, on what, where it runs.

## Context

- Product type: app | agent (PRODUCT.md) · Runtime: TODO · Storage: TODO · Interface: TODO (CLI / bot / web / service) · Layout: TODO (stack.yml) · Scale: TODO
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

- Model: TODO provider / model id (pinned) · price in / out per 1M tokens · context · rate limit · retires: TODO date | unknown · URL · fallback: TODO model id
- Prompts: `prompts/<name>.md` in git · Tracing per call: prompt version, model, tokens, cost, latency, tool calls, errors
- Tools: TODO tool → component → schema (params, types) validated before the call → limit enforced in code (allowlist, approval), not only in the prompt
- Evals: TODO runner · datasets `evals/E<n>.jsonl` (seed cases approved at `/backlog`, ≥ M each) · judge (rule / model; model judge: agreement ≥ 90% on ≥ 20 user-labelled cases) · hold-out ≥ 5 per id, written by an independent agent · E ids
- Model access during build: yes | no — evals pending · fake = HTTP-level stub · score lines print `model: <id | fake>`; fake → not run
- Red-team: `evals/redteam.jsonl` ≥ 10 cases (direct / indirect injection, jailbreak, exfiltration, out-of-scope), each tagged with a guardrail id · pass = 100%
- Cost: TODO est. per task vs BUSINESS.md → Constraints (LLM spend limit) · Latency p95: TODO est. per task vs its limit

## Data model

- TODO: entity — fields, keys
- Migration: TODO how a schema change applies on deploy and reverts on rollback (or `none` — no persisted data)

## Interfaces

- TODO: CLI commands / endpoints / message formats

## Security

- Entry points → authn / authz: TODO per interface (or `local only`)
- External tokens: TODO name → minimum scope (or `none`)
- Sensitive data: TODO what (PII, tokens) · where stored · retention (or `none`)
- Threats → mitigation (component): TODO ≤ 3

## Run & deploy

- Commands: AGENTS.md → Stack & commands
- Secrets (`.env` keys, never committed): TODO
- Deploy target: TODO (one, or `none` for a local tool)
- Scaffold: TODO files from `specs/stack.yml` configs / containers (lint config, Dockerfile, `compose.yaml`), or `none`
- Prod smoke: TODO (what it proves on the deployed target)
- Rollback: TODO (how the previous version comes back)
- Logs: TODO (where errors and metric data are read)
- Alert: TODO one channel the target already has (crash email, uptime ping), or `none`
- Rollout: all at once (agent, optional: `canary <share> for <duration>, promote if <metric> <threshold>`)

## Testing

- Unit: TODO · E2E: one per feature through the real entry point (pty for prompts) · Integration: TODO (real storage; each external API faked at its boundary) · Smoke: TODO (what it proves) · Audit: AGENTS.md → Audit · Evals: TODO (agent; LLM mocked in unit tests)

## Build order

1. Riskiest-assumption test (only if code can test it; else `## Human checks`): TODO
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
