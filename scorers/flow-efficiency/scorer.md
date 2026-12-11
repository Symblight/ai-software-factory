---
{
  "name": "Flow efficiency",
  "description": "Did the run reach verify PASS without extra review rounds or off-blueprint changes?",
  "scopeMode": "task",
  "labels": [
    {"value": "first-pass", "score": 1, "description": "verify PASS in round 1, tech-review PASS in round 1 or skipped, no off-blueprint change."},
    {"value": "one-extra", "score": 0.5, "description": "One extra verify or tech-review round, or one off-blueprint change."},
    {"value": "churn", "score": 0, "description": "A round limit reached, 2+ extra rounds, or 2+ off-blueprint changes."}
  ],
  "passingScore": 0.8
}
---
# Rubric

Grade the whole cycle with numbers only — no judgement.

1. Extra rounds = (verify rounds of this cycle − 1) + (tech-review rounds of this cycle − 1, 0 when skipped).
2. Off-blueprint = the sum of the Off-blueprint column of `factory board` for this cycle.
3. Round limit reached, extra rounds ≥ 2 or off-blueprint ≥ 2 → `churn`; extra rounds + off-blueprint = 1 →
   `one-extra`; else `first-pass`.
4. Evidence: `verify r<n> · review r<n> · off <n>`.
