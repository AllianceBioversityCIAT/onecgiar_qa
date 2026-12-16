# Kaizen Entry — changes/sp-changed-in-reporting

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/sp-changed-in-reporting` |
| Date | 2026-12-16 |
| Branch | docs/archive-sp-view-specs (a spec branch; the apply-capable branch is `staging`) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 3 (T-3's data walk is still open) | tasks.md |
| Reviewer FAIL rework attempts | 0 | execution.md |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 | execution.md |
| Budget tripwire | 1 (prod ~130 against ~90 planned) | execution.md, T-2 running totals |
| Runtime events | 1 provider-limit death (T-1 Implementer, before any edit), recovered at rung 3 | execution.md, T-1 |
| PRODUCT_BUGs | — (no test-report.md) | — |
| Judgment-day severe findings | — (not run; Santi chose to execute directly) | — |
| Validation FAIL / WARN | — (no validation-report.md). The data walk could not be done on qatest | execution.md, boot fix and walk |
| Tasks closed under `REVIEW_WAIVED` | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` | 0 | execution.md |
| Escaped defects | **1, severe.** An ESM import cycle: `sp-view.model.ts` ↔ `assessment.model.ts`. The server failed to boot on dev (deploys 196-199) and QA TEST was down for about 1 h. Unit (5518), e2e (1701) and the Reviewer were all green | execution.md, boot fix and walk |

## Lessons

### KZ-changes--sp-changed-in-reporting-1

| Field | Value |
|---|---|
| Lesson | When a change adds or moves an import between model/DTO files (decorated classes), the gate must load the built app module (`pnpm build` then `node -e "import('./dist/app.module.js')"`). Vitest's transform and the e2e harness do not reproduce the ESM boot order. So a decorator that reads a class from an import cycle passes every test and crashes only at real boot |
| Root cause | The defect-class gate table in requirements § 8 has no row for "the server does not boot". Every listed gate (unit, e2e, openapi) runs through Vitest, which evaluates modules in a different order from Node ESM |
| Evidence | execution.md, boot fix and walk (`ReferenceError: Cannot access 'AssessmentReportingChangeModel' before initialization`, reproduced on `310338ed`+`417cf78e` and gone after `3594263a`). requirements.md § 8 (no boot row) |
| Severity | High |
| Target | Product + Methodology |
| Standardized In | AGENTS.md (Verification commands → server (boot order)); upstream-2026-12-16.md |

## Noted, not a lesson

- The PROD/qatest walk depended on data the team did not control: no programs step was open. The live path stays covered only by unit and e2e tests until a step opens. Santi accepted this by name when he approved staging. That is consistent with KZ-assessment--step-1-assessment-1 (owner waiver), so no new lesson.
- Another session found the fix already staged in this worktree. It was reviewed, reproduced and committed here.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `AGENTS.md` (Verification commands) |
| Edit | Add after the server build line: `node -e "import('./dist/app.module.js').then(()=>console.log('IMPORT OK')).catch(e=>{console.error(e);process.exit(1)})"`, then the comment "boot-order check: a decorated-class import cycle passes Vitest but crashes the ESM boot (an env-validation error after IMPORT OK is expected locally)". |
| Severity | High |
| Status | applied (2026-12-16) |

### P2

| Field | Value |
|---|---|
| Kind | upstream |
| Target | AKILI `docs/specs/general-setup/requirements.md` (defect-class gate table) |
| Edit | For a NestJS/ESM server, add a standing defect class, "the app does not boot (module evaluation order, DI wiring)", gated by loading the built app module. It is not gated by the test runner. |
| Severity | High |
| Status | upstreamed (2026-12-16, docs/specs/kaizen/upstream-2026-12-16.md) |

### P3

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/assessment/AGENTS.md` (AC6 row: "This GET writes that one table (an exception to 'a read never writes')") |
| Edit | Append: "The SP result read (`SpViewService.result`, `changes/sp-changed-in-reporting`) is the second such GET. It writes the same table, insert-ignore, on the round-1 membership, for accepted fields, only while the result is writable." |
| Severity | Medium |
| Status | applied (2026-12-16) |
