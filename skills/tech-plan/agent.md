# tech-plan — agent only

Read only when the PRODUCT.md header says `type: agent`. Rule numbers continue `SKILL.md → ## Rules`.

## Type

Fill `## LLM` and follow rules 10–15. `Evals:` = one command that runs every `E<n>` dataset and
`redteam`, prints per-id pass rate vs. threshold, cost per task and latency p95, exit ≠ 0 below any
threshold; it takes an id filter, `--model fake|real` and `--sample` (first 3 cases per `E<n>` +
`redteam`), all named in `## Interfaces`, and never needs a terminal. Every score line prints its
model source: `model: <id>` or `model: fake`.

## Rules

10. Official provider SDK, one model (a model judge uses the same model unless an ADR says otherwise); no agent framework
    (LangChain, CrewAI …) and no vector DB unless a feature needs it — reason in `## Deviations`. Model id, prices, limits,
    retirement date from the provider's docs with a URL; model choice is an ADR and names one `fallback` model — the eval
    baseline (`/sf:build`) decides between them.
11. Prompts are files in `prompts/`, never inline strings; every call logs prompt version + model.
    Every tool has a schema (name, params, types) in code; arguments are validated before the call.
12. Guardrail EARS ids are enforced in code (tool allowlist, approval step, input / output checks)
    and tested as unit tests with the LLM mocked. Only `E<n>` go to evals. Red-team set
    `evals/redteam.jsonl` (≥ 10 cases, each tagged with the guardrail id it attacks, pass = 100%)
    runs in the `Evals` command.
13. Every `E<n>` maps to a component (`Serves`) and a dataset in `## LLM → Evals`; a model judge
    needs agreement ≥ 90% with user-labelled cases. Cost per task and latency p95 within the
    BUSINESS limits, else `NEEDS CLARIFICATION`. `Rollout: canary <share> for <duration>, promote if <metric>
    <threshold>` only if the target can split traffic without a second service and all three
    values are known; else `all at once`.
14. Eval runner = an ADR, a dev dependency only: a ready-made runner (e.g. promptfoo, Google ADK
    eval) or an own script in the test framework. Own script when the user wants no third-party
    dependency, or the datasets are small (≤ ~100 cases in all) and every judge is a rule; else
    a ready-made one. Either way the `Evals` contract (**Type**) and the `evals/` files of
    `/sf:backlog` and `/sf:build` hold (`seed` / `holdout` flags, `redteam` at 100%, judge agreement on
    user-labelled cases): the runner reads those files; a wrapper script supplies what it lacks.
    Runner version and each contract item it covers → its docs URL in `## LLM → Evals` (rule 4);
    not in the docs → `UNVERIFIED`, covered by the wrapper. Cases a runner generates only add to
    the independent author's sets, never replace them.
15. Model access during build (BUSINESS `## Constraints`). The model is faked only at the HTTP
    boundary — the provider base-URL env points at a local stub with canned responses — never an
    if-fake branch in code; unit and e2e tests use it in every case. `no` → `## LLM → Evals` says
    `Model access during build: no — evals pending`; `TODO` → `NEEDS CLARIFICATION` (rule 7).
    A `model: fake` score is never a pass: thresholds, baseline and judge agreement count it as
    `not run` — the eval stays `pending: model access` (`/sf:build`, `/sf:verify`), a red-team run too.

## Build order (Create step 3)

In this order: (a) eval runner + datasets + red-team set — no model runs; (b) the first behaviour
milestone ends with the baseline of its `E<n>` (model vs fallback); (c) a model judge: its agreement
check is the first step of the milestone that first runs that judge, before that milestone's
baseline; (d) the last milestone is smoke + evals at threshold → `/sf:verify`. Model access `no` →
(b)–(d) run on `--model fake` for wiring only; their scores stay `pending: model access`.
