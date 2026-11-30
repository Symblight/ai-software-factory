---
name: architecture
description: Draws the architecture of the app or AI agent as Mermaid diagrams — context, components, key flows, data model; for an agent also the agent loop with guardrails and trust boundary — into specs/architecture.md, derived only from specs/tech-overview.md, syntax-checked. Use after tech-plan (before tech-review), or when the user asks to see / draw / diagram the architecture.
---

# architecture

Writes `specs/architecture.md` (template `specs/templates/architecture.md`, ≤ 100 lines; agent ≤ 130).
It is a **view** of `specs/tech-overview.md`: it adds no facts. Reads `tech-overview.md` in full;
from `specs/PRODUCT.md` only the header (`type:`), feature headings and their `As a <user>` lines,
and `## Agent behavior` (agent).

## Preconditions

- No tech-overview.md → stop, suggest `/tech-plan`.
- architecture.md exists and its header `from tech-overview vN` = the current tech-overview version
  → ask: keep (Recommended) / regenerate. Otherwise (missing, or older source) → generate.
- Always regenerate the whole file (it is derived; history is in git). Version `vN+1`.

## Diagrams

One `mermaid` block per section; a section whose source is empty → `- none (<why>)`, no diagram.

| Section | Mermaid | Source in tech-overview | Shows |
|---|---|---|---|
| `## Context` | `flowchart LR` | Context, External APIs, Run & deploy; PRODUCT `As a` users | actors → system → external APIs, storage, deploy target |
| `## Components` | `flowchart LR` | Components (+ Flow line), Interfaces, External APIs | every component with its feature ids, data flow, storage, externals |
| `## Key flows` | `sequenceDiagram` | Components, Interfaces, PRODUCT feature order | 1–2 flows: the first core feature and the riskiest-assumption one; one `alt` error path each |
| `## Data model` | `erDiagram` | Data model | entities, keys, relations |
| `## Agent loop` (agent) | `flowchart TD` | `## LLM`, Components; PRODUCT `## Agent behavior` (tools, guardrail ids) | input → input check → LLM (model, prompt file) → tool call → allowlist / approval → tool → output check → reply; trace log |
| `## Evals` (agent) | `flowchart LR` | `## LLM → Evals` | dataset `E<n>` → runner → agent (LLM real) → judge → score vs threshold |

## Rules

1. **Nothing invented.** Node names = exact names from tech-overview (component, API, entity,
   storage). Every edge traces to the Flow line, Interfaces, External APIs or `## LLM`. A box or
   arrow the plan doesn't state → don't draw it; add `G<n> <missing fact> → /tech-plan` to `## Gaps`.
2. **Complete.** Every Components row appears in `## Components`; every external API and storage
   in `## Context`. A component with no edge in or out → a gap.
3. **Labels carry ids.** Component nodes show their `Serves` ids (`"Parser<br/>F1, F2"`); guardrail
   nodes show the guardrail EARS id; eval nodes show `E<n>`.
4. **Agent trust boundary.** In `## Agent loop`, a `subgraph untrusted` holds every source of
   untrusted text (user input, web, files, tool output). Every path from it to a write / external
   tool passes a guardrail node; a path that doesn't → draw it with `-.->|"no guardrail"|` and add
   a gap (prompt injection).
5. **Shapes.** Actor / person `(["…"])` · component `["…"]` · storage `[("…")]` · external API
   `{{"…"}}` · guardrail `{"…"}` · deploy target as a `subgraph`. No themes, no `style`, no `click`.
6. **Syntax-safe.** Node ids `[A-Za-z0-9_]` only; every label in double quotes; no raw `"` `;` `#`
   inside labels; line breaks `<br/>`; ≤ 15 nodes per diagram (more → group into a `subgraph`).
   `erDiagram` attribute types are single words (`string`, `int`, `datetime`), keys `PK` / `FK`.
7. **Lean.** Under each diagram ≤ 2 bullet lines (only what the picture can't show). No prose.

## Steps

1. Read the sources (narrowly). Note type `app | agent` (missing → `app`; drop agent sections).
2. Write `specs/architecture.md`: header `_vN · <date> · from tech-overview v<M>_`, sections in the
   table order, then `## Gaps` (`- none` if empty).
3. **Validate.** Node available → render every block to a temp dir, never into `specs/`:
   ```bash
   d=$(mktemp -d) && npx -y @mermaid-js/mermaid-cli -i specs/architecture.md -o "$d/arch.md" -q && ls "$d"
   ```
   Error → fix the block (rule 6), rerun (≤ 3 tries). No Node / install fails / still failing →
   header gets ` · render UNVERIFIED` and the failing section is named in `## Gaps`.
4. README: architecture.md row = `draft`; log `<date> | architecture vN: <k> diagrams, <g> gaps | architecture.md`.

## Gate

Show the section list, `## Gaps`, and how to view: GitHub / VS Code / JetBrains Markdown preview
render Mermaid; the SVGs from step 3 are in `<temp dir>` (`open <file>.svg` on macOS).
AskUserQuestion: confirm (Recommended) / change (what) / gaps → fix plan first.
- confirm → README architecture.md = `confirmed`; next `/tech-review`.
- change → only layout, grouping or labels change here; a change to components, flows, storage or
  APIs is a plan change → next `/tech-plan` (revise parts), then `/architecture`.
- gaps → next `/tech-plan` (revise parts with the `G<n>` lines), then `/architecture`.

Inside `/auto plan` (after a `/tech-plan` revision): regenerate without the Gate; status `draft`;
a new gap → stop and show it. Never start the next stage yourself.
