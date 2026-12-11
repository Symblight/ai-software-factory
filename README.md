# spec-factory

spec-factory is a small spec-driven "software factory". It turns a raw idea into a small project
with a brief, a tech plan and a review (MVP in ≤ 1 week). Then it builds the project task by task
from the spec and checks that the code matches the spec.

It runs in Claude Code as a set of [Agent Skills](https://agentskills.io). Each skill is a plain
`SKILL.md` file. There are no orchestrator scripts and no CI: you run each stage. The flow (stages,
transitions, gates) is one file, `blueprint.json`. A hook checks each stage command against it,
records your approvals of the hard gates and writes each transition to a journal. A second hook
runs the tests when the code changed and blocks a stop on red tests. The factory keeps all project
knowledge as markdown files in `specs/`.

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
     size: small skips the diagrams
```

The diagram shows the usual path. The full flow is in `blueprint.json`: each stage, each transition
with its condition and each gate. It is the only place for these rules. If this
README and the blueprint disagree, the blueprint is correct.

| Stage | Skill | What the skill does | What you decide |
|---|---|---|---|
| `idea` | `factory-start` | Reads the idea (file, inbox, link or text). Creates the project folder, saves the source and fills `IDEA.md`. `factory-start init` only adds the template. The idea comes later (guide 2). | The project name and the location: a new folder or the current folder |
| `idea` | `discovery` (optional) | Asks about the business side only: problem, users, value, success metric, constraints, riskiest assumption. Saves the answers in `specs/sources/discovery.md` and fills `IDEA.md`. | Your answers |
| `briefed` | `brief` | Fills an empty `IDEA.md` from the files in `specs/sources/`. Asks ≤ 5 questions. Writes BUSINESS (why, riskiest assumption) and PRODUCT (features + testable criteria). Sets the type and the size. Checks the criteria before the gate. | Confirm `PRODUCT.md` |
| `tech-planned` | `tech-plan` | Asks you for the stack choices (language, storage, data access, architecture) and saves them in `specs/stack.yml`. Finds the versions in current docs. Writes components, APIs, data model, security, ADRs and build order. Then draws the plan as Mermaid diagrams in `architecture.md` and checks the diagram syntax. | Approve the stack and architecture |
| `tech-approved` | `tech-review` | A fresh subagent checks coverage, packages, licenses, limits, over-engineering, security and the diagrams. | Fix or accept each issue. The next stage: `stages.tech-review.to` in `blueprint.json` |
| `tasked` | `backlog` | Splits the build order into ≤ 15 tasks. Each task has its EARS ids. Agent: writes 5 seed eval cases for each `E<n>`. | Where the task board is: local or GitHub Projects (asked one time). Agent: confirm the seed cases |
| `building` | `build` | Builds one task per run. It writes tests named after EARS ids first, then the code. A fresh subagent reviews the task. It stops on spec drift. | Nothing, unless the build stops with a question |
| `verified` | `verify` | A fresh subagent runs tests, smoke and the dependency audit. It maps every EARS id to a passing test and finds drift and committed secrets. It tries each protected interface without credentials. | Fix or accept each issue |
| `deployed` | `deploy` | Deploys the committed, verified code to the one target. Runs prod smoke and offers a rollback if it fails. Records the changes and adds a local tag `deploy-<N>`. | Approve each deploy |
| `operating` | `operate` | Reads logs, MVP success metrics, feedback and the dependency audit. Converts them to a rollback, fix tasks or a scope change. | Select the actions |

### Phases: SDLC for an app, ADLC for an agent

The factory has nine stages and nine stage skills. They make three phases.
There are three hard gates: you confirm `PRODUCT.md`, you approve the stack and
architecture, and you approve each deploy. The other stages ask only when a decision is open.

An `agent` project is a project where an LLM decides part of the behaviour. It uses the ADLC (agent
development life cycle). The ADLC has the same stages as the SDLC, plus evals and guardrails. Security,
data migration, the release tag and maintenance are the same steps for the two types.

| Phase | Skills | SDLC steps | ADLC additions (`type: agent`) | Ends at |
|---|---|---|---|---|
| **1. Plan:** specs, what + how | `factory-start`, `discovery` (optional), `brief`, `tech-plan`, `tech-review`, `backlog` | requirements (access criteria, screens for a UI, spec check), design + diagrams, threat model, data migration, design review, planning | guardrails as EARS, evals `E<n>` with thresholds, spend + latency limits, `## LLM` (model + fallback, cost), agent loop + trust boundary, injection review, seed eval cases you approve | `backlog`: `tasks.md` |
| **2. Build:** code + proof | `build`, `verify` | implementation, e2e and property tests, task review, dependency audit, secret and access checks | datasets grown from the seed cases, hold-out and red-team sets from an independent agent, model-judge agreement on ≥ 20 cases you label, baseline (model against fallback), evals at threshold, red-team set at 100%, cost and latency checks | `verify`: `verify.md` |
| **3. Run:** release + feedback ↻ | `deploy`, `operate` | deployment (migration, tag `deploy-<N>`, changes), operations (alert, rollback first), maintenance (CVE audit) | release = sha + prompts + model, optional canary, prod eval sample, eval sample in each operate round, cost per task, latency, model retirement | `operate`: `operate.md`, then a track below ↻ |

Cross-cutting skills are not in a phase:
- `factory-upgrade`, `factory-remove`.
- `ticket` (`/sf:ticket`): takes a ticket from `specs/tickets.md` or a GitHub Projects board. It does the work
  on a branch `ticket/<id>-<slug>` and opens a pull request. `factory-start` asks the git provider and the ticket source.
- `board` (`/sf:board`): tasks as a Todo / In progress / Testing / Ready table. `/sf:backlog` asks where the
  board is: local, or with a one-way mirror to GitHub Projects.
- `architecture` (`/sf:architecture`): draws the diagrams again or shows them.

### Tracks: the type of work

In every track, the specs change before the code. The table shows the usual path of each track.
The conditions of each step are in `blueprint.json` (`stages.<stage>.to`).

| Track | Plan | Build | Run | Guide |
|---|---|---|---|---|
| **New project** | `factory-start` → `brief` → `tech-plan` ⇄ `tech-review` → `backlog` | `build` ⇄ `verify` | `deploy` → `operate` | 1–6 |
| **New feature** | `brief` (update) → `tech-plan` ⇄ `tech-review` → `backlog` (update), or directly `backlog` (update): `stages.brief.to` | `build` ⇄ `verify` | `deploy` → `operate` | 7 |
| **Bug fix** | `backlog fix "<bug>"` | `build T<n>` ⇄ `verify` | `deploy` → `operate` | 8 |
| **Existing code** (brownfield) | `factory-start init .` → `brief` (`(existing)` criteria) → `tech-plan` ⇄ `tech-review` → `backlog` (`Map tests` first) | `build` ⇄ `verify` | `deploy` → `operate` | 2 |
| **Small project** (`size: small`) | `brief` → `tech-plan` (short plan, stack gate only, no diagrams) → `backlog` | `build` ⇄ `verify` | `deploy` → `operate` | 1–6 |

`/sf:brief` sets `size: small` for an app with ≤ 3 features that has no network access and stores no
data of other people. You can change the size at the brief gate.

**Key ideas**

- **specs/ is the memory.** An agent understands the project from `specs/` only. It does not need chat history.
- **One fact, one place.** BUSINESS = why, PRODUCT = what, tech-overview = how. Link to a fact. Do not copy it.
- **Nothing invented.** A gap gets `TODO:` or `NEEDS CLARIFICATION`. An unverified fact gets `UNVERIFIED`. A fact from the web gets a URL.
- **Small context.** Artifacts are short: bullets, tables and line budgets in `FACTORY.md`. Each
  stage reads only the sections it needs. Thus later stages stay cheap when the project grows.
- **Human gates.** Three gates always ask you: `PRODUCT.md`, the stack and architecture, and each
  deploy. The other stages show a report and the next command, and ask only when a decision is
  open. No stage starts the next one.
- **One flow file.** `blueprint.json` holds the flow. A hook (the guard) checks each stage command
  against it. See "The blueprint and the guard" below.
- **Independent checks.** A fresh subagent does the tech review, the review of each task and the
  final verify. It gets the specs and the code, not the chat.
- **Spec-driven build.** The specs change before the code. The name of each test starts with the
  EARS id it proves (`F1.2 …`). Thus a `grep` shows the coverage. `/sf:verify` checks code against spec
  and spec against code.
- **Status board.** `specs/README.md` shows the current stage, the artifact statuses and a decision log.
- The skills reply in your language (default: English) and keep replies short.

### The blueprint and the guard

**The blueprint.** `blueprint.json` is the only place for the flow. It has these parts:
- `stages.<stage>.requires`: the start conditions of a stage command.
- `stages.<stage>.to`: the transitions to the next stages, each with its condition.
- `stages.<stage>.sets`: the stage that a result writes into `specs/README.md`.
- `stages.<stage>.gates`: the questions of the stage. A hard gate has `hard: true`. A soft gate can have
  `default_when`: if its condition is true, the skill selects the Recommended option and tells you in one
  line. It does not ask. A hard gate, or a gate without a Recommended option, cannot have `default_when`.
- `entries`: the commands that start a track.

The words match the [Open Factory Spec](https://github.com/warpdotdev/open-factory-spec) blueprint: stages,
transitions (`to`, `when`), gates. `factory gates <stage>` shows the gates of a stage.

To check the file, run `factory check`. It checks the file against `schemas/blueprint.schema.json`
(your editor also uses this schema for autocomplete), then checks the flow and the scorers.

**Scorers.** `scorers/<slug>/scorer.md` grade a run of the factory, as in the Open Factory Spec:
JSON frontmatter (name, stages or `scopeMode: task`, labels with scores, `passingScore`), then a
rubric. When verify is confirmed, the main thread adds `### Factory scores · self-graded` to the
round. `factory board` shows the mean score of each scorer over all rounds.

**The guard.** The runtime is the plugin's `runtime/factory.mjs` (Node.js). `hooks/factory.sh` is
its wrapper. The plugin's `hooks/hooks.json` registers the wrapper as hooks. A v2 project uses its own copy
under `.claude/hooks/`. The guard reads each stage command that you type and each skill that an agent starts. If a start condition fails, the guard blocks the
command and shows this message:

```
<stage> blocked: <failed condition>. Allowed now: <stages that can start>
```

Run one of the stages in the message. The guard never blocks `/sf:board`, `/sf:architecture`,
`/sf:discovery`, `/factory-upgrade` and `/factory-remove`. It checks nothing in a folder that has no `specs/README.md`.

**Approvals.** The three hard gates are: PRODUCT confirmed, stack & architecture, deploy. Only you
approve them. The guard records an approval in two cases:
- You select the first option of a gate question (`gate:product`, `gate:stack` or `gate:deploy`).
- You type `/sf:approve product`, `/sf:approve stack` or `/sf:approve deploy`. Use this command when the
  guard did not see your answer.

An agent cannot approve a gate. Each approval applies to one state: the requirements of
`specs/PRODUCT.md` (type, size, EARS and eval lines, agent behavior, out of scope), the gated
sections of `specs/tech-overview.md`, or the git commit. A typo fix, a new version line or a new
user story keeps the approval. If that state changes, the approval is not valid and the skill asks the gate question again. The guard
also checks the `Deploy` command of `AGENTS.md` against the deploy approval.

**The journal.** The guard adds one line to `specs/journal.jsonl` for each stage change, each
blocked command and each approval. Each line has the UTC time. Only the guard writes this file:
`.claude/settings.json` does not let agents edit it. Do not edit it manually.

**Flow metrics.** `/sf:board` shows the task table and then the flow metrics. To see only the
metrics, run this command in the project folder:

```bash
factory board
```

It shows one row for each stage: the time spent, the number of entries, the blocked attempts and
the off-blueprint changes. An off-blueprint change is a stage change that no transition permits.
The guard records it and does not block it. If there is no journal, the command shows `no journal`.

## Setup (once)

**Requirements:** Claude Code, `git` and Node.js (≥ 16) for the runtime. If Node.js is not
installed, the guard is off and shows one warning in each session. The three hard gates still
apply: the skills ask the gate questions.

1. **Install the plugin `sf`.** The factory repo is its marketplace `spec-factory`:
   ```bash
   claude plugin marketplace add https://github.com/<owner>/<factory-repo>   # or a local path to this folder
   claude plugin install sf@spec-factory
   ```
   Every stage is then `/sf:<stage>` (`/sf:factory-start`, `/sf:brief` …) in all folders, and the `factory` CLI is
   on the Bash PATH. To work on the factory itself: `claude --plugin-dir .` in this folder.
   **Update:** `claude plugin update sf`. A project pins a version range in `.claude/factory.json`. A session in a
   project outside that range shows one warning.
2. **Create the ideas inbox.** This step is optional. You can also give a file path.
   ```bash
   mkdir -p ~/ideas/inbox
   ```

`/sf:factory-start` creates the new project in a new subfolder of the folder where you run Claude Code,
or **in that folder itself** (guide 1). It writes only the project's own files with `factory init`
(specs/README.md, IDEA.md, AGENTS.md, CLAUDE.md, `.claude/factory.json`, `.claude/settings.json`, the journal). The
blueprint, the runtime, hooks, skills and templates stay in the plugin. A v2 project (a copy of the factory) moves
to the plugin with `factory migrate-plugin` (guide 9).

In a project, start with `/sf:brief`.

## Guides

| Task | Guides |
|---|---|
| Build a new project (app or agent) from start to end | 1 (or 2), 3, 4, 5, 6 |
| Add the factory to a folder that already has files | 2, then 3, 4, 5, 6 |
| Take over a project that already has code (brownfield) | 2 → Brownfield, then 3, 4, 5, 6 |
| Find the business requirements before you have an idea file | 2, then `/sf:discovery` in 3 |
| Select the stack: language, database, architecture, containers | 4 |
| Add or change a feature | 7 |
| Fix a bug | 8 |

### 1. Start a project from an idea

1. Put an idea into the inbox, for example `~/ideas/inbox/market-scanner.md`:
   ```markdown
   # market scanner
   Binance scanner: abnormal volume + breakout, Telegram alert.
   ```
2. Go to your projects folder (for example `trading-fabric/apps`). Run `claude` and say **"start the
   factory"**, or type `/sf:factory-start`.
3. Confirm the project name. The factory creates `./market-scanner/` and copies the source to
   `specs/sources/`. It fills `specs/IDEA.md` and moves the inbox file to `~/ideas/inbox/done/`.
4. It starts the brief immediately and stops at the brief gate (see guide 3).
5. At the end, it shows the project path, the artifact statuses, the open TODOs and the next command.

**To use the current folder, not a new subfolder:** add `.` to the command, or say "here". You can
also select "this folder" when the factory asks for the name.
```
/sf:factory-start . ~/ideas/market-scanner.md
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
   /sf:factory-start init my-project     # a new folder ./my-project/
   /sf:factory-start init .              # the current folder, which can have files
   ```
2. The factory adds the template: `specs/`, `.claude/`, `FACTORY.md`, `AGENTS.md`, `CLAUDE.md`. It
   does not read an idea and it does not start the brief.
3. Put the idea file into `specs/sources/` (`.md` `.txt` `.pdf` `.docx`). More than one file is
   possible. As an alternative, fill `specs/IDEA.md` manually (Problem, For whom, Must-have, Not
   doing, Stack, Source).
   Optional: `/sf:discovery` first (guide 3).
4. Run `claude` in the project folder and type `/sf:brief`. If `IDEA.md` is empty, the brief fills it
   from the files in `specs/sources/`. Then it continues as in guide 3.

In a folder that already has files, the factory adds only the files that are missing. This is the
same for `/sf:factory-start . <idea>` (guide 1):

| The folder already has | What the factory does |
|---|---|
| `specs/README.md` | Stops. The folder is a factory project. The next command: `stages.factory-start.to` in `blueprint.json`. |
| `README.md`, code and other files | Keeps them. |
| `.gitignore` | Adds the lines that are missing. |
| `CLAUDE.md` | Adds the line `@AGENTS.md`. |
| `AGENTS.md`, `.claude/settings.json` | Asks you: merge or stop. |

In a new folder, the factory makes the first commit. In a folder that already has files, it makes
no commit. Examine the added files and commit them.

#### Brownfield: a folder that already has code

Use this when the project already has code and you want the factory to take it over: the
existing behaviour gets specs and tests, and new features go through the usual flow. The factory
never rewrites, re-layers or moves the existing code.

```
cd my-existing-app && claude
/sf:factory-start init .      # or /sf:factory-start . <idea> — the idea is what you add
/sf:brief
```

**Detection.** `factory init` looks for code in the folder:
- a manifest in the root: `package.json`, `go.mod`, `pyproject.toml`, `Cargo.toml`, `pom.xml`, `Gemfile` …
- or a source file (`.ts`, `.py`, `.go`, `.rs` …) up to 3 folders deep. It skips dot folders,
  `node_modules`, `vendor`, `dist`, `build`, `target` and `specs`.

If it finds one, it prints `mode: brownfield (found <file>)` and writes `- Mode: brownfield` into
`specs/README.md`. Each skill reads this line. To switch the mode, add or remove the line before `/sf:brief`.

**What changes in each stage:**

| Stage | In brownfield mode |
|---|---|
| `/sf:brief` | Reads the repo first: README, manifest, entry points, test names (never every source file). Writes `specs/sources/codebase.md` (≤ 40 lines, with the git sha). Behaviour that you keep becomes EARS criteria with the marker `(existing)`: ≤ 5 features, grouped by entry point; the rest goes to Out of scope as `kept as is, not under spec`. It writes no criterion that the code or its tests do not show. |
| brief gate | Shows all `(existing)` criteria in one numbered list. You accept all, or give the numbers to drop or correct. The riskiest assumption is about the new features only. |
| `/sf:tech-plan` | Fills `specs/stack.yml` from the code (lockfile → language, DB driver → storage, Dockerfile → containers); the gate shows each such key as `(from code: <file>)`. Existing modules come first in Components, with their real paths; new ones get `(new)`. `Scaffold` names only files that do not exist. `AGENTS.md` keeps the repo's own commands (package.json scripts, Makefile). |
| `/sf:backlog` | The first build step is `Map tests`: for each `(existing)` id, a test named with the id, an existing test renamed or wrapped, else a new one. There are never implementation tasks for `(existing)` ids. |
| `/sf:build` | A `Map tests` test is green on the current code. To prove that it can fail, the skill flips the asserted value once, runs it, and restores it. It never changes the existing code. |
| `/sf:verify` and later | As usual: every EARS id, `(existing)` or new, must have a passing test. |

A change to existing behaviour, or a refactor, is a scope change: `/sf:brief` first (guide 7).

### 3. Write the brief

**Optional: discovery first.** Use `/sf:discovery` when you have no idea file, or when the idea is not
clear. It is an interview about the business side only. It makes no technical decisions: the
language, the storage and the architecture are topics of `/sf:tech-plan` (guide 4).

```
/sf:discovery      # asks only the topics that the idea files do not answer
/sf:brief
```

- Topics: problem, user, how users solve the problem today, value, must-haves, what is out of the
  MVP, success metric, goal, constraints, riskiest assumption.
- Each question has options and a Recommended option. You can also type your own answer.
- Result: `specs/sources/discovery.md` with your answers, and a filled `specs/IDEA.md`.
- `/sf:brief` reads the answers and does not ask the same questions again.
- You can stop and run `/sf:discovery` again later. It continues with the open topics.

**The brief.** `/sf:brief` asks only questions that change the product: user, success metric, goal and
hard constraints.

Review `specs/PRODUCT.md`. Each feature has a user story and EARS criteria. Example:
`WHEN volume > 3× 20-period average THE SYSTEM SHALL send a Telegram alert within 60 s`.

The brief also sets the type:
- `app`: a usual product.
- `agent`: an LLM decides part of the behaviour. An agent gets guardrails as EARS criteria and evals
  `E1…` with pass thresholds. Example: `E1 ≥ 90% of 30 order questions → correct status · judge: rule`.

The brief also sets the size (`small` or `standard`, see Tracks).

Before the gate, the skill checks the criteria:
- Each criterion is testable.
- No two criteria contradict or repeat.
- Each feature has a criterion for bad input. The skill adds a missing error criterion as `(assumed)`.

The skill marks each value that it selected itself (a threshold, a format, a formula) as
`(assumed)`. At the gate it shows all of them in one numbered list. You accept all, or you give the
numbers to change. It also asks about the **riskiest assumption** and its 1-day test in
`BUSINESS.md`. This test becomes the first build step.

Fix vague criteria now, because they become your acceptance tests. Then confirm to continue.

### 4. Plan and review the tech

```bash
cd market-scanner && claude
/sf:tech-plan      # writes specs/tech-overview.md, AGENTS.md and the Mermaid diagrams in
                # specs/architecture.md (view in GitHub / IDE preview); you approve stack + architecture
/sf:tech-review    # independent check, adds "## Round N" to specs/tech-review.md
```

A `small` project gets a short plan with no diagrams. `/sf:tech-plan` asks only about the language,
the storage and the stack. The command after `/sf:tech-plan`: `stages.tech-plan.to` in `blueprint.json`.

The stack and architecture gate asks you on create and on every stack / component change.

**Stack choices.** Before the gate, `/sf:tech-plan` asks one question for each open stack choice. Each
question has a Recommended option. The answers go into `specs/stack.yml`:

| Key | Options | Example of the question |
|---|---|---|
| `interface` | `cli`, `web`, `api`, `bot`, `service`, `library` | Usually known from `PRODUCT.md`, not asked |
| `language` | `ts`, `js-jsdoc`, `python`, `go`, `rust`, other | CLI: TypeScript, Python, Go or Rust? |
| `storage` | `none`, `files`, `sqlite`, `postgres`, other | Does the product need a database? |
| `data_access` | `none`, `raw-sql`, `query-builder`, `orm` | How does the code talk to the database? |
| `architecture` | `single-module`, `layered`, `hexagonal` | How is the code split into layers? |
| `containers` | `none`, `docker`, `kubernetes`, `pm2` | Always asked: how does the project run? |
| `distribution` | `none`, `registry`, `binary`, `server` | How do users get the product? |
| `configs` | `none`, or a list of `lint`, `format`, `editorconfig` | Which config files does `/sf:build` create? |

- To skip the questions, copy the template and fill it before `/sf:tech-plan`:
  `cp "${CLAUDE_PLUGIN_ROOT}"/templates/stack.yml specs/stack.yml` (or `factory init` + the template in `templates/`).
  The skill does not ask about a key with a value. A key with `auto` gets the Recommended option.
- **Containers** are always asked, for every project size. `docker` gives a Dockerfile and a
  `compose.yaml` for the local run. `kubernetes` gives a Dockerfile and plain manifests in `k8s/`
  for `kubectl apply`, never a Helm chart. `pm2` (Node.js only) gives `ecosystem.config.cjs` and
  `pm2:*` scripts in `package.json`. `none` gives no such file. `auto` is not a value of this key.
- The config files and the container files are a `Scaffold` task. It is the first task that `/sf:build`
  makes. The factory makes no CI workflows.
- To change a choice later, edit `specs/stack.yml` and run `/sf:tech-plan` again.

- The review result is PASS, PASS-with-fixes or FAIL. For each minor issue of a PASS, you select
  one of two options:
  - fix: a quick `/sf:tech-plan` revision.
  - accept.
- The result sets the stage and the next command. The report shows that command. The rules are in
  `stages.tech-review` in `blueprint.json`: `to`, `sets` and `max_rounds`.
- Some checks need a person, for example a playtest or real-user feedback. These checks go to
  `## Human checks` in tech-overview. They never become build tasks. `/sf:verify` gives them to you at
  the end. They do not block a deploy.
- A `/sf:tech-plan` revision fixes only the listed issues. An issue with the tag `→ PRODUCT` is a
  spec gap: its fix goes into `PRODUCT.md`, not into the plan.
- Each issue names the section and its evidence (a spec id or a URL). Round 2 only checks the
  issues of round 1.
- At the round limit, you select one option: accept with known issues, cut scope, or start one more
  review cycle.

### 5. Build (spec-driven)

The spec controls the code. Each task points to EARS criteria. Each criterion gets a test with its
id in the name. The skills do not write code that the spec does not cover.

```bash
/sf:backlog        # specs/tasks.md: build order → tasks, each with EARS ids and files
/sf:build          # next task: tests named F1.2 … first, then code; ticks the task; repeat per task
/sf:build T4       # a specific task
/sf:backlog fix "<bug>"  # bug → fix task with its EARS id, guide 8
/sf:backlog gap    # adds tasks for EARS ids that have no task or no test; changes no existing task
/sf:verify         # independent check → specs/verify.md; FAIL adds fix tasks
```

1. **`/sf:backlog`.** Review `specs/tasks.md`. Each EARS id must be in a task header. The gate shows the
   coverage as `N/N`. An app with full coverage and no open `Needs clarification` needs no
   confirmation. For an agent, you confirm the seed eval cases. Example task:
   ```markdown
   - [ ] T3 (step 2 · F1.1, F1.2) Volume spike detector
     - Files: src/detector.ts, test/detector.test.ts
   ```
   T1 is the riskiest-assumption test from `BUSINESS.md → Assumptions`. If there is no riskiest
   assumption, there is no T1 of this type. The last task is the smoke test.

   **Task board.** The board is mandatory. `specs/tasks.md` holds the task statuses, and `/sf:board`
   shows them as a kanban table: Todo, In progress, Testing, Ready. The first `/sf:backlog` asks where
   the board is. This is a mandatory question, not a gate:
   - **local**: `specs/tasks.md` and `/sf:board` in the terminal.
   - **GitHub Projects**: the same board, copied one way to a GitHub project after each stage that
     changes a task. You select the project. `gh` must have the `project` scope
     (`gh auth refresh -s project`).

   The answer is the `Board:` line in `AGENTS.md`. To change it, edit that line.
2. **`/sf:build`.** It does one task per run, in order:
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
3. **`/sf:verify`.** A fresh subagent does these checks:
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
- **Drift guard.** If a task needs behaviour that is not in `PRODUCT.md`, `/sf:build` stops: the spec
  changes first. A technical change (a different library, a new endpoint, a schema
  change) goes into `tech-overview.md` first, with a version bump and a decision-log line.
- The skills commit and push only when you ask.
- `/sf:build` also stops in these conditions:
  - The riskiest-assumption test fails.
  - The tests do not pass.
  - A secret is missing.
- Each `/sf:build` and `/sf:verify` report shows the next command. The rules (the next stage, the stage
  that a result sets, the round limit) are in `stages.build` and `stages.verify` in
  `blueprint.json`: `to`, `sets` and `max_rounds`.
- Open human checks stay in `specs/README.md`, and `/sf:deploy` shows them again.
- `/sf:verify` FAIL adds fix tasks to `tasks.md`, for example `T9 (fix · F2.1) …` or
  `T10 (fix · drift) …`. For a drift fix, `/sf:build` asks you to
  select one option:
  - remove the code.
  - record the change in `tech-overview.md`.
  - treat it as new behaviour.
- A hostile-input blocker that no criterion covers is a spec gap. The spec gets an `IF … THEN`
  criterion first.
- At the round limit, you select one option: continue the fixes, cut scope, or accept with known
  issues.

### 6. Deploy and operate

```bash
/sf:deploy           # asks before it deploys <sha> to the target; prod smoke; offers rollback on failure
/sf:operate        # logs + MVP success metrics + specs/sources/feedback/ → actions you select
```

`/sf:deploy`:
- It always asks before a deploy, and it gives no recommended answer.
- It deploys only committed code. It records the sha, the target and the smoke result in `specs/deploy.md`.
- No deploy target (`Deploy: none` in `AGENTS.md`) → the deploy round is `skipped`.
- Missing deploy keys (Deploy, Prod smoke, Rollback, Logs) → it asks you for them.
- If a rollback fails, it asks you to select one option: restore manually, take the target offline, or keep it live.
- After a failed deploy or a rollback, it asks for the cause: config, code (it adds a fix task) or
  environment.
- When `/sf:deploy` can start, and the command that follows each result: `stages.deploy` in
  `blueprint.json` (`requires`, `to`).

`/sf:operate` sorts each error, metric miss and feedback item into an action that you select:
- a bug: a fix task.
- new behaviour: a scope change.
- a missed metric: keep, iterate or rethink.
- for an agent also: cost, latency, a model that retires.

The command that follows each action: `stages.operate.to` in `blueprint.json`.

An error that an EARS id specifies (for example, rejected bad input) is `expected` and needs no
action. A crash is never `expected`. A metric that is still in its measurement window shows
⏳ window open.

Put feedback as files into `specs/sources/feedback/`, or paste it in the chat. Run `/sf:operate` again
when new data arrives. `specs/README.md` shows the date of the next operate round. Each stage tells
you when that date is in the past.

### 7. Add or change a feature (spec-driven)

The spec changes first, then the code. This guide applies at all stages, also after `/sf:deploy`.

```bash
/sf:brief  # describe the feature: new F<n> + EARS criteria (agent: + guardrails, E<n> evals)
/sf:tech-plan      # only if the brief report names it (stages.brief.to in blueprint.json)
/sf:tech-review    # only if the tech-plan report names it (stages.tech-plan.to in blueprint.json)
/sf:backlog        # update mode: new tasks for the new EARS ids
/sf:build          # per new task
/sf:verify
/sf:deploy
```

1. **`/sf:brief`** (update mode) edits only the sections that the change affects. It bumps the
   version (`_vN · date_`), moves removed features to Out of scope and logs the decision. Confirm the
   new criteria. They are the acceptance tests of the feature. If the build already started, the
   skill marks `tasks.md` and `verify.md` (with a `## Reset`) as `outdated`.
2. **The next command** is `/sf:tech-plan` (then `/sf:tech-review` and `/sf:backlog`) or directly
   `/sf:backlog`. The brief report names it. The conditions are in `stages.brief.to` in
   `blueprint.json`.
3. **`/sf:backlog`** (update mode) does these steps:
   - It adds tasks for the new ids.
   - It keeps finished tasks ticked.
   - It unticks tasks whose criteria changed.
   - It strikes through removed tasks.

   A scope change after the MVP is verified gets one record in `specs/changes.md`. The record has the
   reason, the added, changed and removed ids, the tasks and the release. `/sf:brief` opens the record, `/sf:backlog`
   adds the tasks and `/sf:deploy` closes it. `PRODUCT.md` stays the only current spec.
4. **`/sf:build` → `/sf:verify` → `/sf:deploy`**, as in guides 5 and 6.

### 8. Fix a bug (spec-driven)

Each fix has the EARS id that it restores. A regression test with that id in its name proves the fix.

```bash
/sf:backlog fix "total is not rounded on the invoice page"
/sf:build T12      # the fix task from /sf:backlog fix: failing test F2.3 … first, then the fix
/sf:verify
/sf:deploy
```

1. **`/sf:backlog fix "<bug>"`** finds the EARS lines that match the bug. It asks you to select the case:
   - **The code is wrong.** An id covers the behaviour (`F2.3` says "rounded"). The skill adds
     `- [ ] T12 (fix · bug · F2.3) Round invoice total`. The task is done when a test `F2.3 …`
     fails before the fix and passes after the fix.
   - **Spec gap.** No id covers the behaviour (for example, no criterion says what empty input does).
     The skill writes nothing: the spec changes first (`stages.backlog.to` in `blueprint.json`).
   - **Not a bug, or out of scope.** The skill writes nothing.
   - **Agent quality bug** (a wrong answer, not a crash). The skill adds `(fix · bug · E<n>)`. You
     give the expected output. It becomes a case in `evals/E<n>.jsonl`. The evals must stay at
     their threshold.
2. **`/sf:build T<n>`** writes the regression test first, then the minimum fix. The drift guard stops
   a fix task that has no EARS id and no `ops` tag.
3. **`/sf:verify` → `/sf:deploy`.** A fix task sets verify to `draft` again. Thus `/sf:verify` checks the fix
   again before the deploy.

Other skills also add fix tasks, without `/sf:backlog fix`: `/sf:verify` FAIL, a failed `/sf:deploy` with a code
cause, and `/sf:operate` (errors in logs, feedback). `/sf:build` builds these tasks as in step 2.

### 9. Upgrade an existing project

- **A plugin project** (it has `.claude/factory.json`): `claude plugin update sf`. Nothing in the project changes. A
  session outside the project's version range warns once. `factory doctor` checks the setup.
- **A v2 project** (a copy of the factory under `.claude/`): move it to the plugin once with `factory migrate-plugin`.
  It deletes the unchanged v2 files and hook entries. It keeps every file you changed (listed), `specs/`, the
  journal and your Stack & commands. Then it writes the plugin settings and runs `factory doctor`. The v2 skills below
  stay for v2 projects that do not move yet.


Get skill, template and rule updates from the factory repo into a project:

```bash
cd market-scanner && claude
/factory-upgrade
```

- It fetches the factory repo and uses the last commit on its git `origin`. Thus it also gets the
  updates that you pushed from a different computer. You must commit and push local factory changes first.
- It updates skills, templates, `FACTORY.md`, `CLAUDE.md`, the rules in `AGENTS.md`, `blueprint.json`
  and the hook files to that commit.
- It gives the runtime to a project that does not have it. After the file updates, it runs
  `node .claude/hooks/factory.mjs install` and `node .claude/hooks/factory.mjs migrate`:
  - `install` adds the missing factory hooks and the journal rule to `.claude/settings.json`. Your
    own hooks and settings stay.
  - `migrate` starts `specs/journal.jsonl` at the current stage of the project. It adds one
    `migrated` approval for each hard gate that the stage is after. If the journal exists, it
    changes nothing.
  - If a gate is not migrated, the report tells you to type `/sf:approve <gate>`.
  - If Node.js is not installed, or if you keep your own `blueprint.json` or `factory.mjs`, the
    upgrade does not run the two commands. The report then says that the guard is not installed.
- It does not change your specs, your code or your `README.md`.
- `## Stack & commands` keeps your lines. It only gets missing keys as `TODO`. `/sf:deploy` asks you to
  fill the deploy keys.
- `.gitignore` only gets new lines.
- It shows the plan first: the files to add or update, and the extra files. You apply all, or you
  select per file with the diff: take factory, keep mine, or merge.
- An update replaces the edits that you made to factory files in the project. The project git
  history keeps these edits.
- `specs/README.md` gets the new stages and artifact rows. Your statuses and decision log stay.
  Renamed stages: `validated` → `idea`, `done` → `verified` or `building`, `shipped` → `deployed`.
  The rule for each old stage and the next command: `stages.factory-upgrade` in `blueprint.json`
  (`sets`, `to`). `specs/ship.md` becomes `specs/deploy.md`, with its rounds and status.
- Renamed commands:
  - `/project-brief` → `/sf:brief`.
  - `/tasks` → `/sf:backlog`. The file `specs/tasks.md` keeps its name.

  The upgrade shows the folder of the old skill as an extra file. Select delete. If you keep the
  folder, the project has the old command and the new command.
- If the upgrade added a stage that you did not run, it tells you the command. For example, it
  tells you `/sf:backlog` for a project that was already `building`.
- At the end, it offers to commit and asks you to restart Claude Code.

### 10. Use with other agents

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
| `Unknown command: /sf:factory-start` | The plugin `sf` is not installed or not enabled. Do Setup → step 1, then restart Claude Code. |
| "Run Claude Code in your projects folder" | You started it in the factory folder. Go (`cd`) to the folder for the new project. |
| `/factory-upgrade` says "run it inside a project" | You started it in the factory folder. Go (`cd`) to a project folder. |
| `/tasks` or `/project-brief` is not found, or `/tasks` shows background tasks | The commands have new names: `/sf:backlog` and `/sf:brief`. Claude Code has its own `/tasks` command. |
| Project skills (`/sf:brief` …) not found | Start `claude` in the project folder, not in a parent folder or monorepo root. |
| A new project does not have your latest template edits | Commit the edits in the factory first. A new project copies the last commit. |
| "Folder exists and is not empty" | Select a different project name. |
| `brief` stops immediately | `IDEA.md` has no Problem or Must-have, and `specs/sources/` has no idea file. Put the idea file into `specs/sources/`, or describe the idea. |
| `factory-start` makes a subfolder, but you want the current folder | Add `.` to the command: `/sf:factory-start . <idea>` or `/sf:factory-start init .` |
| The diagram syntax check fails (`/sf:tech-plan`, `/sf:architecture`) | The check uses `npx --no-install @mermaid-js/mermaid-cli`. It never installs the package. If the package is not installed, the skill marks the diagrams `render UNVERIFIED`. Install Node.js and the package to get the check, or let the skill fix the diagram and check again. |
| The review does not converge | At the round-limit gate, select "cut scope" or "accept with known issues". |
| Claude Code does not stop and reports failed tests | This is the hook `.claude/hooks/test-on-stop.sh`. It runs the `Test` command from `AGENTS.md` when code changed. Fix the code. The hook blocks a stop only one time. |
| A stage command is blocked with `<stage> blocked: …` | This is the guard. The message shows the failed condition and the stages that can start now. Run one of them. If you approved a hard gate but the guard did not record it, type `/sf:approve product`, `/sf:approve stack` or `/sf:approve deploy`. |
| `factory guard is off: Node.js not found` | Install Node.js. Without it, the guard checks no stage and no gate. |
| `/sf:build` does not start | A start condition does not hold. The message shows the condition and the command to run. The conditions: `stages.build` in `blueprint.json` (`requires`, `to`). |
| `/sf:build` stops with "not in the spec" | This is correct behaviour: the spec changes first. For a feature, do guide 7. For a bug, do guide 8. |
| `/sf:backlog fix` stops | A start condition does not hold. The message shows the condition and the command to run. The conditions: `stages.backlog.requires` in `blueprint.json`. |
| `/sf:verify` does not start | A start condition does not hold, for example after a scope change (guide 7). The conditions: `stages.verify` in `blueprint.json` (`requires`, `to`). |
| `/sf:verify` FAIL: EARS id without a test | The test name must start with the id (`F1.2 …` or `test_F1_2_…`). Run `/sf:build` on the new fix task. |
| `/factory-upgrade` does not see a factory change | It uses the git `origin` of the factory. Push the factory commit first. |
| `/sf:deploy` does not start | A start condition does not hold. The message shows the condition and the command to run. The conditions: `stages.deploy` in `blueprint.json` (`requires`, `to`). If Deploy, Prod smoke, Rollback or Logs is `TODO`, `/sf:deploy` asks for them (Deploy config). |
| The folder has code, but `factory init` did not print `mode: brownfield` | The code is deeper than 3 folders or only in a skipped folder. Add the line `- Mode: brownfield` to `specs/README.md` before `/sf:brief`. |
| `mode: brownfield`, but the folder has no real product code (only a script) | Remove the line `- Mode: brownfield` from `specs/README.md` before `/sf:brief`. |
| `/sf:build` changed nothing for a `Map tests` task | This is correct: the code already does it. The task only adds tests named with the `(existing)` ids. |
| You do not know the current stage | Open `specs/README.md`. It shows the stage, the statuses and the decision log. |

## Layout

The repo is the plugin `sf` and its marketplace `spec-factory`.

```
.claude-plugin/      plugin.json (name sf, version), marketplace.json (source ./)
skills/              the stages, typed /sf:<stage>: factory-start, discovery (optional), brief, tech-plan,
                     tech-review, backlog, build, verify, deploy, operate; architecture, board, approve,
                     ticket, tickets, repo. Subagent briefs: verify/brief.md, tech-review/brief.md, build/review.md
agents/              factory subagents, called sf:factory-<name>
hooks/               hooks.json (the plugin's hook entries) + factory.sh (the wrapper: guard, bash, note)
bin/factory          the `factory` CLI on the Bash PATH → runtime/factory.mjs
runtime/             factory.mjs + factory/*.mjs: check, next, gates, status, board, statusline, repo, ticket, init,
                     packet, doctor, migrate-plugin; hook guard|bash|note; v2: install, migrate, manifest, uninstall
templates/           BUSINESS, PRODUCT, tech-overview, architecture, tasks, verify, deploy, operate,
                     stack.yml (→ specs/stack.yml, the input of /sf:tech-plan); specs-README.md, IDEA.md,
                     AGENTS-stack.md (what `factory init` writes); factory-upgrade/, factory-remove/ and
                     factory-start/ = the global skills of v2 projects
blueprint.json       the flow: stages, transitions and their conditions, gates (a project may override it)
schemas/             JSON Schemas (2020-12) of blueprint.json and of the scorer frontmatter
scorers/             <slug>/scorer.md: rubrics that verify uses to grade a run of the factory
FACTORY.md           phases, tracks, stage → command → input → output → gate questions
AGENTS.md            rules for agents + this repo's Stack & commands
.claude/             this repo's dev setup: settings.json (hooks from hooks/, journal deny, status line), test-on-stop.sh
tests/               tests of the factory runtime (node:test); not part of a project
```

A project made by `factory init`: specs/README.md, specs/IDEA.md, specs/journal.jsonl, AGENTS.md, CLAUDE.md,
`.claude/factory.json` (plugin version range), `.claude/settings.json` (marketplace, enabled plugin, journal deny,
status line).

## Tests of the factory

The tests of the runtime are in `tests/`. They use the built-in `node:test` module and need no
packages. The tests need Node.js 18 or later. Run them in the factory folder:

```bash
node --test tests/
```
