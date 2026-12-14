<div align="center">

# ⚡ Archon-Deciso

### Your architecture has rules. Your changes should know them.

Engineering decision intelligence for Jira, built on Atlassian Forge for **Codegeist 2026**.

<img alt="Atlassian Forge" src="https://img.shields.io/badge/Atlassian_Forge-1868DB?style=for-the-badge&logo=atlassian&logoColor=white">
<img alt="Rovo" src="https://img.shields.io/badge/Rovo_Agent-6554C0?style=for-the-badge">
<img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white">
<img alt="React" src="https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB">
<img alt="Tests" src="https://img.shields.io/badge/tests-279_passing-2EA44F?style=for-the-badge">

[The problem](#-the-problem) • [Features](#-features) • [How it works](#-how-it-works) • [Using it](#%EF%B8%8F-using-the-app) • [Quick start](#-quick-start) • [Status](#-status) • [Architecture](docs/ARCHITECTURE.md) • [Security](SECURITY.md)

</div>

---

## 🚨 The problem

Teams decide things like *“payment services must not add Redis”*, write it down, and forget it. Months later a ticket asks for exactly that.

**Archon-Deciso turns decisions into checkable constraints and raises them on the work itself.**

## 💡 Why it matters

**A recorded decision only protects you if it shows up when someone is about to break it.**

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
| ⏱️ | **Exceptions & Audit** | Time-boxed exceptions and a SHA-256 hash-chained ledger |
| ⚠️ | **Drift detection** | Surfaces completed work with unresolved governance gaps |
| 🤖 | **Rovo agent** | Search decisions, check tickets, explore impact and list pending approvals |

### Verdicts

| Verdict | Meaning |
|---|---|
| 🔴 `CONFIRMED_VIOLATION` | A deterministic rule is broken |
| 🟠 `POTENTIAL_CONFLICT` | A human should look |
| 🟢 `ALIGNED` | Consistent with the decision |
| ⚪ `NOT_GOVERNED` | No recorded decision applies |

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

**Design principles:** deterministic first, every verdict explained, humans approve, and the Rovo agent cannot approve anything.

### System map

<a href="docs/architecture-diagram.png"><img src="docs/architecture-diagram.png" alt="Archon-Deciso system map: Jira screens, Forge backend, Rovo and Bitbucket integrations, and the decision engine"></a>

<sub>Generated with <a href="https://gitdiagram.com">GitDiagram</a> as an overview. Click to enlarge. Both Jira and Bitbucket apps run in development (advisory mode).</sub>

## 🎬 Try the demo scenario

The app loads clearly marked `[SAMPLE]` decisions on first use.

1. Create a ticket: **“Introduce Redis caching into the payment processing service”**.
2. Open it and check the panel against **DEC-002**.
3. Ask the **Archon-Deciso Agent** in Rovo to check the same ticket.
4. Run a what-if for removing DEC-002.

## 🚀 Quick start

### Requirements

- [Node.js 24 or later](https://nodejs.org/) and [Git](https://git-scm.com/downloads)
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

## 🖥️ Using the app

| Where | What to do |
|---|---|
| **Issue panel** | Open a ticket to see its plain-language verdict, cited decision, next action, and collapsed details |
| **Decisions** | Browse decisions, search/filter, create new rules (with Jira user pickers & `[DEMO]` templates), or download `.json` / `.txt` / `.docx` |
| **Approvals** | Review and approve or reject pending decisions and temporary exceptions (no self-approval) |
| **Impact** | Explore the dependency map, test hypothetical changes, or run Jira issue & pull request diff checks |
| **Follow-ups** | Review unreviewed changes to covered services, manage temporary exceptions, and inspect the audit history |
| **Ask** | Run rule-based lookups or open Atlassian Rovo Chat with 10 grounded actions |
| **About** | Read the problem overview, 3-step workflow, verdict meanings, and current limitations |

### Worked example

| Step | Input |
|---|---|
| Decision | **DEC-002:** payment services must not introduce Redis |
| Ticket | “Introduce Redis caching into the payment processing service” |
| What to check | The panel should cite DEC-002 |
| Next options | Change the plan, or request a time-limited exception |

### Questions to ask the Rovo agent

- “Search decisions about Redis.”
- “Show me DEC-002.”
- “Check ticket ABC-123 against our decisions.” (use your own ticket key)
- “What would change if DEC-002 were removed?”

## 🧪 Testing

```bash
npm test          # all workspaces
npm run typecheck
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

## 🛣️ Roadmap

- [x] Restrict and verify who can approve exceptions
- [x] Register, deploy and test the Bitbucket pull request check
- [ ] Respect each viewer’s ticket permissions for stored results
- [x] End-to-end tests on a live development site

## ❓ FAQ

**Does AI decide the verdict?** No. The engine applies rules; Rovo helps you search and understand the results.

**Does it block merges or ticket changes?** No. It is advisory.

**Is the sample data real?** No. It is marked `[SAMPLE]`.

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
| Engine | ✅ 166 tests passing |
| Jira app | ✅ 107 tests passing, running on a development site (native Atlassian Design System UI, 10 Rovo actions, `.json`/`.txt`/`.docx` exports) |
| Bitbucket PR check | ✅ 6 tests passing; registered, deployed and verified on a development repository (advisory only) |

Automated tests do not replace end-to-end checks on a live Atlassian site.

---

<div align="center">

**Architecture shouldn’t just be documented. It should be checked.**

Built by [Deep Mundra](https://github.com/Deep455-16)

</div>
