# spec-factory

spec-factory is a small spec-driven "software factory". It turns a raw idea into a small project
with a brief, a tech plan and a review (MVP in ≤ 1 week). Then it builds the project task by task
from the spec and checks that the code matches the spec.

It runs in Claude Code as a set of [Agent Skills](https://agentskills.io). Each skill is a plain
`SKILL.md` file. There are no orchestrator scripts, no hooks and no CI. The factory has twelve skills
and keeps all project knowledge as markdown files in `specs/`.

## How the factory works

```
idea ──factory-start──▶ IDEA.md
     ──project-brief──▶ BUSINESS.md (why) + PRODUCT.md (what, EARS criteria)
     ──tech-plan──────▶ tech-overview.md  (how + build order)
     ──architecture───▶ architecture.md   Mermaid diagrams of the plan (context, components, flows, data; agent loop)
     ──tech-review────▶ tech-review.md    independent reviewer; ↻ tech-plan, max 3 rounds per cycle
     ──tasks──────────▶ tasks.md          build order → traced tasks (task ↔ EARS ids)
     ──build──────────▶ code + tests      one task per run, test first, drift guard
     ──verify─────────▶ verify.md         independent check: EARS ↔ tests, smoke, drift; ↻ build
     ──ship───────────▶ ship.md           deploy (asked first), prod smoke, rollback
     ──operate────────▶ operate.md        logs + metrics + feedback → fix tasks / scope change; ↻
     /auto plan | build runs an inner loop (↻) until PASS, round 3 or the first question
```

| Stage | Skill | What the skill does | What you decide |
|---|---|---|---|
| `idea` | `factory-start` | Reads the idea (file, inbox, link or text). Creates the project folder, saves the source and fills `IDEA.md`. | The project name |
| `briefed` | `project-brief` | Asks ≤ 5 questions. Writes BUSINESS (why, riskiest assumption) and PRODUCT (features + testable criteria). | Confirm `PRODUCT.md` |
| `tech-planned` | `tech-plan` | Selects a minimal stack from current docs. Writes components, APIs, data model, ADRs and build order. | Approve the stack and architecture before it writes files |
| (`tech-planned`) | `architecture` | Draws Mermaid diagrams from tech-overview: context, components, key flows, data model. Agent: the loop with guardrails, trust boundary and evals. Checks the diagram syntax. | Confirm the diagrams. Gaps → `/tech-plan` |
| `tech-approved` | `tech-review` | A fresh subagent checks coverage, packages, licenses, limits and over-engineering. | PASS → `/tasks`. Other result → fix |
| `tasked` | `tasks` | Splits the build order into ≤ 15 tasks. Each task has its EARS ids. | Confirm `tasks.md` |
| `building` | `build` | Builds one task per run. It writes tests named after EARS ids first, then the code. It stops on spec drift. | Review each task |
| `verified` | `verify` | A fresh subagent runs tests and smoke, maps every EARS id to a passing test and finds drift. | PASS → mark `verified` |
| `shipped` | `ship` | Deploys the committed, verified code to the one target. Runs prod smoke and offers a rollback if it fails. | Approve each deploy |
| `operating` | `operate` | Reads logs, MVP success metrics and feedback. Turns them into fix tasks or a scope change. | Select the actions |

### Phases: SDLC for an app, ADLC for an agent

The factory has nine stages and ten stage skills (`architecture` has no stage of its own). They make
three phases. Each phase ends at one human gate and has a maximum of one `/auto` loop.

An `agent` project is a project where an LLM decides part of the behaviour. It uses the ADLC (agent
development life cycle). The ADLC has the same phases as the SDLC, plus evals and guardrails.

| Phase | Skills | SDLC steps | ADLC additions (`type: agent`) | Ends at |
|---|---|---|---|---|
| **1. Plan:** specs, what + how | `factory-start`, `project-brief`, `tech-plan`, `architecture`, `tech-review`, `tasks` · `/auto plan` | requirements, design, design review, planning | guardrails as EARS, evals `E<n>` with thresholds, `## LLM` (model, cost), agent loop + trust boundary, injection review, eval tasks | `tasks.md` confirmed |
| **2. Build:** code + proof | `build`, `verify` · `/auto build` | implementation, testing | eval datasets + runs, evals at threshold, prompt-injection checks | `/verify` PASS and you mark `verified` |
| **3. Run:** release + feedback ↻ | `ship`, `operate` | deployment, operations, maintenance | release = sha + prompts + model, prod eval sample, eval drift, cost per task, latency | Each `/operate` round starts a track below |

Cross-cutting skills (not in a phase): `/auto`, `factory-upgrade`.

### Tracks: the type of work

In every track, the specs change before the code (`FACTORY.md → Phases & tracks`).

| Track | Plan | Build | Run | Guide |
|---|---|---|---|---|
| **New project** | `factory-start` → `project-brief` → `tech-plan` → `architecture` ⇄ `tech-review` → `tasks` | `build` ⇄ `verify` | `ship` → `operate` | 1–7 |
| **New feature** | `project-brief` (update) → if the stack changes: `tech-plan` → `architecture` ⇄ `tech-review` → `tasks` (update) | `build` ⇄ `verify` | `ship` → `operate` | 8 |
| **Bug fix** | `tasks fix "<bug>"` (spec gap → `project-brief` first) | `build T<n>` ⇄ `verify` | `ship` → `operate` | 9 |

**Key ideas**

- **specs/ is the memory.** An agent understands the project from `specs/` only. It does not need chat history.
- **One fact, one place.** BUSINESS = why, PRODUCT = what, tech-overview = how. Link to a fact. Do not copy it.
- **Nothing invented.** A gap gets `TODO:` or `NEEDS CLARIFICATION`. An unverified fact gets `UNVERIFIED`. A fact from the web gets a URL.
- **Small context.** Artifacts are short: bullets, tables and line budgets in `FACTORY.md`. Each
  stage reads only the sections it needs. Thus later stages stay cheap when the project grows.
- **Human gates.** Each stage stops, asks you and tells you the next command. No stage starts the
  next one. The exception is `/auto`: you start it, and it stops at the first question.
- **Spec-driven build.** The specs change before the code. The name of each test starts with the
  EARS id it proves (`F1.2 …`). Thus a `grep` shows the coverage. `/verify` checks code against spec
  and spec against code.
- **Status board.** `specs/README.md` shows the current stage, the artifact statuses and a decision log.
- The skills reply in your language (default: English) and keep replies short.

## Setup (once)

1. **Install the global skills.** `factory-start` runs before a project exists.
   `factory-upgrade` updates existing projects. Thus both skills are in `~/.claude/skills/`, not in
   the `.claude/` folder of the repo. Their sources are `specs/templates/factory-start/` and
   `specs/templates/factory-upgrade/`. Run these commands in the factory folder:
   ```bash
   mkdir -p ~/.claude/skills
   for s in factory-start factory-upgrade; do
     cp -r specs/templates/$s ~/.claude/skills/
     f=~/.claude/skills/$s/SKILL.md
     sed -i.bak "s|^FACTORY_DIR = .*|FACTORY_DIR = $(pwd)|" "$f" && rm "$f.bak"   # GNU and macOS sed
   done
   ```
   `sed` writes the path of this folder into `FACTORY_DIR`. On Windows, run it in WSL or Git Bash.
   To check the result, run `grep FACTORY_DIR ~/.claude/skills/factory-*/SKILL.md`.
   Restart Claude Code. `/factory-start` and `/factory-upgrade` are then available in all folders.
   **Update:** when you change a source folder, run the same commands again.
2. **Create the ideas inbox.** This step is optional. You can also give a file path.
   ```bash
   mkdir -p ~/ideas/inbox
   ```
   To use a different inbox, edit `IDEAS_INBOX` in `~/.claude/skills/factory-start/SKILL.md`.

`factory-start` creates the new project **in the folder where you run Claude Code**. It copies the
last local commit of the factory (`git archive HEAD`). Thus you must commit template changes before
you start a project. In a monorepo, the project becomes part of the monorepo. It does no nested
`git init`, and the first commit contains only the project files.

A new project does not contain the global skills. In a project, start with `/project-brief`.

## Guides

| Task | Guides |
|---|---|
| Build a new project (app or agent) from start to end | 1 (or 2), 3, 4, 5, 6. Use 7 to run the inner loops faster. |
| Add or change a feature | 8 |
| Fix a bug | 9 |

### 1. Start a project from an idea

1. Put an idea into the inbox, for example `~/ideas/inbox/market-scanner.md`:
   ```markdown
   # market scanner
   Binance scanner: abnormal volume + breakout, Telegram alert.
   ```
2. Go to your projects folder (for example `trading-fabric/apps`). Run `claude` and say **"start the
   factory"**, or type `/factory-start`.
3. Confirm the project name. The factory creates `./market-scanner/` and copies the source to
   `specs/sources/`. It fills `specs/IDEA.md` and moves the inbox file to `~/ideas/inbox/done/`.
4. It starts the brief immediately and stops at the brief gate (see guide 3).
5. At the end, it shows the project path, the artifact statuses, the open TODOs and the next command.

Other idea sources: a file path (`.md` `.txt` `.pdf` `.docx`), a claude.ai artifact link, a Google
Doc, a GitHub link, a URL, or plain text in the chat. If the inbox has more than one file, the skill
asks which one to use.

### 2. Start without the inbox

Copy the template manually. Fill `specs/IDEA.md` (Problem, For whom, Must-have, Not doing, Stack,
Source). Then run `/project-brief` in the project.

### 3. Write the brief

`/project-brief` asks only questions that change the product: user, success metric, goal and hard
constraints.

Review `specs/PRODUCT.md`. Each feature has a user story and EARS criteria. Example:
`WHEN volume > 3× 20-period average THE SYSTEM SHALL send a Telegram alert within 60 s`.

The brief also sets the type:
- `app`: a usual product.
- `agent`: an LLM decides part of the behaviour. An agent gets guardrails as EARS criteria and evals
  `E1…` with pass thresholds. Example: `E1 ≥ 90% of 30 order questions → correct status · judge: rule`.

The skill marks each value that it selected itself (a threshold, a format, a formula) as
`(assumed)`. It asks you about each one at the gate. It also asks about the **riskiest assumption**
and its 1-day test in `BUSINESS.md`. This test becomes the first build step.

Fix vague criteria now, because they become your acceptance tests. Then confirm to continue.

### 4. Plan and review the tech

```bash
cd market-scanner && claude
/tech-plan      # you approve stack + architecture, then it writes specs/tech-overview.md + AGENTS.md
/architecture   # Mermaid diagrams of the plan → specs/architecture.md (view in GitHub / IDE preview)
/tech-review    # independent check, adds "## Round N" to specs/tech-review.md
```

- **PASS** → stage `tech-approved`. For each minor issue, you select one of two options:
  - fix: a quick `/tech-plan` revision, with no new round.
  - accept.

  Then run `/tasks` (guide 5).
- Some checks need a person, for example a playtest or real-user feedback. These checks go to
  `## Human checks` in tech-overview. They never become build tasks. `/verify` gives them to you at the end.
- **PASS-with-fixes or FAIL** → run `/tech-plan`. It fixes only the listed issues. Then run
  `/tech-review` again. An issue with the tag `→ PRODUCT` is a spec gap. Fix it with
  `/project-brief` (update) before the next review.
- After 3 rounds, you select one option: accept with known issues, cut scope, or start one more
  review cycle.

### 5. Build (spec-driven)

The spec controls the code. Each task points to EARS criteria. Each criterion gets a test with its
id in the name. The skills do not write code that the spec does not cover.

```bash
/tasks          # specs/tasks.md: build order → tasks, each with EARS ids and files
/build          # next task: tests named F1.2 … first, then code; ticks the task; repeat per task
/build T4       # a specific task
/tasks fix "<bug>"  # bug → fix task with its EARS id (spec gap → /project-brief first), guide 9
/verify         # independent check → specs/verify.md; FAIL adds fix tasks → /build again
```

1. **`/tasks`.** Review `specs/tasks.md` and confirm it. Each EARS id must be in a task header. The
   gate shows the coverage as `N/N`. Example task:
   ```markdown
   - [ ] T3 (step 2 · F1.1, F1.2) Volume spike detector
     - Files: src/detector.ts, test/detector.test.ts
   ```
   T1 is the riskiest-assumption test from `BUSINESS.md → Assumptions`. If there is no riskiest
   assumption, there is no T1 of this type. The last task is the smoke test.
2. **`/build`.** It does one task per run, in order:
   1. It writes the failing tests first, for example `test("F1.2 alerts within 60 s", …)`.
   2. It writes the minimum code.
   3. It runs the test command from `AGENTS.md`.
   4. It ticks the task and stops.

   Review the diff and commit it: one task, one commit. You can start a new session at any time.
   `tasks.md` shows where you are.
3. **`/verify`.** Run it when all tasks are ticked. A fresh subagent does these checks:
   - It maps each EARS id to a passing test.
   - It runs the tests and the smoke test.
   - It looks for drift in two directions: code that is not in the spec, and spec that is not in the code.
   - It gives hostile inputs to the real program: CR/LF, nan, zero or negative values, oversized
     input, bad paths. A traceback, a hang or a silent success is a FAIL.

   For each major issue (on PASS) and each minor issue, you select fix or accept. The skill adds
   `## Round N` to `specs/verify.md`.

Rules during the build:
- **Drift guard.** If a task needs behaviour that is not in `PRODUCT.md`, `/build` stops. It tells
  you to run `/project-brief`. A technical change (a different library, a new endpoint, a schema
  change) goes into `tech-overview.md` first, with a version bump and a decision-log line.
- The skills commit and push only when you ask.
- `/build` also stops in these conditions: the riskiest-assumption test fails, the tests do not pass,
  or a secret is missing.
- `/verify` PASS asks you to mark the project `verified`. The next command is then `/ship`.
- `/verify` FAIL adds fix tasks to `tasks.md`, for example `T9 (fix · F2.1) …` or
  `T10 (fix · drift) …`. Then run `/build` and `/verify`. For a drift fix, `/build` asks you to
  select one option:
  - remove the code.
  - record the change in `tech-overview.md`.
  - treat it as new behaviour.
- A hostile-input blocker that no criterion covers is a spec gap. Run `/project-brief` (add an
  `IF … THEN` criterion) → `/tasks` → `/build` → `/verify`.
- After 3 FAIL rounds, you select one option: continue the fixes, cut scope, or accept with known
  issues. Spec-gap fixes do not reset the round count.

### 6. Ship and operate

```bash
/ship           # asks before it deploys <sha> to the target; prod smoke; offers rollback on failure
/operate        # logs + MVP success metrics + specs/sources/feedback/ → actions you select
```

`/ship`:
- It deploys only committed code. It records the sha, the target and the smoke result in `specs/ship.md`.
- No deploy target (`Deploy: none` in `AGENTS.md`) → ship is `skipped`. The next command is `/operate`.
- Missing deploy keys (Deploy, Prod smoke, Rollback, Logs) → it asks you for them.
- A new target → `/tech-plan`.
- It redeploys only if the code did not change after the last shipped sha. If the code changed, run `/verify` first.
- If a rollback fails, it asks you to select one option: restore manually, take the target offline, or keep it live.
- After a failed deploy or a rollback, it asks for the cause:
  - config: fix the config, then run `/ship`.
  - code: it adds a fix task, then you run `/build`.
  - environment.

`/operate` sorts each error, metric miss and feedback item:
- bug → fix task (`/build` → `/verify` → `/ship`).
- new behaviour → `/project-brief`.
- missed metric → keep, iterate or rethink.

An error that an EARS id specifies (for example, rejected bad input) is `expected` and needs no
action. A crash is never `expected`. A metric that is still in its measurement window shows
⏳ window open.

Put feedback as files into `specs/sources/feedback/`, or paste it in the chat. Run `/operate` again
when new data arrives.

### 7. Auto mode

```bash
/auto plan      # tech-review ⇄ tech-plan revision (+ /architecture if it exists), no gate between rounds
/auto build     # each unticked task in a fresh subagent, then verify ⇄ fix tasks
```

`/auto` stops at the first item that needs you: a PASS gate, round 3, a blocked task, a drift
question, a stack change, or 20 build runs. `FACTORY.md → Auto mode` lists what `/auto` never does.
You review the combined diff at the end, not after each task.

### 8. Add or change a feature (spec-driven)

The spec changes first, then the code. This guide applies at all stages, also after `/ship`.

```bash
/project-brief  # describe the feature: new F<n> + EARS criteria (agent: + guardrails, E<n> evals)
/tech-plan      # only if stack / components / APIs / data model change
/architecture   # only if tech-plan ran
/tech-review    # only if tech-plan ran
/tasks          # update mode: new tasks for the new EARS ids
/build          # per new task (or /auto build)
/verify
/ship
```

1. **`/project-brief`** (update mode) edits only the sections that the change affects. It bumps the
   version (`_vN · date_`), moves removed features to Out of scope and logs the decision. Confirm the
   new criteria. They are the acceptance tests of the feature.
2. **Select the path:**
   - **The tech plan changes** (new library, component, endpoint, storage or external API). The
     skill marks `tech-overview.md` as `outdated`. Run `/tech-plan` → `/architecture` →
     `/tech-review`, then `/tasks`.
   - **Only EARS criteria change** (a new criterion on existing components, or a changed threshold).
     Go directly to `/tasks`.
3. **`/tasks`** (update mode) does these steps:
   - It adds tasks for the new ids.
   - It keeps finished tasks ticked.
   - It unticks tasks whose criteria changed.
   - It strikes through removed tasks.

   If the build already started, the skill first marks `tasks.md` and `verify.md` (with a
   `## Reset`) as `outdated`.
4. **`/build` → `/verify` → `/ship`**, as in guides 5 and 6.

### 9. Fix a bug (spec-driven)

Each fix has the EARS id that it restores. A regression test with that id in its name proves the fix.

```bash
/tasks fix "total is not rounded on the invoice page"
/build T12      # the fix task from /tasks fix: failing test F2.3 … first, then the fix
/verify
/ship
```

1. **`/tasks fix "<bug>"`** finds the EARS lines that match the bug. It asks you to select the case:
   - **The code is wrong.** An id covers the behaviour (`F2.3` says "rounded"). The skill adds
     `- [ ] T12 (fix · bug · F2.3) Round invoice total`. The task is done when a test `F2.3 …`
     fails before the fix and passes after the fix.
   - **Spec gap.** No id covers the behaviour (for example, no criterion says what empty input does).
     The skill writes nothing. Run `/project-brief` to add the criterion, then run `/tasks fix` again.
   - **Not a bug, or out of scope.** The skill writes nothing.
   - **Agent quality bug** (a wrong answer, not a crash). The skill adds `(fix · bug · E<n>)`. You
     give the expected output. It becomes a case in `evals/E<n>.jsonl`. The evals must stay at
     their threshold.
2. **`/build T<n>`** writes the regression test first, then the minimum fix. The drift guard stops
   a fix task that has no EARS id and no `ops` tag.
3. **`/verify` → `/ship`.** A fix task sets verify back to `draft`. Thus `/verify` checks the fix
   again before the deploy.

Other skills also add fix tasks, without `/tasks fix`: `/verify` FAIL, a failed `/ship` with a code
cause, and `/operate` (errors in logs, feedback). For these tasks, go directly to `/build`.

### 10. Upgrade an existing project

Get skill, template and rule updates from the factory repo into a project:

```bash
cd market-scanner && claude
/factory-upgrade
```

- It fetches the factory repo and uses the last commit on its git `origin`. Thus it also gets the
  updates that you pushed from a different computer. You must commit and push local factory changes first.
- It updates skills, templates, `FACTORY.md`, `CLAUDE.md` and the rules in `AGENTS.md` to that commit.
- It does not change your specs, your code or your `README.md`.
- `## Stack & commands` keeps your lines. It only gets missing keys as `TODO`. `/ship` asks you to
  fill the deploy keys.
- `.gitignore` only gets new lines.
- It shows the plan first: the files to add or update, and the extra files. You apply all, or you
  select per file with the diff: take factory, keep mine, or merge.
- An update replaces the edits that you made to factory files in the project. The project git
  history keeps these edits.
- `specs/README.md` gets the new stages and artifact rows. Your statuses and decision log stay.
  Renamed stages:
  - `validated` → `idea`. The next command is `/project-brief`.
  - `done` → `verified`. The next command is `/verify` if verify is not `confirmed`, else `/ship`.
- If the upgrade added a stage that you did not run, it tells you the command. For example, it
  tells you `/tasks` for a project that was already `building`.
- At the end, it offers to commit and asks you to restart Claude Code.

### 11. Use with other agents

- **Cursor** loads `.claude/skills` without changes.
- **Codex** loads only `.agents/skills` and `~/.agents/skills` ([docs](https://learn.chatgpt.com/docs/build-skills), UNVERIFIED link):
  ```bash
  mkdir -p .agents && ln -s ../.claude/skills .agents/skills   # in each project
  mkdir -p ~/.agents/skills && cp -r ~/.claude/skills/factory-{start,upgrade} ~/.agents/skills/   # global skills
  ```
- If an agent has no AskUserQuestion tool or no subagents, the skills ask in plain text and do the
  work one step at a time (`AGENTS.md` → Rules).

## Troubleshooting

| Problem | Fix |
|---|---|
| `Unknown command: /factory-start` or `/factory-upgrade` | The global skill is not installed. Do Setup → step 1, then restart Claude Code. |
| "Set FACTORY_DIR …" | The installed copy still has `<PATH_TO_FACTORY>`. Run the `sed` line from Setup again in the factory folder. |
| "Run Claude Code in your projects folder" | You started it in the factory folder. Go (`cd`) to the folder for the new project. |
| `/factory-upgrade` says "run it inside a project" | You started it in the factory folder. Go (`cd`) to a project folder. |
| Project skills (`/project-brief` …) not found | Start `claude` in the project folder, not in a parent folder or monorepo root. |
| `/ship` opens a pull request and does not deploy | A different `/ship` skill (for example, a Claude Code built-in) has the same name. Check the skill list with `/` and select the project skill. |
| A new project does not have your latest template edits | Commit the edits in the factory first. A new project copies the last commit. |
| "Folder exists and is not empty" | Select a different project name. |
| `project-brief` stops immediately | `IDEA.md` has no Problem or Must-have. Describe the idea. |
| `/architecture` syntax check fails | The check uses `npx @mermaid-js/mermaid-cli`. Install Node.js, or let the skill fix the diagram and check again. |
| The review does not converge | At the 3-round gate, select "cut scope" or "accept with known issues". |
| `/build` does not start | `tasks.md` is missing, not confirmed, or `outdated`. Run `/tasks`. If the plan is `outdated`, run `/tech-plan` and `/tech-review` first. If Stack & commands is still `TODO`, run `/tech-plan`. |
| `/build` stops with "not in the spec" | This is correct behaviour. For a feature, update `PRODUCT.md` with `/project-brief`, then run `/tasks` (update). For a bug, run `/project-brief`, then `/tasks fix "<bug>"` (guide 9). |
| `/tasks fix` stops | `specs/tasks.md` does not exist. Run `/tasks` first. |
| `/verify` does not start | A spec is `outdated` after a scope change. Do guide 8. |
| `/verify` FAIL: EARS id without a test | The test name must start with the id (`F1.2 …` or `test_F1_2_…`). Run `/build` on the new fix task. |
| `/factory-upgrade` does not see a factory change | It uses the git `origin` of the factory. Push the factory commit first. |
| `/ship` does not start | The project is not `verified`, or the code changed after the last shipped sha. Run `/verify`. If Deploy, Prod smoke, Rollback or Logs is `TODO`, `/ship` asks for them (Deploy config). A new target → `/tech-plan`. |
| `/auto` stopped early | This is correct behaviour. `/auto` stops at each question. Answer it, then run `/auto` again. |
| You do not know the current stage | Open `specs/README.md`. It shows the stage, the statuses and the decision log. |

## Layout

```
AGENTS.md            rules for agents + Stack & commands
CLAUDE.md            @AGENTS.md
FACTORY.md           phases, tracks, stage → command → input → output → gate (source of truth)
.gitignore           secrets (.env), deps, local DBs
.claude/skills/      project-brief, tech-plan, architecture, tech-review, tasks, build, verify,
                     ship, operate (project stages), auto (inner loops)
specs/README.md      project index: stage, artifact statuses, decision log
specs/IDEA.md        the idea (template)
specs/templates/     BUSINESS, PRODUCT, tech-overview, architecture, tasks, verify, ship, operate
specs/templates/factory-start/   source of the global entry skill (install → ~/.claude/skills/)
specs/templates/factory-upgrade/ source of the global upgrade skill (install → ~/.claude/skills/)
```
