# Archive Summary — Round 2: one live row per result, and removed states

## 1. Document Control

| Field | Value |
|---|---|
| Spec | Round 2 live result list (LRL-R-1…R-7, NFR-1…NFR-4) |
| Branch | `feat/round-2-live-result-list` (from `origin/staging` + the spec commits) |
| In production | code `4fda24a3`, merge `2caabc0c`; `main` = `e27e415c` |
| Archived by | archive agent, `/akili-archive`, docs branch `docs/archive-done-specs-2026-12-15` |

## 2. Original Spec Path

`docs/specs/escalation/round-2-live-result-list/`

## 3. Archive Date

2026-12-15

## 4. Final Status

**Delivered to production, archived with an open HITL check.** T1 to T5 and T3b closed with a Reviewer PASS. T6 (client) has a code PASS on attempt 3, but its qatest HITL was never recorded. Santi accepted the archive on 2026-12-15. See `execution.md` § Archive Reconciliation.

## 5. Requirements Delivered

| Req | What | Evidence |
|---|---|---|
| LRL-R-1, R-2, R-7 | One worklist row per code, chain counts, counters | T2 |
| LRL-R-3, R-4 (SP) | Science Program owner by latest program; answer refusal | T3 |
| LRL-R-5 | Reporting state check, load hook, sweeper | T4, T5 |
| LRL-R-6 | Removed states; result header reads the Reporting state | T1, T3b |
| LRL-R-4, R-6 (UI) | Labels, chips, filters, admin round switch | T6 (code) |

## 6. Files Changed Summary

| Area | Files |
|---|---|
| Migration | `0016` + rollback + schema |
| Server | worklist store/service, SP view, Reporting state check and load hook, sweeper and config, result header |
| Client | review page (round switch, read-only gating), AI hook, results labels and filters |
| Docs | `front-contract.md`, `design.md` amendments (§ 7.1, § 7.5, § 12) |

About 3,310 LOC (tests and fakes included) against a tripwire of ~3,300, after three re-baselines.

## 7. Test Evidence Summary

No `test-report.md`. The last gate re-run: client ng test 1116 passed, server e2e 1405, lint and build clean. The absence is accepted: the code is in production.

## 8. Validation Summary

No `validation-report.md`. Santi accepted the absence on 2026-12-15: the code is in production. `judgment.md` holds the design review.

## 9. Accepted Warnings Or Follow-Ups

| # | Item | Owner |
|---|---|---|
| 1 | T6 qatest HITL: manual check never recorded. Accepted by Santi 2026-12-15; code in production (`4fda24a3`, merge `2caabc0c`). Owed: `0016` up/down/up; no MySQL 1093 in `lot_failed`; the timeline-50 walk | Santi (qatest) |
| 2 | T3 advisories not owned by a task: respond reads owner/state outside the transaction; `isRemovedInReporting` checks only `reportingState !== null` | later fix spec |
| 3 | T6 advisories: drawer `canDelete` not gated (unreachable today); the `reload()` vs `selectRound(1)` race can show round-2 content under a Round 1 label (read only) | later fix spec |

## 10. Historical Notes

- Santi decided three business and budget questions at task gates (T2 "Disappear, like the rest"; T3b added; D-3 clear in T4).
- The budget was re-baselined three times: ~650 → ~1,600 → ~2,600 → ~2,950 expected (tripwire ~3,300).
- T1's verification did not include `pnpm test:e2e`, so its counter effect surfaced in T2.
