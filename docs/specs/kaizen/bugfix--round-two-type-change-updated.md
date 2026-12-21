# Kaizen Entry — bugfix/round-two-type-change-updated

## Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/round-two-type-change-updated` |
| Date | 2026-12-21 |
| Branch | fix/round-two-type-change-updated (spec branch; apply-capable branch: `staging`) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 5 (T-1..T-4 code, T-5 HITL walk) plus 1 follow-up on T-3 | tasks.md, execution.md |
| Reviewer FAIL rework attempts | 0 | execution.md |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 | execution.md |
| Budget | ~340 prod / ~840 test LOC vs ~180 / ~320; 5 of 6 review rounds | execution.md — T-3 running totals |
| Runtime events | 0 worker events. One environment event: another session switched the shared checkout mid-run | execution.md — T-3 Issues |
| PRODUCT_BUGs | n/a (no `test-report.md`; per-task falsifiers plus the HITL walk stand in) | — |
| Validation FAIL / WARN | n/a (no `validation-report.md`; the T-5 walk stands in) | execution.md — T-5 |
| Tasks closed under `REVIEW_WAIVED` | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` | 0 (T-5 is a skip-eligible HITL walk) | execution.md |
| Escaped defects | 0 | execution.md — T-5 |
| Drift attributable | none (no drift report for this spec) | — |

## Lessons

None new. Both root causes found here already have a lesson; they are recorded as recurrences (P1, P2).

## Noted, not a lesson

- A second session checked out its branch in the shared main checkout while this run was between T-2 and T-3. The first T-3 evidence re-run therefore ran on the wrong branch (57 tsc errors, `typeChangeFields` missing). The Leader caught it on the error count and retook the run. `.agents/leader.md` already states "One AKILI session per checkout"; the other session broke it. One occurrence.
- On the `-dev` copy, a conflict resolution script used `python`, which this machine does not have. The next commands were not `&&`-gated, so the conflict markers were committed. The Leader fixed them with Edit in a follow-up commit before any push. No Python here is already noted (`changes/round-two-bring-in-choices`); resolve conflicts with Edit, then grep for markers before committing. One occurrence, caught.
- T-2 "Done when" said all four cases fail with the marker alone. The unlisted-field case and the two SQL text pins cannot, by construction. The Falsifier line named the right tests, so this is wording only. The gap is recorded in execution.md.
- The T-3 review advisory on malformed snapshots led to a real fix: the red run showed an array `values` written into the row as `['result_type_key', '0']`. An advisory that touches stored-data writes is worth a look before `dev`.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Add source `bugfix/round-two-type-change-updated`; recurrence 34 — the budget was ~180 prod / ~320 test LOC and the final total was ~340 / ~840. The copied backfill pattern (store port, Drizzle store, service, 12+6 specs) was sized as one small file. |
| Severity | High |
| Status | applied (2026-12-21) |

### P2

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-ingestion--timeline-sync-2 |
| Edit | Add source `bugfix/round-two-type-change-updated`; recurrence 4 — T-3's Consumers grep was `--include=*.spec.ts`, so it missed `server/test/support/without-title-backfill.ts`, which stubs every start-up backfill for the e2e apps. The Implementer found it. A provider-set consumer grep covers `server/test/**` too. |
| Severity | Medium |
| Status | applied (2026-12-21) |
