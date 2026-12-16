# Archive Summary — Show Auto-validated results in Results

## 1. Document Control

| Field | Value |
|---|---|
| Spec | Show Auto-validated results in Results (F-010) |
| Branch | `fix/F-010-show-auto-validated` |
| Archived by | `/akili-archive` on `docs/archive-done-specs-2026-12-15` (reconciliation against `main` `e27e415c`) |

## 2. Original Spec Path

`docs/specs/bugfix/show-auto-validated/`

## 3. Archive Date

2026-12-15

## 4. Final Status

**Delivered; in production.** T-1 `[x]` PASS 2026-11-24 (`worklist.model.ts:218` `autoValidated`; merged to `staging` in `9d92e48a`). T-2 (front, optional) was **delivered outside the triad loop** (`c7b05c5f`, `e03a5777`; `assessment.models.ts:196`). The spec had no `execution.md`; one was created at archive with the reconciliation table.

## 5. Requirements Delivered

| Req | What | Evidence |
|---|---|---|
| AC1, AC2 | Auto-validated listed by default; a status filter without it leaves them out | `worklist.service.spec.ts` F-010 |
| AC3 | Counters ignore filters; additive `autoValidated` | unit + e2e counter shapes |
| AC4 | Additive contract only; front shows "incl. N auto-validated" | `c7b05c5f`, `e03a5777` |

## 6. Files Changed Summary

Server `worklist.service.ts`, `worklist.store.ts`, `worklist.controller.ts`, `models/worklist.model.ts` + specs; client `assessment.models.ts`, results view total.

## 7. Test Evidence Summary

T-1: unit 4278 / 6 skipped, e2e 1337, lint 0, build ok; falsifier checked (`design.md` § Tests). No `test-report.md` — absence accepted.

## 8. Validation Summary

No `validation-report.md` — absence accepted (Lite bug spec, approved by the back lead 2026-11-24).

## 9. Accepted Warnings Or Follow-Ups

None.

## 10. Historical Notes

- Amends `assessment/step-1-assessment` FR-4 (Auto-validated hidden by default) and FR-7 counters.
