# Show whether each result is new or an update — Requirements

## 1. Document Control

| Spec path | Status | Ticket | Depth | Last updated |
|---|---|---|---|---|
| `docs/specs/changes/result-origin-new-updated` | Approved (Santi, 2026-12-14) | QA-11 | Standard (one migration, one feed field, one row field, one filter) | 2026-12-14 |

| Field | Value |
|---|---|
| Type / Deliverable | Change / software |
| AI Agent | no |
| Approval Mode | gated |
| Source | `proposal.md` (this folder), approved by Santi 2026-12-14 (commit `79e2b955`), option A |
| Verified at | `origin/staging` `35ac639d` (branch merged up to it as `daf1e881`) |
| Requirement IDs | `ROU-R-<n>`, `ROU-NFR-<n>` |
| Extends | `ingestion/step-1-loads` (feed contract, load) · the worklist (`GET /timelines/:timelineId/worklist`) |
| Front | Already built by Yeck on `feat/results-new-updated` (`19d5058e`, `d66f80df`, `e2c158a7`): a pill per row from `isReplicated`, an Origin filter sent as `origin=new,updated`, shown only when rows carry the `isReplicated` key |
| Depends on | Reporting sends `is_replicated` in `GET /api/qa/results` items (`onecgiar_pr`, `feat/qa-results-is-replicated`). Until then QA stores `null` (ROU-R-2) |
| Hard constraint | Yeck: the row key `isReplicated` and the `origin` filter ship in the **same** deploy (ROU-R-6) |

## 2. Executive Summary

Assessors and MG want to see, for each result in the QA list, whether it is **new** this year or an **update** of a result reported in an earlier phase. Reporting already knows it (`is_replicated`). QA reads it from the results feed at load time, keeps it on the membership, returns it on each worklist row as `isReplicated` (`true` / `false` / `null`), and lets the list be filtered by `origin`. Nothing else in the QA flow changes.

## 3. Glossary

| Term | Meaning |
|---|---|
| Membership | One result in one timeline for one round (`timeline_results` row) |
| Replicated | Reporting's flag: the result was copied from an earlier phase (an update), not first reported in this one |
| Origin | The worklist filter over the replicated flag: `new` = not replicated (`false`), `updated` = replicated (`true`) |
| Unknown | A membership whose replicated flag QA does not know (`null`): loaded before this change, or from a Reporting that did not send the field |
| `updated` (existing) | The existing worklist row flag: a round-2 re-entry whose fields changed since the previous round. Unrelated to origin; unchanged |

## 4. System Context & Scope

Today (cited at `35ac639d`):

- The feed port's list item has five fields — `resultId`, `resultCode`, `program`, `resultTypeKey`, `submittedAt` — and no replicated flag (`server/src/ingestion/results-feed.port.ts:20-27`). The adapter maps exactly those (`server/src/ingestion/reporting-results-feed.client.ts:194-206`).
- Every load (round 1, round 2, early move) plans its memberships in one place (`server/src/ingestion/load-runner.ts:506`, membership literal `:530-549`, early stamp `:548`) and writes them through one insert (`server/src/ingestion/loads.unit-of-work.ts:608-619` → `server/src/ingestion/loads.store.ts:983-999`).
- `timeline_results` has no column for the flag; the latest added column is `moved_early_at` (migration 0023) (`server/src/database/drizzle/schema/timeline-results.ts:154-157`). Staging's journal ends at idx 23, with no 0022 and no 0024 (`server/drizzle/meta/_journal.json`).
- The worklist row has `updated` = round-2 re-entry with changed fields (`server/src/assessment/models/worklist.model.ts:147-152`; `server/src/assessment/worklist.store.ts:699`).
- The worklist filters are `status`, `programId`, `resultTypeKey`, `q`, plus `sort`, `dir`, `limit`, `cursor`; anything else is a 400 (`server/src/assessment/dto/worklist.query.ts:50-150`). The counters ignore the filters (`server/src/assessment/worklist.controller.ts:70`).

### In scope
- Read `is_replicated` from the feed list item, leniently.
- Store it on each membership a load creates (new nullable column, migration 0024).
- Return it on each worklist row and filter the worklist by it.
- OpenAPI docs and a front contract note for Yeck.

### Out of scope
- The front end (Yeck, already built).
- Last year's «original values» (MG's Q3).
- Back-filling memberships already loaded (Q1: no for December).
- Any QA flow rule that treats new and updated results differently.
- The program (SP) view, the assessment view, the comments export and the counters.
- Changing the existing `updated` flag, the snapshot, or its hash.

## 5. Stakeholders / Personas

| Role | What they need |
|---|---|
| Assessor, Lead assessor, TPB, PPU, QA Admin (worklist users) | See New / Updated per row and filter by it |
| Yeck (front) | The exact row key and query param his branch already uses |
| Santi (back, Reporting) | QA keeps loading against a Reporting that does not send the field yet |

## 6. Functional Requirements

### ROU-R-1: Read the replicated flag from the feed
The results feed SHALL read `is_replicated` from each list item and expose it as `true`, `false` or `null`.

#### Scenario: Reporting sends a boolean
- GIVEN a list item with `is_replicated: true` (or `false`)
- WHEN QA reads the feed page
- THEN the item reads replicated `true` (or `false`)

#### Scenario: Reporting does not send it, or sends something else
- GIVEN a list item without `is_replicated`, or with `null`, `"true"`, `1` or any non-boolean
- WHEN QA reads the feed page
- THEN the item reads replicated `null`
- BUT it must NOT fail the page, the load or any other field of the item
- AND IT MUST NOT treat a non-boolean as `true` or `false` (no truthiness: `"false"` and `1` are `null`)

### ROU-R-2: Keep the flag on each membership a load creates
Every membership a load creates SHALL carry the replicated flag its list item had when the load read it.

#### Scenario: Any kind of load
- GIVEN a round-1 load, a round-2 load or an early move takes a result whose item reads `true`, `false` or `null`
- WHEN the membership is written
- THEN the membership stores that same value
- AND a result that is `null` in the feed stores `null` (unknown), never `false`

#### Scenario: Existing memberships
- GIVEN memberships written before this change
- WHEN migration 0024 runs
- THEN they read `null` (unknown)
- BUT it must NOT default them to `false` or `true`
- AND IT MUST NOT change any other column of any membership, any snapshot, or any snapshot hash

#### Scenario: The value is fixed at load
- GIVEN a membership already written
- WHEN Reporting later changes the result's `is_replicated`
- THEN the membership keeps the value read at its load (like the snapshot)

### ROU-R-3: Return the flag on each worklist row
Each worklist row SHALL carry `isReplicated`: `true`, `false` or `null`. The key is always present, also when the value is `null`.

#### Scenario: Three kinds of rows
- GIVEN memberships stored with `true`, `false` and `null`
- WHEN a user lists the worklist
- THEN their rows read `isReplicated: true`, `false` and `null`
- AND the existing `updated` flag of each row is exactly what it is today
- BUT it must NOT omit the `isReplicated` key on a `null` row (the front decides from the key's presence that the server knows the filter)

### ROU-R-4: Filter the worklist by origin
The worklist SHALL accept `origin`, comma-separated, values `new` and `updated`.

#### Scenario: One or both values
- GIVEN rows with `true`, `false` and `null`
- WHEN `origin=new` → only the `false` rows
- AND `origin=updated` → only the `true` rows
- AND `origin=new,updated` → the `true` and `false` rows, not the `null` ones
- THEN it combines with the other filters with AND, and paging (cursor) and sorting work as for any filter
- AND repeated values collapse (`origin=new,new` = `origin=new`)

#### Scenario: No origin filter
- GIVEN the same rows
- WHEN the worklist is listed without `origin`
- THEN it returns exactly the rows it returns today, the `null` ones included

#### Scenario: Bad value
- GIVEN `origin=old`, or `origin=` empty (an empty value is a 400 for `status` today: `toList` turns it into `['']`, `server/src/assessment/dto/worklist.query.ts:30-37`; Yeck's front leaves `origin` out when empty)
- WHEN the worklist is listed
- THEN the answer is 400 `VALIDATION_FAILED`, like a bad `status`
- AND IT MUST accept at most the same number of comma-separated values as the other list filters

#### Scenario: Counters
- WHEN `origin` is set
- THEN the counters are unchanged (they ignore the filters today, and keep doing so)

### ROU-R-5: Document the contract
The OpenAPI document SHALL describe `isReplicated` on the worklist row and `origin` on the worklist query, and the spec SHALL hand Yeck a front contract note.

#### Scenario: OpenAPI
- WHEN the OpenAPI document is generated
- THEN the row model shows `isReplicated` as a nullable boolean whose description says it is not the `updated` flag
- AND the query shows `origin` with enum `new`, `updated`

### ROU-R-6: Ship together
`isReplicated` on the row and the `origin` filter SHALL ship in the same change and the same deploy.

#### Scenario: One branch
- GIVEN this branch
- WHEN it reaches dev (qatest)
- THEN a server whose rows carry `isReplicated` also accepts `origin`
- BUT it must NOT be possible to deploy a commit of this branch whose rows carry the key while `origin` is still a 400

## 7. Non-Functional Requirements

| ID | Attribute | Scenario | Measure |
|---|---|---|---|
| ROU-NFR-1 | Compatibility | Reporting without `is_replicated` → a load runs | Same loaded/skipped counts as before the change; rows `null` |
| ROU-NFR-2 | No regression | Existing load, worklist and OpenAPI suites | Pass with no behaviour assertion edited (fixture and model additions allowed) |
| ROU-NFR-3 | Migration safety | 0024 on TEST (qatest pipeline) | One additive nullable column, no default, no backfill; a manual down script under `server/drizzle/rollback/` |
| ROU-NFR-4 | Migration order | 0024 vs staging and dev | `when` above every entry in staging's journal (idx 23 `1797251569792`) and above dev's 0022; tag `0024_*` free on staging at generation |

### Defect classes and their gates

| Defect class | Gate | Substitute / accepted risk |
|---|---|---|
| Lenient parse wrong (truthiness, throws) | Adapter unit test with `true`, `false`, absent, `null`, `"true"`, `1` | — |
| Flag lost between feed and insert (one load kind forgets it) | Load e2e with the in-memory feed: round-1, round-2 and early move each store the item's value | — |
| Row key missing on `null` / wrong mapping | Worklist e2e asserting `Object.hasOwn(row, 'isReplicated')` and the three values | — |
| Filter SQL wrong (`null` leaks into `new`) | Store SQL spec (reads the built SQL) + in-memory e2e over `true`/`false`/`null` rows | Real MySQL execution only on qatest (no local DB) — walk on qatest after deploy |
| Typed contract mismatch (store/fake/service) | `npm run build` in `server/` (stricter than vitest) | — |
| Migration wrong order / wrong SQL | Read of `_journal.json` and the SQL; qatest deploy runs it | Accepted: no local MySQL; the dev deploy is the run |
| Front/back mismatch (key or param name) | Grep of Yeck's branch for `isReplicated` and `origin` vs the OpenAPI names | — |

## 8. Requirement ID Index

| ID | Title | Owning task(s) |
|---|---|---|
| ROU-R-1 | Read the flag from the feed | Phase 3 |
| ROU-R-2 | Keep it on each new membership | Phase 3 |
| ROU-R-3 | Return it on the row | Phase 3 |
| ROU-R-4 | Filter by origin | Phase 3 |
| ROU-R-5 | Document the contract | Phase 3 |
| ROU-R-6 | Ship together | Phase 3 |
| ROU-NFR-1..4 | Compatibility, no regression, migration safety, order | Phase 3 |
