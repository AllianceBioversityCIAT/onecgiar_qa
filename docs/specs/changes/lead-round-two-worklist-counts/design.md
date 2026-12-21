# Lead round-2 count of core comments to decide — Design

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/lead-round-two-worklist-counts` |
| Requirements | `requirements.md` (Phase 1 approved by Santi, 2026-12-20; Q-1, Q-2, Q-3, Q-5, Q-6 defaults confirmed by "1" = Continue, as the gate stated) |
| Status | Draft — judgment round 1 fixes applied (S-1, S-2, S-3, W-1..W-6, I-1..I-4; `judgment.md`) |
| Late decision | S-2 (Santi, 2026-12-20, "Match the page"): **disagreed pending** counts on every field the Lead must decide — core, or every assessed field when the Lead scope is `all`; **accepted unchanged** stays core-only. Checked against LWC-R-1..R-8 and DD-1..DD-12: no clause contradicts it (LWC-R-1 "core" wording amended in `requirements.md`) |
| Verified at | `origin/staging` `6335ef01` |
| Skills | nestjs-feature, nestjs-data, nestjs-testing (`backend-routing.md` not read — `none — project conventions` beyond the Skill Map); angular-developer, tailwind-design-system, spartan, impeccable-bridge (UI) |
| Last updated | 2026-12-20 |

## 1. Executive summary

The server computes three per-row numbers (disagreed pending, accepted unchanged pending, accepted changed) with **correlated subqueries added as columns of the page statement**, and four totals — three as **summed columns of the counters statement** (disagreed pending, accepted unchanged pending, decided), `total` as their sum in the service. The filter and the sort reuse the same expressions. No migration, no new statement. The front adds one card component beside the ring, one table column (and its phone variant), one `qa-multi-select` filter, and a default sort for the Lead. The review page is not touched.

## 2. Counting rule (the one place)

**Thread comment** of a round-2 row `t` = a row of `assessment_comments` with `assessment_id = prevA.id`, where `prevA` is joined exactly as the page joins it (`prevA.timeline_result_id = t.previous_membership_id`, no step or timeline filter; the previous membership may sit on another timeline, P-1, P-12), `withdrawn_at IS NULL`, `deleted_at IS NULL`.

**Program state** of a comment = `programStateSql()` (`program-side-state.sql.ts:11-29`): the stored state, except that a review state written by a Lead/TPB/PPU end (`escalated`, `lead_sided_program`, `not_implemented`, …) is read back through the latest program response kind. While the review is open it equals the stored state (P-5); after the end it keeps each comment in its bucket, so `decided` and `total` never go down (S-1).

**Field facts** come from the field-config version the page reads (P-4): the Lead step row's `field_config_version` (number) + the timeline's `cycle_id` → `field_config_versions` → `field_config_version_items` for the row's `result_type_key`; with no Lead row, the cycle's latest version (`MAX(number)`). `assessed` = `visibility = 'assessed'`; `core` = `is_core`.

**Lead scope** = `all` when the previous membership's `end_reason = 'not_finished'`, else `core` (P-13). **Actionable field** = assessed AND (core OR scope `all`).

**Decisions possible** (the page's `!ended`, for a real Lead, P-7, P-14) = all of:
- the Lead step is `in_progress` by date, or `upcoming` and `t.moved_early_at IS NOT NULL` — the step state is a literal computed in the service (`audienceStepState('lead_assessors', timing)`), like `ppuStepClosed` / `programsStepStarted`;
- `t.status = 'pending'` (excludes auto-validated and ended memberships; `ended_at` is not tested, as `writeDecision` does not test it — RA-2/RB-1);
- the Lead step row is absent or `pending` (`quality_assessed`, `escalated`, `returned` = finished).

A null step state (timeline with no Lead step) reads "not possible" (RB-3). **Lead finished** = Lead step row present and not `pending`.

| Kind | Condition on a thread comment | Mirrors |
|---|---|---|
| Lead-decided | A `comment_decisions` row, `role_code = 'LEAD_ASSESSOR'` (unique per comment and role) | thread `decision` (P-2) |
| Field approved by the Lead (Q-1) | `assessment_field_validations` row of the Lead step assessment, field, `validated = true` | Lead's stored green (P-6) |
| In scope — disagreed | actionable field AND program state IN (`disagreed`, `open`, `clarification_requested`) | `isDecisionRequired` (P-3) |
| In scope — accepted unchanged | core assessed field AND program state IN (`accepted`, `accepted_with_comment`) AND field key NOT in `t.changed_fields` (NULL = unchanged) | `acceptedButSame` (P-5, P-8) |
| **Disagreed pending** | in scope — disagreed AND decisions possible AND not Lead-decided | `isPendingItem` |
| **Accepted unchanged pending** | in scope — accepted unchanged AND decisions possible AND not Lead-decided AND field not approved | ⚠️ with no decision, Q-1 |
| **Accepted changed** (open) | core assessed field AND program state accepted* AND field key in `changed_fields` AND decisions possible AND not Lead-decided | column text "check the changes" |
| Decided | in scope (either kind) AND (Lead-decided OR field approved for accepted unchanged OR Lead finished) | Q-1, Q-6 |
| Counted in `total` | decided OR pending. An in-scope comment on a row where decisions are not possible and the Lead has not finished (step upcoming not moved early, step closed untouched, auto-validated) is in neither, so the card never shows 100 % before the step opens (RA-1) | — |

Only rows with `entry_round = 2` get numbers; others read 0 (SQL `CASE`).

### 2.1 Parity table server ↔ the **Lead's** review page (LWC-R-8)

Front facts: `pending` = `isPendingItem(t)` (`field-state.ts:94`); `unchanged` = `acceptedButSame` (`review.mapper.ts:709`), core assessed only (`review.mapper.ts:716`); thread only on actionable fields (`assessment-view.ts:852`, `review.mapper.ts:773`); `ended` = `!decision.writable || finished` (`assessment.service.ts:3658`) empties `choices` (`assessment-view.ts:614`).

| # | Case | Lead's page shows | Server counts | Same? |
|---|---|---|---|---|
| 1 | Core, Disagree, no decision, step open | "to decide" | disagreed pending +1 | yes |
| 2 | Core, Disagree, Agree chosen | decided | decided +1 | yes |
| 3 | Core, Disagree, Escalate chosen | decided | decided +1 | yes |
| 4 | Core, `clarification_requested`, no decision | "to decide" | disagreed pending +1 (Q-2) | yes |
| 5 | Core, `open` (never answered, or clarification answered), no decision | "to decide" | disagreed pending +1 (Q-5) | yes |
| 6 | Core, Accept, unchanged, no decision, grey | ⚠️ | accepted unchanged pending +1 | yes |
| 7 | Core, Accept with comment, unchanged, no decision | ⚠️ | accepted unchanged pending +1 | yes |
| 8 | Core, Accept, unchanged, Escalate or Not implemented chosen | ⚠️ + decision | decided +1 | yes (⚠️ drawn beside the decision) |
| 9 | Core, Accept, unchanged, field approved, no option | ⚠️ on a green field | decided +1 (Q-1) | **differs by rule Q-1** (visual ⚠️ only) |
| 10 | Core, Accept, field changed, no decision | "Updated", nothing to decide | accepted changed +1, not in scope | yes |
| 11 | Core, Accept, field changed, decision chosen | decision | not counted | yes |
| 12 | Non-core assessed, Disagree, scope `core` | not in thread | not counted | yes |
| 13 | Non-core assessed, Disagree, scope `all` (previous ended `not_finished`), no decision | "to decide" (Agree only) | disagreed pending +1 (S-2) | yes |
| 14 | Non-core assessed, Accept, unchanged, scope `all` | no ⚠️ (core only) | not counted | yes |
| 15 | Withdrawn or deleted comment | not in thread | not counted | yes |
| 16 | Lead's own round-2 comment | own block | not counted (other assessment) | yes |
| 17 | Lead finished (`quality_assessed` / `escalated` / `returned`), comment now `escalated` / `lead_sided_program` / `not_implemented` | read-only, nothing decidable; ⚠️ may still be drawn | 0 pending; counted decided by program state (S-1, Q-6) | yes for pending; ⚠️ **differs by Q-6** |
| 18 | Step 3 upcoming by date, not moved early | read-only (`step_upcoming`) | 0 pending; not in `total` unless decided (RA-1) | yes |
| 19 | Step 3 upcoming, moved early | decidable | counted | yes |
| 20 | Step 3 closed by date | read-only (`step_closed`) | 0 pending; untouched comments not in `total` (RA-1) | yes |
| 21 | Auto-validated membership | read-only | 0 (status not `pending`); not in `total` | yes |
| 22 | Timeline with no Lead step (`no_step`) | read-only | 0 (null step state = not possible, RB-3) | yes |
| 23 | Round-1 row | no Lead thread | 0, no block drawn | yes |
| 24 | Previous membership has no step-1 assessment | empty thread | 0 | yes |
| 25 | Previous membership on another timeline | thread of that `prevA` | same `prevA` join | yes (P-12) |
| 26 | Core flag changed after round 1 | Lead row's pinned version, else cycle latest | same version route (P-4) | yes |
| 27 | Field assessed+core in config but absent from the catalog / not applicable to the type | no card, not counted on page | counted in SQL | **known gap** — not checkable in SQL; accepted risk, T-walk looks for it |
| 28 | Admin with no acting role | read-only page (0 "to decide") | Lead's numbers | **by design**: parity is with the Lead's page (W-1, Q-3) |
| 29 | Admin acting as Lead (`byAdmin`) on a closed step | writable whatever the step state | 0 pending (step closed) | **differs**: the worklist follows the real Lead's window; recorded |

29 rows. `tasks.md` carries the check `29 rows, 0 missing` in its own SQL task (T2 of this spec), per the copied-table convention of KZ-changes--round-one-finish-all-fields-1 (RA-4).

## 3. Architecture overview

No new module. `WorklistStore` (SQL) → `WorklistService` (step literal, mapping, counters) → `WorklistController` (query DTO) → front `ResultsStore` → `ResultsView` (card, filter) and `ResultsTable` (column). Same container view as TRD § 4.

## 4. Extended directory structure

```
server/src/assessment/
  lead-pending.sql.ts                 NEW  SQL builders for the kinds (pure, literals only, like leadEscalatedSql)
  worklist.store.ts                   page + counters columns, filter, sort key (WORKLIST_SORT_KEYS, NUMERIC_SORT_KEYS), export leadRowStatusSql
  worklist.service.ts                 Lead step-state literal, row block, counters block, filter parse
  models/worklist.model.ts            OpenAPI: row `leadPending`, counters `leadComments`
  dto/worklist.query.ts               `leadPending` filter param, sort value `leadPending`
  worklist.store-lead-pending.spec.ts NEW  SQL text, parity cases, statement count
  worklist.service.spec.ts            mapping, step literal, counters ignore filters
client/src/app/core/api/assessment.models.ts           types
client/src/app/pages/workspace/results/
  lead-decision-card.ts (+ .spec.ts)  NEW  the card
  lead-decision-cell.ts (+ .spec.ts)  NEW  chips/text used by the column and the phone card
  results-table.ts                    column + phone row
  results-view.ts / .html             card placement, filter, default sort
  results-store.ts, results-filters-memory.ts, results.mapper.ts   filter + row mapping
```

`worklist-cursor.ts` needs no edit: it imports the sort keys from `worklist.store.ts:57-77` (I-1). Not touched: `pages/workspace/review/**`, `pages/workspace/cycle/**`, `round-two-lead-summary.ts`, decision routes, `round-two-rules.ts`.

## 5. Data model

No change, no migration. Reads: `assessment_comments` (index `idx_assessment_comments_assessment_field`, `assessment-comments.ts:85`), `sp_comment_responses` (through `programStateSql`), `comment_decisions` (unique `uq_comment_decisions_comment_role`, `comment-decisions.ts:68`), `assessment_field_validations`, `result_assessments`, `timeline_results.changed_fields` and the previous membership's `end_reason` (through the existing `previous_membership_id` join, RB-2) (JSON, ≤ 96 keys, `timeline-results.ts:231`), `field_config_versions` (unique cycle + number), `field_config_version_items` (PK version, result type, field).

## 6. API design

| Method | Path | Roles (scope) | Request | Response | Errors |
|---|---|---|---|---|---|
| GET | existing worklist route | unchanged | + `leadPending=disagreed,accepted_unchanged,none` (CSV, optional); + `sort=leadPending` with the existing `dir=asc|desc` | row + `leadPending: { disagreed, acceptedUnchanged, acceptedChanged }` (round-2 rows; zeros otherwise); `counters.leadComments: { disagreedPending, acceptedUnchangedPending, decided, total }` | 400 on an unknown filter or sort value (as today) |

`none` = round-2 row with 0 pending. The block is present on every row and caller kind (like `roundTwoLead`); the front decides who sees it.

## 7. Backend module design

- `lead-pending.sql.ts`: builders taking the membership alias and the Lead-step-state literal, returning the three per-row count expressions, the pending sum, and the in-scope/decided expressions. Literals only, nothing bound (same discipline as `leadEscalatedSql`, `worklist.store.ts:381`). The Lead step row is reached through `leadStepSql()` (audience `lead_assessors`) and `leadRowStatusSql()` (now exported), never through the caller's current-step join.
- Service: computes `leadStepState = audienceStepState('lead_assessors', timing)` once per request (no statement: timing is already loaded, `worklist.service.ts:733-735`) and passes it in the scope.
- Page statement (`buildPageQuery`, `worklist.store.ts:882-939`): three new columns. Counters statement (`buildCountQuery`, `:964-994`): three new `SUM(...)` columns per group (disagreed pending, accepted unchanged pending, decided), added across groups in the service; no SQL `total` column (corrected at T-2, 2026-12-20: pending and decided are disjoint, so the sum equals the in-scope total without repeating the subqueries).
- To avoid repeating the correlated subqueries in SELECT, ORDER BY, keyset and filter (W-6), the page builds them once in a derived table joined on membership id when Drizzle allows it; otherwise repeat and pin an EXPLAIN check on qatest (T-gate).
- Filter: `filterWhere` adds `OR` of the chosen kinds (`disagreed > 0`, `acceptedUnchanged > 0`, `entry_round = 2 AND pending = 0`). Sort: `sortExpression` case `leadPending` = pending sum; key added to `WORKLIST_SORT_KEYS` and `NUMERIC_SORT_KEYS` (values cast with `Number`, `:1122`; cursor needs integer ≥ 0, `worklist-cursor.ts:67-69`).
- The store maps numbers (MySQL `SUM` returns strings, as for `roundTwoLead`); the service builds `leadComments`, `total = disagreedPending + acceptedUnchangedPending + decided`.
- `programStateSql()` names `assessment_comments` unaliased: the new subqueries must not alias that table; its nested response lookups (up to 3 per comment) are part of the cost DD-12 targets (RA-3).
- Statement count unchanged; the new spec counts the statements a page issues against a recording fake and pins the number.

## 8. Frontend / UX component architecture

Page mode: existing Results page (product UI, dense table). Environment class: to be read by `impeccable-bridge` Step 0 at the UI task (expected vendored). Direction: the approved mockup; no new world.

| Component | Responsibility | States |
|---|---|---|
| `qa-lead-decision-card` | Big pending number, "X of Y decided", progress bar (`role="progressbar"`, `aria-valuenow`), two link-buttons that emit a filter value; help line | skeleton while loading (as the ring); hidden on error / no round 2 / missing key; 0 pending: full bar, links as plain text |
| `qa-lead-decision-cell` | Chips "N disagreed" (indigo `--st-indigo-*`), "N accepted, unchanged" (amber `--st-editing-bg` + `--warning`, ⚠️ icon as `review-accepted-unchanged.ts`), "Nothing left" (`--st-approved-*`, check icon), "Nothing to decide · check the changes" (`--text-3`) | empty for round-1 rows |
| `ResultsTable` | Column "Needs your decision", sortable header (`leadPending`); phone card row shows the cell | only when `showLeadColumn` is true |
| `ResultsView` | Card in the counters row beside `qa-round-two-lead-summary` (wraps below < 1024 px; above the list on phone); `qa-multi-select` "Needs your decision"; default sort `leadPending` desc when the viewer qualifies, round-2 rows exist, and no sort in URL or memory | — |

**Visibility signal (I-3):** viewer qualifies when `store.timeline()?.roles.includes('LEAD_ASSESSOR')` (`results-view.ts:415`) or `isAdmin` (`results-view.ts:437`), AND `counters.leadComments` is present, AND `leadComments.total > 0` or the ring counted round-2 rows. Tokens only from `docs/ux-ui/design.md` § 7; no hex.

## 9. Shared contracts

Client types mirror the two new blocks and the filter/sort values in `assessment.models.ts`. No env vars, no Reporting change.

## 10. Design decisions

| ID | Decision | Alternatives rejected | Consequence | Requirements |
|---|---|---|---|---|
| DD-1 | Count in SQL as columns of the existing page and counters statements | Front opens each result; separate endpoint | Same statement count; SQL mirrors the TS rule → parity table + spec | LWC-R-1, R-2, NFR-1, NFR-2 |
| DD-2 | Thread = comments of `prevA` joined as the page does | Worklist `chainComments` (all steps) | Matches the Lead thread; Comments column keeps its meaning | LWC-R-8 |
| DD-3 | Classify by **program state** (`programStateSql`), not the stored state (S-1) | Stored state (moves at the Lead end); latest response kind only (misses `open` after answered clarification) | Buckets survive the end; progress never goes backwards; reuses the SP/worklist shared SQL | LWC-R-1, R-2, R-8 |
| DD-4 | Disagreed counts on actionable fields (core, or every assessed field when scope `all`); accepted unchanged core-only (S-2, Santi) | Core-only always | Parity for results carried "not finished" from round 1 | LWC-R-1, R-8 |
| DD-5 | "Unchanged" = key not in `changed_fields`, NULL = unchanged | Compare snapshots | Same set as per-field `updated` | LWC-R-1 |
| DD-6 | One "decisions possible" predicate: Lead step open by date or moved early, membership open and pending, Lead row absent or pending (S-3) | Lead row status only | Matches the real Lead's `ended`; `returned` is finished | LWC-R-1, R-8, Q-6 |
| DD-7 | Approved field resolves accepted unchanged (Q-1) | Only an option resolves | Count reaches 0 for a Lead who validates; row 9 documents the visual ⚠️ | LWC-R-1 |
| DD-8 | Lead step row reached by audience, not the caller's current step | Page's `a` join | Admin sees the Lead's numbers (Q-3); parity is with the Lead's page (rows 28, 29) | LWC-R-1, R-8 |
| DD-9 | Front visibility by role signal and presence of the block; server sends the block to every caller | Server hides it per role | Additive; older front ignores it | NFR-3, R-5 |
| DD-10 | New card component, ring untouched | Extend the ring | Ring spec and tests stay green | Non-goals |
| DD-11 | Lead step state as a request literal from the service | Recompute step dates in SQL | No new statement; same rule as `writeDecision` (`scope.ts:426-467`) | NFR-1, R-8 |
| DD-12 | Compute the subqueries once (derived table) where possible | Repeat in four places | Lower cost; fallback = repeat + EXPLAIN gate | NFR-4 |

No DD reverts delivered behavior (Step 2.3 not triggered): all additive; the only modified default is the Lead's sort when no order was chosen (LWC-R-4) — `results-view.spec.ts` default-sort cases for other roles stay pinned.

**Budget (tripwire):** 7 tasks · ~750 LOC production (server ~350, front ~400) + ~850 LOC tests (suites: SQL/parity cases ×29, statement count, step literal, service mapping/counters, controller DTO, card, cell, table column, view default sort/filter) · 2 review rounds per task on the SQL tasks, 1 on the rest. **Raised to ~3,200 LOC total (production + tests)** by Santi, 2026-12-20, at the T-2 tripwire (~2,090 after T-1, T-2, T-5; overrun is test coverage — 28 parity cases, twin, e2e pins — not scope).

## 11. Premise Ledger

Count: 14 verified, 0 UNVERIFIED (High: 0, Low: 0). Row 27 of § 2.1 is an accepted risk, not a premise.
Blast-radius triggers: `consumer` fires (worklist response shape, filter, sort change). `live-path` fires (Lead opens Results). `shared-state` does not apply — read-only SQL, no shared state written; `leadRowStatusSql` gains an export, its behavior does not change.

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | The Lead's round-2 thread is the live comments of `previousAssessmentId`, read with role `LEAD_ASSESSOR` | location | `assessment.service.ts:3545-3567`; thread filters `withdrawn_at`/`deleted_at` `assessment.store.ts:1230-1236` (judges A, B) | 6335ef01 | DD-2 wrong set (High) | — |
| P-2 | A Lead decision is one `comment_decisions` row per comment and role `LEAD_ASSESSOR` | data-env | `comment-decisions.ts:68`; thread join on `role_code` `assessment.store.ts:1310-1316` | 6335ef01 | "decided" wrong (High) | — |
| P-3 | Required states `disagreed`, `open`, `clarification_requested`; page "to decide" = `decisionRequired && !decision` | location | `round-two-rules.ts:140-153`; `assessment-view.ts:689-693`; `field-state.ts:94-95` | 6335ef01 | Disagreed bucket ≠ page (High) | — |
| P-4 | Core/assessed for a round-2 row: Lead row's pinned `field_config_version` (number) + cycle → `field_config_versions` (unique cycle, number) → items; no row → cycle latest (`listVersions(cycleId).at(-1)`); live overlay never changes Assessed/Core | data-env | `assessment.service.ts:2353-2361, 3822-3843`; `field-config.service.ts:810-834`; `live-visibility.ts:35-37`; `result-assessments.ts:57`; store already joins this way `assessment.store.ts:848, 857` (judges A W-2, B) | 6335ef01 | Core set differs (High) | — |
| P-5 | While the review is open, stored state accepted* ⇔ latest response kind accept*; the only state writers are the SP response, the clarification answer (→ `open`), withdraw, and the Lead/TPB/PPU end moves | data-env | `sp-response.service.ts:186, 230-233, 370-373, 401`; `assessment.store.ts:1676-1677, 2090`; `assessment.service.ts:1708, 1748, 1778` | 6335ef01 | Accepted bucket ≠ ⚠️ (High) | — |
| P-6 | The Lead's green is an `assessment_field_validations` row of the Lead's assessment, `validated = true` | location | `assessment-field-validations.ts:19-31`; Lead's own greens `findValidations(assessment.id)` `assessment.service.ts:4294` (W-4) | 6335ef01 | Q-1 wrong (Low) | — |
| P-7 | Reusable Lead-row SQL: `leadStepSql` (exported), `leadRowStatusSql` (not exported — T1 exports it); ring `not_yet` excludes only `quality_assessed`/`escalated` | location | `worklist.store.ts:426-461` | 6335ef01 | Builders must be duplicated (Low) | — |
| P-8 | `changed_fields` per row is the set the page reads as `updated` | location | `assessment-view.ts:748, 835`; `worklist.store.ts:891-892` | 6335ef01 | Unchanged test wrong (High) | — |
| P-9 | Page and counters are one statement each today | location | `worklist.store.ts:882-939` (`buildPageQuery`), `964-994` (`buildCountQuery`) | 6335ef01 | NFR-1 baseline wrong (Low) | — |
| P-10 (live-path) | Lead opens Results → `WorklistController` → `WorklistService.list` → `buildPageQuery` + `buildCountQuery`; scope by `scopeWhere` (timeline, listed, latest in scope, auto-validated) | live-path | `worklist.store.ts:728-737, 882-994`; `worklist.controller.ts` | 6335ef01 | New columns not reached (High) | — |
| P-11 (consumer) | Readers of the worklist row / counters / sort keys | consumer | `git grep -n "roundTwoLead" -- server client ':!*.md'` → `assessment.models.ts`, `results-view.{ts,html,spec.ts}`, `round-two-lead-summary{,.spec}.ts`, `review.mapper.ts`, `review-view.accepted-unchanged.spec.ts`, `comments-export.service.spec.ts`, `worklist.model.ts`, `worklist.service{,.spec}.ts`, `server/test/assessment-round-two-scope.e2e-spec.ts`, `server/test/assessment-worklist.e2e-spec.ts`, `server/test/openapi.e2e-spec.ts`; `git grep -ln "WORKLIST_SORT_KEYS\|'answered'" -- server/src client/src` → `dto/worklist.query.ts`, `worklist-cursor.ts`, `worklist.store{,.spec}.ts`, `worklist.service.spec.ts`, `results-table.ts`, `results-view{,.spec}.ts`, `assessment.models.ts`, `request-safety.interceptor.spec.ts`, `ui/badge/qa-badge.ts`, `ui/ui-gallery.ts`, `ui/ui-kit.spec.ts`, `pages/sp/sp-comment-thread.ts` | 6335ef01 | A pinned shape breaks silently (Low) | copied into T1/T3/T4 `Consumers` |
| P-12 | The page joins `prevA` on `t.previous_membership_id` with no step or timeline filter; the previous membership may be on another timeline | location | `assessment.store.ts:889` (judge A); `assessment.service.ts:564-569` | 6335ef01 | Thread set differs (High) | — |
| P-13 | Lead scope = `all` when the previous membership ended `not_finished`; then every assessed field is actionable and a disagreed non-core comment is required (Agree only) | location | `round-two-rules.ts:34-47, 184-186`; `assessment.service.ts:557-561`; `assessment-view.ts:831-834` | 6335ef01 | S-2 condition wrong (High) | — |
| P-14 | The page's `ended` = `!writeDecision(...).writable || finished`; not writable for admin read-only, auto-validated, `no_step`, step upcoming (unless moved early on an `earlyOpen` role) or closed; a `byAdmin` row writes whatever the step state | location | `assessment.service.ts:3658`; `scope.ts:426-467`; `assessment-view.ts:614` | 6335ef01 | S-3 predicate wrong (High) | — |
