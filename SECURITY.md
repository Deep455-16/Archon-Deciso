# Security Policy

Archon-Deciso is a hackathon project (Codegeist 2026). It is **advisory**: it never blocks a ticket transition or a merge. Do not rely on it yet for access control or compliance.

## Reporting a vulnerability

Please do not open a public issue. Use **Security → Report a vulnerability** on the GitHub repository. Include the steps to reproduce and the likely impact. There is no guaranteed response time.

## Supported versions

Only the latest commit on `main` is maintained.

## Data handling

| Topic | Behaviour |
|---|---|
| Hosting | Atlassian Forge, with no separate server or database |
| Storage | Forge key-value storage, one installation per site or workspace |
| Data stored | Decisions, versions, approvals, objections, exceptions, audit entries, evaluated ticket text, saved queries, Atlassian account IDs and display names |
| Workspace separation | Real data (`org:` keys) and the Demo Sandbox (`demo:` keys) are stored apart, and saving sample records as real data is refused |
| Jira reads | Made as the current user (`asUser`), so Jira permissions apply to the read |
| Bitbucket calls | Made as the app (`asApp`) |
| AI | The engine calls no language model. Rovo, run by Atlassian, receives the results of the actions it invokes |

## Permissions

| App | Scopes |
|---|---|
| Jira | `read:jira-work`, `read:jira-user`, `write:jira-work`, `storage:app` |
| Bitbucket | `read:pullrequest:bitbucket`, `write:pullrequest:bitbucket`, `read:repository:bitbucket`, `storage:app` |

The Jira manifest also allows `unsafe-inline` styles and `unsafe-eval` scripts.

## Controls in place

| Control | What is enforced |
|---|---|
| Authenticated actor | Proposing, approving, rejecting, objecting and requesting an exception take the account ID from the Forge context |
| Decision review | Only a listed approver or decider can approve or reject. An owner or proposer cannot review their own decision |
| Quorum | One-way-door, cross-team and organisation-wide decisions need at least 2 approvals |
| Two-step exceptions | A different, listed approver must approve a request. A reason is required, and duration is limited to 1–365 days |
| Rovo | Every action declared in the manifest is read-only (`GET`) |
| Concurrent writes | A revision claim stops two writers committing the same revision |
| Audit ledger | SHA-256 hash chain |
| Governance snapshot | SHA-256 checksum, checked before the Bitbucket app uses it |

## Known limitations

### Authorisation

- **The one-step `grantException` resolver trusts the requester name sent by the client.** An authorised approver could name someone else as requester and so grant their own exception. The two-step flow does not have this problem.
- The proposer chooses the approvers. There is no administrator-managed approver list, so a proposer can choose any other user.
- Several resolvers do not require a particular role, including ticket evaluation, Jira context sync, what-if and saved investigations. Any user of the app can read stored results and delete saved investigations.

### Privacy

- Stored results are not filtered by each viewer's Jira permissions, so they may reveal ticket content to users who cannot open that ticket.
- The governance snapshot contains decisions, the service graph, account IDs and display names. Treat it as internal before committing it to a repository.

### Integrity

- The hash chain and checksum **detect accidental or partial edits**; they are not signatures. Someone who can rewrite the storage or the snapshot can recompute them.
- The Bitbucket app trusts the `governance.json` on the pull request's destination branch. Protect that branch.

### Assurance

- `unsafe-eval` and `write:jira-work` should be removed if they are not needed.
- No independent security review or penetration test has been done.
