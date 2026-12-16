# Archive Summary — Step 1 assessment: worklist and field-by-field review

## 1. Document Control

| Field | Value |
|---|---|
| Spec | Step 1 assessment (P2-3910), FR-1…FR-25, NFR-1…NFR-8 |
| Branch | `feat/assessment-step-1`; client work on Yeck's branches |
| In production | `main` = `e27e415c` |
| Archived by | archive agent, `/akili-archive`, docs branch `docs/archive-done-specs-2026-12-15` |

## 2. Original Spec Path

`docs/specs/assessment/step-1-assessment/`

## 3. Archive Date

2026-12-15

## 4. Final Status

**Delivered to production, archived with open HITL checks.** T-1 to T-15 closed with a Reviewer PASS. T-17 to T-20 (client) were delivered outside the triad loop. T-16 (API HITL) and T-21 (UI HITL) were never recorded. Santi accepted the archive on 2026-12-15. See `execution.md` § Archive Reconciliation.

## 5. Requirements Delivered

| Req | What | Evidence |
|---|---|---|
| FR-1…FR-8 | Worklist: scope, filters, status, sort, cursor, counters | T-7, T-8 |
| FR-9…FR-13 | Assessment view, validations, Check all, comments, withdraw | T-9, T-10 |
| FR-14…FR-19 | Ends (Quality Assessed, returned), quick comments, release outbox | T-11, T-12 |
| FR-20…FR-25 | Labels and titles from Reporting, backfill, documents | T-4, T-5, T-13, T-15 |
| NFR-1…NFR-8 | Concurrency, clock, privacy, OpenAPI | T-14 |
| UI | Results page and Review page on the API | T-17…T-20 (commits in § 9) |

## 6. Files Changed Summary

| Area | Files |
|---|---|
| Migration | `0009_assessment` (7 tables, `timeline_results.title`) |
| Server | new `server/src/assessment/**` module (worklist, view, writes, ends, release outbox, title backfill); ingestion `end()` / `endAsReleasedQaed` |
| Client | `client/src/app/shell/workspace-layout.ts`, `client/src/app/core/api/assessment-api.ts`, results and review pages |
| Docs | `front-contract.md`, `server/src/assessment/AGENTS.md`, `ingestion/AGENTS.md` |

Budget: about 4,800 production LOC planned, re-estimated to about 11,000 at the T-9 tripwire (`execution.md` § Budget re-estimate).

## 7. Test Evidence Summary

No `test-report.md`. Every server task recorded unit, e2e, lint and build gates and a Reviewer PASS. The absence is accepted: the code is in production.

## 8. Validation Summary

No `validation-report.md`. Santi accepted the absence on 2026-12-15: the code is in production.

## 9. Accepted Warnings Or Follow-Ups

| # | Item | Owner |
|---|---|---|
| 1 | T-17 delivered outside the triad loop (`86b11978`, `01cf14ea`, merge `df8b0398`) | — |
| 2 | T-18 delivered outside the triad loop (merge `7b5a5e93`, fix `9bca3e37`) | — |
| 3 | T-19 delivered outside the triad loop (`5ca8027e`) | — |
| 4 | T-20 delivered outside the triad loop (`9829a368`, `42b788e3`, `af6602c8`, merge `c7110c33`) | — |
| 5 | T-16 API HITL: manual check never recorded. Accepted by Santi 2026-12-15; code in production. Owed real-MySQL checks: `execution.md:580` (`setTitleIfNull` affected rows, page query), `:791` (`storedLength` near 64 KiB), `:862` (concurrent quick-comment saves, 1062/1213), `:924` (two dispatches on one row, ack lock order), `:982` (`buildDueYears` under `ONLY_FULL_GROUP_BY`, two dispatchers, clock after a pool wait) | Santi (qatest) |
| 6 | T-21 UI HITL: manual check never recorded. Accepted by Santi 2026-12-15; code in production. Owed: visual, keyboard and contrast sign-off (the AA contrast fix `319d49b4` shipped) | Yeck / Juanpa |
| 7 | Accepted DD-9 deviation: untitled rows are re-read on every bootstrap (`execution.md:575`) | revisit if the count grows |
| 8 | Constitution Impact items (root `AGENTS.md`, `docs/ux-ui/design.md`, `docs/trd/trd.md`) | pending items in `docs/specs/kaizen/assessment--step-1-assessment.md` (apply on `staging`) |

## 10. Historical Notes

- The persona drift at start (`leader.md`, `reviewer.md`, `tester.md` OUTDATED) was not fixed on this branch.
- 9 of the 15 server tasks needed a second attempt after a Reviewer FAIL.
- Juanda (back lead) left on 2026-12-03; Santi owns the server side now.
