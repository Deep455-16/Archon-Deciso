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

## 📌 Project Status & Deployments

Archon-Deciso consists of three workspace packages verified under strict TypeScript, ESLint, Vite production UI builds, and Vitest (`18` test files / `262` tests passing):

- **Shared Engine (`packages/engine`):** Pure TypeScript decision-intelligence engine (`Gate A`, `Gate B` via `@adrkit/core@0.20.1` + `@adrkit/evaluator@0.20.1`, typed relationship graph, direction-aware intent & constraints, BM25 + graveyard retrieval, what-if simulation, as-of temporal queries, drift detection, and SHA-256 hash-chained audit ledger) — **11 test files / 163 tests passed**.
- **Jira Forge App (`apps/jira` — `ari:cloud:ecosystem::app/54957888-22bd-49c0-aa68-194f7eb8ed9e`):**
  - Deployed to Forge `development` and installed on `one-atlas-sqpm.atlassian.net` (`Up-to-date`).
  - Includes a public `Product Overview` Landing Page (`LandingPage`), Dark & Light themed responsive Custom UI (`issue-panel` and `global-page`), optimistic-CAS Forge KVS storage, persisted multi-turn Rovo Investigations (`listInvestigations`, `createInvestigation`, `runInvestigationTurn`, `deleteInvestigation`), authenticated Jira `accountId` quorum approvals with no-self-approval enforcement, and **10 grounded Rovo Agent actions** (`ask-search`, `ask-decision`, `ask-ticket`, `ask-whatif`, `ask-impact`, `ask-pending`, `ask-preflight`, `ask-pr-diff`, `ask-evaluate-proposal`, `ask-exceptions`) — **6 test files / 94 tests passed**.
- **Bitbucket Companion Forge App (`apps/bitbucket` — `ari:cloud:ecosystem::app/a6e0b6a7-9c0d-46ea-801d-77a056bc288a`):**
  - Registered, validated via `forge lint`, and deployed to Forge `development`.
  - Implements `avi:bitbucket:created:pullrequest`, `avi:bitbucket:updated:pullrequest`, and non-blocking advisory `bitbucket:mergeCheck` (`on-code-pushed`) with transparent `analysisStatus` (`evaluated` | `failed` | `unavailable`) and `.archon-deciso/governance.json` SHA-256 verification — **1 test file / 5 integration tests passed** (live Bitbucket workspace installation awaits Bitbucket Cloud workspace authentication via `forge install --product bitbucket --site bitbucket.org/<workspace> -e development --confirm-scopes`).

---

## 🙌 Attribution & Credits

- **`@adrkit/core@0.20.1` & `@adrkit/evaluator@0.20.1` (`Apache-2.0`):** Direct npm dependencies powering Gate B Pass-0 proposal evaluation, typed `affects` schema alignment, and temporal validity windows (`NOTICE` preserved).
- **`precedent` (`MIT`):** Studied for conceptual ideas (issue warnings, workflow gate concepts, coding-agent preflight concepts); independently implemented from scratch.
- **`DecisionOS` (`MIT`):** Studied for governance lifecycle concepts (approval quorum, version diffs, review-due / drift telemetry); independently implemented on Atlassian Forge.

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

---

## Data modes and validation status

- **Connected Organisation** (default): real persisted decisions only, empty on first run, never falls back to sample data.
- **Demo Sandbox** (opt-in header switch): [SAMPLE] data in a separate keyspace.
- See [docs/validation/ENTERPRISE_READINESS.md](docs/validation/ENTERPRISE_READINESS.md) for measured test results (`276` tests passed), visual Check 2.C (`1440×900`/`820×1024`/`390×844`), live Jira & Rovo Chat Check 2.A (`one-atlas-sqpm.atlassian.net`, 25 projects / 20 issues synced, live `Archon-Deciso Agent`), and live Bitbucket PR Check 2.B (`one-atlas-sqpm/archon-pr-test` PR `#1` flagging `DEC-002` + updating the same comment in-place on second push, with unverified workspace custom-merge-check toggle noted honestly).
