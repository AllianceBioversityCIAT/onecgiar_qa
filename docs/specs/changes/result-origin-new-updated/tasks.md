# Show whether each result is new or an update — Tasks

## Dependency graph

```
T-1 (feed parse) → T-2 (column + load) → T-3 (worklist row + origin filter, ONE commit) → T-4 (contract note + full gates)
```

Serial: T-2 touches the shared boundary `server/src/database/**`; T-3 reads the column T-2 adds.

| Est. | Production LOC | Test LOC |
|---|---|---|
| T-1 | ~15 | ~50 |
| T-2 | ~35 (+ generated migration) | ~90 |
| T-3 | ~70 | ~150 |
| T-4 | 0 (docs) | 0 |
| **Total** | **~120** | **~290** |

## T-1: Read `is_replicated` from the feed list item

- **Status:** [x]
- **Size:** S
- **Depends on:** none
- **Requirements:** ROU-R-1 (Scenario: Reporting sends a boolean; Scenario: does not send it — BUT must NOT fail the page/load/other fields; AND IT MUST NOT use truthiness), ROU-NFR-1 (parse side)
- **Design refs:** design.md § 3 steps 1–2, § 7 Adapter, DD-1, DD-2
- **Scope:** `server/src/ingestion/results-feed.port.ts` (`FeedListItem.isReplicated?: boolean | null`); `server/src/ingestion/reporting-results-feed.client.ts` (a `boolOrNull` helper, used in the list item mapping). Not touched: details, intake, labels, any other field.
- **Backend route:** lead `nestjs-feature` · support `nestjs-testing` · test-first
- **Tests:** `server/src/ingestion/reporting-results-feed.client.spec.ts` — one list page with six items: `true`, `false`, absent, `null`, `"true"`, `1` → `true`, `false`, `null`, `null`, `null`, `null`; and every other field of each item unchanged.
- **Verification:** `cd server && npx vitest run src/ingestion/reporting-results-feed.client.spec.ts && npm run build`
- **Falsifier:** mutate the helper to `Boolean(v)` → the `"true"` and `1` items read `true` (and absent reads `false`) → red; mutate to `v ?? null` → `"true"` reads `"true"` → red.
- **Red run:** predicted — greenfield artifact (observed in T-1): before the helper exists the new assertions read `undefined` for every item.
- **Disqualifier:** the test builds `FeedListItem` objects by hand instead of passing a raw wire body through the real adapter parse.
- **Consumers:** `FeedListItem` readers per design P-8 (`early-readiness.ts`, `feed-paging.ts`, `load-runner.ts`, `loads.service.ts`, their specs, `test/support/ingestion-app.ts`, `test/ingestion-early-*.e2e-spec.ts`) — optional field, none edited; `catalog-program-feed.ts:82` spreads `...item` (keeps it).
- **Review:** checklist — small lenient parse, one helper.
- **Done when:** the six-item test is green; the red was observed and quoted in `execution.md`; build green; no existing ingestion assertion changed beyond key-only additions the spec forces (amended at execute time, T-1).
- **Skills:** nestjs-feature, nestjs-testing, tdd

## T-2: Store the flag on each membership a load creates (migration 0024)

- **Status:** [x]
- **Size:** M
- **Depends on:** T-1
- **Requirements:** ROU-R-2 (Scenario: any kind of load — AND `null` stores `null`, never `false`; Scenario: existing memberships — BUT must NOT default them, AND IT MUST NOT change other columns/snapshots/hash; Scenario: fixed at load), ROU-NFR-1, ROU-NFR-3, ROU-NFR-4
- **Design refs:** design.md § 3 steps 3–5 and 9 (loads fake), § 5, DD-2, DD-5, DD-8; P-2, P-3, P-4, P-11
- **Scope:**
  - **First step (P-4 settle):** `git fetch origin` and `git ls-tree --name-only origin/staging server/drizzle/ | grep 0024` → must be empty; if not, renumber to the next free number and record it.
  - `server/src/database/drizzle/schema/timeline-results.ts`: `isReplicated: boolean('is_replicated')`, nullable, no default, comment "migration 0024".
  - `cd server && npx drizzle-kit generate --name result_origin` → then the DD-5 check: tag `0024_result_origin`, journal idx 24, `when` > `1797251569792`, `meta/0024_snapshot.json` `prevId` = `id` of `meta/0023_snapshot.json`, SQL is exactly one `ALTER TABLE \`timeline_results\` ADD \`is_replicated\` boolean;`. Hand-fix name/idx if drizzle-kit chose another number.
  - `server/drizzle/rollback/0024_result_origin.down.sql` (manual, lossy note, like 0023).
  - `loads.unit-of-work.ts` `LotMembership.isReplicated?`; `loads.store.ts` `NewMembershipValues.isReplicated?`; `load-runner.ts` membership literal: `isReplicated: item.isReplicated ?? null`.
  - `server/test/support/in-memory-loads.ts`: insert keeps the field (P-11).
  - Not touched: snapshot record, hash, any update of `timeline_results`.
- **Backend route:** lead `nestjs-data` · support `nestjs-testing` · test-first
- **Tests:** in `server/test/ingestion-loads.e2e-spec.ts` (round 1 and round 2) and `server/test/ingestion-early-start.e2e-spec.ts` (early move): the fake feed lists one item `true` and one `false` (round 1 also one with the field absent); after the load the stored memberships read `true`, `false` (and `null`). Load counts are the same as without the field.
- **Verification:** `cd server && npx vitest run --config ./vitest.config.e2e.ts test/ingestion-loads.e2e-spec.ts test/ingestion-early-start.e2e-spec.ts && npx vitest run src/ingestion && npm run build`, plus a read of the generated SQL and journal entry.
- **Falsifier:** drop `isReplicated` from the runner literal → all three load kinds store `null` → the `true`/`false` assertions go red; drop it from the in-memory insert only → same red (proves the fake is not hiding it); change the SQL to `DEFAULT 0` → caught by the SQL read (no automated MySQL gate — accepted, qatest runs it).
- **Red run:** predicted — greenfield artifact (observed in T-2): before the literal line the e2e reads `undefined`/`null` where `true` is expected.
- **Disqualifier:** a gate that only asserts `null` rows (passes with the field dropped); a migration check done on the snapshot alone without reading the SQL; a journal with two `0023`/`0024` entries.
- **Consumers:** `NewMembershipValues` (`loads.unit-of-work.spec.ts`, `in-memory-loads.ts`), `LotMembership` (`load-runner.ts`, `loads.unit-of-work.spec.ts`) — optional field; `server/test/support/real-load-writer.ts` and `step-close.mysql.spec.ts:295` insert rows without it (reads `NULL`, fine).
- **Review:** full — shared boundary `server/src/database/**` and a migration.
- **Done when:** the three load kinds store the item's value in e2e; red observed and quoted; migration files pass the DD-5 check; rollback script present; build green; no existing assertion edited.
- **Skills:** nestjs-data, nestjs-testing, tdd

## T-3: Return `isReplicated` on the worklist row and filter by `origin` (one commit)

- **Status:** [x]
- **Size:** M
- **Depends on:** T-2
- **Requirements:** ROU-R-3 (Scenario: three kinds of rows — AND `updated` unchanged; BUT must NOT omit the key on `null`), ROU-R-4 (Scenario: one or both values — AND repeated values collapse; Scenario: no origin filter; Scenario: bad value, empty included — AND IT MUST cap at 50 values; Scenario: counters unchanged), ROU-R-5 (OpenAPI scenario), ROU-R-6 (one commit), ROU-NFR-2
- **Design refs:** design.md § 3 steps 6–9 (assessment fake), § 6, § 7, DD-2, DD-3, DD-6, DD-7, DD-8; P-5, P-6, P-9, P-11
- **Scope:**
  - `dto/worklist.query.ts`: `origin?: ('new' | 'updated')[]` with `toList`, `IsArray`, `ArrayMaxSize(MAX_CSV_VALUES)`, `IsIn(['new','updated'], { each: true })`, `ApiPropertyOptional` enum.
  - `worklist.controller.ts`: pass `origins: query.origin`; mention `origin` in the operation description.
  - `worklist.service.ts`: `WorklistListQuery.origins?`; de-duplicate into `filters.origins` (`?? []`); `WorklistRow.isReplicated: boolean | null` from `record.isReplicated ?? null`.
  - `worklist.store.ts`: `WorklistFilters.origins` (required); `filterWhere` predicate per DD-3; select the drizzle column `t.isReplicated`; `WorklistRecord.isReplicated?`; map `row.isReplicated ?? null` (DD-7, never `Number(x) === 1`).
  - `models/worklist.model.ts`: `isReplicated` `ApiProperty({ type: Boolean, nullable: true, description })`, saying it is not `updated`.
  - `server/test/support/in-memory-assessment.ts`: `FakeMembership.isReplicated?`, record builder, and the `origin` filter with the same semantics (P-11).
  - Existing specs that build `WorklistFilters` gain `origins: []`; the two exact-key tests gain `isReplicated` (P-9).
  - Not touched: counters, SP view, assessment view, comments export, the `updated` flag.
- **Backend route:** lead `nestjs-feature` · support `nestjs-data`, `nestjs-testing` · test-first
- **Tests:**
  - `server/test/assessment-worklist.e2e-spec.ts`: rows seeded `true`, `false`, `null`, absent → `isReplicated` `true`, `false`, `null`, `null`, key present on all (`Object.hasOwn`); `origin=new` → only false; `origin=updated` → only true; `origin=new,updated` and `origin=new,updated,new` → true + false, not null; no `origin` → same rows as before; `origin=old`, `origin=` → 400 `VALIDATION_FAILED`; 51 values → 400; counters equal with and without `origin`; `origin` + `programId` combine with AND; paging with `limit=1` and `origin=new` walks only false rows.
  - `server/src/assessment/worklist.store.spec.ts` (SQL read, the pattern of `worklist.store-moved-early.spec.ts`): `{new}` → `is_replicated = 0`, `{updated}` → `= 1`, both → `IN (0,1)`, empty → no `is_replicated` predicate; and the mapper turns raw `null`, `0`, `1` into `null`, `false`, `true`.
  - `server/test/openapi.e2e-spec.ts`: the document has `isReplicated` (nullable boolean) on the row schema and `origin` (enum `new`,`updated`) on the worklist query.
- **Verification:** `cd server && npx vitest run src/assessment && npx vitest run --config ./vitest.config.e2e.ts test/assessment-worklist.e2e-spec.ts test/openapi.e2e-spec.ts && npm run build`
- **Falsifier:** `COALESCE(is_replicated,0)=0` for `new` → the `null` row leaks into `origin=new` → red (in-memory e2e mirrors it; store SQL spec reads the predicate); map with `Number(row.isReplicated) === 1` → `null` row reads `false` → mapper spec red; drop `@IsIn` → `origin=old` returns 200 → red; omit the key on `null` (`...(v !== null ? {isReplicated: v} : {})`) → `Object.hasOwn` red; length-based "both" → `new,updated,new` red.
- **Red run:** predicted — greenfield artifact (observed in T-3): before the change `origin=new` is a 400 `UNKNOWN_FIELD`/`VALIDATION_FAILED` and rows lack the key.
- **Disqualifier:** the e2e passes only because the fake ignores `origin` (each filter case must change the row set); an SQL spec asserting a substring present in every query; a commit that contains the row field without the filter (ROU-R-6).
- **Consumers:** `WorklistFilters` builders — `worklist.service.ts:406` and the worklist store/service specs (`worklist.store.spec.ts`, `worklist.store-moved-early.spec.ts`, `worklist.service.spec.ts`, `worklist-moved-early.service.spec.ts` — whichever build the type, by `git grep -n "resultTypeKeys:" -- server/src/assessment/*.spec.ts`); `WorklistRecord` (`in-memory-assessment.ts`); exact-key tests `test/assessment-worklist.e2e-spec.ts:212-226`, `src/assessment/worklist.service.spec.ts:730-745`; front `feat/results-new-updated` (`isReplicated`, `origin`).
- **Review:** full — response shape and query contract the front depends on.
- **Done when:** all listed cases green; red observed and quoted; row field and filter in one commit; build and OpenAPI green; no behaviour assertion edited (only key additions and `origins: []`).
- **Skills:** nestjs-feature, nestjs-data, nestjs-testing, api-design-principles, tdd

## T-4: Front contract note and full gates

- **Status:** [x]
- **Size:** S
- **Depends on:** T-3
- **Requirements:** ROU-R-5 (front contract note), ROU-R-6 (deploy rule stated), ROU-NFR-2 (whole suites)
- **Design refs:** design.md § 6, § 8, § 9, P-7, P-10
- **Scope:** `docs/specs/changes/result-origin-new-updated/front-contract.md`: row key, query param, values, 400 cases, `null` meaning, same-deploy rule, the `updated` vs `isReplicated` distinction, P-10 open (label wording before PROD), Reporting dependency (`null` until prtest has the twin). Cross-check the names against Yeck's branch.
- **Backend route:** none — docs and gate run
- **Tests:** none new.
- **Verification:** `cd server && npm run lint && npm run build && npm test && npm run test:e2e`; `git diff $(git merge-base origin/staging origin/feat/results-new-updated) origin/feat/results-new-updated | grep -c "isReplicated"` > 0 and the note's names equal the OpenAPI names.
- **Falsifier:** a note that says `origin=new|updated` with a pipe or `is_replicated` on the row → the name cross-check fails.
- **Red run:** n/a (no test gate)
- **Disqualifier:** full suites skipped or a failing suite reported as pre-existing without showing it fails on `origin/staging` too.
- **Consumers:** none (no shared symbol changed)
- **Review:** checklist — docs plus gate evidence.
- **Done when:** note written; lint, build, unit and e2e suites green (or a pre-existing failure shown on staging); branch ready to push.
- **Skills:** cognitive-doc-design, nestjs-testing

## Coverage (scenario / clause → task)

| Clause | Task |
|---|---|
| R-1 boolean; absent/other → null; BUT not fail; MUST NOT truthiness | T-1 |
| R-2 any load kind; null stays null; existing rows NULL, BUT no default, MUST NOT touch other columns/snapshot/hash; fixed at load | T-2 |
| R-3 three rows; `updated` unchanged; BUT key never omitted | T-3 |
| R-4 one/both; repeated collapse; AND with other filters; paging/sort; no filter = today; bad/empty → 400; MUST cap 50; counters unchanged | T-3 |
| R-5 OpenAPI (T-3) · front contract note (T-4) | T-3, T-4 |
| R-6 one commit / one deploy; BUT no key-without-filter commit | T-3 (one commit) · T-4 (note) |
| NFR-1 old Reporting | T-1 (parse) · T-2 (load counts) |
| NFR-2 no regression | T-1..T-3 (targeted) · T-4 (full suites) |
| NFR-3 migration safety | T-2 |
| NFR-4 migration order | T-2 (first step + DD-5 check) |
