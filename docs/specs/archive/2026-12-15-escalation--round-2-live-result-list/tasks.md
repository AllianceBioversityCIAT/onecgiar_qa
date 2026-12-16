# Round 2: one live row per result, and removed states — Tasks

Each task closes with its own tests; `execution.md` records each task, its red run and its checks. The push runs the whole gate:

```
cd server && pnpm lint && pnpm build && pnpm test && pnpm test:e2e
cd client && npx ng build && npm test
```

Order: T1 → T2 → T3 (all in `server/src/assessment/`, serial) · T3b after T4 (added at execute time, Santi 2026-11-30) · T4 → T5 (ingestion, after T1) · T6 (client, after T1's contract; can run beside T2–T5).

**Red runs.** Every falsifier below is written as a prediction: the tests do not exist at specify time and were not run in this session. Each task's first step runs the falsifier against the code before its change and quotes the observed red in `execution.md` (deviation from the "observed before the tasks gate" rule, recorded here).

**Amendment, execute time (Santi, 2026-11-30): no test DB.** The project has no MySQL test database: server specs pin generated SQL with `drizzle.mock()` + `toSQL()`, e2e uses a dummy `DATABASE_URL`, and the shared `qadb` is never reset. Every "on the test DB" check below is replaced by (a) the project's `toSQL()` pattern — the spec asserts what the statement says, with literal expected values — and (b) a run against real MySQL at the **HITL on qatest** (T6 Done), where a dev applies migration `0016` (up, then down and up again) before Santi's check. The SQL-on-MySQL part of a Disqualifier moves to that HITL; the rest of each Disqualifier stands.

| Task | What | Requirements | Review |
|---|---|---|---|
| T1 | Migration + schema + status rules + contract | LRL-R-6, NFR-2, NFR-4 | full: contract and migration |
| T2 | Worklist: one row per code, chain counts, counters | LRL-R-1, R-2, R-7, NFR-1 | full: authorization-adjacent SQL |
| T3 | Science Program view: owner by latest program, answer refusal | LRL-R-3, R-4 (SP part) | full: authorization |
| T3b | Result header reads the Reporting state (worklist view) — added at execute time | LRL-R-6 | full: status shown to every role |
| T4 | Reporting state check + load hook | LRL-R-5, NFR-3 | full |
| T5 | Sweeper + config | LRL-R-5 (timer, closed timeline), NFR-3 | checklist: copy of a known pattern |
| T6 | Client: labels, chips, filters, admin round switch | LRL-R-4, R-6 (UI) | checklist + HITL visual |

---

## T1 — Migration, schema, status rules, contract

- Status: [x] done · Size: S (~120 LOC) · Depends on: none
- Requirements: LRL-R-6 (statuses, labels, before the returned rows, read only), LRL-NFR-2, LRL-NFR-4
- Design: § 5, § 7.4, § 9, DD-2
- Scope:
  - `server/drizzle/0016_reporting_state.sql` + `server/drizzle/rollback/0016_reporting_state.down.sql` + meta; `schema/timeline-results.ts`: `reporting_state ENUM('removed','not_submitted') NULL`, `reporting_checked_at DATETIME NULL`.
  - `assessment/qa-status.ts`: `QA_STATUSES` + `removed`, `removed_not_submitted`; labels "Removed", "Removed from QA process (Not submitted)"; `StatusInputs.reportingState`; two rules before `clarification_requested`.
  - `front-contract.md` in this folder: the two values, labels, filter values, "finished" folding.
  - Backend route: `nestjs-expert` (Drizzle/MySQL migration, project conventions).
- Tests: `qa-status.spec.ts` — both statuses in TS and SQL (parity), a `returned` membership with a clarification thread and state `removed` reads `removed`; state NULL keeps today's statuses.
- Falsifier: put the two new rules **after** `clarification_requested` → the case "clarification thread + removed" reads `clarification_requested` (red). Remove a rule from the SQL generator only → parity case red.
- Red run: predicted — observed in T1 (quote in `execution.md`).
- Disqualifier: a parity test that builds both sides from the same in-memory function without executing the SQL `CASE` against MySQL proves nothing about the SQL. Amended (no test DB): the SQL side is pinned through `statusSqlCase(...)` rendered with `toSQL()` (the two new `WHEN` branches present, bound to `reporting_state`, ordered before `clarification_requested`), with literal expected values; execution on MySQL happens at the qatest HITL.
- Consumers: `worklist.store.ts`, `worklist.service.ts`, `assessment.service.ts`, `models/*.model.ts`, `dto/worklist.query.ts`, `sp-view/*` (server); client list in design § 11 (handled in T6).
- Done: migration up and rollback written in the `0015` pattern (journal entry, `.down.sql`), applied up/down/up on qatest by a dev at the HITL; `pnpm build` green; parity tests green; falsifier observed red then green.
- Skills: `nestjs-expert`.

## T2 — Worklist: one row per code, chain counts, counters

- Status: [x] done · Size: M (~150 LOC) · Depends on: T1
- Requirements: LRL-R-1 (both scenarios; "must NOT show a second row"; "must keep round-1 stored"), LRL-R-2 (count, "must NOT count withdrawn or deleted"), LRL-R-7, LRL-NFR-1; D-7
- Design: § 7.1, § 7.2, DD-1
- Scope: `worklist.store.ts` — `NOT EXISTS` later membership of the same `(timeline_id, result_code)` admitted by `scopeCondition`, in `scopeWhere` (page and counters); comment/answered counts over the row's membership and its `previous_membership_id`, every step; `statusCase` passes `reporting_state`; `worklist.service.ts` folds the two statuses into `finished`; `dto/worklist.query.ts` accepts them. Backend route: `nestjs-expert`.
- Tests (store specs, `toSQL()` pattern — amended, no test DB: each scenario below is pinned as what the statement says — the `NOT EXISTS` with `scopeCondition` in page and counters, counts over the membership and its `previous_membership_id`, withdrawn/deleted excluded; the row-level outcomes are checked on real data at the qatest HITL, timeline 50, 10179): fixture timeline with 10179-like (round 1 ended `returned` with 6 comments, 1 withdrawn + 1 deleted extra; round 2 with 2 Lead comments), a returned-only result, and an assessor scope:
  - admin: one row for the code, round 2, comments 8; counters equal rows;
  - assessor (round-1 row only): sees the round-1 row (D-7);
  - Lead (round 2): one row, count 8;
  - keyset paging across the page boundary does not repeat or skip the code.
- Falsifier: drop the `NOT EXISTS` → admin sees two rows (red); count only `a.id` → 6 or 2, not 8 (red); count withdrawn → 9 (red).
- Red run: predicted — observed in T2.
- Disqualifier: a fixture where round 1 and round 2 carry the same comment count cannot tell chain counting from single counting; the counts must differ (6 vs 2).
- Consumers: `worklist.service.ts`, `models/worklist.model.ts`, client `results-store.ts` (T6).
- Done: specs green; NFR-1: list time for timeline 50 on qatest within 20 % (measured at the HITL pause; three runs, report spread, not a single number).
- Skills: `nestjs-expert`, `tdd`.

## T3 — Science Program view: owner by latest program

- Status: [x] done · Size: M (~110 LOC) · Depends on: T1
- Requirements: LRL-R-3 (all clauses: SP09 not listed, direct open 404, SP02 sees once read only, "must NOT let SP02 answer"); LRL-R-6 in the SP list
- Design: § 7.3, DD-6, `judgment.md` R-1, R-2
- Scope: `sp-view.store.ts` list filters on the latest membership's program; `sp-view.service.ts` `membershipFor` accepts only the owner; `sp-response.service.ts` compares the session's program with the owner and refuses 409 `SP_STEP_CLOSED` when a round-2 membership exists; status input `reportingState`; `sp-view/dto/sp-view.query.ts` filter values. Backend route: `nestjs-expert`.
- Tests (e2e): 10186-like fixture (round 1 SP09, round 2 SP02), programs step **in progress** (to defeat the step-window guard):
  - SP09: list lacks it; open → 404; respond to a round-1 comment → 404;
  - SP02: list has it once; open → 200 with round-1 comments; respond → 409 `SP_STEP_CLOSED`;
  - Reporting-admin session naming SP09 → 404, naming SP02 → read only;
  - a result with no round 2 behaves as today.
- Falsifier: keep `scope.programId` in the respond check → SP09 respond returns 200 (red); drop the round-2 refusal → SP02 respond returns 404 or 200 instead of 409 (red).
- Red run: predicted — observed in T3.
- Disqualifier: a test with the programs step closed passes for the wrong reason (the step guard refuses first); the step must be in progress.
- Consumers: SP CSV (`sp-view.controller.ts`, client `sp-csv-download.ts`): rerun its spec; client `sp-format.ts`, `sp.models.ts` (T6).
- Done: e2e green; falsifiers observed red then green.
- Skills: `nestjs-expert`, `tdd`.

## T3b — Result header reads the Reporting state (added at execute time)

- Status: [x] done · Size: XS (~40 LOC; actual 31) · Depends on: T3 (done), runs after T4
- Origin: gap found in T3's review (advisory): `server/src/assessment/assessment.service.ts:2897` computes the result header `statusOf` without `reportingState`, so a removed result opened from the worklist reads "Returned to program" in its header while its row reads "Removed". Approved by Santi, 2026-11-30 ("apruebo agregar T3b"); owner of the original follow-up (Juanda) no longer on the team.
- Requirements: LRL-R-6 (the QA status SHALL read Removed / Removed from QA process (Not submitted)), consistency of the row and the opened result
- Design: § 7.4 (one status source; the input gains `reportingState`)
- Scope: `assessment.service.ts` result header passes `membership.reportingState` (already on `MembershipRecord` since T3) to `statusOf`. Nothing else: no write-path change (writes on an ended membership are already refused, design § 8).
- Tests: the result view of a returned, not-resubmitted membership with state `removed` / `not_submitted` reads `removed` / `removed_not_submitted` in its header; state NULL keeps `returned_to_program`. Use the existing assessment-view spec or e2e pattern.
- Falsifier: drop `reportingState` from the header `statusOf` → the header case reads `returned_to_program` (red).
- Red run: observed in T3b.
- Disqualifier: a fixture with a round-2 membership is not "returned, not resubmitted"; the membership must have no round 2.
- Consumers: client `review.mapper.ts` reads the header status (T6, labels only).
- Done: specs green; falsifier observed red then green.
- Skills: `nestjs-expert`, `tdd`.

## T4 — Reporting state check and load hook

- Status: [x] done · Size: M (~150 LOC) · Depends on: T1
- Requirements: LRL-R-5 (deleted and unsubmitted scenario; Reporting down, "must NOT mark removed on a failed call"; comes back, D-3), LRL-NFR-3; DD-3, DD-5
- Design: § 7.5, § 7.6 (load hook)
- Scope: new `ingestion/reporting-state.check.ts` (select returned, not-resubmitted round-1 memberships of a timeline; `feed.details` in lots of 50; map `not_found` → `removed`, `not_submitted` → `not_submitted`, served → NULL, other reasons → unchanged; write state and `reporting_checked_at` per lot); `load-runner.ts` calls it after a completed round-2 load, catching and logging any error. Backend route: `nestjs-expert`.
- Tests: unit with a stub feed: the four reason paths; a lot that throws leaves its rows unchanged and the next lot still writes; a membership with a round-2 sibling is never selected. e2e: a round-2 load with a stub feed answering 10193 `not_found`, 10182 `not_submitted` → states written; the load is `completed` even when the check throws.
- Falsifier: map every `notEligible` to `removed` → `other_phase` case red; let the error propagate → load reads `failed` (red).
- Red run: predicted — greenfield artifact (observed in T4).
- Disqualifier: a stub that never throws cannot prove the failure path; one lot must reject.
- Consumers: `load-runner.ts` specs (`load-runner.spec.ts`), `loads.service.ts` summary unchanged — rerun.
- Done: specs green; check log line per lot (count by reason), no ids of people logged.
- Skills: `nestjs-expert`, `tdd`.

## T5 — Sweeper and config

- Status: [x] done · Size: S (~90 LOC; actual ~548 incl. specs) · Depends on: T4
- Requirements: LRL-R-5 (timeline closed scenario; "must NOT check an open timeline with no round-2 load"), LRL-NFR-3; D-4, D-6
- Design: § 7.6, DD-4
- Scope: `ingestion/reporting-state-sweeper.ts` (self-rescheduling `setTimeout`, ±20 % jitter, `unref`, shutdown waits for a sweep in flight, as `release-sweeper.ts`); `config/reporting-state.config.ts` + env validation `REPORTING_STATE_SWEEP_INTERVAL_MS` (default 3600000, `0` off, 1000 … 86400000); `vitest.config.e2e.ts` sets `0`; `config/AGENTS.md` rows. Timeline selection: active cycle, completed round-2 load or last step `closesAt` passed. Backend route: `nestjs-expert`.
- Tests: fake timers: no overlap, re-arms after an error, `0` never schedules, shutdown clears; selection: open timeline without round-2 load skipped, closed one checked.
- Falsifier: use `setInterval` → overlap case red; drop the selection filter → open-timeline case red.
- Red run: predicted — greenfield artifact (observed in T5).
- Disqualifier: real timers with sleeps make the overlap test flaky; fake timers only.
- Consumers: `env.validation.spec.ts`, `src/config/AGENTS.md`, deployment env docs.
- Done: specs green; `pnpm build` green.
- Skills: `nestjs-expert`.

## T6 — Client: labels, chips, filters, admin round switch

- Status: [~] code done (Reviewer PASS, attempt 3); HITL on qatest pending · Size: M (~200 LOC; actual ~573) · Depends on: T1 (contract)
- Requirements: LRL-R-6 (chip, filter, opens read only), LRL-R-4 (admin round 1 read only, "must NOT allow any write on round 1")
- Design: § 8, R-5
- Scope: `core/api/assessment.models.ts`, `core/api/sp.models.ts`; `pages/workspace/results/{qa-status,results-store,results-table,results-view}.ts`; `pages/sp/{sp-format,sp-fixtures}.ts`; `pages/workspace/review/review.mapper.ts` + review view: new "Round 1 / Round 2" switch for admin when the view has a previous membership, reading `?round=1`. Design route: existing chip and filter components, palette tokens only, no new screen.
- Amendment (Santi, 2026-11-30, T6): server gap — `AssessmentViewResponse` gains top-level `previousMembershipId: number | null` (from `MembershipRecord.previousMembershipId`), with a server spec (round-2 membership with a round-1 predecessor → its id; new round-2 or round-1 → null) and the Swagger description. Backend owner: Santi.
- Tests: client unit: label and tone map for both statuses; filter options include both; round switch shown only for admin with a previous round, and the round-1 view is read only.
- Falsifier: omit a status from the label map → chip shows the raw key (red); show the switch for a non-admin → visibility test red.
- Red run: predicted — observed in T6.
- Disqualifier: unit tests cannot judge the chip's look or the switch placement; that is the HITL visual check below.
- Consumers: every client file listed in design § 11.
- Done: `npx ng build` green; tests green; **HITL on qatest** (Santi; a dev first applies migration `0016` up, down, up — the MySQL run of T1/T2's SQL per the no-test-DB amendment — and runs a round-2 load or the check once, confirming in the logs `lot_checked` / `states_cleared` with no `lot_failed` / `clear_failed` from MySQL error 1093 on T4's derived-table UPDATEs): timeline 50 — 10179's comment count includes its round-1 comments (chain), header counters equal rows, 10179 and 10186 one row each, 10193 "Removed", 10182 "Removed from QA process (Not submitted)", SP09 without 10186, admin round switch on 10179.
- Skills: `angular-developer`, `tailwind-design-system`, `spartan`.

---

## Coverage

| Clause | Task |
|---|---|
| LRL-R-1 one row; must NOT second row; keep round 1 stored; not resubmitted listed once; D-7 assessor | T2 |
| LRL-R-2 chain count; must NOT count withdrawn/deleted | T2 |
| LRL-R-3 SP09 not listed; direct open 404; SP02 once read only; must NOT answer | T3 |
| LRL-R-4 round 1 reachable read only; must NOT write | T6 (admin switch), T3 (SP02 sees round-1 content) |
| LRL-R-5 deleted/unsubmitted; Reporting down, must NOT mark; comes back | T4 |
| LRL-R-5 timeline closed; must NOT check open without round-2 load | T5 |
| LRL-R-6 statuses, filter, chip, finished, read only, must NOT accept writes | T1 (rules), T2 (finished, filter), T3 (SP), T3b (result header), T6 (UI) |
| LRL-R-7 counters by code | T2 |
| NFR-1 … 4 | T2, T1, T4/T5, T1 |
