# KP type and MELIA on the worklist — Tasks

| Field | Value |
|---|---|
| Spec | `changes/worklist-kp-type-melia` · `requirements.md` (KPM-R-1..7, NFR-1..4) · `design.md` (judged, `judgment.md` APPROVED) |
| Branch / worktree | `feat/worklist-kp-type-melia` · `D:\PRMS\onecgiar_qa-kp` (base `origin/staging` `fbd41d10`) |
| Verification base | `cd server && npm run lint && npm run build && npx vitest run <files>`; e2e `npm run test:e2e -- <file>` (in-memory, no DB) |
| Budget (design 12) | 7 tasks (design said 6: the worklist work is split store / service, see T-5, T-6), ~2,050 LOC, 13 review rounds (re-set by Santi 2026-12-15 at the T-6 tripwire; before ~1,800 / 12 at T-4; first ~850 / 8) |

## Dependency graph

```
T-1 ─┬─> T-3 ─────────────┐
T-2 ─┼─> T-4               ├─> T-7
     └─> T-5 ──> T-6 ──────┘
```
T-1 and T-2 are independent. T-3 and T-4 need both. T-5 needs T-2. T-6 needs T-5. T-7 is last. `server/src/database/**` is a shared boundary: only T-2 touches it.

## T-1: Add the KP reading rule
- **Status:** [x]
- **Size:** S
- **Depends on:** none
- **Requirements:** KPM-R-1 (A KP with both values; Readings of MELIA incl. BUT "must NOT read a non-boolean string"; Unusable type incl. AND IT MUST "not fail"; Type with no key; Long type; Not a KP)
- **Design refs:** design 7.1, DD-2, DD-3, DD-4
- **Scope:** `server/src/ingestion/kp-classifier.ts`: export `KpFields` and `kpFieldsOf(resultTypeKey, values)` plus the caps (255, 64). Reuse `KP_TYPE_KEY` and the KP rule's `true`/`1` reading. Backend route: data-shape only → nestjs (project conventions), test-first. Not touched: `classifyResult`.
- **Tests:** `server/src/ingestion/kp-classifier.spec.ts`: a table over every scenario: trim; slug `"Journal Article"` → `journal_article`; `"  Report "`; punctuation runs `"Book / Chapter"` → `book_chapter`; Cyrillic → type kept, key null; spaces only → null/null; non-string (`{}`, `2`) → null/null; MELIA `true`,`1`,`false`,`0`,`null`,`"true"`,`"yes"`,absent; 300-char type → 255 code points; a type whose slug is cut at a separator → no trailing `_`; non-KP with values → all null.
- **Verification:** `cd server && npx vitest run src/ingestion/kp-classifier.spec.ts && npm run build`
- **Falsifier:** read MELIA with truthiness (`Boolean(v)`) → the `"true"`/`"yes"` rows go red (expected `null`, got `true`); drop the post-cut `_` strip → the separator-cut row goes red.
- **Red run:** predicted — greenfield artifact (observed in T-1): the new spec rows fail with "kpFieldsOf is not a function" before the function exists; the Implementer quotes the observed red in `execution.md`.
- **Disqualifier:** a fixture whose 64-char cut never lands on a separator (the strip is never exercised); MELIA rows that only use real booleans.
- **Consumers:** none (new symbol).
- **Review:** checklist — pure function, table-driven.
- **Done when:** every scenario row is green, both falsifiers observed red, and the build is green.
- **Skills:** nestjs, nestjs-testing, tdd

## T-2: Add migration 0027 and the three columns
- **Status:** [x]
- **Size:** S
- **Depends on:** none
- **Requirements:** KPM-NFR-3; KPM-R-1 "Existing memberships read null" (no default); KPM-R-6 case-exact grouping (collation)
- **Design refs:** design 5, DD-8, DD-9, 13; P-13, P-15, P-16
- **Scope:** `server/src/database/drizzle/schema/timeline-results.ts` (a `utf8mb4_bin` custom type like `resultTitle`; `kpType`, `kpTypeKey`, `kpIsMelia` last); `npm run db:generate`, then rename to `server/drizzle/0027_worklist_kp.sql` + `meta/0027_snapshot.json`, journal entry idx 27 / tag `0027_worklist_kp`, `when` unchanged; `server/drizzle/rollback/0027_worklist_kp.down.sql` in the house format of `0023`; `server/src/database/drizzle/schema/schema.spec.ts` (column map, last-journal test → `0027`, a 0027 test: three nullable columns, no default, collations). **First step (P-16):** read the `origin/dev` journal and confirm every entry's `when` is below 0027's; record the values in `execution.md`. Backend route: data → nestjs-data.
- **Tests:** `schema.spec.ts` as above.
- **Verification:** `cd server && npx vitest run src/database/drizzle/schema/schema.spec.ts && npm run build && npm run lint`; `git show origin/dev:server/drizzle/meta/_journal.json` (P-16)
- **Falsifier:** declare `kp_type` without the collation → the 0027 test goes red (expected `varchar(255) COLLATE utf8mb4_bin`); give it a default → the "no default" assertion goes red.
- **Red run:** the existing column-map test goes red the moment the columns exist and the map is not updated (`schema.spec.ts:2105-2133`), and the last-journal test reads `0027` vs `0023`; quote both in `execution.md`.
- **Disqualifier:** a generated SQL that differs from the schema (check the SQL text in the spec, not only the TS schema); a `when` copied from another entry.
- **Consumers:** `schema.spec.ts` (column map, journal tests).
- **Review:** full — shared boundary `server/src/database/**` and a migration.
- **Done when:** the SQL has three `ADD` statements with the declared types; the rollback drops them; the spec, build and lint are green; P-16 values are recorded.
- **Skills:** nestjs-data, nestjs-testing

## T-3: Write the KP fields at load
- **Status:** [x]
- **Size:** S
- **Depends on:** T-1, T-2
- **Requirements:** KPM-R-1 (every load kind; Not a KP; Fixed at load), KPM-NFR-1
- **Design refs:** design 7.2; P-1, P-3
- **Scope:** `loads.unit-of-work.ts` (`LotMembership` optional `kpType`, `kpTypeKey`, `kpIsMelia`), `loads.store.ts` (`NewMembershipValues` same), `load-runner.ts` membership literal spreads `kpFieldsOf(result.resultTypeKey, result.values)`; `server/test/support/in-memory-loads.ts` keeps the three fields. Backend route: data → nestjs-data. Not touched: the snapshot, its hash, `classify`.
- **Tests:** `load-runner.spec.ts` (a KP with type + MELIA → membership carries them; a non-KP → null; a round-2 and an early load carry them too, `load-runner.early.spec.ts`); update payload `toEqual` fixtures in `loads.unit-of-work.spec.ts`/runner specs; `test/ingestion-loads.e2e-spec.ts` one KP stored with its fields.
- **Verification:** `cd server && npx vitest run src/ingestion && npm run build && npm run lint && npm run test:e2e -- test/ingestion-loads.e2e-spec.ts`
- **Falsifier:** remove the spread from the literal → the runner KP test goes red (expected `kpTypeKey: 'journal_article'`, got `undefined`); write the fields regardless of type → the non-KP test goes red.
- **Red run:** predicted — greenfield artifact (observed in T-3): the new runner assertion fails before the spread exists; quote it in `execution.md`.
- **Disqualifier:** a test that checks the literal object instead of the payload `insertMembership` receives; an e2e that seeds the membership directly.
- **Consumers:** `loads.unit-of-work.spec.ts`, `load-runner.spec.ts`, `load-runner.early.spec.ts`, `test/support/in-memory-loads.ts`, `test/ingestion-loads.e2e-spec.ts`, `test/ingestion-early-start.e2e-spec.ts` (if it pins payloads; grep `insertMembership` / `movedEarlyAt` in `server/test` at start).
- **Review:** checklist — additive field plumbing.
- **Done when:** all three load kinds write the fields, non-KPs write null, and every listed suite is green.
- **Skills:** nestjs-data, nestjs-testing

## T-4: Backfill old KP memberships
- **Status:** [x]
- **Size:** M
- **Depends on:** T-1, T-2
- **Requirements:** KPM-R-2 (Old KP membership; Idempotent and safe incl. BUT "must NOT touch a non-KP…"; Nothing to read; Shutdown and errors), KPM-NFR-4
- **Design refs:** design 7.3, DD-5; P-2, P-10
- **Scope:** new `server/src/assessment/kp-backfill.ts` (store + runner, title-backfill shape); register `KP_BACKFILL_STORE` + `KpBackfill` in `assessment.module.ts`; `assessment.module.spec.ts` provider list. Backend route: data → nestjs-data; lifecycle → nestjs.
- **Tests:** new `server/src/assessment/kp-backfill.spec.ts`: `toSQL()` of the page (KP predicate, all three NULL, `id > ?`, order, limit 50) and of the UPDATE (id, KP predicate, all three NULL); runner: fills from a snapshot; snapshot miss → `missing`; all-null fields → `missing`, no write; conditional update false → not counted as filled; stop requested → stops after the row; error → logs class name only, no message, no type.
- **Verification:** `cd server && npx vitest run src/assessment/kp-backfill.spec.ts src/assessment/assessment.module.spec.ts && npm run build && npm run lint`
- **Falsifier:** drop `result_type_key = 'knowledge_product'` from the UPDATE → the SQL test goes red; drop `kp_type IS NULL` from the gate → the SQL test goes red (F-1); log `error.message` → the log assertion goes red.
- **Red run:** predicted — greenfield artifact (observed in T-4).
- **Disqualifier:** SQL tests that match a substring present in both the page and the update; a runner test with a fake store that ignores the guard.
- **Consumers:** `assessment.module.spec.ts`.
- **Review:** full — boot-time job that writes production data.
- **Done when:** all scenarios green, the three falsifiers observed red, and the module boots in `assessment.module.spec.ts`.
- **Skills:** nestjs-data, nestjs, nestjs-testing

## T-5: Worklist store: select, filter and list KP types
- **Status:** [x]
- **Size:** M
- **Depends on:** T-2
- **Requirements:** KPM-R-4 (One or more keys; non-KP and unknown never listed; AND; paging), KPM-R-5 (MELIA only; AND), KPM-R-6 (In scope incl. BUT "must NOT include a key from outside the scope"; case-exact counts), KPM-NFR-2
- **Design refs:** design 7.4, DD-6, DD-9; P-4, P-5, P-15
- **Scope:** `worklist.store.ts`: `WorklistFilters.kpTypeKeys`, `meliaOnly` (required); `filterWhere` predicates; page selects `kpType`, `kpTypeKey`, `kpIsMelia`, `kpGroup`; `WorklistRecord` optional fields; `WorklistStore.kpTypes(scope)`, `buildKpTypesQuery(scope)` (left join to `a` like the count query, `scopeWhere`, `kp_type_key IS NOT NULL`, GROUP BY key + type, COUNT). `InMemoryWorklistStore` parity (filters, fields, `kpTypes` over `listed(scope)` case-exact). Update inline filters in `worklist.store.spec.ts`, `scope-ppu.spec.ts`, `scope-tpb.spec.ts`, `worklist.store-moved-early.spec.ts`. Backend route: data → nestjs-data.
- **Tests:** `worklist.store.spec.ts` (`toSQL()`: `kp_type_key in (?, ?)`, `kp_is_melia = ?`/`= 1`, both absent when empty; page selects the columns; kp-types statement contains the scope predicate and the GROUP BY on both columns); in-memory parity cases via `worklist.service.spec.ts` in T-6.
- **Verification:** `cd server && npx vitest run src/assessment/worklist.store.spec.ts src/assessment/scope-ppu.spec.ts src/assessment/scope-tpb.spec.ts src/assessment/worklist.store-moved-early.spec.ts && npm run build && npm run lint`
- **Falsifier:** filter `kpTypeKeys` with `OR kp_type_key IS NULL` → SQL test red; build `buildKpTypesQuery` without `scopeWhere` → the scope-predicate assertion red; group by key only → the GROUP BY assertion red.
- **Red run:** predicted — greenfield artifact (observed in T-5).
- **Disqualifier:** a SQL assertion that would also match the unchanged statement; in-memory parity that groups case-insensitively.
- **Consumers:** `worklist.service.ts`, `test/support/in-memory-assessment.ts`, `worklist.store.spec.ts`, `scope-ppu.spec.ts`, `scope-tpb.spec.ts`, `worklist.store-moved-early.spec.ts`, `comments-export.service.spec.ts` (stub `as unknown as WorklistStore`, check only).
- **Review:** full — shared scope SQL.
- **Done when:** listed suites, build and lint green; every falsifier observed red.
- **Skills:** nestjs-data, nestjs-testing

## T-6: Worklist service and HTTP: `kp`, `kpType`, `melia`, `kpTypes`
- **Status:** [x]
- **Size:** M
- **Depends on:** T-5
- **Requirements:** KPM-R-3 (Rows, incl. every other field unchanged), KPM-R-4 (Validation), KPM-R-5 (Any other value → 400; Counters unchanged), KPM-R-6 (label rule, sort, Nothing to offer, Existing lists unchanged), KPM-R-7, KPM-NFR-1, KPM-NFR-2 (options = 2 statements at T-6; 4 on staging after F-095, KP's share still 1)
- **Design refs:** design 6, 7.5, 7.6, DD-7, DD-10; P-6, P-11, P-14
- **Scope:** `worklist.service.ts` (`WorklistQuery.kpTypeKeys`, `melia`; `scopeFor` extraction with `hasLoad`; `toRow` `kp`; `options` `kpTypes` with label pick and sort, `hasLoad: true`, no `withLoad`); `dto/worklist.query.ts` (`kpType`, `melia`); `worklist.controller.ts` (map, descriptions); `models/worklist.model.ts` (`WorklistKpModel`, `WorklistRowModel.kp`, `WorklistKpTypeOptionModel`, `WorklistOptionsModel.kpTypes`). Backend route: HTTP → nestjs-feature.
- **Tests:** `worklist.service.spec.ts`: KP row `kp` object; unknown KP; non-KP `kp: null`; `kpType` and `melia` filtering through the in-memory store (non-KP and unknown excluded, AND with `programId`, cursor paging); counters unchanged with filters; options `kpTypes` label (×3 vs ×1, tie by code unit), sort, out-of-scope KP excluded, no-role → `[]`, `programs/resultTypes/statuses` unchanged; options statement count = 2 (`world.statements`). `test/assessment-worklist.e2e-spec.ts`: `kpType=` → 400, 51 values → 400, 65-char value → 400, `melia=false`/`melia=1`/`melia=` → 400, `melia=true` ok, `kp` on rows, `kpTypes` on options; `test/openapi.e2e-spec.ts` still green.
- **Verification:** `cd server && npx vitest run src/assessment && npm run build && npm run lint && npm run test:e2e -- test/assessment-worklist.e2e-spec.ts test/openapi.e2e-spec.ts`
- **Falsifier:** map `kp` for every row → the non-KP assertion red; accept `melia=false` → e2e 400 assertion red; call `withLoad` in options → statement count red (3 vs 2); tie-break with `localeCompare` → the tie row red.
- **Red run:** predicted — greenfield artifact (observed in T-6).
- **Disqualifier:** a statement-count test that does not reset `world.statements` before options; e2e 400 tests that would also 400 for another reason (check the error field is `kpType`/`melia`).
- **Consumers:** `comments-export.service.ts` (calls `list`; must stay green: `src/assessment/comments-export`), front `client/src/app/core/api/assessment.models.ts` (read-only, contract note in T-7).
- **Review:** full — public API contract.
- **Done when:** listed suites, build, lint and both e2e files green; every falsifier observed red.
- **Skills:** nestjs-feature, nestjs-testing

## T-7: Contract note and docs
- **Status:** [x]
- **Size:** S
- **Depends on:** T-3, T-4, T-6
- **Requirements:** KPM-R-7 (front contract note), design 7.5 (AGENTS counts)
- **Design refs:** design 8, 9, 13
- **Scope:** `server/test/support/without-title-backfill.ts` also swaps `KP_BACKFILL_STORE` for an empty store, and the matching row in `server/test/AGENTS.md` names both backfills (added by Santi 2026-12-15: the e2e apps booted `KpBackfill` with no database, 406 ERROR lines); new `docs/specs/changes/worklist-kp-type-melia/front-contract.md` (row `kp` with `typeKey`, `kpType` csv, `melia=true` only, `kpTypes` in scope, presence of `kp` = server knows the filters); `server/src/assessment/AGENTS.md` (options 2 statements; KP backfill line); `docs/qa-context.md` (KP type and MELIA shown and filterable; MELIA KPs need two assessors per F-074, flow not enforced; A1 assumption under *Open questions*); `docs/ideas.md` (enforce two assessors for MELIA). Not touched: `client/`.
- **Tests:** none.
- **Verification:** `cd server && pnpm test:e2e` green with no `[KpBackfill]` ERROR line; manual: each key and param in `front-contract.md` matches `models/worklist.model.ts` and `dto/worklist.query.ts` (grep each name).
- **Falsifier:** a name in the note absent from the code → the grep returns 0.
- **Red run:** n/a (no test gate).
- **Disqualifier:** a note written from the design instead of the shipped code.
- **Consumers:** none (no shared symbol changed).
- **Review:** checklist — docs only.
- **Done when:** the four docs updated and every name grep-matches the code.
- **Skills:** cognitive-doc-design

## Coverage (scenario → task)

| Requirement / scenario | Task |
|---|---|
| KPM-R-1 all reading scenarios | T-1 |
| KPM-R-1 every load kind, Not a KP, Fixed at load | T-3 |
| KPM-R-1 existing rows null / NFR-3 | T-2 |
| KPM-R-2 all scenarios, NFR-4 | T-4 |
| KPM-R-3 Rows | T-6 |
| KPM-R-4 One or more keys | T-5 (SQL) + T-6 (behavior) |
| KPM-R-4 Validation | T-6 |
| KPM-R-5 MELIA only | T-5 + T-6 |
| KPM-R-5 Any other value, Counters | T-6 |
| KPM-R-6 In scope (BUT out of scope) | T-5 (SQL) + T-6 (behavior) |
| KPM-R-6 label, sort, Nothing to offer, Existing lists | T-6 |
| KPM-R-6 case-exact (collation) | T-2 + T-5 |
| KPM-R-7 | T-6 (OpenAPI) + T-7 (note) |
| NFR-1 | T-3, T-6 |
| NFR-2 | T-5, T-6 |
