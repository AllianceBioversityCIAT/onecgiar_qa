# Proposal: count the Lead's round-2 work by result state

| Field | Value |
|---|---|
| Type | Change |
| Deliverable | software |
| Spec Path | `changes/lead-round-two-counts` |
| Ticket | QA-03 (qa-task-list, P1) |
| Stack (detected) | NestJS (`server/package.json`) → nestjs-feature, nestjs, nestjs-data, nestjs-testing · Angular (`client/package.json`) → angular-developer (not touched here) |
| Approval Mode | gated |
| Proposal approved | Santi, 2026-12-15 ("apruebo la propuesta de QA-03 (opción A), sigue con specify") |
| Source | MG, QA call 2026-12-14 (20:37–24:30), relayed in the brief from `onecgiar-qa-a1` at Santi's request; agreement with Yeck on Slack 2026-12-14 19:02 (no new button; counts + pie on the front). Sources supplied by the brief; no Jira link, no Figma |
| Owner | Santi (back end). Front: Yeck (counts + pie) |
| Branch / worktree | `feat/lead-round-two-counts` from `origin/staging` `fbd41d10`, worktree `D:\PRMS\onecgiar_qa-qa03` |
| Depends on | none (reads existing round-2 data) |
| Parallel-safe | yes with QA-11 (different files except `worklist.model.ts` / `worklist.store.ts`, which QA-11 also touches — merge order handles it) |
| Verified at | `origin/staging` `fbd41d10` |

## 1. Intent

MG needs to tell apart, in the Lead's round 2, "assessed in round 2 and validated" from "not yet assessed" — and to count them. The old platform had an explicit "validate" action. Here the Lead already closes with **Finish assessment**, so the back end only has to count what the Lead's finish produced.

## 2. Problem / Current Behavior

| # | Today | Source |
|---|---|---|
| C1 | The worklist returns `counters`: `pending`, `finished`, `total`, `autoValidated`, `byStatus` (every QA status). Same scope as `total`; filters do not change it | `server/src/assessment/models/worklist.model.ts:193-240`; `server/src/assessment/worklist.service.ts:425-470` |
| C2 | Counters come from one grouped statement over the caller's scope: QA status × the current step's assessment status | `server/src/assessment/worklist.store.ts:764-783` (`buildCountQuery`) |
| C3 | The Lead's round-2 finish writes the step-3 assessment as `quality_assessed` (all validated) or `escalated` (≥ 1 escalate); unfinished is `pending` or no row | `server/src/database/drizzle/schema/result-assessments.ts:20-26`; `server/src/assessment/round-two-rules.ts` (FR-11/12/13) |
| C4 | There is already a SQL helper for "the membership's Lead row ended `escalated`" and for the Lead step position | `server/src/assessment/worklist.store.ts:294-320` (`leadEscalatedSql`, Lead step position) |
| C5 | `byStatus` mixes round 1 and round 2 and moves on after the Lead (an escalated result becomes `pending_tpb_review`, then `pending_ppu` / `unresolved` / `quality_assessed` after TPB/PPU) — so it cannot answer "how much has the Lead done in round 2" | `server/src/assessment/qa-status.ts:16-31`; `worklist.service.ts:172-213` |
| C6 | The system ends assessments only at the step-1 close; no round-2 Lead row is ended by the system | `server/src/assessment/step-close.service.ts` (`CLOSE_STEP_POSITION`); `result-assessments.ts:28-36` |

## 3. Proposed Outcome

Each worklist page answers, for the round-2 memberships of the caller's scope:

| Count | Meaning |
|---|---|
| **Validated** | The Lead finished and validated everything (Lead row `quality_assessed`) |
| **Escalated** | The Lead finished with at least one Escalate (Lead row `escalated`) — **stays here** after TPB/PPU act, because it measures the Lead's work |
| **Not yet assessed** | Round 2 is open for the result and the Lead has not finished |

All three are 0 on a timeline (or scope) with no round-2 memberships. Yeck draws the counts and the pie.

## 4. Scope

- A new block in the worklist `counters`, e.g. `roundTwoLead: { validated, escalated, notYetAssessed }`, same scope as `total` (filters and page do not change it).
- Computed from the existing Lead (step `lead_assessors`) assessment row of each round-2 membership — no new column, **no migration**.
- OpenAPI on `WorklistCountersModel`, and `front-contract.md` for Yeck.

## 5. Non-Goals

- No new button or action for the Lead (agreed with Yeck).
- Front-end (counts + pie) — Yeck.
- Changing `pending` / `finished` / `byStatus` or any QA status.
- Counts for the TPB or PPU work (they already have their own counters, C1).
- Round-1 counts.

## 6. Affected Users, Systems, And Specs

| Who / what | Effect |
|---|---|
| Lead assessors, QA Admin (and MG through the Admin view) | See round-2 Lead progress at a glance |
| `server/src/assessment/worklist.{store,service}.ts`, `models/worklist.model.ts`, `test/support/in-memory-assessment.ts` | New counter block |
| Specs | `escalation/round-2` (Lead finish rules), the worklist counters specs (F-010, P2-3916, P2-3917), `changes/result-origin-new-updated` (QA-11, same files — on hold until PR #23) |

## 7. Visual Reference

- Source: None.
- Notes: back end only. Yeck designs the counts and the pie.

## 8. Requirement Delta Preview

### ADDED Requirements
- The worklist counters carry `roundTwoLead` with `validated`, `escalated`, `notYetAssessed` over the caller's round-2 memberships.
- An escalated result keeps counting as Escalated whatever TPB/PPU do later.
- 0/0/0 when the scope holds no round-2 membership.

### MODIFIED Requirements
- `WorklistCountersModel` gains one property (additive).

### REMOVED Requirements
- None.

## 9. Approach Options

| Option | How | For | Against |
|---|---|---|---|
| **A. Counter block from the Lead row (recommended)** | Extend the counters read with the Lead step's assessment status of each round-2 membership; sum into three numbers | Measures exactly the Lead's work; stable after TPB/PPU; one query change; no migration | Needs a careful definition for ended round-2 memberships (Q1) |
| B. Derive from `byStatus` on the front | Yeck sums `quality_assessed` / `pending_tpb_review`… | No back-end change | Wrong: mixes round 1 and 2, and an escalated result leaves `pending_tpb_review` once TPB acts (C5) |
| C. New endpoint for round-2 stats | Separate route | Isolated | More surface, a second call per page, same data |

## 10. Recommended Approach

**Option A.** One additive counter block, computed in the same read as today's counters, from data the Lead's finish already writes. Smallest correct path; no migration.

## 11. Risks, Dependencies, And Open Questions

| # | Item | Proposal |
|---|---|---|
| R1 | Same files as QA-11 (`worklist.store.ts`, `worklist.model.ts`, in-memory fake) | Both additive; whoever merges second resolves a small conflict. QA-11 is held until PR #23 |
| R2 | Scope of the counts: caller vs whole timeline | Caller scope, like every other counter (an Admin sees the whole timeline; a Lead sees their own results) |
| Q1 | A round-2 membership that **ended without a Lead finish** (removed from Reporting, `removed` / `removed_not_submitted`): which bucket? | **Decided** (coordination session `onecgiar-qa-a1`, Santi-delegated, 2026-12-15): no bucket; it stays visible in `byStatus`. The contract documents that `validated + escalated + notYetAssessed` may be less than the round-2 total for that reason | — *Note after Judgment Day: `removed` / `removed_not_submitted` are round-1 states; the round-2 case is an ended (`released_qaed`) or Auto-validated membership, see requirements RTL-R-2.*
| Q2 | Should a TPB-only or PPU-only caller get the block? | **Decided** (same, 2026-12-15): yes, over their own scope, informational |
| Q3 | Pie labels and colours | Yeck |

Kaizen: KZ-auth--user-management--core-2 — size tests from the gates (store SQL spec, service sums, e2e by Lead outcome, OpenAPI), not by ratio.

## 12. Success Criteria

- On a timeline in round 2, a Lead finish with all validated moves one result from Not yet assessed to Validated; a finish with an escalate moves it to Escalated, and it stays Escalated after TPB/PPU finish.
- A timeline with no round 2 returns 0/0/0.
- Existing counters (`pending`, `finished`, `total`, `autoValidated`, `byStatus`) are unchanged; existing suites pass with no behaviour assertion edited.
- Qatest walk on timeline 58 ("Full Test with Cami") after its step-3 load (2026-12-15 18:00 Bogotá).

## 13. Next Step

```text
/akili-specify changes/lead-round-two-counts
```
