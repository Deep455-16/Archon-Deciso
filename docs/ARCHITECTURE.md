# Architecture

Status: **design only** (Phase 0). Nothing below is implemented. Claims about Atlassian behaviour carry the tags from [VERIFICATION.md](VERIFICATION.md).

## 1. Principles
1. **Deterministic first.** Graph traversal, rule matching and classification are pure TypeScript with no I/O and no clock (time is a parameter). AI (Rovo) only explains and recommends from the evidence the engine returns and must abstain when there is none.
2. **Typed, human-ratified constraints.** A decision carries machine-checkable *constraints* (e.g. `forbid introduce package:redis`). We never infer a rule from prose and call it a violation.
3. **Humans decide.** The system classifies and routes; only an authorised, named person approves, rejects or grants an exception. No auto-approve path exists.
4. **Everything is auditable.** Every check, override, approval, exception and version change appends an immutable ledger entry with actor, time and an evidence snapshot.
5. **Runs entirely on Atlassian** (Forge functions + Forge hosted storage + Rovo). No Forge Remote, no external DB, no extra LLM provider.

## 2. System context

```mermaid
flowchart LR
  subgraph Jira["Jira Cloud (required product)"]
    IC["jira:issueContext<br/>verdict panel"]
    UIM["jira:uiModifications<br/>create-time warning"]
    WV["jira:workflowValidator<br/>Done gate (P1, Preview)"]
    GP["Global page<br/>Custom UI: Impact, Decisions,<br/>Audit, Graph, Review"]
  end
  subgraph Forge["Forge app (Node 24, TypeScript strict)"]
    RES["Resolvers<br/>@forge/resolver"]
    TRG["Triggers<br/>issue created/updated"]
    Q["Async queue consumer<br/>re-checks, what-if"]
    SCH["Scheduled triggers<br/>exception expiry, review-due"]
    ACT["Rovo actions<br/>(reusable tool layer)"]
    ENG["Engine (pure TS, no I/O)<br/>graph · rules · BM25 · classifier ·<br/>governance · as-of · what-if"]
    KVS[("KVS + custom entities<br/>decisions · graph · checks ·<br/>exceptions · approvals · audit")]
  end
  subgraph Rovo["Rovo (reasoning layer)"]
    AG["rovo:agent"]
    MCP["rovo:mcp (Preview, P1)"]
  end
  TWG["Teamwork Graph<br/>graph:connector (P1)"]
  subgraph BB["Bitbucket Cloud (separate installation, P1)"]
    PRE["PR events / PR panel /<br/>bitbucket:mergeCheck"]
    SNAP["Governance snapshot<br/>(repo file or import)"]
  end
  IC & UIM & WV & GP --> RES
  TRG --> Q
  RES & Q & SCH & ACT --> ENG
  ENG <--> KVS
  AG --> ACT
  MCP --> ACT
  KVS -. publish .-> TWG
  PRE --> SNAP
  SNAP -. "exported from Jira app" .- KVS
```

Mechanisms are kept distinct: **Rovo agent + actions** (conversational/tool layer), **`rovo:mcp`** (exposes the same actions to external MCP clients; Preview), **`graph:connector`** (pushes documents into Teamwork Graph; one-directional ingest), **REST** (`requestJira`/`requestBitbucket`; plain API calls).

## 3. Engine (framework-free package, unit-tested)

```
packages/engine/src
  model/        types: Decision, Constraint, Node, Edge, Subject, Verdict, Evidence …
  graph/        adjacency maps; direct + transitive traversal → explicit paths
  extract/      deterministic intent+object extraction from issue/PR text; manifest-diff parsing
  rules/        constraint evaluation, direction-aware (introduce | remove | modify)
  retrieval/    BM25 over title/statement/rationale/tags (own implementation)
  classify/     CONFIRMED_VIOLATION | POTENTIAL_CONFLICT | ALIGNED (+ NOT_GOVERNED) with evidence
  governance/   lifecycle table, exception expiry, approvals/objections/quorum, escalation triggers
  temporal/     as-of windows (wraps @adrkit/core temporal), drift detection
  whatif/       re-run classification of open subjects under a hypothetical decision set
  adrkit/       ADR export/import validated with @adrkit/core AdrFrontmatter
```

### 3.1 Typed graph
- **Nodes:** `decision`, `service`, `component`, `repo`, `package`, `jira_issue`, `pull_request`.
- **Edges:** `depends_on` (A needs B), `owns` (team/service → component/repo), `governed_by` (service/component/repo/package/path-scope → decision), `deployed_with` (A ships together with B). Plain `Map<NodeId, Edge[]>` forward and reverse; no graph DB.
- **Traversal:** BFS over a selectable edge-type set, depth-limited (default 3), cycle-safe, returns `Path = [node, edge, node, …]` for every reached decision, shortest first, so the UI/agent can print e.g. `refund-service —depends_on→ payment-processing-service —governed_by→ DEC-002`.
- **Decision propagation** is an explicit attribute of each `governed_by` edge (`self` | `dependents` | `dependencies`), not an implicit default, so "this decision also binds things that depend on the governed service" is reviewable data.

### 3.2 Subject → verdict pipeline
```mermaid
flowchart TD
  A["Subject: Jira issue or PR<br/>(text, components, labels, changed files, manifest diff)"] --> B["Resolve targets<br/>component/service/repo/package nodes<br/>+ how each was identified"]
  B --> C["Traverse graph<br/>direct + transitive → governing decisions + paths"]
  A --> D["Extract intent + objects<br/>introduce / remove / modify × thing"]
  A --> R["BM25 retrieval over decisions<br/>(incl. graveyard)"]
  C --> E{"Constraint rules<br/>per decision"}
  D --> E
  E --> F["Classify"]
  R --> F
  F --> G["Verdict + evidence<br/>decision ID · quote · source link ·<br/>graph path · confidence class"]
  G --> H["Persist check + audit entry"]
  H --> I["UI / agent explanation<br/>(Rovo explains from this record only)"]
```

**Classification (deterministic table):**

| Verdict | Condition | Confidence class |
|---|---|---|
| CONFIRMED_VIOLATION | A constraint rule matches with direction *introduce* on a forbidden thing **and** the subject's target is directly in the decision's scope (component node, path glob, or package@range); evidence is structured (manifest diff) or an explicit intent+object sentence | `deterministic` |
| POTENTIAL_CONFLICT | (a) same rule match but scope reached only via graph path ≥ 1 hop; or (b) intent unclear but object matches in scope; or (c) retrieval-only relevance above threshold. Needs a human. | `structural` (a,b) · `retrieval` (c) |
| ALIGNED | Subject touches a governed area and the evaluated constraint holds (e.g. *removes* the forbidden thing, uses the mandated thing) | `deterministic` or `structural` |
| NOT_GOVERNED | No decision reachable. Reported as "no applicable decision", **not** as aligned | – |

Direction matters: "Remove Redis from payment-processing" → ALIGNED with DEC-002; "Introduce Redis caching into payment-processing" → CONFIRMED_VIOLATION. Unknown verbs never yield CONFIRMED_VIOLATION (they degrade to POTENTIAL_CONFLICT).

### 3.3 Governance
- **Lifecycle:** `draft → proposed → in_review → approved(accepted) → {reversed | superseded | archived}`; transitions in one table, enforced in the resolver (server side). Supersede is atomic (one KVS transaction: new decision + old marked superseded + audit entries).
- **Exceptions:** `{decisionId, subjectRef, reason, requestedBy, approvedBy[], expiresAt, status}`; a sweep (scheduled trigger) marks expired and re-queues the subject check. Requester ≠ approver.
- **Quorum / objection (adrkit-inspired rules):** decisions with `blastRadius ≥ cross-team` or `reversibility = one-way-door` need `quorum` distinct approvals and no unresolved objection.
- **Authorisation:** approver list per decision (Atlassian account IDs) + site admin fallback; checked server-side with `asUser()` identity from the invocation context. **[ASSUMPTION]** that `asUser()`/context accountId is sufficient; verify in Phase 1 (also for workflow-validator context).
- **Escalation triggers** (our own, inspired by adrkit's idea): one-way-door, cross-team+ blast radius, `security`/`regulatory` tag, contradicts accepted decision. They *route*, never approve.

### 3.4 Time, as-of, what-if, drift
- As-of uses half-open validity windows `[date, successor.date)` (adopted semantics from `@adrkit/core`, `deprecated ⇒ undetermined`). Each check stores the governing decision set (id + version) at check time, so audits answer "what governed this change when made" from the ledger, not from a recomputation.
- **What-if:** engine takes `hypotheticalDecisions` (supersede/modify/remove) + the set of open subjects (issues in non-done status, open PRs, stored subject snapshots) and returns verdict **diffs** (`before → after`).
- **Drift:** subjects that reached Done/merged while touching a governed component and having no check or exception record in the ledger.

## 4. Persistence (Forge KVS + Custom Entity Store)
Limits that shape this (VERIFICATION §C.3): ≤ 20 entities, ≤ 7 indexes each, value ≤ 240 KiB, per-install storage billed above free tier.

| Entity | Key | Notes / indexes |
|---|---|---|
| `decision` | `DEC-001` | current version, status, constraints[], scope, blastRadius, reversibility, approvers, validity window · idx: `by-status`, `by-sample` |
| `decision_version` | `DEC-001#v3` | immutable snapshots + field diff |
| `node` | `svc:payment-processing-service` | type, name, aliases, links |
| `edge` | `from|type|to` | idx: `by-from`, `by-to` (reverse traversal), `by-type` |
| `check` | `ISSUE:PAY-12#<rev>` | verdicts[], evidence, governing set (id+version), engine version |
| `exception` | `EXC-0007` | idx: `by-status-expiry`, `by-decision` |
| `approval` | `APR-0012` | approvals/objections, quorum state |
| `audit` | `<ulid>` | append-only; per-subject `prevHash` chain (tamper-**evident**; the app itself can write storage, so not tamper-proof) · idx: `by-subject`, `by-actor`, `by-time` |
| `config` | `config` | project→component mapping, role settings, thresholds, sample flag |

At most ~9 of 20 entities used. The whole graph is loaded into memory per request (small); batch reads/writes are used to stay inside rate limits. Forge SQL is **not** used (TECH_STACK §3).

## 5. Forge surface map

| Need | Module | Tier | Notes |
|---|---|---|---|
| Verdict panel | `jira:issueContext` (+ dynamic badge) | P0 | Custom UI, one bundle, entry per surface |
| Create-time warning | `jira:uiModifications` | P0 | create view is non-Preview |
| App pages | `jira:globalPage` (+ `jira:projectPage` P1) | P0 | Impact, Explorer, Audit; P1 Graph, Review Centre |
| Done gate | `jira:workflowValidator` | P1 | Preview, company-managed |
| JQL | `jira:entityProperty` | P0-lite | `diVerdict`, `diDecisions` |
| Triggers | `trigger` (`avi:jira:created|updated:issue`) | P0 | handler only enqueues |
| Background | `consumer` queue + `scheduledTrigger` (daily) | P0 | ≤ 5 scheduled modules |
| Agent | `rovo:agent` + `action` | P0 | actions = tool layer |
| MCP | `rovo:mcp` (+ `app.rovo` metadata) | P1 | external-client result reported honestly |
| Teamwork Graph | `graph:connector` + `@forge/teamwork-graph` | P1 | admin must connect |
| PR impact | Bitbucket events / `repoPullRequestOverviewPanel` / `bitbucket:mergeCheck` | P1 | separate installation, see §6 |

Minimum scopes (initial, to be re-derived from real calls):
- **P0 (`apps/jira`):** `storage:app`, `read:jira-work`, `write:jira-work` (for `jira:entityProperty` JQL indexing and optional issue audit comment), `read:jira-user` **[VERIFIED against `@forge/manifest@13.10.0` validator]**.
- **P1 (`graph:connector` in `apps/jira`):** `read:object:jira`, `write:object:jira`, `delete:object:jira` **[VERIFIED in `.gemini/skills/forge-connector/SKILL.md`]**.
- **P1 (Confluence candidate backfill, optional):** `read:page:confluence`, `search:confluence` **[ASSUMPTION — only added if Confluence optional compatibility is enabled]**.
- **P1 (`apps/bitbucket`, separate app):** `storage:app`, `read:pullrequest:bitbucket`, `read:repository:bitbucket` **[VERIFIED against Bitbucket events/mergeCheck docs and `@forge/manifest` validator]**.
- No `manage:jira-configuration` or `manage:jira-project` scopes unless one-click workflow/UIM registration requires them **[UNVERIFIED — will check exact REST endpoint scope requirements in Phase 1 before adding]**.

## 6. Bitbucket PR impact: the structural limitation
Facts **[VERIFIED docs]**: PR events and `bitbucket:mergeCheck` exist; Forge storage is per installation and not shared across Atlassian products; multi-app compatibility covers Jira + Confluence only; Bitbucket apps install per workspace. So **a Bitbucket installation cannot read the Jira installation's decisions or graph**.

Options (decision needed, TECH_STACK "Open decisions"):
- **A (recommended, P1): second Forge app + shared engine package, governance snapshot in the repo.** The Jira app exports a versioned, hash-stamped `governance.json` (decisions + constraints + graph). It is committed to the repo (e.g. `.decision-intelligence/governance.json`). The Bitbucket app reads it from the PR's destination branch via `requestBitbucket`, runs the same engine on the PR's changed files, dependency diff and `@adr` markers, and shows the verdict in a PR panel and (optional, admin-enabled) merge check. Stays 100 % on Atlassian; snapshot is reviewable via PR. Cost: no live sync; snapshot staleness is shown in the verdict. Needs a Bitbucket workspace (B2).
- **B: Jira-side only with SAMPLE PR data.** A "paste PR payload" form creates `pull_request` nodes labelled SAMPLE. Zero platform risk; weaker claim.
- **C: Shared store via external service/Forge Remote.** Rejected (violates constraints).
If Phase 1 gate E.6 fails, we ship B and document the limitation.

## 7. UI
One Vite bundle (`@forge/bridge`, React, Atlaskit/ADS tokens), multiple `entry` points per surface; hash routing inside the global page. Graph view with `@xyflow/react` and our own small layered layout (no layout dependency). All views have loading, empty and error states and a "Load SAMPLE data" action. A11y: keyboard-navigable lists/tables; graph has a text/table alternative of every path.

## 8. Rovo agent contract
Actions (also the MCP tool set): `di-preflight` (decisions + graph path + graveyard before coding), `di-check` (verdict after), `di-explain-path`, `di-search-decisions`, `di-whatif`, `di-graveyard`. Prompt rules: answer only from action results; cite decision IDs; if an action returns no evidence, say so and stop. Actions must finish < 55 s **[VERIFIED limit]**.

## 9. Repo layout (planned)
```
Decision-Intelligence/
  packages/engine/        pure TS + Vitest
  apps/jira/              manifest.yml, src/ (resolvers, triggers, actions, glue), ui/ → static/ui
  apps/bitbucket/         P1, separate Forge app
  docs/  NOTICE  README.md  scripts/
```
Open build risk **[UNVERIFIED]**: the Forge bundler resolving an npm-workspace package (`packages/engine`). Fallback: compile the engine to `dist` and depend on it via `file:`.

## 10. Test strategy
Vitest for engine (matrix tests for direction × scope × evidence; property tests for traversal cycles/paths; as-of/what-if; exception expiry with injected clock; quorum). One automated end-to-end test of the Redis scenario (DEC-001/002/003, direct + transitive issues, exception, expiry, what-if on DEC-002) runs against the engine + an in-memory storage adapter; Forge glue is thin and is covered by the real-site manual script plus `forge lint` and the `forge-app-review` skill. Playwright only if time allows.
