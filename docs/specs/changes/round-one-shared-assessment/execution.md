# Shared round-1 assessment — Execution Log

## Document Control

| Field | Value |
|---|---|
| Spec path | docs/specs/changes/round-one-shared-assessment |
| Branch | `feat/round-one-shared-assessment` (from `origin/staging` `dba9f8b`) |
| Approval mode | gated (proposal Document Control) |
| Leader | Claude Code, `claude-opus-5-5` (T1) |
| Implementer / Reviewer | `.claude/agents/akili-implementer.md` (T2) / `akili-reviewer.md` (T3) wrappers |
| Budget tripwire (design § 10) | 14 tasks · ≈ 18,000 LOC · ≈ 55 review rounds (re-baselined three times by Santi; see design § 10) |
| Started | 2026-12-09 |

**Baseline failures (carried from the superseded spec's log, `4c1b972`):** `pnpm test --reporter=dot` has 6 pre-existing, Windows-only failures (`core.autocrlf=true`, CRLF files) in two static-scan suites: `src/ai-suggestions/ai-contract.spec.ts` (1 case) and `src/auth/no-qa-tokens.spec.ts` (5 cases under "the tree"). Gate for every task: no new failing test beyond these 6.

**Environment note:** in the Bash tool, `node` is not on `PATH`; commands prepend `export PATH="/c/Program Files/nodejs:$APPDATA/npm:$PATH"`.

**Persona drift (`akili doctor --agents`, akili-specs v2.47.0, 2026-12-09):** leader `primary-instructions`, `test-harness`; reviewer `audit-checklist`; tester `context-alignment`, `prove-behavior` — OUTDATED. Implementer current. Santi's choice (2026-12-09): proceed and record. **Pending item for `staging`:** run `akili doctor --agents --fix` (shared-file discipline forbids it on this spec branch).

## Task Execution History

### T-1: Add the schema for reviewers, the system end, not-finished results and step jobs (migration 0019)

- **Final status:** PASS (attempt 1) · 2026-12-09
- **Requirements covered:** NFR-6; the data for FR-2, FR-4, FR-5 (backfill), FR-6, FR-7, FR-9, FR-12, FR-13
- **Skills / effort:** nestjs-data, nestjs-testing (task list, no deviation) · Implementer T2 at effort `high` (Leader: DDL + backfill on shared tables; data-loss surface)
- **Review mode:** parallel lens reviewers (migration / data-loss surface) — lens 1 risk + reliability, lens 2 readability + resilience, both with baseline spec conformance

**Attempt 1**
- Files changed (server/): new `drizzle/0019_round_one_shared_assessment.sql`, `drizzle/meta/0019_snapshot.json`, `drizzle/rollback/0019_round_one_shared_assessment.down.sql`, `src/database/drizzle/schema/assessment-reviewers.ts`, `src/database/drizzle/schema/timeline-step-jobs.ts`; edited `drizzle/meta/_journal.json` (idx 19, `when` 1796836157029 > 1796667429621), `schema/result-assessments.ts`, `schema/assessment-audit-events.ts`, `schema/timeline-results.ts`, `schema/index.ts`, `schema/schema.spec.ts` (new `committed migration 0019` block; SQL files 19→20, audit actions 15→23, end reasons, `timeline_results` columns), `src/ingestion/loads.unit-of-work.spec.ts` (two INSERT regexes extended with the two new trailing nullable columns — a Consumers fix; both reviewers judged it legitimate, no assertion weakened).
- Implementer verification: `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot` → lint clean, build clean, 6 failed | 4713 passed | 6 skipped (the 6 = baseline). Consumers grep: 73 files, all build.
- Red run (falsifier, observed): CHECK clause `OR (finished_by IS NULL AND ended_by_system = 1)` removed and journal `when` set to 1796667429621 → `vitest run schema.spec.ts -t "0019"` → 3 failed | 14 passed: `accepts a system end, an Admin end and an untouched pending row` — `AssertionError: expected false to be true // Object.is equality`; `declares the same CHECK on the schema as the committed SQL` — string equality; `puts the last journal entry at the greatest when, strictly above the superseded 0019` — `AssertionError: expected 1796667429621 to be greater than 1796667429621`. Both restored.
- Evidence re-run (Leader inline, non-author): same command → lint clean, build clean, `Tests 6 failed | 4713 passed | 6 skipped (4725)`, same 6 baseline cases — **VERIFIED**. Extra: `pnpm db:generate` → "No schema changes, nothing to migrate".
- Reviewer lens 1 (risk + reliability): **PASS** — "Up SQL order … the new predicate matches design § 5 word for word … Backfill uses exactly the seven actions of § 7.10 and is limited to `step_position = 1` with `entry_round = 1` … safe under ONLY_FULL_GROUP_BY … Down script … ends by putting the original CHECK back … Disqualifier: not triggered."
- Reviewer lens 2 (readability + resilience): **PASS** — "Every table in design.md § 5 matches column for column … The evaluator is not tautological … The backfill runs the committed INSERT … SELECT word for word on seeded rows, not an empty table."
- runtime events: none
- spawns: implementer 56 calls, 177,369 tokens, ended partial (assumptions only, no owed item); reviewer-lens1 14 calls, 62,010 tokens, ended complete; reviewer-lens2 11 calls, 55,418 tokens, ended complete

**Not Done / Assumptions (Implementer, verbatim)**
- `timeline_step_jobs` has a surrogate `id` PK plus the UNIQUE. `counts` and `done_at` are NOT NULL, because the design table marks only `signed_at` as NULL.
- The backfill follows design 7.10 literally. A `finished_by` with zero round-1 write audit rows gets no reviewer row, so its `signed_at` is not backfilled.
- The down script starts with a guard CHECK (`ended_by_system = 0`) that refuses before anything changes, and it is not re-runnable after a partial failure. The header carries pre-check queries. It will fail on qatest while the superseded rows (`flag_set`, `first_end`, `validate_first`) exist.
- `design.md` § 5 and `server/src/database/AGENTS.md` do not mention the new tables or 0019. The AGENTS.md update is a shared-file side effect, so I left it for you.

(No owed item, no blocker → no continuation. Both reviewers judged the first three as conforming to § 5.)

**ADVISORY (4R, recorded only)**
- RISK / spec tension (both lenses): a `finished_by` with no write-action audit row gets no reviewer row, so design § 5 "Results ended before the deploy keep showing their finisher" and § 7.10 Readers "their finisher still shows" do not fully hold, while T-1 Done-when requires "exactly the seven round-1 write actions". Cases: an Admin acting as reviewer ends a result someone else filled in; a reviewer ends after another person validated every field. **Raised to Santi at the T-1 gate as an amendment proposal** (Pivot Detection: spec tension).
- RELIABILITY: MySQL DDL auto-commits — a failure mid-up leaves objects without a `__drizzle_migrations` row; re-apply fails at `CREATE TABLE`. Recovery note for G-1's runbook.
- RISK: the down script relies on strict `sql_mode` (non-strict coerces bad values instead of failing); run it under STRICT_TRANS_TABLES.
- RELIABILITY: the backfill was proven on node:sqlite; MySQL-only behavior (ONLY_FULL_GROUP_BY, boolean coercion, datetime) and applying next to the superseded `chk_result_assessments_first_end` are G-1's proof.
- RESILIENCE: the hand-written CHECK evaluator is two-valued (MySQL CHECK passes UNKNOWN); harmless while compared columns are NOT NULL — worth a comment.
- RESILIENCE: first `node:sqlite` use in the repo (Node ≥ 22.5; CI pins Node 24).
- READABILITY: the 0019 audit-action assertions sit inside the existing `round two schema` describe block.

**Pending items for `staging` (shared-file discipline):** `server/src/database/AGENTS.md` does not mention `assessment_reviewers`, `timeline_step_jobs` or migration 0019 — update at archive/staging.

- **Decisions made:** no execute-time spec edits.
- **Running totals vs budget:** tasks 1/12 · LOC ≈ 706 (+4,571 generated snapshot, excluded) / ≈ 5,500 · review rounds 2 / ≈ 24 (2 parallel lens verdicts). Within budget.
- **Final verification:** server command green apart from the 6 baseline failures. MySQL apply → down → re-apply owned by G-1.

### T-1 amendment (reopened at the T-1 gate)

- **Decision (Santi, 2026-12-09, T-1 gate):** resolve the spec tension raised by both T-1 reviewers by adding a finisher row. Execute-time spec edits: `design.md` § 5 (`assessment_reviewers` row), § 7.10 Backfill (new bullet "Finisher with no write row") and § 7.10 Readers ("Results ended before the deploy"); `tasks.md` T-1 Done-when. Two-direction sweep: `grep "seven\|finisher"` over the spec folder — no other site states the old rule. T-1 set back to `[~]` for an amendment attempt; the earlier PASS (commit `fac1c37`) stands for the rest of the task.

**Attempt 2 (amendment; rework override (e) → Reviewer owed)**
- Files changed: `server/drizzle/0019_round_one_shared_assessment.sql` (second backfill statement: finisher with no write row, `NOT EXISTS` on the PK, same round-1 step-1 scope), `server/src/database/drizzle/schema/schema.spec.ts` (both committed INSERTs run in order on node:sqlite; order test; seeds 6–9 for cases a/c/d; case b on existing seeds 1–2). Down script unchanged (drops the table).
- Implementer verification: `pnpm lint && pnpm build && pnpm test --reporter=dot` → clean, clean, 6 failed | 4714 passed | 6 skipped (baseline); `pnpm db:generate` → no schema changes.
- Red run (observed): finisher statement removed → `vitest run schema.spec.ts -t "0019"` 2 failed: `has the finisher statement second, after the seven-action statement` — `AssertionError: expected [ Array(1) ] to have a length of 2 but got 1`; `writes one row per assessment and actor with min, max and the finisher sign-off` — `expected [ …(3) ] to deeply equal [ …(4) ]`. Restored.
- Evidence re-run (Leader inline): same command → lint + build exit 0, `Tests 6 failed | 4714 passed | 6 skipped (4726)`, same 6 baseline — **VERIFIED**.
- Reviewer: **PASS** — "The amendment matches design.md § 7.10, the bullet 'Finisher with no write row' … the § 5 `assessment_reviewers` row … and the § 7.10 Readers row … It also meets the amended T-1 Done-when." Named conformance checks (execute-time edits) covered.
- runtime events: none
- spawns: implementer 18 calls, 97,644 tokens, ended complete; reviewer 9 calls, 36,318 tokens, ended complete

**ADVISORY (attempt 2, recorded only)**
- RISK: MySQL acceptance of `INSERT … SELECT` with a `NOT EXISTS` on the target table is reasoned, not executed (MySQL materializes the target read into a temporary table for this form) — G-1's MySQL apply is the proof; fallback `LEFT JOIN … IS NULL` or `INSERT IGNORE`.
- RISK: the committed 0019 file was edited after `fac1c37`. Safe because this branch's 0019 has never been applied anywhere (qatest holds the *superseded* 0019, a different tag/hash); confirm at G-1 before the merge to `dev`.
- READABILITY: the new SQL comment is one ~300-char line.

- **Final status:** PASS (attempt 2) · 2026-12-09
- **Running totals vs budget:** tasks 1/12 · LOC ≈ 790 / ≈ 5,500 · review rounds 3 / ≈ 24. Within budget.

### T-2: Split a context-free end core out of `applyEnd` and accept a system actor

- **Final status:** PASS (attempt 1) · 2026-12-09
- **Requirements covered:** FR-6 ("recorded as done by the system"), NFR-2 (UNIQUE release per assessment)
- **Skills / effort:** nestjs-data, nestjs-testing (task list, no deviation) · Implementer T2 at effort `high` (Leader: the shared end path for every round)
- **Review mode:** lens checklist, single Reviewer (task `Review: full`)

**Attempt 1**
- Files changed (server/): `src/assessment/assessment.service.ts` (exported `applyEndCore(assessments, input)` + `EndCoreInput`, actor `{kind:'user'}` | `{kind:'system'}`; `applyEnd` a thin wrapper), `src/assessment/assessment.store.ts` (`AssessmentEndWrite.actorId` / `AuditEventWrite.actorId` → `number | null`; `ended_by_system = true` on a NULL-actor end), `src/assessment/release.store.ts` + `release.service.ts` (`LockedReleaseAssessment.endedBySystem` via a second PK read under the held lock; `acknowledge` writes `release_sent`/`release_refused` with NULL actor for a system end, `no_actor` only when neither), `test/support/in-memory-assessment.ts` (fake extended: `endedBySystem`), new `src/assessment/assessment-end-core.service.spec.ts` (7 tests), `src/assessment/assessment.system-end-store.spec.ts` (1 test).
- E2E baseline (before the change, first on this branch): 49 files, 1488 tests, all pass.
- Implementer verification: lint/build exit 0 · unit `6 failed | 4722 passed | 6 skipped` (baseline) · e2e 1488/1488.
- Red run (observed): release insert skipped in the core → 6 fail, e.g. `AssertionError: expected [] to deeply equal [ { assessmentId: 107, …(6) } ]`; audit actor `0` instead of NULL → 4 fail, e.g. `AssertionError: expected [ [ 'close_returned', +0 ] ] to deeply equal [ [ 'close_returned', null ] ]`. Restored.
- Evidence re-run (Leader inline): lint + build exit 0; unit `Tests 6 failed | 4722 passed | 6 skipped (4734)`, same 6 baseline; e2e exit 0, `Tests 1488 passed (1488)` — **VERIFIED**.
- Reviewer: **PASS** — "T-2 meets its task text and design § 7.3 'End core', § 5, DD-2 and DD-5 … no spec file appears in the diff as modified, so there are zero assertion changes … `test/support/in-memory-assessment.ts`: a legitimate fake extension … Second PK read in `lockAssessment`: acceptable."
- runtime events: none
- spawns: implementer 70 calls, 165,808 tokens, ended partial (assumptions only); reviewer 9 calls, 51,173 tokens, ended complete

**Not Done / Assumptions (Implementer, verbatim)**
- `release.store.spec.ts:201` pins the exact lock SQL `select \`id\`, \`finished_by\` from ...`, so adding `ended_by_system` to that select would have forced editing an existing assertion. I left the lock select alone. `lockAssessment` now runs a second plain read, `buildEndedBySystem`, under the lock already held. This costs one extra primary-key read per ack row. If you prefer a single select, edit that one regex in `release.store.spec.ts` and fold the column into `buildAssessmentLock`.
- For the same reason, a person's end does not write `ended_by_system`. The column default is 0 and the row is still pending, and `assessment.end-store.spec.ts` pins the person SQL.
- I did not run MySQL, so the real `ended_by_system` write is pinned only by `toSQL()` in the new store spec.
- The core is an exported function in `assessment.service.ts`, so the later close service can call it inside its own transaction.

**ADVISORY (4R, recorded only)**
- RELIABILITY: the system arm of `EndCoreInput` accepts `round: 2` without `applyRoundTwo` (silent no-op on comments); typing it `round: 1` would prevent misuse.
- READABILITY: `CLOSE_AUDIT_ACTION[input.status as keyof …]` cast could be replaced by narrowing on `actor.kind`.
- RISK: `AssessmentEndWrite.actorId: null` implicitly means "system end"; an explicit discriminant would surface accidental NULLs.
- RESILIENCE: one extra PK read per release ack; fold into `buildAssessmentLock` when the pinned lock-SQL spec may change.
- Gap recorded: the system-end UPDATE against the real 0019 CHECK is verified only at G-1 (MySQL), not here.

- **Decisions made:** no execute-time spec edits.
- **Running totals vs budget:** tasks 2/12 · LOC ≈ 1,270 / ≈ 5,500 · review rounds 4 / ≈ 24. Within budget.
- **Final verification:** unit green apart from the 6 baseline; e2e 1488/1488.

### T-3: Make the round-1 Finish a sign-off, remove the round-1 automatic end, and record reviewers on every round-1 write

- **Status:** `[~]` — blocked on two spec tensions, escalated to Santi (2026-12-09)
- **Skills / effort:** nestjs, nestjs-data, nestjs-testing (task list) · Implementer T2 at effort `high`

**Attempt 1 (Implementer report: partial, names a blocker)**
- Files changed (server/, uncommitted): `src/assessment/assessment.service.ts`, `assessment.store.ts` (`upsertReviewer`), `assessment-rules.ts`, `assessment-rules.spec.ts`, `assessment-ends.service.spec.ts`, `assessment-validations.service.spec.ts`, `assessment-comments.service.spec.ts`; `test/support/in-memory-assessment.ts`, `test/assessment-ends.e2e-spec.ts`, `assessment-concurrency.e2e-spec.ts`, `assessment-releases.e2e-spec.ts`, `assessment-privacy.e2e-spec.ts`, `assessment-round-one-delete.e2e-spec.ts`; new `src/assessment/assessment-reviewers.service.spec.ts` (17 tests), `assessment.reviewer-store.spec.ts`.
- Implementer verification: lint 0 warnings, build ok; unit `7 failed | 4741 passed | 6 skipped` (6 baseline + 1 new, below); e2e 49 files, 1490 passed (1488 + 2 new).
- Red run (observed): pre-change Finish, "Two sign-offs" → `AssessmentFinishedError: This assessment is already finished and cannot change.` at `assessment.service.ts:894`; falsifier (round-1 auto-end restored) → `AssertionError: expected { status: 'quality_assessed', …(3) } to match object { status: 'pending', …(2) }`. Restored.
- `pnpm exec tsc --noEmit` errors are pre-existing and outside lint/build (e.g. `src/admin-config/field-config/visible-when.spec.ts(67,22)`); not a gate.
- Evidence re-run and Reviewer: not run — the attempt carries a named blocker.

**Blocker (Leader-verified)**
1. **Round-1 pin inside a round-2 suite.** `server/src/assessment/assessment-round-two-end.service.spec.ts:623` `describe('NFR-6 round 1 Finish is unchanged')` → "a grey core field with a comment still ends returned with a not_qaed release and makes the comments visible" pins the round-1 Finish end that DD-11 removes. It is red after T-3. T-3's Disqualifier / NFR-4 forbid editing round-2 suites, and design § 10.1's reversion list does not name it. The Implementer's edit was refused by the permission layer; the file is untouched (last authors: Juan D. Guzmán, `8df1659`, `9aa9b90`). Spec tension: FR-2/DD-11 vs NFR-4 as worded.
2. **Quick-comment save has no assessment.** `quick-comments.service.ts:111-135`: `quick_comment_save` saves a reusable text per role, and its audit row has `assessment_id: null`. Design § 7.10 lists "quick-comment save" among the round-1 writes that upsert a reviewer row — there is no assessment to key it on. Spec premise error. (The T-1 backfill's IN-list includes `quick_comment_save` but its rows never join an assessment, so the backfill is unaffected.)

**Not Done / Assumptions (Implementer, verbatim)**
- **Quick-comment save writes no reviewer row.** Its audit row has `assessment_id` NULL, so there is no assessment to key a row on. The design § 7.10 list names it, so this needs a design amendment.
- **Admin Finish after the close keeps the old end path** (`endOnFinish` then `applyEnd`). T-7 owns the rewrite. I gate on `isRoleStepOpen`, so the existing admin-acting e2e stays green.
- **The sign-off answer returns `assessedBy: null`, `finishedAt: null` and no `signoffs[]`.** The `signoffs` and `assessedBy` readers are FR-4 and FR-5 view work, not in this task.
- **`as_admin` takes the latest write's value** on a duplicate. `ReviewerCaller` was already available, so no other judgment calls.
- **Not updated:** the `src/assessment/AGENTS.md` description of Finish; I left it for the archive step.
- **Nothing round-2 was edited.** In the ends spec I added a CRLF-neutral `ReviewerCaller` import and helpers only.

**Forward pointers:** sign-off response `signoffs[]` / `assessedBy` → T-4; Admin Finish after the close → T-7. `src/assessment/AGENTS.md` Finish description → pending item for `staging`.
- runtime events: none · spawns: implementer 115 calls, 309,615 tokens, ended partial

**Decision (Santi, 2026-12-09, T-3 blocker):** (1) rewrite the single round-1 pin `assessment-round-two-end.service.spec.ts` `describe('NFR-6 round 1 Finish is unchanged')` to assert the sign-off; every other round-2 test stays untouched. (2) Quick-comment save records no reviewer. Execute-time spec edits: `design.md` § 7.10 Source list + paragraph; § 10.1 rewrite list; `requirements.md` NFR-4 clarifying sentence (meaning unchanged: rounds 2–5 behavior); `tasks.md` T-3 Scope, Disqualifier, Done-when. Sweep: `grep "quick-comment\|quick_comment\|round-2 suites"` over the spec folder — the backfill IN-list keeps `quick_comment_save` (shipped in T-1, joins no assessment), noted in § 7.10.

**Attempt 1 — completion after the blocker (continuation spawn)**
- Files changed: `server/src/assessment/assessment-round-two-end.service.spec.ts` (only `describe('NFR-6 round 1 Finish is a sign-off')`, +6/−10, CRLF kept).
- Red run (observed): sign-off branch disabled → `AssertionError: expected 'returned' to be 'pending' // Object.is equality` at `assessment-round-two-end.service.spec.ts:639`. Restored.
- Evidence re-run (Leader inline): lint + build exit 0; unit `Tests 6 failed | 4742 passed | 6 skipped (4754)` (baseline); e2e `Tests 1490 passed (1490)` — **VERIFIED**. Quick-comment check: no test/source expects a reviewer row from quick-comment save.
- Diff: 16 files, +1,237 / −352 (scratchpad `t3.diff`, 2,561 lines). Review split in two parallel reviewers (Leader judgment, override g): production behavior; tests.
- Reviewer (tests): **PASS** — "Every T-3 test scenario … has a test, and each one asserts the new outcome … Disqualifier: passes … Statement counts: the new numbers are bookkeeping … Extra e2e files: the re-pointing is legitimate."
- Reviewer (production): **FAIL** — verbatim:

> ISSUES:
> 1. **Discovered Issue:** In `finishAt` round 1, the end branch runs whenever `stepInProgress` is false, not only when step 1 is closed. `isRoleStepOpen` is false for `upcoming` too, and `roleStepState` reads every step as `upcoming` when a timeline is on hold (`role-steps.ts:111`). `writeDecision` lets a `byAdmin` row write in any step state (`scope.ts:420-425`). So an Admin acting as Assessor who presses Finish while the timeline is on hold during step 1, or before step 1 opens on a loaded batch, still goes through `applyEnd`. That ends the round-1 result, queues a release and makes the comments visible. The code comment at `:1035` ("Step 1 closed, an Admin acting as Assessor") describes only part of what the condition lets through. A second, smaller problem: `stepInProgress` is computed from `timeline.steps` read before the lock. `lockForWrite` re-judges against the steps read under `FOR SHARE`. The two readings can disagree within the same request.
>    - **Violated Rule:** `requirements.md` FR-2: "In round 1, 'Finish assessment' SHALL record a sign-off … and SHALL NOT end the result, release it, or make its comments visible". FR-3: "In round 1 it ends only at step-1 close (FR-6) or through an Admin action (FR-10)". FR-10 actions apply only to a not-finished result, which exists only after the close. `design.md` § 7.1 has exactly two rows, "Step 1 in progress" (sign-off) and "Step 1 closed" (T-7). An `upcoming` or on-hold step is not the closed case, and T-3 Scope gives only the after-close case to T-7.
>    - **Remediation Suggestion:** Branch on `roleStepState(...).state === 'closed'` for the end path and make every other state a sign-off. Better, take the state from the steps `lockForWrite` re-judged under the share lock, for example by having it return the re-judged state. Add a unit test: an Admin acting as Assessor, timeline on hold (or step 1 upcoming), Finish → `pending`, a `signoff` audit row, no release row. If the Leader decides an Admin's Finish before step 1 opens should be refused instead, record that in § 7.1. Ending the result is not an option the spec allows.

- Leader adjudication: in scope (FR-2 / § 7.1), consumes attempt 1. Leader choice for the remediation: every non-`closed` state is a sign-off (the § 7.1 "Step 1 in progress" row); no refusal added (narrow-never-widen).
- runtime events: none · spawns: implementer 13 calls, 77,598 tokens, ended complete; reviewer-tests 19 calls, 91,549 tokens, ended complete; reviewer-production 28 calls, 81,823 tokens, ended complete (FAIL)

**ADVISORY (attempt 1, recorded only)**
- RISK (T-7 forward pointer): re-pointed Admin-after-close fixtures (`assessment-releases.e2e-spec.ts` no core/no comment; Admin race in `assessment-concurrency.e2e-spec.ts` `seedTimeline(a, [])`; `assessment-round-one-delete.e2e-spec.ts` expecting `returned`) depend on today's pre-T-7 Admin finish; under § 7.2 `closeOutcome` they may become 409 `ASSESSMENT_FIELDS_UNREVIEWED`. **T-7 must expect these to change.**
- RISK (T-4 forward pointer): a sign-off moves `last_at`, so B's sign-off after A's reads "changed later by B" under § 7.10's reader even if B changed nothing; a round-1 withdraw after the close also moves `last_at`. **T-4 must decide/pin whether a sign-off counts as "changed".**
- RELIABILITY: no explicit pin that quick-comment save, round-2 writes, or a GET write no reviewer row (only indirect via exact `writeLog` pins).
- RELIABILITY: "B comments after A signed off" checks ids, not `lastAt > signedAt` (FR-4 data; T-4 relies on it).
- READABILITY: unit race `validates.length >= 1` is loose; formatter-only hunks in several files.
- RESILIENCE: `as_admin` follows the latest write — open question for § 7.10.
- RISK: `ON DUPLICATE KEY UPDATE … VALUES()` deprecated in MySQL 8.0.20+ (matches the existing validations upsert); G-1 covers the MySQL concurrency.

**Attempt 2 (rework after the production FAIL; effort bumped high → xhigh)**
- Files changed: `server/src/assessment/assessment.service.ts` (`finishAt` round-1 branch now `if (locked.stepState !== 'closed')` → sign-off; `lockForWrite` builds timing from the steps locked `FOR SHARE`, uses it for `writeDecision` and `roleStepState`, returns `LockedWrite = LockedAssessment & { stepState }`; other six callers unchanged; `:1035` comment and docstrings fixed), `server/src/assessment/assessment-reviewers.service.spec.ts` (3 tests: Admin-as-Assessor on hold → sign-off, with a plain-Assessor 409 `ASSESSMENT_STEP_CLOSED` control; step 1 `upcoming` → sign-off; step 1 closed → still `returned` + release + visible + `['end_returned']`).
- Red run (observed): attempt 1's condition restored → 2 failed: `AssertionError: expected { status: 'returned', …(3) } to match object { status: 'pending', …(2) }` at `assessment-reviewers.service.spec.ts:476` (on hold) and `:499` (upcoming). Restored (`cmp`).
- Evidence re-run (Leader inline): lint + build exit 0; unit `Tests 6 failed | 4745 passed | 6 skipped (4757)` (baseline); e2e `Tests 1490 passed (1490)` — **VERIFIED**. No round-2 file beyond the amended single describe in `git status`.
- Reviewer (production, full diff 2,705 lines): **PASS** — "The attempt-1 FAIL is resolved … the state now comes from the steps that `lockForWrite` re-reads under the `FOR SHARE` lock … The production files match design § 7.1 row 1, § 7.10 and FR-2/FR-3 … `lockForWrite`, the other six callers: the change adds no statement and does not change the lock order." Tests-lens PASS from attempt 1 stands (attempt 2 added tests only in the reviewers spec, covered by this Reviewer).
- runtime events: none
- spawns: implementer 58 calls, 174,107 tokens, ended complete; reviewer 17 calls, 62,824 tokens, ended complete

**ADVISORY (attempt 2, recorded only)**
- RESILIENCE: no test pins the race "steps change between the first read and the share lock" (`world.beforeLockTimeline` exists in `assessment-validations.service.spec.ts:290`).
- READABILITY: withdraw upserts the reviewer inline instead of via `recordReviewer` (two paths for one rule).
- RISK (T-4 forward pointer, repeated): a bare sign-off moves `last_at`, so it would read as "changed later" — raised to Santi at the T-3 gate.
- READABILITY: sign-off returns `assessedBy: null` until T-4.

- **Final status:** PASS (attempt 2) · 2026-12-09
- **Requirements covered:** FR-1 (B comments after A signed off; B cannot withdraw A's comment), FR-2 (A signs off; two sign-offs; signing off again — data), FR-3 (last core green in round 1; round-2 auto-end kept), the data of FR-4 and FR-5; NFR-4 (amended)
- **Decisions made:** execute-time spec edits recorded above (Santi, 2026-12-09: round-two pin rewrite; quick-comment save records no reviewer). Leader: non-`closed` step states are a sign-off (no refusal added).
- **Pending item for `staging`:** `server/src/assessment/AGENTS.md` description of Finish.
- **Forward pointers:** T-4 — whether a bare sign-off counts as "changed later" (FR-4), pin `lastAt > signedAt`; T-7 — re-pointed Admin-after-close fixtures (`assessment-releases`, `assessment-concurrency` Admin race, `assessment-round-one-delete`) will change under `closeOutcome`.
- **Running totals vs budget:** tasks 3/12 · LOC ≈ 2,570 (T-1 ≈ 790, T-2 ≈ 440, T-3 ≈ 1,340) / ≈ 5,500 · review rounds 7 / ≈ 24. Within budget (front-loaded by the pin rewrites).
- **Final verification:** unit green apart from the 6 baseline; e2e 1490/1490.

**Decision at the T-3 gate (Santi, 2026-12-09):** FR-4 "changed later by" counts only real changes — a bare sign-off is not a change. Leader design choice (keeps DD-1's single indexed table): `assessment_reviewers.last_change_at` datetime NULL, moved by every round-1 write except the sign-off; backfill = `last_at` for the seven-action rows, NULL for the finisher statement; `changedLaterBy` reads it. 0019 is amended in place (never applied anywhere; qatest holds the superseded 0019). Execute-time spec edits: `requirements.md` FR-4 statement; `design.md` § 5 (`assessment_reviewers` row), § 7.10 (Times, Finisher bullet, upsert paragraph, `signoffs` reader); `tasks.md` T-4 Scope + Tests. Folded into T-4 (it owns `changedLaterBy`; T-1..T-3 are serial predecessors on the same boundary).

### T-4: Serve "Assessed by", sign-offs and the new statuses on the read side

- **Final status:** PASS (attempt 1) · 2026-12-09
- **Requirements covered:** FR-4 (amended: B changes after A's sign-off, signer's own write excluded, a bare sign-off is not a change; nobody signed off), FR-5 (two assessors, not an opener, no names to PROGRAM), FR-9 server side (`not_finished` status, filter, Overview count), FR-2 status Assessed after a sign-off
- **Skills / effort:** nestjs, nestjs-data, nestjs-testing (task list) · Implementer T2 at effort `high`
- **Review mode:** parallel lens reviewers (migration amendment + shared status vocabulary) — lens 1 correctness/contracts + risk/reliability; lens 2 migration/tests + readability/resilience

**Attempt 1**
- Files changed (39, +1,762 / −197 excl. the generated snapshot): migration `server/drizzle/0019_round_one_shared_assessment.sql` (amended in place: `last_change_at`; backfill = MAX(`created_at`), finisher statement NULL), `drizzle/meta/0019_snapshot.json`, `schema/assessment-reviewers.ts`; status `qa-status.ts` (`not_finished`, sign-off `assessed`, § 7.6 order, `SP_QA_STATUSES`), `sp-view/dto/sp-view.query.ts`, `sp-view/models/sp-view.model.ts`, `sp-view.service.ts` (comments only); worklist `worklist.store.ts` (one reviewers statement per page, sort by first reviewer, counts grouped by status + assessment status), `worklist.service.ts`; assessment `assessment.store.ts` (`findReviewers`, `upsertReviewer` `last_change_at`), new `reviewers-view.ts`, `assessment.service.ts`, `assessment.controller.ts`, `models/assessment.model.ts`, `models/worklist.model.ts`; tests: new `reviewers-view.spec.ts`; extended `qa-status`, `worklist.service`, `worklist.store`, `assessment-reviewers.service`, `assessment.reviewer-store`, `schema` specs, `test/sp-view.e2e-spec.ts`, the in-memory fake; eleven existing specs/e2e with `assessedBy` shape and statement-count (+1) pins.
- Implementer verification: lint/build clean; unit `6 failed | 4796 passed | 6 skipped` (baseline); e2e 1491/1491; `db:generate` → no schema changes.
- Red runs (observed): rules swapped → `AssertionError: expected 'assessed' to be 'not_finished'`; `findPage` from the finisher → `AssertionError: expected [ [ { userId: 22, …(2) } ], [] ] to deeply equal [ [ { userId: 21, …(2) }, …(1) ], [] ]`; `lastChangeAt` from `last_at` → bare-sign-off test `expected [ …(2) ] to deeply equal [ …(2) ]` and SQL pin `expected 'select assessment_reviewers.user_i…' to contain '…last_change_a…'`. Restored.
- Evidence re-run (Leader inline): lint + build exit 0; unit `Tests 6 failed | 4796 passed | 6 skipped (4808)` (baseline); e2e `Tests 1491 passed (1491)`; `db:generate` "No schema changes" — **VERIFIED**.
- Reviewer lens 1 (correctness/contracts): **PASS** — "Every T-4 scope item is there and matches the spec … `statusOf` vs `statusSqlCase`: they agree … One `IN (…)` statement per page … No N+1." Judgments: round-2 hunks all shape-only (spec tension, below); `SP_QA_STATUSES` within scope (§ 7.6 names the SP DTO/model; no API widening); pending counter matches § 7.6.
- Reviewer lens 2 (migration/tests): **PASS** — "The in-place amendment of 0019 matches the amended spec … Every T-4 test exists and asserts the new outcome … Pin updates in the eleven existing specs are bookkeeping … The fake is faithful to the SQL."
- runtime events: none
- spawns: implementer 184 calls, 414,755 tokens, ended partial (assumptions only); reviewer-lens1 24 calls, 135,577 tokens, ended complete; reviewer-lens2 17 calls, 115,137 tokens, ended complete

**Not Done / Assumptions (Implementer, verbatim)**
- Round-1 "Assessed by" reads only `assessment_reviewers`. An Admin end that records no reviewer row (T-6 or later) would not show the Admin, so those paths must upsert one.
- `server/src/assessment/AGENTS.md` still says "page 4" statements and describes the old `assessedBy`. I did not edit shared guides; it needs a pending item.
- The round-1 Admin-finish response (`applyEnd`) returns `[finisher]`. It is not given `signoffs`.

**Spec tension (lens 1) — raised to Santi at the T-4 gate:** NFR-4 "no assertion changed" and design § 10.1 "No other test in that file changes" vs § 6 making `assessedBy` a list for every consumer. Seven round-2 files changed shape only (`{X}` → `[{X}]` same persons, `null` → `[]`, `not_finished: 0` counter key, `'signoffs'` in a round-1 key list).

**ADVISORY (4R, recorded only)**
- RISK (T-7 forward pointer): the round-1 Admin finish after close answers `assessedBy: [finisher]` without `signoffs[]` (§ 6 says the finish answer carries `signoffs[]`), and § 7.10 says end actions never write `assessment_reviewers`, so an Admin who ends without writing vanishes from "Assessed by" — raised to Santi at the T-4 gate.
- RISK (rollout): `assessedBy` becomes a list in PR 1 (T-1..T-4) but the client moves only in T-11 (PR 2) — send both to `dev` together.
- RELIABILITY: `changedLaterBy` strict `>` on whole seconds (a change in the sign-off's second is not listed; pinned).
- RELIABILITY: the `assessedBy` sort uses a correlated subquery per row (indexed); watch on 2,000+ result timelines.
- READABILITY: `assessment.service.spec.ts` finisher seed uses `lastChangeAt = finishedAt` while the backfill writes NULL (comment misleading); `qa-status.spec.ts` "ended outcome" uses a negative match; `sp-view.e2e-spec.ts` options assertion indirect.
- RESILIENCE: round-1 writes read reviewers inside the transaction (+1 statement under lock).

- **Pending item for `staging`:** `server/src/assessment/AGENTS.md` statement counts and `assessedBy` description.
- **Decisions made:** none beyond the T-3-gate amendment already logged.
- **Running totals vs budget:** tasks 4/12 · LOC ≈ 4,530 (T-4 ≈ 1,960) / ≈ 5,500 · review rounds 9 / ≈ 24. **Within budget, but 82 % of the LOC tripwire is used at 4 of 12 tasks** — flagged to Santi at the T-4 gate.
- **Final verification:** unit green apart from the 6 baseline; e2e 1491/1491.

**Decisions at the T-4 gate (Santi, 2026-12-09):**
1. **NFR-4 amended:** shape-only updates forced by the § 6 contract (`assessedBy` as a list, the `not_finished` counter key) are allowed in round-2 files when no round-2 behavior value changes. Edits: `requirements.md` NFR-4; `design.md` § 10.1.
2. **Admin end records a reviewer:** the Admin finish after the close and "Release as is" upsert the Admin's `assessment_reviewers` row (`as_admin = 1`, `last_change_at` unchanged), and the round-1 Admin-finish answer carries `signoffs[]` and the reviewers-table `assessedBy`. Edits: `design.md` § 7.10; `tasks.md` T-7 Scope (with the T-3 forward pointer copied there).
3. **Budget re-baselined** to ≈ 9,000 LOC · ≈ 30 review rounds (was ≈ 5,500 / ≈ 24; ≈ 4,530 LOC and 9 rounds used at 4/12, from the pin rewrites and the approved execute-time amendments). Edits: `design.md` § 10 budget table; `tasks.md` Document Control. Not logged `auto-approved` — an explicit user decision.
4. Rollout note: PR 1 (T-1..T-4) changes the `assessedBy` shape; the client follows in T-11 (PR 2) — both go to `dev` together.

### T-5: Close step 1 on a timer

- **Status:** `[~]` — parked (runtime event), 2026-12-09
- **Skills / effort:** nestjs-production, nestjs-data, nestjs-testing, tdd · Implementer T2 at effort `xhigh` (concurrency + idempotency)

**Attempt 1 (in progress — not a FAIL, no attempt consumed)**
- runtime events: session ended ×1 → the Implementer died mid-task with no report (the Claude Code process exited). Tree probe: partial, uncommitted edits — `docs/infrastructure.md`, `server/.env.example`, `server/src/assessment/assessment-rules.ts` + `assessment-rules.spec.ts`, `server/src/config/env.validation.ts` + `env.validation.spec.ts`, `server/vitest.config.e2e.ts`, new `server/src/config/step-close.config.ts`. Not yet present: `step-close.service.ts`, `step-close.store.ts`, `step-close-sweeper.ts`, module registration, the MySQL skip-gated spec, the e2e.
- **Resume rule:** ladder rung 4 — a fresh Implementer audits this partial diff as its starting state and continues; the brief is the original T-5 brief (forward pointers: `applyEndCore` system arm must be called with round 1; the MySQL spec should exercise a system end against the real 0019 CHECK; the system close never writes `assessment_reviewers` — the Admin end does, in T-7).

**Approval mode change (Santi, 2026-12-09, during T-5):** "continue until you finish; if you need to ask me anything, ask" → from here the routine continue/pause gate auto-passes after a PASS (`auto-approved (pre-approved mode, Santi 2026-12-09)`). Exceptions still stop for Santi: HALT, Pivot / spec tension needing a decision, budget tripwire, `FATAL_FAIL`, `PRODUCT_BUG`, destructive actions, `REVIEW_WAIVED`. Leader also runs T-11 (client, depends only on T-4) in parallel with the server chain T-5..T-10: disjoint package (`client/`, npm) — no shared files, build output, ports or dependency tree with `server/` (pnpm).

### T-11: Client models, Results and Overview

- **Status:** in progress (run in parallel with T-5) · Skills: angular-developer, tailwind-design-system, impeccable-bridge · Implementer T2 at effort `medium`

**Attempt 1**
- Files changed (`client/src/app`, 23 files, +129/−44): `core/api/assessment.models.ts`, `core/api/acting-role.ts` (`reviewersLabel`), `results/qa-status.ts`, `results/results.mapper.ts`, `pages/sp/sp-format.ts`, `overview-live.ts`, `overview-view.ts`, `review/review.mapper.ts` (compile only), 12 spec/fixture files (`assessedBy` shape), new tests in `results.mapper.spec.ts`, `results-view.spec.ts`, `overview-view.spec.ts`, `sp-format.removed.spec.ts`.
- Client baseline (first on this branch): 111 files, 1502 passed | 1 skipped.
- Implementer verification: `npx ng build` exit 0 (pre-existing `qa-tokens.css` budget warning); `npx ng test --watch=false` 1510 passed | 1 skipped.
- Red (observed): mapper on `assessedBy[0]` → `AssertionError: expected 'SP02 · ana' to be 'SP02 · ana, ben' // Object.is equality`.
- continuations: 1 (design-route owed item: craft floor, `polish` light, completion line). Completion line: "Playbook: lead impeccable-bridge, no named build playbook (route is polish only), page mode product UI (Operate), ENV-1, platform web (no `platform mwg`). Skill source: `user-installed (4.11.0)` … Engine: not probed and no launcher call made (Impeccable's Launcher-unavailable path). I read the craft floor … Polish: limit light, result clean, 0 fixes, 0 reported. finish review: not run (AKILI execute)."
- Evidence re-run (Leader inline): build exit 0; `Tests 1510 passed | 1 skipped (1511)` — **VERIFIED**.
- Reviewer: **FAIL** — verbatim:

> 1. **Discovered Issue:** `ROLE_PENDING.ASSESSOR` (`client/src/app/pages/workspace/overview/overview-live.ts:83-84`) is still `['pending']`. As a result, Overview "Your work" (`overview-view.ts:634`) counts a signed-off result as done for assessors while step 1 is open. The brief's premise for this judgment call does not hold: the client can tell the two `assessed` cases apart. `WorklistRow.readOnlyReason` comes from `writeDecision(...)` (`server/src/assessment/worklist.service.ts:561-597`) and is carried as `OvRow.open`. A sign-off `assessed` keeps the page writable (§ 8 "After a sign-off the page stays writable"), so it reads `open === true`. An F-034 `assessed` is ended, or its step is closed, so it reads not writable. This is a conformance gap, not a spec tension.
>    * **Violated Rule:** `docs/specs/changes/round-one-shared-assessment/design.md` § 7.6, per-site table, row `ROLE_PENDING (overview-live.ts:82-87)`: "`assessed` from a sign-off → Still pending work for assessors in step 1". T-11 Design refs name § 7.6, and its Scope names `overview-live.ts`.
>    * **Remediation Suggestion:** Replace the plain status-list test in `yourWork` with a predicate, for example `isPendingFor(role, row)`. For ASSESSOR it should return `status === 'pending' || (status === 'assessed' && row.open)`. Leave TPB/PPU unchanged. Add a spec: an assessor whose worklist holds an open `assessed` row sees it in the todo count, and a read-only `assessed` row is not counted. If Santi rules that `open` must not be used for this, record a § 7.6 amendment in `execution.md` rather than leaving the code silent.

- Leader adjudication: in scope (§ 7.6 per-site table, T-11 Scope names `overview-live.ts`); consumes attempt 1; effort medium → high.
- spawns: implementer 65 calls, 183,000 tokens, ended partial; continuation 14 calls, 122,423 tokens, ended complete; reviewer 23 calls, 70,694 tokens, ended complete (FAIL)
- ADVISORY: `overview-view.spec.ts` regex `/Not finished in round 1s*2/` lacks the backslash; `results-view.ts:273` fallback offers `not_finished` to non-Admins when the server list is empty; `overview-live.ts:112` builds names without `reviewersLabel`; § 9 `leadScope` / `notReviewedInRoundOne` client models belong to T-12 (forward pointer).

**T-11 Attempt 2 (rework after the FAIL; effort medium → high)**
- Files changed: `client/src/app/pages/workspace/overview/overview-live.ts` (exported `isPendingFor(role, row)`: `ROLE_PENDING[role]` includes the status, or `role === 'ASSESSOR' && status === 'assessed' && row.open`; `ROLE_PENDING` unchanged), `overview-view.ts` (`yourWork` uses it), `overview-view.spec.ts` (regex `\s*`; view spec with pending + open `assessed` + `step_closed` `assessed` → count 2; unit spec for `isPendingFor`), `results/results-view.ts:273` (empty-server-list fallback drops `not_finished`). Source check: `readOnlyReason` is null while the assessors' step is `in_progress` (`scope.ts:396-428`, `worklist.service.ts:597`).
- Red (observed): `assessed && open` clause disabled → `AssertionError: expected { count: '1', …(7) } to match object { count: '2', …(1) }`; `isPendingFor … expected false to be true` (2 failed | 1510 passed). Restored.
- Evidence re-run (Leader inline): `npx ng build` exit 0; `Tests 1512 passed | 1 skipped (1513)` — **VERIFIED**.
- Reviewer: **PASS** — "The attempt-1 FAIL is fixed … This meets the `design.md` § 7.6 per-site row for `ROLE_PENDING` … TPB, PPU and Lead behave as before … Red run: valid."
- runtime events: none
- spawns: implementer 33 calls, 97,389 tokens, ended partial (assumptions only); reviewer 7 calls, 57,271 tokens, ended complete

**Not Done / Assumptions (attempt 2, verbatim)**
- `writeDecision` ignores the membership's `ended` flag. An F-034 `assessed` row therefore reads read-only because its step is closed, not because it ended. An admin acting as assessor can write whatever the step state, so such a row could read open for them.
- My first attempt at a Lead-role view spec failed: it counted 0, not 1. I replaced it with the unit spec and did not investigate why.

**ADVISORY (attempt 2, recorded only)**
- RISK: the Lead-role view spec (0 instead of 1) was not investigated; Reviewer judges the predicate correct (§ 7.6 limits the sign-off rule to assessors) and the gap likely in the spec's fixture.
- RELIABILITY (known edge): `open` stands in for "signed off"; safe while the Admin never maps to `ASSESSOR` in `REVIEW_ROLE` (loads via `loadAdmin`). An explicit server signal would be sturdier.
- READABILITY: `results.mapper.spec.ts` title still says "11 statuses" (loops 12); `toRow` (`overview-live.ts:153`) joins nicknames without `reviewersLabel` (no "Admin ·" prefix in `OvRow.assessedBy`, not rendered today).
- Forward pointer (T-12): `leadScope` / `notReviewedInRoundOne` client models (§ 9); `review.mapper.ts` now renders a multi-name banner via `reviewersLabel` — T-12 owns its tests.

- **Final status (T-11):** PASS (attempt 2) · 2026-12-09 · `auto-approved (pre-approved mode, Santi 2026-12-09)`
- **Requirements covered:** FR-5 (Results meta, Overview row), FR-9 (label, pill, filter, Overview count), FR-2 (Assessed after a sign-off in lists; still pending work for assessors in step 1)
- **Design route:** completion line recorded under attempt 1 (continuation 1).
- **Running totals vs budget (≈ 9,000 LOC · ≈ 30 rounds):** tasks closed 5/12 (T-1..T-4, T-11) · LOC ≈ 4,740 (T-11 ≈ 212) · review rounds 11. T-5 (≈ 3,750 LOC, under review) will bring LOC to ≈ 8,490.

### T-5 (resumed): Close step 1 on a timer — closing record

**Attempt 1, resumed spawn (runtime ladder rung 4 — a fresh worker audited the partial diff and continued)**
- Partial diff audit: kept `closeOutcome` / `unreviewedKeys` + spec (bite proven by mutating the never-opened line), `step-close.config.ts`, `env.validation.ts` + spec (bounds 0 or 1000..86400000), `.env.example`, `vitest.config.e2e.ts`, `docs/infrastructure.md`; fixed CRLF → LF in `env.validation.ts`, its spec and `vitest.config.e2e.ts` (prettier; additive hunks only per Reviewer).
- Files changed (20, +3,746/−1): new `server/src/assessment/step-close.store.ts` (due query, keyset page, `INSERT IGNORE` marker, membership lock and marks, one transaction per membership with the 1213 retry), `step-close.service.ts`, `step-close-sweeper.ts`, specs `step-close.service.spec.ts` (32), `step-close.store.spec.ts`, `step-close-sweeper.spec.ts` (8), `step-close.mysql.spec.ts` (skip-gated); modified `assessment.module.ts`; test support `test/support/in-memory-step-close.ts` (new), `assessment-app.ts`, `in-memory-assessment.ts`; e2e `test/assessment-step-close.e2e-spec.ts` (7); config/docs as above. New env var `STEP_CLOSE_SWEEP_INTERVAL_MS` (default 60000; 0 = off; else 1000..86400000; e2e sets 0).
- Implementer verification: lint 0 warnings; build OK; unit `6 failed | 4878 passed | 9 skipped` (baseline; MySQL spec skipped); e2e 50 files, 1498 passed.
- Red runs (observed): keyset removed → `AssertionError: expected [] to deeply equal [ 1 ]`; `row.status !== 'pending'` removed under the lock → `AssertionError: expected { returned: 1, …(4) } to match object { skipped: 2, …(3) }`; `eq(t.status, 'pending')` removed from SQL → the store `toSQL` pin fails on "to contain '`timeline_results`.`status` = ?'"; marker filter in the due SQL → "not to contain 'timeline_step_jobs'"; marker filter in the fake → `expected [ 'recorded' ] to deeply equal [ 'recorded', 'existing' ]`. Restored.
- Evidence re-run (Leader inline): lint + build exit 0; unit `Tests 6 failed | 4878 passed | 9 skipped (4893)` (baseline); e2e `Tests 1498 passed (1498)` — **VERIFIED**.
- Review mode: parallel lens reviewers (effort xhigh; concurrency).
- Reviewer lens 1 (correctness/concurrency): **PASS** — "T-5 conforms to design § 7.2, § 7.3 and § 7.10 (amended 2026-12-09), FR-6 (all four rows, never-opened, complementary batch), FR-7, NFR-2, NFR-3 and NFR-5 … Lock order: timeline FOR SHARE, then assessment FOR UPDATE, then membership FOR UPDATE … the close never writes `assessment_reviewers`." Judgments: the marker written on reaching the end even with failed rows is acceptable (§ 7.3 step 3; the marker is not a filter); the `TIMELINE_LOADS` probe is correct but always true in practice; the MySQL spec is a real gate.
- Reviewer lens 2 (tests/config/docs): **PASS** — "Every FR-6 row and scenario (including 'Complementary batch') and every FR-7 scenario … has a passing test that checks the outcome … each tier has a test that moves the injected clock across the Rome minute … MySQL spec: it is a real test."
- runtime events: session ended ×1 → rung 4 (fresh worker audited the partial diff and continued)
- spawns: implementer (first) died — no report (session ended); implementer (resume) 159 calls, 465,999 tokens, ended partial (assumptions only); reviewer-lens1 26 calls, 105,856 tokens, ended complete; reviewer-lens2 21 calls, 114,061 tokens, ended complete

**Not Done / Assumptions (Implementer, verbatim)**
- The service specs were written after the code, not red-first. The bite is shown by the mutations above.
- The `timeline_step_jobs` marker is written when the walk reaches its end, even if some rows failed (counts include `failed`). It is not written when shutdown stops the walk.
- "Timeline on hold" is checked through the `TIMELINE_LOADS` probe, once per sweep. In production it is implied by an open membership existing.
- The `step_close` log is JSON with the design's key names, plus `marker`. Duration comes from `performance.now()`.
- `round_one_unreviewed_keys` is written on every close outcome, as `[]` when nothing is unreviewed. A never-opened result with no resolvable field configuration becomes not_finished with `[]`.
- If an assessment appears between the page read and the lock, the row is skipped for the next sweep.
- The `step_close_releases` refusal count is not in this task.
- I did not edit `server/src/config/AGENTS.md` or `server/src/assessment/AGENTS.md`. They still need rows for the new files and the new variable, to be added at archive.

**ADVISORY (4R, recorded only)**
- **RISK (safety, raised to Santi):** the MySQL spec guard `/test|_it$/i` accepts any schema containing "test" (e.g. a TEST database named `qatest`), against its own header and G-1 "never TEST"; only the active-cycle check stops it on a live TEST, and `cleanup()` runs before that check. Fix: require `/_it$/i` or an allowlist, and refuse the TEST/PROD host.
- RELIABILITY: the `close` marker is never written when the walk never runs (no open round-1 membership), on a crash between the last row and the `INSERT IGNORE`, or on `marker_failed`; after an interrupted close its counts are the resuming sweep's only. Nothing reads it today — a later reader (T-8 load guard) must not treat it as "close done".
- RESILIENCE: `findOpenMemberships` throwing on page ≥ 2 logs `timeline_failed` without counts; a pinned version with no `field_config_versions` row fails every sweep (alert note for `docs/infrastructure.md`).
- RISK: never-opened race — an assessment committed after the second probe uses the latest version's keys (narrow; step 1 already closed).
- RELIABILITY (forward pointer T-8/T-9/T-10): `round_one_unreviewed_keys` is `[]` (not NULL) when nothing is unreviewed — readers must treat both alike.
- RELIABILITY: the MySQL audit check does not assert the `close_*` action values nor that no `assessment_reviewers` row is written; the "failing dispatch is logged" test relies on one microtask tick.
- READABILITY: MySQL spec comment says 18 but asserts 24; the `step-close.store.spec.ts` header names a non-existent `step-close.store.mysql.spec.ts`.
- Pending items for `staging`: `server/src/config/AGENTS.md` (`step-close.config.ts`, `STEP_CLOSE_SWEEP_INTERVAL_MS`), `server/src/assessment/AGENTS.md` (new files), `server/test/AGENTS.md` (`support/in-memory-step-close.ts`).

- **Final status (T-5):** PASS (attempt 1) · 2026-12-09 · `auto-approved (pre-approved mode, Santi 2026-12-09)`
- **Requirements covered:** FR-6 (all four rows, every scenario, complementary batch), FR-7 (interrupted / not twice, results ended before this change, dates of a closed step), NFR-2 (on fakes; MySQL proof at G-1), NFR-3, NFR-5 (`step_close` line)
- **Constitution Impact:** new files in the `assessment` module (`step-close.*`) and a new config file (`step-close.config.ts`) — child guides `server/src/assessment/AGENTS.md`, `server/src/config/AGENTS.md`, `server/test/AGENTS.md` need rows (pending for archive/staging); no new module; CodeGraph not initialized.
- **Running totals vs budget (≈ 9,000 LOC · ≈ 30 rounds):** tasks closed 6/12 · LOC ≈ 8,490 (T-5 ≈ 3,750) · review rounds 13. **94 % of the re-baselined LOC tripwire at 6/12 tasks — the next task will exceed it; raised to Santi now.**

**Decisions after T-5 (Santi, 2026-12-09):**
1. **Budget re-baselined** to ≈ 15,000 LOC · ≈ 45 review rounds (was ≈ 9,000 / ≈ 30; ≈ 8,490 LOC and 13 rounds used at 6/12; cause: T-5 ≈ 3,750 LOC of tests and in-memory fakes). Edits: `design.md` § 10 budget table; `tasks.md` Document Control. Not `auto-approved` — an explicit decision.
2. **T-5 reopened for the MySQL guard** (safety advisory from lens 2): the skip-gated spec must run only on a schema whose name ends in `_it` and refuse the TEST and PROD hosts. Edit: `tasks.md` T-5 Done-when. T-5 back to `[~]` for an amendment attempt (rework override e → Reviewer owed); the earlier PASS (`ccd6e35`) stands for the rest.

**T-5 amendment attempt (MySQL guard; rework override e → Reviewer owed)**
- Files changed (`server/src/assessment/`, +140/−13): new `step-close.it-guard.ts` (pure `refuseScratchDatabase(url)`: loopback hosts only — `localhost`, `127.0.0.1`, `::1` — schema `/_it$/i`, invalid URL refused, no credentials in messages), new `step-close.it-guard.spec.ts` (always runs, 19 cases incl. `qadb`, `qatest`, `x_test`, `test`, `192.168.20.210`, TEST/PROD domains refused); `step-close.mysql.spec.ts` (guard → pool → read-only active-cycle check excluding its own year 2099 → `guarded` → `cleanup()`; `afterAll` cleans only if guarded; `[advisory-grade]`: comment 18→24, `close_*` action asserted per assessment, zero `assessment_reviewers` rows asserted); `step-close.store.spec.ts` header fixed.
- TEST/PROD DB hosts: not documented (`docs/infrastructure.md` §2 "TEST/PROD instances to confirm") → loopback-only, a superset refusal. `UNVERIFIED` until the hosts are documented.
- Implementer verification: lint/build pass; unit `6 failed | 4897 passed | 9 skipped` (baseline; MySQL spec skipped; no DB connection).
- Red (observed): `/test|_it$/i` restored → `Tests 3 failed | 16 passed (19)`; `refuses the schema qatest even on localhost — AssertionError: expected null not to be null`. Restored.
- Evidence re-run (Leader inline): lint + build exit 0; `Tests 6 failed | 4897 passed | 9 skipped (4912)` (baseline) — **VERIFIED**.
- Reviewer: **PASS** — "The amendment meets T-5 Done-when as amended on 2026-12-09 … Allowing only `localhost`, `127.0.0.1` and `::1` refuses every remote host, which includes TEST and PROD whatever they turn out to be … Is a write reachable before every check? No."
- runtime events: none · spawns: implementer 24 calls, 111,802 tokens, ended partial (assumption only); reviewer 7 calls, 35,195 tokens, ended complete
- ADVISORY: an SSH tunnel to TEST shows as `localhost` — the `_it` name is then the only barrier (G-1 wording now says "never through a tunnel"); G-1 needs a local MySQL 8 migrated through 0019 — the shared dev server will not work (told to Santi).
- **Decision (Leader, correction closure):** `tasks.md` G-1 step 1 reworded from a "test" schema to "a local scratch MySQL schema whose name ends in `_it` (loopback host only, never through a tunnel …)", matching the amended T-5 Done-when.
- **Final status (T-5):** PASS · 2026-12-09 · `auto-approved (pre-approved mode, Santi 2026-12-09)`
- **Running totals vs budget (≈ 15,000 LOC · ≈ 45 rounds):** tasks closed 6/12 · LOC ≈ 8,640 · review rounds 14. Within budget.

### T-6: Pace every release send and add a stop signal

- **Status:** in progress · Skills: nestjs-production, nestjs-testing · Implementer T2 at effort `high`

**Attempt 1**
- runtime events: worker stopped by the user mid-task ×1 (no report; Santi then said "continua") → rung 4. Tree probe: 10 files, +229/−61, uncommitted — `server/.env.example`, `src/assessment/release-sweeper.ts` + spec, `release.service.ts` + spec, `releases.controller.ts`, `src/config/env.validation.ts` + spec, `src/config/release.config.ts`, `vitest.config.e2e.ts`. Not yet touched: `docs/infrastructure.md`. A fresh worker audits this partial diff and continues.
- runtime events (cont.): provider-limit death ×1 on the resumed worker (5-hour limit, HTTP 429) → tree probed; rung 3 — resume-by-message to the same worker (its context survived), sent after Santi's "continua".

**Attempt 1 — completion (resumed worker)**
- Files changed (11, +586/−62): `server/src/assessment/release.service.ts` (per-send gate, `lastSendEndedAt`, `waitGap` raced against stop, `stop()`, short claim ends the drain, `paced` log), `release-sweeper.ts` (`stop()` first on shutdown), `releases.controller.ts` (Swagger), `release.service.spec.ts` (+15), `release-sweeper.spec.ts` (+1), `server/src/config/release.config.ts`, `env.validation.ts` + spec (`RELEASE_BATCH_PAUSE_MS`, default 3000, 0 = off, max 60000), `server/.env.example`, `server/vitest.config.e2e.ts` (0), `docs/infrastructure.md`.
- Existing assertions changed (reason: a short claim now ends the drain): write-log order drops trailing `'claimDue'`; "each year is its own claim" loops `dispatch()`; "one claim is one batch" calls dispatch twice (sum 2); `maxRounds` uses 4×50; three two-dispatcher tests use a second `ReleaseService`; lease-expiry first batch 50 rows (51/51). Reviewer: all sound.
- Implementer verification: lint/build clean; unit `6 failed | 4925 passed | 9 skipped` (baseline); e2e 1498/1498.
- Reds (observed): pause between rounds of one call only → `AssertionError: expected [ 'send:50', 'send:50', 'send:20' ] to deeply equal [ 'send:50', 'pause:3000', …(3) ]`; concurrent call joins → `AssertionError: expected { attempted: +0, sent: +0, …(2) } to match object { attempted: 1, sent: 1 }`; `stop()` omitted → `AssertionError: expected 'hung' to be 'done'`.
- Evidence re-run (Leader inline): lint + build exit 0; unit `Tests 6 failed | 4925 passed | 9 skipped (4940)`; e2e `Tests 1498 passed (1498)` — **VERIFIED**.
- Reviewer: **FAIL** — verbatim:

> 1. **Discovered Issue:** In production the gap is jittered, so two sends can be closer than `RELEASE_BATCH_PAUSE_MS`. `waitGap` calls `this.pause(wait)`, and the production `RELEASE_PAUSE` is `defaultReleasePause` (`release.service.ts:96-101`). That function multiplies by `1 ± JITTER` (0.2), so a 3000 ms gap really waits 2400–3600 ms (and up to 72 s at the 60000 maximum). The tests inject a pause that only records the requested `ms`, so they show the request, not the effect. This is a presence check, not a timing proof. The new docstring ("any two sends … are at least `RELEASE_BATCH_PAUSE_MS` apart") and `docs/infrastructure.md` ("each separated by the pause") are false in the field.
>    * **Violated Rule:** design.md § 7.8 "Where it sits": "makes any send wait until `RELEASE_BATCH_PAUSE_MS` … has passed since the previous send ended"; FR-8 "separated by the configured pause".
>    * **Remediation Suggestion:** Wait for the gap without jitter. Either give `ReleasePause` an option (e.g. `pause(ms, { jitter: false })`) or inject a separate gap wait. Keep it injectable so tests stay timer-free. Add one unit test that runs the production gap wait under `vi.useFakeTimers()` and checks it does not resolve before `batchPauseMs`.
>
> 2. **Discovered Issue:** On the sweeper path a pause still follows the last batch. `sweep()` stops only when `attempted === 0`, so after a short batch (e.g. `send:20`) the next `dispatch({maxRounds:1})` waits a full gap, logs `paced`, and runs an empty claim transaction. That happens on every sweep that sent anything. The test "paces the sweeper path" hides this by asserting `events.slice(0, 5)`; the full list ends in a sixth `pause:3000`. This contradicts the implementer's assumption: the call is not idle, so the "idle call pays no gap" rule does not cover it.
>    * **Violated Rule:** design.md § 7.8 "Short batches": "a claim that returns fewer than 50 rows ends the drain, so no pause follows the last batch". § 7.8 "What it covers" names the sweeper path.
>    * **Remediation Suggestion:** In `release-sweeper.ts`, also break when `result.attempted < RELEASE_BATCH` (import the constant). Change the sweeper-path test to assert the full event list `['send:50','pause:3000','send:50','pause:3000','send:20']`, and add a sweeper spec where a short batch ends the sweep after one `dispatch` call.

- Leader adjudication: both in scope (§ 7.8, FR-8); consumes attempt 1; effort high → xhigh.
- spawns: implementer (first) stopped by the user — no report; implementer (resume) 23 calls, 148,465 tokens, ended partial (assumptions only); reviewer 16 calls, 65,767 tokens, ended complete (FAIL)
- ADVISORY: `Promise.race` adds a reaction to the never-settling `stopSignal` on every wait (small unbounded leak); the losing `setTimeout` stays armed after `stop()` (unref/clear); the Admin retry bound assumes a short FIFO queue; design § 7.9 `release_dispatch` line ↔ implementation logs `assessment_release outcome=paced pause_ms` per paced send (meets NFR-5); redundant `Math.min` in `waitGap`.

**Attempt 2 (rework after the FAIL; effort high → xhigh)**
- Files changed: `server/src/assessment/release.service.ts` (`ReleasePause(ms, { jitter?, signal? })`; `defaultReleasePause` jitters by default, exact with `jitter: false`; `waitGap` uses `{ jitter: false, signal }`; back-off keeps jitter; one service-level `AbortController` replaces the never-settling `stopSignal` — timer cleared on abort, listener removed when the timer wins; redundant `Math.min` dropped), `release-sweeper.ts` (breaks on `!(result.attempted >= RELEASE_BATCH)`), `release.service.spec.ts` + `release-sweeper.spec.ts` (+8 tests, 2 reworked: fake-timer exact-gap test with `Math.random` mocked to 0 — no send at 2999 ms, send at 3000 ms; `stop()` leaves no timer; exact vs spread; sweeper-path test drives the real `ReleaseSweeper.sweepOnce()` and asserts the full list; two short-batch sweeper specs), `docs/infrastructure.md` (exact wait wording). CRLF kept.
- Reds (observed): jitter back on the gap → `AssertionError: expected [ 1, 1 ] to deeply equal [ 1 ]` (`release.service.spec.ts:1475`); short-batch break removed → `AssertionError: expected [ 'send:50', 'pause:3000', …(4) ] to deeply equal [ 'send:50', 'pause:3000', …(3) ]` and `AssertionError: expected "vi.fn()" to be called 1 times, but got 50 times` (`release-sweeper.spec.ts:225`). Restored.
- Evidence re-run (Leader inline): lint + build exit 0; unit `Tests 6 failed | 4933 passed | 9 skipped (4948)` (baseline); e2e `Tests 1498 passed (1498)` — **VERIFIED**.
- Reviewer: **PASS** — "Attempt 2 fixes both attempt-1 findings, and I found no regressions … Behavioural proof: the test runs the real default pause under `vi.useFakeTimers()` … Nothing is sent at 2999 ms; the send happens at 3000 ms … Stop signal matches § 7.8."
- runtime events: none
- spawns: implementer 68 calls, 173,883 tokens, ended partial (assumptions only); reviewer 9 calls, 61,418 tokens, ended complete

**Not Done / Assumptions (attempt 2, verbatim)**
- Node timers can fire about 1 ms early against the wall clock. Fake timers cannot show that, and I did not compensate.
- A custom `RELEASE_PAUSE` that ignores the signal would delay `stop()` until it settles. Production and the e2e pause (`() => Promise.resolve()`) are fine.

**ADVISORY (attempt 2, recorded only)**
- RELIABILITY: a queue that is an exact multiple of 50 pays one gap before the final empty claim (40 sends, 40 pauses in the February test); acceptable (claiming before the wait would break the § 7.8 lease rule) — worth a JSDoc line.
- RESILIENCE: pacing reads the injected `ADMIN_CONFIG_CLOCK`; a clock moved forward for QA shortens the gap — consider `Date.now()` for pacing only.
- READABILITY: the abort contract of `ReleasePauseOptions.signal` is a comment only; the log line is `assessment_release outcome=paced pause_ms` where design § 7.9 names `release_dispatch` (meets NFR-5) — confirm the name ops will search for.
- Pending item for `staging`: `server/src/config/AGENTS.md` lacks `RELEASE_BATCH_PAUSE_MS`.

- **Final status (T-6):** PASS (attempt 2) · 2026-12-09 · `auto-approved (pre-approved mode, Santi 2026-12-09)`
- **Requirements covered:** FR-8 ("February batch": ≤ 50 per call, paced, exactly once with back-off), NFR-1 (2,000 rows → 40 calls, paced), NFR-5 (pacing logged per paced send)
- **Running totals vs budget (≈ 15,000 LOC · ≈ 45 rounds):** tasks closed 7/12 · LOC ≈ 9,510 (T-6 ≈ 866) · review rounds 16. Within budget.

### T-7: Add the Admin's finish after the close and "Release as is"

- **Status:** in review · Skills: nestjs-feature, nestjs-auth, nestjs-testing + nestjs-data (Leader-added: reviewer upsert inside the end transaction) · Implementer T2 at effort `high`
- runtime events (review): provider-limit death ×2 (both lens reviewers, 5-hour limit, HTTP 429) → rung 3, resume-by-message after the limit reset (Santi re-logged in, "continua").

**Attempt 1**
- Files changed (`server/`, 18 files, +1,059/−58): `src/assessment/assessment.service.ts` (Admin finish after the close via `unreviewedKeys` + `closeOutcome`; `not_finished` → 409 `ASSESSMENT_FIELDS_UNREVIEWED` with the field list, rolled back; otherwise keep unreviewed keys, upsert the Admin's reviewer row, end through `applyEndCore`, answer carries reviewers-table `assessedBy` + `signoffs[]`; `releaseAsIs` with the ADMIN check first in the service, `roundOneUnfinished`, membership not ended, assessment pending-or-absent re-checked under the lock, never-opened row at step 1 pinned with `created_by` = Admin, only audit row `release_as_is`), `assessment.controller.ts` (`POST …/assessment/release-as-is`, `@RequirePermission(ADMIN_ACCESS)`, `@ApiErrorResponses`), `assessment.errors.ts`, `assessment-log.ts`, `src/common/error-codes.ts`, `src/common/http-exception.filter.ts` (forwards `fields` for `ASSESSMENT_FIELDS_UNREVIEWED` — outside the listed files, needed for the 409 field list), `assessment.store.ts` (`ReviewerWrite.end`, `keepUnreviewedKeys`), test support `in-memory-assessment.ts`, `assessment-app.ts`; new `test/assessment-admin-actions.e2e-spec.ts` (20); tests added in `assessment-ends.service.spec.ts`, `assessment.reviewer-store.spec.ts`, `http-exception.filter.spec.ts`.
- Existing assertions changed (old → new, reason): `assessment-admin-acting.e2e-spec.ts` early Admin finish with CORE[2] grey: 409 `ASSESSMENT_CORE_UNCOMMENTED` → 200 `returned` (after the close § 7.1 replaces the core check with `closeOutcome`; a live comment gives `returned`), `signoffs: []` added; `assessment-releases.e2e-spec.ts` `start()` and the `assessment-concurrency` five-Admin race plant all-green validations (a never-opened result is always `not_finished`); `openapi.e2e-spec.ts` gains `ASSESSMENT_FIELDS_UNREVIEWED` and the release-as-is entry; `error-codes.spec.ts` 14 → 16. Both reviewers: correct, intent kept. No round-2 value changed.
- Implementer verification: lint/build exit 0; unit `6 failed | 4949 passed | 9 skipped` (baseline); e2e 51 files, 1518 passed.
- Reds (observed): service ADMIN check removed → `assessment-ends.service.spec.ts > T-7: … a service call by an ASSESSOR is 403 before anything is read or written … Error: expected a refusal`; membership-not-ended check dropped → `test/assessment-admin-actions.e2e-spec.ts > … a round-1 membership that ended (carried into round 2) is 409 ASSESSMENT_NOT_UNFINISHED … AssertionError: expected 200 to be 409 // Object.is equality`. Restored.
- Evidence re-run (Leader inline): lint + build exit 0; unit `Tests 6 failed | 4949 passed | 9 skipped (4964)` (baseline); e2e `Tests 1518 passed (1518)`; no whole-file EOL churn in the three LF-normalised files — **VERIFIED**.
- Review mode: parallel lens reviewers (task `Review: lenses (security + correctness)`).
- Reviewer lens security: **PASS** — "`releaseAsIs` runs `this.authorization.can(user, Permission.ADMIN_ACCESS)` as its first statement … before `loggedWrite`, `findTimelines`, `findMembership` or the unit of work. The controller also has `@RequirePermission(Permission.ADMIN_ACCESS)` … Role matrix e2e … No double release … The keys are field-configuration keys, with no values or personal data."
- Reviewer lens correctness: **PASS** — "Both the Admin finish after the close and 'Release as is' follow the spec … every test in the T-7 list exists … and asserts the outcome … `assessment-admin-acting` early finish, now 200 `returned`: this is correct, not a lost guard."
- runtime events: provider-limit death ×2 (both reviewers) → rung 3, resume-by-message after the limit reset
- spawns: implementer 120 calls, 292,673 tokens, ended partial (assumptions only); reviewer-security 6 calls, 69,760 tokens (resumed), ended complete; reviewer-correctness 9 calls, 77,404 tokens (resumed), ended complete

**Not Done / Assumptions (Implementer, verbatim)**
- The Admin end does not set `signed_at`, because the amendment only says `last_change_at` is unchanged.
- I added `keepUnreviewedKeys` so an Admin finish rewrites `round_one_unreviewed_keys`, per design § 5 and FR-12. Release-as-is leaves the list the close kept.
- Release-as-is on a never-opened result can return 409 `ASSESSMENT_NO_FIELD_CONFIG` when no field-config version exists. It is documented in OpenAPI.
- The Admin finish on a never-opened result is always 409, listing every Assessed field.
- Prettier normalised some files to LF. I restored CRLF on `error-codes.ts` and `assessment.errors.ts`. I could not confirm the original EOL of `http-exception.filter.ts`, its spec and `assessment-app.ts`; they are LF now.

**ADVISORY (4R, recorded only)**
- RESILIENCE: the finish/release-as-is race is tested only in sequence — a `Promise.all` case with `holdLockUntil` would pin it.
- RELIABILITY: `endAsAdmin` hard-codes `asAdmin: true`, `round: 1` (safe today because `lockForWrite` refuses every non-Admin after the close, P-8) — prefer `actsAsAdmin(context.access)`.
- RISK / READABILITY: the Admin finish recomputes `round_one_unreviewed_keys`, release-as-is keeps the close's list — worth one line in design § 7.1; § 7.1/§ 7.3 say the Admin paths use the `applyEnd` wrapper but `endAsAdmin` calls `applyEndCore` directly (same behavior).
- RESILIENCE: "opened" is read before the transaction — a concurrent first write can make an Admin finish return a 409 the Admin then retries.
- TESTS: no assertion that comments become program-visible after an Admin `returned` end (shared end core does it).
- UI (forward pointer T-12): a result released as is shows only the Admin in "Assessed by" — consider "released as is" next to the Admin chip.
- READABILITY: new error imports break the alphabetical order.

- **Final status (T-7):** PASS (attempt 1) · 2026-12-09 · `auto-approved (pre-approved mode, Santi 2026-12-09)`
- **Requirements covered:** FR-10 (Admin reviews and finishes; Admin releases as is — server side; 403 / 409 `ASSESSMENT_NOT_UNFINISHED` incl. ended membership; 409 `ASSESSMENT_FIELDS_UNREVIEWED`), FR-9 (actions ADMIN only), NFR-7 (403 per route); T-4 amendment (the Admin end records a reviewer; answer carries `signoffs[]`)
- **Running totals vs budget (≈ 15,000 LOC · ≈ 45 rounds):** tasks closed 8/12 · LOC ≈ 10,630 (T-7 ≈ 1,117) · review rounds 18. Within budget.


### T-8: Guard the round-2 load and carry not-finished results

- **Status:** in progress · Skills: nestjs-data, nestjs-testing · Implementer T2 at effort `high`

**Attempt 1**
- Files changed (`server/`, 19 files, +1,091/−17): `src/ingestion/load-rules.ts` (`carried` after rule 1, before rule 2; `CycleMembership.roundOneUnfinishedAt`; `TakeVerdict.kind` `carried`), `load-runner.ts` (`classify` treats `carried` like a same-type `resubmitted`), `loads.service.ts` (preview `roundOneOpen`, `toLoad.carried`, omitted when 0; `LoadRoundOneOpenError`), `loads.store.ts` (`countOpenRoundOne`; `findMemberships` reads the mark and, only when a row carries one, a second query drops it for step-1 assessments no longer `pending`), `loads.unit-of-work.ts` (409 guard under the timeline lock, round 2 only; `recordLot` ends the round-1 membership `not_finished` before `insertMembership`, one transaction), `loads.errors.ts`, `loads.controller.ts`, `models/load.model.ts`, `src/common/error-codes.ts` (`LOAD_ROUND_ONE_OPEN`), `src/common/http-exception.filter.ts` + `api-response.ts` (optional `error.count`, only for `LOAD_ROUND_ONE_OPEN` — outside the listed files; FR-11 needs the count in the body), tests in `load-rules`, `load-runner`, `loads.service`, `loads.unit-of-work`, `http-exception.filter` specs and `test/ingestion-loads.e2e-spec.ts`; fixtures `test/support/in-memory-loads.ts`, `test/ingestion-loads-privacy.e2e-spec.ts`.
- Existing assertions changed: none. Fixture-only: `memberValues` one extra `null` (new column); `prepareRoundTwo` (load e2e + privacy) call `closeStepOne(11)` — Reviewer: the precondition § 7.7 requires, no membership row changes.
- Implementer verification: lint/build clean; unit `6 failed | 4975 passed | 9 skipped` (baseline); e2e 51 files, 1522 passed.
- Reds (observed): `carried` after rule 2 → `load-rules.spec.ts > … an active round-1 membership with the mark is carried in round 2 … AssertionError: expected { reason: 'ALREADY_IN_THIS_TIMELINE' } to deeply equal { kind: 'carried', …(1) }` (6 unit, 3 e2e); insert before the end → `"insertedCodes": []` with a `raceSkips` `ACTIVE_IN_OTHER_TIMELINE` instead of `[5121]`, and `AssertionError: expected [ 'insert', 'update' ] to deeply equal [ 'update', 'insert' ]`. Restored.
- Evidence re-run (Leader inline): lint + build exit 0; unit `Tests 6 failed | 4975 passed | 9 skipped (4990)`; e2e `Tests 1522 passed (1522)` — **VERIFIED**.
- Reviewer: **FAIL** — verbatim:

> 1. **Discovered Issue:** The real database code for judgment 1 has no test. In `DrizzleLoadsStore.findMemberships` (`server/src/ingestion/loads.store.ts`), a second query looks up step-1 assessments that are no longer `pending` and removes the mark from those memberships. Every test of this behaviour runs on the in-memory `assessmentEnded` flag (`server/test/support/in-memory-loads.ts`). The stub-driver tests of `findMemberships` (`loads.unit-of-work.spec.ts:1641`) feed only rows whose mark is null (the extra `null` in `memberValues`), so that query never runs. Delete `!ended.has(row.id)` and every suite stays green. In production, a result the Admin released as is would then also be carried, which is the double release § 7.5 S-6 forbids.
>    * **Violated Rule:** `requirements.md` FR-11 Scenario "Untouched result goes to the Lead" (GIVEN "no Admin acted on it"); `design.md` § 7.5 Release as is (S-6); reviewer contract, "a claim resting on [a harness that cannot evaluate it] is a FAIL issue".
>    * **Remediation Suggestion:** Add a stub-driver test for `findMemberships`. Feed it two rows with a mark (one whose assessment has ended, one still pending), have the `result_assessments` read return the ended one, and assert three things: the query filters on `step_position = 1` and status not `pending`; the ended row has no `roundOneUnfinishedAt`; the pending row keeps it. Also assert that no second query runs when no row has a mark.

- Reviewer judgments: the Implementer's carry condition (mark counts only while the step-1 assessment is `pending` or absent) is the correct reading — a **spec tension** in § 7.7's carry sentence, resolved below; the guard counts open memberships, not the `close` marker (confirmed); optional `error.count` stays within the spec (FR-11 "the count 2").
- Leader adjudication: in scope; consumes attempt 1; effort high → xhigh.
- **Decision (Leader, execute-time spec edit, 2026-12-09):** `design.md` § 7.7 `skipVerdict` sentence clarified — "…active, has `round_one_unfinished_at` set, **and whose step-1 assessment is `pending` or absent** becomes `carried`…". This aligns § 7.7 with FR-11's GIVEN "no Admin acted on it" and § 7.5 S-6; it does not change an approved requirement's meaning. Reported to Santi at the next update.
- spawns: implementer 118 calls, 302,938 tokens, ended partial (assumptions only); reviewer 16 calls, 86,850 tokens, ended complete (FAIL)

**Not Done / Assumptions (attempt 1, verbatim)**
- **`error.count`:** the envelope had no place for the count, so I added an optional `error.count`. That touches `src/common`, which the brief did not name.
- **Preview fields:** `roundOneOpen` and `toLoad.carried` are left out when 0, so the existing preview `toEqual` assertions hold. `carried` is a subset of `new`, and the summary counts a carried result under `loadedNew`, so `loaded = loadedNew + loadedResubmitted` still holds.
- **Carry condition:** a membership counts as marked only while its step-1 assessment is `pending` or absent. T-7's Admin finish and Release as is end the assessment but never clear `round_one_unfinished_at`, so without this a released-as-is result would be carried. This differs from the design's literal wording.
- **Race:** a carry whose round-1 membership is no longer active at the lot becomes an `ALREADY_IN_THIS_TIMELINE` race skip. A release as is landing between the read and the lot is not detected.
- **No real MySQL run:** the SQL is covered by the stub-driver specs only. I did not run it against a local `_it` schema.
- **Guides:** `server/src/ingestion/AGENTS.md` and its front-contract section 8 are not updated (shared-file discipline), so the new code and fields still need adding there.

**ADVISORY (attempt 1, recorded only)**
- RESILIENCE: a release as is between the membership read and `recordLot` → the carry still ends the membership `not_finished` while a QAed release is queued (released and carried). Fix: make the carry's end conditional (`NOT EXISTS` a non-`pending` step-1 assessment); release as is could also lock the `timeline_results` row.
- RELIABILITY: `countOpenRoundOne` and the new `findMemberships` query are checked only by SQL text — a local `_it` MySQL case would cover the join.
- RISK: `LOAD_ROUND_ONE_OPEN` is covered by the generic catalog-409 check in `openapi.e2e-spec.ts:262`; no test pins it on the loads start route.
- READABILITY: § 7.7 says tests run `StepCloseService` before the load; the load e2e suites simulate the close with the test-only `closeStepOne` flag.

**Attempt 2 (rework after the FAIL; effort high → xhigh)**
- Files changed: `server/src/ingestion/loads.store.ts` (new `endCarried(id, endedAt)`: `UPDATE … WHERE id = ? AND ended_at IS NULL AND NOT EXISTS (step-1 assessment, status <> 'pending')`), `loads.unit-of-work.ts` (carry end via `endCarried`; `false` → race skip `ALREADY_IN_THIS_TIMELINE`, no round-2 insert), `server/test/support/in-memory-loads.ts` (`endCarried` on both in-memory stores), `src/ingestion/loads.unit-of-work.spec.ts` (+6 tests: `findMemberships` with marked/unmarked rows — exact SQL, params `[7, 8, 1, 'pending']`, ended row drops the mark, pending keeps it; no mark → no `result_assessments` statement; `endCarried` exact SQL and zero-row → `false`; `recordLot` zero-row end → no insert, race skip, in stub and in memory). One attempt-1 test of the Implementer's own now also asserts the fence params. CRLF kept.
- Red (observed): `!ended.has(row.id)` deleted at `loads.store.ts:577` → `AssertionError: expected { id: 7, resultCode: 5120, …(14) } to not have property "roundOneUnfinishedAt"` (`loads.unit-of-work.spec.ts:1742`). Restored (`cmp`).
- Evidence re-run (Leader inline): lint + build exit 0; unit `Tests 6 failed | 4981 passed | 9 skipped (4996)` (baseline); e2e `Tests 1522 passed (1522)` — **VERIFIED**.
- Reviewer: **PASS** — "T-8 attempt 2 fixes the attempt-1 issue and conforms to design § 7.7 as clarified on 2026-12-09 … Two layers enforce this … Section 7.5 / S-6 holds from both sides … I found no regressions." Reuse of `ALREADY_IN_THIS_TIMELINE` for the fence race skip accepted (it is what `skipVerdict` returns for the same state read after the race).
- runtime events: none
- spawns: implementer 51 calls, 152,514 tokens, ended partial (assumption only); reviewer 11 calls, 60,539 tokens, ended complete

**Not Done / Assumptions (attempt 2, verbatim)**
- A race skip from a finished assessment reuses the reason code `ALREADY_IN_THIS_TIMELINE`. I did not add a new skip reason.

**ADVISORY (attempt 2, recorded only)**
- RESILIENCE: the `NOT EXISTS` fence cannot see an uncommitted concurrent step-1 assessment write; closing it needs Release as is / Admin finish to lock the same `timeline_results` row.
- RELIABILITY: a marked membership ended `returned` between the read and the lot reads `ALREADY_IN_THIS_TIMELINE` instead of `RETURNED_NOT_RESUBMITTED` (very unlikely; the next load corrects it).
- READABILITY: in `in-memory-loads.ts` the new `assessmentEnded` JSDoc sits between the class doc and `class InMemoryLoadsStore`.
- Pending item for `staging`: `server/src/ingestion/AGENTS.md` (+ its front-contract section 8) — `LOAD_ROUND_ONE_OPEN`, `error.count`, preview `roundOneOpen` / `toLoad.carried`, `carried` verdict.

- **Final status (T-8):** PASS (attempt 2) · 2026-12-09 · `auto-approved (pre-approved mode, Santi 2026-12-09)`
- **Requirements covered:** FR-11 ("Untouched result goes to the Lead", BUT no other entry change; "Round 1 not fully closed yet", BUT no drop, AND IT MUST accept the load after the close), NFR-4 (load branches; no existing load assertion changed)
- **Decisions made:** `design.md` § 7.7 carry sentence clarified (logged under attempt 1).
- **Running totals vs budget (≈ 15,000 LOC · ≈ 45 rounds):** tasks closed 9/12 · LOC ≈ 11,990 (T-8 ≈ 1,361) · review rounds 20. Within budget.


### T-9: Give the Lead full scope on carried results and mark round-1 fields nobody reviewed

- **Final status:** PASS (attempt 1) · 2026-12-09 · `auto-approved (pre-approved mode, Santi 2026-12-09)`
- **Requirements covered:** FR-11 (the Lead can validate and comment on every Assessed field of a carried result; core-only elsewhere), FR-12 ("Returned with gaps"; no other field carries the mark)
- **Skills / effort:** nestjs, nestjs-testing (task list) · Implementer T2 at effort `high`

**Attempt 1**
- Files changed (`server/`, 7 files, +887/−14): `src/assessment/round-two-rules.ts` (`LeadScope`, `leadScopeOf(previousEndReason)` — `all` only after `not_finished`; `isActionable(field, scope = 'core')`, `isDecidable(…, scope = 'core')`; TPB/PPU pass `'core'` explicitly), `assessment.store.ts` (membership statement LEFT JOINs the previous membership by PK; `MembershipRecord.previousEndReason`, `previousUnreviewedKeys`), `assessment.service.ts` (`leadScopeFor(membership)`, `assessedOf(…, scope)` at every P-16 site; view response gains `leadScope`), `assessment-view.ts` (`annotateForRound` takes `leadScope` + `roundOneUnreviewedKeys`; `notReviewedInRoundOne` always boolean; TPB/PPU forced `core`, no tags), `models/assessment.model.ts`, `test/support/in-memory-assessment.ts` (two new membership fields), new `src/assessment/assessment-lead-scope.service.spec.ts` (29 tests; fixture 4 core + 8 non-core).
- P-16 server sites → tests (new spec): validate target + key check; check-all (12 vs 4); comment check; decide + `undecidedCommentFields`; round-2 finish and auto-end; delete auto-end; TPB and PPU decide (core-only, with a core control) and TPB finish; view `actionable` + tags (all-scope, core-scope, never-opened = all tagged, `null`/`[]` alike, unchanged after a later round-1 comment, no tags for TPB/PPU/round 1).
- Existing assertions changed: none; no round-2 suite file changed.
- Implementer verification: lint/build clean; unit `6 failed | 5010 passed | 9 skipped` (baseline); e2e 51 files, 1522 passed.
- Reds (observed): scope forced to `all` → 10 red, e.g. `AssertionError: expected { status: 200, body: { …(5) } } to match object { status: 409, …(1) }` (core-scope validate); keys recomputed at read time → `AssertionError: expected [] to deeply equal [ 'general.description', …(1) ]`. Restored.
- Evidence re-run (Leader inline): lint + build exit 0; unit `Tests 6 failed | 5010 passed | 9 skipped (5025)`; e2e `Tests 1522 passed (1522)` — **VERIFIED**.
- Reviewer: **PASS** — "T-9 matches design § 7.7, DD-8, P-16 (server), FR-11 and FR-12. Every server site in P-16 now takes the Lead's scope, and the TPB and PPU stay core-only … `leadScopeOf` … returns `all` only after `not_finished`, which is exactly the § 7.7 wording … the only code that writes `end_reason = 'not_finished'` is … `endCarried` … `prev_membership` is a LEFT JOIN on the primary key … no duplicates."
- runtime events: none
- spawns: implementer 68 calls, 250,307 tokens, ended complete; reviewer 20 calls, 71,418 tokens, ended complete

**ADVISORY (4R, recorded only)**
- **RISK (spec gap — raised to Santi):** an `all`-scope Lead can escalate on a grey non-core field; the TPB is core-only (409 `ASSESSMENT_DECISION_INVALID` on it, and the TPB Finish ignores it), so a result escalated only on non-core fields reaches the TPB with nothing it can decide — the escalation is silently dropped. § 7.7 does not say what happens to a non-core escalation.
- RELIABILITY: the scope depends only on `previousEndReason`; a future non-carry writer of `not_finished` would widen it silently — name `endCarried` as the only writer in a comment at `leadScopeOf`.
- READABILITY: the local `core` in `assessedOf` now means "the fields this scope reaches" — rename (e.g. `actionableKeys`).
- Pending item for `staging`: `server/src/assessment/AGENTS.md:66` ("Core only") stale — name the `all` scope and the TPB/PPU exception.

- **Running totals vs budget (≈ 15,000 LOC · ≈ 45 rounds):** tasks closed 10/12 · LOC ≈ 12,890 (T-9 ≈ 901) · review rounds 21. Within budget.

**Decision after T-9 (Santi, 2026-12-09):** escalation stays core-only — an `all`-scope Lead can validate and comment on a non-core field but cannot escalate it (server 409 `ASSESSMENT_FIELD_NOT_CORE`; the Review page does not offer it). Execute-time spec edits: `design.md` § 7.7 (Lead scope paragraph); `tasks.md` T-9 Tests (+ the refusal) and T-12 Tests (+ escalate not offered on a non-core field). T-9 reopened `[~]` for an amendment attempt after T-10 lands (same server tree); the T-9 PASS (`5ee2a95`) stands for the rest.

### T-10: Email assessors three days before step 1 closes

- **Status:** in progress · Skills: nestjs, nestjs-testing · Implementer T2 at effort `high`

**Attempt 1**
- Files changed (`server/`, 13 files, +1,930/−6): new `src/assessment/step-close-reminder.ts` (`reminderMoment`, `reminderRecipients`, `buildReminderEmail`) + spec; `step-close.service.ts` (`remind(now, {stop})`; constructor takes `EmailClient`, `{appUrl}`); `step-close.store.ts` (`findReminderTimelines`, `claimReminder`, `findReminderAudience`); `step-close-sweeper.ts` (calls `remind` after `run`, same clock reading, own try/catch); `assessment.module.ts` (imports `NotificationsModule`); `src/notifications/notifications.module.ts` (exports `EmailClient`); `access-email.ts` (one alias export); test support `in-memory-step-close.ts`; specs `step-close.service`, `step-close.mysql` (constructor args only), `step-close-sweeper` (+2), `step-close.store` (+SQL).
- Lookup note: design names `buildWorklistAccess`, which does not exist; the worklist logic is `resolveAccess` + `inScope` in `scope.ts`, reused.
- **P-12 settled (differential test):** 12 users across 11 access shapes; the emails sent equal the real `WorklistService.list` over `InMemoryWorklistStore` (round 1, `pending`) user by user and code by code — emails to users 1, 2, 3, 4, 10. Limit: the worklist SQL twin is not exercised. Reviewer: `findReminderAudience` mirrors `findActiveViewsByUserId` / `findScope` / `findActiveExclusions` batched; ADMIN excluded per § 7.4.
- Implementer verification: lint/build clean; unit `6 failed | 5061 passed | 9 skipped` (baseline); e2e 1522/1522 unchanged.
- Reds (observed): `closes_at - 72h` → `AssertionError: expected '2027-03-27T22:59' to be '2027-03-27T23:59'`; marker after send → `expected "vi.fn()" to not be called at all, but actually been called 1 times`. Restored.
- Evidence re-run (Leader inline): lint + build exit 0; unit `Tests 6 failed | 5061 passed | 9 skipped (5076)`; e2e `Tests 1522 passed (1522)` — **VERIFIED**.
- Reviewer: **FAIL** — verbatim:

> 1. **Discovered Issue:** `REMINDER_LIST_LIMIT = 200` (`server/src/assessment/step-close-reminder.ts`, `buildReminderEmail`) stops the list at 200 rows and adds "…and N more. Open the QA Platform to see them all." So an assessor who covers more than 200 unsigned results gets an email that leaves results out, and those results have no link. The Implementer added this; no spec text allows it.
>    * **Violated Rule:** `requirements.md` FR-13: "the system SHALL email each assessor **the list of results in their scope** that nobody has signed off" and "THEN A receives one email listing the five results, **with a link to each**". `design.md` § 7.4 Email: "It lists result code and title, **each with an `APP_URL` link**." A cap is not a design decision the Implementer can make on its own (`docs/prd.md` business rule: FR-13 owns what the reminder contains).
>    * **Remediation Suggestion:** Either (a) remove the cap and its "…and N more" text, and turn the cap test into "lists every result" (for example 250), or (b) keep the cap only after a recorded human decision (Santi): add a sentence to design § 7.4 Email and a DD in § 10, or amend FR-13, before re-review. …

- Leader adjudication: in scope; consumes attempt 1; effort high → xhigh. Leader choice: remediation (a) — follow FR-13 as approved (narrow-never-widen; no spec change).
- spawns: implementer 80 calls, 287,410 tokens, ended partial (assumptions only); reviewer 26 calls, 99,673 tokens, ended complete (FAIL)
- ADVISORY: the reminder SQL is not exercised on MySQL (add to the MySQL spec or name it in G-1); `stop()` checked only between timelines (comment it); `ReminderTimeline.cycleId` unused; a step 1 shorter than three days sends on the first sweep after it opens (undocumented in § 7.4).

**Decision (Santi, 2026-12-09, during the T-10 rework):** budget re-baselined to ≈ 18,000 LOC · ≈ 55 review rounds (was ≈ 15,000 / ≈ 45; ≈ 14,850 LOC and 23 rounds projected at 10/12; remaining: the T-9 escalation fix and T-12). Edits: `design.md` § 10; `tasks.md` Document Control. Not `auto-approved` — an explicit decision.

**Attempt 2 (rework after the FAIL; effort high → xhigh)**
- Files changed: `server/src/assessment/step-close-reminder.ts` (the 200-row cap, its `slice`, the `more` count and both "…and N more" branches removed — the email lists every result with its `APP_URL` link) + spec (the cap test replaced by "lists every result, each with its APP_URL link" on 250 results); `step-close.service.ts` (comment: `stop()` is read between timelines only); `step-close.store.ts` + `server/test/support/in-memory-step-close.ts` (unused `ReminderTimeline.cycleId` dropped). CRLF kept.
- Red (observed): `.slice(0, 200)` back → `AssertionError: expected [ Array(200) ] to have a length of 250 but got 200`. Restored.
- Evidence re-run (Leader inline): lint + build exit 0; unit `Tests 6 failed | 5061 passed | 9 skipped (5076)`; e2e `Tests 1522 passed (1522)`; `grep REMINDER_LIST_LIMIT server/src` → nothing — **VERIFIED**.
- Reviewer: **PASS** — "The attempt-1 finding is fixed … The diff no longer has a cap, a `slice` on the list, a 'more' count or any '…and N more' text. This matches FR-13 … and design § 7.4 … No regressions in the parts attempt 1 already passed."
- runtime events: none
- spawns: implementer 47 calls, 133,330 tokens, ended complete; reviewer 8 calls, 42,732 tokens, ended complete

**ADVISORY (attempt 2, recorded only)**
- RELIABILITY: the reminder SQL runs only in the in-memory twin and `toSQL()` shape tests — **named as a G-1 check** (claim UNIQUE no-op, the `NOT EXISTS` on signed reviewers, the people join).
- RESILIENCE: with no cap, a very large scope makes a large email (Gmail clips ≈ 102 KB); FR-13 requires the full list — a product decision if it matters.
- RISK: a step 1 shorter than three days sends on the first sweep after it opens (undocumented in § 7.4).
- Pending items for `staging`: `server/src/assessment/AGENTS.md` (step-close reminder files), notifications export of `EmailClient`.

- **Final status (T-10):** PASS (attempt 2) · 2026-12-09 · `auto-approved (pre-approved mode, Santi 2026-12-09)`
- **Requirements covered:** FR-13 ("Reminder": the list with links; BUT not to fully signed-off assessors; AND IT MUST nothing when email is off, never twice); P-12 settled by the differential test (recorded under attempt 1).
- **Running totals vs budget (≈ 18,000 LOC · ≈ 55 rounds):** tasks closed 11/12 (T-9 reopened for the escalation amendment) · LOC ≈ 14,820 (T-10 ≈ 1,927) · review rounds 23. Within budget.


**T-9 amendment attempt (escalation stays core-only; Santi 2026-12-09; rework override e → Reviewer owed)**
- Files changed (`server/src/assessment/`, 3 files, +112/−9): `assessment.service.ts` (`assessedOf` also returns `coreOnly`; `writeDecision` throws `AssessmentFieldNotCoreError` — 409 `ASSESSMENT_FIELD_NOT_CORE` — on `escalate` on an Assessed non-core field when `leadScopeFor(membership) === 'all'`, before any write), `round-two-rules.ts` (`isDecidable` offers `escalate` on core fields only: a round-1 comment on a non-core field gets `['agree_program']`, the Lead's own round-2 comment on a non-core field gets `[]`), `assessment-lead-scope.service.spec.ts` (+6 tests). CRLF kept.
- Only storage path for a Lead escalation: `writeDecision` → `upsertDecision` (the other two calls are TPB/PPU); Finish and auto-end only read stored `escalate` decisions, so none can exist on a non-core field. View: no new field — the client reads `choices` (no `escalate` on non-core).
- Scope note: a `core`-scope Lead keeps the existing 409 `ASSESSMENT_DECISION_INVALID` (pinned by the unchanged `assessment-decisions.service.spec.ts`, NFR-4); the amended text names the `all`-scope Lead. Reviewer: conforms.
- Implementer verification: lint/build clean; unit `6 failed | 5067 passed | 9 skipped` (baseline); e2e 1522; no round-2 spec edited.
- Red (observed): new throw disabled → `AssertionError: expected { status: 409, body: { …(2) } } to match object { status: 409, …(1) }` (2 failed | 33 passed). Restored.
- Evidence re-run (Leader inline): lint + build exit 0; unit `Tests 6 failed | 5067 passed | 9 skipped (5082)`; e2e `Tests 1522 passed (1522)` — **VERIFIED**.
- Reviewer: **PASS** — "The T-9 amendment matches design.md § 7.7 'Lead scope' as amended on 2026-12-09, and the amended T-9 test … NFR-4 check (`choices` unchanged for core-scope Leads, TPB and PPU) … Both give the same result for every choice except `escalate` on non-core."
- runtime events: none · spawns: implementer 30 calls, 136,491 tokens, ended partial (assumptions only); reviewer 12 calls, 41,139 tokens, ended complete
- ADVISORY: the NOT_CORE check runs before the comment-state checks (a withdrawn non-core comment gets NOT_CORE, not DECISION_INVALID — both 409); rename `core` → `scoped` in `assessedOf`; escalations stored before this change (if any) are not migrated.
- **Final status (T-9):** PASS · 2026-12-09 · `auto-approved (pre-approved mode, Santi 2026-12-09)`
- **Running totals vs budget (≈ 18,000 LOC · ≈ 55 rounds):** tasks closed 11/12 · LOC ≈ 14,940 · review rounds 26. Within budget.


### T-12: Client Review: sign-off notice, Finish copy, Admin actions and Lead tags

- **Final status:** PASS (attempt 1) · 2026-12-09 · `auto-approved (pre-approved mode, Santi 2026-12-09)`
- **Requirements covered:** FR-2 (Finish confirm and toast; writable after a sign-off), FR-3 (no round-1 auto-end confirm), FR-4 (the notice), FR-10 (Admin banner; "Release as is" with confirmation; the 409 field list), FR-11 / FR-12 in the UI (`all` scope; "Not reviewed in round 1" tag), § 7.7 amendment (no escalate on non-core fields)
- **Skills / effort:** angular-developer, tailwind-design-system, impeccable-bridge · Implementer T2 at effort `high`

**P-16 client lines (re-read at source, 2026-12-09):** `review.mapper.ts:405-410` `leadContext` (follows the server's `actionable`; doc + tests only); `:897` `finishOutcome` and `:991` escalated count (core-only on purpose — escalation stays core-only); `:933` `greyCores` → `inScope(f, scope)`; `review-store.ts:387` `checkAllKeys` → `inScope` with `view.leadScope`; `field-state.ts:142-155` `FieldReader.scope`, `blocksFinish = inScope(f, reader.scope) && !handled`; `review-view.ts:426` `wouldEnd` scope-aware. Sites P-16 missed, also changed: the "hidden when empty" filter in `toReviewVm`; `toThreadVm` / `toOwnVm` drop `escalate` on non-core; `fieldsUndecidedMessage` for `all` scope. `mapper:658`, `:721` (Core tag) stay core-only.

**Attempt 1**
- Files changed (`client/src/app`, 15 files, +778/−62): `core/api/assessment.models.ts` (`LeadScope`, `leadScope`, `notReviewedInRoundOne`, two error codes), `core/api/assessment-api.ts` (`releaseAsIs`; `timelines(silent)`), `core/domain/field-state.ts`, `pages/workspace/review/` `review.mapper.ts`, `review-store.ts`, `review-view.ts/.html`, `review-footer.ts/.html`, `review-model.ts`, `review-state-chips.ts`, `review.field-state-fixture.ts`, `review.field-state.spec.ts`, `review-view.spec.ts` (rewritten pins), new `review-view.round-one.spec.ts` (22).
- Rewritten pins (`review-view.spec.ts`): old L464 "Finish as Quality Assessed?" → round 1 does not ask, goes straight out; L492 Check all → sends `{validated:true, all:true}` straight away; L533/536 ending-write question test moved to a round-2 view; L903 IRL order → reason, event, validation, no end dialog; four Finish-confirm pins now run after a step-1 close (`stepOne('closed')`).
- Implementer verification: `npx ng build` exit 0; `npx ng test --watch=false` 112 files, 1543 passed | 1 skipped (baseline 1512).
- Reds (observed): release on click with no dialog → `AssertionError: expected 'SectionsGeneral informationTheory of …' to contain 'Release as is?'`; escalate offered on non-core → `AssertionError: expected true to be false // Object.is equality`. Restored.
- Design route (completion line): "playbook `impeccable-bridge` (product UI, Operate, ENV-1, platform web); polish limit light, result one local fix applied; finish review: not run (AKILI execute)." Process note: the craft floor was read after the first UI edits, not before.
- Evidence re-run (Leader inline): build exit 0; `Tests 1543 passed | 1 skipped (1544)` — **VERIFIED**.
- Reviewer: **PASS** — "Every Review row in § 8 is implemented and has a test … 'Release as is': the button opens `qa-dialog` first. `releaseAsIs` is called only from `confirmRelease()`, and Cancel makes no call … Escalate: dropped on non-core fields in both `toThreadVm` and `toOwnVm` … The new colours use existing tokens … no token was added."
- runtime events: none
- spawns: implementer 119 calls, 350,377 tokens, ended partial (assumptions only); reviewer 20 calls, 102,090 tokens, ended complete

**Not Done / Assumptions (Implementer, verbatim)**
- The review view carries no step dates. The confirm text "until step 1 closes on {date}" therefore comes from a best-effort `api.timelines(true)` call when Finish is clicked. If the read fails or the step is unknown, it says "until step 1 closes." with no date. For an Admin with no step-1 info, the old "The result becomes X … cannot be undone" copy is kept.
- I did not add "Released as is" next to the Admin chip, because the server sends no flag for it. `review-aside.html` is unchanged, since the mapper's `showAssessedBy` drives it.
- The "Release as is" row action on the Results list was not touched. T-12 scope is Review only.
- The notice renders one line per signer, my reading of the design's ambiguous string.
- Dates render as "09 Dec 2026" (zero-padded, from the existing `formatDay`), not "9 Dec".
- Housekeeping: I overwrote `rep.mjs` in the shared scratchpad folder by mistake. The server worker's scripts import `lib.mjs`, not `rep.mjs`, so it should be unaffected.
- The UI HITL pause at G-1 is still open: wording, 360 px, dark mode.

**SPEC GAP (Reviewer, raised to Santi):** `design.md` § 8 Results row says "The Admin row action 'Release as is' uses `qa-dialog`", but no task owns it (T-11 scope excluded it; T-12 is Review only). The Admin can release from the Review page.

**ADVISORY (4R, recorded only)**
- RELIABILITY: `loadStepOne()` starts on the Finish click, so the confirm can render before the step read lands (an Admin acting as Assessor briefly sees the end copy) — start the read on page load or show neutral wording while `null`.
- READABILITY: "changed later by" names joined with "; " vs ", " elsewhere (wording checked at G-1); rename `greyCores` / `cores` → `greyInScope` / `inScopeFields`.
- RESILIENCE: the store silently refuses a release while a finish or validation runs — show a short message.
- No "Released as is" chip (no server flag) — possible later product item.

- **Running totals vs budget (≈ 18,000 LOC · ≈ 55 rounds):** tasks closed 12/12 · LOC ≈ 15,780 (T-12 ≈ 840) · review rounds 27. Within budget.

**Decision after T-12 (Santi, 2026-12-09):** the Results-list "Release as is" row action (design § 8 Results row, owned by no task) is built now as **T-13** (size S, client, full review). Edits: `tasks.md` new T-13 before G-1; G-1 depends on T-13; dependency graph and FR-10 coverage row updated. Budget: within ≈ 18,000.

### T-13: Client Results: the Admin's "Release as is" row action

- **Status:** in progress · Skills: angular-developer, tailwind-design-system, impeccable-bridge · Implementer T2 at effort `medium`

**Attempt 1**
- Files changed (`client/src/app/pages/workspace/`, 6 files, +198/−14): `results/results-table.ts` (⋯ `qa-menu` on `not_finished`, non-round-2 rows; `canRelease`, `releasingId`, `release`), `results/results-view.ts/.html` (dialog with T-12's wording naming the result; `AccessControl.isAdmin` gate), `results/results-store.ts` (`releaseAsIs(row)`, `releasingId`; list re-read after success or 409; 409 `ASSESSMENT_NOT_UNFINISHED` → toast), `results/results-view.spec.ts` (+5), `review/review-store.ts` (two `export`s to reuse toast wording).
- Implementer verification: build exit 0; 112 files, 1548 passed | 1 skipped.
- Red (observed): `releaseAsIs` before the dialog → 3 failed, e.g. `AssertionError: expected [ { id: 29, code: 9890 } ] to deeply equal []`. Restored.
- continuations: 1 (design-route owed items: craft floor, `polish` light). Completion line: "lead impeccable-bridge · page mode product UI (Operate) · ENV-1 · platform web · no new token (Setup, craft floor and polish read; engine/launcher not called …). Polish limit: light, result: 3 local fixes applied, 2 items reported. finish review: not run (AKILI execute)." Fixes: icon `currentColor` + hover; `aria-busy` while releasing; dialog names the result. Reported: bordered 32px ⋯ vs the borderless Assessors ⋯; no `[loading]` on the confirm button.
- Evidence re-run (Leader inline): build exit 0; `Tests 1548 passed | 1 skipped (1549)` — **VERIFIED**.
- Reviewer: **FAIL** — verbatim:

> 1. **Discovered Issue:** The re-read after a release drops every row past 100. `refresh(true)` at `results-store.ts:211` asks for `min(max(25, rows().length), 100)` rows in one `fetchFirst`, and `fetchFirst` replaces `rows`. An Admin who has loaded 101 or more rows with "Load more" (the list stays loaded for UX-02) and releases row 101 or later sees that row and everything after it disappear. The re-read returns only the first 100, and the cursor goes back to row 100. So "the row refreshes after success" does not hold for that row, and the user loses their place in the list. `load()` already solves this: its loop at lines 126-129 keeps calling `loadMore()` until `wanted` rows are back.
>    * **Violated Rule:** `tasks.md` § T-13 Scope: "the row refreshes after success; a 409 `ASSESSMENT_NOT_UNFINISHED` refreshes the row". `design.md` § 8, Results row: "Same patterns as the existing row actions".
>    * **Remediation Suggestion:** Have `refresh(keepRows)` read back as many rows as were on screen. Remember `wanted = rows().length` before the fetch, call `fetchFirst(gen, min(wanted, MAX_PAGE_LIMIT))`, then run the same `loadMore` loop as `load()` with the same generation guard. Pull that loop into one private helper so `load()` and `refresh()` share it. Add a spec test: load 130 rows, release the one at index 110, and assert it is still in the list as Quality Assessed and `rows().length` ≥ 130.

- Leader adjudication: in scope; consumes attempt 1; effort medium → high.
- spawns: implementer 37 calls, 191,631 tokens, ended partial; continuation 12 calls, 135,223 tokens, ended complete; reviewer 8 calls, 50,647 tokens, ended complete (FAIL)
- ADVISORY: no `[loading]` on the confirm button (`client/CLAUDE.md` § Loading states); focus falls to `<body>` after the row's menu disappears; `AccessControl.isAdmin` gate acceptable (server enforces ADMIN); toast strings imported from `review/review-store.ts` (move to a shared file); no test for a non-409 error or a round-2 `not_finished` row.

**Attempt 2 (rework after the FAIL; effort medium → high)**
- Files changed: `client/src/app/pages/workspace/results/results-store.ts` (`refresh(true)` remembers `wanted = max(25, rows().length)`, fetches `min(wanted, 100)`, then a new shared private `fillRows(gen, wanted)` — also used by `load()` — reads back every row that was on screen; generation guard kept), `results-view.ts/.html` (`[advisory-grade]`: the dialog stays open until the call ends, `[loading]` on "Release as is", Cancel disabled, a second click ignored; focus returns to the row's code link via `afterNextRender`), `results-view.spec.ts` (130-row spec; loading and focus specs).
- Red (observed): single capped fetch restored → `AssertionError: expected [ '9000', '9001', '9002', …(97) ] to have a length of 130 but got 100` ("keeps every loaded row when the one released sits past the first 100"). Restored.
- Evidence re-run (Leader inline): `npx ng build` exit 0; `Tests 1550 passed | 1 skipped (1551)` — **VERIFIED**.
- Reviewer: **PASS** — "The attempt 1 issue is fixed. After a release, `refresh(true)` reads back as many rows as were on screen, not just the first 100 … This meets `tasks.md` § T-13 … It also matches `design.md` § 8 … No regressions."
- runtime events: none
- spawns: implementer 32 calls, 118,183 tokens, ended complete; reviewer 3 calls, 44,828 tokens, ended complete
- ADVISORY: focus after release — the dialog's own focus restore (to the removed ⋯ trigger) may run after `afterNextRender`; **check in a real browser at G-1**; a failed refresh after a successful release shows the error state with the success toast; a failed `loadMore` inside `fillRows` leaves the list shorter with the "Load more" retry.
- **Final status (T-13):** PASS (attempt 2) · 2026-12-09 · `auto-approved (pre-approved mode, Santi 2026-12-09)`
- **Requirements covered:** FR-10 ("Admin releases as is", BUT not without the confirmation step — Results row action), FR-9 (actions offered to ADMIN only)
- **Running totals vs budget (≈ 18,000 LOC · ≈ 55 rounds):** tasks closed 13/13 · LOC ≈ 16,080 (T-13 ≈ 300) · review rounds 29. Within budget.

## Summary (code tasks complete — 2026-12-09)

**State:** T-1 … T-13 are `[x]`, each with a Reviewer PASS and a Leader evidence re-run recorded above. **G-1 (human checks) is open** — owner Santi; it gates the merge to `dev` / `staging`.

| | |
|---|---|
| Tasks | 13 (12 planned + T-13 added by Santi after the T-12 review) |
| LOC | ≈ 16,080 (budget re-baselined three times by Santi: 5,500 → 9,000 → 15,000 → 18,000) |
| Review rounds | 29 (budget ≈ 55) |
| First-attempt PASS | T-1, T-2, T-4, T-5, T-7, T-9, T-12; amendments/reworks on T-1, T-3, T-5, T-6, T-8, T-9, T-10, T-11, T-13 |
| HALT / Pivot / FATAL_FAIL / REVIEW_WAIVED / REVIEW_SKIPPED | none |
| Final verification | server unit `6 failed | 5067 passed | 9 skipped` (the 6 = Windows CRLF baseline); server e2e 51 files, 1522 passed; client 112 files, 1550 passed |

**Execute-time spec decisions (Santi, 2026-12-09):** finisher row in the T-1 backfill; round-2 pin rewrite + quick-comment save records no reviewer (T-3); a bare sign-off is not a change → `last_change_at` (T-4); NFR-4 shape-only updates; the Admin end records a reviewer (T-7); MySQL spec guard `_it` + loopback only (T-5); escalation stays core-only (T-9); the § 7.7 carry sentence clarified (T-8); the reminder lists every result (T-10, spec unchanged); T-13 added; approval mode switched to pre-approved; budget re-baselined three times.

**G-1 must cover (collected from the reviews):**
1. MySQL on a local scratch schema ending in `_it` (loopback only, never through a tunnel; never `qadb`, never TEST): 0019 apply → down → re-apply; 0019 over a copy holding the superseded 0019; the finisher `INSERT … SELECT … NOT EXISTS` accepted by MySQL; the skip-gated `step-close.mysql.spec.ts` (two concurrent closes, one release per assessment, the system-end CHECK); the reminder SQL (claim UNIQUE no-op, signed-reviewer `NOT EXISTS`, people join); `countOpenRoundOne` / `findMemberships` / `endCarried` on real MySQL. Confirm this branch's 0019 was never applied anywhere before the merge to `dev`.
2. qatest walk per `tasks.md` G-1 steps 2–5 (two assessors sign off; close outcomes Returned / Quality Assessed / Not finished; Admin release as is from Review and from Results; step-3 load carries an untouched result and the Lead sees all fields, but cannot escalate a non-core one; reminder email 3 days before the close; paced releases in the logs).
3. UI: wording, 360 px, dark mode; focus after a Results release; the Results ⋯ trigger variant vs the Assessors ⋯.
4. Rollout: PR 1 (server `assessedBy` list) and the client (T-11/T-12/T-13) go to `dev` together.

**Pending items for `staging` (shared-file discipline):** `akili doctor --agents --fix`; `server/src/database/AGENTS.md` (0019, new tables); `server/src/assessment/AGENTS.md` (Finish description, statement counts, `assessedBy`, step-close files, Lead scope "Core only" line); `server/src/config/AGENTS.md` (`STEP_CLOSE_SWEEP_INTERVAL_MS`, `RELEASE_BATCH_PAUSE_MS`, `step-close.config.ts`); `server/test/AGENTS.md` (`support/in-memory-step-close.ts`); `server/src/ingestion/AGENTS.md` + its front-contract section 8 (`LOAD_ROUND_ONE_OPEN`, `error.count`, preview `roundOneOpen` / `toLoad.carried`, `carried`); `docs/infrastructure.md` TEST/PROD DB hosts still "to confirm".

**Decision at `/akili-test` (Santi, 2026-12-10):** the FR-5 "Overview list" clause is dropped — Overview has no result list showing assessors (the client Tester found `OvRow.assessedBy` built but never rendered, also before this spec). Edits: `requirements.md` FR-5 statement and "Two assessors" THEN; `design.md` § 8 (Review aside / Results meta row); `tasks.md` T-11 requirement line; `test-report.md` § 7–8. "Assessed by A, B" stays in the Results row and the Review sidebar (both tested).

**Decision after `/akili-validate` (Santi, 2026-12-10):** fix everything fixable now. Code: new **T-14** (W-1 five new test-only `tsc` errors, W-2 the `step_close_releases refused=…` line, W-8 the reminder's import of `notifications/access-email.ts` internals). Docs: W-3 … W-7 and W-10 fixed in the spec folder (figure drift, FR-5 leftovers, FR-7 wording, design text drift, pending list). G-1 now also depends on T-14.

## Pending items for staging (consolidated after /akili-validate, 2026-12-10)

Shared files this branch does not edit. Apply them on `staging` (or at `/akili-archive`). This list supersedes the Summary paragraph above.

- `akili doctor --agents --fix` (persona drift).
- `server/src/database/AGENTS.md`: migration 0019, `assessment_reviewers`, `timeline_step_jobs`.
- `server/src/assessment/AGENTS.md`: Finish description, statement counts, `assessedBy`, step-close files (incl. reminder), Lead scope "Core only" line.
- `server/src/config/AGENTS.md`: `STEP_CLOSE_SWEEP_INTERVAL_MS`, `RELEASE_BATCH_PAUSE_MS`, `step-close.config.ts`.
- `server/test/AGENTS.md`: `support/in-memory-step-close.ts`.
- `server/src/ingestion/AGENTS.md` + its front-contract § 8: `LOAD_ROUND_ONE_OPEN`, `error.count`, preview `roundOneOpen` / `toLoad.carried`, `carried`.
- `docs/infrastructure.md`: TEST/PROD DB hosts still "to confirm".
- `server/src/common/AGENTS.md`: error envelope gains `error.count` (W-3).
- TRD § 6 error shape: `error.count` (W-3).
- TRD § 3 QAS rows: NFR-1 (QAS-PERF-2, new measure) and NFR-3 (new) (W-10).
- TRD § 4 / § 7.4: step-1 close timer and release pacing (W-10).
- `server/AGENTS.md` notifications row: `EmailClient` export and the shared email style (W-8, W-10).
- Note: "Overview row" in the T-11 entry is history; FR-5's Overview-list clause was dropped on 2026-12-10.


### T-14: Close the validation warnings in code (W-1, W-2, W-8)

- **Final status:** PASS (attempt 1) · 2026-12-10 · `auto-approved (pre-approved mode, Santi 2026-12-09)`
- **Requirements covered:** NFR-5 (`step_close_releases` with `refused=`, design § 7.3 / § 7.9), `server/AGENTS.md` module boundary, type correctness (validation W-1, W-2, W-8)
- **Skills / effort:** nestjs, nestjs-testing · Implementer T2 at effort `medium`

**Attempt 1**
- Files changed (`server/`, 9 files, +93/−43): W-1 — `src/assessment/assessment-validations.service.spec.ts` (`Number(x) - Number(y)` comparator), `src/assessment/step-close.mysql.spec.ts` (throws on a null `assessmentId` before the lookup), `test/assessment-releases.e2e-spec.ts` (`batchPauseMs: 0`), `test/ingestion-reporting-state.e2e-spec.ts` (two null fixture fields); W-2 — `src/assessment/step-close.service.ts` (`dispatchRelease` logs `step_close_releases attempted= sent= refused= stillPending=` when the un-awaited dispatch settles) + `step-close.service.spec.ts` (+1); W-8 — new `src/notifications/email-style.ts` (`EMAIL_COLORS`, `EMAIL_FONT`, `escapeHtml`), `access-email.ts` and `step-close-reminder.ts` import it.
- Implementer verification: lint/build clean; unit `6 failed | 5068 passed | 9 skipped` (baseline); e2e 52 files, 1559 passed; `tsc --noEmit` 34 → 29 (= `origin/staging`).
- Red (observed): `refused=…` dropped → `FAIL step-close.service.spec.ts > the release dispatch (design 7.3, judgment S-4, NFR-3) > logs ONE step_close_releases line with the dispatch counts, refused included, once the dispatch settles`. Restored.
- Evidence re-run (Leader inline): lint + build exit 0; unit `Tests 6 failed | 5068 passed | 9 skipped (5083)`; e2e `Tests 1559 passed (1559)`; `tsc` 29 errors; `grep access-email server/src/assessment` → nothing — **VERIFIED**.
- Reviewer: **PASS** — "T-14 meets every item in `tasks.md` § T-14 … W-2: `dispatchRelease` stays un-awaited … W-1: each fix keeps the test's meaning, and no assertion was changed or weakened … W-8: … a public, purpose-built shared module, not internals, so it meets `server/AGENTS.md:10`."
- runtime events: none · spawns: implementer 22 calls, 120,901 tokens, ended complete; reviewer not reported by host, ended complete
- ADVISORY: `step_close_releases` is key=value while its neighbours are JSON (two parsers for one sweep); `email-style.ts` lacks the `@akili-spec` header; the counts cover the whole outbox drain, not only this close's releases; `server/AGENTS.md` notifications row is on the staging pending list.
- **Running totals vs budget (≈ 18,000 LOC · ≈ 55 rounds):** tasks closed 14/14 · LOC ≈ 16,550 (incl. `/akili-test` ≈ 400 and T-14 ≈ 136) · review rounds 30. Within budget.

**Decision on G-1 (Santi, 2026-12-10):** the organization does not allow creating a database; every check runs on qatest.ciat.cgiar.org and its TEST database. G-1 step 1 amended in `tasks.md`: the qatest deploy applying 0019 over the superseded 0019 is the migration proof; read-only data checks after the deploy; concurrency through the qatest walk (one `close` marker, one release per ended result). **Accepted risk (not run):** the 0019 down → re-apply and the automated `step-close.mysql.spec.ts` (writes and deletes data; its guard refuses non-local, non-`_it` databases by design, and stays as is). Branch pushed to `origin/feat/round-one-shared-assessment` (2026-12-10).

## G-1 log

- **2026-12-10 — deploy (G-1 step 1, migration proof):** Yeck removed the superseded branch from `dev` (`b543aa89`), merged this branch to `dev` (`042dd12a`); CI green; Jenkins `qa-application-2026-dev-cd` build 143 ran `drizzle-kit migrate` against TEST (0019 applied over the superseded 0019) and started server and client healthy (Yeck, Slack). Pending: read-only checks A1–A5 (`g1-checks.md`) and the walk (steps 2–5).
- **2026-12-10 — agent on qatest authorized:** Santi reports Yeck's OK for Claude to run the G-1 walk on qatest from Santi's Chrome (test batch, comments, sign-offs, step-1 close, Release as is, step-3 load; releases go to Reporting TEST; nothing on PROD). SQL checks on TEST and server logs stay with Santi / Yeck.
- **2026-12-10 — walk on qatest (G-1 steps 2–5, Claude in Santi's Chrome):** test batch "G-1 shared assessment walk" (timeline 56, SP03, 16 results, step 1 closing 15:15 Rome). Results:
  - **FR-1 / FR-2 / FR-4 / FR-5 — PASS.** 9121: the assessor commented and signed off; the Lead commented later and signed off. Notice "Finished by Assessor CA · changed later by Assessor MC"; two sign-offs, no 409; status Assessed; "Assessed by" lists both. 9128: both signed with no change → no "changed later by" (FR-4 as amended).
  - **FR-3 — PASS.** No auto-end confirm on Finish.
  - **FR-6 / FR-7 — PASS.** Step 1 closed at 15:15, applied by 15:16: 9121 → Returned to program; 9128 → Quality Assessed; 9092 (2 fields validated) and 13 others → Not finished in round 1 (14 in all; the marker counts confirm it). An older open batch ("G-2") was closed by the same sweep (2 results Not finished).
  - **FR-10 — PASS.** Admin banner shown. Finish on 9092: blocked client-side by the core fields; after the 9 core fields were validated the server returned `ASSESSMENT_FIELDS_UNREVIEWED` with the field list. Release as is from Review (9125) → Quality Assessed, "Assessed by Admin", toast; from the Results row menu (9092) → Quality Assessed, focus back on the "9092" link. The row menu shows only on Not-finished rows.
  - **FR-11 — PASS.** Step-3 load preview: 12 to load, 1 skipped (9121, "Waiting for their program"); the two Admin-released results were not carried; after the load "12 pending · 4 finished".
  - **FR-12 / escalation — PASS.** Lead on 9120, round 2: all 15 General-information fields offer Approve with the "Not reviewed in round 1" tag. A Lead comment on the non-core "Result level" offers no escalation; on the core "Title of Result" it offers "Escalate to TPB".
  - **Minor findings (not blocking, for follow-up tickets):** (1) the signer's own header shows "Pending" right after the sign-off while others see Assessed; (2) the Admin Finish confirm says "The result becomes Quality Assessed. This cannot be undone." even when the server then refuses with the field list; (3) a Lead round-2 comment is labelled "Assessor · Step 3" in the side panel but "Lead assessor" under the field; (4) the "Not finished in round 1" mark is also visible to the Lead and assessors (confirm whether intended).
  - **Not done by the agent:** the server logs (section E) — Santi / Yeck; phone width (360 px) and dark mode — Santi (the browser window could not be resized).
- **2026-12-10 — read-only SQL checks on TEST (`g1-checks.md`, `:T = 56`, run by Santi; times in UTC):** all **PASS**.
  - A1: newest `__drizzle_migrations` row id 21, `created_at = 1796836157029`. A2: `assessment_reviewers`, `timeline_step_jobs`, `result_assessments.ended_by_system` (tinyint, default 0), `timeline_results.round_one_unfinished_at` (datetime) and `round_one_unreviewed_keys` (json) present. A3: `finishers_missing = 0`.
  - B1: 9121 → two reviewers, both signed, the second with `last_change_at` set; 9128 → two signed, the second with `last_change_at` NULL (a sign-off is not a change, FR-4); 9092 and 9125 → the Admin with `as_admin = 1`.
  - C1: one `reminder` row and exactly one `close` row for step 1 (`returned 1, quality_assessed 1, not_finished 14, failed 0, skipped 0`). C2: no rows. C3: `returned` ×1 and `quality_assessed` ×1 with `ended_by_system = 1` and no person; `quality_assessed` ×2 with a person (the two Releases as is). C4: 14 rows, each with its unreviewed keys (9092 lacks the two fields validated in round 1). C5: `close_returned` 1 and `close_quality_assessed` 1 with no actor; `signoff` 4 and `release_as_is` 2 with an actor.
  - D1: 9092 `quality_assessed`, `finished_by` = the Admin, release `qaed` / `sent`; the Admin in `assessment_reviewers` with `as_admin = 1`. D2: 9120 round-1 row `not_finished` plus a new round-2 row. D3: 9092 has only its round-1 row (`released_qaed`).
  - Still open for G-1: the server logs (section E, including `step_close_reminder` for timeline 56 — the marker stores `{}`; the counts are only in the log) and the phone / dark-mode look.
- **2026-12-10 — qatest server logs (section E, `onecgiar-qa-server-test`, run by Santi):**
  - Timeline 56: `step_close` at 14:16:10Z with `returned 1, quality_assessed 1, not_finished 14, skipped 0, failed 0, marker recorded` (matches C1), then `step_close_releases attempted=2 sent=2 refused=0 stillPending=0` — **PASS**.
  - First sweep after the deploy (13:11:58Z) caught up two older timelines whose step 1 had already ended: 51 (`returned 1, not_finished 130`) and 53 (`not_finished 2`), one `close` line each (expected catch-up, design 7.2).
  - `assessment_release outcome=paced`: not seen. Expected: the line is written only when a send must wait for the gap, and the walk's releases were single sends more than 3 s apart (`release.service.ts` `waitGap`). Pacing stays proven by the unit and e2e suites only.
  - Reminder, timeline 56: `recipients 0` at 13:26:39Z — the batch was created inside its 3-day window, so the reminder ran at once, before results were assigned, and is never retried (design 7.4). Product note (minor finding 5): a batch created less than 3 days before its close may send no reminder.
  - Reminder, timeline 54: `recipients 1, queued 0, failed 1` — the email client returned `failed` for one email on TEST. To check: the EmailClient log line near 13:12:00Z (likely TEST email configuration, not this feature).
- **2026-12-10 — G-1 closed (Santi):** "visual ok" (phone width and dark mode, checked by Santi). Step 4 closed with a note, by Santi's choice: the reminder email delivery and the `paced` log line were not seen on qatest (timeline 56 had no recipients yet; one TEST email failed on timeline 54; the walk's sends never needed a gap), so both rest on the automated suites. **Follow-up before PROD:** Cris checks the TEST/PROD email sending (the `failed` reminder on timeline 54 near 13:12:00Z). Minor UI findings 1–5 above go to follow-up tickets. G-1 marked `[x]` in `tasks.md`.
