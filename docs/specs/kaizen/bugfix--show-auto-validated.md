# Kaizen Entry — bugfix/show-auto-validated

## Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/show-auto-validated` |
| Date | 2026-12-15 |
| Branch | docs/archive-done-specs-2026-12-15 |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 2 (T-1 PASS; T-2 front delivered outside the loop, `c7b05c5f`, `e03a5777`) | tasks.md; design.md § Tests (no execution.md during the run) |
| Reviewer FAIL rework attempts | 0 | tasks.md; design.md § Tests (no execution.md during the run) |
| HALTs / FATAL_FAILs / Pivots | 0 / 0 / 0 | tasks.md; design.md § Tests (no execution.md during the run) |
| PRODUCT_BUGs | n/a (no test-report.md, absence accepted) | — |
| Validation FAIL / WARN | n/a (no validation-report.md, absence accepted) | — |
| Tasks closed under `REVIEW_WAIVED` / `REVIEW_SKIPPED` | 0 / 0 | tasks.md; design.md § Tests (no execution.md during the run) |
| Escaped defects (§3) | 0 | — |

## Lessons

No new lesson: the open front task repeats KZ-bugfix--latest-config-for-unstarted-1 → P1.

## Noted, not a lesson

- The spec ran with no execution.md; T-1's evidence lives in tasks.md and design.md § Tests. One was created at archive.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-bugfix--latest-config-for-unstarted-1 |
| Edit | Add source spec `bugfix/show-auto-validated`: its front T-2 shipped without a `[SPEC:]` tag and was never closed (tasks.md — T-2 (no status); execution.md — Archive Reconciliation (`c7b05c5f`, `e03a5777`)). |
| Severity | Low |
| Status | applied (2026-12-15) |
| Apply note | Recurrence recorded in the lesson; the lesson is outside the top-10 digest cut (Santi, 2026-12-15), so no row. |

### Archive Step 3 (constitution sync)

- **Guide sync:** none owed. **Factual sweep:** none. **TRD & ADR:** none. **CodeGraph:** absent.
