# Kaizen Entry — assessment/step-1-assessment

## Document Control

| Field | Value |
|---|---|
| Spec Path | `assessment/step-1-assessment` |
| Date | 2026-12-15 |
| Branch | docs/archive-done-specs-2026-12-15 (spec branch; apply-capable branch is `staging`) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks | 21 (15 server tasks in the triad; T-17…T-20 outside it; T-16, T-21 HITL never recorded) | tasks.md; execution.md § Archive Reconciliation |
| Reviewer FAIL rework attempts | 9 (T-3, T-6, T-7, T-9, T-11, T-12, T-13, T-14, T-15, ×1 each) | execution.md — Final status rows |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 (P-31 settled inline, no Pivot) | execution.md — T-4 |
| Budget tripwire | 1 (T-9: 96 % of ≈4,800 LOC at 10 of 21 tasks; re-estimated to ≈11,000) | execution.md § Budget re-estimate |
| PRODUCT_BUGs | n/a (no test-report.md) | — |
| Validation FAIL / WARN | n/a (no validation-report.md; absence accepted) | — |
| Tasks closed under `REVIEW_WAIVED` / `REVIEW_SKIPPED` | 0 / 1 (T-1, skip-eligible, no code) | execution.md — T-1 |
| Escaped defects (§3) | 0 recorded | — |
| Open HITL at production | 2 tasks, 5 real-MySQL forward pointers | execution.md:580, 791, 862, 924, 982 |

## Lessons

- **KZ-assessment--step-1-assessment-1 — HITL tasks and their forward pointers never gated the merge, so the code reached production with the real-MySQL checks never run.** (Product + Methodology, Medium)
  - Root cause: five Reviewer findings that the fakes could not settle were parked as "→ T-16 HITL (real MySQL)" forward pointers. T-16 was a task like any other, and nothing in the branch flow (branch → `dev` → `staging` → `main`) asked whether a spec's HITL tasks were run or waived before the merge. The client tasks then shipped outside the triad, and T-16 and T-21 stayed `[ ]` until this archive. The same shape appears in `assessment/ai-suggestions` (T-7, T-12), `escalation/round-2` (T-14 checks "before staging-center") and `escalation/round-2-live-result-list` (T6).
  - Evidence: execution.md:580, :791, :862, :924, :982 ("→ T-16 HITL"); tasks.md — T-16, T-21 `Status: [ ]`; execution.md § Archive Reconciliation (2026-12-15).
  - Related: KZ-admin-config--cycle-timelines-1 sends real-MySQL races to the HITL task; this lesson closes the other end — the HITL task must be run or waived by name before the merge.
  - Standardization: → P1 (local), P2 (upstream)

## Noted, not a lesson

- Persona drift at start (leader, reviewer, tester OUTDATED) was left unfixed on the branch (execution.md § 1).
- Third sighting of "fake-only evidence for a real adapter" (`toSQL()` pins only; `holdLockUntil` barrier in the HTTP concurrency suites) — the family of KZ-admin-config--cycle-timelines-1 and KZ-changes--review-live-presence-2.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `docs/specs/general-setup/task.md` (HITL task fields) |
| Edit | Add: "Merge gate: a spec whose HITL task is `[ ]` or `[~]` does not merge to `staging` until the HITL result is recorded in `execution.md` or waived by the owner by name with the owed checks listed. Every '→ T-n HITL' forward pointer is copied into that task's checklist when it is written." |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P2

| Field | Value |
|---|---|
| Kind | upstream |
| Target | methodology |
| Edit | Make HITL tasks a merge gate: a spec cannot reach the integration branch with an open HITL task unless the owner waives it by name, and the Leader copies each forward pointer addressed to a HITL task into that task's checklist at the time it is written (no pointer lives only in execution notes). |
| Severity | Medium |
| Status | upstreamed (2026-12-15, docs/specs/kaizen/upstream-2026-12-15.md) |

### P3

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Add source `assessment/step-1-assessment`: ≈4,800 production LOC planned, re-estimated to ≈11,000 (×2.3) at the T-9 tripwire; the estimate left out OpenAPI models, DTOs and SQL builders exposed for `toSQL()` tests (about a third of T-7…T-9). |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P4

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `AGENTS.md` (root) — Spec organization domain table (after the `ingestion` row) and `## Module Guides` index |
| Edit | Domain row: `` | `assessment` | Step-by-step assessment of loaded results: worklist, field validations, comments, ends, release to Reporting (`server/src/assessment/`) | ``. Index line: `` - `server/src/assessment/AGENTS.md` — assessment module: bindings (DD-1), lock order, unit of work and retries, release outbox, logging and privacy, testing. `` Also list `server/src/ingestion/AGENTS.md` if still missing. (From execution.md § Constitution Impact.) |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P5

| Field | Value |
|---|---|
| Kind | factual-sweep |
| Target | `docs/ux-ui/design.md` § 7 *Status vocabulary*, row "Result QA stage" |
| Edit | Stale: "Round 1: Pending · In review · Assessed by 1 assessor · Assessed by 2 assessors — Round 2: Pending · Assessed — Final: Quality assessed…". Replace with: "Pending · Returned to program · Clarification requested · Pending for TPB review · Pending PPU · Unresolved · Quality Assessed · Auto-validated (computed, never stored; listed only when filtered for)". |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P6

| Field | Value |
|---|---|
| Kind | factual-sweep |
| Target | `docs/trd/trd.md` § 5.1 MySQL entities |
| Edit | Add the `0009_assessment` tables: `result_assessments`, `assessment_field_validations`, `assessment_comments`, `comment_events`, `quick_comments`, `assessment_audit_events`, `assessment_releases` (outbox; unique `assessment_id`); plus `timeline_results.title` and end reason `released_qaed`. (Full text: execution.md § Constitution Impact.) |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P7

| Field | Value |
|---|---|
| Kind | factual-sweep |
| Target | `docs/trd/trd.md` § 7.3 Comment state machine and § 7.4 Closure |
| Edit | § 7.3: add `OPEN ──author, no SP answer, step 1 or 2 open──▶ WITHDRAWN`. § 7.4: Reporting is notified through `POST /api/qa/results/release` by an after-commit outbox (`assessment_releases`) retried with leases; `not_in_qa` counts as released; `not_found` / `other_phase` / `not_submitted` are final. Drop "Endpoint TBD, PRD OQ-2". (Full text: execution.md § Constitution Impact; re-verify against later round-2 states at apply.) |
| Severity | Medium |
| Status | applied (2026-12-15) |
