# Differentiation vs. precedent

Source: `precedent/README.md` (read in full), its `app/manifest.yml`, file inventory and exported symbols, and a grep for absent capabilities (VERIFICATION §A.1). I ran its 68 unit tests on a copy (all pass). I have **not** run precedent against a live Jira site, so every statement about what it *does* comes from its README/manifest/source layout, not from observing it run **[UNVERIFIED at runtime]**. No precedent code is reused or paraphrased; this table decides what we build from our own design.

Verdict key: **Match** = we ship an equivalent. **Exceed** = we ship it and add a named, demonstrable behaviour. **Skip** = deliberately not built. Tier = P0/P1/P2 from the brief.

| # | precedent feature (README) | Verdict | Tier | What we do / why |
|---|---|---|---|---|
| 1 | Confluence `/decision` capture, Decision template, page byline | **Skip** | – | Our objects are Jira/Bitbucket changes; auto-capturing decisions from page text trades governance for convenience. Confluence appears only as an optional *source for candidate decisions* (row 11). |
| 2 | Jira issue panel: verdict, contradicted decision, evidence sentence, owner, source | **Exceed** | P0 | Three-way verdict (CONFIRMED VIOLATION / POTENTIAL CONFLICT / ALIGNED) with a **confidence class** and the **graph path**. *Demo:* issue "Introduce Redis caching into the payment processing service" → panel shows `payment-processing-service —governed_by→ DEC-002`, quoted evidence, link; a second issue on `checkout-api` shows `checkout-api —depends_on→ payment-processing-service —governed_by→ DEC-002` as a *potential conflict* (precedent matches text/globs; it has no structure to traverse). |
| 3 | Panel actions: Ask, Mark reviewed, Log exception, Record decision | **Exceed** | P0 | Approve / reject / **time-boxed exception** routed to an *authorised* approver (role check server-side), with **expiry**, justification, and an audit entry holding an **evidence snapshot**. *Demo:* grant a 7-day exception, fast-forward the clock in the test, verdict flips back and the exception shows as expired. |
| 4 | Jira Decision Radar (project page) | **Match → Exceed** | P1/P2 | P1 Conflict Review Centre: queue of open violations/conflicts with owner and SLA. P2 dashboard adds **drift** (merged work with no recorded check) and **review-due**. |
| 5 | JQL via issue property (`precedentConflicts`, …) | **Match** | P0-lite | Same mechanism class (`jira:entityProperty` + search aliases) with our own property names (`diVerdict`, `diDecisions`). Cheap; lets judges query `diVerdict = "confirmed-violation"`. |
| 6 | Decision Log global page (search, filter, history) | **Match** | P0 | Decision Explorer/Detail with versions, supersession chain, graveyard filter. |
| 7 | Create-dialog warning (`jira:uiModifications`) | **Exceed** | P0 | Resolves the *service/component named in the summary* through the graph and warns on **dependents** too; direction-aware (introduce vs remove). *Demo:* typing "Remove Redis from payment processing" does **not** warn; "Add Redis…" does. |
| 8 | Workflow validator blocks Done | **Exceed** | P1 | Blocks Done only on an *unresolved confirmed violation*; an approved, **unexpired** exception or an approved decision change clears it; expiry re-blocks. (Preview module; company-managed only per the doc I read.) |
| 9 | Agent brief written into the issue description ("Open in coding tool") | **Skip (different mechanism)** | – | Rewriting a user's description is intrusive. We expose **preflight** (decisions + graph path + graveyard *before* coding) and **check** (verdict *after*) as Rovo actions (and MCP tools, P1). |
| 10 | Guards: path globs, denied/preferred packages, phrases, JQL scope | **Exceed** | P0 | Typed constraints on typed things: `package redis@>=4` (semver), path globs, **intent** (forbid *introducing*, allow *removing*). Package manifest *diffs* give added/removed deps, so "remove redis" is **aligned**, not a violation. adrkit's matcher alone is direction-blind (verified); ours is not. |
| 11 | Decision Inbox: decisions found in meeting prose | **Match (safer)** | P2 | Backfill proposes **candidate** decisions from Confluence/Jira text; never auto-ratified; ratification needs a named human. |
| 12 | Living decisions: assumptions, revisit dates, tripwires | **Match (partial)** | P2 | Review-due flags + assumption register. **Skip** JQL-threshold tripwires (scope). |
| 13 | Health score, lineage timeline, supersede history | **Exceed** | P0/P1 | Lineage plus **as-of audit**: "what governed this change when it was made", using validity windows. *Demo:* pick the date of the Redis issue, see DEC-002 governing; after superseding DEC-002 today the same as-of query still returns DEC-002. |
| 14 | Rovo agent (search, get, check, record, supersede, log-exception, list-conflicts) | **Exceed** | P0 | Same surface class, plus `what-if` and `explain-path`; the agent **explains from retrieved evidence only and abstains** when retrieval is empty (testable: empty store → refusal text). |
| 15 | `rovo:mcp` with 9 tools | **Match** | P1 | Tools = our actions (`preflight`, `check`, `graveyard`, `what-if`, …). I will report my own external-client result; precedent's README says `tools/list` was refused on their sites **[UNVERIFIED by me]**. |
| 16 | `graph:connector` publishes decisions to Teamwork Graph | **Match** | P1 | Publish decisions (and optionally governed-component relations) so Rovo Search finds them. |
| 17 | Daily sweep re-checks work | **Match** | P0 | Scheduled trigger: exception expiry + re-check + review-due. |
| 18 | Create sample content | **Match** | P0 | One-click "Load SAMPLE data", every record labelled SAMPLE. |
| 19 | Confluence + Jira in one installation | **Skip** | – | Out of scope; Bitbucket is the second surface we pursue instead (and cannot share storage; see ARCHITECTURE §6). |
| 20 | 68 unit tests, self-test web trigger | **Exceed (to be shown)** | P0 | Engine unit tests **plus one automated end-to-end test** of the Redis scenario incl. the transitive case. I will report counts only after running them. |

## Things precedent does not do (grep over its `app/src`, README, DEMO_SCRIPT) — our thesis
Each is a P-tier deliverable with a concrete demo:

| Thesis | Concrete demonstrable behaviour | Tier |
|---|---|---|
| 1 Transitive graph impact | Path string shown in panel/agent reply for the dependent-component issue | P0 |
| 2 Bitbucket PR impact | PR that adds `redis` to `package.json` under `services/payment-processing/` → violation with path; PR touching only `checkout-api` → potential conflict via dependency; `@adr DEC-002` marker in PR text recorded as secondary evidence. Limitation: separate installation (see ARCHITECTURE §6) | P1 |
| 3 Three-way verdict + confidence | Classification table in the unit tests; each verdict carries decision ID, quote, link, path, confidence class | P0 |
| 4 What-if | "Supersede DEC-002 with DEC-004 allowing Redis for read-through caching": lists each open issue/PR whose verdict flips | P1 |
| 5 Exceptions with expiry + quorum | Time-boxed exception; high-blast-radius decision needs N approvals and no open objection | P0 (expiry) / P1 (quorum) |
| 6 Drift | Merged PR/Done issue on a governed component with no check record shows as drift | P2 |
| 7 As-of audit | See row 13 | P1 |
| 8 Complete audit ledger | Append-only entries (actor, time, action, evidence snapshot); Audit History view | P0 |
| 9 Agent-facing surface | Rovo agent + actions (P0); MCP external (P1, result reported honestly) | P0/P1 |

## Where precedent is stronger today
Honest list: it already runs on a live site, has Confluence capture, a Done gate, a create-time warning and a Teamwork Graph connector working (per its README). We have none of that running yet. Our advantage is structural reasoning and governance; our risk is breadth within ~10 days, which is why P0 is kept to the Jira path and Bitbucket/MCP/graph are P1.
