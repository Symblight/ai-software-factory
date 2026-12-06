# deploy — agent only (PRODUCT header `type: agent`; missing → app)

## Reads

- Also `AGENTS.md → Evals`, `tech-overview.md → ## LLM`, the last `## Round` of `specs/verify.md`.

## Precondition 1

- The last verify `## Round` lacks 8 in `Passed checks`, has no `(check 8)` line under `### Accepted by user` and no
  `E<n> pending: model access` line under `### Human checks` → stop.

## Steps

- **1. Release.** Also the prompt version(s) from `prompts/` and the pinned model id from `## LLM → Model` — deployed
  together with `<sha>`.
- **3. Deploy gate.** Ids pending (verify `### Human checks` → `pending: model access`) → the question names them:
  "evals not run on a real model: E1, … — the Prod smoke eval sample is their first real run". The user decides; no
  Recommended option.
- **5. Prod smoke.** Also `Evals --sample --model real` on the deployed target (`--sample` = cases tagged `smoke`, else
  the first 3 per `E<n>` + redteam) vs each threshold; below any → smoke fail; a `model: fake` line → smoke fail (wrong
  target). Tools dry-run / fakes or read-only cases only, never real external writes. How to target unclear → ask.
  Rollback restores sha + prompt version(s) + model id of the last DEPLOYED round together; any not restored →
  `ROLLBACK FAILED`. `Rollout: canary` → the eval sample runs on the canary too.

## Record and Gate lines

- Record: `- Release: prompts <name vN, …> · model <id>` and `- Eval sample: E1 3/3 ✅ · E2 1/3 ❌ (threshold N%) · …`.
- Gate rows: `| Eval sample | E1 ✅ 3/3 · E2 ❌ 1/3 · … |` and `| Prompts · model | <name vN, …> · \`<model id>\` |`.
- Pending ids that pass the eval sample → the gate says so; the user may then mark README `Human checks: done <date>`.
