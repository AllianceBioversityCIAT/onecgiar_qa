# Shared round-1 assessment — Tasks

| Field | Value |
|---|---|
| Spec path | docs/specs/changes/round-one-shared-assessment |
| Status | Approved — Santi, 2026-12-09 (Phase 3 "1") · PR strategy: 3 PRs (T-1..T-4 · T-5..T-10 · T-11..T-12) (T-13 travels with PR 3, T-14 with PR 2, or with the PR open when it lands) |
| Requirements / Design | `requirements.md` (FR-1..FR-13, NFR-1..7) · `design.md` (JUDGMENT: APPROVED ✅, `judgment.md`) |
| Budget (design § 10) | 14 tasks (T-1 … T-12, plus T-13 added 2026-12-09 and T-14 added 2026-12-10, both by Santi) · **≈ 18,000 LOC · ≈ 55 review rounds** (re-baselined 2026-12-09 by Santi after T-10; earlier ≈ 15,000 / ≈ 45, ≈ 9,000 / ≈ 30; originally ≈ 5,500 / ≈ 24). This is the tripwire for `/akili-execute` |
| Branch | `feat/round-one-shared-assessment` (from `origin/staging` `dba9f8b`) |
| Verification | server `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot` · HTTP `cd server && pnpm test:e2e --reporter=dot` · client `cd client && npx ng build && npx ng test --watch=false` (`AGENTS.md` § Verification commands) |
| Baseline failures | Windows CRLF baseline: the 6 unit failures recorded in the superseded spec's `execution.md`. Gate for every task: no new failing test beyond these |

## Dependency graph

```
T-1 → T-2 → T-3 → T-4 → T-5 → T-6 → T-7 → T-8 → T-9 → T-10
                   T-4 → T-11
              T-7, T-9 → T-12
T-10, T-11, T-12, T-13, T-14 → G-1 (human: qatest deploy + walk)
```

T-1..T-10 touch `server/src/assessment`, `server/src/ingestion` and `server/src/database`, which form a shared boundary, so they run serially. T-11 (client models, Results, Overview) may run beside T-5..T-10 once T-4 has fixed the contract. T-12 (client Review) waits for the Admin and Lead contracts.

---

## T-1: Add the schema for reviewers, the system end, not-finished results and step jobs (migration 0019)
- **Status:** [x]
- **Size:** M
- **Depends on:** none
- **Requirements:** NFR-6; the data for FR-2, FR-4, FR-5 (backfill), FR-6, FR-7, FR-9, FR-12, FR-13
- **Design refs:** design.md § 5 (table, journal order, qatest residue), § 7.10 (backfill); DD-2, DD-9; P-1, P-2, P-9
- **Scope:**
  - New schema files `server/src/database/drizzle/schema/assessment-reviewers.ts` and `timeline-step-jobs.ts`.
  - `result-assessments.ts`: `ended_by_system`, plus the full CHECK predicate of § 5.
  - `assessment-audit-events.ts`:
    - `actor_id` nullable;
    - new actions `signoff`, `close_quality_assessed`, `close_returned`, `release_as_is`;
    - the legacy values `flag_set`, `flag_clear`, `first_end`, `validate_first`, marked in a comment as never written.
  - `timeline-results.ts`: `round_one_unfinished_at`, `round_one_unreviewed_keys`, `end_reason` `not_finished`.
  - `server/drizzle/0019_round_one_shared_assessment.sql`, with journal and snapshot generated.
    - The journal `when` must be strictly greater than 1796667429621.
    - Order inside the SQL: enum and nullable actor first, then the backfill.
  - `server/drizzle/rollback/0019_round_one_shared_assessment.down.sql`, with the "lossy" header.
  - No service code.
  - Backend route: lead `nestjs-data` · tests `nestjs-testing`.
- **Tests:** `schema.spec.ts` gains a `committed migration 0019` block:
  - the CHECK rejects an ended row with `finished_by` NULL and `ended_by_system = 0`;
  - the CHECK rejects a pending row with `ended_by_system = 1`;
  - the CHECK accepts a system end;
  - the last journal entry has the greatest `when`;
  - the enum holds the four legacy values;
  - the SQL file count and the audit-action count are updated.
- **Verification:** the server command. The human apply → down → re-apply on a local `_it` schema, and on a copy holding the superseded 0019, is owned by G-1.
- **Falsifier:** write `when` = 1796667429621 → the "greatest `when`" assertion holds against 0018 but the strict `>` against the superseded value fails. Drop the `ended_by_system` clause from the CHECK → the system-end insert is rejected and the spec goes red.
- **Red run:** predicted — greenfield artifact (observed in T-1).
- **Disqualifier:** a schema spec that builds its own table instead of reading the committed SQL. A backfill tested on an empty table.
- **Consumers:** `grep -rln "resultAssessments\|assessmentAuditActions\|timelineResults\|endReason" server/src server/test`: every hit must still build. `schema.spec.ts` count assertions.
- **Review:** full — DDL plus a backfill on shared tables.
- **Done when:**
  - the server command is green;
  - the backfill SQL uses exactly the seven round-1 write actions of § 7.10, plus the finisher statement of § 7.10 for a `finished_by` with no write row (amended 2026-12-09, Santi);
  - the quoted red is recorded.
- **Skills:** nestjs-data, nestjs-testing

## T-2: Split a context-free end core out of `applyEnd` and accept a system actor
- **Status:** [x]
- **Size:** M
- **Depends on:** T-1
- **Requirements:** FR-6 ("recorded as done by the system"), NFR-2 (UNIQUE release per assessment)
- **Design refs:** design.md § 7.3 "End core", § 5; DD-2, DD-5; P-1, P-2, P-3
- **Scope:**
  - `assessment.service.ts`: an end core that runs the conditional end, the release insert, comment visibility and the audit row with a nullable actor and a request id.
    - `applyEnd` becomes a wrapper with unchanged behavior for Finish.
  - `assessment.store.ts`: `endAssessment` accepts the system actor (`finished_by` NULL, `ended_by_system = 1`).
  - `release.service.ts` `acknowledge`: for `ended_by_system = 1` it writes `release_sent` / `release_refused` with `actor_id` NULL, instead of logging `no_actor`.
  - No caller changes behavior yet.
  - Backend route: lead `nestjs-data` · tests `nestjs-testing`.
- **Tests:**
  - a unit test of the end core with a system actor: one release row, comments visible, an audit `close_*` row with a NULL actor, `ended_by_system = 1`;
  - the release-ack test for a system end;
  - every existing Finish, end and release suite green, unchanged.
- **Verification:** the server command and `cd server && pnpm test:e2e --reporter=dot`.
- **Falsifier:** skip the release insert in the core → the "one release row" assertion is red. Write `actor_id = 0` instead of NULL → the FK or the assertion is red.
- **Red run:** predicted — greenfield artifact (observed in T-2).
- **Disqualifier:** core tests that mock the store (the conditional UPDATE is the point); an existing suite edited to pass.
- **Consumers:** `assessment-ends.service.spec.ts`, `assessment-releases.e2e-spec.ts`, `release.service.spec.ts`: all unchanged and green.
- **Review:** full — this is the shared end path for every round.
- **Done when:**
  - the system end works in a unit test;
  - zero assertion changes in existing suites;
  - the server unit and e2e commands are green.
- **Skills:** nestjs-data, nestjs-testing

## T-3: Make the round-1 Finish a sign-off, remove the round-1 automatic end, and record reviewers on every round-1 write
- **Status:** [x]
- **Size:** L (kept whole: the three behaviors share one write path; split only if the Implementer hits the call bound)
- **Depends on:** T-2
- **Requirements:**
  - FR-1: "B comments after A signed off", including the BUT and the AND IT MUST `step_closed` clause; "B cannot withdraw A's comment".
  - FR-2: "A signs off" (BUT no release, no end, no visibility; AND IT MUST 409 `ASSESSMENT_CORE_UNCOMMENTED`), "Two sign-offs" (BUT no 409 `ASSESSMENT_FINISHED`), "Signing off again".
  - FR-3: "Last core field turns green" (BUT no end and no release; AND IT MUST keep the round-2 auto-end).
  - The data of FR-4 and FR-5.
- **Design refs:** design.md § 7.1, § 7.10; DD-1, DD-11, § 10.1; P-3, P-4, P-8
- **Scope:**
  - `assessment.service.ts` `finishAt`, round-1 branch, step in progress: the sign-off. The case after the close is owned by T-7.
  - `validateAt`: the auto-end block runs only in round 2.
  - The reviewer upsert in the same transaction as each round-1 write: validate, unvalidate, check-all, uncheck-all, comment add, withdraw, sign-off. (Quick-comment save is not tied to an assessment and records no reviewer: design § 7.10, amended 2026-12-09, Santi.)
  - `assessment.store.ts`: reviewer upsert.
  - Rewrite the tests that pin the removed behaviors (design § 10.1):
    - `assessment-ends.service.spec.ts:290,360,460,492,507,651-682,741-773,1189`;
    - `assessment-validations.service.spec.ts:629-682`;
    - `assessment-rules.spec.ts` (`endAfterValidation`, round 1);
    - e2e `assessment-ends.e2e-spec.ts:125-173,185-260`, `assessment-concurrency.e2e-spec.ts:45-105`, `assessment-clock.e2e-spec.ts:56,90`.
  - Backend route: lead `nestjs` · data `nestjs-data` · tests `nestjs-testing`.
- **Tests:**
  - two reviewers sign off the same result (both stored, no 409);
  - a sign-off leaves `status = pending`, with no release row and no `visible_to_program_at`;
  - the core-uncommented 409 is unchanged;
  - the last core green in round 1 does not end;
  - the round-2 auto-end still ends (pinned);
  - each listed write path creates or updates the reviewer row;
  - a write after step 1 closed is still `step_closed`;
  - B's withdraw of A's comment is refused.
- **Verification:** the server command and the e2e command.
- **Falsifier:** leave the round-1 auto-end in place → "last core green does not end" is red. Keep the conditional end in the round-1 Finish → "two sign-offs" gets 409 and goes red.
- **Red run:** predicted — greenfield artifact (observed in T-3): the new "two sign-offs" test against the pre-change Finish gives 409 `ASSESSMENT_FINISHED`, quoted verbatim.
- **Disqualifier:**
  - a rewritten pin that now asserts nothing (each rewritten test must assert the new outcome);
  - round-2 suites edited (NFR-4: none may change), except the one round-1 pin `assessment-round-two-end.service.spec.ts` `describe('NFR-6 round 1 Finish is unchanged')`, rewritten to assert the sign-off (design § 10.1, amended 2026-12-09, Santi).
- **Consumers:** the e2e and unit files listed in Scope; `openapi.e2e-spec.ts:427-471` stays green; the round-2 pins (`assessment-admin-acting.e2e-spec.ts:315`, round-two-end specs) stay unchanged.
- **Review:** full — reverts shipped behavior (DD-11).
- **Done when:**
  - every scenario above has a passing test;
  - the round-2 suites are untouched, apart from the one round-1 pin named in the Disqualifier;
  - the server unit and e2e commands are green.
- **Skills:** nestjs, nestjs-data, nestjs-testing

## T-4: Serve "Assessed by", sign-offs and the new statuses on the read side
- **Status:** [x]
- **Size:** M
- **Depends on:** T-3
- **Requirements:**
  - FR-4: "B changes after A's sign-off" (AND a signer's own write does not count), "Nobody signed off".
  - FR-5: "Two assessors" (BUT not someone who only opened; AND IT MUST no names to PROGRAM).
  - FR-9 server side: status `not_finished`; filter; Overview count, the counter part.
  - The FR-2 status **Assessed** after a sign-off.
- **Design refs:** design.md § 6 (response fields, sort key), § 7.6 (rules, order, per-site table, consumer grep), § 7.10 (readers); P-5, P-6, P-14, P-22
- **Scope:**
  - `qa-status.ts`: `not_finished` and the sign-off `assessed` rule, in the order of § 7.6.
  - `statusSqlCase` inputs.
  - `statusOf` callers: `assessment.service.ts:2983`, `sp-view.service.ts:272,438` and their stores.
  - `worklist.store.ts`: one grouped reviewers join per page; the sort key `assessedBy` = first reviewer.
  - `worklist.service.ts`: `FINISHED_STATUSES` and counters per § 7.6.
  - Models and DTOs: `assessedBy: Person[]`, `signoffs[]` with `changedLaterBy`.
  - **Amended 2026-12-09 (Santi, T-3 gate): a sign-off alone is not a change.** Migration 0019 (never applied anywhere yet) and `assessment-reviewers.ts` gain `last_change_at` datetime NULL; the seven-action backfill sets it to `last_at`, the finisher statement leaves it NULL; `upsertReviewer` (T-3) sets it on every round-1 write except the sign-off; `changedLaterBy` reads it (design § 5, § 7.10).
  - SP view: `not_finished` reads Pending.
  - The server files of the § 7.6 grep. The 7 comment-state files are confirmed unchanged.
  - Backend route: lead `nestjs` · data `nestjs-data` · tests `nestjs-testing`.
- **Tests:**
  - `qa-status.spec.ts` pins the rule order (`not_finished` → sign-off `assessed` → `pending`) and a signed-off but not-finished row;
  - a worklist page with two reviewers returns `assessedBy` in first-action order, and the sort uses the first reviewer;
  - `changedLaterBy` excludes the signer's own later write;
  - a bare sign-off by B after A's sign-off does not add B to `changedLaterBy`, while B's later validation or comment does (amended 2026-12-09);
  - the SP view never returns `not_finished` or assessor names;
  - `FINISHED_STATUSES` excludes the sign-off `assessed`.
- **Verification:** the server command and the e2e command.
- **Falsifier:** swap the order of the `assessed` and `not_finished` rules → the "signed-off but not finished" row reads `assessed`, red. Compute `assessedBy` from `finished_by` → the two-reviewer test returns one name, red.
- **Red run:** predicted — greenfield artifact (observed in T-4).
- **Disqualifier:** a worklist test with one reviewer per result (order and sort cannot diverge); a status test that calls `statusOf` but not `statusSqlCase` (the two must agree).
- **Consumers:** the server file list of design § 7.6 (grep as run at `f09607d`); `assessedBy` readers in P-6 (server side); `qa-status.spec.ts:140,156`.
- **Review:** full — shared status vocabulary; consumer-sweep task.
- **Done when:**
  - TS and SQL status agree on a fixture covering every rule;
  - the PROGRAM view is unchanged apart from Pending for `not_finished`;
  - the server commands are green.
- **Skills:** nestjs, nestjs-data, nestjs-testing

## T-5: Close step 1 on a timer
- **Status:** [x]
- **Size:** L (kept whole: rules, service, store and timer are one mechanism)
- **Depends on:** T-4
- **Requirements:**
  - FR-6: all four rows, every scenario (incl. "Comments, all fields reviewed" AND visible without identity; "No comments, unreviewed fields" BUT no QA'd, no release), "Complementary batch".
  - FR-7: "Interrupted" (BUT not twice), "Results ended before this change", "Dates of a closed step" (AND IT MUST record the close).
  - NFR-2, NFR-3, NFR-5 (the `step_close` line).
- **Design refs:** design.md § 7.2, § 7.3 (due query, keyset walk, end core, marker, un-awaited dispatch, refusals, program gap); DD-3, DD-4, DD-5; P-7, P-11, P-17
- **Scope:**
  - `assessment-rules.ts`: `closeOutcome`, `unreviewedKeys`. A never-opened result is always `not_finished`.
  - New `step-close.service.ts`, `step-close.store.ts`, `step-close-sweeper.ts`.
  - `src/config/step-close.config.ts`, `env.validation.ts`, `.env.example`, `docs/infrastructure.md`.
  - `vitest.config.e2e.ts`: `STEP_CLOSE_SWEEP_INTERVAL_MS=0`.
  - Module registration.
  - Backend route: lead `nestjs-production` (timer) · data `nestjs-data` · tests `nestjs-testing` · test-first (`tdd`) for the pure rules.
- **Tests:**
  - **Pure rules:** a `closeOutcome` truth table covering all four rows and the never-opened case.
  - **Service on fakes:**
    - each outcome writes the right thing, including `round_one_unreviewed_keys`;
    - an already-ended assessment is skipped;
    - `auto_validated` / `not_in_qa` are never touched;
    - a row that throws is counted and the walk continues (keyset);
    - the marker is written once;
    - a late membership after the marker is still closed;
    - a timeline on hold is skipped;
    - the dispatch is called once and not awaited.
  - **MySQL integration**, skip-gated on `ASSESSMENT_IT_DATABASE_URL`: two concurrent `run()` calls end each result once, with one release row per assessment.
  - **e2e:** after the close, the result reads Returned / Quality Assessed / Not finished as expected.
- **Verification:** the server command and the e2e command. The MySQL spec runs at G-1 on a local `_it` schema.
- **Falsifier:**
  - make the walk "until empty" without keyset → the throwing-row test loops or times out;
  - drop `status = 'pending'` → the `auto_validated` row is marked, red;
  - filter on the marker → the late-membership test is red.
- **Red run:** predicted — greenfield artifact (observed in T-5).
- **Disqualifier:**
  - a concurrency claim proven only on fakes (the MySQL spec is the gate);
  - tests that advance no clock (the due query is Rome-minute based; use the injected clock).
- **Consumers:** the `assessment.module.ts` providers; `docs/infrastructure.md`.
- **Review:** full — new job; concurrency and idempotency.
- **Done when:**
  - every FR-6 and FR-7 scenario has a passing test;
  - the MySQL spec is written and skip-gated, and its guard runs only on a schema whose name ends in `_it` and refuses the TEST and PROD hosts (amended 2026-12-09, Santi, after the T-5 review);
  - the server commands are green.
- **Skills:** nestjs-production, nestjs-data, nestjs-testing, tdd

## T-6: Pace every release send and add a stop signal
- **Status:** [x]
- **Size:** M
- **Depends on:** T-5
- **Requirements:** FR-8, "February batch" (BUT not one call per result; AND IT MUST exactly once with back-off), NFR-1
- **Design refs:** design.md § 7.8; DD-6; P-10, P-18, P-19; judgment C-1, C-2, N-1, N-6
- **Scope:**
  - `release.service.ts`:
    - a per-send gate (claim → send → ack per round, with `lastSendEndedAt` and the gap counted from the previous send's end);
    - each call keeps its own options;
    - `stop()`;
    - a claim that returns fewer than 50 rows ends the drain.
  - `release-sweeper.ts`: calls `stop()` first in `beforeApplicationShutdown`.
  - `release.config.ts`: `RELEASE_BATCH_PAUSE_MS` (default 3000; `0` = no pause).
  - `env.validation.ts`, `.env.example`, `docs/infrastructure.md`.
  - `releases.controller.ts`: Swagger text with the Admin retry bound.
  - Backend route: lead `nestjs-production` · tests `nestjs-testing`.
- **Tests:**
  - **Simulation:** 2,000 queued releases against a fake feed:
    - about 40 calls, each with at most 50 items;
    - a pause between consecutive sends through the injected `RELEASE_PAUSE`;
    - every row sent once;
    - a refused call retried with back-off.
  - Sweeper-driven `dispatch({maxRounds:1})` calls back to back are paced.
  - Two concurrent `dispatch` calls interleave by round, and each keeps its own `maxRounds` / `ignoreBackoff`.
  - `stop()` resolves queued waits with no claim; shutdown waits for at most one in-flight send.
  - An idle call pays no gap.
- **Verification:** the server command.
- **Falsifier:**
  - put the pause between rounds of one call only → the sweeper-path test sees no pause, red;
  - make a concurrent call join the running one → the `ignoreBackoff` test is red;
  - omit `stop()` → the shutdown test waits on a queued round, red.
- **Red run:** predicted — greenfield artifact (observed in T-6).
- **Disqualifier:**
  - a simulation with real timers (flaky; use the injected pause);
  - a call count measured on fewer than 51 rows (cannot show batching).
- **Consumers:** `release-sweeper.spec.ts`, `release.service.spec.ts`, `assessment-releases.e2e-spec.ts` (`:124,191,216,308,340,362`), `releases.controller` specs.
- **Review:** full — the outbound path to Reporting.
- **Done when:**
  - the simulation shows ≤ 40 calls for 2,000 rows with pauses;
  - every path is paced;
  - the shutdown bound holds;
  - the server command is green.
- **Skills:** nestjs-production, nestjs-testing

## T-7: Add the Admin's finish after the close and "Release as is"
- **Status:** [x]
- **Size:** M
- **Depends on:** T-6
- **Requirements:**
  - FR-10: "Admin reviews and finishes", "Admin releases as is" (BUT not without the confirmation, owned by the client in T-12; AND IT MUST 403 / 409 `ASSESSMENT_NOT_UNFINISHED`, including an ended membership), "Admin finishes with fields still unreviewed" (409 `ASSESSMENT_FIELDS_UNREVIEWED`).
  - FR-9, the "offer the actions to ADMIN only" clause.
  - NFR-7.
- **Design refs:** design.md § 6, § 7.1 ("Step 1 closed" row), § 7.5; P-8; judgment S-6, S-8, W-4
- **Scope:**
  - `assessment.service.ts`:
    - Finish after the close for an Admin acting as Assessor, via `closeOutcome`; `not_finished` gives 409 with the field list;
    - `releaseAsIs`, with the ADMIN check in the service, the round-1 membership not ended, and the never-opened pin.
  - `assessment.controller.ts`: `POST …/assessment/release-as-is` and `@ApiErrorResponses`.
  - `src/common/error-codes.ts`, `assessment.errors.ts`.
  - The OpenAPI e2e.
  - Rewrite `assessment-admin-acting.e2e-spec.ts:69-130`.
  - **Amended 2026-12-09 (Santi, T-4 gate):** the Admin finish after the close and `releaseAsIs` upsert the Admin's `assessment_reviewers` row (`as_admin = 1`; `last_change_at` unchanged) in the same transaction, and the round-1 Admin-finish answer carries `signoffs[]` and the reviewers-table `assessedBy` (design § 6, § 7.10). Forward pointer from T-3: the re-pointed Admin-after-close fixtures (`assessment-releases`, the Admin race in `assessment-concurrency`, `assessment-round-one-delete`) may change under `closeOutcome`.
  - Backend route: lead `nestjs-feature` · auth `nestjs-auth` · tests `nestjs-testing`.
- **Tests:** e2e, one per role and route:
  - ADMIN → 200;
  - ASSESSOR, LEAD_ASSESSOR, TPB, PPU and PROGRAM → 403;
  - an ADMIN with no acting role on finish → as today;
  - release-as-is on a result that is not unfinished → 409;
  - on an ended membership → 409;
  - on a never-opened result → `quality_assessed` with `created_by` = Admin and the `release_as_is` audit row;
  - an Admin finish with a grey uncommented field after the close → 409 naming it;
  - an Admin finish with a comment → `returned`.
- **Verification:** the server command and the e2e command.
- **Falsifier:** remove the in-service ADMIN check → a direct service call by an ASSESSOR succeeds, red. Drop the "membership not ended" check → the ended-membership 409 test is red.
- **Red run:** predicted — greenfield artifact (observed in T-7).
- **Disqualifier:** a 403 proven only by the controller guard (the service check is required); e2e with a mocked service.
- **Consumers:** `openapi.e2e-spec.ts`, `test/support/assessment-app.ts`, `assessment-admin-acting.e2e-spec.ts`.
- **Review:** lenses (security + correctness) — role-gated write that releases to Reporting.
- **Done when:**
  - the role matrix passes;
  - both 409 codes are registered in OpenAPI;
  - the server commands are green.
- **Skills:** nestjs-feature, nestjs-auth, nestjs-testing

## T-8: Guard the round-2 load and carry not-finished results
- **Status:** [x]
- **Size:** M
- **Depends on:** T-7
- **Requirements:** FR-11: "Untouched result goes to the Lead" (BUT no other entry change), "Round 1 not fully closed yet" (BUT no drop; AND IT MUST accept the load after the close); NFR-4 (load branches)
- **Design refs:** design.md § 7.7 (guard, carry, unit-of-work order, kind readers, re-run); DD-7; P-15, P-20, P-21
- **Scope:**
  - `server/src/ingestion/load-rules.ts`: `carried` placed before rule 2; `CycleMembership.roundOneUnfinishedAt`.
  - `load-runner.ts:483,554-571`.
  - `loads.service.ts`: the preview count and the 409 `LOAD_ROUND_ONE_OPEN` guard (`:405-413`, `:425`, `:459`).
  - `loads.store.ts`: the guard query and the membership read.
  - `loads.unit-of-work.ts`: end `not_finished` before `insertMembership` in one transaction (`:135`, `:494-518`).
  - `loads.controller.ts`: `@ApiErrorResponses`.
  - `error-codes.ts`.
  - Backend route: lead `nestjs-data` · tests `nestjs-testing`.
- **Tests:**
  - `skipVerdict` order is pinned (`carried` before rule 2);
  - a carried KP is never re-classified;
  - the guard refuses with the count, the preview shows it, and the load is accepted after the close;
  - the unit of work ends round 1 before the insert (unique key);
  - an e2e re-run of the same load is idempotent;
  - the existing load suites are unchanged.
- **Verification:** the server command and the e2e command.
- **Falsifier:** place `carried` after rule 2 → the carry test gets `ALREADY_IN_THIS_TIMELINE`, red. Insert before the end → a unique-key violation in the unit-of-work test.
- **Red run:** predicted — greenfield artifact (observed in T-8).
- **Disqualifier:** a carry test whose round-1 membership is already ended (bypasses rule 2); edited existing load assertions.
- **Consumers:** `load-rules.spec.ts`, `load-runner` specs, `loads.service` specs, `loads.unit-of-work` specs, load e2e suites, `openapi.e2e-spec.ts`.
- **Review:** full — shared load path for every timeline.
- **Done when:**
  - every FR-11 load scenario passes;
  - the existing load suites are unchanged and green.
- **Skills:** nestjs-data, nestjs-testing

## T-9: Give the Lead full scope on carried results and mark round-1 fields nobody reviewed
- **Status:** [x]
- **Size:** M
- **Depends on:** T-8
- **Requirements:** FR-11, "the Lead can validate and comment on every Assessed field" (AND IT MUST core-only elsewhere); FR-12, "Returned with gaps" (AND no other field carries the mark)
- **Design refs:** design.md § 7.7 (Lead scope, Not reviewed in round 1); DD-8; P-16 (server)
- **Scope:**
  - `round-two-rules.ts`: `isActionable(field, scope)`.
  - The server sites of P-16 take `leadScope`; the TPB and PPU sites stay core-only.
  - `assessment-view.ts`: `leadScope`, `notReviewedInRoundOne` read from the kept `round_one_unreviewed_keys`.
  - Models.
  - Backend route: lead `nestjs` · tests `nestjs-testing`.
- **Tests:**
  - an `all`-scope Lead validates and comments a non-core field;
  - a `core`-scope Lead still gets `ASSESSMENT_FIELD_NOT_CORE`;
  - TPB and PPU stay core-only;
  - with `core` scope, only listed core fields are tagged;
  - a never-opened carried result tags all fields;
  - an `all`-scope Lead's escalate decision on a non-core field is refused with 409 `ASSESSMENT_FIELD_NOT_CORE` (amended 2026-12-09, Santi: escalation stays core-only, design § 7.7);
  - the round-2 suites are unchanged.
- **Verification:** the server command and the e2e command.
- **Falsifier:** pass `scope = all` everywhere → the core-scope test accepts a non-core write, red. Recompute the keys at read time → after a later comment change the tag set differs, red.
- **Red run:** predicted — greenfield artifact (observed in T-9).
- **Disqualifier:** scope tests with only core fields in the config.
- **Consumers:** the round-2 suites (`round-two-*.spec.ts`, `assessment-admin-acting.e2e-spec.ts:315`): unchanged.
- **Review:** full — touches every round-2 guard.
- **Done when:**
  - every P-16 server site is covered by a test;
  - the round-2 suites are unchanged and green.
- **Skills:** nestjs, nestjs-testing

## T-10: Email assessors three days before step 1 closes
- **Status:** [x]
- **Size:** M
- **Depends on:** T-9
- **Requirements:** FR-13, "Reminder" (BUT not to fully signed-off assessors; AND IT MUST nothing when email is off, never twice)
- **Design refs:** design.md § 7.4 (moment, order, recipients); P-12, P-13; judgment W-2, W-3
- **Scope:**
  - New `step-close-reminder.ts`: the moment on Rome date strings, the recipients through the worklist access logic, the email body.
  - `step-close.service.ts`: claim with `INSERT IGNORE` first, then send.
  - `notifications.module.ts`: exports `EmailClient`.
  - Backend route: lead `nestjs` · tests `nestjs-testing`.
- **Tests:**
  - **Moment:** for a close on 14 Dec 23:59 it is 11 Dec 23:59, including a close across the DST change.
  - **Sending:** one email per recipient, with the list and links.
  - **Exclusions:** no email to a user whose covered results all have a sign-off; ADMIN is excluded.
  - **Off and once:** `disabled` sends nothing but keeps the row; a second run sends nothing; a `failed` send is counted, not retried.
  - **Differential test:** the recipient set equals the worklist scope on the same fixture. This settles P-12.
- **Verification:** the server command.
- **Falsifier:** compute the moment as `closes_at - 72h` in UTC → the DST case is off by one hour, red. Write the marker after sending → the "second run" test on a crash between send and marker sends twice, red.
- **Red run:** predicted — greenfield artifact (observed in T-10).
- **Disqualifier:** a recipient test that builds its own scope instead of comparing with the worklist logic.
- **Consumers:** `notifications.module.ts` importers (`users.module.ts`).
- **Review:** checklist — bounded, email off by default in e2e.
- **Done when:**
  - every FR-13 clause has a passing test;
  - P-12 is recorded as settled in `execution.md`;
  - the server command is green.
- **Skills:** nestjs, nestjs-testing

## T-11: Client models, Results and Overview
- **Status:** [x]
- **Size:** M
- **Depends on:** T-4
- **Requirements:** FR-5 (Results meta; the Overview-row clause was dropped 2026-12-10); FR-9 (status label, pill, filter, Overview count); FR-2 (Assessed after a sign-off in lists)
- **Design refs:** design.md § 8 (Results, Overview, aside meta), § 9, § 7.6 (client grep list); P-6 (client), P-14 (client)
- **Scope:**
  - `core/api/assessment.models.ts`: `QaStatus` `not_finished`, `assessedBy: Person[]`, `Signoff`.
  - `results/qa-status.ts`, `results.mapper.ts`, `results-store.ts`, `results-table.ts`, `results-view.ts`.
  - `overview-live.ts`, `overview-view.ts`.
  - `sp-format.ts` (`not_finished` never shown to the program).
  - The client files of the § 7.6 grep. The comment-state hits (`sp-comment-thread.ts`) are confirmed unchanged.
  - Design route: lead `impeccable-bridge` · page mode product UI · `ENV-1` · platform web · tokens from `docs/ux-ui/design.md`, no new token.
- **Tests:**
  - `results.mapper` maps several names to "A, B";
  - the `not_finished` pill and label appear;
  - the filter option comes from the server list;
  - the Overview counts `not_finished` for an Admin;
  - the existing results and overview specs stay green.
- **Verification:** the client command.
- **Falsifier:** map only `assessedBy[0]` → the "A, B" test shows "A", red.
- **Red run:** predicted — greenfield artifact (observed in T-11).
- **Disqualifier:** jsdom layout claims (layout is checked at G-1).
- **Consumers:** `results.mapper.spec.ts:31`, `sp-format.removed.spec.ts:14`, the overview specs, `review.round2-fixture.ts`, `review.round2-judge-fixture.ts`, `review.mock.ts` (the type change).
- **Review:** checklist — read-only UI over a fixed contract.
- **Done when:**
  - the client command is green;
  - every listed client file compiles against `Person[]`;
  - the evidence sentence of `design-routing.md` is recorded.
- **Skills:** angular-developer, tailwind-design-system, impeccable-bridge

## T-12: Client Review: sign-off notice, Finish copy, Admin actions and Lead tags
- **Status:** [x]
- **Size:** M
- **Depends on:** T-7, T-9, T-11
- **Requirements:**
  - FR-2: the Finish confirm and toast; the page stays writable after a sign-off.
  - FR-3: no round-1 auto-end confirm.
  - FR-4: the notice.
  - FR-10: the Admin banner; "Release as is" with confirmation (the BUT "not without the confirmation step"); the 409 field list.
  - FR-11 / FR-12 in the UI: the `all` scope; the "Not reviewed in round 1" tag.
- **Design refs:** design.md § 8 (Review rows); P-16 (client lines, UNVERIFIED: first step re-reads them)
- **Scope:**
  - `pages/workspace/review/`: `review-footer.*`, `review-view.*`, `review.mapper.ts`, `review-store.ts`, `review-aside.html`.
  - Lead: `leadContext`, check-all keys, `field-state.ts` blockers.
  - `core/api/assessment-api.ts`: `releaseAsIs`.
  - Rewrite `review-view.spec.ts:464,483,533,536,903` (the removed "Finish as Quality Assessed?").
  - First step: re-read the P-16 client lines and record them in `execution.md`.
  - Design route: lead `impeccable-bridge` · page mode product UI · `ENV-1` · platform web · reuse `qa-dialog` and the existing notice and pill patterns.
- **Tests:**
  - after a sign-off the view stays writable and the notice lists the signers with "changed later by";
  - no auto-end confirm in round 1;
  - the "Finish anyway" copy mentions Not finished in round 1;
  - the Admin banner appears on a `not_finished` result, and "Release as is" opens `qa-dialog` before the API call;
  - the 409 `ASSESSMENT_FIELDS_UNREVIEWED` shows the field list;
  - an `all`-scope Lead can act on a non-core field, and the tag appears only on listed fields;
  - the escalate option is not offered on a non-core field (amended 2026-12-09, Santi: escalation stays core-only, design § 7.7);
- **Verification:** the client command, plus the UI HITL pause at G-1 (wording, 360 px, dark mode).
- **Falsifier:** call `releaseAsIs` on click with no dialog → the "dialog before API" test is red.
- **Red run:** predicted — greenfield artifact (observed in T-12).
- **Disqualifier:** jsdom judging layout or contrast (G-1 owns it).
- **Consumers:** `review-view.spec.ts`, the review store and mapper specs, `field-state.spec.ts`.
- **Review:** full — reverses shipped UI and adds an Admin action.
- **Done when:**
  - the client command is green;
  - P-16 client lines are recorded;
  - the evidence sentence is recorded.
- **Skills:** angular-developer, tailwind-design-system, impeccable-bridge

## T-13: Client Results: the Admin's "Release as is" row action
- **Status:** [x]
- **Size:** S
- **Depends on:** T-7, T-11, T-12
- **Added:** 2026-12-09 by Santi, after the T-12 review found that design § 8's Results row ("The Admin row action 'Release as is' uses `qa-dialog`") was owned by no task.
- **Requirements:** FR-10, "Admin releases as is" (BUT not without the confirmation step); FR-9, "offer the actions to ADMIN only"
- **Design refs:** design.md § 6 (release-as-is row), § 8 (Results row)
- **Scope:**
  - `pages/workspace/results/`: a "Release as is" row action on a `not_finished` row, shown to ADMIN only; it opens `qa-dialog` and calls `releaseAsIs` (added to `core/api/assessment-api.ts` by T-12) only on confirm; the row refreshes after success; a 409 `ASSESSMENT_NOT_UNFINISHED` refreshes the row and shows a toast.
  - Reuse T-12's dialog wording and the existing row-action pattern.
  - Design route: lead `impeccable-bridge` · page mode product UI · `ENV-1` · platform web · no new token.
- **Tests:**
  - the action shows only for ADMIN and only on a `not_finished` row;
  - it opens `qa-dialog` before any API call, and Cancel makes no call;
  - on confirm it calls `releaseAsIs` once and the row reads Quality Assessed;
  - a 409 `ASSESSMENT_NOT_UNFINISHED` refreshes the row.
- **Verification:** the client command.
- **Falsifier:** call `releaseAsIs` on click with no dialog → the "dialog before API" test is red.
- **Red run:** predicted — greenfield artifact (observed in T-13).
- **Disqualifier:** jsdom judging layout or contrast (G-1 owns it).
- **Consumers:** the results view, table and store specs.
- **Review:** full — an Admin action that releases to Reporting.
- **Done when:**
  - the client command is green;
  - the evidence sentence is recorded.
- **Skills:** angular-developer, tailwind-design-system, impeccable-bridge

## T-14: Close the validation warnings in code (W-1, W-2, W-8)
- **Status:** [x]
- **Size:** S
- **Depends on:** T-13
- **Added:** 2026-12-10 by Santi, after `/akili-validate` (`validation-report.md` W-1, W-2, W-8).
- **Requirements:** NFR-5 (the `step_close` observability, design § 7.3 "Release refusals", § 7.9); `server/AGENTS.md` module-boundary rule; the repo's type correctness
- **Design refs:** design.md § 7.3 (Release refusals), § 7.4, § 7.9
- **Scope:**
  - **W-1:** type the five new test-only `tsc --noEmit` errors so they disappear (`assessment-validations.service.spec.ts:905` ×2, `step-close.mysql.spec.ts:513`, `test/assessment-releases.e2e-spec.ts:362`, `test/ingestion-reporting-state.e2e-spec.ts:33`). No behavior change, no assertion change. The 29 pre-existing errors are out of scope.
  - **W-2:** after the close's un-awaited dispatch settles, log one `step_close_releases` line per sweep with the dispatch counts, including `refused=…` (design § 7.3, § 7.9). Still never awaited by the sweep.
  - **W-8:** move what the reminder borrows from `notifications/access-email.ts` (email palette, `escape`) into a small shared file in `notifications/` exported for both, so `assessment` no longer imports another module's internals.
  - Backend route: lead `nestjs` · tests `nestjs-testing`.
- **Tests:**
  - `tsc --noEmit -p tsconfig.json` reports no error in the five listed files (the count drops to the 29 of `origin/staging`, or fewer);
  - a service test: after a close with a refused release, the `step_close_releases` line carries `refused=1`, and the sweep did not await the dispatch;
  - the reminder and access-email specs stay green with the shared import.
- **Verification:** the server command and the e2e command, plus `cd server && npx tsc --noEmit -p tsconfig.json`.
- **Falsifier:** drop the `refused` count from the line → the new log test is red.
- **Red run:** predicted — greenfield artifact (observed in T-14).
- **Disqualifier:** a type fix that weakens an assertion (`as any`, deleted checks).
- **Consumers:** `step-close.service.spec.ts`, `step-close-reminder.spec.ts`, `access-email.spec.ts`, the five files of W-1.
- **Review:** full — touches observability and a module boundary.
- **Done when:**
  - the five new `tsc` errors are gone;
  - the `step_close_releases` line exists with `refused=`;
  - `assessment` imports nothing internal from `notifications/access-email.ts`;
  - the server commands are green.
- **Skills:** nestjs, nestjs-testing

## G-1: Human checks on qatest (MySQL through the qatest deploy, then the walk)
- **Status:** [x] (2026-12-10, Santi — closed with a note: step 4 is proven by the automated suites only; see `execution.md` → G-1 log)
- **Depends on:** T-10, T-11, T-12, T-13, T-14; the merge to `dev` after the superseded branch leaves `dev` (proposal R-3, Yeck)
- **Requirements:** NFR-6; the MySQL concurrency gate of NFR-2; the UI defect class of requirements § 7; FR-1..FR-13 end to end
- **Check:**
  1. **MySQL — proven through qatest (amended 2026-12-10, Santi: the organization does not allow creating a database; all testing runs on qatest.ciat.cgiar.org and its TEST database):**
     - the deploy of this branch to qatest applies 0019 over the superseded 0019 already there — this is the migration proof (it must apply without error; record the deploy and the `__drizzle_migrations` row);
     - after the deploy, read-only checks on the TEST data: `assessment_reviewers` holds the backfilled reviewers (including a finisher who wrote nothing), and `timeline_step_jobs` is empty before the first close;
     - concurrency is checked by the qatest walk (step 2): two assessors at the same time, the close runs once (one `close` row in `timeline_step_jobs`), and each ended result has exactly one row in `assessment_releases`;
     - **not run, accepted risk:** the down → re-apply of 0019 (destructive on TEST) and the automated `step-close.mysql.spec.ts` (it writes and deletes data; its guard refuses any non-local, non-`_it` database by design). In an incident, prefer hiding the feature over running the down script.
  2. **qatest walk:** two assessors comment and sign off one result, and one signs off another. After step 1 closes (use a complementary batch closing within minutes):
     - the result with comments reads Returned to program once step 2 starts;
     - the result with all fields green reads Quality Assessed;
     - a never-opened result reads Not finished in round 1.
  3. **Admin and Lead:** the Admin releases one result as is. The step-3 load carries an untouched result, and the Lead sees all its fields.
  4. **Reminder and pacing:** the reminder email arrives three days before the close. Releases are paced in the logs.
  5. **UI:** wording, 360 px and dark mode.
- **Owner:** Santi. Agent runs on qatest only with Yeck's recorded OK, as on 2026-12-09.

---

## Coverage (scenario and clause level)

| Requirement | Scenario / clause | Task |
|---|---|---|
| FR-1 | B comments after A signed off; BUT not refused; AND IT MUST `step_closed` after close | T-3 |
| FR-1 | B cannot withdraw A's comment; BUT A's comment unchanged | T-3 |
| FR-2 | A signs off; BUT no release, end or visibility; AND IT MUST 409 `ASSESSMENT_CORE_UNCOMMENTED` | T-3 (status Assessed: T-4) |
| FR-2 | Two sign-offs; BUT no 409 `ASSESSMENT_FINISHED` | T-3 |
| FR-2 | Signing off again (time updated, listed once) | T-3, T-4 |
| FR-2 | Confirm copy, toast, writable after a sign-off | T-12 |
| FR-3 | Last core field turns green; BUT no end or release; AND IT MUST round-2 unchanged | T-3 (UI confirm removed: T-12) |
| FR-4 | B changes after A's sign-off; a signer's own write excluded | T-4 (server), T-12 (notice) |
| FR-4 | Nobody signed off | T-4, T-12 |
| FR-5 | Two assessors; BUT not an opener; AND IT MUST no names to PROGRAM | T-3 (data), T-4 (server), T-11 (lists), T-12 (aside) |
| FR-6 | Comments, all reviewed (returned, `not_qaed`, visible without identity, by the system) | T-2 (end core), T-5 |
| FR-6 | No comments, all reviewed (QA'd, `qaed`) | T-5 |
| FR-6 | No comments, unreviewed; BUT no QA'd, no release | T-5 |
| FR-6 | Comments with unreviewed fields (keys kept) | T-5 |
| FR-6 | Complementary batch | T-5 |
| FR-7 | Interrupted; BUT not twice | T-5 |
| FR-7 | Results ended before this change | T-5 |
| FR-7 | Dates of a closed step; AND IT MUST record the close | T-5 (date lock is existing behavior, pinned by a test) |
| FR-8 | February batch; BUT not one call per result; AND IT MUST exactly once with back-off | T-6 |
| FR-9 | Admin sees the list (status, filter, count) | T-4 (server), T-11 (client) |
| FR-9 | AND IT MUST actions ADMIN only (403) | T-7 |
| FR-10 | Admin reviews and finishes | T-7, T-12 |
| FR-10 | Admin releases as is; BUT not without confirmation | T-7 (server), T-12 (Review dialog), T-13 (Results row action) |
| FR-10 | AND IT MUST 403 non-Admin; 409 `ASSESSMENT_NOT_UNFINISHED` incl. ended membership | T-7 |
| FR-10 | Admin finishes with fields still unreviewed → 409 `ASSESSMENT_FIELDS_UNREVIEWED` | T-7, T-12 |
| FR-11 | Untouched result goes to the Lead; BUT no other entry change | T-8 |
| FR-11 | Lead reviews all fields; AND IT MUST core-only elsewhere | T-9, T-12 |
| FR-11 | Round 1 not fully closed yet; BUT no drop; AND IT MUST accept after the close | T-8 |
| FR-12 | Returned with gaps; AND no other field tagged | T-9, T-12 |
| FR-13 | Reminder; BUT not to signed-off assessors; AND IT MUST nothing when off, never twice | T-10 |
| NFR-1 | 2,000 releases ≤ 40 calls, paced | T-6 |
| NFR-2 | 0 double ends or releases | T-2, T-5 (MySQL spec at G-1) |
| NFR-3 | Ended within 15 min | T-5 |
| NFR-4 | Rounds 2–5 suites unchanged | T-3, T-8, T-9 (each Done criterion) |
| NFR-5 | `step_close` and pacing logs | T-5, T-6 |
| NFR-6 | Migration with or without the superseded 0019 | T-1, G-1 |
| NFR-7 | 403 per route | T-7 |
