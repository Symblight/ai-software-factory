# brief — agent only

Read only for `type: agent` (PRODUCT header, or the type question answered `agent`).

## Type

An LLM decides part of the behaviour (ADLC). PRODUCT gains `## Agent behavior`: what the LLM vs.
code decides, tools with scope, guardrails as EARS ids, and `E<n>` evals — statistical quality
criteria (`≥ N% of M cases → outcome`, judge rule | LLM). Deterministic rules (never-do, approval,
refusal, formats) are EARS, never evals.

## Create mode additions

- Step 1, hard constraints also ask: LLM spend limit, latency p95 per task, whether inputs may be
  sent to a model provider, and model access during build — `yes` (Recommended) / `no` (evals stay
  `pending: model access` until a key exists; `/sf:tech-plan` fakes the model at the HTTP boundary).
  The answer → BUSINESS `## Constraints → Model access during build`; unanswered → `TODO`.
- Step 3, PRODUCT: one feature `Guardrails` (EARS: forbidden actions, actions needing human
  approval, out-of-scope requests); `## Agent behavior` with ≤ 5 evals `E<n>`, each N, M and judge
  `(assumed)` unless stated. Every label or outcome an eval scores (e.g. `urgency: high | low`)
  gets a one-line definition under `### Evals → Labels`, `(assumed)` unless IDEA states it — seed
  cases are written from these. BUSINESS MVP success metrics gain cost per task (assumed).
- A guardrail that needs an LLM judgement to detect (e.g. "request is out of scope") → the
  detection is an eval `E<n>`, the action after it (refuse, no tool call) is the EARS id.
