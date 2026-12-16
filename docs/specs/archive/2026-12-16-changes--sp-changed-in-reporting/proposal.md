# Proposal: SP view, "changed in Reporting" per field

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/sp-changed-in-reporting` |
| Type | Change |
| Deliverable | software |
| Stack (detected) | NestJS + Drizzle/MySQL (`server/package.json`): `nestjs`, `nestjs-feature`, `nestjs-data`, `nestjs-testing`. Angular (`client/`) is out of scope |
| Approval Mode | gated |
| Requirement source | Santi's brief (15-Dec-2026), qa-task-list QA-21: "`changedInReporting` per field in the SP view, reusing the reopen-step-one / P2-3917 AC6 logic, shape `{ detectedAt, value?, labels? }`". The MG call of 14-Dec: the SP view reminds programs to make the changes they accepted. The split is spec 2 of 3, approved by a1 for Santi on 15-Dec (`changes/sp-view-filters-export/proposal.md`). No mockup: this is back-end only |
| Migration | None (the `reporting_field_changes` table already exists, migration 0015) |
| Reporting change | None |
| Approval | Approved by Santi 2026-12-15 with the recommendations: Q-1 only accepted-comment fields, Q-2 a live read only while the result is open to the program, Q-3 round-1 dates |
| Branch | `feat/sp-changed-in-reporting` from `origin/staging` (worktree `D:/PRMS/onecgiar_qa-cir`). It does **not** depend on `feat/reopen-step-one`; see Approach |
| Depends on | none · Parallel-safe: yes (it touches only the SP result view and reads and writes `reporting_field_changes`) |

## Intent

In the SP result view, the reminder "You accepted this comment: update it in the Reporting Tool" should go away when the program actually changes the field in Reporting. The view should also show the field's current value in Reporting. Today the reminder only clears after a new QA load.

## Problem / Current Behavior

- The front computes the reminder as `pendingUpdate` (`client/src/app/pages/sp/sp-format.ts:206-217`). It shows while an accepted comment (`accepted` or `accepted_with_comment`) was written on the value the field still shows. That value is the **load snapshot**, so an edit in Reporting "shows only after a new load" (the front's own comment).
- The SP field model has no change marker. `SpFieldModel` (`server/src/assessment/sp-view/models/sp-view.model.ts:221-254`) and `SpField` (`client/src/app/core/api/sp.models.ts:158-170`) carry key, label, type, value, labels, validated, comments and notApplicable, and nothing else.
- The review page already has the marker:
  - `changedInReporting { detectedAt, value?, labels? }` (`server/src/assessment/assessment-view.ts:476-481`), built in `annotateForRound` (`:792-850`).
  - **Detection (P2-3917 AC6):** when the PPU opens a round-2 result, one `RESULTS_FEED.details` call reads the current values of the case fields, `changedFields` (`server/src/ingestion/load-rules.ts:264-277`) compares them with the snapshot, and the first date is stored in `reporting_field_changes` with insert-ignore (`assessment.service.ts:3609-3667`; `assessment.store.ts:1929-1936`). This is the one GET that writes (`server/src/assessment/AGENTS.md:112`).
  - **Re-lock (reopen-step-one FR-6, on `dev` only):** a re-locked round-1 result reads the stored changes and their current values with one `details` call, and stores nothing (`readChangedValues`, commit `8b0d42e4`).
  - `value` and `labels` are never stored. They come from the live read, cut to the field's lists by `reportingNowOf` (`assessment-view.ts:118-135`).
- `SpViewService.result()` (`sp-view.service.ts:433-535`) reads the round-1 membership only (`:393-411`). It does not inject `RESULTS_FEED` and never reads `reporting_field_changes`.

## Proposed Outcome

When an SP session opens a result, each field the program accepted a comment on carries `changedInReporting` once QA has seen that the field differs in Reporting from the load snapshot:

```json
"changedInReporting": { "detectedAt": "2026-12-16T14:02:11.000Z", "value": "New title", "labels": { } }
```

- `detectedAt` is the first time QA saw the difference. It is stored, and later opens keep it.
- `value` and `labels` are the current Reporting value. They are read live and never stored. They are absent when Reporting cannot be read.
- No field gets the key until a difference is seen. The front can then hide the reminder for that field and show "Now in Reporting: …".

## Scope

- `SpViewService.result()` (and its tests):
  1. Fields to check: those with a visible comment in `accepted` or `accepted_with_comment` (Q-1).
  2. Only while the result is open for the program (Q-2): one `RESULTS_FEED.details` call for those fields, `changedFields` against the snapshot, insert-ignore of new differences into `reporting_field_changes` for the round-1 membership.
  3. It reads the stored dates and builds `value`/`labels` with `reportingNowOf`.
- `SpFieldModel`, plus an optional `changedInReporting`, reusing `AssessmentReportingChangeModel` (OpenAPI).
- `front-contract.md` for Yeck: the client `SpField` gains the optional key, and `pendingUpdate` can use it. The front change is Yeck's.
- What is reused, not copied: `changedFields`, `reportingNowOf`, and `findReportingChanges` / `recordReportingChanges` (the existing store ports).

## Non-Goals

- No migration and no Reporting change.
- No change to the review page, the PPU AC6 path or `assessment.service.ts`.
- The snapshot is never rewritten. The program's "Value when commented" stays as it is.
- No live read in the SP list (only the result view), and no new list column or filter.
- No `client/` edits.

## Approach Options

| Option | What | Pros | Cons |
|---|---|---|---|
| **A. Own detection in the SP view (recommended)** | The SP open does the AC6 check itself, on the round-1 membership, for the accepted fields | Works from `staging` today, with no dependency on reopen. It writes the same table with the same rule, so the review page and the SP view agree | It is the second GET that writes (insert-ignore, one table, ids-only log on failure) |
| B. Read only, wait for reopen | Read the dates that the re-lock and the PPU store; no detection | A pure read | Nothing marks a field during the normal step 2, so QA-21 is not met until a reopen happens |
| C. Extract `checkReportingChanges` into a public method of `AssessmentService` | Share one method | One code path | It touches `assessment.service.ts`, which differs between `staging` and `dev` (reopen T-10), so it is a merge risk |

## Recommended Approach

**Option A.** A small private helper in `SpViewService` built from the existing pure parts (`changedFields`, `reportingNowOf`) and the existing store ports. `RESULTS_FEED` is `@Optional()`, so unit specs build the service without it. Any failure logs `sp_reporting_change_check_failed` with ids only and returns the view without `value`, the same as AC6.

## Risks, Dependencies, And Open Questions

| ID | Question | Recommendation |
|---|---|---|
| Q-1 | Which fields does the SP open check? | **Only fields with an accepted comment** (`accepted` / `accepted_with_comment`): those are the ones the reminder is about. The alternative is every field with a visible comment, which means more fields per Reporting call |
| Q-2 | When does the SP open read Reporting? | **While the result is open to the program**: `in_progress` and the program's answer window not closed. After that, it only shows the stored dates. This bounds Reporting load to the active window |
| Q-3 | Which membership's dates does the view show for a result now in round 2? | **The round-1 membership's dates only**, because the SP view only reads round 1 (round-2 FR-15). Round-2 PPU dates stay on the review page |
| R-1 | A second GET that writes | It is the same pattern as AC6: insert-ignore, keeps the first date, and never fails the view. It is documented in `server/src/assessment/AGENTS.md` |
| R-2 | Reporting load | One `details` call per SP open of a result that has accepted comments, within the window. Same order as the PPU path |
| R-3 | Merge with reopen-step-one (`dev`) | The re-lock writes the same table for the same round-1 membership, and insert-ignore makes both writers safe. No code overlap, because this spec does not touch `assessment.service.ts` |

## Success Criteria

- An SP session opening a result whose accepted field changed in Reporting gets `changedInReporting.detectedAt` and the current `value` on that field. A second open keeps the same `detectedAt`.
- A field with no difference, or with no accepted comment, has no `changedInReporting` key.
- A Reporting failure still returns the view, with the stored dates and no `value`.
- After the window closes, the view still shows stored dates and calls Reporting no more.
- The review page and the AC6 behaviour are unchanged, and the full gate is green.

## Next Step

Approve this proposal (with the Q-1..Q-3 answers), then `/akili-specify changes/sp-changed-in-reporting` (Standard depth).
