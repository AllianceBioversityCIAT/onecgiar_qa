# Quick Changes Log

One-line record of trivial, fast-tracked changes made with `/akili-quick`.

| Date | Change | Files | Verification | Commit |
|---|---|---|---|---|
| 2026-12-01 | quick/assessors-result-types-asterisk — show the required asterisk on Result types in the assessor drawer (invite/edit) for Assessor and Lead assessor | client/src/app/pages/workspace/assessors/assessor-drawer.html | `npx ng build` pass | [SPEC:quick/assessors-result-types-asterisk] |
| 2026-12-03 | quick/lint-empty-functions — clear the 3 `@typescript-eslint/no-empty-function` errors (comment inside the server no-op and the two test session fakes; no behavior change) | client/src/app/core/navigation/page-load-recovery.ts, page-load-recovery.spec.ts | `npx ng lint` 0 errors; spec 18/18; `npx ng build` pass | [SPEC:quick/lint-empty-functions] |
| 2026-12-10 | quick/ai-inaccessible-evidence-message — AI card headline "No accessible document to be validated with AI" for `no_readable_evidence` and `private_link` (the worker sends `no_readable_evidence` for private SharePoint links), action-oriented reason lines; other codes unchanged | client/src/app/pages/workspace/review/ai/ai-chip.vm.ts, ai-chip.vm.spec.ts | AI specs 109/109; `ng build` pass | [SPEC:quick/ai-inaccessible-evidence-message] |
| 2026-12-19 | quick/review-status-tooltips (R1-4) — tooltips on the section dots/counts ("N fields in this section still need your review") and on the amber "Not approved" / "Not reviewed in round 1" marks; narrow section select reads "N fields need review" | client/src/app/pages/workspace/review/review-aside.ts, review-aside.html, review-aside.spec.ts, review-state-chips.ts | review specs 1433/1433 | [SPEC:quick/review-status-tooltips] |
| 2026-12-19 | quick/review-status-tooltips (R2-6) — ⓘ next to the Lead round-2 choices explains Agree with the program / Escalate to TPB / Not implemented (outside the decision group; spec button helpers skip it) | client/src/app/pages/workspace/review/review-lead-thread.ts, review-lead-thread.html, review-view.spec.ts, review-view.not-implemented.spec.ts | review specs 1433/1433 | [SPEC:quick/review-status-tooltips] |
