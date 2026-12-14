# Enterprise Readiness Report — Archon-Deciso

Branch: `feature/archon-enterprise-readiness`. Deployed to the **development** environment only.

## 1. Verified by automated runs

| Check | Result |
|---|---|
| Engine tests (`packages/engine`) | 166 passed (includes 3 new enterprise tests) |
| Bitbucket app tests | 6 passed |
| Jira app tests | 101 passed (includes 8 data-isolation tests) |
| Typecheck / build / ESLint (src) | clean |
| `forge lint` (jira, bitbucket) | no issues (permission linter printed an "Unknown product" warning for jira) |
| `forge deploy -e development` | both apps deployed |

## 2. Data isolation (Part 2)
- Connected mode reads/writes only `org:*` KVS keys, starts empty, and refuses to persist records flagged `isSample`.
- Demo Sandbox uses separate `demo:*` keys and is opt-in via the header switch.
- Rovo actions are connected-mode only; Jira API failures (500/403) propagate as errors, not sample answers.
- Bitbucket analysis throws "unavailable" when no governance snapshot exists; no sample fallback.
- Tests: `apps/jira/src/__tests__/part2-data-isolation.integration.test.ts` (8 tests) plus Bitbucket Test 6.
- Not covered by a dedicated jira-app test: Bitbucket API failure (covered only in the bitbucket package).

## 3. Synthetic benchmark (NOT real organisation data)
From `packages/engine/test/enterprise-scenarios-and-accuracy.test.ts` (6 services, 2 approved decisions, generated in-test):
- Labelled classification cases: **6/6 correct** (direct violations, unrelated changes, a removal case, a decision-scoped negative). Tiny sample: this shows the logic is consistent, not real-world accuracy.
- p95 per-evaluation latency: ~2.65 ms (single run, one machine).
- Transitive case (change on `checkout-web`, two hops from the governed `ledger-service`): classified **POTENTIAL_CONFLICT**, not a confirmed violation.
- Scale: 200 evaluations over a 500-node dependency chain took ~56 ms total.

## 4. NOT verified (honest status)
- **Live Rovo chat / registered agent in a real Jira site: BLOCKED** — needs a signed-in Jira browser session.
- **Bitbucket PR check on a real PR: BLOCKED** — the Bitbucket app is deployed but not installed in any workspace, so the ioredis scenario has not run end to end.
- **Visual browser inspection (desktop/tablet/mobile, light/dark): NOT DONE** — the browser subagent hit a quota limit. Layout code exists (collapsible sidebar, mobile drawer, theme toggle) but was not visually checked.
- Real-company-scale accuracy: not measurable without real data.
- Jira REST sync (projects/components/issues) is covered by mocks only, not by a live site run.
