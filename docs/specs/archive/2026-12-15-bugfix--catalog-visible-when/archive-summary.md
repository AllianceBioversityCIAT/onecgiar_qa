# Archive Summary — Reporting's visible_when in the assessment view (F-015)

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/catalog-visible-when` |
| Archive Path | `docs/specs/archive/2026-12-15-bugfix--catalog-visible-when/` |
| Archive Date | 2026-12-15 |
| Branch | `docs/archive-done-specs-2026-12-15` (spec branch; integration branch `staging`) |
| Depth | Bug Mode · Lite (proposal, design, tasks, execution; no `requirements.md` — accepted) |
| Final Status | **Delivered** — in `main` (production). Code check 2026-12-15: `server/src/admin-config/field-config/visible-when.ts` exists in `origin/main` and `assessment-view.ts` imports `isVisible` |

## 2. Outcome

An Impact Area component now shows only when its score is Principal (3). The catalog's `visible_when` is parsed and applied in the assessment view (Review and SP view). Unknown conditions read as none; missing values fail open; core Assessed fields and the ToC group are never hidden.

## 3. Requirements Delivered

| Acceptance criterion (proposal) | Evidence |
|---|---|
| 1. Component shown only under score 3 (loose `"3"` = `3`) | `assessment-view.spec.ts` |
| 2. Fails open on a missing or non-scalar value | `visible-when.spec.ts` |
| 3. Unknown operator reads as none, catalog never refused | `field-config-catalog.spec.ts` |
| 4. Core Assessed and ToC never hidden | `assessment-view.spec.ts` |
| 5. No write path, API contract or migration change | Disqualifier, T-1 |

## 4. Files Changed

`field-config-catalog.ts` (`CatalogField.visibleWhen`, `conditionOf`), new `field-config/visible-when.ts` (`isVisible`), `assessment/assessment-view.ts` (`fieldOf`), and their specs.

## 5. Test Evidence

| Check | Result |
|---|---|
| Falsifier | Check disabled → the F-015 view test red; restored, green |
| Suites | unit 4289 / 6 skipped · e2e 1337 · lint 0 · build ok |

No `test-report.md` and no `validation-report.md` — absence accepted by Santi (2026-12-15, "archiva todo lo que necesites"; delivered to production).

## 6. Validation Summary

No formal validation run. T-1 PASS with its falsifier; code confirmed in `main`.

## 7. Accepted Warnings And Follow-Ups

| # | Item | Owner |
|---|---|---|
| 1 | Subfield `visible_when` inside list entries (evidence `*_related` flags) | Out of scope — front, F-022 |
| 2 | `visible-when.ts` is not listed in the module guide | kaizen P1 (guide-sync) |

## 8. Historical Notes

- Branch `fix/F-015-visible-when` was cut from `staging-center` (`e82e7ed`), a branch retired on 2026-12-03.
- `isVisible` is now also read for `required_when` (`assessment-view.ts`, later work).

## 9. Constitution Sync And Diagrams

- One guide line owed (P1, pending). Factual sweep / TRD: nothing. CodeGraph: absent. Diagrams: none.
