# Tech overview — how

_v1 · YYYY-MM-DD_

<!-- HOW only. Requirements are referenced (PRODUCT.md → F1), not copied.
     Every external fact carries a URL; unverified → UNVERIFIED. -->

## Summary

TODO: 3–5 lines — what we build, on what, where it runs.

## Technical context

<!-- Fill BEFORE choosing tools. -->

| | |
|---|---|
| Language / Version | TODO |
| Primary dependencies | TODO (name@version, docs URL) |
| Storage | TODO (SQLite / files) |
| Testing | TODO |
| Target platform | TODO |
| Project type | TODO (CLI / bot / web app / service) |
| Constraints | TODO (budget, deadline, ToS — see BUSINESS.md) |
| Scale | TODO (users, events/day) |

## Components & data flow

```mermaid
flowchart LR
  A[TODO source] --> B[TODO component] --> C[(TODO storage)]
  B --> D[TODO output]
```

| Component | Responsibility | Serves |
|---|---|---|
| TODO | TODO | PRODUCT.md → F1 |

## External APIs

| API | Auth | Rate limit | Price | Docs |
|---|---|---|---|---|
| TODO | TODO | TODO | TODO | URL |

## Data model

TODO: entities, fields, keys.

## Interfaces

TODO: CLI commands / HTTP endpoints / bot commands / message formats.

## Run & deploy

- Local (one command): `TODO`
- Config / secrets: TODO (`.env` keys, never committed)
- Deploy target: TODO (one)

## Testing

- Unit: TODO (what is covered)
- Smoke (≥ 1): TODO (command + expected result)

## Build order

<!-- 5–10 milestones tagged with PRODUCT.md feature ids. Not ticked here: /tasks splits them into
     specs/tasks.md, /build ticks tasks there. -->

1. Riskiest-assumption test (validation.md → Riskiest assumption): TODO
2. TODO (F1)
3. TODO (F2)
N. Smoke test passes → `/verify` (every EARS criterion has a passing test, no drift)

## ADRs

<!-- 2–4 real decisions only. -->

### ADR-1. TODO: decision title

- **Context:** TODO
- **Drivers:** TODO
- **Options:** A / B / C
- **Decision:** TODO
- **Consequences:** + TODO / − TODO

| Option | Stack familiarity | Time to MVP | Cost | Ecosystem | Deploy simplicity | Total |
|---|---|---|---|---|---|---|
| A | 1–5 | 1–5 | 1–5 | 1–5 | 1–5 | |
| B | | | | | | |

## Complexity tracking

<!-- One innovation token max. Every deviation from defaults (TS/Node or Python, one service,
     SQLite/files, one deploy target) is justified here. -->

| Deviation | Why needed | Simpler alternative rejected because |
|---|---|---|
| — | | |

## Risks & open questions

- TODO: / NEEDS CLARIFICATION:
