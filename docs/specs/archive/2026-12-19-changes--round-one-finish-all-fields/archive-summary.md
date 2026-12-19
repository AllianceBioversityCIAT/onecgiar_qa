# Archive Summary: Round 1 Finish needs every shown field reviewed

## Document Control

| Field | Value |
|---|---|
| Original Spec Path | `changes/round-one-finish-all-fields` |
| Archive Path | `docs/specs/archive/2026-12-19-changes--round-one-finish-all-fields/` |
| Archive Date | 2026-12-19 |
| Branch | `feat/round-one-finish-all-fields` (spec branch; Integration Branch: `staging`) |
| Final Status | **Done.** In `dev` (`b2bfbfdf`, qatest) and `staging` (`436ccf2e`, Yeck OK); PR #31 `staging → main` open for Cris |

## Outcome

In round 1, while step 1 is open, **Finish** (the assessor's sign-off) is refused until every Assessed field the page shows is approved or carries a live comment, core or not. The page names the missing fields in the warn step, each a link to its card, and offers no "Finish anyway". The server refuses with 409 `ASSESSMENT_FIELDS_UNREVIEWED` and the same list, and writes nothing. Fields the page hides never block. Round 2, TPB, PPU, the step-1 close and the Admin after the close keep their rules.

## Requirements Delivered

| ID | Requirement | Evidence |
|---|---|---|
| RFA-R-1 | Round-1 sign-off needs every shown field reviewed | T-1 (`drawnOnPage`), T-2 (tx reads), T-3 (shared view helper), T-4 (`finishAt`); walk 10332 cases 1, 4, 5 |
| RFA-R-2 | The page names the missing fields before Finish | T-5, T-5a; walk 10332 cases 1, 2, 5 |
| RFA-R-3 | Other Finish paths keep their rules | T-4 spies (round 2, TPB, closed step); walk 10185 (round-2 Lead → Quality Assessed) |
| RFA-R-4 | Swagger and `qa-context.md` state the rule | T-4 (controller, `api-response.ts`), T-6 (`qa-context.md`) |
| RFA-NFR-1 | One rule on page and server | DD-5 parity table: server `assessment-rules.spec.ts` ↔ front `review.field-state.spec.ts` (78 table rows + 24 cases, 0 missing) |
| RFA-NFR-2 | Atomic refusal | T-4 specs assert no sign-off, audit or reviewer row on 409 |
| RFA-NFR-3 | English copy, AA | T-5/T-5a (existing footer component, `role="alert"` reason) |

## Files Changed Summary

| Area | Files |
|---|---|
| Server rule | `assessment-rules.ts` (`drawnOnPage`, `readsAsDash`, `ownListOf`, `evidenceEntry` port) + spec |
| Server stores | `assessment.store.ts`, `relock.store.ts` (tx-bound reads) + in-memory fakes |
| Server service | `assessment.service.ts` (`fieldSourcesOf`, `roundViewOf`, `finishAt` sign-off branch) |
| Errors and docs | `common/error-codes.ts`, `common/api-response.ts`, `assessment.controller.ts`, `assessment/AGENTS.md` |
| Server tests | rules, write-store, relock, ends, reviewers, lead-scope, round-two-end, error-codes specs; regression snapshot of `open()`; e2e journey, ends, concurrency, privacy, openapi; test support seeds |
| Front | `review.mapper.ts`, `review-view.ts/.html`, `review-store.ts`, `review-footer.ts/.html`, `field-state.ts`, `assessment-api.ts`, `api-envelope.ts` + specs |
| Docs | `docs/qa-context.md` (QA flow step 1) |

## Test Evidence Summary

| Gate | Result |
|---|---|
| Server unit `src/assessment src/common` | 3,400 passed, exit 0 |
| Server e2e | 1,923 passed |
| Client review + core | 1,859 passed; `ng build` green |
| Dev copy (`-dev`) before the dev merge | server 3,400 / e2e 1,922 / client 1,862, all green |
| CI `qa-dev-cicd` run 50506632875 | green on attempt 3 (1: pre-existing flaky cycles e2e; 2: ECR 429) |

No `test-report.md`: accepted — every task carried executed falsifiers and the HITL walk stood in for `/akili-test`.

## Validation Summary

No `validation-report.md`: accepted. The qatest walk (execution.md, T-6 blocks) covered round 1 on result 10332 (cases 1, 2, 4, 5 plus link focus and live comment) and round 2 on 10185.

## Accepted Warnings Or Follow-Ups

| Item | Owner |
|---|---|
| HITL gap: case (3) "empty optional + dropped ToC question stay hidden" on real data (automated gates only) | Santi |
| HITL gap: 390 px phone width (checked at 598 px) and screen-reader re-announcement of the warn alert | Santi |
| Pre-existing flaky e2e `admin-config-cycles.e2e-spec.ts` (asserts no log line contains `3606`; a random request id can) | next change touching that spec |
| Confirm text "0 with comments" for a field approved and commented (pre-existing) | backlog |
| `AssessmentCoreUncommentedError` has no round-1 caller (DD-4 removal follow-up) | backlog |

## Historical Notes

- Budget raised three times by Santi (~800 → ~1,600 → ~3,000 → ~5,500 LOC); final ≈4,700 committed. Overrun is test tables, a 742-line generated snapshot and e2e fixtures.
- Spec amended at gates: §6.2 literal `'—'`; §6.2 own-list labels and dash object entries; §7 no "Finish anyway" in round 1 (new task T-5a) with the acting-Admin exception; DD-7 text corrected.
- Test data: qatest batch "Round-1 Finish all fields walk" (timeline 60); Reporting TEST results 10213 (W3, never loads) and 10332 (W1/W2, walked); 10185 finished Quality Assessed.

## Diagrams

None (no `diagrams/` folder or slot).
