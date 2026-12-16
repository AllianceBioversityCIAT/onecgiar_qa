# Kaizen Entry — bugfix/ai-reason-level-number

## Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-reason-level-number` |
| Date | 2026-12-15 |
| Branch | docs/archive-done-specs-2026-12-15 (spec branch — Integration Branch: staging) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 3 + G-1 | tasks.md |
| Reviewer FAIL rework attempts | 0 (1 continuation for an owed Tests-line item, T-1) | execution.md |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 | execution.md § 3 |
| PRODUCT_BUGs | n/a (no test-report.md, absence accepted) | — |
| Judgment-day severe findings | 0 (round 1 + one scoped re-judgment) | judgment.md |
| Validation FAIL / WARN | n/a (no validation-report.md, absence accepted); G-1 PARTIAL PASS accepted | execution.md — G-1 |
| Tasks closed under `REVIEW_WAIVED` (by flag) | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` (by task) | 0 | execution.md |
| Escaped defects (§3) | 0 | execution.md |
| Budget | test LOC ~645 vs ~260 (×2.5), production ~130 vs ~100 — tripwire accepted 2026-12-06 | execution.md — Budget Tripwire |

## Lessons

No new lesson. The one improvement signal (test budget) is a recurrence, recorded as P1.

## Noted, not a lesson

- G-1 found a pre-existing access gap (acting Admin → 403 on AI events) that the hotfix had hidden; it became its own spec. Not a defect of this spec.
- The Implementer's falsifier-2 prediction in `tasks.md` was imprecise (observed null ≠ 7, not 18 ≠ 7); the 0–9 guard changed the red. Cosmetic.
- 6 Windows-only unit failures (`ai-contract.spec.ts` CRLF sha, `no-qa-tokens.spec.ts` path separator) recur across specs; Linux CI is the authority.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Add source `bugfix/ai-reason-level-number` — recurrence (test LOC ×2.5: T-1 256 lines for reader, view, SP JSON and CSV pins; T-2 new service spec 272 lines with a counted fake). The execution log itself named this lesson at the tripwire. |
| Severity | Medium |
| Status | applied (2026-12-15) |

### Archive Step 3 (constitution sync)

- **Guide sync:** none owed.
- **Factual sweep of root `CLAUDE.md` / `AGENTS.md`:** no claim falsified.
- **TRD & ADR:** no ADR overturned.
- **CodeGraph:** `.codegraph/` absent.
