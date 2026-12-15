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
