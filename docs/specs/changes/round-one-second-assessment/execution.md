# An optional second assessment in round 1 — Execution Log

## Document Control

| Field | Value |
|---|---|
| Spec path | docs/specs/changes/round-one-second-assessment |
| Branch | `feat/round-one-second-assessment` (from `origin/staging` at `ad094ea`) |
| Approval Mode | gated (requirements.md Document Control) |
| Leader | Claude Code `opus` (T1) |
| Implementer / Reviewer | `.claude/agents/akili-implementer.md` (T2) / `.claude/agents/akili-reviewer.md` (T3) |
| Started | 2026-12-07 — Santi (`66971253+SantiagoSC1999@users.noreply.github.com`) |
| Budget (design § 10) | 9 tasks · ~1,200 LOC · 14 review rounds |

## Run Setup (2026-12-07)

**Environment pre-check (`docs/infrastructure.md` § 6) — failed, resolved by Santi:**

| Check | Result |
|---|---|
| `node -v` | Node v26.13.1 installed at `C:\Program Files\nodejs` but not on PATH (contract says 22.x). Commands run with that folder prefixed to PATH |
| `pnpm -v` | Missing. Installed `pnpm` 12.26.0 globally (`npm i -g pnpm`) — Santi's choice "Instalo pnpm y sigo" |
| `server/.env` | Missing |
| MySQL | No local MySQL; Docker 29.9.3 installed but the daemon is off (probe: `docker info` → cannot connect to `dockerDesktopLinuxEngine`). Shared `qadb` is never migrated or reset by agents |

**Decision (Santi, 2026-12-07):** lint, build, unit and e2e run locally (they need no DB). Checks that need a real MySQL — T-1 migration apply → down → re-apply on existing rows and the CHECK insert rejection; T-3 / T-6 real-DB concurrency and expiry tests — are a **human step** (disposable DB or the VPS). Their evidence is recorded here before the task they belong to is treated as fully verified.

**Baseline before T-1 (`ad094ea` + spec commit `3dc7b17`):** `pnpm lint` clean · `pnpm build` OK · `pnpm test --reporter=dot` → 6 failed / 4694 passed / 6 skipped. The 6 failures are pre-existing and environment-bound (Windows checkout, `core.autocrlf=true`, CRLF files), in two static-scan suites:
- `src/ai-suggestions/ai-contract.spec.ts` — "every copied file matches the manifest of the synced worker commit"
- `src/auth/no-qa-tokens.spec.ts` — 5 cases under "the tree"

Gate for every task: no new failing test beyond these 6.

**Persona drift (`akili doctor --agents`, akili-specs v2.47.0):** leader `primary-instructions`, `test-harness`; reviewer `audit-checklist`; tester `context-alignment`, `prove-behavior` — OUTDATED. Implementer current. Also `nestjs-expert` retired in `AGENTS.md:171`. Santi's choice: continue and record. **Pending item for `staging`:** run `akili doctor --agents --fix` and replace `nestjs-expert` in the Skill Map (shared-file discipline forbids it on this spec branch).

## Production Release Checklist (Santi, 2026-12-07)

Must be ticked before the PR `staging → main`. Owner in brackets.

- [x] **Migration 0018 on a real DB copy** with production-like rows: apply → `.down.sql` → re-apply; the CHECK rejects a half-filled first end (T-1 deferred step) [Santi] — apply verified on QATEST (26 rows, neutral defaults); rollback round-trip not run, risk accepted by Santi 2026-12-09 (prod fallback: restore the pre-release backup)
- [~] **MySQL version** of TEST and PROD ≥ 8.0.19 (`SELECT VERSION()`), needed by the rollback's `DROP CONSTRAINT` [Santi / Cris] — TEST: `8.0.46` (2026-12-09) ✓; PROD still to check
- [ ] **`ALTER` duration and locking** on `result_assessments` at production volume, measured on the copy (the CHECK scans every row; the FK may rebuild the table); if not near-instant, run it in a window with no assessors working [Santi]
- [ ] **Server suites green on Linux** (VPS): `pnpm lint && pnpm build && pnpm test && pnpm test:e2e` — the 6 Windows-only CRLF failures must not appear there [Santi / Yeck]
- [ ] **Unmarked flow unchanged**: existing step-1 and round-2 suites green with no behaviour assertion changed (NFR-2), confirmed per task in this log [Leader]
- [~] **G-1 on qatest** passed and recorded here (mark → A finishes → B validates first → one release to Reporting; Admin release with one assessment) [Santi] — 2026-12-09, both walks PASS (QA side); Reporting receipt not checked
- [ ] **Deploy order**: server first, then client (design § 9) [Yeck / Cris]
- [ ] **No new env vars**: none added so far; recheck at the end of T-9 [Leader]
- [ ] **Rollback plan understood**: once any result is marked, the down script loses that data; in an incident prefer hiding the toggle (client) over running the rollback [Santi / Yeck]
- [ ] **Yeck's OK** for `dev → staging` and `staging → main` (CLAUDE.md § 2) [Yeck]

## Task Execution History

### T-1: Add the second-assessment columns and audit actions (migration 0018)

| Field | Value |
|---|---|
| Final status | **PASS (Reviewer) — open gap: real-DB checks deferred** → task stays `[~]` (Step 2.3 item 0: a `Not Done / Assumptions` gap blocks `[x]` even on PASS) |
| Date | 2026-12-07 |
| Attempts | 1 |
| Requirements covered | NFR-2 (defaults keep unmarked rows unchanged); data for FR-1, FR-2, FR-4, FR-7 |
| Skills / effort | `nestjs-data`, `nestjs-testing` (as listed) · Implementer T2 `medium` · Reviewer T3 `high`, checklist lens mode |

**Attempt 1**
- Files changed: `server/src/database/drizzle/schema/result-assessments.ts` (5 columns, `firstEndOutcomes`, FK `first_ended_by → users.id`, CHECK `chk_result_assessments_first_end`), `server/src/database/drizzle/schema/assessment-audit-events.ts` (`flag_set`, `flag_clear`, `first_end`, `validate_first`), `server/drizzle/0018_round_one_second_assessment.sql` + `drizzle/meta/0018_snapshot.json` + `drizzle/meta/_journal.json` (generated by `pnpm db:generate --name round_one_second_assessment`), `server/drizzle/rollback/0018_round_one_second_assessment.down.sql` (CHECK, FK, 5 columns, enum back to 15 values; header: lossy, valid only while no row uses the new values), `server/src/database/drizzle/schema/schema.spec.ts` (new block `committed migration 0018`, 7 assertions; 3 bookkeeping assertions moved: SQL file count 18→19, audit-action length 15→19, round-two `slice(-4)` → `slice(11, 15)`).
- Implementer verification: `pnpm lint` clean · `pnpm build` OK · `pnpm test --reporter=dot` → 6 failed / 4701 passed / 6 skipped (the 6 = baseline) · `schema.spec.ts` 243/243 · Consumers grep → 14 files, all build.
- Red run (falsifier, observed): CHECK statement removed from the 0018 SQL → `AssertionError: expected [ …(7) ] to have a length of 8 but got 7` in `committed migration 0018 > the migration only adds: five columns, the CHECK, the FK and four enum values` (1 failed, 242 passed); file restored.
- Evidence re-run (Leader inline): same command → 6 failed / 4701 passed / 6 skipped, same 6 baseline cases — **VERIFIED**. Extra: `pnpm db:generate` → "No schema changes, nothing to migrate" (snapshot in sync with schema).
- Reviewer: **PASS** — "T-1 matches design.md § 5 and § 4 line for line … The three edited assertions are bookkeeping counts any migration must move, not behaviour assertions … NFR-2's 'no assertion changed' targets the step-1 / round-2 behaviour suites, none touched." Diff (295 lines, snapshot excluded) delivered as a scratchpad file path instead of inline (Leader deviation, economy).
- runtime events: none
- spawns: implementer 37 calls, 117,296 tokens, ended partial; reviewer 9 calls, 39,242 tokens, ended complete

**ADVISORY (4R, recorded only)**
- RISK: the static spec proves the CHECK is declared and committed, not that MySQL enforces it — the deferred step must run (below).
- RELIABILITY: the down script's `DROP CONSTRAINT` needs MySQL ≥ 8.0.19 (same as 0013's precedent); confirm the engine version during the deferred run.
- READABILITY: "adds the four audit actions" uses `arrayContaining` (order not pinned there; the migration MODIFY test pins it).
- RISK: `0018_snapshot.json` not reviewed — closed by the Leader's `db:generate` "No schema changes" check.

**Not Done / Assumptions (Implementer, verbatim)**
- "The real-DB apply, down and re-apply and the actual CHECK rejection are not run, as agreed. The spec is static only."
- "The down script drops the five columns in reverse order, which the spec checks as a set. The implicit FK index goes with its column."

**Deferred human step (owner: Santi; on a disposable DB or the VPS, with existing pending and ended `result_assessments` rows — never `qadb` unless that is the planned human migration)**
1. `pnpm db:migrate` (applies 0018). Existing rows must read `further_assessment=0, first_ended_as_admin=0, first_ended_by/at/outcome=NULL`.
2. `INSERT INTO result_assessments (timeline_result_id, step_position, role_code, field_config_version, created_by, first_ended_by, first_ended_at) VALUES (<tr_id>, 9, 'x', 1, <user_id>, <user_id>, NOW());` → must fail with ER_CHECK_CONSTRAINT_VIOLATED (3819) on `chk_result_assessments_first_end`.
3. Run `drizzle/rollback/0018_round_one_second_assessment.down.sql` (delete any rows with the new audit actions first).
4. Delete the 0018 row from `__drizzle_migrations`, `pnpm db:migrate` again, repeat step 2. Check `SELECT VERSION()` ≥ 8.0.19.
Record the three outputs here.

**Decisions:** none beyond the run setup. **Issues:** Implementer's `sed` briefly mangled `result-assessments.ts`; restored from backup, byte-identical to the intended edit.
**Running totals vs budget:** tasks 1/9 · LOC ≈ 290 (incl. generated journal; snapshot excluded) / ~1,200 · review rounds 1/14 — within budget.
**Gate decision (Santi, 2026-12-07, "1"):** commit T-1 as is, leave it `[~]`, and start T-2 while T-1's real-DB step is open (dependency override by the user). The deferred DB step runs before the branch goes to `dev`.

### T-2: Read the new state and add the rules and error types — in progress

- Attempt 1, spawn 1 (Implementer T2 `sonnet`, effort `high`, skills `nestjs`, `nestjs-data`, `nestjs-testing`, `tdd` as listed): **runtime event — provider-limit death** ("You've hit your 5-hour limit · resets 10:40am (America/Bogota)", HTTP 429, req_011ChnTNzXr4WDgcAmXg5D7H) at ~08:37.
- Rung 1 tree probe: partial, uncommitted edits in `server/src/assessment/assessment-rules.ts` (+58) and `server/src/assessment/assessment-rules.spec.ts` (+89) — the TDD rules step. Nothing else touched.
- Worker context survives → rung 3 (resume by message) after the reset; rung 2's 3-minute retry cannot clear a 5-hour quota, so it is skipped as not applicable. Attempt counter unchanged.
- Rung 3 applied early at ~08:45: Santi switched to another subscription ("Ya tenemos otra suscripcion puedes continuar ya mismo"), so the worker was resumed by message without waiting for the reset.
- Resumed spawn completed (attempt 1). Files changed (server): `src/assessment/assessment-rules.ts` (`firstEndApplies`, `autoEndAllowed`, helper `secondAssessmentAccess`), `src/assessment/assessment.errors.ts` + `src/common/error-codes.ts` (5 × 409 with catalog messages), `src/assessment/assessment.store.ts` (membership statement + second `users` alias; `buildAssessmentLock` / `LockedAssessment` with the 5 columns), `src/assessment/assessment.service.ts` (view header 5 fields, read-only reason `awaiting_second_reviewer` lowest priority, summary fields only on marked / first-ended), `src/assessment/worklist.store.ts` + `worklist.service.ts` (`furtherAssessment`, `firstAssessedBy`, `awaitingSecond`; `assessedBy` sort unchanged), `models/assessment.model.ts`, `models/worklist.model.ts`, `test/support/in-memory-assessment.ts`; new `src/assessment/assessment-second-assessment-read.spec.ts` (11 tests); updated `assessment-rules.spec.ts`, `assessment.errors.spec.ts`, and additive edits to `assessment.service.spec.ts`, `test/assessment-view.e2e-spec.ts`, `worklist.service.spec.ts`, `test/assessment-worklist.e2e-spec.ts`, `assessment.write-store.spec.ts`, `src/common/error-codes.spec.ts` (14 → 19).
- Red runs (observed): (1) `firstEndApplies` ignoring round → `round 2, marked, no first end: the flag never reaches round 2 — AssertionError: expected true to be false`; (2) `firstEndUser` leftJoin removed → red on `the membership statement selects the five columns and joins users a second time for the first-end nickname` (SQL level via `toSQL()`; the in-memory fake runs no join).
- Evidence re-run (Leader inline): lint clean · build OK · unit 6 failed / 4740 passed / 6 skipped (the 6 baseline) · e2e 49 files, 1480/1480 — **VERIFIED**.
- Reviewer: **PASS**, no issues — "T-2 does what the task asks … No write path changes and nothing new is logged (NFR-3) … The truth table covers all 4 round-2 rows." Declared deviations 1, 2, 4, 6, 7 judged acceptable. Diff 1,509 lines delivered by scratchpad path.
- runtime events: provider-limit death ×1 → rung 3 (resume by message)
- spawns: implementer 82 calls, 270,720 tokens (both legs), ended complete after one death; reviewer not reported by host, ended complete

**ADVISORY (recorded only)**
- RISK (spec tension, NFR-2): exact-shape assertions had to gain the design § 6–7 fields / codes; every edit additive. → amendment proposal at the gate.
- RISK (spec tension, design § 7 "Read side"): no embedded round-1 assessment exists in the round-2 view (only `previousMembershipId`, `assessment.service.ts:3061`, `assessment.store.ts:120`). → amendment proposal at the gate.
- RELIABILITY: the row → record mapping in `DrizzleAssessmentStore.findMembership` / `DrizzleWorklistStore` runs in no test (SQL pinned by `toSQL()`, in-memory world has its own copy). Added to the deferred MySQL step: seed a first-ended row and read back `firstAssessedBy.nickname` and `awaitingSecond: true` through the real adapters.
- READABILITY: header always carries the 3 new fields, summary only when marked — a comment at `AssessmentSummary` pointing to § 9 would help T-3.
- READABILITY: ~40 lines of Prettier reflow on unrelated lines (formatter churn).

**Not Done / Assumptions (Implementer, verbatim excerpts)**
- "FR-8's 'round-2 view's embedded round-1 assessment gains `firstAssessedBy`' is not done. No such embedded object exists in the view today (only `previousAssessmentId`), so I need your ruling or a later task."
- "A first end by an Admin acting as Assessor reads `awaiting_second_reviewer` like any other reviewer, matched on user id."

**Running totals vs budget:** tasks 2/9 (T-1 `[~]`) · LOC ≈ 290 + 634 ≈ 925 (incl. test edits and ~40 reflow lines) / ~1,200 · review rounds 2/14.

**Gate decisions (Santi, 2026-12-07) — execute-time spec edits (carry to the next Reviewer brief as named conformance checks):**
- `requirements.md` § 7 NFR-2 amended: additive fields / error codes from design § 6–7 in exact-shape assertions are allowed; no existing value changes. Reason: spec tension found by the T-2 Reviewer.
- `design.md` § 7 "Read side" amended: the round-2 view embeds no round-1 assessment; the FR-8 hand-off read follows `previousMembershipId` to the round-1 view (already carries `firstAssessedBy`). No new server read. The Implementer's Not Done item on the embedded object is closed by this amendment. Sweep: `judgment.md` W-3 (historical record, left as is); `requirements.md` FR-8 "round-2 hand-off reads" still holds.
- Deferred MySQL step gains: seed a first-ended row and read `firstAssessedBy.nickname` and `awaitingSecond: true` back through `DrizzleAssessmentStore` / `DrizzleWorklistStore`.

**T-2 final status: PASS** (attempt 1) — closed `[x]`.

### T-8: Client contract, mappers and the Assessed-by list — in progress (parallel with T-3)

- Attempt 1 (Implementer T2, effort `medium`, skill `angular-developer`): files `client/src/app/core/api/{assessment.models.ts, assessment-api.ts, acting-role.ts, acting-role.spec.ts}`, `pages/workspace/results/{results.mapper.ts, results.mapper.spec.ts}`, `pages/workspace/overview/overview-live.ts`, `pages/workspace/review/{review.mapper.ts, review.mapper.spec.ts, review-store.ts, review-store.spec.ts}`. Verification: `npx ng build` OK (pre-existing budget warnings), `npx ng test` 111 files, 1519 passed / 1 skipped. Red run: `finishedByCaller &&` removed → `FAIL review-store.spec.ts > second assessment (FR-3, FR-8) > not locked after a first end for another reviewer …`. Evidence re-run (Leader): identical — **VERIFIED**.
- Reviewer attempt 1: **FAIL** — issue 1 (verbatim): "A validation answer that is an automatic first end is never refreshed and never locked for its author. `setValidated` and the bulk validation path (`review-store.ts:423` and `:440`) call `applySummary(summary)` with `finishedByCaller = false` … Violated: design.md § 8 row 'Finish / auto-end answer' ('refresh the view'); T-8 scope 'Finish / validation answer'; FR-2 'Automatic first end'; FR-9 'First-end reviewer reopens the result'. Remediation: in `applySummary` detect the first-end transition (previous `firstAssessedBy` null, summary non-null), `reload()` + toast; optimistic `awaiting_second_reviewer` lock only when `summary.firstAssessedBy.id` is the current user; add a store spec for `setValidated`." ADVISORY: route `SECOND_ASSESSMENT_REFUSALS` through every write path's refusals; `NO_FIRST_END` text drops "Reload the page"; Overview `'—'` → shared `NO_NICKNAME`; no spec for the 3 API calls / Overview `toRow`.
- Attempt 2: rework sent to the same worker (context kept), effort bumped `medium → high`.
- Attempt 2 (same worker, effort `high`): `applySummary` detects the first-end transition on every write path (previous `firstAssessedBy` null → summary `pending` with `firstAssessedBy`), re-reads the view, locks optimistically (`awaiting_second_reviewer`, `canSetFlag` / `canValidateFirst` false) only when `firstAssessedBy.id === me()`. New spec for `setValidated`; attempt-1 "other reviewer" spec now starts from a known first end. Red run: `firstEndNow = false` → `AssertionError: expected "vi.fn()" to be called 2 times, but got 1 times` and `AssertionError: expected null to be 'awaiting_second_reviewer'`. Evidence re-run (Leader): `npx ng build` 0 errors · `npx ng test` 111 files, 1520 passed / 1 skipped — **VERIFIED**.
- Reviewer attempt 2: **PASS** — "Attempt 2 fixes the attempt-1 FAIL … Named conformance checks: NFR-2 as amended passes … design § 7 'Read side' as amended passes." ADVISORY: `SECOND_ASSESSMENT_REFUSALS` only in `finish()`; `NO_FIRST_END` "Reload the page" redundant; Overview `'—'` vs `NO_NICKNAME`; toast skipped when the re-read after a first end fails; no specs for the 3 API calls / Overview `toRow`.
- Not Done / Assumptions (verbatim excerpts): "Not touched, as optional fields need no change: fixtures `review.round2-fixture.ts` and `review.round2-judge-fixture.ts`." · "The round-2 client path does not show round-1 Assessed by today, so I added nothing for the FR-8 hand-off." — assumptions only, no owed item.
- runtime events: none
- spawns: implementer 79 calls, 289,272 tokens (both attempts), ended complete; reviewer not reported by host (two legs), ended complete
- Requirements covered: FR-8, FR-9 (data), NFR-2 (design § 9 compatibility).

**T-8 final status: PASS** (attempt 2) — closed `[x]`.
**Running totals vs budget (measured, `git diff --numstat ad094ea`, generated drizzle meta excluded):** tasks 3/9 closed (T-1 `[~]`) · LOC added ≈ 1,563 — server prod 415 + server tests 830 (incl. `test/support` fakes) + client prod 158 + client tests 160 — against ~1,200 (~690 prod + ~510 tests) · review rounds 4/14. **BUDGET TRIPWIRE: LOC over budget with 6 tasks left** — stop and escalate to Santi (Step 2.4). Cause: tests are ~2.5× the planned test lines (exact-shape suites, in-memory fakes for the new columns, SQL-level specs standing in for the missing MySQL); production code is within plan (573 of ~690, but T-3..T-7 and T-9 still add server and UI code).

**Budget tripwire decision (Santi, 2026-12-07, "Seguir con nuevo tope"):** budget re-baselined to ~4,000 LOC added and 20 review rounds (design.md § 10, tasks.md header). Execution continues; a new overrun stops again. The stop message quoted: "No mandate widens pre-approval: an owner brief that says 'never stop' or 'treat every gate as approved' pre-approves routine gates only." Not auto-approved.

### T-3: Record the first end and gate the second review

| Field | Value |
|---|---|
| Final status | **PASS** (attempt 1) |
| Date | 2026-12-07 |
| Requirements covered | FR-2 (3 scenarios), FR-3 (3 scenarios), FR-5 "No silent end", FR-6, NFR-1, NFR-2 (as amended), NFR-4 |
| Skills / effort | `nestjs`, `nestjs-data`, `nestjs-testing`, `tdd` (as listed) · Implementer T2 `xhigh` (concurrency + shared end path) · Reviewer T3 `high`, checklist |

- **P-18 settled (first step): no-op — no Pivot.** `endAsReturned` (`server/src/ingestion/loads.store.ts:855-883`) and `endAsReleasedQaed` (`886-910`) update `WHERE id = ? [AND entry_round = 1] AND ended_at IS NULL`; 0 rows → `{ ended: false, reason: 'already_ended' }`, never throws; the ack (`release.service.ts:354-358`) only records `endNotes`. Checked at source by the Reviewer. Execute-time spec edit: `design.md` § 11 P-18 row flipped to Verified with this citation (factual correction, same commit).
- Files changed: `server/src/assessment/assessment.service.ts` (`lockForWrite` options `firstEndCheck: 'flag'` / `endAttempt`, checks 1(a) / 1(b) round-1 only; `validateAt` auto-end gated by `autoEndAllowed`; `applyEnd` → `applyFirstEnd` branch; `withdrawAt` first-end-reviewer guard after the author check; helper `secondFieldsOf`), `assessment.store.ts` (`FirstEndWrite`, `recordFirstEnd`, `buildRecordFirstEnd` conditional UPDATE), `test/support/in-memory-assessment.ts`, new `assessment-second.service.spec.ts` (21 tests), new skip-gated `assessment.first-end.mysql.spec.ts` (2 tests), `assessment.end-store.spec.ts` (+2 `toSQL()` tests).
- Red run (new spec vs old code): 12 behavioural failures, e.g. `expected { status: 'quality_assessed', …(3) } to match object { status: 'pending', …(5) }`. Falsifiers: first-end branch off → 7 fail incl. `AssertionError: expected [ { assessmentId: 1, …(6) } ] to deeply equal []`; check 1(a) off → 2 fail `Error: expected a refusal`.
- Race (in memory): `holdLockUntil = 2` — both `held` reads and both `lockAssessment` calls precede the first `recordFirstEnd`; loser 409 `ASSESSMENT_FIRST_END_TAKEN`, one `first_end` audit, zero releases.
- Evidence re-run (Leader): lint clean · build OK · unit 6 failed / 4763 passed / 8 skipped (6 = baseline) · e2e 49 files, 1480/1480 — **VERIFIED**.
- Reviewer: **PASS** — "The T-3 server diff meets FR-2, FR-3, FR-5, FR-6 and NFR-1/2/4 as design § 7 steps 1–3 and 'Withdraw (W-1)' describe … NFR-2 (amended) passes: no existing spec assertion is changed."
- runtime events: none
- spawns: implementer 78 calls, 237,595 tokens, ended complete; reviewer not reported by host, ended complete

**ADVISORY (recorded only)**
- RISK / evidence gap: `assessment.first-end.mysql.spec.ts` re-implements the service decision inline; on a real DB it proves the row lock and conditional UPDATE only — not `ASSESSMENT_FIRST_END_TAKEN` nor zero releases through `AssessmentService` (those are proven in memory). Added to the deferred MySQL step; a follow-up driving `service.finish` on MySQL is a candidate proposal, not new scope here.
- RELIABILITY: `pool.on('connection', c => void c.query('SET FOREIGN_KEY_CHECKS=0'))` drops errors.
- READABILITY: brace-less two-line `if (options.endAttempt === true)` in `lockForWrite`.
- RESILIENCE: a non-ending answer from a stale `held` carries `firstAssessedBy.nickname: null` (client reloads on the transition, T-8).

**Not Done / Assumptions (verbatim excerpts):** "The real-DB spec drives the real unit of work and write store, not `AssessmentService` … It proves the row lock and the conditional UPDATE only." · "1(b) for validations runs only when the rules would end." · "Additive answer fields are also added to non-ending validation answers and final ends of marked assessments." — accepted by the Reviewer; no owed item.

**Deferred MySQL step gains:** `cd server && ASSESSMENT_IT_DATABASE_URL=mysql://user:pass@host:3306/<name_with_test> pnpm exec vitest run src/assessment/assessment.first-end.mysql.spec.ts` (refuses a schema without "test" or named `qadb`).

**Running totals vs budget (re-baselined):** tasks 4/9 closed (T-1 `[~]`) · LOC added ≈ 1,563 + T-3 1,168 ≈ 2,731 / ~4,000 · review rounds 5/20 (T-9 review pending).

### T-9: Review and Results UI for the second assessment — in progress (parallel with T-4)

- Attempt 1 (Implementer T2, effort `medium`, skills `impeccable-bridge`, `angular-developer`): new `review/review-second-assessment.ts`, `review/review-view.second.spec.ts`, `results/results-view.second.spec.ts`; changed `review/review-view.ts/.html`, `review/review-store.ts`, `results/results-table.ts`, `results.mapper.ts`, `results-store.ts`, `results-view.ts/.html`. QA kit `qa-switch` / `qa-dialog` used (no spartan switch / alert-dialog exists). Verification: build OK, tests 113 files, 1530 passed / 1 skipped. Red: `first-end reviewer A: banner with A and the outcome, no Validate first, no Finish` — `AssertionError: expected <button data-slot="button" …(8)></button> to be null`. Evidence re-run (Leader) — **VERIFIED**.
- Reviewer attempt 1: **FAIL** — issue 1 (verbatim): "`showReadOnlyBanner` (review-view.ts:141) hides the read-only banner when the reason is `awaiting_second_reviewer` … For A it only says 'First assessment by ana (validated) — waiting for a second assessment': it never says the result is read only for A, or why A cannot act. Violated: requirements.md FR-9 bullet 2 ('…and a read-only banner for the first-end reviewer'); design.md § 8 Second-assessment banner row. Remediation: show the read-only reason to A; extend the 'first-end reviewer A' test to assert 'A different assessor must do the second one'; falsifier: re-add the suppression." ADVISORY: move `SECOND_ASSESSMENT_REFUSALS` to `core/api`; row action tone `link` vs `danger-quiet`, confirm `danger` vs `primary`; "Awaiting 2nd assessment" shares the amber of "Awaiting response"; banner border = background token; double label naming path; `confirmRelease` silent return after a refusal; shared `secondError` signal.
- Spec tensions raised by the Reviewer (to the next gate): design.md § 8 "spartan switch" / "spartan alert-dialog" vs. the codebase (QA kit `qa-switch` / `qa-dialog`, listed in ux-ui design § 8); tasks.md T-9 "footer Finish disabled for A" vs. design § 8 "Finish follows the view's write rights" (Finish is absent).
- Attempt 2: rework to the same worker, effort `medium → high`.
- T-4 attempt 1 and T-9 attempt 2: **runtime event — provider-limit death** ×2 ("You've hit your 5-hour limit · resets 1:30pm (America/Bogota)", req_011ChnXW7DqXU6eibo533f1r, req_011ChnXWBVK9rrVKq5miJh1A). Rung 1 tree probe recorded below; Santi re-logged in (`/login`) and said "continua" → rung 3, both workers resumed by message. Attempt counters unchanged.
- T-9 attempt 2 (resumed, effort `high`): removed the `showReadOnlyBanner` computed; `review-view.html` read-only branch back to `@else if (page.banner)` — A sees "You did the first assessment of this result. A different assessor must do the second one." plus the second-assessment banner. Spec asserts `[data-testid="review-read-only"]` contains that text. Advisories briefly applied before the Leader's correction, then reverted (confirmed in the diff). Red: suppression re-added (`@else if (page.banner && !second().banner)`) → only `first-end reviewer A: banner with A and the outcome, no Validate first, no Finish` failed (4 passed / 1 failed); exact assertion text not captured (Reviewer: most likely a null-dereference TypeError, accepted as a behavioural red). Evidence re-run (Leader): build 0 errors · tests 113 files, 1530 passed / 1 skipped — **VERIFIED**.
- Reviewer attempt 2: **PASS** — "The rework fixes my one attempt-1 FAIL, so T-9 now meets FR-9 and design.md § 8." ADVISORY: assert `not.toBeNull()` before `.textContent`; A sees two overlapping banners (wording for HITL); attempt-1 advisories still open for HITL (catalog location, button tones `link`→`danger-quiet` / `primary`→`danger`, amber shared with "Awaiting response", invisible banner border, double switch naming, `confirmRelease` silent return, shared `secondError`).
- runtime events: provider-limit death ×1 (attempt 2) → rung 3
- spawns: implementer 52 calls, 214,242 tokens (both attempts), ended complete after one death; reviewer not reported by host (two legs), ended complete
- **Status: code PASS, task stays `[~]`** — "Done when: client command green; HITL OK recorded": the UI HITL pause (desktop + 360 px, contrast, focus, wording) is owed with Santi.
- Requirements covered (code): FR-9, FR-1 (toggle), FR-4 (action), FR-7 (admin action + confirm), NFR-5 (roles / accessible names in specs).

**Gate decisions (Santi, 2026-12-07) after T-9 attempt 2:**
- Execute-time spec edits (carry to the next Reviewer brief): `design.md` § 8 rows "Further assessment toggle" and "Admin action" — spartan switch / alert-dialog → QA kit `qa-switch` / `qa-dialog` (neither exists in `client/src/app/spartan/`); `tasks.md` T-9 Scope and Tests — "spartan switch" → QA kit `qa-switch`, "footer Finish disabled for A" → "absent for A" (Finish follows the view's write rights, design § 8). Code unchanged.
- UI HITL for T-9 moves to qatest together with G-1 (no local server / DB here). T-9 stays `[~]` until then. Items to decide at that check: outcome wording in the banner ("validated" / "with comments"); A's two stacked banners (merge or reword); row action tone `link` vs `danger-quiet` and confirm `primary` vs `danger`; "Awaiting 2nd assessment" amber shared with "Awaiting response"; invisible banner border; 360 px stacking, focus order, dark mode.
- Untracked worktree `onecgiar_qa-dev-merge/` inside the repo (detached at `1f46642`, created 2026-12-07 09:09, not by this run): left untouched; Santi tells Yeck.

### T-4: Add the Further assessment and Validate first assessment routes — in progress

- Attempt 1 (Implementer T2, effort `medium`, skills `nestjs`, `nestjs-testing`, `tdd`; one provider-limit death → rung 3): files `server/src/assessment/{assessment.service.ts, assessment.controller.ts, assessment.store.ts, assessment-log.ts, dto/set-further-assessment.body.ts}`, `server/test/support/in-memory-assessment.ts`, new `assessment-second-routes.service.spec.ts` (16), new `test/second-assessment-routes.e2e-spec.ts` (18). Red: `{ firstEndCheck: 'flag' }` in `validateFirstAt` → "by A" `Error: expected a refusal`. Evidence re-run (Leader): lint clean · build OK · unit 6 failed / 4779 passed / 8 skipped (baseline 6) · e2e 50 files, 1498/1498 — **VERIFIED**.
- Reviewer attempt 1: **FAIL** — (1) Swagger text on PUT `…/further-assessment` says 403 `ASSESSMENT_READ_ONLY` for "PROGRAM, TPB, PPU, or an ADMIN with no acting role", but TPB / PPU / PROGRAM get 404 `ASSESSMENT_NOT_FOUND` in round 1 (violates `server/AGENTS.md` OpenAPI rule, T-4 Done-when, design § 6 row 1). (2) Role matrix incomplete: e2e covers TPB and admin-without-role only; PPU missing (fixture has `sub-ppu`, `test/support/assessment-app.ts:221`); no PROGRAM case and no recorded reason (violates T-4 Tests / Disqualifier, FR-1 "Not a reviewer"). ADVISORY: copied T-3 header comment; fast-fail `validateFirstAt` when `held === null`; no route-specific OpenAPI assertions; 400 list vs `finish`.
- Spec tension raised: FR-1 "Not a reviewer" says 403 for PROGRAM, TPB, PPU, but the existing access model answers 404 `ASSESSMENT_NOT_FOUND` to a caller with no reviewer row (`assessment.service.ts:3121-3122`; decided before in `docs/specs/archive/2026-12-02-bugfix--lead-round-one-delete/judgment.md:28`, S-4). → amendment proposal at the gate.
- **Gate decision (Santi, 2026-12-07, "Ajustar a 404"):** execute-time spec edit — `requirements.md` FR-1 "Not a reviewer": PROGRAM / TPB / PPU → 404 `ASSESSMENT_NOT_FOUND`, ADMIN with no acting role → 403 `ASSESSMENT_READ_ONLY`, nothing changes; restatements swept in `tasks.md` (T-4 Requirements, Coverage table). Carry to the T-4 re-review as a named check.
- Attempt 2: rework to the same worker, effort `medium → high`.
- Attempt 2 (same worker, effort `high`): Swagger refusal sentence on both routes per amended FR-1 (403 ADMIN no acting role, and TPB/PPU on round 2; 404 no reviewer row on round 1); e2e role tables cover TPB, PPU, PROGRAM (real principal: `sub-guest` granted PROGRAM on program 1 via `grant()` + optional `programId` in `test/support/assessment-app.ts`) → 404, ADMIN no acting role → 403, with "nothing changes" assertions. Red: PPU flag row expecting 403 → `AssertionError: expected 404 to be 403`; restored. Evidence re-run (Leader): lint clean · build OK · unit 6 failed / 4779 passed / 8 skipped (baseline) · e2e 50 files, 1502/1502 — **VERIFIED**.
- Reviewer attempt 2: **PASS** — "Attempt 2 fixes both FAIL issues from attempt 1 and matches the amended FR-1 'Not a reviewer' scenario … Named check, conformance with the spec edit: the shipped behavior and the Swagger text agree." ADVISORY: no e2e for the documented round-2 TPB/PPU 403; T-3 header comment carried in `assessment-second-routes.service.spec.ts`; fast-fail `validateFirstAt` when `held === null`; no route-specific `openapi.e2e-spec.ts` check.
- Not Done (Implementer, verbatim): "the in-service 403 for TPB/PPU on a round-2 membership is stated in Swagger but has no e2e case." — not an owed item of T-4 (round-2 role rows are not in the task's Tests); recorded.
- runtime events: provider-limit death ×1 (attempt 1) → rung 3
- spawns: implementer 45 calls, 462,342 tokens (both attempts), ended complete; reviewer not reported by host (two legs), ended complete
- Requirements covered: FR-1 (both scenarios, as amended), FR-4 (both), FR-5 "Second reviewer returns the result", FR-7 BUT (`FLAG_LOCKED`).

**T-4 final status: PASS** (attempt 2) — closed `[x]`.
**Running totals vs budget (measured, `git diff --numstat ad094ea HEAD`, generated drizzle meta excluded):** tasks 4/9 closed (T-2, T-3, T-4, T-8; T-1 and T-9 `[~]`) · LOC added 4,474 — production 1,420, tests 3,054 — against the re-baselined ~4,000 · review rounds 9/20. **BUDGET TRIPWIRE (second): LOC over the re-baselined budget with T-5, T-6, T-7 left** — stop and escalate to Santi. Cause: tests again (~68 % of added lines: exact-shape e2e tables, in-memory fakes, role matrices); production stays moderate (1,420).

**Second budget tripwire decision (Santi, 2026-12-07, "Seguir con tope 6.500"):** budget re-baselined to ~6,500 LOC added and 26 review rounds (design.md § 10, tasks.md header). Briefs for T-5..T-7 ask for one test per code branch, no duplicated tables. The stop message quoted the no-widening sentence. Not auto-approved.

### T-5: Admin release with one assessment — in progress

- Attempt 1 (Implementer T2, effort `xhigh`, skills `nestjs`, `nestjs-auth`, `nestjs-testing`, `tdd`): `releaseSingle` / `releaseSingleAt` (own minimal context, timeline FOR SHARE then assessment FOR UPDATE, design § 7 checks, `endOnFinish`, `flag_clear` audit actor admin, `applyEnd` finisher override `{ id, asAdmin }`), new `EndContext` type, helper `nicknameOfFirstEnd`; controller POST `…/release-single` with `@RequirePermission(Permission.ADMIN_ACCESS)`; store `AssessmentEndWrite.clearFlag?`; log action `release_single`; e2e `release-single` describe (8 tests, no acting-role header); in-memory fake honours `clearFlag`. Red (greenfield): 8/8 `AssertionError: expected 404 to be 200` (or 403 / 409). Falsifier (override → `undefined`): 2 failed — `step 1 closed: the final end keeps A as Assessed by…` and the repair-path test. Evidence re-run (Leader): lint clean · build OK · unit 6 failed / 4779 passed / 8 skipped (baseline) · e2e 50 files, 1510/1510 — **VERIFIED**.
- Review mode: **parallel lens reviewers** (security surface): conformance + reliability, and security + risk.
- Both lenses **FAIL** on the same issue (in scope, adjudicated by the Leader): `releaseSingleAt` never checks that the caller holds ADMIN; only the route guard protects it, and `resolveMembership` lets any caller with reviewer rows through. Violated: design.md § 7 "Admin release with one assessment (S-2)" — "Checks under the lock: caller holds the ADMIN role …"; `server/src/users/AGENTS.md` (DD-4: a handler that loads a scoped resource must call `can()` itself). Remediation: `if (!this.authorization.can(user, Permission.ADMIN_ACCESS)) throw` the guard's 403 `AUTH_PERMISSION_DENIED` before any write; keep the route guard; add a service-level test with an ASSESSOR caller who has reviewer rows (403, zero audit / release rows).
- ADVISORY (recorded): 60 s current-user cache window on every `ADMIN_ACCESS` route (accepted residual, not task-specific); `flag_clear` written even when the flag is already false (unreachable today); no test proving `X-Acting-Role` is ignored; repair-path mixes pre-lock `membership.endReason` with locked `membershipEnded` (fails safe with a 409 in the NEW-1 window; selecting `ended_reason` in the lock would close it); `stepPosition === null` and `release_sent` actor untested; repair-path test could also assert `finishedBy` and audit actors; `applyEnd` positional optionals.
- Attempt 2: rework to the same worker, effort stays `xhigh` (T2 ceiling, `effort ceiling: held xhigh`), both lens reports relayed.
- Attempt 2 (same worker, effort `xhigh`, `effort ceiling: held xhigh`): `releaseSingleAt` opens the `unitOfWork.run` callback with `if (!this.authorization.can(user, Permission.ADMIN_ACCESS)) throw new PermissionDeniedError();` (the guard's own class), before the timeline lock and any write; route guard kept; new service test — direct `releaseSingle` by an ASSESSOR with reviewer rows on a first-ended result → 403 `AUTH_PERMISSION_DENIED`, nothing written, no audits, no releases. Red: check disabled (`if (false as boolean)`) → `Error: expected a refusal`; restored. Evidence re-run (Leader): lint clean · build OK · unit 6 failed / 4780 passed / 8 skipped (baseline) · e2e 50 files, 1510/1510 — **VERIFIED**.
- Reviewers attempt 2: security + risk **PASS** — "Attempt 2 fixes the issue from attempt 1 … the role comes from the request's cached user, so it reads the same data before or after the lock." Conformance + reliability **PASS** — "A role is not a locked row … The check now sits with the other gate checks in one transaction and comes before every write, which is what design § 7 is protecting."
- ADVISORY (recorded): comments cite DD-4 where DD-6 is meant; ADMIN check after `resolveMembership` / `assessedOf` (direct callers may see 404 / 409 before 403; HTTP guard answers first); repair-path pre-lock `endReason` (fails safe); `stepPosition === null` and `release_sent` actor untested; 60 s current-user cache window on every `ADMIN_ACCESS` route (**accepted residual**, not task-specific); `flag_clear` when the flag is already clear (unreachable); no `X-Acting-Role`-ignored test.
- Not Done / Assumptions (Implementer, verbatim excerpts): "`clearFlag` is my addition … Design § 7 says to clear the flag, so I added `clearFlag` to the end UPDATE." · "The store adapter has no real-DB spec, per the brief." — accepted by both lenses; no owed item.
- runtime events: none
- spawns: implementer 73 calls, 408,169 tokens (both attempts), ended complete; reviewers ×2 lenses × 2 legs, not reported by host, ended complete
- Requirements covered: FR-7 (scenario, AND audit names the Admin, AND IT MUST refusals, `timeline_closed` repair exception).

**T-5 final status: PASS** (attempt 2) — closed `[x]`.
**Running totals (after T-5):** tasks 5/9 closed (T-2, T-3, T-4, T-5, T-8; T-1, T-9 `[~]`) · LOC added 4,832 / ~6,500 · review rounds 13/26 (T-5 counted 4 lens verdicts).

### T-6: Keep waiting results out of the expiry (FR-11) — in progress

- Attempt 1 (Implementer T2, effort `medium`, skills `nestjs-data`, `nestjs-testing`): `server/src/ingestion/loads.store.ts` (`buildEndMemberships`, `NOT EXISTS` only for `timeline_closed`, chunks of 500), new `loads.store.expiry-guard.spec.ts` (3 `toSQL()`), new skip-gated `loads.store.expiry-guard.mysql.spec.ts` (4), `loads.unit-of-work.spec.ts` (additive: guard clause + `'pending'` param). Falsifier (guard on every reason): `released_qaed keeps today's statement, with no guard` / `returned …` — `AssertionError: expected 'update `timeline_results` set `ended_…' to be 'update `timeline_results` set `ended_…'`. Evidence re-run (Leader): lint clean · build OK · unit 6 failed / 4783 passed / 12 skipped (baseline) · e2e 1510/1510 — **VERIFIED**. `tsc --noEmit` errors in `test/support/in-memory-*.ts` and `loads.unit-of-work.spec.ts:247` checked by the Leader: pre-existing (blame 2026-11-04 / 11-11).
- Reviewer attempt 1: **FAIL** — the forced-interleaving case stops at the broken state and never shows the repair; the only repair test (`test/second-assessment-routes.e2e-spec.ts:337`) hand-sets `ended: true, endReason: 'timeline_closed'` in memory, so nothing shows the real rows left by the race satisfy the repair predicate (`assessment.service.ts:1348-1353`, `lockAssessment` `membershipEnded` subquery `assessment.store.ts:1291`, membership `endReason`). Violated: design.md § 7 "Expiry guard" ("a concurrency test that forces the interleaving and proves the repair"); T-6 Tests. ADVISORY: under REPEATABLE READ the expiry UPDATE's subquery does locking reads, so the real race window is smaller than the commit-level test suggests; guard relies on "no first end on round 2" — comment it; in-memory `endMemberships` unguarded; opaque `seed` offsets.
- Attempt 2: rework to the same worker, effort `medium → high`.
- Attempt 2 (same worker, effort `high`, minimum remediation path): the skip-gated interleaving case continues past the broken state — re-runs the real `lockAssessment` inside `DrizzleAssessmentUnitOfWork` (`membershipEnded === true`, `status 'pending'`, `firstEndedBy = USER_A`), reads the membership `endReason` from `timeline_results`, and asserts the repair predicate of `assessment.service.ts:1348-1353` lets the release proceed; cites `test/second-assessment-routes.e2e-spec.ts:337` for the service-level release. One comment line in `buildEndMemberships` (guard relies on no first end on round 2). Evidence re-run (Leader): lint clean · build OK · unit 6 failed / 4783 passed / 12 skipped (baseline) · e2e 1510/1510 — **VERIFIED**.
- Reviewer attempt 2: **PASS** — "The interleaving case … now shows that the real rows left by the race can be repaired … the membership read maps `endReason: t.endReason` straight from the column (assessment.store.ts:670)." ADVISORY: the spec copies the repair predicate (drift risk — share a helper or cross-reference); the test models the race at commit level only (the real service holds the assessment `FOR UPDATE`, so the expiry likely waits and skips the row); in-memory `endMemberships` unguarded.
- Not Done (Implementer, verbatim): "The real `releaseSingleAt` is not run over the race-left rows. The two halves are joined at the predicate level." — accepted by the Reviewer as the minimum remediation.
- Deferred MySQL step gains: `cd server && ASSESSMENT_IT_DATABASE_URL=mysql://user:pass@host:3306/<schema-with-test> pnpm exec vitest run src/ingestion/loads.store.expiry-guard.mysql.spec.ts`.
- runtime events: none
- spawns: implementer 44 calls, 273,355 tokens (both attempts), ended complete; reviewer not reported by host (two legs), ended complete
- Requirements covered: FR-11 (scenario + BUT), NFR-1 (race via the T-5 repair path).

**T-6 final status: PASS** (attempt 2) — closed `[x]`.

### T-7: End-to-end suite for the second assessment — in progress

- Attempt 1 (Implementer T2, effort `medium`, skill `nestjs-testing`): new `server/test/second-assessment.e2e-spec.ts` (4 tests: validate-first journey with one `not_qaed` release; admin release-single journey + repeat 409; FR-10 two authors in the round-2 thread; NFR-3 log spy). Falsifier (`firstEndApplies` → false): red at helper `firstEndByA` — `AssertionError: expected { status: 'returned', …(6) } to match object { status: 'pending', …(1) }`. Evidence re-run (Leader): lint clean · e2e 51 files, 1514/1514 — **VERIFIED**. Grep `new Date()` in `server/src/assessment` (non-spec): 2 hits, `assessment.module.ts:130, :133` (DI clock providers, blame `4333111` 2026-11-11, present at base `ad094ea`).
- Reviewer attempt 1: **FAIL** — (1) FR-10 test asserts author ids only, not nicknames (FR-10: "each by its author's nickname"); (2) NFR-3 log spy plants no user name (first name defaults to the sub) — NFR-3 lists "name". Both fixable in the test file. Spec tension (not counted against the Implementer): NFR-4 / T-7 Done-when "grep → 0" vs. the pre-existing DI clock providers, which are how NFR-4's "clock read once per request" is implemented → amendment at the gate. ADVISORY: the outbox assertion is not independently falsified (helper catches the mutation first); FR-10 fixture uses array order (`pop`/`push`); NFR-3 test does not assert route statuses before reading logs.
- Attempt 2: rework to the same worker, effort `medium → high`.
- **Gate decision (Santi, 2026-12-07, "Ajustar"):** execute-time spec edit — `requirements.md` NFR-4 and `tasks.md` T-7 (Requirements, Tests, Done when): "no `new Date()` in `server/src/assessment` outside the module clock providers (`assessment.module.ts`)". Code unchanged. Carry to the T-7 re-review as a named check.
- Attempt 2 (same worker, effort `high`): FR-10 thread authors asserted as `{ id, nickname }` pairs (+ `toHaveLength(2)`); NFR-3 plants unique first/last names for A, B and the admin (all in `secrets`); route statuses asserted (200 / 200 / 201) before reading logs — this exposed that attempt 1's planted-body comment was a vacuous 409 (A after A's own first end); the comment now comes from B (201). Reds: `AssertionError: expected [ { id: 6, nickname: 'Pia' }, …(1) ] to deeply equal ArrayContaining{…}` and `AssertionError: expected '{"event":"assessment","action":"furth…' not to contain 'ibex-first-7743'`; restored. Evidence re-run (Leader): lint clean · e2e 51 files, 1514/1514 · amended grep → 0 hits outside `assessment.module.ts` — **VERIFIED**.
- Reviewer attempt 2: **PASS** — "Attempt 2 fixes both issues from attempt 1, and I found no new ones … NFR-4 (amended) … Done-when is met." ADVISORY: NFR-3 test title lacks "name"; FR-10 fixture restore uses array order; comment which body carries the marker.
- runtime events: none
- spawns: implementer 43 calls, 274,738 tokens (both attempts), ended complete; reviewer not reported by host (two legs), ended complete
- Requirements covered: FR-10, NFR-1, NFR-3, NFR-4 (as amended), FR-2..FR-7 happy paths over HTTP.

**T-7 final status: PASS** (attempt 2) — closed `[x]`.

## Summary (code complete — human checks open), 2026-12-07

| Task | Status | Closing record |
|---|---|---|
| T-1 migration 0018 | `[~]` | Reviewer PASS; real-DB apply → down → re-apply + CHECK rejection owed (Santi) |
| T-2 read side, rules, errors | `[x]` | PASS (attempt 1) |
| T-3 first end + second-review gate | `[x]` | PASS (attempt 1) |
| T-4 flag + validate-first routes | `[x]` | PASS (attempt 2) |
| T-5 admin release with one assessment | `[x]` | PASS ×2 lenses (attempt 2) |
| T-6 expiry guard | `[x]` | PASS (attempt 2) |
| T-7 e2e suite | `[x]` | PASS (attempt 2) |
| T-8 client contract + Assessed-by list | `[x]` | PASS (attempt 2) |
| T-9 Review / Results UI | `[~]` | Reviewer PASS (attempt 2); UI HITL owed at qatest with G-1 |
| G-1 qatest check | `[ ]` | Human, after merge to `dev` |

- **Totals:** LOC added 5,371 (production 1,688, tests 3,683; generated drizzle meta excluded) against the twice re-baselined ~6,500 (original ~1,200) · review verdicts 18 against 26 (original 14) · no HALT, no Pivot, no FATAL_FAIL · runtime events: provider-limit death ×4, all recovered at rung 3.
- **Final verification at `3df4447`:** server lint clean · build OK · unit 6 failed (pre-existing Windows CRLF baseline) / 4783 passed · e2e 51 files, 1514/1514 · client build OK, 113 files, 1530 passed / 1 skipped.
- **Execute-time spec edits (all approved by Santi, 2026-12-07):** NFR-2 (additive fields/codes), design § 7 Read side (no embedded round-1 assessment), design § 11 P-18 → Verified, design § 8 + T-9 (QA kit `qa-switch` / `qa-dialog`, Finish absent for A), FR-1 "Not a reviewer" (404 / 403), NFR-4 (outside module clock providers), budget re-baselined twice.
- **Deferred MySQL step (Santi, on a schema whose name contains "test", never `qadb`):** T-1 migration steps above; `ASSESSMENT_IT_DATABASE_URL=… pnpm exec vitest run src/assessment/assessment.first-end.mysql.spec.ts`; `… src/ingestion/loads.store.expiry-guard.mysql.spec.ts`; read back `firstAssessedBy.nickname` / `awaitingSecond` through the Drizzle adapters.
- **Pending for `staging` (not this branch):** `akili doctor --agents --fix`; replace retired `nestjs-expert` in the `AGENTS.md` Skill Map.
- **Open advisories worth a follow-up proposal (not scope here):** real-DB test driving `AssessmentService.finish` / `releaseSingle`; shared helper for the repair predicate; e2e for the round-2 TPB/PPU 403; move `SECOND_ASSESSMENT_REFUSALS` to `core/api`.

## Integration: migration renumbered 0018 → 0019 (2026-12-07)

- **Why:** the merge of this branch into `dev` stopped on a conflict in `server/src/database/drizzle/schema/schema.spec.ts`; `origin/staging` (and `dev`) had gained `server/drizzle/0018_ai_usage_role_key.sql` from `bugfix/ai-usage-admin-role-code` after this branch's base. The merge was aborted (`git merge --abort`); nothing was pushed to `dev`. Santi approved: merge `origin/staging` into this branch and renumber ours to 0019.
- **Done (Implementer T2, effort `high`):** `620c787` merge `origin/staging` (3 conflicts, all migration files: staging's 0018 snapshot and journal kept; `schema.spec.ts` keeps both blocks, file count 20); `e3361d6` `git mv` to `0019_round_one_second_assessment.sql` / `rollback/0019_….down.sql`, new `meta/0019_snapshot.json` + journal idx 19 via `pnpm db:generate`; `d91b813` restores the audit-action count assertion to 19 (a sed slip). 0019 SQL byte-identical to the old 0018 SQL.
- **Evidence (Leader):** `0019_snapshot.prevId === 0018_snapshot.id` → true · `pnpm db:generate` → "No schema changes" · server lint clean · build OK · unit 6 failed / 4786 passed / 12 skipped (baseline) · e2e 1522/1522 — **VERIFIED**. Client (Implementer): build OK, 1531 passed / 1 skipped.
- **Spec docs corrected** (Correction Closure, same commit): `design.md` § 4 tree and § 5 (migration and rollback names → 0019), `tasks.md` T-1 title, Scope, Verification. Every "0018" in this spec's earlier execution entries refers to the pre-renumber name. Hits in `docs/specs/bugfix/ai-usage-admin-role-code/{design,judgment}.md` are that spec's own record of the anticipated collision — not edited.
- **Deferred MySQL step now applies 0019** (after staging's 0018): apply → `rollback/0019_….down.sql` → re-apply.
- **Reviewer: PASS** — "The renumber is correct and safe for the data … journal idx 18 `0018_ai_usage_role_key`, idx 19 `0019_round_one_second_assessment` … snapshot chain unbroken … the two down scripts are independent … No code under `server/` still says `0018_round_one_second_assessment`."
- **Note for anyone who ran the old `0018_round_one_second_assessment` on a local DB:** before `pnpm db:migrate`, run `rollback/0019_round_one_second_assessment.down.sql` and delete the old 0018 row from `__drizzle_migrations`; otherwise staging's 0018 applies and 0019 fails on duplicate columns. (No shared DB ran it — `qadb` was never migrated by this spec.)
- ADVISORY (recorded): `server/src/database/AGENTS.md` documents staging's 0018 but has no 0019 entry (lossy down script) — candidate for `/akili-archive` guide sync.

## Merge to `dev` (2026-12-07, Santi: "lleva a la rama dev")

- `599d94a` 🔀 merge(dev) of `feat/round-one-second-assessment` at `e8593a1`, no conflicts, pushed to `origin/dev` (`1dc1aad..599d94a`).
- Merged tree verified before the push (Leader): server lint clean · build OK · unit 6 failed (Windows baseline) / 4786 passed · e2e 1522/1522 · client build OK · 1531 passed / 1 skipped.
- The dev pipeline (`.github/workflows/qa-dev-cicd.yml`) builds a `migrate` image, so the qatest deploy is expected to apply **0019** to the TEST database. Check the pipeline / Jenkins run (owner of TEST env: Cris). The rollback-and-re-apply part of the deferred MySQL step is still owed on a disposable copy, never on TEST.
- Next: UI HITL for T-9 and G-1 on qatest (Santi).

## T-1 deferred step — evidence on QATEST (Santi, 2026-12-09)

Santi has no rights to create a disposable schema, so only read-only checks ran on the QATEST database (the dev deploy of `599d94a` applied 0019 through the `migrate` image).

- `SELECT VERSION()` → `8.0.46-0ubuntu0.22.04.5` (≥ 8.0.19 ✓).
- `SELECT COUNT(*), SUM(further_assessment), SUM(first_ended_by IS NOT NULL) FROM result_assessments` → `26 · 0 · 0`: the new columns exist on QATEST and the 26 pre-existing rows took the neutral defaults ✓ (apply on real data, no row lost).
- **Not run:** apply → `.down.sql` → re-apply, the CHECK rejection insert, and the two skip-gated MySQL specs — all write to the DB, and TEST is shared. Owed on a disposable schema (ask Cris for one) or accepted as a risk by Santi; T-1 stays `[~]` until one of the two.
- **Decision (Santi, 2026-12-09): accept the risk.** The rollback round-trip is not run; the down script stays Reviewer-approved only, and a production incident is handled by restoring the backup taken before the release (not by the down script). T-1 → `[x]`.

## G-1 and T-9 UI check on qatest (Claude in Chrome, 2026-12-09)

**Authority:** Santi relayed Yeck's OK for an agent to run the functional check on qatest (2026-12-09, overriding the "agents never touch TEST" rule for this check only) and authorized creating what the check needs there. Test accounts were supplied by Santi in chat; no credential was stored in the repo.

**Setup created on qatest:** complementary batch **"Round-1 second assessment test"** (timeline 55), SP01, Innovation development + Innovation use, step 1 open 09 Dec 15:10 – 14 Dec 23:59 CET, later steps 15–22 Dec. 4 results loaded (9130, 9604, 9637, 9787; the load cannot be undone — these 4 results stay in this batch). Assessor assigned: Cami Asesora (`mariaca.26+assesor`). The G-1 / G-2 AI timelines were not touched.

**Walk 1 — second assessment (result 9637): PASS**
- Admin acting as Assessor (A): `Further assessment` switch → on; Check all; Finish → toast "First assessment saved. A different assessor must do the second one." Status stays **Pending**.
- A's view after the first end: read-only notice "You did the first assessment of this result. A different assessor must do the second one."; amber banner "First assessment by Admin (validated) — waiting for a second assessment"; `Further assessment` tag; no Finish, no Approve / Add comment. Sidebar: "Assessed by Admin (first assessment)".
- Results list: row shows `Pending` · `Further assessment` · `Awaiting 2nd assessment` · "Release with one assessment" (Admin); subtitle "SP01 · Admin (first assessment)".
- Cami Asesora (B): banner with **Validate first assessment** and "or change fields / comment and Finish"; fields still writable; Finish present. Validate first → toast "Assessment finished: Quality Assessed."; status **Quality Assessed**; notice "Finished by Admin, Assessor CA on 09 Dec 2026"; sidebar "Assessed by Admin, Assessor CA".

**Walk 2 — Admin release with one assessment (result 9787): PASS**
- Admin: flag on → Check all → Finish (first end). Results row action "Release with one assessment" opens a confirmation: "Result 9787 will end on its first assessment alone. It becomes read only, the comments become visible to the program and the result is released. This cannot be undone." → confirm → toast "Result released with one assessment."; row **Quality Assessed**, counter "3 pending · 1 finished".

**Observations (not failures):**
- O-1 (copy): with the flag on, the Finish confirmation still reads "The result becomes Quality Assessed. This cannot be undone." — on a marked result it actually becomes a first assessment waiting for a second one. Candidate wording fix.
- O-2: Validate first assessment ends the result with no confirmation step (Finish and Release both confirm). Decide whether it should confirm too.
- O-3 (pre-existing, not this spec): result 9637 had an earlier round elsewhere, so the Admin saw the "Round 2 / Round 1" switch with "Round 2" selected while this batch is in round 1 (LRL-R-4 labels).
- Not verified: the release actually received by Reporting TEST (only the QA side: status, toast); 360 px and dark mode (the browser window could not be resized). T-9 stays `[~]` for those two checks.
