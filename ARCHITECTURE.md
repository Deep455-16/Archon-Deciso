<div align="center">

# 🏗️ Architecture

### Archon-Deciso

**A pure TypeScript decision engine, with thin Atlassian Forge apps around it**

<img alt="Deterministic" src="https://img.shields.io/badge/verdicts-deterministic-2EA44F?style=flat-square">
<img alt="Atlassian Forge" src="https://img.shields.io/badge/runtime-Atlassian_Forge-0B1B3D?style=flat-square&logo=atlassian&logoColor=white">
<img alt="TypeScript" src="https://img.shields.io/badge/engine-TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white">
<img alt="No external database" src="https://img.shields.io/badge/external_database-none-1868DB?style=flat-square">

[Principles](#-1-principles) • [System](#%EF%B8%8F-2-system-context) • [Engine](#-3-engine-modules) • [Gate A](#-4-gate-a-change-check) • [Gate B](#-5-gate-b-decision-check) • [Graph](#%EF%B8%8F-6-graph-model) • [Governance](#%EF%B8%8F-7-governance) • [Persistence](#-8-persistence) • [Forge](#-9-forge-surface) • [Bitbucket](#-10-bitbucket-integration) • [Security](#-11-security-and-rovo-runtime-guarantees) • [Testing](#-12-testing) • [Next](#%EF%B8%8F-13-next-steps)

</div>

---

Archon-Deciso keeps all decision logic in a pure TypeScript engine, with thin Atlassian Forge apps around it. This document describes what is implemented. For the product overview, see the [README](README.md). For the threat model and known limits, see [SECURITY.md](SECURITY.md).

## 🧭 1. Principles

| # | Principle | What it means |
|--:|---|---|
| 1 | **Deterministic first** | Verdicts come from rules, graph traversal and text ranking. No language model decides them |
| 2 | **Typed constraints** | A decision carries `forbid` or `require` rules that software can evaluate |
| 3 | **Humans decide** | The engine classifies and routes. Named people approve |
| 4 | **Explain everything** | A finding cites a decision, quotes its evidence and shows a graph path where one exists |
| 5 | **Stay on Atlassian** | Forge functions, Forge storage and Rovo. No external database |

## 🗺️ 2. System context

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
        TRG["Issue trigger"]
        ST["jira-store"]
    end
    ENG["packages/engine"]
    KVS[("Forge storage")]
    subgraph BB["Forge app: apps/bitbucket"]
        PR["PR trigger and<br/>advisory merge check"]
    end
    REPO[".archon-deciso/governance.json"]

    IP --> RES
    GP --> RES
    RA --> ACT
    RES --> ST
    ACT --> ST
    TRG --> ST
    ST --> ENG
    ST <--> KVS
    PR --> ENG
    PR --> REPO
    GP -. "export, then commit" .-> REPO
```

## 🧠 3. Engine modules

Everything below lives in `packages/engine/src`.

| Folder | Role |
|---|---|
| `model` | Shared types |
| `extract` | Changed files, dependency changes, intent and `@adr` markers |
| `graph` | Relationship graph and target resolution |
| `rules` | Scope matching and constraint evaluation |
| `retrieval` | BM25 ranking and graveyard notices |
| `classify` | Gate A verdict pipeline |
| `adrkit` | Gate B, using `@adrkit/core` and `@adrkit/evaluator` |
| `governance` | Lifecycle, quorum, objections and exceptions |
| `temporal` | As-of queries and drift detection |
| `whatif` | Hypothetical re-evaluation |
| `audit` | Hash-chained ledger |
| `store` | In-memory governance store and snapshot export |
| `pr` | Pull request evaluation and snapshot bundle |
| `tools` | Reusable agent tools |
| `sample` | `[SAMPLE]` dataset |

## ⚠️ 4. Gate A: change check

Gate A asks: *does this change break an approved decision?*

```mermaid
sequenceDiagram
    participant U as User
    participant P as Issue panel
    participant R as Resolver
    participant J as Jira API
    participant S as Storage
    participant E as Engine
    U->>P: Open ticket
    P->>R: evaluateIssueGateA
    R->>J: Read ticket as user
    R->>S: Load snapshot
    R->>E: Evaluate change
    E-->>R: Verdict and findings
    R->>S: Save new revision
    R-->>P: Show result
```

| Step | Action | Detail |
|--:|---|---|
| 1 | **Extract** | Changed files, dependency changes and markers such as `@adr DEC-002` |
| 2 | **Resolve targets** | From Jira components, file paths, packages and names in the text |
| 3 | **Traverse** | The graph, up to 3 hops, to find governing decisions |
| 4 | **Evaluate** | Each approved decision's constraints against the detected intent |
| 5 | **Retrieve** | BM25 as a safety net. These findings are never higher than `POTENTIAL_CONFLICT` |
| 6 | **Apply** | Active exceptions and human overrides, to get the effective verdict |

### Classification

| Intent | `forbid` | `require` |
|---|---|---|
| introduce | 🔴 `CONFIRMED_VIOLATION` | 🟢 `ALIGNED` |
| remove | 🟢 `ALIGNED` | 🔴 `CONFIRMED_VIOLATION` |
| modify | 🟠 `POTENTIAL_CONFLICT` | 🟢 `ALIGNED` |
| mention | 🟠 `POTENTIAL_CONFLICT` | 🟢 `ALIGNED` |

A violation on an indirect target (reached only through the graph) is downgraded to `POTENTIAL_CONFLICT`. With no findings, the result is ⚪ `NOT_GOVERNED`.

## 🔍 5. Gate B: decision check

Gate B asks: *does this new decision clash with an existing one?*

A proposed decision is projected into an ADR record in memory and evaluated with `@adrkit/evaluator`, together with the engine's own contradiction test (opposite polarity on a shared technology, path or term). The result lists contradicted decisions, escalation reasons and a suggested human reviewer. **It never approves.**

## 🕸️ 6. Graph model

| Part | Values |
|---|---|
| **Nodes** | `decision`, `service`, `component`, `repo`, `package`, `jira_issue`, `pull_request` |
| **Edges** | `depends_on`, `owns`, `deployed_with`, `governed_by` |
| **Propagation** on `governed_by` | `self`, `dependents`, `dependencies` or `both` (default) |
| **Traversal** | Cycle-safe breadth-first search that keeps the shortest path |

## ⚖️ 7. Governance

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Draft
    Draft --> Proposed
    Proposed --> InReview
    InReview --> Approved
    Proposed --> Reversed
    InReview --> Reversed
    Approved --> Superseded
    Approved --> Reversed
    state "In Review" as InReview
```

- Any state except `Archived` can move to `Archived`.
- Unresolved objections and unmet quorum block ratification.
- Exceptions move from `pending` to `active` or `rejected`, and later to `expired` or `revoked`.
- Gate A ignores an exception once its expiry time passes. In addition, an hourly Forge `scheduledTrigger` (`exceptionExpirySweep`) marks elapsed exceptions `expired`, writes an `exception.expired` audit entry and re-evaluates the affected ticket. It writes nothing when nothing is due.

### 🔒 Decision visibility

A decision may carry `visibleTo` (account IDs). Empty means the whole Jira site. Owner, proposer, approvers, members of approver teams and active site admins can always see it.

Every read goes through one choke point, `readViewerStore(mode, viewerId)`. It loads the full snapshot and removes each restricted decision the viewer cannot see, together with its versions, graph node and edges, exceptions, Gate B result and any stored evaluation or audit entry that mentions it. Resolvers and Rovo actions only ever receive that filtered store, so a new read path cannot forget to filter. A missing or unverified viewer gets unrestricted decisions only.

Change checks are the exception. They evaluate against **all** decisions so enforcement does not depend on who asks, and `redactForViewer` then replaces anything about a hidden decision with a generic notice. Saved investigations are private to their creator.

## 💾 8. Persistence

- The whole store is saved as one JSON snapshot, split into 60,000-character chunks.
- Each write claims the next revision number (`FAIL_IF_EXISTS`), writes the chunks, then moves the head pointer. A conflicting writer retries.
- `org:` holds real data and `demo:` holds the sandbox.
- Saved investigations are stored separately, capped at 30 with 12 turns each.

> **Trade-off.** One snapshot is simple and consistent, but every request loads it all. Larger sites would need per-record entities and indexes.

## 🧩 9. Forge surface

| Module | Purpose |
|---|---|
| `jira:issuePanel` | Verdict on the ticket |
| `jira:globalPage` | Decisions, approvals, impact, follow-ups and queries |
| `rovo:agent` with 10 `action`s | Read-only questions and previews |
| `trigger` (issue created or updated) | Wired as a read-only diagnostic lookup over already-synced KVS subjects. It performs no `asApp()` Jira fetch and writes nothing to KVS |
| `scheduledTrigger` (hourly) | Expires elapsed exceptions and audits it |
| `trigger` (Bitbucket PR created or updated) | Posts or updates an advisory comment |
| `bitbucket:mergeCheck` | Reports the verdict and always passes |

## 🔀 10. Bitbucket integration

Forge storage is not shared between the Jira and Bitbucket apps. The Jira app therefore exports a checksummed governance snapshot, which you commit as `.archon-deciso/governance.json`. The Bitbucket app reads it from the destination of the pull request, or else from its own storage. With neither, it reports that analysis is unavailable and never uses sample data.

> The snapshot is not synchronised automatically, so export it again after decisions change.

## 🔐 11. Security and Rovo runtime guarantees

The full list of controls and known limits is in [SECURITY.md](SECURITY.md). The runtime guarantees at the architecture level are:

- **Minimum scopes.** The Jira app requests `read:jira-work`, `read:jira-user` and `storage:app`. The unused `write:jira-work` scope and `unsafe-eval` were removed, and the icon is bundled locally as `resource:icons;archon-deciso-icon.svg`.
- **Read-only Rovo actions.** All 10 declared `action` handlers have `actionVerb: GET`. `askTicket` evaluates Gate A without writing to KVS, and `askWhatIf` accepts an optional `action` (`remove`, `modify`, `introduce`).
- **Strict quorum and exception bounds.** `proposeDecision` rejects proposals when eligible non-owner, non-proposer approvers cannot satisfy the derived minimum quorum, and never clamps quorum down. `extendException` enforces integer durations of 1–365 days. `resetDemoSandbox` requires an authenticated Jira `accountId`.
- **Jira JQL sync safety.** Project keys are quoted for JQL reserved-word safety, and empty workspaces skip `/search/jql`. Free-text filters are sanitized to bounded queries, and HTTP 400 responses surface Jira JSON `errorMessages` without falling back to sample data.

## 🧪 12. Testing

| Workspace | Tests |
|---|--:|
| `packages/engine` | 176 |
| `apps/jira` | 133 |
| `apps/bitbucket` | 6 |

Run `npm test`, `npm run typecheck`, `npm run lint` and `npm run build`. Automated tests do not replace checks on a live Atlassian site.

## 🗺️ 13. Next steps

- [ ] Filter stored results by the viewer's Jira project and issue permissions (visibility today is per decision and by account ID).
- [ ] Add an administrator-managed approver list and role checks on the remaining open resolvers (ticket evaluation, context sync, what-if).
- [ ] Automated end-to-end tests against a live Atlassian site.
- [ ] Store records individually instead of as one snapshot.

---

<div align="center">

**Architecture shouldn't just be documented. It should be checked.**

</div>
