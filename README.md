<div align="center">

<img src="docs/archon-deciso-symbol.png" alt="Archon-Deciso symbol" width="168">

# Archon-Deciso

### Your architecture has rules. Your changes should know them.

**Investigate • Analyze • Decide**

Engineering decision intelligence for Jira, built on Atlassian Forge for **Codegeist 2026**.

<img alt="Atlassian Forge" src="https://img.shields.io/badge/Atlassian_Forge-1868DB?style=for-the-badge&logo=atlassian&logoColor=white">
<img alt="Rovo" src="https://img.shields.io/badge/Rovo_Agent-6554C0?style=for-the-badge">
<img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white">
<img alt="React" src="https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB">
<img alt="Tests" src="https://img.shields.io/badge/tests-315_passing-2EA44F?style=for-the-badge">

[Problem](#-the-problem) • [Idea](#-the-idea) • [Features](#-features) • [How it works](#-how-it-works) • [Inside the engine](#-inside-the-engine) • [Governance](#%EF%B8%8F-governance-model) • [Quick start](#-quick-start) • [Status](#-status)

</div>

---

## 🚨 The problem

Teams decide things like *“payment services must not add Redis”*, write it down, and forget it. Months later a ticket asks for exactly that.

The decision was not wrong and nobody ignored it on purpose. It was simply **somewhere else**: a wiki page, an old thread, or the memory of someone who has since moved teams. This leads to familiar costs:

| Symptom | What it costs |
|---|---|
| The rule is found during code review | Work is redone after it was already built |
| The rule is never found | The architecture drifts away from what was agreed |
| Nobody knows why the rule exists | The same debate happens again |
| Exceptions are agreed informally | Temporary shortcuts quietly become permanent |

**Archon-Deciso turns decisions into checkable constraints and raises them on the work itself.**

## 💡 The idea

**A recorded decision only protects you if it shows up when someone is about to break it.**

An Architecture Decision Record (ADR) explains *what* was decided and *why*. It is written for people to read, so it depends on someone remembering to read it. Archon-Deciso keeps the human explanation and adds typed **constraints** that software can evaluate:

| A written decision | The same decision in Archon-Deciso |
|---|---|
| Prose in a document | Statement and rationale, plus `forbid` or `require` constraints |
| Applies to “payment services” | Linked to named services and file paths |
| Silent about dependants | Follows the dependency graph to affected services |
| “Ask the architect” | Named approvers and recorded objections |
| Changed by editing the page | Lifecycle states, versions and an audit ledger |

### Who benefits

- **Developers** see the rule on the ticket, before writing code.
- **Tech leads** stop repeating the same review comments.
- **Teams** keep a traceable record of who decided, who made an exception and why.

## ✨ Features

| | Feature | What you get |
|:-:|---|---|
| 🎫 | **Issue panel (Gate A)** | Checks a Jira ticket against recorded decisions and cites the decision ID |
| 📋 | **Decision Registry** | Propose, approve and object to decisions |
| 🕸️ | **Impact Cartographer** | Relationship graph of services, dependencies and decisions |
| 🔮 | **What-If Studio** | See which tickets change verdict if a decision changes |
| ⏱️ | **Exceptions & Audit** | Time-boxed exceptions, an hourly job that expires them and a SHA-256 hash-chained ledger |
| 🔒 | **Restricted decisions** | Limit who can see a decision. Checks still enforce it; others see only that a restricted decision applies |
| ⚠️ | **Drift detection** | Surfaces completed work with unresolved governance gaps |
| 🤖 | **Rovo agent** | Search decisions, check tickets, explore impact and list pending approvals |
| 🔀 | **Bitbucket PR check** | Advisory check of changed files and dependencies |

## 🧭 How it works

```mermaid
flowchart LR
    T["Jira ticket"] --> A["Gate A<br/>change check"]
    P["Proposed decision"] --> B["Gate B<br/>decision check"]
    A --> E["Decision engine<br/>rules · graph · BM25"]
    B --> E
    E --> S[("Forge storage")]
    E --> UI["Issue panel and<br/>global page"]
    E --> R["Rovo agent"]
```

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

The engine is a standalone TypeScript package in `packages/engine`. No language model decides a verdict.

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

### Verdicts

| Verdict | Meaning |
|---|---|
| 🔴 `CONFIRMED_VIOLATION` | A deterministic rule is broken |
| 🟠 `POTENTIAL_CONFLICT` | A human should look |
| 🟢 `ALIGNED` | Consistent with the decision |
| ⚪ `NOT_GOVERNED` | No recorded decision applies |

### Direction matters

Mentioning Redis is not the same as adding it. The engine reads the **intent** near each term (introduce, remove, modify or just mention) and combines it with the rule.

| Intent | `forbid` rule | `require` rule |
|---|---|---|
| **Introduce** | 🔴 Violation | 🟢 Aligned |
| **Remove** | 🟢 Aligned | 🔴 Violation |
| **Modify** | 🟠 Human check | 🟢 Aligned |
| **Mention only** | 🟠 Human check | 🟢 Aligned |

A 🔴 verdict also needs the change to hit the governed target **directly**. If it is only reached through dependencies, it becomes 🟠.

These results come from running the engine on the bundled sample data:

| Ticket title | Verdict | Why |
|---|---|---|
| Introduce Redis caching into the payment processing service | 🔴 | Direct breach of DEC-002 |
| Remove Redis from the payment processing service | 🟢 | Moves in the direction DEC-002 wants |
| Upgrade Redis in the payment processing service | 🟠 | A modification needs a human |
| Introduce Redis caching into the checkout payment orchestrator | 🟠 | Reached through a dependency |
| Change the button colour on the marketing page | ⚪ | No decision applies |

### The relationship graph

Decisions rarely stop at one service. The graph links services, packages and decisions with `depends_on`, `owns`, `deployed_with` and `governed_by` edges, so an indirect impact can be shown as a readable path:

```text
checkout-payment-orchestrator —depends_on→ payment-processing-service —governed_by→ DEC-002
```

Each `governed_by` link controls how far it spreads: `self`, `dependents`, `dependencies` or `both`.

<details>
<summary><b>How much should you trust a finding?</b></summary>

<br>

| Confidence | Where it comes from |
|---|---|
| `deterministic` | A constraint matched on a direct target |
| `structural` | Reached through the graph, an ambiguous intent or an explicit reference |
| `retrieval` | Only text relevance matched, so please verify |

**BM25** is a classic ranking formula that scores how relevant a decision's text is to a ticket, giving more weight to rare words. Here it is only a safety net: a strong text match can raise 🟠 for review, but never 🔴.

Reversed, superseded and archived decisions are not enforced. Relevant ones still appear as **graveyard notices**, so a team does not unknowingly re-propose a rejected idea.

</details>

## ⚖️ Governance model

A rule nobody can challenge goes stale. A rule anybody can bypass is not a rule.

### Decision lifecycle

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

Only **Approved** decisions are enforced. Any state can end in an archive.

| Safeguard | How it works |
|---|---|
| **Quorum** | One-way-door, cross-team and organisation-wide decisions need at least 2 approvals; others at least 1 |
| **No self-approval** | An owner or proposer cannot approve their own decision |
| **Objections** | An unresolved objection blocks ratification |
| **Exceptions** | Requested with a reason for 1 to 365 days, then approved by a different, authorised person |
| **Expiry** | An expired exception stops counting at the next check, and an hourly job marks it expired, audits it and re-checks the ticket |
| **Objections** | Only approvers, deciders, consulted people and admins can object, so an unrelated user cannot stall a decision |
| **Visibility** | A decision can name who may see it. Owner, proposer, approvers and site admins always can. Enforced in the backend on every read |
| **What-if** | Re-evaluates open work against a hypothetical change without saving it |
| **Audit** | Each entry stores the previous entry's SHA-256 hash, so edits are detectable (not prevented) |

## 📸 Product screenshots

Captured from live `development` deployments on Jira Cloud (`one-atlas-sqpm.atlassian.net`) and Bitbucket Cloud (`one-atlas-sqpm/archon-pr-test`). Demo screenshots are labelled `[SAMPLE]`.

| Jira Issue Panel (Gate A) | Decisions Tab (Light, `[SAMPLE]`) |
|---|---|
| ![Jira Issue Panel](docs/screenshots/jira-issue-panel.png) | ![Decisions Tab](docs/screenshots/jira-decisions-light.png) |

| Dependency Map & Impact (Dark, `[SAMPLE]`) | Bitbucket PR Advisory Check (Live PR #1) |
|---|---|
| ![Dependency Map and Impact](docs/screenshots/jira-impact-dark.png) | ![Bitbucket PR Check](docs/screenshots/bitbucket-pr-check.png) |

## 🎬 Demo video & judge evaluation

- **YouTube demo video:** _Pending final recording/upload by author before Devpost submission (no placeholder URL fabricated)._
- **Forge distribution / installation link:** _Not yet published to a production Forge distribution link. Both apps are currently deployed in `development` only (`apps/jira`: `54957888-22bd-49c0-aa68-194f7eb8ed9e`, `apps/bitbucket`: `a6e0b6a7-9c0d-46ea-801d-77a056bc288a`). Production deployment and Developer Console sharing link generation await author approval._

### 3-minute judge testing walkthrough

1. **Instant Demo Sandbox (no Jira setup required):** Open **Apps → Archon-Deciso**, click **Try with sample data**, inspect **DEC-002** in **Decisions**, explore the **Impact** dependency map and run a What-If simulation removing `DEC-002`.
2. **Real Connected Governance:** Return to live data, click **Create decision**, pick real Jira users as owner and required approvers (2 distinct non-owner/non-proposer approvers required for hard-to-undo / cross-team / org-wide rules), then approve from the reviewer accounts under **Approvals**.
3. **Jira Sync & Issue Panel:** Use **More → Sync Jira projects** to pull accessible projects/components/links into the org graph (with JQL keyword quoting and explicit Jira error diagnostics), then open any issue to view Gate A findings.
4. **Rovo & Bitbucket Advisory Check:** Click **Ask → Open in Rovo** to query the 10 read-only (`GET`) Rovo actions; use **More → Export for Bitbucket** (`.json` checksummed bundle) to commit `.archon-deciso/governance.json` to a Bitbucket repo for advisory PR comments.

## 🎬 Try the demo scenario

Clearly marked `[SAMPLE]` decisions live in a separate **Demo Sandbox**, so they never mix with your real data.

1. Open **Apps → Archon-Deciso** and choose **Try with sample data**.
2. Read **DEC-002** under Decisions.
3. In **Impact**, check the sample payment tickets and explore the dependency map.
4. Run a what-if for removing DEC-002.

The issue panel and Rovo agent use your real workspace. To try them, first record and approve your own rule, then open a ticket that breaks it.

## 🚀 Quick start

### Requirements

- [Node.js 22 LTS or 24 LTS](https://nodejs.org/) and [Git](https://git-scm.com/downloads) (Forge Cloud runtime targets `nodejs22.x`)
- A Jira Cloud site where you are an admin (Rovo features need Rovo enabled)
- An [Atlassian API token](https://id.atlassian.com/manage-profile/security/api-tokens) for the Forge CLI

### 1. Download

```bash
git clone https://github.com/Deep455-16/Archon-Deciso.git
cd Archon-Deciso
```

No Git? Use **Code → Download ZIP** on GitHub, unzip it and open a terminal in that folder.

### 2. Install and verify

```bash
node --version              # v22 or later (Forge runtime: nodejs22.x)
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

## 🖥️ Using the app

| Where | What to do |
|---|---|
| **Issue panel** | Open a ticket to see its plain-language verdict, cited decision, next action, and collapsed details |
| **Decisions** | Browse decisions, search/filter, create new rules (with Jira user pickers, an optional **Restrict who can see this decision** setting and `[DEMO]` templates), or download `.json` / `.txt` / `.docx` |
| **Approvals** | Review and approve or reject pending decisions and temporary exceptions (no self-approval) |
| **Impact** | Explore the dependency map, test hypothetical changes, or run Jira issue & pull request diff checks |
| **Follow-ups** | Review unreviewed changes to covered services, manage temporary exceptions, and inspect the audit history |
| **Ask** | Run rule-based lookups or open Atlassian Rovo Chat with 10 grounded actions. Saved investigations are private to the person who ran them |
| **About** | Read the problem overview, 3-step workflow, verdict meanings, and current limitations |

### Questions to ask the Rovo agent

- “Search decisions about Redis.”
- “Show me DEC-002.”
- “Check ticket ABC-123 against our decisions.” (use your own ticket key)
- “What would change if DEC-002 were removed?”

## 🧪 Testing

```bash
npm test          # all workspaces
npm run typecheck
npm run lint
npm run build
```

## 🛠️ Troubleshooting

| Problem | What to try |
|---|---|
| Panel is blank | Run `npm run build` from the root, redeploy and hard-refresh |
| Changes do not appear | Check that the deploy ended with a success message |
| Permission errors after an update | Run `forge install --upgrade` |
| Drift Dashboard is empty | It needs completed work that has been checked and has a gap |
| Rovo agent is missing | Confirm Rovo is enabled for your site |
| Backend errors | Run `forge logs -e development --since 15m` |

## 🚧 Limitations

- Checks are **advisory**. Nothing blocks a ticket change or a merge.
- Ticket text is read with fixed language patterns, so unusual phrasing can be missed.
- Only recorded decisions are checked. `NOT_GOVERNED` does not mean “safe”.
- **Visibility is opt-in, per decision.** A decision with no audience is readable by everyone who can open the app on your Jira site. Data is stored per Jira installation, so another company's installation cannot see it.
- Visibility follows account IDs you choose, **not** Jira project or issue permissions, so stored ticket results can still show ticket content to someone who cannot open the ticket.
- A restricted decision is hidden from reads and from the Bitbucket snapshot export (so the pull request check will not enforce it). Someone who runs a change check it governs is told that “a restricted decision applies”.
- The proposer picks the approvers. There is no administrator-managed approver list yet, and ticket evaluation, context sync and what-if are not role-gated.
- The `decisionDriftCheckTrigger` (`avi:jira:created:issue`, `avi:jira:updated:issue`) is wired as a read-only diagnostic lookup over already-synced KVS subjects; it intentionally performs no `asApp()` Jira REST calls and writes nothing to KVS.
- Automated tests use mocked Atlassian APIs. Live multi-action Rovo chat orchestration, Bitbucket `bitbucket:mergeCheck` (requires workspace Custom merge checks toggle), desktop Safari downloads, the hourly expiry job, and a two-account live approval ceremony are not covered by automated end-to-end tests against a live Atlassian site.
- It has not been used by a real team yet. Do not rely on the project for real access control or compliance yet. See [SECURITY.md](SECURITY.md).

## 🛣️ Roadmap

- [x] Restrict who can approve exceptions
- [x] Disable the one-step exception grant (it trusted a client-supplied requester)
- [x] Per-decision visibility, enforced in the backend
- [x] Only stakeholders can object; saved investigations are private
- [x] Scheduled exception-expiry job
- [x] Register, deploy and try the Bitbucket pull request check on a development repository
- [ ] Respect each viewer’s Jira project and ticket permissions for stored results
- [ ] Administrator-managed approver list and roles on the remaining open resolvers
- [ ] Automated end-to-end tests against a live Atlassian site
- [ ] Trial with a real team

## ❓ FAQ

**Does AI decide the verdict?** No. The engine applies rules; Rovo helps you search and understand the results.

**Does it block merges or ticket changes?** No. It is advisory.

**Why not just use a wiki of ADRs?** A wiki waits to be read. Archon-Deciso raises the relevant decision on the ticket itself.

**Who can see a decision?** Everyone on your Jira site, unless you turn on *Restrict who can see this decision* and pick an audience. Owner, proposer, approvers and site admins always keep access. Another company's Jira site never sees your data.

**What if the rule is wrong for one case?** Request a time-limited exception, or propose a replacement decision.

**Is the sample data real?** No. It is marked `[SAMPLE]`.

## 📖 Glossary

| Term | Meaning |
|---|---|
| **ADR** | Architecture Decision Record: what was decided and why |
| **Constraint** | A checkable `forbid` or `require` rule inside a decision |
| **Blast radius** | How widely a decision or change reaches |
| **One-way door** | A choice that is hard to reverse |
| **Quorum** | The minimum number of approvals |
| **Drift** | Completed work that left a governance gap |

## 📚 Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Security policy and known limitations](SECURITY.md)
- [Verification notes](docs/VERIFICATION.md)
- [Enterprise readiness & live validation](docs/validation/ENTERPRISE_READINESS.md)
- [Third-party notices](docs/THIRD_PARTY.md)

## 🗂️ Project layout

```text
packages/engine    Pure TypeScript decision engine
apps/jira          Forge app: issue panel, global page, Rovo agent
apps/bitbucket     Pull request advisory check
docs               Architecture, verification and traceability notes
```

## 📌 Status

| Area | State |
|---|---|
| Engine | ✅ 176 tests passing |
| Jira app | ✅ 133 tests passing, running on a development site (native Atlassian Design System UI, 10 read-only Rovo actions, `.json`/`.txt`/`.docx` exports; remediation branch `fix/pre-hackathon-remediation` not yet redeployed) |
| Bitbucket PR check | ✅ 6 tests passing (mocked Bitbucket API); registered and deployed to a development repository, advisory comment verified on PR `#1` (`bitbucket:mergeCheck` requires Custom merge checks admin toggle) |

Automated tests use mocked Atlassian APIs and do not replace end-to-end checks on a live Atlassian site.

---

<div align="center">

**Architecture shouldn’t just be documented. It should be checked.**

Built by [Deep Mundra](https://github.com/Deep455-16)

</div>
