# Lead escalations not sent to the TPB — warning

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/lead-unsent-escalation-warning` |
| Source | Santi, 2026-12-21 (qatest walk "QA Test walkthrough 21 Dec", result 10336): the Lead escalated a comment, the TPB saw 0 results |
| Decision | Santi, 2026-12-21: option 2 — warn, do not move anything automatically |
| Branch | `feat/lead-unsent-escalation-warning` (from `origin/staging` `bfd7db15`) |

## Problem

A result reaches the Third-Party Broker only when the Lead **finishes** the round-2 review: the Lead row ends `escalated` (`scope.ts` `rowCovers`, `worklist.store.ts` `reviewerRowCondition`). Escalating a comment only stores a decision. A Lead who escalates and does not click Finish leaves the result invisible to the TPB. After the Lead step closes, a real Lead cannot finish any more and the step close does not end round-2 assessments (`step-close.service.ts` closes round 1 only), so the result stays stuck unless a QA Admin acts as Lead and finishes.

## Rejected

- Auto-send at the Lead step close (option 1): it would send a review the Lead never confirmed. A QA-flow change (🔴).
- Do nothing (option 3).

## Requirements

- **LUE-R-1** "Escalated, not sent" = a round-2 membership, open (`ended_at IS NULL`) and `pending`, whose Lead row (the timeline's `lead_assessors` step) is still `pending` and holds a `comment_decisions` row `role_code = 'LEAD_ASSESSOR'`, `decision = 'escalate'`, on a comment not withdrawn and not deleted (the live rule of `hasLiveEscalate`). The worklist counters carry the count as `counters.roundTwoLead.unsent` (same scope as `total`; filters do not change it).
- **LUE-R-2** Each worklist row carries `leadUnsent` (boolean). The Results table shows a "Not sent to TPB" chip under the status.
- **LUE-R-3** The worklist takes `unsent=true` (any other value is 400): only the rows of LUE-R-1. The Results page keeps it in the URL (`?unsent=true`) and as an applied-filter chip.
- **LUE-R-4** Results page notice, for a Lead of the timeline or an Admin only, when `unsent > 0`:
  - Lead step not closed: "N results have escalated comments that have not reached the Third-Party Broker yet. Open each one and click Finish before the Lead step closes (date): the TPB sees a result only after that."
  - Lead step closed, Admin: "… the Lead step closed before Finish was clicked. Open each one, act as Lead Assessor and click Finish to send them."
  - Lead step closed, Lead: "… Ask a QA Admin to send them."
  - A "Show them" / "Show all results" button toggles the LUE-R-3 filter.
- **LUE-R-5** Review page footer, Lead round 2, while Finish is available and at least one field is escalated: "The TPB sees the escalated field(s) only after you finish."

## Non-goals

No email, no change to who sees what, no change to Finish, the step close or the TPB scope. Overview is not touched.

## Verification

- Server: `worklist.store-lead-unsent.spec.ts` (SQL text of the rule, row column, counters sum, filter), service/store/e2e key-set pins updated.
- Front: `results.mapper.spec.ts` (`leadUnsentText`, row flag).
- qatest walk: timeline 63, result 10336 (escalated, not finished) — the Admin sees the notice and the chip; acting as Lead and clicking Finish clears both and the TPB sees the result.
