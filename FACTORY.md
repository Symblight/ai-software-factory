# FACTORY.md

Stage inputs, outputs, line budgets and gate questions. The flow — stages, transitions (from, to,
condition), gates — is `blueprint.json`, the only place; this file never restates a route.
`runtime/factory.mjs`: `check` validates the blueprint (`schemas/blueprint.schema.json`, then the flow; the plugin's also its
`scorers/`) and, in a project, lints `specs/*.md` (lines > 160, mojibake, budgets); `gates <stage>` prints a stage's gates
with their `default_when`; `next <stage>` prints a stage's transitions, `▶` = the one that holds (the Next line's source — never read
blueprint.json for it); `status <artifact> <status> [<stage>]` sets README rows; `board` shows time and tokens / cost units
per stage, and the factory scores per scorer.
`hooks/factory.sh` guards stage commands against the blueprint, records hard-gate approvals, journals
transitions and token usage (`specs/journal.jsonl`). `agents/` (factory-owned, shipped like skills):
`sf:factory-task-reviewer`, `sf:factory-eval-author` (sonnet), `sf:factory-plan-reviewer`, `sf:factory-verifier` (session model).
Round templates (`verify.md`, `deploy.md`, `operate.md`) are title-only by design — the round format is in each skill.

## Phases & tracks

| Phase | Commands |
|---|---|
| 1. Plan (specs: what + how) | `factory-start`, `/sf:discovery` (optional), `/sf:brief`, `/sf:tech-plan`, `/sf:tech-review`, `/sf:backlog` |
| 2. Build (code + proof) | `/sf:build`, `/sf:verify` |
| 3. Run (release + feedback) | `/sf:deploy`, `/sf:operate` ↻ |

Cross-cutting, not a phase: `factory-upgrade`, `factory-remove`, `/sf:ticket [<id>]` (a ticket from
`AGENTS.md → Tickets` → branch → the blueprint's stages → pull request; `Provider` / `Tickets` asked by
`factory-start`), `/sf:board` (tasks.md as a CLI kanban table —
mandatory; `/sf:backlog` asks where it lives: local, or + a one-way GitHub Projects mirror after each
stage that changes tasks.md or verify; also the flow metrics from the journal),
`/sf:architecture` (redraw / view the diagrams; `/sf:tech-plan` draws them after every write),
`/sf:approve <product | stack | deploy>` (typed by the user only: records a hard-gate approval when the
hook could not observe the gate answer).

One pipeline, two profiles: `type: app` = SDLC; `type: agent` = ADLC = the same stages plus the
agent-only lines, kept in `<skill>/agent.md` (read only by a `type: agent` project). Agent built without model
access (BUSINESS `Model access during build: no`): the model is faked at the HTTP boundary, fake scores never pass, evals stay
`pending: model access` = a verify Human check, named at the deploy gate. Shared by both: security (`## Security`, review check 12, verify check 9,
`Audit`), migration, release tag + changes, alert, maintenance in `/sf:operate`.

Tracks — every track changes specs before code. Route of a track: `blueprint.json → stages.<stage>.to`.

| Track | Entry command (`blueprint.json → entries`) |
|---|---|
| New project | `/sf:factory-start <idea>` |
| Feature | `/sf:brief` (update) |
| Small (`size: small`, set by `/sf:brief`; Size escalation → standard) | same as New project |
| Bug | `/sf:backlog fix "<bug>"` |
| Spec drift, no verify round wanted | `/sf:backlog gap` |
| Ticket (branch → pull request) | `/sf:ticket [<id>]` |

A `scope change` after the MVP is built (stage ≥ `verified`) → one record `C<n>` in
`specs/changes.md` (≤ 6 lines: why, ADDED / CHANGED / REMOVED ids, tasks, release): `/sf:brief` opens it (a
later spec gap adds its ids), `/sf:backlog` adds the tasks, `/sf:deploy` closes it. History only — PRODUCT.md is the spec.

## Stages

### `idea` — `factory-start` (global)

- Reads: idea source
- Writes (line budget): project folder, `specs/sources/`, `IDEA.md` (≤ 30)
- Gate (human): project name and location
- Location: a new subfolder (default) or the current folder (`.` / "here"); a folder with files
  gets only the missing files, nothing is overwritten
- `factory-start init [<name> | .]`: template only — no idea read. Idea files go to `specs/sources/`

### `idea` — `/sf:discovery` (optional)

- Reads: `IDEA.md`, idea files in `specs/sources/`
- Writes (line budget): `specs/sources/discovery.md` (≤ 60), `IDEA.md` (≤ 30); stage stays `idea`
- Gate (human): business interview, ≤ 10 topics, only the open ones; no technical decision

### `briefed` — `/sf:brief`

- Reads: `IDEA.md`; empty → fills it first from the idea files in `specs/sources/`;
  `specs/sources/discovery.md` if present
- Writes (line budget): `BUSINESS.md` (≤ 40), `PRODUCT.md` (≤ 90; type `app` | `agent`, size `small`
  | `standard` — agent adds guardrails + `E<n>` evals with label definitions, spend + latency
  limits; access criteria if reachable over a network; `Screens` for a UI); spec check before
  the gate: testable, no contradiction / duplicate, error criterion per feature and input, stable ids
- Gate (human): `(assumed)` values in one list question (accept all / change by number); **hard gate** —
  confirm `PRODUCT.md` (type, features, evals), asked after it is written, create and update; riskiest
  test without code → run now or later, answer logged

### `tech-planned` — `/sf:tech-plan`

- Reads: `PRODUCT.md`; sections of `BUSINESS.md`; last review round; README decision log;
  `stack.yml` — the user's stack choices (`TODO` key → asked, `auto` → Recommended; missing → created)
- Writes (line budget): `stack.yml` (answers), `tech-overview.md` (≤ 115; agent ≤ 135 with `## LLM`; `size: small` ≤ 60, fewer
  sections, no diagrams; `## Security`, `Migration`), `architecture.md` (≤ 100; agent ≤ 150 —
  Mermaid view, no own facts, redrawn on every write), `AGENTS.md → Stack & commands` (`Audit`;
  agent: `Evals` — eval runner, ready-made or own script, is an ADR and meets the same contract)
- Gate (human): stack interview (language, storage, data access, layout, distribution, configs;
  containers always asked; `size: small`: language + storage + containers); **hard gate** — the user approves
  stack + architecture on the written draft (`size: small`: stack only); open questions + diagram
  gaps asked only if any

### `tech-approved` — `/sf:tech-review`

- Reads: subagent: `BUSINESS.md`, `PRODUCT.md`, `tech-overview.md`, `architecture.md`, `AGENTS.md`
- Writes (line budget): `tech-review.md` + `## Round N` (report ≤ 25 lines; every issue cites a
  section + evidence, ≤ 3 minors, a spec-gap issue is tagged `→ PRODUCT`; round 2 only rechecks round 1)
- Gate (human): PASS (confirms `architecture.md` too): fix / accept per minor; round limit: accept
  with known issues / cut scope / one more cycle

### `tasked` — `/sf:backlog` (`/sf:backlog fix "<bug>"`, `/sf:backlog gap`)

- Reads: EARS ids (agent: + `E<n>`) of `PRODUCT.md`, `tech-overview.md → Build order, Components`,
  `BUSINESS.md → Assumptions` (riskiest)
- Writes (line budget): `tasks.md` (≤ 15 tasks, `size: small` ≤ 8; ≤ 3 lines per task); agent: 5 seed
  cases per `E<n>` in `evals/`; `AGENTS.md → Board` (`local` | `github <owner> <number>`); fix mode: one
  fix task `(fix · bug · <EARS ids>)`, its regression test named with that id; gap mode: `(fix · gap ·
  <ids>)` tasks for EARS ids without a task or a test, never a change to an existing task
- Mandatory question (rule 7): board location, asked once. Gate (human): app with coverage N/N and no open
  `Needs clarification` → `confirmed`, no question; agent: confirm evals N/N + seed cases (expected
  values from the user); fix mode: code wrong / spec gap / not a bug, then confirm the fix task; gap
  mode: no question

### `building` — `/sf:build` (`/sf:build T<n>`)

- Reads: one task + the spec lines it references + `tasks.md → ## Notes`
- Writes (line budget): code + tests, ticked task (ticked last, after tests and review); each new
  test's failing line kept as red evidence; `tasks.md → ## Notes` (≤ 10 lines, ≤ 1 per task:
  code facts for later builders, never decisions); one e2e test per feature (`F<n> e2e …`) through
  the real entry point; ≤ 1 property test per feature (`<id> property …`, its widest-input
  criterion), no new dependency; a fresh subagent reviews a task with `F` ids before it is accepted
  (before the tick — `skills/build/review.md`:
  spec compliance, then code quality; report ≤ 8 lines; `fix` findings fixed in the task, an
  unhandled error at a new input boundary always `fix`; ≤ 2 reviewer calls per task; `size: small` → no review);
  agent: datasets grown from seeds, hold-out + `evals/redteam.jsonl` by an independent agent,
  judge agreement on ≥ 20 user-labelled cases, baseline (model vs fallback)
- Gate (human): no question; `· tests <n>` on the ticked task; drift → specs first; review still
  `FIX` after its one re-review → asked; a test still red after 3 attempts → asked

### `verified` — `/sf:verify`

- Reads: subagent: `PRODUCT.md`, `tech-overview.md`, `tasks.md`, `AGENTS.md`, code
- Writes (line budget): `verify.md` + `## Round N` (report ≤ 25 lines; check 7 hostile-input sweep
  in round 1 only, listed classes only (off-list → minor at most), its probes listed on a `Probes:` line; later rounds
  recheck, a ✅ probe is final unless its boundary's code changed — a new finding keeps its severity as `(late)`: blocker /
  major → the user decides, minor → like any minor; test count never drops; check 9 security: audit, secrets, access,
  lockfile, token scope; a missing property test → minor; agent: + evals at threshold, red team 100%, cost, latency p95); FAIL → fix tasks;
  `confirmed` → `### Factory scores · self-graded` (one row per `scorers/*/scorer.md` that applies; `factory board`
  sums them per scorer) + `### Factory feedback` (≤ 5 lines by the main thread, `None` valid; suggestions only, never applied)
- Gate (human): fix / accept per major (on PASS) and per minor; nothing to fix → no question (`## Human
  checks` never block: README `Human checks: open`, named again at the `/sf:deploy` gate); check-7 inputs
  no criterion covers → no fix task, `### Spec gap` (covered inputs of the same issue → one fix task);
  round limit (a `spec gap` Reset keeps the count): keep fixing / cut scope / accept with known issues
  (accept → `### Accepted by user`, which `/sf:deploy` honours; never a committed secret or a successful
  injection)

### `deployed` — `/sf:deploy`

- Reads: `AGENTS.md → Stack & commands` (Deploy, Prod smoke, Rollback, Logs; agent: + Evals);
  `tech-overview.md → Run & deploy`, `Migration` (agent: + `## LLM`, last verify round)
- Writes (line budget): deploy, `deploy.md` + `## Round N` (≤ 15 lines; changes since the last
  release), local tag `deploy-<N>`; open `changes.md` records → `Shipped:`
- Gate (human): Deploy `none` → round `skipped`, no question; missing keys → asked (Deploy config);
  **hard gate** — the deploy is approved before every run of the `Deploy` command (migration + its
  revert named); agent: check 8 passed or accepted, optional canary (share, duration, metric +
  threshold) → promote asked, prod smoke + eval sample (no real external writes), release = sha +
  prompts + model; smoke fail → rollback / keep (agent: restores all three); rollback fail → restore
  / offline / keep; not DEPLOYED → cause asked: config / code (fix task) / environment; DEPLOYED →
  README `Next operate: <date>`

### `operating` — `/sf:operate`

- Reads: `AGENTS.md → Logs`; `BUSINESS.md → MVP success metrics`; `specs/sources/feedback/`;
  `PRODUCT.md` EARS ids; last deploy / operate round timestamps (agent: + Evals, `## LLM`, last
  release + eval scores)
- Writes (line budget): `operate.md` + `## Round N` (≤ 25 lines; audit CVEs; agent: + quality,
  cost/task, latency vs limit, eval sample every round, model retirement); fix tasks; Logs set →
  `AGENTS.md → Logs`, `tech-overview.md → Run & deploy`
- Gate (human): user picks do / skip per proposed action: core feature down → rollback first; bug,
  CVE → fix task; deferred actions → log line; metric miss → keep / iterate / rethink scope; agent:
  model changed → re-run Evals (full / sample asked), drop → fix task; eval gap → cases (expected
  from user); cost or latency over the limit, model retirement → asked

Every stage updates `specs/README.md` and names the next command — the `blueprint.json` transition that holds;
round limits: `blueprint.json → stages.<stage>.max_rounds`. **Diagram rule:** a tech-overview version
bump outside `/sf:tech-plan` (brief update, build drift guard, deploy config, operate Logs) → `architecture.md` =
`outdated` only if it changes Components, Interfaces, Data model or External APIs (`/sf:architecture` or the next
`/sf:tech-plan` / `/sf:tech-review` redraws it), else only its `from tech-overview vN` header is updated; `skipped`
stays `skipped`. Line budgets are caps, not targets; over budget → cut prose, not facts. Questions and gates:
`AGENTS.md` rule 7; line length: rule 5. A `spec gap` `## Reset` keeps a round count; `scope change` and
`new cycle` restart it. Round budgets cover the report only, not the `###` sections added under it; the subagent
brief (`skills/<stage>/sf:brief.md`) states the limits, a report still over is recorded whole (`· over
budget`), never cut.

Factory upgrade: inside a project, `/factory-upgrade` (global) brings skills, templates, `FACTORY.md`,
`CLAUDE.md`, `AGENTS.md` rules, `blueprint.json` and the hook runtime to the last commit on the factory's git
`origin` and appends new `.gitignore` lines; a project without a blueprint also gets a journal started at its stage.
Project specs and code are never touched; `## Stack & commands` only gains missing keys as `TODO`.

## Artifact statuses (`specs/README.md`)

`—` not started · `draft` written, not confirmed · `confirmed` approved by the user, or written with no open decision (rule 7) · `skipped` skipped by the user · `outdated` needs rerun after a scope change

## What to fill in by hand

Nothing with `factory-start <idea>`. After `factory-start init`: put the idea file(s) into
`specs/sources/` (or fill `specs/IDEA.md`).
