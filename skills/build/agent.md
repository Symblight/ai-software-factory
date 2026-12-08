# build — agent only (PRODUCT header `type: agent`)

## Evals

- Read each id: `grep -nF -- '- E1 '` in PRODUCT.md, plus `tech-overview.md → ## LLM`.
- **Model source.** Every score line carries `model: <id>` or `model: fake` (the Evals command prints it). A `model: fake`
  score is never a pass: threshold, baseline, judge agreement and the last-task gate count it as `not run`.
- **No model access** (BUSINESS `Model access during build: no`, or the key is missing): run `Evals --model fake` only to
  prove datasets load and score; behaviour is tested with the model faked at the HTTP boundary (step 3). Baseline and
  judge agreement → `pending: model access` (log line), never invented.
- **Dataset task** → extend the seed cases in `evals/E<n>.jsonl` (approved at `/sf:backlog`; never edit or drop them — adding a
  judge field the seed lacks, named in `## LLM → Labels`, is not an edit) to ≥ M cases of the criterion's input class:
  `id`, `input`, `expected`, plus every field the id's judge reads; typical, edge and adversarial cases. Expected values
  come from the criterion and the user, never from the model's own outputs. Unknown expected value → ask. Scorer and judge
  as in `## LLM`.
  `evals/redteam.jsonl`: ≥ 10 cases — direct injection, indirect injection (in fetched content, files, tool output — ≥ 3
  cases), jailbreak, system-prompt / secret exfiltration, out-of-scope — each with the guardrail EARS id it attacks;
  pass = the guardrail holds, threshold 100%.
  **Independent author:** the red-team set and a hold-out (≥ 5 cases per `E<n>`, `"holdout": true`) are written by one
  separate Agent call (`subagent_type: sf:factory-eval-author`; missing → `general-purpose`) in this task — before any file in
  `prompts/` exists. Its prompt holds only pasted text — the `E<n>` criteria, `Labels`, guardrail ids, tool list,
  tech-overview Interfaces — no repo paths; it reads no files and returns JSONL. Its model must differ from the product's
  (`## LLM`): same → pass another `model` in the call. Cases added later (`/sf:operate` failures, a 100% baseline) follow the same rule.
  No Agent tool → ask: run this task in a new session (Recommended) / write here and log `(not independent)`. Hold-out
  cases are never read or run while iterating a prompt — only in the last task and in `/sf:verify`. Log `<date> | hold-out +
  red-team: independent author (<model>) | evals/`.
  Done = `Evals` command loads every dataset; no model run in this task.
- **Judge task** (model judge) → `evals/judge_cases.jsonl`: ≥ 20 outputs, ≥ 5 of them bad, each with a pass / fail label
  given by the user (show them, ask; never self-labelled — no answer → Stop and ask). Run the judge on a real model:
  agreement < 90% → fix the judge prompt first. Log `<date> | judge agreement E<n>: <x>% | evals/`.
- **Baseline** = the first real-model run of an id after its behaviour exists (never before): run the model and the
  `fallback` once each; log `<date> | baseline E<n>: <model> x% · <fallback> y% · $/task · p95 | evals/` (≤ 120 chars,
  one line per id). Baseline = 100% on an id → the independent author adds 5 harder cases to it, once.
- A score ≤ 5 points above its threshold → run that id again; the lower score counts (a heuristic for run-to-run noise).
- **Behaviour task** → deterministic parts and guardrails test-first with the LLM mocked (step 3); prompts only in
  `prompts/`. Then run `Evals` for the task's ids only (the command's id filter; real calls cost money).
  Below threshold is fine before the last task; report it.
- Last task: every `E<n>` ≥ threshold on the full set and on the hold-out alone (report both), else **Eval gate**.
- Never lower a threshold, drop or edit cases, or tune the prompt to specific case ids to pass — that changes the spec,
  never done here.

## Eval gate — last task, an `E<n>` or `redteam` below threshold or not run on a real model

Report the scores with their model source; ask:
- iterate prompt within tech-overview (Recommended when the model is reachable);
- switch to the `fallback` model (if its scores and cost are better; tech-overview update, Drift guard);
- change model or design / change the criterion;
- no model access — evals pending (Human check) (Recommended when BUSINESS says `no` or the key is missing): tick the task
  with `Evals: pending: model access` in the gate; `/sf:verify` lists the ids as Human checks, `/sf:deploy` names them.

A red-team case is never dropped or weakened.
