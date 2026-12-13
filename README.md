<div align="center">

# ⚡ Archon-Deciso

### Your architecture has rules. Your changes should know them.

Engineering decision intelligence for Jira, built on Atlassian Forge for **Codegeist 2026**.

<img alt="Atlassian Forge" src="https://img.shields.io/badge/Atlassian_Forge-1868DB?style=for-the-badge&logo=atlassian&logoColor=white">
<img alt="Rovo" src="https://img.shields.io/badge/Rovo_Agent-6554C0?style=for-the-badge">
<img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white">
<img alt="React" src="https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB">
<img alt="Tests" src="https://img.shields.io/badge/tests-249_passing-2EA44F?style=for-the-badge">

[The problem](#-the-problem) • [Features](#-features) • [How it works](#-how-it-works) • [Quick start](#-quick-start) • [Status](#-status)

</div>

---

## 🚨 The problem

Teams decide things like *“payment services must not add Redis”*, write it down, and forget it. Months later a ticket asks for exactly that.

**Archon-Deciso turns decisions into checkable constraints and raises them on the work itself.**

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

## 🎬 Try the demo scenario

The app loads clearly marked `[SAMPLE]` decisions on first use.

1. Create a ticket: **“Introduce Redis caching into the payment processing service”**.
2. Open it and check the panel against **DEC-002**.
3. Ask the **Archon-Deciso Agent** in Rovo to check the same ticket.
4. Run a what-if for removing DEC-002.

## 🚀 Quick start

**You need:** Node.js 24+, the [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/) and a Jira Cloud site. Rovo features need a site with Rovo.

```bash
git clone https://github.com/Deep455-16/Archon-Deciso.git
cd Archon-Deciso
npm install
npm run build
npm test

cd apps/jira
forge login
forge register        # first time, to use your own app ID
forge deploy
forge install
```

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
| Engine | ✅ 156 tests passing |
| Jira app | ✅ 90 tests passing, running on a development site |
| Bitbucket PR check | 🧪 Code with 3 tests; **not yet registered or deployed**. Advisory only |

Automated tests do not replace end-to-end checks on a live Atlassian site.

---

<div align="center">

**Architecture shouldn’t just be documented. It should be checked.**

Built by [Deep Mundra](https://github.com/Deep455-16)

</div>
