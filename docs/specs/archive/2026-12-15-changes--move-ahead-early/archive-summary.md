# Archive Summary — Move groups of results ahead to step 3 early

## 1. Document Control

| Field | Value |
|---|---|
| Spec | Move groups of results ahead to step 3 early (`MAE-R-*`) |
| Branch | `feat/move-ahead-early` (from `origin/staging` `a5045fd2`) |
| On dev | `17391048` (2026-12-14) |
| In production | yes — every SPEC-tagged commit is in `main` (verified by the Leader, 2026-12-15) |
| Archived by | Leader session, `/akili-archive` (batch archive on `docs/archive-done-specs-2026-12-15`) |

## 2. Original Spec Path

`docs/specs/changes/move-ahead-early/`

## 3. Archive Date

2026-12-15

## 4. Final Status

**Delivered to production.** All 8 tasks are `[x]`, each with a Reviewer PASS (T-5, T-7 and the T-8 record on attempt 2). The qatest walk on timeline 58 passed with recorded gaps. There is no `test-report.md` or `validation-report.md`: Santi accepted their absence ("archiva todo lo que necesites", 2026-12-15) because the change is in production and was verified by the qatest walk recorded in `execution.md`.

## 5. Requirements Delivered

| Req | What | Evidence |
|---|---|---|
| MAE-R-1 | Readiness matrix per program × result type | T-2 unit + e2e; walk steps 1, 5 |
| MAE-R-2 | Move chosen ready cells early (early load) | T-3, T-4; walk steps 2–3 (load 50) |
| MAE-R-3 | The Lead works on moved results now (write + withdraw) | T-5; walk step 6 (real Lead, 10214) |
| MAE-R-4 | TPB window on moved results (Q3 = yes) | T-5 unit (`scope-moved-early.spec.ts`); not walked |
| MAE-R-5 | Program side: unmoved cells still respond, moved read-only | T-5 e2e; walk steps 4, 8 |
| MAE-R-6 | The normal step-3 load still works after an early one | T-4 unit; qatest check after 16 Dec |
| MAE-R-7 | Early moves visible in the load history | T-4; walk step 3 |
| MAE-R-8 / NFR-1 | Nothing else changes | T-6 (amended: schema-shape pins may change) |
| MAE-R-9 | `front-contract.md` for Yeck | T-7 |

## 6. Files Changed Summary

| Area | Files |
|---|---|
| Migration | `server/drizzle/0023_move_ahead_early.sql` (renumbered from 0022), snapshot, rollback, journal |
| Schema | `timeline_loads.early_cells`, `timeline_results.moved_early_at` |
| Ingestion | `early-readiness.ts` (new), `load-runner.ts`, `loads.{store,unit-of-work,service,controller}.ts`, `models/load.model.ts` |
| Assessment | `writeDecision` / withdraw window on moved memberships (`role-steps.ts`, `scope.ts`, `assessment.{store,service}.ts`, `worklist.{store,service}.ts`) |
| Tests | new early specs (runner, sweep, list, scope, SP e2e); schema-shape pins amended |
| Docs | the spec folder incl. `front-contract.md` |

≈ 6,630 LOC against a budget raised twice by Santi (~800 → ~5,000 → ~7,000).

## 7. Test Evidence Summary

| Gate | Result |
|---|---|
| build / lint | PASS / 0 errors (1 staging warning) |
| unit | branch 5403 passed, dev 5536 passed; 6 Windows-only baseline failures |
| e2e | 1665 passed |
| `drizzle-kit generate` | no schema changes after each re-chain |
| qatest walk (timeline 58) | steps 1–6 and 8 PASS; MAE-R-4 and MAE-R-6 not walked |

## 8. Validation Summary

No `validation-report.md` (absence accepted by Santi, see § 4). 13 Reviewer verdicts, 3 FAILs, each fixed on attempt 2.

## 9. Accepted Warnings Or Follow-Ups

| # | Item | Owner |
|---|---|---|
| 1 | MAE-R-6 on qatest after 16 Dec: run the step-3 load on timeline 58; 10214 keeps one round-2 membership | Santi (qatest) |
| 2 | MAE-R-4 TPB walk on a moved, escalated result | Santi, when a TPB is assigned |
| 3 | 4R advisories: `movedEarlyAt` can precede `createdAt` by seconds; duplicated `cellKey`; a candidate dropped by the feed is silent | candidates for a later fix spec |
| 4 | Module guides `ingestion/AGENTS.md`, `assessment/AGENTS.md` and TRD § 5.1 not synced | pending items in `docs/specs/kaizen/changes--move-ahead-early.md` (apply on `staging`) |
| 5 | Persona drift check not run (`node` not on PATH) | see the `.agents/` item in `changes--round-one-shared-assessment.md` |

## 10. Historical Notes

- Migration renumbered 0022 → 0023 because `0022_reopen_step_one` was already on `dev` and applied on TEST. Agreed order: presence (0021) → move-ahead-early (0023) → reopen (regenerated later).
- Two spec tensions were amended at gates: "no test edited" vs schema-shape pins (T-1), and the pinned sweep predicate DD-9 changes (T-4).
- A second Leader session opened on the same checkout during the staging merge and was stopped; the spec docs were checked clean.
- The follow-up spec `changes/move-ahead-early-step-two` extends this move to step 2.

## 11. Diagrams

The spec has no `diagrams/` folder and fills no baseline diagram slot. Nothing is stale.
