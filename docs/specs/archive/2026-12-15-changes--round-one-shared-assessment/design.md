# Shared round-1 assessment — Design

## 1. Document Control

| Spec path | Requirements | Status | Last updated |
|---|---|---|---|
| docs/specs/changes/round-one-shared-assessment | requirements.md (FR-1..13, NFR-1..7) | Approved — Santi, 2026-12-09 (JUDGMENT: APPROVED) | 2026-12-10 |

| Field | Value |
|---|---|
| Depth | Full |
| Stack | NestJS 12 + Drizzle/MySQL (`server/`), Angular 22 + Tailwind 4 + spartan/ui + QA kit (`client/`) |
| Skills | `nestjs-feature`, `nestjs-data`, `nestjs-testing`, `nestjs-production` (the timer), `api-design-principles`, `error-handling-patterns`; client `angular-developer`, `tailwind-design-system`, `impeccable-bridge` |
| Baseline | `origin/staging` `dba9f8b` |
| Exploration | Two scouts (2026-12-09, 2026-12-10). Their citations were re-used as run at `e242ab9` |

## 2. Executive Summary

Three changes do the work:

1. **Finish becomes a row, not an end.**
   - A new `assessment_reviewers` table records, per assessment, every reviewer who wrote on it (first and last write) and, when they finished, their sign-off time. It feeds "Assessed by A, B", "Finished by" and "changed later by" (§ 7.10).
   - In round 1, step 1, Finish writes that row. It no longer runs the conditional end, the release insert or the comment-visibility update.
   - The automatic end on validation is switched off for round 1.
2. **A new timer ends step 1.**
   - `StepCloseSweeper` is a twin of `ReleaseSweeper`. It finds timelines whose step 1 has closed and ends every open round-1 assessment through the **end core** split out of `applyEnd` (§ 7.3), with a system actor.
   - Results with no live comment and unreviewed fields are not ended. Their membership gets a "not finished" mark.
   - A marker row per timeline step records the close, written once. It is not a filter: round-1 results added after the close are still closed (§ 7.3). The same marker table carries the 3-day reminder.
3. **The not-finished result has a path out.**
   - The Admin can finish it or release it as is.
   - Otherwise the step-3 load ends the round-1 membership and carries the result into round 2, where the Lead reviews all fields.

Releases keep the existing outbox (50 items per call). A configurable pause between calls paces them.

## 3. Architecture Overview

Everything stays inside the `assessment` module (TRD § 4). There is one new timer, beside the two the module and `ingestion` already run.

```mermaid
flowchart LR
  A[Assessor A / B] -->|validate, comment| S[AssessmentService]
  A -->|Finish = sign-off| S
  S --> T[(result_assessments<br/>assessment_reviewers<br/>audit)]
  C[StepCloseSweeper<br/>timer] -->|step 1 closed| E[StepCloseService]
  E -->|applyEnd, system actor| T
  E -->|mark not finished| M[(timeline_results)]
  E -->|reminder, 3 days before| N[EmailClient]
  T --> O[(assessment_releases outbox)]
  R[ReleaseSweeper / dispatch] -->|≤50 per call + pause| P[Reporting /qa/results/release]
  ADM[Admin] -->|finish or release as is| S
  L[Step-3 load] -->|carry not-finished| M
```

Legend: boxes are code, cylinders are MySQL tables, and arrows are calls. A dashed line is never used.

## 4. Extended Directory Structure

```text
server/
  drizzle/0019_round_one_shared_assessment.sql            (new; journal `when` later than 1796667429621, see P-9)
  drizzle/rollback/0019_round_one_shared_assessment.down.sql
  src/database/drizzle/schema/
    assessment-reviewers.ts                                (new)
    timeline-step-jobs.ts                                  (new)
    result-assessments.ts                                  (ended_by_system; CHECK relaxed)
    assessment-audit-events.ts                             (new actions; actor nullable)
    timeline-results.ts                                    (round_one_unfinished_at; round_one_unreviewed_keys; end_reason `not_finished`)
  src/assessment/
    assessment.service.ts      (finish → sign-off in R1 step 1; finish after close; release-as-is; no R1 auto-end; end core split out of applyEnd)
    assessment.store.ts        (reviewer upsert/read; live-comment keys; end core writes with a nullable actor)
    release-sweeper.ts         (paced batches on the sweeper path)
    assessment-rules.ts        (closeOutcome(), unreviewedKeys())
    step-close.service.ts      (new) · step-close.store.ts (new) · step-close-sweeper.ts (new)
    step-close-reminder.ts     (new: recipients + email body)
    release.service.ts         (pause between claim rounds)
    qa-status.ts               (`not_finished`; `assessed` from a sign-off)
    round-two-rules.ts         (Lead scope core | all)
    assessment.controller.ts   (POST …/assessment/release-as-is)
    worklist.store.ts / worklist.service.ts / models / dto (status, assessedBy list, sign-offs)
  src/ingestion/load-rules.ts  (carry a not-finished round-1 membership)
  src/ingestion/loads.unit-of-work.ts (end it `not_finished` at the round-2 load)
  src/notifications/notifications.module.ts (export EmailClient)
  src/config/step-close.config.ts (new) · env.validation.ts · .env.example
client/src/app/
  core/api/assessment.models.ts (QaStatus `not_finished`; signoffs; assessedBy list; leadScope)
  core/api/assessment-api.ts     (releaseAsIs)
  pages/workspace/review/         (sign-off notice, Finish copy, no R1 auto-end confirm, Lead "Not reviewed in round 1")
  pages/workspace/results/        (status label/tag, filter, Admin "Release as is" with qa-dialog, Assessed by list)
  pages/workspace/overview/       (count of `not_finished`)
```

## 5. Data Model

Migration `0019_round_one_shared_assessment`. It is additive, apart from one relaxed CHECK and one NOT NULL made nullable.

| Table | Change | Why |
|---|---|---|
| `assessment_reviewers` (new) | `assessment_id` FK, `user_id` FK users, `as_admin` bool, `first_at` datetime, `last_at` datetime, `last_change_at` datetime NULL (the last write that is not a sign-off; feeds "changed later by", amended 2026-12-09), `signed_at` datetime NULL. PK (`assessment_id`, `user_id`); index (`assessment_id`, `first_at`) | FR-2, FR-4, FR-5 (§ 7.10). The migration backfills it from `assessment_audit_events`: one row per assessment and actor, `first_at`/`last_at` = min/max `created_at` over the write actions; `signed_at` = the end time for the assessment's `finished_by`. A second backfill statement adds a row for a `finished_by` who has no write row (`first_at` = `last_at` = `signed_at` = `finished_at`; amended 2026-12-09, Santi, T-1 gate). Results ended before the deploy keep showing their finisher |
| `result_assessments` | + `ended_by_system` bool NOT NULL default false. CHECK `chk_result_assessments_finished` becomes the full predicate: (`status = 'pending'` AND `finished_at` IS NULL AND `finished_by` IS NULL AND `ended_by_system` = 0) OR (`status <> 'pending'` AND `finished_at` IS NOT NULL AND ((`finished_by` IS NOT NULL AND `ended_by_system` = 0) OR (`finished_by` IS NULL AND `ended_by_system` = 1))) | FR-6 system end. Today the CHECK forbids an end with no `finished_by` (P-1). The full predicate keeps today's `finished_at` invariants (judgment W-1) |
| `assessment_audit_events` | `actor_id` nullable. Action enum + `close_quality_assessed`, `close_returned`, `signoff`, `release_as_is`. The enum also **keeps** `flag_set`, `flag_clear`, `first_end`, `validate_first` as legacy values that are never written | A system end has no actor (P-2). The legacy values: see DD-9 and P-9 |
| `timeline_results` | + `round_one_unfinished_at` datetime NULL. + `round_one_unreviewed_keys` json NULL: the Assessed fields nobody reviewed, **kept** at the round-1 end (system close, Admin finish, or release as is), all Assessed fields for a never-opened result. `end_reason` enum + `not_finished` | FR-6 rows 2 and 4, FR-9, FR-11, FR-12 (kept, never recomputed: judgment S-5) |
| `timeline_step_jobs` (new) | `timeline_id` FK, `step_position` tinyint, `job` enum(`reminder`, `close`), `done_at` datetime, `counts` json. UNIQUE (`timeline_id`, `step_position`, `job`) | FR-7 (marker written once; not a filter, § 7.3), FR-13 (send once). No such marker exists today (P-11) |

What the existing columns and tables mean is unchanged:
- **`finished_by` / `finished_at`** are the end: the system end leaves `finished_by` NULL with `ended_by_system = 1`, and an Admin end fills them as today.
- **Field validations** stay shared, and the last write wins.
- **`assessment_releases`** stays as it is. A system end inserts one row per assessment, keyed by the UNIQUE on `assessment_id` (NFR-2).

**Down script:** drop `timeline_step_jobs` and `assessment_reviewers`; drop the three new columns; restore the CHECK and `actor_id` NOT NULL. Like the superseded spec's down script, it is lossy, and it fails while rows use the new values. Its header says so.

**Journal order (judgment W-5).**
- The migration's journal `when` must be strictly greater than 1796667429621, the superseded 0019 applied on qatest (P-9). drizzle skips an equal value too.
- A schema spec asserts that the last journal entry has the greatest `when`.
- The tag `0019_round_one_shared_assessment` shares idx 19 with the superseded branch's journal. That branch never merges to `staging`, and it leaves `dev` before this branch arrives (proposal R-3).

**qatest residue (judgment W-6).** qatest keeps the superseded columns (`further_assessment`, `first_ended_*`, the CHECK `chk_result_assessments_first_end` and its FK) and the 9 Dec walk rows. They have defaults and nothing reads them. A manual cleanup script for qatest is optional and is never run by an agent.

## 6. API Design

| Method | Path | Roles (scope) | Request | Response | Errors |
|---|---|---|---|---|---|
| POST | `/api/v1/timelines/:timelineId/results/:resultCode/assessment/finish` (changed) | Reviewer of the step, as today | — | `ValidationSummary`, plus `signoffs[]`. Round 1, step 1: `status` stays `pending` | 409 `ASSESSMENT_CORE_UNCOMMENTED` as today. **No longer** 409 `ASSESSMENT_FINISHED` for a second reviewer in round 1. New 409 `ASSESSMENT_FIELDS_UNREVIEWED` (Admin after the close, with the field list) |
| POST | `/api/v1/timelines/:timelineId/results/:resultCode/assessment/release-as-is` (new) | ADMIN only, checked in the controller and in the service (QAS-SEC-2) | — | `ValidationSummary` (`quality_assessed`) | 403 non-Admin; 409 `ASSESSMENT_NOT_UNFINISHED` when the result is not "not finished in round 1" or its round-1 membership has ended; 409 `ASSESSMENT_NO_FIELD_CONFIG` (existing code) when a never-opened result has no field-config version to pin; 404 out of scope |
| GET | worklist and assessment view (changed) | as today | — | + `assessedBy: Person[]` (ordered by first action), `signoffs[]` (nickname, `signedAt`, `changedLaterBy[]`), status `not_finished`, Lead `leadScope: 'core' \| 'all'`, field `notReviewedInRoundOne` | — |

The three new 409 codes (`ASSESSMENT_FIELDS_UNREVIEWED`, `ASSESSMENT_NOT_UNFINISHED`, and `LOAD_ROUND_ONE_OPEN` on `POST /api/v1/timelines/:id/loads`) are added to `src/common/error-codes.ts`, to the controller's `@ApiErrorResponses`, to the OpenAPI e2e and to requirements FR-10 (judgment W-4). The worklist sort key `assessedBy` keeps its name and sorts by the **first** reviewer's nickname (§ 7.10).

`assessedBy` changes from `Person | null` to a list. This is a contract change, and the client is its only consumer (P-6, `consumer` row). The program view never receives assessor identity (P-5), so it is untouched.

## 7. Backend Module Design

### 7.1 Finish in round 1 (FR-2, FR-3)

`finishAt`, branch round 1:

| Case | What happens |
|---|---|
| **Step 1 in progress** | Core check as today (409 `ASSESSMENT_CORE_UNCOMMENTED`). Then set `signed_at` on the reviewer's `assessment_reviewers` row (§ 7.10) and write the audit row `signoff`. No end. The answer carries `status: pending`, `signoffs` and `assessedBy` |
| **Step 1 closed** (an Admin acting as Assessor, FR-10a). Applies whether or not the close has marked the result yet | `closeOutcome` of § 7.2. `returned` / `quality_assessed` run `applyEnd` with actor = the Admin. `not_finished` is refused with 409 `ASSESSMENT_FIELDS_UNREVIEWED`, naming the unreviewed fields: the Admin reviews them or uses "Release as is". Any other reviewer is refused `step_closed` as today (P-8) |

`validateAt`: the auto-end block (`:605-649`) runs only when the assessment is round 2. Round 1 never ends there (FR-3). The round-2 behavior and its tests are unchanged (NFR-4).

`lockForWrite` and `resolveWrite` no longer refuse a round-1 write because another reviewer signed off. A sign-off does not change `status`, so the existing `pending` checks already allow it (P-3).

### 7.2 Close outcome and unreviewed fields (FR-6)

Two pure functions in `assessment-rules.ts`:

- **`unreviewedKeys(assessedFields, validations, liveCommentedKeys)`**: the Assessed fields that are grey and have no live comment. "Live" means not withdrawn and not deleted (`findLiveCommentedFieldKeys`, P-4).
- **`closeOutcome(liveCommented, unreviewed)`** returns:

| Live comment | Unreviewed fields | Outcome |
|---|---|---|
| yes | any | `returned` |
| no | none | `quality_assessed` |
| no | some | `not_finished` |

The step-1 close and the Admin's finish after close both use `closeOutcome`. "Release as is" always gives `quality_assessed`.

A membership with **no assessment row** (never opened) is always `not_finished`, whatever its field config holds. There is no system user to own a new row, because `created_by` is NOT NULL (`result-assessments.ts:60-61`).

### 7.3 Step-1 close (FR-6, FR-7, NFR-2, NFR-3, NFR-5)

**`StepCloseSweeper`** has the same shape as `ReleaseSweeper` (P-10):
- bootstrap and shutdown hooks, a self-rescheduling `setTimeout` with jitter, `unref`;
- `STEP_CLOSE_SWEEP_INTERVAL_MS` (default 60000; `0` turns it off; e2e sets `0`).

Each sweep calls `StepCloseService.run(now)`, which works in three steps.

1. **Due timelines.** List the timelines of the active cycle whose step 1 is due:
   - step 1 is the `assessors` step at position 1;
   - its `closes_at` is before Rome now (string compare of the RomeMinute, as `buildReportingSweepTimelines` does, P-7);
   - the timeline has a load;
   - it still has at least one **open** round-1 membership: status `pending`, not ended, `entry_round = 1`, no `round_one_unfinished_at`, and no ended round-1 assessment.

   The `close` marker is **not** a filter. Step 2 is still round 1 (P-17), so a load during step 2 adds round-1 memberships after a close has run, and those must be closed too. A timeline on hold (no load) is skipped, because it has no results.
2. **Per timeline.** Walk those open round-1 memberships by **keyset** (`timeline_results.id > last`, 200 at a time, ordered by id), `timeline_results.status = 'pending'` only. `auto_validated` and `not_in_qa` are never touched. A row that is skipped or fails never stalls the walk: the cursor moves past it, and the failure is caught, counted (`failed=…`) and logged with its id, so the next sweep retries it (judgment S-2). For each row, in its own short transaction:
   - lock the assessment `FOR UPDATE`. A membership with no assessment row (never opened) counts as no comment, all fields unreviewed;
   - skip it if the assessment is not `pending` (already ended, FR-7 "ended before");
   - compute `closeOutcome` and `unreviewedKeys`, and keep the keys on `timeline_results.round_one_unreviewed_keys` (FR-12);
   - **`returned` / `quality_assessed`:** run the **end core** (below) with the system actor;
   - **`not_finished`:** set `timeline_results.round_one_unfinished_at = now`, conditional on it being NULL. The assessment stays `pending` (or absent) and nothing is released.
3. **Finish the timeline.** When the walk reaches the end, insert the `timeline_step_jobs` row (`close`) with the counts of the first full close. Use `INSERT IGNORE` on the UNIQUE, so a second instance is a no-op. Later sweeps that close late memberships only log. Then log one line per sweep and timeline: `step_close timeline=… returned=… quality_assessed=… not_finished=… skipped=… failed=… duration_ms=…`.

After every due timeline is processed, the sweep calls `releaseDispatcher.dispatch()` **once and does not await it** (judgment S-4). A paced drain therefore never delays the close of another timeline closing at the same minute (NFR-3).

**End core (judgment S-1).**
- **The split:** `applyEnd` is split. A context-free **end core** in the service/store does, in one transaction:
  1. the conditional end (`status = 'pending'`): `finished_by` / `finished_at` / `finished_as_admin` for a person, or `finished_by` NULL + `ended_by_system = 1` + `finished_at` for the system;
  2. the release insert (UNIQUE per assessment);
  3. round-1 comment visibility (`markCommentsVisible`, `assessment.store.ts:1475`);
  4. the audit row, with a nullable actor and a generated `request_id` (`step-close-<timeline>-<run>`).
- **The two callers:** `applyEnd` stays as the wrapper for Finish and the Admin paths. It builds the person actor from its `WriteContext` and returns `reviewerAuthor(...)` as today. The close calls the core directly with the system actor.

**Release refusals.** A refused release is final, and the membership then never ends. All refusals now land at the close, so they are counted (`refused=…`) in the next `step_close_releases` line. The existing Admin release list shows them before the step-3 load.

**Program gap.** Comments become visible as the close reaches each result. The sweep runs every 60 s by default, and step 2 usually opens at 00:00, one minute after step 1 closes at 23:59. A program opening its view in those first minutes may briefly see no comments. This is accepted and documented (NFR-3).

**Resume:** every write is conditional, so a crash between results only leaves work for the next sweep. Two instances racing on one membership each lock the assessment; the second sees the result already ended and skips it (NFR-2).

**The date cannot move after the close.** A closed step answers `LOCKED` on both dates (P-7). FR-7's "date moved" scenario is therefore a refusal plus a marker that is written once (see the requirements correction in § 10, DD-10).

**The release ack** (`acknowledge`) takes its audit actor from `finished_by`. For `ended_by_system = 1` it writes `release_sent` / `release_refused` with `actor_id` NULL, instead of logging `no_actor` (P-2).

### 7.4 Reminder (FR-13)

In the same sweep: list the timelines that have a load, have no `timeline_step_jobs` row (`reminder`), and whose step 1 is still open, with Rome now at or after the **reminder moment**.

**Reminder moment.** Step 1's `closes_at` RomeMinute with its date moved back three **calendar days** in Rome, the time unchanged (14 Dec 23:59 → 11 Dec 23:59). It is computed on the Rome date strings, never as 72 hours, so a DST change cannot shift it (judgment W-2).

For each such timeline:

- **Order (at most once, judgment W-2):**
  1. claim the `reminder` row with `INSERT IGNORE`; a second instance that inserts nothing stops here;
  2. then send;
  3. a `failed` send is counted and logged, never retried.

  The row is written even when nobody is due.
- **Recipients (judgment W-3):** built with the **same access logic the worklist uses** (`buildWorklistAccess` / `inScope`, `scope.ts:115-148`):
  - `timeline_users` assignments that are not removed;
  - live grants through `roleCovers` (a Lead covers the Assessor step);
  - per-grant result types, `programScope`, exclusions and `users.is_active`.

  ADMIN is excluded. A recipient is a user covering at least one active round-1 membership with no sign-off by anyone. Emails are de-duplicated per user. A differential unit test compares the recipient set with the worklist scope on the same fixture (settles P-12).
- **Email:** one per recipient through `EmailClient.send`. It lists result code and title, each with an `APP_URL` link. NotificationsModule now exports `EmailClient` (P-13).
- **Email off:** when `NOTIFICATION_EMAIL_ENABLED=false`, `send` returns `disabled`. Nothing is sent, and the claimed row stays.

### 7.5 Admin actions (FR-9, FR-10)

| Action | How |
|---|---|
| **Review and finish** | The Admin uses "Act as" Assessor (already allowed after the close, P-8) and finishes. This is § 7.1 case "step 1 closed" |
| **Release as is** | New service method. It checks ADMIN in the service (as the superseded spec's T-5 did), resolves the **round-1** membership, and requires: `round_one_unfinished_at IS NOT NULL`, the membership **not ended** (after the step-3 carry it is ended `not_finished`, which would otherwise double-release, judgment S-6), and the assessment `pending` or absent. Otherwise 409 `ASSESSMENT_NOT_UNFINISHED`. **Never-opened result (judgment S-8):** it creates the assessment row with step position 1, the field-config version pinned at the timeline's **current** version (as a first write does today, `assessment.service.ts:990`), and `created_by` = the Admin. The row is marked `finished_as_admin`, and the audit row `release_as_is` says it was a release, not a review. It then runs `applyEnd` with `quality_assessed` and the Admin as actor. The client confirms in a `qa-dialog` before calling (FR-10 "BUT") |
| **Finish after the carry** | An Admin finish on a round-1 membership already ended `not_finished` hits the existing 409 `ASSESSMENT_FINISHED` (`assessment.service.ts:814-816`). This is intended: the result now belongs to round 2 |

### 7.6 Status vocabulary (FR-2, FR-9)

`QA_STATUSES` gains `not_finished`, labelled "Not finished in round 1". The `STATUS_RULES` change, read top to bottom:

| Rule | Change |
|---|---|
| New rule, placed before rule 9 `pending` | `not_finished` = membership `pending`, end `null`, `round_one_unfinished_at` not null, assessment `null \| pending` |
| New `assessed` rule, right after `not_finished` and before rule 9 | Assessment `pending` with at least one sign-off. Rule 11 is untouched, because F-034 keeps it |
| Order | `not_finished`, then the sign-off `assessed`, then `pending`, pinned in `qa-status.spec.ts`. A signed-off result can still be not finished: "Finish anyway" with a grey non-core field |
| Ended outcomes | Never read `not_finished`, since they match the earlier ended rules |

The `statusSqlCase` gains two inputs, `round_one_unfinished_at` and `EXISTS(reviewer with signed_at)`, so filter, sort and counts follow. The TS `statusOf` callers get the same two inputs from their stores:
- `assessment.service.ts:2983` (view header);
- `sp-view.service.ts:272`, `:438` (via `sp-view.store.ts`).

**Ended round-1 membership.** A round-1 membership ended `not_finished` (after the carry) is excluded from the round-1 worklist, the same way other ended round-1 memberships are today, so it never reads rule 9 `pending`.

**Per-site decisions, made now (judgment S-7):**

| Site | `assessed` from a sign-off | `not_finished` |
|---|---|---|
| `FINISHED_STATUSES` (`worklist.service.ts:160`) | **Not** finished. `FINISHED_STATUSES` gets an explicit rule that a sign-off `assessed` with the assessment still `pending` stays out | Not finished: it counts in the Admin's pending |
| `ROLE_PENDING` (`overview-live.ts:82-87`) | Still pending work for assessors in step 1 | Pending for the Admin only |
| Program (SP) view | Shown as Pending, as today. The program never sees round-1 statuses before step 2 | Shown as **Pending** to the program, never "Not finished in round 1" (internal QA state) |
| Results filter, pills, Overview tiles | The new `assessed` uses the existing label and pill | New label and pill. The filter option comes from the server list |

**Consumer sweep (judgment C-4).** The grep below, run at `f09607d`, is the list. Each file is a task-owned site:

`grep -rln --include=*.ts -E "QA_STATUSES|QaStatus\b|statusOf\(|statusSqlCase|returned_to_program|clarification_requested" server/src client/src/app` (specs excluded)

- **server:** `assessment.controller.ts`, `assessment.service.ts`, `comment-transitions.ts`, `dto/worklist.query.ts`, `models/assessment.model.ts`, `models/worklist.model.ts`, `qa-status.ts`, `round-two-rules.ts`, `scope.ts`, `sp-view/dto/sp-view.query.ts`, `sp-view/models/sp-view.model.ts`, `sp-view/sp-response.service.ts`, `sp-view/sp-state.ts`, `sp-view/sp-view.service.ts`, `sp-view/sp-view.store.ts`, `worklist.service.ts`, `worklist.store.ts`, `database/drizzle/schema/assessment-comments.ts`.
- **client:** `core/api/assessment.models.ts`, `core/api/sp.models.ts`, `pages/sp/sp-comment-thread.ts`, `pages/sp/sp-fixtures.ts`, `pages/sp/sp-format.ts`, `overview/overview-live.ts`, `overview/overview-view.ts`, `results/qa-status.ts`, `results/results-store.ts`, `results/results-table.ts`, `results/results-view.ts`, `review/review.api-fixture.ts`, `review/review.mapper.ts`.

The comment-state hits (`comment-transitions.ts`, `assessment-comments.ts`, `round-two-rules.ts`, `scope.ts`, `sp-response.service.ts`, `sp-state.ts`, `sp-comment-thread.ts`) match the **comment** state `clarification_requested`, not the QA status. Each owning task confirms this and leaves them unchanged.

### 7.7 Round-2 carry and Lead scope (FR-11, FR-12)

**No round-2 load while round 1 is still open (judgment S-3, re-judgment N-2).** The load must not call the assessment module, because `ingestion` imports no assessment code and the assessment module binds its own copies of the loads store (`assessment.module.ts:76`). So the round-2 load instead **refuses to start** while the timeline still has an **open** round-1 membership in a closed step 1:
- an open membership is status `pending`, not ended, no `round_one_unfinished_at`, and its round-1 assessment `pending` or absent;
- the refusal is 409 `LOAD_ROUND_ONE_OPEN`, with the count;
- the load preview shows the same count, so the Admin sees it before starting.

The guard is one query on shared tables in `loads.store` (the ingestion side already reads `timeline_results`). The step-close timer clears them within a minute (NFR-3), and the Admin then starts the load. A membership is never dropped as `ALREADY_IN_THIS_TIMELINE`. No cross-module call or unbounded synchronous work enters the load request.

With `STEP_CLOSE_SWEEP_INTERVAL_MS=0` (e2e), tests run `StepCloseService` directly before the load.

**`skipVerdict`, round > 1.** One new branch, placed **before** rule 2 (`ALREADY_IN_THIS_TIMELINE` for any active membership, `load-rules.ts:168-172`), with the order pinned by a test. A round-1 membership in this timeline that is active, has `round_one_unfinished_at` set, **and whose step-1 assessment is `pending` or absent** becomes **`carried`** — a result the Admin finished or released as is (§ 7.5, S-6) keeps the mark until Reporting acknowledges and is never carried (FR-11 "no Admin acted on it"; clarified 2026-12-09 at the T-8 review).

- `CycleMembership` (`load-rules.ts`) gains `roundOneUnfinishedAt`, read by `loads.store`.
- `TakeVerdict.kind` gains `carried`. Its readers: `load-rules.ts:142`, `load-runner.ts:483`, `load-runner.ts:554-571`, `loads.service.ts:405-413`, `:425`, `:459`, `loads.unit-of-work.ts:135` (judgment S-11).
- `classify` and the preview's KP grouping treat it like a same-type `resubmitted`, so a carried result is never re-classified `auto_validated` / `not_in_qa`.
- The preview counters gain a `carried` count.

**Unit of work (judgment S-9).** The load's unit of work then, **in the same `recordLot` transaction, round-1 end first**:
1. it ends that membership with `end_reason = 'not_finished'` (no release; `endMemberships` already ends memberships without releases, P-15);
2. it creates the round-2 membership with `previous_membership_id` pointing to it (`insertMembership`, `loads.unit-of-work.ts:518`).

The order matters because `uq_timeline_results_active_key` forbids two active memberships of one code (P-20).

**Reporting feed.** The round-2 feed still lists a result QA never released (P-21, verified in Reporting).

**Re-run.** A re-run of the same load is idempotent: the round-1 membership is ended, so rule 2 (`entryRound === round`) catches the second run. An e2e pins it.

The existing branches are unchanged (NFR-4).

**Lead scope.** `leadScope` is `all` when the round-2 membership's previous membership ended `not_finished`, and `core` otherwise. It is resolved once per request in the view and write paths. **Escalation stays core-only (amended 2026-12-09, Santi, after the T-9 review):** an `all`-scope Lead can validate and comment on a non-core field but cannot escalate it — the server refuses the escalate decision on a non-core field with 409 `ASSESSMENT_FIELD_NOT_CORE`, and the Review page does not offer it — because the TPB and PPU are core-only and would receive nothing they can decide. `isActionable(field, scope)` replaces the core-only test at every site in P-16:

- validate target and key check;
- comment check;
- check-all;
- round-2 finish and auto-end;
- the view's `actionable`;
- the client's `leadContext`, check-all keys and finish blockers.

TPB and PPU keep core-only.

**Not reviewed in round 1 (judgment S-5, S-10).**
- **Source:** the Lead view reads the **kept** list `round_one_unreviewed_keys` of the previous membership. It never recomputes it, so later comment changes cannot alter it.
- **Marked fields:** it marks `notReviewedInRoundOne` only on fields the Lead can act on:
  - with `leadScope = core` (a returned result with gaps), only core fields in the list carry the tag;
  - with `leadScope = all`, every listed field does. The list holds all Assessed fields for a never-opened result (§ 5).
- **Non-core gaps** of a `core`-scope result are not tagged. They went to the program as part of a returned result.

### 7.8 Release pacing (FR-8, NFR-1)

**One pacing gate for every path (judgment C-1).**
- **Where it sits:** the pause lives **in `ReleaseService`, before a send**, not between rounds of one call. A process-level `lastSendEndedAt` makes any send wait until `RELEASE_BATCH_PAUSE_MS` (default 3000; `0` = no pause) has passed since the previous send ended.
- **What it covers:** every caller is paced the same way, including several rounds of one dispatch, the sweeper's back-to-back `dispatch({maxRounds:1})` calls (`release-sweeper.ts:96-103`, P-19), the close's dispatch, and the dispatch after each end.
- **How it waits:** through the injected `RELEASE_PAUSE`, so tests stay timer-free.
- **Lease:** the wait happens **before** the claim, so a claimed row never sits in a pause. `WORST_CASE_SEND_MS` and the 60 s lease are unaffected (P-10).
- **Short batches:** a claim that returns fewer than 50 rows ends the drain, so no pause follows the last batch.

**Serialize each send, never whole calls, never join (judgment C-2, re-judgment N-1).**
- **The send gate:** the pacing gate is a process-level **send gate**. Each round of each `dispatch` call acquires it, then runs claim → send → ack, records `lastSendEndedAt` and releases it. Calls interleave round by round, each with **its own** options: `maxRounds: 1` stays one batch, `ignoreBackoff` applies to its own claim, and no caller receives another call's result.
- **Bounded waits:**
  - a sweeper call waits at most for one in-flight send plus one gap;
  - the Admin retry's 3 rounds wait at most 3 × (one send + 3 s), and the controller documents this bound;
  - an idle call pays no gap, because the gap counts from the previous send's end.
- **Stop signal:** `ReleaseService` gets a `stop()` that the sweeper's `beforeApplicationShutdown` calls first. A gate wait or a queued round then resolves as **stopped**, with no claim and no send. Only a send already in flight finishes, and the lease protects it. Shutdown therefore waits for at most one send, as today. The un-awaited close dispatch stops the same way.

Across two API instances the existing lease keeps rows apart, and the pace there is per instance (accepted, P-18).

For 2,000 rows: 40 rounds × (send + 3 s) ≈ 2–3 min, within NFR-1's 5 min. The sweeper's 50-round guard and the per-end dispatch keep working.

### 7.10 "Assessed by", sign-offs and "changed later by" (FR-2, FR-4, FR-5; judgment C-3)

**Source:** `assessment_reviewers` (§ 5). It holds **round-1 (step 1) assessments only**. Every round-1 write path upserts the writer's row **in the same transaction as the write**:
- validate, unvalidate, check-all and uncheck-all;
- comment add and withdraw;
- sign-off.

The round-2 actions (`decision_set`, `decision_clear`, `comment_delete`, `end_escalated`) and the end actions never write it, **except** the Admin end after the close (Finish and "Release as is", T-7), which upserts the Admin's row (`as_admin = 1`, `last_change_at` unchanged) so the Admin shows in "Assessed by" (amended 2026-12-09, Santi, T-4 gate). **Quick-comment save never writes it either:** it saves a reusable text per role, not tied to any assessment, and its audit row has `assessment_id` NULL (`quick-comments.service.ts:111-135`) (amended 2026-12-09, Santi, T-3 blocker). The live path and the backfill produce rows for the same round-1 writes (re-judgment N-3, N-4), but their action lists differ by one: the live path excludes `quick_comment_save`, while the backfill's IN-list still names it. It joins no assessment, so it adds no row.

**Backfill (migration):**
- **Scope:** round-1 step-1 assessments only (`result_assessments.step_position = 1` with a round-1 membership).
- **Rows:** one row per assessment and audit actor over exactly the round-1 write actions above, available before the migration: `validate`, `unvalidate`, `check_all`, `uncheck_all`, `comment_add`, `comment_withdraw`, `quick_comment_save`.
- **Times:** `first_at` / `last_at` are min/max `created_at`; `last_change_at` = `last_at` (every backfilled action is a change; amended 2026-12-09). `signed_at` is `finished_at` for the assessment's `finished_by`.
- **Finisher with no write row:** a second statement, after the first, inserts one row for each in-scope ended assessment whose `finished_by` has no row yet: `first_at` = `last_at` = `signed_at` = `finished_at`, `last_change_at` NULL (they wrote nothing), `as_admin` from `finished_as_admin`. Without it, a finisher who wrote nothing (e.g. an Admin who ended a result someone else filled) would vanish from "Assessed by" (amended 2026-12-09, Santi, at the T-1 gate; both T-1 reviewers raised it).
- **`as_admin`:** 1 only for a `finished_by` with `finished_as_admin = 1`. The audit rows carry no admin flag, so other past reviewers backfill as `as_admin = 0` (accepted: the name shows instead of "Admin" on old results).
- **Order inside the migration:** the new audit enum values (`signoff`, `close_*`, `release_as_is` and the legacy four) and `actor_id` nullable come **before** the backfill statement.

The upsert sets `first_at` on insert, `last_at` on every write, and `last_change_at` on every write except a sign-off (amended 2026-12-09). A sign-off also sets `signed_at` (and moves it on a later sign-off, FR-2 "Signing off again"). An Admin acting as a reviewer is stored with `as_admin = 1` and shown as "Admin".

**Readers:**

| Reader | What it reads |
|---|---|
| `assessedBy` | The reviewers of the round-1 assessment ordered by `first_at`. Only reviewers who wrote or signed are stored, so "opened only" never appears (FR-5 "BUT") |
| `signoffs` | The rows with `signed_at`. `changedLaterBy` = the other reviewers whose `last_change_at` is after that `signed_at` (FR-4). A signer's own later write does not count, and a sign-off alone is not a change: `last_change_at` moves on every round-1 write **except** the sign-off, and stays NULL for a reviewer who only signed (amended 2026-12-09, Santi, T-3 gate) |
| Worklist page | One grouped statement per page joins the reviewers of the page's assessments, using the index (`assessment_id`, `first_at`), so there is no N+1 (QAS-PERF-1) |
| Sort key `assessedBy` | Keeps its name and sorts by the **first** reviewer's nickname (`worklist.store.ts:59`, `:574`; client `WorklistSortKey`, `assessment.models.ts:106`) |
| Results ended before the deploy | Covered by the migration backfill from the audit rows, plus the finisher statement for a finisher with no write row, so their finisher still shows |
| Round-2 views | Keep showing their own reviewers as today, from the round-2 assessment. Only the round-1 reader changes |

### 7.9 Observability (NFR-5)

- One `step_close` line per timeline (§ 7.3).
- One `step_close_reminder` line with the recipient count and the email outcomes.
- Release pacing logs as `assessment_release` with `outcome=paced pause_ms=…` (the planned `release_dispatch` name was not used; advisory accepted at T-6).
- One `step_close_releases` line per sweep with the close's dispatch counts, including `refused=…` (§ 7.3; added by T-14).
- Logs never carry emails or result titles (TRD § 8).

## 8. Frontend / UX Component Architecture

| Surface | Change | States |
|---|---|---|
| **Review footer** | Round 1, step 1: the Finish confirm reads "Finish your review? You and the other assessors can keep editing this result until step 1 closes on {date}. Finishing tells the team your review is done." The toast reads "Your review is marked as done. You can keep editing this result until step 1 closes." (copy amended 2026-12-14, Santi: the old "Your assessment is finished." read as final to assessors) The round-1 "Finish as Quality Assessed?" auto-end confirm is removed. The non-core "Finish anyway" warning says those fields will leave the result **Not finished in round 1** unless someone reviews or comments on them | The core-uncommented refusal is unchanged. The Admin after close sees the 409 `ASSESSMENT_FIELDS_UNREVIEWED` field list |
| **Review notice** | A `role="status"` notice lists "Finished by A on 9 Dec 2026 · changed later by B; B on 11 Dec 2026". After a sign-off the page stays writable | Hidden when there is no sign-off |
| **Review, Admin on a not-finished result** | Banner: "Not finished in round 1 — review the remaining fields and finish, or release it as is." "Release as is" opens a `qa-dialog` confirm | 409 refresh path as today |
| **Review, Lead round 2** | When `leadScope = all`, every Assessed field is actionable. Fields with `notReviewedInRoundOne` carry a tag "Not reviewed in round 1" | Unchanged otherwise |
| **Review aside, Results meta** (Overview row dropped 2026-12-10, Santi: no Overview list shows assessors; `OvRow.assessedBy` stays unrendered) | "Assessed by A, B" from the list | One name, or none, as before |
| **Results** | `not_finished` pill and label. The filter option comes from the server list. The Admin row action "Release as is" uses `qa-dialog` | Same patterns as the existing row actions |
| **Overview** | `not_finished` counted in the round-1 block for the Admin | — |

**Design route:** reuse `docs/ux-ui/design.md` tokens, the QA kit `qa-dialog` and the existing pill classes. There are no new tokens. Page mode is product UI, `ENV-1` (existing app shell). Wording and layout are judged at the HITL pause on qatest (jsdom cannot judge layout).

## 9. Shared Contracts or Package Extensions

- **Client models** mirror the changes: `QaStatus` gains `not_finished`, `assessedBy` becomes `Person[]`, and the models add `Signoff`, `leadScope` and `notReviewedInRoundOne`.
- **Env vars** in `server/.env.example`, `docs/infrastructure.md` and `vitest.config.e2e.ts` (set to `0` there): `STEP_CLOSE_SWEEP_INTERVAL_MS` (default 60000) and `RELEASE_BATCH_PAUSE_MS` (default 3000).
- **Reporting contract:** unchanged. The same release route, at most 50 items per call.
- **Deploy dependency (not code):** Infra may route `REPORTING_API_URL` to an internal `https://` name (Cris).

## 10. Design Decisions

| ID | Decision | Alternatives rejected | Consequence | Requirements |
|---|---|---|---|---|
| DD-1 | Reviewers and sign-offs live in one table, `assessment_reviewers` (first, last and signed times). The end keeps `finished_*` | Reuse `finished_by` for the last signer: it mixes "signed" with "ended" and breaks the end CHECK. Derive from audit rows at read time: a GROUP BY per worklist page and no cheap sort | One upsert per round-1 write. "Assessed by", the sort, "Finished by" and "changed later by" read one indexed table (§ 7.10) | FR-2, FR-4, FR-5 |
| DD-2 | The system end uses `finished_by` NULL + `ended_by_system`, with the CHECK relaxed and the audit actor nullable | A "system" user row: no such concept exists, and it would show as a person in "Assessed by" and audits | Every reader of `finished_by` must accept NULL. Consumer rows P-2, P-6 | FR-6 |
| DD-3 | "Not finished" is a membership mark, and the assessment stays `pending` | A new assessment status: it breaks `writeDecision` (only `pending` is writable) and so the Admin's review path | The Admin path and the round-2 carry reuse existing code | FR-9, FR-10, FR-11 |
| DD-4 | The close is a timer (Option A of the proposal) with a per-timeline marker | End at first read (results nobody opens never end) or at the next load (the code says "no job ever runs it") | One more timer, which logs and can be turned off | FR-6, FR-7, NFR-3 |
| DD-5 | The close reuses the end logic and the outbox through an **end core** split out of `applyEnd` (§ 7.3, judgment S-1) | A separate bulk end: duplicates the release, comment-visibility and audit logic. Calling `applyEnd` with a fake user: it needs a `WriteContext` | Same invariants as a Finish today (UNIQUE release per assessment) | FR-6, NFR-2 |
| DD-6 | Pace releases with one gate before every send, serialized per send (claim → send → ack per round), with a stop signal | One release per call: 2,000 calls instead of 40, the burst Cris feared. A pause only between rounds of one call: misses the sweeper path (judgment C-1). Join a running call: loses options (judgment C-2) | A 3 s gap between any two sends in one process by default, tunable without a deploy | FR-8, NFR-1 |
| DD-7 | The step-3 load carries not-finished results and ends their round-1 membership `not_finished`. It refuses to start while round-1 memberships of a closed step 1 are still open (409 `LOAD_ROUND_ONE_OPEN`) | End them at the close: the round-1 membership would then be ended, and the Admin's review path (needs `pending`) closes. Call the close from the load: needs an ingestion → assessment dependency the code avoids (re-judgment N-2) | The load gains one branch and one guard, with tests that the other branches are unchanged | FR-11 |
| DD-8 | Lead scope is a per-membership value threaded through `isActionable` | A second set of round-2 code paths | Every core-only site takes the scope. The list is in P-16 | FR-11 |
| DD-9 | The migration keeps the four values of the superseded 0019 in the audit enum, as legacy values that are never written | Omit them: the `MODIFY` fails on qatest, where rows hold them (P-9) | A few dead enum values in PROD. Documented in the schema comment | NFR-6 |
| DD-10 | Correct FR-6 and FR-7 against the code (§ 11 P-5, P-7) | — | Requirements edited at this gate (Correction Closure) | FR-6, FR-7 |
| DD-11 | **Reversions** (Step 2.3 challenge recorded below): R1 first Finish no longer ends; R1 auto-end on validation removed; R1 release no longer at Finish | — | See the challenge result | FR-2, FR-3, FR-8 |

**DD-11 reversion challenge** — *what does removing these break?* (one reviewer, 2026-12-10). Result: see § 10.1.

### 10.1 Reversion challenge result

One independent reviewer (Explore, read-only, 2026-12-10) found 12 breakages. All are addressed in this design:

| # | Breakage | Where it is fixed |
|---|---|---|
| 1 | Late round-1 memberships, from a load during step 2, were never closed | § 7.3 step 1: the marker is no longer a filter |
| 2 | The carry branch was blocked by `skipVerdict` rule 2 | § 7.7: the branch comes first, with the order pinned |
| 3 | `classify` and the preview would re-classify a carried result | § 7.7: `carried` handled there, plus a preview count |
| 4 | `auto_validated` / `not_in_qa` would be marked not finished | § 7.3: `status = 'pending'` filter |
| 5 | A never-opened result has no row to end | § 7.2: always `not_finished` |
| 6 | The Admin's finish after close could get the outcome `not_finished` | § 7.1: 409 `ASSESSMENT_FIELDS_UNREVIEWED`, with or without the mark |
| 7 | Concurrent dispatches break the pacing | § 7.8: one per-send gate with a stop signal. Changed at the judgment from "single flight, join" (C-2), then from a whole-call mutex (N-1) |
| 8 | The Admin retry would get slower | § 7.8: it keeps the pacing gate between its own sends (≤ about 6 s, documented). Changed at the judgment (C-1), so that every path is paced |
| 9 | "Finish anyway" now leads to not finished | § 8: warning copy |
| 10 | The status rule order was unstated | § 7.6: order pinned |
| 11 | The program sees no comments for a few minutes after step 2 opens | § 7.3: accepted and documented, 60 s sweep |
| 12 | Release refusals pile up at the close | § 7.3: counted and logged |

The tests that pin the removed behaviors are listed for rewrite in `tasks.md`. Server: `assessment-ends.service.spec.ts`, `assessment-validations.service.spec.ts:629-682`, `assessment-rules.spec.ts`; e2e: `assessment-ends`, `assessment-concurrency`, `assessment-releases`, `assessment-admin-acting:69-130`, `assessment-clock`. Client: `review-view.spec.ts:464,483,533,536,903`. The round-2 pins and `openapi.e2e-spec.ts:427-471` keep passing. One round-1 pin lives inside a round-2 file and is rewritten too: `assessment-round-two-end.service.spec.ts` `describe('NFR-6 round 1 Finish is unchanged')` (≈ `:623`), which pinned the round-1 Finish end; it now asserts the sign-off. No other test in that file changes behavior (amended 2026-12-09, Santi, T-3 blocker). Round-2 files may take shape-only updates forced by the § 6 contract (`assessedBy` as a list, the `not_finished` counter key), with no round-2 behavior value changed (amended 2026-12-09, Santi, T-4 gate).

**Budget (tripwire):**

| Item | Estimate |
|---|---|
| Tasks | 14: T-1 … T-12, plus T-13 (added 2026-12-09) and T-14 (added 2026-12-10), both by Santi (budget re-baselined 2026-12-09, Santi, T-4 gate: original ≈ 5,500 LOC / ≈ 24 rounds; ≈ 4,530 LOC and 9 rounds used at 4/12 tasks, from the pin rewrites and the approved execute-time amendments) |
| LOC | **≈ 18,000** (re-baselined three times: ≈ 18,000 on 2026-12-09 by Santi after T-10 — ≈ 14,850 used at 10/12, remaining T-9 escalation fix + T-12; earlier ≈ 9,000 at the T-4 gate, then ≈ 15,000 on 2026-12-09 by Santi after T-5 — ≈ 8,490 used at 6/12, T-5 alone ≈ 3,750 of tests and fakes; originally ≈ 5,500: production ≈ 1,900; tests ≈ 3,600 (rewriting the tests that pin the removed behaviors adds ≈ 500), from the gates of requirements § 7 (FR-6 table, close concurrency on MySQL, release simulation, role × route e2e, status consumer pins, client specs, round-2 non-regression)) |
| Review rounds | **≈ 55** (re-baselined three times: ≈ 55 after T-10; earlier ≈ 30 at the T-4 gate, ≈ 45 after T-5; originally ≈ 24): two per task, because the close, migration, status and Lead-scope tasks are cross-cutting |

Derived from the superseded spec's actuals: 5,371 LOC, 18 verdicts for 9 tasks.

## 11. Premise Ledger

Verified 20 · UNVERIFIED 2 (High 1: P-16 client lines; Low 1: P-18). Revised after the round-1 judgment (`judgment.md`).

**Blast-radius triggers:**
- `live-path`: Finish and the close reach `applyEnd`.
- `shared-state`: `result_assessments`, `timeline_results` and the status table are read by many sites.
- `consumer`: `assessedBy` shape, `QaStatus` values and the `end_reason` enum.

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | An ended assessment must have `finished_by` and `finished_at`; a pending one has neither (CHECK) | existence | `server/src/database/drizzle/schema/result-assessments.ts:74-77` | e242ab9 | DD-2 unnecessary (Low) | — |
| P-2 | Audit `actor_id` is NOT NULL, and the release ack's audit actor is `finished_by` (it logs `no_actor` when null) | consumer | `assessment-audit-events.ts:47-49`; `server/src/assessment/release.service.ts:363-380` | e242ab9 | DD-2 changes (High) | — |
| P-3 | Round-1 writes need assessment `pending` and the step in progress. A finished assessment answers 409 `ASSESSMENT_FINISHED` | live-path | `assessment.service.ts:814-816`, `:1006-1008`, `:1036-1043`; `scope.ts:395-428` | e242ab9 | § 7.1 changes (High) | — |
| P-4 | `findCommentedFieldKeys` excludes withdrawn but not deleted comments; `findLiveCommentedFieldKeys` excludes both | data-env | `assessment.store.ts:1414-1429`, `:1431-1446` | e242ab9 | `unreviewedKeys` picks the other reader (Low) | — |
| P-5 | The program (SP) view never selects assessor identity | consumer | `server/src/assessment/sp-view/sp-thread.ts:2-4`; `server/src/assessment/sp-view/sp-view.store.ts` (selects `visibleToProgramAt`, no identity) | e242ab9 | FR-6 "with its author" would hold; it is corrected to "without author" (DD-10) | — |
| P-6 | `assessedBy` is one `Person \| null`, derived from `finished_by` only, read by worklist rows (also as a sort key), the view, Results meta, Overview, the Review store and header | consumer | `grep -rln --include=*.ts --include=*.html -E "assessedBy\|\.assessor\b" server/src client/src/app` (specs excluded) at f09607d → server `assessment.service.ts`, `models/assessment.model.ts`, `models/worklist.model.ts`, `worklist.service.ts`, `worklist.store.ts`; client `assessment.models.ts`, `overview-live.ts`, `overview-view.ts`, `results.mapper.ts`, `review-aside.html`, `review-store.ts`, `review.mapper.ts`, `review.mock.ts`, `review.round2-fixture.ts`, `review.round2-judge-fixture.ts`. Key lines: `worklist.store.ts:59`, `:574`, `:646-648`; `worklist.service.ts:569-576`; `assessment.service.ts:3022-3035`; `assessment.models.ts:106`, `:142`, `:370`; `review-store.ts:910` | f09607d | Contract change scope (High) | — |
| P-7 | Step state comes from `viewTimeline`: a closed step is `LOCKED` for date edits, and a timeline with no load reads `upcoming` | location | `timeline-view.ts:68-88`; `timeline-rules.ts:704-760`; `loads.store.ts:1000-1020` (due-timeline query template) | e242ab9 | FR-7 "date moved" needs code (Low) | — |
| P-8 | An Admin acting as a reviewer writes whatever the step state, while the assessment is `pending` | live-path | `scope.ts:56-60`, `:92-113`, `:393-395`, `:420-425` | e242ab9 | FR-10a needs a new path (High) | — |
| P-9 | `drizzle-kit migrate` applies a migration iff its `when` > the newest applied `created_at`. qatest's newest is the superseded 0019 (`when` 1796667429621), whose audit rows hold `flag_set`/`first_end`/`validate_first` (the 2026-12-09 walk) | data-env | `node_modules/drizzle-orm/mysql-core/dialect.js:39-45` (drizzle-orm 0.45.3); journal on `feat/round-one-second-assessment` `e3361d6`; `docs/specs/changes/round-one-second-assessment/execution.md` (G-1 walk) | e242ab9 | DD-9 changes, and a `when` ≤ that value is silently skipped on qatest (High) | — |
| P-10 | `ReleaseSweeper` shape, `dispatch` rounds without a pause, and `WORST_CASE_SEND_MS` < lease | location | `release-sweeper.ts:33-110`; `release.service.ts:80-87`, `:140-190`, `:300-309` | e242ab9 | § 7.3 / § 7.8 shape (Low) | — |
| P-11 | No marker per timeline step exists: `timeline_steps` has no status, and `timeline_loads` records loads only | existence | `timeline-steps.ts:52-81`; `timeline-loads.ts:227-284`; `timeline-audit-events.ts:14-21` | e242ab9 | `timeline_step_jobs` unnecessary (Low) | — |
| P-12 | The assessors to email are exactly the users the worklist access logic puts in scope of an open round-1 membership (`timeline_users`, live grants via `roleCovers`, per-grant result types, `programScope`, exclusions, `users.is_active`; ADMIN excluded) | data-env | `server/src/assessment/scope.ts:115-148` (both judges, at 24d29ed); reuse proven only by a differential test | 24d29ed | The FR-13 recipient query changes (Low) | — (the differential test in the reminder task pins it) |
| P-13 | `EmailClient.send` never throws, returns `disabled` when email is off, and is not exported | location | `server/src/notifications/email.client.ts:12-27`, `:50-96`; `notifications.module.ts:15-16` | e242ab9 | § 7.4 wiring (Low) | — |
| P-14 | Every consumer of the QA status vocabulary is the file list in § 7.6 (31 files: 18 server, 13 client), of which 7 match the comment state `clarification_requested` only | consumer | `grep -rln --include=*.ts -E "QA_STATUSES\|QaStatus\b\|statusOf\(\|statusSqlCase\|returned_to_program\|clarification_requested" server/src client/src/app` (specs excluded), output pasted in § 7.6, run at f09607d | f09607d | A site keeps the old value set (High) | — |
| P-15 | The round-2 load skips any other round-1 membership in the timeline as `ALREADY_IN_THIS_TIMELINE`, and the load is manual | live-path | `server/src/ingestion/load-rules.ts:151-211`; `loads.controller.ts:158-191` | e242ab9 | DD-7 shape (High) | — |
| P-17 | Step 2 (programs) is still round 1, so a load during step 2 adds round-1 memberships | live-path | `server/src/admin-config/timelines/default-steps.ts:22-25`; `server/src/ingestion/load-rules.ts:43-62`; `loads.service.ts:318` | e242ab9 | § 7.3 marker as a filter would be correct (Low) | — |
| P-18 | Production runs one API instance, so the in-process pacing gate and mutex pace every dispatch | data-env | UNVERIFIED — confirm at source before relying on it | — | Two instances each pace on their own, doubling the rate (Low) | Cris (PM2 config in PROD), before PROD |
| P-16 | The round-2 core-only sites: server `assessment.service.ts:484-494`, `:620-626`, `:890-915`, `:1796-1799`, `:2018-2023`, `:2622-2626`; `round-two-rules.ts:21-24`, `:142-160`; `assessment-view.ts:418-419`, `:700-703`. Client `review.mapper.ts:405-410`, `:897`, `:933`, `:991`; `review-store.ts:370-387`; `field-state.ts:142-155`; `review-view.ts:426` | shared-state | Server sites re-read by judgment A at 24d29ed (`assessment.service.ts:484-494`, `:620-626`, `:890-915`, `:1796-1799`, `:2622`; `round-two-rules.ts:21-24`, `:142-160`; `assessment-view.ts:418-419`, `:700-703`). TPB/PPU sites `:1346`, `:1576`, `:2149` stay core-only. Client lines: UNVERIFIED — confirm at source before relying on it | 24d29ed | A site stays core-only for an `all`-scope Lead (High) | Client Lead-scope task, first step (re-reads the client lines) |
| P-19 | The sweeper drains by calling `dispatch({maxRounds:1})` back to back, up to 50 times | live-path | `server/src/assessment/release-sweeper.ts:96-103` (both judges) | 24d29ed | The pacing gate placement in § 7.8 (High) | — |
| P-20 | `uq_timeline_results_active_key` forbids two active memberships of one code, so the round-1 end must precede the round-2 insert in one transaction | existence | `server/src/database/drizzle/schema/timeline-results.ts:123`; `server/src/ingestion/loads.unit-of-work.ts:494-518` (`recordLot`, `insertMembership`) | f09607d | § 7.7 unit-of-work order (High) | — |
| P-21 | The round-2 Reporting feed still lists a result QA never released: the list filters `status_id = Submitted` only, and "In QA" is a separate `in_qa` flag that intake sets and the list does not read | data-env | `onecgiar_pr` `origin/master` `b4e818a7a`: `onecgiar-pr-server/src/api/qa-catalog/qa-results.repository.ts:300` (`AND r.status_id = ${SUBMITTED_STATUS_ID}`; `grep in_qa` in that file → 0 hits); `qa-intake.service.ts` ("Writes only `result.in_qa`") | b4e818a7a (Reporting) | The carry cannot find the result (High) | — |
| P-22 | `FINISHED_STATUSES` contains `assessed` | consumer | `server/src/assessment/worklist.service.ts:160-175` | f09607d | § 7.6 per-site decision (Low) | — |
