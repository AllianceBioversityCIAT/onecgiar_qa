# Proposal — Shared round-1 assessment

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/round-one-shared-assessment` |
| Slug | `round-one-shared-assessment` — given as the first token of the argument |
| Type | Change |
| Deliverable | software |
| Stack (detected) | NestJS (`server/package.json`) → nestjs, nestjs-data, nestjs-feature, nestjs-testing · Angular (`client/package.json`) → angular-developer, tailwind-design-system |
| Approval Mode | gated |
| Business approval | Mariagiulia (QA process owner), Ángel and Santi, 2026-12-09, on the reference doc below; the incomplete-result rules refined by Santi in chat the same day |
| Proposal approved | Santi, 2026-12-09 — "todo como recomiendas": Option A, Q-1..Q-5 resolved as recommended (§ 11) |
| Requirement source | Conversation with Santi (2026-12-09) and the proposal doc https://claude.ai/artifact/S85zJfRJr9yabTZYwjm8cN (Spanish) / https://claude.ai/artifact/KSU3QCR5fERnX4Yw2xemYc (English). No Jira ticket named |
| Visual source | None. The change reuses existing Review and Results components; wording is settled in `/akili-specify` |
| Replaces | `changes/round-one-second-assessment` (branch `feat/round-one-second-assessment`, on `dev`/qatest only, never merged to `staging`) |
| Branch | `feat/round-one-shared-assessment`, from `origin/staging` at `dba9f8b` |
| Depends on | none · Parallel-safe: no (touches the round-1 end and release path shared by every assessment spec) |

## 1. Intent

Several assessors can review the same result during step 1, at the same time or on different days, as in the previous QA platform. "Finish assessment" becomes each assessor's own sign-off instead of the end of the result. The result ends when step 1 closes, and the system finishes whatever is still open.

## 2. Problem / Current Behavior

What happens today on `staging`:

- **The first Finish ends the result for everyone.** Finish runs a conditional end on `status='pending'`, and a later Finish gets 409 `ASSESSMENT_FINISHED` (`server/src/assessment/assessment.service.ts:756-760`, `:1036-1043`).
- **Finish releases to Reporting at once.** `applyEnd` inserts the release row (`qaed`, or `not_qaed` when the result has comments) and makes the round-1 comments visible (`assessment.service.ts:1044-1055`). `finish` then dispatches without waiting (`:777`, `:789-795`).
- **A result can also end on its own.** When the last core field turns green and there is no comment, `validateAt` ends it `quality_assessed` and releases it (`assessment.service.ts:605-649`; `endAfterValidation` in `assessment-rules.ts:34-42`).
- **Nothing happens when step 1 closes.**
  - Writes are refused with `step_closed` (`server/src/assessment/scope.ts:395-428`), and an unfinished result stays `pending` with nothing released (`qa-status.ts:138-142`).
  - No step-transition job exists. The only timers are the release sweeper and the reporting-state sweeper (`server/src/assessment/release-sweeper.ts:20-31`).
  - `endMemberships(timeline_closed)` sets only `ended_at`/`end_reason` and runs during a later load of another timeline (`server/src/ingestion/loads.unit-of-work.ts:463-482`).
- **Two assessors can already write at once.** The assessment row is one per result and step, not per reviewer (`server/src/database/drizzle/schema/result-assessments.ts:69-74`). Field validations are shared, last write wins (`assessment-field-validations.ts:16-18`).
- **Only one name is shown.** `assessedBy` is a single person, the one who finished (`client/src/app/core/api/assessment.models.ts:142`, `:370`; `assessment.service.ts:1076-1079`).
- **Finish blocks only on core fields.** It refuses while a core field is grey with no comment (`assessment-rules.ts:55-69`, 409 `ASSESSMENT_CORE_UNCOMMENTED`). For other fields it only warns, and the reviewer can "Finish anyway" (`client/src/app/pages/workspace/review/review-view.ts:145-175`).
- **Only the author withdraws a comment** (`assessment.service.ts:2324-2326`).
- **Round 2 takes a round-1 result only if it went back to the program and was resubmitted** (`server/src/ingestion/load-rules.ts:150-197`). The Lead works on core fields only (`assessment.service.ts:481-494`).
- **An email client exists but sends no reminders.** `EmailClient` is not exported beyond `AccessNotifier` (`server/src/notifications/notifications.module.ts:15-16`).

The built change `round-one-second-assessment` made the first assessor decide, with a switch, whether a second assessment is needed, and kept "first Finish ends the result". The business rejected that rule on 2026-12-09 after the qatest check.

## 3. Proposed Outcome

| Moment | Result |
|---|---|
| Step 1, no assessor finished | `Pending` |
| Step 1, one or more assessors finished | `Assessed`, with "Finished by A on 9 Dec" (and "changed later by B" if someone wrote after). Still open to every assigned assessor |
| Step 1 closes: all fields reviewed, with comments | System finish, then `Returned to program` (release `not_qaed`). The program answers every comment (assessor identity is not shown to the program, as today; corrected at specify, design P-5) |
| Step 1 closes: all fields reviewed, no comments | System finish, then `Quality Assessed` (release `qaed`) |
| Step 1 closes: comments, but some field not reviewed | Goes to the program like any result with comments. The round-2 Lead assessor is told which fields nobody reviewed |
| Step 1 closes: no comments and some field not reviewed, or never opened | Not Quality Assessed. Listed as **"Not finished in round 1"** for the Admin / QA lead, who can review it or release it as is. Otherwise it goes to the round-2 Lead assessor |

Every result shows every assessor who worked on it: "Assessed by A, B".

## 4. Scope

- **Finish** becomes a per-assessor sign-off. It keeps the unreviewed-fields check, records who finished and when, and does not end or release the result.
- **Remove the automatic end on validation** in round 1. A result ends only when step 1 closes.
- **New step-1 close job.** It runs when step 1 of a timeline closes. For each result it does a system finish, then the end and release by the rules in § 3. It is recorded as done by the system, never by an assessor.
- **"Not finished in round 1" list** for the Admin / QA lead: a tag and filter in Results, and a count in Overview. Two actions: review it, or release it as is (with confirmation).
- **Lead hand-off.**
  - Mark the fields nobody reviewed, so the round-2 Lead sees them.
  - Let a not-finished result with no comments enter round 2.
- **"Assessed by A, B"** with every assessor, in Results, Review and Overview.
  - *Note (2026-12-10, Santi, at `/akili-test`):* the Overview part was dropped; Overview has no result list showing assessors (requirements FR-5). Results and Review keep it.
- **Reminder email** to assessors before step 1 closes, listing their results with no Finish.
- **Complementary batches** follow the same rules, each on its own step-1 date.

## 5. Non-Goals

- No change to steps 2–5 (program, Lead, TPB, PPU) beyond the two hand-offs in § 4.
- No per-reviewer assessment rows. Field validations stay shared, last write wins.
- A second assessor cannot withdraw or delete another assessor's comment.
- No "Further assessment" switch, waiting state, "Validate first assessment" or "Release with one assessment" (the rejected model).
- `feat/round-one-second-assessment` is not merged to `staging`. Its pieces are reused by copying them into this spec's tasks, never by merging that branch.

## 6. Affected Users, Systems, And Specs

| Area | Impact |
|---|---|
| Assessors | Finish no longer closes the result; they see who else finished |
| Admin / QA lead | New "Not finished in round 1" list and two actions |
| Lead assessor (round 2) | Sees the round-1 fields nobody reviewed; may receive results with no comments |
| Science programs | Receive results at step-1 close, not at each Finish |
| Reporting | Releases arrive in a batch at step-1 close instead of one by one |
| Server | `server/src/assessment/` (finish, validate, end, release), new step-close job, `server/src/ingestion/load-rules.ts` (round-2 entry), `server/src/notifications/` (reminder) |
| Client | `pages/workspace/review/`, `pages/workspace/results/`, `pages/workspace/overview/` |
| Specs | `changes/round-one-second-assessment` (superseded), `escalation/round-2` (Lead scope), F-034 status labels |
| Data | qatest already has migration 0019 from the superseded spec. This spec's migration must follow 0019 or reverse it explicitly |

## 7. Visual Reference

- Source: None
- Location: n/a
- Notes: Reuse existing components: the Review notice and banner, Results tags, Overview counts, and the QA kit dialog for "release as is". Wording for "Finished by", "changed later by" and "Not finished in round 1" is settled in `/akili-specify`.

## 8. Requirement Delta Preview

### ADDED Requirements

- Per-assessor Finish record (who, when), shown to every assessor of the result.
- "Changed later by B" when someone writes after a Finish.
- Step-1 close job: system finish, end and release for every result of that step.
- "Not finished in round 1" state, with a list, filter and count for the Admin / QA lead, and the actions "review" and "release as is".
- Unreviewed fields handed to the round-2 Lead.
- Round-2 entry for a not-finished result with no comments.
- "Assessed by" with every assessor.
- Reminder email before step 1 closes.

### MODIFIED Requirements

- Finish no longer ends the result or releases it. A second Finish by another assessor is allowed.
- Release timing moves from each Finish to step-1 close.
- `Assessed` status covers "at least one assessor finished, step 1 still open".

### REMOVED Requirements

- First Finish wins (409 `ASSESSMENT_FINISHED` for another assessor in step 1).
- Automatic end on validation in round 1.

## 9. Approach Options

| Option | How | For | Against |
|---|---|---|---|
| **A. Step-close job** (recommended) | A timer, like the release sweeper, finds timelines whose step 1 closed and not yet processed. It ends their results in idempotent batches | Fits the existing sweeper pattern. Runs once, on time, and can be retried. Releases go through the existing outbox | A new job to monitor. Needs a "processed" marker per timeline and step |
| B. End lazily on first read or write after the close | The next request on a result ends it | No new job | Results nobody opens never end, and the Lead list stays empty. Releases arrive at random times |
| C. End at the next load (`endExpired` path) | Reuse the load unit of work | Code already exists | Runs only when another timeline loads; the code itself says "no job ever runs it" |

## 10. Recommended Approach

**Option A.** It is the only option that ends every result on the step-1 date without depending on someone opening it. It reuses two things that already exist and are tested: the release outbox and its sweeper (`release-sweeper.ts`), and the conditional end in `applyEnd`.

Order of work, decided in `/akili-specify`:
1. Finish as a sign-off, and remove the auto-end.
2. The step-close job.
3. The "Not finished in round 1" list and its actions.
4. The Lead hand-off and the round-2 entry.
5. "Assessed by A, B".
6. The reminder email.

## 11. Risks, Dependencies, And Open Questions

| # | Item | Owner |
|---|---|---|
| R-1 | **Release in bulk.** At step-1 close, every result of the timeline is queued at once (about 35 today; 1,000–2,000 in the February batch, per Cris, 2026-12-10). **What travels:** only `result_id` + `outcome` (`qaed` / `not_qaed`), at most 50 items per call (`server/src/ingestion/reporting-results-feed.client.ts:111-121`; `server/src/assessment/release.service.ts:55` `RELEASE_BATCH = 50`). So 2,000 results make about 40 calls, sent once. **Reporting app limit:** 100 req/min global (`onecgiar-pr-server/src/app.module.ts:72-77`), but the QA routes skip it with `@SkipThrottle()` (`qa-catalog.controller.ts:52`, on `origin/master` and `origin/staging`). **WAF:** managed by Infra, not visible in code; Cris is asking. **Mitigations:** (a) a pause between batches at step-1 close (e.g. 3 s, about 2 min for 2,000 results), tunable; (b) Cris's proposal: QA calls Reporting over the internal network, bypassing the WAF and the public Apache entry. This is a deploy dependency, not a code task, as long as Infra gives an internal `https://` name, because `REPORTING_API_URL` is validated `https://`-only (`server/src/config/env.validation.ts:142`). An `http://` + IP route would need that validation changed and Infra's approval, since the API key would travel unencrypted inside the network. (c) A simulation task: 2,000 queued releases against a fake Reporting, counting calls, pace and retries | Spec / Cris / Infra |
| R-2 | **Migration 0019 on qatest.** The superseded spec's columns are already in the TEST database. This spec either reuses or drops them, with a migration numbered after 0019 | Spec |
| R-3 | **`dev` already carries the superseded code.** Merging this branch to `dev` will conflict with it. Plan the dev merge (revert there first, or resolve) with Yeck | Yeck |
| R-4 | **Round-2 entry changes `load-rules.ts`,** which every round-2 load uses. A no-comment result entering round 2 is new, and the Lead today sees only core fields | Spec / Mariagiulia |
| R-5 | **The step-close job fails halfway** (server restart, Reporting down). Mitigation: idempotent, resumable per result; a "processed" marker per timeline and step; never two ends for one result; the Admin sees a timeline whose close did not complete. Covered by tests | Spec |
| R-6 | **Deploy while a step 1 is open.** Results already ended under the old rule stay as they are; the new rule applies only to results still open. Covered by tests | Spec |
| R-7 | **The step-1 close date is changed after the job ran.** A processed close is never re-run, and moving the date later does not reopen results. Covered by tests | Spec |
| R-8 | **No-comment results reach Reporting later** (at step-1 close, not at Finish). Accepted by the business: the program does not act before step 2 | Accepted |
| Q-1 | **Resolved (Santi, 2026-12-10):** Finish keeps blocking on grey **core** fields only (non-core keeps the soft warning). At step-1 close, "incomplete" means **any** Assessed field left grey with no comment | — |
| Q-2 | **Resolved:** the round-2 Lead reviews **all** Assessed fields of a not-finished, no-comment result (only in that case); core-only stays for every other round-2 result | — |
| Q-3 | **Resolved:** a not-finished result the Admin / QA lead leaves untouched enters round 2 at the step-3 load, like the rest | — |
| Q-4 | **Resolved:** reminder email **3 days** before step 1 closes, to the assessors only (the QA lead sees the list on screen) | — |
| Q-5 | **Resolved:** after a Finish, a later write by another assessor keeps A's Finish and adds "changed later by B" | — |
| D-1 | Yeck's OK is needed for the merge to `staging`, and his help to take the superseded branch out of `dev` (R-3). He was not among the approvers | Santi |
| D-2 | Infra (via Cris): whether the WAF lets the step-close pattern through, and an internal `https://` route from QA to Reporting | Cris / Infra |

## 12. Success Criteria

- On qatest, two assessors review the same result on different days, and both appear as "Assessed by A, B".
- A Finish by A does not stop B from commenting while step 1 is open.
- When step 1 closes, every result of the timeline ends according to § 3, with no manual step. Each release reaches Reporting once.
- A result with no comments and unreviewed fields is never Quality Assessed by the system. It appears in the "Not finished in round 1" list.
- The round-2 Lead sees which round-1 fields nobody reviewed.
- Existing steps 2–5 suites pass unchanged, apart from the two hand-offs.

## 13. Next Step

```text
/akili-specify changes/round-one-shared-assessment
```
