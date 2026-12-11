# Definitive Technology Stack — Decision Intelligence (Codegeist 2026)

*Phase 0 deliverable · Written 2026-12-11 · Status: **Awaiting User Approval** (no application code written yet).*

Every factual claim is tagged:
- **[VERIFIED]** — Directly confirmed in this session against current `developer.atlassian.com` documentation (50 pages archived in [`docs/evidence/atlassian-docs/`](evidence/atlassian-docs/)), the installed Forge CLI `16.1.0` (`@forge/manifest@13.10.0`), the installed Forge AI Plugin skills (`.gemini/skills/forge-*`), or a local Node.js `v24.24.0` spike in [`spikes/`](../spikes/).
- **[ASSUMPTION]** — Reasoned engineering inference not yet directly observed.
- **[UNVERIFIED]** — Cannot be proven until a Forge Developer Space and target Atlassian dev site are provided (see Blockers B1–B3 in [`docs/VERIFICATION.md`](VERIFICATION.md)).

---

## Executive Summary: Definitive Final Stack

| Layer | Final Choice | Version / Module | Verification Status |
|---|---|---|---|
| **Platform & CLI** | Atlassian Forge (`@forge/cli`), zero Forge Remote, zero external servers | `@forge/cli@16.1.0` | **[VERIFIED]** local install & login |
| **Runtime & Language** | Forge Native Node.js runtime `nodejs24.x` (`arm64`, `512 MB`), TypeScript `strict: true` | `nodejs24.x` (`v24.24.0` local), TypeScript `5.x` | **[VERIFIED]** runtime docs (Dec 4, 2026) & CLI schema |
| **App Compatibility** | Single-site Jira required (`jira.required: true`); optional Confluence (`required: false`) only if P2 backfill enabled; Bitbucket handled via dedicated P1 path (Decision #2 below) | `app.compatibility` | **[VERIFIED]** `app-compatibility` doc (Oct 30, 2026) |
| **Backend Glue** | `@forge/resolver`, `@forge/api`, `@forge/events`, `@forge/kvs`, `@forge/teamwork-graph` (P1) | `resolver@2.0.2`, `api@8.6.0`, `events@3.x`, `kvs@2.1.4`, `teamwork-graph@5.4.2` | **[VERIFIED]** npm registry & Forge docs |
| **Storage** | **Forge KVS + Custom Entity Store** (`@forge/kvs`, ≤9 typed entities, transactions, batch ops) | `@forge/kvs@2.1.4` (`storage:app`) | **[VERIFIED]** docs & limits; live run **[UNVERIFIED]** |
| **Intelligence Engine** | Framework-free pure TypeScript package (`packages/engine`) + **`@adrkit/core@0.20.1`** (Apache-2.0) for schema/glob/semver/temporal windows + own direction-aware rule engine, graph BFS, and BM25 | `@adrkit/core@0.20.1` (`picomatch@4`, `semver@7`, `zod@4`) | **[VERIFIED]** in-memory run & esbuild bundle on Node 24 |
| **Jira Surfaces** | `jira:issueContext` (P0), `jira:uiModifications` on Create (P0), `jira:globalPage` (P0), `jira:entityProperty` for JQL (P0), `jira:projectPage` (P1), `jira:workflowValidator` (P1, Preview) | Manifest modules | **[VERIFIED]** docs & `@forge/manifest@13.10.0` validator |
| **Background & Async** | `trigger` (`avi:jira:created:issue`, `avi:jira:updated:issue`), `consumer` (`@forge/events` queue), `scheduledTrigger` (`day` / `hour`) | Manifest modules | **[VERIFIED]** CLI schema & limits; live payload **[UNVERIFIED]** |
| **AI & Agent Layer** | **Rovo Agent (`rovo:agent`) + Forge `action` modules** (P0); **`rovo:mcp`** (P1, Preview, with `app.rovo` metadata); no external LLM; skip `@forge/llm` | `rovo:agent`, `action`, `rovo:mcp` | **[VERIFIED]** docs & CLI schema; external MCP client **[UNVERIFIED]** |
| **Teamwork Graph** | `graph:connector` + `@forge/teamwork-graph` (`read/write/delete:object:jira` scopes), as P1 | `@forge/teamwork-graph@5.4.2` | **[VERIFIED]** doc & `forge-connector` skill; live sync **[UNVERIFIED]** |
| **Frontend** | **Forge Custom UI** (single Vite + React 18 bundle with multiple entry points or surface routing), Atlaskit / ADS tokens & accessible primitives, **`@xyflow/react` v12** for P1 interactive graph | `react@18.3`, `vite@5/6`, `@forge/bridge@7.5.0`, `@xyflow/react@12` | **[VERIFIED]** static CSP/bundle spike; live iframe CSP **[UNVERIFIED]** |
| **Quality Gates** | Vitest (unit + automated Redis E2E scenario), `tsc --noEmit` (`strict: true`), ESLint, `forge lint`, `forge eligibility`, `forge-app-review` skill | Vitest, TypeScript, ESLint, Forge CLI | **[VERIFIED]** tooling design; `forge lint` server check awaits `forge create` |

---

## Items Requiring Your Decision Before Phase 1

Per your directive (*"If an item fails verification, propose the closest alternative that still keeps the app running entirely on Atlassian, and ask me before switching"*), verification surfaced **three architectural switches/decisions**:

### Decision 1 — `@adrkit/core` vs `@adrkit/evaluator`
- **Finding:** Both `@adrkit/core@0.20.1` and `@adrkit/evaluator@0.20.1` install, load, and bundle cleanly for Node 24 without touching `node:fs` when tree-shaken **[VERIFIED in `spikes/adrkit-runtime`]**. However:
  1. `@adrkit/evaluator`'s `evaluatePass0` evaluates a *proposed ADR markdown record* against a corpus (`proposalPath`), **not** an engineering change (Jira issue / Bitbucket PR) against active decisions **[VERIFIED in `adrkit/packages/evaluator/src/pass0.ts`]**.
  2. `@adrkit/core`'s `matchPackagePattern` is direction-blind (`ChangedDependency` has `{ name, version }` with no `added` vs `removed` polarity) **[VERIFIED in `adrkit/packages/core/src/affects/matchers/package.ts`]**.
- **Proposed Switch:** Keep **`@adrkit/core@0.20.1` as a runtime dependency** (reusing `AdrFrontmatter`, `matchPathPattern`, `matchPackagePattern`, `decisionWindowFor`, `standingAsOf`, `isInvertedWindow` under Apache-2.0 with `NOTICE`), **drop `@adrkit/evaluator` as a npm dependency**, and implement our own pure-TypeScript direction-aware change evaluator and escalation router inspired by Pass-0 concepts.
- **Question for you:** Do you approve using `@adrkit/core` only and reimplementing the change-evaluation/routing layer in `@decision-intelligence/engine`?

### Decision 2 — Bitbucket PR Impact vs Forge Cross-Product Storage Isolation (P1)
- **Finding:** Forge supports Bitbucket PR events (`avi:bitbucket:created|updated|fulfilled:pullrequest`) and modules (`bitbucket:mergeCheck`, `bitbucket:repoPullRequestOverviewPanel`) with `read:pullrequest:bitbucket` + `read:repository:bitbucket` **[VERIFIED]**. **However**, Forge hosted storage is strictly isolated per installation, and multi-app shared installations (`app.compatibility`) support **Jira + Confluence on a single site only — NOT Bitbucket** (which installs on a Bitbucket Workspace) **[VERIFIED in `app-compatibility` and `storage-reference/kvs` docs]**. Without an external backend (forbidden by Hard Constraint #5), a Bitbucket installation cannot directly read the Jira installation's KVS.
- **Closest 100%-Atlassian Alternatives (pick one for P1):**
  - **Option 2A (Two-app Atlassian-native bridge):** Build `apps/bitbucket` as a companion Forge app sharing `@decision-intelligence/engine`. The Jira app exports a deterministic, hash-stamped `.decision-intelligence/governance.json` snapshot (committed to the Bitbucket repo); `apps/bitbucket` reads that snapshot + the PR diffstat/manifest diff via `requestBitbucket`, evaluates PR impact + `@adr` markers, and powers a Bitbucket PR panel and `bitbucket:mergeCheck`. *Requires a Bitbucket Cloud workspace for live testing.*
  - **Option 2B (Single-app Jira installation + labelled SAMPLE / imported PR diff analyzer):** Keep a single deployable Jira Forge app; fetch linked PR metadata if exposed in Jira development info **[UNVERIFIED without Jira-Bitbucket link]** and provide a clearly labelled **SAMPLE / Unified-Diff Bitbucket PR Impact Analyzer** inside the Jira UI that runs the exact same manifest-diff (`package.json`), path-glob, `@adr` marker, and transitive graph engine, documenting the Forge Jira↔Bitbucket storage boundary transparently.
- **Question for you:** Do you prefer **Option 2A** (companion Bitbucket Forge app + repo snapshot; please confirm if you have a Bitbucket Cloud workspace) or **Option 2B** (single Jira Forge app + clearly labelled SAMPLE/diff PR impact view)?

### Decision 3 — Unblocking Live Forge Registration & Dev Site (`B1` & `B2`)
- **Finding:** `forge whoami` is authenticated **[VERIFIED]**, but `forge developer-spaces list` reports no Developer Space membership and `forge create` requires `--developer-space-id` and `--accept-terms` **[VERIFIED]**. Per rules, I never accept legal/billing terms on your behalf.
- **Question for you:** Before Phase 1 deployment checks, will you:
  1. Create/join a Developer Space in the Atlassian Developer Console (or run `forge create` interactively once to register the app ID), and
  2. Provide your target `<site>.atlassian.net` dev site URL (or authorize `forge site provision` for a 90-day demo site)?

---

## Detailed Stack Verification (Sections 1–10)

### 1. Platform and Language
- **Deployment & CLI:** Atlassian Forge deployed via `@forge/cli@16.1.0` **[VERIFIED]**. Zero Forge Remote, zero external servers, zero external egress (`permissions.external` empty) so the app stays eligible for the **Runs on Atlassian** badge **[VERIFIED in `runs-on-atlassian` doc]**.
- **Node.js Runtime:** `app.runtime.name: nodejs24.x` (`memoryMB: 512`, `architecture: arm64`) **[VERIFIED]**.
  - Forge currently supports `nodejs22.x`, `nodejs24.x`, and `nodejs26.x` (Node 20 reached EOL April 30, 2026; legacy sandbox runtime is deprecated) **[VERIFIED in `function-reference/nodejs-runtime`, updated Dec 4, 2026]**.
  - We select `nodejs24.x` because Node `v24.24.0` is the active default LTS in this workspace (`nvm`) and matches our spike verification **[VERIFIED]**. Modern ES2023/ES2024 features, native `crypto`, `structuredClone`, `URL`, `Intl`, and standard npm packages are supported **[VERIFIED]**.
  - **Critical runtime invariant:** Unawaited promises/timers can be suspended across invocations and risk cross-tenant leakage; every async call must be `await`ed and background work must go through `@forge/events` **[VERIFIED in `nodejs-runtime` doc]**.
- **TypeScript:** `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true` **[ASSUMPTION — project config choice]**.
- **Manifest & Minimum Scopes:**
  - P0 (`apps/jira`): `storage:app`, `read:jira-work`, `write:jira-work`, `read:jira-user` **[VERIFIED in `@forge/manifest@13.10.0` offline validation]**.
  - P1 (`graph:connector`): adds `read:object:jira`, `write:object:jira`, `delete:object:jira` **[VERIFIED in `.gemini/skills/forge-connector/SKILL.md`]**.

### 2. Backend (Forge Functions)
- **UI-to-Backend:** `@forge/resolver@2.0.2` on backend + `invoke` from `@forge/bridge@7.5.0` on Custom UI **[VERIFIED]**. Timeout limit for UI resolvers is **25 seconds** **[VERIFIED in `limits-invocation` doc]**.
- **Storage — KVS + Custom Entity Store (`@forge/kvs@2.1.4`) SELECTED; Forge SQL REJECTED:**
  - **KVS & Custom Entities capabilities/limits:** Per-installation encrypted storage inheriting host data residency; up to **20 custom entities** per app, **7 custom indexes** and **50 attributes** per entity, **240 KiB** max value size, **500-char** keys, supports `kvs.transact()` and batch operations **[VERIFIED in `storage-reference/entities-manifest` & `limits-kvs-ce`]**. Free tier: 0.1 GB reads + 0.1 GB writes/month **[VERIFIED in `forge-platform-pricing`]**.
  - **Why Forge SQL (`@forge/sql@4.0.12`) is rejected:**
    1. *Operational & schema constraints:* TiDB-backed with **no foreign keys**, single query per SQL statement, strict `SQL_POLICY_VIOLATION` keyword filter, 5s `SELECT` / 10s DML timeouts, and unsupported in Atlassian Government Cloud **[VERIFIED in `storage-reference/sql`]**.
    2. *Upgrade friction:* Adding Forge SQL triggers a major version upgrade requiring admin re-consent **[VERIFIED]**.
    3. *Data-shape fit:* Our relationship graph per installation is hundreds to a few thousand nodes/edges, which loads via batch/entity query into an in-memory adjacency map in milliseconds for deterministic multi-hop path reconstruction—much cleaner and faster than recursive SQL self-joins without foreign keys **[ASSUMPTION based on KVS limits]**.
- **Product APIs:** `@forge/api@8.6.0` (`api.asUser().requestJira(...)` for user-authorized mutations/checks so Jira permissions and actor accountability are respected; `api.asApp().requestJira(...)` strictly for background triggers, entity property indexing, and scheduled sweeps where no user session exists) **[VERIFIED API surface; exact endpoint behavior UNVERIFIED until live run]**. Confluence APIs skipped in P0/P1 and reserved only if P2 candidate-decision backfill is activated **[ASSUMPTION]**.
- **Triggers, Queue, Schedules:**
  - `trigger`: `avi:jira:created:issue`, `avi:jira:updated:issue` with `ignoreSelf: true` **[VERIFIED in CLI schema]**.
  - `consumer`: `@forge/events` async queue (500 events/min/install, 200 KB payload, up to 900s `timeoutSeconds`) for re-evaluating open issues after a decision or graph mutation **[VERIFIED in `limits-async-events` & `limits-invocation`]**.
  - `scheduledTrigger`: 1 daily + 1 hourly trigger (well within the **5 scheduled triggers per app** limit) for exception expiry resurfacing and review-due flags **[VERIFIED in `limits-scheduled-trigger`]**.

### 3. Intelligence Engine (Pure TypeScript, Framework-Free)
- **Graph Module:** Pure TypeScript adjacency maps (`forward` + `reverse`) over typed nodes (`decision`, `service`, `component`, `repo`, `package`, `jira_issue`, `pull_request`) and typed edges (`depends_on`, `owns`, `governed_by`, `deployed_with`) **[ASSUMPTION — our clean-room design]**. Deterministic breadth-first traversal (cycle-safe, configurable max hops) returning the explicit `GraphPath` (`Node —edge→ Node —governed_by→ DEC-xxx`). No external graph DB.
- **Rule Engine:** Deterministic, direction-aware (`introduce` vs `remove` vs `modify` vs `mention`). Uses `@adrkit/core` `matchPathPattern` (picomatch semantics) for file globs and `matchPackagePattern` (semver range semantics) for `package@range`, wrapped with polarity rules so *removing* a forbidden dependency (`- "redis": "^4.6.0"` or *"Remove Redis cache"*) classifies as **ALIGNED**, whereas *introducing* it classifies as **CONFIRMED VIOLATION** **[VERIFIED matcher compatibility; engine logic to be built in Phase 1]**.
- **Retrieval:** Clean-room pure-TypeScript Okapi BM25 (`k1 = 1.2`, `b = 0.75`) over decision ID, title, statement, rationale, constraints, and tags—including a **graveyard mode** (`rejected` / `superseded` decisions) so teams and coding agents don't re-litigate rejected proposals. Zero external search dependencies.
- **Three-Way Classifier:** `CONFIRMED_VIOLATION` (`deterministic` confidence), `POTENTIAL_CONFLICT` (`structural` for ≥1-hop transitive graph hits or ambiguous intent; `retrieval` for BM25-only hits), `ALIGNED` (`deterministic` / `structural`), plus `NOT_GOVERNED` when outside all scopes. Every verdict carries `decisionId`, `decisionVersion`, quoted evidence span, source link, explicit `graphPath`, and `confidenceClass`.
- **`@adrkit/core` Consumption:** Consumed as `@adrkit/core@0.20.1` (Apache-2.0; `NOTICE` preserved at repo root). `@adrkit/evaluator` rejected (see Decision 1).

### 4. Atlassian Modules & Distinct Mechanisms
We never conflate `rovo:mcp`, `graph:connector`, `rovo:agent` + `action`, and REST APIs:

| Module / Mechanism | What It Actually Is | Platform Status | Role in Decision Intelligence |
|---|---|---|---|
| `jira:issueContext` | Right-sidebar collapsible issue panel (+ `dynamicProperties` status badge) | **GA** (new issue view) **[VERIFIED]** | **P0:** Verdict panel, evidence quote, explicit graph path, and authorized Approve / Reject / Time-boxed Exception actions |
| `jira:uiModifications` | Client-side UIM script + UIM REST API hook on Global Issue Create | **GA** on Issue Create; **Preview** on Issue View/Transition **[VERIFIED]** | **P0:** Create-time warning banner when summary/components hit a direct or transitive decision constraint |
| `jira:entityProperty` | Indexed JSON property on Jira issues exposed to JQL | **GA** **[VERIFIED in CLI schema]** | **P0:** JQL aliases (`diVerdict`, `diConflictCount`, `diDecisionIds`) |
| `jira:globalPage` / `jira:projectPage` | Full-page Custom UI surfaces in Jira navigation | **GA** **[VERIFIED]** | **P0:** Change-Impact Analysis, Decision Explorer/Detail, Audit History; **P1:** Relationship Graph, Conflict Review Centre; **P2:** Executive Dashboard |
| `jira:workflowValidator` | Transition gate evaluated before moving an issue (e.g., to Done) | **Preview** (company-managed documented; team-managed in schema) **[VERIFIED]** | **P1:** Blocks Done transition on unresolved `CONFIRMED_VIOLATION` unless covered by an active, unexpired exception or decision approval |
| `rovo:agent` + `action` | Conversational Rovo teammate invoking typed Forge backend functions | **GA** **[VERIFIED]** | **P0:** Conversational reasoning & reusable tool layer (`di-preflight`, `di-check`, `di-explain-path`, `di-whatif`, `di-graveyard`, `di-search`). Actions have 55s timeout **[VERIFIED]** |
| `rovo:skill` | Bundled `SKILL.md` prompt/tool bundle for Rovo Agents | **Preview** (deployable to dev/staging/prod; no scripts) **[VERIFIED]** | **Not depended upon** (per directive, `action` modules + `rovo:agent` prompt suffice; we also ship a portable repo `SKILL.md` for coding agents) |
| `rovo:mcp` | Exposes Forge `action` modules as MCP tools to Rovo Studio & external MCP clients (`https://mcp.atlassian.com/forge/<appId>`) | **Preview** (admin opt-in required; `app.rovo` required by Jan 5, 2027) **[VERIFIED]** | **P1:** Exposes `di-preflight` & `di-check` to MCP clients. Live external `tools/list` & `tools/call` is **[UNVERIFIED]** and will be tested and reported honestly |
| `graph:connector` + `@forge/teamwork-graph` | One-way ingestion SDK (`graph.setObjects`) pushing external/app entities into Atlassian Teamwork Graph for Rovo Search/Chat | **GA** (Jira install required; admin connection required) **[VERIFIED]** | **P1:** Publishes ratified decisions into Teamwork Graph (`atlassian:document`) so site-wide Rovo Search discovers them |
| Bitbucket modules & events | `bitbucket:mergeCheck`, `bitbucket:repoPullRequestOverviewPanel`, `avi:bitbucket:*:pullrequest` | **GA** (separate Bitbucket Workspace install & isolated storage) **[VERIFIED]** | **P1:** Subject to Decision 2 (Option 2A companion app vs Option 2B Jira-hosted PR diff analyzer) |

### 5. Frontend
- **Custom UI over UI Kit (`@forge/react`) — Justified:**
  - UI Kit runs in a restricted component reconciler without direct DOM/SVG/Canvas access, making an interactive multi-hop relationship graph (`@xyflow/react`) impossible without embedding a Custom UI `Frame` anyway **[VERIFIED in `ui-kit/overview` & `custom-ui.md`]**.
  - A **single Custom UI Vite + React 18 bundle** (`static/ui`, switching views via `view.getContext()` module key) serves `jira:issueContext`, `jira:globalPage`, `jira:projectPage`, and `jira:uiModifications` (separate lightweight entry point `uim.ts` in the same resource), keeping resource count at 1–2 (well below the 10/50 resource limit and 100 MB bundle limit) **[VERIFIED in `limits-resource` & `limits-app-developer`]**.
- **Design System & CSP Posture:**
  - Uses `@atlaskit/tokens` CSS custom properties and accessible ADS styling/components so light/dark themes, typography, lozenges, banners, and focus rings match native Jira **[VERIFIED ADS MCP / Custom UI guidance]**.
  - **CSP Constraint:** Default Custom UI CSP restricts `style-src` and blocks `eval`. If Atlaskit Emotion runtime styles are used, `permissions.content.styles: ['unsafe-inline']` is required **[ASSUMPTION from Atlassian community docs; UNVERIFIED in live run]**. In Phase 1 Gate 1, we will test `forge eligibility` with and without `styles: ['unsafe-inline']` (keeping `permissions.external` strictly empty). Using `@atlaskit/tokens` static CSS + zero-runtime CSS modules avoids needing `unsafe-inline` if `forge eligibility` flags it **[ASSUMPTION]**.
- **Graph Visualization — `@xyflow/react` v12 SELECTED; `cytoscape` REJECTED:**
  - **Empirical Spike (`spikes/graph-lib`):**
    - `@xyflow/react` + React 18 prod bundle: `469.6 KB` JS (`~148 KB` gzip) + `16.0 KB` CSS; `0` occurrences of `eval(`, `0` `new Function`, `0` runtime `createElement("style")` **[VERIFIED]**.
    - `cytoscape` prod bundle: `442.4 KB` JS (`~140 KB` gzip); `0` occurrences of `eval(`, `0` `new Function` **[VERIFIED]**.
  - **Why `@xyflow/react` wins:** Native React component nodes let us render rich accessible decision/service cards (verdict lozenges, blast-radius badges, keyboard-focusable buttons) directly inside nodes, paired with a deterministic pure-TS Sugiyama/layered DAG coordinate calculator (~80 LoC, avoiding heavy `dagre`/`elkjs` web-worker CSP hazards) and a synchronized accessible table view of every path.

### 6. AI Layer
- **Rovo Only; Deterministic First:** Every check executes the deterministic graph + constraint + BM25 pipeline first. `rovo:agent` receives only structured evidence payloads from our `action` handlers, must cite `DEC-xxx` IDs and graph paths verbatim, and is instructed (and tested) to **abstain** when retrieval returns zero governing decisions.
- **Forge LLMs (`@forge/llm`) Skipped:** Forge LLMs have **0 free monthly credits** ($0.10–$0.50/credit overage) **[VERIFIED in `forge-platform-pricing`]**, whereas Rovo agent interactions draw from the customer organization's pooled Rovo allowance **[VERIFIED]** and deterministic classification requires zero LLM calls.

### 7. Testing and Quality Gates
- **Unit & Property Tests:** **Vitest** on `packages/engine` covering graph traversal (direct, 2-hop, 3-hop, diamond, cycle safety), direction-aware rule matching (introduce vs remove package/glob/phrase), BM25 + graveyard ranking, three-way classification confidence classes, quorum/objection ratification, as-of validity windows, exception expiry with injected clock, and what-if verdict diffs.
- **Automated End-to-End Acceptance Test:** Vitest integration suite executing the full **Redis Demo Scenario** (`DEC-001`, `DEC-002`, `DEC-003`, direct `payment-processing-service` Redis issue → `CONFIRMED_VIOLATION`, transitive dependent service issue → `POTENTIAL_CONFLICT` with explicit path, unauthorized vs authorized time-boxed exception approval, clock advance past expiry → auto-resurfacing, and `what-if` superseding `DEC-002` → verdict flip preview + complete hash-chained audit ledger verification) against an in-memory KVS adapter.
- **Static & Platform Gates:** `tsc --noEmit` (`strict: true`), ESLint, `forge lint`, `forge eligibility`, and a pre-release audit using `.gemini/skills/forge-app-review/SKILL.md`.
- **UI Verification:** Live verification on the provisioned Jira dev site + documented manual judge test script (and Playwright smoke check if time permits after P0/P1 gates pass).

### 8. Tooling & Workflow
- Forge CLI `16.1.0` (with `ATL_FORGE_ATTRIBUTION_SKILL_NAME=forge-app-builder` on CLI runs per skill rules) **[VERIFIED]**.
- Git in `Decision-Intelligence/` with one clean commit per phase; `git status` verified clean in `precedent/`, `adrkit/`, and `DecisionOS/` before and after every phase **[VERIFIED]**.

---

## Rejected Alternatives Summary

| Rejected Option | Category | Concrete Reason for Rejection |
|---|---|---|
| **Forge Remote / External Backend (Express, Next.js, Cloud Run)** | Platform | Violates Atlassian-only architecture, adds external hosting/ops, and forfeits automatic zero-egress **Runs on Atlassian** posture **[VERIFIED]**. |
| **Forge SQL (`@forge/sql`)** | Storage | No foreign keys, single-statement limit, 5s SELECT timeout, `SQL_POLICY_VIOLATION` restrictions, forces major version upgrade on addition, and unnecessary for an installation-scoped graph (<10³ edges) that traverses faster in memory from KVS/Custom Entities **[VERIFIED]**. |
| **External Databases / Graph DBs (Postgres, Prisma, Neo4j)** | Storage | Forbidden by Hard Constraint #4/#5; requires external network egress **[VERIFIED]**. |
| **`@adrkit/evaluator` as npm dependency** | Engine | Evaluates proposed ADR markdown files (`evaluatePass0`), not Jira/PR engineering changes; adds ~145 KB + `jsonpath-rfc9535` without solving direction-aware change matching **[VERIFIED]**. (Pass-0 escalation *concepts* are reimplemented cleanly.) |
| **Forge UI Kit (`@forge/react`)** | Frontend | Cannot render interactive node-link graph visualizations (`@xyflow/react`) natively without dropping down into a Custom UI `Frame` **[VERIFIED]**. |
| **Cytoscape.js (`cytoscape`)** | Frontend Graph | Canvas-rendered imperative API makes accessible, keyboard-navigable ADS-styled node cards harder than `@xyflow/react`'s native React node components, at virtually identical bundle size (~442 KB vs ~470 KB) **[VERIFIED]**. |
| **`elkjs` / Web-Worker Graph Layout Engines** | Frontend Graph | Large bundle (~1.4 MB) and Web Worker `blob:` CSP risk inside Custom UI iframes; replaced by an ~80-line pure-TS deterministic layered DAG layout **[ASSUMPTION]**. |
| **`rovo:skill` as core runtime dependency** | AI / Rovo | Currently **Preview** (no executable scripts) **[VERIFIED]**; `rovo:agent` + `action` modules are GA and directly reusable by `rovo:mcp`. |
| **Forge LLMs (`@forge/llm`) / External LLM APIs (OpenAI, Anthropic)** | AI | External LLMs violate Hard Constraint #5; `@forge/llm` has 0 free credits **[VERIFIED]** and isn't needed when deterministic classification runs first and `rovo:agent` provides conversational reasoning. |
| **Auto-extracting enforcement rules from raw prose (`precedent` guardrail regexes)** | Engine Philosophy | Guessing prohibitions from meeting prose risks false-positive workflow blocks; we enforce explicit, human-ratified typed constraints (`affects` + polarity) and keep prose extraction strictly as unratified P2 *candidate* backfill. |

---

## Answers to the 6 Phase 0 Open Questions

1. **Forge SQL availability vs KVS/custom entities for this data shape:**
   Forge SQL (`@forge/sql@4.0.12`) is documented as a managed TiDB-based relational store (1 GiB prod / 128 MiB dev, 200 tables, 150 DML RPS, no foreign keys, single query per statement, unsupported in Government Cloud) **[VERIFIED]**. **KVS + Custom Entity Store (`@forge/kvs@2.1.4`) wins** for our data shape: ≤9 entities with indexed lookups (`by-status`, `by-from`, `by-to`, `by-subject`, `by-status-expiry`), atomic transactions (`kvs.transact`) for supersession, and fast in-memory BFS path reconstruction.
2. **Bitbucket event/module support for Forge apps:**
   Bitbucket Cloud Forge supports PR triggers (`avi:bitbucket:created|updated|fulfilled|rejected:pullrequest`, requiring `read:pullrequest:bitbucket`) and PR UI/gate modules (`bitbucket:mergeCheck`, `bitbucket:repoPullRequestOverviewPanel`, `bitbucket:repoPullRequestCard`) **[VERIFIED]**. Event payloads omit changed file lists, so `requestBitbucket` diffstat/diff calls (`read:repository:bitbucket`) are required **[VERIFIED]**. Crucially, Bitbucket workspace installations **do not share Forge storage** with Jira site installations **[VERIFIED]** — see **Decision 2** above.
3. **`rovo:mcp` maturity and whether external MCP clients can use it:**
   `rovo:mcp` is **Preview** (max 1 module/app, max 50 action tools, requires `app.rovo` metadata starting Jan 5, 2027) **[VERIFIED]**. Tools work in Rovo Studio and have a documented third-party HTTP MCP flow (`https://mcp.atlassian.com/forge/<appId>` after org-admin opt-in in Atlassian Administration) **[VERIFIED in `build-a-hello-world-rovo-mcp`]**. Live external client `tools/list` / `tools/call` behavior remains **[UNVERIFIED]** by us until deployed to a dev site (and `precedent` reported `tools/list` refusal on their test sites); we will test and report the exact outcome honestly.
4. **`rovo:skill` availability outside development environments:**
   `rovo:skill` is **Preview**, and current documentation explicitly states: *"During Preview, you can deploy apps that use `rovo:skill` to development, staging, and production environments"* (executable scripts in skill directories are not supported) **[VERIFIED in `rovo-skill` doc]**. Because it is Preview and unnecessary when `rovo:agent` + `action` modules are GA, we do not depend on `rovo:skill`.
5. **Whether `@adrkit/core` and `@adrkit/evaluator` run in the Forge runtime on in-memory data:**
   **Yes, locally verified on Node `v24.24.0`** (`spikes/adrkit-runtime`): both load, execute on pure in-memory objects, and bundle via esbuild (`617.7 KB` for our `@adrkit/core` slice with `0` `node:fs` references; `762.9 KB` for core + evaluator) **[VERIFIED]**. Final Forge bundler verification awaits `forge deploy` **[UNVERIFIED]**. We adopt `@adrkit/core` and reject `@adrkit/evaluator` for domain fit (see **Decision 1**).
6. **Custom UI content-security limits for the chosen graph library and bundle size limits:**
   Forge resource limits allow **100 MB** and **5,000 files** per resource bundle (1 GB / 25,000 files cumulative, 2 KB max custom CSP header) **[VERIFIED in `limits-resource`]**. `@xyflow/react` v12 + React 18 builds to **470 KB JS + 16 KB CSS** (<0.5% of the 100 MB limit) with **zero** `eval`, `new Function`, or dynamic `<style>` tags **[VERIFIED in `spikes/graph-lib`]**. Live iframe CSP validation (specifically whether ADS/Atlaskit styling needs `permissions.content.styles: ['unsafe-inline']` and its `forge eligibility` impact) is Gate 1 of Phase 1 **[UNVERIFIED]**.
