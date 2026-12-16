# Kaizen Entry — escalation/round-2-live-result-list

## Document Control

| Field | Value |
|---|---|
| Spec Path | `escalation/round-2-live-result-list` |
| Date | 2026-12-15 |
| Branch | docs/archive-done-specs-2026-12-15 (spec branch; apply-capable branch is `staging`) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks | 7 (T1–T6 + T3b added at execute time) | tasks.md; execution.md |
| Reviewer FAIL rework attempts | 4 (T2 ×1, T3 ×1, T6 ×2) | execution.md — attempt lines |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 (three execute-time spec edits approved by Santi: § 7.1, T3b, § 7.5 D-3) | execution.md — T2, T3, T4 gates |
| Budget tripwire | 3 re-baselines + 1 overrun: ~650 → ~1,600 → ~2,600 → ~2,950 expected; final ≈3,310 vs the ~3,300 tripwire | execution.md — T3, T4, T5 gates; T6 § Budget tripwire |
| PRODUCT_BUGs | n/a (no test-report.md) | — |
| Validation FAIL / WARN | n/a (absence accepted) | — |
| Tasks closed under `REVIEW_WAIVED` / `REVIEW_SKIPPED` | 0 / 0 | execution.md |
| Escaped defects (§3) | 1: T1 counter change broke 2 e2e, found in T2 (T1's brief had no `pnpm test:e2e`) | execution.md — T2 attempt 1 |
| Open HITL at production | T6 qatest walk | execution.md § Archive Reconciliation |

## Lessons

No new lesson. The budget overrun and the open HITL are recurrences (→ P1, P2).

## Noted, not a lesson

- T1's verification, as briefed by the Leader, left out `pnpm test:e2e`; the counter change surfaced one task later.
- Persona drift at start (leader, reviewer, tester OUTDATED), continued without `--fix` by Santi's choice.
- Two FAIL rounds in T6 were on read-only gating across three entry points (page, AI hook, drawer).

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Add source `escalation/round-2-live-result-list`: ~650 LOC planned, final ≈3,310 (×5) after three re-baselines, still just over the last ~3,300 tripwire; test-world code (fakes, e2e worlds, SQL pins) was about 60–70 % of each task. Recurrence noted; raise to High if the next spec also re-baselines more than once. |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P2

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-assessment--step-1-assessment-1 |
| Edit | Add source `escalation/round-2-live-result-list`: T6 code PASS, qatest HITL never recorded (owed: `0016` up/down/up, no MySQL 1093 in `lot_failed`, timeline-50 walk); code in `main` via `2caabc0c`. |
| Severity | Medium |
| Status | applied (2026-12-15) |
