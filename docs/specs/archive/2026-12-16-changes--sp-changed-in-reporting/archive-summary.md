# SP view: "changed in Reporting" per field (QA-21) — archive summary

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/sp-changed-in-reporting` |
| Archive Path | `docs/specs/archive/2026-12-16-changes--sp-changed-in-reporting/` |
| Archive Date | 2026-12-16 |
| Branch | `docs/archive-sp-view-specs` (spec branch; integration branch `staging`) |
| Final Status | **Delivered; the data walk is pending.** In `main` through PR #24 (`376ead6c`), including the boot fix `3594263a`. The live detection could not be walked on qatest. Santi accepted it for staging on the strength of the unit and e2e tests |

## 2. Outcome

The SP result view gains an optional `changedInReporting { detectedAt, value?, labels? }`. It appears on each assessed field where the program accepted a comment, once QA sees that the field's value in Reporting differs from the load snapshot.

The rule is the same as P2-3917 AC6:
- While the result is writable, QA makes one live `details` call to Reporting.
- The first time a field is seen changed, its date is stored in `reporting_field_changes` (insert-ignore, so the first date stays).
- The current value is shown but never stored.

No migration and no change in Reporting.

## 3. Requirements Delivered

| ID | What | Status |
|---|---|---|
| CIR-R-1, R-4, NFR-1, NFR-4 | Detects the change when the program opens the result, for accepted fields only, with one call. Keeps the first date. Cuts the labels to the field's own control lists | Delivered; unit and e2e tests |
| CIR-R-2, R-3, NFR-2 | No live read outside the window. A Reporting failure never fails the view. The log carries ids only | Delivered; unit and e2e tests |
| CIR-R-5, R-6 | Uses the round-1 membership only. Shows the marker only on fields that are accepted (and assessed) at read time | Delivered; unit tests |
| CIR-NFR-3 | The key is optional; OpenAPI model added | Delivered |

## 4. Files Changed

| Area | Files |
|---|---|
| Service | `sp-view/sp-view.service.ts` (new `reportingChangesOf`; `writable` now computed earlier in `result()`) |
| Models | `sp-view/models/sp-view.model.ts`, `models/reporting-change.model.ts` (new, boot fix), `models/assessment.model.ts` (re-export) |
| Tests | `sp-view.service.spec.ts`, `test/sp-changed-in-reporting.e2e-spec.ts` (new), `models/models-import-cycle.spec.ts` (new guard) |
| Docs | `front-contract.md` |

## 5. Test Evidence

There is no `test-report.md`; Santi accepted that. `execution.md` records:
- the red runs;
- five falsifiers on T-1;
- the Reviewer's PASS on T-1 and T-2.

For the boot fix, the `ReferenceError` from `import('./dist/app.module.js')` was reproduced before the fix and is gone after it. The guard spec turns red without the fix.

## 6. Validation Summary

There is no `validation-report.md`; Santi accepted that.

**An escaped defect.** T-2's model import created an ESM import cycle, and the server crashed at boot on dev (deploys 196-199). QA TEST was down for about an hour on 2026-12-15. Unit and e2e tests were green, because the test harness does not reproduce the boot order.

## 7. Accepted Warnings and Follow-Ups

| Item | Owner |
|---|---|
| The data walk, once a programs step is open: accept a comment, edit the field in Reporting, open the result twice | Santi / QA team |
| A field Reporting no longer sends counts as changed, with no `value` (the same as AC6) | Accepted |
| Front: add `SpField.changedInReporting?` and use it in `pendingUpdate` | Yeck |
| A boot import check in the gate | Kaizen pending item (this spec) |

## 8. Historical Notes

- The branch comes from `staging` and does not depend on reopen-step-one. It reuses `changedFields`, `reportingNowOf` and the store ports, and leaves `assessment.service.ts` untouched.
- On dev and staging, `writable` is combined with `programsAnswerableFor` from move-ahead-early-step-two.
