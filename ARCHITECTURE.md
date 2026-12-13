# Architecture

Archon-Deciso keeps decision logic in a pure TypeScript engine, with thin Atlassian apps around it.

## Components

```mermaid
flowchart TB
    subgraph Jira["Jira Cloud"]
        IP["Issue panel"]
        GP["Global page"]
        RA["Rovo agent"]
    end
    subgraph Forge["Forge app: apps/jira"]
        RES["Resolvers"]
        ACT["Rovo actions"]
        TRG["Issue triggers"]
        ST["jira-store"]
    end
    ENG["packages/engine<br/>rules, graph, BM25, governance, audit"]
    KVS[("Forge key-value storage")]
    BB["apps/bitbucket<br/>not yet deployed"]

    IP --> RES
    GP --> RES
    RA --> ACT
    RES --> ST
    ACT --> ST
    TRG --> ST
    ST --> ENG
    ST --> KVS
    BB --> ENG
```

## Ticket check (Gate A)

```mermaid
sequenceDiagram
    participant U as User
    participant P as Issue panel
    participant R as Resolver
    participant J as Jira API
    participant E as Engine
    participant S as Storage
    U->>P: Open ticket
    P->>R: Evaluate
    R->>J: Read ticket as user
    R->>S: Load snapshot
    R->>E: Check against decisions
    E-->>R: Verdict and findings
    R->>S: Save new revision
    R-->>P: Show result
```

## Engine modules

| Folder | Role |
|---|---|
| `graph` | Relationships between services, dependencies and decisions |
| `extract`, `classify`, `rules` | Find what a change does and judge it |
| `retrieval` | BM25 search over decisions |
| `governance` | Lifecycle, approvals and exceptions |
| `temporal`, `whatif` | History, drift and simulation |
| `audit` | Hash-chained ledger |
| `adrkit` | Proposed decision checks (Gate B) |

## Storage

State is saved as a chunked, versioned snapshot. A write first claims the next revision number; if another write already claimed it, the claim fails instead of overwriting.

This is simple, but every operation loads the whole snapshot, so it will not scale indefinitely.

## Design principles

1. Rules decide verdicts; AI explains them.
2. Every verdict cites a decision.
3. The Rovo agent cannot approve anything.
4. Governance actions are recorded in the audit ledger.
