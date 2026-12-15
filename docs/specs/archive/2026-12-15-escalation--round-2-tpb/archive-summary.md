# Archive Summary — Round 2, step 4: the TPB

## 1. Document Control

| Field | Value |
|---|---|
| Spec | Round 2, step 4: the TPB (P2-3916), plus the round-2 contract adjustments |
| Branch | TPB commits `e20f0fe..cf48588`; `feat/round-2-contract-adjustments` (both from the retired `staging-center`) |
| On staging | `0450342d` (Yeck's OK, 27-nov); in production at `main` = `e27e415c` |
| Archived by | archive agent, `/akili-archive`, docs branch `docs/archive-done-specs-2026-12-15` |

## 2. Original Spec Path

`docs/specs/escalation/round-2-tpb/`

## 3. Archive Date

2026-12-15

## 4. Final Status

**Delivered to production.** All tasks T-1 to T-8 are `[x]` in the `tasks.md` status table. The contract adjustments (effective role, `counters.byStatus`, `fields` on `ASSESSMENT_FIELD_ESCALATED`) are recorded in `execution.md`.

## 5. Requirements Delivered

| Req | What | Evidence |
|---|---|---|
| FR-3, FR-6, FR-8, FR-9 | TPB transitions and status rows | T-1 `1dfdc0f` |
| FR-2, FR-9, FR-12 | TPB row, scope, membership read | T-2 `65c6082` |
| FR-4, NFR-1 | Escalation thread read | T-3 `dd039ed` |
| FR-1, FR-3, FR-4, FR-13 | TPB view | T-4 `c0f59f8` |
| FR-5…FR-8, FR-10…FR-14 | Decide, finish, end, Admin as TPB, quick comments | T-5…T-7 `da3716f`, `e679ac8`, `61d32a2` |
| DD-T11 | Effective role, `byStatus`, escalated `fields` | `fb24395`, `cae7e73`, `8df1659` |

## 6. Files Changed Summary

| Area | Files |
|---|---|
| Server | `server/src/assessment/**` (rules, `scope.ts` `effectiveRow`, view, decisions, worklist counters, errors), AI audience |
| Docs | `front-contract.md`, `design.md` DD-T11, `server/src/assessment/AGENTS.md` "Round 2: the TPB" |

## 7. Test Evidence Summary

No `test-report.md`. Gate (second pass): unit 4438, e2e 1386, lint and build clean (`execution.md` § Gate). The absence is accepted: the code is in production.

## 8. Validation Summary

No `validation-report.md`. Santi accepted the absence on 2026-12-15: the code is in production.

## 9. Accepted Warnings Or Follow-Ups

| # | Item | Owner |
|---|---|---|
| 1 | F-4: `sp-response.service.ts` still takes `reviewerRows[0]` as the audit role (round 1, single row; not changed) | watch only |

## 10. Historical Notes

- The branches came from `staging-center`, which was retired on 2026-12-03.
- The TPB story ran before `execution.md` existed; its record is `tasks.md` and the commits.
- F-3 behavior change (Lead + TPB is `step_upcoming` until step 4 opens) was approved by the back lead on 2026-11-26.
