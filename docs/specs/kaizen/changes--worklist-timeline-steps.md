# Kaizen Entry — changes/worklist-timeline-steps

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/worklist-timeline-steps` |
| Date | 2026-12-15 |
| Branch | feat/worklist-timeline-steps (spec branch; apply-capable branch: `staging`) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 2 | tasks.md, execution.md |
| Reviewer FAIL rework attempts | 0 | execution.md |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0; one naming change before specify closed (`state` → `status`, Yeck) | proposal.md Q1, design.md DD-3 |
| Judgment-day severe findings | 0 (3 warnings, 5 suggestions) | judgment.md |
| Budget | tripwire crossed by test LOC (~320 vs ~150; total ~356 vs ~350), accepted by Santi at the T-1 gate | execution.md — T-1 |
| PRODUCT_BUGs | n/a (no `test-report.md`) | — |
| Validation FAIL / WARN | n/a (no `validation-report.md`); qatest walk passed, non-admin card not walked | execution.md — dev / qatest |
| Tasks closed under `REVIEW_WAIVED` | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` | 0 | execution.md |
| Escaped defects | 0 | — |
| Drift attributable | none recorded | — |

## Lessons

- **KZ-changes--worklist-timeline-steps-1 — The test budget was sized again from a ratio, not from the gates.** (Product + Methodology, Low; recurrence of KZ-auth--user-management--core-2)
  - Root cause: design § 10 estimated ~150 test LOC for a task whose own tests block named six service cases with full fixtures, one new e2e, one OpenAPI test and three pin edits. Each of those is a gate, and they took ~320 lines. The tripwire fired for test code only, and production stayed on estimate (36 vs 35). Today's QA-11 and QA-03 entries show the same overrun.
  - Evidence: execution.md — T-1 "Running totals" and "Budget note"; design.md § 10.
  - Standardization: → P1 (digest-update)

## Noted, not a lesson

- The `...step` spread falsifier first stayed green: the fake's steps carry exactly the five keys, so a spread leaked nothing. The Implementer hardened the fixture before closing. This is the `tdd` skill's inert fixture, already named in `/akili-specify` Falsifiability item 1; the rule held.
- The pin sweep in the design (P-6, the recurrence of KZ-ingestion--timeline-sync-2 recorded twice today) found all three exact-shape pins before execution, and none surprised T-1. That is evidence for those pending items.
- The non-admin view of the front card could not be walked: qatest has no Act as and the session has no reviewer account. Recorded once.
- The `0025` rollback test failing on dev and staging belongs to another spec. It is reported, not this spec's.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Recurrence +1 (KZ-changes--worklist-timeline-steps-1, `changes/worklist-timeline-steps`, ×2.1 test LOC): add this spec as a source; the overrun happens even at Lite depth with one build task. Raise the severity to Medium only if the apply pass merges it with today's QA-11/QA-03 notes. |
| Severity | Low |
| Status | applied (2026-12-16) |
| Apply note | Merged into KZ-auth--user-management--core-2 (recurrence 27); severity stays High. |

### P2

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/assessment/AGENTS.md` — Files table, `worklist.*` row |
| Edit | "`/worklist/timelines` also returns `steps` (F-096, spec `changes/worklist-timeline-steps`): every step of the timeline, position order, `status` from `viewTimeline` (timeline rule, hold included), the same for every caller, no person data; built in memory, no extra statement." |
| Severity | Low |
| Status | applied (2026-12-16) |
| Apply note | Appended to the `worklist.*` row. |
