# operate — agent only (PRODUCT header `type: agent`; missing → app)

## Reads

- Also `AGENTS.md → Evals`, `tech-overview.md → ## LLM`, `PRODUCT.md → ### Evals`, the LLM spend limit in
  `BUSINESS.md → Constraints`, `Release` of the last DEPLOYED round and the last recorded eval scores (last operate
  `Eval drift`, else the last verify `Evals` line; a `pending: model access` id has no score yet).

## Step 1 — Logs and Maintenance

- From the same logs / traces (`## LLM → Tracing`): quality (error rate, refusals, guardrail triggers, tool-call
  failures), cost per task vs `## LLM → Cost` and the spend limit, latency p50 / p95 vs the BUSINESS latency limit. Field
  not traced → ❓ + fix task to trace it; never invent numbers.
- `## LLM → Model` `retires` date ≤ 60 days away, or `unknown` (check the provider docs URL once per round) → finding.

## Step 2 — Eval drift (every round)

- AskUserQuestion: sample — `Evals --sample --model real` (Recommended; cases tagged `smoke`, else the first 3 per `E<n>`,
  plus `redteam`) / full `Evals --model real` (Recommended when the model id, provider version or prompts differ from the
  last DEPLOYED `Release`, or an id is still `pending: model access`) / skip. Compare each `E<n>` to the last recorded
  score and its threshold. Skipped → `Eval drift: not run`.
- No model access (key missing) → `Eval drift: pending: model access`, never a fake score; action: set the key, run again.
- A `model: fake` line is never a drift result.

## Step 3 — Feedback

- A real failure from logs / feedback within an E<n> input class that no case covers → `eval gap (E<n>)`.

## Step 4 — Actions

- E<n> below threshold → fix task `(fix · operate · E<n>)`.
- Eval gap → fix task: add cases to `evals/E<n>.jsonl`, expected values from the user, never from model outputs; new
  behaviour → new eval / criterion (scope change).
- Cost per task or latency p95 over `## LLM → Cost` or its BUSINESS limit → keep / cheaper or faster model or prompt (plan
  change) / change scope.

## Record lines

```
Quality: errors <x>% · refusals <n> · guardrail triggers <n> · tool failures <n>
Cost/task: <$x> vs <$y> est. · spend <$s>/<$limit> · Latency: p50 <ms> · p95 <ms>
Eval drift: <model id> · E1 90%→84%/90% ❌ · … | not run | pending: model access
```
