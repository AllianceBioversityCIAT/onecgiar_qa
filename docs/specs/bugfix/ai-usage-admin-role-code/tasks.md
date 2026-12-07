# Record an acting Admin's AI usage under its own role code — Tasks

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-usage-admin-role-code` |
| Depth | Lite · Bug Mode |
| Branch | `fix/ai-usage-admin-role-code` (from `origin/staging`) — worktree `D:\PRMS\onecgiar_qa-ai-usage` |
| Base | `e238c33` |
| Budget (design § 12) | 1 task + G-1 · ~20 production + ~15 SQL + ~10 docs + ~170 test LOC · 1 review round (+1 margin) |
| Node | Server: Node 20 (`C:\nvm4w\nodejs`); deps with `pnpm install --frozen-lockfile` |

## Dependency graph

```
T-1 (server) ──> G-1 (HITL on qatest, Santi applies 0018)
```

## T-1: Label the acting Admin's usage, widen the once-key, count keys once (server)

- **Status:** [x]
- **Size:** S
- **Depends on:** none
- **Requirements:** FR-1 (all three scenarios, incl. BUT "must NOT be stored as `ASSESSOR`" and BUT "a non-Admin's header must NOT produce `ADMIN_AS_*`"); FR-2 (all three scenarios, incl. AND IT MUST "`comment_saved` once per comment"); FR-3 (both scenarios, incl. BUT "a plain Admin must NOT be able to post" and AND IT MUST "count a suggestion once"); NFR-1..4
- **Design refs:** design.md § 3 rows 1-5 · § 5 · DD-1..DD-4 · § 11 P-1..P-16 · § 13
- **Scope:**
  1. **First step (P-10):** change `unique('uq_ai_usage_once')` in `server/src/database/drizzle/schema/ai-suggestion-usage.ts` to add `t.roleCode` last; run `pnpm db:generate --name ai_usage_role_key` (never `--custom`, `server/src/database/AGENTS.md:14`); record what drizzle-kit emitted, then replace the SQL body of `server/drizzle/0018_ai_usage_role_key.sql` with **one** `ALTER TABLE ai_suggestion_usage DROP INDEX uq_ai_usage_once, ADD CONSTRAINT uq_ai_usage_once UNIQUE(suggestion_id, timeline_result_id, step_position, dedupe_action, role_code)` (design § 5). Write `server/drizzle/rollback/0018_ai_usage_role_key.down.sql`: header with the pre-check `SELECT` (groups of (suggestion, result, step, dedupe_action) with more than one role code, **`WHERE dedupe_action IS NOT NULL`**) and the precondition text, then the mirror single `ALTER`.
  2. `server/src/assessment/ai-suggestions.service.ts` `record`: role code `ADMIN_AS_` + `audience.roleCode` when `actsAsAdmin(context.access)` (`scope.ts:167`), else unchanged. `// @akili-spec bugfix/ai-usage-admin-role-code`.
  3. `server/src/assessment/ai-usage.store.ts` `buildMissingReasons`: inner query grouped by (suggestion, result, step, field, prompt version) over qualifying `shown` rows (any row passing the 2+ filter qualifies the key), flag = any `validated_above_ai` for the key; outer query counts keys per field and prompt version into `withReason` / `withoutReason`. Outer SELECT keeps no membership column.
  4. `server/test/support/in-memory-ai-usage.ts`: `record` dedupe adds `roleCode` (comment branch unchanged); `missingReasons` counts each (suggestion, result, step) key once with the same two rules.
  5. Docs: `docs/qa-context.md:41` — corrected decision (acting-Admin usage still counts, stored as `ADMIN_AS_ASSESSOR` / `ADMIN_AS_LEAD_ASSESSOR`, so metrics can tell the coordinator apart; Santi + Yeck 2026-12-07) and drop "the fix is on branch …"; `server/src/assessment/AGENTS.md` header row ("records usage as that role" → `ADMIN_AS_<role>`); `server/src/database/AGENTS.md` migrations row (`0018`: unique-key swap in one statement, human-applied, refusing down script); `record` Swagger description in `ai-suggestions.controller.ts` ("recorded as that role" → "recorded as `ADMIN_AS_<role>`").
  - Backend route: lead `nestjs-data` · tests `nestjs-testing` · test-first (`tdd`).
- **Not touched:** `aiAudienceOf`, `scope.ts`, `marksFor`, the client, any route or body, rows already stored.
- **Tests:**
  - `server/test/ai-suggestions.e2e-spec.ts` (acting describe, `:643-…`; round-2 world at `:979`):
    - acting Admin `validated_above_ai` → 204, row `roleCode: 'ADMIN_AS_ASSESSOR'` (update `:663`); `shown` / `copied` / `comment_saved` → `ADMIN_AS_ASSESSOR` (update `:689-693`); acting Lead on round 2 → `ADMIN_AS_LEAD_ASSESSOR` (update `:979`);
    - non-Admin with `X-Acting-Role: LEAD_ASSESSOR` → stored `ASSESSOR` (existing case, unchanged);
    - Admin `shown` then real assessor `shown` on the same suggestion and step → 2 rows (`ADMIN_AS_ASSESSOR`, `ASSESSOR`); reverse order with `validated_above_ai` → 2 rows; same role repeats → 204, still 1 row; `comment_saved` same comment twice → 1 row;
    - plain Admin events → 403 `ASSESSMENT_READ_ONLY` (existing `:621`, unchanged); acting Admin reason still 204 and field validates (existing FR-1 case);
    - FR-11: one key with an Admin `shown` + reviewer `shown` and both `validated_above_ai` → `withReason: 1, withoutReason: 0`; one key with two `shown` whose `reportedLevel`s differ (one passes 2+, one not) → counted once;
    - TPB list after an acting Admin `copied` → `copiedByReviewer: true` (DD-4, OQ-1).
  - `server/src/assessment/ai-usage.store.spec.ts`: rewrite `:17-25` to the subquery shape (inner group by key, outer group by field / prompt version); confirm `:26-33` params; keep `:35-36`.
  - `server/src/database/drizzle/schema/schema.spec.ts`: `:310` count → 19; new describe for `0018`: the up file is exactly one `ALTER TABLE` with `DROP INDEX uq_ai_usage_once` and `ADD CONSTRAINT uq_ai_usage_once UNIQUE(…role_code)`; the down file has the `dedupe_action IS NOT NULL` pre-check and one `ALTER`; the snapshot's `uq_ai_usage_once` lists `role_code`.
- **Verification (Node 20, in the worktree):** `cd server && pnpm run build && pnpm run lint && pnpm test && npx vitest run --config ./vitest.config.e2e.ts test/ai-suggestions.e2e-spec.ts test/openapi.e2e-spec.ts test/assessment-admin-acting.e2e-spec.ts`, then the full `pnpm run test:e2e` once. Known Windows-only unit failures to ignore: `ai-contract.spec.ts` (CRLF sha), `no-qa-tokens.spec.ts` (path separator). Docs gate: `grep -n "recorded as that role\|like any assessor's\|fix is on branch" docs/qa-context.md server/src/assessment/AGENTS.md server/src/assessment/ai-suggestions.controller.ts` → only the corrected wording.
- **Falsifier:**
  1. Remove the `actsAsAdmin` branch (store `audience.roleCode`) → the acting `validated_above_ai` case goes red: `AssertionError: expected [ { …(12) } ] to deeply equal [ ObjectContaining{…} ]`.
  2. Label every caller `ADMIN_AS_*` (drop the `actsAsAdmin` condition, keep the prefix) → the non-Admin header case goes red (`'ADMIN_AS_ASSESSOR'` ≠ `'ASSESSOR'`).
  3. Drop `roleCode` from the fake's dedupe (and leave the schema key narrow) → the Admin-then-assessor case goes red: `AssertionError: expected [ { …(11) } ] to have a length of 2 but got 1`.
  4. Restore per-row counting in the fake's `missingReasons` → the two-`shown` FR-11 case goes red: `AssertionError: expected 2 to be 1 // Object.is equality`.
  5. Write the up migration as two statements → the `0018` schema-spec case goes red.
- **Red run:** observed at `e238c33` with temporary probes in `test/ai-suggestions.e2e-spec.ts` (removed after the run; `git status` clean):
  - acting `validated_above_ai` expecting `ADMIN_AS_ASSESSOR` → `AssertionError: expected [ { …(12) } ] to deeply equal [ ObjectContaining{…} ]` (stored `ASSESSOR`);
  - Admin `shown` then assessor `shown` → `AssertionError: expected [ { …(11) } ] to have a length of 2 but got 1`;
  - two `shown` rows of one key (second pushed into the fake as `ADMIN_AS_ASSESSOR`) → `AssertionError: expected 2 to be 1 // Object.is equality` (`withoutReason`).
  - Falsifiers 2 and 5: `predicted — greenfield artifact (observed in T-1)` — the `actsAsAdmin` branch and `0018` do not exist yet; T-1 quotes their observed reds in `execution.md`.
- **Disqualifier:** a slot test that seeds both rows by pushing into the fake proves the counter, not the key — the FR-2 cases must post through the route. A schema-spec match on a substring that also appears in a two-statement file (e.g. only `DROP INDEX`) cannot tell one `ALTER` from two — assert the statement count. The fake and the SQL must change together; a green e2e with an unchanged `buildMissingReasons` proves the fake only (the store spec covers the SQL).
- **Consumers:** `server/test/ai-suggestions.e2e-spec.ts` (`:663, 689-693, ~975`), `server/src/assessment/ai-usage.store.spec.ts` (`:13-36`), `server/src/database/drizzle/schema/schema.spec.ts` (`:310`, new `0018` describe), `server/test/support/in-memory-ai-usage.ts`, `test/openapi.e2e-spec.ts` (Swagger text), and the full e2e (P-4, P-9, P-14, P-15).
- **Review:** full — it changes a stored field, a unique key, a shared contract read by the metrics, and adds a migration (overrides b, c, f).
- **Done when:** the red runs above are quoted in `execution.md` before the fix, plus the observed reds of falsifiers 2 and 5; the generated drizzle output (P-10) is recorded; all 5 falsifiers run, observed red, reverted; build, lint, `pnpm test` (minus the two known Windows failures), targeted and full e2e green; docs gate clean.
- **Skills:** nestjs-data, nestjs-testing, tdd

## G-1: HITL on qatest (after T-1 reaches `dev`)

- **Owner:** Santi. The `dev` pipeline (`qa-dev-cicd.yml`, Jenkins deploy step) applies `0018` on qatest; Santi confirms it (agents never run `db:migrate` on shared DBs — `server/src/database/AGENTS.md:50`).
- **Status:** PASS (2026-12-07, see `execution.md` → G-1)
- **Check:**
  1. Confirm `0018` is applied on the qatest DB (the pipeline applies it); record `SELECT VERSION()` and `SHOW INDEX FROM ai_suggestion_usage` (`uq_ai_usage_once` lists `role_code`) — settles P-16.
  2. As Admin, open a round-1 result with an AI chip (acts as Assessor by default) → one `shown` row `ADMIN_AS_ASSESSOR`.
  3. As the assigned assessor, open the same result → a second `shown` row `ASSESSOR`.
  4. As Admin acting as Assessor, save an IRL / IUL reason → 204, field Validated, row `ADMIN_AS_ASSESSOR`.
  - **Pass:** all four hold. **Fail:** any row missing or mislabelled → stop; do not merge to `staging`.

## Coverage (scenario and clause)

| Requirement clause | Owner |
|---|---|
| FR-1 sc.1 labelled `ADMIN_AS_ASSESSOR` · BUT not `ASSESSOR` | T-1 (e2e `:663`, `:689-693`; falsifier 1), G-1 step 2 |
| FR-1 sc.2 acting Lead → `ADMIN_AS_LEAD_ASSESSOR` | T-1 (e2e `:979`) |
| FR-1 sc.3 real reviewers unchanged · BUT non-Admin header no `ADMIN_AS_*` | T-1 (non-Admin case; falsifier 2) |
| FR-2 sc.1 assessor after Admin → both stored | T-1 (route e2e; falsifier 3), G-1 step 3 |
| FR-2 sc.2 Admin after assessor → stored | T-1 (route e2e, reverse order) |
| FR-2 sc.3 same-role repeat no-op · AND IT MUST `comment_saved` once per comment | T-1 (repeat + comment cases) |
| FR-3 sc.1 reason saves · BUT plain Admin 403 | T-1 (existing cases), G-1 step 4 |
| FR-3 sc.2 readers count the Admin · AND IT MUST count once | T-1 (FR-11 cases, TPB `copied` case; falsifier 4; store spec) |
| NFR-1 no body change | T-1 (openapi e2e, scope) |
| NFR-2 single-statement migration + refusing rollback | T-1 (schema spec; falsifier 5), G-1 step 1 |
| NFR-3 builds and suites | T-1 |
| NFR-4 docs | T-1 (docs gate) |
