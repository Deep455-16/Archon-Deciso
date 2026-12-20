# Architecture

Archon-Deciso keeps all decision logic in a pure TypeScript engine, with thin Atlassian Forge apps around it. This document describes what is implemented.

## 1. Principles

1. **Deterministic first.** Verdicts come from rules, graph traversal and text ranking. No language model decides them.
2. **Typed constraints.** A decision carries `forbid` or `require` rules that software can evaluate.
3. **Humans decide.** The engine classifies and routes; named people approve.
4. **Explain everything.** A finding cites a decision, quotes its evidence and shows a graph path where one exists.
5. **Stay on Atlassian.** Forge functions, Forge storage and Rovo; no external database.

## 2. System context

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

## 3. Engine modules

| Folder in `packages/engine/src` | Role |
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

## 4. Gate A: change check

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

1. **Extract** changed files, dependency changes and markers such as `@adr DEC-002`.
2. **Resolve targets** from Jira components, file paths, packages and names in the text.
3. **Traverse** the graph, up to 3 hops, to find governing decisions.
4. **Evaluate** each approved decision's constraints against the detected intent.
5. **Retrieve** with BM25 as a safety net. These findings are never higher than `POTENTIAL_CONFLICT`.
6. **Apply** active exceptions and human overrides to get the effective verdict.

### Classification

| Intent | `forbid` | `require` |
|---|---|---|
| introduce | `CONFIRMED_VIOLATION` | `ALIGNED` |
| remove | `ALIGNED` | `CONFIRMED_VIOLATION` |
| modify | `POTENTIAL_CONFLICT` | `ALIGNED` |
| mention | `POTENTIAL_CONFLICT` | `ALIGNED` |

A violation on an indirect target (reached only through the graph) is downgraded to `POTENTIAL_CONFLICT`. With no findings, the result is `NOT_GOVERNED`.

## 5. Gate B: decision check

A proposed decision is projected into an ADR record in memory and evaluated with `@adrkit/evaluator`, together with the engine's own contradiction test (opposite polarity on a shared technology, path or term). The result lists contradicted decisions, escalation reasons and a suggested human reviewer. It never approves.

## 6. Graph model

- **Nodes:** `decision`, `service`, `component`, `repo`, `package`, `jira_issue`, `pull_request`
- **Edges:** `depends_on`, `owns`, `deployed_with`, `governed_by`
- **Propagation** on `governed_by`: `self`, `dependents`, `dependencies` or `both` (default)
- **Traversal:** cycle-safe breadth-first search that keeps the shortest path

## 7. Governance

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

### Decision visibility

A decision may carry `visibleTo` (account IDs). Empty means the whole Jira site. Owner, proposer, approvers, members of approver teams and active site admins can always see it.

Every read goes through one choke point, `readViewerStore(mode, viewerId)`: it loads the full snapshot and removes each restricted decision the viewer cannot see, together with its versions, graph node and edges, exceptions, Gate B result and any stored evaluation or audit entry that mentions it. Resolvers and Rovo actions only ever receive that filtered store, so a new read path cannot forget to filter. A missing or unverified viewer gets unrestricted decisions only.

Change checks are the exception: they evaluate against **all** decisions so enforcement does not depend on who asks, and `redactForViewer` then replaces anything about a hidden decision with a generic notice. Saved investigations are private to their creator.


## 8. Persistence

- The whole store is saved as one JSON snapshot, split into 60,000-character chunks.
- Each write claims the next revision number (`FAIL_IF_EXISTS`), writes the chunks, then moves the head pointer. A conflicting writer retries.
- `org:` holds real data and `demo:` holds the sandbox.
- Saved investigations are stored separately, capped at 30 with 12 turns each.

**Trade-off:** one snapshot is simple and consistent, but every request loads it all. Larger sites would need per-record entities and indexes.

## 9. Forge surface

| Module | Purpose |
|---|---|
| `jira:issuePanel` | Verdict on the ticket |
| `jira:globalPage` | Decisions, approvals, impact, follow-ups and queries |
| `rovo:agent` with 10 `action`s | Read-only questions and previews |
| `trigger` (issue created or updated) | Wired as a read-only diagnostic lookup over already-synced KVS subjects; performs no `asApp()` Jira fetch and writes nothing to KVS |
| `scheduledTrigger` (hourly) | Expires elapsed exceptions and audits it |
| `trigger` (Bitbucket PR created or updated) | Posts or updates an advisory comment |
| `bitbucket:mergeCheck` | Reports the verdict and always passes |

## 10. Bitbucket integration

Forge storage is not shared between the Jira and Bitbucket apps. The Jira app therefore exports a checksummed governance snapshot, which you commit as `.archon-deciso/governance.json`. The Bitbucket app reads it from the destination of the pull request, or else from its own storage. With neither, it reports that analysis is unavailable and never uses sample data.

The snapshot is not synchronised automatically, so export it again after decisions change.

## 11. Security & Rovo Runtime Guarantees

- **Minimum scopes:** Jira app requests `read:jira-work`, `read:jira-user`, and `storage:app` (unused `write:jira-work` and `unsafe-eval` removed; icon bundled locally as `resource:icons;archon-deciso-icon.svg`).
- **Read-only Rovo actions:** All 10 declared `action` handlers have `actionVerb: GET`. `askTicket` evaluates Gate A without writing to KVS; `askWhatIf` accepts optional `action` (`remove`, `modify`, `introduce`).
- **Strict quorum & exception bounds:** `proposeDecision` rejects proposals when eligible non-owner/non-proposer approvers cannot satisfy the derived minimum quorum (never clamps quorum down). `extendException` enforces integer durations of 1–365 days. `resetDemoSandbox` requires an authenticated Jira `accountId`.
- **Jira JQL sync safety:** Project keys are quoted for JQL reserved-word safety, empty workspaces skip `/search/jql`, free-text filters are sanitized to bounded queries, and HTTP 400 responses surface Jira JSON `errorMessages` without falling back to sample data.

## 12. Testing

| Workspace | Tests |
|---|---|
| `packages/engine` | 176 |
| `apps/jira` | 133 |
| `apps/bitbucket` | 6 |

Run `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build`. Automated tests do not replace checks on a live Atlassian site.

## 13. Next steps

- Filter stored results by the viewer's Jira project and issue permissions (visibility today is per decision and by account ID).
- Add an administrator-managed approver list and role checks on the remaining open resolvers (ticket evaluation, context sync, what-if).
- Automated end-to-end tests against a live Atlassian site.
- Store records individually instead of as one snapshot.
