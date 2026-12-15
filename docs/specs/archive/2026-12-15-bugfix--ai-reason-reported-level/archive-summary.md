# Archive Summary — AI reason dialog reads the Reporting option id as the reported level

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-reason-reported-level` |
| Archive Path | `docs/specs/archive/2026-12-15-bugfix--ai-reason-reported-level/` |
| Archive Date | 2026-12-15 |
| Branch | `docs/archive-done-specs-2026-12-15` (spec branch; integration branch `staging`) |
| Final Status | **Delivered** (hotfix) — in `main`; then **superseded** by `bugfix/ai-reason-level-number`, also in `main` |

## 2. Outcome

Reviewers could not validate IRL / IUL: the Review page read Reporting's option id (e.g. `16`) as the level, opened the reason dialog, and the save failed at `@Max(9)`. The hotfix stopped reading an id as a level: a field with labels gives no level, so no reason is asked.

## 3. Requirements Delivered

| ID | What | Evidence |
|---|---|---|
| FR-1 | An option id is never read as the reported level | unit (captured 8565 fixture); G-2 qatest |
| FR-2 | No readable level → no reason asked | unit |
| NFR-1, NFR-2 | Client only, builds | suites |

## 4. Files Changed

| Area | Files |
|---|---|
| client | `review/ai/ai-reason.ts` (`reportedLevelOf`), `review/ai/review-ai-hook.ts` (one call site), their specs |
| docs | `docs/ideas.md` (J-10 follow-up: the AI worker should expose the level) |

About 103 LOC against ~60 (accepted by Santi).

## 5. Test Evidence

| Check | Result |
|---|---|
| T-1 / T-2 red runs and falsifiers | Quoted in `execution.md` |
| Reviewers | T-1 PASS (checklist) · T-2 PASS (full) |
| Client suite | 1497 passed / 1 skipped; build green |
| G-2 qatest | PASS (2026-12-04): 10207 IRL validated with no dialog, no events POST |

No `test-report.md` and no `validation-report.md` — absence accepted by Santi (2026-12-15, "archiva todo lo que necesites"; delivered to production).

## 6. Validation Summary

No formal validation run. Two Reviewer PASS verdicts with Leader re-runs, G-2 PASS on qatest.

## 7. Accepted Warnings And Follow-Ups

| # | Item | Outcome |
|---|---|---|
| 1 | The hotfix turned off the reason ask for labelled IRL / IUL | **Closed** by `bugfix/ai-reason-level-number` (PRMS `*_number` keys) |
| 2 | LOC ~103 vs ~60 | Accepted |

## 8. Historical Notes

- **Pivot at G-1 (T-1 step 1):** P-1 was false — IRL labels carry a name, not a 0–9 level. Santi chose "Solo hotfix" (2026-12-04). The gate ran before any code, so the pivot cost no rework.
- New fact on TEST: IRL option ids 11, 13, 16, 17 map to names, never to the level.
- TEST data left: Reporting results 10206 / 10207, QA batch "G-2 AI reason check test" (timeline 53).

## 9. Constitution Sync And Diagrams

- Guide sync / factual sweep / TRD: nothing owed. CodeGraph: absent. Diagrams: none.
