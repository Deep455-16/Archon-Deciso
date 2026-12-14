# Enterprise Readiness Report — Archon-Deciso

Branch: `feature/archon-enterprise-readiness`. Deployed to the **development** environment only:
- `Archon-Deciso` (Jira): `one-atlas-sqpm.atlassian.net: Jira` (`5b6010da-329c-4a6a-a098-5f14ff3669f7`), `development`, Version `2`, `Up-to-date`
- `Archon-Deciso Bitbucket`: `https://bitbucket.org/one-atlas-sqpm/: Bitbucket` (`ed50ceb7-99ee-4159-8f6a-efb3cdce5bc2`), `development`, Version `2`, `Up-to-date`, scopes `read:pullrequest:bitbucket`, `write:pullrequest:bitbucket`, `read:repository:bitbucket`, `storage:app`

## 1. Automated Tests, Build & Visual Check (2.C)

| Check | Status | Result |
|---|---|---|
| Engine unit/scenario suite (`packages/engine`) | VERIFIED | 166 passed (12 files; includes 3 synthetic enterprise tests) |
| Bitbucket PR app suite (`apps/bitbucket`) | VERIFIED | 6 passed (1 file; enforces Forge KVS key regex `^(?!\s+$)[a-zA-Z0-9:._\s-#]+$` & unavailable/corrupted isolation) |
| Jira app suite (`apps/jira`) | VERIFIED | 104 passed (8 files; includes 7 Part 2 isolation tests + 3 connected scenario/regression tests) |
| Build / Typecheck / ESLint (`src`) | VERIFIED | Clean across all 3 workspaces (`vite build` issue-panel & global-page succeeded) |
| `forge lint` (`apps/jira`, `apps/bitbucket`) | VERIFIED | No issues found (Forge CLI permission linter printed an "Unknown product" warning for Jira) |
| Visual Browser Check 2.C (`http://localhost:4173` preview) | VERIFIED | `1440x900` dark/light & collapsed sidebar `68px` (`12/12` icons, persisted across reload), `820x1024` tablet, `390x844` mobile zero horizontal overflow (`deltaX: 0px`), `0` console errors, `0` failed requests |

## 2. Live Jira & Rovo Verification (Check 2.A — `https://one-atlas-sqpm.atlassian.net`) — VERIFIED
- **Deployed Global Page (`/jira/apps/54957888-22bd-49c0-aa68-194f7eb8ed9e/...`)**: Opened in Connected mode by default (`Connected` selected, zero Demo Sandbox banner).
- **Decisions History (`Connected`)**: `0 Persisted` empty state displayed; zero `[SAMPLE]` decisions shown or leaked.
- **Jira REST v3 Integration (`Sync Projects & Issues`)**: Authenticated as `Deep Mundra` (`712020:3a8d5777-09b7-4859-ad64-1c769b363d5c`), retrieved **25 live Jira projects**, synced `60` components (`16` org graph nodes, `20` org subjects), and evaluated **20 real Jira issues** (`ENGS-30`, `CX-1`, `CX-7`..`10`, `HR-87`..`99`, `ITO-9641` — all honestly `NOT_GOVERNED`).
- **Live Issue Panel (`/browse/ENGS-30`) & Gate A**: Rendered cleanly in Connected mode (`Effective: NOT_GOVERNED`, `Confidence: none`, `0 Findings`, honest abstention).
- **Rovo Intelligence Persistence Across Reload**: Ran unseen query (`Kafka event bus between customer portal and support ticketing`), received `Task: infrastructure-migration` + honest missing-evidence abstention, reloaded browser (`page.reload()`), and confirmed thread persisted in Forge KVS (`Investigations (2)`).
- **Live Atlassian Rovo Chat (`Archon-Deciso Agent`)**: Tested `ENGS-30`, empty Connected `Redis` search & pending/exceptions, `ask-whatif` on `DEC-002` (failing cleanly against Connected `org:*` store in `forge logs`), `ask-pr-diff`, Gate B Pass-0 `ask-evaluate-proposal` + contextual follow-up, and Mars rover missing-evidence abstention.

## 3. Live Bitbucket PR Verification (Check 2.B — `https://bitbucket.org/one-atlas-sqpm/archon-pr-test/pull-requests/1`) — VERIFIED (`prEventTrigger`)
- **Live Forge runtime bug caught & fixed (`apps/bitbucket/src/index.ts`)**:
  - Initial PR #1 events failed with `ForgeKvsAPIError: Field 'key' must match pattern "^(?!\s+$)[a-zA-Z0-9:._\s-#]+$"` because real Bitbucket `event.repository.uuid` contains `{}` braces.
  - Added `buildPrResultKvsKey` + `savePrResultSafely` in `apps/bitbucket/src/index.ts`, enforced the KVS regex in `bitbucket-pr.integration.test.ts`, and redeployed to `development`.
- **Snapshot Provenance (`Where DEC-002 Came From`)**:
  - Exported `.archon-deciso/governance.json` (`checksumSha256: 368ba80ac6fcf1dfd3b077463e590bb5f73b1a62b22ac86bf894446dc01867c1`, `4` sample decisions including `DEC-002`) from Jira `Demo Sandbox -> PR Checks -> Export .archon-deciso/governance.json` (and immediately switched Jira back to `Connected`).
  - Committed `.archon-deciso/governance.json` to `main` on `one-atlas-sqpm/archon-pr-test` (destination commit `6684267795d1`).
  - At runtime `apps/bitbucket/src/index.ts` read `.archon-deciso/governance.json @ 6684267795d1` directly from Bitbucket REST (`/2.0/repositories/{workspace}/{repo}/src/{ref}/.archon-deciso/governance.json`).
- **Live Unmerged PR #1 (`feat/ioredis-payment-cache` -> `main`, left OPEN)**:
  - **Push #1 (`271d77c`, `"ioredis": "^5.4.1"`)**: `avi:bitbucket:updated:pullrequest` invocation `15b477a4-5a1b-49ea-ad4e-21884ddcd885` (`11:46:13.933Z`) posted comment `#comment-925162024` (`commentAction: "created"`, `verdict: "CONFIRMED_VIOLATION"`, `citedDecisionIds: ["DEC-002", "DEC-001"]`).
  - **Push #2 (`410fd51`, `"ioredis": "^5.4.2"`, multi-line JSON)**: `avi:bitbucket:updated:pullrequest` invocation `c031a3cb-4a85-41aa-9538-858c4a3b9bd4` (`11:49:57.806Z`) updated the **same single comment** `#comment-925162024` in-place (`commentAction: "updated"`, total Archon-Deciso comment count remained `1`), now listing `Dependency Diffs: introduce ioredis@5.4.2; introduce pg@8.13.0` and `Evidence: services/payment-processing/package.json: +"ioredis": "^5.4.2"`.

## 4. Explicitly NOT Verified Live on Bitbucket / External Scale
- **`bitbucket:mergeCheck` (`advisoryMergeCheck`) live execution**: Bitbucket workspace `"Custom merge checks"` setting on `one-atlas-sqpm` is disabled (`0 checks` displayed on PR #1); not toggled so workspace settings remained untouched. Verified only in mocked `bitbucket-pr.integration.test.ts`.
- **Post-fix `avi:bitbucket:created:pullrequest` event**: After deploying the `{uuid}` KVS key fix, live triggers were exercised via two real code pushes onto open PR #1 (`avi:bitbucket:updated:pullrequest`), not by opening a second brand-new PR.
- **Live `ANALYSIS UNAVAILABLE` and `ANALYSIS FAILED` on Bitbucket Cloud**: Verified only in mocked `bitbucket-pr.integration.test.ts` since valid `.archon-deciso/governance.json` was committed to `main` first per instructions.
- **Synthetic benchmark (NOT real organisation data)**: `packages/engine/test/enterprise-scenarios-and-accuracy.test.ts` (6/6 labelled synthetic cases, p95 ~2.74 ms, 200 evaluations over 500 nodes ~66 ms).
