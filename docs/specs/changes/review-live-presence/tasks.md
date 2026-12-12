# Review presence — Tasks

Branch `feat/review-presence` (worktree `D:\PRMS\onecgiar_qa-presence`), from `origin/staging` at `906b7ce6`. Commits: `<emoji> <type>(<module>) [SPEC:changes/review-live-presence]: <present tense> (T-n)`.

## Dependency graph

```
T-1 → T-2 → T-3 ─┐
T-4 ─────────────┼→ T-5 → T-6 → T-7
```

T-4 (client http/models) does not depend on the server tasks and may run in parallel with T-1..T-3. T-5 needs the answer shape from T-3 and the client API from T-4. T-7 is the human check on qatest.

## T-1: Add the `review_presence` table, migration 0021 and the pure presence rules

- **Status:** [x]
- **Size:** M
- **Depends on:** none
- **Requirements:** FR-1 (Someone leaves: 70 s bound; Several reviewers: arrival order; "never the caller"), FR-2 (Own changes; BUT sign-off alone; Several changers order; Rounds without the change record), NFR-2 (bounded rows)
- **Design refs:** design.md § 5, § 6 (`readAt`, `changes` rules), DD-1, DD-2, DD-4, DD-6
- **Scope:**
  - `server/src/database/drizzle/schema/review-presence.ts` (+ export in `index.ts`); FKs to `timeline_results.id` (bigint unsigned) and `users.id` (int unsigned), default `no action`; PK (`membership_id`, `user_id`); index on `seen_at`.
  - `server/drizzle/0021_review_presence.sql`, `server/drizzle/rollback/0021_review_presence.down.sql`, `server/drizzle/meta/_journal.json` entry and `meta/0021_snapshot.json` (generated with drizzle-kit, never hand-written).
  - `server/src/database/drizzle/schema/schema.spec.ts`: migration count 20 → 21, a row for the new table.
  - `server/src/assessment/presence-rules.ts` (pure): `liveCutoff(now)`, `othersPresent(rows, callerId)`, `changesSince(reviewers, callerId, since, round)`.
  - Not touched: any existing table or migration.
  - Backend route: data — Drizzle schema + migration + pure rules · lead nestjs-data · support nestjs-testing · test-first.
- **Tests:** `presence-rules.spec.ts` (fake clock); `schema.spec.ts` additions.
- **Verification:** `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot`
- **Falsifier:**
  - Change `liveCutoff` to 60 s → the case "seen 46 s ago is gone" goes red.
  - Drop the `callerId` filter → the case "caller never in `present`" goes red.
  - Count `lastChangeAt === null` rows (sign-off only) as changes → the "sign-off alone" case goes red.
  - Return changes in round 2 → the round-2 case goes red.
  - Fixture: three users seen at 10 s, 44 s and 46 s ago; reviewer rows with `lastChangeAt` null, equal to `since`, 1 s before `since`, and one for the caller.
- **Red run:** predicted — greenfield artifact (observed in T-1): the rules spec fails on its import before `presence-rules.ts` exists, then on the assertions against a stub that returns `[]`. The assertion-level red is quoted in `execution.md`.
- **Disqualifier:**
  - A fixture where every row is live, or every reviewer row is newer than `since`, so a mutated cut-off or comparison reads the same.
  - A schema test that only checks that the file exists.
- **Consumers:** `server/src/database/drizzle/schema/schema.spec.ts` (pins the migration count at `:310`).
- **Review:** full — new table and migration on shared `server/src/database/**`.
- **Done when:**
  - The migration and down script are generated and the journal entry is present.
  - `schema.spec.ts` passes with 21 files.
  - Every falsifier was applied once and seen red, then reverted.
  - The assertion-level red is quoted in `execution.md`.
- **Skills:** nestjs-data, nestjs-testing, tdd

## T-2: Add the presence store (Drizzle adapter) and the sweeper

- **Status:** [x]
- **Size:** M
- **Depends on:** T-1
- **Requirements:** FR-1 (Several reviewers: arrival order; Someone leaves), FR-4 (leave = drop), NFR-1 (one-statement upsert), NFR-2 (idle rows deleted after 10 min)
- **Design refs:** design.md § 5 (upsert in one statement, assignment order), § 7 (sweeper), DD-1, DD-2
- **Scope:**
  - `server/src/assessment/presence.store.ts`: the `PRESENCE_STORE` port, with `upsert`, `drop`, `live(membershipId, cutoff)` (joined to `users.nickname`) and `deleteIdle(before)`, plus the Drizzle adapter.
  - `presence-sweeper.ts`: follows the `release-sweeper.ts` pattern (self-rescheduling `setTimeout`, `unref`, re-armed after an error, cleared in `beforeApplicationShutdown`, module clock).
  - Not touched: `release-sweeper.ts`, other stores.
  - Backend route: data — store port + Drizzle adapter + timer · lead nestjs-data · support nestjs-testing.
- **Tests:** `presence.store.spec.ts` (SQL shape with the repo's store-test style: the statement order of the upsert, `arrived_at` before `seen_at`, the join selects no email or name), `presence-sweeper.spec.ts` (fake timers, as `release-sweeper.spec.ts`).
- **Verification:** `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot`
- **Falsifier:**
  - Swap the order of the `arrived_at` and `seen_at` assignments → the "assignment order" assertion goes red.
  - Select `users.email` in `live` → the privacy assertion (no column other than id, nickname, as_admin, arrived_at) goes red.
  - Use `setInterval` → the sweeper spec's "re-armed after a sweep ends" case goes red.
- **Red run:** predicted — greenfield artifact (observed in T-2).
- **Disqualifier:**
  - Store tests that mock the query builder so completely that the generated SQL is never inspected.
  - Sweeper tests that never advance the fake clock past the interval.
- **Consumers:** none (new symbols only).
- **Review:** checklist — follows the existing store and sweeper patterns.
- **Done when:** the specs are green, each falsifier was seen red and then reverted, and the SQL shape is asserted. MySQL behaviour is checked on qatest at T-7, because the team has no local DB (`docs/infrastructure.md` § 5).
- **Skills:** nestjs-data, nestjs-testing

## T-3: Serve the presence routes and `readAt` on the view

- **Status:** [x]
- **Size:** M
- **Depends on:** T-2
- **Requirements:**
  - FR-1: Access (same 404, no label); Who never appears (read-only Admin, step closed, finished; a read-only user MAY see others); Different rounds; Hidden tab (server side: a non-writable or absent beat drops the row).
  - FR-2: A approves everything (server `changes`); Several changers; Own changes; sign-off alone; round 2.
  - FR-4: Switch result (DELETE).
  - NFR-1: ≤ 6 statements per beat.
  - NFR-3: no email, name or log line.
- **Design refs:** design.md § 6, § 7, DD-3, DD-4, DD-5; Premise Ledger P-3, P-4, P-5, P-11, U-1, K-1
- **Scope:**
  - `assessment.service.ts`: add `resolvePresence()`, and stamp `readAt` before the first statement of `open` (floored, minus 2 s).
  - `presence.service.ts`, `presence.controller.ts`: class-level `@ReadAccess()`, `@ApiActingRole()` on each route, and the OpenAPI responses 200/204/400/404 declared as the other routes do.
  - `assessment.module.ts`: wiring; `models/`: the OpenAPI model of the presence answer.
  - Not touched: the write paths and `writeDecision`.
  - First step: settle U-1 (count the auth guard's statements on a cache miss) and write the measured count into `execution.md`.
  - Backend route: feature — controller + service over the existing scope resolver · lead nestjs-feature · support nestjs-testing, nestjs-data.
- **Tests:**
  - `presence.service.spec.ts`: writable → upsert; read-only Admin → drop and still gets the list; finished own assessment → drop; step closed → drop; caller excluded; `changes` only in round 1 and only with `since`.
  - A statement-counting fake asserting ≤ 6 in round 1 with an assessment row.
  - `server/test/presence.e2e-spec.ts`: an out-of-scope result gives the same 404 body as `GET …/assessment`; `X-Acting-Role` honoured; the answer has no email.
  - `assessment-view.e2e-spec.ts`: `readAt` is present and not later than the response time.
- **Verification:** `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot && pnpm test:e2e --reporter=dot`
- **Falsifier:**
  - Use `decision.writable` without `!finished` → the "finished review drops" case goes red.
  - Skip the `drop` on a non-writable beat → the "Act-as → Read only disappears" case goes red.
  - Stamp `readAt` after the reads → the readAt-before-reads unit case goes red (a clock fake that advances on each store call).
  - Resolve the membership without `round` → the round-2-vs-round-1 case goes red.
  - Fixture: one membership with an assessment row whose status flips between `pending` and `quality_assessed`, and two rounds of the same result.
- **Red run:** predicted — greenfield artifact (observed in T-3). The `readAt` case on `assessment-view.e2e-spec.ts` is red before the change (`expected undefined to be defined`) and is quoted at the start of T-3.
- **Disqualifier:**
  - Service tests that stub `resolvePresence` itself, so the finished and writable rule is never run.
  - An e2e 404 check that compares status codes only and not the body.
- **Consumers:**
  - `server/test/assessment-view.e2e-spec.ts`, `assessment-comments.e2e-spec.ts`, `assessment-ends.e2e-spec.ts`, `ai-suggestions.e2e-spec.ts`, `sp-view.e2e-spec.ts` (call the view route).
  - `server/test/openapi.e2e-spec.ts` (declared responses per operation).
  - `server/src/assessment/assessment.service.spec.ts`, `assessment-reviewers.service.spec.ts`, `assessment-validations.service.spec.ts`, `assessment-lead-scope.service.spec.ts` (call `open`).
  - Command used to find them: `grep -rlE "results/[^/]+/assessment" server/test`; `grep -rln "open(" server/src/assessment/*.spec.ts`.
- **Review:** full — a new route on the assessment scope (role, 404 and privacy surface).
- **Done when:**
  - Both suites are green, including the full e2e run.
  - The statement count is measured and ≤ 6.
  - Each falsifier was seen red and then reverted.
  - The SP view answer is unchanged (`sp-view.e2e-spec.ts` green).
- **Skills:** nestjs-feature, nestjs-testing, nestjs-data

## T-4: Add the client presence API and the `NOT_A_WRITE` request token

- **Status:** [x]
- **Size:** S
- **Depends on:** none (shape from design § 6)
- **Requirements:** FR-5 (Offline write queue: BUT never queued or counted; Server error: no toast), FR-1 (acting header reaches the beat)
- **Design refs:** design.md § 8 (`NOT_A_WRITE`, `AssessmentApi`), § 9, DD-8; P-2, P-8
- **Scope:**
  - `client/src/app/core/http/request-context.ts`: add the `NOT_A_WRITE` token; `isWrite` returns false when it is set.
  - `client/src/app/core/api/assessment-api.ts`: `beat()` and `leave()` (path under `/assessment/presence`, `round` query, `silent()` + `NOT_A_WRITE`).
  - `assessment.models.ts`: `PresenceAnswer`, `readAt?` on `AssessmentView`.
  - Not touched: the interceptor logic itself.
- **Tests:**
  - `request-safety.interceptor.spec.ts`: a PUT with `NOT_A_WRITE` adds no `Idempotency-Key`, leaves `WriteEvents.inFlight`/`mark()` untouched, and is sent while a write of the same timeline sits in the unsent queue, without draining it.
  - An `acting-role` case: the presence URL gets `X-Acting-Role`.
- **Verification:** `cd client && npx ng build && npx ng test --watch=false`
- **Falsifier:**
  - Make `isWrite` ignore the token → the three interceptor assertions go red.
  - Change the path to `/presence` (outside `/assessment/`) → the acting-role case goes red.
  - Fixture: a queued `PUT …/timelines/7/results/1/assessment/validations` in the unsent queue, and a beat on the same timeline.
- **Red run:** predicted — greenfield artifact (observed in T-4): the token does not exist until T-4.
- **Disqualifier:** an interceptor test with an empty unsent queue, which cannot show the "waits behind queued writes" path.
- **Consumers:** `client/src/app/core/http/request-safety.interceptor.spec.ts`, `unsent-order.spec.ts`, `unsent-queue.spec.ts` (pin write handling; must stay green unchanged).
- **Review:** full — a change on the shared request-safety path (`core/http`).
- **Done when:** the build and the full client suite are green, the three named consumer specs pass unchanged, and each falsifier was seen red.
- **Skills:** angular-developer

## T-5: Run the presence beat and the Check-all guard in the review store

- **Status:** [x]
- **Size:** M
- **Depends on:** T-3, T-4
- **Requirements:**
  - FR-1: Hidden tab (stop / beat at once on visible); Different rounds (key).
  - FR-2: BUT no self re-read; notice stays after a single-field tap; AND IT MUST: the 2 s edge.
  - FR-3: all clauses.
  - FR-4: Switch result; leave on another round.
  - FR-5: two failed beats clear; no toast.
  - NFR-2: at least 5 s between immediate beats; the visibility beat is exempt.
- **Design refs:** design.md § 8 (`ReviewPresence`, `ReviewStore`), DD-2, DD-4, DD-7; P-13, L-1, S-1
- **Scope:**
  - `client/src/app/pages/workspace/review/review-presence.ts` (component-scoped service).
  - `review-store.ts`: public `refresh()` + `refreshing`; public `outdated`; the `setAllValidated` guard with the toast text from FR-3.
  - First step: settle S-1. Enumerate the readers of `store.view()` / `this.view()` and record the list in `execution.md`.
  - Not touched: single-field `setValidated`, and the round-2 escalated retry.
- **Tests:**
  - `review-presence.spec.ts` (fake timers, a stubbed `document.visibilityState`, deferred answers):
    - beats at 0/20/40 s;
    - none while hidden;
    - immediate on visible;
    - a new key leaves the old key and clears state;
    - a stale answer is dropped;
    - two failures clear;
    - immediate beats are at least 5 s apart.
  - `review-store.spec.ts`:
    - Check all with `outdated` re-reads and writes nothing;
    - with `outdated` false it writes on the first tap (existing behaviour);
    - a single-field tap keeps `outdated`.
- **Verification:** `cd client && npx ng build && npx ng test --watch=false`
- **Falsifier:**
  - Remove the stale-answer guard → the "answer for 8605 lands after switching to 8568" case goes red (deferred answer).
  - Remove the `outdated` guard → the "no write" case goes red.
  - Beat while hidden → the hidden case goes red.
  - Never `leave()` on a round change → the round-switch case goes red.
  - Fixture: two results and two rounds of one result, and a deferred beat answer resolved after the switch.
- **Red run:** predicted — greenfield artifact (observed in T-5). The deferred-answer red must be an assertion red, not a timeout.
- **Disqualifier:**
  - Synchronous mocks for beat answers, which can never exercise the race.
  - A store test that sets `outdated` through a private field rather than the public signal.
- **Consumers:**
  - `client/src/app/pages/workspace/review/review-store.spec.ts`, `review-round-switch.spec.ts` (call `setAllValidated`; must stay green).
  - The 22 files that reference `AssessmentView` (`grep -rlw "AssessmentView" client/src`): the field is optional, and they are run through the full suite.
- **Review:** full — shared review-store state and timers.
- **Done when:**
  - The suite is green and the existing Check-all specs are unchanged.
  - Each falsifier was seen red at assertion level.
  - The S-1 list is recorded.
- **Skills:** angular-developer, tdd

## T-6: Show "Also here" and the change notice on the review page

- **Status:** [~]
- **Size:** S
- **Depends on:** T-5
- **Requirements:**
  - FR-1: Two assessors (label rule); Several reviewers (one line); UI states (absent, no loading, no error); responsive; polite live region.
  - FR-2: wording, relative time, Refresh with `[loading]`, several changers wording.
  - NFR-4.
- **Design refs:** design.md § 8 (`ReviewPresenceStrip`, states, tokens), DD-3
- **Scope:**
  - `review-presence-strip.ts` (inline template).
  - `review-view.ts/.html`: provide `ReviewPresence`; place the strip right after the sign-off strip (`review-view.html:81-91`).
  - No new tokens; English copy only.
  - Design route: existing surface · page mode unchanged · lead frontend conventions of `client/CLAUDE.md` + sign-off strip pattern · platform web.
- **Tests:** `review-presence-strip.spec.ts`:
  - absent with empty lists;
  - "Also here: A, Admin · N" with "Assessor #<id>" for a null nickname (the page label; amended 12-Dec);
  - round 1 notice "A, C changed this result 1 min ago." with Refresh;
  - no notice in round 2;
  - Refresh calls `store.refresh()` and shows loading;
  - `role="status"` + `aria-live="polite"`.
- **Verification:** `cd client && npx ng build && npx ng test --watch=false`; then a manual look in the browser at 390 / 768 / 1440 px against the sign-off strip.
- **Falsifier:**
  - Render the notice in round 2 → the round-2 case goes red.
  - Build the label from `nickname` directly instead of `reviewerLabel`/`reviewersLabel` → the null-nickname case no longer reads "Assessor #3" and goes red (amended 12-Dec: the 'Assessor' fallback argument only applies to an empty list, so the original falsifier could not go red).
- **Red run:** predicted — greenfield artifact (observed in T-6).
- **Disqualifier:** asserting class names instead of rendered text and attributes. Layout at 390 px is not measured by jsdom; it is checked by eye at T-6 and T-7.
- **Consumers:** `client/src/app/pages/workspace/review/review-view*.spec.ts` (render `ReviewView`; must stay green with the new provider).
- **Review:** checklist — a small presentational component on an existing pattern.
- **Done when:**
  - The suite is green.
  - Each falsifier was seen red.
  - Screenshots at 390, 768 and 1440 px are attached to `execution.md`, and the strip reads like the sign-off strip.
  - Evidence: "Design route followed; no new tokens; WCAG AA checked with the strip's existing token pair."
- **Skills:** angular-developer, tailwind-design-system

## T-7: Check presence with two accounts on qatest (human check)

- **Status:** [ ]
- **Size:** S
- **Depends on:** T-6, merged to `dev` and deployed by the qatest pipeline (which runs migration 0021)
- **Requirements:** FR-1..FR-5 end to end; NFR-1 p95 (read from the network panel); the defect class "two real browsers"
- **Design refs:** proposal.md § 12 (as superseded by requirements); design.md § 5 (migration on TEST)
- **Scope:** no code. Santi, with two accounts (assessor A and assessor B, or an assessor and an acting Admin), on qatest:
  1. Both open the same round-1 result → each sees the other within 25 s.
  2. A approves every field → within 25 s B sees the notice; Refresh paints everything green.
  3. B taps Uncheck all while the notice shows → nothing is written, and a toast appears.
  4. B closes the tab → A stops seeing B within 70 s.
  5. An Admin without Act-as opens it → nobody sees them.
  6. The SP view shows nothing new.
- **Tests:** none (manual).
- **Verification:** the six observations above, each with a screenshot or a timing note in `execution.md`.
- **Falsifier:** run step 1 with a read-only Admin instead of B → no "Also here" may appear. If it appears, the check fails.
- **Red run:** n/a (no test gate).
- **Disqualifier:** both accounts used in the same browser profile with a shared session (same user), or a check done before the deploy that ran 0021.
- **Consumers:** none (no shared symbol changed).
- **Review:** skip-eligible — claim to prove: the six observations are recorded with evidence; no code changes in this task.
- **Done when:** the six observations pass on qatest, and Santi gives the OK in `execution.md`.
- **Skills:** none

## Coverage map (scenario / clause → task)

| Requirement clause | Task(s) |
|---|---|
| FR-1 Two assessors (THEN ×2, BUT not self, AND IT MUST label) | T-1 (not self), T-3, T-6 (label), T-7 |
| FR-1 Several reviewers (order, one line) | T-1, T-2, T-6 |
| FR-1 Someone leaves (70 s; sooner on leave; tab close / sign-out by expiry; strip absent) | T-1, T-2, T-5, T-6, T-7 |
| FR-1 Hidden tab (gone ≤ 70 s; back ≤ 5 s) | T-3 (server drop), T-5 |
| FR-1 Who never appears (read-only Admin; AND IT MUST step closed / finished; BUT MAY see) | T-3, T-7 |
| FR-1 Different rounds (BUT must NOT mix) | T-3, T-5 |
| FR-1 Access (404; AND IT MUST NOT reveal) | T-3 |
| FR-1 UI states, responsive, live region | T-6 |
| FR-2 A approves everything (notice ≤ 25 s; Refresh; BUT no self re-read; AND IT MUST 2 s edge) | T-1, T-3, T-5, T-6, T-7 |
| FR-2 A tap still brings everything (notice stays) | T-5 |
| FR-2 Several changers | T-1, T-6 |
| FR-2 Own changes (BUT sign-off alone) | T-1 |
| FR-2 Rounds without the change record | T-1, T-6 |
| FR-3 B taps Uncheck all (re-read, no write; second tap writes unless notice returns; BUT no write on first tap) | T-5, T-7 |
| FR-4 Switch result | T-3, T-5 |
| FR-5 Server error (no toast; retry; clear after two failures) | T-4, T-5 |
| FR-5 Offline write queue (BUT not queued or counted) | T-4 |
| NFR-1 | T-3 (count), T-7 (p95) |
| NFR-2 | T-1, T-2, T-5 |
| NFR-3 | T-2, T-3 |
| NFR-4 | T-6 |
