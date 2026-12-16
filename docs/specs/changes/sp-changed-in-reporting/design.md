# SP view: "changed in Reporting" per field (design)

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `changes/sp-changed-in-reporting` |
| Requirements | `requirements.md` (CIR-R-1..R-6, CIR-NFR-1..4) |
| Branch / worktree | `feat/sp-changed-in-reporting` from `origin/staging` `7b944a3a` · `D:\PRMS\onecgiar_qa-cir` |
| Migration | none |

## 2. Overview

`SpViewService.result()` gains one private step between building the view and mapping its fields:

```
accepted = fields with an SP comment in accepted | accepted_with_comment
if writable and accepted ≠ ∅ and feed present:
    read = feed.details(phaseYear, [resultId], accepted)       ← 1 call (NFR-1)
    changed = changedFields(pick(snapshot), pick(read))         ← the loader's rule
    if changed ≠ ∅: unitOfWork.recordReportingChanges(round-1 membership, changed, now)   ← insert-ignore
stored = assessments.findReportingChanges(round-1 membership)   ← 1 statement
field.changedInReporting = { detectedAt, ...reportingNowOf(read)[key] }   for accepted fields with a stored row
```

Any throw inside the read or write is caught: `sp_reporting_change_check_failed`, the read is treated as empty, and the stored dates are still shown (CIR-R-3).

## 3. Premise Ledger

| ID | Premise | Citation (as run, `origin/staging` 7b944a3a) | Status |
|---|---|---|---|
| P-1 | The SP result read uses the round-1 membership only | `sp-view.service.ts:393-411` (`round: 1`, `roundTwoStepPositions: []`) | verified |
| P-2 | `writable = state === 'in_progress' && !answersClosed`; `answersClosed` = round 2 exists or removed in Reporting | `sp-view.service.ts:426-428, :467` | verified |
| P-3 | SP comment states are program-side; accepting gives `accepted` / `accepted_with_comment` | `sp-state.ts:6-11, :26-35`; `sp-thread.ts:144` | verified |
| P-4 | AC6 compares with `changedFields` over the picked keys and records through the unit of work | `assessment.service.ts` `checkReportingChanges` (`grep -n "private async checkReportingChanges"`), `load-rules.ts:264-277` | verified |
| P-5 | `recordReportingChanges` is insert-ignore (first date stays); none for an empty list | `assessment.store.ts:716-724` (port), `:1929-1936`; unique `uq_reporting_field_changes_membership_field` (`reporting-field-changes.ts:31`) | verified |
| P-6 | `findReportingChanges(timelineResultId)` is one statement on the read store | `assessment.store.ts:370-374, :1284-1288` | verified |
| P-7 | `reportingNowOf(values, held, listsOf)` is exported and pure | `assessment-view.ts:118-135` | verified |
| P-8 | `RESULTS_FEED.details({ phaseYear, resultIds, fieldKeys })` returns `{ results: [{ resultId, values, labels? }] }` | `results-feed.port.ts:112-117`; AC6 usage | verified |
| P-9 | `SpViewService` is built by hand in its unit spec (positional args) | `sp-view.service.spec.ts:15, :140` | verified: the new deps go **last** and `RESULTS_FEED` is `@Optional()` |
| P-10 | The response model already has `AssessmentReportingChangeModel` | `models/assessment.model.ts:495` | verified |
| P-11 | Reopen-step-one (on `dev`) writes the same table for round-1 memberships through the re-lock | `origin/dev` commit `8b0d42e4`, `readChangedValues` | verified: insert-ignore makes both writers safe; no code overlap |

## 4. Design Decisions

| ID | Decision | Alternative | Why |
|---|---|---|---|
| DD-1 | A private helper in `SpViewService` built from the shared pure parts (`changedFields`, `reportingNowOf`) and the existing ports | Make `AssessmentService.checkReportingChanges` public and reuse it | `assessment.service.ts` differs between `staging` and `dev` (reopen T-10), so editing it is a merge risk (proposal option C) |
| DD-2 | Inject `ASSESSMENT_UNIT_OF_WORK` for the write, the same as AC6 | A direct write on the read store | The read port has no write. AC6 writes through the unit of work (P-4) |
| DD-3 | The marker is shown only on currently accepted fields (CIR-R-6); stored rows of other fields are ignored | Show every stored row | The reminder is about accepted fields. A withdrawn comment must not leave a stale tag |
| DD-4 | `value` is present only when this request read Reporting successfully | Cache the last value | The same as the review page: never stored (FR-7 of `bugfix/round-2-review-labels`) |
| DD-5 | The time is `this.clock()` cut to whole seconds, with a local one-liner (`wholeSecond` is private to `assessment.service.ts:343` and stays untouched, DD-1) | Export `wholeSecond` | Same value as AC6, `detectedAt` serializes as `.000Z`, and no edit to `assessment.service.ts` |
| DD-6 | One store read of the dates runs even when the window is closed, but only when at least one field is accepted | Always read | No accepted field means no marker, so the statement is skipped |

## 5. API Change

`GET /sp/timelines/:timelineId/results/:resultCode`: each `SpFieldModel` gains

| Key | Type | When |
|---|---|---|
| `changedInReporting` | `{ detectedAt: string (ISO); value?: unknown; labels?: { [list]: { [id]: string } } }` | Accepted field with a stored detection. `value`/`labels` only when this request read Reporting |

Nothing else changes. The OpenAPI model reuses `AssessmentReportingChangeModel`.

## 6. Module Design

| File | Change |
|---|---|
| `sp-view/sp-view.service.ts` | Constructor gains `@Inject(ASSESSMENT_UNIT_OF_WORK) unitOfWork` and `@Optional() @Inject(RESULTS_FEED) feed?`, both last. A private `reportingChangesOf(membership, snapshotValues, acceptedKeys, writable)` returns `Map<fieldKey, {detectedAt, value?, labels?}>`. `withComments` spreads it. `SpViewFieldOut` gains the optional key |
| `sp-view/models/sp-view.model.ts` | `SpFieldModel.changedInReporting?` (`ApiPropertyOptional`, type `AssessmentReportingChangeModel`) |
| `assessment.module.ts` | Nothing: `RESULTS_FEED` (`:159`) and `ASSESSMENT_UNIT_OF_WORK` (`:176`) are already provided |
| `test/support/*` | The SP e2e world needs a feed fake that can be set per test. Reuse the existing `RESULTS_FEED` fake used by `assessment-round-two-ppu-reporting.e2e-spec.ts` |

The log line is `sp_reporting_change_check_failed membership=<id> <ErrorName>`.

## 7. Rollout and Risk

- No migration, and the key is optional. A front that ignores it behaves as today.
- Reporting load: one `details` call per SP open of an open result with accepted fields.
- The qatest walk confirms real values and labels: edit an accepted field in Reporting TEST, then open the result in the SP view.

## 8. Budget

| Item | Estimate |
|---|---|
| Tasks | 3 (T-1 service, T-2 model + e2e, T-3 contract + push + walk) |
| Production LOC | ~90 |
| Test LOC | ~220 |
| Review rounds | 4 |
