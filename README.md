<<<<<<< HEAD
# ⚡ ARCHON-DECISO
### Autonomous Engineering Decision Intelligence

<p align="center">
  **Your architecture has rules. Your code should know them.**
</p>

<p align="center">
  An intelligent engineering governance platform that connects architectural decisions with real-world software changes — detecting conflicts, tracing dependencies, and preventing architectural drift.
</p>

<p align="center">
  ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
  ![Node.js](https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
  ![Atlassian Forge](https://img.shields.io/badge/Atlassian_Forge-1868DB?style=for-the-badge&logo=atlassian&logoColor=white)
  ![Rovo](https://img.shields.io/badge/Atlassian_Rovo-6554C0?style=for-the-badge)
  ![Vitest](https://img.shields.io/badge/Vitest-6E9F18?style=for-the-badge&logo=vitest&logoColor=white)
</p>

<p align="center">
  <a href="https://github.com/Deep455-16/Archon-Deciso">Repository</a>
  •
  <a href="#-architecture">Architecture</a>
  •
  <a href="#-core-capabilities">Features</a>
  •
  <a href="#-getting-started">Get Started</a>
</p>

---

## ◈ The Big Idea

Software architecture is not static.

Every new dependency, service integration, infrastructure change, or implementation decision can affect the architectural integrity of an entire system.

Yet architectural decisions are commonly buried in documentation, disconnected from development workflows, and dependent on developers remembering constraints established months earlier.

**Archon-Deciso bridges that gap.**

It transforms architectural decisions into structured, interconnected engineering constraints and evaluates changes against them.

Instead of asking developers to remember every architectural rule, Archon-Deciso aims to make the engineering workflow itself decision-aware.

<blockquote>
  <b>From documenting architecture to actively governing architecture.</b>
</blockquote>

---

## 🚨 The Problem We're Solving

| Traditional Engineering | With Archon-Deciso |
|---|---|
| ADRs are stored as static documents. | Decisions become structured governance entities. |
| Architectural conflicts are discovered during reviews. | Changes can be evaluated against existing constraints. |
| Dependencies are difficult to trace. | Relationship graphs expose direct and transitive impact. |
| Architectural drift goes unnoticed. | Temporal analysis identifies governance gaps. |
| Decisions lack consistent traceability. | Hash-chained audit records preserve governance history. |
| New architectural proposals are reviewed in isolation. | Gate B evaluates proposals against existing decisions. |

---

## ✨ Core Capabilities

### 🧠 1. Dual-Gate Decision Intelligence

Two complementary evaluation systems govern the engineering lifecycle.

**GATE A — Engineering Change Evaluation**

Evaluates implementation changes against existing architectural decisions.

- Change and dependency extraction.
- Intent classification.
- Decision retrieval.
- Graph-based constraint propagation.
- Violation and conflict classification.

**GATE B — Architectural Decision Evaluation**

Evaluates proposed architectural decisions against the existing decision corpus.

- ADRKit integration.
- Decision consistency evaluation.
- Conflict identification.
- Escalation support.

The distinction is fundamental:

> Gate A asks: *Does this code change violate an existing decision?*

> Gate B asks: *Should this architectural decision be accepted in the first place?*

### 🕸️ 2. Architectural Relationship Graph

Architecture is more than a collection of independent decisions.

Archon-Deciso models relationships between decisions, services, dependencies, and governed subjects.

Capabilities include:

- Breadth-first graph traversal.
- Direct and transitive relationship analysis.
- Dependency propagation.
- Governed-subject resolution.
- Architectural blast-radius analysis.

**Propagation modes:** `self` · `dependents` · `dependencies` · `both`

### ⚖️ 3. Deterministic Conflict Detection

Not every architectural concern should be treated equally.

Archon-Deciso distinguishes confirmed violations from potential conflicts and aligned changes.

| Verdict | Interpretation |
|---|---|
| 🔴 `CONFIRMED_VIOLATION` | A deterministic constraint has been violated. |
| 🟠 `POTENTIAL_CONFLICT` | A possible architectural conflict requires review. |
| 🟢 `ALIGNED` | The change is consistent with applicable decisions. |
| ⚪ `NOT_GOVERNED` | No applicable decision was identified. |

The evaluation model uses deterministic, structural, and retrieval-based evidence classifications.

### ⏳ 4. Decision Lifecycle Governance

Architectural decisions evolve as systems evolve.

Archon-Deciso supports a controlled lifecycle:

`DRAFT → PROPOSED → IN REVIEW → APPROVED`

Approved decisions can subsequently be superseded, reversed, or archived.

Governance features include:

- Approval quorum.
- Governance tiers.
- SLA tracking.
- Human overrides.
- Decision history.

### 🔍 5. What-If Simulation

What happens if an architectural decision changes?

The simulation engine evaluates potential consequences of modifying or superseding decisions, including affected relationships and potential blast radius.

### 🛡️ 6. Exception Management

Engineering teams sometimes need to deviate from architectural policy.

Archon-Deciso supports:

- Time-bound exceptions.
- Expiry tracking.
- Exception sweeps.
- Human approval and override.
- Governance-aware evaluation.

### 📊 7. Temporal Analysis & Drift Detection

Architectural compliance must be evaluated over time, not just at a single moment.

The temporal layer identifies governance conditions such as:

- Changes without associated Gate A evaluation.
- Expired exceptions.
- Unresolved architectural violations.

### 🔐 8. Tamper-Evident Audit Ledger

Governance actions should be traceable.

Archon-Deciso implements SHA-256 hash-chained audit entries to provide a tamper-evident record of recorded events.

Documented event categories include:

- Decision lifecycle changes.
- Gate A and Gate B evaluations.
- Exception operations.
- What-if simulations.
- Sample data operations.

---

## 🏗️ Architecture

Archon-Deciso separates its reusable decision engine from its Atlassian application layer.

```mermaid
flowchart TB
    A["Engineering Ecosystem"] --> B["Evidence & Decision Context"]

    B --> C["Change Extraction"]
    B --> D["Decision Retrieval"]

    C --> E["GATE A: Change Evaluation"]
    D --> F["GATE B: Decision Evaluation"]

    E --> G["Governance & Decision Engine"]
    F --> G

    G --> H["Relationship Graph"]
    G --> I["Lifecycle Management"]
    G --> J["Constraint Evaluation"]

    H --> K["Temporal Analysis"]
    I --> K
    J --> K

    K --> L["Audit Ledger & Drift Detection"]

    L --> M["Atlassian Forge"]

    M --> N["Jira Interface"]
    M --> O["Rovo Agent"]
    M --> P["Global Decision Registry"]
```

### Architectural Layers

| Layer | Responsibility |
|---|---|
| Evidence Layer | Extracts engineering changes and decision context. |
| Evaluation Layer | Executes Gate A and Gate B. |
| Graph Layer | Resolves architectural relationships and dependencies. |
| Governance Layer | Manages decisions, approvals, and exceptions. |
| Temporal Layer | Evaluates historical and current governance states. |
| Audit Layer | Records traceable governance events. |
| Integration Layer | Exposes functionality through Jira and Rovo. |

---

## 🧬 Technology Stack

<p align="center">
  <img src="https://skillicons.dev/icons?i=typescript,nodejs,react,vite,git" alt="Technology stack" />
</p>

| Component | Technology |
|---|---|
| Core engine | TypeScript |
| Runtime | Node.js |
| Architectural decision framework | ADRKit |
| Decision evaluator | `@adrkit/evaluator` |
| Retrieval | BM25 |
| Governance | Custom deterministic rule engine |
| Relationship analysis | Custom graph engine |
| Audit integrity | SHA-256 |
| Testing | Vitest |
| Application platform | Atlassian Forge |
| AI integration | Atlassian Rovo |
| Graph visualization | React Flow (`@xyflow/react`) |

**Key ADRKit dependencies:**

- `@adrkit/core@0.20.1`
- `@adrkit/evaluator@0.20.1`

---

## 🗂️ Project Structure

```text
Archon-Deciso/
│
├── packages/
│   └── engine/
│       ├── src/
│       │   ├── model/
│       │   ├── graph/
│       │   ├── extract/
│       │   ├── retrieval/
│       │   ├── rules/
│       │   ├── classify/
│       │   ├── adrkit/
│       │   ├── governance/
│       │   ├── temporal/
│       │   ├── whatif/
│       │   ├── audit/
│       │   ├── tools/
│       │   └── sample/
│       │
│       ├── test/
│       └── package.json
│
├── apps/
│   └── jira/
│       ├── src/
│       ├── static/
│       │   ├── issue-panel/
│       │   └── global-page/
│       ├── manifest.yml
│       └── package.json
│
├── docs/
│   ├── ARCHITECTURE.md
│   ├── DIFFERENTIATION.md
│   ├── TECH_STACK.md
│   ├── TRACEABILITY.md
│   └── VERIFICATION.md
│
└── README.md
```

*This is a conceptual overview of the principal modules; refer to the repository for the exact current file layout.*

---

## 🚀 Getting Started

### Prerequisites

- Node.js and npm.
- Git.
- Atlassian account with Jira access.
- Atlassian Forge CLI.

### 1. Clone the repository

```bash
git clone https://github.com/Deep455-16/Archon-Deciso.git

cd Archon-Deciso
```

### 2. Install dependencies

```bash
npm install
```

### 3. Build the decision engine

```bash
cd packages/engine

npm run build
```

### 4. Run tests

```bash
npm test
```

### 5. Configure the Forge application

```bash
cd ../../apps/jira

forge login
```

### 6. Validate and deploy

```bash
forge lint
forge deploy
forge install
```

Follow the Forge CLI prompts to select your development environment and Jira site.

---

## 🧪 Testing & Verification

The documented engine test suite contains **150 tests across 8 suites**.

| Test Area | Tests |
|---|---:|
| Retrieval | 14 |
| Exceptions | 13 |
| Intent classification | 27 |
| Governance | 42 |
| Graph | 11 |
| Constraint rules | 19 |
| Classification | 13 |
| Temporal analysis | 11 |
| **Total** | **150** |

Testing covers:

- Graph traversal and propagation.
- BM25 retrieval.
- Intent classification.
- Constraint evaluation.
- Decision lifecycle transitions.
- Governance quorum and SLA.
- Exception management.
- Gate A verdict classification.
- Temporal analysis and drift detection.

These figures reflect the documented engine test suite; integration and production behavior require separate verification.

---

## 🔌 Atlassian Integration

Archon-Deciso is designed to bring architectural decision intelligence into the engineering tools teams already use.

### Jira

The Forge application provides:

- Issue-level decision intelligence interface.
- Global decision intelligence page.
- Resolver functions.
- Decision-related application workflows.

### Rovo

Rovo provides a conversational interface for interacting with the decision engine.

The documented tool layer supports operations involving:

- Architectural decision search.
- Decision retrieval.
- Decision context exploration.
- Preflight evaluation.
- Engineering change checks.

The long-term objective is to make architectural governance accessible directly within the development workflow.

---

## 💡 Example: Catching an Architectural Violation

Imagine a payment platform with the following approved decisions:

| Decision | Constraint |
|---|---|
| `DEC-001` | PostgreSQL is approved for payment persistence. |
| `DEC-002` | Redis must not be introduced into payment services. |
| `DEC-003` | Payment records must not be removed through TTL-based purging. |

A developer introduces Redis into the payment-processing service.

**What happens?**

```text
       CODE CHANGE
            │
            ▼
    CHANGE EXTRACTION
            │
            ▼
    INTENT CLASSIFICATION
            │
            ▼
     DECISION RETRIEVAL
            │
            ▼
      GRAPH ANALYSIS
            │
            ▼
    CONSTRAINT EVALUATION
            │
            ▼
   🔴 CONFIRMED VIOLATION
            │
            ▼
   EXPLAINABLE EVIDENCE
```

Instead of relying on someone remembering an architectural rule, the engine can identify the conflict using the governing decision and its associated evidence.

---

## 🧭 Development Roadmap

| Area | Direction |
|---|---|
| Jira integration | Deeper issue-to-decision workflows |
| Rovo | Expanded conversational governance actions |
| Code integrations | Pull-request and repository change analysis |
| Decision ingestion | Confluence and Markdown ADR imports |
| Persistence | Robust storage and migration workflows |
| Visualization | Expanded architectural graph and drift dashboards |
| Performance | Retrieval caching and graph optimization |
| Enterprise readiness | Security, tenant isolation, and integration hardening |

*Roadmap items represent future development directions, not necessarily completed functionality.*

---

## 🧠 Design Philosophy

Archon-Deciso is built around five principles:

1. **Deterministic First** — Critical governance should rely on explicit rules and evidence.
2. **Explainability** — Every verdict should have a traceable reason.
3. **Human in the Loop** — Ambiguous conflicts and exceptions should support human review.
4. **Temporal Awareness** — Decisions must be understood in the context of their lifecycle.
5. **Engineering Integration** — Governance should exist within development workflows, not in disconnected documentation.

---

## 📌 Project Status

Archon-Deciso has an implemented TypeScript decision engine and a Forge-based Jira application deployed to a development environment.

The documented engine includes graph analysis, dual-gate evaluation, lifecycle governance, exceptions, temporal analysis, what-if simulation, and audit functionality.

End-to-end Jira workflows, complete Rovo execution, persistent state behavior, and production readiness remain areas for continued verification.

---

## 🤝 Contributing

Contributions are welcome.

When extending Archon-Deciso:

- Preserve the separation between engine and application layers.
- Add tests for new governance logic.
- Keep evaluation results explainable.
- Maintain deterministic behavior for confirmed violations.
- Update documentation alongside implementation changes.

---

## 🏆 Built for Codegeist 2026

**Archon-Deciso — Autonomous Engineering Decision Intelligence**

Repository: [Deep455-16/Archon-Deciso](https://github.com/Deep455-16/Archon-Deciso)

---

<p align="center">
  <b>Architecture shouldn't just be documented. It should be enforced, understood, and continuously evaluated.</b>
</p>

<p align="center">
  ⚡ <b>ARCHON-DECISO</b> — Making engineering decisions intelligent.
</p>
=======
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
>>>>>>> 35baa3f (Update Archon-Deciso)
