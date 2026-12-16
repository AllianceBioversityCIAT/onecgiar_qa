# Kaizen Entry — bugfix/open-in-reporting-ipsr

## Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/open-in-reporting-ipsr` |
| Date | 2026-12-15 |
| Branch | docs/archive-done-specs-2026-12-15 (spec branch — Integration Branch: staging) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 4 + T-5 (HITL) | tasks.md |
| Reviewer FAIL rework attempts | 0 | execution.md |
| HALTs / FATAL_FAILs | 0 (1 runtime event: session death → rung 4) | execution.md — Resume note |
| Pivots | 0 (2 execute-time Pass-rule amendments, approved by Santi) | execution.md — T-2 / T-3 pre-start |
| PRODUCT_BUGs | n/a (no test-report.md, absence accepted) | — |
| Judgment-day severe findings | 0 (round 2, both judges PASS) | judgment.md |
| Validation FAIL / WARN | n/a (no validation-report.md, absence accepted) | — |
| Tasks closed under `REVIEW_WAIVED` (by flag) | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` (by task) | 0 | execution.md |
| Escaped defects (§3) | 0 | execution.md — T-5 |
| Budget | ~1380 LOC vs ~520 (×2.65); 2 tripwires, both accepted | execution.md — Budget tripwires |

## Lessons

No new lesson. Both signals are recurrences of existing lessons (P3, P4).

## Noted, not a lesson

- Session death mid-run left 26 uncommitted files; rung 4 recovered them with no rework. Resilience worked.
- Expected `dev` merge conflicts (F-064, F-028) were planned in design R-2; Yeck took the merge.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/admin-config/AGENTS.md:15` — `admin-config.context.ts` row |
| Edit | Replace `(the ten logged writes)` with `(the eleven logged writes)` — `cycle_reporting_ipsr_phase_update` is the eleventh `AdminConfigAction`. |
| Severity | Low |
| Status | applied (2026-12-15) |

### P2

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/database/AGENTS.md:25` — `cycles` bullet, after the `reporting_phase_id` sentence |
| Edit | `` `reporting_ipsr_phase_id` (`INT UNSIGNED`, nullable; the PRMS IPSR phase an Innovation Package's Open in Reporting link opens) is set per cycle by an admin; migration `0020_cycle_reporting_ipsr_phase.sql` is additive (one nullable column), with the manual down script `drizzle/rollback/0020_cycle_reporting_ipsr_phase.down.sql`. `` |
| Severity | Low |
| Status | applied (2026-12-15) |

### P3

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Add source `bugfix/open-in-reporting-ipsr` — recurrence (×2.65): production stayed small (~200), tests drove it — the T-2 e2e and the T-4 `cycle-view.spec.ts` mirrored every case of their PRMS-phase twins. Note: when a feature mirrors an existing twin (endpoint or field), size its tests from the twin's own test LOC. |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P4

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-admin-config--timeline-step-times-2 |
| Edit | Add source `bugfix/open-in-reporting-ipsr` — recurrence: T-2 Verification demanded `tsc --noEmit` and `pnpm test` green, but HEAD already had 29 tsc errors and 6 unit failures, and T-1's red-first cases stayed red until T-3. Two execute-time Pass-rule amendments were needed (execution.md — T-2 / T-3 pre-start). Note: a task after a red-first task, or on a tree with known failures, states its Pass rule against a captured baseline. |
| Severity | Medium |
| Status | applied (2026-12-15) |
| Apply note | Recurrence recorded in the lesson; the lesson is outside the top-10 digest cut (Santi, 2026-12-15), so no row. |

### Archive Step 3 (constitution sync)

- **Guide sync:** P1, P2 above (Reviewer advisories on T-2, confirmed at HEAD on 2026-12-15).
- **Factual sweep of root `CLAUDE.md` / `AGENTS.md`:** no claim falsified.
- **TRD & ADR:** no ADR overturned.
- **CodeGraph:** `.codegraph/` absent.
