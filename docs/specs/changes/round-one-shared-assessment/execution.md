# Shared round-1 assessment — Execution Log

## Document Control

| Field | Value |
|---|---|
| Spec path | docs/specs/changes/round-one-shared-assessment |
| Branch | `feat/round-one-shared-assessment` (from `origin/staging` `dba9f8b`) |
| Approval mode | gated (proposal Document Control) |
| Leader | Claude Code, `claude-opus-5-5` (T1) |
| Implementer / Reviewer | `.claude/agents/akili-implementer.md` (T2) / `akili-reviewer.md` (T3) wrappers |
| Budget tripwire (design § 10) | 12 tasks · ≈ 5,500 LOC · ≈ 24 review rounds |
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
- spawns: implementer 70 calls, 165,808 tokens, ended partial (assumptions only); reviewer not reported by host at write time, ended complete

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
