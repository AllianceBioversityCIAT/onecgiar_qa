# Move groups of results ahead to step 2 early — Design

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/move-ahead-early-step-two` |
| Status | Approved (Santi, 2026-12-14); `JUDGMENT: APPROVED` (2 rounds), I-1 applied |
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
3. **Program side.** Two predicates, *visible* and *answerable*, are today's rules plus `upcoming` for a stamped membership. Every SP reader and the QA stage read them instead of the timeline-wide state.
4. **Chain.** The early step 2 → 3 move treats a cell whose round-1 memberships were all moved to step 2 as being in step 2, and counts round 1 still open for the chosen cells only.

Assessors need one new refusal: a round-1 withdraw on a moved result (today OQ-8 allows it after the end). Every other write already refuses on an ended assessment, as after the close.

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
  SP[SP view / respond / clarification / qa-status] --> O[programsVisibleFor / programsAnswerableFor]
  L[early 2→3 move] --> G[earlyTimeGate + cells in step 2 by move]
```

## 4. Extended Directory Structure

| Path | Change |
|---|---|
| `server/drizzle/0025_move_ahead_early_step_two.sql` + `meta/` + `rollback/` | New table `step_two_moves`; two nullable columns on `timeline_results` |
| `server/src/database/drizzle/schema/step-two-moves.ts` (new), `timeline-results.ts`, `index.ts` | Schema |
| `server/src/assessment/step-two-readiness.ts` (new, pure) | Candidate classification per cell, ready flags, time gate reasons |
| `server/src/assessment/step-two-move.service.ts`, `.store.ts`, `.controller.ts` (new), `dto/`, `models/` | Readiness, move, history; routes |
| `server/src/assessment/step-close.service.ts` | Extract the per-membership end (`assessedKeys` + outcome + end) into a shared, exported function both callers use; the close's behaviour is unchanged |
| `server/src/assessment/role-steps.ts` | `programsVisibleFor`, `programsAnswerableFor` predicates (DD-5); round-1 withdraw refused on a stamped membership is in `assessment.service.ts` `withdrawAt` (DD-9) |
| `server/src/assessment/sp-view/sp-response.service.ts`, `sp-view.service.ts`, `sp-view.store.ts`, `sp-thread.ts` | Gates read the helper; per-row SQL for listings |
| `server/src/assessment/qa-status.ts`, `worklist.store.ts`, `worklist.service.ts`, `assessment.service.ts` (detail status) | `programsStepStarted` becomes per row for stamped memberships |
| `server/src/assessment/assessment.store.ts` | `MembershipRecord.movedToStepTwo` |
| `server/src/ingestion/early-readiness.ts`, `loads.service.ts`, `loads.unit-of-work.ts`, `loads.store.ts` | Chain: cells in step 2 by move; open round-1 count per chosen cells |
| `server/src/common/error-codes.ts`, `http-exception.filter.ts` | `EARLY_STEP_NOT_ASSESSORS`, `EARLY_NO_PROGRAMS_STEP`; reuse `EARLY_CELLS_NOT_READY` with `cells` |
| `docs/specs/changes/move-ahead-early-step-two/front-contract.md` | Contract for Yeck |

## 5. Data Model

| Table | Column | Type | Meaning |
|---|---|---|---|
| `step_two_moves` (new) | `id`, `timeline_id` (FK), `cells` json NOT NULL, `counts` json NOT NULL (`{ returned, qualityAssessed }`), `moved_by` (FK users), `moved_at` datetime NOT NULL DEFAULT now, `request_id` varchar(64) NULL; index (`timeline_id`, `moved_at`) for the MAS-R-7 history listing | One row per move. Append-only |
| `timeline_results` | `moved_to_step_two_at` | datetime NULL | When a move ended this round-1 membership. NULL = not moved |
| `timeline_results` | `step_two_move_id` | int NULL FK → `step_two_moves.id` | Which move (who: `moved_by`) |

- Migration **0025** (renumbered 2026-12-14: QA-11 holds 0024; staging ends at 0023, dev at 0023 with 0022 reopen, P-15). Additive; rollback drops the FK, the columns, then the table (MySQL refuses to drop a column that still has an FK).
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

The three counts are disjoint and sum to the cell's open candidates: `assessed` = Assessed and the close would end it; `wouldNotFinish` = Assessed but the close would mark it not finished (a subset of the glossary's Assessed, reported apart); `notAssessed` = the rest. `moved` counts separately (already moved, not candidates). Decided by Santi, 2026-12-14 (T-3 gate).

### 6.2 `POST /api/v1/timelines/:id/step-two-moves` (MAS-R-2)

- Body `{ "earlyCells": [{ programId, resultTypeKey }, …] }`, `Idempotency-Key` required (`@Idempotent({ required: true })`, P-16).
- **400** `VALIDATION_FAILED`: same shape rules as the step-3 move (1–200 distinct cells, positive `programId`, `resultTypeKey` 1–64).
- **409** `EARLY_STEP_NOT_ASSESSORS`, `EARLY_NO_PROGRAMS_STEP`, cycle/window errors; **409** `EARLY_CELLS_NOT_READY` with `error.cells` (not ready, no candidate, out of scope, or stopped being ready under the lock).
- **200** `{ id, counts: { returned, qualityAssessed }, cells }`. Synchronous: the work is bounded by the chosen cells and done in one transaction.
- **Same key after a crash (accepted residual, Santi 2026-12-14):** the route does not call `markExecuted` (the module's replay reader reads the stored target as a comment id). If the process dies between commit and the key's completion, or the handler outlives the 120 s lease, a retry with the same key re-runs, finds nothing to move and answers 409 `EARLY_CELLS_NOT_READY` instead of the first 200. Nothing runs twice. The front reads a 409 after a same-key retry as "possibly already moved" and checks § 6.3.

### 6.3 `GET /api/v1/timelines/:id/step-two-moves` (MAS-R-7)

The timeline's moves, newest first: `{ id, movedAt, movedBy: { id, nickname }, cells, counts }`.

### 6.4 Changed responses

- SP view and SP thread: a moved result reads answerable while step 2 is upcoming (existing fields `writable` / comments). The result detail for the SP, the assessor and the admin adds `movedToStepTwo: { at, moveId }` **only when stamped** (MAS-NFR-3, W-4; absent otherwise, as MAE DD-8).
- QA stage: *Returned to program* for a stamped returned membership (existing status value).
- Early step-3 readiness (`changes/move-ahead-early`): a cell in step 2 by move adds `inStepTwo: true` only when true (DD-8 of MAE: absent otherwise).

## 7. Backend Module Design

### 7.1 Readiness (`step-two-readiness.ts`, pure; MAS-R-1)

1. **Candidates** are the close's own: pending, not ended, entry round 1, not marked not finished, with no assessment or a pending one (P-4). Auto-validated and not-in-QA rows are excluded by status. The cell is the membership's `program_clarisa_id`, `result_type_key` (P-5).
2. **Assessed** (corrected definition, P-3; W-1 decided by Santi 2026-12-14): the assessment has at least one reviewer row, and **every** reviewer row, an Admin acting as Assessor included, has `signed_at` set and its `last_change_at` is not later than its `signed_at`. A change in the same second as the Finish is not later (strict `>`, the rule the existing "changed later by" uses, P-20). A candidate nobody opened has no reviewer row: not Assessed.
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
   - for each candidate, run the **shared end** extracted from the close (DD-2): outcome → `keepUnreviewedKeys` → `applyEndCore` with the **system actor**, exactly as the close calls it (release row, comments visible, `close_*` audit row, `ended_by_system` set). The admin is recorded only on the `step_two_moves` row (C-1, P-21);
   - stamp `moved_to_step_two_at = now`, `step_two_move_id`; insert the `step_two_moves` row with cells and counts.
3. After commit: `releases.dispatch()`, not awaited (P-10).
4. The idempotency interceptor wraps the route (P-16). A replay returns the stored answer.

### 7.3 Program side (MAS-R-4, MAS-R-5)

Two predicates in `role-steps.ts`, each with today's rule as the base and one added clause for a stamped membership (S-1):

| Predicate | Today (base) | Added for a stamped membership | Never |
|---|---|---|---|
| `programsVisibleFor(state, moved)` | `in_progress` or `closed` (`commentsVisibleIn`, P-22) | `upcoming` | — |
| `programsAnswerableFor(state, moved)` | `in_progress` | `upcoming` | `closed` |

With the stamp absent, each predicate equals today's rule exactly (MAS-R-8). Every reader (P-11, re-enumerated) switches:

| Reader | Today | Uses |
|---|---|---|
| `sp-response.service.ts:158-163` respond, comment visibility (runs before `membershipFor` at `:164` today; the stamp is loaded first, or the check moves after `membershipFor`, N-4) | `commentsVisibleIn` | visible |
| `sp-response.service.ts:179` respond, pre-lock `stepState !== 'in_progress'` | in progress | answerable |
| `sp-response.service.ts:211-218` respond, under the lock (loads the membership's stamp in the transaction) | in progress | answerable |
| `sp-response.service.ts:336-341, 350-354` assessor clarification answer | in progress | answerable |
| `sp-response.service.ts:417-423` assessor thread form | in progress | answerable |
| `sp-view.service.ts:225, 233-236` judge and the `step` strip | timeline state | strip unchanged (it shows the timeline's dates); the front reads `movedToStepTwo` (§ 6.4) |
| `sp-view.service.ts:260` listing `commentsVisible` (SQL flag) | timeline flag | per-row SQL: visible |
| `sp-view.service.ts:363` comments of a result | `commentsVisibleIn` | visible |
| `sp-view.service.ts:426-475` `writable` / `readOnlyReason` | in progress | answerable |
| `scope.ts:353` `clarificationOpen` and `worklist.service.ts:394` `clarificationWindowOpen` | in progress | answerable, per row (SQL expression on the stamp) |
| `qa-status` `programsStepStarted` (`statusOf`, `statusSqlCase`; `worklist.service.ts:398`; `assessment.service.ts:3495-3497`) | timeline flag | timeline flag **or** the row's stamp (P-12) |

- Comments are also visible per comment only once `visible_to_program_at` is set by `applyEndCore` (P-13), so a moved result exposes exactly the comments the close would have.
- Each reader gets its own test row on a stamped membership (step 2 upcoming → open; step 2 closed → answerable refused, visible kept) and on an unstamped one (today).

### 7.4 Assessors (MAS-R-3)

- Writes (comment, validate, delete, Finish): no change. A moved assessment is ended, so they refuse as after the close (`AssessmentFinishedError`, P-14).
- **Withdraw: one new refusal (C-2).** Today a round-1 withdraw after the end is allowed on purpose while step 1 or step 2 is in progress (OQ-8, P-14). `withdrawAt` refuses, under its lock, a round-1 withdraw on a membership stamped `moved_to_step_two_at`, with the existing step-closed error. Unstamped memberships keep the OQ-8 behaviour exactly. This makes a moved result stricter than one ended by the close, on purpose: the program already sees the comment (N-2). The refusal also applies to an Admin acting as a role, who today may withdraw at any time (`assessment.service.ts:2774`): a moved result is read-only for every reviewer (N-3).
- The tests prove each write and the withdraw on a stamped membership, and the withdraw unchanged on an unstamped ended one.

### 7.5 Chain to step 3 (MAS-R-6)

- A cell is **in step 2 by move** (C-4, I-1) when it has at least one round-1 membership stamped `moved_to_step_two_at` and **every** round-1 membership of the cell that is not auto-validated or not-in-QA carries the stamp: no open candidate is left, and none was ended by the step-1 close instead of a move. Auto-validated and not-in-QA rows never count, and `timeline_results.ended_at` is not required (it is set only on Reporting's acknowledgement, P-23). A cell that mixes moved and close-ended results waits for step 2 to start by date.
- The step-3 readiness GET reports, per cell, `inStepTwo: true` when in step 2 by move. In the by-move window (next bullet) `available` is true only when at least one cell is ready **and** in step 2 by move, and `reason` stays `STEP_NOT_PROGRAMS` otherwise; outside that window the GET answers exactly as today (W-3, N-1).
- **The by-move window (N-1).** In the step-3 readiness, start and unit of work, the by-move exception applies **only while the step in force is the `assessors` step in progress, or the `programs` step is still `upcoming`** (the gap before step 2 opens). Then the start is allowed if **every chosen cell is in step 2 by move**. In every other state (step 2 in progress by date: today's rule; step 2 closed, step 3 or later in force: a normal load applies) the answer is exactly today's, `EARLY_STEP_NOT_PROGRAMS` when the step in force is not `programs` in progress (`early-readiness.ts:50-56, 80-83`). A test with step 3 in force and a moved cell must be refused.
- `LOAD_ROUND_ONE_OPEN` for a start by move counts open round-1 memberships of the **chosen cells only**. The timeline-wide count stays for every other start (P-17).
- The round-2 target remains the Lead step; candidates, eligibility and the run are unchanged.

## 8. Frontend / UX Component Architecture

Out of scope (Yeck). `front-contract.md` maps the step-2 strip, the drawer (from the step-3 mockup, extended for step 1), and the irreversible warning text of MAS-R-9. It also says that the SP `step` strip keeps showing the timeline's dates (step 2 upcoming) for a moved result, so the front explains the early window from `movedToStepTwo` (W-6).

## 9. Shared Contracts

- New codes: `EARLY_STEP_NOT_ASSESSORS`, `EARLY_NO_PROGRAMS_STEP`. Reused: `EARLY_CELLS_NOT_READY` (filter already forwards `cells`).
- `inStepTwo?` on step-3 readiness cells (absent when false).

## 10. Design Decisions

| ID | Decision | Why | Rejected |
|---|---|---|---|
| DD-1 | A move is one transaction over all chosen candidates, under timeline FOR UPDATE | D3 all-or-nothing; blocks assessor edits between check and end (P-9) | Per-membership transactions like the close: a half-moved cell on any failure |
| DD-2 | Extract **only** the close's in-transaction end into one shared function: given the locked assessment, the validations, the live comment keys and the assessed keys, compute the outcome and, for `returned`/`quality_assessed`, run `keepUnreviewedKeys` + `applyEndCore` with the system actor. The locks, the re-checks, the `markUnfinished` branch, the latest-version fallback of `assessedKeys` and the `AssessmentFinishedError → skipped` catch **stay in the close** (W-6). In the move, a 0-row end throws and rolls back | One definition of the outcome and end (P-6..P-8); the close's behaviour is unchanged and its suites stay unedited | Re-implementing the end in the move service |
| DD-3 | *Assessed* = every reviewer row (acting Admin included) signed, none changed later (strict `>`), at least one row | QA has no per-result assignment (P-3); a later edit by anyone voids the Finish for readiness (D3); W-1 decided by Santi 2026-12-14 | "Every assessor in scope signed": would demand Finish from people who never opened the result. Excluding Admin rows: would move content nobody signed |
| DD-4 | Stamp on `timeline_results` + `step_two_moves` table | Readers already load the membership row (P-11); the table gives the history without touching `timeline_loads` (P-18) | Recording moves as loads: blocks the running-load lock and appears in the load list |
| DD-5 | Two predicates, *visible* and *answerable*, each today's rule plus `upcoming` for a stamped membership, read by every reader of § 7.3 | Visibility after step 2 closes stays as today (S-1); answering never reopens `closed`; absent stamp = today | One "open" helper: hides comments everywhere once step 2 closes. Opening the programs step for the timeline |
| DD-6 | Chain judged per chosen cell, only in the by-move window (step 1 in progress or step 2 still upcoming, N-1) | D4: one step at a time per group, without changing starts of timelines already in step 2 | A timeline-wide override |
| DD-7 | The end runs with the **system** actor, exactly as the close; the admin is recorded on `step_two_moves` (and reachable from each membership's `step_two_move_id`) | A user actor writes `end_*` audit rows, sets `finished_by` and leaves `ended_by_system` at 0 (P-21): not the close's end (C-1). No audit enum change (P-19) | Admin as actor; a new audit action (enum migration) |
| DD-9 | A round-1 withdraw on a stamped membership is refused, for assessors and for an Admin acting as a role | The program already sees the comment (C-2). Stricter than after the close on purpose: OQ-8 stays only for unstamped ones (N-2, N-3) | Leaving OQ-8 open on moved results |
| DD-8 | The move answers 200 synchronously | Bounded work, admin waits for the outcome counts | An async run like loads: no Reporting read is involved |

**Reversion challenge (Step 2.3):** no DD removes delivered behavior. DD-2 refactors the close; MAS-R-8 and the unchanged close suites guard it. Not run.

**Budget (tripwire, KZ-auth--user-management--core-2):** 10 tasks · ~6,000 LOC (≈1,500 production, ≈4,500 tests: one suite per defect-class gate, one test row per § 7.3 reader) · ~16 review rounds.

## 11. Premise Ledger

Count: 23 verified · 1 UNVERIFIED (High: 1). Round-1 judgment refuted P-11 and P-14; both rewritten below (C-2, C-3).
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
| P-9 | Every assessor write (`lockForWrite`), the withdraw, the close per membership, the SP respond and the release acknowledgement take timeline FOR SHARE | shared-state | `assessment.service.ts:1400, 2791`; `step-close.service.ts:381-394`; `sp-response.service.ts:212, 348`; `release.service.ts:468` | 7632e68e | D3 race open (High) | — |
| P-10 | The release is an outbox dispatched after commit, not awaited, global | location | `step-close.service.ts:126, 525-539`; `release.service.ts:202-215` | 7632e68e | Dispatch call (Low) | — |
| P-11 | Readers of the programs-step state or comment visibility are exactly the rows of the § 7.3 table: `sp-response.service.ts:158-163, 179, 211-218, 336-341, 350-354, 417-423`; `sp-view.service.ts:225, 233-236, 260, 363, 426-475`; `scope.ts:353`; `worklist.service.ts:394, 398`; `assessment.service.ts:3495-3497`; `role-steps.ts:214-221` (withdraw window). Respond under the lock has only the comment scope (membership id), not the row | shared-state | Function-call grep `rg -n "audienceStepState\(|programsStepStarted\(|commentsVisibleIn\(|roleStepState\(|isRoleStepOpen\(|clarificationOpen" server/src --glob '!*.spec.ts'`, plus `rg -n "stepState|'programs'|in_progress" server/src/assessment/sp-view server/src/assessment/scope.ts server/src/assessment/worklist.service.ts` (judges' round 1; T-6 re-runs both as its first step) | 7632e68e | A reader left timeline-wide (High; one test row each) | T-6 re-runs both greps as its first step |
| P-12 | `programsStepStarted` is one boolean per timeline into `statusOf` and a literal in `statusSqlCase` | shared-state | `qa-status.ts:97, 194-207`; SQL literal `qa-status.ts:346-350`; `worklist.store.ts:489-492`; `worklist.service.ts:398` | 7632e68e | QA stage reads *Assessed* (Low) | — |
| P-13 | Comments reach the program per comment only after `visible_to_program_at`, set by `markCommentsVisible` in the end | shared-state | `sp-view.store.ts:282`; `assessment.store.ts:1747` | 7632e68e | Early leak of comments (High) | — |
| P-14 | An ended assessment refuses assessor writes (comment, validate, delete, Finish) with `AssessmentFinishedError`; a round-1 **withdraw** after the end stays allowed on purpose while step 1 or 2 is in progress (OQ-8) | live-path | `step-close.service.ts:460-463`; `assessment.service.ts:2693-2694, 2815` ("No `status` check for round 1 on purpose (OQ-8)"); `role-steps.ts:202-203, 214-221` | 7632e68e | Writes would need a gate (High); the withdraw needs DD-9 (applied) | — |
| P-15 | Staging ends at `0023_move_ahead_early`; dev also has `0022_reopen_step_one`; next is 0024 (QA-11); this spec renumbered to 0025 on 2026-12-14 | data-env | `ls server/drizzle`; `git ls-tree --name-only origin/dev server/drizzle/` | 7632e68e / dev de68653c | Journal collision (High) | — |
| P-16 | A required-idempotency POST uses `@Idempotent({ required: true })` | location | `loads.controller.ts:207-210`; `idempotent.decorator.ts:27-30` | 7632e68e | Route pattern (Low) | — |
| P-17 | The step-3 gate: `earlyTimeGate` refuses unless `programs` is in force and in progress; the open round-1 count is timeline-wide; call sites at readiness, start and under the lock | live-path | `ingestion/early-readiness.ts:58-86`; `loads.store.ts:624-641`; `loads.service.ts:614-625, 798-809`; `loads.unit-of-work.ts:380-411` | 7632e68e | Chain missed a site (High) | — |
| P-18 | `timeline_loads` is a poor home for a move (running lock per cycle, NOT NULL step/scope, listed as a load) | other | `schema/timeline-loads.ts:22, 84-121` | 7632e68e | DD-4 alternative (Low) | — |
| P-19 | `assessment_audit_events.action` is a closed MySQL enum that already has `close_returned`, `close_quality_assessed` | existence | `schema/assessment-audit-events.ts:16-46, 62` | 7632e68e | DD-7 (Low) | — |
| P-20 | The existing "changed later by" view compares `last_change_at > signed_at` (strict); both columns store whole seconds | other | `assessment/reviewers-view.ts:57`; `assessment.store.ts:1526-1543` | 7632e68e | DD-3 tie rule (Low) | — |
| P-21 | `applyEndCore` with a user actor writes `end_*` audit actions, sets `finished_by` to that user and `ended_by_system` 0; with the system actor it writes `close_*` and `ended_by_system` 1, as the close | shared-state | `assessment.service.ts:376-380, 425-435, 451-481`; `assessment.store.ts:1655-1658`; `release.service.ts:496-506` | 7632e68e | DD-7 (High) | — |
| P-22 | Comment visibility today is `in_progress || closed` of the programs step | shared-state | `sp-thread.ts:76-78`; used at `sp-response.service.ts:160`, `sp-view.service.ts:260, 363` | 7632e68e | DD-5 would hide comments after step 2 closes (High) | — |
| P-23 | A round-1 end updates `result_assessments` only; `timeline_results.ended_at` is set when Reporting acknowledges the release | location | `assessment.store.ts:1649-1667`; `release.service.ts:484-489` | 7632e68e | § 7.5 definition (High) | — |
| P-24 | `feat/reopen-step-one` (F-060, dev only, not on staging) reopens ended round-1 assessments; what it does to a membership stamped `moved_to_step_two_at` is unknown | other | `UNVERIFIED — confirm at source before relying on it` (code not on this branch's base) | — | A reopened moved result could leave the program answering a reopened assessment (High) | T-10 first step (Leader), before merging either branch to staging: read F-060's reopen on `origin/feat/reopen-step-one`; if it can reopen a stamped membership, add a refusal or clear the stamp there (W-2) |

Consumers of the changed contracts: `client/src/app/pages/workspace/review/**`, SP embed in Reporting (reads `writable`/comments), `client/src/app/core/api/loads.models.ts` (step-3 readiness `inStepTwo`); server suites `server/src/assessment/step-close*.spec.ts`, `sp-view/*.spec.ts`, `qa-status.spec.ts`, `worklist*.spec.ts`, `role-steps.spec.ts`, `server/src/ingestion/early-readiness*.spec.ts`, `loads.service.early-*.spec.ts`, `loads.unit-of-work.spec.ts`, `server/test/*sp*.e2e-spec.ts`, `server/test/ingestion-early-*.e2e-spec.ts`.
