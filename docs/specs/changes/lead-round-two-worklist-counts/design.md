# Lead round-2 count of core comments to decide — Design

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/lead-round-two-worklist-counts` |
| Requirements | `requirements.md` (Phase 1 approved by Santi, 2026-12-20; Q-1, Q-2, Q-3, Q-5, Q-6 defaults confirmed by "1" = Continue, as the gate stated) |
| Status | Draft |
| Verified at | `origin/staging` `6335ef01` |
| Skills | nestjs-feature, nestjs-data, nestjs-testing (backend route: `backend-routing.md` not read — `none — project conventions` beyond the Skill Map); angular-developer, tailwind-design-system, spartan, impeccable-bridge (UI) |
| Last updated | 2026-12-20 |

## 1. Executive summary

The server computes three per-row numbers (disagreed pending, accepted unchanged pending, accepted changed) with **correlated subqueries added as columns of the page statement**, and four totals as **summed columns of the counters statement**. The filter and the sort reuse the same expressions. No migration, no new statement. The front adds one card component beside the ring, one table column (and its phone variant), one `qa-multi-select` filter, and a default sort for the Lead. The review page is not touched.

## 2. Counting rule (the one place)

A **thread comment** of a round-2 row `t` = a row of `assessment_comments` with `assessment_id = prevA.id` (the previous membership's step-1 assessment, the same set the Lead's thread reads, P-1), `withdrawn_at IS NULL`, `deleted_at IS NULL`, whose `field_key` is **core** for the row (P-4).

| Kind | Condition on a thread comment | Mirrors |
|---|---|---|
| Lead-decided | A `comment_decisions` row with `comment_id` = the comment and `role_code = 'LEAD_ASSESSOR'` (unique per comment and role) | `findRoundOneThread(previous, LEAD_ASSESSOR)` → `decision` (P-2) |
| Field approved by the Lead (Q-1) | `assessment_field_validations` row of the Lead's step-3 assessment for that field with `validated = true` | Lead's stored green (P-6) |
| **Disagreed pending** | `state IN ('disagreed','open','clarification_requested')` AND not Lead-decided | `isDecisionRequired` + `isPendingItem` (P-3) |
| **Accepted unchanged pending** | `state IN ('accepted','accepted_with_comment')` AND `field_key` not in `t.changed_fields` AND not Lead-decided AND field not approved by the Lead | `acceptedButSame` + Q-1 (P-5) |
| **Accepted changed** (open) | `state IN ('accepted','accepted_with_comment')` AND `field_key` in `t.changed_fields` AND not Lead-decided | column text "check the changes" |
| In scope (for Y) | Disagreed states or accepted-unchanged condition, decided or not | — |
| Decided | In scope AND not pending | — |

**Ended review (Q-6):** when the row's Lead step-3 assessment is not `pending` (ended) — or the row has no open round-2 work (`membershipStatus` ended / step 3 closed, the negation of the ring's `not_yet` condition, P-7, reusing `leadRowStatusSql`) — every pending number is 0 and its in-scope comments count as decided.

Only rows with `entry_round = 2` get numbers; others read 0 (SQL `CASE`).

### 2.1 Parity table server ↔ review page (LWC-R-8)

Front facts: `pending` = `isPendingItem(t)` (`field-state.ts:94`), `unchanged` = `acceptedButSame` (`review.mapper.ts:709`), both on core assessed fields only (`toThreadVm` returns `[]` for non-assessed, `acceptedUnchangedOf` needs `f.core`).

| # | Case | Review page shows | Server counts | Same? |
|---|---|---|---|---|
| 1 | Core, Disagree, no decision | "to decide" | disagreed pending +1 | yes |
| 2 | Core, Disagree, Agree chosen | decided (Agree) | decided +1 | yes |
| 3 | Core, Disagree, Escalate chosen | decided (Escalate) | decided +1 | yes |
| 4 | Core, `clarification_requested`, no decision | "to decide" | disagreed pending +1 (Q-2) | yes |
| 5 | Core, `open` (never answered), no decision | "to decide" | disagreed pending +1 (Q-5) | yes |
| 6 | Core, Accept, field unchanged, no decision, field grey | ⚠️, not "to decide" | accepted unchanged pending +1 | yes |
| 7 | Core, Accept with comment, unchanged, no decision | ⚠️ | accepted unchanged pending +1 | yes |
| 8 | Core, Accept, unchanged, Escalate or Not implemented chosen | ⚠️ + decision | decided +1 | yes (⚠️ stays drawn; the decision is shown beside it) |
| 9 | Core, Accept, unchanged, field approved green, no option | ⚠️ on a green field | decided +1 (Q-1) | **by rule Q-1** — the page still draws ⚠️; documented, not a mismatch of "pending" |
| 10 | Core, Accept, field changed, no decision | nothing to decide; "Updated" chip | accepted changed +1, not pending | yes |
| 11 | Core, Accept, field changed, Escalate chosen | decision | not counted (outside Y) | yes |
| 12 | Non-core field, any state | not in Lead thread (core scope) / no ⚠️ | not counted | yes |
| 13 | Withdrawn comment | not in thread | not counted | yes |
| 14 | Deleted comment | not in thread | not counted | yes |
| 15 | Lead's own round-2 comment | own comment block, not thread | not counted (other assessment) | yes |
| 16 | Review ended (Lead row not pending) | read-only, nothing decidable | 0 pending, all decided (Q-6) | yes |
| 17 | Round-1 row | no Lead thread | 0, no block drawn | yes |
| 18 | Round-2 row whose previous membership has no step-1 assessment | empty thread | 0 | yes |
| 19 | Field config core flag changed after round 1 | page reads the Lead row's pinned version, else the cycle's effective one | SQL reads the same version (P-4) | yes if P-4 holds — T1 settles |

19 rows. `tasks.md` T2 carries the check `19 rows, 0 missing` (KZ-changes--round-one-finish-all-fields-1).

## 3. Architecture overview

No new module. `WorklistStore` (SQL) → `WorklistService` (mapping, counters) → `WorklistController` (query DTO) → front `ResultsStore` → `ResultsView` (card, filter) and `ResultsTable` (column). Same container view as TRD § 4.

## 4. Extended directory structure

```
server/src/assessment/
  lead-pending.sql.ts                 NEW  SQL builders for the kinds (pure, literals only, like leadEscalatedSql)
  worklist.store.ts                   page + counters columns, filter, sort key
  worklist.service.ts                 row block, counters block, filter parse
  models/worklist.model.ts            OpenAPI: row `leadPending`, counters `leadComments`
  dto/worklist.query.ts               `leadPending` filter param, sort key `leadPending`
  worklist-cursor.ts                  numeric sort key
  worklist.store-lead-pending.spec.ts NEW  SQL text, parity cases, statement count
  worklist.service.spec.ts            mapping + counters ignore filters
client/src/app/core/api/assessment.models.ts           types
client/src/app/pages/workspace/results/
  lead-decision-card.ts (+ .spec.ts)  NEW  the card
  lead-decision-cell.ts (+ .spec.ts)  NEW  chips/text used by the column and the phone card
  results-table.ts                    column + phone row
  results-view.ts / .html             card placement, filter, default sort
  results-store.ts, results-filters-memory.ts, results.mapper.ts   filter + row mapping
```

Not touched: `pages/workspace/review/**`, `pages/workspace/cycle/**`, `round-two-lead-summary.ts`, decision routes, `round-two-rules.ts`.

## 5. Data model

No change, no migration. Reads: `assessment_comments` (index `idx_assessment_comments_assessment_field` on assessment + field, `assessment-comments.ts:85`), `comment_decisions` (unique `uq_comment_decisions_comment_role`, `comment-decisions.ts:68`), `assessment_field_validations`, `result_assessments`, `timeline_results.changed_fields` (JSON, ≤ 96 keys, `timeline-results.ts:231`), field config version items.

## 6. API design

| Method | Path | Roles (scope) | Request | Response | Errors |
|---|---|---|---|---|---|
| GET | existing worklist route | unchanged | + `leadPending=disagreed,accepted_unchanged,none` (CSV, optional); + `sort=leadPending:asc|desc` | row + `leadPending: { disagreed, acceptedUnchanged, acceptedChanged }` (round-2 rows; zeros otherwise); `counters.leadComments: { disagreedPending, acceptedUnchangedPending, decided, total }` | 400 on an unknown filter or sort value (as today) |

`none` = round-2 row with 0 pending. The block is present on every row and caller kind (like `roundTwoLead`); the front decides who sees it.

## 7. Backend module design

- `lead-pending.sql.ts`: builders taking the membership table alias, returning the three per-row count expressions, the per-row "pending" expression (sum), and the in-scope/decided expressions. Literals only, nothing bound (same discipline as `leadEscalatedSql`, `worklist.store.ts:381`). The Lead step row is reached through `timeline_steps.audience = 'lead_assessors'` like `stepEscalatedSql`, never through the caller's current-step join (an Admin's current step may differ).
- Page statement (`buildPageQuery`): three new columns. Counters statement (`buildCountQuery`): four new `SUM(...)` columns, summed per group like `leadBucketSumSql` (DD-5 of the ring spec), then added across groups in the service.
- Filter: `filterWhere` adds `OR` of the chosen kinds (`disagreed > 0`, `acceptedUnchanged > 0`, `entry_round = 2 AND pending = 0`). Sort: `sortExpression` case `leadPending` = pending sum; added to `NUMERIC_SORT_KEYS` and the cursor.
- Service: maps numbers (MySQL returns strings for `SUM`, as the ring does), builds `leadComments`, `total = disagreedPending + acceptedUnchangedPending + decided`.
- Statement count: unchanged (page, counters, reviewers, options as today). The new spec counts the statements a page issues against a recording fake and pins the number.

## 8. Frontend / UX component architecture

Page mode: existing Results page (product UI, dense table). Environment class: `ENV-2` — Impeccable vendored per `impeccable-bridge` (to confirm at T6 by its Step 0 probe). Direction: the approved mockup; no new world.

| Component | Responsibility | States |
|---|---|---|
| `qa-lead-decision-card` | Big pending number, "X of Y decided", progress bar (`role="progressbar"`, `aria-valuenow`), two link-buttons that emit a filter value; help line | skeleton while loading (same as ring), hidden on error / no round 2 / missing key; 0 pending: full bar, links shown as plain text |
| `qa-lead-decision-cell` | Chips "N disagreed" (indigo `--st-indigo-*`), "N accepted, unchanged" (amber `--st-editing-bg` + `--warning`, ⚠️ icon as `review-accepted-unchanged.ts`), "Nothing left" (`--st-approved-*`, check icon), "Nothing to decide · check the changes" (`--text-3`) | empty for round-1 rows |
| `ResultsTable` | Column "Needs your decision", sortable header (`leadPending`); phone card row shows the cell | only when `showLeadColumn` input is true |
| `ResultsView` | Places the card in the counters row beside `qa-round-two-lead-summary` (wraps under it < 1024 px; above the list on phone); new `qa-multi-select` "Needs your decision"; default sort `leadPending:desc` when viewer is Lead/Admin, round-2 rows exist, and no sort in URL or memory | — |

Visibility rule (front): Lead (acting role) or Admin with no acting role, AND `counters.leadComments` present, AND `counters.leadComments.total > 0 || roundTwoLead counted > 0`. Tokens only from `docs/ux-ui/design.md` § 7; no hex.

## 9. Shared contracts

Client types mirror the two new blocks and the filter/sort values in `assessment.models.ts`. No env vars, no Reporting change.

## 10. Design decisions

| ID | Decision | Alternatives rejected | Consequence | Requirements |
|---|---|---|---|---|
| DD-1 | Count in SQL as columns of the existing page and counters statements | Front opens each result (N requests); separate endpoint (extra statement) | Same statement count; SQL must mirror the TS rule → parity table + spec | LWC-R-1, R-2, NFR-1, NFR-2 |
| DD-2 | Thread = comments of `prevA` (previous step-1 assessment), not the worklist's whole `chainComments` | Reuse `chainComments` (all steps, both memberships) | Matches the Lead thread exactly; Comments column keeps its meaning | LWC-R-8 |
| DD-3 | Disagreed pending uses the stored comment `state` (required states), not the latest response kind | Latest `sp_comment_responses.kind` | Same input `isDecisionRequired` reads; a clarification answered by the assessor reads `open` in both (P-3) | LWC-R-1, R-8 |
| DD-4 | Accepted uses stored `state IN (accepted, accepted_with_comment)`; the front's ⚠️ uses latest response kind — equal while no Lead decision exists (P-5) | Read response kind in SQL (extra subquery) | One fewer subquery; premise owned by T1 | LWC-R-8 |
| DD-5 | "Unchanged" = `NOT JSON_CONTAINS(changed_fields, JSON_QUOTE(field_key))`, NULL `changed_fields` = unchanged | Compare snapshots | Same set as `updated` per field (`assessment-view.ts:748,835`) | LWC-R-1 |
| DD-6 | Ended review → 0 pending, in-scope comments decided (Q-6) | Keep counting | Card reaches 0 when the Lead finishes | LWC-R-1, R-2 |
| DD-7 | Approved field resolves accepted-unchanged (Q-1) via the Lead's stored validation | Only an option resolves | Count can reach 0 for a Lead who validates; row 9 of the parity table documents the visual ⚠️ that remains | LWC-R-1 |
| DD-8 | Lead step row reached by audience, not by the caller's current step | Reuse page's `a` join | Admin sees the same numbers as the Lead (Q-3) | LWC-R-1, Q-3 |
| DD-9 | Front visibility by role and presence of the block; server sends the block to every caller | Server hides it per role | Additive, simple; older front ignores it | NFR-3, R-5 |
| DD-10 | New card component, ring untouched | Extend the ring | Ring spec and tests stay green | Non-goals |

No DD reverts delivered behavior (Step 2.3 not triggered): all additive; the only modified default is the Lead's sort when no order was chosen (LWC-R-4) — `results-view.spec.ts` default-sort cases for other roles stay pinned.

**Budget (tripwire):** 7 tasks · ~650 LOC production (server ~250, front ~400) + ~700 LOC tests (suites: SQL/parity cases, statement count, service mapping/counters, controller DTO, card, cell, table column, view default sort/filter) · 2 review rounds per task on T1–T2 (SQL), 1 on the rest.

## 11. Premise Ledger

Count: 9 verified, 2 UNVERIFIED (High: 2, Low: 0).
Blast-radius triggers: `consumer` fires (response shape of the worklist changes: new keys, filter, sort). `live-path` fires (user action: Lead opens Results). `shared-state` does not apply — no shared state written, read-only SQL.

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | The Lead's round-2 thread is the live comments of the previous membership's step-1 assessment | location | `server/src/assessment/assessment.service.ts:3545-3567` (`previous = membership.previousAssessmentId` → `findRoundOneThread(previous, LEAD_ASSESSOR)`); `assessment.store.ts:371-381` | 6335ef01 | DD-2 wrong set (High) | — |
| P-2 | A Lead decision is one `comment_decisions` row per comment and role `LEAD_ASSESSOR` | data-env | `comment-decisions.ts:68` unique (comment_id, role_code); thread joins `role_code = roleCode` `assessment.store.ts` (`buildEscalationThreadQuery` same join shape) | 6335ef01 | "decided" condition wrong (High) | — |
| P-3 | Required states are `disagreed`, `open`, `clarification_requested`; the page's "to decide" = `decisionRequired && !decision` on the stored state | location | `round-two-rules.ts:140-153`; `assessment-view.ts:687-692` (`isDecisionRequired(head.state)`); `field-state.ts:94-95` | 6335ef01 | Disagreed bucket ≠ page (High) | — |
| P-4 | The page's core flag for a round-2 row comes from the Lead row's pinned version (kept Core), else the cycle's effective version | data-env | `assessment.service.ts:2335-2375` (`assessedOf`), `4115-4147` (`configOf`, "Assessed, Core and AI input stay as kept"); the exact SQL route from `field_config_version` number to items is `UNVERIFIED — confirm at source before relying on it` | — | Core set differs on config changes (High) | T1 first step (read `fieldConfig.versionItems` / `latestVersionItems` and timeline override) |
| P-5 | While no Lead decision exists, stored `state` accepted/accepted_with_comment ⇔ latest response kind accept/accept_with_comment | data-env | `sp-state.ts:6-11` (`STATE_OF_KIND`); writer `sp-response.service.ts` / `sp-response.unit-of-work.ts` — `UNVERIFIED — confirm at source before relying on it` | — | Accepted bucket ≠ ⚠️ (High) | T1 first step (read the response writer) |
| P-6 | The Lead's green on a field is an `assessment_field_validations` row of the Lead's assessment with `validated = true` | location | `assessment-field-validations.ts:19-31`; Lead greens read via `findValidations(lead.id)` `assessment.service.ts:3571-3573` | 6335ef01 | Q-1 condition wrong (Low) | — |
| P-7 | The ring's "not yet assessed" already encodes "round 2 still open" in SQL: Lead row (reached by `leadStepSql`, audience `lead_assessors`) NULL or not `quality_assessed`/`escalated`, AND `t.ended_at IS NULL` AND `t.status = 'pending'`; `leadRowStatusSql` / `leadStepSql` are reusable | location | `worklist.store.ts:426-461` (`leadStepSql`, `leadRowStatusSql`, `leadBucketSumSql`) | 6335ef01 | Ended-review condition must be written anew (Low) | — |
| P-8 | `changed_fields` per row is the set the page reads as `updated` | location | `assessment-view.ts:748, 835`; `worklist.store.ts:891-892` | 6335ef01 | Unchanged test wrong (High) | — |
| P-9 | Page and counters are one statement each today; reviewers is one per page | location | `worklist.store.ts:888-930` (`buildPageQuery`), `939-970` (`buildCountQuery`), `buildReviewersQuery` "ONE statement" | 6335ef01 | NFR-1 baseline wrong (Low) | — |
| P-10 (live-path) | Lead opens Results → `WorklistController` → `WorklistService.list` → `store.page` (`buildPageQuery`) + `store.counters` (`buildCountQuery`); scope by `scopeWhere` (timeline, listed, latest in scope, auto-validated) | live-path | `worklist.store.ts:728-737` (`scopeWhere`), `888-970`; controller `worklist.controller.ts` | 6335ef01 | New columns not reached (High) | — |
| P-11 (consumer) | Readers of the worklist row / counters / sort keys: see list | consumer | `git grep -n "roundTwoLead" -- server client ':!*.md'` → `assessment.models.ts`, `results-view.{ts,html,spec.ts}`, `round-two-lead-summary{,.spec}.ts`, `review.mapper.ts`, `review-view.accepted-unchanged.spec.ts`, `comments-export.service.spec.ts`, `worklist.model.ts`, `worklist.service{,.spec}.ts`, `server/test/assessment-round-two-scope.e2e-spec.ts`, `server/test/assessment-worklist.e2e-spec.ts`, `server/test/openapi.e2e-spec.ts`; `git grep -ln "WORKLIST_SORT_KEYS\|'answered'" -- server/src client/src` → `dto/worklist.query.ts`, `worklist-cursor.ts`, `worklist.store{,.spec}.ts`, `worklist.service.spec.ts`, `results-table.ts`, `results-view{,.spec}.ts`, `assessment.models.ts`, `request-safety.interceptor.spec.ts` | 6335ef01 | A pinned shape breaks silently (Low) | copied into T1/T3/T4 `Consumers` |
