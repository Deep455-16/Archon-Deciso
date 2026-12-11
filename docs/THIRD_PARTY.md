# Third-Party Dependencies & Inspirations

*Phase 0 baseline · Written 2026-12-11 · Updated with each phase commit.*

## 1. Reference Projects & Architectural Inspirations

| Project | Commit Inspected | License | How Used in Decision Intelligence | Code Copied? |
|---|---|---|---|---|
| **adrkit** (`mbeacom/adrkit`) | `6df07742914734ee353858607505f60b1ef931da` **[VERIFIED]** | Apache-2.0 (`schema/` CC0-1.0) **[VERIFIED]** | `@adrkit/core@0.20.1` consumed as an npm dependency (pending user Phase 0 approval); root `NOTICE` preserved **[VERIFIED]**. Pass-0 escalation, review quorum/objection, `@adr` marker, and graveyard concepts reimplemented for Forge KVS. | **No source copied** (`@adrkit/core` used via npm; `spikes/adrkit-runtime` imports from npm) **[VERIFIED]** |
| **DecisionOS** (`shafaypro`) | `af288e9f1e6c6c097e3eccd30f3b97a85ac22a69` **[VERIFIED]** | MIT **[VERIFIED]** | **Concepts only** (server-enforced lifecycle state machine, atomic supersede, health signals, record-quality rubric, re-decide detector, outcome reviews). Cannot run on Forge (Next.js/Prisma/Postgres) **[VERIFIED]**. | **None** **[VERIFIED]** |
| **Precedent** (`qybaihe/precedent`) | `81c3a81789d6219bcd4c8a23b5195fe28e475fcc` **[VERIFIED]** | MIT **[VERIFIED]** | **Ideas & competitive benchmark only** (create-time warning, issue-context panel, workflow validator gate, JQL entity properties, Rovo agent/MCP surfaces, Teamwork Graph publishing). Every feature is reimplemented independently from our own graph-first design **[VERIFIED]**. | **None** (strictly prohibited by Hard Constraint #2) **[VERIFIED]** |

## 2. Planned Runtime & Build Dependencies (Awaiting Phase 0 Approval)

*Note: No application `package.json` exists yet in Phase 0 **[VERIFIED]**. Spike-only dependencies reside in `spikes/*/package.json` (with `node_modules/` git-ignored).*

| Package | Planned Version | License | Purpose Justification |
|---|---|---|---|
| `@forge/api` | `^8.6.0` | Apache-2.0 **[VERIFIED]** | Official Forge product REST client (`requestJira`, `requestBitbucket`, `bindInvocationContext`). |
| `@forge/kvs` | `^2.1.4` | Apache-2.0 **[VERIFIED]** | Official Forge KVS and Custom Entity Store client (`kvs`, transactions, batch ops). |
| `@forge/resolver` | `^2.0.2` | Apache-2.0 **[VERIFIED]** | Official Forge Custom UI resolver router. |
| `@forge/events` | `^3.0.9` | Apache-2.0 **[ASSUMPTION — verify exact `npm view` license on install]** | Official Forge Async Events queue producer/consumer for background re-checks. |
| `@forge/bridge` | `^7.5.0` | Apache-2.0 **[VERIFIED]** | Official Forge Custom UI iframe bridge (`invoke`, `view`, `router`). |
| `@forge/teamwork-graph` | `^5.4.2` | Apache-2.0 **[ASSUMPTION — verify exact license on install]** | Official Teamwork Graph connector SDK (P1 `graph:connector`). |
| `@adrkit/core` | `0.20.1` | Apache-2.0 **[VERIFIED]** | Typed `affects` schema (`AdrFrontmatter`), `matchPathPattern` (`picomatch`), `matchPackagePattern` (`semver`), and half-open temporal validity windows (`decisionWindowFor`, `standingAsOf`). Transitive deps: `picomatch@^4` (MIT), `semver@^7` (ISC), `yaml@^2.9.1` (ISC), `zod@^4.6.6` (MIT) **[VERIFIED]**. |
| `react` / `react-dom` | `^18.3.1` | MIT **[VERIFIED]** | Custom UI rendering runtime. |
| `@atlaskit/tokens` (+ selected ADS packages) | latest compatible | Apache-2.0 **[ASSUMPTION — verify on install]** | Native Atlassian Design System color, spacing, and typography tokens. |
| `@xyflow/react` | `^12.x` | MIT **[VERIFIED]** | Interactive, accessible React node-link graph visualization (P1 Relationship Graph view), verified free of `eval` / `new Function` in `spikes/graph-lib` **[VERIFIED]**. |
| `typescript` / `vitest` / `eslint` / `vite` | devDependencies | Apache-2.0 / MIT **[VERIFIED]** | Strict typechecking, engine unit & E2E acceptance tests, linting, and Custom UI bundling. |
