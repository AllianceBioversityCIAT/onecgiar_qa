# Kaizen Entry — assessment/ai-suggestions

## Document Control

| Field | Value |
|---|---|
| Spec Path | `assessment/ai-suggestions` |
| Date | 2026-12-15 |
| Branch | docs/archive-done-specs-2026-12-15 (spec branch; apply-capable branch is `staging`) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks | 12 (9 `[x]`; T-7 `[~]`, T-11 stale "blocked", T-12 never recorded) | tasks.md; execution.md § Archive Reconciliation |
| Reviewer FAIL rework attempts | n/a (single executor, no Reviewer verdicts recorded) | execution.md |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 (Plan B route and the eligibility rule change were decisions, not Pivot Records) | execution.md |
| PRODUCT_BUGs | n/a (no test-report.md) | — |
| Validation FAIL / WARN | n/a (no validation-report.md; absence accepted) | — |
| Tasks closed under `REVIEW_WAIVED` / `REVIEW_SKIPPED` | not recorded (whole spec ran outside the triad) | execution.md |
| Escaped defects (§3) | 1 pipeline break (Plan B flag in environment files, `36f4754`), fixed same day | execution.md § Plan B flag reworked |

## Lessons

No new lesson. The open HITL tasks and the stale T-11 record are a recurrence of KZ-assessment--step-1-assessment-1 (→ P1).

## Noted, not a lesson

- The whole spec ran with one executor and gate checks, with no Reviewer verdicts recorded.
- The `sqs:SendMessage` grant went to the worker's deployer, not the IAM user the TEST API runs as (execution.md § Infra checks). An infra premise named the wrong principal.
- The worker contract ships an example that fails its own schema (`KNOWN_DEFECTS`).

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-assessment--step-1-assessment-1 |
| Edit | Add source `assessment/ai-suggestions`: T-7 (API HITL) and T-12 (UI HITL) never recorded, and T-11 still "blocked" in execution.md:67 while AI runs in PROD; the spec reached production with its HITL gate open. Recurrence 2. |
| Severity | Medium |
| Status | applied (2026-12-15) |
