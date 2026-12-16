# Kaizen Entry — escalation/round-2

## Document Control

| Field | Value |
|---|---|
| Spec Path | `escalation/round-2` |
| Date | 2026-12-15 |
| Branch | docs/archive-done-specs-2026-12-15 (spec branch; apply-capable branch is `staging`) |
| Archive Run | 1 |
| Approval Mode | gated (T-1), pre-approved T-2…T-12 |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks | 17 (16 in the triad; T-13 front outside it) | tasks.md; execution.md |
| Reviewer FAIL rework attempts | 8 (T-1 ×2, T-7, T-10, T-11 ×2, T-15, T-16) | execution.md — attempt lines |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 1 (T-11: FR-15 vs DD-7) | execution.md § Pivot Record: T-11 |
| Budget tripwire | 2 (after T-5: ~2,380 → ~5,500 LOC; after T-7: ≈6,530 → ~9,500) | execution.md § Budget checkpoint, § Budget tripwire |
| PRODUCT_BUGs | n/a (no test-report.md) | — |
| Validation FAIL / WARN | n/a (absence accepted); T-14 API HITL PASS with 2 open items | execution.md — T-14 |
| Tasks closed under `REVIEW_WAIVED` / `REVIEW_SKIPPED` | 0 / 0 | execution.md |
| Escaped defects (§3) | 1: HITL O-1 (Lead validated a field with an undecided comment) → T-15 | execution.md — T-14, T-15 |

## Lessons

- **KZ-escalation--round-2-1 — The design wrote a new state into a column whose readers a requirement said must see the old value.** (Product + Methodology, High)
  - Root cause: DD-7 wrote `escalated` / `lead_sided_program` into `assessment_comments.state` at the round-2 end. FR-15 says the program sees its round-1 comments "with their round-1 states", and the SP read passed `state` through (`sp-view.store.ts:329`, `sp-thread.ts:137/166`). The design never listed the readers of the column it overwrote, so the clash surfaced only at T-11, cost a Pivot (DD-11), and two more attempts.
  - Evidence: execution.md § Pivot Record: T-11; execution.md — T-11 attempts 1–3.
  - Standardization: → P1 (local), P2 (upstream)

## Noted, not a lesson

- The branch came from `staging-center` (retired 2026-12-03).
- T-14's two checks "before staging-center" (direct `0013` read, `0013` rollback on real MySQL) have no recorded close — see the digest-update P4.
- An accidental Prettier run on 12 unrelated files was reverted in T-5.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `docs/specs/general-setup/design.md` (data / schema section) |
| Edit | Add: "When a design writes a new value into an existing column, list every reader of that column (file:line) with the requirement that governs it; a reader under a 'sees X unchanged' requirement needs a mapping or a new column, decided in the design." |
| Severity | High |
| Status | applied (2026-12-15) |

### P2

| Field | Value |
|---|---|
| Kind | upstream |
| Target | methodology |
| Edit | Design template: a decision that reuses an existing column for a new meaning must list that column's readers and check each against the requirements that govern what its audience sees, before the design gate. |
| Severity | High |
| Status | upstreamed (2026-12-15, docs/specs/kaizen/upstream-2026-12-15.md) |

### P3

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Add source `escalation/round-2`: ~2,380 LOC planned, raised to ~5,500 after T-5 and ~9,500 after T-7 (×4); unit specs 2,785 and e2e 1,770 against 1,925 production at T-7. |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P4

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-assessment--step-1-assessment-1 |
| Edit | Add source `escalation/round-2`: T-14 passed with two checks owed "before staging-center" (direct `0013` read, `0013` rollback on real MySQL); neither has a recorded close, and the code reached `staging` via `0450342d`. |
| Severity | Medium |
| Status | applied (2026-12-15) |
