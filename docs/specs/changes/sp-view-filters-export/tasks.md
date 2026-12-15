# SP view: center filter and program comments export — Tasks

Back end only (`server/`). Each task closes with its own tests and one commit. The gate for every task, and for the push:

```
cd server && pnpm lint && pnpm build && pnpm test && pnpm test:e2e
```

The tasks share `server/src/assessment/` and the database schema, so they run **serially**:

```
T-1 → T-2 → T-3 → T-4 → T-5 → T-6
```

| Task | What | Req | Size |
|---|---|---|---|
| T-1 | Migration 0028 + schema + `leadCenterOf` + write at load | SVF-R-4, NFR-3, NFR-5 | S |
| T-2 | `LeadCenterBackfill` + module + e2e override | SVF-R-5, NFR-4 | M |
| T-3 | SP list: `center` param, latest-membership center, `listed()`, `options.centers` | SVF-R-1, R-2, R-3, R-6, NFR-1 | M |
| T-4 | SP export core: store statement, program rows, export service | SVF-R-7 (data), R-8, R-10, NFR-2, NFR-4 | M |
| T-5 | SP export route: controller, OpenAPI, e2e | SVF-R-7 (HTTP), R-9, R-10 | S |
| T-6 | Contract + QA context + push + hand-off; qatest walk after `a1` merges to dev | P-5 final check, NFR-5 | S |

**Red runs (recorded deviation from Falsifiability item 8, as in `changes/lead-review-mg-feedback`).** The tests do not exist yet, so their red cannot be observed at specify time without writing them. Each task first **executes its new tests on the pre-change code**, then quotes the assertion-level red in `execution.md` before changing code. New files (`lead-center-backfill.ts`, `sp-export.rows.ts`, `sp-export.service.ts`) are greenfield: `predicted — greenfield artifact (observed in <task>)`.

**Shared conventions for every task.**
- Commit: `<emoji> <type>(sp-view) [SPEC:changes/sp-view-filters-export]: <present tense>`, ending with the Co-Authored-By line.
- No `client/` file is touched.
- Logs carry ids and counts only (SVF-NFR-4).

---

## T-1 — Migration 0028 and the lead center at load

| Field | Value |
|---|---|
| Status | [x] |
| Size | S (~80 prod LOC incl. generated JSON excluded · ~70 test LOC) |
| Depends on | none |
| Requirements | SVF-R-4 (Scenario: New load, incl. AND IT MUST cut the label; Scenario: No lead center), SVF-NFR-3, SVF-NFR-5 |
| Design | § 5 (columns, collation, numbering, ordering), § 7.1, DD-1, DD-2; P-3, P-4, P-5, P-13 |
| Review | `full` — shared boundary `server/src/database/**` plus the one membership insert path every load uses (P-3, shared-state) |
| Skills | nestjs-data, nestjs-testing, tdd |

**Scope.**
- Schema: `server/src/database/drizzle/schema/timeline-results.ts` gets 3 columns, last, with the comments of § 5.
- Migration: `pnpm db:generate`, then rename to `server/drizzle/0028_sp_lead_center.sql` and set the journal entry (`idx 28`, tag). **Set `when` later than every entry of `git show origin/dev:server/drizzle/meta/_journal.json`**, read in this task. Quote the max you compared against in `execution.md`.
- Rollback: `server/drizzle/rollback/0028_sp_lead_center.down.sql`.
- Load: `server/src/ingestion/load-rules.ts` gets `leadCenterOf(values, labels)`, pure. `load-runner.ts:545` adds it and `leadCenterReadAt: now`. The 3 fields are optional on `LotMembership` (`loads.unit-of-work.ts:135`) and on `NewMembershipValues` (`loads.store.ts`).
- Not touched: `ai-enqueue.service.ts` (`AiLotMembership`), title logic.
- Backend route: schema/migration `nestjs-data`; specs `nestjs-testing`; `test-first` (tdd).

**Tests.**
- `load-rules.spec.ts`, a `leadCenterOf` table:
  - `'CENTER-02'` + label → both.
  - `' CENTER-02 '` → trimmed code.
  - `5` → `'5'`.
  - `null`, `''`, `{}`, an array → both null.
  - A 33-character code → null.
  - A label `null` → code with null label.
  - A 300-character label with an emoji at 255 → cut on a code point.
- `load-runner.spec.ts`: a load whose details carry `contributors.lead_center` gives a planned membership with the 3 fields; with no lead center, the code and label are null and `leadCenterReadAt` is set.
- `schema.spec.ts`: the 3 columns exist, are nullable and carry the collation.
- Migration file: its SQL is exactly 3 `ALTER TABLE timeline_results ADD …` statements. The `.down.sql` drops them.

| Verification field | Value |
|---|---|
| Falsifier | Make `leadCenterOf` read `values['contributors.centers']` → the `'CENTER-02'` row fails (null). Drop `leadCenterReadAt` from the runner → the load-runner "no lead center" row fails. Set 0028's `when` to 1797332916102 (below dev's 0025) → the `execution.md` comparison shows it is not the greatest: a manual gate, since there is no DB |
| Red run | Execute the new specs on the pre-change code: `leadCenterOf` is not exported, so the build fails. That is **not** an assertion red, so stub the function to return `{ leadCenterId: null, leadCenterLabel: null }` first. Quote the assertion red of the `'CENTER-02'` row |
| Disqualifier | A green load-runner spec whose fixture details have no `contributors.lead_center` proves nothing. A migration checked only by `drizzle-kit generate` proves the SQL text, not MySQL execution: that stays an accepted risk until qatest (requirements § 8) |
| Consumers | `git grep -ln "LotMembership\b\|NewMembershipValues" -- server` → `loads.unit-of-work.ts`, `loads.unit-of-work.spec.ts`, `load-runner.ts`, `loads.store.ts` (+ `ai-enqueue*` match only by `AiLotMembership`). Run `ingestion/*.spec.ts` and `test/ingestion-*.e2e-spec.ts` |

**Done.** New specs red at the assertion on the stubbed baseline, green after. Full gate green. `when` comparison quoted. Falsifiers run. Commit `✨ feat(sp-view) [SPEC:changes/sp-view-filters-export]: store the lead center of each loaded result`.

---

## T-2 — Backfill the lead center of results loaded before

| Field | Value |
|---|---|
| Status | [x] |
| Size | M (~120 prod LOC · ~120 test LOC) |
| Depends on | T-1 |
| Requirements | SVF-R-5 (Scenario: Backfill; AND a second start writes nothing; BUT must NOT overwrite a load; AND must NOT block or fail startup), SVF-NFR-4 |
| Design | § 7.2, DD-2; JD-3, JS-4 |
| Review | `full` — writes `timeline_results` at startup, in the same race window as the loader |
| Skills | nestjs-data, nestjs-testing, tdd |

**Scope.**
- New `server/src/assessment/lead-center-backfill.ts`, modelled on `title-backfill.ts`:
  - `LEAD_CENTER_BACKFILL_STORE` port: `unreadAfter(afterId, limit)` and `setIfUnread(id, values)`.
  - `DrizzleLeadCenterBackfillStore`, with `buildPage` and `buildUpdate` exposed for `toSQL()`.
  - `LeadCenterBackfill`: bootstrap without awaiting, shutdown stop, page size 50, `get(resultCode, snapshotKeyOf(snapshotSk))`.
  - A missing snapshot → marked read with no center. A thrown read → row left unread, warn with the id, continue.
  - A thrown page query or update → the run ends with one log.
- `assessment.module.ts`: register the store and the service.
- `test/support/without-title-backfill.ts`: also override `LEAD_CENTER_BACKFILL_STORE` with an empty store, so the 17 callers stay unchanged. Comment and file name stay; a JSDoc line mentions both.
- Backend route: store `nestjs-data`; service lifecycle `nestjs`; specs `nestjs-testing`; `test-first` (tdd).

**Tests.** `lead-center-backfill.spec.ts`:
- `buildPage` SQL has `lead_center_read_at IS NULL AND id > ?`, ordered by id, limit 50.
- `buildUpdate` SQL has `WHERE id = ? AND lead_center_read_at IS NULL`.
- Run over a fake store and fake snapshots:
  - The fake snapshot store answers **only** the suffix key (JD-3).
  - Rows with a center, with none, with a missing snapshot, and with a thrown get → counts `{ scanned: 4, filled: 1, empty: 2, failed: 1 }`.
  - A second run over the fake (the failed row still unread) → reads only that row.
  - `setIfUnread` returning false (the load won) is counted, not overwritten.
  - A thrown `unreadAfter` → the run resolves, never rejects.
- `assessment.module.spec.ts`: the provider resolves.

| Verification field | Value |
|---|---|
| Falsifier | Call `get(resultCode, snapshotSk)` without `snapshotKeyOf` → the suffix-only fake misses, and `filled` becomes 0 instead of 1. Drop `AND lead_center_read_at IS NULL` from the update → the `toSQL()` assertion fails. Let a thrown read mark the row read → the second run reads 0 rows instead of 1 |
| Red run | predicted — greenfield artifact (observed in T-2) |
| Disqualifier | A fake snapshot store that answers any key hides JD-3. A test that awaits `onApplicationBootstrap` proves nothing about "not awaited": assert that bootstrap returns before the store resolves |
| Consumers | `git grep -ln "withoutTitleBackfill" -- test` → 17 e2e files (run all: `pnpm test:e2e`). `assessment.module.spec.ts` |

**Done.** Red quoted in `execution.md` (greenfield: the spec run before the service exists fails on import, so first write the service as a stub returning zero counts). Green after. Full gate green. Commit `✨ feat(sp-view) [SPEC:changes/sp-view-filters-export]: backfill the lead center of results loaded before 0028`.

---

## T-3 — Center filter and options on the SP list

| Field | Value |
|---|---|
| Status | [x] |
| Size | M (~70 prod LOC · ~120 test LOC) |
| Depends on | T-1 |
| Requirements | SVF-R-1 (all scenarios, incl. the BUT on partial code and case, trimming and empties, AND IT MUST 400 on >50 / >32), SVF-R-2 (both scenarios, incl. the BUT "no center no listed result has" and the key left out), SVF-R-3, SVF-R-6 (all three scenarios), SVF-NFR-1 |
| Design | § 6.1, § 7.3, DD-3, DD-4; JD-2, JD-4, JD-5, JS-3, JS-8; P-1, P-2, P-6, P-7, P-12 |
| Review | `full` — changes the list statement (shared with the export) and a response shape the front reads (P-7) |
| Skills | nestjs-feature, nestjs-data, nestjs-testing, tdd |

**Scope.**
- `dto/sp-view.query.ts`: `center` with its own transform (split on commas, flatten repeats, trim, drop empties), `ArrayMaxSize(50)`, `IsString`/`MaxLength(32)` each.
- `sp-view.store.ts`, `buildResultsQuery`:
  - LEFT JOIN `alias(timelineResults, 'latest_round')` on the same timeline and code with `entry_round = 2`.
  - Selects the two `CASE … latest_round.lead_center_read_at IS NOT NULL …` columns.
  - Follows the existing `sql` fragment naming (A N-2).
  - `SpResultRecord` gains 2 fields.
- `sp-view.service.ts`:
  - `listed()` returns `{ record, row }` items plus options. `results()` uses it.
  - `SpResultsFilters.centers`, the exact filter, `options.centers` (left out when empty).
- `sp-view.controller.ts`: passes `centers: query.center ?? []`.
- `models/sp-view.model.ts`: `centers?` in the options model.
- `test/support/in-memory-sp.ts`: the fake store records carry the 2 fields (default null).
- Backend route: DTO and route `nestjs-feature`; SQL `nestjs-data`; specs `nestjs-testing`; `test-first` (tdd).

**Tests.**
- `sp-view.store.spec.ts` (`toSQL()`): the join on `latest_round` with `entry_round = 2`; the CASE keys on `lead_center_read_at`; still one statement.
- `sp-view.service.spec.ts`:
  - `center=CENTER-02` keeps only A; `options` is equal with and without the filter.
  - Center AND status.
  - Unknown center → empty rows.
  - `CENTER-0` and `center-02` match nothing.
  - Options are distinct, sorted by label, with the code as fallback label.
  - No centers → no `centers` key.
  - Round-2 read with `CENTER-05` → `CENTER-05`.
  - Round-2 unread → round-1 center.
  - Round-2 read with none → none. (The CASE runs in SQL, so the service gets the already-resolved value. These 3 rows are fixtures of the store's resolved output, and the SQL semantics are pinned by the store spec.)
- `test/sp-view.e2e-spec.ts`:
  - `?center=CENTER-02, CENTER-05,` → 200 with two values.
  - 51 values → 400.
  - A 33-character value → 400.
  - `?submittedBy=1`, `?mine=created`, `?editedBy=1` → 400 `VALIDATION_FAILED`.
  - The response has no `mine`, `submitters` or `editors` key.

| Verification field | Value |
|---|---|
| Falsifier | Key the CASE on `latest_round.id IS NOT NULL` → the store-spec assertion on `lead_center_read_at` fails. Filter with `startsWith` → the `CENTER-0` row fails. Use `toLowerCase` on both sides → the `center-02` row fails. Leave out the trim transform → the e2e `CENTER-02, CENTER-05,` case returns rows for one center only. Always send `centers: []` → the "no centers → no key" row fails |
| Red run | Execute on the pre-change code: e2e `?center=CENTER-02` → 400 `VALIDATION_FAILED` (unknown param, P-2): an assertion red on the expected 200. Service rows fail on `options.centers` undefined. Quote both |
| Disqualifier | Service fixtures that give round 1 and round 2 the same center cannot tell DD-4 from its mutation. Each round-2 row uses a different center from its round-1 row |
| Consumers | P-6 and P-7: `sp-view.controller.ts`, `sp-view.service.ts`, `client/src/app/core/api/sp.models.ts` (read only, not edited). Test pins: `git grep -ln "buildResultsQuery\|listResults\|options\.\(statuses\|resultTypes\)" -- server/src server/test` → `sp-view.store.spec.ts`, `test/sp-view.e2e-spec.ts`, `test/support/in-memory-sp.ts`, `worklist.service.spec.ts` (a different `options`, unaffected; still run it) |

**Done.** Reds quoted. Full gate green. Falsifiers run. Commit `✨ feat(sp-view) [SPEC:changes/sp-view-filters-export]: filter the SP results by lead center`.

---

## T-4 — SP export core (statement, rows, service)

| Field | Value |
|---|---|
| Status | [x] |
| Size | M (~150 prod LOC · ~140 test LOC) |
| Depends on | T-3 |
| Requirements | SVF-R-7 (Whole timeline, incl. ordering; Filters apply; Before the programs step; No assessors' step; Answer to an older response), SVF-R-8 (Privacy, all BUT clauses and the plain-value MUST), SVF-R-10, SVF-NFR-2, SVF-NFR-4 |
| Design | § 6.2 (columns), § 7.4, DD-5..DD-8; JD-6, JD-7, JS-7; P-8..P-11 |
| Review | `full` — privacy-critical (SVF-R-8) |
| Skills | nestjs-data, nestjs-testing, tdd |

**Scope.**
- `sp-view.store.ts`: `findExportComments(membershipIds, stepPosition)`.
  - One statement.
  - Visible rule.
  - LEFT JOIN on the latest response; LEFT JOIN on the answer whose `response_id` is the latest response's id.
  - **No author, nickname or email column.**
  - The port gets a fake in `test/support/in-memory-sp.ts`.
- New `sp-view/sp-export.rows.ts`: `SP_EXPORT_HEADER` (14 columns) and `spExportRows(row, comments, fields)`, using `programSideState`.
- New `sp-view/sp-export.service.ts`: `prepare(session, timelineId, programId, filters)`.
  - Uses `listed()`.
  - Gets the catalog through `FIELD_CATALOG_SOURCE` + `COMMENTS_EXPORT_STORE.findCycleYear`.
  - Pages of 200.
  - Skips the statement when `commentsVisibleIn` is false or `assessmentStepPosition` is null.
  - File name sanitized.
- `comments-export.service.ts`: `export function fieldLabels`, and nothing else.
- `assessment.module.ts`: register the service.
- Backend route: SQL `nestjs-data`; service `nestjs-feature`; specs `nestjs-testing`; `test-first` (tdd).

**Tests.**
- `sp-view.store.spec.ts` (`toSQL()`):
  - Selected columns are exactly the 11 named in § 7.4 (6 comment + 4 response + the answer body; corrected from "10" at execute time, T-4).
  - The SQL text contains no `users`, `nickname`, `email` or `author_id`.
  - The visible predicates are present.
  - The answer join is on the latest response id.
- `sp-export.rows.spec.ts`:
  - The header equals the 14 columns in order.
  - **Privacy fixture:** every free-text field is set to a marker (`ASSESSOR-MARK`, `x@y.org` in a responder name). The assessor marker appears in no cell, and the responder name is kept as written. An escalated comment with latest response `disagree` reads "Disagreed".
  - Clarification → answer → disagree → empty answer cell.
  - A comment starting with `=` stays a text cell.
  - No comments → one row with 10 empty comment cells.
  - Order: field order, then key, then date, then id.
- `sp-export.service.spec.ts`:
  - The same rows as `results()` for the same filters.
  - Step not started → no `findExportComments` call.
  - `assessmentStepPosition` null → no call.
  - 450 results → 3 statement calls (200, 200, 50).
  - Scope 404 and admin-without-program 400 pass through.
  - File name sanitized for a code `SP/01` → `SP-01`.
- Existing `comments-export.*.spec.ts` and `test/comments-export.e2e-spec.ts`: unchanged and green (SVF-R-10).

| Verification field | Value |
|---|---|
| Falsifier | Add `users.nickname` to the select and put it in a cell → the privacy fixture fails on `ASSESSOR-MARK`. Use the stored state → the escalated row reads "Escalated", not "Disagreed". Join the answer by comment id → the "older response" row shows the stale answer. Use `results()` rows without `listed()` records → the 450-results test cannot get membership ids (compile red) |
| Red run | predicted — greenfield artifact (observed in T-4) for rows and service. For `findExportComments`, the store spec fails on the missing method; stub it first, then quote the assertion red on the selected columns |
| Disqualifier | A privacy test whose fixture never holds an assessor value passes vacuously: the fixture MUST set the marker in every record field the admin record has (`authorNickname` included), even though the SP record type has none. Build it from the admin `CommentExportRecord` shape cast to the SP input |
| Consumers | `fieldLabels`: `comments-export.service.ts:105` only (P-8). `SpViewStore` port: `sp-view.service.ts`, `sp-response.service.ts` (unchanged use), `test/support/in-memory-sp.ts`, `test/support/assessment-app.ts`. Run `pnpm test` and `test/sp-*.e2e-spec.ts`, `test/comments-export.e2e-spec.ts` |

**Done.** Reds quoted. Full gate green. Falsifiers run. Commit `✨ feat(sp-view) [SPEC:changes/sp-view-filters-export]: build the program comments export without assessors`.

---

## T-5 — SP export route

| Field | Value |
|---|---|
| Status | [x] |
| Size | S (~50 prod LOC · ~90 test LOC) |
| Depends on | T-4 |
| Requirements | SVF-R-7 (Scope: 404 envelope, admin 400; HTTP path), SVF-R-9 (name, MIME, no-store, envelope before the file, socket cut after), SVF-R-10 |
| Design | § 6.2, § 7.4 Controller, § 7.5; P-10 |
| Review | `checklist` — copies the admin controller's proven stream pattern; logic is in T-4 |
| Skills | nestjs-feature, nestjs-testing |

**Scope.**
- `sp-view.controller.ts`: `@Get('timelines/:timelineId/comments.xlsx')`, with OpenAPI (`ApiProduces(XLSX_MIME)`, errors, a description naming the privacy rule).
  - `prepare()` runs first, then the headers, then `writeXlsx`. A rejection after the headers destroys the socket.
  - Logs `sp_comments_export` and `sp_comments_export_failed` (ids and counts).
- `test/openapi.e2e-spec.ts`: add the route to the pinned list.
- New `test/sp-export.e2e-spec.ts`.
- Backend route: route `nestjs-feature`; e2e `nestjs-testing`.

**Tests.** `test/sp-export.e2e-spec.ts`, over the in-memory world:
- 200, with the MIME, the attachment name pattern and `no-store`.
- The body is a valid xlsx: parse it with ExcelJS and read the header row = 14 columns, plus one comment row.
- Another program's `programId` → 404 `SP_NOT_FOUND` JSON.
- Admin without `programId` → 400.
- `?submittedBy=1` → 400.
- Rows throw after the start → the connection is cut (the client gets a socket error, not a complete 200 body).

| Verification field | Value |
|---|---|
| Falsifier | Send the headers before `prepare()` → the 404 case gets an xlsx content type, not JSON. Swallow the stream error → the cut-connection case receives a closed 200 |
| Red run | Execute on the pre-T-5 code: `GET …/comments.xlsx` → 404 (no route): an assertion red on the expected 200. Quote it |
| Disqualifier | Checking only the content type and not parsing the file proves nothing about the content. The parse is required |
| Consumers | `test/openapi.e2e-spec.ts` (pinned route list) |

**Done.** Red quoted. Full gate green. Falsifiers run. Commit `✨ feat(sp-view) [SPEC:changes/sp-view-filters-export]: let the program download all its comments as xlsx`.

---

## T-6 — Contract, QA context, push and hand-off

| Field | Value |
|---|---|
| Status | [~] (pushed and handed off; qatest walk pending the dev deploy) |
| Size | S (docs) |
| Depends on | T-5 |
| Requirements | P-5 final check (real snapshot), SVF-NFR-5; front contract for SVF-R-1..R-3, R-7..R-9 |
| Design | § 9, § 5 (ordering hand-off) |
| Review | `checklist` — docs only, plus a manual walk |
| Skills | cognitive-doc-design |

**Scope.**
- New `docs/specs/changes/sp-view-filters-export/front-contract.md`:
  - The `center` param (case-sensitive, trimmed), the `options.centers` shape and the rule for leaving it out, and that mine/submitters/editors are still closed.
  - The export URL and query, the 14 columns and the file name.
  - Fetch as a blob with the SP session header.
  - The errors.
  - The transient while the backfill runs (it falls back to round 1).
- `docs/qa-context.md`: one line, "SP export: no assessor, no email, no internal outcome" (source: Yeck Slack 14-Dec, a1 15-Dec).
- Push `feat/sp-view-filters-export`. **No merge.** Re-read `origin/dev`'s journal: if any `when` is now later than 0028's, bump it in a 🔧 commit before the hand-off.
- `SendMessage` to `onecgiar-qa-a1`: the branch, what it adds, the migration `when` and the ordering rule, and a request to merge to dev.
- After the dev deploy: **qatest walk** with an SP session.
  - `options.centers` holds real centers with labels (settles P-5 on a real snapshot).
  - Filtering one center.
  - Downloading the xlsx and opening it, checking that there is no assessor column.
  - The backfill log line counts.
  - One comment with request clarification → answer → disagree: its "Clarification answer" cell is empty (pins the real JD-7 join; added from the T-4 review).

| Verification field | Value |
|---|---|
| Falsifier | Manual: the walk fails if `options.centers` is absent for a program with results (P-5 wrong, or the backfill not run), or if any xlsx header names an assessor |
| Red run | n/a (no test gate) |
| Disqualifier | A walk on a program with no round-1 results proves nothing. Pick a program with at least 3 results. A walk before the backfill log line appears is inconclusive for old results |
| Consumers | none (no shared symbol changed) |

**Done.** Contract written. Branch pushed. Hand-off sent. Walk recorded in `execution.md` (it may close after `a1`'s merge, as in lead-review-mg-feedback T5). Commit `📝 docs(sp-view) [SPEC:changes/sp-view-filters-export]: add the front contract for the center filter and the program export`.

---

## Coverage check (scenario and clause level)

| Requirement clause | Task |
|---|---|
| R-1 One center (+BUT partial/case, trim) · Center+status · Unknown center (+AND IT MUST 400) | T-3 |
| R-2 Options from every listed result (+BUT) · No result has a lead center | T-3 |
| R-3 Unsupported filter | T-3 (e2e list), T-5 (e2e export) |
| R-4 New load (+AND IT MUST cut) · No lead center | T-1 |
| R-5 Backfill (+second start, +BUT no overwrite, +BUT no block/fail) | T-2 |
| R-6 Round 2 changed · Round 2 not read yet (+BUT read-with-none) | T-3 |
| R-7 Whole timeline (+order) · Filters apply · Before step · No assessors' step · Older-response answer | T-4 |
| R-7 Scope (404, admin 400) | T-4 (service), T-5 (HTTP) |
| R-8 Privacy (all BUT clauses, plain-value MUST) | T-4 |
| R-9 File behavior | T-5 |
| R-10 Admin unchanged | T-4, T-5 |
| NFR-1 | T-3 · NFR-2 T-4 · NFR-3 T-1 · NFR-4 T-2, T-4, T-5 · NFR-5 all |

## Estimate

| Measure | Value | Design budget |
|---|---|---|
| Production LOC | ~470 (80 + 120 + 70 + 150 + 50) | ~470 (raised from ~420 at this gate; T-1's generated snapshot JSON is not counted) |
| Test LOC | ~540 | ~540 |
| Review rounds | 7 | 7 |
