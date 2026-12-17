# Kaizen Entry — changes/lead-not-implemented-highlight

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/lead-not-implemented-highlight` |
| Date | 2026-12-17 |
| Branch | feat/lead-not-implemented-highlight (spec branch — Integration Branch: staging) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 8 | tasks.md |
| Reviewer FAIL rework attempts | 2 (T7 ×1, T8 ×1) | execution.md — T7, T8 |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 | execution.md |
| Execute-time spec edits | 5 (LNI-R-1 error code; falsifier or red-run predictions in T4, T5, T6, T7) | execution.md — T3–T7 Decisions |
| PRODUCT_BUGs | n/a (no test-report.md, absence accepted) | — |
| Validation FAIL / WARN | n/a (no validation-report.md); qatest walk passed, rows 9–10 waived, mixed copies not run | execution.md — qatest walk |
| Tasks closed under `REVIEW_WAIVED` / `REVIEW_SKIPPED` | 0 / 0 | execution.md |
| Escaped defects | 1: `front-contract.md` §3 said the program never sees *Not implemented*, while §5 says the SP export names it. Found by Yeck after the T8 PASS | front-contract.md §3–§5; Slack, 2026-12-17 |
| Budget | ≈2,164 LOC vs tripwire ~1,800, excess all tests; found only after T8; accepted by Santi | execution.md — Budget tripwire |

## Lessons

- **KZ-changes--lead-not-implemented-highlight-1 — Falsifier and red-run predictions were written from reading the code, not from running it.** (Product + Methodology, Medium)
  - Root cause: `tasks.md` stated the exact failure each falsifier or red run would produce (an error code, which test fails, a 404 vs a 409). Four of eight tasks observed a different failure and needed an execute-time spec edit. One example: T7 predicted "PPU open returns 404" but the open passes read-only, and only Done returns 404. The predictions were never executed at specify time, so each one became a spec defect that the Leader had to correct and carry to the next Reviewer.
  - Evidence: execution.md — T4, T5, T6, T7 "Decisions: execute-time spec edit".
  - Standardization: → P3 (local), P6 (upstream)

- **KZ-changes--lead-not-implemented-highlight-2 — The budget running totals left out new files, so the tripwire showed up only at the end.** (Product + Methodology, Low)
  - Root cause: each task's "Running totals vs budget" line counted the modified-file diff and appended "plus N new files" without counting their lines. The new e2e and spec files carried most of the test LOC, so the totals read under the tripwire until the final count after T8.
  - Evidence: execution.md — T5 and T6 "Running totals vs budget" ("plus 5 new files", "plus 6 new files"); "Budget tripwire: 2026-12-16 (after T8)".
  - Standardization: → P4 (local), P6 (upstream)

## Noted, not a lesson

- The `dev` / `staging` divergence forced the `-dev` copy to be rebuilt once (0022 vs 0029 journal rows). Already covered by the `-dev` copy practice; one more sighting.
- The Reviewer of T8 spot-checked ~20 contract claims and caught one false row, but missed the §3/§5 contradiction (two sections that disagree, each true to its own code). Folded into P7.
- The first `dev` deploy failed on an ECR Public rate limit (infra), not on code.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/assessment/AGENTS.md` — TPB Scope (DD-T2) row (:93) and PPU Scope (DD-P4) row (:112) |
| Edit | TPB row: "A TPB row covers a membership only when its Lead (step-3) assessment ended `escalated` **and the result is not straight to the PPU** (`leadEscalated && !ppuStraight`; `ppuStraight` = no step-4 row and a step-5 row; SQL `ppuStraightSql()`)." PPU row: "A PPU row covers a membership when its TPB (step-4) row ended `escalated` **or the result went straight to the PPU** (`tpbEscalated \|\| ppuStraight`)." |
| Severity | Medium |
| Status | applied (2026-12-17) |

### P2

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/assessment/AGENTS.md` — Field green (DD-T8) row (:99) |
| Edit | Append: "A field with a live `not_implemented` comment never reads or writes a step-4 green (`tpbFieldGreen(items, hasLiveNi)`, `tpbEffectiveOf(…, notImplemented)`); it turns green only through the PPU's Done." |
| Severity | Medium |
| Status | applied (2026-12-17) |

### P3

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `docs/specs/general-setup/task.md` — `Falsifier` row (:15) |
| Edit | "A failure text, code or test name in a Falsifier or Red run is a prediction until executed: write it as 'predicted', and the red run's observed text replaces it without a spec edit. (KZ-changes--lead-not-implemented-highlight-1)" |
| Severity | Medium |
| Status | applied (2026-12-17) |

### P4

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `.agents/leader.md` — budget running totals (append-only) |
| Edit | "Running totals count inserted lines of new files too (`git diff --stat <base>` on the committed task, not the working-tree diff); 'plus N new files' is not a total. (KZ-changes--lead-not-implemented-highlight-2)" |
| Severity | Low |
| Status | applied (2026-12-17) |

### P5

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Recurrence +1 (`changes/lead-not-implemented-highlight`): tests ≈1,775 vs ~900 planned; the red-run, falsifier and end-to-end suites each needed their own files. Add this spec as a source. |
| Severity | Medium |
| Status | applied (2026-12-17) |

### P6

| Field | Value |
|---|---|
| Kind | upstream |
| Target | AKILI methodology — specify (tasks template) and execute (Leader running totals) |
| Edit | Methodology halves of lessons -1 and -2: falsifier and red-run failure texts are predictions until run; budget running totals must include new files. |
| Severity | Medium |
| Status | upstreamed (2026-12-17, docs/specs/kaizen/upstream-2026-12-17.md) |

### P7

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-3 |
| Edit | Recurrence +1 (`changes/lead-not-implemented-highlight`): T8 FAIL on a false choices row in `front-contract.md`, then a §3/§5 contradiction that escaped to the front dev. Extend the check: re-read the contract's sections against each other, not only against the code. Add this spec as a source. |
| Severity | Medium |
| Status | applied (2026-12-17) |

### P8

| Field | Value |
|---|---|
| Kind | factual-sweep |
| Target | root `CLAUDE.md` / `AGENTS.md` |
| Edit | Swept: no factual claim falsified by this spec (no migration list, module list or stage claim names 0029/0030). No edit. |
| Severity | Low |
| Status | superseded |
