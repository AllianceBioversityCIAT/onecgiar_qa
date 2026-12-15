# Move groups of results ahead to step 2 early — Tasks

| Field | Value |
|---|---|
| Spec | `docs/specs/changes/move-ahead-early-step-two` (requirements, design and tasks approved by Santi, 2026-12-14; design `JUDGMENT: APPROVED`, I-1 applied) |
| Branch | `feat/move-ahead-early-step-two` (worktree `D:\PRMS\onecgiar_qa-step-two`, from `origin/staging` `7632e68e`) |
| Budget | 10 tasks · ~6,000 LOC (≈1,500 production, ≈4,500 tests) · ~16 review rounds (design § 10) |
| Verification (server) | `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot`; routes also `pnpm test:e2e --reporter=dot` |
| Test-edit rule | Existing specs may change only schema-shape pins (INSERT/SELECT column lists, positional row stubs, migration counts, journal pins, column maps); never an existing behaviour assertion (MAS-R-8) |
| Shared boundary | `server/src/database/**` changes only in T-1 |
| Environment | `node` not on PATH: PowerShell prefix `$env:Path = "C:\Program Files\nodejs;" + $env:Path`. Baseline: 6 Windows-only unit failures (`ai-contract.spec.ts`, `no-qa-tokens.spec.ts`) |

## Dependency graph

```text
T-1 → T-2 → T-3 → T-4 → T-7 ─┐
T-1 → T-5 ───────────────────┤
T-1 → T-6 ───────────────────┼→ T-8 → T-9 → T-10 (qatest)
```

T-5 and T-6 both edit `assessment.service.ts`: serial (T-5 first).

## Requirement coverage (scenario and clause level)

| Requirement · scenario / clause | Task |
|---|---|
| MAS-R-1 · Knowledge products all Assessed (AND IT MUST one-assessor; BUT must NOT count auto-validated / not-in-QA) | T-3 |
| MAS-R-1 · Shared assessment half done (incl. changed after Finish, acting Admin, same-second tie) | T-3 |
| MAS-R-1 · Would not finish | T-3 |
| MAS-R-1 · Not in step 1 (BUT must NOT fail) | T-3 |
| MAS-R-1 · Not an admin | T-3 |
| MAS-R-2 · Move SP02 Knowledge products (BUT must NOT touch unchosen cells) | T-4 |
| MAS-R-2 · A cell stopped being ready (AND IT MUST re-check under lock) | T-4 |
| MAS-R-2 · Not ready, unknown or out of scope | T-4 |
| MAS-R-2 · Wrong moment | T-4 |
| MAS-R-2 · Bad request | T-4 |
| MAS-R-2 · Same key twice | T-4 |
| MAS-R-2 · Two admins at once | T-4 |
| MAS-R-3 · Comment after the move (incl. withdraw, acting Admin) | T-5 (withdraw), T-4 (writes refuse on ended) |
| MAS-R-3 · Result not moved | T-5 |
| MAS-R-4 · SP02 answers early | T-6 |
| MAS-R-4 · Clarification | T-6 |
| MAS-R-4 · Step 2 closed (AND comments stay visible; BUT must NOT open unmoved) | T-6 |
| MAS-R-4 · QA stage | T-6 |
| MAS-R-5 · Close later (AND skips moved; BUT programs must NOT see unmoved early) | T-4 (close skips), T-6 (unmoved not visible) |
| MAS-R-6 · KPs chained (AND IT MUST judge per chosen cell) | T-7 |
| MAS-R-6 · No jump (BUT must NOT change timelines already in step 2) | T-7 |
| MAS-R-7 · Moves in the history | T-4 |
| MAS-R-8 · Regression (AND IT MUST existing suites unedited) | T-2 (close), T-8 (all) |
| MAS-R-9 · Front contract | T-9 |
| MAS-NFR-1 | T-8 · MAS-NFR-2 | T-4 · MAS-NFR-3 | T-1, T-4, T-6 · MAS-NFR-4 | T-3 |

---

## T-1: Add the migration and schema

- **Status:** [x]
- **Size:** S · **Depends on:** none
- **Requirements:** MAS-NFR-3; prerequisite of MAS-R-2, R-4, R-6, R-7
- **Design refs:** § 5, P-15
- **Scope:** `server/drizzle/0025_move_ahead_early_step_two.sql (renumbered from 0024 on 2026-12-14)` + `meta/` snapshot + journal + `rollback/0025_*.down.sql`; new `schema/step-two-moves.ts`; `schema/timeline-results.ts` (`movedToStepTwoAt` datetime NULL, `stepTwoMoveId` int NULL FK); `schema/index.ts`. Backend route: nestjs-data (migration).
- **Tests:** `schema.spec.ts`: new table columns and FKs; both new columns nullable, no default; SQL reads the generated file; rollback drops the FK, the columns, then the table.
- **Verification:** server command; `grep -c 0025 server/drizzle/meta/_journal.json` = 1; journal tag before it is `0023_move_ahead_early` on staging.
- **Falsifier:** declare `moved_to_step_two_at NOT NULL DEFAULT now` → the nullable/no-default test reading the SQL file goes red.
- **Red run:** predicted — greenfield artifact (observed in T-1)
- **Disqualifier:** a test that reads only the Drizzle object, never the SQL file.
- **Consumers:** none (new table and columns)
- **Review:** checklist — additive migration (override b: stored field)
- **Done when:** migration, rollback, journal, schema and tests in; server command green.
- **Skills:** nestjs-data

## T-2: Extract the close's per-membership end (no behaviour change)

- **Status:** [x]
- **Size:** S · **Depends on:** T-1
- **Requirements:** MAS-R-8 (close part); prerequisite of MAS-R-2
- **Design refs:** § 7.2, DD-2, DD-7, P-6..P-8, P-21
- **Scope:** `server/src/assessment/step-close.service.ts`: export a function that, given the locked assessment and its validations, live comment keys and assessed keys, computes the outcome and for `returned`/`quality_assessed` runs `keepUnreviewedKeys` + `applyEndCore` with the system actor. Locks, re-checks, `markUnfinished`, the latest-version `assessedKeys` fallback and the `AssessmentFinishedError → skipped` catch stay in the close. Backend route: nestjs-data.
- **Tests:** unit tests of the extracted function (returned / quality assessed / not finished → no end, system actor → `close_*` audit, `ended_by_system`). Existing step-close specs unedited.
- **Verification:** server command; `git diff -- 'server/src/assessment/step-close*.spec.ts'` shows additions only.
- **Falsifier:** call `applyEndCore` with a user actor inside the function → the `close_*` audit assertion goes red.
- **Red run:** predicted — greenfield artifact (observed in T-2)
- **Disqualifier:** an existing step-close assertion edited to pass.
- **Consumers:** `server/src/assessment/step-close.service.spec.ts`, `step-close*.spec.ts`, `server/test/*step-close*.e2e-spec.ts` (grep in task)
- **Review:** full — refactor of the live close path (override a)
- **Done when:** the close behaves identically (its suites unedited and green); the function is exported and tested.
- **Skills:** nestjs-expert, nestjs-data, nestjs-testing

## T-3: Step-1 readiness matrix

- **Status:** [x]
- **Size:** M · **Depends on:** T-2
- **Requirements:** MAS-R-1 (all five scenarios), MAS-NFR-4
- **Design refs:** § 6.1, § 7.1, DD-3, P-3, P-4, P-5, P-7, P-20
- **Scope:** new pure `assessment/step-two-readiness.ts` (candidates, Assessed incl. acting Admin and strict `>` tie, would not finish via the shared outcome, moved, time gate reasons); `step-two-move.store.ts` candidate read scoped by timeline with reviewers; `step-two-move.service.ts` `readiness()`; controller `GET timelines/:id/step-two-moves/readiness` (`ADMIN_ACCESS`); response model. Backend route: nestjs-feature, nestjs-data.
- **Tests:** pure spec (one assessor signed → Assessed; two writers one signed → not; changed after Finish → not; same-second change → Assessed; acting Admin row unsigned → not; never opened → not; would not finish; auto-validated/not-in-QA excluded; moved counted); service spec for each reason with the matrix still returned; e2e non-admin 403 over the real guard.
- **Verification:** server command + e2e.
- **Falsifier:** drop the `last_change_at` comparison → the "changed after Finish" fixture reads Assessed, red. Second: count only one reviewer row → the "two writers, one signed" fixture reads Assessed, red.
- **Red run:** predicted — greenfield artifact (observed in T-3)
- **Disqualifier:** fixtures where every candidate is signed by one assessor only (both mutations read the same); a guard mocked out in the 403 test.
- **Consumers:** none (new route and module)
- **Review:** full — the rule deciding what may move
- **Done when:** all five MAS-R-1 scenarios pass; server command and e2e green.
- **Skills:** nestjs-expert, nestjs-feature, nestjs-data, nestjs-testing, api-design-principles

## T-4: Move chosen ready cells to step 2

- **Status:** [x]
- **Size:** L · **Depends on:** T-3
- **Requirements:** MAS-R-2 (all seven scenarios), MAS-R-3 (writes refuse on the ended result), MAS-R-5 (close skips moved), MAS-R-7, MAS-NFR-2, MAS-NFR-3
- **Design refs:** § 6.2, § 6.3, § 7.2, DD-1, DD-2, DD-4, DD-7, DD-8, P-8, P-9, P-10, P-16, P-21
- **Scope:** DTO (`earlyCells`, shape only); errors `EARLY_STEP_NOT_ASSESSORS`, `EARLY_NO_PROGRAMS_STEP` in `common/error-codes.ts` + typed errors; unit of work (timeline FOR UPDATE, re-judge gate, candidates by id, lock assessments/memberships, re-check readiness → `EARLY_CELLS_NOT_READY` rollback, shared end per candidate, stamp, `step_two_moves` row); `releases.dispatch()` after commit; routes `POST timelines/:id/step-two-moves` (`@Idempotent({ required: true })`) and `GET timelines/:id/step-two-moves`. Backend route: nestjs-data, nestjs-feature.
- **Tests:** service/unit of work: mixed cells (only chosen end; unchosen stay pending with no release row); outcome per candidate (returned / quality assessed), `close_*` audit with system actor, comments visible, stamp and move id, counts; edit between read and move → 409 and nothing written for any cell; not ready / no candidate / out of scope → 409 with `cells`; wrong moment / no programs step → 409; second move on the same cell → 409, no second release; the close after a move skips moved (no double end/release); assessor comment/validate/Finish on a moved result refused. DTO 400s. e2e: 403 non-admin, same key twice → same answer, history lists the move with who/when/cells/counts.
- **Verification:** server command + e2e.
- **Falsifier:** drop the readiness re-check under the lock → the "edit between read and move" test moves the cell, red. Second: drop the cell filter on candidates → an unchosen result ends, red.
- **Red run:** predicted — greenfield artifact (observed in T-4)
- **Disqualifier:** 409 tests that assert the code but never that no end, release, stamp or move row was written; a "same key" test that sends a different body.
- **Consumers:** `server/src/common/http-exception.filter.spec.ts` (`cells` forwarding unchanged), step-close specs (skip moved)
- **Review:** full — irreversible write, locks, Reporting release (override f)
- **Done when:** every MAS-R-2 scenario passes with "nothing written" asserted on refusals; server command and e2e green.
- **Skills:** nestjs-expert, nestjs-data, nestjs-feature, nestjs-testing, error-handling-patterns, tdd

## T-5: Refuse the round-1 withdraw on moved results

- **Status:** [x]
- **Size:** S · **Depends on:** T-1
- **Requirements:** MAS-R-3 (withdraw part, both scenarios)
- **Design refs:** § 7.4, DD-9, P-14
- **Scope:** `assessment.store.ts` (`MembershipRecord.movedToStepTwo`); `assessment.service.ts` `withdrawAt`: under its lock, refuse a round-1 withdraw on a stamped membership with the existing step-closed error, for assessors and for an Admin acting as a role. Unstamped: unchanged (OQ-8). Backend route: nestjs-expert.
- **Tests:** stamped + step 1 in progress → assessor withdraw refused, comment still open; acting Admin refused; unstamped ended membership → withdraw allowed as today; unstamped pending → allowed. The stamp reaches `withdrawAt` through a stored row, not a hand-built fact.
- **Verification:** server command.
- **Falsifier:** key the refusal on "assessment ended" instead of the stamp → the unstamped-ended (OQ-8) test goes red.
- **Red run:** predicted — greenfield artifact (observed in T-5)
- **Disqualifier:** a test that builds the membership with `movedToStepTwo: true` by hand and never reads it from a stored row.
- **Consumers:** existing withdraw specs in `server/src/assessment/` (grep `withdraw` in task)
- **Review:** full — reviewer write gate (override f)
- **Done when:** both MAS-R-3 scenarios pass for the withdraw; OQ-8 unchanged; server command green.
- **Skills:** nestjs-expert, nestjs-testing

## T-6: Open the program side on moved results

- **Status:** [x]
- **Size:** L · **Depends on:** T-5
- **Requirements:** MAS-R-4 (all four scenarios), MAS-R-5 (BUT unmoved not visible early), MAS-NFR-3 (`movedToStepTwo` in details)
- **Design refs:** § 6.4, § 7.3, DD-5, P-11, P-12, P-13, P-22
- **Scope:** first step: re-run both P-11 greps and reconcile with the § 7.3 table (settles P-11). `role-steps.ts` `programsVisibleFor`, `programsAnswerableFor`; every § 7.3 reader in `sp-response.service.ts`, `sp-view.service.ts` (+ per-row SQL in `sp-view.store.ts`), `scope.ts:353`, `worklist.service.ts`/`worklist.store.ts`, `qa-status.ts` (per-row `programsStepStarted`), `assessment.service.ts` detail; `movedToStepTwo: { at, moveId }` only when stamped. Backend route: nestjs-expert.
- **Tests:** one row per § 7.3 reader on a stamped membership (step 2 upcoming → visible and answerable; step 2 closed → answerable refused, visible kept) and on an unstamped one (today's answer); SP respond accepted and clarification answer accepted while step 2 upcoming; QA stage *Returned to program*; detail key present only when stamped.
- **Verification:** server command + e2e.
- **Falsifier:** let `programsAnswerableFor` accept `closed` → the "step 2 closed" respond test goes red. Second: use the answerable predicate for visibility → comments vanish after step 2 closes on an unstamped result, red.
- **Red run:** predicted — greenfield artifact (observed in T-6)
- **Disqualifier:** a reader covered only through a hand-built fact; a reader in the § 7.3 table with no test row.
- **Consumers:** `server/src/assessment/sp-view/*.spec.ts`, `qa-status.spec.ts`, `worklist*.spec.ts`, `scope*.spec.ts`, `role-steps.spec.ts`, `server/test/*sp*.e2e-spec.ts`, client `client/src/app/pages/workspace/review/**` and the Reporting SP embed (new key only when stamped)
- **Review:** full — every program-side gate (override b)
- **Done when:** every § 7.3 reader has its two test rows; MAS-R-4 scenarios pass; existing suites unedited; server command and e2e green.
- **Skills:** nestjs-expert, nestjs-testing

## T-7: Chain to step 3 in the by-move window

- **Status:** [x]
- **Size:** M · **Depends on:** T-4
- **Requirements:** MAS-R-6 (both scenarios)
- **Design refs:** § 7.5, DD-6, P-17, P-23
- **Scope:** `ingestion/early-readiness.ts`, `loads.service.ts`, `loads.unit-of-work.ts`, `loads.store.ts`: "in step 2 by move" (every under-assessment round-1 membership of the cell stamped, at least one); the by-move window (step 1 in progress, or step 2 upcoming) only; per-cell open round-1 count; readiness `inStepTwo` only when true. Every state outside the window answers as today. Backend route: nestjs-expert.
- **Tests:** chained cell in step 1 → start accepted to the Lead step; unmoved cell in step 1 → `EARLY_STEP_NOT_PROGRAMS`; cell mixing moved and close-ended results in the gap → refused; moved cell with step 3 in force → refused; timeline in step 2 by date → exactly today's answers; readiness GET in and out of the window.
- **Verification:** server command + e2e.
- **Falsifier:** drop the window bound → the "step 3 in force + moved cell" test starts a load, red. Second: drop the "every membership stamped" clause → the mixed-cell test is accepted, red.
- **Red run:** predicted — greenfield artifact (observed in T-7)
- **Disqualifier:** no test with step 3 in force; a fixture with no close-ended results in the cell.
- **Consumers:** `server/src/ingestion/early-readiness*.spec.ts`, `loads.service.early-*.spec.ts`, `loads.unit-of-work.spec.ts`, `server/test/ingestion-early-*.e2e-spec.ts`, client `client/src/app/core/api/loads.models.ts` (`inStepTwo`)
- **Review:** full — widens an existing gate (override b)
- **Done when:** both MAS-R-6 scenarios and the window tests pass; existing step-3 suites unedited; server command and e2e green.
- **Skills:** nestjs-expert, nestjs-testing

## T-8: Prove nothing else changed

- **Status:** [x]
- **Size:** S · **Depends on:** T-6, T-7
- **Requirements:** MAS-R-8, MAS-NFR-1
- **Design refs:** § 2, DD-5, DD-8
- **Scope:** regression tests only: a table of every § 7.3 predicate with the stamp absent equal to the pre-change rule (from `7632e68e`), every SP/QA-stage response key set unchanged without the stamp; step-3 readiness/start unchanged for timelines with no moved cell. Full suites.
- **Tests:** table-driven predicates regression; exact key sets.
- **Verification:** server command + e2e; `git diff 7632e68e -- 'server/**/*spec.ts'` shows only additions and schema-shape pins.
- **Falsifier:** default the stamp to true → the regression table goes red; always emit `movedToStepTwo: null` → the exact key set test goes red.
- **Red run:** predicted — greenfield artifact (observed in T-8)
- **Disqualifier:** expected values computed from the current functions (tautological); `toMatchObject` on shapes.
- **Consumers:** none (tests only)
- **Review:** checklist — tests only
- **Done when:** both falsifiers red; full suites green; spec diff clean.
- **Skills:** nestjs-expert, nestjs-testing

## T-9: Write the front contract for Yeck

- **Status:** [x]
- **Size:** S · **Depends on:** T-8
- **Requirements:** MAS-R-9
- **Design refs:** § 6, § 8, § 9
- **Scope:** `docs/specs/changes/move-ahead-early-step-two/front-contract.md`: the three routes with examples copied from passing tests; errors and what to show (incl. 5xx and replay rules as in MAE's contract); the group rule; the irreversible warning text; `movedToStepTwo`; `inStepTwo` and the by-move window for the step-3 drawer; the SP step strip note.
- **Tests:** none.
- **Verification:** every backticked name found in `server/src` (`git grep -F`); JSON examples parse.
- **Falsifier:** a field name with no hit in `server/src` → the check fails.
- **Red run:** n/a (no test gate)
- **Disqualifier:** examples written by hand instead of copied from tests.
- **Consumers:** none (document)
- **Review:** checklist — document (override c: Yeck builds from it)
- **Done when:** contract exists, names found, examples parse.
- **Skills:** api-design-principles, cognitive-doc-design

## T-10: Walk it on qatest

- **Status:** [x]
- **Size:** S · **Depends on:** T-9 (branch on `dev`, pipeline ran 0025)
- **Requirements:** end-to-end MAS-R-1..R-6 on real data; settles P-24
- **Design refs:** § 7, P-24
- **Scope:** before merging to `dev`/`staging`: read F-060's reopen on `origin/feat/reopen-step-one` and settle P-24 (a stamped membership must not be reopenable, or the stamp is cleared there). Walk on a qatest timeline in step 1: matrix; move one fully Assessed cell; its program answers early; an assessor still writes on an unmoved result of the same timeline; the moved result refuses the assessor's withdraw; the chained step-3 move once the program resubmits.
- **Tests:** none (walk).
- **Verification:** each step observed and recorded in `execution.md` with codes; gaps recorded explicitly.
- **Falsifier:** an assessor cannot write on an unmoved result after the move → MAS-R-5 regressed; stop.
- **Red run:** n/a
- **Disqualifier:** a walk on a timeline where every cell was moved (cannot show MAS-R-5).
- **Consumers:** none
- **Review:** checklist — manual walk
- **Done when:** every step observed or recorded as a gap; P-24 settled.
- **Skills:** none
