# Review presence — Execution Log

## Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/review-live-presence` |
| Branch | `feat/review-presence` (worktree `D:\PRMS\onecgiar_qa-presence`), from `origin/staging` at `906b7ce6` |
| Approval Mode | gated (from `proposal.md`) |
| Started | 2026-12-11 by Santi (`/akili-execute changes/review-live-presence`) |
| Leader | Claude Opus 5.5 (T1) |
| Implementer / Reviewer | `akili-implementer` (sonnet, T2) / `akili-reviewer` (opus, T3) — author ≠ auditor |
| Budget (design § 10) | 7 tasks · ~650 production LOC + ~700 test LOC · 10 review rounds |

### Run-level notes

- **Persona drift** (`akili doctor --agents`, akili-specs v2.47.0): `leader.md` (primary-instructions, test-harness) and `reviewer.md` (audit-checklist) are outdated; `implementer.md` is current. Not fixed here: the shared-file write discipline (`AGENTS.md` § Branches) forbids editing `.agents/` personas on a spec branch. Reported to the user; `akili doctor --agents --fix` belongs on `staging`.
- **Environment:** Node is not on the shell PATH on this machine; every command runs with `C:\Program Files\nodejs` prepended. The worktree had no `node_modules`; installed from the lockfiles (`pnpm install --frozen-lockfile` in `server/`, `npm ci` in `client/`).
- **Migration number (Leader decision, before T-1):** drizzle-kit names a migration by its journal position, so on this `staging` base it generates `0020_*`. The spec (tasks T-1, design § 4–5, P-12) requires `0021_review_presence`, because `0020_cycle_reporting_ipsr_phase` is on `dev`. The Implementer generates with drizzle-kit and then renames the SQL file, the snapshot file and the journal `tag` to `0021`; the journal `idx` and `when` stay as generated. `schema.spec.ts` only requires the journal tags to equal the sorted `.sql` file names (`schema.spec.ts:1167`), so this holds. When `0020` merges, the journal gets both entries in file order (design § 4).

## Task Execution History

### T-4: Add the client presence API and the `NOT_A_WRITE` request token — PASS

| Field | Value |
|---|---|
| Final status | PASS (attempt 1) |
| Date | 2026-12-11 |
| Attempts | 1 |
| Requirements covered | FR-5 Offline write queue (never queued or counted), FR-5 Server error (no toast, API layer), FR-1 acting header reaches the beat |
| Skills / effort | angular-developer · medium (as the task lists; no deviation) |
| Parallel with | T-1 (disjoint package, separate `node_modules`) |

**Attempt 1**
- Files changed: `client/src/app/core/http/request-context.ts`, `client/src/app/core/api/assessment-api.ts`, `client/src/app/core/api/assessment.models.ts`, `client/src/app/core/http/request-safety.interceptor.spec.ts`, `client/src/app/core/api/acting-role.spec.ts`.
- Implementer verification: `cd client && npx ng build && npx ng test --watch=false` → build 0 errors (one budget warning on `qa-tokens.css`, untouched); `Test Files 115 passed (115)`, `Tests 1619 passed | 1 skipped (1620)`.
- Falsifier 1 (`isWrite` ignores the token): `request-safety.interceptor.spec.ts` 3 failed / 10 passed — `AssertionError: expected true to be false // Object.is equality` on "adds no Idempotency-Key and leaves WriteEvents untouched"; also red: "is sent while a write of the same timeline sits in the unsent queue, without draining it", "a failed beat shows no toast and is not queued". Reverted.
- Falsifier 2 (path `…/results/:c/presence`, outside `/assessment/`): `acting-role.spec.ts` 2 failed / 12 passed — red on "sends the picked role on the presence beat and leave of that result (changes/review-live-presence)". Reverted.
- Red run: no pre-code red was captured (the token was written first); the falsifier reds above are the red evidence, both at assertion level.
- Evidence re-run (Leader inline): same command → `Test Files 115 passed (115)`, `Tests 1619 passed | 1 skipped (1620)`, bundle generation complete → **VERIFIED**.
- Reviewer (akili-reviewer, opus): **PASS** — token opt-in, `isWrite` keeps one non-test caller (P-8); the queued-write case holds a real undecided `PUT …/timelines/7/results/1/assessment/validations` so the Disqualifier does not apply; `Person` matches the server `ReviewerAuthor` (`assessment-view.ts:57-61`); `readAt?` optional.
- Diff delivered to the Reviewer by scratchpad path (195 lines; below the 300-line inline threshold — path used for brief economy).
- runtime events: none.

spawns: implementer 31 calls, 109296 tokens, ended complete; reviewer 14 calls, 51272 tokens, ended complete.

**ADVISORY (not gating)**
- Reliability: no test asserts that `AssessmentApi.beat()`/`leave()` themselves set `NOT_A_WRITE` and `SILENT_ERRORS`; dropping `.set(NOT_A_WRITE, true)` would keep every T-4 test green. Candidate for coverage in T-5's tests through the real API.
- Reliability: `round` is asserted on the PUT, not on the DELETE.
- Readability: `leave()` passes an unsent label through `silent()` that can never show, since the request is never queued.
- Risk: low; a future misuse of the token on a real write would silently drop the `Idempotency-Key` and ordering (JSDoc warns).

**Implementer assumptions (verbatim from the report)**
- `ReviewerAuthor` does not exist as a client type. The existing client `Person` (`id`, `nickname`, `admin?`) is the shape the view uses, so I reused it for `PresenceAnswer`.
- `leave()` returns `Observable<void>`. It reads the 204 raw and does not unwrap an envelope.
- The `since` body is `{}` when no `readAt` is available.
- `assessment.models.ts` has CRLF line endings.

Decisions: none beyond the run-level notes. Issues: none.
Final verification: VERIFIED + Reviewer PASS.
Running totals vs budget: tasks 1/7 closed · production LOC ≈ 47 client (T-4) · review rounds 1/10 (2 with T-1's in flight).

### T-1: Add the `review_presence` table, migration 0021 and the pure presence rules — PASS (attempt 2)

**Attempt 1 — FAIL**
- Skills / effort: nestjs-data, nestjs-testing, tdd · medium-high (as the task lists).
- Files changed: `server/src/database/drizzle/schema/review-presence.ts` (new), `server/src/database/drizzle/schema/index.ts`, `server/drizzle/0021_review_presence.sql`, `server/drizzle/meta/0021_snapshot.json`, `server/drizzle/meta/_journal.json`, `server/drizzle/rollback/0021_review_presence.down.sql`, `server/src/assessment/presence-rules.ts`, `server/src/assessment/presence-rules.spec.ts`, `server/src/database/drizzle/schema/schema.spec.ts`.
- Migration: drizzle-kit emitted `0020_*` with only the new table; renamed to `0021` per the run-level decision; journal entry `idx` 20, `when` 1797007420944 as generated; snapshot untouched.
- Implementer verification: `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot` → lint and build green; `Test Files 2 failed | 152 passed | 2 skipped (156)`, `Tests 6 failed | 5085 passed | 9 skipped`. The 6 failures are in `src/ai-suggestions/ai-contract.spec.ts` and `src/auth/no-qa-tokens.spec.ts`.
- **Pre-existing failures (Leader probe):** the same two files run on a clean detached worktree at HEAD `700bf809` with no T-1 change → `Test Files 2 failed (2)`, `Tests 6 failed | 50 passed (56)`. Windows-path / manifest failures unrelated to this spec; not counted against T-1.
- Red run (vs a stub returning `[]`, `liveCutoff` returning `now`): 5 assertion-level failures, e.g. `AssertionError: expected 2026-12-11T10:00:00.000Z to deeply equal 2026-12-11T09:59:15.000Z`, `AssertionError: expected [] to deeply equal [ { id: 1, nickname: 'ana' }, …(1) ]`, `AssertionError: expected [] to deeply equal [ …(2) ]`. The first run failed on import (not counted).
- Falsifiers seen red: 60 s cut-off (`expected 2026-12-11T09:59:00.000Z to deeply equal 2026-12-11T09:59:15.000Z`); caller filter dropped (`expected [ { id: 1, nickname: 'ana' }, …(2) ] to deeply equal [ …(1) ]`); sign-off-only counted (`expected [ { author: { id: 1, …(1) }, …(1) } ] to deeply equal []`); round-2 guard removed (`expected [ …(2) ] to deeply equal []`); FK `ON DELETE cascade` made the `no action` schema test red.
- Evidence re-run (Leader inline): same command, identical counts and the same 6 pre-existing failures → **VERIFIED**.
- Reviewer (akili-reviewer, opus): **FAIL** — report verbatim:

> STATUS: FAIL
> SUMMARY: T-1 almost fully matches the spec. The table, PK, both FKs (`no action`), the `seen_at` index, the 0021 SQL, the down script, the journal entry and the snapshot are right. The snapshot's `prevId` is the 0019 id, and its only new table is `review_presence`, added last. No existing table or migration is touched. `changesSince` uses `≥ since` and returns nothing outside round 1. The Disqualifier is met: the cut-off case mixes 10/44/46 s, and the changes fixture has rows equal to `since`, 1 s before it, null, and the caller's own. The edited 0019 journal test still guards what it did before: 0019 is still strictly above the superseded `when`, and the new 0021 test takes over the "greatest `when` overall" check. Verification counts and the 6 failures that already exist without T-1 are accepted as the Leader verified them. One problem: the "sign-off alone" fixture does not actually model a sign-off, so a likely mutation of that rule would stay green.
>
> ISSUES:
> 1. **Discovered Issue:** In `server/src/assessment/presence-rules.spec.ts`, every `reviewer()` row has `signedAt: null`, including the one labelled "signed off only" (`reviewer(1, 'ana', null)`) and the one in the test "does not count a sign-off alone". The store says a row with `lastChangeAt` null is "a reviewer who only signed" (`assessment.store.ts:202-205`), so real rows like this have `signedAt` set. The fixture describes a reviewer who never changed anything and never signed, which cannot happen. The likely mutation, `at: reviewer.lastChangeAt ?? reviewer.signedAt` (treating the sign-off time as a change), still returns `[]` on this fixture and stays green. That means the Falsifier "Count `lastChangeAt === null` rows (sign-off only) as changes" is only caught by some ways of writing the mutation. A test named after a mutation does not prove it catches that mutation.
>    * **Violated Rule:** `requirements.md` FR-2 Scenario "Own changes": "BUT it must NOT treat a sign-off alone (Finish) as a change". `tasks.md` T-1 Falsifier, third bullet. Reviewer checklist: Red Run & Mutation Trace.
>    * **Remediation Suggestion:** Let the fixture helper take `signedAt`. Give the sign-off-only row (in `fixture` and in the dedicated test) `lastChangeAt: null` and `signedAt` at or after `SINCE` (for example `ago(20)`). Apply the `?? signedAt` mutation once, watch it go red, revert it, and quote the red in `execution.md`.
>
> ADVISORY:
> - Readability: in `schema.spec.ts` (around :3701), the new `.sort()` on the `[column, table]` tuples triggers the `require-array-sort-compare` lint warning. Pass a comparator, e.g. `.sort((a, b) => a[0].localeCompare(b[0]))`, to keep lint clean.
> - Reliability: `othersPresent` has no tie-break when two rows share an `arrivedAt`. Because `datetime` stores whole seconds, this will happen. `Array.sort` is stable, so the order then follows whatever order SQL returned in T-2. Add `|| a.id - b.id` so each page shows the same order.
> - Risk: the 0021 test pins `entry.idx === 20`, and the 0019 test now filters on `idx <= 19`. When 0020 (`0020_cycle_reporting_ipsr_phase`, `when` 1796994413304) merges, the journal is regenerated (design § 4), the 0021 entry moves to idx 21, and this test goes red. That is expected, but say so in `execution.md` so the merge author updates it. 0021's `when` (1797007420944) is greater than 0020's, so drizzle will not skip 0021 on qatest.
> - Risk: the FKs use `no action`, so a `timeline_results` or `users` row cannot be deleted while it has presence rows. No production code deletes `timeline_results` (only `step-close.mysql.spec.ts:164`), and the sweeper keeps rows to 10 minutes, so the risk is low. Any future delete path must drop presence rows first.
> - Readability: `othersPresent` does not check liveness; the comment on `PresenceRow` ("One live … row") is the only thing saying T-2's `live()` must filter with `seen_at > liveCutoff(now)`. Make that explicit in the function's doc comment so T-2 does not need to reconstruct it.

- runtime events: none.
- Implementer assumptions (verbatim): "`othersPresent` sorts by `arrivedAt` only. There is no tie-break on user id; design 6 does not ask for one." · "the `schema.spec.ts` test "puts the last journal entry at the greatest when…" assumed 0019 was the last journal entry and would have broken. I changed it to find the 0019 entry and compare it against the entries up to idx 19, so it still checks the same property." · "Down script: it is a plain `DROP TABLE` with a header in the 0019 style."
- **Merge note (from the Reviewer's advisory, recorded for whoever merges 0020):** the 0021 schema test pins `idx === 20` and the 0019 test filters `idx <= 19`; when `0020_cycle_reporting_ipsr_phase` merges, the 0021 entry becomes idx 21 and these assertions must be updated in that merge.
- spawns: implementer 30 calls, 123885 tokens, ended complete; reviewer 16 calls, 59078 tokens, ended complete.

**Attempt 2 — PASS**
- Skills / effort: nestjs-testing, tdd · high (rework bump from medium-high).
- Files changed: `server/src/assessment/presence-rules.spec.ts` only (`presence-rules.ts` byte-identical after the mutations).
- Fix: `reviewer()` takes an optional `signedAt`; new helper `signedOffOnly(id, nick)` gives `lastChangeAt: null`, `signedAt: ago(20)` (after `SINCE` = `ago(120)`); used in the shared `fixture` and in "does not count a sign-off alone".
- Mutation `lastChangeAt ?? signedAt`: `Tests  2 failed | 10 passed (12)` — `AssertionError: expected [ …(3) ] to deeply equal [ …(2) ]` ("lists other reviewers changed at or after since, most recent first") and `AssertionError: expected [ { author: { id: 1, …(1) }, …(1) } ] to deeply equal []` ("does not count a sign-off alone (lastChangeAt null) as a change"). Reverted.
- Original third falsifier, written as `lastChangeAt ?? since` (deleting the null check gives a `TypeError` on `.getTime()`, not an assertion): the same two assertion reds, `2 failed | 10 passed (12)`. Reverted.
- Implementer verification: unmutated spec `Tests  12 passed (12)`; `pnpm lint` exit 0 (one warning `schema.spec.ts:3701`, attempt-1 advisory); `pnpm build` exit 0; `Test Files  2 failed | 152 passed | 2 skipped (156)`, `Tests  6 failed | 5085 passed | 9 skipped (5100)` — the 6 pre-existing failures only.
- Evidence re-run (Leader inline): identical counts, build ok, lint 1 warning → **VERIFIED**.
- Reviewer (akili-reviewer, opus): **PASS** — the issue is closed; traced both mutations through `presence-rules.ts:56-64`; Disqualifier still holds (`beto` exactly at `SINCE` guards `>=`, `carla` 1 s before, `dario` and the caller after); round-2 and no-`since` cases are stronger with the richer fixture. ADVISORY: none.
- Implementer note: a first edit attempt via python (not installed) did not apply and a mutation run against the unfixed spec was discarded; the reds above are from the re-run.
- runtime events: none.
- spawns: implementer 12 calls, 86366 tokens, ended complete; reviewer 6 calls, 30379 tokens, ended complete.

**T-1 summary**
- Requirements covered: FR-1 Someone leaves (45 s cut-off; 70 s bound with the 20 s beat), Several reviewers (arrival order), never the caller; FR-2 Own changes (BUT sign-off alone), Several changers (most recent first), Rounds without the change record (round 2 → `[]`); NFR-2 (`seen_at` index for the sweeper).
- Decisions: migration renamed `0020`→`0021` per the run-level note. Skills as listed, no deviation.
- ADVISORY carried from attempt 1 (not gating, not new work): lint comparator at `schema.spec.ts:3701`; no tie-break on equal `arrivedAt` in `othersPresent`; FK `no action` means a future delete path must drop presence rows first; `othersPresent` relies on T-2's `live()` to filter liveness (doc comment only on `PresenceRow`).
- Final verification: VERIFIED + Reviewer PASS (attempt 2).
- Running totals vs budget: tasks 2/7 closed · production LOC ≈ 47 client + ~110 server (schema, SQL, down, rules; snapshot JSON excluded as generated) of ~650 · review rounds 3/10.

### T-2: Add the presence store (Drizzle adapter) and the sweeper — PASS (attempt 2)

**Attempt 1 — FAIL**
- Skills / effort: nestjs-data, nestjs-testing · medium.
- Files changed (all new): `server/src/assessment/presence.store.ts`, `presence-sweeper.ts`, `presence.store.spec.ts`, `presence-sweeper.spec.ts`. `assessment.module.ts` untouched (wiring narrowed to T-3 by the brief).
- Implementer verification: `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot` → lint 0 errors (1 warning `schema.spec.ts:3701`, T-1 advisory); build clean; `Test Files 2 failed | 154 passed | 2 skipped (158)`, `Tests 6 failed | 5097 passed | 9 skipped (5112)` — the 6 pre-existing failures only.
- Falsifier 1 (swap assignment order): swapping the keys in the store's `set` object stayed green, because Drizzle emits the SET list in schema column order; reordering the schema columns temporarily gave `AssertionError: expected 55 to be less than 40`. Restored.
- Falsifier 2 (`users.email` in `live`): `AssertionError: expected 'select \`review_presence\`.\`user_id\`, \`…' to be 'select \`review_presence\`.\`user_id\`, \`…' // Object.is equality`.
- Falsifier 3 (`setInterval`): `AssertionError: expected 1 to be +0 // Object.is equality` ("is re-armed after a sweep ends, not on a fixed interval"); "unrefs the timer" also red.
- Evidence re-run (Leader inline): identical counts → **VERIFIED**.
- Reviewer (akili-reviewer, opus): **FAIL** — report verbatim:

> STATUS: FAIL
> SUMMARY: T-2's shape matches the spec. The upsert is one statement, `drop`, `live` and `deleteIdle` are one statement each, `live` selects no email or name, and the sweeper follows the release-sweeper pattern. All three falsifiers go red on behavioural assertions, and neither disqualifier applies. It fails on one thing: the two time values written by hand inside the upsert's `if(...)` go to the database in a different time format from every other time value in the same statement. The test converts them away, so it cannot catch this.
>
> Answers to your questions:
> (1) Assignment order: design § 5 is met. The spec checks the real SQL that Drizzle generates, so whatever sets the order is covered. Reordering the schema columns turned it red (55 < 40), which tests what the falsifier is after. Swapping keys in the `set` object cannot change the output, because Drizzle 0.45 builds the SET list in schema column order. So the order does not depend on anything untested.
> (2) The disqualifiers do not apply. `drizzle.mock()` plus `toSQL()` is the repo's own store-test style (as in `assessment.reviewer-store.spec.ts`), and it reads the real generated SQL. The sweeper spec moves the fake clock past the interval (`INTERVAL - 1`, then `+1`, then `3 * INTERVAL`).
> (3) Yes. In `ON DUPLICATE KEY UPDATE`, `review_presence.seen_at` reads the row's current value, and because `arrived_at` is assigned first, that is still the old `seen_at`. Correct.
> (4) The sweeper reads time only through `ADMIN_CONFIG_CLOCK`. Its log line carries fixed words plus `error.name`, never the message, and the test with `nick@example.org` proves it. NFR-3 is met.
>
> ISSUES:
> 1.  **Discovered Issue:** In `server/src/assessment/presence.store.ts:57`, `sql\`if(${p.seenAt} > ${cutoff}, ${p.arrivedAt}, ${now})\`` passes `cutoff` and `now` as raw `Date` objects. Drizzle 0.45 (`sql/sql.js:190`) sends a raw template value to the driver unchanged. mysql2 (the pool in `drizzle.module.ts` sets no `timezone`, so it uses the `'local'` default) then writes it in the **server's local time**. Every other time value goes through the `datetime` column encoder (`mysql-core/columns/datetime.js:29-30`), which writes **UTC**. That covers `values(...)`, `seen_at = ?`, `live`'s `gt(seenAt, cutoff)` and `deleteIdle`. Nothing in the repo pins `TZ`. Because MySQL `DATETIME` stores no zone, on a server not running in UTC:
>     *   the upsert's liveness test and the list's liveness test disagree;
>     *   a reset writes `arrived_at` shifted by the zone offset.
>     Ahead of UTC (for example Rome), every beat looks expired and `arrived_at` resets each time, so arrival order is lost. Behind UTC (for example Bogotá), a row never resets. The test hides this: `presence.store.spec.ts:35` converts `Date` params with `toISOString()` before comparing, and never checks the `now` param. The implementer's note "Datetime params asserted as strings" does not hold for these two values.
>     *   **Violated Rule:** `design.md` § 5: "`arrived_at` | Kept on a live upsert; reset to now when the row had expired (> 45 s)" and "**Live** = `seen_at > now − 45 s` (one cut-off function …, used by the list and the upsert)". `requirements.md` FR-1 "Several reviewers": "in the order they arrived".
>     *   **Remediation Suggestion:** Send both values through the column encoder: `sql\`if(${p.seenAt} > ${sql.param(cutoff, p.seenAt)}, ${p.arrivedAt}, ${sql.param(now, p.arrivedAt)})\``. Alternatively, convert them to strings the same way the column does, as `loads.store.ts:1126` does. Then remove the `instanceof Date` conversion in the spec and assert the exact string params, the way `deleteIdle` does: `'2026-12-11 09:59:15.000'` for the cut-off and `'2026-12-11 10:00:00.000'` for `now`. Also assert that no param is a `Date`.
>
> ADVISORY:
> - READABILITY: The comment at `presence.store.ts:55` ("so it comes first") suggests that key order in the `set` object matters. It does not. Say that the order comes from the schema column order and is pinned by the upsert spec. A one-line note in `review-presence.ts` (a T-1 file, so for a later change) that the column order is load-bearing would also help.
> - RISK: The clock rule in `assessment/AGENTS.md:149` literally counts any date-constructor hit outside the module as a defect. `presence-sweeper.ts:75` uses `new Date(clock().getTime() - …)`, the same arithmetic already used in `release.store.ts:345` and `presence-rules.ts:27`, so in practice the rule only targets the no-argument form. Rewriting the guide's wording is worth considering so the T-10-style grep does not flag it.
> - RELIABILITY: The upsert spec does not check that `seen_at` and `as_admin` are in the update list, or what values they get (`as_admin` refresh, `seen_at = now`). A small assertion would close that gap.

- runtime events: none.
- spawns: implementer 20 calls, 114504 tokens, ended complete; reviewer 31 calls, 69635 tokens, ended complete (FAIL).

**Attempt 2 — PASS**
- Skills / effort: nestjs-data, nestjs-testing · high (rework bump from medium).
- Files changed: `server/src/assessment/presence.store.ts` (line 57: `if(${p.seenAt} > ${sql.param(cutoff, p.seenAt)}, ${p.arrivedAt}, ${sql.param(now, p.arrivedAt)})`), `server/src/assessment/presence.store.spec.ts` (the `toISOString()` conversion removed; asserts no param is a `Date` and pins all nine params as exact strings, including the cut-off `'2026-12-11 09:59:15.000'` and both `now` values).
- Red (raw `Date` restored, then the fix put back): `FAIL  src/assessment/presence.store.spec.ts > upsert > keeps arrived_at when the old seen_at is after the live cut-off, else now` — `AssertionError: expected true to be false // Object.is equality`.
- Implementer verification: `presence.store.spec.ts` 6/6; lint exit 0 (1 warning `schema.spec.ts:3701`); build ok; `Test Files  2 failed | 154 passed | 2 skipped (158)`, `Tests  6 failed | 5097 passed | 9 skipped (5112)` — the 6 pre-existing failures only.
- Evidence re-run (Leader inline): identical → **VERIFIED**.
- Reviewer (akili-reviewer, opus): **PASS** — traced `sql.param(value, column)` to `column.mapToDriverValue` (`drizzle-orm/sql/sql.js:141`, `:325-328`) and `MySqlDateTime.mapToDriverValue` (`mysql-core/columns/datetime.js:29-31`, UTC string); the columns are date-mode `datetime`; the red is an assertion on the defect itself; the assignment order is unchanged.
- runtime events: none.
- spawns: implementer 11 calls, 83899 tokens, ended complete; reviewer not reported by host, ended complete.

**T-2 summary**
- Requirements covered: FR-1 Several reviewers (arrival order kept across live beats), Someone leaves (liveness filter in `live()`), FR-4 (`drop`), NFR-1 (one-statement upsert), NFR-2 (sweeper every 5 min deletes rows idle > 10 min), NFR-3 (no email/name selected; sweeper logs no message text).
- Decisions: wiring into `assessment.module.ts` left to T-3 (brief narrowed scope); the sweeper takes `PRESENCE_STORE` and `ADMIN_CONFIG_CLOCK`, which T-3 must provide. Skills as listed, no deviation.
- Implementer note (attempt 1, verbatim): "The upsert order depends on the schema column order, which currently has `arrived_at` before `seen_at`. The spec asserts the SQL Drizzle actually emits, so a schema reorder is caught. A swap in the store's object alone is not."
- ADVISORY (not gating, not new work): the comment at `presence.store.ts:55` suggests `set` key order matters, but the order comes from the schema column order; `review-presence.ts` column order is load-bearing (worth a comment in a later change); the clock rule wording in `assessment/AGENTS.md:149` would flag `new Date(clock().getTime() - …)`, which is the same arithmetic `release.store.ts:345` already uses; no text assertion pins `as_admin =` in the update clause (the params array covers its value).
- Final verification: VERIFIED + Reviewer PASS (attempt 2).
- Running totals vs budget: tasks 3/7 closed · production LOC ≈ 47 client + ~306 server (T-1 ~110, T-2 ~196) of ~650 · review rounds 5/10.

### Leader note before T-3 (2026-12-11)

- **Work split with Yeck (10-Dec map, still in force: F-064/F-061 not on `staging`).** T-3 adds to `assessment.service.ts` and `assessment.module.ts` ("warn before" files). Santi chose: go now, additions only, and Santi tells Yeck. The T-3 brief forbids edits to `assessment.store.ts`, `assessment-view.ts` and `assessment.controller.ts`, and forbids refactoring existing code in the two shared files. T-5/T-6 touch `client/src/app/pages/workspace/review/**` ("do not touch" on the map, Yeck changed it about 3 h earlier); to be raised with Santi before T-5.
- **`0020` is now on `staging`** (`bb08f31b`, merge of `fix/open-in-reporting-ipsr`). Bringing `staging` into this branch will conflict on `server/drizzle/meta/_journal.json`; the merge must keep both entries in file order and update the `schema.spec.ts` assertions that pin 0021 at `idx` 20 and filter 0019 at `idx <= 19` (see T-1 merge note).

### T-3: Serve the presence routes and `readAt` on the view — PASS (attempt 1)

| Field | Value |
|---|---|
| Final status | PASS (attempt 1) |
| Date | 2026-12-11 |
| Attempts | 1 |
| Skills / effort | nestjs-feature, nestjs-testing, nestjs-data · high (role / 404 / privacy surface and statement counting; raised from the medium default) |
| Review mode | Parallel lens reviewers (security surface): risk/security + conformance, and reliability/readability + conformance |
| Requirements covered | FR-1 Access, Who never appears, Different rounds, Hidden tab (server drop); FR-2 A approves everything, Several changers, Own changes, sign-off alone, round 2; FR-4 Switch result (DELETE); NFR-1; NFR-3 |

**Attempt 1**
- Files changed:
  - Shared, additions only (per the Leader note above; `git diff --numstat` 58/0 and 10/0): `server/src/assessment/assessment.service.ts` — `readAt` on `AssessmentViewResponse` (lines 286-291), the stamp before the first statement of `open` (3208-3209), `readAt` in the return (3414), `resolvePresence()` (3672-3720); `server/src/assessment/assessment.module.ts` — imports (102-105), `PresenceController` (128-129), `PRESENCE_STORE`, `PresenceService`, `PresenceSweeper` (218-221). `assessment.store.ts`, `assessment-view.ts` and `assessment.controller.ts` untouched.
  - New: `server/src/assessment/presence.service.ts`, `presence.controller.ts`, `dto/presence.dto.ts`, `models/presence.model.ts`, `presence.service.spec.ts`, `assessment-read-at.service.spec.ts`; `server/test/presence.e2e-spec.ts`, `server/test/support/in-memory-presence.ts`.
  - Changed: `server/src/assessment/models/assessment.model.ts` (`readAt` on `AssessmentViewModel`), `server/test/support/assessment-app.ts` (overrides `PRESENCE_STORE`), `server/test/assessment-view.e2e-spec.ts` (the `readAt` case).
- e2e baseline on the untouched tree: `Test Files  52 passed (52)` / `Tests  1559 passed (1559)`.
- **U-1 (auth guard statements on a user-cache miss): 4 per the Implementer, read at source, not measured.** `AuthGuard` → `CurrentUserCache.getBySub` (`auth/guards/auth.guard.ts:54`); on a miss `findByCognitoSub`, `findActiveViewsByUserId`, `findScope`, `findActiveExclusions`; 0 on a hit; 60 s TTL. The reliability Reviewer counted 3 awaits in `current-user.cache.ts:141-144`, so 4 holds only if one call runs two statements. **U-1 stays open until T-7.** It does not gate: NFR-1 excludes the guard (design § 7).
- **Statements per beat:** round 1 with an assessment row = 6 (timelines, membership, load probe, `findReviewers`, upsert or drop, live list); round 2 = 5. The unit spec pins `toBe(6)` for `pending` and `quality_assessed`; the e2e asserts `<= 6`. The reliability Reviewer checked each counted call against its Drizzle adapter (one query each). NFR-1 is met at the bound.
- Red run (before the change): `AssertionError: expected undefined to be defined` (`assessment-view.e2e-spec.ts`, `readAt` case).
- Falsifiers (each reverted, files byte-identical):
  - F1 `decision.writable` without `!finished`: "drops the caller whose own review is finished…" — `AssertionError: expected [ 11, 10 ] to deeply equal [ 11 ]`.
  - F2 skip the `drop` when not writable: 3 red, incl. "removes the row of a caller who turns Act-as to Read only" — `AssertionError: expected [ { membershipId: 1, …(4) } ] to deeply equal []`.
  - F3 stamp `readAt` after the reads: `assessment-read-at.service.spec.ts` — `AssertionError: expected '2026-03-15T10:00:11.000Z' to be '2026-03-15T10:00:05.000Z'`.
  - F4 resolve the membership without `round`: 5 red, incl. "keys the membership of the round the page shows, not the latest…" — `AssertionError: expected [] to deeply equal [ 99 ]`.
- Implementer verification: lint 1 known warning; build green; unit `Test Files  2 failed | 156 passed | 2 skipped (160)` / `Tests  6 failed | 5120 passed | 9 skipped (5135)` (the 6 pre-existing); e2e `Test Files  53 passed (53)` / `Tests  1576 passed (1576)` (baseline 1559 + 16 presence + 1 `readAt`). Consumer suites (`sp-view`, `openapi`, `assessment-*`, `ai-suggestions` e2e; the four service specs) green inside the full runs.
- Evidence re-run (Leader inline): lint, build, unit and e2e, identical counts → **VERIFIED**.
- Reviewer, risk/security lens (akili-reviewer, opus): **PASS** — `beat`/`leave` resolve scope through `resolveMembership` before any presence read or write, so every out-of-scope case gets the same `AssessmentNotFoundError`; the e2e compares status + whole body (meta stripped) with `GET …/assessment` on PUT and DELETE over 5 cases and checks no row is written; `writable && !finished` equals `open`'s rule; `asAdmin` per P-6; the answer is built only from `reviewerAuthor`; decorators match `assessment.controller.ts:63-72`; `readAt` is the first line of `open`, whole second minus 2 s.
- Reviewer, reliability/readability lens (akili-reviewer, opus): **PASS** — `resolvePresence` never stubbed (real `AssessmentService` + `AuthorizationService` over in-memory stores); the statement count is credible against Drizzle; the in-memory presence fake mirrors the T-2 store (live `>`, reset `<=`, idle `<`); module wiring and sweeper lifecycle correct (`ADMIN_CONFIG_CLOCK` already in the module); OpenAPI 200/204/400/401/404 declared and asserted; all four falsifier traces match the quoted reds.
- runtime events: none.
- Observation: the Implementer ran 73 tool calls, past the persona's 60-call checkpoint bound, without reporting a checkpoint. Recorded for the Kaizen retrospective; not a FAIL.

spawns: implementer 73 calls, 217869 tokens, ended complete; reviewer (risk/security) 21 calls, 84636 tokens, ended complete; reviewer (reliability) 24 calls, 87539 tokens, ended complete.

**Decisions**
- **Accepted deviation (`round` optional on the server):** design § 6 says the page always sends `round`; the server also accepts it missing and resolves it as the view does (latest round in scope), inheriting the view's fallback for an out-of-scope round. Accepted: the server mirrors the view, and the requirement is held by the client. **T-5 must always send `view().round ?? 1`** (already design § 6 and § 8); the T-5 brief carries it.
- `since` must be a full ISO date-time with a zone; anything else is a 400.

**ADVISORY (not gating, not new work)**
- Risk: presence does not run `configOf` / `catalogOf` / `snapshotOf`, so a result whose view answers 409/503 still answers presence 200 (in scope; reveals nothing).
- Risk/readability: the `PresenceQuery` description "1 when the view leaves it out" describes the client, not the server.
- Reliability: `leave` runs the full `resolvePresence` (4 reads incl. `withLoad` and `findReviewers`) before the `drop`; a lighter resolve would save reads on every page switch.
- Reliability: `PresenceSweeper` has no off switch for e2e apps, unlike `ReleaseSweeper`'s interval token; the timer is unref'd and cleared on `app.close()`, so nothing leaks.
- Readability: the `assessment-read-at.service.spec.ts` comment says the clock advances on every store call, but only the first two reads are patched; the e2e NFR-1 case (`<= 6`) could point to the unit pin; the pre-existing `resolveMembership` comment still says "Three statements" (P-5; left alone under additions-only).

- Final verification: VERIFIED + both lens Reviewers PASS.
- Running totals vs budget: tasks 4/7 closed · production LOC ≈ 47 client (T-4) + ~110 (T-1) + ~196 (T-2) + 278 new (T-3 presence service, controller, DTO, model) + 68 added in shared files ≈ **699 of ~650** · review rounds 7/10 (T-3 counted as 2 parallel verdicts).

## BUDGET TRIPWIRE: after T-3 (2026-12-11)

- **Production LOC:** ≈ 699 against a budget of ~650 (+8 %), with T-5 (store guard + `ReviewPresence` service) and T-6 (strip component) still to write. Projected finish ≈ 900–1,000.
- **Review rounds:** 7 of 10, with T-5 and T-6 left (at least 2 more; a FAIL or a parallel-lens review on T-5 would reach or pass 10).
- **Cause:** the server side came out larger than sized. T-3 alone added ~346 production lines (four new files plus the shared additions) where the design budget assumed the whole server part, schema and migration included, in ~650 with the client. The two rework rounds (T-1, T-2) and T-3's two parallel verdicts consumed the round budget faster than one round per task.
- **Stop:** run halted for the user's decision, per `/akili-execute` § 2.4 Budget Tripwire. Not auto-approved.
- **Decision (Santi, 2026-12-11):** raise the budget to ~1,000 production LOC and 14 review rounds, recorded in `design.md` § 10 (execute-time spec edit: budget only, no requirement changes meaning; to be carried to the T-5 Reviewer brief as a named check). T-5 starts only when Yeck OKs changes in `client/src/app/pages/workspace/review/**`. Run paused at this gate.

## Integration: merge of `origin/staging` (`a5045fd2`) — 2026-12-12

- **Why:** Yeck moved the review batch (F-051, F-052 + IP, F-055, F-056, F-066, F-067, ToC, quick-comment edit/delete, round tabs) and F-061/F-064/F-069 to `staging`; `review-store.ts` and `review-view.ts` are now identical to `dev`, so T-5/T-6 can build on `staging` without collisions (Yeck, Slack 12-Dec 14:14–15:17).
- **Conflicts (4), resolved by an Implementer keeping both sides:** `client/src/app/core/api/assessment-api.ts` (staging's methods + `beat()`/`leave()`), `server/src/assessment/assessment.module.ts` (`CommentsExportController` + presence controller/service/store/sweeper), `server/drizzle/meta/_journal.json`, `server/src/database/drizzle/schema/schema.spec.ts`.
- **Migration regenerated (Yeck's review):** the old `0021` was generated on a pre-0020 base (`prevId` = 0019, no `reporting_ipsr_phase_id`). Took staging's journal (ends at `0020_cycle_reporting_ipsr_phase`, idx 20), deleted the old `0021` SQL and snapshot, ran `npx drizzle-kit generate --name review_presence`: `0021_review_presence.sql` byte-identical to before (only `review_presence`, 2 FKs, `idx_review_presence_seen`); `meta/0021_snapshot.json` `prevId` `cb3bf096-4279-4acd-9127-0f65549a0201` (0020); journal idx 21, `when` 1797077872211 (> 0020's 1796994413304). No rename needed any more; the run-level rename note is superseded. Down script unchanged.
- **`schema.spec.ts`:** count 22; 0020 at idx 20 (greatest `when` among `idx <= 20`, above the superseded 0019); 0021 at idx 21, greatest `when`, after 0020. Closes the T-1 merge note.
- **`readAt`:** the auto-merge kept the stamp first in `open()` (line 3234, before `resolveMembership`; F-064's `Promise.all` comes later). `resolvePresence()` now at line 3728.
- **Environment:** `pnpm install --frozen-lockfile` re-run (staging added `exceljs`).
- **Implementer verification:** lint 1 warning (`schema.spec.ts:3720`, the T-1 advisory); build ok; unit `Test Files 2 failed | 160 passed | 2 skipped (164)` / `Tests 6 failed | 5215 passed | 9 skipped (5230)` (the same 6 pre-existing); e2e `Test Files 54 passed (54)` / `Tests 1640 passed (1640)`; `ng build` ok (budget warning on `qa-tokens.css` only); `ng test` `Test Files 140 passed (140)` / `Tests 2092 passed | 1 skipped (2093)`.
- **Evidence re-run (Leader inline):** all six identical → **VERIFIED**. No conflict markers left.
- spawns: implementer 27 calls, 107646 tokens, ended complete.

### Leader note: Yeck's review of the branch (12-Dec 14:18) and hardening decision

- Yeck reviewed `feat/review-presence` (server + client): nothing blocking; security and `readAt` fine. Items 1 (schema.spec on merge) and 3 (module conflict with F-061) closed by the merge above.
- **Two hardening changes accepted** (Santi delegated the choice to the Leader, 12-Dec; Leader chose both, the recommended option):
  - **H-1 (T-4 rework):** `isWrite` honours `NOT_A_WRITE` only when the URL ends in `/assessment/presence`, plus a spec that a normal PUT carrying the token still gets its `Idempotency-Key` and is queued. Design DD-8 / § 8 amended. Reason: a copy of the token onto a real write would silently lose the idempotency key, the double-tap guard and the unsent queue.
  - **H-2 (T-2 rework):** `PRESENCE_SWEEP_INTERVAL_MS` (0 = off, default 5 min, so no TEST/PROD env change) and ±20 % jitter, as the release sweeper. Design § 7 / § 9 amended.

### T-4 rework for H-1: `NOT_A_WRITE` honoured only on presence URLs — PASS (attempt 2)

- Date 2026-12-12 · Skills / effort: angular-developer · medium · Override (e) rework → Reviewer owed.
- Files changed: `client/src/app/core/http/request-context.ts` (`isWrite` returns false only when `NOT_A_WRITE` is set **and** the URL path, query and hash stripped, ends in `/assessment/presence`), `client/src/app/core/http/request-safety.interceptor.spec.ts` (2 appended cases: a PUT to `…/assessment/validations` with the token gets an `Idempotency-Key` and on status 0 enters the unsent queue; a DELETE to `…/assessment/presence?x=1` with the token gets no key). Interceptor, `beat()`/`leave()` untouched.
- Implementer verification: build ok; `Test Files 140 passed (140)`, `Tests 2094 passed | 1 skipped (2095)`.
- Falsifier 1 (token honoured everywhere): `× H-1: a normal write carrying the token is still a write (key, queued when unsent)` — `AssertionError: expected null to be truthy` (14 passed, 1 failed). Restored.
- Falsifier 2 (token ignored everywhere): 5 failed, incl. the existing T-4 case `AssertionError: expected true to be false // Object.is equality` and `Expected one matching request … assessment/presence, found none`. Restored.
- Evidence re-run (Leader inline): identical → **VERIFIED**.
- Reviewer (akili-reviewer, opus): **PASS** — conformance to `design.md` § 8 `NOT_A_WRITE` and DD-8 as amended 2026-12-12 (named check); the URL check matches `assessment-api.ts:328-334` (no trailing slash, `round` via `HttpParams`); the queued case reaches `queue().offer`; no other client path ends in `/assessment/presence`. ISSUES: none.
- Implementer assumption (verbatim): "The path match is a plain `endsWith('/assessment/presence')` on `req.url` after stripping `?` and `#`. A trailing slash on the URL would not match." (Reviewer: harmless, no call site produces one.)
- runtime events: none · spawns: implementer 11 calls, 80594 tokens, ended complete; reviewer not reported by host, ended complete.

### T-2 rework for H-2: sweeper interval switch and jitter — PASS (attempt 3)

- Date 2026-12-12 · Skills / effort: nestjs-production, nestjs-testing · medium · Override (e) rework → Reviewer owed.
- Files changed: `server/src/assessment/presence-sweeper.ts`, `presence-sweeper.spec.ts`, `assessment.module.ts` (`ConfigModule.forFeature(presenceConfig)` + comment), new `server/src/config/presence.config.ts`, `server/src/config/env.validation.ts` + `.spec.ts`, `server/src/config/AGENTS.md` (the two env-var registry rows the config convention requires, beside the release rows), `server/.env.example`, `server/test/support/assessment-app.ts` (overrides `presenceConfig.KEY` with `0`).
- Mirrors `releaseConfig` / `ReleaseSweeper`: `PRESENCE_SWEEP_INTERVAL_MS`, default 300000, `0` = off, otherwise 1000–86400000 whole ms (validated); `<= 0` guard; jitter `1 + (Math.random()*2-1)*0.2`; unref; re-arm in `.finally`; cleared on shutdown. No TEST/PROD env change needed.
- Implementer verification: lint 1 known warning; build clean; unit `Test Files 2 failed | 160 passed | 2 skipped (164)` / `Tests 6 failed | 5235 passed | 9 skipped (5250)` (the 6 pre-existing); e2e `Test Files 54 passed (54)` / `Tests 1640 passed (1640)`.
- Falsifier (a) arm at 0: `× interval 0 never arms a timer` (1 failed | 10 passed). (b) no jitter: `× spreads each arm by up to 20 % 0 (random 240000)`, `× spreads each arm by up to 20 % 0.999999 (random 360000)`, `× keeps every arm within +-20 % of the interval for random draws`. Both restored.
- Evidence re-run (Leader inline): identical → **VERIFIED**.
- Reviewer (akili-reviewer, opus): **PASS** — conformance to `design.md` § 7 Sweeper and § 9 as amended 2026-12-12 (named check); line-for-line parity with `release-sweeper.ts`; `validateEnv` block copies the RELEASE block; clock rule kept; removed constant has no remaining use; the `AGENTS.md` edit is exactly the two registry rows.
- Implementer note (verbatim): "the release one is zeroed for e2e in `vitest.config.e2e.ts`, which is outside my allowed files. Instead, `assessment-app.ts` overrides `presenceConfig.KEY` with `{ sweepIntervalMs: 0 }` for every e2e app."
- ADVISORY (not gating, not new work): other e2e apps that build the full `AppModule` (`ingestion-app.ts`, `admin-config-app.ts`, `users-admin-app.ts`, auth and users-admin e2e specs, `openapi`, `catalogs`, `app`, the perf measure) still arm the presence sweeper at the default (unref'd, cleared on `app.close()`); true parity would set `PRESENCE_SWEEP_INTERVAL_MS: '0'` in `server/vitest.config.e2e.ts`. The jitter-range test resets a private field through a cast. `MIN_/MAX_` interval constants duplicate the release ones.
- runtime events: none · spawns: implementer 35 calls, 117798 tokens, ended complete; reviewer not reported by host, ended complete.
- Running totals vs budget (raised: ~1,000 LOC, 14 rounds): tasks 4/7 closed · production LOC ≈ 760 · review rounds 9/14 (merge not reviewed; H-1 and H-2 one each).

### T-5: Run the presence beat and the Check-all guard in the review store — PASS (attempt 1)

| Field | Value |
|---|---|
| Final status | PASS (attempt 1) |
| Date | 2026-12-12 |
| Skills / effort | angular-developer, tdd · high (timers, race, visibility; raised from the medium default) |
| Requirements covered | FR-1 Hidden tab, Different rounds; FR-2 no self re-read, notice stays after a single-field tap, the 2 s edge; FR-3 all; FR-4 Switch result, leave on another round; FR-5 two failed beats clear, no toast; NFR-2 |

- **S-1 (settled at T-5):** readers of `ReviewStore.view()` (non-spec): `review-store.ts` 18 (`this.view()`), `review-view.ts` 12 (`store.view()`), `review-comment-finder.ts` 3, `ai/review-ai-hook.ts` 5 (`this.review.view()`) — **38 in 4 files** (design said 24 in 2 at `906b7ce6`; staging added readers). `readAt` is additive and optional, so no reader is affected; `outdated` is read only by `setAllValidated` (and the T-6 strip). `fields-store.ts` and `sp-result-page.ts` read their own stores' `view()`, not this one. **Execute-time spec edit:** `design.md` Premise Ledger S-1 row corrected to these counts (factual correction; no requirement meaning changes).
- Files changed: new `client/src/app/pages/workspace/review/review-presence.ts` (component-scoped service) and `review-presence.spec.ts` (18 tests); `review-store.ts` (public `outdated`, `refreshing`, public `refresh()`, the guard at the top of `setAllValidated`: `refresh()`, info toast "This result changed. Look at the fields again, then try again.", returns false, no write); `review-store.spec.ts` (one describe appended, 5 tests; existing cases unedited). `review-view.ts/.html` untouched (T-6).
- Behaviour: beats at 0/20/40 s; none while hidden; immediate on visible (exempt from the 5 s spacing); other immediate beats ≥ 5 s apart (deferred to the 5 s mark, not dropped); `round` always sent (`view.round === 2 ? 2 : 1`, tested for a view without `round`); `readAt` sent as `since`; key change → `leave()` old key, clear, beat; new `readAt` → clear `changes`/`outdated`, beat; stale answers dropped against the live key and `readAt`; two failed beats in a row clear with no toast; destroy stops the timer, removes the listener, calls `leave()`.
- Implementer verification: build ok (budget warning `qa-tokens.css` only); `Test Files  141 passed (141)`, `Tests  2117 passed | 1 skipped (2118)`.
- Falsifiers (each restored and diffed against a backup):
  - F1 stale guard removed: 3 red, e.g. "drops an answer for 8605 that lands after switching to 8568" — `AssertionError: expected [ { id: 2, nickname: 'bea' } ] to deeply equal []`; "a new read ... answer for the previous read is dropped" — `AssertionError: expected true to be false // Object.is equality`.
  - F2 `outdated` guard removed: "Check all with the notice showing reads the result again and writes nothing" and its Uncheck-all twin — `AssertionError: expected true to be false // Object.is equality`.
  - F3 beat while hidden: `AssertionError: expected "vi.fn()" to not be called at all, but actually been called 7 times`.
  - F4 no `leave()` on key change: 4 red, e.g. `AssertionError: expected "vi.fn()" to be called with arguments: [ 29, 8605, 1 ]`.
- Red run: no first-run red for the new tests (code written before them); the falsifier reds are the red evidence, all at assertion level (none a timeout).
- Evidence re-run (Leader inline): identical → **VERIFIED**.
- Reviewer (akili-reviewer, opus): **PASS** — all clauses met; FR-3 second tap traced (`refresh()` → `reload()` sets a new `readAt`, `review-store.ts:1190`; presence clears `outdated`; a failed reload keeps `outdated`, the safe direction); FR-2 no self re-read; H-1 respected; T-3 forward pointer (`round` always sent) held; Disqualifier avoided (hand-resolved `Subject`s, public `outdated` signal). Named checks H-1/H-2 conform.
- Implementer assumptions (verbatim): "Spacing: a key-change or re-read beat inside the 5 s window is deferred to the 5 s mark rather than dropped." · "Hiding the tab does not call `leave()`; presence expires by TTL, per design." · "`refresh()` ignores a second call while one is on its way. The `setAllValidated` guard fires `refresh()` without awaiting it." · "`load()` does not reset `outdated`; presence clears it on a key change."
- ADVISORY (not gating, not new work): `RESULT_CHANGED` sits under the doc comment of `NOTHING_TO_CHECK` (`review-store.ts:520-522`); no direct assertion that presence never calls `refresh()` (stub lacks it); in-flight beat subscriptions not unsubscribed on destroy (guarded by `destroyed`); rapid tab toggling can beat more than once per 5 s (within the design exemption); `failures` resets on a key change, not on a new `readAt`.
- runtime events: none · spawns: implementer 32 calls, 134834 tokens, ended complete; reviewer not reported by host, ended complete.
- Running totals vs budget (~1,000 LOC, 14 rounds): tasks 5/7 closed · production LOC ≈ 760 + 166 (review-presence.ts) + 27 (review-store.ts) ≈ 953 · review rounds 10/14.
- **Decision (Santi, 2026-12-12, before T-6):** budget raised to ~1,100 production LOC (rounds stay 14), recorded in `design.md` § 10; T-6 approved to run.

### T-6: Show "Also here" and the change notice on the review page — PASS (attempt 2), visual check owed at T-7 [~]

**Attempt 1 — FAIL**
- Skills / effort: angular-developer, tailwind-design-system · medium.
- Files changed: new `client/src/app/pages/workspace/review/review-presence-strip.ts` (inline template) and `review-presence-strip.spec.ts` (7 tests); `review-view.ts` (imports the strip, provides `ReviewPresence`); `review-view.html` (`<qa-review-presence-strip />` right after the `review-signoffs` block, before `<!-- Title row -->`, ~line 111; design's `:81-91` was stale after the staging merge — location-only execute-time note); `beat`/`leave` stubs added to the `FakeApi` of the 8 `review-view*.spec.ts` files (without them 231 tests failed with `TypeError: this.api.beat is not a function`); no existing assertion edited.
- Implementer verification: build ok (budget warning only); `Test Files 142 passed (142)`, `Tests 2124 passed | 1 skipped (2125)`.
- Falsifier round 2: `FAIL … shows no notice in round 2, even when changes arrive` / `AssertionError` (1 failed | 6 passed). Falsifier 'Assessor' fallback: stays green — `reviewerLabel` returns "Assessor #<id>" for a null nickname, so the fallback only applies to an empty list or null person; the spec asserts `Also here: Bea, Assessor #3, Admin · Ann`. **Spec tension** (Glossary "Assessor" vs FR-1 AND IT MUST "same label the page uses elsewhere") — to the user at the next gate.
- Visual check probe: not runnable locally — the dev environment points at `http://localhost:3000/api/v1` (needs backend, SSO login and presence data); no local DB/API, no preview mechanism. Deferred to the T-7 walk on qatest (probe recorded per `leader.md` → *Deferring a check*).
- Evidence re-run (Leader inline): identical → **VERIFIED**.
- Reviewer (akili-reviewer, opus): **FAIL** — report verbatim:

> STATUS: FAIL
> SUMMARY: T-6 meets most of the checklist. The wording is right ("Also here: Bea, Assessor #3, Admin · Ann" and "A, C changed this result 1 min ago."). The strip is absent when both lists are empty, and it has no loading or error UI. It sits right after `review-signoffs`, uses the sign-off strip's tokens (`--border`/`--surface`/`--text-2`), and has `role="status"` with `aria-live="polite"`. Refresh uses `[loading]="store.refreshing()"`. The notice shows in round 1 only. The 30 s interval is cleared through `DestroyRef`. No test asserts a class name. The 8 `FakeApi` changes only add `beat`/`leave` stubs and edit no existing assertion. One requirement obligation is broken by that same 30 s timer.
>
> Label clause: the code meets FR-1's AND IT MUST ("the same label the page uses for that reviewer elsewhere", requirements.md:66) because it goes through `reviewerLabel`/`reviewersLabel`. It does not match the Glossary's bare "Assessor" (requirements.md:28). The `'Assessor'` fallback only applies when there is no person at all, so it is effectively never used. Per your note, this is not a FAIL.
>
> ISSUES:
> 1. **Discovered Issue:** The relative time is updated inside the live region, so screen readers re-read the notice every minute when nothing has changed. `notice()` reads `this.now()`, which the 30 s `setInterval` moves forward. The notice `<p>{{ text }}</p>` sits inside the `role="status" aria-live="polite"` container. So "1 min ago" becomes "2 min ago", then "3 min ago", and so on for up to an hour. Each change is one Angular text node update inside a polite region, so the whole sentence is read again each minute. Nobody arrived or left and nothing new changed. The spec tests cannot catch this: they only check that the attributes are present, not what gets announced.
>    * **Violated Rule:** `docs/specs/changes/review-live-presence/requirements.md:100`: "announced politely to screen readers only when the list changes". NFR-4 (`requirements.md:172`): "live regions announced politely only on change".
>    * **Remediation Suggestion:** Keep the ticking time out of what gets announced. Option 1: render the time in its own `aria-hidden="true"` span. Then put a visually hidden announcement of the names-only sentence inside the live region ("A, C changed this result."), which changes only when `changes` changes. Option 2: compute a separate `announced` value from names only, and keep the visible time-bearing sentence outside the region. Add a spec: advance fake timers by 60 s and check that the text inside the `[aria-live]` element did not change while the visible text now reads "2 min ago".
>
> ADVISORY:
> - RELIABILITY (NFR-4): the live-region container is created inside `@if`. When the first person arrives, the region and its text are inserted together. Many screen reader and browser combinations do not reliably announce a region that appears already filled, so the most important announcement may be lost. This copies the sign-off strip exemplar. Consider keeping an empty `role="status"` wrapper always rendered, with the framed box inside the `@if`.
> - RISK (label clause, second side of the same tension): for a QA Admin viewer, `reviewerLabel` uses `reviewerNames()`, which gives "First Last (alias)" (F-055, Yeck, 11-dic). So the strip shows real names to Admins, which contradicts the "never an email or real name" half of requirements.md:66. The server still never sends names. Add this to the amendment you raise with the user.
> - RELIABILITY: when `view()` is `null` the round check passes, so the notice can show. It is probably harmless because `ReviewPresence` stops beating when there is no view, but `round !== 1`-style guarding (with absent treated as 1) would be clearer.
> - READABILITY: the planned `'Assessor'`-fallback falsifier in tasks.md:228 cannot go red as written. The Implementer reported this correctly. tasks.md should be corrected.
> - Open gap: the 390/768/1440 visual check, the screenshots and the AA check were not done. Moving them to the T-7 walk must be recorded in `execution.md`. The Done-when items in tasks.md:236-237 are not met yet.

- runtime events: none · spawns: implementer 21 calls, 116871 tokens, ended complete; reviewer not reported by host, ended fail.

**Attempt 2 — PASS**
- Skills / effort: angular-developer · high (rework bump from medium).
- Files changed: `review-presence-strip.ts` (visible time-bearing sentence `<p aria-hidden="true">`; names-only `<span class="sr-only">{{ changers() }} changed this result.</span>` inside the live region; new `changers` computed), `review-presence-strip.spec.ts` (one case: after 60 s of fake timers the visible text reads "2 min ago" while the announced text stays "A changed this result.Refresh").
- Red (time back in the live region): `AssertionError: expected 'A changed this result 1 min ago.Refre…' to be 'A changed this result.Refresh' // Object.is equality` (1 failed | 7 passed).
- Implementer verification: build ok; `Test Files 142 passed (142)`, `Tests 2125 passed | 1 skipped (2126)`.
- Evidence re-run (Leader inline): identical → **VERIFIED**.
- Reviewer (akili-reviewer, opus): **PASS** — the live region now holds only text that changes with the list or the changers; `aria-hidden` removes the ticking sentence from the accessibility tree while sighted users still see the time; several changers keep the server order; round 2 empty; the red is on the behaviour; nothing else re-announces on a tick. Named check — label amendment (below) — conforms (`reviewerLabel`: nickname, "Admin · …", "Assessor #<id>", and "First Last (alias)" only for a QA Admin viewer).
- **Execute-time spec edit (Santi, 12-Dec, spec tension resolved "same as the page"):** `requirements.md` Glossary "Presence label" (line 28) and FR-1 AND IT MUST (line 66), `design.md` § 8 `ReviewPresenceStrip` (line 135), `tasks.md` § T-6 Tests and Falsifier (lines 220, 228): "Assessor #<id>" for a null nickname; a QA Admin viewer sees the real name beside the alias as on the rest of the page since F-055; the server never sends names (NFR-3 unchanged). Correction-closure sweep: grep of `'Assessor'` / "real name" / `reviewersLabel` over the spec folder — all sites updated.
- ADVISORY (not gating, not new work): screen-reader users get the names but not the "how long ago" (the only timed sentence is aria-hidden; a visible non-live timed sentence outside the region would restore parity); no check that the sr-only node is the same node after a tick; no sr-only case with two changers. From attempt 1: the live region is created inside `@if` (a region that appears already filled may not be announced — copies the sign-off strip); the notice guard treats a null `view()` as not round 2.
- runtime events: none · spawns: implementer 13 calls, 81806 tokens, ended complete; reviewer not reported by host, ended complete.

**T-6 status: `[~]` — code done and PASS; Done-when items still owed:** the 390 / 768 / 1440 px look against the sign-off strip, the screenshots, and the WCAG AA check. **Deferral with probe** (`leader.md` → *Deferring a check*): assumption "the strip cannot be seen locally because it needs a logged-in review page with presence data"; probe — the dev environment points at `http://localhost:3000/api/v1`, no local DB/API exists (org rule), no component preview mechanism in the repo → confirmed. The check moves to the T-7 walk on qatest; T-6 flips to `[x]` when those screenshots are recorded here.
- Running totals vs budget (~1,100 LOC, 14 rounds): tasks 5/7 closed (+ T-6 code done) · production LOC ≈ 953 + strip and view wiring ≈ 1,040 · review rounds 12/14.

### T-7: Check presence with two accounts on qatest — PARTIAL (`[~]`)

| Field | Value |
|---|---|
| Final status | `[~]` — observations 1–3 pass; 4–6, the falsifier, NFR-1 p95, U-1 and the T-6 visual check still owed |
| Date | 2026-12-14 |
| Environment | qatest, after `dev` merge `1d44bc16` (pipeline run 49286596474: tests, images incl. `migrate`, Jenkins `qa-application-2026-dev-cd` all success) |
| Accounts | A = `admin@prms.pr` acting as Assessor (Claude in Chrome); B = Santi's test assessor (Assessor ST), incognito profile — two users, two browser profiles |
| Result | 9400, timeline 58 "Full Test with Cami", round 1, step 1 open (dates moved by Santi on TEST), status "Not finished in round 1", no reviewer finished |

- **Setup note:** result 8634 could not be used. Step 1 had closed and the step-close job had already marked both assessors finished and returned the result to the program. Moving `timeline_steps` dates reopens the step state, but it does not undo the close. Both callers were read only, so no presence row was written, which is the designed behaviour (FR-1 "Who never appears"). The test moved to 9400, which no one had finished.
- **1. Both see each other — PASS.** A's strip read "Also here: santiago test sanchez (Assessor ST)". The Admin viewer saw the real name beside the alias, per the F-055 label amendment. Santi confirmed his side.
- **2. A approves every field — PASS.** A ran Check all on 9400: 21 of 21 fields validated, with the level-reason dialog answered "Presence test on QA Test (T-7)". Santi: the notice appeared on B "al instante", well within 25 s, and Refresh painted everything green.
- **3. B taps Uncheck all while the notice shows — PASS.** Santi: the toast "This result changed. Look at the fields again, then try again." appeared, and nothing was unchecked.
- **Owed:** 4 (tab close → gone within 70 s), 5 (read-only Admin not seen; this is also the falsifier), 6 (SP view unchanged), NFR-1 p95 from the network panel, U-1, and the T-6 390/768/1440 px screenshots with the AA check.
- **Product feedback (Santi):** the strip works; its look will be improved later. Not new work in this spec.
- **Leader note:** `feat/review-presence` was merged to `staging` (`b1544e90`, staging CI run 49312933036 success) with Yeck's OK, given to Santi on 14-Dec, before items 4–6 were walked. The owed checks are not blockers for staging, but they should run before the staging → `main` PR.

**T-7 close (2026-12-14) — `[x]` with Santi's OK**
- **4. B closes the tab — PASS.** Santi: the other account disappears from the strip after the tab is closed.
- **6. SP view — PASS.** Santi: the SP view does not change.
- **5. Read-only Admin not seen (also the falsifier) — waived by Santi, not observed.** It is covered by the T-3 e2e (`writable && !finished` drops the row; the case "removes the row of a caller who turns Act-as to Read only") and by the setup observation on 8634, where read-only callers wrote no row.
- **NFR-1 p95 and U-1 — not measured on qatest; waived by Santi.** The statement count per beat stays as pinned in T-3 (6 in round 1).
- **T-6 visual check (390/768/1440 px screenshots, AA) — waived by Santi.** He accepted the strip as it looks on qatest, with the look to be improved later, outside this spec.
- **Santi's OK:** "todo lo apruebo" (14-Dec). T-6 and T-7 flip to `[x]`.
