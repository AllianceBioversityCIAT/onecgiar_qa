# SP view: center filter and program comments export — Design

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/sp-view-filters-export` |
| Requirements | `requirements.md` (approved by Santi, 2026-12-15: "1" = Continue) |
| Depth | Standard + migration notes |
| Stack | NestJS 11 + Drizzle/MySQL (`server/package.json`). Skills: `nestjs-feature` (route, DTO), `nestjs-data` (migration, store), `nestjs-testing` (Vitest specs) |
| Backend leads | Route and DTO → `nestjs-feature`; migration, store and backfill → `nestjs-data`; specs → `nestjs-testing` (`software-architect/references/backend-routing.md` was not read: it is absent in this repo) |
| Verified at | `feat/sp-view-filters-export` `fbd41d10` |
| Last updated | 2026-12-15 |

## 2. Executive Summary

- **Store** the lead center on `timeline_results` in three new nullable columns (migration 0028): the code, the label, and when it was read. The load writes them through the path that already writes `title`. A bootstrap backfill, a copy of the title backfill, fills the old rows.
- **List:** the SP list statement also selects the lead center of the result's latest membership, through a LEFT JOIN on its round-2 row. The service filters by `center` in memory and builds `options.centers`, like it already does for status and type.
- **Export:** a new SP export service reuses the list's own logic to pick the same results, then reads their visible comments one page at a time with a new SP store statement that **never selects an author**. It builds rows with a new pure, program-only row builder and streams them through the admin's `writeXlsx`. The admin service, store, rows and controller keep their behavior. The only admin edit is exporting the `fieldLabels` helper.

## 3. Architecture Overview

```mermaid
flowchart LR
  subgraph Load["Load (ingestion)"]
    LR[load-runner: leadCenterOf] --> UOW[loads.unit-of-work] --> TR[(timeline_results<br/>lead_center_*)]
  end
  BF[LeadCenterBackfill<br/>bootstrap, pages of 50] -->|conditional UPDATE| TR
  BF -->|GetItem| DY[(DynamoDB snapshots)]
  subgraph SP["/sp routes (SP session)"]
    C1[GET results] --> S[SpViewService.listed]
    C2[GET comments.xlsx] --> X[SpCommentsExportService] --> S
    X --> ST[SpViewStore.findExportComments]
    X --> RW[sp-export.rows] --> W[writeXlsx]
  end
  S --> TR
  ST --> CM[(assessment_comments, sp_comment_responses,<br/>comment_clarification_answers)]
```

## 4. Extended Directory Structure

| Path | Change |
|---|---|
| `server/drizzle/0028_sp_lead_center.sql` | New: 3 `ALTER TABLE … ADD` |
| `server/drizzle/rollback/0028_sp_lead_center.down.sql` | New |
| `server/drizzle/meta/_journal.json`, `meta/0028_snapshot.json` | Generated, then edited by hand: entry `idx 28`, tag `0028_sp_lead_center`, `when` checked against `origin/dev` (§ 5, T-1) |
| `server/src/database/drizzle/schema/timeline-results.ts` | 3 columns, last in the table |
| `server/src/ingestion/load-rules.ts` | `leadCenterOf(values, labels)`, pure |
| `server/src/ingestion/load-runner.ts`, `loads.unit-of-work.ts`, `loads.store.ts` | Carry the 3 optional fields next to `title` |
| `server/src/assessment/lead-center-backfill.ts` | New: store port + Drizzle adapter + bootstrap service |
| `server/src/assessment/assessment.module.ts` | Register the backfill and the export service |
| `server/src/assessment/sp-view/dto/sp-view.query.ts` | `center` on `SpResultsQuery` |
| `server/src/assessment/sp-view/sp-view.store.ts` | Lead center in `buildResultsQuery`; new `findExportComments` |
| `server/src/assessment/sp-view/sp-view.service.ts` | `listed()` (internal), `center` filter, `options.centers` |
| `server/src/assessment/sp-view/sp-export.rows.ts` | New: header + pure row builder |
| `server/src/assessment/sp-view/sp-export.service.ts` | New: `prepare()` → file name + async rows |
| `server/src/assessment/sp-view/sp-view.controller.ts` | New route `comments.xlsx`; `center` passed to `results()` |
| `server/src/assessment/sp-view/models/sp-view.model.ts` | `centers?` in the OpenAPI options model |
| `server/src/assessment/comments-export/comments-export.service.ts` | `export` on `fieldLabels`: no behavior change |
| `docs/specs/changes/sp-view-filters-export/front-contract.md`, `docs/qa-context.md` | Contract for Yeck; SP export rule |

## 5. Data Model

`timeline_results`, migration **0028** (additive, all nullable, no default, no index):

| Column | Type | Meaning |
|---|---|---|
| `lead_center_id` | `varchar(32) COLLATE utf8mb4_0900_ai_ci` (spelled out like `title`, JS-6) | CLARISA center code of `contributors.lead_center`; NULL = none |
| `lead_center_label` | `varchar(255) COLLATE utf8mb4_0900_ai_ci` | `labels.centers[code]`, cut to 255 characters on a code point boundary; NULL = no label |
| `lead_center_read_at` | `datetime` | When the load or the backfill read the snapshot for it; NULL = never read (the backfill's queue) |

- No index: the list filters in memory over one program's rows (DD-3), and the backfill scans by primary key.
- Rollback: `.down.sql` drops the three columns. Nothing else reads them, so dropping them is safe.
- Numbering (JD-1, P-13): the journal is edited by hand, like 0023. Generate with `drizzle-kit generate`, then rename the file to `0028_sp_lead_center` and set `idx 28` and the tag.
- **Ordering:** Drizzle applies a migration only when its journal `when` is later than the last one applied. 0028's `when` MUST be later than every entry on `origin/dev` at commit time (today's max is `0025_move_ahead_early_step_two`, 1797332916103). The hand-off to `a1` says that a 0026 or 0027 merged to dev **after** 0028 needs a `when` later than 0028's, or it is skipped on qatest. Rule from `a1` (2026-12-15): 0027 (KP type/MELIA, `when` ~1797346xxxxxx) is about to land on dev. Re-read dev's journal right before asking for the dev merge and bump 0028's `when` if needed. At the staging merge the chain is re-ordered and `when` bumped again.

## 6. API Design

### 6.1 `GET /sp/timelines/:timelineId/results` (changed)

| Part | Change |
|---|---|
| Query | `center`: string list, comma-separated or repeated. Its own transform splits, **trims and drops empty values** (`toList` does not trim, JD-5). Then at most 50 values, each at most 32 characters. Matching is exact and case-sensitive (`center-02` does not match `CENTER-02`, JS-8). `mine`, `submittedBy` and `editedBy` stay unknown, so they still get a 400 (P-2) |
| `options.centers` | `Array<{ key: string; label: string }>`, present only when at least one listed result has a lead center (SVF-R-2) |
| Everything else | Unchanged |

### 6.2 `GET /sp/timelines/:timelineId/comments.xlsx` (new)

| Part | Value |
|---|---|
| Guard | `@SpSession()` (class level, like every `/sp` route) |
| Query | `SpResultsQuery` (`programId`, `status`, `resultTypeKey`, `center`) |
| 200 | `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` (`XLSX_MIME`), `Content-Disposition: attachment; filename="sp-qa-comments-<code>-timeline-<id>-<YYYY-MM-DD>.xlsx"`, `Cache-Control: no-store` |
| Errors (JSON envelope, before the first byte) | 400 `VALIDATION_FAILED` · 401 `SP_SESSION_INVALID` · 404 `SP_NOT_FOUND` · 503 `SERVICE_UNAVAILABLE` (catalog) |
| Sheet | `Comments`, 14 columns (SVF-R-8): `Result code`, `Title`, `Result type`, `QA status`, `Section`, `Field`, `Comment`, `Comment date`, `Comment state`, `Program response`, `Program response text`, `Responded by`, `Responded at`, `Clarification answer` |

The file name uses the program's code as `resolveProgram` gives it (the official code, or `String(id)` as a fallback, `sp-view.service.ts:165-169`). Any character outside `[A-Za-z0-9-]` becomes `-`, so the name never needs escaping (JD-8).

## 7. Backend Module Design

### 7.1 Load: `leadCenterOf`

- A pure function in `load-rules.ts`: from `values['contributors.lead_center']` and `labels?.centers`, it returns `{ leadCenterId, leadCenterLabel }`.
  - A non-empty trimmed string is the code. A finite number becomes text (premise P-5).
  - Anything else gives `null` for both.
  - A code longer than 32 characters is treated as none. It is not logged: CLARISA codes are at most 15 characters (`results_center.center_id`), so the case is defensive only. Amended at execute time, T-1, 2026-12-15.
  - The label is `labels.centers[code]` when it is a string, cut to 255 characters; otherwise `null`.
- `load-runner.ts:545` adds `...leadCenterOf(result.values, result.labels)` and `leadCenterReadAt: now` to the `LotMembership`, next to `title`.
- The three fields are **optional** on `LotMembership` (`loads.unit-of-work.ts:135`) and `NewMembershipValues`, like `title`. Its other builders (`load-runner.ts`, `loads.unit-of-work.spec.ts`) compile unchanged. `ai-enqueue.service.ts` uses a different interface, `AiLotMembership` (JS-2). They flow into the insert through the existing `...membership` spread (`loads.unit-of-work.ts:584-608`).

### 7.2 `LeadCenterBackfill`

It copies `title-backfill.ts` (FR-24 / DD-9), keyed on `lead_center_read_at`:

1. Page: `SELECT id, result_code, snapshot_sk FROM timeline_results WHERE lead_center_read_at IS NULL AND id > ? ORDER BY id LIMIT 50`.
2. For each row: `SNAPSHOT_STORE.get(result_code, snapshotKeyOf(snapshot_sk))`. The column holds the prefixed key and the port wants the suffix, exactly as `title-backfill.ts:138-141` does it (JD-3). Then `leadCenterOf(values, labels)`, then `UPDATE … SET lead_center_id, lead_center_label, lead_center_read_at = now WHERE id = ? AND lead_center_read_at IS NULL`.
3. A missing snapshot (`get` returns null) is still marked as read with no center: it will never appear later. A **thrown** read leaves the row unread, logs `lead_center_backfill_read_failed` (id only), and the loop continues (`afterId` has already moved past it). A thrown page query or UPDATE ends the run: it logs once, and the next start resumes from the rows still unread (JS-4, SVF-R-5).
4. `onApplicationBootstrap` starts it without awaiting. `beforeApplicationShutdown` stops it after the row in hand. The final log line carries the counts `{ scanned, filled, empty, failed }`.

### 7.3 SP list

- `buildResultsQuery` LEFT JOINs `timeline_results` under the alias **`latest_round`** (Drizzle `alias()`; `round_two` and `latest` are taken by existing subqueries, `sp-view.store.ts:292,310`, JD-4). The join is on the same `timeline_id` and `result_code`, with `entry_round = 2`. At most one row matches, because of the unique index `uq_timeline_results_timeline_code_round` (P-12). It selects:
  - `leadCenterId`: `CASE WHEN latest_round.lead_center_read_at IS NOT NULL THEN latest_round.lead_center_id ELSE t.lead_center_id END`
  - `leadCenterLabel`: the same `CASE` over the label
- So a round-2 row that has been **read** decides, even with no center (the latest truth). A round-2 row that is **not yet read**, or a result with **no round-2 row**, falls back to round 1, so a result never drops out while the backfill runs (JD-2, SVF-R-6). The round-2 row counts the same way `ownerIs` does: ended or not. The list stays one statement (SVF-NFR-1).
- `SpResultRecord` gains `leadCenterId: string | null` and `leadCenterLabel: string | null`.
- `SpViewService.listed(session, timelineId, programId, filters)`: the current body of `results()` up to `rows`. It returns `{ program, context, items, options }`. Each item **pairs** a record with its public row (`{ record, row }`), and the filters run over the pairs, so nothing relies on two arrays staying in the same order (JS-3). `results()` maps `items` to `row`. The export reads `record.membershipId` from the same `items`, so both always pick the same results (SVF-R-7).
- Filter: `filters.centers.length === 0 || (leadCenterId !== null && filters.centers.includes(leadCenterId))`. The match is exact and case-sensitive, on query values already trimmed by the DTO (SVF-R-1).
- Options: distinct `leadCenterId` over **all** listed records. The label is the first non-null `leadCenterLabel` for that code, else the code. Sorted with `localeCompare` on the label. The key is left out when there are none (SVF-R-2).

### 7.4 SP export

- **`SpViewStore.findExportComments(membershipIds, stepPosition)`**: one statement for at most 200 ids.
  - Base: `assessment_comments` joined to `result_assessments` (`timeline_result_id IN (…)`, `step_position = ?`).
  - Keeps only `visible_to_program_at IS NOT NULL`, `deleted_at IS NULL`, `state <> 'withdrawn'`: the SP view's visible-comment rule (`sp-view.store.ts:394`, `visibleCount`).
  - Selects `commentId`, `membershipId`, `fieldKey`, `body`, `state` and `createdAt`.
  - **One** LEFT JOIN on the comment's latest response (the newest `sp_comment_responses` row, as the admin store finds it, `comments-export.store.ts:85-160`) gives `kind`, `body`, `responder_name` and `responded_at` (JS-7).
  - One LEFT JOIN on `comment_clarification_answers` **whose `response_id` is that latest response's id** gives the answer body. Its presence is `latestAnswered`, the same rule `programSideState` gets from `sp-thread.ts:144-150`. An answer to an older response never shows (JD-7).
  - **No author, nickname or email column is selected** (SVF-R-8).
- **`sp-export.rows.ts`** (pure):
  - `SP_EXPORT_HEADER`: the 14 columns of § 6.2.
  - `spExportRows(row, comments, fields)` reuses `textCell` and `romeMinute` (`comments-export.rows.ts`), `RESPONSE_LABELS` (`sp-csv.ts`), `COMMENT_STATE_LABELS` (`comments-export.rows.ts`) and `programSideState` (`sp-state.ts`).
  - Comments are ordered by field order, then field key, then date, then id. A result with none gives one row whose comment columns are empty.
  - Every cell is a plain value; the writer never writes a formula (`xlsx-writer.ts:3`).
- **`SpCommentsExportService.prepare(session, timelineId, programId, filters)`**:
  1. `listed()` gives the program, the step context and the filtered records. Scope, 404 and 400 are the list's own.
  2. The field labels come from `FIELD_CATALOG_SOURCE.forYear(cycle year)` through the exported `fieldLabels`. The cycle year is read with `COMMENTS_EXPORT_STORE.findCycleYear` (a read-only statement). A missing catalog keeps the field keys as labels, as the admin export does.
  3. It returns `{ fileName, rows }`. `rows` is an async generator over pages of 200 records, one `findExportComments` call per page. When the programs step has not started (`commentsVisibleIn` is false), **or the timeline has no assessors' step (`assessmentStepPosition` is null)**, no comment statement runs and every result gets its empty row (JD-6).
- **Controller**: the same pattern as the admin `download` (`comments-export.controller.ts:65-95`). `prepare()` runs first, so its errors still get the envelope. Then headers, then `writeXlsx`. A rejection after the headers destroys the socket.

### 7.5 Error handling and observability

| Event | Behavior | Log (ids and counts only) |
|---|---|---|
| Export written | 200 | `sp_comments_export` `{ timelineId, programId, results, rows, ms }` |
| Failure mid-stream | Socket destroyed | `sp_comments_export_failed` `{ timelineId, programId }` + error name |
| Backfill read throws | Row stays unread | `lead_center_backfill_read_failed` `{ id }` |
| Backfill done | — | `lead_center_backfill` `{ scanned, filled, empty, failed }` |

## 8. Frontend / UX Component Architecture

n/a: back end only. The front reads `front-contract.md`: the filter appears by itself once `options.centers` arrives (`client/src/app/core/api/sp.models.ts`), and Yeck adds the export button.

## 9. Shared Contracts

- `front-contract.md` (new, in this folder): the `center` param (case-sensitive), the `options.centers` shape and the rule for leaving it out, the export URL and query, the 14 columns, the file name, the errors, and the fact that mine/submitters/editors are still closed. It also says the export must be **fetched as a blob with the SP session header**: a plain `<a href>` cannot send the header (`client/src/app/core/api/sp-api.ts:51-69`, JS-5).
- `docs/qa-context.md`: one line for the rule "the SP export shows no assessor, no email and no internal outcome", with its source.

## 10. Design Decisions

| ID | Decision | Why | Rejected |
|---|---|---|---|
| DD-1 | Store the center on `timeline_results` (0028) | The list stays one SQL statement with no DynamoDB read (SVF-NFR-1). Same pattern as `title` (0009) | Reading snapshots per list call (proposal option B); asking Reporting for it (option C) |
| DD-2 | A `lead_center_read_at` marker instead of "fill while NULL" | A result with no lead center would otherwise be read again on every start, forever | Keying on `lead_center_id IS NULL`, like the title backfill does |
| DD-3 | Filter by center in memory, in the service | Status is already filtered there (it is derived in TypeScript); the same place keeps options and filters consistent | A SQL `WHERE`: half the filters in SQL and half in memory, with the options needing a second query |
| DD-4 | The latest membership's center, through a LEFT JOIN on the round-2 row | SVF-R-6 + LRL-R-3: the same membership owns the result. The unique index guarantees at most one match | A correlated subquery per column (two subqueries instead of one join) |
| DD-5 | The SP export reads through its **own** store statement, never the admin `findRows` | The admin statement selects author nicknames. Not selecting them makes the leak impossible, not merely filtered (SVF-R-8) | `rowsFor` with an `audience` switch (the proposal's first idea): the assessor data would still be read and only hidden |
| DD-6 | The export calls the list's `listed()` | "The same results as the list" holds by construction (SVF-R-7) | Re-implementing scope and filters in the export |
| DD-7 | `Comment state` = `programSideState` | The SP view's rule (DD-11, round 2): Lead, TPB and PPU outcomes never show to the program | The stored state |
| DD-8 | Reuse `writeXlsx`, `textCell`, `romeMinute`, `RESPONSE_LABELS`, `COMMENT_STATE_LABELS` and `fieldLabels` | One xlsx behavior (streaming, cut-on-failure, cell limits) for admin and SP. The only admin edit is one `export` keyword | A second writer |

Reversion challenge (Step 2.3): **n/a**. No decision removes, disables or inverts shipped behavior. The admin export keeps every path, and `request_clarification` handling is untouched.

## 11. Premise Ledger

Verified: 13 · `UNVERIFIED`: 0 (P-2 and P-5 were settled by both judgment-day judges; P-5's real-snapshot check stays in T-6)
Blast-radius triggers: `consumer` (response shape of the SP list, a stored field, an exported helper) · `shared-state` (the membership insert, which every load path uses). `live-path` does not apply: no user action branches. The list and export routes are single dispatch (`sp-view.controller.ts`).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | The SP list filters status and type in memory and builds options from every listed row | location | `server/src/assessment/sp-view/sp-view.service.ts:284-304` | fbd41d10 | DD-3 changes (filter in SQL); High | — |
| P-2 | Unknown query params get a 400 (whitelist + `forbidNonWhitelisted`) | other | `server/src/common/configure-app.ts:70-72` (`whitelist: true, forbidNonWhitelisted: true`), found by both judges | fbd41d10 | SVF-R-3 needs an explicit refusal; Low | — |
| P-3 | Every membership is inserted through one path: `loads.unit-of-work.ts:608` → `loads.store.ts:988`, spreading `...membership` | shared-state | `git grep -n "insert(timelineResults)\|insertMembership(" -- server/src` (non-spec): `loads.store.ts:354` (port), `:983/988` (adapter), `loads.unit-of-work.ts:608` (only caller); spread at `loads.unit-of-work.ts:584` | fbd41d10 | T-1 must touch another insert; High | — |
| P-4 | `LotMembership` is declared in `loads.unit-of-work.ts` and built in `load-runner.ts` and `loads.unit-of-work.spec.ts`. `ai-enqueue.service.ts` uses a different `AiLotMembership` | consumer | `grep -rn "interface LotMembership\|interface AiLotMembership" server/src/ingestion` → `loads.unit-of-work.ts:135`, `ai-enqueue.service.ts:44`. Builders per judge A: `load-runner.ts:530,649`, `loads.unit-of-work.spec.ts` | fbd41d10 | With required fields, those builders break; that is why the fields are optional; Low | — |
| P-5 | The snapshot's `contributors.lead_center` is a center code string (null with no leading row), labelled at `labels.centers[code]` (a label may be null) | data-env | `onecgiar_pr/onecgiar-pr-server/src/api/qa-catalog/qa-results.golden-bindings.spec.ts:141` (`'CENTER-02'`), `:152` (null); `values/label-collector.ts:62-63` (`String(id)`); `server/src/ingestion/results-feed.port.ts:51` (`FeedLabels`) | fbd41d10 / onecgiar_pr working tree | The parser takes the wrong value: no centers on qatest; Low (the parser also accepts numbers). The T-6 qatest walk still reads a real snapshot through `options.centers` | — |
| P-6 | `SpResultsResponse` / `SpResultsFilters` are read only by the SP controller and service | consumer | `git grep -n "SpResultsResponse\|SpResultsFilters" -- server client` → `sp-view.controller.ts:50,114`, `sp-view.service.ts:88,119,248,249` | fbd41d10 | Other readers would need the new field; Low | — |
| P-7 | The front sends `center` and shows the filter only when `options.centers` exists | consumer | `client/src/app/core/api/sp.models.ts` (`SP_EXTRA_FILTER_PARAM.centers = 'center'`, `centers?: SpKeyLabel[]`), `client/src/app/core/api/sp-api.ts:21` (`LIST_PARAMS`) | fbd41d10 | Param or key name changes; High | — |
| P-8 | `fieldLabels` is module-private and has one caller | consumer | `git grep -n "fieldLabels" -- server` → `comments-export.service.ts:105` (call), `:199` (definition) | fbd41d10 | — (adding `export` changes no caller); Low | — |
| P-9 | The admin export selects author nicknames, which is why the SP export does not reuse its store | location | `grep -n "authorNickname\|authorAsAdmin\|nickname" comments-export.rows.ts comments-export.store.ts` → `rows.ts:59-60, :157, :191-192`; `store.ts:115-116` (JS-1) | fbd41d10 | DD-5 could reuse it; Low | — |
| P-10 | `writeXlsx` writes plain values, never formulas, and leaves the zip broken on failure | location | `server/src/assessment/comments-export/xlsx-writer.ts:3`, `:25-29` | fbd41d10 | SVF-R-8/9 need their own neutralization; High | — |
| P-11 | The program-side state hides review outcomes | location | `server/src/assessment/sp-view/sp-state.ts:13-35` | fbd41d10 | DD-7 changes; High | — |
| P-12 | `(timeline_id, result_code, entry_round)` is unique, so the round-2 join matches at most one row | existence | `server/src/database/drizzle/schema/timeline-results.ts:164-168`, `unique('uq_timeline_results_timeline_code_round')` | fbd41d10 | The join could duplicate rows; High | — |
| P-13 | Drizzle skips a migration whose journal `when` is not later than the last one applied. dev already holds 0022, 0024 and 0025, the latest `when` being 1797332916103 | data-env | `node_modules/drizzle-orm/mysql-core/dialect.js:45` (judge B: `lastApplied.created_at < migration.folderMillis`); `git show origin/dev:server/drizzle/meta/_journal.json \| grep -E '"tag"\|"when"'` (run 2026-12-15) | origin/dev at 2026-12-15 | 0028 or a later 0026/0027 is silently not applied on qatest; High → JD-1 fix in § 5 | — |

## 12. Budget (tripwire for `/akili-execute`)

| Measure | Expected |
|---|---|
| Tasks | 6 |
| Production LOC | ~820 (raised again by Santi at the T-4 gate, 2026-12-15: T-4 measured ~316 against 150, mostly comments, types and formatting). Before that ~650 (raised from ~470 by Santi at the T-3 gate, 2026-12-15: T-2 and T-3 measured ~220 and ~119 against 120 and 70). Original split: migration + schema + load 80 · backfill 120 · list 70 · export core 150 · route 50 |
| Test LOC | ~540 (one suite per defect class, KZ-auth--user-management--core-2) |
| Review rounds | 7 (one per task, plus one margin) |
