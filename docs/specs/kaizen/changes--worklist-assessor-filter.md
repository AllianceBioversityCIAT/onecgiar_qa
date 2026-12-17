# Kaizen Entry — changes/worklist-assessor-filter

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/worklist-assessor-filter` |
| Date | 2026-12-16 |
| Branch | docs/archive-evidence-assessor-filter (spec branch; apply-capable branch: `staging`) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 2 (T-1, T-2) + 1 dev-merge conflict resolution | tasks.md, execution.md, dev `2d0761fd` |
| Reviewer FAIL rework attempts | 0 | execution.md — T-1 |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 | execution.md |
| Budget tripwires | 1 (LOC ~545 vs ~350); the overrun is mostly tests, accepted by Santi | execution.md — Totals vs budget |
| PRODUCT_BUGs | n/a (no `test-report.md`, accepted) | — |
| Validation FAIL / WARN | n/a (no `validation-report.md`, accepted) | — |
| Tasks closed under `REVIEW_WAIVED` | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` | 1 (T-2, doc, example from a test assertion) | execution.md — T-2 |
| Escaped defects | 0 | — |
| Drift attributable | none (`docs/specs/audits/` holds no drift report) | — |

## Lessons

- **KZ-changes--worklist-assessor-filter-1 — The test budget was sized from production LOC again.** (Product, Medium; recurrence of KZ-auth--user-management--core-2)
  - Root cause: design "Budget" set ~350 LOC. Three gates each needed their own suite: the SQL shape, in-memory parity, and e2e (12 new cases). The tests alone exceeded the budget.
  - Evidence: execution.md — "Totals vs budget"; design.md "Budget".
  - Standardization: → P1 (digest-update)

## Noted, not a lesson

- The dev merge conflicted in 8 files with `changes/worklist-kp-type-melia`. Both specs branched from staging and edited `worklist.store.ts` and `worklist.service.ts` at the same time. The conflict was resolved by keeping both features, and the resolution was verified by a re-run (192 unit + 82 e2e). It is a single occurrence; if it recurs, record `Parallel-safe: no` between specs that share the worklist files.
- The Reviewer corrected WAF-NFR-2 from two extra statements to three, because the scope needs the load check. The spec was fixed in place.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Recurrence +1 (KZ-changes--worklist-assessor-filter-1): SQL-shape + in-memory + e2e suites; ~350 → ~545 LOC. |
| Severity | Medium |
| Status | applied (2026-12-17) |

### P2

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `docs/qa-context.md` — confirmed rules |
| Edit | "- **Filter results by assessor (F-095).** Results filters by who appears in **Assessed by**: round 1 = anyone who validated, commented or signed off on the current-step assessment; round 2 = who finished it. Counters ignore the filter. *(Santi, 2026-12-15; spec `changes/worklist-assessor-filter`)*" |
| Severity | Low |
| Status | applied (2026-12-17) |
