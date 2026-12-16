# Archive Summary — "Open in Reporting" opens Innovation Packages on their IPSR page (F-063)

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/open-in-reporting-ipsr` |
| Archive Path | `docs/specs/archive/2026-12-15-bugfix--open-in-reporting-ipsr/` |
| Archive Date | 2026-12-15 |
| Branch | `docs/archive-done-specs-2026-12-15` (spec branch; integration branch `staging`) |
| Final Status | **Delivered** — in `main` (production), verified by the Leader 2026-12-15 |

## 2. Outcome

For an Innovation Package, "Open in Reporting" (review page and SP view) now opens `/ipsr/detail/<code>/general-information` with the IPSR phase the Admin sets per cycle, instead of the result-detail page that answered "Not reported in Reporting 2026". Every other result type keeps its link.

## 3. Requirements Delivered

| ID | What | Evidence |
|---|---|---|
| FR-1 | Package links to its IPSR page (4 scenarios) | unit + e2e; qatest T-5 step 4 |
| FR-2 | Every other type keeps today's link | builder table + qatest KP check |
| FR-3 | Admin sets the IPSR phase per cycle (API + Cycle screen) | unit + e2e; Cycle screen desktop / 390 px |
| NFR-1..3 | Env var validated, additive migration and contract | suites |

## 4. Files Changed

| Area | Files |
|---|---|
| Migration | `server/drizzle/0020_cycle_reporting_ipsr_phase.sql` (one nullable column), snapshot, journal, rollback |
| server | `assessment/reporting-link.ts` (type-aware builder), `assessment.service.ts`, `sp-view.service.ts`, `assessment.store.ts` (membership select), `admin-config/cycles/*` (endpoint, DTO, audit action), `config/sp-access.config.ts`, `env.validation.ts` |
| client | `core/api/cycles-api.ts`, `cycles.models.ts`, `cycle/cycle-store.ts`, `cycle-view.*` |
| docs | `config/AGENTS.md`, `admin-config/AGENTS.md`, `docs/infrastructure.md`, `docs/sp-view/*` |

## 5. Test Evidence

| Check | Result |
|---|---|
| Red first (T-1) | Two service-level reds quoted: result-detail `?phase=8` vs IPSR `?phase=9` |
| Falsifiers | T-2 4, T-3 4, T-4 2 — all observed red, reverted |
| Reviewers | T-1 PASS · T-2 PASS ×2 (parallel lenses) · T-3 PASS · T-4 PASS |
| Suites (baseline Pass rule) | unit 5088 / 6 pre-existing · e2e 52 files / 1592 · tsc 29 pre-existing, none new |
| T-5 qatest | Steps 1–4 PASS (Santi, 2026-12-11) |

No `test-report.md` and no `validation-report.md` — absence accepted by Santi (2026-12-15, "archiva todo lo que necesites"; delivered to production).

## 6. Validation Summary

No formal validation run. Every task Reviewer PASS with Leader re-runs (`VERIFIED`); T-5 qatest walk passed.

## 7. Accepted Warnings And Follow-Ups

| # | Item | Owner |
|---|---|---|
| 1 | T-5 step 5 (PROD): set IPSR phase 9, click package 28866, move F-063 to *Fixed* in the Excel log | Santi (Cris sets `SP_REPORTING_IPSR_RESULT_URL` in PROD) |
| 2 | LOC ~1380 vs ~520 — two tripwires, both accepted by Santi | kaizen P3 |
| 3 | No stub-driver test pins `setReportingIpsrPhase` SQL (checked on qatest instead) | Accepted |
| 4 | Client accepts 0 and values above 4294967295 (server 400s) | Accepted; change both phase fields together |
| 5 | Two module-guide lines stale or missing | kaizen P1, P2 (guide-sync) |

## 8. Historical Notes

- T-2's Verification demanded `tsc` and `pnpm test` green while T-1's red-first cases and 29 pre-existing tsc errors made that impossible; Santi approved a baseline Pass rule (`baseline/`).
- A session died after T-3/T-4 code was written; a fresh worker per task audited the partial diff (rung 4).
- The `dev` merge conflicted with F-064 (`assessment.store.ts`) and F-028; Yeck merged both.

## 9. Constitution Sync And Diagrams

- Guide sync: 2 pending items. Factual sweep / TRD: nothing. CodeGraph: absent. Diagrams: none.
