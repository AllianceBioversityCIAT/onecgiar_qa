# Archive Summary — Show whether each result is new or an update (QA-11)

## 1. Document Control

| Field | Value |
|---|---|
| Original spec path | `docs/specs/changes/result-origin-new-updated` |
| Archive path | `docs/specs/archive/2026-12-15-changes--result-origin-new-updated` |
| Archive date | 2026-12-15 |
| Final status | **Done: 4 / 4 tasks `[x]`, Reviewer PASS on each; qatest walk passed; no `test-report.md` or `validation-report.md` (absence accepted by Santi, 15-Dec: the gate evidence and the walk are in `execution.md`)** |
| Branch | `feat/result-origin-new-updated` → `dev` (`e4b9d5b3`, docs `9654c2d7`) → `staging` (`4c450ffb`, Yeck's OK) |
| Migration | `0024_result_origin` (`timeline_results.is_replicated` boolean, nullable, no default), run on TEST by the qatest pipeline |
| Kaizen entry | `docs/specs/kaizen/changes--result-origin-new-updated.md` |

## 2. Outcome

Each worklist row now says whether the result is **new** this year or an **update** of a result reported earlier (`isReplicated`, from Reporting's `result.is_replicated`). The Results list can be filtered with `origin=new`, `origin=updated` or both. The front shows the "New result" / "Updated result" pill. Rows loaded before 0024, or while Reporting did not send the flag, read `null`: no pill, and no `origin` filter ever matches them.

## 3. Requirements Delivered

| Req | What it does now | Task |
|---|---|---|
| ROU-R-1 | The feed parse keeps only a JSON boolean; absent, `null`, `"true"`, `1` → `null`, never a failure | T-1 |
| ROU-R-2 | Every load kind (round 1, round 2, early move) stores the item's value on the new membership; existing rows stay `NULL`; snapshot and hash untouched | T-2 |
| ROU-R-3 | Every worklist row carries the `isReplicated` key (`true` / `false` / `null`); `updated` unchanged | T-3 |
| ROU-R-4 | `origin` filter: one or both values, duplicates collapse, AND with other filters, bad/empty/>50 values → 400, counters ignore it | T-3 |
| ROU-R-5 | OpenAPI (nullable boolean, enum query) and `front-contract.md` | T-3, T-4 |
| ROU-R-6 | Row field and filter shipped in one commit (`76585718`) | T-3 |
| NFR-1..4 | Old Reporting still loads; no regression; additive migration with a rollback; migration number checked against staging | T-1..T-4 |

## 4. Files Changed Summary

| Area | Files |
|---|---|
| Feed parse | `ingestion/results-feed.port.ts`, `ingestion/reporting-results-feed.client.ts` (+ spec) |
| Schema and migration | `schema/timeline-results.ts`, `drizzle/0024_result_origin.sql` (+ snapshot, journal, `rollback/0024_result_origin.down.sql`), `schema.spec.ts` |
| Load | `load-runner.ts`, `loads.store.ts`, `loads.unit-of-work.ts` (+ spec), `test/support/in-memory-loads.ts` |
| Worklist | `assessment/dto/worklist.query.ts`, `models/worklist.model.ts`, `worklist.controller.ts`, `worklist.service.ts`, `worklist.store.ts`, new `worklist.store-origin.spec.ts`, `test/support/in-memory-assessment.ts` |
| Tests touched for the new key only | `worklist.service.spec.ts`, `worklist.store.spec.ts`, `worklist.store-moved-early.spec.ts`, `comments-export.{rows,service}.spec.ts`, ingestion/worklist/openapi e2e |
| Docs | `front-contract.md` |

About 110 production lines and 430 test lines, against a budget of about 120 and 300.

## 5. Test Evidence Summary

| Suite | Result (HEAD of T-3) |
|---|---|
| Server unit | 5495 passed; 7 failed, all environmental, and the same 7 fail on `origin/staging` `fbd41d10` (`no-qa-tokens` ×5 Windows paths, `ai-contract` manifest, `node:sqlite`) |
| Server e2e | 1692 / 1692 |
| Build / lint | green / one warning that was already there |
| Red runs and falsifiers | Quoted per task in `execution.md` |
| CI | `qa-dev-cicd` green; migration 0024 ran on TEST |

## 6. Validation Summary

There is no `validation-report.md` (accepted). The qatest walk on 15-Dec passed:

- **Timeline 57, read only:** every row carries the key. `origin=new` gives 4 `false` rows, `updated` gives 0 and both gives the same 4. `null` rows never match. Counters are unchanged.
- **Timeline 58, fresh load:** an early move stored 8674 as `true` ("Updated result") and six rows as `false`. Both pills showed.

The fresh-load result was relayed by `onecgiar-qa-a1`. This session did not observe it.

## 7. Accepted Warnings and Follow-Ups

| Item | Owner | Follow-up |
|---|---|---|
| **PROD:** QA-11 goes to production in its own release, only after Reporting's `is_replicated` reaches Reporting PROD. If it ships first, PROD shows the Origin filter and every row reads `null` | Santi (Reporting release), Yeck/Cris (QA release) | Release order |
| Old memberships stay `null` (no back-fill, Q1) | — | Accepted by design |
| The comments export does not take `origin` | — | Recorded in `front-contract.md`; add it if MG asks |
| The SQL behaviour of `origin` is proven only by the SQL-text spec and the qatest walk (no local MySQL) | — | Accepted (org rule: no local DB) |
| The `('new'\|'updated')` union is repeated in the DTO, service and store | — | Advisory from T-3 |
| `loads.unit-of-work.spec.ts` positional checks rely on drizzle writing `default` for an undefined `isReplicated` | — | Advisory from T-2 |

## 8. Historical Notes

- Two blind judges reviewed the design (`judgment.md`). They found 2 severe stale citations (P-1 grep count, `load-runner.ts` lines), which were fixed before execution. The judges also caused "both" to be set-based and the row field and filter to go in one commit.
- T-2 missed `schema.spec.ts`, which pins the migration count, the column map and the last journal tag. It cost one attempt (Kaizen lesson 1).
- T-3 attempt 1 failed review because the AND-with-`programId` case was vacuous. The seed rows were added so the case changes the row set.
- P-10 is closed: the pill wording stays "New result / Updated result".
- QA-03 (`changes/lead-round-two-counts`) touches the same worklist files. Both changes are additive, and dev holds both without conflict.

## 9. Diagrams

The spec has no `diagrams/` folder, and it did not make any baseline diagram slot stale.
