# "Open in Reporting" opens Innovation Packages on their IPSR page — Design

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/open-in-reporting-ipsr` |
| Status | Draft — Phase 2 |
| Depth | Lite · Bug Mode |
| Requirements | `requirements.md` (FR-1..3, NFR-1..3; approved by Santi 2026-12-11, "1") |
| Skills | `nestjs-feature`, `nestjs-data`, `nestjs-testing` (back) · `angular-developer`, `tailwind-design-system` (Cycle field) |
| Last updated | 2026-12-11 |

## 2. Executive Summary

The link builder learns the result type: `innovation_package` takes the IPSR template and the cycle's IPSR phase; every other type is untouched. The IPSR phase is a new nullable cycle column, written by a new Admin endpoint that mirrors the PRMS phase one, and shown on the Cycle screen beside the PRMS phase field. Both link callers already read the cycle through the membership row; that row gains one field.

## 3. Architecture Overview

| Layer | Today | After |
|---|---|---|
| Config | `spAccess.reportingResultUrl` (`SP_REPORTING_RESULT_URL`) | + `spAccess.reportingIpsrResultUrl` (`SP_REPORTING_IPSR_RESULT_URL`), same validation |
| Link builder | `reportingUrlFor(template, code, phase)` | Takes the result type and both templates/phases; picks the IPSR pair for `innovation_package` (FR-1, FR-2) |
| Callers | review header `assessment.service.ts:3449`; SP view `sp-view.service.ts:452,479` | Pass `resultTypeKey`, the IPSR template and `reportingIpsrPhaseId` |
| Membership read | `buildMembershipQuery` selects `cycles.reportingPhaseId` (`assessment.store.ts:729`) | + `cycles.reportingIpsrPhaseId` (one line; see P-3) |
| Cycle data | `cycles.reporting_phase_id` | + `cycles.reporting_ipsr_phase_id` (migration 0020) |
| Cycle API | `PUT /cycles/:id/reporting-phase` | + `PUT /cycles/:id/reporting-ipsr-phase`, same rules (FR-3) |
| Cycle screen | "PRMS phase" field (`cycle-view.html`) | + "PRMS IPSR phase" field, same component pattern |

**Rule (FR-1/FR-2), decision order inside the builder:**

| Result type | IPSR template set? | Link |
|---|---|---|
| `innovation_package` | yes | IPSR template + `phase=<IPSR phase>` (no `phase=` when the IPSR phase is null) |
| `innovation_package` | no | today's link: result template + PRMS phase (FR-1 "not configured") |
| any other type | — | today's link: result template + PRMS phase |
| any | result template unset **and** (not a package or IPSR template unset) | `null`, as today |

The `phase=` insertion keeps today's text rule (before the first `#`, `?` or `&`), for both templates.

## 4. Extended Directory Structure

| Path | Change |
|---|---|
| `server/src/config/sp-access.config.ts`, `server/src/config/env.validation.ts`, `server/.env.example`, `docs/infrastructure.md` | New optional env var |
| `server/src/assessment/reporting-link.ts` (+ spec) | Type-aware builder |
| `server/src/assessment/assessment.service.ts` (one call site), `assessment.store.ts` (membership select + record), `sp-view/sp-view.service.ts` | Callers + read |
| `server/src/database/drizzle/schema/cycles.ts`, `server/drizzle/0020_cycle_reporting_ipsr_phase.sql`, `meta/` snapshot + journal, `server/drizzle/rollback/0020_cycle_reporting_ipsr_phase.down.sql` | Data |
| `server/src/admin-config/cycles/` (`cycles.store.ts`, `cycles.service.ts`, `cycles.controller.ts`, `cycle-view.ts`, `models/cycle.model.ts`, new `dto/update-cycle-reporting-ipsr-phase.dto.ts`) | Endpoint |
| `client/src/app/core/api/cycles.models.ts`, `cycles-api.ts`, `pages/workspace/cycle/cycle-store.ts`, `cycle-view.ts/.html` | Cycle field |
| Test doubles: `server/test/support/in-memory-admin-config.ts`, `in-memory-assessment.ts` | Carry the new field |

## 5. Data Model

`cycles.reporting_ipsr_phase_id`: unsigned int, nullable, no default, no index — the twin of `reporting_phase_id` (`schema/cycles.ts:56`). Migration 0020 adds it; existing rows read `NULL` (FR-1 "no IPSR phase"). Rollback drops the column.

## 6. API Design

- `PUT /cycles/:id/reporting-ipsr-phase` — body `{ reportingIpsrPhaseId: number | null }`; whole number 1–4294967295 or `null`; Admin only; draft, active or closed cycle; idempotent; answers the cycle read after the commit. Same guards, validation and error codes as `PUT /cycles/:id/reporting-phase` (`cycles.controller.ts:152-175`).
- Cycle model gains `reportingIpsrPhaseId: number | null` everywhere `reportingPhaseId` is returned.
- `reportingUrl` on the assessment view and the SP view keeps its type (`string | null`).

## 7. Backend Module Design

- **Builder** stays a pure function with no Nest dependency, so its spec covers every row of the § 3 table without a module.
- **Callers** pass `membership.resultTypeKey` (already on the record, `assessment.store.ts:102`) and the new membership field. Backend route: `nestjs-feature` (endpoint), `nestjs-data` (column, migration), `nestjs-testing` (specs, e2e); `test-first` for the builder.
- **Endpoint** reuses the cycles unit of work and the PRMS-phase service method shape; the store gets `setReportingIpsrPhase(id, value)`.

## 8. Frontend / UX Component Architecture

- Mirror of Santi's own PRMS phase field (`8c1d4d11`, `14673ac7`): same input, same save path through `cycle-store`, label **"PRMS IPSR phase"**, helper text "The `phase=` number of Innovation Packages in PRMS (IPSR)". No new component, no new token.
- Page mode / environment: unchanged Cycle screen (Admin, desktop-first, responsive like the PRMS phase field).
- Design route: `impeccable-bridge` not needed — no new visual pattern; `angular-developer` + `tailwind-design-system`.

## 9. Shared Contracts or Package Extensions

`server/.env.example` and `docs/infrastructure.md` list `SP_REPORTING_IPSR_RESULT_URL` beside `SP_REPORTING_RESULT_URL`. Cris sets it on TEST and PROD to `https://reporting.cgiar.org/ipsr/detail/{resultCode}/general-information`.

## 10. Design Decisions

| ID | Decision | Why | Rejected |
|---|---|---|---|
| DD-1 | Pick the pair by `resultTypeKey === 'innovation_package'` inside the builder | One place decides; both callers stay identical (FR-1 SP scenario) | Branching in each caller (two copies drift) |
| DD-2 | IPSR route in a **second env template**, not derived by rewriting the result template | The two PRMS routes differ by more than a word (`/result/result-detail/` vs `/ipsr/detail/`); rewriting text is fragile | String replace on the result template |
| DD-3 | IPSR phase is **cycle data** (column + endpoint + field) | The Admin fixes it without a deploy; same pattern as `cycle-reporting-phase` | "PRMS phase + 1" in code (P-11 unverified; silent break) |
| DD-4 | A **separate endpoint** `PUT …/reporting-ipsr-phase` | Additive; the existing endpoint's contract and tests stay untouched; absent-vs-null ambiguity avoided | Optional second field on the existing body |
| DD-5 | IPSR template unset → today's link for packages | Deploy order safe: code can ship before Cris sets the env var (FR-1) | `null` (would remove the button for packages) |
| DD-6 | Add the field to the shared membership select, coordinated with Yeck (P-3) | Both callers already read the cycle there; a second query per view is more code for one number | A separate cycles lookup in each caller |

Reversion challenge (Step 2.3): no DD removes, disables or inverts delivered behavior — n/a.

## 11. Premise Ledger

Verified 9 · UNVERIFIED 3 (High 1, Low 2).
Blast-radius triggers: `live-path` (names the "Open in Reporting" action) · `shared-state` (the membership select is read by more than one service) · `consumer` (changes the cycle model, a stored field, and an exported function).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | The link is built only in `reportingUrlFor`, from one template + code + phase, with no result-type input | location | `server/src/assessment/reporting-link.ts:14-29` | 39778503 | DD-1 moves elsewhere (High) | — |
| P-2 | Review button: assessment view → `assessment.service.ts:3449` → `reportingUrlFor`; SP button: `sp-view.service.ts:452` → `reportingUrlOf` `:479` → `reportingUrlFor`. No result-type branch on either path | live-path | as cited | 39778503 | Fix would miss a path (High) | — |
| P-3 | Both callers get `reportingPhaseId` from `buildMembershipQuery` (`assessment.store.ts:698-729`, record `:127`, mapping `:860`); Yeck is changing that select tonight for F-064 | shared-state | `assessment.store.ts:698,729,860`; Yeck's 2026-12-10 map | 39778503 | DD-6 conflicts on merge (Low: one-line additive conflict) | — |
| P-4 | `resultTypeKey` is on the membership record | location | `assessment.store.ts:102,717,850` | 39778503 | Callers need another read (Low) | — |
| P-5 | The package result type key is `innovation_package` | data-env | `grep -oE '"result_types":\[[^]]*\]' server/src/admin-config/field-config/fixtures/reporting-qa-catalog-2026.json` → keys include `innovation_package` | 39778503 | DD-1 matches nothing (High) | — |
| P-6 | No branch already fixes this | existence | `git log --all -i -E --grep="ipsr\|F-063\|open in reporting\|reporting link"` → no IPSR fix; `git grep -i "ipsr/detail"` over `server/src client/src` on 40 latest remote branches → 0 hits | 39778503 | Spec unnecessary (High) | — |
| P-7 | Next free migration is 0020 | data-env | `ls server/drizzle/` → last `0019_round_one_shared_assessment.sql`; rollback last `0019_…down.sql` | 39778503 | Renumber (Low) | — |
| P-8 | Every reader of `reportingPhaseId` / `reportingUrlFor` / `reportingResultUrl` | consumer | `grep -rln "reportingPhaseId\|reporting_phase_id\|reportingUrlFor\|reportingUrlOf\|reportingResultUrl" server/src server/test client/src` → 44 files (server cycles module + specs, assessment service/store/specs, sp-view, config, schema + schema.spec, ingestion specs, 4 e2e suites, 5 test supports; client cycles api/models/store/view + specs) | 39778503 | A fixture or consumer missed → type or test break (Low) | — |
| P-9 | The Cycle screen's PRMS phase field was built by Santi and nobody touched those files in the last 3 days | other | `git log -S reportingPhaseId -- client/src` → `14673ac7`, `8c1d4d11` (SantiagoSC1999); `git log --all --since=3.days -- cycle-view.html cycle-store.ts cycles-api.ts cycles.models.ts` → none | 39778503 | Front belongs to Yeck (Low) | — |
| P-10 | PRMS serves packages at `/ipsr/detail/{code}/general-information?phase=<IPSR phase>`, 9 for IPSR 2026 in PROD | data-env | UNVERIFIED — confirm at source before relying on it | — | DD-2 template value wrong (**High**) | user-stated (Santi, PROD screenshot 2026-12-11); settled at T-5 by clicking 28866's link on qatest/PROD |
| P-11 | IPSR phase = PRMS phase + 1 as a PRMS rule | data-env | UNVERIFIED — confirm at source before relying on it | — | Only a possible default; no decision rests on it (Low) | PRMS team via Santi; not required to ship |
| P-12 | Merge order with Yeck's F-064 on `assessment.store.ts` | other | UNVERIFIED — confirm at source before relying on it | — | One-line conflict to resolve (Low) | T-3 first step: ask Yeck, check `origin/staging` for F-064 |

## 12. Budget (Step 2.4)

| Expected | Value |
|---|---|
| Tasks | 5 (regression test · builder + callers + config · data + endpoint · Cycle field · qatest/PROD walk) |
| LOC | ~330 hand-written (tests ~170) + generated drizzle snapshot |
| Review rounds | 1 per task (5) |

Matches Lite-plus-migration; no re-depth needed.
