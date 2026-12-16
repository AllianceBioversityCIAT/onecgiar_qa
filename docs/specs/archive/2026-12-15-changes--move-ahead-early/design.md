# Move groups of results ahead to step 3 early — Design

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/move-ahead-early` |
| Status | Approved (Santi, 2026-12-14); judgment APPROVED |
| Depth | Standard |
| Verified at | `origin/staging` `a5045fd2` |
| Requirements | `requirements.md` (approved by Santi, 2026-12-14) |
| Decisions | Q1 = only complete groups, Q2 = manual (Santi, 2026-12-14). Q3 = **yes** (TPB window opens too), decided by Santi 2026-12-14, no MG confirmation needed (DD-5: a later reversal is a one-line data change) |
| Judgment | `judgment.md` round 1: J-1…J-7 and S-1…S-8 applied here |
| Backend lead | `nestjs-feature` (routes, DTO, errors), `nestjs-data` (migration, store), `nestjs-testing` (suites) |
| Stack skills | NestJS (`server/package.json`) → nestjs-feature, nestjs-data, nestjs-testing; any-stack: `api-design-principles`, `error-handling-patterns` |

## 2. Executive Summary

An early move is a **round-2 load that remembers the cells it was started for**. How a load decides what to take does not change. Four small things are added:

1. **Before the load.** A readiness read tells the admin which cells are complete. The start accepts a list of cells, only while step 2 is the step in force and in progress.
2. **During the load.** The run only looks at the round-2 candidates of the chosen cells, and stamps each round-2 membership it creates with `moved_early_at`.
3. **At the end of the load.** An early load **does not** ask Reporting about the timeline's other returned results, and does not put the timeline into the periodic reporting-state sweep. Those checks start with the first normal round-2 load, as today (J-1).
4. **After the load.** The role gate (`writeDecision`) and the withdraw window let the Lead (and the TPB, Q3) work on a stamped membership while their step is still `upcoming`.

Everything is opt-in. A load with no cells and a membership with no stamp follow exactly today's code paths.

## 3. Architecture Overview

```mermaid
flowchart LR
  A[Admin] -->|GET early-readiness| R[LoadsService.earlyReadiness]
  R --> F[Reporting feed list]
  R --> S[(timeline_results: findMemberships)]
  R --> V0[skipVerdict round 2]
  A -->|POST loads with earlyCells| ST[LoadsService.start]
  ST -->|re-check cells ready| R
  ST --> U[LoadsUnitOfWork.start: round 2, lead step, early_cells]
  U --> RUN[LoadRunner.process]
  RUN -->|only candidate codes of chosen cells| V[skipVerdict unchanged]
  V --> INS[insert round-2 membership + moved_early_at]
  RUN -.->|early load: skipped| RS[checkReportingState / sweep]
  L[Lead / TPB write or withdraw] --> W[writeDecision / isWithdrawWindowOpen]
  W -->|moved early and step upcoming| OK[allowed]
```

## 4. Extended Directory Structure

| Path | Change |
|---|---|
| `server/drizzle/0023_move_ahead_early.sql` + `meta/` + `rollback/` | New migration: two nullable columns |
| `server/src/database/drizzle/schema/timeline-loads.ts` | `early_cells` json NULL |
| `server/src/database/drizzle/schema/timeline-results.ts` | `moved_early_at` datetime NULL |
| `server/src/ingestion/early-readiness.ts` (new) | Pure: candidate rows + feed items + verdicts → cells, ready flags, moved counts |
| `server/src/ingestion/dto/start-load.dto.ts` | Optional `earlyCells` |
| `server/src/ingestion/loads.service.ts` | `earlyReadiness()`; `start()` passes cells after the readiness re-check |
| `server/src/ingestion/loads.unit-of-work.ts` | Early branch of the start: gate, round 2, Lead step, `early_cells` |
| `server/src/ingestion/loads.store.ts` | Candidate and moved reads; insert/read `early_cells`; sweep excludes early-only timelines |
| `server/src/ingestion/load-runner.ts` | Restrict items to candidate codes of the chosen cells; stamp `movedEarlyAt`; skip `checkReportingState` on an early load |
| `server/src/ingestion/loads.controller.ts`, `loads.errors.ts`, `models/` | Route, three errors, response models |
| `server/src/common/error-codes.ts` | `EARLY_STEP_NOT_PROGRAMS`, `EARLY_CELLS_NOT_READY`, `EARLY_NO_LEAD_STEP` |
| `server/src/common/http-exception.filter.ts` | Forward `cells` for `EARLY_CELLS_NOT_READY`, as it forwards `count` for `LOAD_ROUND_ONE_OPEN` |
| `server/src/assessment/role-steps.ts` | `earlyOpen` flag on role rows (Lead, TPB); withdraw window reads the stamp |
| `server/src/assessment/scope.ts` | `MembershipFacts.movedEarly?`; one clause in `writeDecision` |
| `server/src/assessment/assessment.store.ts`, `assessment.service.ts` (`membershipFacts`, withdraw calls), `worklist.store.ts`, `worklist.service.ts` | Read `moved_early_at` into the facts; page `writable`; timeline option `earlyOpen` |
| `docs/specs/changes/move-ahead-early/front-contract.md` | Contract for Yeck |

## 5. Data Model

| Table | Column | Type | Meaning | Existing rows |
|---|---|---|---|---|
| `timeline_loads` | `early_cells` | json NULL | The cells an early move was started for, `[{ programId, resultTypeKey }]`. `programId` is the CLARISA id, the same value as `timeline_results.program_clarisa_id`. NULL = a normal load | NULL |
| `timeline_results` | `moved_early_at` | datetime NULL | When an early move created this round-2 membership. Who: `load_id` → `timeline_loads.started_by` | NULL |

- No index: both are read with rows already selected by key.
- Migration `0023`, additive only; rollback drops the two columns. `0021_review_presence` and `0022_reopen_step_one` are on `origin/dev` (0022 is already applied on TEST) but not on staging (P-20, corrected 2026-12-14). Drizzle's MySQL migrator runs only migrations whose `when` is greater than the last one applied. So whichever of these branches reaches `staging`/PROD later regenerates its number and `when` on top of the others, and its SQL must be safe to run twice if TEST already ran it.

## 6. API Design

All routes are under `ADMIN_ACCESS`, like the rest of `loads.controller.ts` (P-1). `programId` is always the CLARISA id.

### 6.1 `GET /api/v1/timelines/:id/loads/early-readiness` (new, MAE-R-1)

Declared before `:loadId`, like `preview` (P-2). Answer (envelope `data`):

| Field | Meaning |
|---|---|
| `available` | `true` when an early move may start now |
| `reason` | When not available: `STEP_NOT_PROGRAMS` · `ROUND_ONE_OPEN` · `NO_LEAD_STEP` · `WINDOW_CLOSED` · `CYCLE_CLOSED` |
| `roundOneOpen` | Count, only with `ROUND_ONE_OPEN` |
| `target` | `{ round: 2, stepPosition, stepName }` of the Lead's step; null with `NO_LEAD_STEP` |
| `cells[]` | `{ programId, programCode, resultTypeKey, resubmitted, carried, waiting, moved, ready }` |
| `totals` | The same counts summed |

- `ready` = `waiting == 0` and `resubmitted + carried > 0`. A cell with only `moved` is `ready: false`.
- Per-program and per-type readiness is computed by the front from the cells: a group is ready when every cell with a candidate is ready and at least one of its cells is ready (Q1; the second clause added 2026-12-14, T-7 review: a group whose cells are all `moved` is not ready).
- `programCode` comes from the feed when it lists one of the program's results, otherwise from the catalog.

### 6.2 `POST /api/v1/timelines/:id/loads` (extended, MAE-R-2, MAE-R-8)

- Body `{}`: unchanged, today's load.
- Body `{ "earlyCells": [{ "programId": 1234, "resultTypeKey": "innovation_development" }, …] }`: an early move.
- **400 `VALIDATION_FAILED`** (shape only, field named): a missing `Idempotency-Key` (existing rule), an empty list, more than 200 cells, duplicates, `programId` not a positive integer, `resultTypeKey` empty or longer than 64.
- **409 `EARLY_CELLS_NOT_READY`** with `error.cells` (everything that depends on data): a cell outside the timeline's scope, a cell with no candidate, a cell with a waiting result.
- **409 `EARLY_STEP_NOT_PROGRAMS`**: the step in force is not the `programs` step, or that step is not `in_progress` (this covers step 3 already in force, where a normal load applies).
- **409 `EARLY_NO_LEAD_STEP`**: the timeline has no `lead_assessors` step.
- Existing: `LOAD_ROUND_ONE_OPEN`, `LOAD_ALREADY_RUNNING`, window and cycle errors.
- 202 `{ id, status: 'running' }`, unchanged.
- Idempotency: the body is part of the fingerprint and a stored refusal is replayed for the same key (P-21). After a refusal the front sends a **new** key.

### 6.3 `GET /timelines/:id/loads` and `GET /timelines/:id/loads/:loadId` (extended, MAE-R-7)

- An early load carries `early: { cells }`. A normal load carries no `early` key, so today's answers stay byte-identical (DD-8).
- The early load's `summary.returnedNotResubmitted` is the **timeline-wide** count the end of every load stores (P-17). The front reads the move's own outcome from `total`, `loaded` and `skipped`.

## 7. Backend Module Design

### 7.1 Readiness (`early-readiness.ts`, pure)

Readiness reuses the load's own definitions, so it can never call a cell ready that the load would not take (S-2):

1. **Candidate codes** come from one new scoped store read over the timeline's round-1 rows: ended `returned` with no round-2 row in the timeline, or still open with `round_one_unfinished_at` set. This read only picks codes; it decides nothing.
2. Those codes go through the load's own membership read, `findMemberships(cycleId, codes)` (`loads.store.ts:467`), which drops the not-finished mark when the step-1 assessment has ended (P-18). A code whose row no longer keeps the mark and is not returned is not a candidate.
3. For each candidate, run `skipVerdict` with `round: 2` against the feed item of its code:

| Verdict | Counted as |
|---|---|
| take `resubmitted` | `resubmitted` |
| take `carried` | `carried` |
| `RETURNED_NOT_RESUBMITTED`, `DUPLICATE_RESULT_CODE`, no feed item, or any other skip verdict (e.g. `ACTIVE_IN_OTHER_TIMELINE`) | `waiting` — a cell is ready only if the load would take every candidate (S-2; amended Santi, 2026-12-14) |

4. Round-2 rows with `moved_early_at`: `moved`, in the cell of their `previous_membership_id` row.

The cell is always the round-1 membership's `program_clarisa_id` and `result_type_key` (DD-2).

### 7.2 Start (`loads.service.ts`, `loads.unit-of-work.ts`)

1. No `earlyCells` → today's path, line for line.
2. With `earlyCells`: `start()` first judges the time gate without a lock (cycle, window, step in force is `programs` and `in_progress`, `EARLY_NO_LEAD_STEP`, `LOAD_ROUND_ONE_OPEN`), then runs the readiness read (one feed read, as the preview does) and refuses `EARLY_CELLS_NOT_READY`. Order of refusals: time gate first, readiness second. Nothing is written before step 3.
3. The unit of work, under the existing timeline lock, re-judges the time gate: cycle, window, the step in force is the `programs` step and `in_progress`, `countOpenRoundOne == 0`. It inserts the load with `round: 2`, the **Lead step's** id and position, the scope and `early_cells`. The `load_start` audit carries `earlyCells`.
4. The existing running-load lock and idempotency reservation apply unchanged.

### 7.3 Run (`load-runner.ts`)

- `load.earlyCells` NULL → unchanged.
- Otherwise, before `setTotal` (P-16), the run reads the **candidate** codes of the chosen cells (7.1 step 2) and keeps only feed items with those codes. Total, progress, takes and skips describe only the move.
- `skipVerdict` runs unchanged. A result unsubmitted meanwhile is skipped by Reporting's reason (MAE-R-2 last scenario).
- On each round-2 insert of an early load, `movedEarlyAt = now`.
- **Reporting-state check (J-1):** the end of an early load does **not** call `checkReportingState` (P-14). The reporting-state sweep selects a timeline through a completed round-2 load whose `early_cells IS NULL` (P-15), so a timeline with only early loads is not swept until its first normal round-2 load, or until its last step closes, as today.

### 7.4 Role gate (`scope.ts`, `role-steps.ts`)

- `RoleStepRow.earlyOpen?: boolean`: `true` on `LEAD_ASSESSOR` and `TPB` (Q3). Absent = false.
- `MembershipFacts.movedEarly?: boolean`, from `moved_early_at IS NOT NULL`. Absent = false.
- `writeDecision`: a new clause after the existing ones. When the step state is `upcoming`, the row's role is `earlyOpen`, and `facts.movedEarly`, the write is allowed. `closed` is never opened.
- **Withdraw window (S-3):** `isWithdrawWindowOpen` gets an optional "moved early" input. When true and the round is 2, the window is also open while the `lead_assessors` step is `upcoming`. It does **not** open while `tpb` is upcoming: the TPB writes no comments (`server/src/assessment/AGENTS.md`, DD-T6), so that branch would only let the Lead withdraw after step 3 closed, against MAE-R-3 and DD-7 (corrected 2026-12-14, T-5 review). Absent = today's rule. Its two callers in `assessment.service.ts` (`:2769`, `:2786`) pass the membership's stamp.
- Worklist page response: `writable` is also `true` when the caller holds an `earlyOpen` role whose step is `upcoming` and the timeline has at least one moved-early membership. Per-row writability already comes from `writeDecision`.
- Worklist timeline option: an `earlyOpen: true` key appears only on a timeline with moved-early memberships, so the front can explain why rows are writable while the role step reads `upcoming` (S-6). Absent otherwise (DD-8).

## 8. Frontend / UX Component Architecture

Out of scope (Yeck). `front-contract.md` maps the mockup to the routes:

| Mockup element | Source |
|---|---|
| Ready strip on the step-2 card ("N groups ready") | `early-readiness` cells, groups computed in the front. N counts ready program × type groups, so a result counts once; whole programs and result types are secondary text (Santi, 14-dic) |
| Drawer rows (program, type, program × type) | `cells[]` |
| "N to answer" | Becomes "N not resubmitted" (`waiting`): on the strip "N not resubmitted in this timeline" (timeline total), in the drawer per group. Results carried from round 1 count as resubmitted (Santi, 14-dic) |
| Hero count and target | Sum of the chosen cells' `resubmitted + carried`; `target` |
| Confirmation and move | `POST loads` with `earlyCells` and a fresh `Idempotency-Key` |
| Step 3 "Open early" | Timeline option `earlyOpen`, or an `early` load in `GET loads` |

## 9. Shared Contracts or Package Extensions

- New error codes: `EARLY_STEP_NOT_PROGRAMS`, `EARLY_CELLS_NOT_READY` (envelope `error.cells`, forwarded by the exception filter), `EARLY_NO_LEAD_STEP`.
- `LoadItem.early?` and the worklist option `earlyOpen?` (absent when not early).
- No change to the Reporting client.

## 10. Design Decisions

| ID | Decision | Why | Rejected |
|---|---|---|---|
| DD-1 | An early move is a round-2 load with `early_cells` | Reuses eligibility, intake lock, KP handling, summary and history. Only the round/step choice and an item filter differ | A separate "promote" service writing memberships by hand: re-implements the load and its Reporting calls |
| DD-2 | The cell of a result is its round-1 membership's program and type | Stable while the program edits the result. Matches what the admin saw before the move | The feed's current values: a lead change would move a result between cells mid-decision |
| DD-3 | Readiness is re-checked at the start, with a feed read, using the load's own definitions (7.1) | MAE-R-2 refuses a cell with a waiting result before writing anything (Q1). One definition for the matrix and the run | Trusting the front's matrix: stale after minutes |
| DD-4 | The run keeps only the candidate codes of the chosen cells, before `setTotal` | Progress and takes describe only the move. `skipVerdict` stays untouched. The stored `returnedNotResubmitted` stays timeline-wide (P-17), documented in 6.3 | Skipping with a new reason: every other result would show as "skipped" |
| DD-5 | `earlyOpen` is data on the role row, like `dateBound` | One flag per role, read in one place. Q3 = no is a one-line data change | Hard-coding roles inside `writeDecision` |
| DD-6 | The stamp is a column on `timeline_results` | The facts are built from the membership row in several readers. A column avoids a join to `timeline_loads` in each of them | Deriving "early" from `load_id → early_cells`: one more join in the worklist and view queries |
| DD-7 | `upcoming` opens only for stamped memberships. `closed` never opens | Non-stamped memberships keep today's gate | Opening the whole step for the role |
| DD-8 | New response keys appear only when non-empty | Today's answers stay byte-identical (MAE-R-8), the pattern `carried` already uses (`loads.service.ts:498`) | Always-present `early: null`: changes every pinned response |
| DD-9 | An early load skips the end-of-load Reporting check, and the sweep ignores early loads | Today these checks never run during step 2. Running them would mark the waiting results of unchosen cells `not_submitted`, and the SP view makes such rows read-only (P-14, P-15). They start with the first normal round-2 load, as today | Restricting the check to the moved codes: they were just taken, so they have no returned-not-resubmitted row to check |

**Reversion challenge (Step 2.3):** no DD removes or inverts delivered behavior. DD-9 keeps today's behavior (no check during step 2) instead of adding one. Not run.

**Budget (tripwire):** 8 tasks · ~7000 LOC · ~12 review rounds. Raised by Santi on 2026-12-14 to ~5000 after T-2 reached ≈2040 LOC, then to ~7000 after T-5 reached ≈6300. The first estimate was ~800 LOC (≈320 production, ≈480 tests) and did not size the OpenAPI models, the in-memory fakes, or one suite per defect-class gate.

## 11. Premise Ledger

Count: 21 verified · 0 UNVERIFIED.
Blast-radius triggers: `live-path` (the admin's start, the run, the Lead's write and withdraw), `shared-state` (`writeDecision`, the withdraw window, the reporting-state check and sweep), `consumer` (load list/detail responses, the start body, the error envelope, the worklist option).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | Every loads route needs `ADMIN_ACCESS` | location | `server/src/ingestion/loads.controller.ts:113-114` | a5045fd2 | MAE-R-1 403 needs its own guard (Low) | — |
| P-2 | A literal route under `loads/` must be declared before `:loadId` | other | `loads.controller.ts:135` comment; `preview` `:149` before `:loadId` `:224` | a5045fd2 | Route shadowed (Low) | — |
| P-3 | The start body is `{}` and unknown keys are refused | consumer | `server/src/ingestion/dto/start-load.dto.ts` (empty class); `server/src/common/configure-app.ts:71-72` | a5045fd2 | An optional key could break today's front (High) | — |
| P-4 | `skipVerdict` takes resubmitted and carried, skips waiting and duplicates | live-path | `server/src/ingestion/load-rules.ts:161-226` | a5045fd2 | DD-1/DD-3 must re-implement eligibility (High) | — |
| P-5 | Start and preview choose round and step only via `stepInForce`/`entryRound` | live-path | `loads.unit-of-work.ts:358-359`; `loads.service.ts:330-331` | a5045fd2 | Early round override missed somewhere (High) | — |
| P-6 | A round-2 membership carries `load_id` and `previous_membership_id` | existence | `server/src/database/drizzle/schema/timeline-results.ts:98,135` | a5045fd2 | DD-6 "who" needs a column (Low) | — |
| P-7 | Every reviewer write goes through the exported `writeDecision` | shared-state | `rg -n "writeDecision\(" server/src --glob '!*.spec.ts'` → exported-function calls `assessment.service.ts:1401,3175,3346` and `worklist.service.ts:561` (arguments on the next line), definition `scope.ts:396`; the private `AssessmentService.writeDecision` (`:2333,2361,2374`) is the decision route and calls `decideAt` → `lockForWrite` → `:1401` | a5045fd2 | A write path bypasses the early clause (High) | — |
| P-8 | Other readers of the step state: worklist `stepOf`/`writable` (`worklist.service.ts:259,485`), withdraw window (`role-steps.ts:197-206`), SP response (`sp-response.service.ts:215,337,351,419`), SP view (`sp-view.service.ts:225,428`), result status (`assessment.service.ts:3479`) | shared-state | `rg -n "roleStepState\(\|audienceStepState\(\|liveReviewerRow\(" server/src --glob '!*.spec.ts'` | a5045fd2 | One of them shows "read only" on a writable early result (Low; 7.4 covers `writable`, `earlyOpen`, withdraw) | — |
| P-9 | A round-2 membership reads its step-3 assessment whatever the date | live-path | `role-steps.ts:245-257`; `worklist.store.ts:248-255` | a5045fd2 | The Lead opens the wrong assessment (High) | — |
| P-10 | `MembershipFacts` already has optional flags that default to false | other | `scope.ts:198-218` (`leadEscalated?`, `tpbEscalated?`) | a5045fd2 | A required field would touch every caller (Low) | — |
| P-11 | The SP view refuses responses on a result with a round-2 membership | live-path | `sp-response.service.ts:173-176` | a5045fd2 | MAE-R-5 needs new code (High) | — |
| P-12 | The round-2 withdraw window opens while `assessors`, `programs` or `lead_assessors` is in progress, so it would close for a moved result between step 2's end and step 3's start | shared-state | `role-steps.ts:197-206`; callers `assessment.service.ts:2769,2786` | a5045fd2 | Lead cannot withdraw in the gap (Low; 7.4 extends it) | — |
| P-13 | The Lead's finish and the release to Reporting read no step dates | data-env | `rg -n "closesAt\|opensAt\|viewTimeline\|audienceStepState\|roleStepState" server/src/assessment/release.service.ts server/src/assessment/release.store.ts server/src/assessment/release-sweeper.ts` → no hits; the round-2 end path reads dates only through `lockForWrite` → `writeDecision` (`assessment.service.ts:1401`) | a5045fd2 | A moved result could not end before step 3 (Low) | — |
| P-14 | The end of every round-2 load runs `checkReportingState` | live-path | `server/src/ingestion/load-runner.ts:287` (`if (load.round === 2) await this.checkReportingState(run)`) | a5045fd2 | DD-9 is unnecessary (Low) | — |
| P-15 | The reporting-state sweep selects a timeline as soon as it has one completed round-2 load, and checks every returned, not-resubmitted round-1 result of it; a row it marks is read-only in the SP view | shared-state | `loads.store.ts:1100-1126` (`buildReportingSweepTimelines`); `loads.store.ts:1055-1090` (`returnedWithoutRoundTwo`, timeline-wide); `sp-response.service.ts:178` and `sp-view.service.ts:428,502` (`isRemovedInReporting`) | a5045fd2 | Without DD-9, SP01/SP06 lose step 2 (High) | — |
| P-16 | The run reads the scope stored on the load row, lists the feed, then calls `setTotal` with the item count | live-path | `load-runner.ts:238-253` | a5045fd2 | The DD-4 filter point moves (Low) | — |
| P-17 | The end of every load stores `returnedNotResubmitted` counted over the whole timeline | other | `loads.unit-of-work.ts:684-690` | a5045fd2 | 6.3 note wrong (Low) | — |
| P-18 | The load's membership read drops the not-finished mark when the step-1 assessment has ended | data-env | `loads.store.ts:573-579` | a5045fd2 | Readiness could call a cell ready that the load would not take (High; 7.1 reuses this read) | — |
| P-19 | The exception filter forwards extra error keys only for listed codes | consumer | `server/src/common/http-exception.filter.ts:195-215`; `server/src/common/error-codes.ts:292` | a5045fd2 | `error.cells` never reaches the front (High; §4 adds both files) | — |
| P-20 | Staging's last migration is `0020`; `0021_review_presence` and `0022_reopen_step_one` are on `origin/dev` only, so this spec takes `0023` (corrected 2026-12-14) | data-env | `ls server/drizzle` → ends at `0020_cycle_reporting_ipsr_phase.sql`; `git ls-tree --name-only origin/dev server/drizzle/` → `0021_review_presence.sql`, `0022_reopen_step_one.sql` | a5045fd2; re-run 2026-12-14 | Journal collision on merge (High; § 5 sets the merge rule) | — |
| P-21 | The idempotency fingerprint includes the body and a stored refusal is replayed for the same key | other | `server/src/common/idempotency/idempotency.interceptor.ts:184-189,296`; `fingerprint.ts:35-46` (both judges) | a5045fd2 | Front contract note wrong (Low) | — |

Consumers of the changed contracts (copied into task `Consumers`): `client/src/app/core/api/loads-api.ts`, `client/src/app/core/api/loads.models.ts`, `client/src/app/pages/workspace/cycle/load-drawer.ts`, `cycle-loads.ts` (front, unchanged by this spec: no-cells path); server suites `server/src/ingestion/*.spec.ts`, `server/src/assessment/scope*.spec.ts`, `role-steps.spec.ts`, `worklist*.spec.ts`, `server/src/common/http-exception.filter*.spec.ts`.

### Accepted limits

| Limit | Why accepted |
|---|---|
| A returned result the program deleted or left unsubmitted keeps its cell `waiting`, so that cell cannot move early | Q1: only complete groups move. The result follows the normal step-3 load and the reporting-state check that starts then |
| A round-1 load during step 2 adds open round-1 rows; the next early move is refused `ROUND_ONE_OPEN` until the step-1 close reaches them | Same rule as a normal round-2 load today |
