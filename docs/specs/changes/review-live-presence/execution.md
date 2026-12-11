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
