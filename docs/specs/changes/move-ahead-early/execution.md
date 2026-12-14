# Move groups of results ahead to step 3 early — Execution Log

## Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/move-ahead-early` |
| Branch | `feat/move-ahead-early` (from `origin/staging` `a5045fd2`) |
| Approval Mode | gated |
| Leader | Claude Code session model (T1) |
| Implementer / Reviewer | `akili-implementer` / `akili-reviewer` wrappers (Step 8E) |
| Persona drift check | Not run: `akili doctor --agents` fails because `node` is not on the shell PATH (2026-12-14) |
| Started | 2026-12-14 |

## Task Execution History

### T-1: Add the migration and schema columns — PASS

- **Date:** 2026-12-14
- **Attempts:** 1
- **Skills:** nestjs-expert (task) + nestjs-data (Leader-added: design.md § 1 names it the migration/store skill). Effort: medium.
- **Attempt 1**
  - Files changed: `server/drizzle/0022_move_ahead_early.sql`, `server/drizzle/meta/0022_snapshot.json`, `server/drizzle/meta/_journal.json`, `server/drizzle/rollback/0022_move_ahead_early.down.sql`, `server/src/database/drizzle/schema/timeline-loads.ts`, `server/src/database/drizzle/schema/timeline-results.ts`, `server/src/database/drizzle/schema/schema.spec.ts`, `server/src/ingestion/loads.unit-of-work.spec.ts` (outside the stated scope, see Decisions).
  - Implementer verification: lint clean; build failed on `TS2307 Cannot find module 'exceljs'`; tests 6 failed in 5 files (`exceljs` ×3, `ai-contract.spec`, `no-qa-tokens.spec`). The same failures appeared with the T-1 changes stashed.
  - Falsifier (executed, red observed): schema mutation `movedEarlyAt: datetime('moved_early_at').notNull().default(new Date(0))` → `FAIL … declares early_cells and moved_early_at nullable with no default on the schema — AssertionError: expected true to be false`; SQL mutation `moved_early_at datetime NOT NULL DEFAULT now();` → `FAIL … 0022 adds early_cells and moved_early_at as nullable columns … — expected [ …(2) ] to deeply equal [ …(2) ]`. Both reverted; `schema.spec.ts` 259/259.
  - Evidence re-run (Leader, inline): **VERIFIED.** Local `node_modules` lacked `exceljs` (it is in `package.json` and the lockfile). `pnpm install --frozen-lockfile` was run, then `--force` to restore the rolldown native binding that the first install had dropped. No library was added. With `C:\Program Files\nodejs` on PATH: `pnpm lint` clean, `pnpm build` clean, `pnpm test` → `Test Files 2 failed | 155 passed | 2 skipped`, `Tests 6 failed | 5165 passed | 9 skipped`. The 6 failures are `ai-contract.spec.ts` (file hash) and `no-qa-tokens.spec.ts` (`config\auth.config.ts` vs `config/auth.config.ts`): Windows path and line-ending failures, already there before T-1, in no T-1 file. `grep -c 0022 server/drizzle/meta/_journal.json` = 1. `origin/staging` journal ends at `0020_cycle_reporting_ipsr_phase`. The snapshot, compared with `0020_snapshot.json` and ignoring `id`/`prevId`, differs only by the two columns.
  - Review intensity: Reviewer owed by override (b) (stored fields). The task's `Review` field says `checklist`.
  - Reviewer: **PASS**. Conforms to design § 5 and P-20. The SQL-reading test answers the disqualifier. The falsifiers went red on assertions, not on setup. The `loads.unit-of-work.spec.ts` edit is judged forced by the schema shape and is not a FAIL.
  - runtime events: none
- **spawns:** implementer 48 calls, 133620 tokens, ended complete; reviewer 9 calls, 39185 tokens, ended complete
- **ADVISORY (Reviewer, advisory only):**
  - Risk: the journal idx goes 20 → 22 on this branch, which is deliberate (P-20). If `feat/review-presence` (0021, `when` 1797077872211) merges **after** this branch, 0021's `when` sits below 0022's (1797251569792), and drizzle would skip 0021 on a database that already has 0022. Whichever merges second must regenerate its journal entry with a greater `when` (design § 5).
  - Reliability: `$type<TimelineLoadEarlyCell[]>()` is a compile-time type only. Validate `early_cells` at the DTO edge (T-3) before writing it.
  - Readability: the `not.toMatch(/NOT NULL|DEFAULT/)` loop is redundant after the exact `toEqual`. It is harmless.
- **Requirements covered:** MAE-NFR-4 (storage of the who/when); prerequisite of MAE-R-2, R-3, R-7.
- **Decisions made:**
  - Migration tagged `0022_move_ahead_early`, journal idx 22. drizzle-kit generated it as 0021; it was renamed because `0021_review_presence` is already on `origin/dev`. The snapshot's `prevId` = 0020's id, since this branch has no 0021.
  - `server/src/ingestion/loads.unit-of-work.spec.ts` edited outside the T-1 scope. Drizzle's MySQL INSERT lists every column, so the new trailing columns broke a positional stub and three anchored INSERT column-list regexes. The edits only add `earlyCells: null`, a trailing `null` and the new column names. No behaviour assertion changed.
- **Issues encountered:** **Spec tension (Pivot evidence, lightest form).** MAE-NFR-1 ("no test edited"), MAE-R-8 ("existing load test suites passing unchanged") and T-6 Verification ("existing specs only added to, never edited") cannot hold once T-1 adds columns. The column-list pins in `loads.unit-of-work.spec.ts` and the `schema.spec.ts` pins (file count, last journal entry, column maps) must change. Proposed amendment presented to Santi at the T-1 gate. **Approved by Santi 2026-12-14.** Amended: MAE-NFR-1, MAE-R-8 (both AND IT MUST), T-1 Scope, T-5 Done when, T-6 Verification and Disqualifier. Schema-shape pins may change; behaviour assertions may not. T-6 diffs against `d9f78f5c`. Carried to the T-2 Reviewer as a named conformance check.
- **Running totals vs budget:** tasks 1/8 · LOC ≈ 115 (≈ 20 production, ≈ 95 tests/migration; snapshot excluded) of ~800 · review rounds 1/~12. Within budget.
- **Final verification:** VERIFIED (above), with the 6 pre-existing Windows-only failures.

### T-2: Readiness matrix read — PASS

- **Date:** 2026-12-14
- **Attempts:** 1
- **Skills:** nestjs-expert, api-design-principles (task) + nestjs-feature, nestjs-testing (Leader-added: design.md § 1 names them for routes and suites). Effort: high (rule that decides what may move).
- **Attempt 1**
  - Files changed: new `server/src/ingestion/early-readiness.ts`, `server/src/ingestion/models/early-readiness.model.ts`, `server/src/ingestion/early-readiness.spec.ts`, `server/src/ingestion/loads.service.early-readiness.spec.ts`, `server/src/ingestion/loads.store.early-readiness.spec.ts`, `server/test/ingestion-early-readiness.e2e-spec.ts`; edited `server/src/ingestion/loads.store.ts`, `server/src/ingestion/loads.service.ts`, `server/src/ingestion/loads.controller.ts`, `server/test/support/in-memory-loads.ts` (additive fake only).
  - Implementer verification: lint 0, build 0; unit 5202 passed / 6 failed (known Windows-only); e2e 54 files / 1634 passed (incl. `openapi.e2e-spec.ts`). New tests: 20 pure, 15 service, 2 SQL, 11 e2e. The 403 e2e test runs over the real guard for ASSESSOR, LEAD_ASSESSOR, TPB, PPU, GUEST and MULTI_GRANT, with no feed call and no membership read.
  - Falsifier (executed, red observed): (1) cell taken from the feed program/type → 3 red, e.g. "a result whose lead program changed on resubmit stays in its round-1 cell (SP09), not in the feed program (SP02) — expected programId 9". (2) `RETURNED_NOT_RESUBMITTED` counted as resubmitted → 3 red ("ready": false → true, "waiting": 1 → 0). Both reverted. No pre-code red run was observed: the code was written first (process gap, recorded).
  - Evidence re-run (Leader, inline): **VERIFIED.** lint exit 0, build exit 0, unit `Tests 6 failed | 5202 passed | 9 skipped` (failures only in `ai-contract.spec.ts`, `no-qa-tokens.spec.ts`), e2e `Tests 1634 passed (1634)`.
  - Reviewer: **PASS**. Conforms to MAE-R-1 (4 scenarios), MAE-NFR-2, DD-2, DD-3, P-1, P-2, P-4, P-18. Named conformance check (MAE-NFR-1 / MAE-R-8 / T-6 as amended 2026-12-14): passes, with no existing spec assertion edited. Assumption 2 (any skip verdict other than a take counts as `waiting`) is conformant with design § 7.1's governing rule S-2. Assumption 4 (an `@Optional() @Inject(SCIENCE_PROGRAM_SOURCE)` parameter) is conformant with `server/AGENTS.md` DI rules.
  - runtime events: none
- **spawns:** implementer 75 calls, 257360 tokens, ended complete; reviewer 16 calls, 83905 tokens, ended complete
- **Implementer assumptions (verbatim summary):** (1) gate precedence CYCLE_CLOSED, WINDOW_CLOSED, STEP_NOT_PROGRAMS, NO_LEAD_STEP, ROUND_ONE_OPEN; the count is read only when the earlier gates are open. (2) any `skipVerdict` outcome other than a resubmitted or carried take counts as `waiting`, incl. `ACTIVE_IN_OTHER_TIMELINE` and `ALREADY_IN_THIS_TIMELINE`. (3) `programCode` is `string | null`. (4) `LoadsService` takes an 8th, optional, constructor parameter. (5) `EarlyFeedItem` keeps program/type in its type, never read. (6) log route `early_readiness`. (7) `src/ingestion/AGENTS.md` route list not updated. (8) new files LF.
- **ADVISORY (Reviewer, advisory only):**
  - Spec gap: design § 7.1's table and the glossary "Waiting" row are narrower than the code, which also counts `ACTIVE_IN_OTHER_TIMELINE` as waiting. Proposed at the T-2 gate as a wording amendment; also for `front-contract.md` (T-7).
  - Risk: `@Optional` would hide a missing `SCIENCE_PROGRAM_SOURCE` binding (the only effect would be `programCode: null`).
  - Resilience / NFR-2: `catalogPrograms()` calls `ScienceProgramSource.list()` with no cache, so it makes a live CLARISA call when the feed does not list a cell's program.
  - Readability: `server/src/ingestion/AGENTS.md:14,16` route count and list are stale (pending item for `/akili-archive`). `EarlyFeedItem` could be narrowed so the compiler blocks falsifier 1.
- **Requirements covered:** MAE-R-1 (all four scenarios), MAE-NFR-2.
- **Decisions made:** none beyond the assumptions above.
- **Issues encountered:** **Budget tripwire.** Running totals after T-2: tasks 2/8 · LOC ≈ 2040 (≈ 700 production, ≈ 1340 tests) against ~800 (≈ 320 / ≈ 480) for the whole spec · review rounds 2/~12. Cause: T-2 alone is +1923 lines (≈ 675 production: a pure module of 250 lines, a response model of 158 lines with OpenAPI docs, and 155 lines of service; ≈ 1250 tests across 4 suites). The design's budget did not size the OpenAPI model, the in-memory fake or one suite per defect-class gate (KZ-auth--user-management--core-2). Run stopped for Santi's decision.
- **Final verification:** VERIFIED.
- **T-2 gate (2026-12-14):** Santi: "sigue con todo". Budget raised to ~5000 LOC (design.md § 10, tasks.md). Wording amended to match S-2: design.md § 7.1 `waiting` row and the requirements glossary "Waiting" (any other skip verdict counts as waiting). This is carried as a named conformance check to the T-3 Reviewer. From here on, routine gates continue on Santi's instruction; exceptions (HALT, Pivot, tripwire, FATAL_FAIL) and the T-5 confirmation with Yeck still stop.

### T-3: Start an early move — PASS

- **Date:** 2026-12-14
- **Attempts:** 1
- **Skills:** nestjs-expert, api-design-principles, error-handling-patterns (task) + nestjs-feature, nestjs-testing (Leader-added: design.md § 1). Effort: high (write path, locks, error contract).
- **Attempt 1**
  - Files changed: `server/src/ingestion/dto/start-load.dto.ts`, `server/src/common/error-codes.ts`, `server/src/common/api-response.ts` (outside the stated scope: `cells` on the error-body type and its OpenAPI model, needed for design § 9), `server/src/common/http-exception.filter.ts`, `server/src/common/http-exception.filter.spec.ts` (new describe block; the import line merged), `server/src/ingestion/loads.errors.ts`, `server/src/ingestion/loads.store.ts` (`findEarlySteps`; `insertLoad` writes `earlyCells` only when present), `server/src/ingestion/loads.service.ts` (`start(ctx, id, earlyCells?)`; shared private `countEarlyCells()`), `server/src/ingestion/loads.unit-of-work.ts`, `server/src/ingestion/loads.controller.ts`, `server/src/ingestion/loads.unit-of-work.spec.ts` (one column-map pin, allowed by the 2026-12-14 amendment), `server/test/support/in-memory-loads.ts`; new `server/src/ingestion/dto/start-load.dto.spec.ts` (17), `server/src/ingestion/loads.service.early-start.spec.ts` (20), `server/test/ingestion-early-start.e2e-spec.ts` (12).
  - Implementer verification: lint/build clean; unit 5245 passed / 6 failed (baseline Windows-only); e2e 1646 passed. Every 409 test compares all writes before and after (loads, audit, memberships, timeline version, write log). The same-key e2e test sends the identical body and gets the same id with `idempotency-replayed: true`.
  - Falsifier (executed, red observed): (1) dropping `inForce.audience !== 'programs'` in `earlyTimeGate` → 5 red, e.g. "Wrong moment: step 3 is in force … (Error: expected a refusal)" and "expected { kind: 'started' } to deeply equal { kind: 'early_step_not_programs' }". (2) removing the filter forwarding → 1 red, "expected { status: 409, …(2) } to deeply equal { status: 409, …(3) } - cells". Both reverted. No pre-code red run (code written first; process gap, recorded).
  - Evidence re-run (Leader, inline): **VERIFIED.** lint exit 0, build exit 0, unit `Tests 6 failed | 5245 passed | 9 skipped` (only the 2 baseline files), e2e `Tests 1646 passed (1646)`.
  - Reviewer: **PASS**. Conforms to MAE-R-2, MAE-R-7 (audit), MAE-NFR-3, design § 6.2 / § 7.2 / § 9. Named checks: (1) § 7.1 `waiting` amendment, applied through the shared `countEarlyCells` → `earlyReadiness`; (2) MAE-NFR-1 amendment, with no existing behaviour assertion edited.
  - runtime events: none
- **spawns:** implementer 94 calls, 243293 tokens, ended complete; reviewer 10 calls, 84776 tokens, ended complete
- **Implementer Not Done / Assumptions (verbatim summary, no owed item):** no pre-code red run; `findEarlySteps()` has no stub-driver SQL-shape test; `error.cells` entries are `{ programId, resultTypeKey }` with no per-cell reason; the early start skips the one-result Reporting probe (its readiness feed read is the check, so an outage gives 503 before any write); runner filtering belongs to T-4.
- **ADVISORY (Reviewer, advisory only):**
  - Risk: no stub-driver SQL-shape test for `findEarlySteps`.
  - Resilience: no test runs two concurrent early starts; NFR-3 rests on the shared unique-key insert.
  - Readability: the `EARLY_CELLS_NOT_READY` catalog message does not name "outside the timeline scope" (OpenAPI does). Align it in front-contract.md (T-7).
  - Readability: the early branch reads the steps twice under the lock (`findSteps` + `findEarlySteps`).
  - Reliability: when cells are not ready and a load is running, the answer is `EARLY_CELLS_NOT_READY` before `LOADS_ALREADY_RUNNING`. front-contract.md (T-7) must state this order.
- **Forward pointers to T-7 (front contract):** `waiting` includes results held by another timeline (T-2 advisory); `EARLY_CELLS_NOT_READY` covers out-of-scope, no-candidate and waiting cells, in request order; refusal order (readiness before running-load).
- **Requirements covered:** MAE-R-2 (accept/record, not ready, wrong moment, bad request, no Lead step, running load, same key), MAE-R-7 (audit), MAE-NFR-3.
- **Decisions made:** `server/src/common/api-response.ts` touched outside the stated scope (design § 9 needs `error.cells` typed in the envelope).
- **Running totals vs budget (~5000 LOC, raised 2026-12-14):** tasks 3/8 · LOC ≈ 3550 · review rounds 3/~12. Within budget, but T-4, T-5 and T-6 at the T-2/T-3 rate (~1500 each) would pass it.
- **Final verification:** VERIFIED.
- **T-5 heads-up cleared (2026-12-14):** Santi: "tocalos". T-5 may edit `assessment.service.ts`, `assessment.store.ts` and `worklist.*`; the 10-Dec work split with Yeck no longer blocks it. T-5 runs after T-4 lands, not in parallel: both run build and test in the same checkout (shared `dist/`, `node_modules`).

### T-4: Run an early load — PASS

- **Date:** 2026-12-14
- **Attempts:** 1
- **Skills:** nestjs-expert, error-handling-patterns (task) + nestjs-testing, tdd (Leader-added: run/sweep logic with three falsifiers, so test-first pays). Effort: high.
- **Attempt 1**
  - Files changed: `server/src/ingestion/load-runner.ts` (`keepEarlyCandidates` before `setTotal`; `movedEarlyAt`; check skipped when `earlyCells`), `server/src/ingestion/loads.store.ts` (`isNull(early_cells)` in the round-2 `exists` of `buildReportingSweepTimelines`; optional `movedEarlyAt?` on `NewMembershipValues`), `server/src/ingestion/loads.unit-of-work.ts` (optional `movedEarlyAt?` on `LotMembership`), `server/src/ingestion/loads.service.ts` (`LoadItem.early?`), `server/src/ingestion/models/load.model.ts` (OpenAPI `early`), `server/src/ingestion/early-readiness.ts` (extracted `earlyCandidateRoundOne`, shared by the matrix and the run), `server/test/support/in-memory-loads.ts`, `server/src/ingestion/loads.store.reporting-state.spec.ts:87` (pinned sweep SQL, see Issues); new `load-runner.early.spec.ts` (7), `loads.store.early-sweep.spec.ts` (4), `loads.service.early-list.spec.ts` (4).
  - Implementer verification: lint 0, build green; unit `6 failed | 5260 passed` (baseline Windows-only); e2e 1646 passed.
  - Red run (pre-code, observed): runner `expected [5001,5002,5003,5006,5007,5008] to deeply equal [5001,5002,5003,5008]`, `expected 8 to be 5`, check spy called once; sweep `expected [11] to deeply equal []`; list `expected undefined to deeply equal { cells }`.
  - Falsifier (executed, red observed): (1) remove `&& !load.earlyCells` → 3 red incl. `expected 'not_submitted' to be null` (SP01 row 5005); (2) cell filter → `listedItems` → 7 red incl. 5006 (resubmitted, unchosen) entering round 2; (3) drop `isNull(early_cells)` → 3 red. All reverted. The fixture runs through the real `ReportingStateCheck` wrapped in a spy.
  - Evidence re-run (Leader, inline): **VERIFIED.** lint 0, build 0, unit `Tests 6 failed | 5260 passed | 9 skipped` (only the 2 baseline files), e2e `Tests 1646 passed (1646)`.
  - Reviewer: **PASS**. Conforms to design § 7.3, DD-4, DD-8, DD-9, P-14..P-17, MAE-R-2/5/6/7, MAE-NFR-4. MAE-R-6: the normal load after the early one skips the 4 moved results as `ALREADY_IN_THIS_TIMELINE` and the check then runs once. A normal load's key set is pinned exactly.
  - runtime events: none
- **spawns:** implementer 85 calls, 259280 tokens, ended complete; reviewer 13 calls, 71206 tokens, ended complete
- **ADVISORY (Reviewer, advisory only):**
  - Reliability: `movedEarlyAt` takes the lot-start `now` (`load-runner.ts:389`) while `createdAt` takes the later `this.clock()` (`:567`), so the stamp can precede `createdAt` by seconds.
  - Risk: the real sweep predicate is proven only as SQL text (no DB). Keep it on the T-8 qatest walk: SP01 must not be marked `not_submitted` after the SP03/SP09 move.
  - Readability: `keepEarlyCandidates` has its own `cellKey` (`JSON.stringify`), while `early-readiness.ts:142` already has one.
  - Reliability: a candidate the feed no longer lists is dropped silently by the run, while the matrix counts it as waiting. Only a start/run race; the result stays in round 1.
- **Requirements covered:** MAE-R-2 (run part), MAE-R-5 (waiting cells untouched), MAE-R-6, MAE-R-7 (list/detail), MAE-NFR-4.
- **Decisions made:** files touched outside the stated scope (shared `earlyCandidateRoundOne`, optional types to carry `movedEarlyAt`, OpenAPI model, in-memory fake), all needed by the design.
- **Issues encountered:** **Spec tension, second instance.** `loads.store.reporting-state.spec.ts:87` pins the sweep's SQL predicate. DD-9 / P-15 require the new `early_cells IS NULL`, so the old substring cannot stay true. By the letter of the 2026-12-14 amendment (schema-shape pins only), this is a behaviour-assertion edit. The edit only adds a condition, params are unchanged, and nothing is weakened. Proposed amendment for Santi: also allow "a pinned predicate that the design explicitly changes (DD-9)". Pending Santi's sign-off before T-6.
- **Running totals vs budget (~5000 LOC):** tasks 4/8 · LOC ≈ 4720 (T-4 ≈ +1170) · review rounds 4/~12. Within budget; T-5 (M) is expected to push it near or past 5000.
- **Final verification:** VERIFIED.

### T-1 correction: renumber the migration 0022 → 0023 — PASS

- **Date:** 2026-12-14
- **Why:** `origin/dev` already holds `0021_review_presence` and `0022_reopen_step_one`, and 0022 is already applied on TEST (reported by a parallel Santi session; confirmed with `git ls-tree origin/dev server/drizzle/`). design.md § 5, P-20 and tasks.md T-1/T-8 corrected in this same commit (Correction Closure sweep: `grep 0022` across the spec folder and `server/`).
- **Attempt 1:** files renamed with `git mv`: `server/drizzle/0023_move_ahead_early.sql`, `meta/0023_snapshot.json` (`prevId` = 0020's id), `rollback/0023_move_ahead_early.down.sql`. `_journal.json` now has idx 23 and tag `0023_move_ahead_early`; `when` 1797251569792 is kept (greater than dev's 0022 `when`, 1797077932211). `schema.spec.ts` pins and titles updated. Comments updated in `timeline-loads.ts`, `timeline-results.ts`, and in `loads.unit-of-work.spec.ts:617,1851` (the last two by the Leader inline, comment-only).
  - Implementer verification: `schema.spec` 259 passed; lint/build clean; unit `6 failed | 5260 passed` (baseline Windows-only).
  - Falsifier (executed, red observed): `idx: 22` → `expected 22 to be 23`, reverted.
  - Evidence re-run (Leader): **VERIFIED.** `vitest run schema.spec.ts loads.unit-of-work.spec.ts` → 457 passed.
  - Reviewer: **PASS**. Names, tag, idx and `when` are consistent; no `0022` reference remains in `server/`; only journal and file-name pins changed. The design § 5 merge-order text matches drizzle's MySQL migrator.
  - runtime events: none
- **spawns:** implementer 8 calls, 72143 tokens, ended complete; reviewer not reported by host, ended complete
- **Merge-order note for T-8 and the staging merge:** drizzle applies only migrations whose `when` is greater than the last one applied. If this branch reaches staging/PROD before `feat/review-presence` (0021) and `feat/reopen-step-one` (0022), those two must be regenerated (new numbers, e.g. 0024/0025, and a greater `when`). Reopen's SQL must also be safe to run twice, because TEST already ran it. Question put to Santi.

### T-5: Open the Lead and TPB windows on moved results — PASS (attempt 2)

- **Date:** 2026-12-14
- **Attempts:** 2
- **Skills:** nestjs-expert (task) + nestjs-testing, tdd (Leader-added: the role gate needs test-first falsifiers). Effort: xhigh (security-adjacent gate); attempt 2 `effort ceiling: held xhigh` (T2 ceiling; resumed the same Implementer, Reviewer on a different model per the wrappers).
- **Clearance:** Santi ("tocalos") and Yeck in Slack 09:35 ("T-5: sí, el «breve» era OK. Ninguna rama nuestra toca server/"), via the screenshot Santi shared.
- **Attempt 1**
  - Files changed: `server/src/assessment/role-steps.ts`, `scope.ts`, `assessment.store.ts`, `assessment.service.ts`, `worklist.store.ts`, `worklist.service.ts`, `server/test/support/in-memory-assessment.ts`; new `scope-moved-early.spec.ts`, `role-steps-moved-early.spec.ts`, `assessment-moved-early.service.spec.ts`, `worklist-moved-early.service.spec.ts`, `assessment.store-moved-early.spec.ts`, `worklist.store-moved-early.spec.ts`, `server/test/sp-moved-early.e2e-spec.ts`. No existing spec edited.
  - Pre-code reds: scope/role-steps 6 failed; reader specs 21 failed. Falsifiers: (1) clause accepts `closed` → 2 red ("Step 3 closed", TPB "Step 4 closed"); (2) `movedEarly` check dropped → 2 red ("A result not moved: step_upcoming", "BUT it must NOT open step 4 …").
  - Evidence re-run (Leader): VERIFIED. lint 0, build 0, unit `6 failed | 5311 passed`, e2e 1648.
  - Reviewer: **FAIL** (verbatim, issue 1): "`isWithdrawWindowOpen` adds `round !== 1 && movedEarly && (lead_assessors === 'upcoming' || tpb === 'upcoming')`. A TPB never writes comments (`server/src/assessment/AGENTS.md:96`, DD-T6) … the `tpb`-upcoming branch adds exactly one case: step 3 closed, step 4 upcoming — there the Lead can withdraw its open comments on a moved result after step 3 has closed. `withdrawAt` … does not go through `writeDecision` … Violated Rule: requirements.md MAE-R-3 ('BUT it must NOT stay writable after step 3 closes'); design.md DD-7 ('closed never opens'). design.md § 7.4's '(or, Q3, `tpb`)' contradicts both if read literally; the requirement wins. Remediation: remove the `tpb` branch; `GAP_3_4` + movedEarly → false; service test: step 3 closed, step 4 upcoming → Lead withdraw refused `ASSESSMENT_STEP_CLOSED`, comment stays open; falsifier: re-add the branch."
  - Leader decision: design.md § 7.4 corrected to match MAE-R-3 / DD-7 (the withdraw window does not open while `tpb` is upcoming). This is an execute-time spec edit and changes no requirement's meaning; it goes to Santi at this gate.
- **Attempt 2**
  - Files changed: `role-steps.ts` (`tpb` branch removed, JSDoc), `role-steps-moved-early.spec.ts` (`GAP_3_4` → false), `assessment-moved-early.service.spec.ts` (new test; fixture step 4 opens 2027-03-05 so the gap exists); unrelated Prettier reflows in `scope.ts` and `worklist.service.ts` reverted.
  - Red before the fix: service `Error: expected a refusal`; role-steps `expected true to be false`. The falsifier (branch put back) turns the same two red.
  - Evidence re-run (Leader, inline): **VERIFIED.** lint 0, build 0, unit `Tests 6 failed | 5312 passed | 9 skipped` (only the 2 baseline files), e2e `Tests 1648 passed (1648)`.
  - Reviewer: **PASS**. Issue 1 fixed; both withdraw callers pass the stored stamp; the § 7.4 named check matches; no regressions; no existing spec edited.
  - runtime events: none
- **spawns:** implementer (attempt 1) 77 calls, 242062 tokens, ended complete; reviewer 14 calls, 74313 tokens, ended fail; implementer (attempt 2, resumed) 6 calls, 251059 tokens cumulative, ended complete; reviewer (attempt 2, resumed) 7 calls, 84406 tokens cumulative, ended complete
- **ADVISORY (Reviewer, advisory only):**
  - Risk: the page-level `writable` is a front hint, not authorization; `front-contract.md` (T-7) must say so. It is true for any `earlyOpen` role on a timeline with any stamped membership.
  - Reliability: the `EXISTS` / `IS NOT NULL` SQL is proven as text only. Add it to the T-8 qatest walk.
  - `sp-moved-early.e2e-spec.ts` pins existing behaviour (P-11) and was never red, as declared.
- **Implementer assumptions:** `earlyOpen` on the timeline option is per timeline, not per caller role; the SP refusal comes from the round-2 membership (P-11).
- **Requirements covered:** MAE-R-3 (4 scenarios), MAE-R-4, MAE-R-5 (same program, partly moved).
- **Running totals vs budget (~5000 LOC):** tasks 5/8 · LOC ≈ 6300 (T-5 ≈ +1600, of which ≈ 1350 tests) · review rounds 6/~12 (plus 1 for the T-1 correction). **Budget tripwire: LOC is over ~5000.** Santi said "sigue con todo" with the raised budget; this overrun is reported at the T-5 gate.
- **Final verification:** VERIFIED.
- **T-5 gate (2026-12-14):** Santi: "si sigue con T-6 Y T-7 sube el presupuest si necesitas". Budget raised to ~7000 LOC (design.md § 10, tasks.md). The leading "si" is read as yes to the pending DD-9 question. MAE-NFR-1, MAE-R-8 (load suites) and T-6 Verification are amended to also allow the pinned sweep predicate at `loads.store.reporting-state.spec.ts:87`, which DD-9 changes on purpose. design.md § 7.4 withdraw-window correction (T-5 attempt 2) reported at this gate. Carried to the T-6 Reviewer as named conformance checks.

### T-6: Prove nothing else changed — PASS

- **Date:** 2026-12-14
- **Attempts:** 1
- **Skills:** nestjs-expert (task) + nestjs-testing (Leader-added). Effort: medium.
- **Attempt 1**
  - Files changed: new `server/src/assessment/scope-moved-early-regression.spec.ts` (an 18-row `it.each`: assessor r1, Lead, TPB, PPU, admin, admin acting as Lead, auto_validated × before/in/gap/after). Expected literals are taken from the pre-change rules at `a5045fd2`, and each row is checked with `movedEarly` absent and `false` using `toEqual`. No production change.
  - Clauses covered by existing tests (not duplicated): normal load exact key set → `server/src/ingestion/loads.service.early-list.spec.ts` (T-4); `{}` start, same row and audit → `loads.service.early-start.spec.ts:515` (T-3); same 202 over HTTP → `server/test/ingestion-loads.e2e-spec.ts:382-397` (an existing e2e test, posted with no body, keys `['id','status']`; found by the Reviewer).
  - Falsifier (executed, red observed): (1) `early: null` always emitted in `loadItem` → `loads.service.early-list.spec.ts` 3 failed, incl. both exact-key tests; (2) `movedEarly !== false` → the new table goes red on 3 rows (Lead before step 3, TPB before step 3, TPB in the 3-4 gap). Both reverted; `git diff -- server/src --stat` empty.
  - Spec-diff proof: in `git diff d9f78f5c -U0 -- 'server/**/*spec.ts'` (incl. e2e, per the Reviewer's advisory) every removed line is one of: the widened import (`http-exception.filter.spec.ts:14`), T-1's own 0023 rename (`schema.spec.ts`), the DD-9 pin (`loads.store.reporting-state.spec.ts:87`), or a comment (`loads.unit-of-work.spec.ts:617`). No e2e spec lost a line. `a5045fd2..d9f78f5c` (T-1): 8 deletions, all schema-shape pins.
  - Evidence re-run (Leader, inline): **VERIFIED.** The first full run was under machine load (another session on the box). It produced timeouts in unrelated files (`token-verifier.service.spec.ts` hook, `qa-status.spec.ts`, 4 e2e flows); those 7 files then passed alone (102 + 24 tests). A second full run on a quiet tree gave unit `Tests 6 failed | 5330 passed | 9 skipped` (only the 2 baseline Windows files) and e2e `Tests 1648 passed (1648)`, matching the Implementer.
  - Reviewer: **PASS**. The literals are derivable from the pre-change rule (not tautological); the `{}` / 202 clause is covered; the named spec lines are consistent. The Reviewer had Read/Grep only, so the Leader ran the git diffs above.
  - runtime events: none
- **spawns:** implementer 18 calls, 106595 tokens, ended complete; reviewer 22 calls, 46775 tokens, ended complete
- **ADVISORY (Reviewer, advisory only):** the e2e test sends no body rather than a literal `{}`; `loads.unit-of-work.spec.ts:614` comment "the last two columns" is stale now that `early_cells` follows them.
- **Requirements covered:** MAE-R-8 (both scenarios), MAE-NFR-1.
- **Running totals vs budget (~7000 LOC):** tasks 6/8 · LOC ≈ 6510 · review rounds 9/~12. Within budget.
- **Final verification:** VERIFIED.

### T-7: Write the front contract for Yeck — PASS (attempt 2)

- **Date:** 2026-12-14
- **Attempts:** 2
- **Skills:** api-design-principles (task) + cognitive-doc-design (Leader-added: a review-facing document). Effort: medium, then high on the rework.
- **Attempt 1**
  - Files changed: new `docs/specs/changes/move-ahead-early/front-contract.md` (107 lines).
  - Verification: 4 JSON blocks parse (PowerShell `ConvertFrom-Json`). Every backticked name has a hit in `server/src`. Falsifier: `earlyCell` (singular) → 0 hits.
  - Evidence re-run (Leader): VERIFIED. 4/4 parse; 44 names, 0 missing (`git grep -F` over `server/src`).
  - Reviewer: **FAIL** (verbatim summary): (1) §1 said the readiness read is "Always 200", but it also returns 404 `TIMELINES_NOT_FOUND`, 409 `LOADS_CATALOG_MISSING`, 503 `SERVICE_UNAVAILABLE` and 401/403 (`loads.controller.ts:167-173`, `loads.service.ts:879-890`). (2) The POST error table left out 503, 404, 409 `LOADS_CATALOG_MISSING` and 400 `MALFORMED_JSON` (`loads.controller.ts:189-205`); a 5xx is not stored, so the same key is safe after it. (3) A replayed refusal carries only `{ code, fields }` (`idempotency.interceptor.ts:92-96, 295-300, 338-344`), so `error.cells` / `error.count` are missing on replay. Advisories: the group rule was vacuous for an all-`moved` group; `readOnlyReason` becomes `step_closed` after step 3; the detail adds `summary`.
  - Leader decision: design.md:96 amended (a group also needs at least one ready cell). This clarifies Q1 and does not change its meaning.
- **Attempt 2**
  - All 3 issues fixed and the 3 advisories applied (121 lines). Evidence re-run (Leader): **VERIFIED**. 4/4 JSON blocks parse; 51 names, 0 missing.
  - Reviewer: **PASS**. Each fix matches the cited code; the design.md:96 named check matches front-contract.md:42; the examples still match their tests; the 409 example is labelled as rebuilt from the asserted fields plus the catalog message.
  - runtime events: none
- **spawns:** implementer 15 calls, 99284 tokens, ended complete; reviewer 23 calls, 68442 tokens, ended fail; implementer (resumed) 7 calls, 117511 tokens cumulative, ended complete; reviewer (resumed) not reported by host, ended complete
- **ADVISORY (Reviewer, advisory only):** the readiness error table does not list 400 `VALIDATION_FAILED` for a malformed `:id` (`loads.controller.ts:169`).
- **Requirements covered:** MAE-R-9.
- **Running totals vs budget (~7000 LOC):** tasks 7/8 · LOC ≈ 6630 · review rounds 11/~12 (plus 1 for the T-1 correction). Within budget.
- **Final verification:** VERIFIED.

### Integration: origin/staging (review presence 0021) merged into the branch — VERIFIED

- **Date:** 2026-12-14 · merge commit `500da438` (staging `b1544e90`).
- **Conflicts:** `server/drizzle/meta/_journal.json` (tail now 0020 idx 20 → 0021_review_presence idx 21, `when` 1797077872211 → 0023_move_ahead_early idx 23, `when` 1797251569792) and `schema.spec.ts` (only the migration-count and journal pins: 23 files; staging's "0021 has the greatest when" test narrowed to idx ≤ 21, the same adjustment staging made for 0020). `meta/0023_snapshot.json` was rebuilt on top of 0021: `prevId` `b89fe66b-…` (0021's id). `drizzle-kit generate` against the merged schema reports "No schema changes", so 0023's two ALTERs are the only difference from 0021.
- **Evidence re-run (Leader):** lint exit 0 with 1 warning (`require-array-sort-compare`, `schema.spec.ts:3779`; it is in staging's own 0021 test block and comes from staging, not this spec); build 0; unit `6 failed | 5403 passed | 9 skipped` (only the 2 baseline Windows files); e2e `1665 passed`.
- **spawns:** implementer 19 calls, 98975 tokens, ended complete.
- **Concurrency incident:** a second Leader session (onecgiar-qa-c0) opened on this checkout during the merge and re-ran T-7. It un-staged only its own duplicate entries, and the spec docs were checked clean afterwards (T-1..T-7 `[x]`, T-8 `[ ]`, one T-7 entry). It was asked to stop, and Santi was told to close it.
- **Next (T-8):** push the branch and merge it into `dev`. In dev, `_journal.json` will conflict with `0022_reopen_step_one`: keep 0021, 0022 and 0023 in order. Reopen is regenerated later on top of us (Yeck and Santi agreed the order: presence → move-ahead-early → reopen). Both actions wait for Santi's explicit OK.

### T-8: Walk it on qatest — PASS (with recorded gaps)

- **2026-12-14, branch pushed:** `origin/feat/move-ahead-early` (Santi: "sube y une a dev").
- **Merged to dev:** commit `17391048` (origin/dev `d343e4e7..17391048`), done in worktree `D:\PRMS\onecgiar_qa-dev`.
  - Conflicts: `_journal.json` now ends 0021 (idx 21, `when` 1797077872211) → 0022_reopen_step_one (idx 22, `when` 1797077932211) → 0023_move_ahead_early (idx 23, `when` 1797251569792), with `when` strictly increasing. In `schema.spec.ts` only pins changed: 24 SQL files, and the 0022 test reads `entries[22]`.
  - The dev copy of `0023_snapshot.json` has `prevId` = 0022's id (`ba926670-…`); `drizzle-kit generate` reports "No schema changes".
  - Verified in the worktree: lint 0 errors (1 warning from staging's 0021 test), build ok, unit `6 failed | 5536 passed` (baseline Windows-only), e2e `1665 passed`. Client not run (no client files in the merge).
  - spawns: implementer 14 calls, 81548 tokens, ended complete.
- **TEST migration:** TEST's last applied migration is 0022 (`when` 1797077932211). 0023's `when` is greater, so the qatest pipeline applies it.
- **Walk (Santi, qatest, December testing batch, API until Yeck's front exists; bodies in `front-contract.md`):**
  1. Admin: `GET /api/v1/timelines/:id/loads/early-readiness` → `available: true`; at least one ready cell; at least one cell with `waiting > 0` (needed to show J-1, per the disqualifier).
  2. Admin: `POST /api/v1/timelines/:id/loads` with `{ "earlyCells": [two ready cells] }` and a new `Idempotency-Key` → 202; wait until the load is `completed`.
  3. `GET /api/v1/timelines/:id/loads` → the move is listed with `early.cells`, `round: 2`, `stepPosition: 3`.
  4. Lead of a moved cell: `GET /api/v1/timelines/:id/worklist` → the moved rows have `readOnlyReason: null`, the option has `earlyOpen: true`; save a validation or comment on one moved result → accepted.
  5. SP of an unmoved cell with waiting results: open `/sp/timelines/:id/results/:code` → it can still respond (J-1). Its `reporting_state` must not be `not_submitted`.
  6. SP of a moved result → read-only (a response is refused `SP_STEP_CLOSED`).
  7. Readiness again → the moved cells show `moved > 0`, `ready: false`.
  - Record the result codes and outcomes here. A failure in step 5 means J-1 regressed: stop and route it back.
- **After the walk:** to staging with Yeck's OK (`git merge --no-ff feat/move-ahead-early`). Reopen-step-one is regenerated later on top of 0023 (new number, greater `when`, SQL safe to run twice).
- **Walk run 1 (2026-12-14, Leader via Claude in Chrome, qatest, timeline 58 "Full Test with Cami"; step 2 in progress, step 3 opens 16 Dec):**
  1. Readiness (admin, Swagger): `available: true`, target round 2 / step 3 "QA open for Lead Assessors". Ready cells: SP02 (442) capacity_sharing (r1), knowledge_product (r1), other_outcome (c1). Not ready: SP02 innovation_use (w1), other_output (w1), and all 5 SP03 (443) cells. Totals r2 c5 w14. ✅
  2. Early move: `POST /timelines/58/loads`, key `mae-walk-58-move-1`, cells SP02 capacity_sharing and other_outcome → **202, load 50**. ✅
  3. Load 50 detail: `completed`, total 2 / processed 2, round 2, stepPosition 3, `early.cells` = both cells, `loadedResubmitted: 1`, startedBy id 5. ✅
  4. Results list: 10214 (SP02 capacity sharing) now R2 · Pending. The unmoved SP02 results 10224 (innovation use) and 10220 (other output) and all SP03 results stay R1 · "Returned to program": none marked removed / not submitted (J-1). ✅
  5. Readiness again: the moved cells read `moved: 1`, `ready: false`; knowledge_product is still ready; totals moved 2. ✅
  6. Real Lead (test account, assigned to timeline 58 by Santi as Lead assessor): 10214 opens editable with step 3 still upcoming. A comment on "Result level" was **accepted** (17:27 CET), then **withdrawn** OK (MAE-R-3 same day + withdraw). ✅ Approving that last core field offers "Finish as Quality Assessed" (irreversible); it was cancelled on purpose, so no finish or release was triggered.
  7. (Superseded by 8.) SP side (SP02 responds on 10224/10220 = accepted; 10214 read-only `SP_STEP_CLOSED`). It needs an SP session through the Reporting test link, which only Santi can open.
  - Note: the admin "Act as Lead" view is not evidence for the gate (the app says "step dates do not apply" for an admin); only the real Lead account above counts.
  8. SP side (Santi, SP02 session via the Reporting test link, 2026-12-14): on **10224** (SP02 innovation use, not moved, still step 2) the response **Accept** was saved ✅ (MAE-R-5 partly moved; J-1 holds). **10214** (moved) opens **read-only** for the SP ✅ (MAE-R-5).
- **Walk verdict:** every T-8 Scope step that can run today was observed as expected. The falsifier ("the SP of an unmoved cell cannot respond") did not occur. The disqualifier is avoided: other cells had waiting results (SP02 innovation_use/other_output, all SP03).
- **Recorded gaps (Reviewer FAIL on the first record, attempt 1; the record was corrected, no code change):**
  - **MAE-R-6 not walked:** the normal step-3 load can only run once step 3 is in force (16 Dec 00:00 CET for timeline 58). Covered today only by the T-4 unit test (`load-runner.early.spec.ts`: a normal load after the early one skips the moved results as `ALREADY_IN_THIS_TIMELINE`). **Follow-up on qatest on or after 16 Dec:** run "Load results into QA" on timeline 58, then check that 10214 keeps a single round-2 membership (skipped as already in this timeline) and that 10224, 10220 and the SP03 results are loaded or skipped by their own reasons.
  - **MAE-R-4 (TPB) not walked:** it needs an escalated comment on a moved result and a TPB account. Q3 is still pending with Santi/MG. Covered by the T-5 unit tests (`scope-moved-early.spec.ts`).
  - **SP codes:** the 10224 Accept was observed as saved in the UI; its HTTP status was not captured. The 10214 refusal was observed in the UI only (read-only view). The server-side `SP_STEP_CLOSED` refusal for a moved result is covered by `server/test/sp-moved-early.e2e-spec.ts` (T-5), not by this walk.
- **Reviewer:** record attempt 1 **FAIL**: MAE-R-6 was claimed but not walked; the SP result codes were not recorded. Attempt 2 (record corrected) **PASS**. Advisory: record the 16 Dec MAE-R-6 follow-up before the staging merge, or merge knowingly without it.
- **spawns:** reviewer 6 calls, 29995 tokens, ended fail; reviewer (resumed) not reported by host, ended complete. The walk itself was run by the Leader in Chrome (steps 1–6) and by Santi (step 8).

## Summary

- **Status:** T-1..T-8 `[x]` on 2026-12-14. Open follow-up: the MAE-R-6 qatest check on or after 16 Dec. Q3 (TPB window) is still to be confirmed by Santi/MG; it is built as yes, and a no is a one-line data change (`earlyOpen` on the TPB row, DD-5).
- **Delivered:** migration 0023 (`timeline_loads.early_cells`, `timeline_results.moved_early_at`); `GET /timelines/:id/loads/early-readiness`; `POST /timelines/:id/loads` with `earlyCells`; an early run that only takes the chosen cells' candidates, stamps `moved_early_at` and skips the Reporting check and sweep; the Lead/TPB write and Lead withdraw windows on moved memberships; `front-contract.md` for Yeck.
- **Verification:** server unit 5403 passed (6 Windows-only baseline failures), e2e 1665 passed on the branch after the staging merge; on dev unit 5536 / e2e 1665. qatest walk on timeline 58 passed with recorded gaps.
- **Budget:** 8 tasks · ≈ 6630 LOC against ~7000 (raised twice from ~800, by Santi) · 13 Reviewer verdicts against ~12 (11 task rounds + the T-1 correction + the T-8 record), with 3 FAILs (T-5, T-7, T-8 record), each fixed on attempt 2.
- **Spec edits during execution:** MAE-NFR-1 / MAE-R-8 / T-6 (schema-shape pins and the DD-9 pin allowed); design § 7.1 `waiting` and glossary; § 7.4 withdraw window (no `tpb` branch); § 6.1 group rule (at least one ready cell); § 5 / P-20 renumbered to 0023; budget.
- **Merge plan:** branch → `dev` done (`17391048`). → `staging` with Yeck's OK (`git merge --no-ff feat/move-ahead-early`); staging already has 0021, so the branch's journal and snapshot chain (0021 → 0023) is already right for staging. → `main` by PR (Santi or Cris). Reopen-step-one (0022 on dev) must be regenerated on top of 0023 before it reaches staging (new number, greater `when`, SQL safe to run twice).
- **Pending items for `/akili-archive`:** `server/src/ingestion/AGENTS.md` route list (early-readiness); `docs/trd/trd.md` § 5.1 (two new columns) and § 6 resource map; a proposed business rule for `docs/qa-context.md` (awaiting Santi's yes); kaizen on budget sizing (3 budget overruns).
