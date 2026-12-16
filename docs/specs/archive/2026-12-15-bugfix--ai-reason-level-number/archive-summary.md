# Archive Summary — IRL / IUL reason check reads the level number (ITSM-1833)

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-reason-level-number` |
| Archive Path | `docs/specs/archive/2026-12-15-bugfix--ai-reason-level-number/` |
| Archive Date | 2026-12-15 |
| Branch | `docs/archive-done-specs-2026-12-15` (spec branch; integration branch `staging`) |
| Final Status | **Delivered** — in `main` (production), verified by the Leader 2026-12-15 |

## 2. Outcome

The "reported level is 2+ above the AI" reason dialog now compares the AI level with the PRMS level number (`*_number` snapshot keys, catalog ≥ 2026.40), never with the CLARISA option id. The server checks the reason and records `shown` against the same snapshot number. Supersedes the `bugfix/ai-reason-reported-level` hotfix.

## 3. Requirements Delivered

| ID | What | Evidence |
|---|---|---|
| FR-1 | Reported level = PRMS level number (IRL, IUL) | unit + G-1 (10208 `reportedLevel` 7, 10209 `reportedLevel` 5) |
| FR-2 | No level number → no comparison | unit (reader, client) |
| FR-3 | Server checks the reason against the same number | unit + e2e; G-1 follow-up with a real assessor: 204 |
| FR-4 | Usage `shown` records the real reported level | unit; **qatest DB read not done** (W-1) |
| NFR-1..4 | Contract untouched, builds, single read | suites |

## 4. Files Changed

| Area | Files |
|---|---|
| server | `ai-suggestions/ai-config.ts` (`AI_LEVEL_NUMBER_KEYS`, `reportedLevelFrom`), `assessment/assessment-view.ts`, `models/assessment.model.ts`, `assessment.service.ts` (`snapshotValuesFor`), `ai-suggestions-rules.ts` (`checkAboveAi`), `ai-suggestions.service.ts` |
| client | `core/api/assessment.models.ts`, `review/ai/ai-reason.ts` (`reportedLevelOf` reads only the server member) |
| tests | `ai-config.spec.ts`, `assessment-view.spec.ts`, `sp-view.service.spec.ts`, `sp-csv.spec.ts`, rules spec, new `ai-suggestions.service.spec.ts`, `ai-suggestions.e2e-spec.ts`, client `ai-reason`, `review-ai-hook`, `review-view` specs |

## 5. Test Evidence

| Check | Result |
|---|---|
| Red runs + falsifiers | Quoted per task in `execution.md` (T-1 3, T-2 3, T-3 2 falsifiers) |
| Reviewers | T-1 PASS (+1 continuation, CSV pin) · T-2 PASS · T-3 PASS |
| Suites | server unit 4681 / 6 known Windows-only failures · e2e 1471 · client 1500 / 1 skipped |
| G-1 qatest | **PARTIAL PASS** (2026-12-07): FR-1, FR-2, FR-3 pass; FR-4 owed |

No `test-report.md` and no `validation-report.md` — absence accepted by Santi (2026-12-15, "archiva todo lo que necesites"; delivered to production).

## 6. Validation Summary

No formal validation run. Evidence: three Reviewer PASS verdicts with Leader re-runs (`VERIFIED`), G-1 partial pass on qatest, and the code in `main`.

## 7. Accepted Warnings And Follow-Ups

| # | Item | Owner |
|---|---|---|
| W-1 | **G-1 PARTIAL PASS (2026-12-07), accepted:** FR-4 (`shown` row carries `reportedLevel` 7) needs a DB read on TEST (`ai_suggestion_usage`, suggestion `12f64b89…`) | Santi (optional DB check) |
| W-2 | IUL 2+-above scenario not run on qatest (10209 had no AI suggestion) | covered by unit tests; accepted |
| W-3 | Test LOC ~645 vs ~260 (×2.5) — tripwire accepted 2026-12-06 | kaizen P1 |
| W-4 | Advisory: a transient DynamoDB error is logged as `snapshot_missing` and leaves a null `shown` row (P-15) | candidate for a later fix |

## 8. Historical Notes

- G-1 surfaced a pre-existing gap: an Admin acting as Assessor got 403 on the reason save. It became `bugfix/ai-events-acting-admin`.
- The acting Admin could not run FR-3, so a real assessor account was assigned to timeline 54 (access needs a `timeline_users` row, not only the type grant).
- TEST data left: results 10208 / 10209 on Reporting TEST, QA batch "G-1 AI level number test" (timeline 54).

## 9. Constitution Sync And Diagrams

- Guide sync / factual sweep / TRD: nothing owed. CodeGraph: absent. Diagrams: none.
