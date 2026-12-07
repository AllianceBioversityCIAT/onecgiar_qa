# Record an acting Admin's AI usage under its own role code — Design

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-usage-admin-role-code` |
| Status | Draft — judgment APPROVED 2026-12-07 (2 rounds, `judgment.md`); awaiting Santi's approval |
| Depth | Lite · Bug Mode |
| Requirements | `requirements.md` (FR-1..3, NFR-1..4) |
| Base commit | `e83642b` on `fix/ai-usage-admin-role-code` (from `origin/staging`) |
| Stack skills | NestJS → `nestjs`, `nestjs-data`, `nestjs-testing` |
| Backend route | Lead `nestjs-data` (a unique key and a read query change; one service line) |
| Last updated | 2026-12-07 |

## 2. Executive Summary

Three small server changes. `record` labels an acting Admin's row `ADMIN_AS_<role>`; migration `0018` adds `role_code` to the once-per key (`uq_ai_usage_once`); `missingReasons` counts each (suggestion, result, step) once, so two rows for one suggestion do not double it. The in-memory store used by the e2e suites follows the same key and the same counting.

## 3. Architecture Overview

| Step | Where | Change |
|---|---|---|
| 1 | `server/src/assessment/ai-suggestions.service.ts` (`record`, usage `base`) | Role code = `ADMIN_AS_` + acted role when the access row is `byAdmin` (`actsAsAdmin`, `scope.ts:167`); otherwise unchanged |
| 2 | `server/src/database/drizzle/schema/ai-suggestion-usage.ts` + `server/drizzle/0018_*.sql` + `server/drizzle/rollback/0018_*.down.sql` | `uq_ai_usage_once` becomes (suggestion_id, timeline_result_id, step_position, dedupe_action, role_code), swapped in **one** `ALTER TABLE` statement each way (F-1) |
| 3 | `server/src/assessment/ai-usage.store.ts` (`buildMissingReasons`) | Count each (suggestion, result, step) key once — an inner query grouped by key, an outer count per field and prompt version — not each `shown` row |
| 4 | `server/test/support/in-memory-ai-usage.ts` (`record`, `missingReasons`) | Same key (adds role code) and same distinct counting |
| 5 | Docs | `docs/qa-context.md` (2026-12-07 decision corrected), `server/src/assessment/AGENTS.md` header row, `server/src/database/AGENTS.md` (`0018` note), `record` Swagger description |

## 4. Extended Directory Structure

New: `server/drizzle/0018_ai_usage_role_key.sql`, `server/drizzle/rollback/0018_ai_usage_role_key.down.sql`, drizzle-kit `meta` snapshot + journal entry. Tests change in `server/test/ai-suggestions.e2e-spec.ts`, `server/src/assessment/ai-usage.store.spec.ts`, `server/src/database/drizzle/schema/schema.spec.ts`.

## 5. Data Model

- `role_code` (`varchar(32)`, unchanged) gains two values: `ADMIN_AS_ASSESSOR` (17 chars), `ADMIN_AS_LEAD_ASSESSOR` (22 chars).
- `uq_ai_usage_once` keeps its name, so the old key must go before the new one exists. Up is **one** statement: `ALTER TABLE ai_suggestion_usage` dropping the index and adding the wider unique constraint in the same `ALTER` — InnoDB applies it as one operation, so there is never a moment without a once-key, and a failure leaves the old key (F-1, P-11). Every existing row is unique under the wider key, so the add cannot fail on data. `comment_saved` keeps `dedupe_action` NULL (once per comment through `uq_ai_usage_comment`, unchanged).
- Rollback (`0018…down.sql`): the mirror single `ALTER` restoring the narrower key. Its header carries a pre-check `SELECT` listing every (suggestion, result, step, dedupe_action) held by more than one role code, **restricted to `dedupe_action IS NOT NULL`** — `comment_saved` rows (NULL) never collide in a unique index, and a `GROUP BY` would otherwise list them and send the operator to delete legitimate comment rows (R-A1 / R-B1); the operator deletes only the listed `ADMIN_AS_*` duplicates. If they remain, the single `ALTER` fails on the duplicate and the wider key stays — the down script refuses by construction, never half-applies. Not run by `drizzle-kit migrate`.
- Rows stored before the fix keep their role code (non-goal).

## 6. API Design

No change to routes, bodies or status codes (NFR-1). The `record` Swagger description replaces "recorded as that role" with "recorded as `ADMIN_AS_<role>`".

## 7. Backend Module Design

- **DD-1 — Label in `record`, not in `aiAudienceOf`.** The audience decides *who may write* (unchanged since `ai-events-acting-admin`); the label is *what is stored*. `record` already has `context.access`; it applies `actsAsAdmin` (the helper the assessment service uses for `finished_as_admin` / `acted_as_admin`, `assessment.service.ts:1035, 1360`). Rejected: a new `admin` flag on the `reviewer` audience — widens a type four callers read for one write.
- **DD-2 — `role_code` joins the unique key (Option B).** Keeps one row per role and frees the real reviewer's slot (FR-2). Rejected A (label only — the first writer still wins) and C (an `acted_as_admin` column — reverses the decision taken 2026-12-07). Deploy order is free: code before the migration still labels rows and an Admin/reviewer pair collides as today (204 no-op, no error); the migration after it frees the slot. Migration number: `0018` here; `feat/round-one-second-assessment` already has a committed `0018`, not yet merged (P-12) — whichever branch reaches `staging` second renumbers to `0019` and regenerates its snapshot and journal entry.
- **DD-3 — `missingReasons` counts keys, not rows.** Today it sums one per `shown` row left-joined to every `validated_above_ai` row of the same key (`ai-usage.store.ts` `buildMissingReasons`); with an Admin and a reviewer row both would count, and a key with two reasons would count twice. (This refutes proposal R-3, which assumed `EXISTS`.) New shape: an inner query groups the qualifying `shown` rows by (suggestion, result, step, field, prompt version) and marks whether any `validated_above_ai` row exists for the key; the outer query counts keys per field and prompt version into "with reason" / "without reason". The outer SELECT keeps no membership column, so the existing pin `ai-usage.store.spec.ts:35-36` still holds (P-14). Rules: a key qualifies when **any** of its `shown` rows passes the 2+ filter — an Admin row and a reviewer row may carry different `reportedLevel`s if the snapshot changed between them (P-13); a key is "with reason" when any `validated_above_ai` row exists for it, whoever wrote it. Same result as today on existing data, where each key has at most one row per action (P-6). The in-memory store mirrors both rules (P-7).
- **DD-4 — `marksFor` unchanged.** It folds rows into a boolean `copied` and the newest `edited` per suggestion (`ai-usage.store.ts` `marksFor`), so a second row cannot double a mark; an acting Admin's `copied` still lights "copied by reviewer" (OQ-1 → yes).

## 8. Frontend / UX Component Architecture

None — server only.

## 9. Shared Contracts

None changed. `role_code` is not exposed by any route.

## 10. Design Decisions — reversion challenge (Step 2.3)

DD-1 changes a value the archived spec delivered (acting Admin stored as `ASSESSOR`). *What does it break?* Readers: none filter by `role_code` (P-4); e2e cases that assert `roleCode: 'ASSESSOR'` for an acting Admin change on purpose (T-1). The 2026-12-07 decision (usage counts "like any assessor's", `docs/qa-context.md:41`) is corrected, not reversed: the rows still count in missing reasons and marks (FR-3). Outcome: no breakage beyond the intended test update.

## 11. Premise Ledger

Count: 14 verified · 2 `UNVERIFIED` (Low 2).
Blast-radius triggers: `live-path` (names the usage-event action), `shared-state` (the unique key and the counting query read every row), `consumer` (changes a stored field's values and a unique key).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | Live path: page `shown` → `POST …/events` → `AiSuggestionsController.record` → `AiSuggestionsService.record` → `resolveForAi` (returns `access`) → `aiAudienceOf` → `base.roleCode = audience.roleCode` → `AiUsageStore.record` | live-path | `client/src/app/pages/workspace/review/ai/ai-suggestions-store.ts:139`; `server/src/assessment/ai-suggestions.service.ts:123-161`; `assessment.service.ts:3217-3229`; `ai-usage.store.ts:61` | e83642b | DD-1 patches code the Admin does not reach — High | — |
| P-2 | `actsAsAdmin(access)` is true exactly for a QA Admin's `byAdmin` row; a non-Admin's header never creates one | location | `scope.ts:82-112` (one `byAdmin` row, only `if admin && actingRole`), `:167-169` | e83642b | FR-1 non-Admin clause fails — High | — |
| P-3 | The once-per key has no role column and the store maps the MySQL duplicate error to `'duplicate'` (204) | location | `schema/ai-suggestion-usage.ts:77-82`; `ai-usage.store.ts:61-84` | e83642b | DD-2 unnecessary — Low | — |
| P-4 | No code reads `role_code` | consumer | `grep -rn "roleCode\|role_code" server/src --include=*.ts` → writes only (`ai-usage.store.ts:25,67`, `ai-suggestions.service.ts:161`, rules type `:33,56`); no client hit (`grep -rn role_code client/src` → 0) | e83642b | A reader changes meaning — High | — |
| P-5 | `missingReasons` sums per `shown` row with a left join on `validated_above_ai` by (suggestion, result, step), no role | shared-state | `ai-usage.store.ts` `buildMissingReasons` (`sum(case when above.id …)`, `leftJoin(above, …)`, `where action = 'shown'`) | e83642b | FR-3 double count not fixed — High | — |
| P-6 | Under today's key every (suggestion, result, step) has at most one `shown` and one `validated_above_ai`, so distinct-key counting equals today's result on existing data | data-env | follows from `uq_ai_usage_once` (`schema/ai-suggestion-usage.ts:77-82`) | e83642b | DD-3 changes existing numbers — Low | — |
| P-7 | The in-memory store dedupes on (action, suggestion, result, step) and counts missing reasons per `shown` row; e2e suites use it, not MySQL | shared-state | `test/support/in-memory-ai-usage.ts:23-35, 52-75` | e83642b | e2e cannot see DD-2 / DD-3 — High | — |
| P-8 | Migrations live in `server/drizzle/` (latest `0017`), down scripts in `server/drizzle/rollback/`; humans apply them; a unique-key swap with a refusing down script has precedent (`0008`) | other | `drizzle.config.ts:11`; `ls server/drizzle` → `0017_cycle_reporting_phase.sql`; `server/src/database/AGENTS.md:14, 49-50` | e83642b | T-1 migration shape wrong — Low | — |
| P-9 | `schema.spec.ts` pins the `0010` DDL of `uq_ai_usage_once`; `ai-usage.store.spec.ts` reads the `buildMissingReasons` SQL | consumer | `grep -n uq_ai_usage_once src/database/drizzle/schema/schema.spec.ts` → `:2591`; `grep -ln buildMissingReasons src/assessment/*.spec.ts` → `ai-usage.store.spec.ts` | e83642b | A pinned test goes red unplanned — Low | T-1 `Consumers` |
| P-10 | drizzle-kit `generate` produces a drop + add of the unique constraint for a changed `unique()` on MySQL (no `--custom`, per `database/AGENTS.md:14`); `0008` is no precedent for a same-name swap (it added a new name first, `0008_timeline_sync_rounds.sql:7-8`) | data-env | UNVERIFIED — confirm at source before relying on it | — | T-1 replaces the generated body with the single `ALTER` (0006 precedent: generate, then hand-edit) — Low | T-1 first step |
| P-11 | The new key reuses the name `uq_ai_usage_once`, so drop and add cannot be ordered "add first" as in `0008` | other | `schema/ai-suggestion-usage.ts:77` (name); `drizzle/0010_ai_suggestion_usage.sql:20`; `drizzle/rollback/0008_timeline_sync_rounds.down.sql:33-38` (add-first pattern) | e83642b | Two-statement SQL can leave the table without a once-key — High (settled by § 5) | — |
| P-16 | A single `ALTER TABLE` holding both `DROP INDEX` and `ADD … UNIQUE` applies as one operation on qatest's MySQL / InnoDB, so a duplicate fails the whole statement and the old key stays | data-env | UNVERIFIED — confirm at source before relying on it | — | § 5's "never a moment without a once-key" weakens; the rollback still refuses on data — Low | G-1 (`SELECT VERSION()`, `SHOW INDEX`) |
| P-12 | Another branch has a migration `0018` (`0018_round_one_second_assessment.sql`, snapshot, journal), committed on `feat/round-one-second-assessment` and not merged to `staging` | data-env | `git log --oneline -3 feat/round-one-second-assessment -- server/drizzle` → `33c5937 … add migration 0018 …`; in this worktree `ls server/drizzle` → latest `0017` | e83642b | Journal / snapshot collision at merge — Low | § 7 DD-2 rule (second to merge renumbers) |
| P-13 | `reportedLevel` is computed per `shown` post, so two rows of one key can differ | data-env | `server/src/assessment/ai-suggestions.service.ts:168-180` (reported level read at post time); filter per row `ai-usage.store.ts:157-159` | e83642b | DD-3 "any row" rule changes a count — Low | — |
| P-14 | `ai-usage.store.spec.ts` FR-11 test pins the `missingReasons` SQL text: `:17-19` the inner joins and `left join … above`, `:20-22` the 2+ filter, `:23-25` `group by` qualified by `ai_suggestion_usage`, `:26-33` the bound params, `:35-36` no `timeline_result_id` in the outer SELECT; `:51, 69` only pass `roleCode: 'ASSESSOR'` as input to `record()` (unaffected) | consumer | `server/src/assessment/ai-usage.store.spec.ts:13-36, 51, 69` | e83642b | The subquery shape turns `:17-25` red — Low (T-1 rewrites them to the new shape, confirms `:26-33`, keeps `:35-36`) | T-1 `Consumers` |
| P-15 | `schema.spec.ts:310` pins the migration file count (`toHaveLength(18)`); `:2591` pins the `0010` DDL (stays valid) | consumer | `server/src/database/drizzle/schema/schema.spec.ts:310, 2591` | e83642b | Count pin goes red unplanned — Low | T-1 `Consumers` |

## 12. Budget (Step 2.4)

| Measure | Expected |
|---|---|
| Tasks | 1 (T-1 server) + G-1 (qatest, human applies `0018`) |
| LOC | ~20 production (service ~5, schema 1, store query ~6, fake ~8) + ~15 SQL (up + down with pre-check) + ~10 docs + ~170 test — sized per gate **with its fixture setup** (KZ-auth--user-management--core-2 recurrence, kaizen `bugfix--ai-events-acting-admin` P3): e2e labels ×3 (Admin Assessor, Admin Lead on the round-2 world already in the suite, non-Admin header) ~40; slot both orders ~35; missing reasons Admin + reviewer pair ~30; fake/SQL store spec ~30; schema DDL pin ~15; updated existing acting asserts ~20 |
| Review rounds | 1, margin 1 |

## 13. Risks / Rollback

- R-1 migration on a shared table — serial with any other schema task; applied by Santi on qatest (HITL), by Cris on TEST/PROD.
- R-2 rollback refuses while Admin + reviewer pairs exist (the single `ALTER` fails and the wide key stays); documented in its header.
- R-3 migration number collides with `feat/round-one-second-assessment`'s committed `0018` (P-12); the second branch to reach `staging` renumbers.
- R-4 the single-`ALTER` atomicity is asserted for InnoDB without a pinned MySQL version (R-B2); G-1 records `SELECT VERSION()` and `SHOW INDEX FROM ai_suggestion_usage` on qatest.
- Rollback of code: revert the merge; rows already labelled `ADMIN_AS_*` stay (harmless — no reader).
