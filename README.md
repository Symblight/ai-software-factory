# spec-factory

spec-factory is a small spec-driven "software factory". It turns a raw idea into a small project
with a brief, a tech plan and a review (MVP in ≤ 1 week). Then it builds the project task by task
from the spec and checks that the code matches the spec.

It runs in Claude Code as a set of [Agent Skills](https://agentskills.io). Each skill is a plain
`SKILL.md` file. There are no orchestrator scripts and no CI. There is one hook: it runs the tests
when the code changed and blocks a stop on red tests. The factory has fourteen skills and keeps all
project knowledge as markdown files in `specs/`.

## How the factory works

```
idea ──factory-start──▶ IDEA.md
     ──discovery──────▶ sources/discovery.md  optional business interview, no tech decisions → IDEA.md
     ──brief──────────▶ BUSINESS.md (why) + PRODUCT.md (what, EARS criteria)
     ──tech-plan──────▶ tech-overview.md  (how + security + build order) + architecture.md (Mermaid diagrams of the plan)
     ──tech-review────▶ tech-review.md    independent reviewer; ↻ tech-plan, max 2 rounds per cycle
     ──backlog────────▶ tasks.md          build order → traced tasks (task ↔ EARS ids)
     ──build──────────▶ code + tests      one task per run, test first, task review, drift guard
     ──verify─────────▶ verify.md         independent check: EARS ↔ tests, smoke, drift, security; ↻ build
     ──deploy─────────▶ deploy.md         deploy (asked first), prod smoke, rollback
     ──operate────────▶ operate.md        logs + metrics + feedback → fix tasks / scope change; ↻
     /auto plan | build runs an inner loop (↻) until PASS, the round limit or the first open decision
     size: small (app, ≤ 3 features, no network) skips tech-review and the diagrams
```

| Stage | Skill | What the skill does | What you decide |
|---|---|---|---|
| `idea` | `factory-start` | Reads the idea (file, inbox, link or text). Creates the project folder, saves the source and fills `IDEA.md`. `factory-start init` only adds the template; the idea comes later (guide 2). | The project name and the location: a new folder or the current folder |
| `idea` | `discovery` (optional) | Asks about the business side only: problem, users, value, success metric, constraints, riskiest assumption. Saves the answers in `specs/sources/discovery.md` and fills `IDEA.md`. | Your answers |
| `briefed` | `brief` | Fills an empty `IDEA.md` from the files in `specs/sources/`. Asks ≤ 5 questions. Writes BUSINESS (why, riskiest assumption) and PRODUCT (features + testable criteria). Sets the type and the size. Checks the criteria before the gate. | Confirm `PRODUCT.md` |
| `tech-planned` | `tech-plan` | Asks you for the stack choices (language, storage, data access, architecture) and saves them in `specs/stack.yml`. Finds the versions in current docs. Writes components, APIs, data model, security, ADRs and build order. Then draws the plan as Mermaid diagrams in `architecture.md` and checks the diagram syntax. | Approve the stack and architecture before it writes files |
| `tech-approved` | `tech-review` | A fresh subagent checks coverage, packages, licenses, limits, over-engineering, security and the diagrams. | PASS → `/backlog`. Other result → fix. A `small` project skips this stage |
| `tasked` | `backlog` | Splits the build order into ≤ 15 tasks. Each task has its EARS ids. Agent: writes 5 seed eval cases for each `E<n>`. | Where the task board is: local or GitHub Projects (asked one time). Agent: confirm the seed cases |
| `building` | `build` | Builds one task per run. It writes tests named after EARS ids first, then the code. A fresh subagent reviews the task. It stops on spec drift. | Nothing, unless the build stops with a question |
| `verified` | `verify` | A fresh subagent runs tests, smoke and the dependency audit, maps every EARS id to a passing test, finds drift and committed secrets, and tries each protected interface without credentials. | Fix or accept each issue. A PASS with no open issue sets `verified` |
| `deployed` | `deploy` | Deploys the committed, verified code to the one target. Runs prod smoke and offers a rollback if it fails. Records the changes and adds a local tag `deploy-<N>`. | Approve each deploy |
| `operating` | `operate` | Reads logs, MVP success metrics, feedback and the dependency audit. Turns them into a rollback, fix tasks or a scope change. | Select the actions |

### Phases: SDLC for an app, ADLC for an agent

The factory has nine stages and nine stage skills. They make three phases. A phase has a maximum of
one `/auto` loop. There are three hard gates: you confirm `PRODUCT.md`, you approve the stack and
architecture, and you approve each deploy. The other stages ask only when a decision is open.

An `agent` project is a project where an LLM decides part of the behaviour. It uses the ADLC (agent
development life cycle). The ADLC has the same stages as the SDLC, plus evals and guardrails. Security,
data migration, the release tag and maintenance are the same steps for the two types.

| Phase | Skills | SDLC steps | ADLC additions (`type: agent`) | Ends at |
|---|---|---|---|---|
| **1. Plan:** specs, what + how | `factory-start`, `discovery` (optional), `brief`, `tech-plan`, `tech-review`, `backlog` · `/auto plan` | requirements (access criteria, screens for a UI, spec check), design + diagrams, threat model, data migration, design review, planning | guardrails as EARS, evals `E<n>` with thresholds, spend + latency limits, `## LLM` (model + fallback, cost), agent loop + trust boundary, injection review, seed eval cases you approve | `tasks.md` confirmed |
| **2. Build:** code + proof | `build`, `verify` · `/auto build` | implementation, e2e and property tests, task review, dependency audit, secret and access checks | datasets grown from the seed cases, hold-out and red-team sets from an independent agent, model-judge agreement on ≥ 20 cases you label, baseline (model against fallback), evals at threshold, red-team set at 100%, cost and latency checks | `/verify` PASS with no open issue |
| **3. Run:** release + feedback ↻ | `deploy`, `operate` | deployment (migration, tag `deploy-<N>`, changes), operations (alert, rollback first), maintenance (CVE audit) | release = sha + prompts + model, optional canary, prod eval sample, eval sample in each operate round, cost per task, latency, model retirement | Each `/operate` round starts a track below |

Cross-cutting skills (not in a phase): `/auto`, `factory-upgrade`, `board` (`/board`: tasks as a
Todo / In progress / Testing / Ready table; `/backlog` asks where the board is: local, or with a
one-way mirror to GitHub Projects),
`architecture` (`/architecture`: draw the diagrams again or show them).

### Tracks: the type of work

In every track, the specs change before the code (`FACTORY.md → Phases & tracks`).

| Track | Plan | Build | Run | Guide |
|---|---|---|---|---|
| **New project** | `factory-start` → `brief` → `tech-plan` ⇄ `tech-review` → `backlog` | `build` ⇄ `verify` | `deploy` → `operate` | 1–7 |
| **New feature** | `brief` (update) → if the stack changes: `tech-plan` ⇄ `tech-review` → `backlog` (update) | `build` ⇄ `verify` | `deploy` → `operate` | 8 |
| **Bug fix** | `backlog fix "<bug>"` (spec gap → `brief` first) | `build T<n>` ⇄ `verify` | `deploy` → `operate` | 9 |
| **Small project** (`size: small`) | `brief` → `tech-plan` (short plan, stack gate only) → `backlog`. No `tech-review`, no diagrams | `build` ⇄ `verify` (max 2 rounds) | `deploy` → `operate` | 1–7 |

`/brief` sets `size: small` for an app with ≤ 3 features that has no network access and stores no
data of other people. You can change the size at the brief gate.

**Key ideas**

- **specs/ is the memory.** An agent understands the project from `specs/` only. It does not need chat history.
- **One fact, one place.** BUSINESS = why, PRODUCT = what, tech-overview = how. Link to a fact. Do not copy it.
- **Nothing invented.** A gap gets `TODO:` or `NEEDS CLARIFICATION`. An unverified fact gets `UNVERIFIED`. A fact from the web gets a URL.
- **Small context.** Artifacts are short: bullets, tables and line budgets in `FACTORY.md`. Each
  stage reads only the sections it needs. Thus later stages stay cheap when the project grows.
- **Human gates.** Three gates always ask you: `PRODUCT.md`, the stack and architecture, and each
  deploy. The other stages show a report and the next command, and ask only when a decision is
  open. No stage starts the next one. The exception is `/auto`: you start it, and it stops at the
  first open decision.
- **Independent checks.** A fresh subagent does the tech review, the review of each task and the
  final verify. It gets the specs and the code, not the chat.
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

`factory-start` creates the new project in a new subfolder of the folder where you run Claude Code,
or **in that folder itself** (guide 1). It copies the
last local commit of the factory (`git archive HEAD`). Thus you must commit template changes before
you start a project. In a monorepo, the project becomes part of the monorepo. It does no nested
`git init`, and the first commit contains only the project files.

A new project does not contain the global skills. In a project, start with `/brief`.

## Guides

| Task | Guides |
|---|---|
| Build a new project (app or agent) from start to end | 1 (or 2), 3, 4, 5, 6. Use 7 to run the inner loops faster. |
| Add the factory to a folder that already has files | 2, then 3, 4, 5, 6 |
| Find the business requirements before you have an idea file | 2, then `/discovery` in 3 |
| Select the stack: language, database, architecture, containers | 4 |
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

**To use the current folder, not a new subfolder:** add `.` to the command, or say "here". You can
also select "this folder" when the factory asks for the name.
```
/factory-start . ~/ideas/market-scanner.md
```
The folder can have files. The factory then adds only the files that are missing (see the table in
guide 2) and makes no commit.

Other idea sources: a file path (`.md` `.txt` `.pdf` `.docx`), a claude.ai artifact link, a Google
Doc, a GitHub link, a URL, or plain text in the chat. If the inbox has more than one file, the skill
asks which one to use.

### 2. Start with the template only (starter kit)

Use this guide when the idea is not ready, or when the folder already has files.

1. Go to your projects folder and run `claude`. Then type one of these commands:
   ```
   /factory-start init my-project     # a new folder ./my-project/
   /factory-start init .              # the current folder, which can have files
   ```
2. The factory adds the template: `specs/`, `.claude/`, `FACTORY.md`, `AGENTS.md`, `CLAUDE.md`. It
   does not read an idea and it does not start the brief.
3. Put the idea file into `specs/sources/` (`.md` `.txt` `.pdf` `.docx`; more than one file is
   possible). As an alternative, fill `specs/IDEA.md` manually (Problem, For whom, Must-have, Not
   doing, Stack, Source).
   If you have no idea file, or the idea is not clear, use `/discovery` (guide 3).
4. Run `claude` in the project folder and type `/brief`. If `IDEA.md` is empty, the brief fills it
   from the files in `specs/sources/`. Then it continues as in guide 3.

In a folder that already has files, the factory adds only the files that are missing. This is the
same for `/factory-start . <idea>` (guide 1):

| The folder already has | What the factory does |
|---|---|
| `specs/README.md` | Stops. The folder is a factory project. Use `/factory-upgrade`. |
| `README.md`, code and other files | Keeps them. |
| `.gitignore` | Adds the lines that are missing. |
| `CLAUDE.md` | Adds the line `@AGENTS.md`. |
| `AGENTS.md`, `.claude/settings.json` | Asks you: merge or stop. |

In a new folder, the factory makes the first commit. In a folder that already has files, it makes
no commit. Examine the added files and commit them.

### 3. Write the brief

**Optional: discovery first.** Use `/discovery` when you have no idea file, or when the idea is not
clear. It is an interview about the business side only. It makes no technical decisions: the
language, the storage and the architecture are topics of `/tech-plan` (guide 4).

```
/discovery      # asks only the topics that the idea files do not answer
/brief
```

- Topics: problem, user, how users solve the problem today, value, must-haves, what is out of the
  MVP, success metric, goal, constraints, riskiest assumption.
- Each question has options and a Recommended option. You can also type your own answer.
- Result: `specs/sources/discovery.md` with your answers, and a filled `specs/IDEA.md`.
- `/brief` reads the answers and does not ask the same questions again.
- You can stop and run `/discovery` again later. It continues with the open topics.

**The brief.** `/brief` asks only questions that change the product: user, success metric, goal and
hard constraints.

Review `specs/PRODUCT.md`. Each feature has a user story and EARS criteria. Example:
`WHEN volume > 3× 20-period average THE SYSTEM SHALL send a Telegram alert within 60 s`.

The brief also sets the type:
- `app`: a usual product.
- `agent`: an LLM decides part of the behaviour. An agent gets guardrails as EARS criteria and evals
  `E1…` with pass thresholds. Example: `E1 ≥ 90% of 30 order questions → correct status · judge: rule`.

The brief also sets the size (`small` or `standard`, see Tracks).

Before the gate, the skill checks the criteria: each one is testable, no two criteria contradict or
repeat, and each feature has a criterion for bad input. A missing error criterion is added as
`(assumed)`.

The skill marks each value that it selected itself (a threshold, a format, a formula) as
`(assumed)`. At the gate it shows all of them in one numbered list. You accept all, or you give the
numbers to change. It also asks about the **riskiest assumption** and its 1-day test in
`BUSINESS.md`. This test becomes the first build step.

Fix vague criteria now, because they become your acceptance tests. Then confirm to continue.

### 4. Plan and review the tech

```bash
cd market-scanner && claude
/tech-plan      # you approve stack + architecture, then it writes specs/tech-overview.md, AGENTS.md
                # and the Mermaid diagrams in specs/architecture.md (view in GitHub / IDE preview)
/tech-review    # independent check, adds "## Round N" to specs/tech-review.md
```

A `small` project has no `/tech-review` and no diagrams. `/tech-plan` asks only about the language,
the storage and the stack, then the next command is `/backlog`.

**Stack choices.** Before the gate, `/tech-plan` asks one question for each open stack choice. Each
question has a Recommended option. The answers go into `specs/stack.yml`:

| Key | Options | Example of the question |
|---|---|---|
| `interface` | `cli`, `web`, `api`, `bot`, `service`, `library` | Usually known from `PRODUCT.md`, not asked |
| `language` | `ts`, `js-jsdoc`, `python`, `go`, `rust`, other | CLI: TypeScript, Python, Go or Rust? |
| `storage` | `none`, `files`, `sqlite`, `postgres`, other | Does the product need a database? |
| `data_access` | `none`, `raw-sql`, `query-builder`, `orm` | How does the code talk to the database? |
| `architecture` | `single-module`, `layered`, `hexagonal` | How is the code split into layers? |
| `distribution` | `none`, `registry`, `binary`, `server` | How do users get the product? |
| `configs` | `none`, or a list of `lint`, `format`, `editorconfig` | Which config files does `/build` create? |
| `containers` | `none`, `dockerfile`, `compose` | Not asked. The default is `none` |

- To skip the questions, copy the template and fill it before `/tech-plan`:
  `cp specs/templates/stack.yml specs/stack.yml`. A key with a value is not asked. A key with `auto`
  gets the Recommended option.
- **Containers** are made only on your request. Set `containers: dockerfile` or `containers: compose`
  in `specs/stack.yml`, or tell `/tech-plan` that you want containers. `compose` gives one
  `compose.yaml` with the app and the storage for a local run.
- The config files and the container files are a `Scaffold` task. It is the first task that `/build`
  makes. The factory makes no CI workflows.
- To change a choice later, edit `specs/stack.yml` and run `/tech-plan` again.

- **PASS** → stage `tech-approved`. For each minor issue, you select one of two options:
  - fix: a quick `/tech-plan` revision, with no new round.
  - accept.

  Then run `/backlog` (guide 5).
- Some checks need a person, for example a playtest or real-user feedback. These checks go to
  `## Human checks` in tech-overview. They never become build tasks. `/verify` gives them to you at
  the end. They do not block a deploy.
- **PASS-with-fixes or FAIL** → run `/tech-plan`. It fixes only the listed issues. Then run
  `/tech-review` again. An issue with the tag `→ PRODUCT` is a spec gap. Fix it with
  `/brief` (update) before the next review.
- Each issue names the section and its evidence (a spec id or a URL). Round 2 only checks the
  issues of round 1.
- After 2 rounds, you select one option: accept with known issues, cut scope, or start one more
  review cycle.

### 5. Build (spec-driven)

The spec controls the code. Each task points to EARS criteria. Each criterion gets a test with its
id in the name. The skills do not write code that the spec does not cover.

```bash
/backlog        # specs/tasks.md: build order → tasks, each with EARS ids and files
/build          # next task: tests named F1.2 … first, then code; ticks the task; repeat per task
/build T4       # a specific task
/backlog fix "<bug>"  # bug → fix task with its EARS id (spec gap → /brief first), guide 9
/backlog gap    # adds tasks for EARS ids that have no task or no test; changes no existing task
/verify         # independent check → specs/verify.md; FAIL adds fix tasks → /build again
```

1. **`/backlog`.** Review `specs/tasks.md`. Each EARS id must be in a task header. The gate shows the
   coverage as `N/N`. An app with full coverage needs no confirmation. For an agent, you confirm
   the seed eval cases. Example task:
   ```markdown
   - [ ] T3 (step 2 · F1.1, F1.2) Volume spike detector
     - Files: src/detector.ts, test/detector.test.ts
   ```
   T1 is the riskiest-assumption test from `BUSINESS.md → Assumptions`. If there is no riskiest
   assumption, there is no T1 of this type. The last task is the smoke test.

   **Task board.** The board is mandatory. `specs/tasks.md` holds the task statuses, and `/board`
   shows them as a kanban table: Todo, In progress, Testing, Ready. The first `/backlog` asks where
   the board is. You cannot skip this question:
   - **local**: `specs/tasks.md` and `/board` in the terminal.
   - **GitHub Projects**: the same board, copied one way to a GitHub project after each stage that
     changes a task. You select the project. `gh` must have the `project` scope
     (`gh auth refresh -s project`).

   The answer is the `Board:` line in `AGENTS.md`. To change it, edit that line.
2. **`/build`.** It does one task per run, in order:
   1. It writes the failing tests first, for example `test("F1.2 alerts within 60 s", …)`. The
      report shows the failing line of each new test (`Red first`).
   2. It writes the minimum code.
   3. It runs the test command from `AGENTS.md`. If one test is still red after 3 attempts, it
      stops and asks you.
   4. A fresh subagent reviews the task: first against the spec, then for code quality. An
      unhandled error at a new input is always fixed in the same task. A `small` project has no
      task review.
   5. It ticks the task and stops. It can add one line to `## Notes` in `tasks.md`: a code fact
      that the next tasks need (max 10 lines in total).

   Each feature gets one e2e test (`F1 e2e …`) that starts the real program. A feature with a
   wide input class (a parser, a sort, a sum) also gets one property test with generated inputs.

   Review the diff and commit it: one task, one commit. You can start a new session at any time.
   `tasks.md` shows where you are.
3. **`/verify`.** Run it when all tasks are ticked. A fresh subagent does these checks:
   - It maps each EARS id to a passing test.
   - It runs the tests and the smoke test.
   - It looks for drift in two directions: code that is not in the spec, and spec that is not in the code.
   - It gives hostile inputs to the real program: CR/LF, nan, zero or negative values, oversized
     input, bad paths. A traceback, a hang or a silent success is a FAIL. This sweep runs in
     round 1 only and uses only the listed input classes. Later rounds check the earlier failures.
   - It runs the dependency audit and looks for committed secrets and open access.

   For each major issue (on PASS) and each minor issue, you select fix or accept. The skill adds
   `## Round N` to `specs/verify.md`.

Rules during the build:
- **Drift guard.** If a task needs behaviour that is not in `PRODUCT.md`, `/build` stops. It tells
  you to run `/brief`. A technical change (a different library, a new endpoint, a schema
  change) goes into `tech-overview.md` first, with a version bump and a decision-log line.
- The skills commit and push only when you ask.
- `/build` also stops in these conditions: the riskiest-assumption test fails, the tests do not pass,
  or a secret is missing.
- `/verify` PASS with no open issue sets the project to `verified`. The next command is then
  `/deploy`. Open human checks stay in `specs/README.md`, and `/deploy` shows them again.
- `/verify` FAIL adds fix tasks to `tasks.md`, for example `T9 (fix · F2.1) …` or
  `T10 (fix · drift) …`. Then run `/build` and `/verify`. For a drift fix, `/build` asks you to
  select one option:
  - remove the code.
  - record the change in `tech-overview.md`.
  - treat it as new behaviour.
- A hostile-input blocker that no criterion covers is a spec gap. Run `/brief` (add an
  `IF … THEN` criterion) → `/backlog` → `/build` → `/verify`.
- After 3 FAIL rounds (2 for a `small` project), you select one option: continue the fixes, cut scope, or accept with known
  issues. Spec-gap fixes do not reset the round count.

### 6. Deploy and operate

```bash
/deploy           # asks before it deploys <sha> to the target; prod smoke; offers rollback on failure
/operate        # logs + MVP success metrics + specs/sources/feedback/ → actions you select
```

`/deploy`:
- It always asks before a deploy, and it gives no recommended answer.
- It deploys only committed code. It records the sha, the target and the smoke result in `specs/deploy.md`.
- No deploy target (`Deploy: none` in `AGENTS.md`) → deploy is `skipped`. The next command is `/operate`.
- Missing deploy keys (Deploy, Prod smoke, Rollback, Logs) → it asks you for them.
- A new target → `/tech-plan`.
- It redeploys only if the code did not change after the last deployed sha. If the code changed, run `/verify` first.
- If a rollback fails, it asks you to select one option: restore manually, take the target offline, or keep it live.
- After a failed deploy or a rollback, it asks for the cause:
  - config: fix the config, then run `/deploy`.
  - code: it adds a fix task, then you run `/build`.
  - environment.

`/operate` sorts each error, metric miss and feedback item:
- bug → fix task (`/build` → `/verify` → `/deploy`).
- new behaviour → `/brief`.
- missed metric → keep, iterate or rethink.

An error that an EARS id specifies (for example, rejected bad input) is `expected` and needs no
action. A crash is never `expected`. A metric that is still in its measurement window shows
⏳ window open.

Put feedback as files into `specs/sources/feedback/`, or paste it in the chat. Run `/operate` again
when new data arrives. `specs/README.md` shows the date of the next operate round. Each stage tells
you when that date is in the past.

### 7. Auto mode

```bash
/auto plan      # tech-review ⇄ tech-plan revision (draws the diagrams again), no gate between rounds
/auto build     # each unticked task in a fresh subagent, then verify ⇄ fix tasks
```

`/auto` stops at the first item that needs you: a PASS gate, the round limit, a spec gap, a blocked
task, a drift question, a stack change, or 20 build runs. Minor issues of a FAIL round wait until
that stop. `FACTORY.md → Auto mode` lists what `/auto` never does.

`/auto build` works on a local branch `auto/<date>`. After each task it runs the tests and the task
review itself, then it ticks and commits the task. If a builder needs a spec fact, the main thread
answers one time with a quote from `specs/`. If there is no such line, the run stops. It also commits each verify round. It never pushes and
never merges. You review the branch at the end and merge it yourself.

### 8. Add or change a feature (spec-driven)

The spec changes first, then the code. This guide applies at all stages, also after `/deploy`.

```bash
/brief  # describe the feature: new F<n> + EARS criteria (agent: + guardrails, E<n> evals)
/tech-plan      # only if stack / components / APIs / data model change
/tech-review    # only if tech-plan ran
/backlog        # update mode: new tasks for the new EARS ids
/build          # per new task (or /auto build)
/verify
/deploy
```

1. **`/brief`** (update mode) edits only the sections that the change affects. It bumps the
   version (`_vN · date_`), moves removed features to Out of scope and logs the decision. Confirm the
   new criteria. They are the acceptance tests of the feature.
2. **Select the path:**
   - **The tech plan changes** (new library, component, endpoint, storage or external API). The
     skill marks `tech-overview.md` as `outdated`. Run `/tech-plan` → `/tech-review`, then `/backlog`.
   - **Only EARS criteria change** (a new criterion on existing components, or a changed threshold).
     Go directly to `/backlog`.
3. **`/backlog`** (update mode) does these steps:
   - It adds tasks for the new ids.
   - It keeps finished tasks ticked.
   - It unticks tasks whose criteria changed.
   - It strikes through removed tasks.

   If the build already started, the skill first marks `tasks.md` and `verify.md` (with a
   `## Reset`) as `outdated`.

   A scope change after the MVP is verified gets one record in `specs/changes.md`: the reason, the
   added, changed and removed ids, the tasks and the release. `/brief` opens the record, `/backlog`
   adds the tasks and `/deploy` closes it. `PRODUCT.md` stays the only current spec.
4. **`/build` → `/verify` → `/deploy`**, as in guides 5 and 6.

### 9. Fix a bug (spec-driven)

Each fix has the EARS id that it restores. A regression test with that id in its name proves the fix.

```bash
/backlog fix "total is not rounded on the invoice page"
/build T12      # the fix task from /backlog fix: failing test F2.3 … first, then the fix
/verify
/deploy
```

1. **`/backlog fix "<bug>"`** finds the EARS lines that match the bug. It asks you to select the case:
   - **The code is wrong.** An id covers the behaviour (`F2.3` says "rounded"). The skill adds
     `- [ ] T12 (fix · bug · F2.3) Round invoice total`. The task is done when a test `F2.3 …`
     fails before the fix and passes after the fix.
   - **Spec gap.** No id covers the behaviour (for example, no criterion says what empty input does).
     The skill writes nothing. Run `/brief` to add the criterion, then run `/backlog fix` again.
   - **Not a bug, or out of scope.** The skill writes nothing.
   - **Agent quality bug** (a wrong answer, not a crash). The skill adds `(fix · bug · E<n>)`. You
     give the expected output. It becomes a case in `evals/E<n>.jsonl`. The evals must stay at
     their threshold.
2. **`/build T<n>`** writes the regression test first, then the minimum fix. The drift guard stops
   a fix task that has no EARS id and no `ops` tag.
3. **`/verify` → `/deploy`.** A fix task sets verify back to `draft`. Thus `/verify` checks the fix
   again before the deploy.

Other skills also add fix tasks, without `/backlog fix`: `/verify` FAIL, a failed `/deploy` with a code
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
- `## Stack & commands` keeps your lines. It only gets missing keys as `TODO`. `/deploy` asks you to
  fill the deploy keys.
- `.gitignore` only gets new lines.
- It shows the plan first: the files to add or update, and the extra files. You apply all, or you
  select per file with the diff: take factory, keep mine, or merge.
- An update replaces the edits that you made to factory files in the project. The project git
  history keeps these edits.
- `specs/README.md` gets the new stages and artifact rows. Your statuses and decision log stay.
  Renamed stages:
  - `validated` → `idea`. The next command is `/brief`.
  - `done` → `verified`. The next command is `/verify` if verify is not `confirmed`, else `/deploy`.
  - `shipped` → `deployed`. `specs/ship.md` becomes `specs/deploy.md`, with its rounds and status.
- Renamed commands:
  - `/project-brief` → `/brief`.
  - `/tasks` → `/backlog`. The file `specs/tasks.md` keeps its name.

  The upgrade shows the folder of the old skill as an extra file. Select delete. If you keep the
  folder, the project has the old command and the new command.
- If the upgrade added a stage that you did not run, it tells you the command. For example, it
  tells you `/backlog` for a project that was already `building`.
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
| `/tasks` or `/project-brief` is not found, or `/tasks` shows background tasks | The commands have new names: `/backlog` and `/brief`. Claude Code has its own `/tasks` command. |
| Project skills (`/brief` …) not found | Start `claude` in the project folder, not in a parent folder or monorepo root. |
| A new project does not have your latest template edits | Commit the edits in the factory first. A new project copies the last commit. |
| "Folder exists and is not empty" | Select a different project name. |
| `brief` stops immediately | `IDEA.md` has no Problem or Must-have, and `specs/sources/` has no idea file. Put the idea file into `specs/sources/`, or describe the idea. |
| `factory-start` makes a subfolder, but you want the current folder | Add `.` to the command: `/factory-start . <idea>` or `/factory-start init .` |
| The diagram syntax check fails (`/tech-plan`, `/architecture`) | The check uses `npx --no-install @mermaid-js/mermaid-cli`. It never installs the package. If the package is not installed, the skill marks the diagrams `render UNVERIFIED`. Install Node.js and the package to get the check, or let the skill fix the diagram and check again. |
| The review does not converge | At the round-limit gate, select "cut scope" or "accept with known issues". |
| Claude Code does not stop and reports failed tests | This is the hook `.claude/hooks/test-on-stop.sh`. It runs the `Test` command from `AGENTS.md` when code changed. Fix the code. The hook blocks a stop only one time. |
| `/build` does not start | `tasks.md` is missing, not confirmed, or `outdated`. Run `/backlog`. If the plan is `outdated`, run `/tech-plan` and `/tech-review` first. If Stack & commands is still `TODO`, run `/tech-plan`. |
| `/build` stops with "not in the spec" | This is correct behaviour. For a feature, update `PRODUCT.md` with `/brief`, then run `/backlog` (update). For a bug, run `/brief`, then `/backlog fix "<bug>"` (guide 9). |
| `/backlog fix` stops | `specs/tasks.md` does not exist. Run `/backlog` first. |
| `/verify` does not start | A spec is `outdated` after a scope change. Do guide 8. |
| `/verify` FAIL: EARS id without a test | The test name must start with the id (`F1.2 …` or `test_F1_2_…`). Run `/build` on the new fix task. |
| `/factory-upgrade` does not see a factory change | It uses the git `origin` of the factory. Push the factory commit first. |
| `/deploy` does not start | The project is not `verified`, or the code changed after the last deployed sha. Run `/verify`. If Deploy, Prod smoke, Rollback or Logs is `TODO`, `/deploy` asks for them (Deploy config). A new target → `/tech-plan`. |
| `/auto` stopped early | This is correct behaviour. `/auto` stops at each open decision. Answer it, then run `/auto` again. It uses the same `auto/…` branch. |
| You do not know the current stage | Open `specs/README.md`. It shows the stage, the statuses and the decision log. |

## Layout

```
AGENTS.md            rules for agents + Stack & commands
CLAUDE.md            @AGENTS.md
FACTORY.md           phases, tracks, stage → command → input → output → gate (source of truth)
.gitignore           secrets (.env), deps, local DBs
.claude/skills/      discovery (optional), brief, tech-plan, tech-review, backlog, build, verify,
                     deploy, operate (project stages), auto (inner loops), architecture (diagrams), board (task table)
                     subagent briefs: verify/brief.md, tech-review/brief.md, build/review.md
.claude/hooks/       test-on-stop.sh — the one hook (runs the tests on stop)
.claude/settings.json  registers the hook
specs/README.md      project index: stage, artifact statuses, decision log
specs/IDEA.md        the idea (template)
specs/sources/       idea files and feedback (originals; created by factory-start)
specs/templates/     BUSINESS, PRODUCT, tech-overview, architecture, tasks, verify, deploy, operate,
                     stack.yml (stack choices → specs/stack.yml, the input of /tech-plan)
specs/templates/factory-start/   source of the global entry skill (install → ~/.claude/skills/)
specs/templates/factory-upgrade/ source of the global upgrade skill (install → ~/.claude/skills/)
```
