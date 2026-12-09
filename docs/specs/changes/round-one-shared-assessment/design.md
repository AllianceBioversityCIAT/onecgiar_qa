# Shared round-1 assessment — Design

## 1. Document Control

| Spec path | Requirements | Status | Last updated |
|---|---|---|---|
| docs/specs/changes/round-one-shared-assessment | requirements.md (FR-1..13, NFR-1..7) | Draft | 2026-12-10 |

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
   - A new `assessment_signoffs` table records who finished and when.
   - In round 1, step 1, Finish writes that row. It no longer runs the conditional end, the release insert or the comment-visibility update.
   - The automatic end on validation is switched off for round 1.
2. **A new timer ends step 1.**
   - `StepCloseSweeper` is a twin of `ReleaseSweeper`. It finds timelines whose step 1 has closed and ends every open round-1 assessment through the same end code as today (`applyEnd`), with a system actor.
   - Results with no live comment and unreviewed fields are not ended. Their membership gets a "not finished" mark.
   - A marker row per timeline step makes the close run once. The same marker carries the 3-day reminder.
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
  S --> T[(result_assessments<br/>assessment_signoffs<br/>audit)]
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
    assessment-signoffs.ts                                 (new)
    timeline-step-jobs.ts                                  (new)
    result-assessments.ts                                  (ended_by_system; CHECK relaxed)
    assessment-audit-events.ts                             (new actions; actor nullable)
    timeline-results.ts                                    (round_one_unfinished_at; end_reason `not_finished`)
  src/assessment/
    assessment.service.ts      (finish → sign-off in R1 step 1; finish after close; release-as-is; no R1 auto-end)
    assessment.store.ts        (sign-off upsert/read; reviewers list; live-comment keys)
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
| `assessment_signoffs` (new) | `assessment_id` FK, `user_id` FK users, `signed_at` datetime, `as_admin` bool. PK (`assessment_id`, `user_id`); index `user_id` | FR-2, FR-4. Signing again updates `signed_at` (FR-2 "Signing off again") |
| `result_assessments` | + `ended_by_system` bool NOT NULL default false. CHECK `chk_result_assessments_finished` becomes: `status = 'pending'` OR `finished_by` IS NOT NULL OR `ended_by_system` = 1 | FR-6 system end. Today the CHECK forbids an end with no `finished_by` (P-1) |
| `assessment_audit_events` | `actor_id` nullable. Action enum + `close_quality_assessed`, `close_returned`, `signoff`, `release_as_is`. The enum also **keeps** `flag_set`, `flag_clear`, `first_end`, `validate_first` as legacy values that are never written | A system end has no actor (P-2). The legacy values: see DD-9 and P-9 |
| `timeline_results` | + `round_one_unfinished_at` datetime NULL. `end_reason` enum + `not_finished` | FR-6 row 4, FR-9, FR-11 |
| `timeline_step_jobs` (new) | `timeline_id` FK, `step_position` tinyint, `job` enum(`reminder`, `close`), `done_at` datetime, `counts` json. UNIQUE (`timeline_id`, `step_position`, `job`) | FR-7 (run once), FR-13 (send once). No such marker exists today (P-11) |

What the existing columns and tables mean is unchanged:
- **`finished_by` / `finished_at`** are the end: the system end leaves `finished_by` NULL with `ended_by_system = 1`, and an Admin end fills them as today.
- **Field validations** stay shared, and the last write wins.
- **`assessment_releases`** stays as it is. A system end inserts one row per assessment, keyed by the UNIQUE on `assessment_id` (NFR-2).

**Down script:** drop `timeline_step_jobs` and `assessment_signoffs`; drop the two new columns; restore the CHECK and `actor_id` NOT NULL. Like the superseded spec's down script, it is lossy, and it fails while rows use the new values. Its header says so.

## 6. API Design

| Method | Path | Roles (scope) | Request | Response | Errors |
|---|---|---|---|---|---|
| POST | `/api/v1/timelines/:timelineId/results/:resultCode/assessment/finish` (changed) | Reviewer of the step, as today | — | `ValidationSummary`, plus `signoffs[]`. Round 1, step 1: `status` stays `pending` | 409 `ASSESSMENT_CORE_UNCOMMENTED` as today. **No longer** 409 `ASSESSMENT_FINISHED` for a second reviewer in round 1 |
| POST | `/api/v1/timelines/:timelineId/results/:resultCode/assessment/release-as-is` (new) | ADMIN only, checked in the controller and in the service (QAS-SEC-2) | — | `ValidationSummary` (`quality_assessed`) | 403 non-Admin; 409 `ASSESSMENT_NOT_UNFINISHED` when the result is not "not finished in round 1"; 404 out of scope |
| GET | worklist and assessment view (changed) | as today | — | + `assessedBy: Person[]` (ordered), `signoffs[]` (nickname, `signedAt`, `changedLaterBy[]`), status `not_finished`, Lead `leadScope: 'core' \| 'all'`, field `notReviewedInRoundOne` | — |

`assessedBy` changes from `Person | null` to a list. This is a contract change, and the client is its only consumer (P-6, `consumer` row). The program view never receives assessor identity (P-5), so it is untouched.

## 7. Backend Module Design

### 7.1 Finish in round 1 (FR-2, FR-3)

`finishAt`, branch round 1:

| Case | What happens |
|---|---|
| **Step 1 in progress** | Core check as today (409 `ASSESSMENT_CORE_UNCOMMENTED`). Then upsert the sign-off and write the audit row `signoff`. No `applyEnd`. The answer carries `status: pending`, `signoffs` and `assessedBy` |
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
2. **Per timeline.** Page through those open round-1 memberships, 200 at a time, `timeline_results.status = 'pending'` only. `auto_validated` and `not_in_qa` are never touched. For each, in its own short transaction:
   - lock the assessment `FOR UPDATE`. A membership with no assessment row (never opened) counts as no comment, all fields unreviewed;
   - skip it if the assessment is not `pending` (already ended, FR-7 "ended before");
   - compute `closeOutcome`;
   - **`returned` / `quality_assessed`:** run `applyEnd` with a system actor (`finished_by` NULL, `ended_by_system = 1`). It inserts the release row (UNIQUE per assessment), sets `visible_to_program_at` on the round-1 comments, and writes the audit row `close_returned` / `close_quality_assessed` with `actor_id` NULL;
   - **`not_finished`:** set `timeline_results.round_one_unfinished_at = now`, conditional on it being NULL. The assessment stays `pending` (or absent) and nothing is released.
3. **Finish the timeline.** When a page comes back empty, insert the `timeline_step_jobs` row (`close`) with the counts of the first full close. Use `INSERT IGNORE` on the UNIQUE, so a second instance is a no-op. Later sweeps that close late memberships only log. Then log one line per sweep and timeline: `step_close timeline=… returned=… quality_assessed=… not_finished=… skipped=… duration_ms=…`. Then call `releaseDispatcher.dispatch()` once.

**Release refusals.** A refused release is final, and the membership then never ends. All refusals now land at the close, so they are counted (`refused=…`) in the next `step_close_releases` line. The existing Admin release list shows them before the step-3 load.

**Program gap.** Comments become visible as the close reaches each result. The sweep runs every 60 s by default, and step 2 usually opens at 00:00, one minute after step 1 closes at 23:59. A program opening its view in those first minutes may briefly see no comments. This is accepted and documented (NFR-3).

**Resume:** every write is conditional, so a crash between results only leaves work for the next sweep. Two instances racing on one membership each lock the assessment; the second sees the result already ended and skips it (NFR-2).

**The date cannot move after the close.** A closed step answers `LOCKED` on both dates (P-7). FR-7's "date moved" scenario is therefore a refusal plus a marker that is never re-run (see the requirements correction in § 10, DD-10).

**The release ack** (`acknowledge`) takes its audit actor from `finished_by`. For `ended_by_system = 1` it writes `release_sent` / `release_refused` with `actor_id` NULL, instead of logging `no_actor` (P-2).

### 7.4 Reminder (FR-13)

In the same sweep, before step 2: list the timelines whose step 1 closes within the next 72 hours (Rome), that have a load and no `timeline_step_jobs` row (`reminder`). For each:

- **Recipients:** the assessors assigned to the timeline whose scope covers at least one active round-1 membership that has no sign-off and is not ended (P-12, UNVERIFIED).
- **Email:** one per recipient through `EmailClient.send`. It lists result code and title, each with an `APP_URL` link. NotificationsModule now exports `EmailClient` (P-13).
- **Marker:** write the `reminder` row even when nobody is due, so it never runs twice.
- **Email off:** when `NOTIFICATION_EMAIL_ENABLED=false`, `send` returns `disabled` and the row is still written. Nothing is sent, and no retry storm follows.

### 7.5 Admin actions (FR-9, FR-10)

| Action | How |
|---|---|
| **Review and finish** | The Admin uses "Act as" Assessor (already allowed after the close, P-8) and finishes. This is § 7.1 case "step 1 closed" |
| **Release as is** | New service method. It checks ADMIN in the service (as the superseded spec's T-5 did), resolves the membership, and requires `round_one_unfinished_at IS NOT NULL` with the assessment `pending` or absent. Otherwise 409 `ASSESSMENT_NOT_UNFINISHED`. It creates the assessment row if absent (`ensureAssessment`, `created_by` = the Admin), then runs `applyEnd` with `quality_assessed` and the Admin as actor, and writes the audit row `release_as_is`. The client confirms in a `qa-dialog` before calling (FR-10 "BUT") |

### 7.6 Status vocabulary (FR-2, FR-9)

`QA_STATUSES` gains `not_finished`, labelled "Not finished in round 1". The `STATUS_RULES` change, read top to bottom:

| Rule | Change |
|---|---|
| New rule, placed before rule 9 `pending` | `not_finished` = membership `pending`, end `null`, `round_one_unfinished_at` not null, assessment `null \| pending` |
| New `assessed` rule, right after `not_finished` and before rule 9 | Assessment `pending` with at least one sign-off. Rule 11 is untouched, because F-034 keeps it |
| Order | `not_finished`, then the sign-off `assessed`, then `pending`, pinned in `qa-status.spec.ts`. A signed-off result can still be not finished: "Finish anyway" with a grey non-core field |
| Ended outcomes | Never read `not_finished`, since they match the earlier ended rules |

The `statusSqlCase` gains two inputs, `round_one_unfinished_at` and `EXISTS(sign-off)`, so filter, sort and counts follow (P-14). **Consumer sweep:** every site listed in P-14 reads the new value. Unknown-status fallbacks on the client show the label. ROLE_PENDING, FINISHED_STATUSES and the overview tiles decide per site, as listed in tasks.

### 7.7 Round-2 carry and Lead scope (FR-11, FR-12)

**`skipVerdict`, round > 1.** One new branch, placed **before** rule 2 (`ALREADY_IN_THIS_TIMELINE` for any active membership, `load-rules.ts:168-172`), with the order pinned by a test. A round-1 membership in this timeline that is active and has `round_one_unfinished_at` set becomes **`carried`**.

- `TakeVerdict.kind` gains `carried` (`load-rules.ts:142`, `loads.unit-of-work.ts:135`).
- `classify` (`load-runner.ts:554-571`) and the preview's KP grouping (`loads.service.ts:405-413`) treat it like a same-type `resubmitted`, so a carried result is never re-classified `auto_validated` / `not_in_qa`.
- The preview counters (`:425`, `:459`) gain a `carried` count.

The load's unit of work then:
1. ends that membership with `end_reason = 'not_finished'` (no release; `endMemberships` already ends memberships without releases, P-15);
2. creates the round-2 membership with `previous_membership_id` pointing to it.

The existing branches are unchanged (NFR-4).

**Lead scope.** `leadScope` is `all` when the round-2 membership's previous membership ended `not_finished`, and `core` otherwise. It is resolved once per request in the view and write paths. `isActionable(field, scope)` replaces the core-only test at every site in P-16:

- validate target and key check;
- comment check;
- check-all;
- round-2 finish and auto-end;
- the view's `actionable`;
- the client's `leadContext`, check-all keys and finish blockers.

TPB and PPU keep core-only.

**Not reviewed in round 1.** The Lead view computes `unreviewedKeys` over the previous round-1 assessment, with its validations, live comments and field-config version, and marks those fields `notReviewedInRoundOne`. It is a read-time computation for one result, within QAS-PERF-1.

### 7.8 Release pacing (FR-8, NFR-1)

`ReleaseService.dispatch` waits `RELEASE_BATCH_PAUSE_MS` (default 3000; `0` = no pause) between claim rounds, after a round's ack, through the injected `RELEASE_PAUSE`, so tests stay timer-free. The pause sits outside a claim, so `WORST_CASE_SEND_MS` and the 60 s lease are unaffected (P-10).

**Single flight.** `dispatch` gets an in-process single-flight: a call while one is running joins the running promise. Without it, the sweeper tick, each timeline's close, each end and "release as is" would each pace on their own, and Reporting would still get parallel batches. Across two API instances the existing lease keeps rows apart; the pace there is per instance (accepted, P-18).

**Admin retry.** The pause is skipped when `ignoreBackoff` is set, so the Admin retry request keeps its current duration.

For 2,000 rows: 40 rounds × (send + 3 s) ≈ 2–3 min, within NFR-1's 5 min. The sweeper's 50-round guard and the per-end dispatch keep working.

### 7.9 Observability (NFR-5)

- One `step_close` line per timeline (§ 7.3).
- One `step_close_reminder` line with the recipient count and the email outcomes.
- `release_dispatch` keeps its per-call line and adds `pause_ms`.
- Logs never carry emails or result titles (TRD § 8).

## 8. Frontend / UX Component Architecture

| Surface | Change | States |
|---|---|---|
| **Review footer** | Round 1, step 1: the Finish confirm reads "Finish your assessment? Other assessors can still add to this result until step 1 closes on {date}." The toast reads "Your assessment is finished." The round-1 "Finish as Quality Assessed?" auto-end confirm is removed. The non-core "Finish anyway" warning says those fields will leave the result **Not finished in round 1** unless someone reviews or comments on them | The core-uncommented refusal is unchanged. The Admin after close sees the 409 `ASSESSMENT_FIELDS_UNREVIEWED` field list |
| **Review notice** | A `role="status"` notice lists "Finished by A on 9 Dec 2026 · changed later by B; B on 11 Dec 2026". After a sign-off the page stays writable | Hidden when there is no sign-off |
| **Review, Admin on a not-finished result** | Banner: "Not finished in round 1 — review the remaining fields and finish, or release it as is." "Release as is" opens a `qa-dialog` confirm | 409 refresh path as today |
| **Review, Lead round 2** | When `leadScope = all`, every Assessed field is actionable. Fields with `notReviewedInRoundOne` carry a tag "Not reviewed in round 1" | Unchanged otherwise |
| **Review aside, Results meta, Overview row** | "Assessed by A, B" from the list | One name, or none, as before |
| **Results** | `not_finished` pill and label. The filter option comes from the server list. The Admin row action "Release as is" uses `qa-dialog` | Same patterns as the existing row actions |
| **Overview** | `not_finished` counted in the round-1 block for the Admin | — |

**Design route:** reuse `docs/ux-ui/design.md` tokens, the QA kit `qa-dialog` and the existing pill classes. There are no new tokens. Page mode is product UI, `ENV-1` (existing app shell). Wording and layout are judged at the HITL pause on qatest (jsdom cannot judge layout).

## 9. Shared Contracts or Package Extensions

- **Client models** mirror the changes: `QaStatus` gains `not_finished`, `assessedBy` becomes `Person[]`, and the models add `Signoff`, `leadScope` and `notReviewedInRoundOne`.
- **Env vars** in `server/.env.example`, `docs/infrastructure.md` and `vitest.config.e2e.ts` (set to `0` there): `STEP_CLOSE_SWEEP_INTERVAL_MS` (default 300000) and `RELEASE_BATCH_PAUSE_MS` (default 3000).
- **Reporting contract:** unchanged. The same release route, at most 50 items per call.
- **Deploy dependency (not code):** Infra may route `REPORTING_API_URL` to an internal `https://` name (Cris).

## 10. Design Decisions

| ID | Decision | Alternatives rejected | Consequence | Requirements |
|---|---|---|---|---|
| DD-1 | Sign-offs live in their own table. The end keeps `finished_*` | Reuse `finished_by` for the last signer: it mixes "signed" with "ended" and breaks the end CHECK | One upsert per Finish. "Changed later by" is derived from audit rows after `signed_at` by another actor, with no extra storage | FR-2, FR-4 |
| DD-2 | The system end uses `finished_by` NULL + `ended_by_system`, with the CHECK relaxed and the audit actor nullable | A "system" user row: no such concept exists, and it would show as a person in "Assessed by" and audits | Every reader of `finished_by` must accept NULL. Consumer rows P-2, P-6 | FR-6 |
| DD-3 | "Not finished" is a membership mark, and the assessment stays `pending` | A new assessment status: it breaks `writeDecision` (only `pending` is writable) and so the Admin's review path | The Admin path and the round-2 carry reuse existing code | FR-9, FR-10, FR-11 |
| DD-4 | The close is a timer (Option A of the proposal) with a per-timeline marker | End at first read (results nobody opens never end) or at the next load (the code says "no job ever runs it") | One more timer, which logs and can be turned off | FR-6, FR-7, NFR-3 |
| DD-5 | The close reuses `applyEnd` and the outbox | A separate bulk end: duplicates the release, comment-visibility and audit logic | Same invariants as a Finish today (UNIQUE release per assessment) | FR-6, NFR-2 |
| DD-6 | Pace releases between claim rounds | One release per call: 2,000 calls instead of 40, the burst Cris feared | A 3 s pause by default, tunable without a deploy | FR-8, NFR-1 |
| DD-7 | The step-3 load carries not-finished results and ends their round-1 membership `not_finished` | End them at the close: the round-1 membership would then be ended, and the Admin's review path (needs `pending`) closes | The load gains one branch, with tests that the other branches are unchanged | FR-11 |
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
| 7 | Concurrent dispatches break the pacing | § 7.8: single flight |
| 8 | The Admin retry would get slower | § 7.8: no pause with `ignoreBackoff` |
| 9 | "Finish anyway" now leads to not finished | § 8: warning copy |
| 10 | The status rule order was unstated | § 7.6: order pinned |
| 11 | The program sees no comments for a few minutes after step 2 opens | § 7.3: accepted and documented, 60 s sweep |
| 12 | Release refusals pile up at the close | § 7.3: counted and logged |

The tests that pin the removed behaviors are listed for rewrite in `tasks.md`. Server: `assessment-ends.service.spec.ts`, `assessment-validations.service.spec.ts:629-682`, `assessment-rules.spec.ts`; e2e: `assessment-ends`, `assessment-concurrency`, `assessment-releases`, `assessment-admin-acting:69-130`, `assessment-clock`. Client: `review-view.spec.ts:464,483,533,536,903`. The round-2 pins and `openapi.e2e-spec.ts:427-471` keep passing.

**Budget (tripwire):**

| Item | Estimate |
|---|---|
| Tasks | 12 |
| LOC | ≈ 5,500: production ≈ 1,900; tests ≈ 3,600 (rewriting the tests that pin the removed behaviors adds ≈ 500), from the gates of requirements § 7 (FR-6 table, close concurrency on MySQL, release simulation, role × route e2e, status consumer pins, client specs, round-2 non-regression) |
| Review rounds | ≈ 24: two per task, because the close, migration, status and Lead-scope tasks are cross-cutting |

Derived from the superseded spec's actuals: 5,371 LOC, 18 verdicts for 9 tasks.

## 11. Premise Ledger

Verified 16 · UNVERIFIED 2 (High 0, Low 2).

**Blast-radius triggers:**
- `live-path`: Finish and the close reach `applyEnd`.
- `shared-state`: `result_assessments`, `timeline_results` and the status table are read by many sites.
- `consumer`: `assessedBy` shape, `QaStatus` values and the `end_reason` enum.

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | An ended assessment must have `finished_by` (CHECK) | existence | `server/src/database/drizzle/schema/result-assessments.ts:75-78` | e242ab9 | DD-2 unnecessary (Low) | — |
| P-2 | Audit `actor_id` is NOT NULL, and the release ack's audit actor is `finished_by` (it logs `no_actor` when null) | consumer | `assessment-audit-events.ts:47-49`; `server/src/assessment/release.service.ts:363-380` | e242ab9 | DD-2 changes (High) | — |
| P-3 | Round-1 writes need assessment `pending` and the step in progress. A finished assessment answers 409 `ASSESSMENT_FINISHED` | live-path | `assessment.service.ts:814-816`, `:1006-1008`, `:1036-1043`; `scope.ts:395-428` | e242ab9 | § 7.1 changes (High) | — |
| P-4 | `findCommentedFieldKeys` excludes withdrawn but not deleted comments; `findLiveCommentedFieldKeys` excludes both | data-env | `assessment.store.ts:1414-1429`, `:1431-1446` | e242ab9 | `unreviewedKeys` picks the other reader (Low) | — |
| P-5 | The program (SP) view never selects assessor identity | consumer | `server/src/sp-view/sp-thread.ts:2-4`; `sp-view.store.ts:2-3` | e242ab9 | FR-6 "with its author" would hold; it is corrected to "without author" (DD-10) | — |
| P-6 | `assessedBy` is one `Person \| null`, read by worklist rows, the view, Results meta, Overview and the Review header | consumer | `worklist.store.ts:646-648`; `worklist.service.ts:569-576`; `assessment.service.ts:3022-3035`; `client/src/app/core/api/assessment.models.ts:142`, `:370`; `results.mapper.ts:20,26`; `overview-live.ts:45,111`; `review.mapper.ts:850-880`; `review-aside.html:62-69` | e242ab9 | Contract change scope (High) | — |
| P-7 | Step state comes from `viewTimeline`: a closed step is `LOCKED` for date edits, and a timeline with no load reads `upcoming` | location | `timeline-view.ts:68-88`; `timeline-rules.ts:704-760`; `loads.store.ts:1000-1020` (due-timeline query template) | e242ab9 | FR-7 "date moved" needs code (Low) | — |
| P-8 | An Admin acting as a reviewer writes whatever the step state, while the assessment is `pending` | live-path | `scope.ts:56-60`, `:92-113`, `:393-395`, `:420-425` | e242ab9 | FR-10a needs a new path (High) | — |
| P-9 | `drizzle-kit migrate` applies a migration iff its `when` > the newest applied `created_at`. qatest's newest is the superseded 0019 (`when` 1796667429621), whose audit rows hold `flag_set`/`first_end`/`validate_first` (the 2026-12-09 walk) | data-env | `node_modules/drizzle-orm/mysql-core/dialect.js:39-45` (drizzle-orm 0.45.3); journal on `feat/round-one-second-assessment` `e3361d6`; `docs/specs/changes/round-one-second-assessment/execution.md` (G-1 walk) | e242ab9 | DD-9 changes, and a `when` ≤ that value is silently skipped on qatest (High) | — |
| P-10 | `ReleaseSweeper` shape, `dispatch` rounds without a pause, and `WORST_CASE_SEND_MS` < lease | location | `release-sweeper.ts:33-110`; `release.service.ts:80-87`, `:140-190`, `:300-309` | e242ab9 | § 7.3 / § 7.8 shape (Low) | — |
| P-11 | No marker per timeline step exists: `timeline_steps` has no status, and `timeline_loads` records loads only | existence | `timeline-steps.ts:52-81`; `timeline-loads.ts:227-284`; `timeline-audit-events.ts:14-21` | e242ab9 | `timeline_step_jobs` unnecessary (Low) | — |
| P-12 | The assessors to email can be listed from the timeline's assigned people plus their type and program scope | data-env | UNVERIFIED — confirm at source before relying on it | — | The FR-13 recipient query changes (Low) | Reminder task, first step |
| P-13 | `EmailClient.send` never throws, returns `disabled` when email is off, and is not exported | location | `server/src/notifications/email.client.ts:12-27`, `:50-96`; `notifications.module.ts:15-16` | e242ab9 | § 7.4 wiring (Low) | — |
| P-14 | Every consumer of the QA status vocabulary is the list in the 2026-12-10 scout report § 8 (server: `qa-status.ts`, `worklist.store.ts:416-440,576,585,676-690`, `worklist.service.ts:138-193,418-510`, DTOs/models, `sp-view.service.ts:272,281-283,438`; client: `assessment.models.ts:13-28`, `results/qa-status.ts:8-49`, `results.mapper.ts:36-37`, `results-view.ts:17,42,271-275`, `results-table.ts:27,57,73-74,199`, `overview-live.ts:82-87,212,241-263`, `overview-view.ts:82-115,506,513,638`, `ov-cycle-hero.ts:148`, `sp-format.ts:8-34`, `review.mapper.ts:37,393-397,847,863`). Command: `grep -rn "QA_STATUSES\|QaStatus\|statusOf\|statusSqlCase" server/src client/src` | consumer | that grep, as run by the scout at e242ab9 | e242ab9 | A site keeps the old value set (High) | — |
| P-15 | The round-2 load skips any other round-1 membership in the timeline as `ALREADY_IN_THIS_TIMELINE`, and the load is manual | live-path | `server/src/ingestion/load-rules.ts:151-211`; `loads.controller.ts:158-191` | e242ab9 | DD-7 shape (High) | — |
| P-17 | Step 2 (programs) is still round 1, so a load during step 2 adds round-1 memberships | live-path | `server/src/admin-config/timelines/default-steps.ts:22-25`; `server/src/ingestion/load-rules.ts:43-62`; `loads.service.ts:318` | e242ab9 | § 7.3 marker as a filter would be correct (Low) | — |
| P-18 | Production runs one API instance, so the in-process single flight paces every dispatch | data-env | UNVERIFIED — confirm at source before relying on it | — | Two instances each pace on their own, doubling the rate (Low) | Cris (PM2 config in PROD), before PROD |
| P-16 | The round-2 core-only sites: server `assessment.service.ts:484-494`, `:620-626`, `:890-915`, `:1796-1799`, `:2018-2023`, `:2622-2626`; `round-two-rules.ts:21-24`, `:142-160`; `assessment-view.ts:418-419`, `:700-703`. Client `review.mapper.ts:405-410`, `:897`, `:933`, `:991`; `review-store.ts:370-387`; `field-state.ts:142-155`; `review-view.ts:426` | shared-state | scout report § 7, at e242ab9 | e242ab9 | A site stays core-only for an `all`-scope Lead (High) | — |
