# Archive Summary — Move groups of results ahead to step 2 early

## 1. Document Control

| Field | Value |
|---|---|
| Spec | Move groups of results ahead to step 2 early (`MAS-R-*`) |
| Branch | `feat/move-ahead-early-step-two` |
| On staging | `f683e083` (2026-12-15, Yeck's OK) |
| Archived by | Leader session, `/akili-archive` |

## 2. Original Spec Path

`docs/specs/changes/move-ahead-early-step-two/`

## 3. Archive Date

2026-12-15

## 4. Final Status

**Delivered.** It is on `staging` and on `dev` (qatest). All 10 tasks are `[x]`. The validation is PASS with 4 WARN and 0 FAIL. The front is Yeck's `feat/cycle-move-ahead-step-two` (build #184).

## 5. Requirements Delivered

| Req | What | Evidence |
|---|---|---|
| MAS-R-1 | Step-1 readiness matrix per program × result type | unit + e2e; qatest run 1 |
| MAS-R-2 | Move ready cells to step 2: atomic, idempotent, re-checked under lock | unit + e2e; qatest runs 1–2 |
| MAS-R-3 | Moved results read-only for assessors (withdraw included) | unit + e2e; qatest run 1 |
| MAS-R-4 | The program sees and answers moved results before step 2 opens | unit + e2e; qatest run 2 |
| MAS-R-5 | Unmoved results untouched; their comments are hidden from the program | unit + e2e; qatest runs 1–2 |
| MAS-R-6 | A moved cell chains to step 3, one step at a time | unit + e2e; qatest run 3 |
| MAS-R-7 | Move history (who, when, cells, counts) | e2e |
| MAS-R-8 | Nothing else changes without a move | 3 regression suites |
| MAS-R-9 | `front-contract.md` for Yeck | contract; front built from it |
| MAS-NFR-1..3 | Compatibility, integrity, auditability | suites |
| MAS-NFR-4 | Performance | query-count pin; latency not timed (WARN) |

## 6. Files Changed Summary

| Area | Files |
|---|---|
| Migration | `server/drizzle/0025_move_ahead_early_step_two.sql`, `meta/0025_snapshot.json`, `rollback/0025_*.down.sql`, journal (chained after 0024 at the staging merge) |
| Schema | `schema/step-two-moves.ts` (new), `timeline-results.ts` (2 columns), `index.ts` |
| Assessment | `step-two-readiness.ts`, `step-two-move.{service,store,controller,unit-of-work}.ts`, DTO and models (new); `step-close.service.ts` (shared end); `assessment.{store,service}.ts`; `role-steps.ts`, `scope.ts`, `qa-status.ts`, `worklist.*`, `sp-view/*`, `moved-to-step-two.ts` |
| Ingestion | `early-readiness.ts`, `loads.{store,service,unit-of-work}.ts` |
| Errors | `common/error-codes.ts` (`EARLY_STEP_NOT_ASSESSORS`, `EARLY_NO_PROGRAMS_STEP`) |
| Tests | 22 new spec/e2e files; 12 existing specs changed only in schema-shape pins |
| Docs | the spec folder incl. `front-contract.md`, `execution.md`, `validation-report.md` |

The diff is about 14,100 lines (≈6,300 tests). That is over the ~6,000 LOC budget; Santi accepted the overrun at the T-6 tripwire.

## 7. Test Evidence Summary

| Gate | Result (staging merge, 2026-12-15) |
|---|---|
| build / lint | PASS / PASS (known warning only) |
| `drizzle-kit check` / generate | clean / no schema changes |
| tsc over specs | per-file parity with staging (49) |
| unit | Windows baseline only (6) |
| e2e | green |
| qatest walk | runs 1–3, timeline 57: every UI-reachable step PASS |

## 8. Validation Summary

`validation-report.md` is **PASS with 4 WARN, 0 FAIL**, 13 of 13 requirements PASS. Author ≠ auditor holds only in part (same model family; every task had an independent Reviewer PASS).

## 9. Accepted Warnings Or Follow-Ups

| # | Item | Owner |
|---|---|---|
| 1 | MAS-NFR-4: time the readiness GET on a ~500-result timeline | Santi (qatest) |
| 2 | Check in Reporting (prtest) that 10187 and 10185 show the QA outcome as at a normal close | Santi |
| 3 | Module guides `assessment/AGENTS.md`, `ingestion/AGENTS.md` not synced | pending items in `docs/specs/kaizen/changes--move-ahead-early-step-two.md` (apply on `staging`) |
| 4 | P-24: a step-1 reopen must exclude moved results | reopen session, T-11, at reopen's staging step |
| 5 | 4R advisories (readiness 500 on a missing field-config row, stamp-mismatch 500 without a log, pre-lock clock) | candidates for a later fix spec |

## 10. Historical Notes

- The migration number changed from 0024 to 0025 (QA-11 took 0024). It was re-chained twice: once on `dev`, and once at the staging merge with journal `when` set to the merge time.
- The coordinator decided the MAS-R-4 clarification amendment (after LRM-R-5) and P-24 on Santi's behalf.
- Walk step 8's expectation ("unmoved not listed") was the Leader's error and was corrected: the SP list already showed every row before this spec (P2-3911), with 0 comments.
- The staging merge tree is identical to the tested branch head `8685d473`.

## 11. Diagrams

The spec has no `diagrams/` folder and fills no baseline diagram slot. Nothing is stale.
