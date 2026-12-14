# Security Policy

## Reporting a vulnerability

Please do not open a public issue. Use **Security → Report a vulnerability** on the GitHub repository. Include the steps to reproduce and the likely impact. This is a hackathon project, so there is no guaranteed response time.

## Supported versions

Only the latest commit on `main` is maintained.

## How data is handled

| Topic | Current behaviour |
|---|---|
| Hosting | Runs on Atlassian Forge, with no separate server or database |
| Storage | Forge key-value storage: decisions, approvals, exceptions, audit entries, evaluated ticket content and Atlassian account IDs |
| Jira reads | Made as the current user (`asUser`), so Jira permissions apply to the read |
| Bitbucket calls | Made as the app (`asApp`) |
| Audit ledger | SHA-256 hash chain, which makes edits detectable but does not prevent them |
| Concurrent writes | Optimistic locking on stored revisions |

## Permissions requested by the Jira app

`read:jira-work`, `read:jira-user`, `write:jira-work` and `storage:app`.

The manifest also allows `unsafe-inline` styles and `unsafe-eval` scripts.

## Known limitations

**Do not rely on this project for real access control or compliance yet.**

- Exception approval does not yet enforce a restricted list of approvers or fully verify who requested the exception. Treat approvals as demonstration only.
- Stored results are shared by everyone who can use the app, so they may reveal ticket content to users who cannot see that ticket in Jira.
- `unsafe-eval` and `write:jira-work` should be removed if they are not needed.
- No independent security review has been done.
