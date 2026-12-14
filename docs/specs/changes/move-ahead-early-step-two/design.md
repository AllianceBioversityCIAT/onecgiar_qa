# Move groups of results ahead to step 2 early — Design

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/move-ahead-early-step-two` |
| Status | Draft — Phase 2 |
| Depth | Standard |
| Verified at | `origin/staging` `7632e68e` (worktree HEAD `8b3dc5a9` differs only in this spec's docs) |
| Requirements | `requirements.md` (Phase 1 approved by Santi, 2026-12-14; *Assessed* corrected here, P-3) |
| Backend lead | `nestjs-data` (transaction, migration, stores), `nestjs-feature` (routes, DTO, errors), `nestjs-testing` (suites) |
| Stack skills | NestJS (`server/package.json`) → nestjs-feature, nestjs-data, nestjs-testing; any-stack: `api-design-principles`, `error-handling-patterns` |
| Lessons applied | KZ-auth--user-management--core-2 (test budget from defect-class gates, § 10 budget) |

## 2. Executive Summary

A move to step 2 is **the step-1 close's own per-result end, run early, for the candidates of chosen cells, in one transaction**. Four pieces:

1. **Read.** A pure readiness module classifies each step-1 candidate (Assessed, not Assessed, would not finish) by cell.
2. **Write.** One unit of work locks the timeline for update, re-checks readiness, and ends every candidate of the chosen cells with the close's outcome rules and the same end path (`applyEndCore`). It stamps each membership as moved to step 2 and records the move. All or nothing. The Reporting release is dispatched after commit.
3. **Program side.** One helper decides whether "the programs step is open" for a membership: in progress by date, or upcoming and the membership is stamped. Every SP reader and the QA stage read that helper instead of the timeline-wide state.
4. **Chain.** The early step 2 → 3 move treats a cell whose round-1 memberships were all moved to step 2 as being in step 2, and counts round 1 still open for the chosen cells only.

Assessors need no new gate: an ended assessment already refuses their writes, exactly as after the close.

## 3. Architecture Overview

```mermaid
flowchart LR
  A[Admin] -->|GET step-two-moves/readiness| R[StepTwoMoveService.readiness]
  R --> C[(candidates of the timeline + reviewers)]
  R --> P[step-two-readiness.ts pure]
  A -->|POST step-two-moves earlyCells| M[StepTwoMoveService.move]
  M --> U[unit of work: timeline FOR UPDATE]
  U --> P
  U --> E[closeOutcome + keepUnreviewedKeys + applyEndCore per candidate]
  E --> S[stamp moved_to_step_two_at + record move]
  M -.after commit.-> D[ReleaseDispatcher.dispatch]
  SP[SP view / respond / clarification / qa-status] --> O[programsOpenFor timing + membership]
  L[early 2→3 move] --> G[earlyTimeGate + cells in step 2 by move]
```

## 4. Extended Directory Structure

| Path | Change |
|---|---|
| `server/drizzle/0024_move_ahead_early_step_two.sql` + `meta/` + `rollback/` | New table `step_two_moves`; two nullable columns on `timeline_results` |
| `server/src/database/drizzle/schema/step-two-moves.ts` (new), `timeline-results.ts`, `index.ts` | Schema |
| `server/src/assessment/step-two-readiness.ts` (new, pure) | Candidate classification per cell, ready flags, time gate reasons |
| `server/src/assessment/step-two-move.service.ts`, `.store.ts`, `.controller.ts` (new), `dto/`, `models/` | Readiness, move, history; routes |
| `server/src/assessment/step-close.service.ts` | Extract the per-membership end (`assessedKeys` + outcome + end) into a shared, exported function both callers use; the close's behaviour is unchanged |
| `server/src/assessment/role-steps.ts` | `programsOpenFor(timing, movedToStepTwo)` helper |
| `server/src/assessment/sp-view/sp-response.service.ts`, `sp-view.service.ts`, `sp-view.store.ts`, `sp-thread.ts` | Gates read the helper; per-row SQL for listings |
| `server/src/assessment/qa-status.ts`, `worklist.store.ts`, `worklist.service.ts`, `assessment.service.ts` (detail status) | `programsStepStarted` becomes per row for stamped memberships |
| `server/src/assessment/assessment.store.ts` | `MembershipRecord.movedToStepTwo` |
| `server/src/ingestion/early-readiness.ts`, `loads.service.ts`, `loads.unit-of-work.ts`, `loads.store.ts` | Chain: cells in step 2 by move; open round-1 count per chosen cells |
| `server/src/common/error-codes.ts`, `http-exception.filter.ts` | `EARLY_STEP_NOT_ASSESSORS`, `EARLY_NO_PROGRAMS_STEP`; reuse `EARLY_CELLS_NOT_READY` with `cells` |
| `docs/specs/changes/move-ahead-early-step-two/front-contract.md` | Contract for Yeck |

## 5. Data Model

| Table | Column | Type | Meaning |
|---|---|---|---|
| `step_two_moves` (new) | `id`, `timeline_id` (FK), `cells` json NOT NULL, `counts` json NOT NULL (`{ returned, qualityAssessed }`), `moved_by` (FK users), `moved_at` datetime, `request_id` varchar(64) NULL | One row per move. Append-only |
| `timeline_results` | `moved_to_step_two_at` | datetime NULL | When a move ended this round-1 membership. NULL = not moved |
| `timeline_results` | `step_two_move_id` | int NULL FK → `step_two_moves.id` | Which move (who: `moved_by`) |

- Migration **0024** (staging ends at 0023, dev at 0023 with 0022 reopen, P-15). Additive; rollback drops the columns then the table.
- No index on the stamp: it is read with rows already selected by key; the listing expression reads it per row.

## 6. API Design

All under `ADMIN_ACCESS`, new controller, `programId` is the CLARISA id.

### 6.1 `GET /api/v1/timelines/:id/step-two-moves/readiness` (MAS-R-1)

| Field | Meaning |
|---|---|
| `available`, `reason` | `reason` when not available: `STEP_NOT_ASSESSORS` (step 1 not in progress) · `NO_PROGRAMS_STEP` · `WINDOW_CLOSED` · `CYCLE_CLOSED` |
| `target` | `{ round: 1, stepPosition, stepName }` of the programs step |
| `cells[]` | `{ programId, programCode, resultTypeKey, assessed, notAssessed, wouldNotFinish, moved, ready }` |
| `totals` | Sums |

`ready` = `notAssessed == 0 && wouldNotFinish == 0 && assessed > 0`. Always 200 for time reasons; 404 / 403 as usual.

### 6.2 `POST /api/v1/timelines/:id/step-two-moves` (MAS-R-2)

- Body `{ "earlyCells": [{ programId, resultTypeKey }, …] }`, `Idempotency-Key` required (`@Idempotent({ required: true })`, P-16).
- **400** `VALIDATION_FAILED`: same shape rules as the step-3 move (1–200 distinct cells, positive `programId`, `resultTypeKey` 1–64).
- **409** `EARLY_STEP_NOT_ASSESSORS`, `EARLY_NO_PROGRAMS_STEP`, cycle/window errors; **409** `EARLY_CELLS_NOT_READY` with `error.cells` (not ready, no candidate, out of scope, or stopped being ready under the lock).
- **200** `{ id, counts: { returned, qualityAssessed }, cells }`. Synchronous: the work is bounded by the chosen cells and done in one transaction.

### 6.3 `GET /api/v1/timelines/:id/step-two-moves` (MAS-R-7)

The timeline's moves, newest first: `{ id, movedAt, movedBy: { id, nickname }, cells, counts }`.

### 6.4 Changed responses

- SP view and SP thread: a moved result reads answerable while step 2 is upcoming (existing fields `writable` / comments; no new key).
- QA stage: *Returned to program* for a stamped returned membership (existing status value).
- Early step-3 readiness (`changes/move-ahead-early`): a cell in step 2 by move adds `inStepTwo: true` only when true (DD-8 of MAE: absent otherwise).

## 7. Backend Module Design

### 7.1 Readiness (`step-two-readiness.ts`, pure; MAS-R-1)

1. **Candidates** are the close's own: pending, not ended, entry round 1, not marked not finished, with no assessment or a pending one (P-4). Auto-validated and not-in-QA rows are excluded by status. The cell is the membership's `program_clarisa_id`, `result_type_key` (P-5).
2. **Assessed** (corrected definition, P-3): at least one non-admin reviewer row has `signed_at`, and every non-admin reviewer row has `signed_at` not null and not earlier than its `last_change_at`. A candidate nobody opened has no reviewer row: not Assessed.
3. **Would not finish**: `closeOutcome(unreviewedKeys(...))` returns `not_finished` (P-6, P-7).
4. **Moved**: round-1 rows of the cell with `moved_to_step_two_at` set.
5. **Time gate**: cycle active, window open, the step in force is the `assessors` step and in progress, and the timeline has a `programs` step.

### 7.2 Move (`step-two-move.service.ts` + unit of work; MAS-R-2, MAS-R-5, MAS-NFR-2)

1. Before the transaction: the time gate (cheap, no lock), then the assessed-keys of each pinned field-config version (cached, as the close does, P-7).
2. **One transaction** (READ COMMITTED, deadlock retry as the close, P-8):
   - lock the timeline **FOR UPDATE**. Every assessor write, the close's per-membership work and the SP respond take it **FOR SHARE**, so they wait (P-9);
   - re-judge the time gate;
   - read the candidates of the chosen cells with their reviewers, ordered by membership id; lock each assessment and membership FOR UPDATE in that order;
   - re-judge readiness on the locked rows; **any chosen cell not ready → throw `EARLY_CELLS_NOT_READY` with those cells; the transaction rolls back and nothing is written** (D3);
   - for each candidate, run the **shared end** extracted from the close (DD-2): outcome → `keepUnreviewedKeys` → `applyEndCore` with the admin as actor (release row, comments visible, `close_*` audit row);
   - stamp `moved_to_step_two_at = now`, `step_two_move_id`; insert the `step_two_moves` row with cells and counts.
3. After commit: `releases.dispatch()`, not awaited (P-10).
4. The idempotency interceptor wraps the route (P-16). A replay returns the stored answer.

### 7.3 Program side (MAS-R-4, MAS-R-5)

- `programsOpenFor(timing, movedToStepTwo)` in `role-steps.ts`: `in_progress` by date, **or** `upcoming` and `movedToStepTwo`. `closed` is never opened (mirrors MAE DD-7).
- Each reader switches to it with the membership's stamp (enumerated in P-11):
  - `sp-response.service.ts` respond (before the lock and re-judged inside it, loading the membership's stamp in the transaction), assessor clarification answer, assessor thread;
  - `sp-view.service.ts` result detail and comments; the listing's `commentsVisible` becomes a per-row SQL expression;
  - `qa-status`: `programsStepStarted` becomes per row (the timeline flag **or** the row's stamp), in `statusOf` and `statusSqlCase` (P-12).
- Comments are also visible per comment only once `visible_to_program_at` is set by `applyEndCore` (P-13), so a moved result exposes exactly the comments the close would have.

### 7.4 Assessors (MAS-R-3)

No change. A moved assessment is ended, so every write refuses as after the close (`AssessmentFinishedError`), and the withdraw requires a pending assessment (P-14). The tests prove it on a stamped membership.

### 7.5 Chain to step 3 (MAS-R-6)

- A cell is **in step 2 by move** when its round-1 memberships of the timeline are all ended and every one carries `moved_to_step_two_at`.
- In the step-3 readiness, start and unit of work: when the step in force is not `programs` in progress, the start is still allowed if **every chosen cell is in step 2 by move**. Otherwise `EARLY_STEP_NOT_PROGRAMS` as today.
- `LOAD_ROUND_ONE_OPEN` for a start by move counts open round-1 memberships of the **chosen cells only**. The timeline-wide count stays for every other start (P-17).
- The round-2 target remains the Lead step; candidates, eligibility and the run are unchanged.

## 8. Frontend / UX Component Architecture

Out of scope (Yeck). `front-contract.md` maps the step-2 strip, the drawer (from the step-3 mockup, extended for step 1), and the irreversible warning text of MAS-R-9.

## 9. Shared Contracts

- New codes: `EARLY_STEP_NOT_ASSESSORS`, `EARLY_NO_PROGRAMS_STEP`. Reused: `EARLY_CELLS_NOT_READY` (filter already forwards `cells`).
- `inStepTwo?` on step-3 readiness cells (absent when false).

## 10. Design Decisions

| ID | Decision | Why | Rejected |
|---|---|---|---|
| DD-1 | A move is one transaction over all chosen candidates, under timeline FOR UPDATE | D3 all-or-nothing; blocks assessor edits between check and end (P-9) | Per-membership transactions like the close: a half-moved cell on any failure |
| DD-2 | Extract the close's per-membership end into one shared function; move and close call it | One definition of the outcome and end (P-6..P-8) | Re-implementing the end in the move service |
| DD-3 | *Assessed* = every non-admin reviewer signed after their last change, at least one | QA has no per-result assignment (P-3); a later edit voids the Finish for readiness (D3) | "Every assessor in scope signed": would demand Finish from people who never opened the result |
| DD-4 | Stamp on `timeline_results` + `step_two_moves` table | Readers already load the membership row (P-11); the table gives the history without touching `timeline_loads` (P-18) | Recording moves as loads: blocks the running-load lock and appears in the load list |
| DD-5 | `programsOpenFor` helper read by every SP reader | One rule, `closed` never opens, absent stamp = today | Opening the programs step for the timeline |
| DD-6 | Chain judged per chosen cell | D4: one step at a time per group, without changing starts of timelines already in step 2 | A timeline-wide override |
| DD-7 | Admin is the audit actor of the `close_*` rows of a move; the move row says it was a move | No change to the closed audit enum (P-19) | A new audit action: needs an enum migration |
| DD-8 | The move answers 200 synchronously | Bounded work, admin waits for the outcome counts | An async run like loads: no Reporting read is involved |

**Reversion challenge (Step 2.3):** no DD removes delivered behavior. DD-2 refactors the close; MAS-R-8 and the unchanged close suites guard it. Not run.

**Budget (tripwire, KZ-auth--user-management--core-2):** 9 tasks · ~5,500 LOC (≈1,400 production, ≈4,100 tests: one suite per defect-class gate) · ~16 review rounds.

## 11. Premise Ledger

Count: 19 verified · 0 UNVERIFIED.
Blast-radius triggers: `live-path` (admin move, SP respond, close), `shared-state` (close end path, SP gates, qa-status, step-3 gate), `consumer` (SP / worklist / detail responses, step-3 readiness response, error envelope).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | Round-1 Finish while step 1 is open only sets the reviewer's `signed_at`; the assessment stays pending | live-path | `assessment.service.ts:1253-1293`, `:1267-1272` | 7632e68e | MAS-R-2 would not be needed (High) | — |
| P-2 | Round 1 ends only at the step-1 close, per timeline | live-path | `step-close.store.ts:232-266`; `step-close.service.ts:276-331` | 7632e68e | Scope (High) | — |
| P-3 | QA has no per-result assessor assignment; reviewer rows are created per user who writes; nothing ever clears `signed_at`; a later write sets `last_change_at` | existence | `schema/assessment-reviewers.ts:22-45`; `rg -n "unsign|clearSign" server/src` → 0 hits; `assessment.store.ts:1529-1543` | 7632e68e | DD-3 wrong (High) | — |
| P-4 | The close's candidates: pending, not ended, entry round 1, not marked unfinished, assessment absent or pending; auto_validated/not_in_qa excluded by status | location | `step-close.store.ts:214-223`; `schema/timeline-results.ts:38-42` | 7632e68e | 7.1 candidates wrong (High) | — |
| P-5 | The cell columns are `program_clarisa_id` and `result_type_key` | existence | `schema/timeline-results.ts:106-107` | 7632e68e | Cell key (Low) | — |
| P-6 | `unreviewedKeys` and `closeOutcome` are pure | other | `assessment-rules.ts:82-108` | 7632e68e | DD-2 harder (Low) | — |
| P-7 | The close loads assessed keys from the pinned version (cached, outside the tx), validations and live comment keys per assessment | location | `step-close.service.ts:416-435, 492-519`; `step-close.store.ts:295-301` | 7632e68e | 7.2 inputs (Low) | — |
| P-8 | `applyEndCore` takes the write store as its executor (tx-bound); several memberships can be ended in one unit of work; a 0-row end throws and rolls back; deadlock retry exists | shared-state | `assessment.service.ts:446-479`; `assessment.store.ts:1363-1367`; `step-close.store.ts:660-682` | 7632e68e | DD-1 not feasible (High) | — |
| P-9 | Every assessor write (`lockForWrite`), the close per membership and the SP respond take timeline FOR SHARE | shared-state | `assessment.service.ts:1400`; `step-close.service.ts:381-394`; `sp-response.service.ts:213` | 7632e68e | D3 race open (High) | — |
| P-10 | The release is an outbox dispatched after commit, not awaited, global | location | `step-close.service.ts:126, 525-539`; `release.service.ts:202-215` | 7632e68e | Dispatch call (Low) | — |
| P-11 | Programs-step readers: `sp-response.service.ts:160,215,337,351,419`; `sp-view.service.ts:225,260,363`; `worklist.service.ts:394,398`; `assessment.service.ts:3495,3497`; respond at `:215` has only the comment scope (membership id), not the row | shared-state | `rg -n "audienceStepState\(|programsStepStarted\(|commentsVisibleIn\(|roleStepState\(" server/src --glob '!*.spec.ts'` | 7632e68e | A reader left timeline-wide (High; one row each in tests) | — |
| P-12 | `programsStepStarted` is one boolean per timeline into `statusOf` and a literal in `statusSqlCase` | shared-state | `qa-status.ts:97, 194-207, 230`; `worklist.store.ts:489-492`; `worklist.service.ts:398` | 7632e68e | QA stage reads *Assessed* (Low) | — |
| P-13 | Comments reach the program per comment only after `visible_to_program_at`, set by `markCommentsVisible` in the end | shared-state | `sp-view.store.ts:282`; `assessment.store.ts:1747` | 7632e68e | Early leak of comments (High) | — |
| P-14 | An ended assessment refuses assessor writes and withdraws (`AssessmentFinishedError`, pending required) | live-path | `step-close.service.ts:460-463`; `assessment.service.ts:2776-2802` | 7632e68e | MAS-R-3 needs a gate (High) | T-6 test |
| P-15 | Staging ends at `0023_move_ahead_early`; dev also has `0022_reopen_step_one`; next is 0024 | data-env | `ls server/drizzle`; `git ls-tree --name-only origin/dev server/drizzle/` | 7632e68e / dev de68653c | Journal collision (High) | — |
| P-16 | A required-idempotency POST uses `@Idempotent({ required: true })` | location | `loads.controller.ts:207-210`; `idempotent.decorator.ts:27-30` | 7632e68e | Route pattern (Low) | — |
| P-17 | The step-3 gate: `earlyTimeGate` refuses unless `programs` is in force and in progress; the open round-1 count is timeline-wide; call sites at readiness, start and under the lock | live-path | `ingestion/early-readiness.ts:58-86`; `loads.store.ts:624-641`; `loads.service.ts:614-625, 798-809`; `loads.unit-of-work.ts:380-411` | 7632e68e | Chain missed a site (High) | — |
| P-18 | `timeline_loads` is a poor home for a move (running lock per cycle, NOT NULL step/scope, listed as a load) | other | `schema/timeline-loads.ts:22, 84-121` | 7632e68e | DD-4 alternative (Low) | — |
| P-19 | `assessment_audit_events.action` is a closed MySQL enum that already has `close_returned`, `close_quality_assessed` | existence | `schema/assessment-audit-events.ts:16-46, 62` | 7632e68e | DD-7 (Low) | — |

Consumers of the changed contracts: `client/src/app/pages/workspace/review/**`, SP embed in Reporting (reads `writable`/comments), `client/src/app/core/api/loads.models.ts` (step-3 readiness `inStepTwo`); server suites `server/src/assessment/step-close*.spec.ts`, `sp-view/*.spec.ts`, `qa-status.spec.ts`, `worklist*.spec.ts`, `role-steps.spec.ts`, `server/src/ingestion/early-readiness*.spec.ts`, `loads.service.early-*.spec.ts`, `loads.unit-of-work.spec.ts`, `server/test/*sp*.e2e-spec.ts`, `server/test/ingestion-early-*.e2e-spec.ts`.
