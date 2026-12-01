# Design review — design.md (round 1)

| Field | Value |
|---|---|
| Target | `design.md` vs `requirements.md`, `proposal.md`, at branch `docs/round-2-live-result-list` (code at `f5c86e3`) |
| Mode | **Inline review by the author, not blind.** The user stopped the two background judges and asked for the review here (2026-11-30). Not a Judgment Day: no `JUDGMENT: APPROVED` can be recorded from it |
| Round | 1 |

## Premise Ledger re-run

| Row | Result | Evidence |
|---|---|---|
| P-1 … P-6, P-8, P-10 … P-12 | confirmed | citations reproduce |
| P-9 (index leading with `timeline_id`) | **confirmed** | `server/src/database/drizzle/schema/timeline-results.ts:138-142`: unique `(timeline_id, result_code, entry_round)`, commented "covers the `timeline_id` lookups". No migration index needed |
| P-7 (program cannot answer a round-1 comment once a round-2 membership exists) | **refuted as stated** | `sp-response.service.ts:130-163`: the respond path checks the comment's round-1 membership program, the membership, and the programs step being `in_progress`. Nothing looks at a round-2 membership; protection today is only the step window |

## Findings

| ID | Severity | Finding | Evidence | Fix |
|---|---|---|---|---|
| R-1 | warning | 7.3 says answering is "already" refused once round 2 exists (P-7). False: if the programs step is still open when a round-2 load runs (editable step times), SP09 could answer | `sp-response.service.ts:155-163` | Respond refuses (409 `SP_STEP_CLOSED`) when the code has a round-2 membership; owner check uses the latest program |
| R-2 | warning | The respond path picks the program from the comment's membership (`scope.programId`, SP09) and passes it to `membershipFor`. Under DD-6 that must be compared with the **latest** owner, else SP09 still passes the first check | `sp-response.service.ts:138, 155-160` | Compare the session's program with the latest owner; `membershipFor` refuses a program that is not the owner |
| R-3 | warning | 7.2 "every assessment of the chain" also adds Lead, TPB and PPU comments to a round-2 row's count. Today a round-2 row counts only its current step's assessment. Not wrong for the business ("comments of the result"), but a behaviour change not stated | `worklist.store.ts:454-465`, `:584-590` (join on current step) | State it in 7.2 and in LRL-R-2's scenario |
| R-4 | warning | Consumers of the status vocabulary not listed in the design: server `dto/worklist.query.ts`, `sp-view/dto/sp-view.query.ts`, `models/worklist.model.ts`, `sp-view/models/sp-view.model.ts`, `worklist.service.ts` (finished counter), `assessment.service.ts`; client `core/api/assessment.models.ts`, `core/api/sp.models.ts`, `pages/workspace/results/{qa-status,results-store,results-table,results-view}.ts`, `pages/workspace/review/review.mapper.ts`, `pages/sp/{sp-format,sp-fixtures}.ts`; SP CSV download (`sp-view.controller.ts`, `client/src/app/pages/sp/sp-csv-download.ts`) | `grep -rln "QA_STATUSES\|QaStatus\b\|returned_to_program" server/src client/src --include=*.ts` (non-spec) | Add to § 11 consumer row and to task Consumers |
| R-5 | suggestion | No round switch exists in the client review view today; § 8 is new UI, not exposing an existing one | `grep -rn "round=" client/src/app/pages/workspace/review` → no hit | Reword § 8 |
| R-6 | suggestion | D-5 (export) refers to P2-3914; the only export today is the SP CSV, which reads the SP list and follows LRL-R-3 by itself | `sp-view.controller.ts` | Note it in § 9 |

Counts: severe 0 · warning 4 · suggestion 2.

## Outcome

User chose "fix and continue" (2026-11-30). design.md r2 fixes R-1 … R-6; requirements.md LRL-R-2 scenario and D-5 aligned. Not re-judged: `fixed, not re-judged` — R-1, R-2, R-3, R-4, R-5, R-6.
