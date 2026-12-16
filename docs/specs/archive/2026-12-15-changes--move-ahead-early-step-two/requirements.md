# Move groups of results ahead to step 2 early — Requirements

## 1. Document Control

| Spec path | Status | Ticket | Depth | Last updated |
|---|---|---|---|---|
| `docs/specs/changes/move-ahead-early-step-two` | Approved (Santi, 2026-12-14) | none yet | Standard (one migration, two routes, SP gates, one widened gate) | 2026-12-14 |

| Field | Value |
|---|---|
| Type / Deliverable | Change / software |
| AI Agent | no |
| Approval Mode | gated |
| Source | `proposal.md` (this folder), approved by Santi 2026-12-14 with decisions D1–D4 |
| Verified at | `origin/staging` `7632e68e` |
| Requirement IDs | `MAS-R-<n>`, `MAS-NFR-<n>` |
| Extends | `changes/move-ahead-early` (MAE, step 2 → 3), `changes/round-one-shared-assessment` (sign-off), `assessment/step-1-assessment` (step-1 close) |
| Hard constraint | Without the new action and the new mark, every route and gate answers exactly as today (MAS-R-8). Results not moved are never affected (Santi) |
| Front | Yeck; this spec delivers `front-contract.md` |

## 2. Executive Summary

Today round 1 ends for every result of a timeline at once, when step 1 closes by date, and a program can answer only once step 2 opens by date. This change lets the **QA Admin** end round 1 early for chosen groups (science program × result type) whose results are all *Assessed*, so their programs answer right away. The results are closed for the assessors exactly as the step-1 close would close them. Every other result stays in step 1, untouched. A group moved early to step 2 can later move early to step 3 with the existing move, one step at a time.

## 3. Glossary

| Term | Meaning |
|---|---|
| Cell | One science program × one result type of a timeline, taken from the round-1 membership (lead program, result type) |
| Group | A set of cells: a whole program, a whole result type, or single cells |
| Step-1 candidate | An open round-1 membership of the timeline that the step-1 close would end: pending, not ended, not marked not finished. Auto-validated and not-in-QA results are never candidates |
| Assessed | A candidate on which every user who wrote on it (an Admin acting as Assessor included) gave Finish, none changed it after their Finish (a change in the same second is not after), and at least one gave Finish. One assessor or two, whoever worked on it; two is never required. QA has no per-result assignment (corrected 2026-12-14, design P-3; Admin rows decided by Santi after judgment W-1) |
| Would not finish | An Assessed candidate that the step-1 close would mark *not finished*: unreviewed fields and no live comment |
| Ready cell (step 1) | A cell with at least one candidate where every candidate is Assessed and none would not finish |
| Move to step 2 | Ending round 1 now for every candidate of chosen ready cells, as the step-1 close would end it |
| Moved to step 2 | A round-1 membership ended by a move to step 2 |
| In step 2 (for a cell) | The timeline's step 2 is in progress by date, or every round-1 result of the cell that is under assessment was moved to step 2 (at least one; none ended by the normal step-1 close) (judgment C-4, I-1) |

## 4. System Context & Scope

Today (cited at `7632e68e`):

- An assessor's Finish in round 1 is a sign-off. The assessment stays `pending`, nothing is released and no comment becomes visible (`server/src/assessment/assessment.service.ts:1253-1293`).
- Round 1 ends only at the step-1 close, a sweep per timeline once step 1's date has passed (`assessment/step-close.store.ts:232-266`). Per result it ends as `returned` (live comments) or `quality_assessed` (nothing unreviewed), or marks `not_finished` (`assessment/assessment-rules.ts:100-108`), releasing to Reporting through the outbox and making comments visible (`assessment.service.ts:405-479`).
- The close takes only open round-1 memberships, so an ended one is skipped (`step-close.store.ts:214-223`).
- A program sees comments and responds only while the programs step is in progress by date, judged for the whole timeline (`assessment/sp-view/sp-response.service.ts:158-163, 179, 211-218`; `sp-thread.ts:77-78`; `sp-view.service.ts:426-476`). The assessor's answer to a clarification request has the same gate (`sp-response.service.ts:336-354, 417-423`).
- The QA stage of a returned result reads *Assessed* until step 2 starts, then *Returned to program* (`assessment/qa-status.ts:194-207`).
- The early step 2 → 3 move refuses unless the timeline's step 2 is in progress and the step-1 close reached every round-1 result (`ingestion/early-readiness.ts` `earlyTimeGate`; `STEP_NOT_PROGRAMS`, `LOAD_ROUND_ONE_OPEN`).

### In scope
- A step-1 readiness matrix per timeline (read).
- A move of chosen ready cells to step 2 (write), audited.
- The program-side gates opened by the move, and the QA stage of moved results.
- Widening the step 2 → 3 move to cells in step 2 by a move (chaining).
- `front-contract.md` for Yeck, with the irreversible-move warning.

### Out of scope
- The front (Yeck). Moving cells not ready. An automatic move. Undoing a move. Moving from step 1 straight to step 3. Any change in Reporting.

## 5. Stakeholders / Personas

| Role | What they need |
|---|---|
| QA Admin | See which groups are fully Assessed and send them to their programs without waiting for step 1's date |
| Assessors | Keep working on every result not moved, until step 1 closes |
| Program (SP) | Answer comments on moved results right away |
| Lead assessor | Work on chained groups once they move on to step 3 |
| Yeck (front) | A stable contract and the warning text |

## 6. Functional Requirements

### MAS-R-1: Step-1 readiness matrix

The system SHALL give the QA Admin, for one timeline, the step-1 candidates of each cell: how many are Assessed, not yet Assessed, Assessed but would not finish, and already moved to step 2, plus whether a move to step 2 is possible now and, if not, why.

#### Scenario: Knowledge products all Assessed
- GIVEN a timeline with step 1 in progress
- AND every Knowledge product candidate of SP02 and SP03 was given Finish by all its assessors
- AND SP03 Innovation development has one candidate with no Finish yet
- WHEN the admin asks for the step-1 matrix
- THEN the SP02 and SP03 Knowledge product cells are ready
- AND the SP03 Innovation development cell is not ready, with one not Assessed
- AND the answer says a move is possible
- AND IT MUST count a result worked on by one assessor as Assessed when that assessor gave Finish (two is never required)
- BUT it must NOT count an auto-validated or not-in-QA result as a candidate

#### Scenario: Shared assessment half done
- GIVEN a candidate two assessors wrote on, where only one gave Finish, or one changed it after their Finish
- THEN it is not Assessed and its cell is not ready

#### Scenario: Would not finish
- GIVEN an Assessed candidate with unreviewed fields and no live comment
- THEN its cell is not ready, and the count shows it as would not finish

#### Scenario: Not in step 1
- GIVEN a timeline whose step 1 is not in progress (upcoming, or already closed)
- WHEN the admin asks for the step-1 matrix
- THEN the matrix is returned and the answer says a move is not possible and why
- BUT it must NOT fail for a time reason

#### Scenario: Not an admin
- GIVEN any non-admin session
- THEN the answer is 403 and nothing is read

### MAS-R-2: Move chosen ready cells to step 2

The system SHALL let the QA Admin move a list of cells of one timeline to step 2: every candidate of those cells ends round 1 now, with the outcome, Reporting release, comment visibility and audit the step-1 close would give it, and is marked as moved to step 2.

#### Scenario: Move SP02 Knowledge products
- GIVEN the matrix of MAS-R-1
- WHEN the admin moves the SP02 Knowledge product cell
- THEN each of its candidates ends as *returned* (it has a live comment) or *quality assessed* (nothing to fix)
- AND their comments become visible to SP02
- AND Reporting is told, exactly as at the step-1 close
- AND the move is recorded with who, when, the cells and the counts
- BUT it must NOT end, release or change any result of a cell that was not chosen

#### Scenario: A cell stopped being ready (D3)
- GIVEN a cell was ready when the matrix was read
- AND an assessor then edited a result of it so it is no longer Assessed
- WHEN the admin moves that cell
- THEN the answer is 409 naming the cell, and nothing is written for any cell
- AND IT MUST re-check readiness under the lock right before writing

#### Scenario: Not ready, unknown or out of scope
- GIVEN a chosen cell that is not ready, has no candidate, or is outside the timeline's scope
- THEN the answer is 409 naming each such cell, and nothing is written

#### Scenario: Wrong moment
- GIVEN step 1 is not in progress, or the timeline has no programs step
- WHEN the admin moves cells
- THEN the answer is 409 and nothing is written

#### Scenario: Bad request
- GIVEN an empty list, more than 200 cells, a duplicated cell, a malformed program id or result type key, or no `Idempotency-Key`
- THEN the answer is 400 naming the field, and nothing is written

#### Scenario: Same key twice
- GIVEN a move was done with an `Idempotency-Key`
- WHEN the same request is sent again with the same key
- THEN the first answer is returned and nothing runs twice

#### Scenario: Two admins at once
- GIVEN two admins move overlapping cells at the same time
- THEN each result ends at most once, and the second move answers with what is left or refuses, never a double release

### MAS-R-3: Moved results are read-only for assessors (D2)

The system SHALL refuse every assessor and lead write on a result moved to step 2, as it does after the step-1 close, and SHALL keep every result not moved writable for its assessors until step 1 closes by date.

#### Scenario: Comment after the move
- GIVEN a result moved to step 2 while step 1 is still in progress
- WHEN its assessor (or an Admin acting as a reviewer) adds, withdraws or deletes a comment, validates a field or gives Finish
- THEN the write is refused. Comment, validation, delete and Finish refuse as after the close; the withdraw is refused even though after the close a round-1 withdraw stays allowed (design DD-9)

#### Scenario: Result not moved
- GIVEN a result of a cell not moved, step 1 still in progress
- WHEN its assessor comments, withdraws, validates or gives Finish
- THEN the write is accepted, exactly as today

### MAS-R-4: The program answers moved results now

The system SHALL let the program see and answer the comments of a result moved to step 2 from the moment of the move until step 2 closes by date, and SHALL let the assessor answer that program's clarification requests in the same window.

#### Scenario: SP02 answers early
- GIVEN SP02 Knowledge products were moved and step 2 opens in 5 days
- WHEN SP02 opens one of those results and accepts a comment
- THEN the comment is visible and the response is accepted

#### Scenario: Clarification
- GIVEN a clarification request from SP02, stored before LRM-R-5, on a moved result while step 2 is upcoming
- WHEN the assessor answers
- THEN the answer is accepted
- AND a NEW `request_clarification` from the program is refused, as LRM-R-5 (`changes/lead-review-mg-feedback`) already rules for every result

(Amended 2026-12-14 after merging staging: LRM-R-5 removed `request_clarification` from what a program may send. Stored requests still exist in TEST/PROD and must stay answerable. Decided by the coordination session on Santi's behalf.)

#### Scenario: Step 2 closed
- GIVEN step 2 has closed by date
- WHEN SP02 answers on a moved result
- THEN the response is refused, as for any result today
- AND the comments stay visible to SP02, as for any result after step 2 closes
- BUT it must NOT open step 2 early for any result not moved

#### Scenario: QA stage
- GIVEN a moved result that ended returned
- THEN every QA stage reader shows *Returned to program*, not *Assessed*, while step 2 is upcoming

### MAS-R-5: Results left in step 1 are untouched

The system SHALL leave every result of a cell not moved exactly as it would be without the move, and the step-1 close SHALL end them on its date as today.

#### Scenario: Close later
- GIVEN SP02 Knowledge products were moved, other cells were not
- WHEN step 1 closes by date
- THEN the close ends the remaining results as today
- AND it skips the moved ones, never ending or releasing them twice
- BUT their programs must NOT see their comments before step 2 starts by date

### MAS-R-6: Chain to step 3, one step at a time (D4)

The system SHALL let the existing early move to step 3 take a cell that is in step 2 because it was moved there, even while the timeline is still in step 1 by date, under that move's own readiness rule (every candidate resubmitted or carried).

#### Scenario: KPs chained
- GIVEN SP02 Knowledge products were moved to step 2, and SP02 resubmitted all of them
- AND the timeline is still in step 1 by date
- WHEN the admin moves that cell to step 3
- THEN the move is accepted and the Lead works on those results
- AND IT MUST judge "round 1 closed" and "in step 2" for the chosen cells only

#### Scenario: No jump
- GIVEN a cell still in step 1 (not moved to step 2)
- WHEN the admin asks to move it to step 3 while the timeline is in step 1
- THEN it is refused and nothing is written
- BUT it must NOT change the answer of the step 2 → 3 move for any timeline already in step 2 by date

### MAS-R-7: Moves are visible in the history

The system SHALL record each move to step 2 with who, when, the cells and the counts by outcome, readable by the admin, and SHALL tell it apart from loads and from moves to step 3.

### MAS-R-8: Nothing else changes

The system SHALL answer every existing route and apply every existing gate exactly as today when no result is moved to step 2.

#### Scenario: Regression
- GIVEN no move to step 2 in a timeline
- THEN the step-1 close, the SP view and response, the assessor gates, the QA stage and the step 2 → 3 move answer as today
- AND IT MUST be proven by the existing suites passing with no behaviour assertion edited

### MAS-R-9: Front contract

The system SHALL ship `front-contract.md` with both routes, their errors, the chained step 2 → 3 rule, and the warning to show before confirming a move: *"These N results close for the assessors and are sent to the program. This cannot be undone."*

## 7. Non-Functional Requirements

| ID | Attribute | Scenario | Measure |
|---|---|---|---|
| MAS-NFR-1 | Compatibility | Current front and timelines with no move → same answers | Existing step-close, SP, scope, role-step, qa-status and load suites green, no behaviour assertion edited |
| MAS-NFR-2 | Integrity | A result is ended by a move and by the close, or by two moves, at the same time | It ends once, one release row, one audit row |
| MAS-NFR-3 | Auditability | Anyone reads a moved result → knows it was moved early, by whom, when | Mark carries time and the move id; the move carries the user |
| MAS-NFR-4 | Performance | Matrix of a 500-result timeline | No Reporting read; answered within the step-1 close's own per-timeline read cost |

### Defect classes and their gates

| Defect class | Gate | Substitute / accepted risk |
|---|---|---|
| A result of an unchosen cell is ended or released | Service test with mixed cells: unchosen candidates stay pending, no release row | — |
| A cell moved with a result not Assessed (race with an assessor edit) | Unit-of-work test: edit between read and move → 409, nothing written | — |
| Double end / double release (move vs close, move vs move) | Store/unit-of-work tests with the end's conditional update; close test skipping moved | qatest walk |
| SP gate too wide (an unmoved result answerable early) | SP response / view tests with and without the mark, step 2 upcoming and closed | — |
| SP gate too narrow (one reader still says read only) | One test per SP reader (view, thread, respond, clarification, qa-status) on a marked result | qatest walk |
| Assessor writes after the move | Scope / withdraw tests on an ended moved result | — |
| Chained step 3 move too wide (jump from step 1) | early-readiness / unit-of-work tests: unmoved cell in step 1 → refused | — |
| Existing behaviour changes | Existing suites unedited + regression tests | — |
| Type error not caught by the runner | `pnpm build` in `server/` | — |
| Migration breaks the deploy | `schema.spec.ts` migration test, qatest pipeline | Journal number checked on `origin/staging` and `origin/dev` before merging |
| Reporting reacts differently to an early release | — | qatest walk with the Reporting test environment (accepted risk until then) |

## 8. Requirement ID Index

| ID | Title | Scenarios |
|---|---|---|
| MAS-R-1 | Step-1 readiness matrix | 5 |
| MAS-R-2 | Move chosen ready cells to step 2 | 7 |
| MAS-R-3 | Read-only for assessors after the move | 2 |
| MAS-R-4 | The program answers moved results now | 4 |
| MAS-R-5 | Results left in step 1 are untouched | 1 |
| MAS-R-6 | Chain to step 3, one step at a time | 2 |
| MAS-R-7 | Moves in the history | — |
| MAS-R-8 | Nothing else changes | 1 |
| MAS-R-9 | Front contract | — |
