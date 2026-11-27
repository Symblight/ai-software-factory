# spec-factory

A lightweight spec-driven "software factory": it turns a raw idea into a validated, planned and
reviewed small project (MVP in ≤ 1 week), then hands it over for building.

It runs in Claude Code as a set of [Agent Skills](https://agentskills.io) — plain `SKILL.md` files.
No orchestrator scripts, no hooks, no CI: just five skills and markdown artifacts in `specs/`.

## How the factory works

```
idea ──factory-start──▶ IDEA.md
     ──validate-idea──▶ validation.md     4 parallel research subagents → GO / PIVOT / KILL
     ──project-brief──▶ BUSINESS.md (why) + PRODUCT.md (what, EARS criteria)
     ──tech-plan──────▶ tech-overview.md  (how + build order)
     ──tech-review────▶ tech-review.md    independent reviewer; ↻ tech-plan, max 3 rounds per cycle
     ──▶ build ──▶ done
```

| Stage | Skill | What happens | You decide |
|---|---|---|---|
| `idea` | `factory-start` | Reads the idea (file, inbox, link, text), creates the project folder, saves the source, fills `IDEA.md` | Project name |
| `validated` | `validate-idea` | 4 subagents research prior art, data & APIs, ToS & risks, MVP scope; merged into a verdict | Open questions, PIVOT choice |
| `briefed` | `project-brief` | ≤ 5 questions, then BUSINESS (why) and PRODUCT (features + testable criteria) | Confirm PRODUCT.md |
| `tech-planned` | `tech-plan` | Minimal stack from current docs, components, APIs, data model, ADRs, build order | Key decisions |
| `tech-approved` | `tech-review` | A fresh subagent checks coverage, packages, licenses, limits, over-engineering | PASS → build; else fix |
| `building` → `done` | — | Follow `## Build order`; done = smoke test + every EARS criterion checked | Mark `done` |

**Key ideas**

- **specs/ is the memory.** Any agent understands the project from `specs/` alone — no chat history.
- **One fact, one place.** BUSINESS = why, PRODUCT = what, tech-overview = how. Link, don't copy.
- **Nothing invented.** Gaps → `TODO:` / `NEEDS CLARIFICATION`, unverified → `UNVERIFIED`, web facts carry a URL.
- **Human gates.** Every stage stops, asks you, and suggests the next command. Nothing runs ahead.
- **Status board.** `specs/README.md` shows the current stage, artifact statuses and a decision log.
- Skills answer in your language (default: Russian), briefly.

## Setup (once)

1. **Create the ideas inbox**:
   ```bash
   mkdir -p ~/ideas/inbox
   ```
2. Optionally adjust the config at the top of `.claude/skills/factory-start/SKILL.md`:
   `PROJECTS_DIR` (default `..` — new projects are created next to the factory folder) and `IDEAS_INBOX`.

New projects are copied from the factory's last commit (`git archive HEAD`), so commit your changes
to the templates before starting a project. The factory may live inside a monorepo: projects created
inside a repo become part of it (no nested `git init`), and the init commit includes only their files.

A created project does **not** contain `factory-start` — it is the factory's entry skill only.
Inside a project, use `/validate-idea` and the following stages.

## Guides

### 1. Start a project from an idea

1. Drop an idea into the inbox, e.g. `~/ideas/inbox/market-scanner.md`:
   ```markdown
   # market scanner
   Binance scanner: abnormal volume + breakout, Telegram alert.
   ```
2. In the factory folder run `claude` and say **"start the factory"** (or `/factory-start`).
3. Confirm the project name. The factory creates `../market-scanner/`, copies the source to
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

`/validate-idea` writes four research notes to `specs/validation/` and a verdict to `specs/validation.md`:

- **GO** — proceed. **PIVOT** — viable after a scope/data-source change; you pick the pivot.
  **KILL** — a blocker with no workaround, or an existing tool already does it all.
- You answer ≤ 5 open questions one by one; answers land in `## Decisions`.
- Check the **riskiest assumption** and its 1-day test — it becomes the first build step.

It is a feasibility check, not market research (no TAM, GTM or financials).

### 4. Write the brief

`/project-brief` asks only what changes the product: user, success metric, goal, hard constraints.
Review `specs/PRODUCT.md`: every feature has a user story and EARS criteria such as
`WHEN volume > 3× 20-period average THE SYSTEM SHALL send a Telegram alert within 60 s`.
Fix vague criteria now — they become your acceptance tests. Confirm to move on.

### 5. Plan and review the tech

```bash
cd market-scanner && claude
/tech-plan      # writes specs/tech-overview.md, fills AGENTS.md → Stack & commands
/tech-review    # independent check, appends "## Round N" to specs/tech-review.md
```

- **PASS** → stage `tech-approved`.
- **PASS-with-fixes / FAIL** → run `/tech-plan` (fixes only the listed issues), then `/tech-review` again.
- After 3 rounds you choose: accept with known issues, cut scope, or start one more review cycle.

### 6. Build

Follow `## Build order` in `specs/tech-overview.md` and tick steps as you go; commands are in
`AGENTS.md → Stack & commands`. Set stage `building` in `specs/README.md` when you start and `done`
when the smoke test passes and every EARS criterion in `PRODUCT.md` is checked.

### 7. Change scope later

Run `/project-brief` and describe the change. It edits only the affected sections, bumps the version
(`_vN · date_`), moves removed features to Out of scope and logs the decision. If the tech plan is
affected, it marks it `outdated` and starts a new review cycle — rerun `/tech-plan` and `/tech-review`.

### 8. Use with other agents

- **Cursor** loads `.claude/skills` as is.
- **Codex** loads only `.agents/skills` ([docs](https://learn.chatgpt.com/docs/build-skills)).
  Run in the factory folder and in each project:
  ```bash
  ln -s .claude/skills .agents/skills
  ```
- Without AskUserQuestion or subagents, skills ask in plain text and work sequentially
  (`AGENTS.md` → Rules).

## Troubleshooting

| Problem | Fix |
|---|---|
| "Start Claude Code in the spec-factory folder" | `factory-start` only works from the factory folder — `cd` there and run `claude` |
| `Unknown command: /factory-start` | You are in a created project (it has no `factory-start`) — run the factory from its own folder, or use `/validate-idea` here |
| Project skills (`/validate-idea` …) not found | Start `claude` inside the project folder, not a parent/monorepo root |
| New project misses your latest template edits | Commit them in the factory first (projects copy the last commit) |
| "Folder exists and is not empty" | Pick another project name |
| `validate-idea` stops right away | `IDEA.md` has no Problem / Must-have yet — describe the idea |
| `project-brief` refuses to start | No `validation.md`, verdict KILL, or an undecided PIVOT — run `/validate-idea` |
| Review loops without converging | At the 3-round gate choose "cut scope" or "accept with known issues" |
| Lost track of where you are | Open `specs/README.md` — stage, statuses, decision log |

## Layout

```
AGENTS.md            rules for agents + Stack & commands
CLAUDE.md            @AGENTS.md
FACTORY.md           stage → command → input → output → gate (source of truth)
.gitignore           secrets (.env), deps, local DBs
.claude/skills/      factory-start, validate-idea, project-brief, tech-plan, tech-review
specs/README.md      project index: stage, artifact statuses, decision log
specs/IDEA.md        the idea (template)
specs/templates/     BUSINESS, PRODUCT, validation, tech-overview
```
