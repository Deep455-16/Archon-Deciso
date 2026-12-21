<div align="center">

<img src="docs/archon-deciso-symbol.png" alt="Archon-Deciso symbol" width="150">

# Archon-Deciso

### Preserving engineering decisions. Preventing architectural conflicts.

**Investigate • Analyze • Decide**

Engineering decision intelligence for Jira, built on Atlassian Forge for **Codegeist 2026**.

<a href="https://youtu.be/1AqTb7Mu-CM"><img alt="Watch demo" src="https://img.shields.io/badge/%E2%96%B6_Watch_demo-FF0000?style=for-the-badge&logo=youtube&logoColor=white"></a>
<a href="#-try-archon-deciso"><img alt="Try Archon-Deciso" src="https://img.shields.io/badge/Try_Archon--Deciso-1868DB?style=for-the-badge&logo=atlassian&logoColor=white"></a>
<a href="https://github.com/Deep455-16/Archon-Deciso"><img alt="Source code" src="https://img.shields.io/badge/Source_code-181717?style=for-the-badge&logo=github&logoColor=white"></a>
<img alt="Codegeist 2026" src="https://img.shields.io/badge/Atlassian-Codegeist_2026-6554C0?style=for-the-badge">

<img alt="Atlassian Forge" src="https://img.shields.io/badge/Atlassian_Forge-0B1B3D?style=flat-square&logo=atlassian&logoColor=white">
<img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white">
<img alt="React" src="https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB">
<img alt="License" src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square">
<img alt="Tests" src="https://img.shields.io/badge/tests-299_passing-2EA44F?style=flat-square">

[Try it](#-try-archon-deciso) • [Screenshots](#%EF%B8%8F-screenshots) • [Problem](#-the-problem) • [Solution](#-the-solution) • [Features](#-features) • [Architecture](#%EF%B8%8F-architecture) • [Engine](#-inside-the-engine) • [Governance](#%EF%B8%8F-governance-model) • [Install](#-install-on-your-jira-site) • [Status](#-status)

</div>

---

> **Access.** Archon-Deciso runs *inside* Jira Cloud, so there is no standalone web demo to open. To use it you install it on a Jira site where you are an admin (steps [below](#-install-on-your-jira-site)). Watch the demo video above to see it without installing.

## 🚀 Try Archon-Deciso

Two ways to try it, both inside Atlassian Jira.

### ⭐ 1. Install Archon-Deciso

<a href="https://tinyurl.com/yc76k7mw"><img alt="Install Archon-Deciso" src="https://img.shields.io/badge/Install_Archon--Deciso-1868DB?style=for-the-badge&logo=atlassian&logoColor=white"></a>

Install Archon-Deciso on your own Atlassian Jira site and experience its decision intelligence and governance capabilities.

**Install link:** [https://tinyurl.com/yc76k7mw](https://tinyurl.com/yc76k7mw)

Once installed, choose **Apps → Archon-Deciso** in Jira and follow [Try the demo scenario](#try-the-demo-scenario). To build and deploy your own copy from source instead, see [Install on your Jira site](#-install-on-your-jira-site).

### 2. Open Live Demo

<a href="https://one-atlas-sqpm.atlassian.net/jira/apps/54957888-22bd-49c0-aa68-194f7eb8ed9e/9290c759-4064-4b28-a525-2c27dde31906"><img alt="Open Live Demo" src="https://img.shields.io/badge/Open_Live_Demo-0B1B3D?style=for-the-badge&logo=jira&logoColor=white"></a>

Explore the deployed Archon-Deciso development instance directly within Jira.

| Link | URL |
|---|---|
| **Full Jira URL** | [https://one-atlas-sqpm.atlassian.net/jira/apps/54957888-22bd-49c0-aa68-194f7eb8ed9e/9290c759-4064-4b28-a525-2c27dde31906](https://one-atlas-sqpm.atlassian.net/jira/apps/54957888-22bd-49c0-aa68-194f7eb8ed9e/9290c759-4064-4b28-a525-2c27dde31906) |
| **Short link (alternative)** | [https://tinyurl.com/5n8kw8za](https://tinyurl.com/5n8kw8za) |

> **Access requirements.** The live demo is a development instance that runs inside Jira. It is not a public standalone website. Atlassian authentication and appropriate Jira site and app permissions are required to open it.

## 📋 Product overview

Archon-Deciso is a decision intelligence layer for engineering teams. It keeps architectural decisions as **checkable rules** instead of prose in a wiki, and raises the relevant rule on the Jira ticket, or the pull request, that is about to break it.

It has three parts:

- **A decision engine** (`packages/engine`): a deterministic TypeScript package that evaluates changes against recorded decisions.
- **A Jira Forge app** (`apps/jira`): an issue panel, a global page and a Rovo agent with 10 actions.
- **A Bitbucket Forge app** (`apps/bitbucket`): an advisory pull request check.

## 🚨 The problem

Teams decide things like *“payment services must not add Redis”*, write it down, and forget it. Months later a ticket asks for exactly that.

The decision was not wrong and nobody ignored it on purpose. It was simply **somewhere else**: a wiki page, an old thread, or the memory of someone who has since moved teams.

| Symptom | What it costs |
|---|---|
| Decisions drift away from the code | The architecture slowly stops matching what was agreed |
| Teams repeat approaches that were already rejected | The same debate and the same rework |
| Jira tasks conflict with established constraints | The conflict is found in code review, after the work is done |
| Decisions disappear as people change teams | Nobody can say why a choice was made |
| Exceptions are agreed informally | Temporary shortcuts quietly become permanent |
| There is no trail of who decided what | Audits and onboarding depend on memory |

## 💡 The solution

**A recorded decision only protects you if it shows up when someone is about to break it.**

An Architecture Decision Record (ADR) explains *what* was decided and *why*, for people to read. Archon-Deciso keeps that explanation and adds typed **constraints** that software can evaluate.

| A written decision | The same decision in Archon-Deciso |
|---|---|
| Prose in a document | Statement and rationale, plus `forbid` or `require` constraints |
| Applies to “payment services” | Linked to named services and file paths |
| Silent about dependants | Follows the dependency graph to affected services |
| “Ask the architect” | Named approvers and recorded objections |
| Changed by editing the page | Lifecycle states, versions and an audit ledger |

## 🖼️ Screenshots

Captured from the running Forge UI and issue panel in a local test harness, using a Redis rule recorded for the demo (**not** a customer site). The harness runs the real resolvers and engine against an in-memory store and a stand-in for the Jira API, so these show the product's behaviour, not a live Atlassian installation.

<table>
  <tr>
    <td width="50%"><a href="docs/dashboard.png"><img src="docs/dashboard.png" alt="Archon-Deciso Decisions page listing two decisions with status, affected service and owner"></a><br><sub><b>Decision Registry.</b> Every rule with its status, the services and paths it covers, and its owner.</sub></td>
    <td width="50%"><a href="docs/decision-registry.png"><img src="docs/decision-registry.png" alt="Decision detail dialog showing the rule, rationale, constraint and approvals"></a><br><sub><b>Decision detail.</b> The rule in plain words, why it exists, the checkable constraint and who signed off.</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/conflict-detection.png"><img src="docs/conflict-detection.png" alt="Impact tab with dependency map and a change check that conflicts with DEC-001"></a><br><sub><b>Conflict detection.</b> A proposed change is checked against approved decisions and flagged with the decision it breaks.</sub></td>
    <td width="50%"><a href="docs/jira-integration.png"><img src="docs/jira-integration.png" alt="Jira issue panel showing a conflict with DEC-001 and a Request exception button"></a><br><sub><b>Jira issue panel.</b> The verdict and the cited decision appear on the ticket itself.</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/approval-workflow.png"><img src="docs/approval-workflow.png" alt="Approvals tab showing a decision waiting for the signed-in reviewer with Approve and Reject buttons"></a><br><sub><b>Approval workflow.</b> A named reviewer sees the proposal waiting for sign-off. Proposers cannot approve their own decision.</sub></td>
    <td width="50%"><a href="docs/decisions-history.png"><img src="docs/decisions-history.png" alt="Audit history table with SHA-256 hash chain entries"></a><br><sub><b>History and audit.</b> A SHA-256 hash-chained ledger of every proposal, approval and check.</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/rovo-agent.png"><img src="docs/rovo-agent.png" alt="Ask tab with a saved investigation returning a confirmed violation with cited decision"></a><br><sub><b>Ask tab.</b> Rule-based, cited answers from the same engine the Rovo agent uses. This is the in-app lookup, not a Rovo Chat session.</sub></td>
    <td width="50%"><a href="docs/bitbucket-pr-checks.png"><img src="docs/bitbucket-pr-checks.png" alt="Pull request diff check with merge-check output and generated pull request comment"></a><br><sub><b>Pull request diff check.</b> Paste a diff in Jira to preview the advisory result and the comment the Bitbucket check would post. The automatic check on real pull requests is a separate app.</sub></td>
  </tr>
</table>

## ✨ Features

Status key: ✅ implemented and covered by automated tests · 🟡 implemented, checked only manually or against mocks · 🗓️ planned.

| | Feature | What you get | Status |
|:-:|---|---|:-:|
| 📋 | **Decision Registry** | Propose, search, filter, approve, reject and object to decisions; download `.json`, `.txt` or `.docx` | ✅ |
| 🕘 | **History and audit** | Versions, and a SHA-256 hash-chained ledger of every action | ✅ |
| 🧠 | **Decision engine** | Deterministic verdicts from constraints, intent, graph walk and BM25 | ✅ |
| ⚠️ | **Conflict detection** | Gate A checks a ticket or change; Gate B checks a new decision against existing ones | ✅ |
| 🎫 | **Jira integration** | Issue panel with a plain-language verdict and the cited decision; project sync | 🟡 |
| 🤖 | **Rovo agent** | 10 read-only actions: search, decision detail, ticket check, what-if, impact, pending approvals, preflight, PR diff, proposal check, exceptions | 🟡 |
| ⚖️ | **Governance and approvals** | Quorum, no self-approval, objections, time-boxed exceptions, hourly expiry job | ✅ |
| 🔒 | **Restricted decisions** | Per-decision audience, enforced on every backend read | ✅ |
| 🕸️ | **Impact map and What-If** | Dependency graph, and re-evaluation of open work against a hypothetical change | ✅ |
| 🔀 | **Bitbucket PR check** | Advisory check of changed files and dependencies on real pull requests | 🟡 |
| 🏢 | **Per-site data isolation** | Data lives in Forge storage for your Jira installation | ✅ (platform) |

## 🏗️ Architecture

```mermaid
flowchart LR
    subgraph Atlassian["Atlassian Cloud"]
        J["Jira<br/>issue panel · global page"]
        R["Rovo agent<br/>10 actions"]
        BB["Bitbucket<br/>pull requests"]
    end
    subgraph Forge["Forge apps"]
        UI["React UI<br/>(Atlaskit)"]
        RES["Resolvers<br/>and Rovo actions"]
        BBA["Bitbucket app<br/>merge check"]
        TRG["Scheduled triggers<br/>drift · exception expiry"]
    end
    ENG["Decision engine<br/>(packages/engine)"]
    KVS[("Forge KVS<br/>decision snapshot")]

    J --> UI --> RES
    R --> RES
    RES --> ENG
    RES <--> KVS
    TRG --> RES
    BB --> BBA --> ENG
    BBA -. "reads snapshot or<br/>.archon-deciso/governance.json" .-> KVS
```

| Layer | Role |
|---|---|
| **Frontend** | React and Atlaskit, built with Vite, shown as a Jira global page and issue panel |
| **Resolvers** | Forge Resolver functions. They enforce who can read or change what, then call the engine |
| **Engine** | A pure TypeScript package. No network, no language model |
| **Persistence** | One JSON snapshot in `@forge/kvs`, written in chunks with a revision claim |
| **Rovo** | Agent actions that call the same engine, read-only |
| **Bitbucket** | A separate Forge app that comments on pull requests |

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## 🧭 How it works

| # | Step | State |
|--:|---|:-:|
| 1 | Capture a decision with its statement, rationale and approvers | ✅ |
| 2 | Store constraints (`forbid` or `require`) and the services and paths it covers | ✅ |
| 3 | Link it to engineering context through a service and dependency graph | ✅ |
| 4 | Evaluate Jira tickets, proposed changes and diffs against approved decisions | ✅ |
| 5 | Identify conflicts, with a confidence level | ✅ |
| 6 | Explain the finding: decision ID, quoted rule, graph path and a suggested fix | ✅ |
| 7 | Support review: approval, objection, time-boxed exceptions | ✅ |
| 8 | Preserve history in a hash-chained ledger | ✅ |
| – | Enforcement on pull requests, live | 🟡 advisory only, manually checked |

### The two gates

| | Gate A: change gate | Gate B: decision gate |
|---|---|---|
| **Question** | Does this *change* break a decision? | Does this *new decision* clash with an existing one? |
| **Input** | Jira ticket or code diff | Proposed decision |
| **Output** | Verdict, evidence and recommendation | Contradictions, escalation reasons and who to route to |
| **Authority** | Advisory | Never approves anything |

### Design principles

1. **Deterministic first.** The same input, data and timestamp give the same verdict.
2. **Every verdict is explained.** It carries a decision ID, a quote and, where one exists, a graph path.
3. **Humans approve.** The Rovo agent's actions are read-only.
4. **Silence is not approval.** If no decision applies, the answer is `NOT_GOVERNED`, not `ALIGNED`.

## 🔬 Inside the engine

No language model decides a verdict.

```mermaid
flowchart TD
    S["Ticket or diff"] --> X["1. Extract<br/>files · dependencies · @adr markers"]
    X --> R["2. Resolve targets<br/>services · paths · packages"]
    R --> G["3. Walk the graph<br/>up to 3 hops"]
    G --> C["4. Evaluate constraints<br/>polarity × intent"]
    C --> B["5. Search by relevance<br/>BM25 safety net"]
    B --> V["6. Verdict<br/>with evidence"]
    V --> H["7. Apply exceptions<br/>and human overrides"]
```

| Verdict | Meaning |
|---|---|
| 🔴 `CONFIRMED_VIOLATION` | A deterministic rule is broken |
| 🟠 `POTENTIAL_CONFLICT` | A human should look |
| 🟢 `ALIGNED` | Consistent with the decision |
| ⚪ `NOT_GOVERNED` | No recorded decision applies |

### Direction matters

Mentioning Redis is not the same as adding it. The engine reads the **intent** near each term and combines it with the rule.

| Intent | `forbid` rule | `require` rule |
|---|---|---|
| **Introduce** | 🔴 Violation | 🟢 Aligned |
| **Remove** | 🟢 Aligned | 🔴 Violation |
| **Modify** | 🟠 Human check | 🟢 Aligned |
| **Mention only** | 🟠 Human check | 🟢 Aligned |

A 🔴 verdict also needs the change to hit the governed target **directly**. If it is only reached through dependencies, it becomes 🟠.

Results from the bundled sample data (a rule forbidding Redis in the payment service):

| Ticket title | Verdict | Why |
|---|---|---|
| Introduce Redis caching into the payment processing service | 🔴 | Direct breach |
| Remove Redis from the payment processing service | 🟢 | Moves in the direction the rule wants |
| Upgrade Redis in the payment processing service | 🟠 | A modification needs a human |
| Introduce Redis caching into the checkout payment orchestrator | 🟠 | Reached through a dependency |
| Change the button colour on the marketing page | ⚪ | No decision applies |

### The relationship graph

The graph links services, packages and decisions with `depends_on`, `owns`, `deployed_with` and `governed_by` edges, so an indirect impact is shown as a readable path:

```text
checkout-payment-orchestrator —depends_on→ payment-processing-service —governed_by→ DEC-002
```

<details>
<summary><b>How much should you trust a finding?</b></summary>

<br>

| Confidence | Where it comes from |
|---|---|
| `deterministic` | A constraint matched on a direct target |
| `structural` | Reached through the graph, an ambiguous intent or an explicit reference |
| `retrieval` | Only text relevance matched, so please verify |

**BM25** is a classic ranking formula that scores how relevant a decision's text is to a ticket. Here it is only a safety net: a strong text match can raise 🟠 for review, but never 🔴.

Reversed, superseded and archived decisions are not enforced. Relevant ones still appear as **graveyard notices**, so a team does not unknowingly re-propose a rejected idea.

</details>

## ⚖️ Governance model

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Draft
    Draft --> Proposed
    Proposed --> InReview: review
    InReview --> Approved: quorum met
    InReview --> Reversed: rejected
    Approved --> Superseded: replaced
    Approved --> Reversed
    state "In Review" as InReview
```

Only **Approved** decisions are enforced.

| Safeguard | How it works |
|---|---|
| **Quorum** | One-way-door, cross-team and organisation-wide decisions need at least 2 approvals; others at least 1 |
| **No self-approval** | An owner or proposer cannot approve their own decision |
| **Objections** | An unresolved objection blocks ratification. Only approvers, deciders, consulted people and admins can object |
| **Exceptions** | Requested with a reason for 1 to 365 days, then approved by a different, authorised person |
| **Expiry** | An expired exception stops counting at the next check. An hourly job marks it expired and audits it |
| **Visibility** | A decision can name who may see it. Owner, proposer, approvers and site admins always can. Enforced in the backend on every read |
| **What-if** | Re-evaluates open work against a hypothetical change without saving it |
| **Audit** | Each entry stores the previous entry's SHA-256 hash, so edits are detectable (not prevented) |

## 🧩 Use cases

Illustrative scenarios, not customer stories.

| Scenario | Decision | What Archon-Deciso does |
|---|---|---|
| **Authentication** | “All services authenticate through the central identity provider” | Flags a ticket that adds a local password table |
| **Database migration** | “Payments data stays on PostgreSQL” | Flags a pull request adding a MongoDB driver |
| **API versioning** | “Public endpoints are versioned in the URL” | Raises a ticket that adds an unversioned route for review |
| **Microservices** | “Checkout may only call payments through its public API” | Follows the dependency path when a downstream service changes |
| **Security** | “Secrets come from the secret manager, never environment files” | Cites the rule on a ticket that proposes `.env` secrets |
| **Cloud and infrastructure** | “Production workloads run in approved regions only” | Shows which open tickets change verdict if the rule is relaxed (What-If) |

## 🛠️ Technology stack

| Area | Technology |
|---|---|
| **Frontend** | React, Atlaskit (Design System), `@xyflow/react` for the dependency map, Vite |
| **Backend** | Atlassian Forge (`nodejs22.x`), `@forge/resolver`, `@forge/api`, `@forge/events` |
| **Decision engine** | TypeScript; deterministic rules, graph traversal, BM25 retrieval, `@adrkit/core` and `@adrkit/evaluator`, `semver` |
| **Persistence** | `@forge/kvs` (JSON snapshot in chunks) |
| **Atlassian integration** | Jira issue panel and global page, Rovo agent and actions, Bitbucket merge check, scheduled triggers |
| **Exports** | `docx` for Word downloads |
| **Testing** | Vitest, Testing Library, jsdom |
| **Build and quality** | npm workspaces, TypeScript, ESLint, esbuild, Vite |

## 🚀 Install on your Jira site

To install without building anything, use the install link in [Try Archon-Deciso](#-try-archon-deciso). To build and install your own copy from source instead:

### Requirements

- [Node.js 24 or later](https://nodejs.org/) and [Git](https://git-scm.com/downloads)
- A Jira Cloud site where you are an admin (Rovo features need Rovo enabled)
- An [Atlassian API token](https://id.atlassian.com/manage-profile/security/api-tokens) for the Forge CLI

### 1. Download

```bash
git clone https://github.com/Deep455-16/Archon-Deciso.git
cd Archon-Deciso
```

### 2. Install and verify

```bash
node --version              # must be v24 or later
npm install -g @forge/cli
npm install
npm run build
npm test
```

### 3. Deploy to your Jira site

```bash
forge login
cd apps/jira
forge register              # creates your own app ID in manifest.yml
forge deploy -e development
forge install -e development --product jira --site YOUR-SITE.atlassian.net
```

### 4. Open it

In Jira, choose **Apps → Archon-Deciso**, or open any issue to see the panel.

After later changes, run `npm run build` from the project root, then `forge deploy -e development` from `apps/jira`. If permissions changed, also run `forge install --upgrade`.

No environment variables or secrets are needed in the repository. Forge handles authentication to Atlassian.

### Try the demo scenario

Clearly marked `[SAMPLE]` decisions live in a separate **Demo Sandbox**, so they never mix with your real data.

1. Open **Apps → Archon-Deciso** and choose **Try with sample data**.
2. Read **DEC-002** under Decisions.
3. In **Impact**, check the sample payment tickets and explore the dependency map.
4. Run a what-if for removing DEC-002.

The issue panel and Rovo agent use your real workspace. To try them, first record and approve your own rule, then open a ticket that breaks it.

### Using the app

| Where | What to do |
|---|---|
| **Issue panel** | Open a ticket to see its verdict, the cited decision and the next action |
| **Decisions** | Browse, search and filter decisions; create rules (optionally restricted); download `.json` / `.txt` / `.docx` |
| **Approvals** | Approve or reject pending decisions and exceptions (no self-approval) |
| **Impact** | Explore the dependency map, test hypothetical changes, run Jira issue and pull request diff checks |
| **Follow-ups** | Review unreviewed changes, manage temporary exceptions, inspect the audit history |
| **Ask** | Rule-based lookups, or open Rovo Chat. Saved investigations are private to their creator |
| **About** | Problem overview, workflow, verdict meanings and limitations |

Questions for the Rovo agent: “Search decisions about Redis.” · “Show me DEC-002.” · “Check ticket ABC-123 against our decisions.” · “What would change if DEC-002 were removed?”

## 📁 Project structure

```text
.
├── packages/
│   └── engine/              Pure TypeScript decision engine
│       └── src/             adrkit · audit · classify · extract · governance · graph
│                            model · pr · retrieval · rules · sample · store
│                            temporal · tools · whatif
├── apps/
│   ├── jira/                Forge app: issue panel, global page, Rovo agent
│   │   ├── manifest.yml
│   │   └── src/             resolvers · rovo · ui · hooks
│   └── bitbucket/           Forge app: advisory pull request check
├── docs/                    Architecture, verification, traceability, enterprise readiness
├── SECURITY.md
└── NOTICE
```

## 🧪 Testing and quality

```bash
npm test            # all workspaces
npm run typecheck
npm run build
```

Last run on 18 Dec 2026, in a clean checkout with Node 24:

| Package | Tests |
|---|---|
| Engine | 176 passing |
| Jira app | 117 passing |
| Bitbucket app | 6 passing |
| **Total** | **299 passing**, typecheck clean, both UIs build |

Automated tests use mocked Atlassian APIs. They do not replace end-to-end checks on a live Atlassian site. Re-run `npm test` yourself to confirm the current numbers.

## 🔐 Security and enterprise readiness

| Area | What is in place |
|---|---|
| **Tenant isolation** | Forge storage is scoped to each Jira installation, so another company's site never sees your data |
| **Authorization** | Backend checks on approving, objecting, requesting and approving exceptions. No self-approval. Visibility is checked on every read |
| **Data integrity** | Chunked storage with a revision claim, so concurrent writes do not silently overwrite each other |
| **Auditability** | SHA-256 hash-chained ledger; tampering is detectable |
| **Permissions** | Rovo actions are read-only. The one-step exception grant is disabled |
| **Privacy** | See [PRIVACY.md](PRIVACY.md) and [SECURITY.md](SECURITY.md) |

**Not claimed:** visibility follows account IDs you choose, **not** Jira project or issue permissions. This project has not had an external security audit and has not been used by a real team. Please do not rely on it for real access control or compliance yet.

## 🚧 Limitations

- Checks are **advisory**. Nothing blocks a ticket change or a merge.
- Ticket text is read with fixed language patterns, so unusual phrasing can be missed. A ticket that says “payment service” may not match a service named `payment-processing-service`.
- Only recorded decisions are checked. `NOT_GOVERNED` does not mean “safe”.
- A decision with no audience is readable by everyone who can open the app on your Jira site.
- A restricted decision is hidden from reads and from the Bitbucket snapshot export, so the pull request check will not enforce it.
- The proposer picks the approvers. There is no administrator-managed approver list yet, and ticket evaluation, context sync and what-if are not role-gated.
- Live Rovo chat, the Bitbucket check and the hourly expiry job were not covered by automated end-to-end tests and have been checked only manually by the author.

## 🛣️ Roadmap

**Done**
- [x] Decision engine with intent, graph walk and BM25
- [x] Jira issue panel, global page and 10 Rovo actions
- [x] Approval quorum, no self-approval, objections and time-boxed exceptions
- [x] Per-decision visibility, enforced in the backend
- [x] Scheduled exception-expiry job
- [x] Bitbucket advisory pull request check (deployed to a development repository)

**Next**
- [ ] Respect each viewer's Jira project and ticket permissions for stored results
- [ ] Administrator-managed approver list and roles on the remaining open resolvers
- [ ] Automated end-to-end tests against a live Atlassian site

**Later**
- [ ] Trial with a real team
- [ ] Optional blocking mode for pull request checks

## ❓ FAQ

**Does AI decide the verdict?** No. The engine applies rules; Rovo helps you search and understand the results.

**Does it block merges or ticket changes?** No. It is advisory.

**Why not just use a wiki of ADRs?** A wiki waits to be read. Archon-Deciso raises the relevant decision on the ticket itself.

**Who can see a decision?** Everyone on your Jira site, unless you turn on *Restrict who can see this decision* and pick an audience. Owner, proposer, approvers and site admins always keep access.

**What if the rule is wrong for one case?** Request a time-limited exception, or propose a replacement decision.

**Is the sample data real?** No. It is marked `[SAMPLE]`.

## 🛠️ Troubleshooting

| Problem | What to try |
|---|---|
| Panel is blank | Run `npm run build` from the root, redeploy and hard-refresh |
| Changes do not appear | Check that the deploy ended with a success message |
| Permission errors after an update | Run `forge install --upgrade` |
| Rovo agent is missing | Confirm Rovo is enabled for your site |
| Backend errors | Run `forge logs -e development --since 15m` |

## 📚 Documentation

[Architecture](docs/ARCHITECTURE.md) · [Security](SECURITY.md) · [Privacy](PRIVACY.md) · [Verification notes](docs/VERIFICATION.md) · [Enterprise readiness](docs/validation/ENTERPRISE_READINESS.md) · [Third-party notices](docs/THIRD_PARTY.md)

## 🤝 Contributing

Contributions are welcome.

1. Open an issue describing the bug or idea before large changes.
2. Fork the repository and create a branch from `main`.
3. Keep changes focused. Add or update tests with the code.
4. Run `npm run typecheck` and `npm test` and make sure both pass.
5. Open a pull request that explains what changed and why.

Please never commit credentials, API tokens or `.env` files.

## 📄 License

The packages in this repository declare **Apache-2.0** in their `package.json` files. See [NOTICE](NOTICE) and [docs/THIRD_PARTY.md](docs/THIRD_PARTY.md) for third-party notices.

## 📬 Contact and acknowledgements

Built by [Deep Mundra](https://github.com/Deep455-16) for Atlassian Codegeist 2026. Questions and bug reports are welcome as [GitHub issues](https://github.com/Deep455-16/Archon-Deciso/issues).

Built on [Atlassian Forge](https://developer.atlassian.com/platform/forge/), [Rovo](https://www.atlassian.com/software/rovo), the [Atlassian Design System](https://atlassian.design/), [React Flow](https://reactflow.dev/) and [adrkit](https://www.npmjs.com/package/@adrkit/core).

---

<div align="center">

**Architecture shouldn’t just be documented. It should be checked.**

</div>
