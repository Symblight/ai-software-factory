# backlog — agent only (PRODUCT header `type: agent`)

## Eval tasks (Rule 2)

- Every `E<n>` sits in ≥ 1 header, in the Build order's eval order: dataset task `(step <k> · E1, E2) Eval datasets +
  runner`, `Files: evals/E<n>.jsonl`, `evals/redteam.jsonl`, …, `Done when: Evals command loads every dataset, no model
  run; hold-out + red-team by the independent author` (`sf:factory-eval-author`, run by /sf:build). It comes before every task with `prompts/` in `Files:`.
- A task that builds the behaviour lists the `E<n>` it moves; the first one per id has `Done when: baseline recorded (model
  vs fallback)` — BUSINESS `Model access during build: no` → `baseline recorded, or pending: model access`.
- A model judge → its agreement task comes before the first task that runs that id. An id never sits on a task that cannot
  run it yet. The last task: smoke + `Evals` at threshold (no model access → `Evals --model fake` loads and scores; ids
  pending).

## Seed cases (Rule 7)

- Create mode (update: new `E<n>` only): per `E<n>` write 5 cases (3 typical, 1 edge, 1 adversarial) to
  `evals/E<n>.jsonl`: `id`, `input`, `expected`, `"seed": true`, plus every field the id's judge reads (named in
  `### Evals → Labels` or tech-overview `## LLM → Judge`, e.g. `forbidden` for a rule judge).
- Read the id's line and `### Evals → Labels` (`grep -nF -- '- E1 '`, `grep -n -A8 'Labels'` in PRODUCT.md). Expected
  values follow the criterion and the label definitions, never a model; a label without a definition → stop (a PRODUCT gap).
- Datasets are spec, not code: `/sf:build` adds cases up to M, never edits or drops a seed case (adding a judge field a seed
  lacks is not an edit).
- Gate: seed cases approved at Confirm, log `<date> | seed evals approved: E1 5, … | evals/`.

## Fix mode

- An E<n> quality issue → `(fix · bug · E<n>)`, `Done when:` bug case added to `evals/E<n>.jsonl` (expected output from
  the user) + Evals at threshold.
