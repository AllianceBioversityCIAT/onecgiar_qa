# Proposal: Lead review and program answers, after MG's call of 2026-12-14

## 1. Document Control

| Field | Value |
|---|---|
| Type | Change |
| Deliverable | software |
| Spec Path | `changes/lead-review-mg-feedback` |
| Slug | `lead-review-mg-feedback` — given by the user (path argument) |
| Stack (detected) | NestJS (`server/package.json`) → nestjs-feature, nestjs, nestjs-auth, nestjs-data, nestjs-testing, nestjs-production · Angular (`client/package.json`) → angular-developer · Tailwind CSS (`client/package.json`) → tailwind-design-system |
| Approval Mode | gated — Santi, 2026-12-14: *"todo lo debemos de hacer con akili … hacemos el propose, specify y luego ejecutamos"* |
| Scope approved | Santi, 2026-12-14: all five items, **one branch**, back end (Santi) and front (Yeck) in parallel |
| Source | Teams call Santi + Angel + Mariagiulia (MG), 2026-12-14 (transcript `Call with Jarrin, and 1 other.docx`, 34 min). No Jira ticket |
| Visual source | None. MG walked the 2024–2025 user manuals (Lead assessor, Science Program); no mockup |
| Owner | Back end: Santi (items 1, 3, 5). Front: Yeck (items 1–5) |
| Branch | `feat/lead-review-mg-feedback`, from `origin/staging` `b1544e90` |
| Deadline | Before step 2 → step 3 of the December batch: MG moves it Wednesday 2026-12-16 at night |
| Depends on | `escalation/round-2` (built, in production) · P2-3911 SP view (built, in production) |
| Parallel-safe | no — shares `server/src/assessment/**` with the review-page work on staging |
| Front contract | `front-contract.md` (this folder), already pushed so Yeck can start |

## 2. Intent

Let the Lead assessor run round 2 the way MG expects:

- act on **every** core comment of round 1, accepted ones included;
- validate what is reported now **without** a justification, or **highlight** (in QA: *Escalate to TPB*) with a comment the TPB reads;
- see whether the program really changed the field.

On the program side, remove *Request clarification* and merge the two *Accept* buttons into one with an optional comment.

## 3. Problem / Current Behavior

| # | Today | Source |
|---|---|---|
| P1 | The Lead can decide only round-1 comments in `disagreed`, `open` or `clarification_requested`. An `accepted` / `accepted_with_comment` comment shows in the thread with no button, so the Lead cannot escalate a comment the program accepted but did not implement | `server/src/assessment/round-two-rules.ts:136-161` (`ROUND_ONE_DECIDABLE_STATES`, `isDecidable`) · `server/src/assessment/comment-transitions.ts:42-46` (`LEAD_FROM_STATES`) |
| P2 | The workaround (the Lead writes an own comment and escalates it, round-2 OQ-5) reaches the TPB unlinked from the assessor's thread | `docs/specs/escalation/round-2/requirements.md:422` (OQ-5) · `round-two-rules.ts:156-159` |
| P3 | Undecided comments block validating a field and are what the "N to decide" counter counts; both derive from `isDecidable`, so widening it naively would make accepted comments **mandatory** | `round-two-rules.ts:174-193` (`undecidedCommentFields`) · `client/src/app/pages/workspace/review/review.mapper.ts:699` (`pending: t.decidable && !t.decision …`) |
| P4 | *Agree with the program* requires a comment of 1–2,000 characters; MG says validating needs no justification | `server/src/assessment/dto/decide-comment.body.ts:58-63` (body optional only for `ppu_done`) |
| P5 | The SP view offers *Request clarification*, and the server stores it. MG: nobody returns it to the assessor, it gets stuck — the most urgent point of the call | `client/src/app/pages/sp/sp-format.ts:80` · `server/src/assessment/sp-view/dto/sp-response.body.ts:36-42` (`@IsIn(spResponseKinds)`) |
| P6 | The SP view has two accept buttons: *Accept* (no text) and *Accept with comment* (text required) | `client/src/app/pages/sp/sp-format.ts` (response kinds list) · `sp-response.body.ts:14-15, 52-58` (`accept` refuses a body) |
| P7 | Already right, no change: per-field `updated`, the F-064 `previous` value for changed fields, "Value when commented" in the thread, core-only writes, Finish review → Pending for TPB review / auto Quality Assessed | `server/src/assessment/assessment.service.ts:3913-3942` (`earlierSnapshotOf`) · `docs/specs/escalation/round-2/requirements.md` FR-3, FR-4, FR-5, FR-11, FR-12 |

## 4. Proposed Outcome

1. On an **accepted** round-1 comment of a core field, the Lead sees one choice: *Escalate to TPB* (comment required). It is **optional**: it never blocks validating the field or finishing the review. At the end the comment becomes `escalated` and reaches the TPB like any other escalation.
2. The Lead sees plainly when the program accepted and the field did **not** change; the program's answer is coloured (red Disagreed, green Accepted). *Front only; the data is already there.*
3. The server refuses a **new** *Request clarification*; stored clarifications stay readable, answerable by the assessor, and decidable by the Lead.
4. The program sees **one** *Accept* with "Your comment (Optional)". *Front only; the server already takes both kinds.*
5. *Agree with the program* takes an **optional** comment; *Escalate* keeps it required.

## 5. Scope

| Item | Back end (Santi) | Front (Yeck) |
|---|---|---|
| 1 Escalate accepted | `isDecidable` + transitions + new `decisionRequired` per thread item; `undecidedCommentFields` counts required items only; tests | One *Escalate to TPB* button on accepted items; "to decide" counter uses `decisionRequired` |
| 2 Changed or not | — | "Not changed since round 1" note; red / green answer |
| 3 No clarification | Refuse new `request_clarification` (400 on `kind`); tests | Remove the option |
| 4 One Accept | — | One button, optional comment, picks `accept` / `accept_with_comment` |
| 5 Optional agree comment | `agree_program` body optional; tests | Editor says "(optional)" for Agree |
| Docs | `front-contract.md`; `escalation/round-2` contract note; `docs/qa-context.md` § Lead (source: MG, 2026-12-14) | — |

## 6. Non-Goals

- Pencil link from a QA comment to the Reporting field (`changes/review-open-in-reporting`).
- SP landing pie charts, "My results" / "My submissions" and other filters, QA guidance link.
- Any TPB or PPU rule change: an escalated accepted comment uses the existing TPB flow.
- Removing `request_clarification` from the schema or migrating stored rows (no migration).
- A January test batch (to agree with Nicoleta).

## 7. Affected Users, Systems, And Specs

| Who / what | Effect |
|---|---|
| Lead assessor | Can escalate accepted comments; agree without comment |
| Science Program | No *Request clarification*; one *Accept* |
| TPB | May receive escalated comments whose program answer was *Accepted* |
| Assessor, Admin | Unchanged (Admin acting as Lead follows the Lead rules) |
| Specs | `escalation/round-2` (FR-8 decidable states, contract § 3.1) · P2-3911 SP view (response kinds) |
| Code (back) | `round-two-rules.ts`, `comment-transitions.ts`, `assessment-view.ts` (thread item), `dto/decide-comment.body.ts`, `sp-view/dto/sp-response.body.ts`, OpenAPI, tests |
| Code (front, Yeck) | `pages/workspace/review/review-lead-thread.*`, `review.mapper.ts`, `pages/sp/sp-format.ts`, `sp-response-form.ts` |

## 8. Visual Reference

- Source: None.
- Location: —
- Notes: back end has no UI. Front changes are small and follow the existing thread and SP response form; Yeck styles them. MG's reference was the 2024–2025 user manuals (red box = program disagreed, green = accepted).

## 9. Requirement Delta Preview

### ADDED Requirements

- A Lead may escalate an `accepted` / `accepted_with_comment` round-1 comment on a core field; the decision is optional.
- Each round-2 thread item carries `decisionRequired` (true for `disagreed`, `open`, `clarification_requested`).

### MODIFIED Requirements

- round-2 FR-8: decidable states widen to the accepted ones with `choices: ['escalate']`; "undecided" (validation block, counter) counts required items only. Finish rule FR-11 unchanged (a grey core field still needs an escalate).
- round-2 FR-8: the comment of `agree_program` becomes optional (0–2,000); `escalate` stays 1–2,000.
- P2-3911 SP response: one *Accept* in the UI (both kinds kept on the wire).

### REMOVED Requirements

- P2-3911: a program can no longer **send** *Request clarification*. Stored ones keep working.

## 10. Approach Options

| Option | What | Pros | Cons |
|---|---|---|---|
| A — Widen `isDecidable`, split "required" | Accepted states → `['escalate']`; a separate required-states list feeds `undecidedCommentFields` and the new `decisionRequired` | Reuses decisions, transitions, finish and TPB as they are; one rule file; no migration | Touches the round-2 rule the TPB/PPU code reads; needs regression tests on the required set |
| B — Keep the Lead's own escalated comment (OQ-5) and only improve the UI | Front pre-fills an own comment linked to the accepted one | No back-end rule change | The TPB sees a new comment, not the assessor's thread; needs a link field anyway; not what MG asked |
| C — New decision kind `highlight` | A third Lead decision for accepted comments | Explicit in data | New enum value, migration, TPB/PPU/export changes; too big before Wednesday |

## 11. Recommended Approach

**Option A.** It is the smallest safe path: the decision, end transition and TPB flow already exist; the change is which states are decidable and which are mandatory. Items 3 and 5 are validation-only changes in two DTOs. Items 2 and 4 need no back-end work. No migration.

## 12. Risks, Dependencies, And Open Questions

| # | Risk / question | Mitigation / default |
|---|---|---|
| R1 | Widening `isDecidable` makes accepted comments block validation (P3) | `undecidedCommentFields` and `decisionRequired` read a separate required-states list; regression test: a field with only an accepted comment validates green |
| R2 | TPB, PPU, export and status code read `LEAD_FROM_STATES` / `isDecidable` | Specify lists every reader (`grep`); transitions add `accepted*` → `escalated` only, never `lead_sided_program` |
| R3 | Front and back on one branch at the same time | Back end touches `server/**` and docs only; front touches `client/**` only; one commit per item |
| R4 | Clarifications already open in production | Kept: the assessor can still answer them; the Lead decides them in round 2. Count in production unknown (no DB access from here) |
| R5 | Wednesday deadline | Back end first (items 1, 3, 5), then qatest walk, then dev → staging with Yeck's OK |
| OQ-1 | TPB on an escalated **accepted** comment: does *Agree with the program* mean "the current value is fine"? | Default: yes, existing TPB flow, no change. Confirm with MG during the qatest walk |
| OQ-2 | Should *Agree with the program* be offered on accepted comments too? | Default: no — validating the field is the agreement (MG: "validar lo que está actualmente reportado") |

Kaizen: KZ-auth--user-management--core-2 applies — size tests per defect-class gate (rules table, view contract, DTO validation, SP response), not by ratio.

## 13. Success Criteria

- On qatest, a Lead escalates an accepted-but-unchanged core comment; the review finishes Pending for TPB review; the TPB sees the case.
- A field whose only round-1 comment is accepted validates green without a decision.
- *Agree with the program* saves with no comment; *Escalate* without a comment is 400.
- `PUT /sp/comments/:id/response` with `request_clarification` is 400; an old clarification still shows and can be answered.
- `pnpm build`, unit and e2e suites green; existing round-2 tests unchanged except those this spec names.

## 14. Next Step

```text
/akili-specify changes/lead-review-mg-feedback
```
