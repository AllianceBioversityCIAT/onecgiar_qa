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
