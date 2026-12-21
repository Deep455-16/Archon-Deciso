# Archon-Deciso — Final Pre-Hackathon Engineering Audit Report

**Audit Date:** 20 December 2026  
**Codegeist 2026 Deadline:** 22 December 2026, 12:00 PM PT  
**Repository:** `https://github.com/Deep455-16/Archon-Deciso`  
**Local Project Root:** `/Users/apple/Codegeist2026/Decision-Intelligence`  
**Audited Commit:** `61a9394` on branch `main` (`Add decision visibility, role enforcement and exception expiry`)  
**Runtime Audited:** Local Node.js `v24.24.0` · Forge manifest runtime `nodejs22.x` (`apps/jira/manifest.yml:260`, `apps/bitbucket/manifest.yml:25`)  
**Audit Scope:** Phases 1–10 (read-only production code audit + non-invasive Phase 3 authorization test suite)  
**Production Code Modified:** **None** (`git diff` empty; only untracked `AUDIT_REPORT.md` and `apps/jira/src/__tests__/phase3-authz-audit.integration.test.ts` were added).

---

## Status Legend

- **VERIFIED** — Confirmed directly by reading implementation source AND running automated tests and/or live logs.
- **PARTIALLY VERIFIED** — Core implementation and/or unit tests exist, but gaps, side effects, unmounted UI, or missing live checks prevent full verification.
- **FAILED** — Confirmed defect reproduced in automated audit tests, CLI command exit codes, or live Forge runtime logs.
- **NOT IMPLEMENTED** — Requested or expected capability does not exist in code or documentation.
- **EXTERNALLY UNVERIFIED** — Cannot be verified without live multi-user Atlassian Cloud interaction, admin toggles, browser/Safari manual checks, or external distribution links.

*(Phase 4 Rovo capabilities additionally use `IMPLEMENTED` / `PARTIALLY IMPLEMENTED` / `PLACEHOLDER` / `NOT IMPLEMENTED` / `EXTERNALLY UNVERIFIED`.)*

---

## 1. Executive Summary

Archon-Deciso is a **genuinely engineered Atlassian-native decision-intelligence platform** — not a mock dashboard or keyword matcher. Its pure TypeScript engine (`@decision-intelligence/engine`) implements deterministic direction-aware Gate A change classification, BFS transitive relationship graph traversal with explicit paths, BM25 safety-net retrieval, Gate B Pass 0 evaluation via pinned `@adrkit/core@0.20.1` and `@adrkit/evaluator@0.20.1`, server-enforced decision lifecycle, SHA-256 hash-chained audit ledger, per-decision visibility filtering (`readViewerStore`), and checksummed Bitbucket PR governance snapshots. Both Forge apps (`apps/jira` and `apps/bitbucket`) compile cleanly, pass `forge lint`, and have **307 passing tests** (including 8 new Phase 3 authorization & audit tests).

However, the repository is **NOT yet cleanly ready for external Codegeist judges** without addressing **two P0 blockers** and several high/medium governance, security, and hygiene findings discovered during this audit:

1. **P0 Blocker — Live Jira Sync Failure (`HTTP 400`):** Clicking Sync in `More → Sync Jira projects` invokes `syncJiraWorkspaceContext` → `searchConnectedJiraIssues(/search/jql)`, which fails on live Jira Cloud with `JiraIntegrationError: Jira API returned HTTP 400 during searchConnectedJiraIssues(/search/jql)` (confirmed in live `forge logs -e development` on `2026-12-14T17:57:27.724Z`).
2. **P0 Blocker — Missing External Judge Submission Artifacts in `README.md`:** `README.md` lacks a Forge installation/sharing link, lacks a YouTube/demo video link, and contains **zero genuine product UI screenshots** (only the symbol image and Mermaid diagrams).
3. **High Governance Defect (`SEC-HIGH-01`):** `proposeDecision` silently clamps `quorum` from `2` down to `1` on `one-way-door` / `cross-team` / `org` decisions when only 1 eligible approver is chosen, contradicting `SECURITY.md:40` and `README.md:200` (reproduced in `phase3-authz-audit.integration.test.ts`).
4. **High Permission / Privacy Findings (`SEC-HIGH-02`, `SEC-HIGH-03`):** `apps/jira/manifest.yml:266` requests unused `write:jira-work` scope despite zero Jira write calls; stored ticket text in site-wide KVS does not re-verify per-viewer Jira project/issue permissions (disclosed in `SECURITY.md:63`).
5. **Broken Root Lint Script:** `npm run lint` exits with code **2** under ESLint `9.39.5` because `eslint.config.mjs:12-13` globally ignores `**/*.test.ts` while `package.json:18` explicitly passes `packages/*/test`.
6. **Dead Code & Test Signal Inflation:** `apps/jira/src/rovo/agent-tools.ts` is an unused, disconnected legacy module containing an unauthenticated `grantException` helper, and `apps/jira/src/__tests__/rovo-tools.integration.test.ts` (36 of the 117 pre-existing Jira tests) mocks that file itself — providing zero real coverage.

---

## 2. Architecture Overview (Phase 1)

### 2.1 System & Request-Flow Map

```mermaid
flowchart TB
    subgraph JiraCloud["Jira Cloud"]
        IP["jira:issuePanel<br/>(static/issue-panel/build)"]
        GP["jira:globalPage — 6 tabs<br/>(static/global-page/build)"]
        RA["rovo:agent: archon-deciso-rovo<br/>(10 GET actions)"]
        JT["trigger: decision-drift-check<br/>(issue created/updated)"]
        SC["scheduledTrigger:<br/>exception-expiry-sweep (hourly)"]
    end

    subgraph JiraForge["apps/jira (54957888-... · nodejs22.x)"]
        BR["@forge/bridge<br/>ForgeProvider.tsx · view.theme.enable() · rovo.open()"]
        RES["@forge/resolver — 37 definitions<br/>src/resolvers/index.ts"]
        ACT["Rovo handlers — 10 functions<br/>src/rovo/actions.ts"]
        TRG["decisionDriftCheckTrigger<br/>(read-only, no persistence!)"]
        EXP["exceptionExpirySweep<br/>(writes only when due)"]
        ST["src/resolvers/jira-store.ts<br/>readViewerStore · mutateStore · CAS retry<br/>requestJiraWithRetry (asUser)"]
        RED["src/resolvers/redaction.ts<br/>assertDecisionVisible · redactForViewer · stripHiddenDeep"]
    end

    subgraph Engine["packages/engine (@decision-intelligence/engine)"]
        GES["GovernanceEngineStore"]
        GA["Gate A: classify/gate-a.ts<br/>extract · graph BFS (3 hops) · rules · BM25"]
        GB["Gate B: adrkit/gate-b.ts<br/>@adrkit/core@0.20.1 + @adrkit/evaluator@0.20.1"]
        GOV["governance/{lifecycle,exceptions,visibility}.ts"]
        PR["pr/bitbucket-pr.ts<br/>parse/export snapshot + SHA-256 checksum"]
        LED["audit/ledger.ts<br/>SHA-256 hash chain"]
    end

    KVS_J[("Jira Forge KVS<br/>org:* (real) | demo:* (sandbox)<br/>60 KB chunks + FAIL_IF_EXISTS CAS")]
    JIRA_API["Jira REST API v3<br/>/issue · /project/search · /components<br/>/search/jql · /myself · /user/search"]

    subgraph BitbucketApp["apps/bitbucket (a6e0b6a7-... · nodejs22.x)"]
        BBT["prEventTrigger<br/>(PR created/updated)"]
        BBM["advisoryMergeCheck<br/>(on-code-pushed, always success:true)"]
        BBA["src/bitbucket-api.ts<br/>requestBitbucket (asApp)"]
    end

    KVS_B[("Bitbucket Forge KVS<br/>governance:snapshot · pr:result:*")]
    REPO[".archon-deciso/governance.json<br/>(manual export & commit)"]

    IP --> BR --> RES
    GP --> BR --> RES
    RA --> ACT
    JT --> TRG
    SC --> EXP

    RES --> RED
    RES --> ST
    ACT --> ST
    TRG --> ST
    EXP --> ST
    ST --> GES
    GES --> GA & GB & GOV & PR & LED
    ST <--> KVS_J
    ST --> JIRA_API

    BBT --> BBA
    BBM --> BBA
    BBA --> PR
    BBA <--> KVS_B
    BBA --> REPO
    GP -. "More → Export for Bitbucket<br/>(manual commit)" .-> REPO
```

### 2.2 Workspace & Component Inventory

| Workspace / File | Purpose | Status |
|---|---|---|
| `package.json` | npm workspaces (`packages/*`, `apps/*`), root scripts (`build`, `typecheck`, `test`, `lint`), `engines.node: ">=24.0.0"` | `PARTIALLY VERIFIED` (`npm run lint` exits 2) |
| `packages/engine` | Pure TS governance engine, Gate A/B, graph, BM25, lifecycle, visibility, PR checks, SHA-256 ledger | `VERIFIED` (176/176 tests pass; dead mock method flagged) |
| `apps/jira` | Forge app: `jira:issuePanel`, `jira:globalPage`, `rovo:agent` + 10 `action`s, `trigger`, `scheduledTrigger`, 37 resolvers | `PARTIALLY VERIFIED` (live HTTP 400 sync bug, `SEC-HIGH-01/02/03`) |
| `apps/bitbucket` | Forge companion app: `trigger` (PR created/updated), `bitbucket:mergeCheck` (`on-code-pushed`) | `PARTIALLY VERIFIED` (PR trigger verified live; merge check externally unverified) |
| `docs/` & root docs | `ARCHITECTURE.md`, `docs/ARCHITECTURE.md`, `SECURITY.md`, `PRIVACY.md`, `README.md`, `docs/VERIFICATION.md`, `docs/THIRD_PARTY.md` | `PARTIALLY VERIFIED` (drift between root & `docs/` architecture files; missing README judge artifacts) |

### 2.3 Phase 1 Hygiene, Dead Code, Duplicate Logic & Mismatch Findings

1. **Dead / Disconnected Legacy Rovo Module (`apps/jira/src/rovo/agent-tools.ts`, `apps/jira/src/rovo/index.ts`, re-exported from `apps/jira/src/index.ts:11-22`):**
   - Imports `@forge/api/agentic-ui` (`agent-tools.ts:1-2`), which is **not referenced anywhere in `apps/jira/manifest.yml`**.
   - Instantiates an ephemeral module-level `new GovernanceEngineStore()` (`agent-tools.ts:9`) completely disconnected from Forge KVS.
   - Contains an unauthenticated `grantException` helper (`agent-tools.ts:260-291`) accepting arbitrary `requestedBy` / `approvedBy` strings from input.
   - **Self-mocked tests:** `apps/jira/src/__tests__/rovo-tools.integration.test.ts:154-192` mocks `../rovo/agent-tools.ts` itself — so **36 of 117 pre-existing Jira tests test a mock of dead code**.
2. **Dead Mock Fallback in Engine (`packages/engine/src/store/memory-store.ts:1015-1056`):**
   - `GovernanceEngineStore.getIssueContext()` returns hardcoded `'Sample issue for demo'`, `'demo-user'`, `['src/payment/processor.ts']` when a subject is not found.
   - Confirmed **not called** by `apps/jira/src/resolvers/index.ts:678` (which calls `fetchIssue()` directly), so it does not leak into Connected mode — but remains dead mock code inside the engine package.
3. **Orphaned Frontend Components (`apps/jira/src/ui/components/`):**
   - `DecisionRegistry.tsx`: **0 imports** across `apps/jira/src/`.
   - `IntelligenceDashboard.tsx`: **0 imports** across `apps/jira/src/`.
   - `DecisionsHistory.tsx`: Component is **no longer mounted** in `global-page/App.tsx`; only its `DecisionHistoryEntry` type is imported by `DecisionsTab.tsx`, while `<DecisionsHistory />` itself is only rendered in `final-cross-verification.integration.test.tsx`.
4. **No-Op Jira Issue Trigger (`apps/jira/src/resolvers/index.ts:1373-1388`):**
   - `decisionDriftCheckTrigger` calls `readStore()` (read-only), never fetches the changed issue from Jira REST API, never updates `subject.status` when an issue moves to Done, and discards `driftResults` returning only `{ success: true, driftResults: driftResults.length }`.
5. **Unused Dependencies & Scope:**
   - `@forge/events` (`apps/jira/package.json:42`) — **0 production imports** (only mocked in `src/__tests__/setup.tsx:62-63`).
   - `@forge/ui` (`apps/jira/package.json:45`) — **0 imports** anywhere in `apps/jira/src/` or `packages/`.
   - `write:jira-work` (`apps/jira/manifest.yml:266`) — **0 write calls** to Jira REST APIs (`grep -rn requestJira` confirms all 6 endpoints are read-only GET calls).
6. **Node.js Version vs Forge Runtime Drift:**
   - Root `package.json:8` and `README.md:225` specify Node `>=24.0.0`, while `apps/jira/manifest.yml:260` and `apps/bitbucket/manifest.yml:25` run on `nodejs22.x`.
7. **Duplicate Out-of-Sync Architecture Docs:**
   - Root `ARCHITECTURE.md` and `docs/ARCHITECTURE.md` diverge (`diff -u ARCHITECTURE.md docs/ARCHITECTURE.md`): root `ARCHITECTURE.md:136` still states *"no scheduled Forge module calls it yet"*, omits the Decision Visibility section, and lists stale test counts (`166`/`107` instead of `176`/`117`).

---

## 3. Feature-by-Feature Verification (Phases 2, 3, 4, 5, 6, 9, 10)

### 3.1 Phase 2 — Real Decision Management

| # | Criterion | Status | Evidence |
|---|---|---|---|
| 1 | User can create a decision | `VERIFIED` | `proposeDecision` (`apps/jira/src/resolvers/index.ts:1107-1215`) → `GovernanceEngineStore.proposeDecision` (`memory-store.ts:2246-2460`); UI `NewDecisionModal.tsx` with `JiraUserPicker`. Tested in `phase1-real-governance.integration.test.ts`, `ui-components.integration.test.tsx`. |
| 2 | Title & statement persisted | `VERIFIED` | Stored in `org:v{rev}:{chunk}` JSON snapshots in Forge KVS (`jira-store.ts:200-242`). Validated `title` 3–120 chars, `statement` ≥10 chars (`memory-store.ts:2281-2286`). |
| 3 | Domain & ownership stored | `VERIFIED` | `domain` required (`memory-store.ts:2287-2289`), `owner` defaults to `actorId` (`resolvers/index.ts:1145`), `proposedBy` strictly bound to `actorId` (`resolvers/index.ts:1192`). |
| 4 | Constraints & affected paths persisted | `VERIFIED` | Normalized `constraints[]` (`forbid`/`require`, `package`/`technology`/`path`/`practice`) and `affects[]` (`entity`/`path`/`package`) persisted (`memory-store.ts:2334-2382`). Requires ≥1 constraint and ≥1 service/path. |
| 5 | Reversibility & blast radius handled | `PARTIALLY VERIFIED` | Stored and passed to `deriveRequiredTierAndQuorum` (`lifecycle.ts:38-55`), which assigns `tier: 'arb'`, `minQuorum: 2` for `one-way-door`/`cross-team`/`org`. **Defect:** post-submit clamp (`memory-store.ts:2447-2458`) downgrades quorum back to `1` if only 1 eligible approver was selected (`SEC-HIGH-01`). |
| 6 | Decisions survive page refresh | `VERIFIED` | Persisted via monotonic revision claim (`keyPolicy: 'FAIL_IF_EXISTS'`) and immutable versioned chunks in `@forge/kvs` (`jira-store.ts:200-242`). Read fresh on every resolver call. |
| 7 | Site & mode isolation (`org:*` vs `demo:*`) | `VERIFIED` | `getModeKeys` (`jira-store.ts:34-44`) strictly namespaces `org:` vs `demo:`. `stripSampleRecordsForConnectedOrg` (`jira-store.ts:119-170`) strips legacy sample records; `assertNoSampleLeakage` (`jira-store.ts:172-184`) throws before writing any sample record into Connected KVS. Tested in `part2-data-isolation.integration.test.ts` (7 tests). Tenant isolation across Jira sites is enforced natively by Forge KVS per-installation scoping. |
| 8 | Decisions History displays actual persisted decisions | `PARTIALLY VERIFIED` | Backend resolver `getDecisionsHistory` (`resolvers/index.ts:306-417`) strictly reads `connected` non-sample decisions with linked issues/PRs, Gate A/B summaries, and private user investigations (`VERIFIED`). **UI gap:** standalone `<DecisionsHistory />` component is no longer mounted in `global-page/App.tsx`; only summary counts feed `DecisionsTab.tsx`'s `Linked work` column. |
| 9 | Editing and retrieval work correctly | `PARTIALLY VERIFIED` / Editing `NOT IMPLEMENTED` | Retrieval (`getDecisions`, `getDecisionDetail`, `getDecisionsHistory`, `askDecision`) is `VERIFIED`. **In-place editing and superseding are `NOT IMPLEMENTED` in resolvers or UI:** `proposeDecision` rejects existing IDs (`memory-store.ts:2329`), and no `updateDecision` or `supersedeDecision` resolver exists (even though `supersedeDecisionAtomic` exists in `memory-store.ts:650-748`). |
| 10 | Invalid & incomplete inputs rejected | `VERIFIED` | `proposeDecision` rejects short titles/statements, empty domain/constraints/affects, missing approvers, self-only approvers (`memory-store.ts:2281-2362`). `requestException` rejects duration outside 1–365 days or reason <8 chars (`exceptions.ts:70-85`). **Gap:** `extendException` lacks bounds validation (`SEC-MED-02`). |

### 3.2 Phase 3 — Approval & Authorization Audit

| Control | Status | Evidence |
|---|---|---|
| Actor identity strictly from Forge `context.accountId` | `VERIFIED` | `extractContextAccountId` / `requireActorId` (`resolvers/index.ts:45-62`). Rejects missing, `'anonymous'`, and `'system:*'` principals even with forged client context. Tested across all 16 `requireActorId` resolvers in `phase3-authz-audit.integration.test.ts`. |
| Users cannot impersonate other approvers | `VERIFIED` | `approveDecision`, `rejectDecision`, `objectDecision`, `resolveObjection`, `approveException`, `rejectException`, `revokeException`, `extendException` ignore payload actor fields. `grantException` unconditionally throws (`resolvers/index.ts:1039-1048`). |
| Unauthorized outsiders rejected server-side | `VERIFIED` | `isAuthorizedDecisionReviewer` (`lifecycle.ts:76-95`). Tested across all 8 governance mutation resolvers in `phase3-authz-audit.integration.test.ts` and `visibility.integration.test.ts`. |
| Self-approval & owner-spoofing prohibited | `VERIFIED` | `addApprovalVote` (`lifecycle.ts:108-116`), `rejectDecisionProposal` (`lifecycle.ts:147-154`), `approveExceptionRequest` (`exceptions.ts:126-130`), `extendException` (`memory-store.ts:2210-2212`). Tested with spoofed `owner: 'acc-other-owner'` in `phase3-authz-audit.integration.test.ts`. |
| Approval state persisted & duplicate votes prevented | `VERIFIED` | Votes persisted via KVS CAS; duplicate `approveDecision` returns `alreadyApproved: true` without incrementing distinct approval count (`memory-store.ts:2491-2498`, tested in `phase3-authz-audit.integration.test.ts`). |
| Rejected decision finality enforced | `VERIFIED` | `rejectDecision` moves proposal to `Reversed`; subsequent `approveDecision` throws `cannot be approved in status "Reversed"` (`memory-store.ts:2482-2484`). |
| Hardcoded / sample approvers removed from production paths | `VERIFIED` | `SAMPLE_PRINCIPAL_IDS` (`@maya-chen`, `@liam-patel`, `@alex-dev`) are stripped in `stripSampleRecordsForConnectedOrg` and blocked by `assertNoSampleLeakage` (`jira-store.ts:17,130,178`). |
| Quorum floor enforcement (`minQuorum: 2`) | `FAILED` | `memory-store.ts:2447-2458` silently clamps `quorum` from `2` to `1` on `one-way-door`/`cross-team`/`org` decisions when proposer picks only 1 eligible approver (`SEC-HIGH-01`). |
| Only stakeholders can object | `VERIFIED` | `raiseObjection` (`lifecycle.ts:185-192`) restricts objections to approvers, deciders, consulted users, approver teams, and site admins. |

### 3.3 Phase 4 — Rovo Intelligence Audit

**Manifest registration (`apps/jira/manifest.yml:16-212`):** `rovo:agent` (`archon-deciso-rovo`) declares 10 `action` modules, all with `actionVerb: GET`, mapped in `apps/jira/src/index.ts:23-34` to `apps/jira/src/rovo/actions.ts`.  
**Fail-closed viewer scoping:** `rovoViewerId(ctx)` (`actions.ts:17-21`) extracts `ctx?.principal?.accountId ?? ctx?.accountId`, rejects `system:*`, and passes `null` when missing — hiding restricted decisions on `askSearch`/`askDecision` and redacting `decisionId` to `'RESTRICTED'` on `askTicket` (verified in `phase3-authz-audit.integration.test.ts`).  
**Honesty in UI:** `RovoIntelligenceCenter.tsx` provides a prominent **Open in Rovo** button (`rovo.open()`) and labels built-in `runInvestigationTurn` output explicitly as rule-based answers rather than live Rovo LLM responses.

| Action Key | Function (`actions.ts`) | Code Status | Live Rovo Chat Status | Notes / Evidence |
|---|---|---|---|---|
| `ask-search` | `askSearch` (`:28-40`) | `IMPLEMENTED` | `EXTERNALLY UNVERIFIED` | BM25 + graveyard notices over `readViewerStore('connected', viewer)`. |
| `ask-decision` | `askDecision` (`:42-55`) | `IMPLEMENTED` | `EXTERNALLY UNVERIFIED` | Returns decision, Gate B result, and version count; hides restricted decisions (`found: false`). |
| `ask-ticket` | `askTicket` (`:57-110`) | `PARTIALLY IMPLEMENTED` | `EXTERNALLY UNVERIFIED` | Fetched via `fetchIssue`, evaluated via Gate A, redacted for viewer. **Caveat:** declared `actionVerb: GET` yet calls `mutateStore` (`:79`), incrementing `org:head` revision in KVS on every read (proven in `phase3-authz-audit.integration.test.ts`). |
| `ask-whatif` | `askWhatIf` (`:112-120`) | `PARTIALLY IMPLEMENTED` | `EXTERNALLY UNVERIFIED` | Hardcodes `action: 'remove'` (`:117`); cannot simulate `'modify'` or `'introduce'`. |
| `ask-impact` | `askImpact` (`:122-206`) | `IMPLEMENTED` | `EXTERNALLY UNVERIFIED` | 3-hop BFS inbound/outbound traversal + `findGoverningPaths`. |
| `ask-pending` | `askPending` (`:208-248`) | `IMPLEMENTED` | `EXTERNALLY UNVERIFIED` | Lists `In Review`/`Proposed` decisions & `pending` exceptions with optional domain filter. |
| `ask-preflight` | `askPreflight` (`:250-282`) | `IMPLEMENTED` | `EXTERNALLY UNVERIFIED` | Read-only `previewChangeImpact` without writing KVS. |
| `ask-pr-diff` | `askPrDiff` (`:284-308`) | `IMPLEMENTED` | `EXTERNALLY UNVERIFIED` | Runs `evaluatePullRequestChange` with `recordInLedger: false`. |
| `ask-evaluate-proposal` | `askEvaluateProposal` (`:310-419`) | `IMPLEMENTED` | `EXTERNALLY UNVERIFIED` | Read-only Gate B Pass 0 evaluation (`advisoryOnly: true`). |
| `ask-exceptions` | `askExceptions` (`:421-441`) | `IMPLEMENTED` | `EXTERNALLY UNVERIFIED` | Lists/filters exceptions + summary counts. |

*(Legacy `apps/jira/src/rovo/agent-tools.ts` is **dead code**, not wired to `manifest.yml` — see Section 2.3.)*

### 3.4 Phase 5 — Jira Integration Audit

| Capability | Status | Evidence |
|---|---|---|
| Single-issue retrieval (`fetchIssue`) | `VERIFIED` | `api.asUser().requestJira` (`/rest/api/3/issue/{key}`) in `jira-store.ts:694-707`. Uses user permissions; zero fallback to sample issues. |
| Issue panel context (`getCurrentIssueKey`) | `VERIFIED` | Reads `context.extension.issue.key` (`resolvers/index.ts:640-645`). |
| 401 / 403 / 404 / 429 / 5xx classification & retry | `VERIFIED` | `JiraIntegrationError` & `requestJiraWithRetry` (`jira-store.ts:510-589`) retries 429/5xx up to 2 times with bounded `Retry-After` backoff and categorizes errors cleanly. Tested in `part2-data-isolation.integration.test.ts` and `resolvers.integration.test.ts`. |
| Current actor & user picker (`myself`, `user/search`) | `VERIFIED` | `fetchCurrentJiraActor` (`:828-848`) & `searchJiraUsers` (`:850-874`). |
| Workspace project listing (`project/search`) | `VERIFIED` | `fetchConnectedJiraProjects` (`jira-store.ts:725-751`). |
| **Workspace issue sync (`syncJiraWorkspaceContext` / `searchConnectedJiraIssues`)** | **`FAILED`** | **Live HTTP 400 defect** confirmed in `forge logs -e development` (`2026-12-14T17:57:27.724Z`). Root causes: (1) unquoted project keys in `project in (${targetKeys.join(',')}) ORDER BY updated DESC` (`resolvers/index.ts:473`) collide with JQL reserved keywords (`IN`, `AS`, `IS`, `ON`, `OR`, `BY`, `TO`, `IF`, `CF`); (2) unbounded fallback `'ORDER BY updated DESC'` (`resolvers/index.ts:474`, `jira-store.ts:777`) is rejected by Jira Cloud `/rest/api/3/search/jql` with HTTP 400; (3) raw user input from `JiraIntegrationView.tsx` passed unsanitized as JQL; (4) `requestJiraWithRetry` (`jira-store.ts:562-570`) discards Jira's JSON `errorMessages` body on HTTP 400, hiding the diagnostic reason. |
| Least-privilege Jira scopes | `FAILED` | `write:jira-work` (`apps/jira/manifest.yml:266`) is requested but unused across all Jira API calls (`SEC-HIGH-02`). |
| Issue trigger (`decisionDriftCheckTrigger`) | `PARTIALLY VERIFIED` | Registered in `manifest.yml:240-245`, **but currently a read-only no-op** (`resolvers/index.ts:1373-1388`) that never fetches Jira updates or persists drift. |

### 3.5 Phase 6 — Bitbucket PR Checks Audit

| Capability | Status | Evidence |
|---|---|---|
| Companion app registration & manifest | `VERIFIED` | Registered app `a6e0b6a7-9c0d-46ea-801d-77a056bc288a` (`apps/bitbucket/manifest.yml:23`), `forge lint` reports `No issues found`. |
| `prEventTrigger` (`created` / `updated` PR) | `VERIFIED` | `apps/bitbucket/src/index.ts:240-360` ignores `selfGenerated` events, fetches PR details & unified diff (`asApp`), verifies `.archon-deciso/governance.json` SHA-256 checksum (with KVS fallback), posts/updates single advisory comment via `ARCHON_PR_REPORT_MARKER`, and refuses sample fallback (`ANALYSIS UNAVAILABLE` / `ANALYSIS FAILED`). Verified in `bitbucket-pr.integration.test.ts` (6 tests) and previously verified live on `one-atlas-sqpm/archon-pr-test` PR `#1` (comment `#comment-925162024`). |
| `bitbucket:mergeCheck` (`advisoryMergeCheck`) | `EXTERNALLY UNVERIFIED` | Code always returns `{ success: true, analysisStatus, message }` (`apps/bitbucket/src/index.ts:367-433`) and passes unit tests; live execution requires workspace/repo admin to enable **Custom merge checks** in Bitbucket settings. |
| Cross-product Jira → Bitbucket sync | `PARTIALLY VERIFIED` | Forge KVS is isolated per app (`apps/jira` vs `apps/bitbucket`), so users must manually export `.archon-deciso/governance.json` from Jira (`More → Export for Bitbucket`) and commit it to the repo's destination branch. Automatic sync is `NOT IMPLEMENTED`. |

### 3.6 Phase 9 — Frontend & UX Audit

- **6-tab native Atlassian Design System Global Page (`apps/jira/src/ui/global-page/App.tsx`):** `Decisions`, `Approvals`, `Impact` (2 sub-tabs: Dependency map & What-if / Jira & PR checks), `Follow-ups` (drift, exceptions, collapsed SHA-256 audit ledger), `Ask` (`RovoIntelligenceCenter` with `Open in Rovo` and rule-based labeling), `About` — **`VERIFIED`** in `ui-components.integration.test.tsx` and earlier dev browser captures.
- **Native Issue Panel (`apps/jira/src/ui/issue-panel/App.tsx`):** Verdict lozenge, plain-language reason, cited decision, next action, collapsed `Details`, `ArchonLogo`, `view.theme.enable()` — **`VERIFIED`**.
- **Dark / Light Theme:** Uses `view.theme.enable()` and `@atlaskit/tokens` — **`VERIFIED`**.
- **Connected / Demo Sandbox isolation & banners:** Explicit switch with warning banner; empty Connected state guides users to create a decision or try sample data — **`VERIFIED`**.
- **Client-side Downloads (`DownloadMenu.tsx`, `export-downloads.ts`):** `.json` (byte-for-byte checksum preserved), `.txt` (account IDs stripped), `.docx` (OOXML via `docx@^9.16.2`, account IDs stripped) — **`VERIFIED`** in `downloads.test.ts` (3 tests); **Desktop Safari manual download verification is `EXTERNALLY UNVERIFIED`**.
- **Objection controls in UI:** `DecisionDetailModal.tsx:169,188` wires `objectDecision` and `resolveObjection` to live resolvers — **`VERIFIED`**.
- **UX / Frontend Gaps Found:**
  1. `More → Sync Jira projects` triggers live `HTTP 400` error (`syncJiraWorkspaceContext` bug).
  2. Standalone `DecisionsHistory` timeline component is unmounted (replaced by summary column in `DecisionsTab`).
  3. No Edit / Supersede Decision button/modal exists in UI (`NOT IMPLEMENTED`).
  4. Large Vite production bundles trigger Rollup >500 kB warnings: `global-page` `1,516.42 kB` (gzip `442.72 kB`) and `issue-panel` `728.75 kB` (gzip `208.59 kB`).
  5. Orphaned files `DecisionRegistry.tsx` and `IntelligenceDashboard.tsx` remain in `src/ui/components/`.

### 3.7 Phase 10 — Documentation & Demonstration Audit

| Item | Status | Evidence |
|---|---|---|
| Project description, Gate A/B, & Atlassian tech usage | `VERIFIED` | `README.md:1-176` clearly explains problem, deterministic-first principles, Gate A vs Gate B, direction-aware intent table, and honest limitations (`:302-313`). |
| Installation & testing instructions | `PARTIALLY VERIFIED` | `README.md:221-289` gives valid clone/build/deploy/test commands, but omits `npm run lint` (which currently fails!) and cites Node `>=24.0.0` while manifests target `nodejs22.x`. |
| Brand symbol asset | `VERIFIED` | `docs/archon-deciso-symbol.png` exists on disk (`1,849,177` bytes). |
| **External Forge installation link** | **`NOT IMPLEMENTED`** | Absent from `README.md` (no `developer.atlassian.com` distribution/install URL). Judges must self-register and deploy to test. |
| **YouTube / Demo video link** | **`NOT IMPLEMENTED`** | Absent from `README.md`. |
| **Genuine product UI screenshots in `README.md`** | **`NOT IMPLEMENTED`** | Only `docs/archon-deciso-symbol.png` and Mermaid diagrams appear in `README.md` — zero screenshots of Jira Issue Panel, Global Page tabs, Rovo Agent, or Bitbucket PR check comments. |
| Accuracy / overstatement checks | `PARTIALLY VERIFIED` | (1) `README.md:200` & `SECURITY.md:40` claim 2-approver quorum for one-way-door/cross-team/org decisions, overstated due to `SEC-HIGH-01` clamping bug; (2) `PRIVACY.md:18` says *"does not send data to any third party"*, contradicted by `flaticon.com` CDN icon URLs (`apps/jira/manifest.yml:8,15,20`); (3) root `ARCHITECTURE.md` is stale vs `docs/ARCHITECTURE.md` (`166`/`107` tests, missing `scheduledTrigger` & decision visibility); (4) `README.md:374` says `117` Jira tests — should reflect `125` if keeping `phase3-authz-audit.integration.test.ts` (and note 36 of 117 pre-existing tests are self-mocks). |

---

## 4. Test Execution & Build Validation Results (Phase 8)

All commands executed locally on `main` (`61a9394`) with Node `v24.24.0` without altering any production code or weakening existing tests:

| Command | Result | Summary / Exact Output |
|---|---|---|
| `npm run typecheck` | **PASSED** (`exit 0`) | Zero errors across `@decision-intelligence/engine`, `@decision-intelligence/bitbucket-app`, and `@decision-intelligence/jira-app` (`tsconfig.typecheck.json`). |
| `npm run lint` | **FAILED** (`exit 2`) | **File/line:** `package.json:18` & `eslint.config.mjs:12-13` · **Cause:** ESLint `9.39.5` errors when `packages/*/test` is passed while `**/*.test.ts` is globally ignored (`You are linting "packages/engine/test", but all of the files matching the glob pattern "packages/engine/test" are ignored.`). · **Repro:** `npm run lint` · **Suggested fix:** Remove `packages/*/test` from root `lint` script (or add `apps/*/src`) and remove deprecated `apps/jira/.eslintignore`. · **Blocks submission?** No runtime break, but looks broken if a judge runs `npm run lint`. |
| `npx eslint packages/*/src apps/jira/src apps/bitbucket/src` | **PASSED** (`exit 0`) | 0 errors across all source files. Note: `npm run --workspace=@decision-intelligence/jira-app lint` emits `ESLintIgnoreWarning` about deprecated `apps/jira/.eslintignore`. |
| `npm test` (with new Phase 3 audit suite) | **PASSED** (`exit 0`) | **Engine:** 13 files / **176 tests** (`476ms`, synthetic benchmark `6/6`, p95 `3.72ms`, 500-node chain `80ms`). **Bitbucket:** 1 file / **6 tests** (`322ms`). **Jira:** 11 files / **125 tests** (`1.84s`; 117 pre-existing + **8 new Phase 3 audit tests**). *Total: **307 passed** (25 files). Honesty caveat: 36 Jira tests in `rovo-tools.integration.test.ts` mock dead code.* |
| `npm run build` | **PASSED** (`exit 0`) | Built `engine`, `bitbucket-app`, `jira-app` backend, `issue-panel` (`728.75 kB` JS, gzip `208.59 kB`), and `global-page` (`1,516.42 kB` JS, gzip `442.72 kB`). Rollup warns on chunks >500 kB. |
| `forge lint` (`apps/jira`) | **PASSED** (`exit 0`) | `No issues found.` *(CLI warning: `Could not perform some linting actions for PermissionLinter due to unhandled error "Unknown product".` — Forge CLI `16.1.0` with `rovo:agent`/`action` modules; CLI `16.2.0` available.)* |
| `forge lint` (`apps/bitbucket`) | **PASSED** (`exit 0`) | `No issues found.` |

---

## 5. Security Findings (Phase 7)

| ID | Severity | Finding | Location | Impact & Remediation |
|---|---|---|---|---|
| `SEC-HIGH-01` | **HIGH** | Single-approver quorum downgrade on `one-way-door` / `cross-team` / `org` proposals | `packages/engine/src/store/memory-store.ts:2447-2458` | Proposer can choose 1 approver and silently clamp `quorum` from `2` down to `1`, bypassing stated ARB quorum policy (`SECURITY.md:40`). Also creates inconsistent version history (`versions[0].snapshot.review.quorum === 2` vs active `1`). **Fix:** Reject `proposeDecision` if `eligibleApprovers.length < derived.minQuorum` instead of clamping. |
| `SEC-HIGH-02` | **HIGH** | Unused `write:jira-work` OAuth scope | `apps/jira/manifest.yml:266` | Violates least-privilege; zero write calls exist in `apps/jira/src/`. **Fix:** Remove `write:jira-work` and run `forge install --upgrade`. |
| `SEC-HIGH-03` | **HIGH** | Stored Jira ticket text in site-wide KVS does not enforce Jira project/issue permissions on subsequent viewers | `apps/jira/src/resolvers/index.ts:306-346, 667-674` | Disclosed in `SECURITY.md:63`. A user without Browse Project access to a restricted Jira project can still read cached summaries/titles via `getDecisionsHistory` or `evaluateIssueGateA` history. **Fix:** Re-verify issue access via `asUser().requestJira` before returning stored ticket text, or store only issue keys/hashes for restricted projects. |
| `SEC-MED-01` | **MEDIUM** | Custom UI CSP allows `scripts: ["unsafe-eval"]` | `apps/jira/manifest.yml:270` | Weakens XSS defense-in-depth; Vite production builds do not require `unsafe-eval`. **Fix:** Remove `unsafe-eval` and smoke-test `issue-panel` + `global-page` + `@xyflow/react` in dev Jira. |
| `SEC-MED-02` | **MEDIUM** | `extendException` lacks duration bounds & `NaN`/negative validation | `packages/engine/src/store/memory-store.ts:2199-2216` | Accepts `extensionDays: 5000` (bypassing 1–365 day cap) and `-30` (silently shortening expiry) or `NaN` (`Invalid Date` crash). Proven in `phase3-authz-audit.integration.test.ts`. **Fix:** Enforce `Number.isInteger` and `1 <= extensionDays <= 365` (and cap total cumulative lifetime). |
| `SEC-MED-03` | **MEDIUM** | External third-party icon URLs (`flaticon.com`) | `apps/jira/manifest.yml:8,15,20` | Sends viewer IP/User-Agent to `cdn-icons-png.flaticon.com` and creates an external availability dependency — contradicting `PRIVACY.md:18`. **Fix:** Replace with a bundled icon resource or Atlassian-hosted asset using the official Archon-Deciso symbol. |
| `SEC-MED-04` | **MEDIUM** | Mutations / unverified viewer handling on nominal read/open paths | `apps/jira/src/rovo/actions.ts:79-80`, `apps/jira/src/resolvers/index.ts:566, 651, 670, 1090` | (a) Rovo `GET` action `askTicket` increments `org:head` revision in KVS; (b) `resetDemoSandbox` lacks `requireActorId(req)`; (c) `evaluateIssueGateA` passes `getOptionalActorId(req)` (`'anonymous'`) instead of `viewerOf(req)` (`null`) to `redactForViewer` (still fails closed only because `'anonymous'` is unlikely to be a principal ID, but fragile). **Fix:** Use `viewerOf(req)` in `evaluateIssueGateA`, gate `resetDemoSandbox` with `requireActorId(req)`, and keep `askTicket` read-only unless explicitly persisted via separate audit action. |
| `SEC-LOW-01` | **LOW** | Proposer-selected approvers & arbitrary `owner` field without admin allowlist | `apps/jira/src/resolvers/index.ts:1145, 1193` | Any Jira user can nominate another user (including a compliant peer) as sole approver. Disclosed in `SECURITY.md:57`. |
| `SEC-LOW-02` | **LOW** | Dead `apps/jira/src/rovo/agent-tools.ts` re-exported from `apps/jira/src/index.ts:11-22` | `apps/jira/src/rovo/agent-tools.ts:260-291` | Contains unauthenticated in-memory `grantException` helper. Not referenced in `manifest.yml`, so unreachable by Forge today — delete to eliminate future accidental wiring. |

*(Sibling reference repos `precedent`, `adrkit`, and `DecisionOS` were verified clean and unmodified.)*

---

## 6. Integration Status Summary

| Integration | Status | Notes |
|---|---|---|
| Forge KVS (`@forge/kvs`, CAS chunked storage) | `VERIFIED` | `org:*` vs `demo:*` strictly isolated; `FAIL_IF_EXISTS` optimistic locking verified in stateful KVS tests and live dev deployment. |
| Jira Custom UI (`issuePanel`, `globalPage`) | `VERIFIED` | Built cleanly, passes `forge lint`, verified on `one-atlas-sqpm.atlassian.net` dev site. |
| Jira REST API v3 — Single issue, projects, users | `VERIFIED` | `asUser()` calls with error categorization & retry. |
| Jira REST API v3 — Workspace JQL sync (`/search/jql`) | **`FAILED`** | Live `HTTP 400` defect in `syncJiraWorkspaceContext` / `searchConnectedJiraIssues`. |
| Jira `trigger` (`decision-drift-check`) | `PARTIALLY VERIFIED` | Declared in manifest; implementation is currently a read-only no-op. |
| Jira `scheduledTrigger` (`exception-expiry-sweep`) | `EXTERNALLY UNVERIFIED` | Clock-injected core verified in `visibility.integration.test.ts`; live hourly Forge scheduler firing not yet observed. |
| Rovo Agent & 10 `action`s | `PARTIALLY VERIFIED` / `EXTERNALLY UNVERIFIED` | Handlers implemented & fail-closed scoped (caveats: `ask-ticket` writes KVS, `ask-whatif` hardcodes `remove`). Live multi-action Rovo Chat LLM orchestration not yet transcript-verified. |
| Bitbucket `prEventTrigger` (`created`/`updated` PR) | `VERIFIED` | Verified in unit tests and previously live on `one-atlas-sqpm/archon-pr-test` PR `#1` (`comment-925162024`). |
| Bitbucket `bitbucket:mergeCheck` (`on-code-pushed`) | `EXTERNALLY UNVERIFIED` | Always-advisory (`success: true`) verified in unit tests; requires Bitbucket `"Custom merge checks"` admin toggle for live run. |

---

## 7. Critical Blockers (For External Codegeist Hackathon Judges)

1. **`syncJiraWorkspaceContext` / `searchConnectedJiraIssues(/search/jql)` HTTP 400 Bug** — Any judge clicking **More → Sync Jira projects** on a real Jira site hits an unhandled HTTP 400 error.
2. **Missing Submission & Judge Access Artifacts in `README.md`** — No Forge installation/sharing link, no demo video link, and zero product UI screenshots (only logo + Mermaid diagrams).
3. **`SEC-HIGH-01` Quorum Downgrade Defect** — Undermines the credibility of the app's flagship governance claim (*"one-way-door decisions require 2 approvers"*) if tested by a judge.
4. **Root `npm run lint` Exit Code 2** — Any technical evaluator running `npm run lint` sees an immediate crash.
5. **Unused `write:jira-work` Scope, `unsafe-eval`, & External Flaticon Icon** — Unnecessary consent-screen friction and contradiction with `PRIVACY.md`.

---

## 8. Recommended Fixes (Exact File & Line Targets)

1. **Fix Jira JQL Sync HTTP 400 (`apps/jira/src/resolvers/index.ts:471-476`, `apps/jira/src/resolvers/jira-store.ts:550-571, 776-805`):**
   - Quote every project key in generated JQL: `` `project in (${targetKeys.map((k) => `"${k}"`).join(', ')}) ORDER BY updated DESC` ``.
   - Replace unbounded `'ORDER BY updated DESC'` fallback with a valid bounded JQL clause (e.g. skip issue search or use `'updated >= -365d ORDER BY updated DESC'` when `targetKeys.length === 0`).
   - Guard/sanitize free-text input from `JiraIntegrationView.tsx` (detect bare project keys, issue keys, or plain keywords and convert to safe JQL).
   - Parse and include Jira's JSON `errorMessages` inside `JiraIntegrationError` on HTTP 400 in `requestJiraWithRetry`.
2. **Fix `SEC-HIGH-01` Quorum Enforcement (`packages/engine/src/store/memory-store.ts:2447-2458`):**
   - Throw a clear validation error when `eligibleApprovers.length < derived.minQuorum` rather than clamping `quorum` down to `1`, and ensure `NewDecisionModal.tsx` displays the minimum required approver count inline before submission.
3. **Fix `SEC-MED-02` `extendException` Validation (`packages/engine/src/store/memory-store.ts:2199-2216`):**
   - Require `Number.isInteger(extensionDays) && extensionDays >= 1 && extensionDays <= 365`.
4. **Fix Manifest Least-Privilege & Privacy (`apps/jira/manifest.yml:8,15,20,266,270`):**
   - Remove `write:jira-work` scope and `scripts: ["unsafe-eval"]` (verify UI + ReactFlow still load).
   - Replace `flaticon.com` URLs with a bundled/self-hosted official Archon-Deciso icon.
5. **Fix `SEC-MED-04` Auth & Read-Only Hygiene (`apps/jira/src/resolvers/index.ts:566,670`, `apps/jira/src/rovo/actions.ts:79`):**
   - Add `requireActorId(req)` to `resetDemoSandbox`.
   - Pass `viewerOf(req)` to `redactForViewer` inside `evaluateIssueGateA`.
   - Switch `askTicket` to `readStore()` / pure `evaluateGateA` so a `GET` Rovo action does not increment `org:head` revision on every query.
6. **Fix Root `npm run lint` (`package.json:18`, `eslint.config.mjs`, remove `apps/jira/.eslintignore`):**
   - Change root `lint` script to `eslint packages/*/src apps/jira/src apps/bitbucket/src` and move ignore patterns into `eslint.config.mjs`.
7. **Remove Dead Code & Self-Mocked Tests:**
   - Remove `apps/jira/src/rovo/agent-tools.ts`, `apps/jira/src/rovo/index.ts`, exports in `apps/jira/src/index.ts:11-22`, and unused `@forge/events` + `@forge/ui` deps.
   - Replace self-mocked `rovo-tools.integration.test.ts` with real integration tests against the 10 active handlers in `apps/jira/src/rovo/actions.ts`.
   - Remove dead mock fallback in `GovernanceEngineStore.getIssueContext()` (`memory-store.ts:1015-1056`).
   - Delete orphaned `DecisionRegistry.tsx` and `IntelligenceDashboard.tsx`.
8. **Fix `askWhatIf` (`apps/jira/src/rovo/actions.ts:112-120`) & Trigger (`apps/jira/src/resolvers/index.ts:1373-1388`):**
   - Expose optional `action: 'remove' | 'modify' | 'introduce'` on `askWhatIf`.
   - Either fetch & persist drift in `decisionDriftCheckTrigger` or explicitly document it as diagnostic-only.
9. **Sync Docs & Add Submission Assets (`README.md`, `ARCHITECTURE.md`):**
   - Consolidate root `ARCHITECTURE.md` with `docs/ARCHITECTURE.md` (single source of truth).
   - Add genuine screenshots of Issue Panel, Decisions, Impact, Ask/Rovo, and Bitbucket PR advisory comment.
   - Add Forge sharing/installation link and YouTube demo video link once generated.
   - Align Node runtime docs (`nodejs22.x` in Forge vs `>=24.0.0` local toolchain).

---

## 9. Externally Unverified Requirements

The following items **cannot** be marked `VERIFIED` from local code and mocked tests alone:

1. **Live multi-action Rovo Chat LLM transcript** executing all 10 `ask-*` actions on `one-atlas-sqpm.atlassian.net` (verifying Atlassian Rovo passes `principal.accountId` in action context on live invocations).
2. **Live `bitbucket:mergeCheck` (`advisoryMergeCheck`)** execution (requires Bitbucket workspace/repo admin to enable **Custom merge checks**).
3. **Live hourly `scheduledTrigger` (`exceptionExpirySweep`)** invocation on Forge's runtime scheduler.
4. **Multi-account live approval & visibility ceremony** across two distinct real human Jira Cloud accounts.
5. **Desktop Safari manual verification** of `.json`, `.txt`, and `.docx` browser downloads.
6. **Production Forge deployment & external judge install link** (only `development` environments are currently deployed).

---

## 10. Final Hackathon Readiness Assessment

| Dimension | Score | Assessment |
|---|---|---|
| Core Decision Intelligence Engine | **9 / 10** | Strongest asset: deterministic Gate A/B, `@adrkit` integration, BFS graph paths, BM25 safety net, visibility filtering, SHA-256 ledger, 176 passing tests. |
| Security & Governance Rigor | **7.5 / 10** | Solid trusted-context authz & redaction; docked for `SEC-HIGH-01` quorum clamp, unused `write:jira-work`, `unsafe-eval`, Flaticon CDN, and `extendException` bounds. |
| Live Atlassian Integration Reliability | **6 / 10** | Bitbucket PR trigger & Jira single-issue panel work, **but Jira workspace sync throws live HTTP 400**, `decisionDriftCheckTrigger` is a no-op, and live Rovo LLM orchestration is unverified. |
| UI/UX & Atlassian Native Craft | **8 / 10** | Clean 6-tab native ADS redesign, dark/light theme, 3-format downloads, clear Connected/Demo separation; minor missing Edit/Supersede UI and large bundle chunks. |
| Submission & Judge Packaging | **5 / 10** | Well-written honest README & security policy, **but missing Forge install link, demo video link, and real product screenshots**. |

### Overall Verdict: **CONDITIONALLY READY — Do NOT Submit Until P0 Blockers Are Fixed**

Archon-Deciso has the **technical depth and architectural honesty to contend strongly at Codegeist 2026**, provided the team fixes the **live Jira JQL sync HTTP 400 defect**, resolves **`SEC-HIGH-01` (quorum clamping)** and **manifest hygiene (`write:jira-work`, `unsafe-eval`, Flaticon URL)**, fixes **`npm run lint`**, and adds **real screenshots, demo video link, and a working Forge install link** to `README.md` before the 22 December 2026 deadline.

---

## 11. Additional Phase — Dependency Map & Change Impact Analysis Audit

**Audit Date:** 20 December 2026 · **Scope:** Frontend (`ImpactTab.tsx`, `GraphVisualization.tsx`, `WhatIfSimulator.tsx`, `GateAEvaluatorView.tsx`, `PullRequestAnalyzer.tsx`), Forge Resolvers (`apps/jira/src/resolvers/index.ts`, `redaction.ts`, `jira-store.ts`), Rovo Actions (`apps/jira/src/rovo/actions.ts`), Engine (`packages/engine/src/graph/relationship-graph.ts`, `classify/gate-a.ts`, `rules/evaluate-constraints.ts`, `whatif/simulate.ts`), Jira Sync & Bitbucket PR integration.

### 11.1 Dependency Map (Section A) — Feature Matrix

| # | Audit Criterion | Status | Evidence / Technical Reality |
|---|---|---|---|
| A.1 | Generated from actual persisted decision records & relationships | `VERIFIED` | `getGraph` (`resolvers/index.ts:616-619`) and `getDashboardOverview` (`:265-303`) call `readScoped(req, mode)` → `serializeGraphForUi(store)` (`:147-173`). Connected mode starts completely empty (`0` nodes, `0` edges) until real decisions or Jira sync populate `org:*`. Tested in `dependency-map-and-impact-audit.integration.test.ts`. |
| A.2 | Jira issues, services, repos, files, components & decisions connected using real data | `PARTIALLY VERIFIED` | **Connected mode** materializes `service` and `decision` nodes (from `proposeDecision`, `ratifyProposal`, and `syncJiraWorkspaceContext`). **File paths** live on `decision.affects` (`type: 'path'`) and `node.pathPrefixes` rather than as graph nodes. **`repo`, `package`, `jira_issue`, and `pull_request` nodes** are defined in `RelationshipGraph` (`model/types.ts`) and populated in Demo Sandbox / Bitbucket PR checks, **not** automatically created as graph nodes by Jira sync. |
| A.3 | Explicitly stored vs dynamically inferred relationships | `VERIFIED` | `governed_by` edges are **explicitly stored** on ratification (`memory-store.ts:616-628`) and propagated on atomic supersede (`:720-731`). `depends_on` edges between Jira components are **inferred** during `syncJiraWorkspaceContext` from Jira `issuelinks` when both linked issues carry components (`resolvers/index.ts:506-524`). |
| A.4 | Nodes & edges represent real relationships, not fabricated connections | `VERIFIED` | Connected mode (`org:*`) never seeds sample nodes/edges; `assertNoSampleLeakage` (`jira-store.ts:172-184`) blocks persistence of `isSample: true` records. |
| A.5 | Restricted decisions excluded for unauthorized users | `VERIFIED` | `scopeSnapshotForViewer` (`visibility.ts:67-96`) strips hidden `decision` nodes AND all `governed_by` edges referencing them before `serializeGraphForUi` or `askImpact` runs. Tested for `acc-stranger` and unauthenticated `undefined`. |
| A.6 | Tenant & mode isolation maintained | `VERIFIED` | Per-site isolation enforced by Forge KVS installation boundaries; `org:*` vs `demo:*` namespace isolation verified in `dependency-map-and-impact-audit.integration.test.ts` and `part2-data-isolation.integration.test.ts`. |
| A.7 | Graph updates when decisions or dependencies change | `VERIFIED` | `ratifyProposal` upserts `governed_by` edges immediately; `syncJiraWorkspaceContext` upserts component nodes & `depends_on` edges; UI refreshes overview after mutations/sync. **UI caveat:** `GraphVisualization.tsx:288` keys `<ReactFlow>` on `${rfNodes.length}-${rfEdges.length}`, so node-label edits or edge-type swaps with unchanged counts do not remount default positions. |
| A.8 | Missing or incomplete relationships handled correctly | `VERIFIED` | Services with 0 edges render with `0 dep` count and return `downstreamDependents: []` without crashing or inventing edges. |
| A.9 | Graph navigation, filtering, and node selection work | `PARTIALLY VERIFIED` | Node click (canvas & left-rail `Most connected services`), edge highlight, right-rail edge inspector, `Open Decision`, and ReactFlow pan/zoom `<Controls />` work (`VERIFIED`). **Gap:** **No search box or node-type/edge-type filter UI** exists in `GraphVisualization.tsx`. Also `<ReactFlow>` uses uncontrolled `defaultNodes`/`defaultEdges` (`GraphVisualization.tsx:289-290`), so clicking a node updates the side inspector and state, **not** canvas node/edge highlight styles until node/edge counts change. |
| A.10 | Empty states and retrieval errors handled honestly | `VERIFIED` | Empty Connected mode displays `@atlaskit/empty-state` (`GraphVisualization.tsx:187-207`) guiding user to sync Jira, create a decision, or try isolated sample data; errors show retry banner (`:176-185`). |

### 11.2 Check Impact / Change Impact Analysis (Section B) — Feature Matrix

| # | Audit Criterion | Status | Evidence / Technical Reality |
|---|---|---|---|
| B.1 | Accepts proposed change, affected service, file path, Jira issue, or repo ref | `VERIFIED` | Supported via `WhatIfSimulator` (`previewChangeImpact` & `simulateWhatIf`), `GraphVisualization` quick diff preview, `GateAEvaluatorView` (live Jira issue key + preflight change), `PullRequestAnalyzer` (`evaluatePullRequestDiff`), and Rovo actions `askPreflight`, `askTicket`, `askPrDiff`, `askImpact`. |
| B.2 | Retrieves relevant persisted decisions | `VERIFIED` | `evaluateGateA` filters `status === 'Approved'` decisions (`gate-a.ts:159`) and supplements scope/graph hits with BM25 safety-net retrieval (`minScore: 3.2`, `limit: 3`, `gate-a.ts:297`). |
| B.3 | Identifies decisions connected through actual dependency relationships | `VERIFIED` | `RelationshipGraph.findGoverningPaths(startNodeIds, { maxHops: 3 })` (`relationship-graph.ts:205-340`) runs cycle-safe BFS across outbound and inbound structural edges (`depends_on`, `deployed_with`, `owns`), respecting `governed_by` `propagation` modes (`self`, `dependents`, `dependencies`, `both`). |
| B.4 | Detects potentially affected constraints & assumptions | `VERIFIED` | `evaluateDecisionConstraints` (`evaluate-constraints.ts:126-210`) checks (1) structured package manifest diffs via `@adrkit/core` `matchPackagePattern`, (2) path globs via `matchPathPattern`, and (3) clause-level direction-aware text intent (`extractTermIntent`). |
| B.5 | Identifies relevant owners & authorized approvers | `PARTIALLY VERIFIED` | `GateAEvaluationResult.routedApprovers` collects `decision.approvers` from blocking findings (`gate-a.ts:367-369`), and remediation fixed a real redaction leak in `redaction.ts:65-95` where `routedApprovers` previously leaked hidden decision approver IDs! **Gap:** UI cards in `WhatIfSimulator` / `GraphVisualization` do not display `owner` or `routedApprovers` names next to findings. |
| B.6 | Explains why each decision is considered relevant | `VERIFIED` | Every finding carries `explanation`, `quotedEvidence`, `subjectExcerpt`, `detectedIntent`, `matchedConstraintId`, `firedMatchers`, and `graphPath.formatted` (`gate-a.ts:231-269`). |
| B.7 | Distinguishes direct dependencies from inferred/indirect dependencies | `VERIFIED` | Direct target (`isDirectTarget = true`) yields `CONFIRMED_VIOLATION` with `confidence: 'deterministic'`; indirect transitive graph reach (`structuralHops >= 1`) downgrades to `POTENTIAL_CONFLICT` with `confidence: 'structural'` and explicit arrow/comma path (`evaluate-constraints.ts:91-120`, `gate-a.ts:235-236`). BM25-only hits cap at `POTENTIAL_CONFLICT` (`confidence: 'retrieval'`). |
| B.8 | Handles missing, stale, or incomplete dependency info | `PARTIALLY VERIFIED` | Missing edges degrade cleanly (`NOT_GOVERNED` / `downstreamDependents: []`). However, inferred `depends_on` edges derived from Jira `issuelinks` are **additive only** — removing a Jira link later does not prune the old `edge:jira-link:*` edge from KVS (`resolvers/index.ts:514-521`). |
| B.9 | Avoids claiming a change is safe when no matching decision is found | `VERIFIED` | Returns `overallVerdict: 'NOT_GOVERNED'`, `effectiveVerdict: 'NOT_GOVERNED'`, `confidence: 'none'`, and `groundedExplanation.abstained: true` (`gate-a.ts:40-47, 337-339`). Never upgrades silence to `ALIGNED`. |
| B.10 | Returns evidence & traceability for every impact finding | `VERIFIED` | Findings include `decisionId`, `decisionVersion`, `sourceUrl`, `sourceLabel`, `quotedEvidence`, `subjectExcerpt`, `graphPath`, `activeExceptionId`, and `humanOverride`. |

### 11.3 Accuracy & Security Audit Findings (Section C)

- **NEW Security Defect Caught & Fixed (`SEC-HIGH-04` — `routedApprovers` Redaction Leak):**
  - Our new `dependency-map-and-impact-audit.integration.test.ts` caught a real privacy leak in `apps/jira/src/resolvers/redaction.ts:89-91`: because `routedApprovers` holds account IDs (e.g. `['acc-reviewer-1']`) rather than decision IDs, the original `mentions(target['routedApprovers'])` check returned `false` and **leaked restricted decision approver account IDs** to unauthorized callers of `previewChangeImpact` and `evaluateIssueGateA`!
  - **Fixed** in `apps/jira/src/resolvers/redaction.ts`: when any finding belongs to a hidden decision, `routedApprovers` is now rebuilt strictly from visible, active, non-waived blocking findings only.
- **Overlapping decisions, false-positive/false-negative & polarity checks (`VERIFIED`):**
  - In `dependency-map-and-impact-audit.integration.test.ts`: two overlapping `Approved` decisions on `payment-processing-service` (`mongodb` forbidden vs `redis` forbidden) evaluate independently; introducing `redis` flags only the Redis decision; removing `redis` yields `ALIGNED` (zero false positive); introducing both flags both; unrelated footer UI change yields `NOT_GOVERNED` with `abstained: true`.
- **Direct vs transitive & synthetic scale (`VERIFIED`):**
  - Engine synthetic benchmark: **6/6** accuracy, **p95 3.45ms**, 200 evaluations over a 500-node chain in **67ms**.
  - Live-shape `checkout-service → payment-processing-service → DEC-002` returns `POTENTIAL_CONFLICT` (`structural`) vs direct `CONFIRMED_VIOLATION` (`deterministic`).

### 11.4 Graph Construction, Traversal & Gate A Impact Algorithm Summary

- **Data sources & execution flow:** `Custom UI` (`GraphVisualization` / `WhatIfSimulator` / `GateAEvaluatorView` / `PullRequestAnalyzer`) → `@forge/bridge` → `resolvers/index.ts` → `readViewerStore` / `readStore` (`jira-store.ts`, KVS `org:*` or `demo:*`) → `RelationshipGraph` & `evaluateGateA` (`packages/engine`) → `redactForViewer` / `stripHiddenDeep` (`redaction.ts`).
- **Graph construction:** Adjacency maps (`outbound`, `inbound`) sorted deterministically by edge ID. Nodes typed `decision | service | component | repo | package | jira_issue | pull_request`; edges typed `depends_on | owns | deployed_with | governed_by`.
- **Traversal logic:** Cycle-safe BFS (`findGoverningPaths`, default `maxHops = 3`), checking `allowsPropagation(mode, structuralSteps)` on every `governed_by` edge and storing the shortest path per `(startNodeId, decisionId)`.
- **Impact pipeline:** Diff/file/package extraction → `@adr` marker extraction → target resolution (1. Jira component field, 2. path prefix, 3. package diff, 4. lexical alias) → BFS governing paths → `evaluateAffectsScope` (`@adrkit/core` `matchPathPattern` / `matchPackagePattern` / entity match, supporting `negate`) → `evaluateDecisionConstraints` (structured diff > path glob > clause intent) → BM25 safety-net pass (`minScore: 3.2`, capped at `POTENTIAL_CONFLICT` / `retrieval`) → exception & human override overlay → `overallVerdict` vs `effectiveVerdict`.

### 11.5 Uncovered Cases & Known Limitations

1. **Stale inferred `issuelinks` edges:** Removing a link between two Jira issues does not prune previously inferred `edge:jira-link:*` edges on subsequent syncs.
2. **ReactFlow uncontrolled canvas props:** `GraphVisualization.tsx:289-290` uses `defaultNodes`/`defaultEdges` keyed only by counts; node-highlight styling on selection does not dynamically update on the canvas without remounting.
3. **No graph search/filter UI** in `GraphVisualization.tsx` (e.g., filter by node type, edge type, or domain).
4. **No `repo`/`package` graph nodes generated from Jira sync** (only `service` and `decision` nodes are created in Connected Jira mode).
5. **What-if `modify` heuristic:** `memory-store.ts:1158-1162` flips constraint polarity only when summary text contains `'allow'` or `'relax'`.
6. **Honest Verdict — Production-Functional vs Visual Demo?**
   - **Check Impact (Gate A & What-If engine):** **Genuinely production-functional** for deterministic decision/path/package/graph evaluation, redaction, and traceability (subject to Jira permissions caveat `SEC-HIGH-03`).
   - **Dependency Map UI:** **Genuinely backed by real KVS state (not a fake visual demo)**, but **partially mature** visually due to uncontrolled ReactFlow highlight props, missing filter UI, and additive-only `issuelinks` inference.

---

## 12. Remediation Status & Verification Ledger (`fix/pre-hackathon-remediation`)

**Baseline Audit Commit:** `61a9394` (untouched on `main`)  
**Baseline Report Commit:** `65ad7fc` on `fix/pre-hackathon-remediation`  
**External Deployments / Mutations Executed:** **None** (zero `forge deploy`, `forge install`, `git push`, Jira edits, or Bitbucket PR edits).

### 12.1 Approved Remediation Items (P0 + P1 + Selective P2)

| Tier | Item | Status | Files Changed & Regression Evidence |
|---|---|---|---|
| **P0.1** | Fix live Jira JQL sync HTTP 400 (`project in (...)`, unbounded `ORDER BY`, raw user text, missing `errorMessages`) | **VERIFIED** *(code & tests; live redeploy pending approval)* | `apps/jira/src/resolvers/jira-store.ts` (`quoteJqlValue`, `ensureBoundedJql`, `sanitizeUserJqlFilter`, `extractJiraErrorDetail`), `apps/jira/src/resolvers/index.ts` (`syncJiraWorkspaceContext` per-project fallback, skip empty workspace). **5 regression tests** pass in `dependency-map-and-impact-audit.integration.test.ts`. |
| **P0.2** | Make `README.md` submission-ready (screenshots, judge walkthrough, honest video/install link status) | **PARTIALLY VERIFIED** *(awaiting user video upload & Forge distribution URL)* | Copied 4 genuine PII-free screenshots into `docs/screenshots/` (`jira-issue-panel.png`, `jira-decisions-light.png`, `jira-impact-dark.png`, `bitbucket-pr-check.png`; explicitly excluded `final_step_350.png`). Updated `README.md` with screenshots, 3-minute walkthrough, test counts (`315`), and explicit honest notes that YouTube demo URL and production Forge install link are pending author action. |
| **P1** | `SEC-HIGH-01` — Enforce derived minimum quorum (no clamping `2 → 1`) | **VERIFIED** | `packages/engine/src/store/memory-store.ts` (`proposeDecision` checks `baselineDerived` + preflight `evaluateGateB` before persisting; removed `clampedQuorum`), `apps/jira/src/ui/components/NewDecisionModal.tsx` (inline validation + dynamic description). Updated 3 test fixtures expecting 2 approvers (`phase1-real-decisions.test.ts`, `phase1-real-governance.integration.test.ts`, `phase4-investigations-and-queries.test.ts`). Regression test `[REGRESSION SEC-HIGH-01]` passes in `phase3-authz-audit.integration.test.ts`. |
| **P1** | `SEC-HIGH-02` / `SEC-MED-01` / `SEC-MED-03` — Remove unused `write:jira-work`, remove `unsafe-eval`, self-host icon | **VERIFIED** *(pending live deploy & UI smoke test)* | `apps/jira/manifest.yml`: removed `write:jira-work` and `scripts: ["unsafe-eval"]`, replaced all 3 `flaticon.com` URLs with `resource:icons;archon-deciso-icon.svg`. Added tracked `apps/jira/resources/icons/archon-deciso-icon.svg` (intentionally outside gitignored `apps/jira/static/`). Verified zero `eval(`/`new Function(` in Vite static bundles. Updated `PRIVACY.md` & `SECURITY.md`. |
| **P1** | `SEC-MED-02` — Enforce integer `extensionDays` bounds (`1..365`) | **VERIFIED** | `packages/engine/src/store/memory-store.ts` (`extendException` rejects non-integer, `<1`, `>365`, `NaN`). Regression test `[REGRESSION SEC-MED-02]` passes. |
| **P1** | `SEC-MED-04` — `requireActorId` on `resetDemoSandbox`, `viewerOf(req)` in `evaluateIssueGateA`, read-only `askTicket` | **VERIFIED** | `apps/jira/src/resolvers/index.ts`, `apps/jira/src/rovo/actions.ts` (`askTicket` uses `readStore` + pure `evaluateGateA`, zero KVS writes). Regression test `[REGRESSION SEC-MED-04 + P2]` passes. |
| **P1** | `SEC-HIGH-04` *(caught during Additional Phase audit)* — `routedApprovers` redaction leak | **VERIFIED** | `apps/jira/src/resolvers/redaction.ts`: rebuilds `routedApprovers` strictly from visible, active, non-waived blocking findings when any finding is hidden. Verified in `dependency-map-and-impact-audit.integration.test.ts`. |
| **P2** | Fix root `npm run lint` & remove deprecated `apps/jira/.eslintignore` | **VERIFIED** | Updated `package.json`, `apps/jira/package.json`, `apps/bitbucket/package.json`, `eslint.config.mjs`, `apps/jira/eslint.config.mjs`; deleted `apps/jira/.eslintignore`. Root + Jira + Bitbucket lint all exit `0` with zero warnings. |
| **P2** | Sync root `ARCHITECTURE.md` & `docs/ARCHITECTURE.md` + align Node docs (`>=22.0.0`) | **VERIFIED** | `diff -u ARCHITECTURE.md docs/ARCHITECTURE.md` is empty; `package.json` `engines.node: ">=22.0.0"` aligned with Forge `nodejs22.x` without altering Forge runtime. |
| **P2** | Expose optional `action` parameter on `askWhatIf` | **VERIFIED** | `apps/jira/manifest.yml` (`ask-whatif` optional `action` input) & `apps/jira/src/rovo/actions.ts` (`remove | modify | introduce` validation). Regression-tested. |
| **P2** | Document `decisionDriftCheckTrigger` status clearly | **VERIFIED** | Added explicit JSDoc in `apps/jira/src/resolvers/index.ts` and updated `README.md` + `ARCHITECTURE.md` + `docs/ARCHITECTURE.md` (read-only diagnostic lookup, zero `asApp()` fetch, zero KVS writes). |

### 12.2 Deferred P2 Register (Explicitly Untouched Per Approval)

The following items were **NOT** modified or deleted and await separate review:
- `apps/jira/src/rovo/agent-tools.ts` and `apps/jira/src/rovo/index.ts` (and re-exports in `apps/jira/src/index.ts`)
- `@forge/events` and `@forge/ui` in `apps/jira/package.json`
- `GovernanceEngineStore.getIssueContext()` fallback in `packages/engine/src/store/memory-store.ts`
- `apps/jira/src/ui/components/DecisionRegistry.tsx` and `IntelligenceDashboard.tsx`
- `apps/jira/src/__tests__/rovo-tools.integration.test.ts` (36 self-mocked tests)

### 12.3 Post-Remediation Build, Lint & Test Suite Results

| Command | Exit | Exact Result |
|---|---|---|
| `npm run typecheck` | `0` | 0 errors across `engine`, `bitbucket-app`, `jira-app` |
| `npm run lint && npm run --workspace=@decision-intelligence/jira-app lint && npm run --workspace=@decision-intelligence/bitbucket-app lint` | `0` | 0 errors, 0 deprecation warnings across all 3 workspaces |
| `npm run build` | `0` | Built `engine`, `bitbucket-app`, `jira-app` backend, `issue-panel` (`728.75 kB`), `global-page` (`1,516.42 kB`) |
| `npm test` | `0` | **315 passed** across 26 files: `engine` **176/176** (`425ms`, synthetic `6/6`, p95 `3.45ms`, 500-node chain `67ms`) · `bitbucket` **6/6** (`307ms`) · `jira` **133/133** (`1.59s`, incl. 8 Phase 3 regression tests + 8 Dependency Map/JQL audit tests) |
| `forge lint` (`apps/jira`) | `1` *(approval only)* | **0 errors, 0 warnings**, 1 expected `MAJOR_VERSION_RULE` approval (`Change due to scope modification` from removing `write:jira-work`) + Forge CLI `PermissionLinter` `"Unknown product"` warning |
| `forge lint` (`apps/bitbucket`) | `0` | `No issues found.` |

### 12.4 P3 External Verification Results & Remaining Manual Checklists

| Check | Status | Observed Evidence / Blocker |
|---|---|---|
| **P3.1 — Live Multi-Action Rovo Chat (`https://one-atlas-sqpm.atlassian.net`)** | **PARTIALLY VERIFIED** *(unredeployed dev)* | Read-only browser subagent (`visited_origins: https://one-atlas-sqpm.atlassian.net`) opened **Ask Rovo → Archon-Deciso Agent** and ran 3 read-only queries (`Search decisions about Redis.`, `Which decisions or exceptions are awaiting approval?`, `Inspect exceptions`). **Subagent reported** grounded live responses returning real workspace proposal `DEC-001: Decision-1`, objection `OBJ-1`, Atlassian account IDs (`712020:...`), `0 of 1` approval progress, and honest zero-exception results *(only `final_step_24.png` is host-listed as `latest_screenshot`; Rovo intermediate screenshots were sandbox-local)*. **New live observations to review before final submission:** (1) `DEC-001` Gate B reported a schema validation error (`invalid decider format`) because raw Jira `712020:...` account IDs contain `:`; (2) two `Archon-Deciso Agent` entries appeared in the Rovo picker on the dev site. |
| **P3.2 — Bitbucket Custom Merge Checks (`https://bitbucket.org/one-atlas-sqpm/archon-pr-test/pull-requests/1`)** | **BLOCKED / EXTERNALLY UNVERIFIED** | Host-verified screenshot `final_step_24.png` returned **HTTP 403 IP allowlist block** (`You're currently blocked from this page` — IP `49.43.177.7` not allowlisted). Cannot verify `advisoryMergeCheck` (`Custom merge checks` panel) without VPN/allowlist access. *(PR trigger comment `#comment-925162024` remains verified from prior unblocked run.)* |
| **P3.3 — Desktop Safari Downloads (`.json`, `.txt`, `.docx`)** | **EXTERNALLY UNVERIFIED** | Built-in browser is Chromium WebView. Automated tests (`downloads.test.ts`, 3/3) verify SHA-256 preservation and account-ID scrubbing. **Manual macOS Safari checklist:** (1) Open `More → Export for Bitbucket` in Safari → click Download `.json`, verify SHA-256 matches preview; (2) Download `.txt`, verify no `712020:` / account IDs; (3) Download `.docx`, open cleanly in Pages/Word with decision tables; (4) Verify sample exports include `[SAMPLE]` label. |
| **P3.4 — Two-Account Live Approval Ceremony** | **EXTERNALLY UNVERIFIED** | Automated multi-principal authz, owner-spoofing, outsider rejection, self-approval blocking, and quorum=2 enforcement all pass in `phase3-authz-audit.integration.test.ts`. Live browser execution requires **deploying `fix/pre-hackathon-remediation` to `development` + `forge install --upgrade`** (after user approval) and signing in with two distinct real Jira accounts to confirm: proposer cannot self-approve, outsider is blocked, reviewer 1 leaves proposal `In Review (1/2)`, reviewer 2 ratifies to `Approved (2/2)`. |

### 12.5 Remaining Risks & Next Decisions Requiring Author Approval

1. **Redeploy to `development` + `forge install --upgrade` (`apps/jira`):** Required before live Jira JQL sync fix, `SEC-HIGH-01`, `write:jira-work` removal (`MAJOR_VERSION_RULE`), CSP tightening, and self-hosted SVG icon take effect on `one-atlas-sqpm.atlassian.net` (must smoke-test `issue-panel`, `global-page`, and ReactFlow without `unsafe-eval`).
2. **Investigate Gate B `deciders` format warning on live `712020:...` account IDs** (reported in P3.1 live Rovo reply on `DEC-001`) and check why two `Archon-Deciso Agent` entries appeared in the Rovo picker.
3. **Bitbucket IP allowlist / Custom merge checks:** Re-run P3.2 from an allowlisted network/VPN or with IP allowlisting disabled.
4. **Submission packaging:** Record & upload YouTube demo video, optionally approve production Forge deploy + Developer Console Distribution installation link, and add both URLs to `README.md` before the 22 Dec 2026 deadline.


---

## 13. Rovo Identity & Agent Registration Remediation (branch `fix/rovo-identity-and-agent-registration`, base `bf2c293`)

### 13.1 Gate B `invalid decider format` — **VERIFIED root cause (code + runtime)**
- **Symptom (live, dev site):** `DEC-001` Gate B reported a schema error for `712020:…` account IDs.
- **Root cause:** `@adrkit/core@0.20.1` `schema/adr.schema.js` line 4 defines `Identity = /^(@[A-Za-z0-9-]+|team:[a-z0-9-]+|[^@\s]+@[^@\s]+\.[^@\s]+)$/` ("Expected @handle, team:slug, or an email address"). It is used by `deciders`, `consulted`, `informed`, `review.approvals`, `review.objections[].by`, `provenance.ratifiedBy`. `projectDecisionToAdr()` (`packages/engine/src/adrkit/gate-b.ts`) passed our raw Jira account IDs straight into `AdrFrontmatter.safeParse`. Confirmed by running `AdrFrontmatter.shape.deciders.safeParse(['712020:abc'])` → `success=false`.
- **Not a bug in** `requireActorId`, our approver eligibility, or approval persistence: those compare raw account IDs and never go through the adrkit schema.
- **Side effect worth knowing:** any non-handle ID (including test IDs like `acc-bob`) silently failed adrkit projection, so Gate B escalation/quorum pre-flight was effectively skipped for them. After the fix Gate B truly evaluates, so SEC-HIGH-01's derived quorum (2) now applies to those proposals. Three test fixtures that proposed a Gate-B-escalating decision with only one eligible approver were updated to supply two approvers (no assertion weakened).

### 13.2 Fix
- Canonical identity in our store is unchanged: the **original Atlassian account ID**. A reversible encoding is applied **only at the adrkit boundary** (`toAdrIdentity` / `fromAdrIdentity` in `gate-b.ts`): already-valid identities pass through; others become `@acct-<alnum with -xHH- escapes>`; whitespace/empty IDs are intentionally left invalid so they are still rejected. Applied to deciders, consulted, informed, approvals, objection authors, ratifiedBy, identity-directory principals/teams, codeowners/catalog owners and `humanRequestedBy`; the routed escalation target is decoded back to the original ID.
- No change to `requireActorId`, authorization, quorum, visibility or audit code. No validation disabled.
- Files: `packages/engine/src/adrkit/gate-b.ts`.

### 13.3 Regression tests
- New `packages/engine/test/colon-account-id-gate-b.test.ts` (4 tests): round-trip/injectivity/malformed handling; production `proposeDecision` → Gate B with colon IDs (no schema failure), outsider rejected, self-approval rejected, eligible approve, duplicate approval idempotent, quorum 2 enforced, original IDs preserved in `review.approvals`; empty and malformed actor IDs rejected.
- Updated fixtures (derived quorum now applies): `packages/engine/test/phase1-real-decisions.test.ts`, `apps/jira/src/__tests__/phase6-e2e-workflows.integration.test.ts`, `apps/bitbucket/src/__tests__/bitbucket-pr.integration.test.ts`.

### 13.4 Duplicate `Archon-Deciso Agent` — **no code defect found (external/stale registration)**
- `apps/jira/manifest.yml` declares exactly **one** `rovo:agent` (`archon-deciso-rovo`); the key has been unchanged since the first commit. The only other `rovo:agent` in the repo is `spikes/forge-manifest/manifest.yml` (different name "Decision Intelligence", placeholder app ID `11111111-…`, never deployed).
- Candidate external causes (not provable offline): the app installed twice / two environments on the same site, or a stale Rovo picker cache. **UNVERIFIED** — requires the Forge/Rovo admin view on the dev site (`forge install list -e development`, Atlassian Administration → Apps). No manifest change made.

### 13.5 Local validation (exact)
| Command | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run lint` | exit 0 |
| `npm test` | exit 0 — engine 180/180, bitbucket 6/6, jira 133/133 (**319 total**; was 315 + 4 new) |
| `npm run build` | exit 0 (existing >500 kB chunk warnings) |
| `forge lint` (jira) | 0 errors, 0 warnings, 1 expected `MAJOR_VERSION_RULE` approval (scope removal) → CLI exit 1; PermissionLinter "Unknown product" warning |
| `forge lint` (bitbucket) | exit 0, no issues |

### 13.6 Remaining live verification (NOT executed)
Deploy to development, `forge install --upgrade`, then: Rovo picker shows one agent; multi-action Rovo chat; Gate B on `DEC-001` shows no schema error with `712020:` IDs; authorised vs unauthorised approval; self-approval blocked; Gate A / Check Impact. Nothing in this section was run against the deployed app.


### 13.7 Post-Deployment Gate B Runtime Investigation & Stale-KVS Healing
- **Symptom after deploying `303a209`:** Live Rovo evaluation of `DEC-001` on `one-atlas-sqpm.atlassian.net` still returned `deciders.0: Expected @handle, team:slug, or an email address` even after `forge deploy -e development --approve MAJOR_VERSION_RULE` and `forge install --upgrade`.
- **Phase 1 — Deployment source & packaging (`[VERIFIED]`):**
  - Branch `fix/rovo-identity-and-agent-registration` at `303a209` (`main` untouched at `bf2c293`).
  - `packages/engine/src/adrkit/gate-b.ts` (`303a209`) contains `toAdrIdentity` / `fromAdrIdentity` applied at all 10 adrkit boundary points (lines 159–161, 190, 202, 204, 490, 497–498, 500–503, 514).
  - `@forge/bundler` (`NodeBundler`, Webpack `target: 'node18'`, `ts-loader`, standard Node resolution) resolves `@decision-intelligence/engine` via `node_modules/@decision-intelligence/engine` -> `packages/engine/package.json` `"exports": "./dist/index.js"` -> `packages/engine/dist/adrkit/gate-b.js`. `packages/engine/dist/adrkit/gate-b.js` (compiled `2026-12-20 23:12`) already contained `toAdrIdentity`. **Cause A (missing source) and Cause B (wrong resolver/action wiring) are ruled out.**
  - Build requirement: because Webpack bundles `packages/engine/dist/`, always run `npm run build` after editing `packages/engine/src/*` and before `forge deploy`.
- **Phase 2 & 3 — Actual Rovo execution path & verified root cause (`[VERIFIED]` — Cause D: stale persisted KVS cache + read-path defect):**
  - Live execution path: `apps/jira/manifest.yml` (`rovo:agent` `archon-deciso-rovo` -> action `ask-decision` -> `function: askDecision` -> `handler: index.askDecision`) -> `apps/jira/src/index.ts:25` -> `apps/jira/src/rovo/actions.ts:43` (`askDecision`) -> `readActionStore(ctx)` -> `readViewerStore('connected', rovoViewerId(ctx))` -> `readChunkedSnapshot` (Forge KVS) -> `store.getLatestGateB(decision.id)`. (`apps/jira/src/rovo/agent-tools.ts` / `src/rovo/index.ts` is unwired in `manifest.yml`.)
  - `GovernanceEngineStore.getLatestGateB()` (`packages/engine/src/store/memory-store.ts:216-218`) previously returned `this.gateBEvaluations.get(decisionId)` verbatim from KVS and **never invoked `evaluateGateB()`**. `this.gateBEvaluations.set(...)` only ran once at initial proposal creation (`submitDecisionProposalGateB`, line 424). The same cached map was read by `getDecisionDetail` (`apps/jira/src/resolvers/index.ts:636`) and `getDecisionsHistory` (`apps/jira/src/resolvers/index.ts:364`).
  - Because `DEC-001` was created before `303a209`, its pre-fix `GateBEvaluationResult` (`deciders.0: Expected @handle, team:slug, or an email address`) stayed persisted in `snapshot.gateBEvaluations['DEC-001']` and was returned unchanged after deploying `303a209`. `colon-account-id-gate-b.test.ts` previously tested only new proposals via `proposeDecision`.
  - Secondary leak fixed during trace: `evaluateGateB()` previously decoded `@acct-...` only on top-level `routeTarget.human` and `summary`, leaving raw `@acct-...` tokens inside `report.routing.target.human` and `report.results[].findings[].message` / `patch.deterministicFindings[].message`.
- **Phase 4 — Minimal remediation (no schema weakening, no stored-ID mutation):**
  - `packages/engine/src/adrkit/gate-b.ts`: added `decodeAdrIdentitiesInText()` and applied decoding across `decodedTarget`, `decodedReport`, and `decodedPatch` before returning from `evaluateGateB()`.
  - `packages/engine/src/store/memory-store.ts`: updated `getLatestGateB(decisionId)` to re-evaluate active proposals (`Draft` / `Proposed` / `In Review`) and heal finalized decisions only when a cached `schema-valid` rule failed (`status === 'fail'`). Read-only `GET` actions/resolvers operate on the viewer-scoped in-memory copy (`readViewerStore`), performing zero KVS writes, leaving `DEC-001`, stored `712020:...` IDs, `OBJ-1`, and the SHA-256 ledger intact. Genuinely malformed deciders still fail `AdrFrontmatter.safeParse`.
- **Phase 5 — Other `DEC-001` findings (quorum & `OBJ-1`, `[VERIFIED]`):**
  - `@adrkit/evaluator@0.20.1` `evaluatePass0` contains **zero** quorum, approval-count, or objection rules (verified in `node_modules/@adrkit/evaluator/dist/index.js`); Rovo summarizes `decision.review` returned alongside `latestGateB`.
  - Server-side enactment in `@decision-intelligence/engine` **explicitly enforces both**: `checkRatificationEligibility()` (`packages/engine/src/governance/lifecycle.ts:250-277`), called by `approveDecision()`, `ratifyProposal()`, and `supersedeDecisionAtomic()`, blocks transition to `Approved` when `decision.review.objections.some(o => !o.resolved)` OR `new Set(decision.review.approvals).size < decision.review.quorum`. Neither `DEC-001` nor `OBJ-1` was modified.
- **Regression tests added (4 new tests):**
  - `packages/engine/test/colon-account-id-gate-b.test.ts` (+2 tests, 6 total): stale pre-`303a209` `DEC-001` (`In Review`, `712020:...`, `OBJ-1`) healed with zero `@acct-` leak and intact ledger/objection; stale `Approved` decision healed without changing status while malformed decider still fails `schema-valid`.
  - `apps/jira/src/__tests__/rovo-gate-b-stale-kvs.integration.test.ts` (2 tests): end-to-end `@forge/kvs` + `askDecision` + `getDecisionDetail` + `getDecisionsHistory` healing with zero KVS revision bump; `approveDecision` blocks self-approval, blocks outsider, records eligible `1/1` approval, and still keeps `ratified: false` / `In Review` due to unresolved `OBJ-1`.
- **Local validation results after fix (exact):**
  | Command | Exit | Result |
  |---|---|---|
  | `npm run typecheck` | `0` | All 3 workspaces clean |
  | `npm run lint` | `0` | Zero errors, zero warnings |
  | `npm test` | `0` | **323 passed / 28 files** (`engine` 182/182 across 14 files, `bitbucket` 6/6 across 1 file, `jira` 135/135 across 13 files) |
  | `npm run build` | `0` | Refreshed `packages/engine/dist/` (`decodeAdrIdentitiesInText`, `hasCachedSchemaFailure` verified present), `apps/bitbucket/dist/`, `apps/jira/dist/`, and Vite UI bundles (existing >500 kB chunk warnings) |
  | `forge lint` (`apps/jira`) | `0` | `No issues found.` (pre-existing `PermissionLinter` `"Unknown product"` warning) |
- **Remaining live verification (NOT executed in this session):**
  - After authorized `forge deploy -e development` (no scope change expected; `npm run build` already refreshed `packages/engine/dist/`), re-run Rovo `Get decision details` (`ask-decision`) on `DEC-001` and confirm: `schema-valid` passes, no `Expected @handle` / `@acct-` text appears, `routeTarget` resolves to the original `712020:...` reviewer ID, `OBJ-1` remains unresolved, and Decision Detail / History views match.
