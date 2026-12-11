# Spike results (raw, reproducible)

All run on 2026-12-11 with Node v24.24.0 (nvm), Forge CLI 16.1.0.

## 1. adrkit on in-memory data (`spikes/adrkit-runtime/spike.mjs`)
Install: `npm i @adrkit/core@0.20.1 @adrkit/evaluator@0.20.1` (54 MB `node_modules`, ignored by git).

Output (abridged):
```
exports: core 130, evaluator 38
affects: 0001 -> path:services/payment-processing/**
         0002 -> package:redis, path:services/payment-processing/**
matchPackagePattern('redis@>=4', redis@4.6.0) -> matched true
matchPackagePattern('redis@>=5', redis@4.6.0) -> matched false
asOf 2026-03-01: 0001 governing, 0002 governing, 0003 governing, 0004 notYetRecorded
asOf 2026-07-01: 0001 governing, 0002 governing, 0003 history,   0004 governing
```
esbuild bundles (`--platform=node --target=node24 --minify --format=cjs`):

| entry | size |
|---|---|
| `@adrkit/core` (5 symbols, tree-shaken) | 617.7 KB |
| `@adrkit/core` + `@adrkit/evaluator` (`export *`) | 762.9 KB |
| picomatch + semver only | 52.3 KB |

The core slice bundle loads under `require()` and exports the 5 expected symbols. No `node:fs` string remained in the tree-shaken core slice (`grep -c` → 0).

## 2. Graph library static CSP check (`spikes/graph-lib`)
Vite production build, `cssCodeSplit:false`, `assetsInlineLimit:0`.

| lib | JS | CSS | `eval(` | `new Function` | runtime `<style>` creation |
|---|---|---|---|---|---|
| @xyflow/react 12 (+react) | 469.6 KB | 16.0 KB | 0 | 0 | 0 |
| cytoscape | 442.4 KB | – | 0 | 0 | 0 |

Static grep only. Not executed inside the Forge iframe.

## 3. Manifest schema validation (`spikes/forge-manifest/validate.mjs`)
Uses `validate()` from `@forge/manifest@13.10.0` bundled in the CLI (offline).

| manifest | result |
|---|---|
| `manifest.yml` (Jira modules, rovo:agent, rovo:mcp, action, workflowValidator, triggers, consumer, scheduledTrigger, nodejs24.x) | success |
| `variants/bad.yml` (negative control: `jira:bogusModule`) | **fail**: "invalid value 'jira:bogusModule' in modules" |
| `variants/mixed.yml` (+ `bitbucket:mergeCheck`, `bitbucket:repoPullRequestOverviewPanel`, no scope) | fail: requires `read:pullrequest:bitbucket` |
| `variants/mixed2.yml` (+ scopes, + `graph:connector`) | success |

Server-side `forge lint` could not run: app ID unregistered; `forge create` blocked by missing Developer Space and unaccepted terms (see VERIFICATION §0).

## 4. precedent tests (on a copy in /tmp, not in the reference repo)
`npm ci --ignore-scripts && npm test` → `tests 68, pass 68, fail 0`.

## 5. Not run
adrkit tests (no Bun), DecisionOS tests (full Next/Prisma/DB stack), `evaluatePass0` end-to-end, any deployed Forge function.

## 6. Reference repository cleanliness before and after Phase 0
- Before Phase 0 (`2026-12-11T16:25:58+05:30`):
  - `precedent`: clean (`0` porcelain lines), `HEAD = 81c3a81789d6219bcd4c8a23b5195fe28e475fcc`
  - `adrkit`: clean (`0` porcelain lines), `HEAD = 6df07742914734ee353858607505f60b1ef931da`
  - `DecisionOS`: clean (`0` porcelain lines), `HEAD = af288e9f1e6c6c097e3eccd30f3b97a85ac22a69`
- After Phase 0 (`2026-12-11T16:53:55+05:30`):
  - `precedent`: clean (`0` porcelain lines), `HEAD = 81c3a81789d6219bcd4c8a23b5195fe28e475fcc`
  - `adrkit`: clean (`0` porcelain lines), `HEAD = 6df07742914734ee353858607505f60b1ef931da`
  - `DecisionOS`: clean (`0` porcelain lines), `HEAD = af288e9f1e6c6c097e3eccd30f3b97a85ac22a69`
