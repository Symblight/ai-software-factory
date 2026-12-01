---
name: tech-review
description: Independent review of specs/tech-overview.md by a fresh subagent (coverage, packages, licenses, API limits, over-engineering, local run, security, data migration; for an AI agent also model, guardrails, prompt injection, evals, LLM cost and latency) → appends a PASS / PASS-with-fixes / FAIL round to specs/tech-review.md. Use after tech-plan or to approve the plan.
---

# tech-review

Appends `## Round N` (≤ 25 lines) to `specs/tech-review.md` (create with `# Tech review` if missing).
For the review itself the main thread reads no specs beyond `head -3 specs/tech-overview.md`
and `head -3 specs/PRODUCT.md` (type, size) — the subagent does; severities are corrected only by
the rules in `## 2. Record`.

## Preconditions

- No tech-overview.md → stop, suggest `/tech-plan`.
- PRODUCT header `size: small` → not a stage of this project (tech-review = `skipped` by
  `/tech-plan`); run only because the user invoked it.
- No `stack & architecture approved by user` line (`size: small`: `stack approved by user`) in
  the `specs/README.md` decision log (grep) → stop: not approved; suggest `/tech-plan` (approve
  as is).
- architecture.md missing, `outdated`, or its header `from tech-overview vM` ≠ the tech-overview
  version → redraw first: `.claude/skills/architecture/SKILL.md → ## Steps` (no gate).
- `N` = `## Round` headings after the last `scope change` or `new cycle` `## Reset` (a `spec gap`
  Reset keeps N; no file → 0) + 1. N > 2 → **Gate after 2 rounds**.

## 1. Review — one subagent

One Agent call (`general-purpose`); the prompt is only these lines — never paste the brief, no
discussion summary:

```
Read <abs>/.claude/skills/tech-review/brief.md and follow it exactly.
Root: <abs> · Round: <N> · Type: <app | agent> · Size: <small | standard>
Recheck: <issue lines and `### Fixes applied` of round 1>
```

`Recheck:` only when N = 2; type / size from `head -3 specs/PRODUCT.md`. No Agent tool → follow
the brief yourself, heading suffix `· self-check (not independent)`.

## 2. Record

Append `## Round N · <date> · tech-overview v<version from its header>` + the report as returned:
never cut or reword a finding. A line > 160 chars → re-wrap it at a space; still > 25 lines →
keep it whole, heading suffix `· over budget`. Corrections, each marked on its line:
- A severity the brief fixes but the reviewer lowered → `(corrected)`: check 1 input without an
  error / validation criterion = major; check 10 / 11 / 12 unguarded write path = blocker.
- A major / minor without a section and evidence → `~~…~~ (dropped: no evidence)`; minors beyond
  3 → the same, `(dropped: > 3 minors)`.
- A verdict that contradicts its issues (FAIL = any blocker; PASS-with-fixes = no blocker, ≥ 1
  major; PASS = minors at most) → rewrite only the first line, e.g. `Verdict: FAIL (corrected:
  blocker present)`.

## 3. Status and gate

Show the verdict and issues.
- **PASS** → README: stage **tech-approved**, tech-overview, architecture and tech-review = `confirmed`, log
  `<date> | tech plan approved (round N) | tech-review.md`. Minors listed → ask per minor (≤ 4 per
  AskUserQuestion, more → numbered list): fix (Recommended for a code / deploy defect or a
  `→ PRODUCT` minor) / accept (Recommended for every other minor); append under the round `### Minor decisions` with `- <issue #> → fix | accept`. Any fix →
  next `/tech-plan` (revision of those only, no new review round), then `/backlog`; else next `/backlog`.
  A `→ PRODUCT` minor marked fix → `/brief` (update) instead of `/tech-plan`.
- **Not PASS** → stage stays **tech-planned**, tech-review = `draft`. N < 2 → next `/tech-plan`
  (revision), then `/tech-review`. Any `→ PRODUCT` issue (spec gap) → next `/tech-plan` (revision of
  the rest), then `/brief` (update; it appends a `spec gap` `## Reset`, which keeps N), then its
  next command / `/tech-review`. N = 2 → gate below.

### Gate after 2 rounds

AskUserQuestion (no Recommended option):
- Accept with known issues → statuses as PASS; accepted issues in the log.
- Cut scope → `/brief` (update; appends a Reset), then `/tech-plan`, `/tech-review`.
- One more cycle → append `## Reset · <date> · new cycle approved by user`, then `/tech-plan`.

README `Metrics:` line → set `review rounds <n>` — every `## Round` heading in tech-review.md,
Resets ignored (line missing → add it under `## Stage`).
Log the choice. Never start the next stage yourself.
