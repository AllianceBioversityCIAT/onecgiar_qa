# Kaizen Entry — changes/sp-view-filters-export

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/sp-view-filters-export` |
| Date | 2026-12-16 |
| Branch | docs/archive-sp-view-specs (a spec branch; the apply-capable branch is `staging`) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 6 | tasks.md |
| Reviewer FAIL rework attempts | 2 (T-2: log event name ≠ design § 7.5. T-5: a required 404 test was missing) | execution.md, T-2 and T-5 |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 | execution.md |
| Budget tripwire | 2 (prod LOC 470 → 650 → 820 approved; final ~815) | execution.md, budget decisions |
| Runtime events | 2 provider-limit deaths (T-5 Implementer, dev-merge agent), both recovered at rung 3 (resume by message) | execution.md, T-5 |
| PRODUCT_BUGs | — (no test-report.md) | — |
| Judgment-day severe findings | 2 confirmed (JD-1 migration ordering, JD-2 unread round-2 center), both fixed before tasks | judgment.md |
| Validation FAIL / WARN | — (no validation-report.md). qatest walk: list PASS, xlsx not walked | execution.md, T-6 walk |
| Tasks closed under `REVIEW_WAIVED` | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` | 0 | execution.md |
| Escaped defects | 0 in this spec (the dev boot crash came from spec `changes/sp-changed-in-reporting`) | execution.md, T-6 |

## Lessons

None new. The budget overrun is a recurrence of an existing digest lesson (P1).

## Noted, not a lesson

- The Leader's evidence re-run caught a broken `pnpm lint`: a worker killed by the provider limit had left an unescaped regex behind. The evidence re-run worked as designed.
- JD-1 (journal `when` ordering) held through two re-chains (dev: prevId → 0025; staging: after 0027). The rule "re-read the target branch's journal before each merge" was enough.
- tasks.md T-4 miscounted the selected columns (10 against 11 in design § 7.4). The Reviewer caught it, and it was corrected at execute time.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Add source `changes/sp-view-filters-export`: ~470 prod LOC planned, ~815 actual (×1.7). T-2 ×1.8 (template copy plus the `failed` path), T-3 ×1.7 (`results()` body moved into `listed()`), T-4 ×2.1 (comments, types, formatting). The budget was raised twice at task gates. |
| Severity | Medium |
| Status | applied (2026-12-16) |
