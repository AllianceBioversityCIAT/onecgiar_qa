# Archive Summary — Live field visibility

## 1. Document Control

| Field | Value |
|---|---|
| Spec | Live field visibility (F-005) |
| Branch | `fix/F-005-live-field-visibility` |
| Archived by | `/akili-archive` on `docs/archive-done-specs-2026-12-15` (reconciliation against `main` `e27e415c`) |

## 2. Original Spec Path

`docs/specs/bugfix/live-field-visibility/`

## 3. Archive Date

2026-12-15

## 4. Final Status

**Delivered; in production.** T-1 `[x]` (PASS 2026-11-24). T-2 (front copy, Yeck) stays `[ ]` but was **delivered outside the triad loop** (`cc5fb682`; `fields-publish-confirm.ts:78` on `main`). The shipped sentence differs from the T-2 text: it is the combined F-005 + F-012 copy ("…Hidden / View only changes reach all"), because `bugfix/latest-config-for-unstarted` widened the rule the next day.

## 5. Requirements Delivered

| Req | What | Evidence |
|---|---|---|
| R-1 | Latest Hidden / View only laid over the kept version | `live-visibility.spec.ts` (9 cases), F-005 service tests |
| R-2 | Assessed on either side, Core and AI input stay as kept | same |
| R-3, R-4 | Writes, contract and schema unchanged | disqualifier check, T-1 |
| AC6 | Publish dialog copy | `cc5fb682` |

## 6. Files Changed Summary

New `server/src/admin-config/field-config/live-visibility.ts`; `field-config.module.ts`, `field-config.service.ts` (`latestVersionItems`), `assessment.service.ts` (`configOf`); test fakes; NFR-2 budgets; `server/src/admin-config/AGENTS.md`; client `fields-publish-confirm.ts`.

## 7. Test Evidence Summary

T-1: unit 4273 passed / 6 skipped, e2e 1337 passed, lint 0, build ok; falsifier checked. No `test-report.md` — absence accepted.

## 8. Validation Summary

No `validation-report.md` — absence accepted (Lite bug spec, approved by the back lead 2026-11-24).

## 9. Accepted Warnings Or Follow-Ups

| # | Item | Status |
|---|---|---|
| 1 | View reads two more statements (D4) | accepted in design |
| 2 | T-2 checkbox left `[ ]` | accepted; delivered by `cc5fb682` |

## 10. Historical Notes

- F-012 (`bugfix/latest-config-for-unstarted`) amended this spec on 2026-11-24.
