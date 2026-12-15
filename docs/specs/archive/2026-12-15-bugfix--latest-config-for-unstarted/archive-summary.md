# Archive Summary — Latest field config for results nobody started

## 1. Document Control

| Field | Value |
|---|---|
| Spec | Latest field config for results nobody started (F-012) |
| Branch | `fix/F-012-latest-config-for-unstarted` |
| Archived by | `/akili-archive` on `docs/archive-done-specs-2026-12-15` (reconciliation against `main` `e27e415c`) |

## 2. Original Spec Path

`docs/specs/bugfix/latest-config-for-unstarted/`

## 3. Archive Date

2026-12-15

## 4. Final Status

**Delivered; in production.** T-1 `[x]` (PASS 2026-11-24). T-2 (front copy, Yeck) stays `[ ]` but was **delivered outside the triad loop** (`cc5fb682`; `client/src/app/pages/workspace/fields/fields-publish-confirm.ts:78` on `main`). See `execution.md` § Archive Reconciliation.

## 5. Requirements Delivered

| Req | What | Evidence |
|---|---|---|
| R-1 | No assessment row → the cycle's latest version, in the view and the first write | `currentFor`; F-012 service and comment tests |
| R-2 | With a row → pinned version + F-005 overlay | F-005 pinned-row test |
| R-3 | Scope, errors, contract and schema unchanged | disqualifier check, T-1 |
| AC5 | Publish dialog copy | `cc5fb682` |

## 6. Files Changed Summary

`field-config.module.ts` (port), `field-config.service.ts` (`currentFor`), `assessment.service.ts` (`effectiveConfig`, `configOf`), test fakes, `server/src/admin-config/AGENTS.md`; client `fields-publish-confirm.ts`.

## 7. Test Evidence Summary

T-1: unit 4278 passed / 6 skipped, e2e 1337 passed, lint 0, build ok; falsifier checked. No `test-report.md` — absence accepted.

## 8. Validation Summary

No `validation-report.md` — absence accepted (Lite bug spec, approved by the back lead 2026-11-24).

## 9. Accepted Warnings Or Follow-Ups

| # | Item | Status |
|---|---|---|
| 1 | AI jobs queued at load keep the timeline's version (proposal § Known limit) | accepted, nothing breaks |
| 2 | T-2 checkbox left `[ ]` | accepted; delivered by `cc5fb682` |

## 10. Historical Notes

- Amends `bugfix/live-field-visibility`: the "never gains Assessed" rule holds for pinned assessments only. Both front copy tasks were served by one sentence in `cc5fb682`.
