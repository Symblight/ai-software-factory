# Architecture — diagrams

_v1 · YYYY-MM-DD · from tech-overview v1_

View of [tech-overview.md](tech-overview.md) — no facts of its own. Drawn by `/tech-plan`; redraw with `/architecture`.

## Context

```mermaid
flowchart LR
  user(["User"]) --> app["System"]
  app --> db[("Storage")]
  app --> api{{"External API"}}
```

## Components

```mermaid
flowchart LR
  subgraph svc["Service"]
    c1["Component<br/>F1"] --> c2["Component<br/>F2"]
  end
  c2 --> db[("Storage")]
```

## Key flows

```mermaid
sequenceDiagram
  actor U as User
  participant C as Component
  U->>C: request
  alt invalid input
    C-->>U: error
  else ok
    C-->>U: result
  end
```

## Data model

```mermaid
erDiagram
  ENTITY {
    string id PK
  }
```

## Agent loop

```mermaid
flowchart TD
  subgraph untrusted["Untrusted input"]
    inp(["User input"])
  end
  inp --> gin{"Input check<br/>F3.1"}
  gin --> llm["LLM<br/>model · prompts/x.md"]
  llm --> gtool{"Tool allowlist<br/>F3.2"}
  gtool --> tool["Tool"]
  tool --> llm
  llm --> gout{"Output check<br/>F3.3"}
  gout --> reply(["Reply"])
  llm --> log[("Trace log")]
```

## Evals

```mermaid
flowchart LR
  ds[("evals/E1.jsonl")] --> run["Eval runner"] --> agent["Agent"] --> judge{"Judge"} --> score["Pass rate vs threshold"]
```

## Gaps

- none
