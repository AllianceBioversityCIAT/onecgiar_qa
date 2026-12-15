# Worklist filter by assessor (F-095 back) — Requirements

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/worklist-assessor-filter` |
| Status | Draft — awaiting Santi |
| Type | Change |
| Deliverable | software |
| AI Agent | no |
| Depth | Lite |
| Approval Mode | gated |
| Source | F-095 (MG, 2026-12-15): "as assessor, I cannot filter results per SP and per assessor"; brief from `onecgiar-qa-a1` 2026-12-15 |
| Branch | `feat/worklist-assessor-filter` (from `origin/staging`) |

## Summary

The results list (`GET /timelines/:id/worklist`) can already be filtered by Science program, for every caller (the `programs` option is scoped to the caller, `worklist.service.ts:570-585`; the front shows the menu to every caller with an active role, `results-view.html:53`). It cannot be filtered by **who assessed** a result. This change adds that filter and the list of assessors to choose from. Back end only; the front reads `front-contract.md`.

## Current behavior

- Each row carries `assessedBy`: round 1 = every reviewer of the current-step assessment in order of first action (`assessment_reviewers`); round 2 = the assessment's finisher (`worklist.store.ts:912-923`).
- Filters: `status`, `programId`, `resultTypeKey`, `origin`, `q` (`worklist.controller.ts:83-92`). No assessor filter.
- `/worklist/options` returns `programs`, `resultTypes`, `statuses` (`worklist.service.ts:582-593`). No assessors.

## Functional requirements

### WAF-R-1: Filter rows by assessor

`GET /timelines/:id/worklist` SHALL accept `assessedBy=<userId>,<userId>` and list only the rows whose `assessedBy` holds at least one of those users.

- GIVEN round-1 row A reviewed by users 7 and 9, round-1 row B reviewed by 9 only, round-2 row C finished by 7, and row D nobody has assessed
- WHEN the caller asks `assessedBy=7`
- THEN A and C are listed, B and D are not
- AND `assessedBy=7,9` lists A, B and C
- AND it combines with every other filter by AND, and with sort and cursor like them
- AND the counters do not change (they ignore filters, F-010)
- BUT it must NOT widen the caller's scope: a row outside the scope is never listed
- AND an invalid value (not a positive integer, more than the CSV limit) is a 400 `VALIDATION_FAILED`, like `programId`

### WAF-R-2: Assessors to choose from

`GET /timelines/:id/worklist/options` SHALL return `assessors: [{ id, nickname }]`: every user that appears in `assessedBy` of a row inside the caller's scope on that timeline, once each, sorted by nickname (no nickname last, then by id).

- Nickname only, never an email. `nickname` may be `null` (the front labels it "Assessor #<id>", F-055).
- Only rows of the caller's scope count, Auto-validated included; filters do not apply.
- A caller with no enabled role gets `[]`, like the other lists.

### WAF-R-3: Science program filter for assessors

No change: already offered to assessors within their scope. Recorded so the front contract can say so.

## Non-functional

| ID | Requirement |
|---|---|
| WAF-NFR-1 | Additive: an older front ignores `assessors` and never sends `assessedBy`. No migration. |
| WAF-NFR-2 | Three extra statements per `/options` call (the load check that builds the scope's timing, and the two assessor reads), none per row; the page stays one statement (the filter is an `EXISTS` / `IN` predicate). Amended at T-1 review. |

## Defect classes → gate

| Defect class | Gate |
|---|---|
| Wrong rows (round 1 vs round 2 rule, OR across ids) | Store SQL-shape spec + e2e on the in-memory store, `pnpm test` / `test:e2e` in `server/` |
| Scope leak (filter or options outside scope) | e2e: reviewer with one program sees only that program's assessors |
| DTO / model mismatch | `pnpm build` (Nest + Swagger types) |
| Real MySQL behavior of the new SQL | No local DB (org rule) — qatest walk after the merge to dev |
