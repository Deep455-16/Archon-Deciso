You are working on Archon-Deciso, a Forge app in apps/jira with its engine in packages/engine.
Read manifest.yml, src/resolvers, src/rovo/actions.ts, src/ui and the engine's store,
lifecycle and exception code before changing anything.

Current state: decisions persist in @forge/kvs (src/resolvers/jira-store.ts); the only
decisions are [SAMPLE] ones; exception approval is faked as '@maya-chen'.
First check git status and commit the current working state on a new branch.

PHASE 1: Real decisions and approvals
- Add a "New decision" form to the Decision Registry: title, statement, domain,
  owner, affected services/paths, constraints (forbid/require, target kind,
  match terms), reversibility, blast radius and approvers (Jira user picker).
- Reuse the engine's propose/approve/object lifecycle. Check that the existing
  resolvers match the engine's real method signatures; fix any mismatch.
- Identify the actor only from the Forge resolver context accountId, never from
  form input. Register approvers as human principals by accountId.
- Enforce authorised approvers and no self-approval in the backend, for both
  decisions and exceptions. Remove the '@maya-chen' shortcut.
- Gate A must apply newly approved decisions, including their affected services.
- Show validation errors inline; do not use alert, confirm or prompt.
- Prevent concurrent writes to stored state from overwriting each other.
- Add tests for: self-approval rejected, unauthorised approver rejected,
  approved decision flags a conflicting ticket, data survives a new invocation.
Then run typecheck, tests, build:ui and forge lint. Report results and STOP.

PHASE 2: Bitbucket pull request checks (only after I confirm Phase 1)
- First verify in current Atlassian Forge docs: which pull request events and
  merge check modules exist, required scopes, and whether Jira and Bitbucket
  installations of one app can share storage. Show me the design and wait.
- Evaluate changed files and dependency changes with the existing engine.
- Report the verdict with decision ID and evidence on the PR. Advisory only:
  do not block merging.
- Test case: a PR adding ioredis to the payment service is flagged by DEC-002.

Rules: make small changes, do not rewrite working screens, do not invent APIs,
do not weaken tests or types to make them pass, do not deploy to production,
and tell me anything you could not verify.
