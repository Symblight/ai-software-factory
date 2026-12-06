---
name: architecture
description: Draws the architecture of the app or AI agent as Mermaid diagrams — context, components, key flows, data model; for an agent also the agent loop with guardrails and trust boundary — into specs/architecture.md, derived only from specs/tech-overview.md, syntax-checked. Not a stage: /sf:tech-plan runs its steps after every write of tech-overview. Use standalone to redraw outdated diagrams or when the user asks to see / draw / diagram the architecture.
disable-model-invocation: true
---

# architecture

`factory` not on PATH → `node "${CLAUDE_PLUGIN_ROOT}/runtime/factory.mjs"` in its place.

Writes `specs/architecture.md` (template `${CLAUDE_PLUGIN_ROOT}/templates/architecture.md`, ≤ 100 lines; agent ≤ 150).
It is a **view** of `specs/tech-overview.md`: it adds no facts. Not a stage and no gate: `/sf:tech-plan`
runs `## Steps` after every write of tech-overview; standalone → `## Standalone`. Reads `tech-overview.md` in full;
from `specs/PRODUCT.md` only the header (`type:`), feature headings and their `As a <user>` lines,
and `## Agent behavior` (agent).

## Preconditions

- No tech-overview.md → stop.
- Standalone, architecture.md header `from tech-overview vN` = the current tech-overview version
  → show how to view it; regenerate only if the user asks. Otherwise (missing, older source) → generate.
- Always regenerate the whole file (it is derived; history is in git). Version `vN+1`.

## Diagrams

One `mermaid` block per section; a section whose source is empty → `- none (<why>)`, no diagram.

| Section | Mermaid | Source in tech-overview | Shows |
|---|---|---|---|
| `## Context` | `flowchart LR` | Context, External APIs, Run & deploy, Security; PRODUCT `As a` users | actors → system → external APIs, storage, deploy target; authn / authz on each entry edge |
| `## Components` | `flowchart LR` | Components (+ Flow line), Interfaces, External APIs | every component with its feature ids, data flow, storage, externals |
| `## Key flows` | `sequenceDiagram` | Components, Interfaces, PRODUCT feature order | 1–2 flows in one block each: the first core feature and, if different, the riskiest-assumption one; one `alt` error path each |
| `## Data model` | `erDiagram` | Data model | entities, keys, relations |
| `## Agent loop` (agent) | `flowchart TD` | `## LLM`, Components; PRODUCT `## Agent behavior` (tools, guardrail ids) | input → input check → LLM (model, prompt file) → tool call → allowlist / approval → tool → output check → reply; trace log |
| `## Evals` (agent) | `flowchart LR` | `## LLM → Evals` | dataset `E<n>` → runner → agent (LLM real) → judge → score vs threshold |

## Rules

1. **Nothing invented.** Node names = exact names from tech-overview (component, API, entity,
   storage). Every edge traces to the Flow line, Interfaces, External APIs or `## LLM`. A box or
   arrow the plan doesn't state → don't draw it; add `G<n> <missing fact> → /sf:tech-plan` to `## Gaps`.
2. **Complete.** Every Components row appears in `## Components`; every external API and storage
   in `## Context`. A component with no edge in or out → a gap.
3. **Labels carry ids.** Component nodes show their `Serves` ids (`"Parser<br/>F1, F2"`); guardrail
   nodes show the guardrail EARS id; eval nodes show `E<n>`.
4. **Agent trust boundary.** In `## Agent loop`, a `subgraph untrusted` holds every source of
   untrusted text (user input, web, files, tool output). Every path from it to a write / external
   tool passes a guardrail node; a path that doesn't → draw it with `-.->|"no guardrail"|` and add
   a gap (prompt injection).
5. **Shapes.** Actor / person `(["…"])` · component `["…"]` · storage `[("…")]` · external API
   `{{"…"}}` · guardrail `{"…"}` · deploy target as a `subgraph` (`none` → `subgraph local["Local machine"]`). No themes, no `style`, no `click`.
6. **Syntax-safe.** Node ids `[A-Za-z0-9_]` only; every label in double quotes; no raw `"` `;` `#`
   inside labels; line breaks `<br/>`; ≤ 15 nodes per diagram (more → group into a `subgraph`).
   `erDiagram` attribute types are single words (`string`, `int`, `datetime`), keys `PK` / `FK`.
7. **Lean.** Under each diagram ≤ 2 bullet lines (only what the picture can't show). No prose.

## Steps

1. Read the sources (narrowly). Note type `app | agent` (missing → `app`; drop agent sections).
2. Write `specs/architecture.md`: header `_vN · <date> · from tech-overview v<M>_`, sections in the
   table order, then `## Gaps` (`- none` if empty).
3. **Validate.** Render every block to a temp dir, never into `specs/`, never installing:
   ```bash
   d=$(mktemp -d) && npx --no-install @mermaid-js/mermaid-cli -i specs/architecture.md -o "$d/arch.md" -q && ls "$d"
   ```
   Error → fix the block (rule 6), rerun (≤ 3 tries); still failing → header gets ` · render
   UNVERIFIED` and the failing section is named in `## Gaps`. No Node / mermaid-cli not installed
   → ` · render UNVERIFIED` only, say so; install from the network (`npx -y …`) only if asked.
4. `factory status architecture.md draft` (Rule 8). Standalone only: log `<date> | architecture vN: <k> diagrams, <g> gaps | architecture.md`.

## Standalone (`/sf:architecture`)

Run `## Steps`, then show the section list, `## Gaps`, and how to view: GitHub / VS Code / JetBrains
Markdown preview render Mermaid; the SVGs from step 3 are in `<temp dir>` (`open <file>.svg` on
macOS). No stage change; status `draft` (→ `confirmed` by a `/sf:tech-review` PASS; stage
already **tech-approved** or later → `confirmed` if `## Gaps` is `- none`).
- Only layout, grouping or labels change here. A change to components, flows, storage or APIs, or
  an open gap, is a plan change, not made here (`factory next architecture`; the `G<n>` lines are its input).
- Never start the next stage yourself; show it as `Next: /<command>` (same session, Rule 2).
