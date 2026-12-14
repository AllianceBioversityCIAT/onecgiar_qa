# Move groups of results ahead to step 3 early — Requirements

## 1. Document Control

| Spec path | Status | Ticket | Depth | Last updated |
|---|---|---|---|---|
| `docs/specs/changes/move-ahead-early` | Approved (Santi, 2026-12-14) | none yet | Standard (one migration, two route changes, one role-gate change) | 2026-12-14 |

| Field | Value |
|---|---|
| Type / Deliverable | Change / software |
| AI Agent | no |
| Approval Mode | gated |
| Source | `proposal.md` (this folder), approved by Santi 2026-12-14 |
| Verified at | `origin/staging` `a5045fd2` |
| Requirement IDs | `MAE-R-<n>`, `MAE-NFR-<n>` |
| Extends | archived `ingestion--timeline-sync` (load preview and start, FR-4, FR-9, FR-10) · `escalation/round-2` (Lead gating) · `escalation/round-2-tpb` (TPB gating, only if Q3 = yes) |
| Hard constraint | Santi, 2026-12-14: what works today keeps working unchanged. Without the new filter and without the new mark, every route and every role gate answers exactly as today (MAE-R-8) |
| Front | Yeck, from the mockup `https://claude.ai/artifact/Bi67HUGzek6pWvjhXot3cr`; this spec delivers `front-contract.md` |

## 2. Executive Summary

Today a timeline moves from step to step only by its dates, and all its results move together. This change lets the **QA Admin** move the results of chosen groups (science program × result type) from step 2 into step 3, QA round 2, **before step 3's date**, once every result of the group is back from its program. The **Lead assessor** works on them right away. The other results keep their dates and their program can still respond. Nothing changes for results that are not moved.

## 3. Glossary

| Term | Meaning |
|---|---|
| Membership | One result in one timeline for one round (`timeline_results` row) |
| Cell | One science program × one result type of a timeline. A result belongs to the cell of its **round-1** membership (lead program and result type at round 1) |
| Group | A set of cells: a whole program (its cells), a whole result type (its cells), or single cells |
| Candidate | A round-1 membership of the timeline that a round-2 load could take: ended `returned` with no round-2 membership, or still open and marked not finished by the step-1 close |
| Back | A candidate that is ready for round 2: returned **and submitted again in Reporting after the return**, or marked not finished (carried to the Lead) |
| Waiting | A candidate the load would not take now: returned and not shown submitted again in Reporting yet, or skipped for any other load reason (e.g. active in another timeline) |
| Ready cell | A cell with at least one candidate and every candidate **back** (none waiting) |
| Early move | A round-2 load limited to chosen ready cells, started while step 2 is in progress |
| Moved early | A round-2 membership created by an early move |

## 4. System Context & Scope

Today (cited at `a5045fd2`):

- The round and step a load enters come from the step in force by the timeline's dates (`server/src/ingestion/loads.service.ts:325-331`). A round-2 load can only start once step 3 is in force.
- A load takes the timeline's whole scope, and the start route reads no body (`server/src/ingestion/loads.controller.ts:182-188`, `_body`). Load preview and start need `ADMIN_ACCESS` (`loads.controller.ts:113-114`).
- A round-2 load takes a returned result only when Reporting shows it submitted after the return, and carries a not-finished one to the Lead (`server/src/ingestion/load-rules.ts:180-210`). It refuses to start while the step-1 close has not reached every round-1 result (`LOAD_ROUND_ONE_OPEN`, `loads.controller.ts` start description).
- Once a result has a round-2 membership, its program can no longer respond on it, whatever the step dates (`server/src/assessment/sp-view/sp-response.service.ts:173-176`).
- A reviewer writes only while the step of their role is `in_progress` by date, except an admin acting as reviewer and the PPU (`dateBound: false`) (`server/src/assessment/scope.ts:396-430`; `server/src/assessment/role-steps.ts:35-66`). The Lead's step is `lead_assessors` (step 3), the TPB's is `tpb` (step 4).
- A round-2 load on the step-3 date skips a result already taken in round 2 in the same timeline (`load-rules.ts:194-197`, `ALREADY_IN_THIS_TIMELINE`).

### In scope
- A readiness matrix per timeline (read).
- An early move of chosen ready cells (write), recorded in the load history.
- A mark on each membership moved early, and the Lead (and the TPB, Q3 decided yes) write window it opens.
- `front-contract.md` for Yeck.

### Out of scope
- The front end (Yeck).
- Moving from step 1 to step 2 early (round 1, Knowledge Products).
- Moving cells that still have waiting results (Q1), and an automatic move (Q2).
- Undoing a move.
- Any change in Reporting (PRMS).

## 5. Stakeholders / Personas

| Role | Scope | What they need from this spec |
|---|---|---|
| QA Admin (MG, Santi) | Every timeline | See which groups are back and move them to step 3 without closing step 2 for the others |
| Lead assessor | Round-2 results of their programs | Review moved results before step 3's date |
| TPB | Escalated round-2 results | Decide moved results before step 4's date (Q3 decided yes) |
| Program (SP view) | Its own round-1 results | Keep responding on results not moved, until step 2's date |
| Yeck (front) | — | A stable contract for the matrix, the move and the errors |

## 6. Functional Requirements

### MAE-R-1: Readiness matrix

The system SHALL give the QA Admin, for one timeline, the candidates of each cell: how many are back (resubmitted, carried), how many are waiting, and how many were already moved early, plus whether an early move is possible now and, if not, why.

#### Scenario: December testing batch in step 2
- GIVEN timeline "December testing batch" with step 2 in progress and the step-1 close done for every round-1 result
- AND SP03 has 9 returned results, all submitted again in Reporting
- AND SP01 has 14 candidates, 7 submitted again and 7 not yet
- WHEN the admin asks for the readiness matrix
- THEN each SP03 cell reports every candidate back and the cell ready
- AND each SP01 cell with a waiting result reports it not ready, with its waiting count
- AND the answer says an early move is possible
- AND IT MUST group each result by its round-1 lead program and result type, even if the program changed them when resubmitting

#### Scenario: Not in step 2
- GIVEN a timeline whose step 3 is already in force, or whose step 2 has not started
- WHEN the admin asks for the readiness matrix
- THEN the answer says an early move is not possible and why (`STEP_NOT_PROGRAMS`)
- BUT it must NOT fail: the matrix is still returned for reading

#### Scenario: Step-1 close not done
- GIVEN step 2 is in progress but some round-1 results have not been reached by the step-1 close
- THEN the answer says an early move is not possible (`ROUND_ONE_OPEN`, with the count)

#### Scenario: Not an admin
- GIVEN a Lead, TPB, PPU, assessor or program session
- WHEN it asks for the readiness matrix
- THEN the answer is 403 and nothing is read from Reporting

### MAE-R-2: Move chosen ready cells early

The system SHALL let the QA Admin start an early move for a list of cells of one timeline. It runs as a round-2 load limited to those cells, with the same eligibility rules as any round-2 load.

#### Scenario: Move SAAF and S4I
- GIVEN the matrix of MAE-R-1 with every SP03 and SP09 cell ready
- WHEN the admin starts an early move for all SP03 and SP09 cells
- THEN a load starts and is accepted (202), recorded as an early move with its cells
- AND when it finishes, every back candidate of those cells has a round-2 membership in the timeline
- AND the results of every other cell stay in round 1, step 2
- BUT it must NOT take a result of a cell that was not chosen
- AND IT MUST use the same eligibility rules as a round-2 load (resubmitted after the return, or carried)

#### Scenario: A chosen cell is not ready
- GIVEN the admin sends a cell that has a waiting result, or no candidate
- WHEN the early move is started
- THEN the answer is 409 `EARLY_CELLS_NOT_READY`, naming each such cell
- AND nothing is written and no load starts

#### Scenario: Wrong moment
- GIVEN step 2 is not in progress, or the step-1 close has not reached every round-1 result
- WHEN the early move is started
- THEN the answer is 409 (`EARLY_STEP_NOT_PROGRAMS` or the existing `LOAD_ROUND_ONE_OPEN`) and nothing is written

#### Scenario: Bad request
- GIVEN an empty list of cells, more than 200 cells, a duplicated cell, a malformed program id or result type key, or no `Idempotency-Key`
- WHEN the early move is started
- THEN the answer is 400 `VALIDATION_FAILED` naming the field, and nothing is written
- AND IT MUST answer a well-formed cell outside the timeline's scope with 409 `EARLY_CELLS_NOT_READY` (data, not shape)

#### Scenario: No Lead step
- GIVEN a timeline that has no Lead assessors step
- WHEN the early move is started
- THEN the answer is 409 `EARLY_NO_LEAD_STEP` and nothing is written

#### Scenario: Another load is running
- GIVEN a load is already running in the cycle
- WHEN the early move is started
- THEN the answer is the existing "one load at a time" refusal, unchanged

#### Scenario: Same key twice
- GIVEN an early move was started with an `Idempotency-Key`
- WHEN the same request is sent again with the same key
- THEN the same load id is returned and no second load starts

#### Scenario: A result leaves Reporting's submitted state meanwhile
- GIVEN a back result is unsubmitted in Reporting after the matrix was read
- WHEN the early move runs
- THEN that result is skipped with the existing skip reason and stays in round 1
- AND the rest of its cell still moves

### MAE-R-3: The Lead works on moved results now

The system SHALL let a Lead assessor write on a membership moved early from the moment it is created until step 3 closes, even while step 3 is still upcoming by date.

#### Scenario: Same day
- GIVEN SP03 result 10179 was moved early today and step 3 opens in 7 days
- WHEN its Lead saves a validation or a decision
- THEN the write is accepted

#### Scenario: A result not moved
- GIVEN an SP01 result that was not moved
- THEN no Lead sees it in their list or can write on it, exactly as today

#### Scenario: Step 3 closed
- GIVEN step 3 has closed by date
- WHEN a Lead writes on a result moved early
- THEN the write is refused as `step_closed`, exactly as for any round-2 result today
- BUT it must NOT stay writable after step 3 closes

#### Scenario: Withdraw before step 3 opens
- GIVEN step 2 has closed, step 3 opens tomorrow, and a Lead commented today on a result moved early
- WHEN the Lead withdraws that comment
- THEN the withdrawal is accepted, as it would be while step 3 is in progress

### MAE-R-4: TPB window on moved results (Q3 = yes, decided)

The system SHALL let the TPB write on an escalated membership moved early from the moment it reaches the TPB until step 4 closes, even while step 4 is still upcoming by date.

#### Scenario: Escalated before Christmas
- GIVEN the Lead escalated a core comment of an SP09 result moved early, and step 4 opens in January
- WHEN the TPB saves a decision on it
- THEN the write is accepted
- BUT it must NOT open step 4 for any result that was not moved early

### MAE-R-5: The program side

The system SHALL stop the program from responding on a moved result, and SHALL keep the other results of the program open in step 2 until step 2's date.

#### Scenario: Same program, partly moved
- GIVEN SP01's Innovation development cell was moved early and its Policy change cell was not
- WHEN SP01 responds to a comment on a Policy change result
- THEN the response is accepted
- WHEN SP01 responds to a comment on a moved Innovation development result
- THEN the response is refused as `SP_STEP_CLOSED`, as for any round-2 result today

#### Scenario: Waiting results of other cells stay untouched
- GIVEN SP03 and SP09 moved early while SP01 still has returned results it has not resubmitted
- WHEN the early move ends, and later while step 2 is still in progress
- THEN SP01's returned results keep their status and SP01 can still respond on them
- BUT it must NOT ask Reporting about them nor mark them removed or not submitted before the first normal round-2 load (today's timing)

### MAE-R-6: The step-3 load still works

The system SHALL let the normal round-2 load run on step 3's date and take every remaining eligible result, skipping the ones moved early.

#### Scenario
- GIVEN SP03 and SP09 moved early
- WHEN the admin runs "Load results into QA" once step 3 is in force
- THEN the preview and the load count only the results not moved yet
- AND the moved ones are skipped as already in this timeline in this round

### MAE-R-7: Early moves are visible in the load history

The system SHALL record each early move in the timeline's load history with who started it, when, its cells, and its result counts, and SHALL tell it apart from a normal load.

#### Scenario
- GIVEN the early move of MAE-R-2
- WHEN the admin reads the timeline's loads
- THEN the move is listed as an early move with its cells, round 2, step 3, the admin's name and the count

### MAE-R-8: Nothing else changes

The system SHALL answer every existing route and apply every existing role gate exactly as today when no cells are sent and no membership is moved early.

#### Scenario: Load without cells
- GIVEN any timeline
- WHEN the admin previews or starts a load with no cells (as the current front does)
- THEN the answer, the round and step chosen, the counts and the skips are identical to today's
- AND IT MUST be proven by the existing load test suites passing with no behaviour assertion edited (only edits forced by the schema shape: INSERT column lists, positional row stubs, migration counts, last-journal-entry pins, column maps; and a pinned SQL predicate the design changes on purpose, DD-9 — amended Santi, 2026-12-14), plus a regression test on the response shape

#### Scenario: Round-2 membership not moved early
- GIVEN a round-2 membership taken by a normal load
- THEN every role decides on it by the step dates exactly as today
- AND IT MUST be proven by the existing scope and role-step test suites passing with no behaviour assertion edited

### MAE-R-9: Front contract

The system SHALL ship `front-contract.md` describing the matrix read, the early move, their errors and the load history fields, with the wording change of the proposal (§ 7): a group is ready when its results are **resubmitted**, not "answered".

## 7. Non-Functional Requirements

| ID | Attribute | Scenario (source → stimulus → response) | Measure | TRD ref |
|---|---|---|---|---|
| MAE-NFR-1 | Compatibility | Current front → load preview/start without cells → same answer | Existing load, scope and role-step suites green with no behaviour assertion edited; only schema-shape pins may change (column lists, positional stubs, migration counts, journal pins, column maps, and a pinned SQL predicate the design changes on purpose (DD-9) — amended Santi, 2026-12-14) | — |
| MAE-NFR-2 | Performance | Admin → reads the matrix of a 500-result timeline → answered | No slower than today's load preview (one Reporting feed read) | ingestion `QAS` of the load preview |
| MAE-NFR-3 | Integrity | Two admins → start an early move at once → one load | The existing "one load per cycle" lock holds | — |
| MAE-NFR-4 | Auditability | Anyone → reads a moved membership → knows it was moved early, by whom, when | Mark carries user, time and load id | — |

### Defect classes and their gates

| Defect class this spec can produce | Gate (command or check) | Substitute / accepted risk |
|---|---|---|
| Today's load behavior changes (no cells sent) | `npm test` in `server/` over the load suites, unchanged, plus a new regression test on the no-cells path | — |
| A non-moved result becomes writable early (gate too wide) | Unit tests of the write decision with and without the mark, every role | — |
| A moved result stays read-only for the Lead (gate too narrow) | Unit test of the write decision on a marked membership, step 3 upcoming | qatest walk by Santi |
| A result of an unchosen cell enters round 2 | Load test with mixed cells: unchosen candidates stay in round 1 | — |
| Cell assignment wrong when the program changed the lead or type on resubmit | Load test with a resubmitted result whose program changed | — |
| Type error not caught by the test runner | `npm run build` in `server/` | — |
| The Reporting check runs during step 2 and blocks unchosen programs (judgment J-1) | Runner test: early load does not call the check; store test: the sweep ignores a timeline with only early loads | qatest walk: SP01 still responds after SP03/SP09 move |
| `error.cells` dropped by the exception filter | Filter spec with an `EARLY_CELLS_NOT_READY` body | — |
| Migration breaks the deploy | Migration test (`schema.spec.ts` pattern) and the qatest pipeline | Journal number checked on `origin/staging` before `dev` |
| Real Reporting data differs from fixtures | — | qatest walk on the December testing batch (Santi), accepted risk until then |

## 8. Requirement ID Index

| ID | Title | Scenarios | Owning task(s) |
|---|---|---|---|
| MAE-R-1 | Readiness matrix | 4 | Phase 3 |
| MAE-R-2 | Move chosen ready cells early | 8 | Phase 3 |
| MAE-R-3 | The Lead works on moved results now | 4 | Phase 3 |
| MAE-R-4 | TPB window on moved results (Q3) | 1 | Phase 3 |
| MAE-R-5 | The program side | 2 | Phase 3 |
| MAE-R-6 | The step-3 load still works | 1 | Phase 3 |
| MAE-R-7 | Early moves in the load history | 1 | Phase 3 |
| MAE-R-8 | Nothing else changes | 2 | Phase 3 |
| MAE-R-9 | Front contract | — | Phase 3 |

## 9. Open questions

| # | Question | Default in this spec | Owner |
|---|---|---|---|
| Q1 | Move a cell that still has waiting results? | **Decided: no.** Only a group whose results are all complete moves (MAE-R-2) — Santi, 2026-12-14 | — |
| Q2 | Manual or automatic? | **Decided: manual.** A QA Admin action, never automatic — Santi, 2026-12-14 | — |
| Q3 | Does the early mark also open the TPB's window? | **Decided: yes.** The TPB may write on results moved early before step 4 opens (MAE-R-4) — Santi, 2026-12-14 | — |
| Q4 | Overview and progress counters: do moved results count under step 3? | Out of this back-end spec; the front decides with the contract | Yeck |
