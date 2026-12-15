# Archive Summary — Count the Lead's round-2 work by result state (QA-03)

## 1. Document Control

| Field | Value |
|---|---|
| Original spec path | `docs/specs/changes/lead-round-two-counts` |
| Archive path | `docs/specs/archive/2026-12-15-changes--lead-round-two-counts` |
| Archive date | 2026-12-15 |
| Final status | **Done: 2 / 2 tasks `[x]`, Reviewer PASS on the first attempt each; qatest walk passed except one check that cannot be walked yet (see § 7); no `test-report.md` or `validation-report.md` (absence accepted by Santi, 15-Dec: gate evidence and walk in `execution.md`)** |
| Branch | `feat/lead-round-two-counts` → `dev` (`76e0949b`) → `staging` (`89cef87f`, Yeck's OK) |
| Migration | None |
| Kaizen entry | `docs/specs/kaizen/changes--lead-round-two-counts.md` |

## 2. Outcome

Worklist counters now carry `counters.roundTwoLead = { validated, escalated, notYetAssessed }`. It counts the Lead's round-2 results by what the Lead did: validated, escalated to the TPB, or not yet assessed. The bucket comes from the Lead's own row in `lead_assessors`, never from the current step, so an escalated result stays escalated after the TPB or PPU acts. Filters do not change it, as with the other counters. The front shows these counts and the pie.

## 3. Requirements Delivered

| Req | What it does now | Task |
|---|---|---|
| RTL-R-1 | Three buckets from the Lead row's status, in SQL and in the fake | T-1 |
| RTL-R-2 | A result with no Lead work to count (ended, out of round 2, TPB/PPU-only scopes) counts in no bucket; zeros when none | T-1 |
| RTL-R-3 | Same scope and stability as the other counters: group-by unchanged, filters ignored, existing sums untouched | T-1 |
| RTL-R-4 | OpenAPI `WorklistRoundTwoLeadModel` and `front-contract.md` | T-1, T-2 |
| RTL-NFR-1..3 | No new statement per row, no migration, no regression | T-1, T-2 |

## 4. Files Changed Summary

| Area | Files |
|---|---|
| Worklist | `assessment/worklist.store.ts` (three conditional `SUM`s on the counts statement, `Number()` mapping), `worklist.service.ts`, `models/worklist.model.ts`, `assessment/AGENTS.md` (counters row) |
| Tests | new `worklist.store-round-two-lead.spec.ts`; `test/support/in-memory-assessment.ts`; `worklist.service.spec.ts`; worklist, round-two-scope and openapi e2e; `comments-export.service.spec.ts` (key only) |
| Docs | `front-contract.md` |

About 70 production lines and 330 test lines, against a budget of about 60 and 200 (at the tripwire line, not over).

## 5. Test Evidence Summary

| Suite | Result |
|---|---|
| Server unit | 5490 passed; 7 failed, all environmental, and the same 7 fail on `origin/staging` `fbd41d10` |
| Server e2e | 1680 / 1680 |
| Build / lint | green / one warning that was already there |
| Red runs and falsifiers (5) | Quoted in `execution.md` — T-1 |
| CI | `qa-dev-cicd` green on `76e0949b` |

## 6. Validation Summary

There is no `validation-report.md` (accepted). The qatest walk on 15-Dec passed:

- **Timeline 57 (round 1):** the statement runs on TEST MySQL and returns `{0,0,0}`.
- **Timeline 58:** a Lead finish of 9410 moved the counts from `{0,1,15}` to `{1,1,14}`. The existing escalated result (10214) is counted, and `origin=new` leaves the counters the same.

The timeline 58 result was relayed by `onecgiar-qa-a1`. This session did not observe it.

## 7. Accepted Warnings and Follow-Ups

| Item | Owner | Follow-up |
|---|---|---|
| "Escalated stays escalated after the TPB/PPU act" is not walked on TEST: timeline 58 has no TPB. It is covered by the e2e on the fake and by the SQL spec that pins the `lead_assessors` read | Santi | Walk it on the first timeline with a TPB assigned |
| PROD goes in its own release after staging (no external dependency) | Yeck / Cris | Release |
| The Lead-row sub-select appears four times per row | — | Advisory from T-1; it runs fine on TEST |
| A Lead row ended `returned` maps to not-yet (impossible in round 2, DD-1) | — | Advisory from T-1 |

## 8. Historical Notes

- Two blind judges reviewed the design (`judgment.md`), and the review took both fix rounds:
  - **J-1:** the obvious way to add the bucket was an extra group-by column, which breaks the SQL-text anchor in `worklist.store.spec.ts:323`. DD-5 became three conditional `SUM`s with the group-by unchanged.
  - **N-2:** the fix wrote `<> 'auto_validated'`, which `worklist.store.spec.ts:175-179` forbids. Santi closed it with `status = 'pending'` (P-13), fixed and not re-judged.
- RTL-R-2 was corrected after Judgment Day: "removed" is a round-1 state, and a round-2 membership in scope ends only `released_qaed`.
- QA-11 (`changes/result-origin-new-updated`) touches the same worklist files. Both changes are additive and both are now in staging.

## 9. Diagrams

The spec has no `diagrams/` folder, and it did not make any baseline diagram slot stale.
