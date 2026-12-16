# Archive Summary — KP type and MELIA on the worklist

**Outcome:** delivered to production. QA-16 and QA-17 are on `main` through PR #24, merged on 2026-12-16. Validation passed with 6 warnings: 3 were fixed in this archive and 3 were accepted.

## 1. Document Control

| Field | Value |
|---|---|
| Spec | KP type and MELIA on the worklist (QA-16, QA-17) |
| Owner | Santi (back end) · Yeck (front, from `front-contract.md`) |
| Branch | `feat/worklist-kp-type-melia` |
| Archive run | 1 |

## 2. Original Spec Path

`docs/specs/changes/worklist-kp-type-melia/`

## 3. Archive Date

2026-12-16

## 4. Final Status

| Gate | Result |
|---|---|
| Tasks | 7 / 7 `[x]`, each closed with a Reviewer PASS |
| Merges | dev `6db08974` · staging `4f11a56b` · main via PR #24 (merged by Cris on 2026-12-16 13:13Z) |
| Validation | **PASS**, 6 WARN, 0 FAIL (`validation-report.md`) |
| Test report | None. The missing `/akili-test` run is accepted: coverage was verified from the suites in `validation-report.md` §6 |

## 5. Requirements Delivered

| Requirement | What it does |
|---|---|
| KPM-R-1 | Every load (round 1, round 2, early) stores the KP type, the type key and the MELIA flag on the membership |
| KPM-R-2 | A boot-time backfill fills KP memberships loaded before the change. It does not block startup and logs counts only |
| KPM-R-3 | Each worklist row carries `kp` (`type`, `typeKey`, `isMelia`, `group`); other rows carry `kp: null` |
| KPM-R-4 | `kpType` filter: one or more keys, combined with AND with the other filters, paged |
| KPM-R-5 | `melia=true` filter; any other value returns 400; counters do not change |
| KPM-R-6 | The options return `kpTypes` from the caller's scope, labeled by the most frequent spelling and sorted by label |
| KPM-R-7 | OpenAPI and the front contract note (`front-contract.md`, sent to Yeck on 2026-12-16) |
| KPM-NFR-1..4 | Additive change; statement counts within budget; migration 0027 with three nullable columns; count-only logs |

## 6. Files Changed Summary

| Area | Files |
|---|---|
| Migration | `server/drizzle/0027_worklist_kp.sql`, `meta/0027_snapshot.json`, journal entry, `drizzle/rollback/0027_worklist_kp.down.sql`, `schema/timeline-results.ts` |
| Reading rule | `server/src/ingestion/kp-classifier.ts` (`kpFieldsOf`), `load-runner.ts` |
| Backfill | `server/src/assessment/kp-backfill.ts`, `assessment.module.ts` |
| Worklist | `worklist.store.ts`, `worklist.service.ts`, worklist controller, DTO and models |
| Test support | `test/support/in-memory-*.ts`, `test/support/without-title-backfill.ts` |
| Docs | `server/src/assessment/AGENTS.md`, `server/test/AGENTS.md`, `docs/qa-context.md`, `docs/ideas.md`, `front-contract.md` |
| Archive fixes | `server/test/openapi.e2e-spec.ts` (WARN 3); `docs/qa-context.md`, `front-contract.md`, `design.md`, `requirements.md`, `proposal.md`, `tasks.md` (WARN 1–2) |

Size: about 2,026 LOC, mostly tests. The budget was re-set twice by Santi: ~850 → ~1,800 → ~2,050.

## 7. Test Evidence Summary

| Evidence | Result |
|---|---|
| KP unit suites | 6 files, 301 passed |
| Full e2e on staging | 65 files, 1,897 passed; no `[KpBackfill]` noise |
| Falsifiers | Each task's falsifiers went red and were reverted (`execution.md`). The archive's OpenAPI test went red when `nullable` was dropped from `isMelia` |
| qatest walk, 2026-12-16 | Real Reporting data arrives (P-12); the backfill filled timeline 57's 6 KPs; filters, the 400 errors, counters and options all checked |

## 8. Validation Summary

PASS, 6 WARN, 0 FAIL. No behavior defect was found. The warnings were missing test evidence for three clauses, one missing OpenAPI assertion, and stale wording in docs.

## 9. Accepted Warnings Or Follow-Ups

| # | Warning | Outcome |
|---|---|---|
| 1 | Stale "TEST data unverified" text | **Fixed** in this archive |
| 2 | Design drift (options = 4; final `when` values; reopen landed as 0029) | **Fixed** in this archive, with the correction-closure sweep |
| 3 | No OpenAPI assertion on `kp` / `kpTypes` | **Fixed**: the new test in `openapi.e2e-spec.ts` |
| 4 | No e2e test with an out-of-scope KP | Accepted: covered by the unit and SQL tests |
| 5 | No test that *fixed at load* keeps the earlier membership's values | Accepted: holds by structure |
| 6 | Case-exact grouping not exercised on real MySQL | Accepted: the collation is pinned by a test; check it when TEST has two spellings |

Open, outside this spec:
- The front display is Yeck's (`front-contract.md`).
- 🔴 Enforcing two assessors for MELIA KPs is in `docs/ideas.md`.
- No MELIA KP exists on TEST yet.

## 10. Historical Notes

- Migration 0027 has two `when` values:
  - dev/TEST: 1797360541627;
  - staging/PROD: 1797387167073, re-stamped at the staging merge.
- Staging's auto-merged journal first placed 0027 below 0025. This was caught and regenerated before the push. Migrations after it (SP view 0028, reopen 0029) were dated above 0027.
- Runtime: 4 provider-limit deaths, all recovered by resume (rung 3). No HALT and no Pivot.
- Two Reviewer FAILs, each fixed on the second attempt:
  - T-4: the failure log had no counts;
  - T-7: an example used `"KP"` instead of `knowledge_product`.
- A qatest 503 during the walk came from a QA-21 circular import, not from this spec.

## 11. Diagrams

None. The spec has no `diagrams/` folder or diagram slot.
