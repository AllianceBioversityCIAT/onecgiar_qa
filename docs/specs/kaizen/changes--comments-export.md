# Kaizen Entry — changes/comments-export

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/comments-export` |
| Date | 2026-12-15 |
| Branch | docs/archive-done-specs-2026-12-15 |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Spec documents | design.md only — delivered outside the AKILI flow | archive-summary.md § 4 |
| Tasks executed / rework / HALTs / pivots | n/a (no tasks.md) | — |
| Escaped defects (§3) | 1 fix after delivery (`c741425c`, Programs step found by audience) | git |
| Drift | design.md status said "Draft… not merged anywhere" after delivery; corrected at archive | design.md § 1 |

## Lessons

No lesson: outside the flow there is no task or review record to find a root cause in.

## Noted, not a lesson

- Stale status line in a delivered design — the third proposal/design-only folder in this batch left active after shipping.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | factual-sweep |
| Target | `docs/trd/trd.md` § 1 — "Back" stack row |
| Edit | Add `exceljs` (streamed `.xlsx` for the comments export, `server/src/assessment/comments-export/`) to the Back stack list. |
| Severity | Low |
| Status | applied (2026-12-15) |

### Archive Step 3 (constitution sync)

- **Guide sync:** `server/src/assessment/AGENTS.md` already covers the export. **Factual sweep:** P1. **TRD & ADR:** none. **CodeGraph:** absent.
