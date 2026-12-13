# Phase 2: Bitbucket Pull Request Checks

**Branch:** `feature/archon-real-decisions-phase1`  
**Status:** Implemented & verified against offline `@forge/manifest` schema + mocked Bitbucket/Forge Vitest suites (`apps/bitbucket` live workspace install `[UNVERIFIED]` until installed in a Bitbucket Cloud workspace).

---

## 1. Verified Forge Bitbucket Capabilities (`developer.atlassian.com` & `@forge/manifest`)

| Capability | Identifier / Endpoint | Required Scopes | Behaviour | Verification |
|---|---|---|---|---|
| **PR Events** | `avi:bitbucket:created:pullrequest`, `avi:bitbucket:updated:pullrequest` | `read:pullrequest:bitbucket` | Fires when a PR is created/updated; skips `selfGenerated: true`. Payload omits diff & description, so details and diff are fetched via REST. | **[VERIFIED docs + `@forge/manifest`]** |
| **Diff & Source Read** | `api.asApp().requestBitbucket(route'/2.0/repositories/{ws}/{repo}/pullrequests/{id}/diff')` & `/src/{ref}/.archon-deciso/governance.json` | `read:repository:bitbucket` | Retrieves unified diff, changed paths, `package.json` dependency hunks, and repo governance snapshot. | **[VERIFIED docs + tests]** |
| **PR Comment Upsert** | `GET/POST/PUT /2.0/repositories/{ws}/{repo}/pullrequests/{id}/comments` | `write:pullrequest:bitbucket` | Creates or updates a single comment marked `<!-- archon-deciso-pr-report -->` containing Decision IDs, graph path, and rule evidence. | **[VERIFIED schema + tests]** |
| **Custom Merge Check** | `bitbucket:mergeCheck` (`triggers: [on-code-pushed]`) | `read:pullrequest:bitbucket` | Returns `{ success, message }`. Returning `success: false` blocks merging when marked Required by an admin. **Archon-Deciso ALWAYS returns `success: true`** (`Advisory only (merge not blocked): ...`) so merges are never blocked. | **[VERIFIED docs + `@forge/manifest`]** |
| **Cross-Product Storage Boundary** | Forge `app.compatibility` & `@forge/kvs` | `storage:app` | Forge `app.compatibility` supports Jira + Confluence only (not Bitbucket workspaces). Forge KVS is strictly isolated per installation (`Jira site !== Bitbucket workspace`). | **[VERIFIED `app-compatibility` doc]** |

---

## 2. Architecture & Cross-Product Decision Portability

1. **Shared Engine Module ([packages/engine/src/pr/bitbucket-pr.ts](file:///Users/apple/Codegeist2026/Decision-Intelligence/packages/engine/src/pr/bitbucket-pr.ts)):**
   - `evaluatePullRequestChange(store, input)` parses unified diffs and `package.json` dependency changes via `parseSubjectDiffs` and runs Gate A (`evaluateChangeGateA` / `previewChangeImpact`), returning `evaluation`, non-blocking `advisoryMergeCheck` (`success: true` always), and `markdownReport`.
   - `exportGovernanceSnapshotBundle` & `parseGovernanceSnapshotBundle` produce/verify a SHA-256-checksummed `.archon-deciso/governance.json` bundle (`archon-deciso.governance-snapshot.v1`).
2. **Companion Bitbucket Forge App ([apps/bitbucket/](file:///Users/apple/Codegeist2026/Decision-Intelligence/apps/bitbucket/manifest.yml)):**
   - Loads governance state in priority order: (1) `.archon-deciso/governance.json` on the PR destination commit/branch, (2) Bitbucket workspace KVS `governance:snapshot`, (3) `[SAMPLE]` baseline fallback.
   - Runs `prEventTrigger` (`avi:bitbucket:created:pullrequest` / `updated:pullrequest`) and `advisoryMergeCheck` (`on-code-pushed`).
3. **In-Jira PR Checks & Snapshot Exporter ([PullRequestAnalyzer.tsx](file:///Users/apple/Codegeist2026/Decision-Intelligence/apps/jira/src/ui/components/PullRequestAnalyzer.tsx)):**
   - Resolvers `evaluatePullRequestDiff` and `exportGovernanceSnapshot` run the exact same engine logic directly against live Jira KVS decisions and generate copyable `.archon-deciso/governance.json` bundles.

---

## 3. Acceptance Test Case Coverage

- **Mandatory Case (`DEC-002` + `ioredis`):** Adding `+"ioredis": "^5.4.1"` to `services/payment-processing/package.json` on `payment-processing-service` classifies `CONFIRMED_VIOLATION` citing `DEC-002`, rule evidence, recommendation, and `advisoryMergeCheck.success === true` (non-blocking) — verified in both engine tests (`phase2-bitbucket-pr.test.ts`) and Bitbucket app integration tests (`bitbucket-pr.integration.test.ts`).
