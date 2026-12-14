# Enterprise Readiness Report — Archon-Deciso

Branch: `feature/archon-enterprise-readiness`. Deployed to the **development** environment only (`one-atlas-sqpm.atlassian.net: Jira` Version 2 `Up-to-date`; Bitbucket app deployed but not yet installed).

## 1. Verified by automated runs & local browser visual check

| Check | Result |
|---|---|
| Engine tests (`packages/engine`) | 166 passed (12 files; includes 3 synthetic enterprise tests) |
| Bitbucket app tests (`apps/bitbucket`) | 6 passed (1 file; includes unavailable-snapshot isolation test) |
| Jira app tests (`apps/jira`) | 104 passed (8 files; includes 7 Part 2 isolation tests + 3 final cross-verification & UI regression tests) |
| Build / Typecheck / ESLint (`src`) | Clean across all 3 workspaces (`vite build` issue-panel & global-page succeeded) |
| `forge lint` (`apps/jira`, `apps/bitbucket`) | No issues found (Forge CLI permission linter printed an "Unknown product" warning for Jira) |
| `forge deploy -e development` | Both `apps/jira` and `apps/bitbucket` deployed (`one-atlas-sqpm.atlassian.net: Jira` Version 2 `Up-to-date`) |
| Visual Browser Check 2.C (`http://localhost:4173` preview) | **VERIFIED** via built-in browser (`1440x900` dark/light & collapsed sidebar `68px` persisted, `820x1024` tablet, `390x844` mobile zero horizontal overflow after wrapping header controls; `0` console errors, `0` failed network requests) |

## 2. Genuine defects caught & fixed during cross-verification
1. **Missing `Approval Center` route & view (`LandingPage` -> `App.tsx`)**: Added `apps/jira/src/ui/components/ApprovalCenter.tsx` wired to `approveDecision`, `rejectDecision`, `approveException`, `rejectException`, and registered `approvals` in `navItems` and route rendering.
2. **Collapsed sidebar (`68px`) icon visibility**: Added crisp monochrome icon badges across all 12 navigation items in `apps/jira/src/ui/global-page/App.tsx` (`12/12` visible when collapsed).
3. **`RovoIntelligenceCenter` mode-switch & `initialPrompt` isolation**: Switching `Connected` <-> `Demo Sandbox` now clears stale thread state and reloads `listInvestigations` for the selected mode; `initialPrompt` updates prefill `query`.
4. **Mobile `390x844` header button horizontal overflow**: Added `flexWrap: 'wrap'` on header action controls in `App.tsx` and hid `.ad-collapse-btn` below `960px` in `theme.css` (`deltaX: 0px` verified in browser).

## 3. Data isolation & connected scenario verification (automated integration + preview)
- Connected mode reads/writes only `org:*` KVS keys, starts empty (`getDecisionsHistory` returns `[]` even after Demo Sandbox is opened), and throws if `isSample` records attempt persistence into `org:*`.
- Demo Sandbox uses separate `demo:*` keys and is opt-in via the header switch (`Demo Sandbox` amber warning banner).
- Rovo actions are connected-mode only; Jira API `403` and `500` errors propagate honestly without sample fallback.
- Bitbucket analysis throws `PrAnalysisFailure('unavailable', ...)` when no governance snapshot exists; no `[SAMPLE]` fallback.
- `apps/jira/src/__tests__/final-cross-verification.integration.test.tsx` verifies all 9 enterprise scenarios + Decisions History on non-sample `org:*` records (with mocked `@forge/kvs` and `@forge/api`).

## 4. Synthetic benchmark (NOT real organisation data)
From `packages/engine/test/enterprise-scenarios-and-accuracy.test.ts` (6 services, 2 approved decisions, generated in-test):
- Labelled classification cases: **6/6 correct** (direct violations, unrelated changes, removal case, decision-scoped negative). Small synthetic suite only.
- p95 per-evaluation latency: `2.65 ms` (single run, one machine).
- Transitive case (change on `checkout-web`, two hops from governed `ledger-service`): classified `POTENTIAL_CONFLICT`.
- Scale: 200 evaluations over a 500-node dependency chain completed in `56 ms` total.

## 5. BLOCKED — Requires user authentication & workspace installation approval
- **Check 2.A — Live Jira & Rovo Chat (`https://one-atlas-sqpm.atlassian.net`): BLOCKED (`AUTH_REQUIRED`)** — built-in browser redirected to `https://id.atlassian.com/login`. User must sign in to test the deployed Global Page, Decisions History, Investigation persistence, and live Rovo Chat across the 10 actions.
- **Check 2.B — Bitbucket workspace installation & live PR event (`https://bitbucket.org/dashboard/overview`): BLOCKED (`AUTH_REQUIRED` & Not Installed)** — `forge install list` confirms `Archon-Deciso Bitbucket` is not installed anywhere, and Bitbucket Cloud redirected to `https://id.atlassian.com/login`. User sign-in and workspace approval are required before installing and opening an unmerged `ioredis` test PR.
- Real-company-scale evaluation against live customer Jira/Bitbucket history: cannot run until live cloud authentication is completed.
