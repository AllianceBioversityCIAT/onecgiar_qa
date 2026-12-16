# Reopen step 1 after the close (F-060) — Design

## 1. Document Control

| Spec path | Requirements | Status | Last updated |
|---|---|---|---|
| docs/specs/changes/reopen-step-one | `requirements.md` (Phase 1 approved by Santi, 2026-12-11; amended by judgment round 1, and by Santi's option A of 2026-12-15, see § 12) | Approved — Santi, 2026-12-11 (JUDGMENT: APPROVED ✅, `judgment.md`); eligibility amended by Santi, 2026-12-15 | 2026-12-15 |

| Field | Value |
|---|---|
| Depth | Full (re-checked in § 10.1) |
| Cited at | `2193564a` (branch `fix/open-in-reporting-ipsr`); `origin/staging` at `906b7ce6` |
| Exploration | One Explore scout (citations as run), greps inline, two judgment-day judges (`judgment.md`) |
| Backend route | architecture: `software-architect` (significant: a new outbox and a new Reporting call path) · api-contract: `api-design-principles` · error-model: `error-handling-patterns` · implement: `nestjs-feature`, `nestjs-data`, `nestjs-testing` |
| Design route | Cycle step drawer, Admin only; `impeccable-bridge` + `angular-developer`, `tailwind-design-system`, spartan |

## 2. Executive Summary

The reopen is a **dedicated Admin action in the assessment module**, not a change to the generic timeline edit. `POST /timelines/:id/steps/1/reopen` runs one transaction:

1. lock the timeline;
2. move step 1's close (and step 2's opening if needed);
3. take back every close end of step 1 except the ones Reporting already marked Quality Assessed;
4. cancel unsent releases;
5. queue a **re-lock** for each sent `not_qaed` release.

A new **re-lock outbox** (`assessment_relocks`) is sent by the existing release sweeper. It calls Reporting intake and, once Reporting takes the result, flags the fields the program changed. While a re-lock is pending, a new release of the same result waits.

The step-1 close re-checks under its lock that step 1 is still closed, so a close walk that started before the reopen stops.

Two schema changes make a second close possible:
- release rows get a `cancelled` status;
- their one-per-assessment unique key becomes one *live* row per assessment, with a plain index kept for the foreign key.

The generic `PATCH /timelines/:id` and its `LOCKED` rule do not change.

## 3. Architecture Overview

```mermaid
flowchart LR
  A[Admin · Cycle step drawer] -->|GET preview / POST reopen| C[StepReopenController<br/>assessment module]
  C --> S[StepReopenService]
  S -->|one tx: timeline FOR UPDATE| DB[(MySQL)]
  SW[Release sweeper<br/>every 60 s] --> R[ReleaseService]
  SW --> L[RelockService]
  CL[Step-close sweeper] -->|re-checks step 1 closed under the share lock| DB
  L -->|POST /qa/results/intake| RP[Reporting]
  L -->|details → reporting_field_changes| DB
  R -->|POST /qa/results/release<br/>waits for pending re-locks| RP
```

Legend: boxes are NestJS providers; cylinders are stores; arrows are calls. The reopen writes only to MySQL. Calls to Reporting always go through an outbox and a sweeper, never inside the request (FR-9).

**State of one round-1 result across close → reopen → close**

| Before reopen | Reopen does | After reopen |
|---|---|---|
| Not finished (`round_one_unfinished_at` set) | Clear the mark and the unreviewed keys | Pending |
| Ended, release `pending` or `refused` | Assessment back to `pending`, comments hidden, release `cancelled` | Pending, never released |
| Ended, release leased (in flight) | Same, release `cancelled`; a late `sent` ack queues a re-lock (DD-6) | Pending; re-lock if Reporting took the release |
| Ended `returned`, `not_qaed` release `sent` (membership ended `returned`) | Same, membership un-ended, release `superseded_at`, re-lock queued | Pending; In QA again once Reporting takes it |
| Ended `quality_assessed`, `qaed` release `sent` | Nothing: Reporting already moved it to Quality Assessed (P-14b, DD-11) | Unchanged, counted `keptQaed` |
| Ended and released, but the result is active in another timeline of the cycle | Nothing | Unchanged, counted `activeElsewhere` |
| Ended before the closing minute by a person (old first-Finish), or a KP released at load | Nothing | Unchanged |

## 4. Extended Directory Structure

```text
server/
  drizzle/0021_reopen_step_one.sql                     (new; next free number after 0020 on this branch)
  drizzle/rollback/0021_reopen_step_one.down.sql       (new)
  src/database/drizzle/schema/
    assessment-releases.ts      (status + cancelled; superseded_at; reopen_id; live_key; plain index)
    assessment-relocks.ts       (new)
    timeline-reopens.ts         (new)
    timeline-audit-events.ts    (+ action reopen_step_one)
    assessment-audit-events.ts  (+ action reopen)
  src/common/error-codes.ts     (+ REOPEN_NOT_CLOSED, REOPEN_STEP_TWO_STARTED, REOPEN_PROGRAMS_RESPONDED, REOPEN_ROUND_TWO_STARTED)
  src/admin-config/timelines/timeline-rules.ts  (export the merged-state check; no rule changes)
  src/assessment/
    step-reopen.controller.ts   (new)  step-reopen.service.ts (new)  step-reopen.store.ts (new)
    step-reopen-rules.ts        (new, pure: eligibility, selection, Rome minute comparison)
    relock.service.ts (new)     relock.store.ts (new)
    release.service.ts          (ack: a late `sent` on a cancelled row)
    release.store.ts            (cancel; claim skips results with a pending re-lock)
    release-sweeper.ts          (also dispatches re-locks, several rounds per sweep)
    step-close.service.ts       (re-check step 1 closed under the share lock; stop the walk)
    step-close.store.ts         (record the close marker only while step 1 is closed)
    assessment.service.ts       (releaseAsIs: re-check the not-finished mark under the lock;
                                 view: changed fields of a re-locked round-1 result)
    assessment-view.ts          (round-1 path carries `changedInReporting` for a re-locked result)
    assessment.errors.ts        (+ the four reopen errors)
    dto/reopen-step-one.dto.ts  (new)
client/src/app/
  core/api/cycles-api.ts        (+ preview, reopen, latest)
  pages/workspace/cycle/step-reopen-dialog.ts / .html (new)
  pages/workspace/cycle/step-drawer.ts (+ "Reopen step 1" action on a closed step 1)
```

The snapshot store, the snapshot entity and `ai-suggestions-rules.ts` are **not** touched (DD-9).

## 5. Data Model

Migration `0021_reopen_step_one`. It adds tables, columns and enum values, and swaps one unique key for another (NFR-6 as amended). It comes with a manual down script. The final number is set at implementation time: `0020` is taken on this branch, and `origin/staging` ends at `0019`.

**Order** (C-2: the unique key is the only index behind the `assessment_id` FK, P-17):

| # | Statement | Why |
|---|---|---|
| 1 | Create `timeline_reopens`, then `assessment_relocks` (below) | Step 4 references `timeline_reopens` |
| 2 | `timeline_audit_events.action` gains `reopen_step_one`; `assessment_audit_events.action` gains `reopen` | FR-8 |
| 3 | Add plain index `ix_assessment_releases_assessment (assessment_id)` | Keeps an index under the FK, so step 7 is allowed |
| 4 | `assessment_releases.status` gains `cancelled`; add `reopen_id` (nullable, FK `fk_assessment_releases_reopen` → `timeline_reopens`) and `superseded_at` (nullable datetime) | FR-4, FR-7, FR-8 |
| 5 | Add stored generated `live_key` = `IF(status = 'cancelled' OR superseded_at IS NOT NULL, NULL, assessment_id)` | One live release per assessment (DD-7) |
| 6 | Add unique `uq_assessment_releases_live (live_key)` | A second close can insert |
| 7 | Drop `uq_assessment_releases_assessment` | — |

**Down script**, in reverse:
1. re-create `uq_assessment_releases_assessment`;
2. drop `uq_assessment_releases_live` and `live_key`;
3. drop FK `fk_assessment_releases_reopen`, then `reopen_id` and `superseded_at`;
4. remove `cancelled` from the status enum;
5. drop the plain index;
6. remove the two audit enum values;
7. drop `assessment_relocks`, then `timeline_reopens`.

Its header says it is only safe before the first reopen. It fails, on purpose, when an assessment has two release rows, when a row is `cancelled`, or when an audit row uses a new action.

**New tables**

| Table | Columns | Keys | Why |
|---|---|---|---|
| `assessment_relocks` | `id`, `reopen_id` FK, `timeline_result_id`, `result_id`, `phase_year`, `status` enum(`pending`,`taken`,`not_taken`,`superseded`), `attempts`, `lease_until`, `reason` varchar(32), `created_at`, `answered_at`, `changes_checked_at` (nullable) | unique (`reopen_id`, `timeline_result_id`); index (`timeline_result_id`, `status`) | FR-5, FR-6, NFR-1 |
| `timeline_reopens` | `id`, `timeline_id`, `actor_id`, `old_closes_at`, `new_closes_at`, `old_step2_opens_at`, `new_step2_opens_at`, `counts` json, `settled_counts` json (nullable), `settled_at` (nullable), `request_id`, `created_at` | index (`timeline_id`, `id`) | FR-8 |

**Counts — one naming set everywhere (C-5).**
- Saved by the reopen in `counts`: `back`, `notFinished`, `cancelled`, `relockQueued`, `keptQaed`, `activeElsewhere`.
- Written by the re-lock service in `settled_counts` when the reopen has no `pending` re-lock left: `relocked` (`taken`), `notRelocked` (`not_taken`), `relockSuperseded` (`superseded`). Their sum equals the number of re-lock rows of the reopen, which is `relockQueued` plus any queued later by a late ack.
- The preview (§ 6) answers the same keys as `counts`, plus nothing else.

**Enum values** (step 2 above): `timeline_audit_events.action` `reopen_step_one`; `assessment_audit_events.action` `reopen` (one row per result moved back that has a step-1 assessment, NULL field keys; a not-finished result that was never opened has no assessment, so it is counted in the timeline audit row only — amended 2026-12-11, T-4).

`timeline_step_jobs`: no schema change. The reopen deletes the step-1 `close` row of the timeline. The `reminder` row stays unless Santi decides otherwise (Q-6, DD-8).

**Rows written by a reopen, per result moved back (FR-3)**

| Table | Write |
|---|---|
| `result_assessments` (step 1) | `status = 'pending'`, `finished_at` NULL, `finished_by` NULL, `ended_by_system = 0`, `finished_as_admin = 0` — the first four because of `chk_result_assessments_finished` (P-5); `finished_as_admin`, which the CHECK does not read, so a pending assessment carries no Admin finisher (amended 2026-12-11, T-4) |
| `timeline_results` | When `end_reason = 'returned'`: `ended_at`, `end_reason`, `reporting_state`, `reporting_checked_at` NULL (guarded un-end, DD-12). Always: `round_one_unfinished_at`, `round_one_unreviewed_keys` NULL |
| `assessment_comments` | `visible_to_program_at = NULL` for the assessment's comments |
| `assessment_releases` | `pending` / `refused` → `cancelled` + `reopen_id`; a `sent` `not_qaed` row → `superseded_at` |
| `assessment_relocks` | one `pending` row per `sent` `not_qaed` release |

Untouched: validations, comments and their states, comment events, sign-offs (`assessment_reviewers`), AI usage, `reporting_field_changes`, snapshots.

## 6. API Design

The controller is class-level `@RequirePermission(Permission.ADMIN_ACCESS)`, like `TimelinesController` (P-18).

| Method | Path | Request | Response | Errors |
|---|---|---|---|---|
| GET | `/api/v1/timelines/:id/steps/1/reopen-preview` | — | `{ eligible, reason?, counts: { back, notFinished, cancelled, relockQueued, keptQaed, activeElsewhere }, timelineVersion }` | 401 `AUTH_TOKEN_INVALID` / `AUTH_USER_NOT_ADMITTED`, 403 `AUTH_PERMISSION_DENIED`, 404 `TIMELINES_NOT_FOUND`, 503 |
| POST (`@Idempotent()`) | `/api/v1/timelines/:id/steps/1/reopen` | `{ version, closesAt, step2OpensAt? }` (Rome local strings, same shape as the timeline edit) | `{ reopenId, counts, timeline }` | 400 `VALIDATION_FAILED` (field issues `BEFORE_TODAY`, `OVERLAPS_PREVIOUS_STEP`, `CLOSES_BEFORE_OPENS`), `MALFORMED_JSON`; 401; 403; 404 `TIMELINES_NOT_FOUND`; 409 `REOPEN_NOT_CLOSED`, `REOPEN_STEP_TWO_STARTED`, `REOPEN_PROGRAMS_RESPONDED`, `REOPEN_ROUND_TWO_STARTED`, `TIMELINES_VERSION_STALE`, `CYCLES_CLOSED`; 503 |
| GET | `/api/v1/timelines/:id/reopens/latest` | — | `{ reopenId, createdAt, counts, settledCounts \| null, pendingRelocks, notRelocked: [{ resultCode, reason }] }`, or `null` when the timeline was never reopened or its step 1 closed again after the latest reopen | 401, 403, 404, 503 |

- `reopen-preview` reads without locks. `reopen` recomputes everything under the lock and answers with the real counts (FR-2, *Numbers changed*).
- **Refusal codes (amended 2026-12-15, Santi option A, DD-2, DD-15).** The preview's `reason` and the POST's 409 carry the same code, judged by the same rule, in this order: `REOPEN_NOT_CLOSED` (step 1 is not closed); `REOPEN_STEP_TWO_STARTED` (step 2 has closed, or a later step is not upcoming — the name is kept, only its meaning narrows); `REOPEN_PROGRAMS_RESPONDED` (new: a science program has responded on the timeline, P-25); `REOPEN_ROUND_TWO_STARTED`. A step 2 in progress with no program response is eligible.
- **`step2OpensAt` when step 2 is in progress (amended 2026-12-15).** Required in effect: step 2's stored opening is at or before now, and the new close is at or after now, so a request without `step2OpensAt` always fails the existing overlap rule — 400 `VALIDATION_FAILED`, field `steps[1].opensAt`, code `OVERLAPS_PREVIOUS_STEP`. No new code: the client already maps that field (P-28). The new opening must be after the new close, so step 2 reads `upcoming` after the save. The reopen does not run the generic edit's `LOCKED` rule on step 2's opening (DD-1), so an in-progress step 2 can move.
- "Until the next close" (FR-8): `latest` answers `null` once a `close` marker for step 1 exists with `done_at` after the reopen's `created_at`. The close records its marker only while step 1 is closed and stops its walk when it finds step 1 open (§ 7), so a walk that raced the reopen leaves no marker.
- The new 409 codes are registered in `common/error-codes.ts`, like `ASSESSMENT_NOT_UNFINISHED` (P-18).
- The POST calls `idempotency.markExecuted` inside its transaction, and the module provides the replay reader, like the timeline edit (P-19).

## 7. Backend Module Design

**`step-reopen-rules.ts` (pure).**
- `reopenEligibility(steps, now, hasLoad, roundTwo, programsResponded)` answers eligible, or, first match wins (amended 2026-12-15, Santi option A):
  - `REOPEN_NOT_CLOSED` when step 1 is not `closed`;
  - `REOPEN_STEP_TWO_STARTED` when step 2 is `closed`, or any step after step 2 is not `upcoming` (step 2 `upcoming` or `in_progress` passes);
  - `REOPEN_PROGRAMS_RESPONDED` when `programsResponded`: the timeline has at least one program response (P-25). Judged whatever step 2's state, so the DD-10 premise holds in every case;
  - `REOPEN_ROUND_TWO_STARTED` when the timeline has a round-2 load or any membership with `entry_round > 1`, or any round-1 membership ended `not_finished` by the round-2 carry (P-20). An early move to step 3 is a round-2 load, so it lands here (P-28).
- `programsResponded` is one store read: `EXISTS` an `sp_comment_responses` row whose comment's assessment belongs to a membership of the timeline (any step, any round, a deleted comment included). The preview and the reopen call the same `refusal()` path; the reopen calls it after the timeline `FOR UPDATE` (step 2 below).
- The new dates are checked by the merged-state check of `timeline-rules.ts`, exported for this use with no rule change (order, overlap, closes-before-opens, DST: P-2). `BEFORE_TODAY` is checked on the new close.
- `endedAfterClose(finishedAt, oldClosesAt)`: `compareMinutes(nowInRome(finishedAt), oldClosesAt) > 0`. Step 1 stays open through the `:59` of its closing minute, so only an end in a **later** minute counts (C-6, P-16).

**`StepReopenService.reopen`.** One READ COMMITTED transaction with the same lock order as the close and the ack (P-4):
1. cycle `FOR SHARE`, timeline `FOR UPDATE`, version check;
2. eligibility under the lock, program responses included (P-26: a response commits under the timeline `FOR SHARE`, so it is either visible to this read or refused `SP_STEP_CLOSED` after the commit, because step 2 is upcoming by then);
3. update step 1 `closes_at` (and step 2 `opens_at`), bump the timeline version;
4. select the memberships to move back (below), in id order;
5. insert the `timeline_reopens` row with zero counts (the `reopen_id` foreign keys of § 5 need it before any release or re-lock row is written); lock their step-1 assessments `FOR UPDATE`, sorted;
6. apply the § 5 writes, in batches of 200;
7. set the final `counts` on the `timeline_reopens` row, insert the timeline audit row, one assessment audit row per result that has a step-1 assessment, and the idempotency record (target: the reopen id);
8. delete the step-1 `close` marker.

Deadlocks are retried as in the step-close unit of work.

**Selection (FR-3)** — round-1 memberships of the timeline (`entry_round = 1`) whose step-1 assessment is one of:
- not finished: `round_one_unfinished_at` set;
- ended by the system: `ended_by_system = 1`;
- ended by an Admin after the close: `finished_as_admin = 1` and `endedAfterClose` (Q-3).

The Rome comparison runs in code over the candidate rows, not in SQL (P-16).

Excluded:
- memberships with no step-1 assessment and no not-finished mark (KPs released at load);
- ends in or before the closing minute by a person (old first-Finish);
- `quality_assessed` ends whose `qaed` release was `sent` (DD-11), counted `keptQaed`;
- memberships moved early to step 2 (`timeline_results.moved_to_step_two_at` set): the step-two move ended them with the system actor and their program is already answering, so they are never read as a system end; not counted (P-24, Santi 2026-12-15). The candidate read selects the column and `classifyCandidate` checks it first; there is no guard for a missing column.

A `qaed` release that is still unsent is cancelled like any other, and its result moves back.

**Guarded un-end (DD-12).**
- The un-end is one conditional UPDATE per membership: `ended_at = NULL … WHERE id = ? AND end_reason = 'returned' AND NOT EXISTS (another membership of the cycle with the same active key)`. The subquery reads the same table, so it is wrapped in a derived table (MySQL error 1093 otherwise).
- 0 rows → the membership is left ended and counted `activeElsewhere`, and the rest of its writes are skipped.
- A duplicate-key error from a concurrent load is caught per row and counted the same way, so the reopen never fails on it.

**Close walk re-check (C-4).**
- `closeMembership` already takes the timeline `FOR SHARE` through `lockTimelineShared`, which returns the steps (P-4).
- It now also checks, under that lock, that step 1 is still `closed` at the walk's `now`. If not, it writes nothing and returns a new outcome, `step_open`.
- On `step_open`, `closeTimeline` breaks the walk like a shutdown does: no marker (`not_reached`), and the outcome is not counted as `skipped`.
- `recordClose` inserts the marker only while step 1 is still closed: one statement that checks `timeline_steps.closes_at` under the same condition the due list uses. A walk that finished just before a reopen committed therefore records no marker after it.
- A reopen that commits while a walk is running stops the walk at its next membership.

**`releaseAsIs` re-check (I-1).** `releaseAsIsAt` re-reads `roundOneUnfinished` under the assessment lock. If the mark was cleared by a reopen, it answers `ASSESSMENT_NOT_UNFINISHED`. The "never cleared" comment is corrected.

**Releases (FR-4, DD-6).**
- Rows `pending` (leased or not) and `refused` become `cancelled` + `reopen_id`.
- `sent` `not_qaed` rows get `superseded_at` and one `assessment_relocks` row.
- **Ack on a cancelled row.** The settle stays conditional on `status = 'pending'`. On 0 rows, the ack reads the row once to tell the two cases apart:
  - `status = 'sent'`: another dispatcher acknowledged it; nothing to do, as today.
  - `status = 'cancelled'` and Reporting answered `released` or `not_in_qa`: the row becomes `sent` + `superseded_at`. The membership is not ended. The audit row is `release_sent` with the row's original actor (NULL for a system end), as today. Then, by outcome:
    - `not_qaed`: a re-lock is queued for the row's `reopen_id`.
    - `qaed`: Reporting has made the result Quality Assessed (DD-11), so no intake is tried. A re-lock row is written directly as `not_taken` with reason `qaed_in_reporting`, so the Admin sees the result in the "not locked again" list. The result stays Pending in QA until the next close ends it.
- **Ordering against a later release (S-1).** The release claim skips a release whose `timeline_result_id` has a `pending` re-lock. A second close's release therefore always goes after the re-lock is answered.
- **A re-lock made useless (S-1).** When the re-lock service claims a row whose membership is ended again (a second close ended it), the row becomes `superseded`, with no intake.
- **A late ack that never landed (added 2026-12-11, Santi, option A').** A late ack can be lost: its transaction fails (DB error, or a deadlock after the retries), and a `cancelled` row is never due again, so Reporting may hold a released result that QA shows as cancelled, with no re-lock (the state FR-4 forbids). To close that gap the reopen (or the re-lock dispatch, at implementation choice) queues a `pending` re-lock for every release it cancels that was **already attempted** (`attempts > 0`, status `pending` at cancel time). A `refused` release gets none: Reporting never released it. The re-lock dispatch handles it like any other re-lock (P-22: intake on a result Reporting still holds In QA answers `taken` with no side effect). A later late ack for that row finds the re-lock already queued and does not insert a second one (unique `reopen_id, timeline_result_id`); it still settles the release and, for `qaed`, turns the queued re-lock into `not_taken` with `qaed_in_reporting` if it is still `pending`. Side effect: the result's next release waits for that re-lock (DD-14); a re-lock Reporting refuses shows in the Admin's "not locked again" list. *Execute-time note (T-6, 2026-12-14):* the reopen queues these re-locks in its own transaction and decides each release from its row read `FOR UPDATE` (status and attempts as they are at cancel time). A re-lock's intake is not due while a cancelled release of the same reopen and result holds a send lease (`lease_until` in (now, now + lease + tolerance]), so Reporting always sees the in-flight release before the intake.

**`RelockService` (FR-5, FR-6).** Same shape as `ReleaseService`: claim with lease and back-off, batches of ≤ 50, the same `batchPauseMs` pause between calls (NFR-3).
1. `taken` → `taken` + `answered_at`.
2. `not_taken` → `not_taken` + Reporting's reason, cut to 32 characters like releases. Final for that reopen (FR-5).
3. 5xx or timeout → back-off, as releases.
4. **Field changes (FR-6, S-3).** A `taken` row with `changes_checked_at` NULL is picked again:
   - when intake answered `changed = false` for the result (the port already says so, P-8), only `changes_checked_at` is set — on the row's first claim only; a row claimed more than once is always checked, because its first answer may have been lost and a second intake always answers `changed = false` (P-22) (execute-time note, T-6, 2026-12-14);
   - otherwise `details` for the result's assessed fields, a diff against the stored snapshot values, `recordReportingChanges` for the changed keys (the existing writer, idempotent on `timeline_result_id, field_key`, P-21), then `changes_checked_at`.

   A failure only leaves `changes_checked_at` NULL, and the next sweep retries. No second intake. On a second reopen the tag keeps the first detection date, because the writer keeps the first row; accepted.
5. When the reopen has no `pending` re-lock left, write `settled_counts` and `settled_at` on `timeline_reopens`.

**Throughput (S-2).**
- `release-sweeper.ts` calls `relocks.dispatch({ maxRounds: 10 })` after the release dispatch, through the same one-at-a-time send gate as releases (NFR-3).
- That is up to 500 re-locks per sweep.
- The sweeper re-arms about 60 s after a sweep ends, and 10 paced rounds take about 30 s or more. So one cycle is about 90 s, and 2,000 re-locks take about 4 sweeps: 5 to 7 minutes (NFR-2: ≤ 15 min).

**Review page view for a re-locked round-1 result (FR-6, DD-9).** Today `changedInReporting` is built only on the round-2 path (P-21). The view service gains a round-1 branch for a membership that has a `taken` re-lock:
- it reads `findReportingChanges` for the membership;
- it reads the current values of those keys once with `details`, like the PPU read;
- `assessment-view.ts` carries `changedInReporting` on the round-1 field view.

When Reporting is down, the tag shows without the value. Round-1 rows are keyed by the round-1 membership id, so they never show in round 2.

**Errors.** `REOPEN_NOT_CLOSED`, `REOPEN_STEP_TWO_STARTED`, `REOPEN_PROGRAMS_RESPONDED`, `REOPEN_ROUND_TWO_STARTED`: 409, in `assessment.errors.ts` and `common/error-codes.ts`. `REOPEN_STEP_TWO_STARTED` now means "step 2 has closed, or a later step started" and its message says so (DD-15). Reporting errors never reach the Admin request: they live in the outbox.

**Observability (NFR-5).**
- One log line per reopen: `step_reopen`, timeline id, counts, duration.
- One line per re-lock call: `relock_send`, sent, taken, not taken.
- One line per settled reopen: `step_reopen_settled`.
- Ids and counts only.

## 8. Frontend / UX Component Architecture

- **Where:** the Cycle step drawer (`step-drawer.ts`). Today a closed step shows its dates as read-only text (P-10). For step 1 only, when the preview says `eligible`, the drawer adds a secondary action **Reopen step 1**.
- **`StepReopenDialog`** (spartan alert dialog). Page mode: product UI, environment `ENV-*` as recorded by `impeccable-bridge` at execution.
  1. **Dates:** new close of step 1 and, when needed, new opening of step 2 (prefilled one day after). Server field issues use the existing `serverRowMessage` texts.
  2. **Preview:** FR-2's three numbers and its statement:
     - "120 results go back to step 1";
     - "80 will be locked again in Reporting";
     - "30 releases are cancelled";
     - "Results Reporting refuses to lock again stay released."

     When non-zero, also "12 results stay Quality Assessed (already final in Reporting)" and "2 results are active in another timeline and stay as they are".
  3. **Confirm:** primary button "Reopen step 1", secondary "Cancel". Busy state while saving.
  4. **Summary:** after the save, the real counts. Then `reopens/latest` (`pendingRelocks`, `relocked`, the "not locked again" list), polled every 30 s while `pendingRelocks > 0`, up to 15 min (NFR-2).
- **States:** loading preview, not eligible (with reason, no action), error (toast + stay open), success.
- **Amended 2026-12-15 (Santi option A, client is Yeck's):** the action also shows on a closed step 1 whose step 2 is in progress, when the preview says `eligible`. The reason texts gain `REOPEN_PROGRAMS_RESPONDED` ("A science program has already responded on this timeline, so step 1 can no longer be reopened."), and `REOPEN_STEP_TWO_STARTED` now reads as "step 2 has closed". With step 2 in progress the step-2 opening is always asked for (it must move after the new close), and the dialog says step 2 goes back to upcoming until then.
- 360 px: the dialog stacks its fields. Tokens: existing `--warning` for the notice; no new token.
- **Review page:** the "Changed in Reporting Tool on <date>" tag already exists for round 2 (`changedInReporting`, P-21). Showing it in round 1 needs the server branch of § 7 and a client change in `pages/workspace/review/**`, Yeck's area. It is its own task (T-10, server + client), coordinated with Yeck.
- **Ownership:** `step-drawer.ts` is next to Yeck's `cycle.logic.ts` and `timeline-actions.ts` (work split, 2026-12-10). The dialog is a new file. The drawer change is one added action. Coordinate with Yeck before merge.

## 9. Shared Contracts or Package Extensions

- Client models for the preview, reopen and latest responses, mirrored in `client/src/app/core/api/`.
- Reporting contract: **no change**. The existing `intake` and `details` port methods are reused (P-8).
- No new env vars. The re-lock uses the release pacing config.

## 10. Design Decisions

| ID | Decision | Alternatives rejected | Consequence | Requirements |
|---|---|---|---|---|
| DD-1 | A dedicated reopen endpoint in the assessment module. The generic `PATCH /timelines/:id` keeps `LOCKED` for closed steps; `timeline-rules.ts` only exports its merged-state check | Relax `checkLocks` in the generic edit: that path runs its rules outside the transaction (P-3), would mix undo side effects into every timeline edit, and touches Yeck's area | Explicit action with its own confirmation, audit and preview | FR-1, FR-2, NFR-7 |
| DD-2 | Eligibility (amended 2026-12-15, Santi option A): step 1 `closed`; step 2 `upcoming` or `in_progress`; no program response on the timeline; no round-2 load or carry — all judged under the timeline lock. A step 2 in progress moves back to `upcoming` with a new opening after the new close | Step 2 `upcoming` only (Q-5's 2026-12-11 answer): QA timelines run back to back, so step 2 opens the minute after step 1 closes and the reopen was practically never usable (found in the G-2 walk) | The reopen works on back-to-back timelines. Once any program has responded, it is refused (`REOPEN_PROGRAMS_RESPONDED`): moving the result back would undo an answer the program already gave | FR-1 |
| DD-3 | Select system ends, not-finished marks, and Admin ends in a later Rome minute than the close | Select only `ended_by_system` (excludes Admin ends, against Q-3's assumption); a SQL time comparison (zone unknown, P-16) | Switching to system-only is one predicate if MG answers otherwise | FR-3 |
| DD-4 | One transaction for all QA writes, timeline `FOR UPDATE` first | One transaction per result (like the close) | All or nothing (FR-9). The ack waits for it; the close walk waits and then stops (C-4). 2,000 results × a few writes, in batches, to be measured on qatest against the 5 s of NFR-2 | FR-9, NFR-1 |
| DD-5 | Re-lock through a new outbox sent by the existing sweeper, up to 10 rounds per sweep | Call intake inside the request; one round per sweep (40 min for 2,000) | Reporting downtime never fails the reopen; retries and pacing reuse the release pattern | FR-5, NFR-2, NFR-3 |
| DD-6 | Cancel leased rows too; a late `sent` ack on a cancelled row queues a re-lock instead of ending the membership | Wait for leases to expire before cancelling | No window where a result is both reopened and silently released | FR-4 *Release in flight* |
| DD-7 | Replace the unique key on `assessment_id` with a unique `live_key`, keeping a plain index for the FK | Delete the old release rows | History is kept, and the second close can insert. The rollback is only safe before the first reopen | FR-7, FR-8, NFR-6 |
| DD-8 | Delete the step-1 `close` marker; keep the `reminder` marker unless Santi asks (Q-6) | Delete both | The close does not read its marker (P-6); `latest` does, and the deletion plus the guarded `recordClose` keep it true. No surprise second reminder email | FR-7, FR-8 |
| DD-9 | FR-6 through the existing field-change record (`reporting_field_changes`) and the existing "Changed in Reporting Tool" tag, extended to the round-1 view for a re-locked result; the snapshot is never rewritten | A new snapshot row with a reopen key: the key is built only from `phaseYear, cycleId, timelineId, loadId`, a reused load id throws `SnapshotConflictError`, and the AI run lookup expects that shape (P-8) | No change to the snapshot store, the snapshot entity or the AI runs; the assessor sees which fields changed and their current value, not a rewritten snapshot | FR-6 (amended) |
| DD-10 | Comments hidden again by clearing `visible_to_program_at` | A new "hidden" flag | The three program-side readers already key on that column (P-11), so hiding needs no reader change | FR-3 |
| DD-11 | A `quality_assessed` result whose `qaed` release was sent stays ended; a `qaed` release that Reporting accepts after the reopen cancelled it is listed as "not locked again" with no intake | Move it back and try intake | Reporting already moved it to Quality Assessed and lists only Submitted results (P-14b), so the intake would likely be refused and QA would hold a Pending result that Reporting treats as final | FR-3, FR-4, FR-5 (amended) |
| DD-12 | Un-end with a guarded UPDATE; a collision is counted, never an error | Pre-read and then update | A concurrent load in another timeline cannot make the reopen fail | FR-3, FR-9 |
| DD-13 | The close walk re-checks under its share lock that step 1 is still closed, stops with no marker when it is not, and records its marker only while step 1 is closed | Rely on the timeline `FOR UPDATE` alone | It only delayed the walk; now the walk stops and leaves no stale marker (C-4) | FR-7, FR-8, FR-9 |
| DD-14 | A pending re-lock holds back any later release of the same result; a re-lock whose membership ended again becomes `superseded` | No ordering | Reporting always sees intake before the next release (S-1) | FR-5, FR-7 |
| DD-15 | (2026-12-15) Keep the code `REOPEN_STEP_TWO_STARTED` for "step 2 has closed, or a later step started", with a corrected message, and add `REOPEN_PROGRAMS_RESPONDED` for a program response | Rename the code (e.g. `REOPEN_STEP_TWO_CLOSED`): Yeck's client on `origin/dev` already maps `REOPEN_STEP_TWO_STARTED` (P-28), and a rename breaks it for no behavior gain | The name is narrower in meaning than it reads; the message and this row say what it means. The client needs one new code, not a rename | FR-1 |

**Reversion challenge (Step 2.3).**
- **DD-7** removes the one-release-per-assessment unique key.
  - *What does removing it break?* It could allow two live releases for one assessment, and the FK would lose its index.
  - *Answer:* `live_key` keeps one live row per assessment, the plain index keeps the FK, and the double-release test of `round-one-shared-assessment` (its NFR-2) still applies to live rows.
  - *Kept*, with a test that a second insert for the same assessment fails while the first is live.
- **DD-10** turns visibility back off.
  - *Can a program already have answered?* Program answers need step 2 in progress (P-12). Since 2026-12-15, DD-2 lets step 2 be in progress, but refuses the reopen when any program response exists on the timeline, judged under the timeline `FOR UPDATE` (P-25). A response that races the reopen takes the timeline `FOR SHARE` first and re-checks the programs step: after the reopen commits, step 2 is `upcoming` and the response is refused `SP_STEP_CLOSED` (P-26).
  - *Safe.* What cannot be undone is a read: a program may have seen the comments while step 2 was open (FR-1 note).
- **`releaseAsIs` re-check** removes an assumption ("never cleared").
  - *What does it break?* Nothing that ships today. A release-as-is that raced a reopen is refused with the existing 409 instead of ending a result that went back.

### 10.1 Budget (tripwire)

| Measure | Estimate | How |
|---|---|---|
| Tasks | 12 (T-11 added 2026-12-15 for P-24; T-12 added 2026-12-15 for Santi's option A: reopen while step 2 is in progress; both inside the LOC and review budget below) | T-1 settle P-14a / P-14b with Reporting · T-2 migration + schema · T-3 rules (pure) · T-4 reopen service + store · T-5 release changes (cancel, late ack by outcome, claim ordering) · T-6 re-lock outbox + field changes · T-7 close walk stop, guarded marker, `releaseAsIs` re-check · T-8 controller, errors, idempotency, e2e · T-9 Cycle dialog · T-10 round-1 "Changed in Reporting" tag, server view branch + client (with Yeck) |
| Production LOC | ~4,600 (raised 2026-12-14 night by Santi from ~4,000 after T-10's server part, for T-9 and T-10's client part; raised 2026-12-14 by Santi from ~3,000 before T-6, to cover T-6, T-9 and T-10; raised 2026-12-11 from ~1,230 after T-4: the reopen store writes its own queries because `assessment.store.ts` is owned by Yeck) | — |
| Test LOC | ~7,300 (raised 2026-12-14 night by Santi from ~6,500 after T-10's server part, for T-9 and T-10's client part; raised 2026-12-14 by Santi from ~5,000 before T-6; raised 2026-12-11 from ~1,800) | One suite per defect-class gate: lock and eligibility matrix, selection by end kind and Rome minute, release race fakes, re-lock outbox fakes, close-walk race and marker, second close, program view, round-1 changed-field view, e2e per route, client dialog states (KZ-auth--user-management--core-2) |
| Review rounds | 20 (raised 2026-12-14 by Santi from 16 before T-6) | One per task (10), plus one more for each of T-2, T-4, T-5, T-6, T-7 and T-10 (concurrency, migration, or two areas) |

Depth stays **Full**.

## 11. Premise Ledger

Count: 28 rows — 26 verified (P-14a and P-22 on Reporting TEST, 2026-12-14; P-14b by the Reporting team, 2026-12-11; P-24 and P-25…P-28 at source, 2026-12-15), 2 `UNVERIFIED` (Low: P-15, P-16 in part).
Blast-radius triggers: `live-path` (an Admin action in the Cycle drawer), `shared-state` (release rows, memberships, comment visibility, the close walk, `releaseAsIs`), `consumer` (release status enum, unique key, audit enums, error codes).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | A closed step refuses date changes in the generic edit with `LOCKED` | location | `server/src/admin-config/timelines/timeline-rules.ts:731-733` | 2193564a | DD-1 unnecessary (Low) | — |
| P-2 | The merged-state rules check order, overlap with the previous step, closes-before-opens and DST; the check is private | existence | `timeline-rules.ts:193-246` (`OVERLAPS_PREVIOUS_STEP` :231, `CLOSES_BEFORE_OPENS` :244, not exported); `rome-date.ts:121` (`isDstHour`) | 2193564a | The export in T-3 changes shape (Low) | — |
| P-3 | The generic timeline edit runs `checkLocks` outside its transaction | location | `grep -n "checkLocks(" server/src` → 2 hits, call at `timeline-rules.ts:598` inside `validateTimelineUpdate`, called at `timelines.service.ts:515` before the unit of work at `:559` | 2193564a | DD-1 reasoning weaker (Low) | — |
| P-4 | Close and release ack lock the timeline `FOR SHARE` before assessments `FOR UPDATE`; the timeline edit locks it `FOR UPDATE`; `lockTimelineShared` returns the steps; the close re-judges only the membership, not the step dates | shared-state | `assessment.store.ts:1308-1315`, `:1331-1334`; `step-close.service.ts:366-415`; `release.service.ts:464-474`; `timelines.store.ts:518-526` | 2193564a | DD-4, DD-13 lock order unsafe (High) | — |
| P-5 | `result_assessments` CHECK `chk_result_assessments_finished`: `pending` requires `finished_at`, `finished_by` NULL and `ended_by_system = 0` | data-env | `result-assessments.ts:81-84`; `server/drizzle/0019_round_one_shared_assessment.sql:23,34` | 2193564a | The revert write fails (Low) | — |
| P-6 | Today nothing reads the step-1 `close` marker (this spec adds one reader, `reopens/latest`); the reminder marker is read by the reminder job | existence | `grep -rn "timelineStepJobs\|timeline_step_jobs" server/src` (non-spec) → reads only at `step-close.store.ts:378-388` (reminder); writes at `:337`, `:401` | 2193564a | DD-8 changes (Low) | — |
| P-7 | A membership's `active_key` is `cycle#result_code` while `ended_at` is NULL, unique | data-env | `timeline-results.ts:125-127`, `:156` | 2193564a | No collision to handle (Low) | — |
| P-8 | Intake answers `taken` / `not_taken`; the port has `list`, `details`, `intake`, `release`; the snapshot key is built only from `phaseYear, cycleId, timelineId, loadId`, a re-put with another hash throws, and the AI run lookup expects 4 key parts ending in a load id | existence | `results-feed.port.ts:75-84`, `:107-112`; `database/dynamodb/entities/result-snapshot.entity.ts:22`; `ingestion/dynamo-snapshot-store.ts:86-87`; `snapshot-store.port.ts:29-41`; `assessment/ai-suggestions-rules.ts:388-397` | 2193564a | DD-9 (High) | — |
| P-9 | Release ack: `released` / `not_in_qa` → `sent` and the membership ends (`qaed` → `released_qaed`, `not_qaed` → `returned`); others → `refused`, never retried; a 0-row settle is skipped with `continue` | location | `release.service.ts:450-527`, `:482-496`, `:556-579`; `release.store.ts:202`; `loads.store.ts:959-1014` | 2193564a | Selection, cancel and the late-ack branch change (High) | — |
| P-10 | The Cycle step drawer shows a closed step's dates read-only; the save goes to `PATCH /timelines/:id` | live-path | `client/src/app/pages/workspace/cycle/step-drawer.ts:100-106`, `:323-326`; `cycle-view.ts:189-198` → `cycle-store.ts:202-224` → `cycles-api.ts:95-97` | 2193564a | The front entry point moves (Low) | — |
| P-11 | `visible_to_program_at` is written only by `markCommentsVisible` and read by three program-side queries | consumer | `grep -rn "visibleToProgramAt\|visible_to_program_at" server/src --include=*.ts` (non-spec) → 6 hits: schema `assessment-comments.ts:71`; writer `assessment.store.ts:1674,1680`; readers `sp-view.store.ts:282,394,475` | 2193564a | Another reader must change (Low) | — |
| P-12 | Program answers are refused unless the programs step is `in_progress` | other | `server/src/assessment/sp-view/sp-response.service.ts:179`, `:215-217` | 2193564a | DD-10 unsafe (High) | — |
| P-13 | Release table consumers: the release store and service, the schema, and the release insert of the end core | consumer | `grep -rn -E "releaseStatuses\|ReleaseStatus\b\|ReleaseListStatus\|assessmentReleases" server/src client/src --include=*.ts` (non-spec) → 16 hits in 4 files: `release.store.ts` 6, `assessment-releases.ts` 6, `release.service.ts` 2, `assessment.store.ts` 2 (import :51, insert :1691); no client hit | 2193564a | More readers to update (Low) | — |
| P-14a | Reporting intake accepts a result whose `not_qaed` release it accepted in the same phase | data-env | Reporting team answer relayed by Santi, 2026-12-11: "yes, we could". **Tried on Reporting TEST 2026-12-14 (Santi, Postman):** result code 10220 (id 12688), returned `not_qaed` by QA timeline 58 and edited by the program afterwards; `POST /api/qa/results/intake` `{phase_year: 2026, result_ids: [12688]}` → `taken: [{result_id: 12688, result_code: 10220, changed: true}]`, `not_taken: []`; prtest then shows "Under QA review" (locked again) | Reporting TEST, 2026-12-14 | FR-5 drops for `not_qaed`; fallback to cancel-only + warning (High) | T-1, first step: Santi asks the Reporting team and tries one intake on Reporting TEST |
| P-14b | A `qaed` release moves the result to Quality Assessed in Reporting, and the feed lists only Submitted results, so intake would refuse it | data-env | Reporting team answer relayed by Santi, 2026-12-11: a `qaed` release is final (stays Quality Assessed). Earlier secondary source: `docs/specs/archive/2026-11-09-ingestion--timeline-sync/design.md` P-2, P-3, which cite the Reporting repo (`onecgiar_pr`, not in this workspace); "intake would refuse it" is an inference | owner, 2026-12-11 | DD-11 unnecessary: QAed results could move back (Low) | T-1, with P-14a: the Reporting team confirms both |
| P-15 | Admin ends after the close also go back (Q-3), and sign-offs stay (Q-4) | other | `UNVERIFIED — confirm at source before relying on it` (user-stated by MG for "all results"; sign-offs not asked) | — | DD-3 predicate changes (Low) | Santi with Mariagiulia, before T-4 |
| P-16 | The pool sets no `timezone`, so datetimes are read and written in the process zone; Rome minutes are compared as strings; a step stays open through `:59` of its closing minute | data-env | `server/src/database/drizzle/drizzle.module.ts:18-21`; `rome-date.ts:79`, `:102`; `step-close.store.ts:249-251`. Same zone on every QA process: `UNVERIFIED — confirm at source before relying on it` | 2193564a | `endedAfterClose` misjudges Admin ends by the zone offset (Low: system ends do not use it) | Cris (infra), at the T-HITL: `TZ` of every QA server process (the same open row as timeline-sync P-8) |
| P-17 | `uq_assessment_releases_assessment` is the only index on `assessment_id`, which carries an FK | data-env | `server/drizzle/0009_assessment.sql:93`, `:109` | 2193564a | Migration order changes (Low) | — |
| P-18 | Error codes are registered in `common/error-codes.ts`; the timeline controller uses class-level `ADMIN_ACCESS` and lists 401 / 403 / 404 | location | `server/src/common/error-codes.ts:357`; `timelines.controller.ts:81`, `:186-196` | 2193564a | T-8 adjusts (Low) | — |
| P-19 | `@Idempotent()` writes call `markExecuted` inside their unit of work with a replay reader in the module | location | `timelines.service.ts:559-623`, `:825-830`; `idempotent.decorator.ts:19-25` | 2193564a | T-8 adjusts (Low) | — |
| P-20 | The round-2 carry ends round-1 memberships `not_finished` and counts open round-1 results with `round_one_unfinished_at IS NULL`; `releaseAsIs` reads the not-finished mark before its lock and relies on it never being cleared | shared-state | `loads.store.ts:346-353`, `:934-940` (`endCarried`), `:586-610` (`countOpenRoundOne`); `loads.unit-of-work.ts:365`; `assessment.service.ts:925-931`, `:968-1010` | 2193564a | DD-2 and the `releaseAsIs` re-check change (High) | — |
| P-21 | `reporting_field_changes` and `recordReportingChanges` exist (idempotent on `timeline_result_id, field_key`); the view reads the changes and builds `changedInReporting` only on the round-2 path; the field's current value comes from a view-time read, not from the table | existence | `server/drizzle/0015_reporting_field_changes.sql`; `assessment.store.ts:662`, `:1208-1213`, `:1805-1816`; `assessment.service.ts:3289-3301`, `:3590`; `assessment-view.ts:434`, `:779-783` | 2193564a | T-10's round-1 branch changes shape (Low) | — |
| P-22 | Reporting intake on a result Reporting still holds In QA (the cancelled release never landed) answers `taken` and changes nothing | data-env | **Tried on Reporting TEST 2026-12-14 (Santi, Postman):** result code 9130 (id 11598), pending in QA timeline 55 and In QA; intake `{phase_year: 2026, result_ids: [11598]}` → `taken: [{result_id: 11598, result_code: 9130, changed: false}]`, `not_taken: []`; prtest unchanged (SUBMITTED, "Under QA review") | Reporting TEST, 2026-12-14 | A' unsafe: fall back to option B, the lost-late-ack gap recorded as an accepted risk (Medium) | G-1: the Reporting team answers, and one intake on Reporting TEST on a result already In QA |

| P-24 | (2026-12-15) The step-two early move ends each candidate membership with the system actor (`endMembershipByOutcome`, `ended_by_system`) and then stamps `timeline_results.moved_to_step_two_at` (and `step_two_move_id`) on those memberships, guarded by `moved_to_step_two_at IS NULL`. So a moved-early membership looks like a system end of this timeline, but its program is already answering in step 2 | shared-state | `step-two-move.unit-of-work.ts:277-292` (the end call), `:319` (the stamp call); `step-two-move.store.ts:498-508` (`buildStampMoved`: `set({ movedToStepTwoAt, stepTwoMoveId })` at `:501`, guard `isNull(t.movedToStepTwoAt)` at `:506`); `step-close.service.ts:73-77` (`endMembershipByOutcome`, SYSTEM actor); moved-cells count `step-two-move.store.ts:297` (`buildMovedCells`) | `cbeeae67` | The reopen would move back results whose program already answers in step 2 (High) | — |
| P-25 | (2026-12-15) A program's only write in QA is a response row: `PUT /sp/comments/:commentId/response` runs one transaction that moves the comment's state, inserts one `sp_comment_responses` row, and writes a `PROGRAM` comment event. The assessor's clarification answer (`comment_clarification_answers`) needs a pending `request_clarification` response first. So "a program has responded on the timeline" is exactly: an `sp_comment_responses` row whose comment (`comment_id` → `assessment_comments.assessment_id` → `result_assessments.timeline_result_id` → `timeline_results.timeline_id`) belongs to the timeline. Link codes and sessions are logins, not responses | existence | Route `sp-view/sp-view.controller.ts:162`; transaction `sp-view/sp-response.service.ts:211-245` (state `:224`, insert `:227`, event `:236-244`); the one insert `sp-view/sp-response.unit-of-work.ts:107-116`; the clarification answer gated on a pending request `sp-response.unit-of-work.ts:133-137`, `sp-response.service.ts:342-343`; route `sp-view/sp-assessor.controller.ts:54`; other SP writes are logins only, `sp-view/sp-access.store.ts:64,85,105`; joins `schema/sp-comment-responses.ts:36`, `schema/assessment-comments.ts:58`, `schema/result-assessments.ts:45`; `grep -rn "spCommentResponses" server/src` (non-spec, non-schema) → only reads in `assessment.store.ts:1109-1138` besides the insert | `687e8a7a` | Another program-side write would not refuse the reopen (High) | — |
| P-26 | (2026-12-15) A program response takes the timeline `FOR SHARE` and re-checks, under it, that the programs step is `in_progress`; the clarification answer does the same. The reopen takes the timeline `FOR UPDATE`. So a response committed before the reopen's lock is seen by its `EXISTS` read (READ COMMITTED), and a response waiting on the lock sees step 2 `upcoming` after the commit and is refused `SP_STEP_CLOSED` (a clarification answer: `ASSESSMENT_STEP_CLOSED`). The program view shows comments only while the programs step has started **and** `visible_to_program_at` is set, so after a reopen with step 2 back to `upcoming` no comment of the timeline is shown. **Exception, accepted by Santi 2026-12-15 (P-24):** results moved early to step 2 keep their comments visible and stay answerable while step 2 is `upcoming` (`sp-thread.ts:79-85`, `sp-response.service.ts:173-183`), and a response on one of them counts for `EXISTS`, so it refuses the whole reopen (`REOPEN_PROGRAMS_RESPONDED`) | shared-state | `sp-response.service.ts:211-217` (respond), `:347-353` (clarification answer); `step-reopen.service.ts` step 1 of the transaction (`lockTimeline`); `sp-view/sp-thread.ts:76-77` (`commentsVisibleIn`); `sp-view.store.ts:282`, `:394` (`visible_to_program_at IS NOT NULL`) | `687e8a7a` | A response could land after the reopen judged "no response" (High) | — |
| P-27 | (2026-12-15) QA sends no email when step 2 opens: the only senders are the step-1 reminder and the access-code email. The close and reminder jobs cover step 1 only | existence | `grep -rn "email.send" server/src` (non-spec) → `assessment/step-close.service.ts:252` (step-1 reminder), `notifications/access-notifier.service.ts:38` (access code); `step-close.store.ts:51`, `:241-242` (step 1, `assessors`) | `687e8a7a` | A "step 2 open" email cannot be taken back: an advisory, not a blocker (Low) | — |
| P-28 | (2026-12-15) Yeck's client on `origin/dev` maps `REOPEN_STEP_TWO_STARTED` and sends `step2OpensAt` when the new close runs into step 2's opening, and maps `steps[1]` field issues. An early move to step 3 is a round-2 load started while step 2 is in progress | consumer | `git grep REOPEN_ origin/dev -- client` → `core/api/cycles.models.ts:186-200`, `pages/workspace/cycle/step-reopen.logic.ts:27,125,146`, `step-reopen-dialog.ts:376,431-435`; `common/error-codes.ts:298-301` (`EARLY_STEP_NOT_PROGRAMS`); `docs/specs/changes/move-ahead-early/proposal.md` § 3 | `687e8a7a`, `origin/dev` | A rename would break the client (Low, DD-15) | — |

Consumers carried to tasks: P-11 → T-4; P-13 and the audit enums → T-2 and T-5; P-18 → T-8; P-10 → T-9; P-21 → T-6 and T-10; P-24 → T-11; P-25, P-26 → T-12; P-28 → T-12 (client follow-up for Yeck).

P-24 is used by the T-11 amendment (row above P-25). P-23 stays free and unused.

## 12. Requirement amendments from judgment round 1

Applied to `requirements.md` and marked there "amended 2026-12-11, judgment round 1 or 2 — approved by Santi, 2026-12-11":

| Requirement | Change | Finding |
|---|---|---|
| FR-1, NFR-7 | The generic `LOCKED` rule stays; the reopen is its own action | S-7 |
| FR-3, FR-5 | A result whose `qaed` release was sent stays Quality Assessed and is listed, not moved back | S-4 |
| FR-6 | The assessor sees which fields the program changed and their current value; the stored snapshot is not rewritten | C-3 |
| FR-8 | "Locked again / not locked again" are written when the last re-lock is answered | C-5 |
| FR-1 | The reopen is refused once round 2 has started for the timeline | I-2 |
| FR-4 | A `qaed` release accepted in flight is listed, not re-locked | A2-4, B2-5 (round 2) |
| FR-9, FR-3 | The all-or-nothing clause applies to results that go back; an "active elsewhere" scenario is added | A2-8 (round 2) |
| NFR-6 | The migration swaps one unique key; the rollback is safe only before the first reopen | A2-2 (round 2) |
| § 4 | Q-6 (reminder) added | A2-5, B2-7 (round 2) |

**Amendment of 2026-12-15 (Santi, product owner — option A, typed by him).** Found in the G-2 walk: QA timelines run back to back, so step 2 opens the minute after step 1 closes and the "step 2 upcoming" rule made the reopen practically unusable. Decision: a reopen of a closed step 1 is allowed while step 2 is in progress, as long as no science program has responded on that timeline; any program activity refuses it with a clear code. It supersedes Q-5's answer of 2026-12-11 (MG to be informed by Santi).

| Requirement | Change | Source |
|---|---|---|
| FR-1, § 2, § 4 | Step 2 in progress with no program response is eligible; step 2 goes back to `upcoming`; new scenarios *Step 2 open, no program response* and *Step 2 open, a program already responded*; the old *Step 2 already open* becomes *Step 2 closed or round 2 started* | Santi, 2026-12-15 |
| Q-5 | Decided by Santi, supersedes MG's 2026-12-11 answer | Santi, 2026-12-15 |
| § 6, § 7, DD-2, DD-15 | New 409 `REOPEN_PROGRAMS_RESPONDED`; `REOPEN_STEP_TWO_STARTED` kept with a narrower meaning; `step2OpensAt` required in effect when step 2 is in progress | Santi, 2026-12-15; P-25…P-28 |
| § 10.1 | One more task (T-12) | — |

**Amendment of 2026-12-15 (T-11, Santi).** Results moved early to step 2 stay out of the reopen.

| Requirement | Change | Source |
|---|---|---|
| FR-3 | Moved-early results excluded, not counted: a membership with `moved_to_step_two_at` set is never read as a system end | Santi 2026-12-15, P-24 |
