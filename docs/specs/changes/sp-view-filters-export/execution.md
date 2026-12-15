# SP view: center filter and program comments export — Execution

## Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/sp-view-filters-export` |
| Branch / worktree | `feat/sp-view-filters-export` · `D:\PRMS\onecgiar_qa-sp` |
| Approval Mode | gated |
| Leader | Opus (this session) · Implementer `akili-implementer` · Reviewer `akili-reviewer` (Step 8E wrappers) |
| Started | 2026-12-15 |
| Budget (design § 12) | 6 tasks · ~470 prod LOC · ~540 test LOC · 7 review rounds |

## Task Execution History

### T-1 — Migration 0028 and the lead center at load · PASS · 2026-12-15

| Field | Value |
|---|---|
| Final status | PASS (attempt 1) |
| Commit | `54f5a029` |
| Requirements | SVF-R-4 (New load, incl. the label cut; No lead center), SVF-NFR-3, SVF-NFR-5 |
| Files changed | `server/src/database/drizzle/schema/timeline-results.ts`, `server/drizzle/0028_sp_lead_center.sql`, `server/drizzle/meta/0028_snapshot.json`, `server/drizzle/meta/_journal.json`, `server/drizzle/rollback/0028_sp_lead_center.down.sql`, `server/src/ingestion/load-rules.ts`, `load-runner.ts`, `loads.unit-of-work.ts`, `loads.store.ts`, `server/test/support/in-memory-loads.ts`; specs `load-rules.spec.ts`, `load-runner.spec.ts`, `loads.unit-of-work.spec.ts`, `schema.spec.ts` |
| Journal | 0028 `when` = 1797350142272. `origin/dev` max re-read by the Implementer = 1797332916103 (`0025_move_ahead_early_step_two`). Re-read it again before the dev merge (0027 is coming) |
| Red run | `leadCenterOf` stubbed to null → 9 red at the assertion, e.g. `expected { leadCenterId: null, …(1) } to deeply equal { leadCenterId: 'CENTER-02', …(1) }` |
| Falsifiers | (1) read `contributors.centers` → 9 red, the same assertion on the `'CENTER-02'` row. (2) drop `leadCenterReadAt` → 2 red, `expected null to be an instance of ClockDate` (incl. the "no lead center" row). Both reverted |
| Implementer verification | lint exit 0 (1 pre-existing warning `schema.spec.ts:3844`) · build 0 · unit 5505 passed / 7 failed · e2e 1673 passed / 0 failed. The 7 unit failures are pre-existing or environmental: `ai-contract.spec.ts` 1, `no-qa-tokens.spec.ts` 5 (Windows paths), both failing with the change stashed; the `schema.spec.ts` 0019 backfill fails with `No such built-in module: node:sqlite` (Node 20 here) |
| Evidence re-run (Leader inline) | VERIFIED. `pnpm build` exit 0. The 4 touched spec files: 706 passed, 1 failed (the same `node:sqlite` 0019 test) |
| Reviewer | `akili-reviewer`, lens checklist: **PASS**. The existing spec edits only extend expectations; the spread reaches the insert; no `client/` or `ai-enqueue` change |
| Spawns | Implementer: 57 calls, 178,278 tokens, ended complete · Reviewer: not reported by host |
| ADVISORY | RELIABILITY: design § 7.1 said a >32-character code is "counted in the load log"; the code does not log it. RISK: re-read dev's journal before the merge. READABILITY: 3 formatting-only hunks in specs; the 32 limit counts UTF-16 units (CLARISA codes are ASCII) |
| Decisions | Execute-time spec edit: `design.md` § 7.1, the ">32 counted in the load log" clause removed (CLARISA `center_id` is varchar(15), so the case is defensive only). It does not change SVF-R-4. It is carried as a named conformance check into T-2's Reviewer brief |
| Running totals | Tasks 1/6 · prod LOC ~90 (budget 470) · review rounds 1/7 |

### T-2 — Backfill the lead center of results loaded before 0028 · PASS · 2026-12-15

| Field | Value |
|---|---|
| Final status | PASS (attempt 2) |
| Commits | `535905ab` (feature) · `e96387da` (attempt-2 fix) |
| Requirements | SVF-R-5 (Backfill; second start; no overwrite; no block or fail), SVF-NFR-4 |
| Files changed | `server/src/assessment/lead-center-backfill.ts` (new), `lead-center-backfill.spec.ts` (new), `assessment.module.ts`, `assessment.module.spec.ts`, `server/test/support/without-title-backfill.ts`, `server/test/AGENTS.md` |
| Red run | Stub `run()` returning zero counts → 6 failed / 4 passed, e.g. `expected { scanned: +0, filled: +0, …(2) } to deeply equal { scanned: 4, filled: 1, …(2) }`. The `toSQL()` and page-throws tests passed on the stub, as expected |
| Falsifiers | (1) `get(resultCode, row.snapshotSk)` without `snapshotKeyOf` → 3 red, `filled: +0` instead of 1. (2) update without `AND lead_center_read_at IS NULL` → 2 red, `expected 'IITA' to be 'WON'` plus the `toSQL()` assertion. (3) a thrown read marks the row read → 1 red, `expected <date> to be null`. All reverted |
| Implementer verification | Attempt 1: lint 0 (1 pre-existing warning), build 0, unit 5516 passed / 7 known failures (ai-contract 1, no-qa-tokens 5, schema 0019 `node:sqlite` 1), e2e 1673 passed (covers the 17 `withoutTitleBackfill` callers). Attempt 2: lint 0, build 0, touched specs 14 passed, e2e 1673 passed |
| Evidence re-run (Leader inline) | Attempt 1: VERIFIED, build exit 0, the 2 touched specs 14 passed. Attempt 2: VERIFIED, `lead-center-backfill.spec.ts` 10 passed, and the old event name is gone |
| Reviewer attempt 1 | **FAIL**, one issue: the completion log event was `assessment_lead_center_backfill`, but design § 7.5 names it `lead_center_backfill`. Named conformance check § 7.1 (as amended at T-1): passed, because the backfill reuses `leadCenterOf` and logs no code. The "load won" case counted as `empty` was accepted (title-backfill precedent) |
| Reviewer attempt 2 | **PASS**. The issue is resolved, the 3 advisories are applied (a single error line on update failure, JSDoc order, `test/AGENTS.md`), no regression |
| ADVISORY | RELIABILITY: `toContain('lead_center_backfill')` would also match `_read_failed`; pin `"event":"lead_center_backfill"` exactly if the test is edited again. RESILIENCE: watch the `failed` count on qatest after deploy, because failed rows are re-read on every start |
| Spawns | Implementer: 32 + 3 calls, 122,000 tokens · Reviewer: 16 calls, 53,152 tokens (+ re-review) |
| Decisions | Estimate overrun: ~170 code lines (~220 with wiring and comments) against ~120. The overrun comes from the title-backfill template plus the `failed` path; there is no scope creep |
| Running totals | Tasks 2/6 · prod LOC ~310 (budget 470) · review rounds 3/7 |
