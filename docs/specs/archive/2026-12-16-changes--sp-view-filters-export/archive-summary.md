# SP view: center filter and program comments export (QA-24) — archive summary

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/sp-view-filters-export` |
| Archive Path | `docs/specs/archive/2026-12-16-changes--sp-view-filters-export/` |
| Archive Date | 2026-12-16 |
| Branch | `docs/archive-sp-view-specs` (spec branch; the integration branch is `staging`) |
| Final Status | **Delivered.** In `main` (production) through PR #24 (`376ead6c`), with staging at `2120b010`. Walked on qatest 2026-12-15, except the program xlsx, which waits for the front button |

## 2. Outcome

The Science Program (SP) gets two things:
- **Center filter:** it can filter its QA list by **lead center**. The server sends `options.centers` with CLARISA labels, so the front's Center filter appears.
- **Program xlsx:** it can download **all its comments of a timeline as xlsx**, with no assessor, no email and no internal outcome.

Migration 0028 stores the lead center per membership, and a startup backfill fills in the rows loaded before it.

## 3. Requirements Delivered

| ID | What | Status |
|---|---|---|
| SVF-R-1, R-2, R-3, R-6, NFR-1 | `center` filter (exact match, case-sensitive, trimmed). `options.centers`, with the key left out when empty. `mine`, `submittedBy` and `editedBy` still get a 400. The center comes from the latest membership | Delivered. Walked on qatest: real centers listed, IWMI filter works |
| SVF-R-4, R-5, NFR-3, NFR-4 | Lead center stored at load. Startup backfill that does not block startup and does not overwrite a load | Delivered. The real centers on qatest are indirect evidence that the backfill ran |
| SVF-R-7, R-8, R-9, R-10, NFR-2 | `GET /sp/timelines/:id/comments.xlsx`: 14 columns, program-side state, no assessor or email. File name, MIME type and no-store. Errors use the envelope before the first byte, and a failure after it cuts the connection. The admin export is unchanged | Delivered. The e2e parses the xlsx with ExcelJS. **Not walked**, because the front has no button yet |

## 4. Files Changed

| Area | Files |
|---|---|
| Migration | `server/drizzle/0028_sp_lead_center.sql`, `meta/0028_snapshot.json`, `meta/_journal.json`, `rollback/0028_sp_lead_center.down.sql`; schema `timeline-results.ts` |
| Load | `ingestion/load-rules.ts` (`leadCenterOf`), `load-runner.ts`, `loads.unit-of-work.ts`, `loads.store.ts` |
| Backfill | `assessment/lead-center-backfill.ts` (new), `assessment.module.ts`, `test/support/without-title-backfill.ts` |
| SP list | `sp-view/dto/sp-view.query.ts`, `sp-view.store.ts`, `sp-view.service.ts` (`listed()`), `sp-view.controller.ts`, `models/sp-view.model.ts` |
| SP export | `sp-view/sp-export.rows.ts` and `sp-export.service.ts` (new); `comments-export.service.ts` (`export fieldLabels` only) |
| Docs | `front-contract.md`, `docs/qa-context.md` (SP export privacy rule) |

## 5. Test Evidence

There is no `test-report.md`; Santi accepted its absence on 2026-12-16. The evidence is in `execution.md`:
- a red run and falsifiers for every task;
- the Leader's re-runs of the evidence, independent of the Implementer;
- the Reviewer verdicts (T-2 and T-5 passed on their second attempt).

Final gate on staging `2120b010`: unit 5981 passed (7 known environment failures), e2e 1856 passed.

## 6. Validation Summary

There is no `validation-report.md`; Santi accepted its absence.

- **qatest walk** (2026-12-15, SP06 from prtest): the options and the filter pass. The xlsx was not walked.
- **PROD check** (2026-12-16): the API is up. SP06, SP08 and SP01 have no results in PROD yet, so the centers could not be checked there.

## 7. Accepted Warnings and Follow-Ups

| Item | Owner |
|---|---|
| The timeline xlsx button in the front, then a walk of the download | Yeck (front) |
| Production LOC ~815 against a plan of 470 (Santi raised the budget twice) | Kaizen digest update |
| The failure log carries `programId: null` for non-admin sessions | Accepted |
| Spec 3, `changes/sp-people-filters`: proposal only. It needs Santi's decision on the matching Reporting change | Santi |

## 8. Historical Notes

- The `when` of migration 0028 was re-chained twice:
  - on dev, its `prevId` was pointed at 0025;
  - on staging, it was moved after KP's 0027 (`when` 1797388857891).

  The feature branch keeps the original chain.
- The dev and staging merges were done in this session, with Santi's approval. a1 had aborted the first dev merge on 8 conflicts.
