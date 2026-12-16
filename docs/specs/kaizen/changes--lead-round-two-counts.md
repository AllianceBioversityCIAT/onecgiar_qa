# Kaizen Entry — changes/lead-round-two-counts

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/lead-round-two-counts` |
| Date | 2026-12-15 |
| Branch | feat/lead-round-two-counts (spec branch; apply-capable branch: `staging`) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 2 (T-1, T-2) | tasks.md, execution.md |
| Reviewer FAIL rework attempts | 0 | execution.md |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 | execution.md |
| Judgment-day severe findings | 3: J-1 (architect-confirmed), J-2 (resolved), N-2 (fix-caused). Both fix rounds used; ESCALATED, closed by Santi's decision | judgment.md |
| Budget | ~400 LOC, at the tripwire line; test LOC ~330 vs ~200 | execution.md — Summary |
| PRODUCT_BUGs | n/a (no `test-report.md`, accepted) | — |
| Validation FAIL / WARN | n/a (no `validation-report.md`, accepted); qatest walk passed, one check not walkable yet | execution.md — qatest walk |
| Tasks closed under `REVIEW_WAIVED` | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` | 0 | execution.md |
| Escaped defects | 0 | — |
| Drift attributable | none recorded | docs/specs/audits/ |

## Lessons

- **KZ-changes--lead-round-two-counts-1 — The design changed the worklist count statement without first reading the specs that pin its SQL text.** (Product, Medium; recurrence of KZ-ingestion--timeline-sync-2)
  - Root cause: `worklist.store.spec.ts` asserts the count statement's text. `:323` anchors the group-by as `group by status_key, …`, and `:175-179` forbids `<> 'auto_validated'` when `hideAutoValidated` is false. The design drafted the change, an extra group column, and later wrote the rule as `<> 'auto_validated'`, before it listed those pins. Judges found each one in turn. That spent both fix rounds and escalated the judgment. This is the same root cause as KZ-ingestion--timeline-sync-2 and KZ-changes--result-origin-new-updated-1: the tests that pin what a change touches were not listed up front. This time it was caught at design and cost no execution rework.
  - Evidence: judgment.md — J-1 (round 1 NOT RESOLVED by both judges), round 2 N-2, "JUDGMENT: ESCALATED"; Closure (P-13).
  - Standardization: → P1 (local), P2 (digest-update)

## Noted, not a lesson

- Execution was clean: 2 tasks, 0 rework, 5 falsifiers all red. Judgment Day absorbed the defects before any code was written.
- Test LOC ran above the estimate again (~330 vs ~200). This is the class of digest row KZ-auth--user-management--core-2 (already Applied). Recorded for recurrence.
- The same 7 environmental unit failures as QA-11, proven pre-existing by reusing QA-11's staging proof on the same base commit. That reuse saved a run.
- One walk check ("escalated stays after TPB/PPU") could not be walked because the TEST timeline has no TPB. It is a follow-up, not a defect.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `server/src/assessment/AGENTS.md` — Testing section |
| Edit | "`worklist.store.spec.ts` pins the worklist count statement's SQL text: the group-by anchor (`group by status_key, …`, `:323`) and no `<> 'auto_validated'` when `hideAutoValidated` is false (`:175-179`). A design that changes that statement lists these pins first. Add aggregates (`SUM(CASE …)`), not group columns. (KZ-changes--lead-round-two-counts-1)" |
| Severity | Medium |
| Status | applied (2026-12-16) |
| Apply note | Line numbers dropped (the pins moved: `:336`, `:184`); the anchors are named instead. |

### P2

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-ingestion--timeline-sync-2 |
| Edit | Recurrence +1 (KZ-changes--lead-round-two-counts-1, `changes/lead-round-two-counts`): SQL-text pins on a shared statement are "tests that pin what the change touches" too; list them at design time. Add this spec as a source. Merge with the P2 of `changes--result-origin-new-updated.md` (same target). |
| Severity | Medium |
| Status | applied (2026-12-16) |
| Apply note | Merged with changes--result-origin-new-updated#P2 into the new digest row KZ-ingestion--timeline-sync-2. |
