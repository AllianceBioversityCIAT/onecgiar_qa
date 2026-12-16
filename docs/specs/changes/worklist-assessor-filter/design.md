# Worklist filter by assessor (F-095 back) — Design

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/worklist-assessor-filter` |
| Status | Draft — awaiting Santi |
| Depth | Lite |
| Stack skills | `nestjs`, `nestjs-feature`, `nestjs-testing`, `nestjs-data` |

## Summary

The filter mirrors the `assessedBy` row rule in SQL, and the options read the same rule over the caller's scope. Nothing is stored; no migration (0029 stays free).

## API (additive)

| Route | Change |
|---|---|
| `GET /api/v1/timelines/:timelineId/worklist` | Query `assessedBy`: positive integers, comma-separated, max 50 (same DTO rules as `programId`) |
| `GET /api/v1/timelines/:timelineId/worklist/options` | New `assessors: Array<{ id: number; nickname: string \| null }>` |

`assessors` uses the row's person shape (`ReviewerAuthor` without `admin`), not `{ key, label }`, so the front labels a missing nickname with the same `reviewerLabel` ("Assessor #<id>", F-055) it uses for the rows.

## Backend

| Layer | Change |
|---|---|
| `dto/worklist.query.ts` | `assessedBy?: number[]`, copy of the `programId` decorators |
| `worklist.controller.ts` | pass `assessorIds: query.assessedBy`; options description names assessors |
| `worklist.service.ts` | `WorklistQuery.assessorIds`; `filters.assessorIds`; the scope object built by one private helper shared by `list` and `options`; `options` adds `assessors` from `store.findAssessors(scope)` (`[]` when the caller has no enabled role) |
| `worklist.store.ts` | `WorklistFilters.assessorIds` (required, so a missed caller fails the build); `filterWhere` adds the predicate below; new `findAssessors(scope)` on the interface and the Drizzle adapter |
| `models/worklist.model.ts` | `WorklistAssessorModel` + `assessors` on `WorklistOptionsModel` |
| `test/support/in-memory-assessment.ts` | same filter and `findAssessors` over `listed(scope)` |

Filter predicate (`ids` = the deduplicated `assessorIds`; none = no predicate):

```sql
CASE WHEN t.entry_round <= 1
  THEN EXISTS (SELECT 1 FROM assessment_reviewers r
               WHERE r.assessment_id = a.id AND r.user_id IN (:ids))
  ELSE a.finished_by IN (:ids)
END
```

`a` is the assessment already joined at the current step (`buildPageQuery`), the same one the row's `assessedBy` reads (`worklist.store.ts:799-806`, `:912-923`). A row with no assessment (`a.id` NULL) matches nothing.

`findAssessors(scope)` — two reads over `scopeWhere({ ...scope, hideAutoValidated: false })` with the same current-step join, merged and deduplicated in TS:
1. round ≤ 1: `assessment_reviewers` ⋈ `users` on the joined `a.id` → `(user_id, nickname)`;
2. round ≥ 2: `a.finished_by` ⋈ `users` → `(id, nickname)`.

Sorted by nickname (case-insensitive, `null` last), then id.

## Decisions

| ID | Decision | Why | Rejected |
|---|---|---|---|
| DD-1 | Match the row's `assessedBy` exactly (round 1 reviewers, round 2 finisher, current step) | What the user filters is the column they see | All reviewers of every step |
| DD-2 | Options list only users who appear on rows in scope | Every option returns at least one row; no list of people the caller cannot see working | All assigned reviewers of the timeline |
| DD-3 | `{ id, nickname }`, not `{ key, label }` | Reuse the front's person label and null fallback | Server-side "Assessor #id" string |

## Premise Ledger

Count: 6 verified · 0 `UNVERIFIED`. Blast-radius triggers: `consumer` (options shape gains a key; `WorklistStore` gains a method → P-5); `live-path`, `shared-state` none (read-only).

| # | Claim | Class | Citation (as run) | Verified at | If false |
|---|---|---|---|---|---|
| P-1 | Row `assessedBy` = round-1 reviewers of the current-step assessment, round-2 finisher | location | `worklist.store.ts:799-806` (join at `currentStepSql`), `:877-923` | `f683e083` | Filter disagrees with the column (High) |
| P-2 | The program filter and its options are already offered to assessors, scoped | existence | `worklist.service.ts:566-585`; `client/.../results-view.html:53` (no role gate) | `f683e083` | WAF-R-3 needs work (Low) |
| P-3 | `programId` DTO rules to copy | location | `dto/worklist.query.ts:65-76`, `MAX_CSV_VALUES = 50` at `:27` | `f683e083` | — |
| P-4 | The front labels a person `{id, nickname}` with "Assessor #<id>" when nickname is null | existence | `client/src/app/core/api/acting-role.ts:104-131` | `f683e083` | DD-3 falls (Low) |
| P-5 | `WorklistStore` is implemented by the Drizzle adapter and the e2e in-memory store only | consumer | `rg "implements WorklistStore"` → `worklist.store.ts:454`, `test/support/in-memory-assessment.ts:566` | `f683e083` | Build breaks elsewhere (Low: compiler catches) |
| P-6 | Counters ignore filters | location | `worklist.service.ts:455-456` | `f683e083` | — |

## Budget

| Item | Estimate |
|---|---|
| Tasks | 2 |
| LOC (incl. tests and contract) | ~350 |
| Review rounds | 2 |
