# Judgment Day — design.md

| Field | Value |
|---|---|
| Target | `design.md` (draft, 2026-12-15, after the `state` → `status` rename) against `requirements.md` and `proposal.md` |
| Mode | Two blind read-only judges (Sonnet; author Opus), identical scope |
| Skills passed | nestjs-feature, nestjs-testing |
| Round | 1 |

## Frozen ledger (round 1)

Premise Ledger P-1..P-6: confirmed by both judges, with line drift only (P-4 `:74-88`, P-5 `:274-278`).

| ID | Judges | Severity | Finding | Action |
|---|---|---|---|---|
| J-1 | A-2, B-2 | warning (both) | No row for the enum match with the front (`StepState`, `StepAudience`). Both judges re-ran it and it holds | Row P-7 added |
| J-2 | A-1, B-6 | warning / suggestion | No row for the empty-steps case (`viewTimeline` with `first === undefined` → `[]`) | Row P-8 added; T-1 tests it |
| J-3 | B-1 | warning (one judge) | The "seed steps out of order in the fake" order gate cannot catch a missing service sort, because the fake sorts first (`in-memory-assessment.ts:565`) | Requirements defect row and design "Order" note: order rests on P-2; recorded as accepted |
| J-4 | A-5, B-3 | suggestion (both) | DD-4 key order is cosmetic: `toEqual` ignores order; only `Object.keys(plain)` (`moved-early.spec:181`) sees it | Kept: it only fixes where `steps` sits |
| J-5 | A-4, B-5 | suggestion (both) | `WorklistTimelineModel` does not document `earlyOpen` today | Already true before this change; out of scope |
| J-6 | B-4 | suggestion | On a moved-early timeline, `steps[].status` may read `upcoming` while moved rows are writable | `front-contract.md` (T-2) states it |
| J-7 | B-7 | suggestion | The proposal's "Admin-only" claim had no design row; the judge re-ran it and confirmed it | Row P-9 added |
| J-8 | A-6, B-8 | suggestion | `tasks.md` and `front-contract.md` do not exist yet | Expected at this stage (Phase 3, T-2) |

Counts: severe 0 · warnings 3 (2 agreed, 1 single-judge) · suggestions 5 · contradictions 0.

No severe finding means no fix round. The warnings and suggestions were applied as documentation (rows P-7..P-9 and the order note), with no design change.

JUDGMENT: APPROVED ✅
