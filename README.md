# spec-factory

A lightweight spec-driven "software factory": it turns a raw idea into a briefed, planned and
reviewed small project (MVP in ≤ 1 week), then builds it task by task against the spec and verifies
that the code matches it.

It runs in Claude Code as a set of [Agent Skills](https://agentskills.io) — plain `SKILL.md` files.
No orchestrator scripts, no hooks, no CI: just twelve skills and markdown artifacts in `specs/`.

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

| Stage | Skill | What happens | You decide |
|---|---|---|---|
| `idea` | `factory-start` | Reads the idea (file, inbox, link, text), creates the project folder, saves the source, fills `IDEA.md` | Project name |
| `briefed` | `project-brief` | ≤ 5 questions, then BUSINESS (why, riskiest assumption) and PRODUCT (features + testable criteria) | Confirm PRODUCT.md |
| `tech-planned` | `tech-plan` | Minimal stack from current docs, components, APIs, data model, ADRs, build order | You approve stack + architecture before files are written |
| (`tech-planned`) | `architecture` | Mermaid diagrams derived from tech-overview: context, components, key flows, data model; agent: loop with guardrails + trust boundary, evals. Syntax-checked | Confirm diagrams; gaps → `/tech-plan` |
| `tech-approved` | `tech-review` | A fresh subagent checks coverage, packages, licenses, limits, over-engineering | PASS → `/tasks`; else fix |
| `tasked` | `tasks` | Splits Build order into ≤ 15 tasks, each traced to EARS ids | Confirm tasks.md |
| `building` | `build` | One task per run: tests named after EARS ids first, then code; stops on spec drift | Review each task |
| `verified` | `verify` | A fresh subagent runs tests + smoke, maps every EARS id to a passing test, finds drift | PASS → mark `verified` |
| `shipped` | `ship` | Deploys the committed, verified code to the one target, runs prod smoke, offers rollback on failure | Approve each deploy |
| `operating` | `operate` | Reads logs, MVP success metrics and feedback; turns them into fix tasks or a scope change | Pick the actions |

### Phases (SDLC for an app, ADLC for an agent)

The ten stages fall into three phases. Each phase ends at one human gate and has at most one
`/auto` loop. An `agent` project (ADLC: agent development life cycle) runs the same phases, plus evals and guardrails.

| Phase | Skills | SDLC steps | ADLC additions (`type: agent`) | Ends at |
|---|---|---|---|---|
| **1. Plan:** specs, what + how | `factory-start`, `project-brief`, `tech-plan`, `architecture`, `tech-review`, `tasks` · `/auto plan` | requirements, design, design review, planning | guardrails as EARS, evals `E<n>` with thresholds, `## LLM` (model, cost), agent loop + trust boundary, injection review, eval tasks | `tasks.md` confirmed |
| **2. Build:** code + proof | `build`, `verify` · `/auto build` | implementation, testing | eval datasets + runs, evals at threshold, prompt-injection checks | `/verify` PASS, you mark `verified` |
| **3. Run:** release + feedback ↻ | `ship`, `operate` | deployment, operations, maintenance | release = sha + prompts + model, prod eval sample, eval drift, cost/task, latency | each `/operate` round starts a track below |

Cross-cutting, not a phase: `/auto`, `factory-upgrade`.

### Tracks: what you are doing

Every track changes specs before code (`FACTORY.md → Phases & tracks`).

| Track | Plan | Build | Run | Guide |
|---|---|---|---|---|
| **New project** | `factory-start` → `project-brief` → `tech-plan` → `architecture` ⇄ `tech-review` → `tasks` | `build` ⇄ `verify` | `ship` → `operate` | 1–7 |
| **New feature** | `project-brief` (update) → stack affected? `tech-plan` → `architecture` ⇄ `tech-review` → `tasks` (update) | `build` ⇄ `verify` | `ship` → `operate` | 8 |
| **Bug fix** | `tasks fix "<bug>"` (spec gap → `project-brief` first) | `build T<n>` ⇄ `verify` | `ship` → `operate` | 9 |

**Key ideas**

- **specs/ is the memory.** Any agent understands the project from `specs/` alone — no chat history.
- **One fact, one place.** BUSINESS = why, PRODUCT = what, tech-overview = how. Link, don't copy.
- **Nothing invented.** Gaps → `TODO:` / `NEEDS CLARIFICATION`, unverified → `UNVERIFIED`, web facts carry a URL.
- **Lean context.** Artifacts are terse (bullets/tables, line budgets in `FACTORY.md`) and every
  stage reads only the sections it needs — later stages stay cheap as the project grows.
- **Human gates.** Every stage stops, asks you, and suggests the next command. Nothing runs ahead
  (except inside `/auto`, which you start; it stops at the first question).
- **Spec-driven build.** Specs change before code. Every test that proves a criterion is named after
  its EARS id (`F1.2 …`), so coverage is a `grep`; `/verify` checks code ↔ spec in both directions.
- **Status board.** `specs/README.md` shows the current stage, artifact statuses and a decision log.
- Skills answer in your language (default: English), briefly.

## Setup (once)

1. **Install the global skills.** `factory-start` runs before a project exists and `factory-upgrade`
   updates existing projects, so both live in `~/.claude/skills/`, not in the repo's `.claude/`.
   Their sources are `specs/templates/factory-start/` and `specs/templates/factory-upgrade/`.
   Run in the factory folder:
   ```bash
   mkdir -p ~/.claude/skills
   for s in factory-start factory-upgrade; do
     cp -r specs/templates/$s ~/.claude/skills/
     f=~/.claude/skills/$s/SKILL.md
     sed -i.bak "s|^FACTORY_DIR = .*|FACTORY_DIR = $(pwd)|" "$f" && rm "$f.bak"   # GNU and macOS sed
   done
   ```
   `sed` writes this folder's path into `FACTORY_DIR` (Windows: run it in WSL or Git Bash). Check: `grep FACTORY_DIR ~/.claude/skills/factory-*/SKILL.md`.
   Restart Claude Code — `/factory-start` and `/factory-upgrade` are now available in any folder.
   **Updating:** after changing either source folder, run the same commands again.
2. **Create the ideas inbox** (optional — you can also pass a file path):
   ```bash
   mkdir -p ~/ideas/inbox
   ```
   To use another inbox, edit `IDEAS_INBOX` in `~/.claude/skills/factory-start/SKILL.md`.

New projects are created **in the folder where you run Claude Code**, copied from the factory's last
commit (`git archive HEAD`) — commit template changes before starting a project. Inside a monorepo
the project becomes part of it (no nested `git init`), and the init commit includes only its files.

A created project does not contain the global skills. Inside a project, use `/project-brief` and the following stages.

## Guides

| You want to… | Guides |
|---|---|
| Build a new project (app or agent) end to end | 1 → 3 → 4 → 5 → 6 (7 to speed up the inner loops) |
| Add or change a feature | 8 |
| Fix a bug | 9 |

### 1. Start a project from an idea

1. Drop an idea into the inbox, e.g. `~/ideas/inbox/market-scanner.md`:
   ```markdown
   # market scanner
   Binance scanner: abnormal volume + breakout, Telegram alert.
   ```
2. In your projects folder (e.g. `trading-fabric/apps`) run `claude` and say **"start the factory"**
   (or `/factory-start`).
3. Confirm the project name. The factory creates `./market-scanner/`, copies the source to
   `specs/sources/`, fills `specs/IDEA.md` and moves the inbox file to `~/ideas/inbox/done/`.
4. It runs the brief right away, stopping at its gate (see guide 3).
5. At the end you get the project path, artifact statuses, open TODOs and the next command.

Other idea sources: a file path (`.md` `.txt` `.pdf` `.docx`), a claude.ai artifact link, a Google Doc,
a GitHub link, any URL, or plain text in the chat. Several inbox files → it asks which one.

### 2. Start without the inbox

Copy the template by hand, fill `specs/IDEA.md` (Problem, For whom, Must-have, Not doing, Stack,
Source), then run `/project-brief` inside the project.

### 3. Write the brief

`/project-brief` asks only what changes the product: user, success metric, goal, hard constraints.
Review `specs/PRODUCT.md`: every feature has a user story and EARS criteria such as
`WHEN volume > 3× 20-period average THE SYSTEM SHALL send a Telegram alert within 60 s`.
The brief also sets the type: `app` (regular product) or `agent` (an LLM decides part of the
behaviour). An agent gets guardrails as EARS criteria plus evals `E1…` with pass thresholds, e.g.
`E1 ≥ 90% of 30 order questions → correct status · judge: rule`.
Every value the agent picked itself (a threshold, format, formula) is marked `(assumed)` and asked
at the gate, as is the **riskiest assumption** and its 1-day test in `BUSINESS.md` (it becomes
the first build step). Fix vague criteria now — they become your acceptance tests. Confirm to move on.

### 4. Plan and review the tech

```bash
cd market-scanner && claude
/tech-plan      # you approve stack + architecture, then it writes specs/tech-overview.md + AGENTS.md
/architecture   # Mermaid diagrams of the plan → specs/architecture.md (view in GitHub / IDE preview)
/tech-review    # independent check, appends "## Round N" to specs/tech-review.md
```

- **PASS** → stage `tech-approved`; for each minor issue you choose fix (a quick `/tech-plan`
  revision, no new round) or accept; next `/tasks` (guide 5).
- Checks only a person can do (playtest, real-user feedback) go to `## Human checks` in
  tech-overview — never into build tasks; `/verify` hands them to you at the end.
- **PASS-with-fixes / FAIL** → run `/tech-plan` (fixes only the listed issues), then `/tech-review` again.
  An issue tagged `→ PRODUCT` (spec gap) is fixed via `/project-brief` (update) before the next review.
- After 3 rounds you choose: accept with known issues, cut scope, or start one more review cycle.

### 5. Build (spec-driven)

The spec drives the code: every task points to EARS criteria, every criterion gets a test named after
it, and nothing is coded that the spec doesn't cover.

```bash
/tasks          # specs/tasks.md: Build order → tasks, each with EARS ids and files
/build          # next task: tests named F1.2 … first, then code; ticks the task; repeat per task
/build T4       # a specific task
/tasks fix "<bug>"  # bug → fix task traced to its EARS id (spec gap → /project-brief first)
/verify         # independent check → specs/verify.md; FAIL adds fix tasks → /build again
```

1. **`/tasks`** — review `specs/tasks.md` and confirm. Every EARS id must appear in a task header
   (the gate shows coverage `N/N`). A task looks like:
   ```markdown
   - [ ] T3 (step 2 · F1.1, F1.2) Volume spike detector
     - Files: src/detector.ts, test/detector.test.ts
   ```
   T1 is the riskiest-assumption test from `BUSINESS.md → Assumptions` (none → no such task); the last task is the smoke test.
2. **`/build`** — one task per run, in order. It writes the failing tests first
   (`test("F1.2 alerts within 60 s", …)`), then the minimum code, runs the test command from
   `AGENTS.md`, ticks the task and stops. Review the diff and commit it — one task, one commit.
   Start a fresh session any time: `tasks.md` shows where you are.
3. **`/verify`** — when every task is ticked. A fresh subagent maps each EARS id to a passing test,
   runs tests + smoke, looks for drift both ways (code not in the spec, spec not in the code), and
   feeds hostile inputs to the real program (CR/LF, nan, zero/negative, oversized, bad paths) —
   a traceback, hang or silent success is a FAIL. You decide fix / accept per major (on PASS) and minor issue.
   It appends `## Round N` to `specs/verify.md`.

Rules while building:
- **Drift guard:** if a task needs behaviour not in `PRODUCT.md`, `/build` stops and sends you to
  `/project-brief`. A technical change (other library, new endpoint, schema change) is applied to
  `tech-overview.md` first (version bump + decision log).
- Commits and pushes happen only when you ask.
- It also stops when the riskiest-assumption test fails, tests won't go green, or a secret is missing.
- `/verify` PASS asks you to mark the project `verified` (next `/ship`); FAIL appends fix tasks
  (`T9 (fix · F2.1) …`, `T10 (fix · drift) …`) to `tasks.md` → `/build`, `/verify`. For a drift fix
  `/build` asks: remove the code, record it in `tech-overview.md`, or treat it as new behaviour.
  A hostile-input blocker no criterion covers is a spec gap: `/project-brief` (add an `IF … THEN`
  criterion) → `/tasks` → `/build` → `/verify`.
  After 3 FAIL rounds (spec-gap fixes don't restart the count) you choose: keep fixing, cut scope,
  or accept with known issues.

### 6. Ship and operate

```bash
/ship           # asks before deploying <sha> to the target; prod smoke; rollback offered on failure
/operate        # logs + MVP success metrics + specs/sources/feedback/ → actions you choose
```

- `/ship` deploys only committed code and records sha, target and smoke in `specs/ship.md`. No deploy
  target (`Deploy: none` in `AGENTS.md`) → ship is `skipped`, next `/operate`. Missing deploy keys
  (Deploy, Prod smoke, Rollback, Logs) → it asks for them; a new target → `/tech-plan`. Redeploy only
  without code changes since the last shipped sha, else `/verify` first. A failed rollback asks:
  restore by hand / take offline / keep. After a failed deploy or a rollback it asks the cause:
  config (fix it, `/ship`), code (fix task → `/build`) or environment.
- `/operate` sorts every error, metric miss and feedback item: bug → fix task (`/build` → `/verify` →
  `/ship`), new behaviour → `/project-brief`, missed metric → keep / iterate / rethink. Handled errors
  an EARS id specifies (e.g. rejected bad input) are `expected`, no action (crashes never are);
  metrics still measuring are ⏳ window open. Drop feedback as files into `specs/sources/feedback/`
  or paste it in chat. Run it again whenever new data arrives.

### 7. Auto mode

```bash
/auto plan      # tech-review ⇄ tech-plan revision, no gate between rounds
/auto build     # every unticked task in a fresh subagent, then verify ⇄ fix tasks
```

It stops at the first thing that needs you: a PASS gate, round 3, a blocked task, a drift question,
a stack change, or 20 build runs. What it never does: `FACTORY.md → Auto mode`.
You review the combined diff at the end instead of after each task.

### 8. Add or change a feature (spec-driven)

The spec changes first, then the code. Works at any stage, including after `/ship`.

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

1. **`/project-brief`** (update mode) edits only the affected sections, bumps the version
   (`_vN · date_`), moves removed features to Out of scope and logs the decision. Confirm the new
   criteria; they are the feature's acceptance tests.
2. **Pick the path:**
   - **Tech plan affected** (new library, component, endpoint, storage, external API): it marks
     `tech-overview.md` `outdated`. Run `/tech-plan` → `/architecture` → `/tech-review`, then `/tasks`.
   - **EARS only** (new criterion on existing components, changed threshold): go straight to `/tasks`.
3. **`/tasks`** (update mode) adds tasks for the new ids, keeps finished work ticked, unticks tasks
   whose criteria changed and strikes through removed ones. If you are mid-build, `tasks.md` and
   `verify.md` (with a `## Reset`) go `outdated` first.
4. **`/build` → `/verify` → `/ship`**, as in guides 5–6.

### 9. Fix a bug (spec-driven)

Every fix is traced to the EARS id it restores and proven by a regression test named after it.

```bash
/tasks fix "total is not rounded on the invoice page"
/build T12      # the fix task it created: failing test F2.3 … first, then the fix
/verify
/ship
```

1. **`/tasks fix "<bug>"`** finds the EARS lines that match the bug and asks which case it is:
   - **Code is wrong:** an id covers it (`F2.3` says "rounded"). It adds
     `- [ ] T12 (fix · bug · F2.3) Round invoice total`, done when a test `F2.3 …` fails before the
     fix and passes after.
   - **Spec gap:** no id covers it (nothing says what empty input does). It writes nothing; run
     `/project-brief` to add the criterion, then `/tasks fix` again.
   - **Not a bug / out of scope:** nothing is written.
   - Agent, quality bug (wrong answer, not a crash): `(fix · bug · E<n>)`. You give the expected
     output, it becomes a case in `evals/E<n>.jsonl`, and the evals must stay at threshold.
2. **`/build T<n>`**: regression test first, then the minimal fix. A fix with no EARS id and no
   `ops` tag is stopped by the drift guard.
3. **`/verify` → `/ship`**: a fix task resets verify to `draft`, so it is checked again before deploy.

Bugs also arrive without `/tasks fix`: `/verify` FAIL, a failed `/ship` (code cause) and `/operate`
(errors in logs, feedback) append fix tasks themselves. Go straight to `/build`.

### 10. Upgrade an existing project

Pull skill, template and rule updates from the factory repo into a project:

```bash
cd market-scanner && claude
/factory-upgrade
```

- It fetches the factory repo and uses the last commit on its git `origin`, so updates pushed from
  another machine arrive too. Local factory changes must be committed and pushed.
- It updates skills, templates, `FACTORY.md`, `CLAUDE.md` and the rules in `AGENTS.md` to that
  commit. Your specs, code and `README.md` stay untouched; `## Stack & commands` keeps your lines and
  only gains missing keys as `TODO` (`/ship` asks you to fill the deploy ones);
  `.gitignore` only gains lines.
- It shows the plan first: files to add / update and extra files. You apply all, or choose per file
  (take factory / keep mine / merge) with the diff. Edits you made to factory files in the project
  are replaced on update — they stay in the project's git history.
- `specs/README.md` gets new stages and artifact rows; your statuses and decision log stay.
  Renamed stages: `validated` → `idea` (next `/project-brief`); `done` → `verified` (next `/verify`
  if verify is not `confirmed`, else `/ship`).
- It names the next command if the upgrade added a stage you haven't run (e.g. `/tasks` for a project
  that was already `building`), offers to commit, and asks you to restart Claude Code.

### 11. Use with other agents

- **Cursor** loads `.claude/skills` as is.
- **Codex** loads only `.agents/skills` and `~/.agents/skills` ([docs](https://learn.chatgpt.com/docs/build-skills)):
  ```bash
  mkdir -p .agents && ln -s ../.claude/skills .agents/skills   # in each project
  mkdir -p ~/.agents/skills && cp -r ~/.claude/skills/factory-{start,upgrade} ~/.agents/skills/   # global skills
  ```
- Without AskUserQuestion or subagents, skills ask in plain text and work sequentially
  (`AGENTS.md` → Rules).

## Troubleshooting

| Problem | Fix |
|---|---|
| `Unknown command: /factory-start` | The global skill is not installed — see Setup → step 1, then restart Claude Code |
| "Set FACTORY_DIR …" | The installed copy still has `<PATH_TO_FACTORY>` — rerun the `sed` line from Setup in the factory folder |
| "Run Claude Code in your projects folder" | You started it inside the factory — `cd` to where the project should be created |
| Project skills (`/project-brief` …) not found | Start `claude` inside the project folder, not a parent/monorepo root |
| New project misses your latest template edits | Commit them in the factory first (projects copy the last commit) |
| "Folder exists and is not empty" | Pick another project name |
| `project-brief` stops right away | `IDEA.md` has no Problem / Must-have yet — describe the idea |
| Review loops without converging | At the 3-round gate choose "cut scope" or "accept with known issues" |
| `/build` refuses to start | `tasks.md` missing, not confirmed, or `outdated` — run `/tasks` (after `/tech-plan` + `/tech-review` if the plan is outdated); Stack & commands still `TODO` → `/tech-plan` |
| `/build` stops with "not in the spec" | Intended: update `PRODUCT.md` via `/project-brief`, then `/tasks` (update) |
| `/verify` refuses to start | A spec is `outdated` after a scope change — follow guide 8 |
| A bug, but `/build` says "not in the spec" | Spec gap — `/project-brief` adds the criterion, then `/tasks fix "<bug>"` (guide 9) |
| `/verify` FAIL: EARS id without a test | Test names must start with the id (`F1.2 …` / `test_F1_2_…`); run `/build` on the added fix task |
| `Unknown command: /factory-upgrade` | Install it — Setup → step 1, then restart Claude Code |
| `/factory-upgrade` does not see a factory change | It uses the factory's git `origin` — push the factory commit first |
| `/ship` refuses to start | Not `verified` yet, or code changed since the last shipped sha — `/verify`. Deploy / Prod smoke / Rollback / Logs `TODO` → `/ship` asks for them (Deploy config); a new target → `/tech-plan` |
| `/auto` stopped early | Intended: it stops at every question — answer it, then run `/auto` again |
| Lost track of where you are | Open `specs/README.md` — stage, statuses, decision log |

## Layout

```
AGENTS.md            rules for agents + Stack & commands
CLAUDE.md            @AGENTS.md
FACTORY.md           stage → command → input → output → gate (source of truth)
.gitignore           secrets (.env), deps, local DBs
.claude/skills/      project-brief, tech-plan, architecture, tech-review, tasks, build, verify,
                     ship, operate (project stages), auto (inner loops)
specs/README.md      project index: stage, artifact statuses, decision log
specs/IDEA.md        the idea (template)
specs/templates/     BUSINESS, PRODUCT, tech-overview, architecture, tasks, verify, ship, operate
specs/templates/factory-start/   source of the global entry skill (install → ~/.claude/skills/)
specs/templates/factory-upgrade/ source of the global upgrade skill (install → ~/.claude/skills/)
```
