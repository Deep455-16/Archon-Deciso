<div align="center">

# 🔐 Security Policy

### Archon-Deciso

**Advisory by design • Hosted on Atlassian Forge • Honest about its limits**

<img alt="Advisory only" src="https://img.shields.io/badge/mode-advisory_only-1868DB?style=flat-square">
<img alt="Atlassian Forge" src="https://img.shields.io/badge/hosted_on-Atlassian_Forge-0B1B3D?style=flat-square&logo=atlassian&logoColor=white">
<img alt="Language model in engine" src="https://img.shields.io/badge/engine_language_model-none-2EA44F?style=flat-square">
<img alt="External audit" src="https://img.shields.io/badge/external_security_audit-not_done-D97706?style=flat-square">

[Reporting](#-reporting-a-vulnerability) • [Data handling](#-data-handling) • [Permissions](#-permissions) • [Controls](#%EF%B8%8F-controls-in-place) • [Limitations](#%EF%B8%8F-known-limitations)

</div>

---

> **Please read first.** Archon-Deciso is a hackathon project (Codegeist 2026). It is **advisory**: it never blocks a ticket transition or a merge. Do not rely on it yet for access control or compliance.

## 📌 At a glance

| | |
|---|---|
| 🏠 **Hosting** | Atlassian Forge, with no separate server or database |
| 🧠 **AI** | The engine calls no language model |
| 🔎 **Jira reads** | Made as the current user, so Jira permissions apply |
| 🧾 **Audit** | SHA-256 hash-chained ledger |
| 🚫 **Enforcement** | None. Checks never block a ticket or a merge |
| 🧪 **Assurance** | Automated tests only. No independent security review or penetration test |

## 📣 Reporting a vulnerability

Please **do not open a public issue**. Use **Security → Report a vulnerability** on the GitHub repository.

Include:

- the steps to reproduce
- the likely impact

There is no guaranteed response time.

## ✅ Supported versions

| Version | Supported |
|---|:-:|
| Latest commit on `main` | ✅ |
| Anything else | ❌ |

## 🗄️ Data handling

| Topic | Behaviour |
|---|---|
| **Hosting** | Atlassian Forge, with no separate server or database |
| **Storage** | Forge key-value storage, one installation per site or workspace |
| **Data stored** | Decisions, versions, approvals, objections, exceptions, audit entries, evaluated ticket text, saved queries, Atlassian account IDs and display names |
| **Workspace separation** | Real data (`org:` keys) and the Demo Sandbox (`demo:` keys) are stored apart, and saving sample records as real data is refused |
| **Jira reads** | Made as the current user (`asUser`), so Jira permissions apply to the read |
| **Bitbucket calls** | Made as the app (`asApp`) |
| **AI** | The engine calls no language model. Rovo, run by Atlassian, receives the results of the actions it invokes |

## 🔑 Permissions

| App | Scopes |
|---|---|
| **Jira** | `read:jira-work`, `read:jira-user`, `storage:app` |
| **Bitbucket** | `read:pullrequest:bitbucket`, `write:pullrequest:bitbucket`, `read:repository:bitbucket`, `storage:app` |

**Manifest hardening**

- The Jira manifest allows `unsafe-inline` styles, which the Atlassian Design System and its Emotion runtime styling require.
- `unsafe-eval` scripts have been removed.
- The unused `write:jira-work` scope has been removed.
- App icons are served as a bundled Forge resource (`resources/icons/archon-deciso-icon.svg`) rather than from an external CDN.

## 🛡️ Controls in place

### 👤 Identity and approvals

| Control | What is enforced |
|---|---|
| **Authenticated actor** | Proposing, approving, rejecting, objecting and requesting an exception take the account ID from the Forge context |
| **Decision review** | Only a listed approver or decider can approve or reject. An owner or proposer cannot review their own decision |
| **Quorum** | One-way-door, cross-team, organisation-wide, and Gate-B-escalated decisions require at least 2 distinct eligible approvers. Proposals with fewer eligible approvers are rejected server-side without clamping |
| **Two-step exceptions** | A different, listed approver must approve a request. A reason is required, and duration is limited to 1–365 days |
| **One-step grant** | `grantException` is disabled because it trusted a client-supplied requester. Use the two-step flow |
| **Objections** | Only approvers, deciders, consulted people and site admins can raise one, so another site user cannot stall a decision |
| **Exception expiry** | An hourly scheduled job expires elapsed exceptions, writes an audit entry and re-evaluates the affected ticket |

### 🔒 Visibility and privacy

| Control | What is enforced |
|---|---|
| **Decision visibility** | A decision can name an audience. Anyone outside it (and outside owner, proposer, approvers, their teams and site admins) gets none of it from any read: lists, detail, graph, history, audit entries, search, Rovo, exports. The filter runs in the backend before data reaches a resolver, and an unauthenticated caller sees only unrestricted decisions |
| **Redacted change checks** | Checks still run against every decision, so a restricted rule is enforced for everyone. A viewer who cannot see it receives only "a restricted decision applies" with the verdict |
| **Saved investigations** | Private to their creator: others cannot list, continue or delete them |

### 🧱 Integrity and automation

| Control | What is enforced |
|---|---|
| **Concurrent writes** | A revision claim stops two writers committing the same revision |
| **Audit ledger** | SHA-256 hash chain |
| **Governance snapshot** | SHA-256 checksum, checked before the Bitbucket app uses it |
| **Rovo** | Every action declared in the manifest is read-only (`GET`) |

## ⚠️ Known limitations

These are listed openly so you can judge the project for yourself.

### 🔓 Authorisation

- The proposer chooses the approvers. There is no administrator-managed approver list, so a proposer can choose any other user.
- Some resolvers still do not require a particular role, including ticket evaluation (it is open to anyone on the site and writes a result), Jira context sync and what-if. Their output is redacted for restricted decisions, but they are not role-gated.
- Restricted visibility is opt-in per decision. A decision created without an audience is readable by everyone who can open the app on the Jira site.

### 🕵️ Privacy

- Visibility is per decision and by account ID. It does not follow Jira project or issue permissions, so stored ticket results can still reveal ticket content to a user who cannot open that ticket.
- A restricted decision is hidden from reads, but the **fact that a restricted decision applies** is shown to anyone who runs a change check that it governs. Decision IDs inside text of *other* decisions (for example a `supersedes` link) are not rewritten.
- The audit ledger shown to a restricted viewer is a filtered copy, so its hash chain does not verify on that copy. Verification runs against the complete ledger.
- The governance snapshot export contains only what the exporting user can see, so a restricted decision is not written into a repository and the Bitbucket check will not enforce it. The snapshot still holds account IDs and display names, so treat it as internal.
- Data is stored per Jira installation. Another company's installation cannot read it. Everyone with access to the Jira site can, subject to the points above.

### 🧬 Integrity

- The hash chain and checksum **detect accidental or partial edits**. They are not signatures. Someone who can rewrite the storage or the snapshot can recompute them.
- The Bitbucket app trusts the `governance.json` on the pull request's destination branch. Protect that branch.

### 🧪 Assurance

- Visibility filtering and remediation controls (`SEC-HIGH-01`, `SEC-MED-02`, `SEC-MED-04`) are covered by automated tests, but there has been no independent security review or penetration test.
- Rovo actions read the invoking user from the action context. That behaviour has not been verified on a live site. If the user is missing, the action falls back to unrestricted decisions only.

---

<div align="center">

**Found something? Please report it privately. Thank you for helping keep Archon-Deciso honest.**

</div>
