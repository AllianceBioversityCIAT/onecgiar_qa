# Archive Summary — Open in Reporting from the review page

## 1. Document Control

| Field | Value |
|---|---|
| Spec | Open the result in Reporting from the review page |
| Branch | `feat/review-open-in-reporting` |
| Archived by | `/akili-archive` on `docs/archive-done-specs-2026-12-15` (reconciliation against `main` `e27e415c`) |

## 2. Original Spec Path

`docs/specs/changes/review-open-in-reporting/`

## 3. Archive Date

2026-12-15

## 4. Final Status

**Delivered; in production.** T-1, T-2 `[x]`. T-3 keeps `[~]`: Reviewer PASS, merged in `e4e8f424`, link at `review-view.html:211`. **Manual check never fully recorded — accepted by Santi 2026-12-15; code in production.** Owed: desktop, Tab focus and new-tab checks with screenshots (phone width was checked on qatest). The link was walked again on qatest in `bugfix/open-in-reporting-ipsr` (`57e47513`, archived as `docs/specs/archive/2026-12-15-bugfix--open-in-reporting-ipsr/`).

## 5. Requirements Delivered

| Req | What | Evidence |
|---|---|---|
| FR-1 | The review page links to the result in Reporting | T-3, `review-view.spec.ts`, `review-view.judge.spec.ts` |
| FR-2 | The assessment view carries `reportingUrl` | T-1, T-2 |
| NFR-1 | Older server: no link, no error | T-2 |
| NFR-2 | Accessible link ("opens in a new tab") | T-3; focus ring part of the owed manual check |

## 6. Files Changed Summary

Server: assessment view header `reportingUrl` (from `SP_REPORTING_RESULT_URL`). Client: contract, header view model, `review-view.html` (+ specs). 192 LOC vs ~110 planned (accepted by Santi at the tripwire).

## 7. Test Evidence Summary

Client 1292 passed / 1 skipped (Leader re-run). No `test-report.md` — absence accepted.

## 8. Validation Summary

No `validation-report.md` — absence accepted. Judgment day: APPROVED, no severe finding. Every task passed review at attempt 1.

## 9. Accepted Warnings Or Follow-Ups

| # | Item | Status |
|---|---|---|
| 1 | T-3 manual desktop / focus / new-tab check | owed, accepted |
| 2 | P-8 falsified: multi-version results need `?phase=` | solved by `changes/cycle-reporting-phase` (archived 2026-12-02) |
| 3 | Persona drift (`akili doctor --agents --fix`) | pending item in the kaizen entry |

## 10. Historical Notes

- `SP_REPORTING_RESULT_URL` already existed on TEST and PROD (Cris, 2026-12-02).
