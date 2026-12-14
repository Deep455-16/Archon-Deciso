# Enterprise Readiness Report — Archon-Deciso

Branch: `feature/archon-enterprise-readiness`. Deployed to the **development** environment only:
- `Archon-Deciso` (Jira): `one-atlas-sqpm.atlassian.net: Jira` (`5b6010da-329c-4a6a-a098-5f14ff3669f7`), `development`, Version `2`, `Up-to-date`
- `Archon-Deciso Bitbucket`: `https://bitbucket.org/one-atlas-sqpm/: Bitbucket` (`ed50ceb7-99ee-4159-8f6a-efb3cdce5bc2`), `development`, Version `2`, `Up-to-date`, scopes `read:pullrequest:bitbucket`, `write:pullrequest:bitbucket`, `read:repository:bitbucket`, `storage:app`

## 1. Automated Tests, Build & Visual Check (2.C)

| Check | Status | Result |
|---|---|---|
| Engine unit/scenario suite (`packages/engine`) | VERIFIED | 166 passed (12 files; includes 3 synthetic enterprise tests) |
| Bitbucket PR app suite (`apps/bitbucket`) | VERIFIED | 6 passed (1 file; includes unavailable-snapshot isolation test) |
| Jira app suite (`apps/jira`) | VERIFIED | 104 passed (8 files; includes 7 Part 2 isolation tests + 3 connected scenario/regression tests) |
| Build / Typecheck / ESLint (`src`) | VERIFIED | Clean across all 3 workspaces (`vite build` issue-panel & global-page succeeded) |
| `forge lint` (`apps/jira`, `apps/bitbucket`) | VERIFIED | No issues found (Forge permission linter printed an "Unknown product" warning for Jira) |
| Visual Browser Check 2.C (`http://localhost:4173` preview) | VERIFIED | `1440x900` dark/light & collapsed sidebar `68px` (`12/12` icons, persisted across reload), `820x1024` tablet, `390x844` mobile zero horizontal overflow (`deltaX: 0px`), `0` console errors, `0` failed requests |

## 2. Live Jira & Rovo Verification (Check 2.A — `https://one-atlas-sqpm.atlassian.net`) — VERIFIED
- **Deployed Global Page (`/jira/apps/54957888-22bd-49c0-aa68-194f7eb8ed9e/...`)**: Opened in Connected mode by default (`Connected` selected, zero Demo Sandbox banner).
- **Decisions History (`Connected`)**: `0 Persisted` empty state displayed; zero `[SAMPLE]` decisions shown or leaked.
- **Jira REST v3 Integration (`Sync Projects & Issues`)**: Authenticated as `Deep Mundra` (`712020:3a8d5777-09b7-4859-ad64-1c769b363d5c`), retrieved **25 live Jira projects** (`CLSD`, `CX`, `DESIGN`, `ENGS`, `EO`, `FAC`, `HAM`, `HR`, `INV`, `ITO`, `ITS`, `LEO`, `MC`, `MOB`, `MOBL`, `MP`, `MPLAT`, `MS`, `MSD`, `PLAT`, `PROC`, `SALES`, `SECOPS`, `TALLY`, `TD`), synced `60` components (`16` org graph nodes, `20` org subjects), and evaluated **20 real Jira issues** (`ENGS-30`, `CX-1`, `CX-7`..`10`, `HR-87`..`99`, `ITO-9641` — all honestly `NOT_GOVERNED` because Connected org storage holds `0` enacted decisions).
- **Live Issue Panel (`/browse/ENGS-30`) & Gate A**: Rendered cleanly in Connected mode (`Effective: NOT_GOVERNED`, `Confidence: none`, `0 Findings`, honest abstention).
- **Rovo Intelligence Persistence Across Reload**: Ran unseen query (`Kafka event bus between customer portal and support ticketing`), received `Task: infrastructure-migration` + honest missing-evidence abstention (`Cited Decisions (0)`), reloaded browser (`page.reload()`), and confirmed thread persisted in Forge KVS (`Investigations (2)`).
- **Live Atlassian Rovo Chat (`Archon-Deciso Agent`)**: Tested all prompt groups in Jira `Ask Rovo`:
  - `ENGS-30` evaluation -> `NOT_GOVERNED` + abstention; `Redis` decision search -> empty; pending approvals/exceptions -> empty (Connected mode only).
  - `ask-whatif` on `DEC-002` -> failed cleanly (`Target decision "DEC-002" not found for what-if simulation`, confirmed in live `forge logs -e development` timestamp `2026-12-14T10:57:04.165Z`).
  - `ask-pr-diff` (`ioredis@5.3.0`) -> `NOT_GOVERNED`, `Success (Advisory Only)` against empty Connected store.
  - `ask-evaluate-proposal` (`Adopt Redis cache`) -> Gate B Pass-0 `ESCALATE` (`one-way-door`, `decider-resolvable` warn, target `unresolved`) + contextual follow-up returning exact provenance.
  - Missing-evidence query (`quantum-hologram shaders on Mars rovers`) -> honest abstention.

## 3. Live Bitbucket PR Verification (Check 2.B — `one-atlas-sqpm/archon-pr-test`) — PARTIALLY VERIFIED / BLOCKED
- **VERIFIED (`forge install`)**: Installed `Archon-Deciso Bitbucket` (`ed50ceb7-99ee-4159-8f6a-efb3cdce5bc2`) into `https://bitbucket.org/one-atlas-sqpm/` in `development` ONLY with exact 4 scopes (`read:pullrequest:bitbucket`, `write:pullrequest:bitbucket`, `read:repository:bitbucket`, `storage:app`), Status `Up-to-date`.
- **BLOCKED (Live PR creation & event test in `one-atlas-sqpm/archon-pr-test`)**:
  - `https://bitbucket.org/one-atlas-sqpm/archon-pr-test` returned **HTTP 404** (`Repository not found`).
  - `https://bitbucket.org/one-atlas-sqpm/`, `workspace/overview/`, and `workspace/settings` returned **HTTP 403** (`You're currently blocked from this page... request disabling IP allowlisting to add your IP address (49.43.177.7)`).
  - `apps/bitbucket` `forge logs -e development` returned empty output (no PR triggers have executed yet).
- **Where `apps/bitbucket` reads `DEC-002` from (code-verified in `apps/bitbucket/src/index.ts`)**:
  1. Primary: repository file `.archon-deciso/governance.json` on the PR's destination branch/commit via `GET /2.0/repositories/{workspace}/{repo}/src/{ref}/.archon-deciso/governance.json` (`fetchRepoGovernanceSnapshot`). Must pass `parseGovernanceSnapshotBundle` SHA-256 verification.
  2. Secondary: Bitbucket workspace Forge KVS key `governance:snapshot` (only if repo file is missing).
  3. Zero `[SAMPLE]` fallback: if neither exists, throws `PrAnalysisFailure('unavailable', ...)`; if corrupted/tampered, throws `PrAnalysisFailure('failed', ...)`.
  4. Note on origin of `.archon-deciso/governance.json`: `DEC-002` (`[SAMPLE] Payment services must not introduce Redis as an external dependency`) only exists in Demo Sandbox (`demo:*` keyspace) or when a real Connected-mode decision is proposed and approved; exporting Demo Sandbox snapshot was tested in Jira (`checksumSha256: cc7efe4fdc78a6d350dc39f02aef2bfa138fd8df63065adae93803ce1c7801b5`, `4` decisions, `2026-12-14T10:54:49.173Z`).

## 4. Synthetic Benchmark & Remaining Limitations
- Synthetic accuracy benchmark (`packages/engine/test/enterprise-scenarios-and-accuracy.test.ts`, generated in-test, `isSample: false`): **6/6** labelled cases, p95 `2.65 ms`, `56 ms` across 200 evaluations over a 500-node chain. Not real customer workload telemetry.
- External company scale validation & live Bitbucket `ioredis` PR event delivery remain blocked until `49.43.177.7` is allowlisted (or IP allowlisting disabled / VPN active) and `one-atlas-sqpm/archon-pr-test` is created/accessible.
