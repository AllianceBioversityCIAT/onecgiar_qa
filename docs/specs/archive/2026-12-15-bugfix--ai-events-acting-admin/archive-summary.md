# Archive Summary — An Admin acting as Assessor can save the IRL / IUL reason

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-events-acting-admin` |
| Archive Path | `docs/specs/archive/2026-12-15-bugfix--ai-events-acting-admin/` |
| Archive Date | 2026-12-15 (run 2) |
| Branch | `docs/archive-done-specs-2026-12-15` (spec branch; integration branch `staging`) |
| Final Status | **Delivered** — in `main` (production), verified by the Leader 2026-12-15 |

## 2. Outcome

An Admin acting as Assessor or Lead Assessor is that role on a result's AI routes: the IRL / IUL reason saves (events 204 instead of 403 `ASSESSMENT_READ_ONLY`) and the field validates. Plain Admin, acting TPB / PPU, off-round and non-Admin headers keep their refusals.

## 3. Requirements Delivered

| ID | Status |
|---|---|
| FR-1 acting role reaches the AI routes (3 scenarios) | Delivered |
| FR-2 no acting role / non-reviewer role stays read-only (3 scenarios) | Delivered |
| NFR-1 header only, 400 on an unknown value · NFR-2 no schema change · NFR-3 builds | Delivered |

## 4. Files Changed

| Package | Files |
|---|---|
| client | `core/api/acting-role.ts` (route match + comments), `acting-role.spec.ts` |
| server | `assessment/ai-suggestions.controller.ts`, `ai-suggestions.service.ts` (signatures), `assessment/AGENTS.md`, new `ai-suggestions.controller.spec.ts`, `test/ai-suggestions.e2e-spec.ts` |

## 5. Test Evidence

| Check | Result |
|---|---|
| Red runs before each fix | Quoted in `execution.md` (403 ≠ 204; null ≠ 'ASSESSOR') |
| Falsifiers | 5 run, all observed red, reverted |
| Reviewers | T-2 PASS · T-1 PASS ×2 (risk + reliability lenses) |
| Full suites | server e2e 1480/1480 · client 1498 passed / 1 skipped |
| G-1 qatest | 10208 / timeline 54: events 204, field Validated |

No `test-report.md` — accepted (Santi, 2026-12-07; again 2026-12-15: "archiva todo lo que necesites", delivered to production).

## 6. Validation Summary

`validation-report.md`: **PASS**, 0 FAIL, 5 WARN — all accepted by Santi 2026-12-07.

## 7. Accepted Warnings And Follow-Ups

| ID | Item | Outcome |
|---|---|---|
| W-1 | Acting-Admin AI usage stored as the acted role; first event wins the once-per-key slot | **Closed** by `bugfix/ai-usage-admin-role-code` (`ADMIN_AS_*` role codes, migration `0018`), archived the same day |
| W-2 | Test LOC ~285 vs ~150 | Accepted; recurrence recorded in kaizen (P3) |
| W-3 | No `test-report.md` | Accepted |
| W-4 | 2 flaky OpenAPI e2e checks in unrelated suites | Track separately |
| W-5 | `.agents/` persona drift | Separate branch |

## 8. Historical Notes

- **Archive run 1** happened on 2026-12-07 on `fix/ai-events-acting-admin` (commit `3502e889`), after that branch had already merged to `staging`. The archive commit never reached `staging`, so the spec stayed active there. This run 2 restores the run-1 `validation-report.md` verbatim and carries the run-1 kaizen entry forward.
- Found while testing ITSM-1833 (`bugfix/ai-reason-level-number`) on qatest; both branches reached `staging` together, as Yeck asked.
- Acting TPB now sees the copied / edited marks on the list (DD-2), confirmed coherent by Yeck.

## 9. Constitution Sync And Diagrams

- Guide sync: none owed — `server/src/assessment/AGENTS.md` was updated inside the spec and is current on `staging`.
- Factual sweep of root guides: no claim falsified. TRD / ADR: none overturned. CodeGraph: `.codegraph/` absent.
- Diagrams: none; no baseline diagram slot made stale.
