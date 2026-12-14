# Proposal: Lead review and program answers, after MG's call of 2026-12-14

| Field | Value |
|---|---|
| Type | Change |
| Deliverable | software |
| Spec Path | `changes/lead-review-mg-feedback` |
| Approval Mode | gated |
| Proposal approved | Santi, 2026-12-14 (all five items, one branch, back end and front in parallel) |
| Source | Call Santi + Angel + Mariagiulia (MG), 2026-12-14. MG walked the 2024–2025 user manuals for the Lead assessor and the Science Program and asked for the changes below before step 3 opens (planned: Wednesday 2026-12-16, at night) |
| Owner | Back end: Santi. Front: Yeck. Both work on this branch in parallel |
| Branch | `feat/lead-review-mg-feedback`, from `origin/staging` `b1544e90` |
| Extends | `escalation/round-2` (Lead decisions, FR-8, FR-11) · P2-3911 SP view (program responses) |
| Front contract | `front-contract.md` (this folder): what the front may rely on, item by item |

## 1. Why

MG's rule for the Lead assessor (round 2, step 3):

- Every result that got a comment on a **core field** in round 1 comes back to the Lead.
- The Lead acts on core fields only. For each core comment the Lead either **validates** what is reported now (no justification needed) or **highlights** it (in QA: *Escalate to TPB*) with a comment that the TPB reads.
- This applies to **every** core comment, accepted ones included: a program can accept a comment and then not make the change. The Lead must be able to see that and escalate it.
- The Lead sees the original value and the current value, so it is clear whether the program changed the field.

On the Science Program side, MG asked to remove *Request clarification* (nobody returns it to the assessor, so it gets stuck). That was the most urgent point of the call.

## 2. Today vs. change

| # | Today | Change | Who |
|---|---|---|---|
| 1 | The Lead can decide only `disagreed`, `open` and `clarification_requested` comments (`server/src/assessment/round-two-rules.ts`, `ROUND_ONE_DECIDABLE_STATES`; `comment-transitions.ts`, `LEAD_FROM_STATES`). An **accepted** comment shows in the thread with no button | An `accepted` / `accepted_with_comment` round-1 comment on a **core** field can be escalated: `choices: ['escalate']`. It is **optional**: it never blocks validating the field or finishing the review. At the end it becomes `escalated` and reaches the TPB like any other escalation | Back: Santi · Front: Yeck |
| 2 | The view already shows `updated` per field, the F-064 `previous` value (round-1 snapshot) for changed fields, and "Value when commented" in the thread | No back-end change. Front: when the program **accepted** and the field is **not** `updated`, show it plainly ("Not changed since round 1"). Colour the program's answer: red for Disagreed, green for Accepted | Front: Yeck |
| 3 | The SP view offers *Request clarification* (`client/src/app/pages/sp/sp-format.ts`); the server stores it (`sp-view/dto/sp-response.body.ts`) | The server refuses a **new** `request_clarification` (400). Stored ones are kept: an open clarification can still be answered by the assessor, and in round 2 the Lead decides it like a disagreement (unchanged). Front: remove the button | Back: Santi · Front: Yeck |
| 4 | The SP view has two buttons, *Accept* (no text) and *Accept with comment* (text required) | **One** *Accept* button with a box labelled **"Your comment (Optional)"**. Empty → send `accept`; with text → send `accept_with_comment`. No back-end change, no migration. *Disagree* keeps its mandatory comment (unchanged) | Front: Yeck |
| 5 | *Agree with the program* needs a comment of 1–2,000 characters | The comment becomes **optional** for `agree_program` (MG: validating needs no justification). `escalate` keeps it mandatory: that text is what the TPB reads | Back: Santi · Front: Yeck |

## 3. How the Lead's round works after the change

1. The Lead opens a re-submitted result. Core fields are actionable; the rest is context (unchanged).
2. Per core comment of round 1:
   - **Disagreed / open / clarification requested** (must decide): *Agree with the program* (comment optional, field turns green) or *Escalate to TPB* (comment required, field stays grey).
   - **Accepted** (may decide): if the program made the change, the Lead just validates the field. If it did not (field not `updated`, value unchanged), the Lead clicks *Escalate to TPB* and writes why.
3. The review ends as today: every core field green → Quality Assessed by itself; otherwise *Finish review* → Pending for TPB review.
4. The TPB sees the escalated accepted comment like any other escalation: *Agree with the program* or *Agree with the assessor* (→ PPU case).
5. Nothing the Lead writes is visible to the program (unchanged).

## 4. Out of scope (noted from the same call, separate work)

- Pencil link from a QA comment straight to the field in Reporting (spec `changes/review-open-in-reporting` exists).
- SP landing pie charts (validated / pending), "My results" / "My submissions" filters, more filters.
- QA assessor guidance document link (MG to send the document).
- A small test batch in January covering every case (new, updated, KP, package), to be agreed with Nicoleta.

## 5. Order of work (one commit per item)

1. Item 1, back end: rules, transitions, `decisionRequired` in the view, tests.
2. Item 3, back end: refuse new `request_clarification`, tests.
3. Item 5, back end: optional body for `agree_program`, tests.
4. Items 1–5, front (Yeck), on the same branch, following `front-contract.md`.
5. `docs/qa-context.md` § Lead updated (source: MG, 2026-12-14).
6. qatest walk: one accepted-but-unchanged comment, one disagreement, one stored clarification; escalate, finish, open the TPB case. Then `dev` → `staging` with Yeck's OK.
