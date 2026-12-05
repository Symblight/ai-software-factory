# Migration: spec-factory v1 → v2

- **v1** — `main` up to `74c7381`: skills only, one hook (`test-on-stop.sh`), `/auto`.
- **v2** — the `blueprint` branch: the flow in `blueprint.json`, a hook runtime that guards stages and
  hard gates and keeps a journal, `/approve`, `/ticket`, `/factory-remove`. `/auto` is removed.

`/factory-upgrade` does the migration. This file lists what changes and what you do by hand.
The details of each step: `README.md` → guide 9 and `specs/templates/factory-upgrade/SKILL.md`.

## Before you start

| Need | Why |
|---|---|
| Node.js ≥ 16 on `PATH` | Runs the guard (`.claude/hooks/factory.mjs`). Without it: guard off, one warning per session; the gates still ask |
| v2 on the factory `origin/HEAD` (merged, pushed) | `/factory-upgrade` takes the last commit on `origin` — an unmerged `blueprint` branch is not seen |
| Clean project tree (`git status --short` empty) | The upgrade is one reviewable commit |
| No open `/auto` run in the project | `/auto` is gone in v2 |

## Steps

1. **Update the global skills** — the v1 `factory-upgrade` does not know the runtime. In the factory folder:
   ```bash
   for s in factory-start factory-upgrade factory-remove; do
     cp -r specs/templates/$s ~/.claude/skills/
     f=~/.claude/skills/$s/SKILL.md
     sed -i.bak "s|^FACTORY_DIR = .*|FACTORY_DIR = $(pwd)|" "$f" && rm "$f.bak"
   done
   ```
   `factory-remove` is new. Restart Claude Code.
2. **Upgrade each project** — in the project folder: `claude`, then `/factory-upgrade`.
   - Plan: **apply all** (Recommended).
   - Extra files: **delete** `.claude/skills/auto/` (removed in v2).
   - The upgrade then runs `factory.mjs install`, `migrate` and `manifest` (see below).
3. **Read the report** and do what it names:
   - `not migrated, the user approves again: <gate>` → type `/approve <gate>` yourself.
   - `guard is not installed` → install Node.js, or you kept your own `blueprint.json` / `factory.mjs`.
4. **Set the new AGENTS.md keys** (`## Stack & commands`, appended as `TODO`):
   - `Provider: github | gitlab` — where pull requests go (`gitlab`: branches stay local for now).
   - `Tickets: local | github <owner> <project-number>` — where `/ticket` takes tickets from.
5. **Commit** the upgrade (the report offers it) and restart Claude Code.

## What changes in a project

| Area | v1 | v2 |
|---|---|---|
| Flow, transitions, gates | prose in skills, `FACTORY.md`, `README.md` | `blueprint.json` only; skills name `stages.<stage>.to` |
| Hooks | `test-on-stop.sh` | + `factory.sh` → `factory.mjs` on several events; `install` adds them, your own hooks stay |
| Stage commands | always run | guard checks `blueprint.json` `requires`; blocked → `<stage> blocked: …` + `Allowed now` |
| Hard gates (PRODUCT, stack, deploy) | asked by the skill | recorded by the hook, bound to PRODUCT.md / tech-overview gated facts / commit; a change voids it |
| Gate fallback | — | `/approve product \| stack \| deploy`, typed by you only |
| Journal | — | `specs/journal.jsonl`: stage changes, blocks, approvals; agent edits denied in `.claude/settings.json` |
| Flow metrics | — | `node .claude/hooks/factory.mjs board`, also under `/board` |
| `/auto plan`, `/auto build` | loop until PASS or a decision | removed — run each stage yourself |
| Tickets | — | `/ticket [<id>]`: branch `ticket/<id>-<slug>` → stages → pull request; `specs/tickets.md` or GitHub Projects |
| Branches | — | AGENTS.md rule 12: every task on a new branch, ends with a pull request; the guard blocks `gh pr merge` and force-push |
| Containers | — | `/tech-plan` asks `containers: docker \| kubernetes \| pm2 \| none` (`specs/stack.yml`) |
| Removal | by hand | `/factory-remove`: deletes only unchanged factory files (`.claude/factory-manifest.json`) |

## What `migrate` does to your state

- Starts `specs/journal.jsonl` at the current README stage; an existing journal → `no change`.
- Adds one `migrated` approval per hard gate the stage is past. A gate not covered → `/approve <gate>`.
- Never edits specs, code or `README.md`. Writes only `.claude/settings.json`, the journal, the manifest.

## Known issues after the upgrade

| Problem | Fix |
|---|---|
| A stage command is blocked | The message names the failed condition and `Allowed now`; run one of those |
| A gate asks again after the upgrade | The approval is bound to content; the file changed since — answer the gate again |
| `factory guard is off: Node.js not found` | Install Node.js ≥ 16 |
| `/auto` not found | Removed in v2; run the stage commands one by one |
| `/factory-upgrade` still installs v1 | v2 not on the factory's `origin/HEAD` yet — merge and push it first |

## Roll back

`git revert <upgrade commit>` in the project. Then reinstall the v1 global skills from a v1 checkout
(`git -C <factory> worktree add /tmp/factory-v1 74c7381`, Setup step 1 there) and restart Claude Code.
