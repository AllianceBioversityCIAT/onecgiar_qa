# Archive Summary — An Admin acting as Assessor can save the IRL / IUL reason

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-events-acting-admin` |
| Archive Path | `docs/specs/archive/2026-12-07-bugfix--ai-events-acting-admin/` |
| Archive Date | 2026-12-07 |
| Branch | `fix/ai-events-acting-admin` (spec branch; integration branch `staging`) |
| Final Status | **Delivered** — on `dev` (`1f46642`) and `staging` (`d42692b`, Yeck OK 2026-12-07) |

## 2. Outcome

An Admin acting as Assessor or Lead Assessor is now that role on a result's AI routes: the IRL / IUL reason saves (events 204 instead of 403 `ASSESSMENT_READ_ONLY`) and the field validates. Plain Admin, acting TPB / PPU, off-round and non-Admin headers keep today's refusals.

## 3. Requirements Delivered

| ID | Status |
|---|---|
| FR-1 acting role reaches the AI routes (3 scenarios) | Delivered |
| FR-2 no acting role / non-reviewer role stays read-only (3 scenarios) | Delivered |
| NFR-1 header only, 400 on unknown value | Delivered |
| NFR-2 no schema change | Delivered |
| NFR-3 builds | Delivered |

## 4. Files Changed

| Package | Files |
|---|---|
| client | `core/api/acting-role.ts` (route match + comments), `acting-role.spec.ts` |
| server | `assessment/ai-suggestions.controller.ts`, `ai-suggestions.service.ts` (signatures), `assessment/AGENTS.md`, new `ai-suggestions.controller.spec.ts`, `test/ai-suggestions.e2e-spec.ts` |

Commits: `d0f2844` (T-2), `4d03138` (T-1), plus docs.

## 5. Test Evidence

| Check | Result |
|---|---|
| Red runs before each fix | Quoted in `execution.md` (403 ≠ 204; null ≠ 'ASSESSOR') |
| Falsifiers | 5 run, all observed red, reverted |
| Reviewers | T-2 PASS · T-1 PASS ×2 (risk + reliability lenses) |
| Full suites | server e2e 1480/1480 · client 1498 passed / 1 skipped |
| G-1 qatest | 10208 / timeline 54: events 204, field Validated |

No `test-report.md` — accepted by Santi (2026-12-07).

## 6. Validation Summary

`validation-report.md`: **PASS**, 0 FAIL, 5 WARN — all accepted by Santi 2026-12-07.

## 7. Accepted Warnings And Follow-Ups

| ID | Item | Owner / next step |
|---|---|---|
| W-1 | Acting-Admin AI usage stored as `ASSESSOR` / `LEAD_ASSESSOR` mixes coordinator views into future shown-vs-copied metrics (P2-4193 / 4194); first event wins the once-per-key slot | **Follow-up spec** (Santi decision 2026-12-07): store acting-Admin rows as `ADMIN_AS_ASSESSOR` / `ADMIN_AS_LEAD_ASSESSOR`; correct the 7-dic decision in `docs/qa-context.md` there |
| W-2 | Test LOC ~285 vs ~150 | Accepted; recurrence recorded in kaizen |
| W-3 | No `test-report.md` | Accepted |
| W-4 | 2 flaky OpenAPI e2e checks in unrelated suites | Track separately |
| W-5 | `.agents/` persona drift | Separate branch |

## 8. Historical Notes

- Found while testing ITSM-1833 (`fix/ai-reason-level-number`) on qatest; both branches reached `staging` together, as Yeck asked.
- Yeck's post-merge review (2026-12-07) confirmed the approach (same path as `/assessment`, no permission gap) and raised W-1.
- Acting TPB now sees the copied / edited marks on the list (DD-2) — confirmed coherent by Yeck.

## 9. Diagrams

None — the spec has no `diagrams/` folder and made no baseline diagram slot stale.
