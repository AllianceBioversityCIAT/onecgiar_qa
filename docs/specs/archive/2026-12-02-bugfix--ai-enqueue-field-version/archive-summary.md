# AI jobs read the assessor's field config version (F-027) — Archive Summary

**Outcome:** fixed and checked on TEST. The AI enqueue now picks eligible fields from the version the reviewer sees: the membership's pinned version, else the cycle's latest. A timeline that opened before its field config versions were published no longer gets 0 AI jobs. Each `ai_enqueue` log line counts skipped resolutions by reason (`skipReasons`).

## Document Control

| | |
|---|---|
| Original spec path | `docs/specs/bugfix/ai-enqueue-field-version` |
| Archive date | 2026-12-02 |
| Final status | Complete: T-1, T-2, T-3 PASS (Reviewer, attempt 1 each); validation PASS with warnings (0 FAIL); TEST check passed |
| Branch | `fix/ai-enqueue-field-version`, merged into `dev` (`c585bf7`), `staging-center` (`7bd9b86`), `staging` (`51c75d3`, Yeck OK 2-dic); not yet in `main` |
| Archived by | Santi Sánchez, via `/akili-archive` on `docs/archive-ai-enqueue-field-version` |

## Requirements Delivered

| ID | Delivered by | Evidence |
|---|---|---|
| FR-1 Fields by the reviewer's version (pinned, else latest; missing pin skipped, no fallback) | T-1, T-2 | Unit regression with a fake whose `effectiveFor` throws while `currentFor` answers; pinned N vs latest N+1; missing pin; e2e "POST recovers…"; TEST load 39 synced with `expected 740` |
| FR-2 `skipReasons` per reason on every lot | T-2 | Unit "no version, two lots", "mixed skips" |
| FR-3 Re-enqueue recovers a load, repeatably, no state change | T-3 | e2e (`expected 110`, same job keys on repeat, memberships equal); TEST: 200 `{740, 740, 0}`, then `complete: true` |
| NFR-1..NFR-3 Same line count, log shape, statement count | T-1, T-2 | Unit + Reviewer |

## Files Changed

| File | Change (+/−) |
|---|---|
| `server/src/ingestion/ai-enqueue.service.ts` | `resolve()` by pin or `currentFor`; reason cache; `skipReasons` (+113 / −22) |
| `server/src/ingestion/ai-enqueue.service.spec.ts` | Regression and skip-reason tests (+360 / −4) |
| `server/src/ingestion/loads.store.ts` | Re-enqueue membership statement returns the pin (+41 / −2) |
| `server/src/ingestion/loads.store.ai-jobs.spec.ts` | New, SQL shape (+48) |
| `server/test/ingestion-ai-jobs.e2e-spec.ts` | Recovery case (+26) |
| `server/test/support/fake-ai-jobs.ts`, `in-memory-loads.ts` | Fakes for versions and pins (+35 / −16) |
| `server/src/ingestion/AGENTS.md` | `ai_enqueue` line description (:58) |

## Test Evidence

- `test-report.md`: Overall PASS. Unit 4529 passed / 6 failed (Windows baseline, outside the spec) / 6 skipped; e2e 1407 / 1407.
- TEST (`execution.md` § 4): the new SQL ran on MySQL; re-enqueue completed a stalled run.

## Validation

- `validation-report.md`: PASS with warnings, 0 FAIL, 6 WARN, 0 BLOCKED.

## Accepted Warnings And Follow-Ups

| Item | Status |
|---|---|
| R-1 SQL never run on MySQL (A-1) | **Closed** on TEST, `execution.md` § 4 |
| R-2 `assessment/ai-suggestions#FR-1` still names `effectiveFor` | Pending item P2 in the kaizen entry (written on `staging` by the apply phase) |
| R-3 Merge conflict with `cea9a53` | Closed at merge; both changes in `staging` |
| R-4 6 baseline unit failures on Windows | Out of scope, separate fix |
| R-5 Commit type `🧪 test` not in `CLAUDE.md` § 2.2 | Cosmetic, not rewritten |
| A-2 Assessment rows not asserted around re-enqueue | Accepted; prod runbook step 6 |
| A-3 / A-4 Round-2 later-step pin may differ (J-2) | Accepted risk |
| Budget ≈615 LOC vs ~250 | Accepted by Santi after the T-2 tripwire (re-baselined ≈700) |
| `ai_enqueue` log line on TEST | Not seen; Cris can confirm |
| Prod recovery of load 1 (timeline 2) + P-12 | Runbook in `execution.md`, after the deploy to `main` (Santi or Cris) |
| Persona drift, retired `nestjs-expert` row (`AGENTS.md:171`) | Pending items P3 / P4 in the kaizen entry |

## Historical Notes

- Root cause: `effectiveFor` returns the version in force when the timeline's step 1 opened. Timeline 2 in prod opened (17:10 Rome) before cycle 1's versions were published (17:16–17:39 Rome, P-12 unconfirmed), so every type read "no version" and load 1 got 0 jobs.
- Judgment day round 1 found the live-overlay scenario impossible (J-1, severe); the design dropped it and reads `versionItems` only.
- On TEST, 645 of 740 jobs ended `unavailable`: a question for the AI worker, not this fix.

## Diagrams

None: the spec has no `diagrams/` folder and makes no baseline diagram stale.
