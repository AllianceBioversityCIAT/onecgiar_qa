# Worklist filter by assessor (F-095 back) — Tasks

| Field | Value |
|---|---|
| Budget | 2 tasks · ~350 LOC · 2 review rounds |
| Branch | `feat/worklist-assessor-filter` (from `origin/staging`); push only, no merge |

T-1 → T-2

## T-1: Server — `assessedBy` filter and `assessors` option

- **Status:** [ ]
- **Requirements:** WAF-R-1, WAF-R-2, WAF-NFR-1..2
- **Design refs:** API, Backend, DD-1..DD-3, P-1..P-6
- **Scope:** files in design "Backend". Not touched: `client/`, migrations, counters, any write route.
- **Tests:**
  - `worklist.store.spec.ts` (SQL shape): with `assessorIds` the page SQL holds the `CASE … EXISTS … assessment_reviewers … finished_by IN` predicate; without, it does not. `findAssessors` SQL reads `assessment_reviewers` and `finished_by` under the scope condition.
  - `worklist.service.spec.ts`: `assessorIds` reach `filters` deduplicated; `options` returns `assessors` sorted (nickname ci, null last, id) and `[]` for a caller with no enabled role.
  - `test/assessment-worklist.e2e-spec.ts` (in-memory): the WAF-R-1 scenario (A, B, C, D), `assessedBy=7,9`, AND with `programId`, counters unchanged, `assessedBy=abc` → 400; options for a reviewer scoped to one program list only that program's assessors.
- **Verification:** `cd server && pnpm vitest run src/assessment/worklist && pnpm test:e2e -- assessment-worklist && pnpm build`.
- **Falsifier:** round-2 branch reads reviewers instead of finisher → C missing (red); filter applied to `countByStatus` → counters case red; options without scope → scoped-reviewer case red.
- **Review:** checklist.
- **Skills:** nestjs-feature, nestjs-data, nestjs-testing, tdd

## T-2: `front-contract.md` for Yeck

- **Status:** [ ]
- **Requirements:** WAF-R-1..3 (communicated)
- **Scope:** `docs/specs/changes/worklist-assessor-filter/front-contract.md`: params, options shape (example from a T-1 test output), label rule, program filter note.
- **Review:** skip-eligible (doc; example from test output).
