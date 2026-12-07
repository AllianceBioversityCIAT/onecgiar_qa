# An optional second assessment in round 1 — Requirements

## 1. Document Control

| Spec path | Status | PRD stories | Last updated |
|---|---|---|---|
| docs/specs/changes/round-one-second-assessment | Approved — Santi, 2026-12-07 (amended by judgment round 1) | US-5 (assessment) | 2026-12-07 |

| Field | Value |
|---|---|
| Type | Change |
| Deliverable | software |
| AI Agent | no — no model decides anything at runtime in this change |
| Depth | **Full**: a migration, API changes, a new end path with concurrency, and the release to Reporting |
| Approval Mode | gated |
| Proposal | `proposal.md` — Approved, Santi 2026-12-07 (Option A, "Further assessment" flag) |
| Sources | Mariagiulia (QA process owner), Teams 2026-12-07 · business answers B-1..B-3, Santi 2026-12-07 · legacy repo `AllianceBioversityCIAT/QA` (`require_second_assessment`, `assessed_by_*` tables) |
| Modifies | `assessment/step-1-assessment` FR-5 (list only), FR-6, FR-13 (withdraw, marked results only), FR-14, FR-15, FR-16, FR-17 · `admin/acts-as-reviewer` (an Admin write with no acting role, FR-7 only) · `ingestion--timeline-sync` (archived: membership expiry, FR-11) · reads `escalation/round-2` (hand-off) |
| Judgment | Round 1 (2026-12-07): S-1..S-3 and W-1, W-2 applied — `judgment.md` |
| Open-question defaults | Rows marked **[OQ-n default]** carry the proposal's default (proposal § 13). Nicoleta / Mariagiulia may overturn them before the tasks built on them start |

## 2. Executive Summary

In round 1 any result can be marked **Further assessment**. A marked result is not sent to the program when the first reviewer ends it: it waits for a **second reviewer**, who either **validates the first assessment** or changes it (validations, own comments) and finishes. Only the second end releases the result. An unmarked result behaves exactly as today. "Assessed by" lists every reviewer who ended the assessment, in order.

## 3. Glossary

| Term | Meaning |
|---|---|
| Further assessment (flag) | A per-result mark on the round-1 assessment asking for a second assessment. Optional; any result type (B-1, B-2) |
| First end | The end (automatic, FR-14, or Finish, FR-15) of a **marked** assessment by its first reviewer. It records the reviewer and stores the first outcome, releases nothing and keeps the assessment open for a second reviewer |
| Second reviewer | A user with write rights on the assessment (step-1 FR-1, FR-2) who is **not** the first-end reviewer |
| Validate first assessment | The second reviewer's action that confirms the current assessment as it stands and ends it |
| Final end | The end that applies the step-1 end rules, locks the assessment and queues the release: the only end of an unmarked assessment; on a marked one, the second reviewer's Finish or Validate first assessment, or the Admin's release with one assessment (FR-7). It is never automatic after a first end (FR-5) |
| Assessed by | The ordered list of users who ended the assessment: first, then second |

## 4. System Context & Scope

**In scope:** round 1 (step 1, ASSESSOR row) of every result type; the flag; first and final end; Validate first assessment; Assessed by as a list; Results list and Review screen; audit.

**Out of scope:** making the second assessment mandatory or per result type (B-2); blind independent assessments; round 2, TPB and PPU rules; AI suggestions and their metrics; reopening results already released this cycle **[OQ-5 default]**; notifications.

**Current behavior (cited):**

- All reviewers in scope share one assessment per membership and step; exactly one end succeeds; later writes get 409 `ASSESSMENT_FINISHED` (`docs/specs/assessment/step-1-assessment/requirements.md:342-345`).
- A validation that leaves every core field green with no comment ends the assessment `quality_assessed` (`server/src/assessment/assessment-rules.ts:34-42`).
- An end queues the release right after the commit (`docs/specs/assessment/step-1-assessment/requirements.md:352-359`).
- The assessment row stores one finisher: `finished_by` / `finished_at`, tied to `status` by a CHECK (`server/src/database/drizzle/schema/result-assessments.ts:52-77`).
- "Assessed by" is that single finisher in the worklist and the review (`server/src/assessment/models/worklist.model.ts`, `client/src/app/pages/workspace/results/results.mapper.ts` — consumers found by `grep -rln -i "assessedBy\|assessed_by\|finishedBy\|finished_by" server/src client/src --include=*.ts`, 2026-12-07).
- The Lead Assessor reaches round-2 memberships only (`docs/specs/escalation/round-2/requirements.md:95-110`), so a Lead cannot be a round-1 second reviewer unless they also hold an ASSESSOR grant for that result type.

## 5. Stakeholders / Personas

| Role | Scope | What they need |
|---|---|---|
| ASSESSOR (and ADMIN acting as Assessor) | Round 1, their result types and programs | Mark / unmark the flag; end first; be the second reviewer on someone else's first end |
| ADMIN (no acting role) | Every timeline | See which results wait for a second assessment; clear the flag to release with one assessment [OQ-4 default] |
| PROGRAM | Their program | Unchanged for unmarked results; for marked ones, receives the result only after the final end, with every reviewer's comments |
| LEAD_ASSESSOR | Round 2 | Receives a re-submitted result whose round-1 thread holds the comments of both reviewers (no rule change) |
| Mariagiulia / Nicoleta | Process owners | Confirm OQ-1, OQ-2 defaults |

## 6. Functional Requirements

### FR-1: Mark and unmark "Further assessment"

While a round-1 assessment is `pending` and has no first end, a reviewer with write rights SHALL be able to set or clear its Further assessment flag **[OQ-1 default]**. Setting the flag to the value it already has SHALL succeed and change nothing. Every applied change SHALL write one audit row.

#### Scenario: Assessor marks a result
- GIVEN result R in round 1, assessment pending, flag off, assessor A in scope
- WHEN A marks R for Further assessment
- THEN the flag is on, and the Results list and the Review header show "Further assessment"
- AND one audit row records A, the assessment and the action
- BUT it must NOT be settable on a round-2 membership: 409 `ASSESSMENT_FLAG_ROUND_ONE_ONLY`
- AND IT MUST be refused like any write when the step is closed (step-1 FR-2) or the assessment has ended (409 `ASSESSMENT_FINISHED`)

#### Scenario: Not a reviewer
- WHEN a PROGRAM, TPB, PPU user or an ADMIN with no acting role sets the flag
- THEN a PROGRAM, TPB or PPU user (no reviewer row on a round-1 result) gets 404 `ASSESSMENT_NOT_FOUND`, an ADMIN with no acting role gets 403 `ASSESSMENT_READ_ONLY`, and nothing changes (amended Santi 2026-12-07 at T-4: the existing access model, `docs/specs/archive/2026-12-02-bugfix--lead-round-one-delete/judgment.md` S-4)

### FR-2: First end of a marked assessment

On a marked assessment, the first end — automatic (step-1 FR-14) or Finish (step-1 FR-15) — SHALL record the reviewer as first in Assessed by and **store** the outcome the end rules give at that moment (`quality_assessed` or `returned`); the answer and every later read of the assessment SHALL return that first outcome. The final outcome is computed again at the final end (FR-4, FR-5, FR-7). It SHALL NOT lock the assessment, queue a release or make any comment visible to the program. The QA status SHALL stay `pending`.

#### Scenario: Automatic first end
- GIVEN R marked, 3 core fields, 2 green, no comment
- WHEN A sets the third core field green
- THEN the response says first assessment done by A
- AND R's QA status is still Pending, and no release is queued
- BUT it must NOT answer `quality_assessed` as a final end

#### Scenario: Finish as first end
- GIVEN R marked, a grey core field with A's comment
- WHEN A finishes
- THEN first assessment done by A, with first outcome `returned` in the answer and in the next read
- AND the program does not see A's comment yet
- AND IT MUST still refuse a Finish whose grey core fields lack a comment (409 `ASSESSMENT_CORE_UNCOMMENTED`), as today

#### Scenario: Unmarked result is unchanged
- GIVEN R not marked
- WHEN A ends it by either path
- THEN it is the final end exactly as step-1 FR-14 / FR-15 describe, and the release is queued

### FR-3: The second reviewer works on the same assessment

After a first end, any reviewer with write rights **other than the first-end reviewer** **[OQ-2 default]** SHALL be able to validate, un-validate, comment and withdraw their own comments on the same assessment, under the step-1 rules (FR-10, FR-11, FR-13). They SHALL see the first reviewer's validations and comments.

#### Scenario: Second reviewer adds a comment
- GIVEN R's first end by A
- WHEN assessor B comments on a field
- THEN the comment is saved, authored by B
- BUT a validation, comment, Finish, withdraw or delete by A after the first end must answer 409 `ASSESSMENT_SECOND_REVIEWER_REQUIRED`, and nothing changes
- AND IT MUST NOT let B edit or withdraw A's comments (step-1 FR-13: 403 `ASSESSMENT_NOT_COMMENT_AUTHOR`)

#### Scenario: First-end reviewer cannot change the outcome by withdrawing (W-1)
- GIVEN R's first end by A with first outcome `returned`, A's only comment on core field F
- WHEN A withdraws that comment before the final end
- THEN 409 `ASSESSMENT_SECOND_REVIEWER_REQUIRED`, and the comment stays
- AND after the final end, A's withdraws follow step-1 FR-13 / OQ-8 again (this narrows OQ-8 only between a first and a final end)

#### Scenario: Second reviewer turns a field grey [OQ-3 default]
- GIVEN A's first end left core field F green
- WHEN B sets F grey
- THEN F is grey

### FR-4: Validate first assessment

The second reviewer SHALL be able to **Validate first assessment**: it SHALL end the assessment as it stands, as a final end, and record B second in Assessed by with "validated first assessment". It needs no edit and no comment.

#### Scenario: Agree with the first reviewer
- GIVEN R's first end by A with outcome `quality_assessed`, and B made no change
- WHEN B validates the first assessment
- THEN R ends `quality_assessed`, Assessed by "A, B", and the release `qaed` is queued once
- AND the audit records B's action as a validation of the first assessment

#### Scenario: Outcome follows the current state
- GIVEN R's first end by A with outcome `returned`
- WHEN B validates the first assessment
- THEN R ends `returned`, the release `not_qaed` is queued, and A's comments become visible to the program
- BUT it must NOT be offered to A (409 `ASSESSMENT_SECOND_REVIEWER_REQUIRED`) nor before a first end (409 `ASSESSMENT_NO_FIRST_END`)

### FR-5: Final end by the second reviewer after changes

After changing the assessment, the second reviewer SHALL end it with Finish (or Validate first assessment, FR-4). After a first end the automatic end (step-1 FR-14) SHALL NOT fire: a validation that leaves every core field green keeps the assessment pending until the second reviewer finishes (W-2). The final end: the step-1 end rules apply to the current state (round 1, FR-14 / FR-15), the assessment locks, comments of **both** reviewers become visible to the program, and exactly one release is queued.

#### Scenario: Second reviewer returns the result
- GIVEN A's first end with outcome `quality_assessed`
- WHEN B comments on a non-core field and finishes
- THEN R ends `returned`, Assessed by "A, B", release `not_qaed` queued once
- AND the program sees B's comment

#### Scenario: No silent end in the second review
- GIVEN A's first end with first outcome `quality_assessed`, every core field green, no comment
- WHEN B validates a non-core field (or re-validates the last grey core field)
- THEN the assessment stays pending, no release is queued
- AND only B's Finish or Validate first assessment ends it

### FR-6: Exactly one first end and one final end

On a marked assessment, of several concurrent first ends exactly one SHALL succeed; of several concurrent final ends exactly one SHALL succeed. A lost race SHALL get 409 (`ASSESSMENT_FIRST_END_TAKEN` or `ASSESSMENT_FINISHED`) and write nothing. After the final end every write SHALL get 409 `ASSESSMENT_FINISHED` (step-1 FR-16).

#### Scenario: Two first ends at once
- GIVEN R marked, pending
- WHEN A and B finish at the same moment
- THEN one becomes the first end; the other gets 409 and may then act as second reviewer
- AND there is one first-end audit row and no release

### FR-7: Admin releases with one assessment [OQ-4 default]

An ADMIN (no acting role needed) SHALL be able to release a round-1 marked assessment that has a first end and no final end with one assessment, also when step 1 is closed. It SHALL clear the flag and turn the first end into the final end with its current-state outcome: the assessment locks, comments become visible and one release is queued. Assessed by SHALL stay the first-end reviewer only; the audit SHALL record the Admin as the actor. Before a first end, clearing the flag follows FR-1.

#### Scenario: Nobody did the second check
- GIVEN R's first end by A, step 1 closed, no second reviewer
- WHEN the Admin releases R with one assessment
- THEN R ends with the outcome the rules give now, Assessed by "A" (in the answer too), and one release is queued
- AND the end audit row names the Admin
- BUT an ASSESSOR clearing the flag after a first end must get 409 `ASSESSMENT_FLAG_LOCKED`
- AND IT MUST refuse a membership that already left QA (409 `ASSESSMENT_FINISHED`) — except one ended `timeline_closed` while its assessment waited for the second check (FR-11 race), which it releases — a round-2 membership (409 `ASSESSMENT_FLAG_ROUND_ONE_ONLY`), and a result with no first end (409 `ASSESSMENT_NO_FIRST_END`)

### FR-8: Assessed by as a list

Every surface that shows Assessed by (Results list, Review header, Overview, round-2 hand-off reads) SHALL show the reviewers in end order, by nickname only. A first end without a final end SHALL show as "A (first assessment)".

#### Scenario: List after two ends
- GIVEN A ended first and B validated
- THEN Assessed by reads "A, B" in the Results list and the Review header
- BUT it must NOT show names or emails (step-1 FR-22)

### FR-9: Results list and Review UI

- The Results list SHALL show a "Further assessment" tag on marked results and SHALL let the reviewer tell "waiting for second assessment" (first end, no final end) from plain Pending. While a result waits for its second assessment, the "Awaiting 2nd assessment" tag replaces the "Further assessment" tag, because it already says the result was marked (amended Santi 2026-12-07 at the T-9 UI check).
- The Review screen SHALL offer the flag toggle (FR-1), and after a first end a banner "First assessment by A (outcome). This result is waiting for a second assessment." with the **Validate first assessment** action for a second reviewer. The first-end reviewer SHALL see only the read-only banner (`awaiting_second_reviewer`) and not the second-assessment banner, which would name them in the third person (amended Santi 2026-12-07 at the T-9 UI check).
- States: loading, error with retry, and read-only banners as step-1 FR-23; 360 px to desktop; WCAG AA (toggle and action reachable by keyboard, with accessible names).

#### Scenario: First-end reviewer reopens the result
- GIVEN A's first end on R
- WHEN A opens R
- THEN A sees one read-only banner, "You did the first assessment of this result. A different assessor must do the second one.", and no write actions
- BUT B, opening R, sees the write actions and Validate first assessment

### FR-10: Round 2 hand-off is unchanged

A result returned after a final end SHALL enter round 2 as today. Its round-1 thread SHALL hold the comments of both reviewers, each by its author's nickname.

#### Scenario: Two authors in the round-1 thread
- GIVEN A and B commented in round 1 and the result was re-submitted
- WHEN the Lead opens the round-2 membership
- THEN the round-1 thread lists both comments with their own authors

### FR-11: A result waiting for a second assessment does not leave QA unreleased (S-2)

A membership whose round-1 assessment has a first end and no final end SHALL NOT be ended as `timeline_closed` by a later load (the timeline-sync expiry). It SHALL stay in QA until a final end (FR-4, FR-5) or the Admin's release (FR-7).

#### Scenario: A later load after the timeline closed
- GIVEN R's first end by A on timeline T, T's last step closed, nobody did the second check
- WHEN a load of another timeline of the same cycle runs
- THEN R's membership is not ended, and the Admin can still release it (FR-7)
- BUT a membership with a plain pending assessment (no first end) must still be ended as today

## 7. Non-Functional Requirements

| ID | Attribute | Scenario | Measure | TRD ref |
|---|---|---|---|---|
| NFR-1 | Integrity | Concurrent first ends, final ends, flag changes | One winner each; losers get a typed 409; never two releases for one assessment | step-1 NFR-3 |
| NFR-2 | Compatibility | Every unmarked assessment | Existing step-1 and round-2 suites stay green with no assertion changed except "Assessed by" now being a list and the additive fields and error codes design § 6–7 adds to exact-shape assertions (no existing value changes; an unmarked summary stays identical) — amended Santi 2026-12-07 at T-2 | — |
| NFR-3 | Privacy | New routes under a log spy | 0 log lines with a title, value, body, nickname, name or email | step-1 NFR-5 |
| NFR-4 | Time | Every new write | Clock read once per request (Rome minute), no `new Date()` in `server/src/assessment` outside the module clock providers (`assessment.module.ts`, which are the single time source; amended Santi 2026-12-07 at T-7) | step-1 NFR-4 |
| NFR-5 | Accessibility | Flag toggle, banner, Validate first assessment | Component tests assert role and accessible name; contrast and focus checked by hand at the UI HITL pause | step-1 NFR-8 |

### Defect classes and their gates

| Defect class | Gate | Substitute / accepted risk |
|---|---|---|
| A marked result released on the first end | Service + e2e tests counting outbox rows after each end | — |
| Unmarked flow regresses | Existing `server` unit + e2e suites (`npm test`, `npm run test:e2e` in `server/`) | — |
| Race: two releases or two first ends | Concurrency test (parallel requests on a real DB, as step-1's unit-of-work deadlock spec) | — |
| First-end reviewer still writes | Service tests per write path (validate, comment, finish, validate-first) | — |
| Schema/CHECK breaks existing rows | Migration run on a copy with existing ended rows + `npx tsc --noEmit` | — |
| Type drift client ↔ server | `npx ng build` in `client/` and `npm run build` in `server/` | — |
| Wrong UI state / unclear banner | Component tests for states | Visual check at the UI HITL pause (no layout harness) |

## 8. Requirement ID Index

| ID | Title | Scenarios | Owning task(s) |
|---|---|---|---|
| FR-1 | Mark / unmark Further assessment | 2 | T-4, T-9 |
| FR-2 | First end of a marked assessment | 3 | T-3 |
| FR-3 | Second reviewer on the same assessment | 3 | T-3 |
| FR-4 | Validate first assessment | 2 | T-4 |
| FR-5 | Final end after changes | 2 | T-3, T-4 |
| FR-6 | One first end, one final end | 1 | T-3 |
| FR-7 | Admin releases with one assessment | 1 | T-5 (T-4, T-9) |
| FR-8 | Assessed by as a list | 1 | T-8 |
| FR-9 | Results list and Review UI | 1 | T-9 (T-2, T-8) |
| FR-10 | Round 2 hand-off unchanged | 1 | T-7 |
| FR-11 | No expiry while awaiting the second assessment | 1 | T-6 |
| NFR-1…5 | See § 7 | — | T-3, T-6, T-7, T-9 |
