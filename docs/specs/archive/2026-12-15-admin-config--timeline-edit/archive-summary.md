# Archive Summary — Edit a QA timeline

## 1. Document Control

| Field | Value |
|---|---|
| Spec | Edit a QA timeline (Jira P2-3904 / P2-3936) |
| Branch | `feat/timeline-edit` |
| Archived by | `/akili-archive` on `docs/archive-done-specs-2026-12-15` (reconciliation against `main` `e27e415c`) |

## 2. Original Spec Path

`docs/specs/admin-config/timeline-edit/`

## 3. Archive Date

2026-12-15

## 4. Final Status

**Delivered; in production.** T-1…T-8 are `[x]` with Reviewer PASS. T-9 (HITL on MySQL) stays `[ ]`: **manual check never recorded — accepted by Santi 2026-12-15; code in production** (`server/drizzle/0004_timeline_edit.sql` on `main`). Owed check: the P-12 InnoDB proof — 5 overlapping `PATCH /timelines/:id` with the same `version`, one 200 and four 409 `TIMELINES_VERSION_STALE`. See `execution.md` § Archive Reconciliation.

## 5. Requirements Delivered

| Req | What | Evidence |
|---|---|---|
| FR-1…FR-5 | Edit route, step state, date and scope locks, creation rules on edit | T-2…T-7 unit + e2e |
| FR-6 | `waiting_for_load` hold | T-2, T-7 |
| FR-7…FR-11 | Apply at once, in-progress confirmation, stale refusal, audit record, no-op | T-4…T-7 |
| FR-12…FR-14 | Access, safe retries (idempotency), read model fields | T-6, T-7 |
| NFR-1…NFR-8 | Security, integrity, clock, performance (amended at T-4 gate), observability, audit | suites; NFR-3 on real InnoDB only through the owed T-9 |

## 6. Files Changed Summary

Migration `0004_timeline_edit.sql` (version, last edit, `timeline_audit_events`); `server/src/admin-config/timelines/*` (rules, view, store, unit of work, service, controller, DTO); error catalog; e2e `admin-config-timelines.e2e-spec.ts`; `front-contract.md`; `server/src/admin-config/AGENTS.md`. ≈ 6,700 server LOC vs ≈ 3,900 planned (accepted at the T-4 gate).

## 7. Test Evidence Summary

Last re-run at T-7: lint and build OK, unit 1962 passed, e2e 779 passed. No `test-report.md` — absence accepted.

## 8. Validation Summary

No `validation-report.md` — absence accepted. 13 Reviewer verdicts; 4 FAIL attempts (T-4 ×1, T-7 ×2, T-8 ×1), all fixed.

## 9. Accepted Warnings Or Follow-Ups

| # | Item | Owner |
|---|---|---|
| 1 | T-9 / P-12: concurrent-edit proof on InnoDB | Santi (qatest) |
| 2 | OQ-TE-1: a hold edit can close step 1 in the past | business owner |
| 3 | TRD § 5.1 / § 6 not updated for the edit | pending items in `docs/specs/kaizen/admin-config--timeline-edit.md` |
| 4 | Code nits: unit-of-work doc comment; pin `REQUIRED` in `update-timeline.dto.spec.ts` | later fix |

## 10. Historical Notes

- The T-4 gate let the Leader decide the open items and run T-5…T-8 without per-task pauses.
- Later fix: `bugfix/timeline-edit-noop-stale` (its own kaizen entry).
