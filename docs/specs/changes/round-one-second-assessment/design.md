# An optional second assessment in round 1 — Design

## 1. Document Control

| Spec path | Requirements | Status | Last updated |
|---|---|---|---|
| docs/specs/changes/round-one-second-assessment | `requirements.md` (Phase 1 approved by Santi 2026-12-07: "1"; amended by judgment round 1) | Approved — Santi, 2026-12-07 · JUDGMENT: APPROVED (round 1) | 2026-12-07 |

| Field | Value |
|---|---|
| Depth | Full (re-checked in § 10 budget) |
| Skills | Backend: `nestjs`, `nestjs-data`, `nestjs-testing` (project conventions in `server/src/assessment/AGENTS.md` lead). Frontend: `angular-developer`, `impeccable-bridge` (small addition inside existing screens) |
| Extends | `assessment/step-1-assessment` design 5 (one row per membership and step), 7.5 (lock order, `applyEnd`) · `ingestion--timeline-sync` (archived) membership expiry |
| Judgment | Round 1: S-1, S-2, S-3, W-1, W-2 fixed; W-3..W-6 and single-judge items folded in (`judgment.md`) |

## 2. Executive Summary

No new table and no new assessment status. `result_assessments` gains **five columns**: the flag, and who / when / as-admin / with-what-outcome made the **first end**. A marked round-1 assessment with a first end stays `pending` (QA status stays Pending, the release outbox is untouched). `applyEnd` gets one branch in front: round 1 + flag + no first end → record the first end and return. After a first end there is **no automatic end**; only the second reviewer's Finish / Validate first, or the Admin's release with one assessment, makes the final end. The first-end reviewer cannot write (withdraw and delete included) until the final end. A later load never expires a membership that waits for its second assessment. "Assessed by" keeps its meaning (final finisher) and gains `firstAssessedBy`.

## 3. Architecture Overview

Inside `AssessmentModule` (`server/src/assessment/`), plus one guard in `IngestionModule`.

| Point | Today | After |
|---|---|---|
| Membership read (`held`) | `MembershipRecord.assessment` = id, status, version… | Also `furtherAssessment`, `firstEndedBy` for the round-1 assessment (S-1) |
| `lockAssessment` (`buildAssessmentLock`) | id, status, version, membershipEnded | Also the five new columns |
| `lockForWrite` | 409 `ASSESSMENT_FINISHED` when not `pending` | Plus: caller = first-end reviewer → 409 `ASSESSMENT_SECOND_REVIEWER_REQUIRED`; `held` saw no first end but the lock does, on an end attempt → 409 `ASSESSMENT_FIRST_END_TAKEN` |
| Withdraw (own lock path) | Round 1 allowed after the end (OQ-8) | Plus: marked, first-ended, still `pending`, caller = first-end reviewer → 409 `ASSESSMENT_SECOND_REVIEWER_REQUIRED` (W-1) |
| `validateAt` auto-end | All core green, no comment → end | Skipped when a first end exists (W-2) |
| `applyEnd` | Ends, queues release, comments visible | Round 1 + flag + no first end → **first end** branch; optional finisher override for the Admin release |
| Load expiry (`endMemberships … 'timeline_closed'`) | Ends every expired membership | The UPDATE skips memberships whose round-1 assessment is first-ended and `pending` (FR-11) |

## 4. Extended Directory Structure

```
server/
  drizzle/0019_round_one_second_assessment.sql            (new)
  drizzle/rollback/0019_round_one_second_assessment.down.sql (new; drops CHECK, FK, then columns; enum values)
  drizzle/meta/_journal.json, drizzle/meta/0019_snapshot.json (generated)
  src/database/drizzle/schema/result-assessments.ts       (5 columns, 1 CHECK, 1 FK)
  src/database/drizzle/schema/assessment-audit-events.ts  (4 actions)
  src/assessment/
    assessment.controller.ts      (3 routes)
    assessment.service.ts         (setFlagAt, validateFirstAt, releaseSingleAt; lockForWrite, withdrawAt, validateAt, applyEnd)
    assessment.store.ts           (membership select + MembershipRecord.assessment; buildAssessmentLock; setFlag; recordFirstEnd; view select)
    assessment-rules.ts           (pure: firstEndApplies, autoEndAllowed)
    assessment.errors.ts          (5 new error classes)
    assessment-view.ts, models/assessment.model.ts, models/worklist.model.ts
    worklist.store.ts             (select + second users join)
  src/ingestion/loads.store.ts    (endMemberships: NOT EXISTS guard)
  test/second-assessment.e2e-spec.ts                      (new)
client/src/app/
  core/api/assessment.models.ts, core/api/assessment-api.ts      (fields, 3 calls, 5 error codes)
  pages/workspace/review/  review-store.ts, review.mapper.ts, review-model.ts, review-view.html,
                           review-second-assessment.ts (new), review-footer.*,
                           review.round2-fixture.ts, review.round2-judge-fixture.ts (new optional fields)
  pages/workspace/results/ results.mapper.ts, results-table.ts
  pages/workspace/overview/overview-live.ts                       (Assessed by list)
```

## 5. Data Model

Migration `0019_round_one_second_assessment` on `result_assessments` (renumbered from 0018 on 2026-12-07: staging took 0018 for `0018_ai_usage_role_key`):

| Column | Type | Default | Meaning |
|---|---|---|---|
| `further_assessment` | boolean NOT NULL | false | FR-1 flag |
| `first_ended_by` | int unsigned NULL, FK `users.id` | NULL | First-end reviewer (FR-2) |
| `first_ended_at` | datetime NULL | NULL | First-end time (Rome clock, whole second) |
| `first_ended_as_admin` | boolean NOT NULL | false | First-end reviewer was a QA Admin acting as Assessor |
| `first_end_outcome` | enum(`quality_assessed`,`returned`) NULL | NULL | Outcome of the end rules at the first end (S-3) |

- New CHECK `chk_result_assessments_first_end`: `first_ended_by`, `first_ended_at`, `first_end_outcome` all NULL or all set.
- Existing `chk_result_assessments_finished` unchanged: a first-ended row is still `pending` with `finished_*` NULL; after the final end both sets are filled.
- Existing rows: defaults = "unmarked, no first end" → behaviour identical (NFR-2).
- `assessment_audit_events.action` enum gains `flag_set`, `flag_clear`, `first_end`, `validate_first`. The final end keeps `end_quality_assessed` / `end_returned` (one end row per end). `validate_first` is an extra row before it; the Admin release writes `flag_clear` + the end row, both with the Admin as actor.
- Rollback (`rollback/0019_….down.sql`, repo naming): drop the CHECK, the FK, the five columns, then the four enum values; valid only while no row uses them (stated in the script).
- Indexes: none (every read is by assessment id or membership).

## 6. API Design

Under `/api/v1`, same guards, acting-role header, error envelope and `@Idempotent` pattern as `finish`.

| Method | Path | Roles (scope) | Request | Response | Errors |
|---|---|---|---|---|---|
| PUT | `timelines/:t/results/:r/assessment/further-assessment` | ASSESSOR or ADMIN acting as Assessor, write rights | `{ value: boolean }` (idempotent by value) | `AssessmentSummary` | 403 `ASSESSMENT_READ_ONLY` · 404 · 409 `ASSESSMENT_STEP_CLOSED` · 409 `ASSESSMENT_FINISHED` · 409 `ASSESSMENT_FLAG_ROUND_ONE_ONLY` · 409 `ASSESSMENT_FLAG_LOCKED` (first end recorded — checked **before** the first-end-reviewer check, so every non-admin caller gets this code) |
| POST | `timelines/:t/results/:r/assessment/validate-first` | Same, caller ≠ first-end reviewer | `{}` + idempotency key | `AssessmentSummary` (final end) | 403 · 404 · 409 `ASSESSMENT_STEP_CLOSED` · 409 `ASSESSMENT_FINISHED` · 409 `ASSESSMENT_NO_FIRST_END` · 409 `ASSESSMENT_SECOND_REVIEWER_REQUIRED` · 409 `ASSESSMENT_CORE_UNCOMMENTED` |
| POST | `timelines/:t/results/:r/assessment/release-single` | ADMIN (role, no acting role needed), any step state | `{}` + idempotency key | `AssessmentSummary` (final end, `assessedBy` = first-end reviewer) | 403 non-admin · 404 · 409 `ASSESSMENT_FINISHED` (assessment ended or membership ended) · 409 `ASSESSMENT_FLAG_ROUND_ONE_ONLY` · 409 `ASSESSMENT_NO_FIRST_END` · 409 `ASSESSMENT_CORE_UNCOMMENTED` |
| Existing writes (validations, comments, finish, withdraw, delete) | existing | existing | existing | `AssessmentSummary` gains `furtherAssessment`, `firstAssessedBy`, `firstEndOutcome`; a first end answers `status: 'pending'` with them set | adds 409 `ASSESSMENT_SECOND_REVIEWER_REQUIRED`, 409 `ASSESSMENT_FIRST_END_TAKEN` |
| GET assessment (view) | existing | existing | — | header gains `furtherAssessment`, `firstAssessedBy`, `firstEndOutcome`, `canValidateFirst`, `canSetFlag`, and the read-only reason `awaiting_second_reviewer` for the first-end reviewer (F-8) | — |
| GET worklist | existing | existing | — | row gains `furtherAssessment`, `firstAssessedBy`, `awaitingSecond` | — |

`assessedBy` keeps its meaning and shape (final finisher, `Person | null`); the worklist sort `assessedBy` keeps sorting by it (`worklist.store.ts:574`).

## 7. Backend Module Design

**Reads (S-1).** The membership statement that builds `MembershipRecord.assessment` (`assessment.store.ts:118-160`) selects `furtherAssessment` and `firstEndedById` for the round-1 assessment; round-2 `leadAssessment` / `tpbAssessment` do not need them. `context.held === null` means no assessment row yet, hence no first end. `buildAssessmentLock` selects the five columns.

**Write flow, round 1** (validate, comment, finish, delete through `lockForWrite`):

1. Under the lock, after the FR-16 check: (a) `firstEndedBy === user.id` → `SecondReviewerRequiredError` (skipped when the caller passes `{ firstEndCheck: 'flag' }`, see Flag); (b) `held.firstEndedById` was null, the locked row has one, and the request is an end attempt by **Finish or a validation** the rules would end → `FirstEndTakenError` (FR-6). (b) never applies to `validateFirstAt`, whose purpose is the second-reviewer path (NEW-4). Plain writes by another user proceed as second-reviewer work.
2. `validateAt`: the auto-end is evaluated only when `autoEndAllowed(round, firstEndedBy)` — false once a first end exists (W-2).
3. `applyEnd(outcome)`: first line `firstEndApplies(round, furtherAssessment, firstEndedBy)` → `recordFirstEnd` (conditional UPDATE `WHERE id = ? AND status = 'pending' AND first_ended_by IS NULL`, sets the four first-end values incl. `first_end_outcome = outcome`; 0 rows → `FirstEndTakenError`), audit `first_end`, return `status: 'pending'` + `firstAssessedBy` + `firstEndOutcome`. Otherwise today's body.

**Withdraw (W-1).** `withdrawAt` keeps its own lock path (`assessment.service.ts:2346-2366`); after locking the assessment it adds: round 1 ∧ `firstEndedBy === user.id` ∧ status `pending` → `SecondReviewerRequiredError`. After the final end OQ-8 applies unchanged.

**Flag.** `setFlagAt`: round 1 only, `lockForWrite(…, { firstEndCheck: 'flag' })` so check 1(a) is skipped, then `firstEndedBy` set → `FlagLockedError` for every caller (J-4, NEW-3); same value → no-op without audit; else update + `flag_set` / `flag_clear`.

**Validate first.** `validateFirstAt`: `lockForWrite`, require a first end (`NoFirstEndError`), caller ≠ first-end reviewer (1a), `endOnFinish` on current state (uncommented grey core → 409), audit `validate_first`, `applyEnd` (final because a first end exists).

**Admin release with one assessment (S-2).** `releaseSingleAt` builds its **own minimal context** — the membership read (`resolveMembership`), the user and the request clock — and never calls `writeDecision`, `resolveWrite` or `lockForWrite`, which make an ADMIN without acting role read-only (P-14, NEW-2). `applyEnd` and `endAssessment` gain an optional finisher `{ id, asAdmin }` used for `finished_by`, `finished_as_admin` and the returned `assessedBy`; the audit row keeps `user.id`. One transaction, same lock order as `lockForWrite` and the release ack (`release.service.ts:332-342`): timeline `FOR SHARE`, then the assessment `FOR UPDATE`. Checks under the lock: caller holds the ADMIN role (no acting role required — admin/acts-as-reviewer reads stay as they are; this is the only admin write without acting role); membership round 1 (else `FlagRoundOneOnlyError`); status ≠ `pending` → `AssessmentFinishedError`; `membershipEnded` → `AssessmentFinishedError` **unless** its end reason is `timeline_closed` and the assessment is first-ended and `pending` (repair path for the expiry race, NEW-1; P-18); no first end → `NoFirstEndError`. No step-window check (step 1 may be closed). Then clear the flag, audit `flag_clear` (actor admin), compute `endOnFinish` on current state, and call `applyEnd` with a **finisher override** `{ id: firstEndedBy, asAdmin: firstEndedAsAdmin }`: `finished_by` / `finished_as_admin` and the returned `assessedBy` are the first-end reviewer; the end audit row's actor stays the admin. The release ack's `release_sent` audit uses `finishedBy` (`release.service.ts:364-374`), so it names the first-end reviewer — accepted (W-5): the admin's action is already in `flag_clear` and the end row.

**Expiry guard (FR-11, S-2).** `loads.store.ts` `endMemberships(ids, now, 'timeline_closed')` adds `AND NOT EXISTS (round-1 assessment of the membership with first_ended_by IS NOT NULL AND status = 'pending')` to its UPDATE, **only when `reason = 'timeline_closed'`** (the `released_qaed` / `returned` callers keep today's statement). `endExpired` takes no parent lock (`loads.unit-of-work.ts:305-306, 469-482`), so a first end committing at the same moment as the expiry UPDATE can still slip through (NEW-1, both re-judges): that window is **accepted** and covered by the Admin release's `timeline_closed` repair path above, with a concurrency test that forces the interleaving and proves the repair. The `ended` count reflects only updated rows.

**Errors.** Five new classes in `assessment.errors.ts`, all 409: `ASSESSMENT_FLAG_ROUND_ONE_ONLY`, `ASSESSMENT_FLAG_LOCKED`, `ASSESSMENT_SECOND_REVIEWER_REQUIRED`, `ASSESSMENT_NO_FIRST_END`, `ASSESSMENT_FIRST_END_TAKEN`; mirrored in the client `ASSESSMENT_ERROR`.

**Read side.** View and worklist select the new columns and join `users` a second time (alias) for the first-end nickname. `canValidateFirst` = writable ∧ first end ∧ caller ≠ first-end reviewer; `canSetFlag` = writable ∧ round 1 ∧ no first end. The round-2 view embeds no round-1 assessment, only the link `previousMembershipId`; the FR-8 hand-off read follows it to the round-1 view, which carries `firstAssessedBy` from T-2 (amended Santi 2026-12-07 at T-2: no new server read); round-1 thread comments already carry their own author (P-6).

**AI usage.** The AI `record` route never goes through `lockForWrite` (P-11): a first-end reviewer can still log AI usage — accepted, out of scope (requirements § 4).

**Privacy / logs:** existing request-log pattern; no nickname or value logged (NFR-3).

## 8. Frontend / UX Component Architecture

Existing **Review**, **Results** and **Overview** screens; no new tokens.

| Piece | Where | Behaviour |
|---|---|---|
| Further assessment toggle | Review header (`review-view.html`), QA kit `qa-switch` + label (no spartan switch exists; amended Santi 2026-12-07) | Shown when `canSetFlag`; after a first end shown as a read-only tag |
| Second-assessment banner | new `review-second-assessment.ts` above the fields | "First assessment by {A} ({outcome label}). This result is waiting for a second assessment." Second reviewer: **Validate first assessment** + hint "Validate it as it stands, or change fields, add comments and use Finish assessment." First-end reviewer: no second-assessment banner, only the read-only reason `awaiting_second_reviewer`, no actions (amended Santi 2026-12-07 at the T-9 UI check) |
| Footer | `review-footer.*` | Finish follows the view's write rights |
| Finish / auto-end answer | `review-store.ts` (today Finish is treated as locking, `review-store.ts:910`) | Read `status`: `pending` with `firstAssessedBy` = first end, not locked; refresh the view |
| Results | `results-table.ts`, `results.mapper.ts` | Tags "Further assessment" / "Awaiting 2nd assessment" (Awaiting shows alone, in place of Further; amended Santi 2026-12-07); Assessed by = `[firstAssessedBy, assessedBy]` de-duplicated; first only → "{A} (first assessment)" |
| Overview | `overview-live.ts` | Same Assessed-by rule where it shows it |
| Admin action | Results row (admin only, `awaitingSecond`) | "Release with one assessment", QA kit `qa-dialog` confirm (no spartan alert-dialog exists; amended Santi 2026-12-07) |
| Errors | `ASSESSMENT_ERROR` + existing message catalog | One message per new 409 code |

Accessibility: switch with accessible name, banner `role="status"`, keyboard reachable; 360 px: banner stacks above fields.

## 9. Shared Contracts or Package Extensions

`AssessmentSummary`, view header, worklist row: additive fields (`furtherAssessment`, `firstAssessedBy`, `firstEndOutcome`, `awaitingSecond`, `canValidateFirst`, `canSetFlag`), typed **optional** on the client so the **new client keeps working against an old server**. An **old client against the new server** only meets the new behaviour on marked results — which it cannot create (no toggle) — so no first end reaches it; deploy order server → client is still recommended (J-8).

## 10. Design Decisions

| ID | Issue | Decision | Alternatives rejected | Consequence | FR |
|---|---|---|---|---|---|
| DD-1 | Where to store the second assessment | Same `result_assessments` row; first-end columns | Row per assessor (needs merge rules); join table like legacy `assessed_by_*` (max 2 reviewers) | One migration | FR-2, FR-3 |
| DD-2 | First end as a status? | Keep `status = 'pending'` | New status (every consumer of the enum must be walked) | QA status Pending for free; release untouched | FR-2 |
| DD-3 | Block the first-end reviewer | Under the lock, in `lockForWrite` and `withdrawAt` | Controller check (stale read) | Every write path covered | FR-3 |
| DD-4 | Concurrent first ends | `held.firstEndedById` vs locked row + conditional UPDATE | Treat the loser as second reviewer silently | Loser gets 409 and reloads | FR-6 |
| DD-5 | Assessed by shape | Keep `assessedBy` + additive `firstAssessedBy` | Array (breaks 8 client consumers and the sort) | Client builds the list | FR-8 |
| DD-6 | Nobody does the second check | Admin route, outcome on current state, finisher override = first-end reviewer, admin in audit | Release at step close (no such job, P-12) | Admin action needed | FR-7 |
| DD-7 | Validate first = Finish? | Separate route + `validate_first` audit row | Reuse Finish (agreement indistinguishable) | Visible in audit / future export | FR-4 |
| DD-8 | Auto-end in the second review | Off after a first end | Keep it (a non-core tick would end silently — W-2) | Second reviewer always ends explicitly | FR-5 |
| DD-9 | Expiry of a waiting membership | `NOT EXISTS` guard in the expiry UPDATE | Release automatically on expiry (decides for the business) | Waiting results stay in QA until a final end | FR-11 |
| DD-10 | Store the first outcome | `first_end_outcome` column | Recompute on read (FR-2 says recorded; a later change by B would rewrite history) | Banner shows A's outcome | FR-2 |

**Step 2.3 reversion challenge.** Two DDs take behaviour away, each challenged with "what does removing this break?":
- DD-3/W-1 narrows OQ-8 (round-1 withdraw after the end) for the first-end reviewer between first and final end only → breaks nothing for unmarked results; after the final end OQ-8 applies; existing withdraw tests stay green (NFR-2). Addressed.
- DD-8 removes the auto-end after a first end → for unmarked results the auto-end path is unchanged (`autoEndAllowed` true when no first end); breaks nothing. Addressed.

**Budget (tripwire):** re-baselined by Santi 2026-12-07: at the T-8 tripwire to ~4,000 LOC / 20 rounds, then at the T-4 tripwire to 9 tasks · ~6,500 LOC added · 26 review rounds (tests ran ~2.5× plan: exact-shape suites, in-memory fakes, SQL-level specs standing in for MySQL). Original plan: 9 tasks · ~1,200 LOC (server ~520 prod + ~400 tests: rules unit, service per write path, concurrency, e2e outbox count, expiry guard, log spy; client ~170 prod + ~110 tests) · 14 review rounds (≈1.5 per task). Task IDs are assigned in `tasks.md`; the owners named "T-n" below refer to those tasks.

## 11. Premise Ledger

Verified 18 · UNVERIFIED 0 (P-18 settled in T-3, 2026-12-07).
Blast-radius triggers: `live-path` (user actions Finish, validate, withdraw, Admin release) · `shared-state` (`applyEnd`, `lockForWrite`, `held`, the expiry UPDATE are shared) · `consumer` (response shapes, the stored table).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | One assessment row per membership and step; finisher in `finished_by`, CHECK ties it to `status` | existence | `server/src/database/drizzle/schema/result-assessments.ts:33-80` | 026d883 | DD-1/DD-2 change (High) | — |
| P-2 | Validate, finish, comment, decide, delete lock via `lockForWrite`; withdraw has its own lock and allows round-1 withdraws after the end | live-path | `grep -n "lockForWrite(" server/src/assessment/assessment.service.ts` → 534, 843, 1318, 1548, 1829, 2073, 2527, def 971; withdraw `assessment.service.ts:2346-2366` ("No `status` check for round 1 on purpose (OQ-8)") | 026d883 | DD-3 placement (Low) | — |
| P-3 | Every end goes through `applyEnd`, which queues the release and, in round 1, makes comments visible | shared-state | `assessment.service.ts:1025-1081`; `grep -n "applyEnd(" assessment.service.ts` → 641, 880, 907, 931, 1025 (def), 1408, 2228, 2641 | 026d883 | First-end branch misses a path (High) | — |
| P-4 | Round 1 reaches `applyEnd` only at 641 (`validateAt`) and 931 (`finishAt` round-1 tail); 880 / 907 (round-2 finish), 1408 (`ppuDecideAt`), 2228 (`decideAt`), 2641 (`deleteAt`, round-2 delete) are round 2; the guard is `round === 1`, not the call site | shared-state | same grep; enclosing methods read at each line (judge B, J-7) | 026d883 | Round-2 regression (High) | — |
| P-5 | Round-1 auto-end is `endAfterValidation` + no-comment check in `validateAt` | live-path | `assessment.service.ts:615-648`, `assessment-rules.ts:34-42` | 026d883 | DD-8 placement (Low) | — |
| P-6 | Round-1 thread rows carry each comment's own author | data-env | `assessment.store.ts:829-830` (`authorId`, `authorNickname`) | 026d883 | FR-10 work (Low) | — |
| P-7 | Audit action is a MySQL enum | data-env | `schema/assessment-audit-events.ts:16-33, 50` | 026d883 | No enum migration (Low) | — |
| P-8 | Last migration 0017; rollbacks are `rollback/<n>_<name>.down.sql`; journal + snapshots in `drizzle/meta` | data-env | `ls server/drizzle` / `ls server/drizzle/rollback` → `0017_cycle_reporting_phase.down.sql` / `ls server/drizzle/meta` → `0017_snapshot.json _journal.json` | 026d883 | Renumber (Low) | — |
| P-9 | Consumers of `assessedBy` / `finished_by`: 17 non-spec files (9 server, 8 client) | consumer | `grep -rln -i "assessedBy\|assessed_by\|finishedBy\|finished_by" server/src client/src --include=*.ts \| grep -v "\.spec\.ts"` → 17 | 026d883 | DD-5 additive keeps them (Low) | — |
| P-10 | Client error codes live in `ASSESSMENT_ERROR` | consumer | `client/src/app/core/api/assessment.models.ts:509-530` | 026d883 | Unmapped codes (Low) | — |
| P-11 | The AI `record` route never calls `lockForWrite` and checks no `pending` state | other | `server/src/assessment/ai-suggestions.service.ts:121-180` (`resolveForAi` → `usage.record`) — both judges | 026d883 | A first-end reviewer's AI events would be blocked (Low) | — |
| P-12 | No scheduled job ends pending assessments | existence | `grep -rn "@Cron\|@Interval\|setInterval\|ScheduleModule" server/src` (non-spec) → release sweeper, reporting-state sweeper, load heartbeat only — both judges | 026d883 | DD-6 could reuse it (Low) | — |
| P-13 | `held` comes from `MembershipRecord.assessment`, built by the membership statement, without first-end data today | shared-state | `assessment.service.ts:290-303` (`heldAt`), `assessment.store.ts:118-160` | 026d883 | DD-4 has nothing to compare (High) | — |
| P-14 | An ADMIN with no acting role is read-only in `writeDecision`; `applyEnd` derives `assessedBy` / `asAdmin` from the caller | other | `assessment.service.ts:1035, 1078` (`actsAsAdmin(context.access)`, `reviewerAuthor(user.id…)`) | 026d883 | Override parameter needed elsewhere (High) | — |
| P-15 | A later load ends expired memberships of other timelines as `timeline_closed` through `endMemberships`, without a parent lock | shared-state | `server/src/ingestion/loads.unit-of-work.ts:305-306, 469-482`; caller `load-runner.ts:343` | 026d883 | FR-11 needs another guard site (High) | — |
| P-16 | The release ack audits `release_sent` with `actorId = finishedBy` and locks timeline `FOR SHARE` then assessment | data-env | `server/src/assessment/release.service.ts:332-342, 364-374` | 026d883 | W-5 wording / lock order (Low) | — |
| P-17 | The worklist sorts by `assessedBy` (final finisher) | consumer | `server/src/assessment/worklist.store.ts:574` | 026d883 | Sort semantics change (Low) | — |
| P-18 | The release ack's membership end (`released_qaed` / `returned`) is a no-op on a membership already ended `timeline_closed`, so the repair path releases without an error | other | `server/src/ingestion/loads.store.ts:855-910` (`endAsReturned` / `endAsReleasedQaed`: `WHERE id = ? [AND entry_round = 1] AND ended_at IS NULL`, 0 rows → `already_ended`, never throws); `release.service.ts:354-358` (records `endNotes` only) | T-3 (2026-12-07) | The repair path needs its own ack handling (Low) | settled in T-3 |
