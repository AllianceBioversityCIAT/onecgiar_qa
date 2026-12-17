# Front contract: Lead "Not implemented" highlight (QA-02 a)

For Yeck. Spec `changes/lead-not-implemented-highlight` (LNI-R-1..R-10). What the front may rely on, per reader. Everything not listed keeps the contract of `escalation/round-2/front-contract.md` and `changes/lead-review-mg-feedback/front-contract.md`. Live shape: Swagger UI (`/api/v1/docs`), `AssessmentThreadItemModel`.

## Review first

1. One new decision value, `not_implemented`, and one new comment state with the same name. No new route.
2. The Lead is offered it only on an **accepted core** comment, only when the timeline has a **PPU step**, and it needs a text.
3. The TPB never decides it and never sees a result whose only highlights are not-implemented. The PPU closes it with the existing *Done*.
4. The program keeps reading *Accepted*.

## 1. The choice (Lead, round 2)

| Item | Contract | Source |
|---|---|---|
| Value | `not_implemented` (label: *Not implemented*) | `server/src/assessment/dto/decide-comment.body.ts:14-19` |
| Call | `PUT /api/v1/timelines/:timelineId/results/:resultCode/assessment/decisions/:commentId` with `{ decision: 'not_implemented', body }`; `DELETE` on the same path clears it | `assessment.controller.ts:211-212, 250-251` |
| Text rule | `body` is **required**, trimmed, 1 to 2,000 characters (as `escalate`). Missing or empty: 400 `VALIDATION_FAILED` | `decide-comment.body.ts:35` (only `agree_program` and `ppu_done` may omit it); `server/src/common/error-codes.ts:18-21` |
| Where offered | A round-1 comment in state `accepted` or `accepted_with_comment`, on a **core** field, in a round-2 Lead review, **and** the timeline has a PPU step | `round-two-rules.ts:179-182` |
| Optional | Never blocks validating the field or *Finish review*; never counted in the "to decide" number (`decisionRequired` stays `false` on accepted items) | `round-two-rules.ts:179-182` (accepted states are not required states) |
| Changed before the end | Only the last decision counts: switch to `escalate` or `DELETE` it | LNI-R-1 |

Each `thread[]` item already carries `decidable` and `choices`. Offer exactly `choices`:

| Round-1 comment | `choices` | Source |
|---|---|---|
| Core field; `accepted`, `accepted_with_comment`; timeline **with** a PPU step | `['escalate', 'not_implemented']` | `round-two-rules.ts:179-182` |
| Core field; `accepted`, `accepted_with_comment`; timeline **without** a PPU step | `['escalate']` | `round-two-rules.ts:182` |
| Core field; `disagreed`, `open`, `clarification_requested` | `['agree_program', 'escalate']` (unchanged; never `not_implemented`) | `round-two-rules.ts:186` |
| Non-core field; `accepted`, `accepted_with_comment` | `[]` | `round-two-rules.ts:181` |
| Non-core field; `disagreed`, `open`, `clarification_requested`; the Lead's scope is `all` (the previous round ended `not_finished`) | `['agree_program']` (unchanged; never `not_implemented`) | `round-two-rules.ts:34-35, 46, 184-186` |
| Non-core field; any state; the Lead's scope is `core` (every other result) | `[]` (the field is not actionable) | `round-two-rules.ts:46, 174` |
| Deleted comment | `[]` | `round-two-rules.ts:174` |
| Review ended | `[]` | `assessment-view.ts:807-808` |
| Any reader other than the Lead | `[]` | `round-two-rules.ts:173` |

- **Own comment.** `not_implemented` never appears in `choices` of the Lead's **own** round-2 comment: it stays `['escalate']` while the comment is `open` (`round-two-rules.ts:177`). The model enum of `AssessmentOwnCommentModel.choices` lists the value, the server never emits it there (`models/assessment.model.ts:354`).
- **Refused post.** Posting `not_implemented` where it is not offered (disagreed or open comment, non-core field, own comment, deleted comment, no PPU step, a role other than Lead) is 409 `ASSESSMENT_DECISION_INVALID` and nothing is stored (`assessment.service.ts:2799`; `error-codes.ts:448-451`). Gate the control on `choices`.
- **Highlight.** A live `not_implemented` highlights its field like `escalate`: the field turns grey, a green mark is cleared, and `agree_program` is no longer offered on the other comments of that field (`assessment-view.ts:771-779`, `assessment.service.ts:410-420`). *Check all* is refused whole with `ASSESSMENT_FIELD_ESCALATED`, as beside an escalation.

### Finish review (Lead)

`POST …/assessment/finish` (`assessment.controller.ts:292`):

| Situation at *Finish* | Result |
|---|---|
| Not-implemented decisions and **no** escalation | Review ends `escalated`; the result goes **straight to the PPU** and reads *Pending PPU*. A not-implemented decision counts as decided (no `ASSESSMENT_CORE_UNDECIDED`) |
| Both kinds | Ends `escalated`; goes to the TPB first (section 3) |
| Not-implemented decision, timeline has **no** PPU step (the step was removed after the decision) | 409 `ASSESSMENT_PPU_STEP_MISSING`, nothing written (`assessment.service.ts:1553`; `error-codes.ts:462-466`). Show the server message; the Lead clears the decision or an admin adds the PPU step |
| Every core field green | `quality_assessed` as today (a not-implemented field is never green) |

The comment state changes at the end: an accepted comment with a live `not_implemented` decision becomes state `not_implemented` (`assessment.service.ts:1642-1646`; transition `comment-transitions.ts:99-109`).

## 2. State and wording

| Where | Value | Words |
|---|---|---|
| Comment `state` (all readers except the program) | `not_implemented` | *Not implemented* (`comments-export.rows.ts:107`) |
| Lead decision word | `not_implemented` | *Not implemented (to PPU)* (`comments-export.rows.ts:117`) |
| Result status, straight route | `pending_ppu`, then `unresolved` once the PPU step closes | *Pending PPU* / *Unresolved* (`qa-status.ts:50-51`); never *Pending for TPB review* |

## 3. How each reader sees a not-implemented case

| Reader | What they see |
|---|---|
| **Lead** | The choice above. After the end the comment reads `not_implemented`. In the round-2 counts the result is in **Escalated**: a not-implemented-only result is counted as Escalated, whatever the PPU does later (`worklist.store.ts:443-452`, bucket reads the Lead row `escalated`) |
| **TPB** | **Never a result with only not-implemented cases**: not in its list, not in its counts, not in the Overview lane; opening it by URL is the usual 404 (`worklist.store.ts:502-505`, TPB covers only when `leadEscalated && !ppuStraight`; `test/assessment-round-two-straight-ppu.e2e-spec.ts:88-96`). In a **mixed** result the TPB decides only the escalated comments. The not-implemented comment is **listed in the thread as context only**, `decidable: false`, `choices: []`, `state: 'not_implemented'`; deciding it is 409 `ASSESSMENT_DECISION_INVALID` (`round-two-rules.ts:243`; `test/assessment-round-two-tpb-ni.e2e-spec.ts:110-123`). Its field stays grey for the TPB, whatever the TPB marks on the escalated comments |
| **PPU** | Gets the result straight (*Pending PPU*), or after the TPB's *Finish* in a mixed result. A case is a comment in state `tpb_sided_assessor` **or** `not_implemented`. For a not-implemented case `choices` is `['ppu_done']` (`round-two-rules.ts:299-301`). *Done* turns the field green; clearing a Done never ends the result; the result ends Quality Assessed, with one release, on the Done that leaves no case open while every core field is green. A mixed result shows both kinds: tell them apart by `leadDecision.decision` (`not_implemented` vs `escalate`) and by the presence of `tpbDecision` (`models/assessment.model.ts:263-275`) |
| **Admin** | Reads *Pending PPU* / *Unresolved* in lists and counts, never *Pending for TPB review* for the straight route. Highlight column in the export (section 5) |
| **Program (SP view and SP export)** | Reads the comment as its **own latest response**: *Accepted* or *Accepted with comment*, never *Not implemented* (`sp-view/sp-state.ts:14-21`). The SP view screen shows no Lead decision at all. The one exception is the SP export's *Lead assessor decision* column, which already names the Lead's decision (*Escalated to TPB*) and so reads *Not implemented (to PPU)* (section 5). |

## 4. Rules the front must not infer

- Do not derive a TPB route from `status` alone: a *Pending PPU* result may have had no TPB step at all.
- Do not show *Not implemented* as a comment state on the program's screens: the SP view keeps *Accepted*. Only the SP export's *Lead assessor decision* cell names it.
- Do not offer *Done* on a not-implemented comment to anyone but the PPU (or an Admin acting as PPU): only that reader gets `choices: ['ppu_done']`.

## 5. Export columns

| Export | Change | Source |
|---|---|---|
| Admin comments export (F-061) | New column **Highlight** after *Lead assessor comment* (the header grows from 28 to 29). Values: `Escalated to TPB` (Lead decision `escalate`), `Not implemented (PPU)` (`not_implemented`), or empty. *Lead assessor decision* reads `Escalated to TPB` or `Not implemented (to PPU)`. *Comment state* reads `Not implemented` | `comments-export.rows.ts:14-47, 120-124, 211` |
| SP export (QA-24) | The *Lead assessor decision* cell reads `Not implemented (to PPU)`; *Comment state* reads the program-side state (*Accepted*). It names **no reviewer** (role only) | `sp-view/sp-export.rows.ts:110-124` |

The `.xlsx` is opened by header name or by position: any reader that indexes columns by number must shift *TPB decision*, *TPB comment* and *PPU* by one.

## 6. Rollout

- Migration `0030_lead_not_implemented` (additive enum members, manual down script under `server/drizzle/rollback/`); applied by the `dev` pipeline. See `qatest-walk.md`.
- A front that ignores the new value keeps working except that it would not render the choice, the state word or the *Highlight* column.
