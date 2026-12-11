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
