# Record an acting Admin's AI usage under its own role code — Execution Log

## Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-usage-admin-role-code` |
| Branch / worktree | `fix/ai-usage-admin-role-code` · `D:\PRMS\onecgiar_qa-ai-usage` |
| Approval Mode | gated |
| Leader | Claude Opus 5.5 (`/akili-execute`), for Santi |
| Started | 2026-12-07 |

**Persona drift (2026-12-07, `akili doctor --agents`, akili-specs v2.47.0):** `leader.md` (`primary-instructions`, `test-harness`), `reviewer.md` (`audit-checklist`) and `tester.md` (`context-alignment`, `prove-behavior`) are OUTDATED; `implementer.md` is current. Not fixed here because `.agents/` is a shared file (Shared-File Write Discipline). This follows Santi's standing choice in earlier specs (`changes/review-open-in-reporting`, `escalation/round-2-live-result-list`). **Pending:** `akili doctor --agents --fix` on `staging`.

## Task Execution History

### T-1: Label the acting Admin's usage, widen the once-key, count keys once (server) — PASS

- **Date:** 2026-12-07
- **Attempts:** 1
- **Skills / effort:** nestjs-data, nestjs-testing, tdd (as the task lists them) · effort `high`, raised from the `medium` default because the task has a same-name unique-key swap and a SQL query reshape · Implementer on T2 (wrapper `akili-implementer`).

#### Attempt 1

- **Files changed:**
  - `server/src/database/drizzle/schema/ai-suggestion-usage.ts`
  - `server/drizzle/0018_ai_usage_role_key.sql` (new)
  - `server/drizzle/rollback/0018_ai_usage_role_key.down.sql` (new)
  - `server/drizzle/meta/_journal.json`
  - `server/drizzle/meta/0018_snapshot.json` (new)
  - `server/src/assessment/ai-suggestions.service.ts`
  - `server/src/assessment/ai-usage.store.ts`
  - `server/test/support/in-memory-ai-usage.ts`
  - `server/src/assessment/ai-suggestions.controller.ts`
  - `docs/qa-context.md`
  - `server/src/assessment/AGENTS.md`
  - `server/src/database/AGENTS.md`
  - `server/test/ai-suggestions.e2e-spec.ts`
  - `server/src/assessment/ai-usage.store.spec.ts`
  - `server/src/database/drizzle/schema/schema.spec.ts`
- **P-10 (what drizzle-kit emitted):** `pnpm db:generate --name ai_usage_role_key` produced two statements:
  ```
  ALTER TABLE `ai_suggestion_usage` DROP INDEX `uq_ai_usage_once`;--> statement-breakpoint
  ALTER TABLE `ai_suggestion_usage` ADD CONSTRAINT `uq_ai_usage_once` UNIQUE(`suggestion_id`,`timeline_result_id`,`step_position`,`dedupe_action`,`role_code`);
  ```
  It was hand-edited into one `ALTER … DROP INDEX …, ADD CONSTRAINT … UNIQUE(…, role_code)`. The journal records `idx 18`, tag `0018_ai_usage_role_key`. P-10 is confirmed.
- **Pre-fix reds** (tests written first and run against unchanged code; e2e had 9 failures and 45 passes):
  - Acting `validated_above_ai` case: `AssertionError: expected [ { …(12) } ] to deeply equal [ ObjectContaining{…} ]`.
  - Acting `shown` / `copied` / `comment_saved`: `expected [ [ 'shown', 'ASSESSOR' ], …(2) ] to deeply equal [ …(3) ]`.
  - Admin `shown` then Assessor `shown`: `expected [ [ 'shown', 'ASSESSOR' ] ] to deeply equal [ …(2) ]`.
  - Assessor then Admin `validated_above_ai`: `expected [ Array(1) ] to deeply equal [ Array(2) ]`.
  - FR-11 pair cases: `expected [ { …(11) } ] to have a length of 2 but got 1` and `expected [ { …(12) } ] to have a length of 2 but got 1`.
  - FR-11 differing levels: `expected [ [ 'ADMIN_AS_ASSESSOR', 3 ] ] to deeply equal [ [ 'ADMIN_AS_ASSESSOR', 3 ], …(1) ]`.
  - Acting Lead on round 2: `expected [ { …(9) } ] to deeply equal [ ObjectContaining{…} ]`.
  - `ai-usage.store.spec.ts`: `expected 'select `ai_suggestion_usage`.`field_k…' to match /group by `ai_suggestion_usage`.`sugge…/`.
  - `schema.spec.ts`: `expected [ '0000_silent_risque.sql', …(17) ] to have a length of 19 but got 18`, `ENOENT … 0018_ai_usage_role_key.sql`, `ENOENT … 0018_ai_usage_role_key.down.sql`, and `expected [ 'suggestion_id', …(3) ] to deeply equal [ 'suggestion_id', …(4) ]`.
  - Three cases are regression guards and pass before the fix by design: the TPB `copiedByReviewer` case, the non-Admin header case, and the plain-Admin 403 case.
- **Falsifiers** (each applied to the post-change code, observed red, then reverted):
  1. With the `actsAsAdmin` branch removed, 8 tests failed. Example: `AssertionError: expected [ { …(12) } ] to deeply equal [ ObjectContaining{…} ]`; the round-2 Lead case failed with `expected [ { …(9) } ] …`.
  2. With every caller labelled `ADMIN_AS_*`, 7 tests failed. The non-Admin header case failed with `AssertionError: expected [ 'ADMIN_AS_ASSESSOR' ] to deeply equal [ 'ASSESSOR' ]`. This red was observed in T-1 (greenfield).
  3. With `roleCode` dropped from the fake's dedupe, 5 tests failed. Examples: `expected [ [ 'shown', 'ADMIN_AS_ASSESSOR' ] ] to deeply equal [ …(2) ]` and `expected [ { …(11) } ] to have a length of 2 but got 1`.
  4. With per-row counting restored in the fake, 2 tests failed: `expected [ { …(4) } ] to deeply equal [ { …(4) } ]` with diff `- "withoutReason": 1` / `+ "withoutReason": 2`. This is the same "counted twice" red as the planned `expected 2 to be 1`, in `toEqual` form.
  5. With the up migration written as two statements, the `0018` schema-spec up case failed on the exact-text `toBe`, with `;--> statement-breakpoint` in the received value. This red was observed in T-1 (greenfield).
- **Implementer verification** (Node v20.20.2):
  - build: ok
  - lint: exit 0
  - `pnpm test`: 4697 passed, 6 failed, 6 skipped. The 6 failures are only the known Windows ones: `ai-contract.spec.ts` (1) and `no-qa-tokens.spec.ts` (5).
  - targeted e2e: 3 files, 81/81
  - full e2e: 49 files, 1488/1488
  - docs gate: no match
- **Evidence re-run (Leader, inline, non-author): VERIFIED.** Same commands, same results:
  - `BUILD_OK`
  - lint exit 0
  - unit: Test Files 2 failed | 140 passed | 1 skipped; the only failures are in `ai-contract.spec.ts` and `no-qa-tokens.spec.ts`
  - targeted e2e: 3 files, 81 passed
  - full e2e: 49 files, 1488 passed
  - docs gate grep: exit 1 (no match)
- **Reviewer verdict:** PASS (`akili-reviewer`, checklist lens, effort high). Every scope item (1-5), FR-1..3, NFR-1..4, design §5 and DD-1..DD-4 were checked against the diff. No file listed under "Not touched" was changed. The reds fail on behavioural assertions. The extra Swagger wording ("once per result, step and role code") is accurate and does not change NFR-1. The differing-level fixture, seeded through `record()`, is an FR-3 count case, not a slot test, so the disqualifier does not apply.
- **Runtime events:** none.
- **Spawns:**
  - Implementer: 79 calls, 189,565 tokens, ended complete.
  - Reviewer: 16 calls, 76,625 tokens, ended complete.

#### ADVISORY (4R, from the Reviewer; does not gate)

- **RISK:** P-12 / R-3. `feat/round-one-second-assessment` already has a committed `0018`. Whichever branch reaches `staging` second must renumber to `0019`. That means regenerating the snapshot and journal, and updating in `schema.spec.ts` the file names, the count of 19 and the `0018` describe, plus the `0018` note in `server/src/database/AGENTS.md`.
- **RISK:** P-16 and the `buildMissingReasons` SQL have never run on MySQL; they are checked by text only. In G-1, also call `GET /ai-suggestions/analysis/missing-reasons` once on qatest.
- **READABILITY:** the schema comment at `ai-suggestion-usage.ts:42-44` still says once per "(suggestion, membership, step)". The note added below it corrects this.
- **RELIABILITY:** the differing-`reportedLevel` test proves "any row qualifies" but not per-key counting, so its title overclaims slightly. Per-key counting is proven by the two-`shown` case (falsifier 4).
- **RELIABILITY:** requirements §8 names `marksFor` with an Admin + reviewer pair. No pair test exists; the TPB case covers an Admin `copied` row alone. The risk is low because of DD-4's boolean fold.

#### Not Done / Assumptions (Implementer, verbatim summary)

- New MySQL and the single-`ALTER` atomicity (P-16) are not run here, because no MySQL is available. G-1 covers it with `SELECT VERSION()` and `SHOW INDEX`. This is an assumption already planned in the spec (requirements §8 "No automated MySQL run in CI — substitute: … G-1"), not owed work, so no continuation was spawned.
- The outer SELECT renders unqualified column names, because it reads from one derived table; the store spec pins that exact text.
- `prettier --check` warns on `ai-suggestions.controller.ts`, which has CRLF line endings. The edit is one string, lint passes, and it is not confirmed whether the warning predates the change.

#### Requirements covered

- FR-1 (scenarios 1-3)
- FR-2 (scenarios 1-3)
- FR-3 (scenarios 1-2)
- NFR-1..4. NFR-2's MySQL behaviour is pending G-1.

#### Decisions made

- Effort raised to `high` (reason above).
- The Swagger "once per result and step" → "once per result, step and role code" change goes beyond the named wording. The Reviewer judged it accurate, and it is kept.
- No spec edits during execution.

#### Budget (design § 12) — tripwire

| Measure | Budget | Actual |
|---|---|---|
| Tasks | 1 + G-1 | 1 |
| Production | ~20 | ~37 (service 7, store 24, schema 4, controller 1, plus a 1-line SQL body) |
| SQL | ~15 | 30 (up 1 + down 29) |
| Docs | ~10 | 3 |
| Test | ~170 | ~281 (e2e 169, schema spec 78, store spec 14, fake 20) |
| Total | ~215 | ~350 (excluding drizzle meta) |
| Review rounds | 1 (+1) | 1 |

**LOC exceeds the budget by about 1.6×.** The causes are a down-script header in the style of `0008` (29 lines against ~15 for the SQL) and test fixtures. The `0018` describe is 78 lines against the ~15 planned, and the e2e is 169 lines against ~105. This is escalated to Santi at the gate, not auto-approved.

**Budget decision (2026-12-07):** Santi accepted the overrun and asked to push and merge to `dev` for G-1.

### G-1: HITL on qatest — PASS

- **Date:** 2026-12-07 · **Checked by:** Santi (DB and the Admin account), with the Leader driving the Assessor account through Claude in Chrome.
- **Deploy:** the branch was merged to `dev` (`e6eab1d`). The conflict in `server/src/assessment/worklist.service.ts` was resolved to the `staging` version, because `dev` held v1 and `staging` held v2 of the worklist fix and only comments and a duplicate import differed. On the merged tree: build ok, lint exit 0, schema/store/worklist unit 339/339, and ai-suggestions/admin-acting/worklist e2e 96/96. The `qa-dev-cicd` pipeline applied `0018`; Santi did not apply it by hand. The tasks.md text "Santi applies 0018" was corrected to match.
- **Step 1:** `SELECT VERSION()` returned `8.0.46-0ubuntu0.22.04.5`. `SHOW INDEX` shows that `uq_ai_usage_once` is unique (`Non_unique = 0`) and has 5 columns in order (`suggestion_id`, `timeline_result_id`, `step_position`, `dedupe_action`, `role_code`). This settles P-16.
- **Steps 2-3** (timeline 54, result 10208, suggestion `bc8570e9…`, `general.result_type`, step 1): rows 69 `shown ASSESSOR` and 76 `shown ADMIN_AS_ASSESSOR`, so both are stored. Also observed on timeline 53 / 10206: row 73 `shown ADMIN_AS_ASSESSOR`. The Assessor's `shown` POST (`204`, from the Leader) stored no new row, because pre-fix row 69 (written by an Admin before the deploy, labelled `ASSESSOR`) already held that slot. This is expected and is FR-2's repeat no-op.
- **Step 4** (10208, IRL `innovation_dev.readiness_level`, Prototype vs AI level 5): the Admin acting as Assessor undid and re-approved, then saved the reason. The field is Validated and rows 79 `shown ADMIN_AS_ASSESSOR` and 80 `validated_above_ai ADMIN_AS_ASSESSOR` sit next to pre-fix rows 67/68 `ASSESSOR`. 10209 (IUL) could not be used for the reason, because its AI says "Suggestion not available" and the field was already Validated; it has row 77 `shown ADMIN_AS_ASSESSOR` only.
- **Pre-fix rows:** rows 67, 68, 69 and 75 are labelled `ASSESSOR`. Rows 67-69 come from the Admin before the deploy, and the `ADMIN_AS_*` label does not apply to rows stored before the fix (non-goal).
- **Not checked:** `GET /ai-suggestions/analysis/missing-reasons` on qatest (a Reviewer advisory, not a G-1 step).
- **Result:** PASS. All four steps hold.

## Summary

All tasks are complete: T-1 PASS on attempt 1 and G-1 PASS on qatest. FR-1..3 and NFR-1..4 are covered. **Pending:**
- merge to `staging` with Yeck's OK;
- whichever of this branch and `feat/round-one-second-assessment` reaches `staging` second renumbers its `0018` to `0019`;
- `akili doctor --agents --fix` on `staging`;
- `/akili-archive`.
