# FACTORY.md

Source of truth for factory commands. Skills and `AGENTS.md` must match it.

## Phases & tracks

| Phase | Commands | Ends at (gate) |
|---|---|---|
| 1. Plan (specs: what + how) | `factory-start`, `/discovery` (optional), `/brief`, `/tech-plan`, `/tech-review`, `/backlog` | `tasks.md` confirmed; inner loop `/auto plan` |
| 2. Build (code + proof) | `/build`, `/verify` | `/verify` PASS, nothing left to fix → `verified`; inner loop `/auto build` |
| 3. Run (release + feedback) | `/deploy`, `/operate` ↻ | each operate round feeds a track below |

Cross-cutting, not a phase: `/auto`, `factory-upgrade`, `/board` (tasks.md as a CLI kanban table —
mandatory; `/backlog` asks where it lives: local, or + a one-way GitHub Projects mirror after each
stage that changes tasks.md or verify),
`/architecture` (redraw / view the diagrams; `/tech-plan` draws them after every write).

One pipeline, two profiles: `type: app` = SDLC; `type: agent` = ADLC = the same stages plus the
agent-only lines. Shared by both: security (`## Security`, review check 12, verify check 9,
`Audit`), migration, release tag + changes, alert, maintenance in `/operate`.

Tracks — every track changes specs before code.

| Track | Plan | Build | Run |
|---|---|---|---|
| New project | `factory-start` → `/brief` → `/tech-plan` ⇄ `/tech-review` → `/backlog` | `/build` ⇄ `/verify` | `/deploy` → `/operate` |
| Feature | `/brief` (update) → stack / components / data model affected? yes → `/tech-plan` ⇄ `/tech-review`; EARS-only → skip → `/backlog` (update) | same | same |
| Small (`size: small`: app, ≤ 3 features, no network, no other people's data) | `/brief` → `/tech-plan` (≤ 60 lines, stack gate only) → `/backlog` (≤ 8) — no `/tech-review`, no diagrams | `/build` ⇄ `/verify` (max 2 rounds) | same |
| Bug | `/backlog fix "<bug>"` — EARS id covers it (code wrong) → fix task `(fix · bug · <EARS ids>)`, regression test named with that id; no EARS id (spec gap) → `/brief` (update) first, then `/backlog fix` | `/build T<n>` ⇄ `/verify` | `/deploy` → `/operate` |

Bugs also arrive as fix tasks from `/verify` FAIL, `/deploy`, `/operate` — they skip Plan.
Code drifted from the spec, no verify round wanted → `/backlog gap` appends `(fix · gap · <ids>)`
tasks for EARS ids without a task or a test; it never changes an existing task.
A `scope change` after the MVP is built (stage ≥ `verified`) → one record `C<n>` in
`specs/changes.md` (≤ 6 lines: why, ADDED / CHANGED / REMOVED ids, tasks, release): `/brief` opens it (a
later spec gap adds its ids), `/backlog` adds the tasks, `/deploy` closes it. History only — PRODUCT.md is the spec.

## Stages

### `idea` — `factory-start` (global)

- Reads: idea source
- Writes (line budget): project folder, `specs/sources/`, `IDEA.md` (≤ 30)
- Gate (human): name; then runs `brief` with its gate
- Location: a new subfolder (default) or the current folder (`.` / "here"); a folder with files
  gets only the missing files, nothing is overwritten
- `factory-start init [<name> | .]`: template only — no idea, no `brief`. Idea files go to
  `specs/sources/`, then `/brief`

### `idea` — `/discovery` (optional)

- Reads: `IDEA.md`, idea files in `specs/sources/`
- Writes (line budget): `specs/sources/discovery.md` (≤ 60), `IDEA.md` (≤ 30); stage stays `idea`
- Business interview, ≤ 10 topics, only the open ones; no technical decision. No gate → `/brief`

### `briefed` — `/brief`

- Reads: `IDEA.md`; empty → fills it first from the idea files in `specs/sources/`;
  `specs/sources/discovery.md` if present
- Writes (line budget): `BUSINESS.md` (≤ 40), `PRODUCT.md` (≤ 90; type `app` | `agent`, size `small`
  | `standard` — agent adds guardrails + `E<n>` evals with label definitions, spend + latency
  limits; access criteria if reachable over a network; `Screens` for a UI); spec check before
  the gate: testable, no contradiction / duplicate, error criterion per feature and input, stable ids
- Gate (human): `(assumed)` values in one list question (accept all / change by number); confirm
  `PRODUCT.md` (type, features, evals); riskiest test without code → run now or later, answer logged

### `tech-planned` — `/tech-plan`

- Reads: `PRODUCT.md`; sections of `BUSINESS.md`; last review round; README decision log;
  `stack.yml` — the user's stack choices (`TODO` key → asked, `auto` → Recommended; missing → created)
- Writes (line budget): `stack.yml` (answers), `tech-overview.md` (≤ 115; agent ≤ 135 with `## LLM`; `size: small` ≤ 60, fewer
  sections, no diagrams, no `/tech-review`; `## Security`, `Migration`), `architecture.md` (≤ 100; agent ≤ 150 —
  Mermaid view, no own facts, redrawn on every write), `AGENTS.md → Stack & commands` (`Audit`;
  agent: `Evals` — eval runner, ready-made or own script, is an ADR and meets the same contract)
- Gate (human): stack interview (language, storage, data access, layout, distribution, configs;
  containers only on request), then the user approves stack + architecture (before writing;
  `size: small`: language + storage, stack only); open questions + diagram gaps asked only if any →
  `/tech-review` (`size: small` → `/backlog`)

### `tech-approved` — `/tech-review`

- Reads: subagent: `BUSINESS.md`, `PRODUCT.md`, `tech-overview.md`, `architecture.md`, `AGENTS.md`
- Writes (line budget): `tech-review.md` + `## Round N` (report ≤ 25 lines)
- Gate (human): PASS (confirms `architecture.md` too) → `/backlog` (minors to fix → `/tech-plan`
  revision first, no new round); else `/tech-plan` (max 2 rounds — round 2 only rechecks round 1;
  then the user decides); every issue cites a section + evidence, ≤ 3 minors; issue tagged `→
  PRODUCT` (spec gap) → also `/brief`

### `tasked` — `/backlog` (`/backlog fix "<bug>"`, `/backlog gap`)

- Reads: EARS ids (agent: + `E<n>`) of `PRODUCT.md`, `tech-overview.md → Build order, Components`,
  `BUSINESS.md → Assumptions` (riskiest)
- Writes (line budget): `tasks.md` (≤ 3 lines per task); agent: 5 seed cases per `E<n>` in `evals/`;
  `AGENTS.md → Board` (asked once, never skipped: `local` | `github <owner> <number>`)
- Gate (human): board location, asked once; app with coverage N/N → `confirmed`, no question; agent: confirm evals N/N + seed
  cases (expected values from the user); fix mode: confirm fix task → `/build T<n>`; spec gap →
  `/brief` first; gap mode: tasks appended, no question → `/build`

### `building` — `/build` (`/build T<n>`)

- Reads: one task + the spec lines it references + `tasks.md → ## Notes`
- Writes (line budget): code + tests, ticked task (ticked last, after tests and review); each new
  test's failing line kept as red evidence; `tasks.md → ## Notes` (≤ 10 lines, ≤ 1 per task:
  code facts for later builders, never decisions); one e2e test per feature (`F<n> e2e …`) through
  the real entry point; ≤ 1 property test per feature (`<id> property …`, its widest-input
  criterion), no new dependency; a fresh subagent reviews a task with `F` ids before it is accepted
  (`/build`: before the tick; `/auto build`: before the commit — `.claude/skills/build/review.md`:
  spec compliance, then code quality; report ≤ 8 lines; `fix` findings fixed in the task, an
  unhandled error at a new input boundary always `fix`; ≤ 2 reviewer calls per task; `size: small` → no review);
  agent: datasets grown from seeds, hold-out + `evals/redteam.jsonl` by an independent agent,
  judge agreement on ≥ 20 user-labelled cases, baseline (model vs fallback)
- Gate (human): no question; `· tests <n>` on the ticked task; drift → specs first; review still
  `FIX` after its one re-review → asked; a test still red after 3 attempts → asked

### `verified` — `/verify`

- Reads: subagent: `PRODUCT.md`, `tech-overview.md`, `tasks.md`, `AGENTS.md`, code
- Writes (line budget): `verify.md` + `## Round N` (report ≤ 25 lines; check 7 hostile-input sweep
  in round 1 only, listed classes only (off-list → minor at most), its probes listed on a `Probes:` line; later rounds
  recheck, a ✅ probe is final unless its boundary's code changed — a new finding keeps its severity as `(late)`: blocker /
  major → the user decides, minor → like any minor; test count never drops; check 9 security: audit, secrets, access,
  lockfile, token scope; a missing property test → minor; agent: + evals at threshold, red team 100%, cost, latency p95); FAIL → fix tasks
- Gate (human): PASS → fixes chosen → `/build`, `/verify`; none → `verified`, no question (`## Human
  checks` never block: README `Human checks: open`, named again at the `/deploy` gate) → `/deploy`;
  FAIL → `/build`; check-7 inputs no criterion covers → no fix task, `/brief` (spec gap; covered
  inputs of the same issue → one fix task); FAIL in round ≥ 3 (`size: small`: 2) (a `spec gap` Reset
  keeps the count) → user decides (accept → `### Accepted by user`, which `/deploy` honours; never
  a committed secret or a successful injection)

### `deployed` — `/deploy`

- Reads: `AGENTS.md → Stack & commands` (Deploy, Prod smoke, Rollback, Logs; agent: + Evals);
  `tech-overview.md → Run & deploy`, `Migration` (agent: + `## LLM`, last verify round)
- Writes (line budget): deploy, `deploy.md` + `## Round N` (≤ 15 lines; changes since the last
  release), local tag `deploy-<N>`; open `changes.md` records → `Shipped:`
- Gate (human): Deploy `none` → deploy `skipped` (round written), next `/operate`; missing keys →
  asked (Deploy config); deploy approved before it runs, no Recommended option (migration + its
  revert named); agent: check 8 passed or accepted, optional canary (share, duration, metric +
  threshold) → promote asked, prod smoke + eval sample (no real external writes), release = sha +
  prompts + model; smoke fail → rollback / keep (agent: restores all three); rollback fail → restore
  / offline / keep; not DEPLOYED → cause: config (`/deploy`) / code (fix task → `/build`) /
  environment; DEPLOYED → `/operate`, README `Next operate: <date>`

### `operating` — `/operate`

- Reads: `AGENTS.md → Logs`; `BUSINESS.md → MVP success metrics`; `specs/sources/feedback/`;
  `PRODUCT.md` EARS ids; last deploy / operate round timestamps (agent: + Evals, `## LLM`, last
  release + eval scores)
- Writes (line budget): `operate.md` + `## Round N` (≤ 25 lines; audit CVEs; agent: + quality,
  cost/task, latency vs limit, eval sample every round, model retirement); fix tasks; Logs set →
  `AGENTS.md → Logs`, `tech-overview.md → Run & deploy`
- Gate (human): user picks actions: core feature down → rollback first; fix → `/build`; CVE → fix
  task; deferred actions → log line; new behaviour → `/brief`; metric miss → keep / iterate /
  rethink scope (`/brief`); agent: model changed → re-run Evals (full / sample asked), drop → fix
  task; eval gap → cases (expected from user) or `/brief`; cost over → keep / `/tech-plan` /
  `/brief`

Every stage updates `specs/README.md` and suggests the next command. **Diagram rule:** a tech-overview version
bump outside `/tech-plan` (brief update, build drift guard, deploy config, operate Logs) → `architecture.md` =
`outdated` only if it changes Components, Interfaces, Data model or External APIs (`/architecture` or the next
`/tech-plan` / `/tech-review` redraws it), else only its `from tech-overview vN` header is updated; `skipped`
stays `skipped`. Line budgets are caps, not targets; over budget → cut prose, not facts. Questions and gates:
`AGENTS.md` rule 7; line length: rule 5. A `spec gap` `## Reset` keeps a round count; `scope change` and
`new cycle` restart it. Round budgets cover the report only, not the `###` sections added under it; the subagent
brief (`.claude/skills/<stage>/brief.md`) states the limits, a report still over is recorded whole (`· over
budget`), never cut.

Factory upgrade: inside a project, `/factory-upgrade` (global) brings skills, templates, `FACTORY.md`,
`CLAUDE.md` and `AGENTS.md` rules to the last commit on the factory's git `origin` and appends new
`.gitignore` lines.
Project specs and code are never touched; `## Stack & commands` only gains missing keys as `TODO`.

## Auto mode (`/auto plan` · `/auto build`)

Optional; the user starts it per run — never a stored flag. Runs the inner loop without a gate per
step and stops at the first point that needs a person:
- `plan`: `/tech-review` → not PASS → `/tech-plan` (revision, redraws the diagrams) →
  `/tech-review` … Stops on PASS, round 2, a new diagram gap,
  any Gate (stack, components, storage, deploy, external API), any issue not fixed or tagged `→ PRODUCT`.
- `build`: on a local branch `auto/<date>`; `/build` per unticked task, each in a fresh subagent;
  the builder returns `DONE` | `DONE_WITH_CONCERNS` | `NEEDS_CONTEXT` (answered once, only with a
  quote from `specs/`) | `BLOCKED`; after each `DONE` the main thread runs `Test` and the task
  review itself (`FIX` → one more build run, one re-review, else stop), then ticks and commits
  the task → `/verify` (round
  committed) → FAIL → fix tasks → … A rerun reuses its `auto/…` branch. Minors of a FAIL round are
  deferred to the next stop gate. Stops on PASS, the round limit, a spec gap, a `(late)`
  blocker / major, any Stop-and-ask or drift-guard question, ≤ 20 build runs per `/auto`.
- Never (ends the run): stack & architecture approval, a Gate in `/tech-plan`, not fixing an issue, `## Reset`,
  `/backlog`, `/deploy`, `/operate`, `/brief`, push, merge, commits outside the `auto/…` branch. One decision-log line per run.

## Artifact statuses (`specs/README.md`)

`—` not started · `draft` written, not confirmed · `confirmed` approved by the user, or written with no open decision (rule 7) · `skipped` skipped by the user · `outdated` needs rerun after a scope change

## What to fill in by hand

Nothing with `factory-start <idea>`. After `factory-start init`: put the idea file(s) into
`specs/sources/` (or fill `specs/IDEA.md`), then run `/brief`.
