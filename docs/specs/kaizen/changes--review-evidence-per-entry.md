# Kaizen Entry — changes/review-evidence-per-entry

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/review-evidence-per-entry` |
| Date | 2026-12-16 |
| Branch | docs/archive-evidence-assessor-filter (spec branch; apply-capable branch: `staging`) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 2 (T-1, T-2) | tasks.md, execution.md |
| Reviewer FAIL rework attempts | 1 (T-1: `other` fields also paired, J-8) | execution.md — T-1 attempt 1 |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 | execution.md |
| Budget tripwires | 1 (LOC 437 after T-1 vs ~260; final ~507); the overrun is tests | execution.md — T-1 running totals |
| Severe judgment-day findings | 0 (`JUDGMENT: APPROVED ✅`) | judgment.md |
| PRODUCT_BUGs | n/a (no `test-report.md`, accepted) | — |
| Validation FAIL / WARN | n/a (no `validation-report.md`, accepted) | — |
| Tasks closed under `REVIEW_WAIVED` | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` | 1 (T-2, doc, example produced by code) | execution.md — T-2 |
| Escaped defects | 0 | — |
| Drift attributable | none (`docs/specs/audits/` holds no drift report) | — |

## Lessons

- **KZ-changes--review-evidence-per-entry-1 — The test budget was sized from production LOC again.** (Product, Medium; recurrence of KZ-auth--user-management--core-2)
  - Root cause: design §11 set ~260 LOC for the whole spec, but the pure pairing function alone needed 35 cases, one for each fail-closed branch. Production code stayed within its estimate (~105); the tests (~315) tripped the budget.
  - Evidence: execution.md — T-1 "Running totals vs budget" and "Budget tripwire decision"; design.md §11.
  - Standardization: → P1 (digest-update)

## Noted, not a lesson

- T-1 FAIL (J-8): the gate was on the field key instead of the catalog path. The design already stated the rule, and the Reviewer caught the miss on its first read, so there is no pattern behind it.
- Advisory: `AssessmentFieldModel.entryElements` repeats the inline type. Left for the next change to that file.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Recurrence +1 (KZ-changes--review-evidence-per-entry-1): a pure fail-closed function needed one case per branch (35); ~260 → ~507 LOC. |
| Severity | Medium |
| Status | applied (2026-12-17) |

### P2

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `docs/qa-context.md` — confirmed rules |
| Edit | "- **Evidence per complementary entry (QA-15).** Each entry of an innovation package's complementary components names its innovation / enabler / solution (`entryElements`), paired by position with the bundle list; when the two lists do not match, no names are shown. *(Santi, 2026-12-15; spec `changes/review-evidence-per-entry`)*" |
| Severity | Low |
| Status | applied (2026-12-17) |
