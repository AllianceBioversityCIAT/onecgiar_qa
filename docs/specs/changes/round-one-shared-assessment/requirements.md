# Shared round-1 assessment — Requirements

## 1. Document Control

| Spec path | Status | PRD stories | Last updated |
|---|---|---|---|
| docs/specs/changes/round-one-shared-assessment | Approved — Santi, 2026-12-09 | US-5, US-7, US-8, US-10 | 2026-12-10 |

| Field | Value |
|---|---|
| Type | Change |
| Deliverable | software |
| AI Agent | no |
| Depth | Full — data model, a new background job, the release path to Reporting, and the round-2 entry rules |
| Approval Mode | gated (inherited from `proposal.md`) |
| Source | `proposal.md` (approved by Santi 2026-12-09, business approval Mariagiulia, Ángel, Santi 2026-12-09) |
| Supersedes | `changes/round-one-second-assessment` (never merged to `staging`) |

## 2. Executive Summary

In round 1, several assessors can review the same result during step 1, at the same time or on different days, and nobody decides in advance. "Finish assessment" becomes each assessor's own sign-off. It no longer ends the result or sends it to Reporting. When step 1 closes, the system ends every result of that step from everything all assessors did:

- results with comments go to the program;
- results fully reviewed with no comments become Quality Assessed;
- results nobody finished reviewing are listed for the Admin, and otherwise go to the round-2 Lead.

The goal is the previous QA platform's practice, where comments from more than one assessor all reach the program (PRD US-5, US-7).

## 3. Glossary

| Term | Meaning |
|---|---|
| Reviewer | A user whose role covers the result in the current step: an Assessor, a Lead assessor in step 1, or an Admin acting as one |
| Sign-off | One reviewer's "Finish assessment" on a result in step 1: who and when. It does not end the result |
| Reviewed field | An Assessed field that is green (validated) or has at least one live comment (not withdrawn, not deleted) |
| Unreviewed field | An Assessed field that is grey and has no live comment |
| Step-1 close | The moment step 1 of a timeline reaches its closing date and time (Europe/Rome), for the main batch or a complementary batch |
| Close outcome | What the system does with a result at step-1 close (FR-6) |
| Not finished in round 1 | The state of a result that reached step-1 close with no live comment and at least one unreviewed field |
| Release | The message QA sends to Reporting with a result id and `qaed` / `not_qaed` |

## 4. System Context & Scope

**In scope**
- Round 1, step 1 (assessors): shared writing, per-reviewer sign-off, no automatic end, the "Assessed by" list.
- A step-1 close process that ends every open round-1 result of the step and queues its release.
- Paced releases at step-1 close.
- The "Not finished in round 1" list and the Admin's two actions on it.
- Round-2 entry for results not finished in round 1, and the Lead's view of unreviewed round-1 fields.
- A reminder email to assessors before step-1 close.

**Out of scope**
- Steps 2–5 (program, Lead, TPB, PPU) beyond the two hand-offs above.
- Per-reviewer field validations. A field's green stays shared, and the last write wins.
- Withdrawing or deleting another assessor's comment in round 1.
- The rejected model from `changes/round-one-second-assessment`: the "Further assessment" switch, the waiting state, "Validate first assessment" and "Release with one assessment".

**Current behavior** (cited at `dba9f8b`, `origin/staging`)
- The first Finish ends the result for everyone. Another reviewer's Finish gets 409 `ASSESSMENT_FINISHED` (`server/src/assessment/assessment.service.ts:756-760`, `:1036-1043`).
- Finish queues the release (`qaed`, or `not_qaed` when any live comment exists), makes the round-1 comments visible, and dispatches the release right after the commit (`assessment.service.ts:777`, `:1044-1055`).
- A round-1 result ends `quality_assessed` by itself when the last core field turns green and it has no live comment (`assessment.service.ts:605-649`; `server/src/assessment/assessment-rules.ts:34-42`).
- Finish refuses while a core field is grey with no comment, with 409 `ASSESSMENT_CORE_UNCOMMENTED` (`assessment-rules.ts:55-69`). Grey non-core fields only warn on the client, which offers "Finish anyway" (`client/src/app/pages/workspace/review/review-view.ts:145-175`).
- Nothing happens when step 1 closes:
  - writes are refused with `step_closed` (`server/src/assessment/scope.ts:395-428`);
  - an unfinished result stays `pending` and is never released (`server/src/assessment/qa-status.ts:138-142`);
  - no step-transition job exists. The only timers are the release sweeper and the reporting-state sweeper (`server/src/assessment/release-sweeper.ts:20-31`).
- Two reviewers can already write on one result at once:
  - there is one assessment row per result and step (`server/src/database/drizzle/schema/result-assessments.ts:69-74`);
  - field validations are shared, and the last write wins (`server/src/database/drizzle/schema/assessment-field-validations.ts:16-18`).
- "Assessed by" names one person, the one who finished (`client/src/app/core/api/assessment.models.ts:142`, `:370`).
- Only a comment's author can withdraw it (`assessment.service.ts:2324-2326`).
- A round-1 result enters round 2 only when it ended `returned` and was resubmitted (`server/src/ingestion/load-rules.ts:150-197`). The round-2 Lead works on core fields only (`assessment.service.ts:481-494`).
- Releases go at most 50 per call to Reporting, and carry only `result_id` and `outcome` (`server/src/assessment/release.service.ts:55`; `server/src/ingestion/reporting-results-feed.client.ts:111-121`).

## 5. Stakeholders / Personas

| Role (PRD § 3) | Scope | What they need from this spec |
|---|---|---|
| ASSESSOR | Result types they hold | Review any covered result during step 1, see who else finished, and know their comments reach the program |
| ADMIN (shown as "QA lead") | All | See results not finished in round 1, and review them or release them as is |
| LEAD_ASSESSOR | Round 2, step 3 | Know which round-1 fields nobody reviewed, and receive results nobody finished |
| PROGRAM | Own results | Receive every assessor's comments at step 2 (without assessor identity, as today) |
| Reporting (system) | Release route | Receive releases at a pace its gateway accepts |
| Infra / Cris | TEST, PROD | An internal `https://` route and WAF rules (deploy dependency, not code) |

## 6. Functional Requirements

### FR-1: Shared review during step 1

During step 1 of round 1, every reviewer whose role covers a result SHALL be able to validate fields, comment and withdraw their own comments on it, whether or not another reviewer has already signed off.

#### Scenario: B comments after A signed off
- GIVEN step 1 is open and assessor A signed off result R
- WHEN assessor B, who also covers R's type, comments on a field of R
- THEN the comment is saved with B as its author
- AND R stays open in step 1
- BUT it must NOT be refused because A signed off
- AND IT MUST still be refused with `step_closed` once step 1 has closed, for anyone not acting as Admin

#### Scenario: B cannot withdraw A's comment
- GIVEN A's live comment on a field of R
- WHEN B tries to withdraw it
- THEN the request is refused as today (not the author)
- BUT it must NOT change A's comment

### FR-2: Finish is a per-reviewer sign-off

In round 1, "Finish assessment" SHALL record a sign-off (the reviewer and the time) and SHALL NOT end the result, release it, or make its comments visible to the program.

#### Scenario: A signs off
- GIVEN A covers R, step 1 is open, and no core field of R is grey without a comment
- WHEN A finishes R
- THEN A's sign-off is stored with the current time
- AND R's status reads **Assessed**
- AND R's assessment stays open for every reviewer
- BUT it must NOT queue a release, end the assessment, or make R's comments visible to the program
- AND IT MUST refuse the sign-off, as today, while a core field is grey with no live comment (409 `ASSESSMENT_CORE_UNCOMMENTED`, naming those fields)

#### Scenario: Two sign-offs
- GIVEN A signed off R
- WHEN B finishes R
- THEN B's sign-off is stored too
- BUT it must NOT be refused because A signed off (no 409 `ASSESSMENT_FINISHED` for a second reviewer in step 1)

#### Scenario: Signing off again
- GIVEN A signed off R and later wrote on R
- WHEN A finishes R again
- THEN A's sign-off time is updated
- AND A appears once in the sign-off list

### FR-3: No automatic end in round 1

A round-1 result SHALL NOT end when its last core field turns green. In round 1 it ends only at step-1 close (FR-6) or through an Admin action (FR-10).

#### Scenario: Last core field turns green
- GIVEN R has no live comment and one grey core field
- WHEN a reviewer validates that field during step 1
- THEN the field turns green
- BUT R must NOT end and must NOT queue a release
- AND IT MUST keep the round-2 automatic end exactly as today

### FR-4: Who finished, and who changed it later

Every reviewer of R SHALL see the sign-off list: each signer's nickname and date. A sign-off SHALL show "changed later by <nickname>" for every other reviewer who wrote on R after that sign-off. A sign-off alone is not a change: only a validation, check-all, comment add or withdraw counts (amended 2026-12-09, Santi, T-3 gate).

#### Scenario: B changes after A's sign-off
- GIVEN A signed off R on 9 Dec
- WHEN B validates a field of R on 11 Dec
- THEN R shows "Finished by A on 9 Dec 2026 · changed later by B"
- AND a write by A after A's own sign-off does not add "changed later by A"

#### Scenario: Nobody signed off
- GIVEN no sign-off on R
- THEN no "Finished by" notice is shown

### FR-5: "Assessed by" lists every reviewer

Results and Review SHALL show "Assessed by" with every reviewer who validated a field, commented, or signed off on R in round 1, by nickname, in order of first action. An Admin acting as a reviewer SHALL be shown as "Admin".

#### Scenario: Two assessors
- GIVEN A commented and B validated fields on R
- THEN R shows "Assessed by A, B" in the Results row and the Review sidebar (the Overview list clause was dropped 2026-12-10, Santi: Overview has no result list showing assessors)
- BUT it must NOT show a reviewer who only opened R
- AND IT MUST show no assessor names to the PROGRAM role (the same rule as today's `assessedBy` visibility)

### FR-6: Step-1 close ends every open round-1 result

When step 1 of a timeline closes, the system SHALL end every round-1 result of that timeline whose step-1 assessment is still open, with this outcome:

| Live comments | Unreviewed fields | Outcome | Release |
|---|---|---|---|
| Yes | None | `returned`, read as **Returned to program** once step 2 starts (Assessed before) | `not_qaed` |
| Yes | Some | `returned`, plus the list of unreviewed fields kept for the round-2 Lead (FR-12) | `not_qaed` |
| No | None | **Quality Assessed** | `qaed` |
| No | Some, or the result was never opened | **Not finished in round 1** (FR-9) | none |

Every end at step-1 close SHALL record that the system did it, never an assessor. Comments SHALL become visible to the program exactly as an end does today.

#### Scenario: Comments, all fields reviewed
- GIVEN R has live comments from A and B and no unreviewed field when step 1 closes
- WHEN the close runs
- THEN R ends `returned`, and one `not_qaed` release is queued
- AND R's comments become visible to the program, all of them, without assessor identity (as today)
- AND the end is recorded as done by the system

#### Scenario: No comments, all reviewed
- GIVEN every Assessed field of R is green and R has no live comment
- WHEN the close runs
- THEN R becomes Quality Assessed, and one `qaed` release is queued

#### Scenario: No comments, unreviewed fields
- GIVEN R has no live comment and two grey fields with no comment (or nobody opened R)
- WHEN the close runs
- THEN R reads **Not finished in round 1**
- BUT it must NOT become Quality Assessed and must NOT queue a release

#### Scenario: Complementary batch
- GIVEN a complementary batch whose step 1 closes on a different date from the main batch
- THEN its results are ended at its own step-1 close, by the same table

### FR-7: The close runs once, safely

The step-1 close SHALL process each result of a timeline's step 1 once (round-1 results added to the timeline after the close has run are still closed), SHALL resume after an interruption without ending a result twice or queuing a release twice, and SHALL leave alone any result already ended.

#### Scenario: Interrupted close
- GIVEN the close ended 300 of 1,000 results and the server restarted
- WHEN the close runs again
- THEN it ends the other 700
- BUT it must NOT end any of the 300 again or queue a second release for them

#### Scenario: Results ended before this change
- GIVEN results that ended under the old rule (first Finish) before the deploy
- WHEN the close runs
- THEN those results keep their outcome and release

#### Scenario: Dates of a closed step
- GIVEN step 1 of timeline T has closed and was processed
- WHEN an Admin tries to change step 1's dates
- THEN the change is refused as today (a closed step is locked)
- AND IT MUST record the close as done for T's step 1: a result already processed by the close is never processed again, and the close's marker is written once

### FR-8: Paced releases

Releases queued by a step-1 close SHALL be sent at most 50 per call to Reporting, with a configurable pause between calls, and with today's retry and back-off on failure.

#### Scenario: February batch
- GIVEN 2,000 releases queued by one close
- WHEN the outbox sends them
- THEN Reporting receives about 40 calls, each with at most 50 items, separated by the configured pause
- BUT it must NOT send one call per result
- AND IT MUST deliver each release exactly once, retrying a refused call with back-off

### FR-9: "Not finished in round 1" for the Admin

A result not finished in round 1 SHALL show the status **Not finished in round 1** to ADMIN users. ADMIN users SHALL be able to filter Results by it, and Overview SHALL count it.

#### Scenario: Admin sees the list
- GIVEN three results were not finished in round 1 in timeline T
- WHEN an Admin opens Results for T and filters by "Not finished in round 1"
- THEN the three results are listed with that status
- AND Overview shows the count 3 for T
- AND IT MUST show the status to the roles that see statuses today, and offer the actions (FR-10) to ADMIN only (403 for anyone else)

### FR-10: Admin actions on a not-finished result

An ADMIN SHALL be able to (a) review a not-finished result, acting as Assessor, and finish it, or (b) release it as is, after a confirmation. Either action ends the result at once by the FR-6 table, except that "release as is" ends it **Quality Assessed** whatever fields are unreviewed.

#### Scenario: Admin reviews and finishes
- GIVEN R is not finished in round 1 and step 1 has closed
- WHEN the Admin, acting as Assessor, comments on a field and finishes R
- THEN R ends `returned`, a `not_qaed` release is queued, and the comments become visible to the program
- AND the end is recorded as done by the Admin

#### Scenario: Admin releases as is
- GIVEN R is not finished in round 1
- WHEN the Admin confirms "Release as is"
- THEN R becomes Quality Assessed, and a `qaed` release is queued
- BUT it must NOT happen without the confirmation step
- AND IT MUST refuse a non-Admin with 403, and refuse with 409 `ASSESSMENT_NOT_UNFINISHED` a result that is not "Not finished in round 1" or whose round-1 membership has already ended (carried into round 2)

#### Scenario: Admin finishes with fields still unreviewed
- GIVEN R is not finished in round 1, step 1 has closed, and R still has no live comment and a grey field with no comment
- WHEN the Admin, acting as Assessor, finishes R
- THEN the finish is refused with 409 `ASSESSMENT_FIELDS_UNREVIEWED`, naming those fields
- AND R stays not finished, so the Admin can review the fields or release R as is

### FR-11: Round-2 entry for results not finished in round 1

A result still not finished in round 1 when the step-3 load runs SHALL enter round 2 for the Lead assessor. For such a result, the Lead SHALL be able to review **all** Assessed fields, not only core fields.

#### Scenario: Untouched result goes to the Lead
- GIVEN R stayed not finished in round 1 and no Admin acted on it
- WHEN the step-3 load of T runs
- THEN R enters round 2
- AND the Lead can validate and comment on every Assessed field of R
- BUT it must NOT change which other results enter round 2 (returned and resubmitted, as today)
- AND IT MUST keep core-only review for every other round-2 result

#### Scenario: Round 1 not fully closed yet
- GIVEN step 1 of T has closed and the close has not yet reached two of T's round-1 results
- WHEN an Admin starts the step-3 load of T
- THEN the load is refused with 409 `LOAD_ROUND_ONE_OPEN`, giving the count 2, and the load preview shows the same count
- BUT it must NOT drop or skip those two results
- AND IT MUST accept the load once the close has ended or marked them

### FR-12: The Lead sees unreviewed round-1 fields

For a round-2 result that ended round 1 with unreviewed fields (FR-6 row 2, or FR-11), the Lead's review SHALL mark each field nobody reviewed in round 1 as "Not reviewed in round 1".

#### Scenario: Returned with gaps
- GIVEN R ended round 1 `returned` with two unreviewed fields, and was resubmitted
- WHEN the Lead opens R in round 2
- THEN those two fields are marked "Not reviewed in round 1"
- AND no other field carries the mark

### FR-13: Reminder before step-1 close

Three days before step 1 of a timeline closes, the system SHALL email each assessor the list of results in their scope that nobody has signed off, once per timeline step.

#### Scenario: Reminder
- GIVEN step 1 of T closes on 14 Dec 23:59 (Rome), and assessor A covers five results with no sign-off
- WHEN 11 Dec 23:59 (Rome) passes
- THEN A receives one email listing the five results, with a link to each
- BUT it must NOT email an assessor whose covered results all have a sign-off
- AND IT MUST send nothing when email sending is turned off (`NOTIFICATION_EMAIL_ENABLED=false`), and never send twice for the same timeline step

## 7. Non-Functional Requirements

| ID | Attribute | Scenario (source → stimulus → response) | Measure | TRD ref |
|---|---|---|---|---|
| NFR-1 | Performance / Reporting load | Step-1 close with 2,000 results → releases queued → sent | ≤ 40 calls of ≤ 50 items; pause between calls configurable (default 3 s); all sent within 5 min with Reporting healthy; proven by a simulation test against a fake Reporting | QAS-PERF-2 (new measure) |
| NFR-2 | Availability / integrity | Close interrupted, or two API instances run it → resume | 0 results ended twice, 0 duplicate releases; resume needs no manual SQL | QAS-AVL-1 |
| NFR-3 | Timeliness | Step 1 closes → close runs | Every open result ended within 15 min of the closing time | new |
| NFR-4 | Modifiability / non-regression | Rounds 2–5 and steps 2–5 | Their existing suites pass with no assertion changed, except the round-2 entry and Lead scope of FR-11 / FR-12. A round-1 pin that lives in a round-2 file is not a round-2 assertion, and a shape-only update forced by the design § 6 contract (`assessedBy` as a list, the `not_finished` counter key) is allowed when no round-2 behavior value changes (design § 10.1, amended 2026-12-09, Santi) | QAS-MOD-2 |
| NFR-5 | Observability | Close runs → log | One structured log line per timeline step closed: counts per outcome, duration; release pacing logged per call | QAS-OBS-1 |
| NFR-6 | Data safety | Migration on a database with or without `0019_round_one_second_assessment` (qatest has it) | Migration applies on both; additive or explicitly reversed; a manual down script exists | new |
| NFR-7 | Security | Non-Admin → Admin actions | 100 % → 403; covered by e2e per route | QAS-SEC-2 |

### Defect classes and their gates

| Defect class this spec can produce | Gate (command or check) | Substitute / accepted risk |
|---|---|---|
| Wrong close outcome for a combination of comments and unreviewed fields | Server unit tests over the full FR-6 table (`cd server && pnpm test`) | — |
| Double end or double release on retry or concurrency | MySQL integration test of the close (skip-gated on `ASSESSMENT_IT_DATABASE_URL`) plus unit tests of the claim and marker | Human run on a local `_it` schema before PROD |
| Release burst exceeding the pace | Simulation test: 2,000 queued releases against a fake feed, asserting call count, batch size and pauses | WAF behavior is not testable in code: accepted risk, owned by Infra / Cris |
| Regression in rounds 2–5 or the old Finish flows | Existing server unit and e2e suites (`pnpm test`, `pnpm test:e2e`) | — |
| Wrong role access to the Admin actions | e2e per route (`pnpm test:e2e`) | — |
| Type or contract drift between server and client | `pnpm build` and `npx ng build` | — |
| UI wording, layout, 360 px, dark mode of the new notices and tags | jsdom specs for presence and states | Human check on qatest at the HITL pause (jsdom cannot judge layout) |
| Reminder sent wrongly (twice, to the wrong person, or while disabled) | Unit tests with a fake clock and a fake email client | — |
| Migration fails on qatest (0019 present) | Migration spec plus a human apply → down → re-apply on a local `_it` schema | Human step, like the superseded spec's T-1 |

## 8. Requirement ID Index

| ID | Title | Scenarios | Owning task(s) |
|---|---|---|---|
| FR-1 | Shared review during step 1 | B comments after A signed off · B cannot withdraw A's comment | tasks.md |
| FR-2 | Finish is a per-reviewer sign-off | A signs off · Two sign-offs · Signing off again | tasks.md |
| FR-3 | No automatic end in round 1 | Last core field turns green | tasks.md |
| FR-4 | Who finished, and who changed it later | B changes after A's sign-off · Nobody signed off | tasks.md |
| FR-5 | "Assessed by" lists every reviewer | Two assessors | tasks.md |
| FR-6 | Step-1 close ends every open round-1 result | Comments, all fields reviewed · No comments, all reviewed · No comments, unreviewed fields · Complementary batch | tasks.md |
| FR-7 | The close runs once, safely | Interrupted · Ended before · Dates of a closed step | tasks.md |
| FR-8 | Paced releases | February batch | tasks.md |
| FR-9 | "Not finished in round 1" for the Admin | Admin sees the list | tasks.md |
| FR-10 | Admin actions on a not-finished result | Reviews and finishes · Releases as is · Finishes with fields still unreviewed | tasks.md |
| FR-11 | Round-2 entry for results not finished in round 1 | Untouched result goes to the Lead · Round 1 not fully closed yet | tasks.md |
| FR-12 | The Lead sees unreviewed round-1 fields | Returned with gaps | tasks.md |
| FR-13 | Reminder before step-1 close | Reminder | tasks.md |
| NFR-1..7 | See § 7 | — | tasks.md |
