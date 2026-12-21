# Kaizen Entry — changes/lead-unsent-escalation-warning

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/lead-unsent-escalation-warning` |
| Date | 2026-12-21 |
| Branch | `feat/lead-unsent-escalation-warning` (spec branch; staging `94c03c3f`) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Reviewer FAIL rework attempts | 0 | proposal-only, no harness |
| HALTs / FATAL_FAILs | 0 | — |
| Pivots | 0 | — |
| PRODUCT_BUGs | 0 | unit, e2e, build green |
| Validation FAIL / WARN | 0 / 1 (Admin notice before Finish not captured) | archive-summary.md § 8 |
| `/akili-quick` escalations | 0 | — |
| Tasks closed under `REVIEW_WAIVED` / `REVIEW_SKIPPED` | 0 / 0 | — |
| Escaped defects | 1: a UX gap that reached the qatest walk (TPB saw 0 results) | proposal.md § Problem |
| Test pins broken by the change | 7 spec files (key sets, `SUM` counts, OpenAPI required lists), none listed beforehand | session, 2026-12-21 |

## Lessons

- **KZ-changes--lead-unsent-escalation-warning-1 — An action that takes effect only on Finish needs a visible "not sent yet" state.** (Product, Medium)
  - Root cause: *Escalate to TPB* only stores a decision; the TPB scope reads the Lead row ended `escalated`. No screen told the Lead that, and the step close does not end round-2 rows, so an unfinished escalation stayed invisible to the TPB.
  - Evidence: proposal.md § Problem; `scope.ts` `rowCovers`; `step-close.service.ts` (round 1 only).
  - Standardization: → P2

## Noted, not a lesson

- Claude switched branch in the shared checkout `D:\PRMS\onecgiar_qa` while another session had uncommitted work there. It was caught and reverted with nothing lost. The rule already exists (`AGENTS.md`, Concurrency: one session per checkout, extra sessions use `git worktree`). One occurrence: it feeds the recurrence check.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/assessment/AGENTS.md` — `counters.roundTwoLead` row (line 130) |
| Edit | Append: "changes/lead-unsent-escalation-warning adds `unsent`: open, `pending` round-2 memberships whose Lead row is still `pending` with a live `LEAD_ASSESSOR` `escalate` decision (`leadUnsentSql()`); the same rule is the row flag `leadUnsent` and the `unsent=true` filter." |
| Severity | Low |
| Status | pending |

### P2

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `docs/qa-context.md` — § flow, item 3 (Lead assessor), new sub-bullet |
| Edit | "- **Escalated, not sent:** escalating only stores the Lead's decision; the TPB sees the result once the Lead clicks *Finish review*. After step 3 closes only a QA Admin acting as Lead can finish it. The Results page warns the Lead and the Admin and marks those rows *Not sent to TPB*; nothing is sent automatically. *(Santi, 2026-12-21; spec `changes/lead-unsent-escalation-warning`)* (KZ-changes--lead-unsent-escalation-warning-1)" |
| Severity | Medium |
| Status | pending |

### P3

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | `docs/specs/kaizen-log.md` — `KZ-ingestion--timeline-sync-2` |
| Edit | Recurrence 3 → 4; add `changes/lead-unsent-escalation-warning` to Source Spec (a new worklist column broke 7 key-set / `SUM`-count / OpenAPI pins, none listed beforehand). |
| Severity | Medium |
| Status | pending |
