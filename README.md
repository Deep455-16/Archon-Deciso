# Archon-Deciso — Decision Intelligence

**Atlassian-native engineering decision intelligence & change governance platform built for Codegeist 2026.**

Archon-Deciso connects binding engineering **decisions** to day-to-day **changes** in Jira and Bitbucket Cloud—powered by a deterministic relationship graph, dual-gate verification (**Gate A** for changes, **Gate B** via `@adrkit/evaluator` for proposed decisions), cryptographic audit logging, and **Atlassian Rovo**.

---

## Core Architecture (Dual-Gate Governance)

```mermaid
flowchart LR
  subgraph Surfaces["Atlassian Cloud Surfaces"]
    JP["Jira Global Page & Issue Panel<br/>(Custom UI · React 18 · Dark/Light)"]
    RA["Rovo Agent (`archon-deciso-rovo`)<br/>+ 6 Typed Forge Actions"]
    BB["Bitbucket PR Triggers &<br/>Advisory Merge Check (`apps/bitbucket`)"]
  end

  subgraph Engine["Pure TypeScript Engine (@decision-intelligence/engine)"]
    GA["Gate A: Change Gate<br/>Graph BFS · Direction-Aware Rules · BM25"]
    GB["Gate B: Decision Gate<br/>@adrkit/evaluator Pass 0 (In-Memory)"]
    EXC["Two-Step Exceptions<br/>Quorum · Separation of Duties · Expiry"]
    LED["SHA-256 Hash-Chained Audit Ledger"]
  end

  subgraph Store["Atlassian Hosted Persistence"]
    KVS["@forge/kvs Compare-And-Swap<br/>(FAIL_IF_EXISTS + Chunked Snapshots)"]
    SNAP[".archon-deciso/governance.json<br/>SHA-256 Verified Snapshot Bridge"]
  end

  JP --> GA
  JP --> GB
  RA --> GA
  GA --> EXC
  EXC --> LED
  GA --> KVS
  GB --> KVS
  KVS --> SNAP
  SNAP --> BB
  BB --> GA
```

### Gate A — Change Governance (Jira Issues & Bitbucket PRs)
- **Typed Relationship Graph:** Models `decision`, `service`, `component`, `repo`, `package`, `jira_issue`, and `pull_request` nodes connected by `depends_on`, `owns`, `governed_by`, and `deployed_with` edges. Direct and transitive BFS traversal returns explicit paths (e.g. `checkout-service, depends_on, ledger-service, governed_by DEC-002`).
- **Direction-Aware Matching:** Parses Jira issue text/components, changed paths (picomatch globs via `@adrkit/core`), unified diffs, and `package.json` dependency deltas (`semver`) while distinguishing *introducing* a forbidden dependency from *removing* it.
- **Three-Way Classification & Evidence:** Classifies changes as `CONFIRMED_VIOLATION`, `POTENTIAL_CONFLICT`, `ALIGNED`, or `NOT_GOVERNED`, citing decision IDs, rule quotes, recommendations, and graph paths—plus Okapi BM25 graveyard warnings for superseded/rejected proposals.

### Gate B — Decision Governance (`@adrkit/evaluator@0.20.1`)
- New decisions and policy updates submitted in Archon-Deciso are projected into an in-memory `@adrkit/core` / `@adrkit/evaluator` snapshot bundle (no filesystem/git assumptions inside Forge) and run through Pass 0 rules.
- Gate B flags contradictions and high-blast-radius rules to route review to designated human approvers. **It never auto-approves.**

---

## Key Capabilities Implemented

### Phase 1: Real Decision Governance, Authorization & Rovo UI
- **Real Decision Creation & Quorum Lifecycle:** Multi-step proposal wizard (`NewDecisionModal` + live `JiraUserPicker`) proposing decisions into `In Review` -> registered approver voting (`approveDecision` / `rejectDecision` / `objectDecision` / `resolveObjection`) -> `Approved` (which dynamically registers `svc:<name> -> governed_by -> DEC-xxx` graph edges into Gate A).
- **Strict Actor Identity & Separation of Duties:** Acting `accountId` is extracted solely from Forge resolver `context.accountId` (`backendRuntimePayload.principal.accountId`)—never from client form payloads. Both decisions and two-step exceptions (`requestException` -> `approveException` / `rejectException`) enforce registered-approvers-only and block self-approval (`owner`, `proposedBy`, `requestedBy`).
- **Concurrency-Safe `@forge/kvs` Storage:** Uses monotonic Compare-And-Swap (`state:claim:<rev>` with `keyPolicy: 'FAIL_IF_EXISTS'` + 60s TTL, immutable `state:v<rev>:<chunk>` snapshots, and CAS retry loops in `mutateStore()`).
- **Rovo Intelligence Center & Surfaces:**
  - `rovo:agent` (`archon-deciso-rovo`) wired to 6 backend actions (`ask-search`, `ask-decision`, `ask-ticket`, `ask-whatif`, `ask-impact`, `ask-pending`) and `@forge/bridge` `rovo.open()` / `rovo.isEnabled()`.
  - `jira:globalPage` tabs: **Rovo Intelligence**, **Overview**, **Impact Cartographer** (`@xyflow/react`), **What-If Studio**, **PR Checks**, **Decision Registry**, and **Exceptions & Audit** (Drift Monitor + SHA-256 Audit Ledger).
  - `jira:issuePanel`: displays Jira issue context, raw vs. effective Gate A verdicts, transitive paths, evidence, inline waiver request form, and `Ask Rovo About Issue ↗`.
  - **Dark / Light Theme & Responsive Layout:** CSS variable theme engine (`ThemeProvider` + `ThemeToggle` in Global Page & Issue Panel) and responsive breakpoints for smaller screens.
- Note: Seeded baseline sample records are explicitly labeled `[SAMPLE]`.

### Phase 2: Bitbucket Pull Request Checks (`apps/bitbucket` & Jira `PR Checks`)
- **Companion Bitbucket Cloud Forge App (`apps/bitbucket/`):**
  - Subscribes to `avi:bitbucket:created:pullrequest` and `avi:bitbucket:updated:pullrequest`, fetches PR details and unified diff via `requestBitbucket` (`read:pullrequest:bitbucket`, `read:repository:bitbucket`), evaluates changes via `evaluatePullRequestChange`, and posts/updates a single advisory PR comment (`write:pullrequest:bitbucket`).
  - Declares `bitbucket:mergeCheck` (`triggers: [on-code-pushed]`) in **strictly advisory mode** (`{ success: true, message }` always) so PR merges are **never blocked**.
- **Cross-Product Portability:** Because Forge `app.compatibility` shared storage supports Jira + Confluence only (not Bitbucket workspaces), Jira exports a SHA-256-checksummed `.archon-deciso/governance.json` bundle consumed by Bitbucket repos (with Bitbucket KVS and `[SAMPLE]` fallback), plus an in-Jira **`PR Checks`** simulator running directly against live Jira decisions.
- See [docs/PHASE2_BITBUCKET_PR_CHECKS.md](docs/PHASE2_BITBUCKET_PR_CHECKS.md) for verified module, scope, and API details.

---

## Repository Structure

```text
Decision-Intelligence/
├── packages/
│   └── engine/          # Pure TypeScript governance engine (@decision-intelligence/engine)
├── apps/
│   ├── jira/            # Atlassian Jira Forge app (Custom UI + Resolvers + Rovo Agent)
│   └── bitbucket/       # Companion Bitbucket Cloud Forge app (PR triggers + advisory mergeCheck)
├── docs/                # Phase 0–2 architecture, verification, differentiation & tech stack docs
├── NOTICE               # Preserved Apache-2.0 Third-Party Notice for @adrkit/*
└── package.json         # npm workspaces root
```

---

## Development, Testing & Deployment

### Prerequisites
- Node.js `>= 24.0.0`
- Atlassian Forge CLI (`@forge/cli`) logged in (`forge login`)

### Install, Build, Typecheck & Test
```bash
npm install
npm run build
npm run typecheck
npm test
```

Latest verified suite coverage across workspaces:
- `packages/engine`: **10 test files / 156 tests passing** (Vitest)
- `apps/jira`: **5 test files / 90 tests passing** (Vitest + JSDOM + real `@forge/resolver`)
- `apps/bitbucket`: **1 test file / 3 tests passing** (Vitest + mocked `@forge/api` / `@forge/kvs`)

### Lint & Forge Validation
```bash
npx eslint packages/*/src apps/bitbucket/src
npm --workspace=@decision-intelligence/jira-app run lint

# Validate Jira Forge manifest & bundle
cd apps/jira && forge lint

# Offline schema validation for Bitbucket manifest
node spikes/forge-manifest/validate.mjs apps/bitbucket/manifest.yml
```

### Deploy Jira App to Development
```bash
cd apps/jira
forge deploy -e development --no-verify
```

> **Note on Bitbucket Cloud App (`apps/bitbucket`):** Manifest schema validation passes offline (`@forge/manifest`); `apps/bitbucket/manifest.yml` uses a placeholder ARI (`00000000-...`) until registered with `forge register` and installed onto a target Bitbucket Cloud workspace.

---

## Attribution & License

- Licensed under **Apache-2.0** (see [NOTICE](NOTICE) and [docs/THIRD_PARTY.md](docs/THIRD_PARTY.md)).
- **`adrkit`** (`mbeacom/adrkit`, Apache-2.0 / schema CC0-1.0): Consumed via pinned `@adrkit/core@0.20.1` and `@adrkit/evaluator@0.20.1` npm dependencies (`NOTICE` preserved).
- **`DecisionOS`** (`shafaypro`, MIT): Conceptual inspiration only (lifecycle state machine, drift/health concepts); zero code copied.
- **`Precedent`** (`qybaihe/precedent`, MIT): Conceptual inspiration & competitive benchmark only; every feature reimplemented independently with zero code copied.
