# Reopen step 1 after the close (F-060) — Requirements

## 1. Document Control

| Spec path | Status | PRD stories | Last updated |
|---|---|---|---|
| docs/specs/changes/reopen-step-one | Approved — Santi, 2026-12-11 (Phase 1 and the judgment amendments); FR-1 amended by Santi, 2026-12-15 (option A: reopen while step 2 is in progress, no program response) | US-5, US-8 | 2026-12-15 |

| Field | Value |
|---|---|
| Type | Change |
| Deliverable | software |
| AI Agent | no |
| Depth | Full — data model, the release path to Reporting, a new call path to Reporting intake, a migration |
| Approval Mode | gated (inherited from `proposal.md`) |
| Source | `proposal.md` (approved by Santi, 2026-12-11); Mariagiulia's answers on F-060 (Teams, 2026-12-11) |
| Extends | `changes/round-one-shared-assessment` (FR-6, FR-7, FR-8); `admin-config/timeline-step-times` (a separate reopen action next to the `LOCKED` rule, which does not change) |
| Open questions | Q-1, Q-2 (Reporting team); Q-3, Q-4 (Mariagiulia); Q-6 (Santi) — see § 4 *Assumptions*. Q-5 is decided (Santi, 2026-12-15) |

## 2. Executive Summary

Step 1 sometimes closes by mistake, for example with a close date that was wrong and gets noticed a minute later. Today that cannot be undone: a closed step is locked, and the close has already sent the results to Reporting.

With this change, an Admin can move the close date of a closed step 1 into the future, as long as no science program has responded on that timeline. Step 2 may already be open: it goes back to upcoming, with a new opening after the new close. QA then puts the timeline back as it was before the close:

- every result the close ended is open again in step 1;
- releases not sent yet are cancelled;
- results already returned to the program in Reporting are locked In QA again; results Reporting already made Quality Assessed stay so;
- the close runs again, once, on the new date.

## 3. Glossary

| Term | Meaning |
|---|---|
| Step-1 close | The system run that ends every open round-1 result when step 1 reaches its closing moment (`changes/round-one-shared-assessment#FR-6`) |
| Reopen | An Admin moving the close date of a **closed** step 1 to a moment in the future |
| Close end | An end of a round-1 result in step 1 of this timeline after the closing moment: by the system at the close, or by an Admin (*Finish* or *Release as is*) after it |
| Release | The message QA sends to Reporting with a result id and `qaed` / `not_qaed`; it takes the result out of In QA |
| Unsent release | A release row in `pending` or `refused` state: Reporting never accepted it |
| Sent release | A release row Reporting accepted: the result is no longer In QA there |
| Re-lock | QA calling Reporting's intake for a result whose release was sent, so it is In QA again |
| Not re-locked | A result Reporting refused to take back (Q-1, Q-2); it stays released |

## 4. System Context & Scope

**In scope**
- Unlock the close date of a closed step 1 while step 2 is upcoming, or in progress with no program response on the timeline (Admin; Santi, 2026-12-15).
- A preview of what the reopen will do, before it is saved.
- Undo of the close ends of that timeline's step 1, cancellation of unsent releases, re-lock of sent ones.
- The fields the program changed on each re-locked result, marked on the review page.
- The close running again on the new date.
- Audit and logs.

**Out of scope**
- Reopening once a science program has responded on the timeline, or once step 2 has closed; reopening any other step. An Admin handles leftovers in step 2 (MG, 2026-12-11).
- Round 2 and later ends (Lead, TPB, PPU).
- Undo of a single result.
- KPs released right after a load (`not_in_qa`, `auto_validated`): they were never assessed in step 1.
- Any change inside Reporting. A result Reporting refuses to take back is reported, not forced.

**Current behavior** (cited at `fa5c2118`, branch `fix/open-in-reporting-ipsr`, same assessment code as `origin/main`)
- A step in state `closed` refuses any change to its opening or closing date with `LOCKED` (`server/src/admin-config/timelines/timeline-rules.ts:731-733`).
- A step must open after the previous step's closing minute (`OVERLAPS_PREVIOUS_STEP`, `timeline-rules.ts:193-231`). So step 1 can close later only if step 2 opens later too.
- A step in progress refuses a change of its opening date (`timeline-rules.ts:734-735`).
- The close ends each open round-1 result as `returned`, `quality_assessed`, or marks it not finished (`server/src/assessment/step-close.service.ts:49`).
- Each end writes one release row in the same transaction, unless it is `escalated`, and makes the round-1 comments visible to the program (`server/src/assessment/assessment.service.ts:447-458`).
- Release rows have three states: `pending`, `sent`, `refused` (`server/src/database/drizzle/schema/assessment-releases.ts:19`).
- They go to Reporting `POST /qa/results/release` with `phase_year`, `result_id` and `outcome` (`server/src/ingestion/reporting-results-feed.client.ts:111-123`).
- When Reporting accepts a release, the result's timeline membership ends: `released_qaed` or `returned` (`docs/specs/assessment/step-1-assessment/execution.md:892`; `server/src/ingestion/loads.store.ts:362-373`).
- The close runs once per timeline and step. A unique row in `timeline_step_jobs` stops a second run (`server/src/database/drizzle/schema/timeline-step-jobs.ts`).
- Reporting's intake call `POST /qa/results/intake` (`phase_year`, `result_ids`) puts results In QA and answers `taken` / `not_taken` with a reason (`reporting-results-feed.client.ts:100-109`; `server/src/ingestion/results-feed.port.ts:75-84`).
- Whether intake accepts a result whose `not_qaed` release Reporting accepted in the same phase: `UNVERIFIED — confirm at source before relying on it` (Q-1, Reporting team).
- A `qaed` release makes the result Quality Assessed in Reporting, and Reporting lists only Submitted results (`docs/specs/archive/2026-11-09-ingestion--timeline-sync/design.md` P-2, P-3). So a Quality Assessed result is not taken back (FR-3).

**Assumptions until the open questions are answered**

| # | Question | Owner | Assumption in this spec | If the answer differs |
|---|---|---|---|---|
| Q-1 | Does intake accept a result whose `not_qaed` release it accepted in the same phase? | Reporting team | Yes | FR-5 cannot lock again: the spec falls back to cancelling unsent releases only, plus the warning of FR-2 (proposal option B + C) |
| Q-2 | Can intake lock a result the program has unsubmitted to edit? | Reporting team | No: it comes back `not_taken` | Nothing changes: FR-5 already reports refusals |
| Q-3 | Do results an Admin ended by hand after the close also go back? | Mariagiulia | Yes: "all results back" (MG, 2026-12-11) | FR-3 is limited to system ends |
| Q-4 | Do the assessors' sign-offs survive a reopen? | Mariagiulia | Yes: they stay as history, and "changed later by" shows new writes | FR-3 also clears sign-offs |
| Q-5 | If step 2 opens right at the step-1 close, is a reopen needed while step 2 is open? | Santi (product owner) | **Decided, Santi, 2026-12-15 (option A):** yes. QA timelines run back to back (step 2 opens the minute after step 1 closes), so "only before step 2" made the reopen unusable. A reopen is allowed while step 2 is in progress, as long as no science program has responded on that timeline; any program response refuses it. This supersedes MG's answer of 2026-12-11 ("only before step 2"); Santi informs MG | — (decided) |
| Q-6 | After a reopen, should assessors get the step-1 reminder email again before the new close? | Santi | No: the reminder is not sent twice | The reopen also clears the reminder record, and the reminder goes out again |

## 5. Stakeholders / Personas

| Role (PRD § 3) | Scope | What they need from this spec |
|---|---|---|
| ADMIN (QA coordination) | All timelines | Undo a mistaken step-1 close, and see what it will do before saving |
| ASSESSOR | Result types they hold | Results open again for review until the new close |
| PROGRAM | Own results | Not see comments, or edit in Reporting, while step 1 is open again |
| Reporting (system) | Intake and release routes | Receive one intake per re-locked result, never a release that was cancelled |

## 6. Functional Requirements

### FR-1: Admin reopens a closed step 1

An ADMIN SHALL be able to reopen a **closed** step 1 by moving its closing date to a moment after now, when step 2 of the same timeline is upcoming or in progress, no science program has responded on that timeline, and round 2 has not started for the timeline. In the same action the Admin MAY move step 2's opening date, which keeps the order of the steps; when step 2 is in progress the Admin MUST move it to after the new close, and step 2 goes back to upcoming. The reopen is its own action; the ordinary timeline edit keeps refusing changes to a closed step (`LOCKED`) as today. *(Amended 2026-12-11, judgment round 1 — approved by Santi, 2026-12-11. Amended 2026-12-15, Santi, option A: step 2 in progress with no program response is allowed; supersedes Q-5's answer of 2026-12-11.)*

A **program response** is any answer a science program saved in QA on a comment of a result of that timeline: accept, accept with comment, disagree, or a clarification request (design § 11 P-25). Opening the program view, reading comments or asking for an access code is not a response.

What a reopen with step 2 in progress cannot undo, and does not try to: a program may already have read the step-1 comments in the program view, and may have received an access-code email (P-27). QA sends no email when step 2 opens, so there is no "step 2 is open" email to take back (P-27).

#### Scenario: Mistaken close, step 2 not open
- GIVEN step 1 of timeline T closed at 10:00, and step 2 opens tomorrow
- WHEN an Admin moves step 1's close to next Friday 23:59 and step 2's opening to the Monday after
- THEN the save is accepted and step 1 of T reads `in_progress`
- BUT it must NOT accept a new close that is before now, to the minute (`BEFORE_TODAY`)
- AND IT MUST still refuse a change to step 1's opening date (`LOCKED`)

#### Scenario: Step 2 open, no program response
- GIVEN step 1 of T closed at 23:59 yesterday, step 2 opened at 00:00 today, and no science program has responded on T
- WHEN an Admin moves step 1's close to next Friday 23:59 and step 2's opening to the Monday after
- THEN the save is accepted: step 1 of T reads `in_progress`, and step 2 reads `upcoming` with its new opening
- AND the program no longer sees the comments of the results that went back (FR-3)
- BUT it must NOT accept the reopen without a new step-2 opening after the new close (`OVERLAPS_PREVIOUS_STEP` on `steps[1].opensAt`)

#### Scenario: Step 2 open, a program already responded
- GIVEN step 2 of T is in progress, and a science program has responded on one comment of T
- WHEN an Admin tries to reopen step 1
- THEN the reopen is refused, saying a program has already responded (`REOPEN_PROGRAMS_RESPONDED`), and nothing is written
- AND IT MUST refuse it the same way when the response is saved after the preview and before the Admin confirms

#### Scenario: Step 2 closed or round 2 started
- GIVEN step 2 of T has closed
- WHEN an Admin tries to reopen step 1
- THEN the reopen is refused, saying step 2 has closed (`REOPEN_STEP_TWO_STARTED`)
- AND IT MUST refuse it for every step past step 2 that has closed or is in progress
- AND IT MUST refuse it when round 2 has started for T (a round-2 load, an early move to step 3, or results carried to round 2)
- AND the ordinary timeline edit still refuses a change to the dates of a closed step (`LOCKED`)

#### Scenario: Not an Admin
- GIVEN a user without the Admin role
- WHEN they send the same change
- THEN it is refused with 403, as every timeline edit is today

### FR-2: The Admin sees what the reopen will do

Before a reopen is saved, the system SHALL show the Admin, for that timeline: how many results go back to step 1, how many of them are already released to Reporting and will be locked again, and how many releases will be cancelled. When not zero, it SHALL also show how many results stay Quality Assessed and how many are active in another timeline (FR-3). The Admin SHALL confirm before the save.

#### Scenario: Preview
- GIVEN the close of T ended 120 results: 80 releases sent, 30 still pending, 10 not finished
- WHEN the Admin moves step 1's close to the future
- THEN the confirmation says 120 results go back to step 1, 80 will be locked again in Reporting, and 30 releases will be cancelled
- BUT it must NOT save before the Admin confirms
- AND IT MUST say that results Reporting refuses to lock again stay released (FR-5)

#### Scenario: Numbers changed between the preview and the save
- GIVEN the preview said 30 pending releases, and 5 were sent before the Admin confirmed
- WHEN the Admin confirms
- THEN the reopen applies to the state at save time: 85 are locked again and 25 cancelled, and the result summary (FR-8) shows those numbers

### FR-3: Results the close ended go back to step 1

On a reopen, every round-1 result of that timeline with a close end SHALL go back to the state it had before the end: `pending` in step 1, open for its assessors, with no outcome, no end and no "Not finished in round 1" mark. Its comments SHALL be hidden from the program again. Validations, comments and sign-offs SHALL stay as they are (Q-4).

Two kinds of results SHALL NOT go back, and SHALL be counted and shown to the Admin instead. *(Amended 2026-12-11, judgment round 1 — approved by Santi, 2026-12-11.)*
- A result that ended Quality Assessed and whose `qaed` release Reporting already accepted. Reporting has already made it Quality Assessed, and it cannot be taken back (P-14b in `design.md`).
- A result that is already active in another timeline of the cycle.

A result moved early to step 2 (its membership has `moved_to_step_two_at` set) SHALL also NOT go back, and is not counted: the move ended it with the system actor and its program is already answering in step 2 (P-24 — approved by Santi, 2026-12-15). Consequences accepted by Santi (2026-12-15, after the T-11 review): such a result keeps its comments visible to its program and stays answerable after a reopen sends step 2 back to upcoming; and a program response on it counts as a program response for the timeline, so it refuses the whole step-1 reopen (`REOPEN_PROGRAMS_RESPONDED`).

#### Scenario: Moved early to step 2
- GIVEN result M was moved early to step 2, and the move ended its step-1 membership with the system actor
- WHEN the Admin reopens step 1
- THEN M stays as it is, in step 2, and is in no count of the preview or of the result summary

#### Scenario: Returned result
- GIVEN result R ended `returned` at the close, and its comments became visible to the program
- WHEN the Admin reopens step 1
- THEN R reads Pending in step 1, and its assessors can validate and comment again
- AND the program no longer sees R's comments
- BUT it must NOT delete or change any validation or comment of R

#### Scenario: Not finished result
- GIVEN result S was marked "Not finished in round 1" at the close
- WHEN the Admin reopens step 1
- THEN S reads Pending, and no longer shows in the "Not finished in round 1" filter
- AND IT MUST be processed again by the next close (FR-7)

#### Scenario: Admin ended a result after the close
- GIVEN an Admin used *Release as is* on result U after the close
- WHEN the Admin reopens step 1
- THEN U goes back to Pending like the others (Q-3)

#### Scenario: Quality Assessed already in Reporting
- GIVEN result Q ended Quality Assessed at the close, and Reporting accepted its `qaed` release
- WHEN the Admin reopens step 1
- THEN Q stays Quality Assessed in QA and in Reporting, and the Admin sees it counted as "stays Quality Assessed"
- BUT a result whose `qaed` release was not sent yet goes back like the others, and its release is cancelled

#### Scenario: Active in another timeline
- GIVEN result A was released after the close, and a load of another timeline of the same cycle took it in
- WHEN the Admin reopens step 1
- THEN A stays as it is in both timelines, and the Admin sees it counted as "active in another timeline"
- BUT it must NOT make the reopen fail

#### Scenario: Results that are not step-1 ends
- GIVEN KP K was released `qaed` right after the load (not in QA, or auto-validated), and result V ended before the close by the old first-Finish rule
- WHEN the Admin reopens step 1
- THEN K and V keep their state and their release
- BUT it must NOT queue an intake for K or V

### FR-4: Unsent releases are cancelled

On a reopen, every release of a result that goes back (FR-3) and that Reporting has not accepted (`pending` or `refused`) SHALL be cancelled and SHALL never be sent afterwards.

#### Scenario: Close a minute ago
- GIVEN the close queued 30 releases and none was sent yet
- WHEN the Admin reopens step 1
- THEN the 30 releases are cancelled, and Reporting receives no release for those results
- AND IT MUST NOT need an intake call for them (they never left In QA)

#### Scenario: Release in flight
- GIVEN one `not_qaed` release was being sent while the Admin confirmed
- WHEN Reporting accepts it after the reopen started
- THEN the result is treated as sent: it is locked again (FR-5)
- BUT it must NOT end up both cancelled and released without a re-lock
- AND IT MUST, for a `qaed` release accepted the same way, list the result to the Admin as "not locked again: already Quality Assessed in Reporting", with no intake *(amended 2026-12-11, judgment round 2 — approved by Santi, 2026-12-11)*

### FR-5: Sent releases are locked again in Reporting

On a reopen, every result that goes back (FR-3) and whose `not_qaed` release Reporting accepted SHALL be locked In QA again through Reporting's intake. A later release of the same result SHALL wait until its re-lock is answered. A result Reporting refuses SHALL be reported to the Admin with Reporting's reason, and SHALL stay Pending in QA.

#### Scenario: Re-lock
- GIVEN result R's `not_qaed` release was sent, so R is not In QA in Reporting
- WHEN the Admin reopens step 1
- THEN QA calls intake for R, and R is In QA again in Reporting
- AND the program can no longer edit or unsubmit R

#### Scenario: Reporting refuses
- GIVEN the program unsubmitted result W to edit it after its release
- WHEN QA calls intake for W and Reporting answers `not_taken` with a reason
- THEN W is listed to the Admin as "not locked again" with that reason
- BUT it must NOT retry W forever: a `not_taken` answer is final for that reopen

#### Scenario: Reporting down
- GIVEN Reporting answers 5xx or times out
- THEN QA retries the intake with the same back-off as releases, until Reporting answers
- AND IT MUST NOT call intake twice for a result Reporting already answered

### FR-6: A re-locked result shows what the program changed

When Reporting locks a result again, QA SHALL find which fields the program changed in between, and the review page SHALL mark each of them with "Changed in Reporting Tool" and its current value, as round 2 does today. The stored values QA took at the load SHALL NOT be rewritten. *(Amended 2026-12-11, judgment round 1 — approved by Santi, 2026-12-11.)*

#### Scenario: Program edited before the re-lock
- GIVEN the program changed R's title in Reporting after the release
- WHEN R is locked again
- THEN R's review page marks the title "Changed in Reporting Tool" with the new title
- AND a comment made before keeps its "Value when commented"
- AND IT MUST retry finding the changes on the next sweep if Reporting fails, without calling intake again

### FR-7: The close runs again on the new date

A reopen SHALL clear the record that step 1 of that timeline was closed, so the close runs again at the new closing moment, by the same rules (`changes/round-one-shared-assessment#FR-6`, `#FR-7`), and once only.

#### Scenario: Second close
- GIVEN T was reopened, and its new close is Friday 23:59
- WHEN Friday 23:59 passes
- THEN the close ends every open round-1 result of T once, and queues one new release for each `returned` or `quality_assessed` result
- BUT it must NOT send a cancelled release
- AND IT MUST NOT run the close for T before the new closing moment

#### Scenario: Reopened twice
- GIVEN T was reopened, closed again, and reopened a second time
- THEN each reopen and each close applies once, with the same rules

### FR-8: Every reopen is recorded

Each reopen SHALL leave an audit record with the Admin, the moment, the old and new close, and the counts at save time: results back, releases cancelled, re-locks queued, results kept Quality Assessed, results active elsewhere. When Reporting has answered every re-lock, the record SHALL gain the results locked again and not locked again. The Admin SHALL see the summary after the save, and the "not locked again" list until the next close. *(Amended 2026-12-11, judgment round 1 — approved by Santi, 2026-12-11.)*

#### Scenario: Summary
- GIVEN the reopen of T moved 120 results back, cancelled 30 releases, locked 78 again, and 2 were refused
- THEN the Admin sees those four numbers and the two results with Reporting's reason
- AND the audit holds 120, 30 and 80 from the save, and 78 and 2 once the last re-lock is answered
- BUT it must NOT write names, emails or result content in the logs (counts and ids only)

### FR-9: The reopen is all or nothing in QA

The QA part of a reopen (FR-3, FR-4, FR-7, and the queue of re-locks for FR-5) SHALL apply completely or not at all. The calls to Reporting MAY finish after the save.

#### Scenario: Failure in the middle
- GIVEN the database fails after 50 of 120 results were moved back
- THEN nothing of the reopen is kept: the close date, the 120 ends and the releases stay as before the save
- AND the Admin sees an error and can try again

#### Scenario: Close and reopen at the same time
- GIVEN the release sweeper or the close job is running on T when the Admin confirms
- THEN either the reopen sees the state after them or they see the state after the reopen
- BUT it must NOT leave a result that goes back (FR-3) ended with its release cancelled, or with its release sent and no re-lock queued or listed
- AND IT MUST stop a close walk that was running when the reopen committed, without ending any result that went back and without recording the close as done *(amended 2026-12-11, judgment round 2 — approved by Santi, 2026-12-11)*

## 7. Non-Functional Requirements

| ID | Attribute | Scenario (source → stimulus → response) | Measure | TRD ref |
|---|---|---|---|---|
| NFR-1 | Integrity | Reopen with 2,000 results, a concurrent sweep | 0 releases sent after their cancellation; 0 results left ended; 0 duplicate intakes per result per reopen | QAS-AVL-1 |
| NFR-2 | Timeliness | Reopen saved, Reporting healthy | Every re-lock answered within 15 min; the save itself answers in ≤ 5 s for 2,000 results | new |
| NFR-3 | Reporting load | 2,000 re-locks | Intake calls of ≤ 50 results each, with the same pause between calls as releases | QAS-PERF-2 |
| NFR-4 | Security | Non-Admin → reopen or its preview | 100 % → 403; covered by e2e per route | QAS-SEC-2 |
| NFR-5 | Observability | Reopen, each intake call | One structured log line per reopen (counts, duration) and per intake call (sent, taken, not taken); no personal data | QAS-OBS-1 |
| NFR-6 | Data safety | Migration on TEST and PROD | Adds tables, columns and enum values, and swaps the release unique key for a "one live release" key; a manual down script exists, safe only before the first reopen *(amended 2026-12-11, judgment round 2)* | new |
| NFR-7 | Non-regression | Close, releases, rounds 2–5, the timeline edit | Their existing suites pass with no assertion changed, except the release unique key (one *live* release per assessment) and the close walk's new step-1 re-check *(amended 2026-12-11, judgment round 1)* | QAS-MOD-2 |

### Defect classes and their gates

| Defect class this spec can produce | Gate (command or check) | Substitute / accepted risk |
|---|---|---|
| A step that must stay locked becomes editable, or a valid reopen is refused | Unit tests over the reopen eligibility, every step-1 state × step-2 state × program response × round-2 state, plus the unchanged timeline-edit lock suite (`cd server && pnpm test`) | — |
| A reopen saved after a program response (race between the preview and the save) | Unit test of the reopen with a response that appears after the preview, judged under the timeline lock | MySQL ordering of the response's timeline `FOR SHARE` against the reopen's `FOR UPDATE`: qatest walk at G-2 |
| A result left ended, or a non-step-1 result (KP, old end) moved back | Unit tests of the reopen selection over each end kind | — |
| A cancelled release still sent, or a sent one not locked again (race) | Unit tests with a fake store, plus the MySQL integration suite (skip-gated) | No local database in this org: the MySQL run happens on qatest after the deploy, with a human walk at the HITL pause |
| Duplicate intake, or endless retry on `not_taken` | Unit tests with a fake feed (taken, not taken, 5xx, timeout) | — |
| Reporting does not accept intake of a `not_qaed` released result (Q-1) | No code check can see it | Human check on Reporting TEST before T-HITL; until then, accepted risk owned by Santi |
| The second close skips or double-processes results | Unit tests of the close after a reopen | MySQL run on qatest |
| Comments still visible to the program after a reopen | Unit test of the program view after the reopen | Human check in the Reporting embed on TEST |
| Wrong role access | e2e per route (`pnpm test:e2e`) | — |
| Type or contract drift between server and client | `cd server && pnpm build` and `cd client && npx ng build` | — |
| Wording, layout, 360 px and dark mode of the confirmation and summary | jsdom specs for presence and states | Human check on qatest at the HITL pause |
| Migration fails on TEST | Migration spec, plus the qatest pipeline running it | Down script tried on qatest |

## 8. Requirement ID Index

| ID | Title | Scenarios | Owning task(s) |
|---|---|---|---|
| FR-1 | Admin reopens a closed step 1 | Mistaken close · Step 2 open, no program response · Step 2 open, a program already responded · Step 2 closed or round 2 started · Not an Admin | tasks.md |
| FR-2 | The Admin sees what the reopen will do | Preview · Numbers changed | tasks.md |
| FR-3 | Results the close ended go back to step 1 | Returned · Not finished · Admin ended after close · Quality Assessed already in Reporting · Active in another timeline · Not step-1 ends | tasks.md |
| FR-4 | Unsent releases are cancelled | Close a minute ago · Release in flight | tasks.md |
| FR-5 | Sent releases are locked again | Re-lock · Reporting refuses · Reporting down | tasks.md |
| FR-6 | A re-locked result shows what the program changed | Program edited before the re-lock | tasks.md |
| FR-7 | The close runs again on the new date | Second close · Reopened twice | tasks.md |
| FR-8 | Every reopen is recorded | Summary | tasks.md |
| FR-9 | The reopen is all or nothing in QA | Failure in the middle · Close and reopen at the same time | tasks.md |
| NFR-1 … NFR-7 | See § 7 | — | tasks.md |
