# Round 1 Finish needs every field reviewed — Requirements

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/round-one-finish-all-fields` |
| Type | Change |
| Deliverable | software |
| AI Agent | no |
| Depth | Standard |
| Approval Mode | gated |
| Proposal | `proposal.md`, Option A approved by Santi 2026-12-19 |
| Gates | Phase 1, Phase 2 (Judgment Day APPROVED after 2 fix rounds, `judgment.md`) and Phase 3 approved by Santi, 2026-12-19 |
| Branch | `feat/round-one-finish-all-fields` (from `origin/staging`) |
| Amends | `archive/2026-12-15-assessment--step-1-assessment` FR-15 (round-1 part); `archive/2026-12-15-changes--round-one-shared-assessment` FR-2 (sign-off check) |

## 1. Executive summary

In round 1, while step 1 is open, **Finish** (the assessor's sign-off) is refused until **every Assessed field shown on the page** is approved or carries a live comment, core or not. The page names the missing fields before the click, and the server refuses with the same list. Fields the page hides because they do not apply never block. Round 2, TPB, PPU and the step-1 close keep their rules.

## 2. Glossary

| Term | Meaning |
|---|---|
| Assessed field | A field the pinned field configuration marks `assessed` for the result's type |
| Shown field | An Assessed field the review page draws for this result. Not shown: a field whose visibility condition fails or that does not apply to the result type (not in the view), an optional field with an empty value outside the ToC (F-033), and a ToC question the `toc.planned_result` answer drops. A core field, a field with any comment or thread, and a field changed in Reporting are always shown |
| Live comment | A comment neither withdrawn nor deleted |
| Reviewed | Approved (green), or carrying at least one live comment |
| Sign-off | The round-1 Finish while step 1 is not closed: records who signed, ends nothing (round-one-shared-assessment FR-2) |

## 3. System context and scope

- **Finish checks core only today.** `endOnFinish` refuses a grey core field with no non-withdrawn comment (`server/src/assessment/assessment-rules.ts:53-70`); the round-1 sign-off feeds it the core states (`server/src/assessment/assessment.service.ts:1325-1338`). Round 1 always reads the `core` scope (`assessment.service.ts:540-544` `leadScopeFor`).
- **The page mirrors it.** `blocksFinish` is set for a field `inScope` and not handled (`client/src/app/core/domain/field-state.ts:268`); `inScope` takes every Assessed field only in the `all` scope (`field-state.ts:140-141`), and the mapper gives round 1 the `core` scope (`client/src/app/pages/workspace/review/review.mapper.ts:1478`).
- **A strict check already exists after the close.** The Admin's Finish after step 1 closes uses `unreviewedKeys` over all Assessed fields and refuses with 409 `ASSESSMENT_FIELDS_UNREVIEWED` (`assessment.service.ts:1302-1309`; message at `server/src/common/error-codes.ts:379-383` mentions *Release as is*). The page handles that code (`review-store.ts:803-807`).
- **The page hides some Assessed fields.** An empty field that is not required (`field-state.ts:211-215`, required judged server-side at `server/src/assessment/assessment-view.ts:256-266`) and the ToC questions dropped by `toc.planned_result` (`field-state.ts:225-247`). The server's Assessed set does not exclude them (`assessment.service.ts:2315-2319`).
- **PROD evidence (timeline 2, read 2026-12-19):** one assessor signed off 5 results with 12–19 fields neither approved nor commented, all non-core (`proposal.md` §2).

In scope: the round-1 sign-off check, the page's Finish block in round 1, the refusal message, Swagger, `docs/qa-context.md`. Out of scope: step-1 close table, the Admin's Finish after the close, round 2 / TPB / PPU, Release as is, reminders.

## 4. Stakeholders

| Who | Interest |
|---|---|
| Assessor (and Admin acting as Assessor, step 1 open) | Knows exactly which fields are left before Finish |
| Lead assessor | Gets fewer results with fields nobody reviewed |
| Mariagiulia (QA process owner) | Rule "round 1 is complete only if all fields are approved or commented" |
| Santi | Owner of the change |

## 5. Functional requirements

### RFA-R-1: Round-1 sign-off needs every shown field reviewed

While step 1 is not closed, a round-1 Finish SHALL be refused while any **shown** Assessed field, core or not, is not reviewed. The refusal SHALL name every such field and write nothing.

**Before:** only grey core fields with no non-withdrawn comment blocked it. **After:** every shown Assessed field counts.

#### Scenario: A non-core field left grey

- GIVEN a round-1 result in step 1 with every core field green and the non-core field "Delivery Method" grey with no comment
- WHEN the assessor clicks Finish
- THEN the server answers 409 `ASSESSMENT_FIELDS_UNREVIEWED` naming `Delivery Method`
- AND no sign-off, audit row or reviewer entry is written
- BUT it must NOT accept the sign-off because the field is non-core

#### Scenario: Every shown field reviewed

- GIVEN every shown Assessed field approved or carrying a live comment
- WHEN the assessor clicks Finish
- THEN the sign-off is recorded exactly as today (result stays pending, nothing released, no comment made visible)

#### Scenario: Withdrawn or deleted comment does not count

- GIVEN a grey non-core field whose only comment is withdrawn (or deleted)
- WHEN the assessor clicks Finish
- THEN it is refused naming that field
- AND IT MUST use the same "live" definition as the step-1 close (not withdrawn, not deleted)

#### Scenario: A field the page hides does not block

- GIVEN an Assessed non-core field that is not required and has an empty value, and a ToC question dropped by the `toc.planned_result` answer, both grey with no comment, and every other field reviewed
- WHEN the assessor clicks Finish
- THEN the sign-off is recorded
- BUT it must NOT refuse on a field the page does not draw (the assessor could never reach it)

#### Scenario: A core field still counts as before

- GIVEN a grey core field with no comment
- WHEN the assessor clicks Finish
- THEN it is refused naming that field (now under `ASSESSMENT_FIELDS_UNREVIEWED`)

### RFA-R-2: The page names the missing fields before Finish

In round 1, step 1 open, the review footer SHALL list every shown Assessed field that is not reviewed, each a link to its card, and SHALL use the word "field", not "core field". The list SHALL be the same set the server would name.

#### Scenario: Footer before the click

- GIVEN a round-1 result with two grey uncommented fields, one core and one not
- WHEN the assessor opens it
- THEN the footer says Finish is blocked and names both fields, each linking to its card
- AND approving or commenting one removes it from the list without a reload

#### Scenario: Server refusal the page did not foresee

- GIVEN the page thought every field reviewed but the server refuses (e.g. a teammate withdrew a comment)
- WHEN the 409 `ASSESSMENT_FIELDS_UNREVIEWED` arrives
- THEN the page reloads the assessment and names the fields from the answer
- BUT it must NOT show the Admin-only "Release as is" wording to an assessor

### RFA-R-3: Other Finish paths keep their rules

The change SHALL NOT alter: the step-1 close outcome (`closeOutcome`), the Admin's Finish after the close, round-2 Lead Finish (core or `all` scope), TPB Finish, PPU, or Release as is.

#### Scenario: Round 2 unchanged

- GIVEN a round-2 core-scope Lead with a non-core field grey
- WHEN the Lead finishes with every core field decided
- THEN the review ends as today
- BUT it must NOT be refused for the non-core field

#### Scenario: Step-1 close unchanged

- GIVEN a result with a live comment and grey non-core fields when step 1 closes
- WHEN the close runs
- THEN it ends Returned to program and keeps the gaps for the Lead, as today

### RFA-R-4: Documentation states the rule

Swagger for `POST …/assessment/finish` and `docs/qa-context.md` SHALL state that the round-1 sign-off needs every shown Assessed field approved or commented (source: Santi, 2026-12-19, after Mariagiulia's report).

## 6. Non-functional requirements

| ID | Requirement |
|---|---|
| RFA-NFR-1 | One rule: the server and the page derive "shown" and "reviewed" from the same facts; the page never names a field the server ignores, and the server never refuses on a field the page hides |
| RFA-NFR-2 | The refusal is atomic: a 409 writes nothing (same transaction rollback as today) |
| RFA-NFR-3 | English copy, WCAG AA for the footer links (existing component) |

## 7. Defect classes and gates

| Defect class | Gate |
|---|---|
| Server still accepts a grey non-core field | Server unit (rule) + service spec on the sign-off path |
| Server refuses on a hidden field (deadlock) | Server spec with an empty optional field and a planned-result-dropped ToC question; page/server parity spec over the same fixture |
| Page footer list ≠ server list | Front field-state / mapper spec on round-1 fixtures; HITL walk on qatest comparing footer and 409 |
| Round 2 / TPB / close regress | Existing specs stay green (round-two, close, tpb suites) |
| Wrong message to assessor | Front spec on the 409 path for a non-Admin |
| Type errors front | `npx ng build` |
| Real-data behavior (pinned config, real snapshot values) | HITL walk on qatest (KZ-assessment--step-1-assessment-1) — no automated substitute |

## 8. Requirement ID index

| ID | Title | Proposal item |
|---|---|---|
| RFA-R-1 | Round-1 sign-off needs every shown field reviewed | MODIFIED FR-15 / FR-2 |
| RFA-R-2 | The page names the missing fields before Finish | MODIFIED Footer |
| RFA-R-3 | Other Finish paths keep their rules | Non-goals |
| RFA-R-4 | Documentation states the rule | Scope |
| RFA-NFR-1..3 | Parity, atomicity, copy/a11y | — |
