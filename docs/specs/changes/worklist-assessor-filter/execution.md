# Worklist filter by assessor (F-095 back) — Execution

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/worklist-assessor-filter` |
| Branch | `feat/worklist-assessor-filter` (worktree `D:\PRMS\onecgiar_qa-f095`) |
| Approval Mode | gated (Santi: spec "si"; LOC overrun and dev → qatest → staging "si sigue", 2026-12-15) |

## T-1: Server — `assessedBy` filter and `assessors` option — PASS

- **Attempts:** 1 · Implementer → Reviewer.
- **Files:** `dto/worklist.query.ts`, `worklist.controller.ts`, `worklist.service.ts`, `worklist.store.ts`, `models/worklist.model.ts`, `test/support/in-memory-assessment.ts`; specs `worklist.store.spec.ts`, `worklist.service.spec.ts`, `test/assessment-worklist.e2e-spec.ts`; mechanical `assessorIds: []` in three store specs.
- **Red run (observed):**
  - Store: `expected 'select …' to contain 'CASE WHEN `timeline_results`.`entry_r…'` and `store.buildRoundOneAssessorsQuery is not a function`.
  - e2e: `expected 400 to be 200` (unknown query field).
- **Falsifiers (on finished code, restored):**
  - Round 2 reading reviewers: the C cases go red.
  - Filter on `countByStatus`: `× the counters ignore the filter`.
  - `findAssessors` without scope: `expected [ { id: 9, nickname: 'Amy' }, …(2) ] to deeply equal [ { id: 9, nickname: 'Amy' } ]`.
- **Evidence re-run (Leader):** vitest `src/assessment/worklist` 174 passed; e2e `assessment-worklist` 70 passed; `nest build` OK → **VERIFIED**. Re-run after the advisory edits: same.
- **Reviewer:** **PASS**.
  - Spec fix applied: WAF-NFR-2 amended to three extra statements, because the scope needs the load check.
  - Advisories applied: the in-memory store counts 2 statements; the JSDoc of `options` is updated.
  - Advisories not applied: no e2e null-nickname sort (the service spec covers it); deleted-user edge (FK, none).
- **Notes:** the SQL renders `EXISTS ((select …))`, the same pattern already live in `latestInScope`. Real MySQL behavior is checked on the qatest walk.

## T-2: `front-contract.md` — PASS (REVIEW_SKIPPED, skip-eligible)

- The example is copied from the e2e assertion `test/assessment-worklist.e2e-spec.ts:798-801`; its keys and types match `WorklistAssessorModel`.

## Totals vs budget

Tasks 2/2 · LOC ~545 (494 server + contract) vs ~350; the overrun is mostly tests and was accepted by Santi · review rounds 1/2.
