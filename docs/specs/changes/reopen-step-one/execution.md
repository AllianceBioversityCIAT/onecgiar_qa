# Reopen step 1 after the close (F-060) — Execution Log

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | docs/specs/changes/reopen-step-one |
| Branch / worktree | `feat/reopen-step-one` · `D:\PRMS\onecgiar_qa-reopen` |
| Approval mode | gated (proposal Document Control) |
| Leader | Claude Opus 5.5 (T1) · Implementer `akili-implementer` wrapper · Reviewer `akili-reviewer` wrapper |
| Started | 2026-12-11 |

### Pre-flight (2026-12-11)

- **Persona drift** (`akili doctor --agents`, akili-specs v2.47.0): `implementer.md` CURRENT; `leader.md` primary-instructions + test-harness OUTDATED; `reviewer.md` audit-checklist OUTDATED; `tester.md` context-alignment + prove-behavior OUTDATED; `AGENTS.md:171` lists the retired `nestjs-expert`. Not fixed here: `.agents/` is a shared file and this is a spec branch (shared-file discipline). Reported to Santi; to be fixed on its own branch.
- **Environment:** Node is not on the session PATH; it lives in `C:\Program Files\nodejs` (v26.13.1). Commands prepend it. `server/node_modules` was missing in this worktree: `pnpm install --frozen-lockfile` run.
- **Staging merged in** (`a863dde9`): the branch was cut from `906b7ce6`; `origin/staging` (`bb08f31b`) now carries migration `0020_cycle_reporting_ipsr_phase`. Merged before T-2 so the new migration chains after 0020.
- **Migration number for T-2: `0022`.** `0020` is on `staging`; `0021_review_presence` is taken by `feat/review-presence` (worktree `D:\PRMS\onecgiar_qa-presence`, not pushed). Whichever of the two merges second re-checks the journal.
- **G-1 answers committed** (`a9a19343`): P-14a and P-14b answered yes by the Reporting team (via Santi); the Reporting TEST call, Q-2, N-2, P-15 and P-16 are still owed. G-1 stays `[ ]`.

### Baseline failures (server, start of T-2, tree `a863dde9`)

`pnpm lint` exit 0 · `pnpm build` exit 0 · `pnpm test --reporter=dot` exit 1: `Tests 6 failed | 5088 passed | 9 skipped (5103)`, `Test Files 2 failed | 151 passed | 2 skipped (155)`. All six are Windows path / line-ending failures:

1. `src/ai-suggestions/ai-contract.spec.ts` > AI worker contract copy (T-2, NFR-4) > every copied file matches the manifest of the synced worker commit
2. `src/auth/no-qa-tokens.spec.ts` > FR-17 … > the tree > scans the real source tree (a wrong path could pass vacuously)
3. … > the tree > signs no token in server/src
4. … > the tree > reads secrets only in their config file: COGNITO_CLIENT_SECRET (auth), DYNAMODB_SECRET_ACCESS_KEY (dynamodb), …
5. … > the tree > reads CLARISA_API_KEY only in config/catalogs.config.ts …
6. … > the tree > reads SP_ACCESS_API_KEY only in config/sp-access.config.ts … (`config\\sp-access.config.ts` vs `config/sp-access.config.ts`)

Gate for every task: no failing test beyond this list.

## 2. Task Execution History

### T-2: Add the reopen schema and migration — PASS (2026-12-11)

- **Final status:** PASS on attempt 1 · Review: full (conformance Reviewer; overrides b, f apply: stored field + shared table DDL).
- **Requirements covered:** NFR-6; data for FR-4, FR-5, FR-7, FR-8 (design § 5, DD-7, P-5, P-13, P-17).
- **Attempt 1**
  - Files changed: `server/drizzle/0022_reopen_step_one.sql` (new), `server/drizzle/rollback/0022_reopen_step_one.down.sql` (new), `server/drizzle/meta/0022_snapshot.json` (new), `server/drizzle/meta/_journal.json`, `server/src/database/drizzle/schema/{assessment-releases,assessment-audit-events,timeline-audit-events,index,schema.spec}.ts`, new `assessment-relocks.ts`, `timeline-reopens.ts`.
  - Implementer verification: `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot` → lint 0, build 0, `Tests 6 failed | 5101 passed | 9 skipped (5116)`; the 6 are the baseline.
  - Evidence re-run (Leader inline, non-author): same command → lint 0, build 0, `Test Files 2 failed | 151 passed | 2 skipped (155)`, `Tests 6 failed | 5101 passed | 9 skipped (5116)` → **VERIFIED**.
  - Observed reds (mutation applied to the committed SQL, reverted, hash-checked):
    1. `DROP INDEX uq_assessment_releases_assessment` moved above the plain index → `committed migration 0022 (reopen step one) > creates the plain index before the old unique key is dropped (P-17)`: `AssertionError: expected 10 to be less than 9`; `> follows the seven-step order of design 5`: `expected [ +0, 4, 7, 8, 10, 11, 12, 13, …(4) ] to deeply equal [ Array(12) ]`.
    2. `live_key` without `OR superseded_at IS NOT NULL` → `> gives live_key NULL for a release with superseded_at set`: `AssertionError: expected 7 to be null`; `> accepts a cancelled or superseded release plus a live one, and any number of dead rows`: `expected false to be true`; `> declares on the schema the same live_key expression…`: expression mismatch.
  - Reviewer: **PASS** — up script in the § 5 seven-step order, `live_key` STORED expression verbatim, old unique dropped last (P-17 holds: FK at `0009_assessment.sql:109`); down script lists the seven reverse steps with the "SAFE ONLY BEFORE THE FIRST REOPEN" header; the new tables carry every column § 5 and § 7 use; snapshot `prevId` chains to 0020; Disqualifier not triggered (the spec reads the expression and the UNIQUE from the committed SQL and feeds two live rows through it; MySQL's NULL-in-unique behaviour is simulated, gap recorded).
  - runtime events: none.
- **spawns:** implementer 52 calls, 159,035 tokens, ended complete; reviewer 9 calls, 60,414 tokens, ended complete.
- **ADVISORY (4R, recorded only):**
  - RISK: G-2 walk must check on TEST: (a) 0022 applies cleanly; (b) a second live release for one assessment is refused (ER_DUP_ENTRY); (c) a cancelled + a live row is accepted; (d) the down script runs on a copy before any reopen.
  - RISK: migration numbering — when `feat/review-presence` (0021) merges, re-stamp journal `when` strictly increasing and re-chain snapshot `prevId`, or the migrator skips it silently.
  - READABILITY: `ix_` (design § 5) next to `idx_` names; a comment would prevent a later "fix". `liveKeyExpr` IIFE runs `expect` at collection time.
  - RELIABILITY: no `(status, lease_until)` index on `assessment_relocks` for the T-6 claim; fine at ≤ 2,000 rows.
  - RESILIENCE: down-script pre-check SELECTs live only in comments.
- **Decisions made:** migration number 0022 (Leader, pre-flight); journal entry `idx` 21, tag `0022_reopen_step_one`, `when` 1797010271880 (strict maximum, asserted). drizzle-kit's generated SQL was replaced by a hand-written file in the § 5 order. Skills as listed (nestjs-data, nestjs-testing), effort high (DDL + key swap).
- **Issues encountered:** a `prettier --write` on the schema folder rewrote 33 untouched files (line endings); the Implementer restored them.
- **Budget running totals:** tasks 1/10 · production LOC ≈ 292 / ≈ 1,230 · test LOC ≈ 374 / ≈ 1,800 · review rounds 1 / ≈ 16 → within budget.
- **Final verification:** VERIFIED (above).

### T-3: Add the pure reopen rules — PASS (2026-12-11)

- **Attempt 1 — Reviewer FAIL**
  - Files changed: new `server/src/assessment/step-reopen-rules.ts`, new `server/src/assessment/step-reopen-rules.spec.ts`, `server/src/admin-config/timelines/timeline-rules.ts` (6 `export` keywords).
  - Implementer verification: lint 0, build 0, `Tests 6 failed | 5149 passed | 9 skipped` (6 = baseline). Evidence re-run (Leader inline): `Test Files 2 failed | 152 passed | 2 skipped (156)`, `Tests 6 failed | 5149 passed | 9 skipped (5164)` → VERIFIED.
  - First TDD red: 36 failed / 12 passed against a wrong stub. Falsifier (`>= 0`): 3 failed / 45 passed on the closing-minute rows.
  - Reviewer verdict: **FAIL** (verbatim):
    > 1. **Discovered Issue:** The TZ pin runs too late for the data it is meant to cover. `process.env.TZ = 'America/Bogota'` is set in `beforeAll`. But every Date in the minute rows is built in a `describe` body, which vitest runs while collecting tests, before `beforeAll` (`rows` in `describe('endedAfterClose …')`, e.g. `new Date(2026, 10, 6, 17, 59, 0)`; `inClosingMinute`, `oneMinuteLater`, `beforeClose` and the `table` Dates in `describe('classifyCandidate …')`). So these Dates are local times in the machine's own zone. On a Bogota (UTC-5) machine they happen to land on the intended instants. On a UTC CI runner, `17:59:00` local is 18:59 Rome … The `the zone of this spec` test passes everywhere because it builds its Dates inside `it`. It proves the pin works, not that the rows use it.
    > **Violated Rule:** tasks.md T-3 *Disqualifier*; design.md § 11 P-16; pattern `ingestion/load-runner.spec.ts:1451` "The zone is set BEFORE any date of the world is built."
    > **Remediation Suggestion:** Build every row Date after the pin (factories called inside `it`; or set `process.env.TZ` at module top level before any row is built and restore in `afterAll`; or ISO `Z` instants with the Bogota pin kept). Prove it: run the spec under `TZ=UTC` and `TZ=Europe/Rome` and record both green. Re-record the falsifier red under the fixed fixture.
  - ADVISORY: assumption 5 (`keptQaed` only for selected rows) conforms to FR-3 / § 7 *Selection*; assumptions 1, 3, 4, 6 consistent; `readMoment` duplicates `readBoundary`'s `At` branch (`''` → `INVALID` vs `REQUIRED`) — prefer exporting a thin `readAtBoundary`; field paths assume 1-based gapless positions; `Boundary`/`ReadBoundary` exported beyond the named check (types only); the "step 2 closed" matrix shape opens before step 1.
  - Implementer assumptions (carried verbatim from the report): (1) added `checkReopenDates({steps, closesAt, stepTwoOpensAt?, now})` → `FieldIssue[]`; a close in the current minute is accepted. (2) Rome moments read locally with `isRomeMinute`/`isDstHour`. (3) `roundTwo` is a boolean computed by the store (P-20). (4) "Step 2 started" = any later step not `upcoming`; a hold reads `REOPEN_NOT_CLOSED`. (5) `keptQaed` only applies to selected rows. (6) Flat `ReopenCandidate`; T-4 maps store rows into it.
  - runtime events: none.
- **Attempt 2** — effort bumped high → xhigh; fresh Implementer with the verbatim FAIL.
  - Files changed: `server/src/assessment/step-reopen-rules.spec.ts` only (TZ pin moved to module top level before any `describe` body; row instants as ISO `Z` strings; new test `is in force for the instants of the rows`).
  - Implementer verification: spec `Tests 49 passed (49)` under machine zone, `TZ=UTC`, `TZ=Europe/Rome`, `TZ=Asia/Tokyo`; full command lint 0, build 0, `Tests 6 failed | 5150 passed | 9 skipped (5165)` (6 = baseline).
  - Falsifier red (`>= 0`, `TZ=UTC`): `Tests 3 failed | 46 passed (49)` — `endedAfterClose … in the closing minute, first second -> false` / `last second -> false`: `expected true to be false`; `classifyCandidate … an Admin end in the closing minute is excluded`: `expected 'back' to be 'excluded'`. Reverted (rules file line `… oldClosesAt) > 0;`, no BOM — Leader checked).
  - Evidence re-run (Leader inline): spec under `TZ=UTC` → `Tests 49 passed (49)`; full command → lint 0, build 0, `Test Files 2 failed | 152 passed | 2 skipped (156)`, `Tests 6 failed | 5150 passed | 9 skipped (5165)` → **VERIFIED**.
  - Reviewer: **PASS** — the pin now covers the rows; a rule reading the process zone would still fail the "one minute later" rows; falsifier traced to behavioral assertions; 18-cell FR-1 matrix, `BEFORE_TODAY`, FR-3/DD-3/DD-11 rows all present with exact-value assertions; `endedAfterClose` matches design § 7; `timeline-rules.ts` export-only.
  - ADVISORY: `reopenEligibility` with empty `steps` gives `Math.min()` = `Infinity` → `REOPEN_NOT_CLOSED` silently (guard or note that the store always passes ≥ 1 step); the matrix's "step 2 closed" shape is not a real timeline order (add a comment).
  - runtime events: none.
- **Final status:** PASS on attempt 2 · Review: checklist (Reviewer ran: `Review` field is `checklist`, override b — exported symbol).
- **Requirements covered:** FR-1 *Mistaken close* (BUT `BEFORE_TODAY`), *Step 2 already open*; FR-3 *Admin ended after close*, *Not step-1 ends*, *Quality Assessed already in Reporting* (classification).
- **spawns:** implementer 25 calls, 145,651 tokens, ended complete; reviewer 11 calls, 58,989 tokens, ended complete (FAIL); implementer 17 calls, 105,776 tokens, ended complete; reviewer — not reported by host at write time, ended complete (PASS).
- **Decisions made:** skills `nestjs-testing`, `tdd` as listed; effort high → xhigh on attempt 2. Added `checkReopenDates` (date checks are not in § 7's `reopenEligibility` signature); `keptQaed` only for selected rows (Reviewer: conforms to FR-3 / § 7 *Selection*).
- **Forward pointer → T-4:** the store must pass at least one step to `reopenEligibility`, compute `roundTwo` per P-20, and map rows into the flat `ReopenCandidate`.
- **Budget running totals:** tasks 2/10 · production LOC ≈ 484 / ≈ 1,230 · test LOC ≈ 780 / ≈ 1,800 · review rounds 3 / ≈ 16 → within budget.
- **Final verification:** VERIFIED (above).

### T-4: Build the reopen transaction (service and store) — PASS (2026-12-11)

- **Final status:** PASS on attempt 1 · Review: full, **parallel lens reviewers** (effort xhigh + multi-table write): A = reliability + risk, B = resilience + readability + test evidence; both with baseline conformance.
- **Requirements covered:** FR-3 (all scenarios), FR-4 *Close a minute ago*, FR-5 (re-lock row), FR-7 (marker deleted), FR-8 (reopen record, audits, counts), FR-9 *Failure in the middle*, FR-2 *Numbers changed*, NFR-1; NFR-2 deferred to G-2.
- **Attempt 1**
  - Files changed: new `server/src/assessment/step-reopen.service.ts`, `step-reopen.store.ts`, `step-reopen.service.spec.ts` (35 tests), `step-reopen.store.spec.ts` (18, SQL shape via `toSQL()`), `step-reopen.mysql.spec.ts` (skip-gated), new `server/test/support/in-memory-step-reopen.ts`; `server/test/support/in-memory-assessment.ts` (additive: `FakeRelease` gains `'cancelled'`, `reopenId?`, `supersededAt?`). No file of Yeck's touched.
  - Implementer verification: lint 0, build 0, `Test Files 2 failed | 154 passed | 3 skipped (159)`, `Tests 6 failed | 5203 passed | 15 skipped (5224)`.
  - Evidence re-run (Leader inline): identical counts → **VERIFIED**.
  - Falsifier 2 red (fake `hideComments` without the assessment filter): `Tests 5 failed` incl. `hides only the comments of the results that went back: the second timeline keeps its comment visible … AssertionError: expected null not to be null`; `Returned result: its comments are hidden … expected [ Array(121) ] to have a length of 116 but got 121`. Reverted (`cmp` identical). Real SQL pinned in the store spec: `buildHideComments` → `assessment_id in (?, ?)`, params exact.
  - Falsifier 1: **premise wrong** — `chk_result_assessments_finished` (`server/drizzle/0019_round_one_shared_assessment.sql:34`, Leader-confirmed) does not read `finished_as_admin`. The MySQL spec instead asserts the CHECK refuses a revert leaving `ended_by_system` / `finished_at`; dropping `finished_as_admin = 0` is caught at unit level by the store spec's exact params. MySQL spec skips locally.
  - Reviewer A (reliability + risk): **PASS** — § 7 lock order (cycle `FOR SHARE` → timeline `FOR UPDATE` → version → eligibility under lock → selection → assessments `FOR UPDATE` in chunks of 200 → writes → marker last), § 5 writes exact, guarded un-end via derived table (no 1093), selection matches § 7, T-3 rules reused, rollback proof real.
  - Reviewer B (resilience + tests): **PASS**, 0 issues — fixture mixed (not all `returned`), FR-9 rollback real with a control, falsifier-2 pair (fake mutation + SQL-shape pin) sufficient, P-4 confirmed at `release.service.ts:464-469`.
  - runtime events: none.
- **Not Done / Assumptions (verbatim from the Implementer, no owed items):** 1. Falsifier 1 premise is wrong (see above). 2. Reopen row inserted before the batches with zero counts (FK from releases/re-locks); final counts set at the end in the same transaction. 3. `markExecuted` target is the reopen id. 4. Never-opened not-finished results get no assessment audit row (116, not 120). 5. A selected membership ended for a reason other than `returned` is left alone; "round-2 load" = any non-failed load with `round > 1`; `hasLoad` reuses `DrizzleTimelineLoads` (store needs `ADMIN_CONFIG_CLOCK`). 6. One conditional UPDATE per ended membership (DD-12), ~1,600 statements for 2,000 results; NFR-2 for G-2. 7. Added `preview()`; plain `ReopenRefusedError(code)`. 8. MySQL spec uses the close spec's local-host-only guard.
- **spawns:** implementer 77 calls, 312,336 tokens, ended partial (assumptions only, no owed item); reviewer A not reported by host at write time, ended complete; reviewer B 21 calls, 125,959 tokens, ended complete.
- **ADVISORY (both lenses, recorded only):**
  - RISK: `step-reopen.mysql.spec.ts` has no environment where it can run (`step-close.it-guard.ts:14-37` localhost only; org has no local MySQL). Its claims (CHECK accepts the revert, derived-table UPDATE avoids 1093, collision counted) are unproven until G-2. G-2 should include (a) a `returned` result with a sent release and (b) a result taken into another timeline of the cycle before the reopen (`activeElsewhere`, no 500).
  - RELIABILITY/RESILIENCE: `plan()` silently drops a `back` row ended for a reason other than `returned` (not counted, not logged) — add ids-only log or counter.
  - RELIABILITY: selection read before `lockAssessments`, safe only because every writer takes the timeline lock first (P-4) — document in the service.
  - RISK/NFR-2: ~1 statement per ended membership; time it in G-2; fallback is a set-based UPDATE + per-row for collisions.
  - READABILITY: `unendMembership` returns `'active_elsewhere'` also for "not ended `returned`"; `ReopenRefusedError` lives in the service file.
  - TEST QUALITY: Admin end after close (130) lacks a not-finished mark (real *Release as is* is on a marked result); MySQL test "CHECK does not read finished_as_admin" has no `expect`; MySQL tests order-dependent.
  - LOGGING: no `step_reopen_failed` line on failure/refusal.
  - RELIABILITY: with no step 2, `old/newStep2OpensAt` fall back to step 1's close (unreachable for eligible timelines).
- **Spec tensions (to the gate as amendment proposals):** (1) tasks.md T-4 Falsifier 1 names `finished_as_admin`; the CHECK reads `finished_by`/`finished_at`/`ended_by_system`. (2) design § 7 step 7 inserts the reopen row last; the `reopen_id` FKs (§ 5) force it first. (3) design § 5 "one assessment audit row per result moved back" — never-opened results have no assessment (116 of 120). (4) G-2's walk needs the two cases above since no MySQL spec can run.
- **Forward pointers → T-8:** the idempotency replay reader must resolve by **reopen id** (`markExecuted` target), not timeline id; move `ReopenRefusedError` into `assessment.errors.ts` / `common/error-codes.ts` rather than adding a second class; consider a `step_reopen_failed` log line.
- **Decisions made:** skills `nestjs-data`, `nestjs-feature`, `nestjs-testing` as listed; effort xhigh.
- **Budget running totals:** tasks 3/10 · production LOC ≈ 1,781 / ≈ 1,230 (T-4: service 454 + store 843) · test LOC ≈ 3,147 / ≈ 1,800 · review rounds 6 / ≈ 16 (T-4 counted as 2 parallel lens verdicts) → **BUDGET TRIPWIRE EXCEEDED** on production and test LOC at 3 of 10 tasks. Run stopped for Santi (not auto-approved). Cause: the store carries its own queries (Yeck owns `assessment.store.ts`, so nothing was reused from it), the SQL-shape builders, and the selection/lock/batch plumbing of § 7; design § 10.1 sized T-4 well below that.
- **Final verification:** VERIFIED (above).

### Gate after T-4 (2026-12-11) — budget tripwire and spec amendments

- **Budget tripwire:** stopped after T-4 (production ≈ 1,781 / 1,230, test ≈ 3,147 / 1,800). **Santi (2026-12-11): raise the budget and continue** → production ≈ 3,000, test ≈ 5,000, review rounds unchanged ≈ 16. Not auto-approved.
- **Spec amendments approved by Santi (2026-12-11), all four:**
  1. `tasks.md` T-4 Falsifier 1 → leave `finished_at` or `ended_by_system` set (the CHECK at `0019:34` does not read `finished_as_admin`). Backward sweep: `design.md` § 5 row for `result_assessments` said all five resets were "because of" the CHECK → corrected (four for the CHECK, `finished_as_admin` for consistency).
  2. `design.md` § 7 *StepReopenService* steps 5 and 7: the `timeline_reopens` row is inserted with zero counts before the writes (FK), counts set at step 7; idempotency target = reopen id.
  3. `design.md` § 5 enum note: one `reopen` assessment audit row per result moved back **that has a step-1 assessment**; never-opened results are counted in the timeline audit row only.
  4. `tasks.md` G-2 scope: the walk adds (a) a `returned` result with a sent release, (b) a result taken into another timeline of the cycle before the reopen (`activeElsewhere`, no 500), (c) 0022 applied and the down script tried on a copy.
- **Correction Closure sweep:** forward grep of `finished_as_admin = 0`, `1,230`, `1,800` over the spec folder (excluding `execution.md`, which keeps history) → only the amended sites remain; backward grep of `finished_as_admin` in `requirements.md`, `proposal.md`, `judgment.md` → no hits. Next Reviewer brief (T-5) carries these sections as named conformance checks.
- **Context from Yeck (Slack, 2026-12-11 13:03):** `dev` carries ~15 commits in `client/.../review/**` not yet on `staging` (F-051, F-055, F-067, round tabs), and F-064 changed the start of `open()` in `assessment.service.ts` on `dev`. Affects T-7 (`releaseAsIsAt` in `assessment.service.ts`) and T-10 (`review/**`): ask Yeck before each, and expect a merge with `dev`'s versions.

### T-5: Change the release path — PASS (2026-12-11)

- **Attempt 1 — FAIL (both lens Reviewers, same finding)**
  - Files changed: `server/src/assessment/release.service.ts` (+71/-2), `release.store.ts` (+106/-2), `release.service.spec.ts` (+210), `release.store.spec.ts` (+78), `server/test/support/in-memory-assessment.ts` (+102).
  - Implementer verification: lint 0, build 0, `Tests 6 failed | 5216 passed | 15 skipped`. Evidence re-run (Leader inline): `Test Files 2 failed | 154 passed | 3 skipped (159)`, `Tests 6 failed | 5216 passed | 15 skipped (5237)` → VERIFIED.
  - Pre-change reds: 6 failed / 84 passed on unchanged code. Falsifier reds: always-queue-pending → `a cancelled qaed row acked released queues a not_taken re-lock with qaed_in_reporting and tries no intake` red; no `noPendingRelock` → store SQL-shape test `leaves a result with a pending re-lock out of the year list and the due select…` red.
  - Reviewer A (reliability + risk) FAIL, issue 1 (verbatim): "The late-ack audit row is always written with `actorId: null` (`release.service.ts:492-501`). This includes rows the reopen moved back because an Admin ended them after the close. Those had a real finisher (`finished_as_admin = 1`, `finished_by` set), so their `release_sent` row now looks like a system action. The test pins the wrong value (`actorId: null` in the not_qaed case). **Violated Rule:** design.md § 7 *Releases → Ack on a cancelled row*: 'The audit row is `release_sent` with the row's original actor (NULL for a system end), as today.' **Remediation:** recover the original actor under the assessment lock, from the assessment's latest end audit row (`end_quality_assessed` / `end_returned` / `close_*` / `release_as_is`, excluding `reopen`); keep today's rule (NULL for a system end; no row plus a `no_actor` note when the finisher is null and the end was not a system end); add a case for an Admin-ended row — or amend § 7."
  - Reviewer B (resilience + tests) FAIL, issue 1: same clause; adds "the fixture of the not_qaed late-ack test should model the reopen's write (`finishedBy = null`, `endedBySystem = false`) so the test exercises the real post-reopen state; with (a), the fixture should also give the assessment a person actor before the reopen."
  - ADVISORY (A): **RISK (high)** a late ack lost to a failed ack transaction is never healed — a `cancelled` row is never due, so it can stay cancelled while Reporting released it, with no re-lock (the state FR-4's BUT forbids) until the next close → **design gap, to Santi at the gate**. S→X lock upgrade on `timeline_reopens` (`queueRelock` FK shared lock then `clearSettled` exclusive) — call `clearSettled` first; T-6 settle must take timeline shared → reopen row. Ordering gap before a re-lock exists (R2 claimed while cancelled R1 in flight) — T-6's `superseded` rule should also treat a re-lock whose result has a later `sent` release as superseded. Ordering falsifier met only by the SQL-shape regex — add a skip-gated MySQL case. No rollback test for late-ack writes.
  - ADVISORY (B): `qaed` late ack leaves a reopen unsettled forever unless T-6 settles any reopen with `settled_at` NULL and no `pending` re-lock; silent `continue` on cancelled with NULL `reopen_id` (add a `late_ack_dropped` warn); fake `settleCancelled` undo resets to `null` instead of prior values; `ackCancelled` return shape; `QAED_IN_REPORTING` declared after use; unique (`reopen_id`, `timeline_result_id`) duplicate would roll back the ack batch (no path found).
  - Leader adjudication: the finding is in scope (deviation from an approved § 7 clause). Remediation (a) chosen — keeps the approved design, no spec amendment needed.
  - Forward pointers → T-6 (from both): settle any reopen with `settled_at` NULL and no `pending` re-lock; same lock order (timeline shared → reopen row); `superseded` also when the result has a later `sent` release.
  - runtime events: none.
- **Attempt 2** — effort ceiling: held xhigh (T2 `sonnet` at its ceiling; Reviewer stays `opus`, distinct); fresh Implementer with both FAIL reports verbatim.
  - Files changed (whole task vs HEAD): `release.store.ts` +157/-2, `release.service.ts` +111/-2, `release.service.spec.ts` +339, `release.store.spec.ts` +96, `test/support/in-memory-assessment.ts` +120/-1.
  - Fix: `ReleaseWriteStore.lastEndActor(assessmentId)` under the assessment lock (`… action in END_AUDIT_ACTIONS order by created_at desc, id desc limit 1`; `end_quality_assessed`, `end_returned`, `end_escalated`, `close_quality_assessed`, `close_returned`, `release_as_is`; `reopen` excluded). `lateActor` mirrors today's ack (`release.service.ts:536-551`): `finishedBy` → person; `endedBySystem` → NULL; else last end row (NULL actor → NULL; none → no audit row + `no_actor` note). Fixture `reopened()` models the reopen's write. [advisory-grade] done: `clearSettled` before `queueRelock`; `late_ack_dropped` warn.
  - Implementer verification: lint 0, build 0, `Tests 6 failed | 5221 passed | 15 skipped`. Falsifier: hard-coded `actorId: null` → not_qaed person test (`-"actorId": 77 / +"actorId": null`) and qaed test (88) red; reverted.
  - Evidence re-run (Leader inline): `Test Files 2 failed | 154 passed | 3 skipped (159)`, `Tests 6 failed | 5221 passed | 15 skipped (5242)` → **VERIFIED**.
  - Reviewer A (reliability + risk): **PASS** — rule matches § 7 and today's ack; every end writes one audit row with the `finished_by` actor (`assessment.service.ts:463-468`); ordering consistent under the lock; new order removes the S→X upgrade.
  - Reviewer B (resilience + tests): **PASS** — fixture models the post-reopen state; actor tests behavioural (the `reopen` row by 4444 doubles as a falsifier for including `reopen`); NFR-7 additions only.
  - ADVISORY: "original actor" approximated if the assessment is ended again before a delayed ack (filter end rows older than the latest `reopen` row); fake `lastEndActor` ignores `at`; overlapping ack batches can still deadlock on the shared reopen row (1213 retry covers; clear settled for sorted distinct `reopen_id`s before the loop); an uncommitted late-ack re-lock is invisible to a concurrent claim under READ COMMITTED (DD-14 best-effort in that window → T-6); refusal on a cancelled row logs nothing; `settleCancelled`-false branch untested; `clearSettled` locks even when already NULL.
  - runtime events: none.
- **Final status:** PASS on attempt 2 · Review: full, parallel lens (A reliability + risk, B resilience + tests), both attempts.
- **Requirements covered:** FR-4 *Release in flight*, FR-5 (ordering), FR-7 *Second close* (no cancelled release sent), NFR-1, N-1.
- **spawns:** implementer 62 calls, 166,975 tokens, ended partial (assumptions); reviewer B 14 calls, 64,525 tokens, ended complete (FAIL); reviewer A 16 calls, 78,267 tokens, ended complete (FAIL); implementer 40 calls, 134,200 tokens, ended complete; reviewer B 13 calls, 66,995 tokens, ended complete (PASS); reviewer A not reported by host at write time, ended complete (PASS).
- **Forward pointers → T-6:** (1) settle any reopen with `settled_at` NULL and no `pending` re-lock (a `qaed` late ack clears `settled_*`); (2) take locks timeline shared → reopen row, as the late ack now does; (3) `superseded` also when the result has a later `sent` release; check the re-lock/ordering before the send too (an uncommitted late-ack re-lock is invisible to a concurrent claim); (4) the lost-late-ack gap — Santi chose option A on 2026-12-11; the Leader proposed the safe variant A' (queue a re-lock for every cancelled release that was already attempted, + new premise P-22 for Reporting) — **awaiting Santi's approval before T-6**.
- **Decisions made:** effort ceiling held xhigh on attempt 2 (T2 `sonnet` at ceiling; Reviewer `opus`, distinct). Remediation (a), no spec amendment.
- **Budget running totals:** tasks 4/10 · production LOC ≈ 2,049 / ≈ 3,000 · test LOC ≈ 3,702 / ≈ 5,000 · review rounds 10 / ≈ 16 (parallel lens verdicts counted one each) → within the raised LOC budget; review rounds on track to pass 16 (6 tasks left).
- **Final verification:** VERIFIED (above).

### Gate after T-5 (2026-12-11) — lost late ack: option A'

- Santi chose option A (repair the lost late ack). The Leader showed the literal re-send was unsafe (re-sending a release that never landed would publish what the reopen cancelled) and proposed A': a `pending` re-lock for every release the reopen cancels that was already attempted (`attempts > 0`, not `refused`). **Santi approved A' (2026-12-11)** after asking whether it blocks QA (answer: no; only a ≤ 15 min wait of that result's next release and possible noise in the "not locked again" list).
- Spec edits: `design.md` § 7 new bullet *A late ack that never landed*; § 11 new row **P-22** (`UNVERIFIED`, Medium; fallback option B as accepted risk), count 22 → 23; `tasks.md` G-1 gains P-22 (Reporting question + one TEST intake), Verification/Done when → five rows; T-6 depends on P-14a **and P-22**, scope and tests gain the lost-late-ack re-lock and the late ack tolerating an existing re-lock.
- **Run state:** T-1..T-5 done. T-6 waits for G-1 (P-14a TEST call and P-22). T-7..T-10 depend on T-6. No eligible task.

### Gate before T-7 (2026-12-14) — order amendment

- **Santi (product owner, owns `server/`), 2026-12-14:** T-7 and T-8 run now, before T-6 and before G-1 (the Reporting TEST checks for P-14a and P-22 are still owed). T-7 depends on T-5 (was T-6); T-8 depends on T-7. New rule in `tasks.md`: the branch is **not merged to `dev` until T-6 is done** (otherwise reopen works in qatest with no re-lock to Reporting).
- Santi authorizes T-7 to touch `server/src/assessment/assessment.service.ts` (`releaseAsIsAt` re-check). Yeck has unmerged work in that file on other branches: the change stays inside `releaseAsIsAt` and its comment.
- Spec edits: `tasks.md` dependency graph + amendment paragraph; T-7 *Depends on* and its *Scope* line on `assessment.service.ts`. No requirement or design meaning changed.
- Forward pointers recorded against T-6 at T-5 stay with T-6 (none target T-7 or T-8).

### T-7: Stop the close walk on a reopened step, guard its marker, re-check *Release as is* — PASS (2026-12-14)

- **Attempt 1 — PASS**
  - Skills: nestjs-testing + `tdd` (Leader-added: race rule, test-first pays). Effort: high (race path on the production close job).
  - Files changed: `server/src/assessment/step-close.service.ts` +26/-4, `step-close.store.ts` +30/-8, `assessment.service.ts` +14/-2 (only `releaseAsIsAt` and its JSDoc), `test/support/in-memory-step-close.ts` +14/-1, `step-close.service.spec.ts` +204, `assessment-ends.service.spec.ts` +23, `step-close.store.spec.ts` +17/-1.
  - Change: `closeMembership` re-checks step 1 from `lockTimelineShared`'s steps (`compareMinutes(nowInRome(at), closesAt) <= 0` → `step_open`, same boundary as the due list); `closeTimeline` breaks the walk with no marker, `step_open` not counted; `buildRecordClose` is one `INSERT IGNORE … SELECT … FROM timeline_steps WHERE … closes_at < nowInRome(at)`; `releaseAsIsAt` re-reads the not-finished mark (`store.findMembership`) after the assessment lock, cleared → `ASSESSMENT_NOT_UNFINISHED`; "never cleared" comment fixed.
  - Red run (pre-change): flip test `AssertionError: expected [ 'quality_assessed', …(2) ] to deeply equal [ 'quality_assessed', 'pending', …(1) ]`; release-as-is test `Error: expected a refusal` (the release succeeded). Second-close, reopened-twice and marker tests already passed before the change.
  - Falsifiers (post-change, restored): re-check removed → flip test red at `step-close.service.spec.ts:1148` (three `quality_assessed`); `recordClose` unconditional → `expected 'recorded' not to be 'recorded'` at `:1290` and store SQL test `expected 'insert ignore into …' to contain '\`timeline_steps\`.\`closes_at\` < ?'`.
  - Implementer verification: lint 0, build 0, `Tests 6 failed | 5227 passed | 15 skipped`; e2e 52 files / 1592 tests green. Consumer suites (step-close service/store/sweeper, assessment-ends, journey e2e) green.
  - Evidence re-run (Leader inline): lint 0, build 0, `Test Files 2 failed | 154 passed | 3 skipped (159)`, `Tests 6 failed | 5227 passed | 15 skipped (5248)` (the 6 baseline failures), e2e `Test Files 52 passed (52)`, `Tests 1592 passed (1592)` → **VERIFIED**.
  - Reviewer (checklist, full): **PASS** — matches § 7 *Close walk re-check* / *releaseAsIs re-check*, DD-13, FR-7, FR-9, N-3; `assessment.service.ts` change inside `releaseAsIsAt` only. Verified: INSERT…SELECT column order (drizzle `insert().select()` checks it), same boundary minute, `releaseAsIsAt` holds the timeline FOR SHARE from before the re-read while the reopen takes it FOR UPDATE (`step-reopen.store.ts:490-500`), disqualifier not hit (fake lock reads fresh steps each call, test asserts 2 locks).
  - ADVISORY: (1) RISK — the guarded INSERT…SELECT and the pool re-read are proven only by SQL text and the fake; suggest a G-2 item: after each close one `timeline_step_jobs` close row and no `marker_failed` log line. (2) When a reopen commits between the last membership and the marker, the NFR-5 line says `marker: existing` (should read `not_reached`). (3) The re-read uses a second pool connection while the unit-of-work holds one (Admin-only path, low risk); reading on the transaction connection would be tighter — deferred to keep out of Yeck's file. (4) A `closes_at` edit that moves step 1 later also stops the walk with `step_open` (correct); the comment names only a reopen.
  - runtime events: none.
- **Not Done / Assumptions (Implementer, verbatim summary):** changed the pinned params assertion in `step-close.store.spec.ts` (`params.slice(0, 5)`), the only existing assertion touched (NFR-7 allows the new outcome); the new SQL has not run on real MySQL (`step-close.mysql.spec.ts` gate / G-2); a reopen-blocked `recordClose` logs `existing`; the re-read is a pool read after the assessment lock because `LockedAssessment` carries no mark and changing it would edit `assessment.store.ts` (outside scope); the in-memory release fake still enforces one release row per assessment, so the tests mark reopened rows `cancelled`; Prettier `--check` flags all 7 files (CRLF worktree), nothing reformatted, lint clean. No owed item, no blocker → not a continuation.
- **Final status:** PASS on attempt 1 · Review: full (checklist).
- **Requirements covered:** FR-9 *Close and reopen at the same time* (walk stops, no marker), FR-7 *Second close* / *Reopened twice*, N-3.
- **spawns:** implementer 68 calls, 180,607 tokens, ended partial (assumptions only); reviewer 20 calls, 71,183 tokens, ended complete (PASS).
- **Decisions made:** `tdd` added to the skill set (race rule). Advisory (1) carried to G-2 as a suggestion for Santi, not added to the spec.
- **Budget running totals:** tasks 5/10 · production LOC ≈ 2,119 / ≈ 3,000 · test LOC ≈ 3,960 / ≈ 5,000 · review rounds 11 / ≈ 16.
- **Final verification:** VERIFIED (above).

### T-8: Expose the reopen API (preview, reopen, latest) with errors and idempotency — PASS (2026-12-14)

- **Attempt 1 — PASS**
  - Skills: nestjs-feature, api-design-principles, nestjs-testing. Effort: medium.
  - Files changed: new `server/src/assessment/step-reopen.controller.ts` (250), `dto/reopen-step-one.dto.ts` (45), `step-reopen.module.ts` (66), `server/test/step-reopen.e2e-spec.ts` (527, 38 tests); modified `step-reopen.service.ts` +42/-1 (`latest()`, `recorded()`, `ReopenSummary`), `step-reopen.store.ts` +92/-3 (`findReopen`, `findLatestReopen`; `StepReopenStore` extends `StepReopenReads`), `assessment.errors.ts` +19, `common/error-codes.ts` +15, `app.module.ts` +2, `admin-config/timelines/timelines.module.ts` +2 (`exports: [TimelinesService]`), `test/support/admin-config-app.ts` +8/-5 (optional `extend(builder)`), `test/support/in-memory-step-reopen.ts` +56/-2.
  - Red run (greenfield): `StepReopenModule` out of `AppModule` → `Tests 38 failed (38)`, `Error: expected 200 "OK", got 404 "Not Found"`.
  - Falsifier as written (class-level permission removed) → `Tests 17 failed | 21 passed (38)`, `AssertionError: expected 403 to be 200` — red only on Admin rows (the global guard denies by default). Leader-requested stronger falsifier (resume by message): `ADMIN_ACCESS` → `ASSESSOR_ACCESS` → `Tests 9 failed | 29 passed (38)`, "FR-1, NFR-4: Admin only > preview: ASSESSOR gets 403 AUTH_PERMISSION_DENIED and nothing is read or written" `AssertionError: expected 200 to be 403`; restored → 38 passed.
  - Implementer verification: lint clean, build ok, unit `6 failed | 5230 passed | 15 skipped`, e2e 53 files / 1630 tests green. Consumers: `error-codes.spec.ts` (pins only the `ASSESSMENT_` prefix) and `openapi.e2e-spec.ts` green.
  - Evidence re-run (Leader inline): lint 0, build 0, `Test Files 2 failed | 154 passed | 3 skipped (159)`, `Tests 6 failed | 5230 passed | 15 skipped (5251)` (baseline 6), e2e `Test Files 53 passed (53)`, `Tests 1630 passed (1630)` → **VERIFIED**.
  - Reviewer (checklist): **PASS** — routes, bodies, codes and shapes match design § 6; § 7 *Errors*/*Observability*; P-18, P-19; FR-1, FR-2, FR-8, NFR-4, NFR-5. 38 e2e = 18 role×route 403 + 3×401 + 3×404 + 2 preview + 8 reopen + 3 latest + 1 log. Disqualifier not hit (`extend` swaps only the two step-reopen stores; real global guard). Deviations judged: separate module acceptable (one `IDEMPOTENCY_REPLAY_READER` per module, `idempotency.interceptor.ts:155`; AssessmentModule's answers a comment id); `latest` read acceptable (read-only, `reopen()` unchanged, § 6 bullet 2 exact); 200 on POST follows the action-POST convention (`/cycles/:id/activate`).
  - ADVISORY: (1) the e2e cannot show that the POST's `timeline` carries the new `closesAt` and bumped `version` (split admin/assessment fake worlds) — T-9 needs that `version`; add a shared-world or MySQL check. (2) crash-window replay (`recorded()` + `timelines.get`) untested; the replay answers the timeline as it is now (same as the timeline edit). (3) `BEFORE_TODAY` comes back on field `steps[0].closesAt`, not the body key `closesAt` — T-9 must map it. (4) OpenAPI: `settledCounts` and `notRelocked` items have no `required` list. (5) if `timelines.get` fails after commit, the request is 5xx with the key `executed`; confirm the interceptor does not free an executed key.
  - runtime events: none.
- **Not Done / Assumptions (Implementer, summary):** separate `StepReopenModule` + `TimelinesService` export + test-support `extend` hook, outside the listed files; split e2e worlds (POST `timeline` and PATCH come from the admin world); the PATCH-still-`LOCKED` test runs with the reopen refused `REOPEN_STEP_TWO_STARTED` (matches FR-1 *Step 2 already open*); crash-window replay not tested; re-lock rows stay `pending` until T-6 (the not-taken case in `latest` is planted); OpenAPI response schemas inline; no unit spec for the new store reads; CRLF kept on `app.module.ts`/`timelines.module.ts`. No owed item, no blocker.
- **Final status:** PASS on attempt 1 · Review: checklist.
- **Requirements covered:** FR-1 *Not an Admin* / *Step 2 already open*, FR-2 *Preview*, FR-8 *Summary*, NFR-4, NFR-5.
- **spawns:** implementer 67 calls, 217,313 tokens (incl. falsifier resume), ended complete; reviewer 20 calls, 87,595 tokens, ended complete (PASS).
- **Decisions made:** (1) Leader adjudication: the new `step-reopen.module.ts` and the 2-line `TimelinesService` export are the task's "Module registration" under the one-reader constraint; reported to Santi for an after-the-fact OK (revertible, local commit). (2) Execute-time spec edit: `tasks.md` T-8 *Falsifier* amended with the stronger mutation (no meaning change).
- **Contract for T-9 (Yeck):** see the Reviewer PASS above and the report to Santi; error field path `steps[0].closesAt` for `BEFORE_TODAY`.
- **Budget running totals:** tasks 6/10 · production LOC ≈ 2,652 / ≈ 3,000 · test LOC ≈ 4,551 / ≈ 5,000 · review rounds 12 / ≈ 16.
- **Final verification:** VERIFIED (above).

### 2026-12-14 · Santi's decisions after T-8

- **T-8 module registration — accepted.** Santi accepts the separate `StepReopenModule`, the 2-line `TimelinesService` export and the `admin-config-app.ts` `extend` hook (Leader adjudication above). No revert.
- **G-1 test candidates on Reporting TEST** (prepared for Santi's Postman calls; answers still owed):
  - P-14a: result code 10220 (Reporting id 12688), `returned` in QA timeline 58 *Full Test with Cami*, SUBMITTED and unlocked on prtest. Its description was edited on prtest on 2026-12-14 (appended "Edited for QA reopen test (F-060).", saved as draft, still SUBMITTED) so the intake answer can show `changed: true`.
  - P-22: result code 9130 (Reporting id 11598), `pending` in QA timeline 55 *Round-1 second assessment test* (closes 2026-12-14 23:59 Rome), In QA on prtest ("Under QA review" note shown to admins).

### Gate before T-6 (2026-12-14) — projected budget overrun, stopped before the first spawn

- **G-1:** P-14a and P-22 verified on Reporting TEST (Santi, 2026-12-14, `design.md` § 11, `d8b410be`); `tasks.md` G-1 set to `[~]` with that note (`ee6327cb`). Q-2, N-2, P-15, P-16 still owed (Low), before G-2. Santi's decision: T-6 may start.
- **Budget check before spawning (Leader):** remaining after T-8 — production ≈ 348 LOC (2,652 / 3,000), test ≈ 449 LOC (4,551 / 5,000), review rounds ≈ 4 (12 / 16), with T-6, T-9 and T-10 still open (T-10 has a server view branch too).
- **Projection for T-6** (scope: `relock.service.ts` + `relock.store.ts` with claim/lease/back-off, batches ≤ 50 with the pause, `superseded`, `changes_checked_at` retry with `details` diff and `recordReportingChanges`, `settled_counts`, the lost-late-ack re-lock (A'), the T-5 late-ack tolerance, the sweeper call; 8 test groups incl. a 2,000-row pacing simulation). The nearest exemplar, the release outbox, is `release.service.ts` 688 + `release.store.ts` 626 production and `release.service.spec.ts` 2,053 + `release.store.spec.ts` 383 test. A lean re-lock outbox at roughly half that shape is ≈ 550–750 production LOC and ≈ 800–1,100 test LOC, plus 1–2 review rounds (full review, a new outbox with retries and an external call).
- **Result:** T-6 alone would take production to ≈ 3,200–3,400 / 3,000 and test to ≈ 5,350–5,650 / 5,000, before T-9 and T-10. Per the caller's brief ("if T-6 would exceed the budget … STOP and report") and the Budget Tripwire, the run stops for Santi. **Not auto-approved.** No Implementer spawned; no code changed. T-6 stays `[ ]`.
- **Options for Santi:** (A) raise the budget again (suggested: production ≈ 4,000, test ≈ 6,500, review rounds ≈ 20, covering T-6, T-9, T-10) and run T-6 as scoped; (B) keep the budget and split T-6 (e.g. T-6a re-lock dispatch + settle + sweeper; T-6b field-change check and the lost-late-ack re-lock) — a spec change, each part still over the remaining test budget; (C) descope part of T-6 to a later spec — a product decision (FR-6 or A' would ship later).
- **Santi, 2026-12-14: option (A).** Budget raised to production ≈ 4,000 LOC, test ≈ 6,500 LOC, review rounds ≈ 20 (covers T-6, T-9, T-10); recorded in `design.md` § 10.1 and the `tasks.md` header. Not auto-approved — Santi's decision. T-6 runs as written.
- **Reporting TEST cleanup after the G-1 test (Santi, 2026-12-14):** result code 10220 (id 12688) released again with `POST /api/qa/results/release` `{phase_year: 2026, items: [{result_id: 12688, outcome: "not_qaed"}]}` → `released: [{result_id: 12688, result_code: 10220, outcome: "not_qaed"}]`, `not_released: []`, so QA timeline 58 and prtest agree again.
