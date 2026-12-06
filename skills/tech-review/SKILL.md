---
name: tech-review
description: Independent review of specs/tech-overview.md by a fresh subagent (coverage, packages, licenses, API limits, over-engineering, local run, security, data migration; for an AI agent also model, guardrails, prompt injection, evals, LLM cost and latency) → appends a PASS / PASS-with-fixes / FAIL round to specs/tech-review.md. Use after tech-plan or to approve the plan.
---

# tech-review

`factory` not on PATH → `node "${CLAUDE_PLUGIN_ROOT}/runtime/factory.mjs"` in its place.

Appends `## Round N` (≤ 25 lines) to `specs/tech-review.md` (create with `# Tech review` if missing).
The main thread reads only `head -3` of tech-overview.md and PRODUCT.md (type, size) and AGENTS.md `## Stack &
commands` (the packet); the subagent reads the plan; severities are corrected only by the rules in `## 2. Record`.

## Preconditions

- No tech-overview.md → stop.
- PRODUCT header `size: small` → not a stage of this project (tech-review = `skipped` by
  `/sf:tech-plan`); run only because the user invoked it.
- No `stack & architecture approved by user` line (`size: small`: `stack approved by user`) in
  the `specs/README.md` decision log (grep) → stop: the hard gate stack & architecture is not
  approved — only the user approves it (the `tech-plan` gate, or typed `/sf:approve stack`).
- architecture.md missing, `outdated`, or its header `from tech-overview vM` ≠ the tech-overview
  version → redraw first: `${CLAUDE_PLUGIN_ROOT}/skills/architecture/SKILL.md → ## Steps` (no gate).
- `N` = `## Round` headings after the last `scope change` or `new cycle` `## Reset` (a `spec gap`
  Reset keeps N; no file → 0) + 1. N > 2 → **Gate after 2 rounds**.

## 1. Review — one subagent

One Agent call, `subagent_type: sf:factory-plan-reviewer` (missing → `general-purpose`, Rule 13); the prompt is only
these lines, the packet — never paste the brief or the plan, no discussion summary:

```
Read ${CLAUDE_PLUGIN_ROOT}/skills/tech-review/brief.md and follow it exactly.
Root: <abs> · Round: <N> · Type: <app | agent> · Size: <small | standard>
Recheck: <issue lines and `### Fixes applied` of round 1; ids a `→ PRODUCT` /sf:brief update changed>
Stack: <the `## Stack & commands` lines of AGENTS.md, verbatim>
```

`Recheck:` only when N = 2; type / size from `head -3 specs/PRODUCT.md`; `Stack:` via `sed -n` on that heading. No Agent tool → follow
the brief yourself, heading suffix `· self-check (not independent)`.

## 2. Record

Append `## Round N · <date> · tech-overview v<version from its header>` + the report as returned:
never cut or reword a finding; text after Issues other than one `Verified:` line → dropped. A line
> 160 chars → re-wrap it at a space; still > 25 lines → keep it whole, suffix `· over budget`. Corrections, each marked on its line:
- A severity the brief fixes but the reviewer lowered → `(corrected)`: check 1 input without an
  error / validation criterion = major; check 10 / 11 / 12 unguarded write path = blocker.
- A major / minor without a section and evidence → `~~…~~ (dropped: no evidence)`; minors beyond
  3 → the same, `(dropped: > 3 minors)`.
- A verdict that contradicts its issues (FAIL = any blocker; PASS-with-fixes = no blocker, ≥ 1
  major; PASS = minors at most) → rewrite only the first line, e.g. `Verdict: FAIL (corrected:
  blocker present)`.

## 3. Status and gate

Show the verdict and issues.
- **PASS** → `factory status` (Rule 8): stage **tech-approved**; tech-overview, architecture, tech-review `confirmed`; log
  `<date> | tech plan approved (round N) | tech-review.md`. Minors listed → ask per minor (≤ 4 per
  AskUserQuestion, more → numbered list): fix (Recommended for a code / deploy defect or a
  `→ PRODUCT` minor) / accept (Recommended for every other minor); append under the round `### Minor decisions` with `- <issue #> → fix | accept`.
- **Not PASS** → stage stays **tech-planned**; `factory status tech-review.md draft`. N = 2 → gate below.

### Gate after 2 rounds

AskUserQuestion (no Recommended option):
- Accept with known issues → statuses as PASS; accepted issues in the log.
- Cut scope → no status change.
- One more cycle → append `## Reset · <date> · new cycle approved by user`.

README `Metrics:` line → set `review rounds <n>` — every `## Round` heading in tech-review.md, Resets ignored
(line missing → add it under `## Stage`). Log the choice. Next: `factory next tech-review` →
the `▶` line, else the one whose condition holds; show `Next: /<command>` (same session, Rule 2); never start it yourself.
