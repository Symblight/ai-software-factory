---
{
  "name": "Spec sufficiency",
  "description": "Did the specs answer what build and verify needed, without a question or a guess?",
  "stages": ["build", "verify"],
  "labels": [
    {"value": "sufficient", "score": 1, "description": "No question the specs should have answered; no guess; no spec gap."},
    {"value": "answered-in-chat", "score": 0.5, "description": "A question or a guess filled a gap the specs left; no spec gap reached verify."},
    {"value": "spec-gap", "score": 0, "description": "verify found a `### Spec gap`, or build went back to /brief for a missing or wrong criterion."}
  ],
  "passingScore": 0.8
}
---
# Rubric

Grade the build and verify stages of this cycle.

1. List each question build asked the user and each value build assumed. Keep only the ones a spec
   (PRODUCT, tech-overview, tasks.md, AGENTS.md) should have answered.
2. Check the last verify round for `### Spec gap` and the README log for a build → /brief drift.
3. `spec-gap` when step 2 finds one; else `answered-in-chat` when step 1 keeps one; else `sufficient`.
4. Evidence: the question, the assumed value or the spec gap — one fact.
