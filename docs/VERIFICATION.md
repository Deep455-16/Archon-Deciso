# Phase 0 – Verification report

*Decision Intelligence · Codegeist 2026 · written 2026-12-11 · no application code exists yet.*

Tags: **[VERIFIED]** = observed by me in this session (source, doc page or command output named). **[ASSUMPTION]** = reasoned, not observed. **[UNVERIFIED]** = could not be checked here; needs the test named next to it.

Raw evidence: Direct `developer.atlassian.com` URLs and short notes are cited inline below (`docs/evidence/atlassian-docs/` is git-ignored per repository rules). Reproducible spike code and measurements are in [`spikes/`](../spikes/) and [`docs/evidence/spike-results.md`](evidence/spike-results.md).

> **How docs were read.** The Forge MCP server (`https://mcp.atlassian.com/v1/forge/mcp`) and ADS MCP server (`https://mcp.atlassian.com/v1/ads/public/mcp`) are configured in the workspace `.mcp.json` **[VERIFIED]**, but no MCP tool for them was exposed in this runtime session, so I did **not** invoke them **[VERIFIED]**. Instead, I fetched 50 current `developer.atlassian.com` pages directly via HTTPS (dated "Last updated" Aug–Dec 2026 on each page) **[VERIFIED]**, inspected the locally installed Forge AI Plugin skills under `.gemini/skills/` (`forge-app-builder/SKILL.md` + `references/{plan-only,custom-ui,storage-and-residency}.md`, `forge-connector/SKILL.md`, `forge-app-review/SKILL.md`) **[VERIFIED]**, and ran the locally installed Forge CLI `16.1.0` (`@forge/manifest@13.10.0`) **[VERIFIED]**.

---

## 0. Blockers found (need you)

| # | Blocker | Evidence | What I need |
|---|---|---|---|
| B1 | **No Forge Developer Space and Developer Terms not accepted.** `forge create` cannot run, so I could not deploy or install a spike app. | `forge developer-spaces list` → "You are not currently a member of a Developer Space". `forge create … --non-interactive` → `MISSING_INPUT: --developer-space-id, --accept-terms` | Create a Developer Space (developer.atlassian.com/console) and accept the Developer Terms/pricing yourself. I will not accept legal terms for you. |
| B2 | **No dev site known.** Real-run checks (CSP in the Atlassian iframe, `rovo:mcp` external client, Bitbucket events, graph connector) need an installed app. | `forge site provision` exists (demo site, 90-day, doc: provision-a-demo-development-site) | Either a dev site URL, or permission to run `forge site provision`. For Bitbucket P1: a Bitbucket Cloud **workspace** you admin. |
| B3 | Server-side `forge lint` rejects an unregistered app ID ("Your app could not be found"). | `forge lint` output | Resolved by B1. Meanwhile I validated manifests offline against the schema bundled in the CLI (§C.9). |

Everything marked "real run" below that depends on B1/B2 is therefore **[UNVERIFIED]** until you unblock it. I did not fake any of it.

---

## A. Reference repositories

Commit pins: precedent `81c3a81789d6219bcd4c8a23b5195fe28e475fcc`, adrkit `6df07742914734ee353858607505f60b1ef931da`, DecisionOS `af288e9f1e6c6c097e3eccd30f3b97a85ac22a69` **[VERIFIED]**. `git status --short` was **clean (0 modified/untracked files) in all three before and after** my work **[VERIFIED]**. I ran precedent's tests only on a **copy** in `/tmp` so no `node_modules` landed in the reference tree **[VERIFIED]**.

### A.1 precedent — MIT, competing Codegeist entry (ideas only)

- **Opened:** `README.md`, `app/manifest.yml`, `app/package.json`, `app/ui/package.json`, file inventory (`app/src/**`, `app/test/**`, `app/ui/src/**`, `scripts/`, `demo/`), export signatures of `app/src/lib/{store,check,guard,guardrails,health,tripwire,brief,hint,graph}.js`, `LICENSE` (MIT, © 2026 qybaihe). I read behaviour at the level of file headers and exported symbols; I did **not** copy or paraphrase its logic.
- **Stack:** plain JavaScript (no TypeScript), Forge `nodejs24.x`, `@forge/api ^8.4`, `@forge/kvs ^2.1`, `@forge/resolver ^2`, `@forge/events ^3`, `@forge/teamwork-graph ^5.3`, Custom UI with React 18 + Vite 5, **no Atlaskit dependency** in `app/ui/package.json`. **[VERIFIED]**
- **Data model:** flat KVS keys (`decision:`, `source:`, `check:`, `meta:`), guardrail "avoid/prefer" terms per decision. No relationship graph in the structural sense; `lib/graph.js` is the **Teamwork Graph publisher**, not a dependency graph. **[VERIFIED: file header]**
- **Matching:** extracted avoid/prefer terms, direction-aware phrase matching, BM25 (`check.js: buildIndex, bm25, checkWork`), path/package "guards" (`guard.js`).
- **Absent (grep over `app/src`, `README.md`, `DEMO_SCRIPT.md` for transitive/depends_on/bitbucket/pull request/quorum/what-if/drift/as-of → no functional hits):** transitive graph, Bitbucket PR analysis, approval quorum, what-if, drift, as-of. **[VERIFIED]**
- **Tests:** `node --test`, 68 tests. **I ran them on a copy: 68 pass, 0 fail** (`npm ci --ignore-scripts && npm test`). **[VERIFIED]**
- **Claim to note:** its README states that on their test sites the external `rovo:mcp` endpoint authenticated but refused `tools/list`, while the tools work inside Rovo Studio. That is *their* report, **[UNVERIFIED by me]** — I will test this myself (§C.7).
- **Inaccessible:** nothing; `demo/` binaries/screenshots not inspected.

### A.2 adrkit — Apache-2.0 (schema/ also CC0)

- **Opened:** root `package.json`, `NOTICE`, `LICENSE`, `schema/LICENSE`; `packages/{core,evaluator}/package.json`; `core/src/index.ts`; `core/src/schema/adr.schema.ts`; `core/src/affects/{index.ts,matchers/path.ts,matchers/package.ts}`; `core/src/temporal/{window.ts,decisions.ts}`; `core/src/transition/review.ts` (signatures); `evaluator/src/{index.ts,pass0.ts,routing/route.ts,routing/accepted-assertion.ts}`; test inventory.
- **Packages:** `@adrkit/core@0.20.1`, `@adrkit/evaluator@0.20.1`, both **published on npm** with Apache-2.0 **[VERIFIED: `npm view`]**. Built with Bun (`bun.lock`, `bun test`); published artefacts are plain `dist/*.js` for Node ≥ 22.
- **Data model (`adr.schema.ts`):** `AdrFrontmatter` (zod 4): `status` ∈ draft/proposed/accepted/rejected/superseded/deprecated; `scope`; `reversibility` (one-way-door/two-way-door/unknown); `blastRadius`; `supersedes/supersededBy/relatesTo/conflictsWith`; `affects[]` matchers of type path/entity/package/resource/api/data with `negate`; `assertions[]`; `provenance` (human/agent, `ratifiedBy`); `review` (tier auto/async/arb, `slaDays`, `quorum`, `approvals`, `objections{resolved}`); `reviewBy`; `complianceControls`; cross-field refinements (superseded⇒supersededBy, machine-authored⇒human ratifier, one-way-door⇒no auto tier).
- **Matching:** `resolveAffects({records, changedFiles, snapshots:{changedDependencies}})` → matches with fired matchers. Path = picomatch (dotfile aware, leading-slash rejected). Package = `name[@semver-range]` via `semver.satisfies`. **Direction-blind:** a `ChangedDependency` is `{name, version}` with no added/removed flag. **[VERIFIED: source + run]**
- **Time travel:** `decisionWindowFor / standingAsOf / resolveDecisionsAsOf`: half-open window `[date, successor.date)`, `deprecated ⇒ undetermined` (honest about what is derivable), rejected ⇒ history.
- **Evaluator:** `evaluatePass0` evaluates a *proposed ADR* against the corpus (11 rules, 8 escalation triggers, routes to a named human, never approves). It answers "is this new decision record sound?", **not** "does this Jira issue/PR contradict decisions?" → poor fit for our core path (§B).
- **Tests:** 229 `*.test.ts` files under `packages/`; **not run** (needs Bun; `which bun` → not found). **[UNVERIFIED]** I instead exercised the published packages directly (§C.6).
- **Dependency versions:** core → `zod ^4.6.6`, `yaml ^2.9.1`, `semver ^7`, `picomatch ^4`; evaluator → `@adrkit/core`, `jsonpath-rfc9535 1.3.0`.
- **Inaccessible:** nothing. `site/`, `portal/`, `ci/` not read.

### A.3 DecisionOS — MIT (concepts only)

- **Opened:** `README`/`LICENSE` (MIT © 2025-2026 shafaypro), `package.json` (Next.js app, `@prisma/client ^7.8`), `prisma/schema.prisma` model list (Workspace, User, Decision, DecisionVersion, DecisionRelation, DecisionReview, DecisionEvent, ActionItem, AuditLog, Slack*, …), and **export signatures only** of `src/lib/{decision-health,decision-quality,similarity,decision-retrieval,graph-layout}.ts`.
- **Concepts seen:** health buckets (`computeDecisionHealth`), record-quality rubric (`scoreDecisionQuality`), Jaccard similarity for re-decide (`similarity`, threshold 0.25), retrieval + cited-answer prompt (`rankDecisions`, `buildAskPrompt`, `extractCitedIndices`), versions + relations + reviews + action items.
- **Runtime:** Next.js + Prisma + Postgres + Slack/SSO/email: **cannot run on Forge** (needs Node server, DB, outbound services). No code will be used.
- **Tests:** 38 test files under `tests/`; **not run** (would require `npm ci` of a full Next/Prisma tree and a database for `integration/`). **[UNVERIFIED]**
- **Inaccessible:** nothing.

---

## B. Capability reuse / reject matrix

Forge-runtime column: **OK** = verified to load/run on Node 24 (§C.6) or trivially pure TS; **N/A** = not applicable.

| # | Capability | Repo | File path | Symbol | Decision | License implication | Forge-runtime |
|---|---|---|---|---|---|---|---|
| 1 | Path-glob matching | adrkit | `packages/core/src/affects/matchers/path.ts` | `matchPathPattern` | **Dependency** (`@adrkit/core`) | Apache-2.0; ship `NOTICE`, list in THIRD_PARTY | OK (ran) |
| 2 | Package@range matching | adrkit | `…/matchers/package.ts` | `matchPackagePattern`, `parsePackagePattern` | **Dependency**; direction logic is **ours** (core is direction-blind) | same | OK (ran) |
| 3 | `affects` as decision→code contract (types path/package/entity…) | adrkit | `core/src/schema/adr.schema.ts` | `AffectsMatcher` | **Dependency** for schema validation + ADR export interop; our internal model is a superset | Apache-2.0; schema/ is CC0 | OK (ran) |
| 4 | Whole-corpus `resolveAffects` | adrkit | `core/src/affects/index.ts` | `resolveAffects` | **Reimplement** over our graph (needs transitive paths, direction, Jira/PR nodes). Used as an *oracle in tests* for path/package parity | – | OK (ran) |
| 5 | Validity windows / as-of | adrkit | `core/src/temporal/window.ts` | `decisionWindowFor`, `standingAsOf`, `isInvertedWindow` | **Dependency** (pure; no clock) | Apache-2.0 | OK (ran) |
| 6 | As-of decision resolution | adrkit | `core/src/temporal/decisions.ts` | `resolveDecisionsAsOf` | **Reimplement** (our "as-of" is per *change*, on graph-resolved decisions + exception/audit snapshots), keeping adrkit's half-open semantics and "deprecated ⇒ undetermined" | idea; mark in TRACEABILITY | OK |
| 7 | Review governance (approve/object, quorum) | adrkit | `core/src/transition/review.ts` | `approveAdrSource`, `objectAdrSource`, `resolveObjectionAdrSource` | **Reimplement** (functions edit Markdown *source text*; we store structured records in KVS). Adopt rules: ratify only with quorum met and no unresolved objection; no self-approval | idea | OK |
| 8 | Reversibility / blastRadius / supersession lint | adrkit | `core/src/schema/adr.schema.ts`, `evaluator/src/rules/supersession-consistent.ts` | fields; `evaluateSupersessionConsistent` | **Reimplement** fields + cycle/contradiction lint | idea | OK |
| 9 | Pass-0 proposal evaluation + escalation triggers (**Gate B**) | adrkit | `evaluator/src/pass0.ts`, `routing/route.ts` | `evaluatePass0`, `createTargetResolutionRegistry`, `createAssertionEngineRegistry` | **Dependency** (`@adrkit/evaluator@0.20.1` pinned): builds in-memory `Pass0Input` snapshot bundle from KVS corpus + graph targets; routes to named human, never auto-approves | Apache-2.0; ship `NOTICE`, list in THIRD_PARTY | OK (ran & bundled) |
| 10 | `@adr-id` markers in code/PR text | adrkit | `core/src/markers/{scan,resolve}.ts` | `resolveSourceMarkers` | **Reimplement** (regex over PR title/description/commit messages; core's `read.ts` imports `node:fs` and is file-oriented) | idea | OK |
| 11 | Graveyard retrieval | adrkit (concept) | `core` status bucket `history` | – | **Reimplement** (retrieve rejected/superseded, label "do not re-propose") | idea | OK |
| 12 | Backfill / MADR import | adrkit | `core/src/import/*` | `importMadr…` | **Reimplement** as "candidate decisions" from Confluence/Jira text, never auto-ratified (core's importer is filesystem-based) | idea | N/A |
| 13 | Lifecycle state machine | DecisionOS | `prisma/schema.prisma` (Decision.status), `src/app/api/decisions/[id]/supersede/route.ts` | enum + route | **Reimplement** in TS with an explicit transition table and atomic supersede via KVS transaction | MIT; concept only | OK |
| 14 | Health signals | DecisionOS | `src/lib/decision-health.ts` | `computeDecisionHealth`, `HEALTH_META` | **Reimplement** (healthy/overdue/stale/orphaned/superseded-unreviewed) with our own thresholds | MIT; concept only | OK |
| 15 | Record-quality score | DecisionOS | `src/lib/decision-quality.ts` | `scoreDecisionQuality` | **Reimplement** (P2) with our own rubric | concept only | OK |
| 16 | Re-decide detector | DecisionOS | `src/lib/similarity.ts` | `similarity` | **Reimplement** via our BM25 index (not Jaccard) | concept only | OK |
| 17 | Grounded Q&A + retrieval-only fallback | DecisionOS | `src/lib/decision-retrieval.ts` | `buildAskPrompt` | **Reimplement** as: deterministic retrieval first, Rovo explains, abstain if no evidence | concept only | OK |
| 18 | Outcome reviews / action items / audit log | DecisionOS | `schema.prisma` DecisionReview, ActionItem, AuditLog | models | **Reimplement** (P2 outcome reviews; P0 audit ledger designed by us) | concept only | OK |
| 19 | Slack/SSO/email/Anthropic/rate-limit | DecisionOS | `src/lib/{slack,sso,email,anthropic,…}` | – | **Reject** (external services, extra LLM provider) | – | N/A |
| 20 | BM25 retrieval | precedent | `app/src/lib/check.js` | `buildIndex`, `bm25` | **Reimplement independently** from the BM25 formula (Robertson/Zaragoza) with our own tokenizer/fields; no precedent code read beyond signatures | MIT; do not copy | OK |
| 21 | Direction-aware matching | precedent (idea) | `app/src/lib/check.js` | – | **Reimplement** from our own design: structured *intent* (introduce/remove/modify) on typed things, not phrase windows | idea only | OK |
| 22 | Create-time warning, issue panel, Done gate, radar, issue-property/JQL, agent brief, tripwires, TWG publish, Rovo agent, MCP | precedent | manifest + `gate.js`, `lib/brief.js`, `lib/tripwire.js`, `lib/graph.js`, `actions.js` | – | **Match, then exceed** (see DIFFERENTIATION.md); **no code reuse** | MIT; credit in README as inspiration | OK |
| 23 | Guardrail prose extraction ("do not introduce X") | precedent | `lib/guardrails.js` | `extractGuardrails` | **Reject** as the core mechanism (we use *typed* constraints authored/ratified by humans, so we never "guess" a rule from prose); optional P2 "suggest candidate constraints" | – | – |

**Key decision for adrkit (approved for Phase 1+):** consume both `@adrkit/core@0.20.1` (pinned) and `@adrkit/evaluator@0.20.1` (pinned) — `@adrkit/core` powers schema interop, glob/semver matchers, and as-of validity windows in **Gate A** (our change gate), while `@adrkit/evaluator` (`evaluatePass0`) runs on an in-memory `Pass0Input` snapshot bundle constructed from KVS data to power **Gate B** (our decision-proposal & supersession gate).

---

## C. Atlassian capability verification

### C.1 Runtime & language — **[VERIFIED]** (doc: *function-reference/nodejs-runtime*, updated Dec 4 2026; *runtime-reference*)
- Supported runtimes: **Node.js 22, 24, 26** (`app.runtime.name: nodejs22.x | nodejs24.x | nodejs26.x`); Node 20 reached EOL 30 Apr 2026; legacy sandbox runtime deprecated. 512 MB per invocation.
- Native Node runtime: no sandbox language restrictions; any npm package; `bindInvocationContext` needed if tenant context is lost in callbacks; **unawaited promises are not guaranteed to run** → use Async Events for deferred work.
- **Choice:** `nodejs24.x` (LTS, what I tested locally: v24.24.0). Node 26 is supported but newer; no need for its features **[ASSUMPTION]**. TypeScript is compiled by the Forge bundler/our build; `strict` is our tsconfig choice, not a platform feature.
- Function limits (doc: *limits-invocation*): **25 s** for UI/resolver invocations; **55 s** for web triggers, Rovo `action` and `rovo:agentConnector`; async-consumer and scheduled functions default 55 s, up to **900 s** with `timeoutSeconds`. Per user 1 200 invocations/min, per install 7 000/min. Scheduled triggers: **max 5 modules per app**, 1 of them at `fiveMinute` (*limits-scheduled-trigger*). ⇒ every resolver/action must finish in < 25 s / 55 s; heavy re-checks go to the consumer.

### C.2 Custom UI vs UI Kit — doc **[VERIFIED]**, behaviour in iframe **[UNVERIFIED]**
- Custom UI runs in an **iframe**, served with a **CSP**: scripts/assets only from the app's own resource directory; no direct `fetch` from static code (use `invoke` from `@forge/bridge`). Inline CSS needs `permissions.content.styles: ['unsafe-inline']`; external domains need `permissions.external.*`; the egress page warns such declarations "may make your app ineligible for Runs on Atlassian" (doc: *add-content-security-and-egress-controls*). Whether `content.styles` alone (no `external`) affects eligibility is **[UNVERIFIED]** → will test with `forge eligibility` once an app exists.
- Resource limits: 100 MB / bundle, 5 000 files / bundle, 1 GB total, **CSP ≤ 2 KB**; "Resources per app" is **10** on *limits-app-developer* but **50** on *limits-resource* — the docs disagree; we need 1 resource with multiple `entry` points, so either is fine.
- UI Kit (`@forge/react`) exists and is the native-look option, but cannot host a graph library (no arbitrary DOM/canvas).
- A web-search summary (not a primary doc) claims Atlaskit's CSS-in-JS needs `unsafe-inline` under Custom UI. **[UNVERIFIED]** — this is the single biggest UI risk; Phase 1 task 1 is a deploy of a one-component Atlaskit hello-world and a console CSP check in real Jira.
- **Graph library (static CSP check, built with Vite):** `@xyflow/react` → 470 KB JS + 16 KB CSS, **0** `eval(` / `new Function` / runtime `<style>` creation; `cytoscape` → 442 KB JS, same zero hits (`spikes/graph-lib`). Static only; in-iframe run is **[UNVERIFIED]**.

### C.3 Storage — **[VERIFIED]** docs (*storage-reference*, *kvs*, *entities*, *entities-manifest*, *sql*, *limits-kvs-ce*, *forge-platform-pricing*)
- KVS and Custom Entity Store: scope `storage:app`; per-installation, per-environment; key ≤ 500 chars; value ≤ **240 KiB**; objects depth ≤ 31; **≤ 20 entities per app, ≤ 7 custom indexes and ≤ 50 attributes per entity**; partition/range index with sort; **transactions** and **batch** ops exist.
- **Forge SQL**: hosted TiDB (MySQL-compatible), one DB per installation, **no foreign keys, one statement per query, 5 s SELECT / 10 s DML timeouts, 150 DML RPS**, query-policy restrictions (`SQL_POLICY_VIOLATION`), unsupported in Government Cloud, local mocks are EAP; **adding SQL to an existing app forces a major version + admin consent**. The doc page has no explicit "GA/Preview/EAP" label I could find; a search summary says GA **[UNVERIFIED label]**. Billed on compute duration/requests/data.
- **Pricing (consumption, since 1 Jan 2026):** KVS reads 0.1 GB free / writes 0.1 GB free per month; functions 200 000 GB-s free; logs 1 GB free. Storage is billable above the free tier → we keep records compact and batch writes. **[VERIFIED]**
- **Decision: KVS + custom entities** (§TECH_STACK). Graph is small enough to load into memory per request.

### C.4 Triggers, async, schedules — **[VERIFIED]** docs
- Jira: `avi:jira:created:issue`, `avi:jira:updated:issue` are the events I will use. I did **not** open the Jira events page itself; the strings were seen in the CLI schema and in precedent's manifest, so treat exact payload shape as **[UNVERIFIED]** until a real run. Async events: ≤ 50 events/request, **500 events/min/install**, 200 KB payload, cyclic depth 1000 (*limits-async-events*). Scheduled-trigger intervals: `day` and `hour` are used in precedent's manifest and pass the CLI schema; the full interval list was not read.
- `@forge/events` consumer module (queue) is the async re-check path; precedent proves the pattern exists but I have not run it myself **[UNVERIFIED in my run]**.

### C.5 Jira modules
| Module | Status | Verified how | Notes / limits |
|---|---|---|---|
| `jira:issueContext` | stable (no preview label) | doc updated Oct 9 2026 **[VERIFIED]** | new issue view only; supports `dynamicProperties` for a badge (seen in schema) |
| `jira:uiModifications` | **create view: stable; issue view and transition: Preview** | doc updated Aug 13 2026 **[VERIFIED]** | used with the UI-modifications REST API; create-time warning is in the supported (non-preview) scope |
| `jira:workflowValidator` | **Preview**, company-managed projects | doc updated Dec 1 2026 **[VERIFIED]** | Jira-expression or function validators; fails closed if app uninstalled. precedent's manifest also lists `team-managed`, the doc page I read says company-managed → treat team-managed as **[UNVERIFIED]** |
| `jira:entityProperty` (JQL) | stable | CLI schema **[VERIFIED]** | gives JQL-queryable verdicts |
| Issue property / REST via `requestJira` | stable | **[VERIFIED]** doc | scopes `read:jira-work`, `write:jira-work` minimum |

### C.6 adrkit in the Forge runtime — **[VERIFIED by run]** (spikes/adrkit-runtime)
- `npm i @adrkit/core@0.20.1 @adrkit/evaluator@0.20.1` → OK. On **Node v24.24.0**, using only in-memory objects (no fs/git): `AdrFrontmatter.parse`, `resolveAffects` (path glob + `redis` package), `matchPackagePattern`, `decisionWindowFor/standingAsOf` all returned correct results (e.g. `0003` governing on 2026-03-01 and history on 2026-07-01 after `0004` supersedes it). Output captured in `docs/evidence/spike-results.md`.
- **Bundle (esbuild, `--platform=node --target=node24 --minify`)**: core slice 618 KB; core+evaluator 763 KB; picomatch+semver alone 52 KB. zod 4 is the bulk. App size limit is 100 MB, so size is fine; cold-start cost of parsing ~0.6 MB is **[ASSUMPTION]** small, measure in Phase 1.
- Barrel `import '@adrkit/core'` pulls `node:fs/path/crypto` modules (they exist in the Node runtime; they're only *called* by file-loading functions we won't use). The Forge bundler's treatment is **[UNVERIFIED]** until `forge deploy` (B1).
- Gotchas: ADR ids must be `^[0-9]{4,}$` (our display id `DEC-002` ↔ `0002`); `deciders` must be handle/team/email; `status:accepted` needs ≥ 1 decider.
- **Direction-blindness confirmed:** `matchPackagePattern('redis', …)` has no add/remove concept → our direction-aware rule engine is genuinely additive.
- **Not run:** `evaluatePass0` end-to-end (only confirmed it imports as a function).

### C.7 Rovo — docs **[VERIFIED]**, end-to-end **[UNVERIFIED]**
- `rovo:agent` (stable; prompt via `resource:`), `action` (reusable tool layer; `actionVerb`, typed `inputs`), `rovo:skill` (**Preview**, "can deploy to development, staging and production during Preview"; SKILL.md in a dir; no executable scripts), `rovo:mcp` (**Preview**; ≤ 1 module/app; ≤ 50 actions; name ≤ 30 chars), `rovo:agentConnector`.
- **`rovo:mcp` rules:** from **5 Jan 2027** apps with `rovo:mcp` must define `app.rovo` metadata or future deployments are blocked (doc banner) → we add it from day one. External exposure is **off by default**; an org admin enables tools in Atlassian Administration → Connected apps → *app* → Tools; endpoint `https://mcp.atlassian.com/forge/<appId>`; client does OAuth and picks a site. Whether `tools/list`/`tools/call` actually work from an external client is **[UNVERIFIED]** — precedent's README reports `tools/list` refused; I will report my own result honestly, and the product's agent surface will not depend on it (Rovo Studio/agent path first).
- `rovo:skill`: Preview, deployable to prod; we will **not depend on it**; optional bundled SKILL.md for coding agents (a `SKILL.md` file in the repo works regardless).
- Agent data access: app-based agents only see the product they are installed in (docs for agent & MCP). Rovo credits are paid by the customer's org pool, not by us; action compute counts against our Forge usage (*pricing*).
- A Forge LLMs API exists (doc *runtime-reference/forge-llms-api*; pricing is per credit with **no free allowance** on the pricing page). **Decision: skip** (Rovo is the reasoning layer; the deterministic engine does classification).

### C.8 Teamwork Graph — docs **[VERIFIED]**, runtime **[UNVERIFIED]**
- `graph:connector` (doc: *teamwork-graph-connector*, Apr 14 2026; skill: `.gemini/skills/forge-connector/SKILL.md`) + `@forge/teamwork-graph` (npm `5.4.2`) **[VERIFIED]**. Manifest requires `key,name,icons{light,dark},objectTypes,datasource.onConnectionChange`; optional `capabilities{replicatesPermissions,syncFidelity,supportsIncrementalSync}`; admin must create the connection in Atlassian Administration **[VERIFIED]**. Per `forge-connector/SKILL.md`, apps using Teamwork Graph modules must be installed on a Jira site, must use `@forge/kvs` (not legacy `@forge/storage`), must import `{ graph } from '@forge/teamwork-graph'` and check `response.results?.rejected` on `graph.setObjects`, and require scopes `read:object:jira`, `write:object:jira`, `delete:object:jira` **[VERIFIED]**. Terms forbid storing e-mails, calendar, HR, financial/health data; if `replicatesPermissions:false`, ingested data is visible to every user on the site **[VERIFIED]**. Different mechanism from MCP and REST **[VERIFIED]**. P1.

### C.9 Bitbucket — docs **[VERIFIED]**, behaviour **[UNVERIFIED]**
- **Events** (doc: *events-reference/bitbucket*, Dec 9 2026): `avi:bitbucket:created|updated|fulfilled|rejected:pullrequest`, `…:pullrequest-comment`, `push:repository`, build-status, deployments, etc. PR scope: **`read:pullrequest:bitbucket`**. Payload has PR `id`, `state`, `source/destination` branch+commit hash, `title`, `author`, workspace/repo UUIDs. **It has no file list and no description** → changed files must be fetched with `requestBitbucket` (diffstat/diff) **[ASSUMPTION: needs `read:repository:bitbucket`]**.
- **Modules:** `bitbucket:mergeCheck` (blocks merge when set Required by an admin; triggers `on-code-pushed`, `on-reviewer-status-changed`, `on-merge`), `bitbucket:repoPullRequestOverviewPanel`, `…Card`, `…Action`, `deploymentCheck`, etc. Workspace admin must enable "Custom merge checks".
- **Storage partition (critical):** Forge storage is per installation; "data stored in Jira is not accessible from Confluence or vice versa". **Multi-app compatibility is limited to Jira + Confluence on one site; Bitbucket is not in it** (doc: *app-compatibility*, Oct 30 2026). Bitbucket apps install per **workspace**. ⇒ a Bitbucket installation **cannot read the Jira installation's KVS**. Offline schema validation accepted a manifest mixing Jira and Bitbucket modules (see below) but whether the **platform** accepts/installs such an app is **[UNVERIFIED]** (B1/B2).
- **Consequence (see ARCHITECTURE §6):** PR impact is a *second install target with its own copy of the governance snapshot*, or a Jira-side path through PR keys. I need your decision (§Open questions in TECH_STACK).

### C.10 Offline manifest validation (real Atlassian schema, no network) — **[VERIFIED]**
Using `@forge/manifest@13.10.0` (bundled in Forge CLI 16.1.0) `validate()`:
- Spike manifest with `jira:issueContext`, `jira:uiModifications`, `jira:workflowValidator`, `jira:globalPage`, `trigger`, `scheduledTrigger`, `consumer`, `rovo:agent`, `rovo:mcp`, `action`, `function`, `nodejs24.x`, Jira-required/Confluence-optional compatibility → **success**.
- Negative control (`jira:bogusModule`) → fails with "invalid value 'jira:bogusModule' in modules" (so the validator is live).
- Adding `bitbucket:mergeCheck` + `bitbucket:repoPullRequestOverviewPanel` → fails only until `read:pullrequest:bitbucket` is added; then **passes**, as does adding `graph:connector`.
- This proves **schema-level** module availability in the CLI's schema. It does **not** prove deployability, installability or runtime behaviour.

### C.11 Tooling
- Forge CLI **16.1.0** installed (`@forge/cli`), logged in as the account shown by `forge whoami` **[VERIFIED]**; Node 24.24.0 and 26.15.0 via nvm; `bun` absent. Forge AI Plugin skills present as files. Forge MCP/ADS MCP configured but not exercised.
- npm versions seen: `@forge/api 8.6.0`, `@forge/react 12.6.1`, `@forge/resolver 2.0.2`, `@forge/bridge 7.5.0`, `@forge/teamwork-graph 5.4.2`, `@forge/kvs 2.1.4`, `@forge/sql 4.0.12`.

---

## D. The six open questions

| # | Question | Answer | Status |
|---|---|---|---|
| 1 | Forge SQL vs KVS | KVS + custom entities; SQL rejected (reasons in §C.3, TECH_STACK §3) | doc **[VERIFIED]**; SQL "GA" label **[UNVERIFIED]** |
| 2 | Bitbucket events/modules | Yes: PR events + `mergeCheck` + PR panel exist; **separate installation/storage** from Jira | docs **[VERIFIED]**; platform behaviour **[UNVERIFIED]** |
| 3 | `rovo:mcp` maturity / external clients | Preview, documented external path; admin opt-in; external `tools/list` **not proven** | **[UNVERIFIED]** → test in Phase 1 |
| 4 | `rovo:skill` outside dev | Preview, but doc says dev/staging/prod deploy allowed; we won't depend on it | doc **[VERIFIED]** |
| 5 | adrkit core/evaluator in Forge runtime | Both load and run on Node 24 on in-memory data; core adopted, evaluator rejected for fit | **[VERIFIED locally]**, Forge-bundler **[UNVERIFIED]** |
| 6 | Custom UI CSP / bundle size | CSP strict; React Flow and Cytoscape contain no eval/dynamic style; bundles 0.5 MB; limit 100 MB; Atlaskit-needs-`unsafe-inline` claim unverified | **[VERIFIED static]**, iframe **[UNVERIFIED]** |

## E. What a real run still has to prove (Phase 1 gates, in order)
1. `forge create`/deploy/install hello-world with Custom UI + one Atlaskit component; read the console CSP errors; run `forge eligibility`. (needs B1, B2)
2. Bundle `@adrkit/core` through `forge deploy` and invoke it from a resolver.
3. Jira issue trigger → KVS write → issueContext panel shows verdict.
4. `jira:uiModifications` create-time warning calling a resolver.
5. `rovo:mcp` external `tools/list`/`tools/call` (record result, positive or negative).
6. Bitbucket: install on a workspace, receive `created:pullrequest`, fetch diffstat.

## F. Reference-repo integrity
`git status --short` and `git rev-parse HEAD` before and after: see end of `docs/evidence/spike-results.md` (re-run at commit time).
