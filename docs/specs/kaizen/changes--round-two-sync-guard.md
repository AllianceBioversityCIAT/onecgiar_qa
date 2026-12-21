# Kaizen Entry — changes/round-two-sync-guard

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/round-two-sync-guard` |
| Date | 2026-12-20 |
| Branch | feat/round-two-sync-guard (spec branch; apply-capable branch: `staging`) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 6 (T-1..T-5 code, T-6 HITL walk) | tasks.md |
| Reviewer FAIL rework attempts | 1 (T-4 attempt 1) | execution.md — T-4 |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 (2 owner-approved amendments: RSG-R-6 additive keys; design § 7.4 aria-label) | execution.md — T-2 spec tension, T-5 deviation |
| Budget tripwires | 1 (after T-3: 579 vs ~480); raised to ~900; final 945 | execution.md — Budget tripwire |
| Runtime events | 0 | execution.md |
| PRODUCT_BUGs | n/a (no `test-report.md`, accepted) | — |
| Validation FAIL / WARN | n/a (no `validation-report.md`, accepted; HITL walk) | — |
| Tasks closed under `REVIEW_WAIVED` | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` | 0 (T-6 HITL, skip-eligible by design) | execution.md |
| Escaped defects | 0 | execution.md — T-6 |
| Drift attributable | none (no drift report for this spec) | — |

## Lessons

- **KZ-changes--round-two-sync-guard-1 — A task's Scope named the files to touch but not the design-frozen file beside them, and the Implementer edited it.** (Product + Methodology, Medium)
  - Root cause: design § 3 lists `early-copy.ts` as "Not touched" (it holds the copy of all three early-move strips, protecting RSG-R-6), but T-4's Scope only named `early-ready-strip.ts` and `timeline-steps.ts:168`. The template asks for "what is explicitly not touched"; the task left it empty, so the Implementer put the new constants in the shared copy file and did not flag it.
  - Evidence: execution.md — T-4 attempt 1 Reviewer FAIL (Violated Rule: design.md:62 "Not touched: … `early-copy.ts`"); attempt 2 moved the constants into the strip.
  - Standardization: → P1 (Product), P2 (upstream)

## Noted, not a lesson

- The design ledger (P-7) missed an exact-shape pin in an early-move suite (`worklist-moved-early.service.spec.ts`), which put RSG-R-6 ("no edit to their assertions") in conflict with design § 5 ("always"). Recurrence of KZ-ingestion--timeline-sync-2 → P3.
- Design § 7.4 stated the lane `aria-label` "already includes the note" — false while a step is open; caught by the T-5 Implementer. Recurrence of KZ-auth--user-management--core-3 → P4.
- Test budget overran again (427 test lines vs ≈300 after T-3; T-1 alone ~200). Recurrence of KZ-auth--user-management--core-2 → P5.
- The T-6 walk assumed a TEST timeline with the Lead step open and Round 2 empty; none existed. The walk compressed one timeline's dates, created a batch, and created a W1/W2 result in Reporting TEST. Environment friction; the HITL scope already allowed it.
- After an edit save the reminder hides until reload (edit answer carries no field, by design). Accepted, recorded.
- Chrome device mode blocked synthetic mouse clicks; script clicks worked. Tooling note.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `docs/specs/general-setup/task.md` — Scope line |
| Edit | "The Scope's not-touched part copies every design § 3 "Not touched" file that sits in the same folder as a touched file, so a frozen neighbour is never left implicit. (KZ-changes--round-two-sync-guard-1)" |
| Severity | Medium |
| Status | applied (2026-12-20) |

### P2

| Field | Value |
|---|---|
| Kind | upstream |
| Target | methodology |
| Edit | `/akili-specify` task template: the Scope's "explicitly not touched" list must copy each design-frozen file that shares a folder with a touched file (KZ-changes--round-two-sync-guard-1). |
| Severity | Medium |
| Status | upstreamed (2026-12-20, docs/specs/kaizen/upstream-2026-12-20.md) |

### P3

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-ingestion--timeline-sync-2 |
| Edit | Add source `changes/round-two-sync-guard`; recurrence 3 — the consumer ledger missed an exact-shape pin in an early-move suite, forcing an amendment to a "suites unedited" requirement. |
| Severity | Medium |
| Status | applied (2026-12-20) |

### P4

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-3 |
| Edit | Add source `changes/round-two-sync-guard`; recurrence 7 — design § 7.4 claimed the lane aria-label already carried the note. |
| Severity | Medium |
| Status | applied (2026-12-20) |

### P5

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Add source `changes/round-two-sync-guard`; recurrence 32 — tripwire after T-3 on test lines (exact-shape pin updates in three suites). |
| Severity | High |
| Status | applied (2026-12-20) |

### P6

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/assessment/AGENTS.md` — row for `worklist.controller.ts` … (line 14) |
| Edit | Append: "`/worklist/timelines` also returns `roundTwoHasResults` (spec `changes/round-two-sync-guard`): an `EXISTS … entry_round = 2` over the whole timeline in the same statement as `movedEarly`, never scoped to the caller; always a boolean (timelines stays 2 statements)." |
| Severity | Low |
| Status | applied (2026-12-20) |
