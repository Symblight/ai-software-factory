# spec-factory

A lightweight spec-driven "software factory": it turns a raw idea into a validated, planned and
reviewed small project (MVP in ≤ 1 week), then builds it task by task against the spec and verifies
that the code matches it.

It runs in Claude Code as a set of [Agent Skills](https://agentskills.io) — plain `SKILL.md` files.
No orchestrator scripts, no hooks, no CI: just ten skills and markdown artifacts in `specs/`.

## How the factory works

```
idea ──factory-start──▶ IDEA.md
     ──validate-idea──▶ validation.md     1 budget-limited research subagent → GO / PIVOT / KILL
     ──project-brief──▶ BUSINESS.md (why) + PRODUCT.md (what, EARS criteria)
     ──tech-plan──────▶ tech-overview.md  (how + build order)
     ──tech-review────▶ tech-review.md    independent reviewer; ↻ tech-plan, max 3 rounds per cycle
     ──tasks──────────▶ tasks.md          build order → traced tasks (task ↔ EARS ids)
     ──build──────────▶ code + tests      one task per run, test first, drift guard
     ──verify─────────▶ verify.md         independent check: EARS ↔ tests, smoke, drift; ↻ build
     ──▶ done
```

| Stage | Skill | What happens | You decide |
|---|---|---|---|
| `idea` | `factory-start` | Reads the idea (file, inbox, link, text), creates the project folder, saves the source, fills `IDEA.md` | Project name |
| `validated` | `validate-idea` | One research subagent (≤ 6 searches) checks prior art, data & APIs, ToS & risks, MVP scope → verdict | Open questions, PIVOT choice |
| `briefed` | `project-brief` | ≤ 5 questions, then BUSINESS (why) and PRODUCT (features + testable criteria) | Confirm PRODUCT.md |
| `tech-planned` | `tech-plan` | Minimal stack from current docs, components, APIs, data model, ADRs, build order | You approve stack + architecture before files are written |
| `tech-approved` | `tech-review` | A fresh subagent checks coverage, packages, licenses, limits, over-engineering | PASS → `/tasks`; else fix |
| `tasked` | `tasks` | Splits Build order into 5–15 tasks, each traced to EARS ids | Confirm tasks.md |
| `building` | `build` | One task per run: tests named after EARS ids first, then code; stops on spec drift | Review each task |
| `done` | `verify` | A fresh subagent runs tests + smoke, maps every EARS id to a passing test, finds drift | PASS → mark `done` |

**Key ideas**

- **specs/ is the memory.** Any agent understands the project from `specs/` alone — no chat history.
- **One fact, one place.** BUSINESS = why, PRODUCT = what, tech-overview = how. Link, don't copy.
- **Nothing invented.** Gaps → `TODO:` / `NEEDS CLARIFICATION`, unverified → `UNVERIFIED`, web facts carry a URL.
- **Lean context.** Artifacts are terse (bullets/tables, line budgets in `FACTORY.md`) and every
  stage reads only the sections it needs — later stages stay cheap as the project grows.
- **Human gates.** Every stage stops, asks you, and suggests the next command. Nothing runs ahead.
- **Spec-driven build.** Specs change before code. Every test that proves a criterion is named after
  its EARS id (`F1.2 …`), so coverage is a `grep`; `/verify` checks code ↔ spec in both directions.
- **Status board.** `specs/README.md` shows the current stage, artifact statuses and a decision log.
- Skills answer in your language (default: Russian), briefly.

## Setup (once)

1. **Install the global skills.** `factory-start` runs before a project exists and `factory-upgrade`
   updates existing projects, so both live in `~/.claude/skills/`, not in the repo's `.claude/`.
   Their sources are `specs/templates/factory-start/` and `specs/templates/factory-upgrade/`.
   Run in the factory folder:
   ```bash
   mkdir -p ~/.claude/skills
   for s in factory-start factory-upgrade; do
     cp -r specs/templates/$s ~/.claude/skills/
     sed -i '' "s|^FACTORY_DIR = .*|FACTORY_DIR = $(pwd)|" ~/.claude/skills/$s/SKILL.md   # macOS sed
   done
   ```
   `sed` writes this folder's path into `FACTORY_DIR`. Check: `grep FACTORY_DIR ~/.claude/skills/factory-*/SKILL.md`.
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

A created project does not contain the global skills. It records the factory commit it was made from
in `.factory-version`. Inside a project, use `/validate-idea` and the following stages.

## Guides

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
4. It runs validation and the brief right away, stopping at each gate (see guides 3–4).
5. At the end you get the project path, artifact statuses, open TODOs and the next command.

Other idea sources: a file path (`.md` `.txt` `.pdf` `.docx`), a claude.ai artifact link, a Google Doc,
a GitHub link, any URL, or plain text in the chat. Several inbox files → it asks which one.
Say **"no validation"** to skip research (recorded as `GO (skipped by user)`).

### 2. Start without the inbox

Copy the template by hand, fill `specs/IDEA.md` (Problem, For whom, Must-have, Not doing, Stack,
Source), then run `/validate-idea` inside the project.

### 3. Validate the idea

`/validate-idea` runs one research subagent with a fixed budget (≤ 6 web searches, ≤ 4 page fetches)
and writes the verdict to `specs/validation.md`:

- **GO** — proceed. **PIVOT** — viable after a scope/data-source change; you pick the pivot.
  **KILL** — a blocker with no workaround, or an existing tool already does it all (then you choose:
  adopt that tool, or build anyway — recorded as `GO (build vs adopt: <reason>)`).
- You answer ≤ 3 open questions in one go; answers land in `## Decisions`.
- Check the **riskiest assumption** and its 1-day test — it becomes the first build step.

It is a feasibility check, not market research (no TAM, GTM or financials).

### 4. Write the brief

`/project-brief` asks only what changes the product: user, success metric, goal, hard constraints.
Review `specs/PRODUCT.md`: every feature has a user story and EARS criteria such as
`WHEN volume > 3× 20-period average THE SYSTEM SHALL send a Telegram alert within 60 s`.
Every value the agent picked itself (a threshold, format, formula) is marked `(assumed)` and asked
at the gate. Fix vague criteria now — they become your acceptance tests. Confirm to move on.

### 5. Plan and review the tech

```bash
cd market-scanner && claude
/tech-plan      # you approve stack + architecture, then it writes specs/tech-overview.md + AGENTS.md
/tech-review    # independent check, appends "## Round N" to specs/tech-review.md
```

- **PASS** → stage `tech-approved`; for each minor issue you choose fix (a quick `/tech-plan`
  revision, no new round) or accept; next `/tasks` (guide 6).
- Checks only a person can do (playtest, real-user feedback) go to `## Human checks` in
  tech-overview — never into build tasks; `/verify` hands them to you at the end.
- **PASS-with-fixes / FAIL** → run `/tech-plan` (fixes only the listed issues), then `/tech-review` again.
- After 3 rounds you choose: accept with known issues, cut scope, or start one more review cycle.

### 6. Build (spec-driven)

The spec drives the code: every task points to EARS criteria, every criterion gets a test named after
it, and nothing is coded that the spec doesn't cover.

```bash
/tasks          # specs/tasks.md: Build order → tasks, each with EARS ids and files
/build          # next task: tests named F1.2 … first, then code; ticks the task; repeat per task
/build T4       # a specific task
/verify         # independent check → specs/verify.md; FAIL adds fix tasks → /build again
```

1. **`/tasks`** — review `specs/tasks.md` and confirm. Every EARS id must appear in a task header
   (the gate shows coverage `N/N`). A task looks like:
   ```markdown
   - [ ] T3 (step 2 · F1.1, F1.2) Volume spike detector
     - Files: src/detector.ts, test/detector.test.ts
   ```
   T1 is always the riskiest-assumption test from `validation.md`; the last task is the smoke test.
2. **`/build`** — one task per run, in order. It writes the failing tests first
   (`test("F1.2 alerts within 60 s", …)`), then the minimum code, runs the test command from
   `AGENTS.md`, ticks the task and stops. Review the diff and commit it — one task, one commit.
   Start a fresh session any time: `tasks.md` shows where you are.
3. **`/verify`** — when every task is ticked. A fresh subagent maps each EARS id to a passing test,
   runs tests + smoke, looks for drift both ways (code not in the spec, spec not in the code), and
   feeds hostile inputs to the real program (CR/LF, nan, zero/negative, oversized, bad paths) —
   a traceback, hang or silent success is a FAIL. On PASS you decide fix / accept per minor issue.
   It appends `## Round N` to `specs/verify.md`.

Rules while building:
- **Drift guard:** if a task needs behaviour not in `PRODUCT.md`, `/build` stops and sends you to
  `/project-brief`. A technical change (other library, new endpoint, schema change) is applied to
  `tech-overview.md` first (version bump + decision log).
- Code follows the `ub-mode` skill (make it work → make it right → practice); commits and pushes
  still happen only when you ask.
- It also stops when the riskiest-assumption test fails, tests won't go green, or a secret is missing.
- `/verify` PASS asks you to mark the project `done`; FAIL appends fix tasks
  (`T9 (fix · F2.1) …`, `T10 (fix · drift) …`) to `tasks.md` → `/build`, `/verify`. For a drift fix
  `/build` asks: remove the code, record it in `tech-overview.md`, or treat it as new behaviour.
  After 3 FAIL rounds you choose: keep fixing, cut scope, or accept with known issues.

### 7. Change scope later

Run `/project-brief` and describe the change. It edits only the affected sections, bumps the version
(`_vN · date_`), moves removed features to Out of scope and logs the decision. If the tech plan is
affected, it marks it `outdated` and starts a new review cycle — rerun `/tech-plan` and `/tech-review`.

During the build it also marks `tasks.md` (and `verify.md`, with a `## Reset`) `outdated`:
- tech plan affected → `/tech-plan` → `/tech-review` → `/tasks` (update) → `/build` → `/verify`;
- only EARS criteria changed (e.g. a threshold) → `/tasks` (update) → `/build` → `/verify`.

`/tasks` in update mode keeps finished work ticked, unticks tasks whose criteria changed and strikes
through removed ones.

### 8. Upgrade an existing project

Pull skill, template and rule updates from the factory repo into a project:

```bash
cd market-scanner && claude
/factory-upgrade
```

- It first fetches the factory repo and offers `git pull --ff-only` if it is behind its remote, so
  updates pushed from another machine arrive too. Local factory changes must be committed.
- It updates skills, templates, `FACTORY.md`, `CLAUDE.md` and the rules in `AGENTS.md` to the
  factory's last commit. Your specs, code, `README.md` and `## Stack & commands` stay untouched;
  `.gitignore` only gains lines.
- It shows the plan first: added / updated / deleted files and conflicts. A factory file you edited in
  the project is a conflict: you see the diff and choose take factory / keep mine / merge.
- `specs/README.md` gets new stages and artifact rows; your statuses and decision log stay.
- It names the next command if the upgrade added a stage you haven't run (e.g. `/tasks` for a project
  that was already `building`), offers to commit, and asks you to restart Claude Code.
- Projects created before `.factory-version` existed have no base: every differing factory file is
  asked about, never silently overwritten.

### 9. Use with other agents

- **Cursor** loads `.claude/skills` as is.
- **Codex** loads only `.agents/skills` and `~/.agents/skills` ([docs](https://learn.chatgpt.com/docs/build-skills)):
  ```bash
  ln -s .claude/skills .agents/skills        # in each project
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
| Project skills (`/validate-idea` …) not found | Start `claude` inside the project folder, not a parent/monorepo root |
| New project misses your latest template edits | Commit them in the factory first (projects copy the last commit) |
| "Folder exists and is not empty" | Pick another project name |
| `validate-idea` stops right away | `IDEA.md` has no Problem / Must-have yet — describe the idea |
| `project-brief` refuses to start | No `validation.md`, verdict KILL, or an undecided PIVOT — run `/validate-idea` |
| Review loops without converging | At the 3-round gate choose "cut scope" or "accept with known issues" |
| `/build` refuses to start | `tasks.md` missing, not confirmed, or `outdated` — run `/tasks` (after `/tech-plan` + `/tech-review` if the plan is outdated) |
| `/build` stops with "not in the spec" | Intended: update `PRODUCT.md` via `/project-brief`, then `/tasks` (update) |
| `/verify` refuses to start | A spec is `outdated` after a scope change — follow guide 7 |
| `/verify` FAIL: EARS id without a test | Test names must start with the id (`F1.2 …` / `test_F1_2_…`); run `/build` on the added fix task |
| `Unknown command: /factory-upgrade` | Install it — Setup → step 1, then restart Claude Code |
| `/factory-upgrade` asks about every file | The project has no `.factory-version` (made before it existed) — answer once; the next upgrade has a base |
| Lost track of where you are | Open `specs/README.md` — stage, statuses, decision log |

## Layout

```
AGENTS.md            rules for agents + Stack & commands
CLAUDE.md            @AGENTS.md
FACTORY.md           stage → command → input → output → gate (source of truth)
.gitignore           secrets (.env), deps, local DBs
.claude/skills/      validate-idea, project-brief, tech-plan, tech-review, tasks, build, verify (project stages),
                     ub-mode (coding principles, used by /build and any code change)
specs/README.md      project index: stage, artifact statuses, decision log
specs/IDEA.md        the idea (template)
specs/templates/     BUSINESS, PRODUCT, validation, tech-overview, tasks, verify
specs/templates/factory-start/   source of the global entry skill (install → ~/.claude/skills/)
specs/templates/factory-upgrade/ source of the global upgrade skill (install → ~/.claude/skills/)
.factory-version     (in projects) factory commit the project is on — written by start / upgrade
```
