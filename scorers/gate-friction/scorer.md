---
{
  "name": "Gate friction",
  "description": "Did each question ask for an open decision, and did each guard block find a real problem?",
  "stages": ["brief", "tech-plan", "backlog", "build", "verify"],
  "labels": [
    {"value": "quiet", "score": 1, "description": "Each question had an open decision; no hard gate re-asked for an unchanged requirement."},
    {"value": "redundant", "score": 0.5, "description": "A question the specs or the route already answered, or a hard gate re-asked for a cosmetic edit."},
    {"value": "blocked", "score": 0, "description": "The guard blocked a stage command 2+ times, or the user typed /approve because the hook missed an answer."}
  ],
  "passingScore": 0.8
}
---
# Rubric

Grade the questions and guard blocks of this cycle.

1. `factory board` → the Blocked column per stage. 2+ blocks in the cycle, or a typed `/approve` → `blocked`.
2. For each question asked: did the specs, the route or a `default_when` (`factory gates <stage>`) already decide it,
   and was the Recommended option taken unchanged? Yes for one → `redundant`. A hard gate re-asked after an edit
   that changed no requirement → `redundant`.
3. Otherwise `quiet`.
4. Evidence: the question, the gate or the block count — one fact. A `redundant` question names the gate that
   could get a `default_when`.
