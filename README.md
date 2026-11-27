# spec-factory

A lightweight spec-driven "software factory" for turning an idea into a small project (MVP in ≤ 1 week).
It runs in Claude Code as a set of [Agent Skills](https://agentskills.io) — plain `SKILL.md` files.
Cursor reads `.claude/skills` natively; Codex needs a symlink (see [Other agents](#other-agents)).

No orchestrator scripts, no hooks, no CI. Just skills + markdown artifacts in `specs/`:

```
idea ──factory-start──▶ IDEA.md
     ──validate-idea──▶ validation.md   (4 parallel research subagents → GO / PIVOT / KILL)
     ──project-brief──▶ BUSINESS.md (why) + PRODUCT.md (what, EARS criteria)
     ──tech-plan──────▶ tech-overview.md (how)
     ──tech-review────▶ tech-review.md  (independent check; ↻ tech-plan on issues, max 3 rounds)
     ──▶ build
```

Every stage stops at a human gate and suggests the next command. Progress, statuses and decisions
live in `specs/README.md`. Details: [FACTORY.md](FACTORY.md), agent rules: [AGENTS.md](AGENTS.md).

## Setup (once)

1. **Publish your copy** of this repo on GitHub (as a template), e.g.:
   ```bash
   gh repo create spec-factory --public --source=. --push
   gh repo edit --template
   ```
2. **Set your GitHub user** in `.claude/skills/factory-start/SKILL.md`:
   `TEMPLATE_REPO = <YOUR_GH_USER>/spec-factory` → e.g. `TEMPLATE_REPO = octocat/spec-factory`.
3. **Install the entry skill globally** (it runs before a project exists):
   ```bash
   mkdir -p ~/.claude/skills && cp -r .claude/skills/factory-start ~/.claude/skills/
   ```
4. **Create the ideas inbox**:
   ```bash
   mkdir -p ~/ideas/inbox
   ```
   Processed ideas are moved to `~/ideas/inbox/done/` (never deleted).

## Usage

1. Drop an idea into the inbox, e.g. `~/ideas/inbox/market-scanner.md`:
   ```markdown
   # market scanner
   Binance scanner: abnormal volume + breakout, Telegram alert.
   ```
2. In your projects folder start Claude Code and say **"start the factory"** (or `/factory-start`).
   Other sources work too: a file path (.md/.txt/.pdf/.docx), a claude.ai artifact link, a Google Doc,
   a GitHub link, any URL or plain text.
3. The factory creates `./market-scanner/`, saves the source to `specs/sources/`, fills
   `specs/IDEA.md`, runs **validate-idea** and, on GO, **project-brief** — asking you at each gate.
4. Continue stage by stage inside the project:
   ```bash
   cd market-scanner && claude
   /tech-plan
   /tech-review     # repeat /tech-plan → /tech-review until PASS (max 3 rounds)
   ```
5. Build following `specs/tech-overview.md`; commands are in `AGENTS.md → Stack & commands`.

Changing scope later: `/project-brief` (update mode) — it versions the files and tells you
whether `tech-plan` + `tech-review` must be rerun.

No inbox? Fill `specs/IDEA.md` by hand in a fresh copy of the template and start with `/validate-idea`.

## Other agents

- **Cursor** loads `.claude/skills` and `~/.claude/skills` as is.
- **Codex** loads only `.agents/skills` and `~/.agents/skills`
  ([docs](https://learn.chatgpt.com/docs/build-skills)):
  ```bash
  ln -s .claude/skills .agents/skills                                  # in each project
  mkdir -p ~/.agents/skills && cp -r .claude/skills/factory-start ~/.agents/skills/
  ```
- Without AskUserQuestion or subagents, skills fall back to plain-text questions and sequential work
  (`AGENTS.md` → Rules).

## Layout

```
AGENTS.md            rules for agents + Stack & commands
CLAUDE.md            @AGENTS.md
.gitignore           secrets (.env), deps, local DBs
FACTORY.md           stage → command → input → output → gate
.claude/skills/      factory-start, validate-idea, project-brief, tech-plan, tech-review
specs/README.md      project index: stage, artifact statuses, decision log
specs/IDEA.md        the idea (template)
specs/templates/     BUSINESS, PRODUCT, validation, tech-overview
```

## Principles

- Everything an agent needs is in `specs/` — no chat history required.
- BUSINESS = why, PRODUCT = what, tech-overview = how. No duplicated facts.
- Nothing invented: gaps are `TODO:` / `NEEDS CLARIFICATION`, unverified facts `UNVERIFIED`, web facts carry a URL.
- Skills answer in the user's language (default: Russian), briefly.
