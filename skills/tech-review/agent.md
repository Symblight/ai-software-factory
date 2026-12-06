# Reviewer brief — agent only

Read only when your caller says `Type: agent`. Check 10 of `brief.md`; same rules for issues and evidence.

10 `## LLM` complete — pinned model id, prices / limits match provider docs (URL); prompts are files,
  prompt version + model logged per call. Every guardrail EARS id enforced in code and unit-tested with
  the LLM mocked — a prompt instruction alone → major. Tools least privilege; a path where untrusted text
  (user input, web, files, tool output) can trigger a write / external tool without a guardrail → blocker
  (prompt injection). Tool arguments validated against a schema in code. Every `E<n>`: dataset planned
  (path, ≥ M cases, judge, threshold; a model judge has an agreement check, first in the milestone that
  first runs that judge); red-team set planned (≥ 10 cases, pass 100%); `Evals` command in AGENTS.md exits
  ≠ 0 below threshold and takes `--model fake|real` and `--sample`; every score line names its model
  source; the eval runner is an ADR, a ready-made one has a docs URL per contract item it covers.
  Fallback model and retirement date named. Est. cost per task and latency p95 within the BUSINESS limits.
  Model access during build: `no` → the model is faked only at the HTTP boundary (no if-fake branch in
  code) and evals are planned as `pending: model access` — a plan that counts a `model: fake` score as a
  pass → major; BUSINESS says `TODO` → major, `→ PRODUCT`.
