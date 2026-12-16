# Reopen step 1 after the close (F-060) — Tasks

| Field | Value |
|---|---|
| Spec path | docs/specs/changes/reopen-step-one |
| Status | Approved — Santi, 2026-12-11 (Phase 3 "1") · PR strategy: 3 PRs (T-2..T-4 · T-5..T-8 · T-9..T-10) |
| Requirements / Design | `requirements.md` (FR-1..FR-9, NFR-1..NFR-7, approved with the judgment amendments) · `design.md` (JUDGMENT: APPROVED ✅, `judgment.md`) |
| Budget (design § 10.1) | 12 code tasks (T-11, T-12 added 2026-12-15) + 2 human gates · ≈ 4,600 production LOC + ≈ 7,300 test LOC · ≈ 20 review rounds (LOC raised again by Santi on 2026-12-14 night after T-10's server part, was 4,000 / 6,500, to cover T-9 and T-10's client part; raised by Santi on 2026-12-14 before T-6, was 3,000 / 5,000 / 16; LOC first raised on 2026-12-11 after the T-4 tripwire, was 1,230 / 1,800). This is the tripwire for `/akili-execute` |
| Branch | `feat/reopen-step-one`, from `origin/staging`. Not `fix/open-in-reporting-ipsr`: that branch carries other work |
| Migration number | The next free number when T-2 starts. `0020` is used by `fix/open-in-reporting-ipsr`; if that branch is not on `staging` yet, coordinate the number with it |
| Verification | server `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot` · HTTP `cd server && pnpm test:e2e --reporter=dot` · client `cd client && npx ng build && npx ng test --watch=false` (`AGENTS.md` § Verification commands) |
| Baseline failures | Recorded once at the start of T-2 (Windows CRLF baseline). Gate for every task: no new failing test beyond that list |
| MySQL | No local database in this org: the `*.mysql.spec.ts` suites skip locally; their run is the qatest deploy in G-2 |
| Ownership | `client/src/app/pages/workspace/cycle/step-drawer.ts` (T-9) and `pages/workspace/review/**` (T-10) are next to or inside Yeck's area (work split, 2026-12-10): tell Yeck before each starts |

## Dependency graph

```
G-1 (human: Reporting, MG, Cris) ─────────────┐
T-2 → T-3 → T-4 → T-5 → T-7 → T-8 → T-10      │
                         T-5 → T-6            │
                                T-8 → T-9     │
                          T-6 waits for G-1 ◄──┘
T-6, T-8, T-9, T-10 → G-2 (human: qatest deploy + walk)
T-8 → T-12 (Santi, 2026-12-15: reopen while step 2 is in progress) → G-2
```

**Order amendment (Santi, 2026-12-14):** T-7 and T-8 run now, before T-6 and before G-1 (G-1 still waits for the Reporting TEST checks P-14a and P-22). T-7 depends on T-5 (was T-6); T-8 depends on T-7. **Rule: the branch is not merged to `dev` until T-6 is done.** Without T-6, a reopen would work in qatest but nothing would lock the moved-back results again in Reporting.

T-2…T-8 and T-10's server part touch `server/src/assessment` and `server/src/database`, a shared boundary, so they run serially. T-9 (client) may run beside T-10 once T-8 has fixed the contract.

---

## G-1: Settle the open premises with Reporting, Mariagiulia and Cris (human gate)
- **Status:** [~] — P-14a and P-22 settled on Reporting TEST (Santi, 2026-12-14; `design.md` § 11); P-14b settled (Reporting team, 2026-12-11). **Santi, 2026-12-14: T-6 proceeds now.** Q-2, N-2 (Reporting), P-15 (Mariagiulia) and P-16 (Cris) are still owed: all Low, not blocking T-6, due before G-2.
- **Size:** S
- **Depends on:** none (start now; T-6 waits for P-14a and P-22 only)
- **Requirements:** FR-5 (Re-lock), FR-3 (Quality Assessed already in Reporting), FR-4 (Release in flight, `qaed`), FR-3 (Admin ended after close); Q-1, Q-2, Q-3, Q-4
- **Design refs:** design.md § 11 P-14a, P-14b, P-15, P-16; `judgment.md` N-2
- **Scope:** no code. Santi asks and records the answers in `design.md` § 11 (each row becomes verified, or goes to the Pivot Protocol):
  - **Reporting team:**
    - P-14a: does intake take back a result whose `not_qaed` release was accepted? Try one on Reporting TEST. **Verified on Reporting TEST (Santi, 2026-12-14): result 12688 → `taken`, `changed: true`.**
    - P-14b: is a `qaed` release final? **Answered yes (Reporting team via Santi, 2026-12-11).**
    - Q-2: what does intake answer for an unsubmitted result?
    - N-2: what happens to a second release for a result already Quality Assessed?
    - P-22 (added 2026-12-11, option A'): does intake on a result Reporting still holds In QA answer `taken` and change nothing? Try one on Reporting TEST. **Verified on Reporting TEST (Santi, 2026-12-14): result 11598 → `taken`, `changed: false`, prtest unchanged.**
  - **Mariagiulia:** P-15 (Admin ends go back; sign-offs stay).
  - **Cris:** P-16 (`TZ` of every QA server process).
- **Tests:** none.
- **Verification:** each of P-14a, P-14b, P-15, P-16, P-22 reads verified with a source (a Reporting TEST response quoted with result id and date, or a named person and date), or a Pivot is opened.
- **Falsifier:** Reporting answers `not_taken` for a `not_qaed` result → P-14a is refuted and the Pivot to cancel-only (proposal option B + C) opens before T-6.
- **Red run:** n/a (no test gate).
- **Disqualifier:** an answer from memory or from a document, not from Reporting TEST or the named owner; a TEST call on a result that was never released.
- **Consumers:** none (no shared symbol changed).
- **Review:** skip-eligible — must prove at execute time that only `design.md` § 11 rows changed.
- **Done when:** the five rows are settled in `design.md` and each answer has its source and date.
- **Skills:** none

## T-2: Add the reopen schema and migration (release states, live key, re-lock outbox, reopen record)
- **Status:** [x]
- **Size:** M
- **Depends on:** none
- **Requirements:** NFR-6; the data for FR-4, FR-5, FR-7, FR-8
- **Design refs:** design.md § 5 (order and down script), DD-7; P-5, P-13, P-17
- **Scope:**
  - Schema files:
    - `assessment-releases.ts`: `cancelled`, `reopen_id`, `superseded_at`, `live_key`, the plain index, the swapped unique.
    - New `assessment-relocks.ts` and `timeline-reopens.ts`.
    - `timeline-audit-events.ts` + `reopen_step_one`; `assessment-audit-events.ts` + `reopen`.
  - `server/drizzle/00NN_reopen_step_one.sql`, in the seven-step order of § 5, with journal and snapshot generated.
  - `server/drizzle/rollback/00NN_reopen_step_one.down.sql`, in the reverse order, with the "safe only before the first reopen" header.
  - No service code.
  - Backend route: lead `nestjs-data` · tests `nestjs-testing`.
- **Tests:** `schema.spec.ts` gains a `committed migration 00NN` block, reading the committed SQL:
  - the plain index is created before the old unique is dropped;
  - `live_key` is NULL for `cancelled` and for `superseded_at` set;
  - two live releases for one assessment are rejected; a cancelled one plus a live one are accepted;
  - the audit enums hold the new values; the SQL file count and audit-action count are updated.
- **Verification:** the server command.
- **Falsifier:**
  - Move the `DROP INDEX uq_assessment_releases_assessment` above the plain index → the order assertion goes red.
  - Write `live_key` without the `superseded_at` clause → the superseded-row assertion goes red.
- **Red run:** predicted — greenfield artifact (observed in T-2, quoted in `execution.md`).
- **Disqualifier:** a spec that builds its own table instead of reading the committed SQL; a uniqueness test that never inserts two live rows.
- **Consumers:** `grep -rl "assessmentAuditActions\|timelineAuditActions" server/src server/test` → `schema.spec.ts` and the two schema files. `grep -rl "assessmentReleases\|insertRelease"` → 9 files: `assessment-end-core.service.spec.ts`, `assessment-round-two-end.service.spec.ts`, `assessment.service.ts`, `assessment.store.ts`, `release.store.ts`, `step-close.mysql.spec.ts`, `step-close.service.spec.ts`, `assessment-releases.ts`, `test/support/in-memory-assessment.ts`. All must still build and pass.
- **Review:** full — DDL on a shared table, plus a key swap.
- **Done when:** the server command is green, the down script lists the seven reverse steps of § 5, and the observed red is quoted.
- **Skills:** nestjs-data, nestjs-testing

## T-3: Add the pure reopen rules (eligibility, selection, Rome minute)
- **Status:** [x]
- **Size:** S
- **Depends on:** T-2
- **Requirements:**
  - FR-1: *Mistaken close* (BUT `BEFORE_TODAY`); *Step 2 already open* (renamed 2026-12-15 to *Step 2 closed or round 2 started*; see T-12) (AND every later step closed or in progress; AND round 2 started).
  - FR-3: *Admin ended after close*; *Not step-1 ends*; *Quality Assessed already in Reporting* (classification only).
- **Design refs:** design.md § 7 *step-reopen-rules*, *Selection*; DD-2, DD-3, DD-11; P-2, P-16, P-20
- **Scope:**
  - New `server/src/assessment/step-reopen-rules.ts`:
    - `reopenEligibility`;
    - `endedAfterClose`;
    - a classifier from one candidate row to `back` / `keptQaed` / `excluded`.
  - `timeline-rules.ts`: export the merged-state check with no rule change.
  - Backend route: lead existing design · tests `nestjs-testing` · `tdd`.
- **Tests:** `step-reopen-rules.spec.ts`, table-driven:
  - every step-1 state × step-2 state × round-2 state;
  - a new close one minute before now → `BEFORE_TODAY`;
  - an Admin end in the closing minute → excluded; one minute later → back;
  - an `ended_by_system` end → back;
  - a sent `qaed` → `keptQaed`; an unsent `qaed` → back;
  - an end with no flags before the close → excluded.
- **Verification:** the server command; the existing `timeline-rules.spec.ts` passes unchanged (NFR-7).
- **Falsifier:** change `> 0` to `>= 0` in `endedAfterClose` → the closing-minute row goes red.
- **Red run:** predicted — greenfield artifact (observed in T-3).
- **Disqualifier:** a time test that runs only in the machine's zone. The spec pins a non-Rome process zone (`TZ=America/Bogota`) for the minute rows.
- **Consumers:** `grep -rl "validateTimelineUpdate\|checkMergedState" server/src server/test` → must still build; `timeline-rules.spec.ts` unchanged.
- **Review:** checklist — pure functions, fully table-tested.
- **Done when:** the spec covers every row above, it is green, and the red is quoted.
- **Skills:** nestjs-testing, tdd

## T-4: Build the reopen transaction (service and store)
- **Status:** [x]
- **Size:** M
- **Depends on:** T-3
- **Requirements:**
  - FR-3: every scenario — *Returned* (BUT no validation or comment changed), *Not finished*, *Admin ended after close*, *Quality Assessed already in Reporting*, *Active in another timeline* (BUT the reopen must not fail), *Not step-1 ends* (BUT no intake queued).
  - FR-4: *Close a minute ago* (cancel; AND no intake).
  - FR-5: the re-lock row queued for a sent `not_qaed`.
  - FR-7: the close marker deleted.
  - FR-8: the reopen record, audit rows, `counts`.
  - FR-9: *Failure in the middle*.
  - FR-2: *Numbers changed* (counts recomputed under the lock).
  - NFR-1 (no result left ended among those going back), NFR-2 (the save's 5 s, measured in G-2).
- **Design refs:** design.md § 5 rows written, § 7 *StepReopenService*, *Selection*, *Guarded un-end*, *Releases*; DD-3, DD-4, DD-10, DD-11, DD-12; P-4, P-5, P-7, P-11, P-12
- **Scope:**
  - New `step-reopen.service.ts` and `step-reopen.store.ts` (+ unit of work), with the lock order of § 7 and batches of 200.
  - The guarded un-end uses a derived-table wrapper.
  - The reminder marker stays (Q-6).
  - The in-memory test support gains the reopen store.
  - No controller yet.
  - Backend route: lead `nestjs-data` · support `nestjs-feature` · tests `nestjs-testing`.
- **Tests:**
  - `step-reopen.service.spec.ts`, with a fake store and a timeline at 120 results (80 sent `not_qaed`, 30 pending, 10 not finished), plus one sent `qaed`, one active elsewhere, one KP and one old first-Finish. It asserts the `counts`, each row's writes, the comments hidden, no validation touched, the marker gone and the reminder kept.
  - A failure thrown after 50 results → nothing written.
  - `step-reopen.mysql.spec.ts` (skip-gated): the CHECK accepts the revert, the guarded un-end on a collision, and the derived-table UPDATE.
- **Verification:** the server command.
- **Falsifier:**
  - Leave `finished_at` or `ended_by_system` set in the revert → the MySQL CHECK `chk_result_assessments_finished` rejects it (MySQL spec). Amended 2026-12-11: the CHECK (0019:34) does not read `finished_as_admin`; dropping that reset is caught by the store spec's exact parameters.
  - Clear `visible_to_program_at` on every comment of the timeline instead of the assessment's → the fixture's second timeline row goes red.
- **Red run:** predicted — greenfield artifact (observed in T-4).
- **Disqualifier:** a fixture where every result is `returned` (selection by end kind untested); a "nothing written" test whose fake store has no transaction rollback.
- **Consumers:** P-11 readers `sp-view.store.ts:282,394,475` → `sp-view` specs must pass with hidden comments; `test/support/in-memory-assessment.ts`.
- **Review:** full — the main multi-table write under locks.
- **Done when:** the server command is green, the fixture covers every FR-3 scenario, and the red is quoted.
- **Skills:** nestjs-data, nestjs-feature, nestjs-testing

## T-5: Change the release path (late ack by outcome, claim waits for re-locks)
- **Status:** [x]
- **Size:** M
- **Depends on:** T-4
- **Requirements:**
  - FR-4: *Release in flight* (BUT never cancelled and released without a re-lock; AND a `qaed` is listed, no intake).
  - FR-5: a later release waits for its re-lock.
  - FR-7: *Second close* (BUT no cancelled release sent).
  - NFR-1.
  - `judgment.md` N-1: a late ack rewrites `settled_counts`.
- **Design refs:** design.md § 7 *Releases*, *Ack on a cancelled row*, *Ordering against a later release*; DD-6, DD-14; P-9, P-13
- **Scope:**
  - `release.service.ts`: the 0-row settle reads the row once and branches.
  - `release.store.ts`: the claim skips a result with a `pending` re-lock; `cancelled` rows are never due.
  - The late-ack path writes the re-lock row and resets `settled_at` / `settled_counts` of its reopen.
  - Backend route: lead `nestjs-data` · tests `nestjs-testing`.
- **Tests:** `release.service.spec.ts`:
  - a cancelled `not_qaed` acked `released` → `sent` + `superseded_at` + one re-lock; membership not ended;
  - a cancelled `qaed` → a `not_taken` re-lock with `qaed_in_reporting`, no intake;
  - an already-`sent` row → no write (today's behavior);
  - a settled reopen + a late ack → `settled_at` cleared;
  - a release whose result has a pending re-lock is not claimed;
  - a `cancelled` row is never claimed.
- **Verification:** the server command; the existing release specs pass unchanged (NFR-7).
- **Falsifier:** remove the outcome branch (always queue a re-lock) → the `qaed` case goes red; remove the claim's re-lock filter → the ordering case goes red.
- **Red run:** predicted — the new cases fail on the current code at their assertions (observed in T-5 before the change).
- **Disqualifier:** a test whose fake settle returns 0 rows for every call (the two branches indistinguishable).
- **Consumers:** `release.store.spec.ts`, `release.service.spec.ts`, `release-sweeper.spec.ts`, `step-close.mysql.spec.ts`.
- **Review:** full — a race path on the release outbox.
- **Done when:** the server command is green, all six cases pass, and the reds are quoted.
- **Skills:** nestjs-data, nestjs-testing

## T-6: Add the re-lock outbox and the field-change check
- **Status:** [x]
- **Size:** M
- **Depends on:** T-5, G-1 (P-14a and P-22 settled)
- **Requirements:**
  - FR-5: *Re-lock*; *Reporting refuses* (BUT no endless retry); *Reporting down* (AND no second intake).
  - FR-6: *Program edited before the re-lock* (AND retry without intake).
  - FR-8: `settled_counts` when no re-lock is pending.
  - NFR-2 (15 min), NFR-3 (≤ 50 per call, same pause, same send gate), NFR-5 (log lines).
  - `judgment.md` N-5.
- **Design refs:** design.md § 7 *RelockService*, *Throughput*; DD-5, DD-9, DD-14; P-8, P-21
- **Scope:**
  - New `relock.service.ts` and `relock.store.ts`: claim with lease and back-off, batches ≤ 50, `superseded` when the membership ended again, `changes_checked_at` retry, `changed = false` shortcut, `settled_counts`.
  - Lost late ack (design § 7 *A late ack that never landed*, option A', added 2026-12-11): a `pending` re-lock for every cancelled release that was already attempted (`attempts > 0`, not `refused`); the T-5 late-ack path tolerates the re-lock already queued (no duplicate insert; a `qaed` ack turns a still-`pending` one into `not_taken` `qaed_in_reporting`). Needs P-22 settled.
  - `release-sweeper.ts` calls `relocks.dispatch({ maxRounds: 10 })` after releases, through the same send gate.
  - Backend route: lead `nestjs-data` · support `error-handling-patterns` · tests `nestjs-testing`.
- **Tests:** `relock.service.spec.ts`, with a fake feed:
  - `taken`, `not_taken` (final, reason cut to 32), 5xx and timeout (back-off, no second intake once answered);
  - a membership ended again → `superseded`;
  - a cancelled release with `attempts > 0` gets one `pending` re-lock, a `refused` one gets none; a later late ack on it inserts no second re-lock (`qaed` → the queued one becomes `not_taken`);
  - `taken` with `changed = true` → `details` and `recordReportingChanges` called; with `changed = false` → not called;
  - a details failure → `changes_checked_at` stays NULL and the next sweep retries with no intake;
  - the last answer → `settled_counts` written;
  - a simulation of 2,000 rows → calls of ≤ 50 with the pause between calls, at most 10 rounds per sweep;
  - log lines carry ids and counts only.
- **Verification:** the server command.
- **Falsifier:** set the re-lock batch to 51 → the batch-size assertion goes red; retry on `not_taken` → the "final" case goes red.
- **Red run:** predicted — greenfield artifact (observed in T-6).
- **Disqualifier:** a pacing test that never advances the fake clock; a fake feed that only ever answers `taken`.
- **Consumers:** `release-sweeper.spec.ts` (the sweep now also calls re-locks); `assessment.store.ts` `recordReportingChanges` callers (`assessment.service.ts:3590`).
- **Review:** full — a new outbox, with retries and an external call.
- **Done when:** the server command is green, every case above passes, and the red is quoted.
- **Skills:** nestjs-data, error-handling-patterns, nestjs-testing

## T-7: Stop the close walk on a reopened step, guard its marker, re-check *Release as is*
- **Status:** [x]
- **Size:** S
- **Depends on:** T-5 (was T-6; order amendment, Santi 2026-12-14)
- **Requirements:**
  - FR-9: *Close and reopen at the same time* (BUT nothing left ended or released without a re-lock; AND the walk stops and records no close).
  - FR-7: *Second close* (AND not before the new close); *Reopened twice*.
  - FR-8: the "until the next close" list stays.
  - `judgment.md` N-3.
- **Design refs:** design.md § 7 *Close walk re-check*, *releaseAsIs re-check*; DD-13; P-4, P-20
- **Scope:**
  - `step-close.service.ts`:
    - `closeMembership` re-checks step 1 `closed` from `lockTimelineShared`'s steps and returns `step_open`;
    - `closeTimeline` breaks the walk with no marker;
    - `CloseResult` gains `step_open`, which is not counted.
  - `step-close.store.ts`: `recordClose` inserts only while step 1 is closed.
  - `assessment.service.ts`: `releaseAsIsAt` re-reads the not-finished mark under the lock; fix its "never cleared" comment. Santi authorized this file on 2026-12-14; Yeck has unmerged work in it on other branches, so the change stays inside `releaseAsIsAt` and its comment.
  - `test/support/in-memory-step-close.ts` follows.
  - Backend route: lead existing design · tests `nestjs-testing`.
- **Tests:**
  - `step-close.service.spec.ts`: a walk of three memberships whose steps flip to open after the first → one ended, two untouched, no marker, `step_open` not in `counts`;
  - a reopen then a close at the new moment → every result ended once, and no cancelled release re-sent;
  - reopen → close → reopen → close → each applies once;
  - `assessment-ends.service.spec.ts`: a release-as-is whose read saw the mark but the lock sees it cleared → `ASSESSMENT_NOT_UNFINISHED`.
- **Verification:** the server command; existing step-close specs pass unchanged except the new outcome (NFR-7).
- **Falsifier:** remove the re-check → the flip test ends three results; make `recordClose` unconditional → the marker assertion goes red.
- **Red run:** predicted — the flip test fails on the current code at "two untouched" (observed in T-7 before the change).
- **Disqualifier:** a flip test whose fake lock returns the same steps every call (the race is never exercised).
- **Consumers:** `grep -rl "CloseResult\|StepCloseCounts\|recordClose"` → `step-close.service.ts`, `step-close.store.ts`, `test/support/in-memory-step-close.ts`. `grep -rl releaseAsIs` server side → `assessment-ends.service.spec.ts`, `assessment.controller.ts`, `assessment.service.ts`, `test/round-one-shared-assessment.journey.e2e-spec.ts`.
- **Review:** full — changes the close job that runs in production.
- **Done when:** the server and HTTP commands are green, and the reds are quoted.
- **Skills:** nestjs-testing

## T-8: Expose the reopen API (preview, reopen, latest) with errors and idempotency
- **Status:** [x]
- **Size:** M
- **Depends on:** T-7
- **Requirements:**
  - FR-1: *Not an Admin*; *Step 2 already open* (renamed 2026-12-15, see T-12) (AND the generic edit still `LOCKED`).
  - FR-2: *Preview*.
  - FR-8: *Summary* (latest, until the next close; BUT no names in logs).
  - NFR-4 (403 for every non-Admin role), NFR-5.
- **Design refs:** design.md § 6, § 7 *Errors*, *Observability*; DD-1; P-18, P-19
- **Scope:**
  - New `step-reopen.controller.ts` (class-level `ADMIN_ACCESS`) and `dto/reopen-step-one.dto.ts`.
  - The three reopen errors in `assessment.errors.ts` and `common/error-codes.ts`.
  - `@Idempotent()` with `markExecuted` in the transaction and the replay reader.
  - Module registration.
  - Backend route: lead `nestjs-feature` · support `api-design-principles` · tests `nestjs-testing`.
- **Tests:** `server/test/step-reopen.e2e-spec.ts`:
  - each role × each route → 403 except ADMIN;
  - preview counts;
  - reopen happy path → 200 with counts;
  - each 409 code;
  - `BEFORE_TODAY` field issue;
  - a replay with the same idempotency key → the same answer, no second reopen;
  - `PATCH /timelines/:id` on a closed step → still `LOCKED`;
  - `latest` → `null` after a new close marker;
  - a log spy finds no email or name in the `step_reopen` line.
- **Verification:** the server and HTTP commands.
- **Falsifier:** remove the class-level permission → the role matrix goes red. *Amended 2026-12-14 (execute time):* the global guard denies by default, so removal turns only the Admin rows red; the falsifier that exercises the matrix is swapping `ADMIN_ACCESS` for a permission a non-Admin role holds (e.g. `ASSESSOR_ACCESS`) → the non-Admin rows go red.
- **Red run:** predicted — greenfield artifact (observed in T-8).
- **Disqualifier:** an e2e that overrides the global guard for every test.
- **Consumers:** `common/error-codes.ts` readers (error-code spec, if it pins the list); the OpenAPI snapshot, if one exists.
- **Review:** checklist — a thin HTTP layer over T-4…T-7.
- **Done when:** both commands are green, the matrix covers every role, and the red is quoted.
- **Skills:** nestjs-feature, api-design-principles, nestjs-testing

## T-9: Add "Reopen step 1" to the Cycle step drawer
- **Status:** [x] — done by Yeck outside this branch (`feat/cycle-reopen-step-one`: 2ae9a021, 150b99a9, 15dd87b1, 801eef42, 295cab84, 28c3d5d7, 21e9690f, 4a9e2331), walked on qatest at G-2, in `main` through PR #24 (2026-12-16). The 360 px / dark-mode check was not recorded (validation WARN).
- **Size:** M
- **Depends on:** T-8
- **Requirements:**
  - FR-2: *Preview* (BUT no save before confirming; AND the "stay released" statement; the kept and active-elsewhere lines when not zero).
  - FR-2: *Numbers changed* (the summary shows the saved counts).
  - FR-8: *Summary* (`latest` polled, the "not locked again" list).
  - FR-1: *Mistaken close*; *Step 2 open, no program response* (the action shows); *Step 2 open, a program already responded* and *Step 2 closed or round 2 started* (not eligible → no action, with reason; amended 2026-12-15).
- **Design refs:** design.md § 8; P-10
- **Scope:**
  - `core/api/cycles-api.ts` + models: preview, reopen, latest.
  - New `pages/workspace/cycle/step-reopen-dialog.ts` / `.html` (spartan alert dialog, Tailwind tokens).
  - `step-drawer.ts`: one added action on a closed step 1. Tell Yeck first.
  - All texts in English.
  - Design route: `impeccable-bridge` · page mode product UI · env `ENV-*` recorded at execution · platform web.
- **Tests:** `step-reopen-dialog.spec.ts`:
  - not eligible → no button, reason shown;
  - the preview numbers and statement;
  - confirm disabled while loading;
  - cancel sends nothing;
  - a save error → toast, dialog stays;
  - the summary after save;
  - polling stops when `pendingRelocks` is 0.

  `step-drawer.spec.ts`: the action only on a closed step 1.
- **Verification:** the client command; then a manual check on qatest (G-2) at 360 px and desktop, light and dark.
- **Falsifier:** call reopen on open instead of on confirm → the "cancel sends nothing" test goes red.
- **Red run:** predicted — greenfield artifact (observed in T-9).
- **Disqualifier:** jsdom cannot judge layout, contrast or 360 px: those go to G-2's human check, never to the spec.
- **Consumers:** `step-drawer.spec.ts`, `cycle-view` specs.
- **Review:** checklist — one new component and one added action.
- **Done when:** the client command is green, and Design route evidence: the dialog follows `docs/ux-ui/design.md` tokens and spartan components (checked at G-2).
- **Skills:** impeccable-bridge, angular-developer, tailwind-design-system

## T-10: Show "Changed in Reporting Tool" on a re-locked round-1 result
- **Status:** [x] — server part 2026-12-14 (execution.md); client part by Yeck (c84abe65, `review.mapper.round-one-reporting-change.spec.ts`), in `main` through PR #24 (2026-12-16)
- **Size:** S
- **Depends on:** T-8
- **Requirements:** FR-6: *Program edited before the re-lock* (the tag and its current value; AND the value copy of comments kept).
- **Design refs:** design.md § 7 *Review page view for a re-locked round-1 result*, § 8; DD-9; P-21; `judgment.md` N-4
- **Scope:**
  - Server:
    - `assessment.service.ts` view: a round-1 branch for a membership with a `taken` re-lock, which reads `findReportingChanges` and the current values with one `details` read;
    - `assessment-view.ts`: the round-1 field view carries `changedInReporting`.
  - Client: check whether the existing mapper (`review.mapper.ts:454,510-515`) already shows the tag in round 1. If yes, only a mapper test; if not, the smallest change in `pages/workspace/review/**`. Tell Yeck first.
  - Backend route: lead existing design · tests `nestjs-testing`.
- **Tests:**
  - `assessment-view.spec.ts`: a round-1 view with a changed key → `changedInReporting` with `detectedAt` and value; Reporting down → tag without value; a round-1 membership with no re-lock → no tag;
  - the round-2 e2e `assessment-round-two-ppu-reporting.e2e-spec.ts` passes unchanged;
  - the client mapper test for round 1.
- **Verification:** the server and client commands.
- **Falsifier:** read the changes for any round-1 membership (not only re-locked ones) → the "no re-lock → no tag" case goes red.
- **Red run:** predicted — the round-1 tag case fails on the current code at its assertion (observed in T-10 before the change).
- **Disqualifier:** a view test that injects `changedInReporting` directly instead of going through the service.
- **Consumers:** `grep -rl changedInReporting` → `assessment.models.ts`, `review-field-card.spec.ts`, `review.mapper.judge.spec.ts`, `review.mapper.ts`, `review.round2-judge-fixture.ts`, `assessment-view.ts`, `models/assessment.model.ts`, `test/assessment-round-two-ppu-reporting.e2e-spec.ts`. `grep -rl findReportingChanges` → `assessment.service.ts`, `assessment.store.ts`, `test/support/in-memory-assessment.ts`.
- **Review:** checklist — a read path; round 2 pinned unchanged.
- **Done when:** both commands are green, and the red is quoted.
- **Skills:** nestjs-testing, angular-developer

## T-11: Exclude results moved early to step 2 from the reopen (P-24)
- **Status:** [x]
- **Size:** S
- **Depends on:** `move-ahead-early-step-two` (migration 0025, column `timeline_results.moved_to_step_two_at`) on `staging`; done in the same step that merges `staging` into this branch (cbeeae67). **Amended 2026-12-15 (coordination decision, HANDOVER item 5):** the migration is NOT renumbered here — this branch keeps `0022_reopen_step_one` (TEST applied it); it is regenerated at the staging-merge moment with the next free number then and `when` = that moment, idempotent SQL.
- **Decision:** Santi, 2026-12-15: "apruebo P-24: excluir del reopen los resultados movidos temprano al step 2" (raised by the coordination session; staging order QA-11 0024 → step-two 0025 → reopen 0026; no runtime guard for a missing column).
- **Why:** step-two ends a moved membership with the system actor and stamps `moved_to_step_two_at`. Without this task, `classifyCandidate` would take that system-ended membership and move the result back to step 1 while its program is already answering in step 2 (`returned`, or `quality_assessed` with an unsent `qaed`).
- **Scope:**
  - `step-reopen-rules.ts` `classifyCandidate`: return `excluded` when `movedToStepTwoAt` is set.
  - The reopen candidate read in `step-reopen.store.ts` selects `moved_to_step_two_at`; the in-memory fake follows.
  - `requirements.md` FR-3 and `design.md` (selection rule) amended with the exclusion.
- **Tests:** `step-reopen-rules.spec.ts`: a system-ended membership with `movedToStepTwoAt` set → `excluded` (both `returned` and `quality_assessed` with an unsent `qaed`); the same membership without it → unchanged classification. Preview counts it in no bucket that moves back.
- **Falsifier:** drop the check → the moved-early cases classify as moving back and go red.
- **Must land before this branch reaches `staging`.**
- **Skills:** nestjs-testing

## T-12: Allow the reopen while step 2 is in progress, refuse it once a program responded
- **Status:** [x]
- **Size:** S
- **Depends on:** T-8 (T-11 untouched and independent: different rule, same file `step-reopen-rules.ts`, so the two run serially)
- **Decision:** Santi, 2026-12-15 (option A, typed by him): "A reopen of a closed step 1 is ALLOWED while step 2 is in progress, as long as no science program has responded yet on that timeline. If any program activity exists, refuse with a clear code." Supersedes Q-5's answer of 2026-12-11.
- **Requirements:**
  - FR-1: *Step 2 open, no program response* (THEN step 2 reads `upcoming` with its new opening; AND comments hidden; BUT no reopen without a new step-2 opening after the new close).
  - FR-1: *Step 2 open, a program already responded* (THEN `REOPEN_PROGRAMS_RESPONDED`, nothing written; AND the same when the response lands after the preview).
  - FR-1: *Step 2 closed or round 2 started* (`REOPEN_STEP_TWO_STARTED` for a closed step 2 or a later step started; `REOPEN_ROUND_TWO_STARTED` unchanged; generic edit still `LOCKED`).
  - FR-2: the preview answers the same `reason` as the reopen.
- **Design refs:** design.md § 6 *Refusal codes*, *`step2OpensAt` when step 2 is in progress*; § 7 *step-reopen-rules*, *StepReopenService* step 2; DD-2, DD-10 reversion, DD-15; P-25, P-26, P-27, P-28
- **Scope:**
  - `step-reopen-rules.ts`: `reopenEligibility` gains `programsResponded`; step 2 `in_progress` passes; step 2 `closed` or a later step not `upcoming` → `REOPEN_STEP_TWO_STARTED`; `programsResponded` → `REOPEN_PROGRAMS_RESPONDED` (order of design § 7); `ReopenRefusal` gains the code.
  - `step-reopen.store.ts`: one read `hasProgramResponses(timelineId)` on `StepReopenReads` (the `EXISTS` of design § 7), on both the plain store and the transaction store; the in-memory fake (`test/support/in-memory-step-reopen.ts`) follows.
  - `step-reopen.service.ts` `refusal()`: passes the new read. No change to the lock order: the reopen still calls `refusal()` after `lockTimeline`.
  - `assessment.errors.ts`, `common/error-codes.ts`: `REOPEN_PROGRAMS_RESPONDED` (409); `REOPEN_STEP_TWO_STARTED` message corrected to "step 2 has closed" (DD-15). `step-reopen.controller.ts`: the OpenAPI lists and `refusalOf` map the new code.
  - Not touched: `assessment.store.ts` (Yeck's), `client/**` (Yeck's), the FR-3 writes (comments are already hidden per moved-back assessment, P-26), T-11's `classifyCandidate`.
  - Backend route: lead existing design · tests `nestjs-testing` · `tdd`.
- **Tests:**
  - `step-reopen-rules.spec.ts`: the matrix gains the program-response dimension — step 2 `in_progress` × no response → eligible; × response → `REOPEN_PROGRAMS_RESPONDED`; step 2 `upcoming` × response → `REOPEN_PROGRAMS_RESPONDED`; step 2 `closed` → `REOPEN_STEP_TWO_STARTED`; step 3 started → `REOPEN_STEP_TWO_STARTED`; round 2 → unchanged. Existing rows that expected `REOPEN_STEP_TWO_STARTED` for an in-progress step 2 change (the rule changed; recorded as the one allowed assertion change).
  - `step-reopen.service.spec.ts`: step 2 in progress, no response, with `step2OpensAt` after the new close → saved, step 2 reads `upcoming`, comments of moved-back results hidden; without `step2OpensAt` → `VALIDATION_FAILED` `OVERLAPS_PREVIOUS_STEP` on `steps[1].opensAt`, nothing written; a response that appears after the preview and before the reopen's lock → `REOPEN_PROGRAMS_RESPONDED`, nothing written; the preview answers the same reason.
  - `step-reopen.store.spec.ts`: the SQL shape of `hasProgramResponses` (joins through comment → assessment → membership, filtered by timeline, `LIMIT 1` / `EXISTS`).
  - `test/step-reopen.e2e-spec.ts`: 409 `REOPEN_PROGRAMS_RESPONDED` on POST and `reason` on preview; a happy path with step 2 in progress; the existing PATCH-still-`LOCKED` test keeps its `LOCKED` assertion with step 2 closed (it ran with step 2 in progress).
- **Verification:** the server and HTTP commands.
- **Falsifier:** (1) drop the `programsResponded` check → the "a program already responded" cases go red. (2) Call the program-response read before `lockTimeline` in the reopen (or only in the preview) → the "response after the preview" case goes red. (3) Filter the read by step-1 assessments only, or skip the timeline filter → a store-spec row goes red.
- **Red run:** predicted — the new cases fail on the current code at their assertions (observed in T-12 before the change).
- **Disqualifier:** a fake whose response read ignores the timeline id; a race test where the response exists before the preview too (the preview path then proves nothing about the lock); a rules test where step 2 is `in_progress` only by a mocked state instead of real dates through `viewTimeline`.
- **Consumers:** `grep -rn "REOPEN_STEP_TWO_STARTED\|reopenEligibility\|StepReopenReads" server/src server/test` → `step-reopen-rules.ts`, `step-reopen-rules.spec.ts`, `step-reopen.service.ts`, `step-reopen.service.spec.ts`, `step-reopen.controller.ts`, `step-reopen.store.ts`, `assessment.errors.ts`, `common/error-codes.ts`, `test/step-reopen.e2e-spec.ts`, `test/support/in-memory-step-reopen.ts`. Client (Yeck, not here): `cycles.models.ts`, `step-reopen.logic.ts`, `step-drawer.ts` copy (P-28).
- **Review:** full — it changes eligibility under the reopen's locks.
- **Done when:** both commands are green (baseline: the 6 known Windows failures), the reds are quoted, and the client follow-up for Yeck is recorded in `execution.md`.
- **Skills:** nestjs-testing, tdd

## G-2: Deploy to qatest and walk the reopen (human gate)
- **Status:** [x] — walked 2026-12-15 (execution.md: refused case, reopen with step 2 in progress on timeline 55, re-lock round trip on timeline 59 with result 10197); Yeck gave the OK for staging. Not recorded: the down script tried on a copy, the 360 px / dark-mode check, the reviewer log checks (validation WARN).
- **Size:** M
- **Depends on:** T-8, T-9, T-10, G-1
- **Requirements:**
  - FR-5: *Re-lock* (AND the program cannot edit in Reporting TEST).
  - FR-3: *Returned* (comments hidden in the Reporting embed).
  - FR-9 under MySQL.
  - NFR-2 (save ≤ 5 s on the qatest data; re-locks answered ≤ 15 min), NFR-6 (the pipeline runs the migration).
  - The 360 px and dark-mode check of T-9.
- **Design refs:** design.md § 10.1, § 11 P-14a, P-16
- **Scope:**
  - The branch goes to `dev`; the qatest pipeline runs the migration.
  - Santi walks a test timeline: close → reopen → check Reporting TEST and the embed → close again.
  - The walk includes (amended 2026-12-11, T-4: the `*.mysql.spec.ts` suites accept only a local host and this org has no local MySQL, so they never run): (a) a result ended `returned` with a sent release (exercises the revert under the CHECK and the derived-table un-end on MySQL); (b) a result taken into another timeline of the cycle before the reopen (counted `activeElsewhere`, no 500); (c) migration 0022 applied by the pipeline, and the down script tried on a copy before any reopen.
  - Record in `execution.md`: times, counts, and the result of (a)–(c).
- **Tests:** none (human).
- **Verification:** the walk's observations quoted with result codes and times.
- **Falsifier:** a result the walk shows ended after the reopen, or editable by the program in Reporting TEST → FAIL.
- **Red run:** n/a (no test gate).
- **Disqualifier:** a walk on a timeline with no sent release (the re-lock is never exercised).
- **Consumers:** none.
- **Review:** skip-eligible — must prove that no file changed besides `execution.md`.
- **Done when:** every observation is recorded and Yeck gives the OK for `staging`.
- **Skills:** none

## Coverage — every scenario and clause has an owner

| Requirement | Scenario / clause | Task |
|---|---|---|
| FR-1 | Mistaken close; BUT `BEFORE_TODAY`; AND opening date not changeable | T-3, T-8, T-9 |
| FR-1 | Step 2 open, no program response; Step 2 open, a program already responded (amended 2026-12-15) | T-12 |
| FR-1 | Step 2 closed or round 2 started; AND every later step; AND round 2; AND generic edit `LOCKED` | T-3, T-8, T-12 |
| FR-1 | Not an Admin | T-8 |
| FR-2 | Preview; BUT no save before confirming; AND the "stay released" statement | T-8, T-9 |
| FR-2 | Numbers changed | T-4, T-9 |
| FR-3 | Returned; BUT no validation or comment changed | T-4, G-2 |
| FR-3 | Not finished; AND processed by the next close | T-4, T-7 |
| FR-3 | Admin ended after close | T-3, T-4 |
| FR-3 | Quality Assessed already in Reporting; BUT unsent `qaed` goes back | T-3, T-4 |
| FR-3 | Active in another timeline; BUT the reopen must not fail | T-4 |
| FR-3 | Not step-1 ends; BUT no intake | T-3, T-4 |
| FR-4 | Close a minute ago; AND no intake | T-4 |
| FR-4 | Release in flight; BUT never cancelled and released without a re-lock; AND `qaed` listed | T-5 |
| FR-5 | Re-lock; AND program cannot edit | T-4, T-6, G-2 |
| FR-5 | A later release waits | T-5 |
| FR-5 | Reporting refuses; BUT no endless retry | T-6 |
| FR-5 | Reporting down; AND no second intake | T-6 |
| FR-6 | Program edited before the re-lock; AND value copy kept; AND retry without intake | T-6, T-10 |
| FR-7 | Second close; BUT no cancelled release sent; AND not before the new close | T-5, T-7 |
| FR-7 | Reopened twice | T-7 |
| FR-8 | Summary; AND audit numbers (save and settled); BUT no personal data in logs | T-4, T-6, T-8, T-9 |
| FR-9 | Failure in the middle | T-4 |
| FR-9 | Close and reopen at the same time; BUT; AND the walk stops | T-5, T-7 |
| NFR-1 … NFR-7 | — | T-4, T-5, T-6 (1); T-4, T-6, G-2 (2); T-6 (3); T-8 (4); T-6, T-8 (5); T-2, G-2 (6); T-3, T-5, T-7, T-10 (7) |
