# Lead review and program answers (MG, 2026-12-14) — Requirements

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/lead-review-mg-feedback` |
| Type | Change |
| Deliverable | software |
| AI Agent | no |
| Depth | Standard (back end: rules, view contract, two DTOs; no new route) |
| Approval Mode | gated (inherited from `proposal.md`) |
| Proposal | `proposal.md` — approved by Santi, 2026-12-14 ("apruebo", twice) |
| Scope of this document | **Back end only** (proposal items 1, 3, 5). Front items 1–5 are Yeck's, already on the branch (`e2641c0a`), and read the contract in `front-contract.md` |
| Extends | `escalation/round-2` (FR-8, FR-11, contract § 3.1) · P2-3911 SP view (program responses) |
| Requirement IDs | `LRM-R-<n>`, `LRM-NFR-<n>` |
| Verified at | `feat/lead-review-mg-feedback` `e2641c0a` |
| Last updated | 2026-12-14 |

## 2. Executive Summary

Three back-end changes so the Lead assessor can run round 2 the way MG expects, and the program can no longer send a clarification request:

1. **Escalate accepted comments.** On a round-1 comment the program **accepted**, on a core field, the Lead may *Escalate to TPB*. Optional: it never blocks validating the field. *Finish review* is unchanged: a grey core field still needs to be validated or escalated. Each thread item says whether its decision is **required**.
2. **No new clarification requests.** The server refuses a program response of kind `request_clarification`. Stored ones keep working.
3. **Optional comment on Agree.** *Agree with the program* may be saved without a comment. *Escalate* keeps its required comment.

No new route. Statuses, the finish rule and the TPB / PPU flow are unchanged.

## 3. Glossary

| Term | Meaning |
|---|---|
| Accepted comment | A round-1 comment whose state is `accepted` or `accepted_with_comment` |
| Required comment | A round-1 comment whose state is `disagreed`, `open` or `clarification_requested` (the states the Lead must decide today, round-2 FR-8) |
| Decidable | The comment can take a Lead decision now (`decidable: true`, `choices` non-empty) |
| `decisionRequired` | New per thread item: `true` when the comment is a required comment **and** decidable; `false` otherwise |
| Escalate | The Lead decision `escalate` ("highlight" in MG's words): the comment goes to the TPB when the review ends |

## 4. System Context & Scope

**Today:**

- The Lead may decide only required comments; an accepted comment gets `decidable: false`, `choices: []` (`server/src/assessment/round-two-rules.ts:136-161`, `isDecidable`).
- The end of the review moves a decided comment only along declared Lead transitions, whose from-states are the required states (`server/src/assessment/comment-transitions.ts:42-82`, `LEAD_FROM_STATES`; applied in `assessment.service.ts:1499-1525`, `applyLeadDecisions`, which skips a move not in the table).
- "Undecided" (validation refused with `ASSESSMENT_CORE_COMMENT_UNDECIDED`; `agree_program` greens the field only when nothing else on it is undecided) is computed by asking `isDecidable` (`round-two-rules.ts:175-193`, `undecidedCommentFields`; called at `assessment.service.ts:860-873`).
- The thread item carries `decidable` and `choices` and no `decisionRequired` (`server/src/assessment/assessment-view.ts:585-640`).
- A decision's body is required for every decision but `ppu_done` in the DTO (`server/src/assessment/dto/decide-comment.body.ts:58-63`) **and** in the database: `chk_comment_decisions_body` = `body IS NOT NULL OR decision = 'ppu_done'` (`server/src/database/drizzle/schema/comment-decisions.ts:82-85`).
- The program response DTO accepts every stored kind, `request_clarification` included (`server/src/assessment/sp-view/dto/sp-response.body.ts:36-42`, `@IsIn(spResponseKinds)`).
- The program reads a comment's state from its latest response, so a Lead outcome never shows to the program (`server/src/assessment/sp-view/sp-state.ts:13-40`, `programSideState`).

**In scope:** the three changes above, their tests, the OpenAPI text of the two routes, `front-contract.md` back-end notes, `escalation/round-2/front-contract.md` § 3.1 note, `docs/qa-context.md` § Lead.

**Out of scope:** any front file (Yeck); TPB and PPU rules; statuses; comments-export columns and layout (only its read of a decision body follows LRM-R-6, so an empty agree exports as an empty cell — scope amended after judgment JD-8, 2026-12-14); removing `request_clarification` from the schema; any migration (see LRM-R-6).

**Known rule kept (judgment JD-4, recommended option "a" applied as default, 2026-12-14; Santi may switch to "b"):** once a comment on a field is escalated, the other comments of that field can only be escalated (no `agree_program`), and *Check all* is refused while a field is escalated. Unchanged here; recorded in `docs/ideas.md` to review with MG.

## 5. Stakeholders / Personas

| Role | What changes |
|---|---|
| LEAD_ASSESSOR (and ADMIN acting as Lead) | May escalate accepted core comments; may agree without a comment |
| PROGRAM | Can no longer send *Request clarification* |
| ASSESSOR | Unchanged; can still answer a stored clarification |
| TPB | May receive an escalated comment whose program answer was *Accepted*; same flow |
| Front (Yeck) | Reads `decisionRequired`, `choices`, the 400s, as in `front-contract.md` |

## 6. Functional Requirements

### LRM-R-1: The Lead may escalate an accepted core comment

The system SHALL make an accepted round-1 comment on a core, actionable field decidable by the Lead with exactly one choice, `escalate`.

#### Scenario: Accepted, field not changed

- GIVEN round-1 comment C on core field F, latest program response `accept`, F not in `changed_fields`
- WHEN the Lead opens the round-2 view
- THEN C's thread item has `decidable: true`, `choices: ['escalate']`
- AND `PUT …/decisions/C` with `{ decision: 'escalate', body: 'Accepted but not changed' }` is 200, and F stays (or turns) grey
- BUT `PUT …/decisions/C` with `{ decision: 'agree_program' }` must NOT be accepted: 409 `ASSESSMENT_DECISION_INVALID`

#### Scenario: Accepted with comment

- GIVEN C in `accepted_with_comment` on core field F
- THEN the same as above

#### Scenario: Not offered

- GIVEN an accepted comment on a **non-core** field (also when the Lead's scope is `all`, round-2 `not_finished` carry), or a withdrawn / deleted accepted comment, or a finished review, or a read-only view
- THEN `decidable: false`, `choices: []`
- AND IT MUST answer `escalate` on it with the existing errors (409 `ASSESSMENT_DECISION_INVALID`, `ASSESSMENT_FIELD_NOT_CORE` for an all-scope non-core field, `ASSESSMENT_FINISHED` after the end)

#### Scenario: Only the Lead

- GIVEN an accepted comment
- WHEN a TPB or PPU reads the view
- THEN their choices are their own (unchanged); the accepted comment is never theirs to decide

### LRM-R-2: An accepted comment never blocks

An accepted comment, decided or not, SHALL NOT be counted as undecided.

#### Scenario: Validate without deciding

- GIVEN core field F whose only live round-1 comment is accepted, with no decision
- WHEN the Lead validates F (by `fieldKeys` or Check all)
- THEN F is green, no 409 `ASSESSMENT_CORE_COMMENT_UNDECIDED`
- AND if every core field is now green, the review ends Quality Assessed (round-2 FR-12, unchanged)

#### Scenario: Agree on a sibling

- GIVEN core field F with a disagreed comment D and an undecided accepted comment A
- WHEN the Lead sets `agree_program` on D
- THEN F turns green (A does not hold it grey)

#### Scenario: Finish

- GIVEN F grey because A is escalated, every other core field green
- WHEN the Lead finishes
- THEN the review ends `escalated` (Pending for TPB review), A becomes `escalated`
- BUT a grey core field with an accepted comment and **no** escalate must still be refused by Finish with 409 `ASSESSMENT_CORE_UNDECIDED` (round-2 FR-11, unchanged: the Lead validates it or escalates it)

### LRM-R-3: The escalated accepted comment reaches the TPB

At the end of the Lead's review, an `escalate` decision on an accepted comment SHALL move it to `escalated` with one comment event, as for any escalation.

#### Scenario

- GIVEN A `accepted` with a live `escalate` decision
- WHEN the review ends
- THEN A's state is `escalated`, one `comment_events` row `accepted → escalated` by `LEAD_ASSESSOR`
- AND the TPB view lists A as decidable with the TPB choices (unchanged rule on `escalated`)
- AND the program still reads A as *Accepted* (unchanged, `programSideState`)
- BUT an accepted comment must NOT move to `lead_sided_program` by any path

### LRM-R-4: `decisionRequired` per thread item

Every round-2 thread item SHALL carry `decisionRequired: boolean` = the comment is a required comment **and** decidable for the caller.

#### Scenario

| Comment, caller Lead, review open | `decidable` | `choices` | `decisionRequired` |
|---|---|---|---|
| `disagreed` / `open` / `clarification_requested`, core | true | `['agree_program','escalate']` (or `['escalate']` under the existing escalate rule) | true |
| `accepted` / `accepted_with_comment`, core | true | `['escalate']` | false |
| any, not decidable (non-core accepted, withdrawn, deleted, ended, read only) | false | `[]` | false |

- AND IT MUST be `false` for every item a TPB, a PPU or an ADMIN without `X-Acting-Role` reads (their counters keep their own case rule)
- AND the Lead's own round-2 comments (`comments[]`) are unchanged (no `decisionRequired` needed: their escalate is never required)

### LRM-R-5: No new clarification request from the program

`PUT /sp/comments/:commentId/response` SHALL refuse `kind: 'request_clarification'` with 400 (validation error on `kind`), writing nothing.

#### Scenario: Refused

- WHEN a program sends `{ kind: 'request_clarification', body: 'What do you mean?' }`
- THEN 400, `kind` named in the validation error, no response row, comment state unchanged
- AND `accept` (no body), `accept_with_comment`, `disagree` keep working as today

#### Scenario: Stored clarifications keep working

- GIVEN comment C whose latest response is a stored `request_clarification`
- THEN the SP thread and CSV still show it ("Clarification requested")
- AND the assessor can still answer it (route unchanged)
- AND the program can still respond on C with `accept`, `accept_with_comment` or `disagree` while its step is open
- AND in round 2 the Lead still decides C as a required comment (LRM-R-4)
- BUT it must NOT require a migration or change any stored row

### LRM-R-6: Optional comment on Agree with the program

`PUT …/assessment/decisions/:commentId` SHALL accept `agree_program` with the body omitted, `null`, or empty after trimming, and store it with no text. `escalate`, `tpb_agree_program` and `tpb_agree_assessor` keep a required body (1–2,000 after trimming).

#### Scenario: Empty agree

- WHEN the Lead sends `{ decision: 'agree_program' }` (or `body: ''`, `body: '   '`)
- THEN 200; the decision is stored; the view and the `DecisionResult` show `body: null`
- AND the field turns green under the existing rules

#### Scenario: Agree with text

- WHEN `{ decision: 'agree_program', body: ' Matches the evidence ' }`
- THEN stored as `Matches the evidence` (as today); over 2,000 characters → 400

#### Scenario: Escalate still needs a comment

- WHEN `{ decision: 'escalate' }` or `body: ''`
- THEN 400 (as today)
- BUT it must NOT relax the body rule of any decision other than `agree_program` (`ppu_done` stays optional, as today)

#### Scenario: Real database

- GIVEN MySQL with `chk_comment_decisions_body` (`body IS NOT NULL OR decision = 'ppu_done'`)
- WHEN an empty agree is saved on qatest
- THEN the write succeeds (no 500); how the empty body satisfies or changes the constraint is decided in `design.md`

## 7. Non-Functional Requirements

| ID | Attribute | Requirement |
|---|---|---|
| LRM-NFR-1 | Regression | Existing round-1, round-2 (Lead, TPB, PPU), SP view suites stay green; only tests that pin the old decidable set, the old `request_clarification` acceptance or the old agree-body rule change, each named in `tasks.md` |
| LRM-NFR-2 | Privacy | No new log field that can hold text (round-2 NFR-2) |
| LRM-NFR-3 | Contract | OpenAPI e2e stays green; `front-contract.md` lists every changed field and error; `pnpm build` green |
| LRM-NFR-4 | Performance | The view's statement count stays constant in N (round-2 NFR-1): `decisionRequired` is computed in memory |
| LRM-NFR-5 | Delivery | On `dev` (qatest) with time for a walk before Wed 2026-12-16 night; no migration if the design can avoid one (migration numbering is shared with `feat/reopen-step-one`, which must regenerate above 0023) |

### Defect classes and their gates

| Defect class | Gate |
|---|---|
| Wrong decidable set (accepted not offered; offered on non-core, withdrawn, deleted, other roles) | Unit table `round-two-rules.spec.ts` |
| Accepted comment blocks (validation 409, agree not greening, finish) | Service specs `assessment-round-two-writes.service.spec.ts`, `assessment-round-two-end.service.spec.ts` |
| Escalated accepted not moved at the end (TPB never sees it) | `comment-transitions.spec.ts` + end service spec + e2e `assessment-round-two-decisions.e2e-spec.ts` |
| `decisionRequired` missing or wrong per role | View unit/e2e spec |
| DTO: clarification still accepted; agree empty refused; escalate empty accepted | DTO unit specs + SP / decisions e2e |
| Typed contract broken | `pnpm build` (stricter than vitest) + OpenAPI e2e |
| Empty agree refused by the **real MySQL** CHECK | **No automated check** (e2e runs in memory). Substitute: qatest walk after the `dev` deploy (save an empty agree, reload) |
| TPB flow on an escalated accepted comment end to end | e2e where the in-memory world supports it; otherwise the qatest walk |
| Program sees a round-2 outcome | Existing `sp-view` e2e (unchanged) |

## 8. Requirement ID Index

| ID | Proposal item | Extends |
|---|---|---|
| LRM-R-1 | 1 | round-2 FR-8 (decidable states) |
| LRM-R-2 | 1 | round-2 FR-8 (undecided), FR-11 (finish, unchanged), FR-12 |
| LRM-R-3 | 1 | round-2 FR-11 end transitions; TPB P2-3916 |
| LRM-R-4 | 1 | round-2 FR-17 / contract § 3.1 |
| LRM-R-5 | 3 | P2-3911 SP response |
| LRM-R-6 | 5 | round-2 FR-8 (decision body) |
| LRM-NFR-1 … 5 | — | — |
