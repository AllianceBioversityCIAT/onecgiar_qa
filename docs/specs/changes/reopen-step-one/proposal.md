# Reopen step 1 after the close (F-060) — Proposal

> **In one line:** an Admin can reopen step 1 of a timeline after it closed, before step 2 opens. Every result the close ended goes back to `pending`, the releases not yet sent are cancelled, and the results already released are locked In QA again in Reporting through the existing intake call.

> **Superseded in part (2026-12-11):** `requirements.md` and `design.md` replace this proposal where they differ:
> - the generic `LOCKED` rule does not change; the reopen is a separate action;
> - results already Quality Assessed in Reporting stay so;
> - FR-6 marks the changed fields instead of refreshing the snapshot.
>
> See `design.md` § 12.

> **Superseded in part (2026-12-15, Santi — option A):** an open step 2 no longer blocks the reopen. An Admin can reopen a closed step 1 while step 2 is in progress, as long as no science program has responded on that timeline. Step 2 then goes back to upcoming, with a new opening after the new close. This replaces Mariagiulia's 2026-12-11 answer "only before step 2" (Q-5), which this proposal quotes below as history. See `requirements.md` FR-1 and `design.md` § 12.

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/reopen-step-one` |
| Slug | `reopen-step-one` — derived from the free-text argument (F-060 brief) |
| Type | Change |
| Deliverable | software |
| Approval Mode | gated |
| Status | Draft — waiting for Santi's review |
| Source | Excel findings, row F-060 (QA team, December 2026); Mariagiulia's answers, Teams, 2026-12-11; this conversation (Santi, 2026-12-11) |
| Owner | Santi (back end, `server/`); front: the date editor in Cycle (Yeck's area, coordinate) |
| Stack (detected) | Angular (`client/package.json`) → angular-developer, tailwind-design-system, spartan · NestJS + Drizzle/MySQL (`server/package.json`) → nestjs, nestjs-data, nestjs-testing |
| Depends on | `changes/round-one-shared-assessment` (merged, in `main`) |
| Parallel-safe | no — touches `step-close.*`, `release.*`, `timeline-rules.ts` and adds a migration |
| Last updated | 2026-12-11 |

## 2. Intent

Coordination sometimes closes step 1 by mistake, for example with a wrong date fixed a minute after it passed. Today that cannot be undone. QA should let the Admin undo the close safely, without leaving Reporting and QA out of step.

## 3. Problem / Current Behavior

| # | Today | Source |
|---|---|---|
| P-1 | A step whose state is `closed` refuses any change to its dates (`LOCKED`), so an Admin cannot reopen step 1 at all. | `server/src/admin-config/timelines/timeline-rules.ts:731-733` |
| P-2 | At the step-1 close the system ends every open round-1 result: `quality_assessed` or `returned` with a release row, or marks it "Not finished in round 1" (`round_one_unfinished_at`, no release). | `server/src/assessment/step-close.service.ts` (`CloseResult`, l. 49); `assessment.service.ts:436-474` (`applyEndCore`) |
| P-3 | Each end writes a release row (`pending`) in the same transaction and makes the round-1 comments visible to the program (`markCommentsVisible`). | `assessment.service.ts:447-458` |
| P-4 | The release rows go to Reporting `POST /qa/results/release` (`phase_year`, `result_id`, `outcome` `qaed`/`not_qaed`) right after the commit, paced by the release sweeper. | `server/src/ingestion/reporting-results-feed.client.ts:111-123`; `assessment/release.service.ts` |
| P-5 | When Reporting acknowledges a release, the membership ends (`released_qaed` or `returned`). | `docs/specs/assessment/step-1-assessment/execution.md:892`; `ingestion/loads.store.ts:362-373` |
| P-6 | The close runs once per timeline and step: a row in `timeline_step_jobs` (unique `timeline_id, step_position, job`) stops a second run. | `server/src/database/drizzle/schema/timeline-step-jobs.ts` |
| P-7 | The intake call `POST /qa/results/intake` (`phase_year`, `result_ids`) puts a result In QA in Reporting; the program can no longer edit or unsubmit it. | `reporting-results-feed.client.ts:100-109`; `docs/qa-context.md` § KPs (contract v1.29) |
| P-8 | Whether Reporting accepts an intake for a result it already released in the same phase. | `UNVERIFIED — confirm at source before relying on it` (Reporting team, contract `qa-catalog.en.md`) |

**What Mariagiulia asked (2026-12-11):** if the date is fixed right after the close, **all** results go back, including the ones already ended. Reopening is only before step 2; leftovers in step 2 are handled by an Admin.

## 4. Proposed Outcome

- In Cycle, the Admin can move the step-1 close date of a timeline to a future date **while step 2 has not opened**. The editor warns first, in plain words, what will happen (how many results go back, how many are already in Reporting).
- On save, in one transaction for QA's side:
  1. Release rows still `pending` are cancelled: they are never sent.
  2. Every round-1 result the close ended goes back to `pending`: the end, "Assessed by" of the system end and the "Not finished" mark are cleared, and the comments are hidden from the program again.
  3. The close marker of step 1 is removed, so the next close runs again on the new date.
- Results whose release was already `sent` are locked again in Reporting with the intake call. A result Reporting refuses to take back is listed to the Admin with its reason, and stays as it is.
- Every reopen leaves an audit row with the Admin, the counts and the results that could not be locked again.

## 5. Scope

- Unlock the step-1 close date of a `closed` step 1 when step 2 is still `upcoming` (Admin only).
- Undo of the close: cancel pending releases, re-open memberships and assessments, hide comments, clear `round_one_unfinished_at`, clear the step-1 close marker.
- Re-lock in Reporting through the existing intake port, with retries like the release outbox.
- Refresh the result snapshot of a re-locked result (the program may have edited it in between).
- Warning and result summary in the Cycle date editor.
- Audit and logs (counts only, no names: NFR of `round-one-shared-assessment`).

## 6. Non-Goals

- Reopening step 1 after step 2 opened (MG: Admin handles leftovers in step 2).
- Reopening any other step, or round 2 (Lead, TPB, PPU ends).
- Undoing a single result (this is per timeline).
- Changes on the Reporting side. If Reporting cannot take a released result back, that is a separate request to PRMS.
- Undoing ends made by a person before the close (an Admin finish or *Release as is* after the close are covered only if they happened before the reopen: see Open questions Q-3).

## 7. Affected Users, Systems, And Specs

| Who / what | How |
|---|---|
| Admin (QA coordination) | New action: reopen step 1 by moving its close date |
| Assessors | Their results become editable again until the new close |
| Program (SP) | Comments disappear again; a result already released goes back to In QA in Reporting |
| Reporting Tool (PRMS) | Receives intake calls for results it already released |
| `changes/round-one-shared-assessment` | Its close (FR-6, FR-7) and paced releases (FR-8) get a reverse path |
| `assessment/step-1-assessment` | Release outbox gains a `cancelled` status |
| `admin-config/timeline-step-times` | The `LOCKED` rule gets one exception |

## 8. Visual Reference

- Source: None.
- Notes: the visible part is small: a confirmation in the existing Cycle date editor and a result summary. Juanpa can draw it during `/akili-specify` if Santi wants.

## 9. Requirement Delta Preview

### ADDED Requirements
- Admin can reopen step 1 of a timeline whose step 2 has not opened, by moving the step-1 close date to the future.
- Reopen cancels the unsent releases and moves every result the close ended back to `pending` (MG, 2026-12-11).
- Reopen locks the already-released results again in Reporting (intake) and reports the ones Reporting refused.
- Reopen clears the step-1 close marker, so the close runs again on the new date.
- Reopen is audited.

### MODIFIED Requirements
- `timeline-step-times`: a `closed` step 1 is no longer always `LOCKED`; its close date can move to the future while step 2 is `upcoming`.
- Release outbox: a new `cancelled` status, never sent.

### REMOVED Requirements
- None.

## 10. Approach Options

| Option | How | Pros | Cons |
|---|---|---|---|
| **A. Reopen + re-lock (intake)** | Undo everything in QA; cancel unsent releases; intake the sent ones | Covers MG's "all results back"; Reporting stays aligned | Depends on Reporting accepting the intake (P-8); a short window where the program could edit |
| B. Grace window only | Hold the close-generated releases for N minutes; reopen only cancels them | No Reporting dependency; simple | Slower releases for everyone; does not help after the window |
| C. Prevention only | Strong warning when saving a close date in the past or near now | Tiny | Does not undo anything; MG asked for undo |

## 11. Recommended Approach

**A, with a short grace window from B as an extra (optional).** A is what MG asked for and reuses the existing intake call, so no new endpoint is needed in Reporting if P-8 holds. A grace window (for example 15 minutes) on releases made by the system close makes the common mistake ("a minute later") fully reversible without touching Reporting at all; it can be added later.

If Reporting answers that intake does not accept a released result, the spec falls back to B + C, and the re-lock becomes a request to PRMS.

## 12. Risks, Dependencies, And Open Questions

| # | Item | Owner |
|---|---|---|
| Q-1 | Does Reporting intake accept a result already released (`qaed` or `not_qaed`) in the same phase? What `not_taken` reason does it give otherwise? | Reporting team (ask before `/akili-specify`) |
| Q-2 | If the program already unsubmitted the result to edit it, can intake lock it? Or must the program submit it again first? | Reporting team |
| Q-3 | A result an Admin ended by hand after the close (*Finish* or *Release as is*): goes back too, or stays? | Mariagiulia |
| Q-4 | Should the assessors' sign-offs survive the reopen, or be cleared? | Mariagiulia / Santi |
| R-1 | Between release and re-lock, the program may have edited the result: the assessor would review new values. Mitigation: refresh the snapshot on re-lock. | Spec |
| R-2 | Race with the release sweeper sending a row while the reopen cancels it. Mitigation: cancel with a conditional update on `status = 'pending'` and no lease; treat a lost race as "sent". | Spec |
| R-3 | Migration number: `0020` is taken by the uncommitted `cycle_reporting_ipsr_phase` work on another branch; this spec takes the next free number at implementation time. | Santi |
| R-4 | The date editor in Cycle (`timeline-actions.ts`, `cycle.logic.ts`) is in Yeck's area (work split, 2026-12-10). | Santi + Yeck |
| KZ-auth--user-management--core-2 | Size tests from the defect-class gates (one suite per gate). | Spec |

## 13. Success Criteria

- An Admin reopens step 1 a minute after a mistaken close: 100 % of the ended results are `pending` again, 0 unsent releases go out after the reopen.
- Every released result is In QA again in Reporting, or listed to the Admin with Reporting's reason.
- The next close, on the new date, ends the results again exactly once (no duplicate releases).
- Rounds 2–5 suites pass unchanged.

## 14. Next Step

Ask Q-1 and Q-2 to the Reporting team, Q-3 and Q-4 to Mariagiulia. Then:

```text
/akili-specify changes/reopen-step-one
```
