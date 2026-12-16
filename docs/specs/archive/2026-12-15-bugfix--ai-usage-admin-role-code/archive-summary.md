# Archive Summary — Record an acting Admin's AI usage under its own role code

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-usage-admin-role-code` |
| Archive Path | `docs/specs/archive/2026-12-15-bugfix--ai-usage-admin-role-code/` |
| Archive Date | 2026-12-15 |
| Branch | `docs/archive-done-specs-2026-12-15` (spec branch; integration branch `staging`) |
| Final Status | **Delivered** — in `main` (production), verified by the Leader 2026-12-15 |

## 2. Outcome

An Admin acting as Assessor / Lead Assessor now records AI usage as `ADMIN_AS_ASSESSOR` / `ADMIN_AS_LEAD_ASSESSOR`, and the once-per-key slot includes `role_code`, so an Admin's event never takes a real reviewer's slot. Readers count each key once. Closes W-1 of `bugfix/ai-events-acting-admin`.

## 3. Requirements Delivered

| ID | What | Evidence |
|---|---|---|
| FR-1 | Acting Admin's usage row names the Admin (3 scenarios) | e2e; G-1 rows 76, 79, 80 |
| FR-2 | Admin and real reviewer never share a slot (3 scenarios) | e2e; G-1 rows 69 + 76 |
| FR-3 | Reason still saves; readers still count the Admin | e2e + store spec |
| NFR-1..4 | Contract, single-`ALTER` migration, rollback pre-check, builds | schema spec; G-1 `SHOW INDEX` |

## 4. Files Changed

| Area | Files |
|---|---|
| Migration | `server/drizzle/0018_ai_usage_role_key.sql` (one `ALTER`), `rollback/0018_*.down.sql`, `meta/0018_snapshot.json`, journal |
| server | `schema/ai-suggestion-usage.ts`, `assessment/ai-suggestions.service.ts`, `ai-usage.store.ts`, `ai-suggestions.controller.ts` (Swagger text) |
| docs | `docs/qa-context.md`, `server/src/assessment/AGENTS.md`, `server/src/database/AGENTS.md` |
| tests | `ai-suggestions.e2e-spec.ts`, `ai-usage.store.spec.ts`, `schema.spec.ts`, fake `in-memory-ai-usage.ts` |

## 5. Test Evidence

| Check | Result |
|---|---|
| Red runs + 5 falsifiers | Quoted in `execution.md` T-1 |
| Reviewer | PASS (checklist, effort high) |
| Suites | unit 4697 / 6 known Windows-only failures · full e2e 1488/1488 |
| G-1 qatest | PASS (2026-12-07): MySQL 8.0.46, `uq_ai_usage_once` unique on 5 columns; Admin and Assessor rows stored side by side |

No `test-report.md` and no `validation-report.md` — absence accepted by Santi (2026-12-15, "archiva todo lo que necesites"; delivered to production).

## 6. Validation Summary

No formal validation run. Reviewer PASS with a Leader re-run (`VERIFIED`) and G-1 PASS on qatest.

## 7. Accepted Warnings And Follow-Ups

| # | Item | Outcome |
|---|---|---|
| 1 | `0018` collision with `feat/round-one-second-assessment` (P-12 / R-3) | Resolved at merge time (migration numbering since coordinated by assigned numbers) |
| 2 | `GET /ai-suggestions/analysis/missing-reasons` not called on qatest (Reviewer advisory) | Open, low risk |
| 3 | Rows stored before the fix keep `ASSESSOR` (rows 67-69, 75) | Non-goal, accepted |
| 4 | LOC ~350 vs ~215 (×1.6) | Accepted 2026-12-07; kaizen P1 |

## 8. Historical Notes

- `drizzle-kit` emitted two statements; they were hand-edited into one `ALTER` so the table is never without a once-key (P-10, P-16 settled at G-1).
- The `dev` merge conflicted in `worklist.service.ts` (v1 on `dev`, v2 on `staging`); resolved to `staging`.
- `tasks.md` said "Santi applies 0018"; the `qa-dev-cicd` pipeline applied it. Corrected during execution.

## 9. Constitution Sync And Diagrams

- Guide sync: none owed — both module guides were updated inside the spec. Factual sweep / TRD: nothing owed. CodeGraph: absent. Diagrams: none.
