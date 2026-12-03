# Quick Changes Log

One-line record of trivial, fast-tracked changes made with `/akili-quick`.

| Date | Change | Files | Verification | Commit |
|---|---|---|---|---|
| 2026-12-01 | quick/assessors-result-types-asterisk — show the required asterisk on Result types in the assessor drawer (invite/edit) for Assessor and Lead assessor | client/src/app/pages/workspace/assessors/assessor-drawer.html | `npx ng build` pass | [SPEC:quick/assessors-result-types-asterisk] |
| 2026-12-03 | quick/lint-empty-functions — clear the 3 `@typescript-eslint/no-empty-function` errors (comment inside the server no-op and the two test session fakes; no behavior change) | client/src/app/core/navigation/page-load-recovery.ts, page-load-recovery.spec.ts | `npx ng lint` 0 errors; spec 18/18; `npx ng build` pass | [SPEC:quick/lint-empty-functions] |
