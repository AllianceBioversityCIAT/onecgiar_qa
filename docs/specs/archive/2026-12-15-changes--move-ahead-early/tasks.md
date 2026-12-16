# Move groups of results ahead to step 3 early — Tasks

| Field | Value |
|---|---|
| Spec | `docs/specs/changes/move-ahead-early` (requirements and design approved; `judgment.md` APPROVED) |
| Branch | `feat/move-ahead-early` (from `origin/staging` `a5045fd2`) |
| Budget | 8 tasks · ~7000 LOC · ~12 review rounds (design.md § 10; raised from ~800, then ~5000, by Santi, 2026-12-14) |
| Verification (server) | `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot` (AGENTS.md) |
| Shared boundary | `server/src/database/**` changes only in T-1 |
| Heads-up | T-5 touches `assessment.service.ts`, `assessment.store.ts`, `worklist.*`, which were in the 10-Dec work split with Yeck. F-061/F-064 are merged, but confirm with Yeck before T-5 |

## Dependency graph

```text
T-1 → T-2 → T-3 → T-4 ─┐
T-1 → T-5 ─────────────┼→ T-6 → T-7
                        └→ T-6 → T-8 (qatest)
```

## Requirement coverage (scenario and clause level)

| Requirement · scenario / clause | Task |
|---|---|
| MAE-R-1 · December batch in step 2 (incl. AND IT MUST group by round-1 program/type) | T-2 |
| MAE-R-1 · Not in step 2 (incl. BUT must NOT fail) | T-2 |
| MAE-R-1 · Step-1 close not done | T-2 |
| MAE-R-1 · Not an admin (403, no Reporting read) | T-2 |
| MAE-R-2 · Move SAAF and S4I (BUT no unchosen cell; AND IT MUST same eligibility) | T-4 (run), T-3 (accept, 202, recorded) |
| MAE-R-2 · A chosen cell is not ready | T-3 |
| MAE-R-2 · Wrong moment | T-3 |
| MAE-R-2 · Bad request (AND IT MUST out-of-scope = 409) | T-3 |
| MAE-R-2 · No Lead step | T-3 |
| MAE-R-2 · Another load is running | T-3 |
| MAE-R-2 · Same key twice | T-3 |
| MAE-R-2 · A result leaves Reporting's submitted state meanwhile | T-4 |
| MAE-R-3 · Same day | T-5 |
| MAE-R-3 · A result not moved | T-5 |
| MAE-R-3 · Step 3 closed (BUT must NOT stay writable) | T-5 |
| MAE-R-3 · Withdraw before step 3 opens | T-5 |
| MAE-R-4 · Escalated before Christmas (BUT never opens step 4 for unmoved) | T-5 |
| MAE-R-5 · Same program, partly moved | T-5 |
| MAE-R-5 · Waiting results of other cells stay untouched (BUT no Reporting check before the first normal round-2 load) | T-4 |
| MAE-R-6 · Step-3 load skips the moved ones | T-4 |
| MAE-R-7 · Early move in the load history | T-3 (audit), T-4 (list/detail `early`) |
| MAE-R-8 · Load without cells (AND IT MUST: existing suites unchanged + shape regression) | T-6 |
| MAE-R-8 · Round-2 membership not moved early (AND IT MUST: scope/role-step suites unchanged) | T-6 |
| MAE-R-9 · Front contract | T-7 |
| MAE-NFR-1 | T-6 · MAE-NFR-2 | T-2 · MAE-NFR-3 | T-3 · MAE-NFR-4 | T-1, T-4 |

---

## T-1: Add the migration and schema columns

- **Status:** [x]
- **Size:** S
- **Depends on:** none
- **Requirements:** MAE-NFR-4 (who/when of a move); prerequisite of MAE-R-2, R-3, R-7
- **Design refs:** design.md § 5, P-20
- **Scope:** `server/drizzle/0023_move_ahead_early.sql`, its `meta/` snapshot and journal entry, `server/drizzle/rollback/0023_*.sql`; `schema/timeline-loads.ts` (`earlyCells` json NULL, typed `{ programId: number; resultTypeKey: string }[]`), `schema/timeline-results.ts` (`movedEarlyAt` datetime NULL); schema-shape pins in `server/src/ingestion/loads.unit-of-work.spec.ts` (added after the fact, Santi 2026-12-14). Nothing else. Backend route: `nestjs-expert` (Drizzle/MySQL migration, project conventions).
- **Tests:** `schema.spec.ts`: both columns nullable with no default; the migration SQL is two `ALTER TABLE … ADD` statements; the rollback drops both.
- **Verification:** server command; `grep -c "0023" server/drizzle/meta/_journal.json` = 1 (renumbered from 0022, 2026-12-14); check `git show origin/staging:server/drizzle/meta/_journal.json` still ends at idx 20 before merging to `dev` (P-20).
- **Falsifier:** declare `moved_early_at` `NOT NULL DEFAULT now` → the schema test that asserts nullable/no default goes red (existing rows would read as moved early).
- **Red run:** predicted — greenfield artifact (observed in T-1)
- **Disqualifier:** the schema test reads the Drizzle object only and never the generated SQL file.
- **Consumers:** none (new columns, no existing reader)
- **Review:** checklist — additive migration following the 0019/0020 pattern
- **Done when:** both columns exist nullable, migration + rollback + journal present, server command green.
- **Skills:** nestjs-expert

## T-2: Readiness matrix read

- **Status:** [x]
- **Size:** M
- **Depends on:** T-1
- **Requirements:** MAE-R-1 (all four scenarios, incl. AND IT MUST round-1 cell; BUT must NOT fail), MAE-NFR-2
- **Design refs:** design.md § 6.1, § 7.1, DD-2, DD-3, P-1, P-2, P-4, P-18
- **Scope:** new `ingestion/early-readiness.ts` (pure); `loads.store.ts` scoped candidate-code read and moved-early read (by previous membership's cell); `loads.service.ts` `earlyReadiness()` (time gate reasons `STEP_NOT_PROGRAMS`, `ROUND_ONE_OPEN`, `NO_LEAD_STEP`, `WINDOW_CLOSED`, `CYCLE_CLOSED`; one feed read; `findMemberships` + `skipVerdict` round 2); `loads.controller.ts` `GET timelines/:id/loads/early-readiness` declared before `:loadId`; response model in `ingestion/models/`. Backend route: `nestjs-expert`.
- **Tests:** `early-readiness.spec.ts` (pure): resubmitted / carried / waiting / duplicate / not listed / moved; a carried row whose step-1 assessment ended is not carried; a result whose lead program changed on resubmit stays in its round-1 cell. `loads.service` spec: each unavailable reason, matrix still returned. Controller/e2e: non-admin 403 and the feed stub is never called.
- **Verification:** server command; `cd server && pnpm test:e2e --reporter=dot` for the route.
- **Falsifier:** classify a result by the feed's current program instead of the round-1 row → the "lead changed" fixture (round-1 SP09, feed SP02) lands in SP02 and the test goes red. Second: count `RETURNED_NOT_RESUBMITTED` as `resubmitted` → a cell with one waiting result reads `ready: true`, red.
- **Red run:** predicted — greenfield artifact (observed in T-2)
- **Disqualifier:** fixtures where every candidate is resubmitted (both mutations then read the same); the 403 test passes because the guard is mocked out.
- **Consumers:** none (new route and new pure module)
- **Review:** full — new public route and the rule that decides what may move
- **Done when:** all four MAE-R-1 scenarios have a passing test; route registered before `:loadId`; server command and e2e green.
- **Skills:** nestjs-expert, api-design-principles

## T-3: Start an early move

- **Status:** [x]
- **Size:** M
- **Depends on:** T-2
- **Requirements:** MAE-R-2 (accept 202 and record; A chosen cell is not ready; Wrong moment; Bad request incl. AND IT MUST out-of-scope = 409; No Lead step; Another load is running; Same key twice), MAE-R-7 (audit part), MAE-NFR-3
- **Design refs:** design.md § 6.2, § 7.2, § 9, DD-1, DD-3, P-3, P-5, P-19, P-21
- **Scope:** `dto/start-load.dto.ts` optional `earlyCells` (shape validation only); `loads.errors.ts` + `common/error-codes.ts` (`EARLY_STEP_NOT_PROGRAMS`, `EARLY_CELLS_NOT_READY`, `EARLY_NO_LEAD_STEP`); `common/http-exception.filter.ts` forwards `cells` for `EARLY_CELLS_NOT_READY`; `loads.service.ts` `start()` (time gate, then readiness re-check); `loads.unit-of-work.ts` early branch under the timeline lock (re-judge gate, insert `round: 2`, Lead step id/position, `early_cells`; audit carries `earlyCells`); `loads.store.ts` insert/read of `early_cells`. Body `{}` path untouched. Backend route: `nestjs-expert`.
- **Tests:** DTO: empty / >200 / duplicate / malformed → 400 with field; `{}` still valid. Service/unit-of-work: each 409 with nothing written; order (time gate before readiness); inserted row has round 2, Lead step, cells; audit payload. Filter spec: `error.cells` forwarded, other codes unchanged. e2e: same key twice → same load id; running load → existing refusal.
- **Verification:** server command; `cd server && pnpm test:e2e --reporter=dot`.
- **Falsifier:** drop the `programs`-step check → a timeline with step 3 in force starts an early load and the "Wrong moment" test goes red. Second: remove the filter forwarding → the filter spec reads `error.cells` undefined, red.
- **Red run:** predicted — greenfield artifact (observed in T-3)
- **Disqualifier:** the 409 tests assert the code only and never that no load row / audit row was written; the "same key" test sends a different body.
- **Consumers:** `server/src/ingestion/dto/start-load.dto.ts` readers: `loads.controller.ts:182-188`; client `client/src/app/core/api/loads-api.ts` (sends `{}`, unchanged); filter spec `server/src/common/http-exception.filter.spec.ts`
- **Review:** full — write path, locks, error contract
- **Done when:** every listed MAE-R-2 scenario has a passing test that also asserts "nothing written" on refusals; `{}` start answers as before; server command and e2e green.
- **Skills:** nestjs-expert, api-design-principles, error-handling-patterns

## T-4: Run an early load

- **Status:** [x]
- **Size:** M
- **Depends on:** T-3
- **Requirements:** MAE-R-2 (Move SAAF and S4I: BUT no unchosen cell, AND IT MUST same eligibility; A result leaves Reporting's submitted state meanwhile), MAE-R-5 (Waiting results of other cells stay untouched, incl. BUT), MAE-R-6, MAE-R-7 (list/detail `early`), MAE-NFR-4
- **Design refs:** design.md § 6.3, § 7.3, DD-4, DD-8, DD-9, P-14, P-15, P-16, P-17
- **Scope:** `load-runner.ts`: when `earlyCells` is set, keep only candidate codes of the chosen cells before `setTotal`; set `movedEarlyAt` on each round-2 insert; skip `checkReportingState`. `loads.store.ts` `buildReportingSweepTimelines`: the round-2 `exists` also requires `early_cells IS NULL` (the last-step-closed arm untouched). `loads.service.ts` `loadItem`: `early: { cells }` only when set. Backend route: `nestjs-expert`.
- **Tests:** runner: mixed fixture (SP03, SP09 ready; SP01 waiting; a new result never in QA) → only SP03/SP09 candidates get round-2 rows with `movedEarlyAt`; SP01 rows untouched and `reporting_state` unchanged; the check spy is not called; a result unsubmitted meanwhile is skipped with Reporting's reason. Store: a timeline with only an early completed load is not selected; with an early and a normal completed load it is; a timeline past its last step is selected either way. Normal round-2 load after the early one skips the moved results as `ALREADY_IN_THIS_TIMELINE`. List/detail: normal load has no `early` key.
- **Verification:** server command.
- **Falsifier:** remove the early skip of `checkReportingState` → the SP01 waiting row gets `not_submitted` in the fixture and the test goes red. Second: drop the cell filter → SP01's resubmitted-but-unchosen result enters round 2, red. Third: drop `early_cells IS NULL` from the sweep → the early-only timeline is selected, red.
- **Red run:** predicted — greenfield artifact (observed in T-4)
- **Disqualifier:** a fixture with no waiting or unchosen candidates (every mutation reads the same); the Reporting check stubbed to never write, so the SP01 assertion cannot fail.
- **Consumers:** `loadItem` readers: `client/src/app/core/api/loads.models.ts`, `client/src/app/pages/workspace/cycle/cycle-loads.ts` (no key added on normal loads); `buildReportingSweepTimelines` readers: `ingestion/reporting-state-sweeper.ts`, `reporting-state-sweeper.spec.ts`, `loads.store.reporting-state.spec.ts`, `reporting-state.check.spec.ts`; runner spec `server/src/ingestion/load-runner.spec.ts`
- **Review:** full — touches the load run and the Reporting sweep (judgment J-1)
- **Done when:** the three falsifiers were run and went red; all listed scenarios have passing tests; server command green.
- **Skills:** nestjs-expert, error-handling-patterns

## T-5: Open the Lead and TPB windows on moved results

- **Status:** [x]
- **Size:** M
- **Depends on:** T-1
- **Requirements:** MAE-R-3 (all four scenarios, incl. BUT not writable after step 3 closes), MAE-R-4 (incl. BUT never opens step 4 for unmoved), MAE-R-5 (Same program, partly moved)
- **Design refs:** design.md § 7.4, DD-5, DD-6, DD-7, P-7, P-8, P-9, P-10, P-11, P-12, P-13
- **Scope:** `role-steps.ts` (`earlyOpen` on `LEAD_ASSESSOR`, `TPB`; `isWithdrawWindowOpen` optional moved-early input); `scope.ts` (`MembershipFacts.movedEarly?`, clause in `writeDecision` for `upcoming` only); `assessment.store.ts` (select `moved_early_at`), `assessment.service.ts` (`membershipFacts`, withdraw callers `:2769`, `:2786`); `worklist.store.ts` / `worklist.service.ts` (facts at `:561`, page `writable`, timeline option `earlyOpen`). First step: confirm with Yeck that the 10-Dec split has lapsed. Backend route: `nestjs-expert`.
- **Tests:** `scope*.spec.ts`: Lead and TPB on a moved membership with their step `upcoming` → writable; `closed` → `step_closed`; same membership without the flag → `step_upcoming` (today); assessor, PPU, admin unchanged. `role-steps.spec.ts`: withdraw open in the step-2/step-3 gap only when moved early. SP response: moved result refused `SP_STEP_CLOSED`, unmoved Policy change result accepted. Worklist: `writable` and `earlyOpen` only with a moved membership.
- **Verification:** server command.
- **Falsifier:** let the clause also accept `closed` → the "Step 3 closed" test goes red. Second: drop the `movedEarly` check → the unmoved round-2 fixture becomes writable while step 3 is upcoming, red.
- **Red run:** predicted — greenfield artifact (observed in T-5)
- **Disqualifier:** tests that build `MembershipFacts` by hand with `movedEarly: true` but never through `membershipFacts()` from a stored row (the column could be unread).
- **Consumers:** `writeDecision` / `MembershipFacts` readers: `assessment.service.ts:1401,3175,3346`, `worklist.service.ts:561`, `ai-suggestions-rules.ts:41`, `step-close-reminder.ts:63`; specs `scope.spec.ts`, `scope-lead-assessor.spec.ts`, `scope-tpb.spec.ts`, `scope-ppu.spec.ts`, `scope-effective-role.spec.ts`, `role-steps.spec.ts`, `worklist.service.spec.ts`, `worklist.store.spec.ts`
- **Review:** full — the one role gate every reviewer write passes through
- **Done when:** both falsifiers went red; every listed scenario passes; existing scope and role-step specs pass with no behaviour assertion edited; server command green.
- **Skills:** nestjs-expert

## T-6: Prove nothing else changed

- **Status:** [x]
- **Size:** S
- **Depends on:** T-4, T-5
- **Requirements:** MAE-R-8 (both scenarios and both AND IT MUST), MAE-NFR-1
- **Design refs:** design.md § 2, DD-8, P-3
- **Scope:** regression tests only, no production code: start with `{}` → same 202 and same inserted row as before (round, step, scope, no `early_cells`); load list/detail of a normal load → exact key set as today; `writeDecision` with `movedEarly` absent equals today's result for every role × step state. Run the full server and e2e suites.
- **Tests:** `loads.service` / e2e shape tests; a table-driven `scope` regression.
- **Verification:** server command, then `cd server && pnpm test:e2e --reporter=dot`; `git diff d9f78f5c -- 'server/**/*.spec.ts'` (the T-1 commit) shows existing specs only added to, never edited or deleted (except the new files and the DD-9 sweep predicate pin at `loads.store.reporting-state.spec.ts:87`, allowed by MAE-NFR-1); T-1 itself changed only the schema-shape pins MAE-NFR-1 allows (amended Santi, 2026-12-14).
- **Falsifier:** always emit `early: null` in `loadItem` → the exact-key-set test goes red. Second: default `movedEarly` to `true` → the table-driven regression goes red.
- **Red run:** predicted — greenfield artifact (observed in T-6)
- **Disqualifier:** a shape test that uses `toMatchObject` (passes with extra keys); an existing behaviour assertion edited to pass.
- **Consumers:** none (tests only)
- **Review:** checklist — tests only
- **Done when:** both falsifiers went red; full suites green; the spec diff shows no edited existing assertion.
- **Skills:** nestjs-expert

## T-7: Write the front contract for Yeck

- **Status:** [x]
- **Size:** S
- **Depends on:** T-6
- **Requirements:** MAE-R-9
- **Design refs:** design.md § 6, § 8, § 9, P-21
- **Scope:** `docs/specs/changes/move-ahead-early/front-contract.md`: both routes with real example bodies taken from the T-2/T-3 tests; error codes and what to show; `cells[]` → groups rule (Q1); "resubmitted" wording; fresh `Idempotency-Key` after a refusal; `earlyOpen` and page `writable` for the Lead/TPB views; mockup link. English.
- **Tests:** none.
- **Verification:** manual: every field and code in the contract exists in the code (`rg` each name in `server/src`); the examples parse as JSON.
- **Falsifier:** a field name in the contract that `rg` cannot find in `server/src` → the check fails.
- **Red run:** n/a (no test gate)
- **Disqualifier:** examples written by hand instead of copied from passing tests.
- **Consumers:** none (document)
- **Review:** checklist — document
- **Done when:** the contract exists, every name is found in the code, and Santi can hand it to Yeck with the mockup.
- **Skills:** api-design-principles

## T-8: Walk it on qatest

- **Status:** [x]
- **Size:** S
- **Depends on:** T-6 (branch merged to `dev`, pipeline ran migration 0023)
- **Requirements:** end-to-end check of MAE-R-1, R-2, R-3, R-5, R-6 on real Reporting data (accepted risk in requirements § 7)
- **Design refs:** design.md § 7
- **Scope:** manual, by Santi, on qatest (no local DB). Calls through the API until Yeck's front exists: readiness of the December testing batch; early move of two ready cells; a Lead writes on a moved result; the program of an unmoved cell still responds; the SP view of a moved result is read-only; load history shows the early load.
- **Tests:** none (walk).
- **Verification:** each step observed and noted in `execution.md` with the result codes used.
- **Falsifier:** SP01 cannot respond after the move → J-1 regressed; stop.
- **Red run:** n/a (no test gate)
- **Disqualifier:** a walk on a timeline with no waiting results in other cells (cannot show J-1).
- **Consumers:** none
- **Review:** checklist — manual walk
- **Done when:** every step observed as expected, or a defect logged and routed back.
- **Skills:** none
