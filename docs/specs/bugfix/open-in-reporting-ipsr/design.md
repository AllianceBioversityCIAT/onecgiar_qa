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

The `phase=` insertion keeps today's text rule for both templates: inserted before the first `#` (or at the end when there is none), joined with `?` when the part before it has no `?`, else with `&` (`reporting-link.ts:25-28`). (J-S-2)

**Builder signature (J-S-5).** `reportingUrlFor` takes one options object — templates `{ result, ipsr }`, and `{ resultCode, resultTypeKey, phaseId, ipsrPhaseId }`. The 3-argument form is removed and its 6 positional call sites in `reporting-link.spec.ts` migrate; `SpViewService.reportingUrlOf` takes the result type and both phases. The `spAccess` config (`registerAs`, inferred type, `sp-access.config.ts:12-15`) gains `reportingIpsrResultUrl: process.env.SP_REPORTING_IPSR_RESULT_URL || undefined`, a **required** `string | undefined` property, so the config literals `{ apiKey: undefined, reportingResultUrl }` at `assessment.service.spec.ts:158` and `sp-view.service.spec.ts:22` add `reportingIpsrResultUrl: undefined` (A2-1). `assessment.service.ts` keeps reading the optional injection with `this.spAccess?.` (`:513-514`).

**Deploy and rollback order (J-S-6).** The membership select reads the new column, so migration 0020 must run before the new code: the pipeline already applies migrations before the new API starts (`docs/infrastructure.md:45`; qatest pipeline runs drizzle migrate). Rollback: roll the code back first, then drop the column with the rollback script.

## 4. Extended Directory Structure

| Path | Change |
|---|---|
| `server/src/config/sp-access.config.ts`, `server/src/config/env.validation.ts`, `server/.env.example`, `docs/infrastructure.md` | New optional env var |
| `server/src/assessment/reporting-link.ts` (+ spec) | Type-aware builder |
| `server/src/assessment/assessment.service.ts` (one call site), `assessment.store.ts` (membership select + record), `sp-view/sp-view.service.ts` | Callers + read |
| `server/src/database/drizzle/schema/cycles.ts`, `server/drizzle/0020_cycle_reporting_ipsr_phase.sql`, `meta/` snapshot + journal, `server/drizzle/rollback/0020_cycle_reporting_ipsr_phase.down.sql` | Data |
| `server/src/admin-config/cycles/` (`cycles.store.ts`, `cycles.service.ts`, `cycles.controller.ts`, `cycle-view.ts`, `models/cycle.model.ts`, new `dto/update-cycle-reporting-ipsr-phase.dto.ts`) | Endpoint |
| `client/src/app/core/api/cycles.models.ts`, `cycles-api.ts`, `pages/workspace/cycle/cycle-store.ts`, `cycle-view.ts/.html`, and their specs `cycles-api.spec.ts`, `cycle-store.spec.ts`, `cycle-view.spec.ts` (A2-4) | Cycle field |
| `server/src/admin-config/admin-config.context.ts`, `server/src/admin-config/AGENTS.md` | New audit action `cycle_reporting_ipsr_phase_update` (J-2) |
| Test doubles and e2e config (J-3): `server/test/support/in-memory-admin-config.ts`, `in-memory-assessment.ts` (`FakeTimeline` gains `reportingIpsrPhaseId`, read at `:116`, `:918`), `assessment-app.ts` (`spAccess` override type `:137`, `:299-303`), `ingestion-app.ts:105`, `real-load-writer.ts:85`, `server/vitest.config.e2e.ts:43` (IPSR template env) | Carry the new field / template |
| `Cycle` literals in specs (J-3): `ingestion-reporting-state.e2e-spec.ts:88`, `ingestion/load-runner.spec.ts:84`, `loads.service.spec.ts:87`, `loads.unit-of-work.spec.ts:118`, `admin-config/timelines/timeline-loads.spec.ts:129`, `timelines.unit-of-work.spec.ts`, `field-config/field-config.service.spec.ts`, `field-config.unit-of-work.spec.ts` | `reportingIpsrPhaseId: null` |
| Pinned schema and contract tests (J-S-1): `schema.spec.ts:309-310` (SQL file count 20 → 21), `:3339-3342` (last journal entry → 0020), `:713-727` (cycles column set); `cycles.unit-of-work.spec.ts:25-30` (positional rows) and `:209` (`Cycle` literal, B2-1); `admin-config-cycles.e2e-spec.ts:936-972` (OpenAPI `CycleModel.required` + DTO schema); `env.validation.spec.ts:178-198` (IPSR template cases) | Updated with the change |
| Docs and descriptions (J-5): `server/src/config/AGENTS.md:17,47`, `docs/sp-view/README.md:75`, `docs/sp-view/reporting-integration.md:105`, `models/assessment.model.ts:95`, `sp-view/models/sp-view.model.ts:292`, `reporting-link.ts` header, `sp-access.config.ts:9-11` | Describe both templates |

## 5. Data Model

`cycles.reporting_ipsr_phase_id`: unsigned int, nullable, no default, no index — the twin of `reporting_phase_id` (`schema/cycles.ts:56`). Migration 0020 adds it; existing rows read `NULL` (FR-1 "no IPSR phase"). Rollback drops the column.

## 6. API Design

- `PUT /cycles/:id/reporting-ipsr-phase` — body `{ reportingIpsrPhaseId: number | null }`; whole number 1–4294967295 or `null`; Admin only; draft, active or closed cycle; idempotent; answers the cycle read after the commit. Same validation and error codes as `PUT /cycles/:id/reporting-phase` (handler `cycles.controller.ts:148-174`); the Admin guard is the class-level `@RequirePermission(Permission.ADMIN_ACCESS)` (`:60`), inherited by the new method. Audit: logs the new action `cycle_reporting_ipsr_phase_update`, added to the closed union `AdminConfigAction` (`admin-config.context.ts:4-14`), so the trail tells the two phases apart (J-2).
- Cycle model gains `reportingIpsrPhaseId: number | null` everywhere `reportingPhaseId` is returned.
- `reportingUrl` on the assessment view and the SP view keeps its type (`string | null`).

## 7. Backend Module Design

- **Builder** stays a pure function with no Nest dependency, so its spec covers every row of the § 3 table without a module.
- **Callers** pass `membership.resultTypeKey` (already on the record, `assessment.store.ts:102`) and the new membership field. Backend route: `nestjs-feature` (endpoint), `nestjs-data` (column, migration), `nestjs-testing` (specs, e2e); `test-first` for the builder.
- **Endpoint** reuses the cycles unit of work and the PRMS-phase service method shape; the store gets `setReportingIpsrPhase(id, value)`.

## 8. Frontend / UX Component Architecture

- Owner: Santi built the PRMS phase field and nobody touched those files in 3 days (P-9), so he builds the twin; Yeck is told before the merge (supersedes proposal R-2, J-4).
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

Verified 11 · UNVERIFIED 3 (High 1, Low 2). (Round 1 of judgment day: P-8 corrected to 43, P-3 split, P-13 and P-14 added.)
Blast-radius triggers: `live-path` (names the "Open in Reporting" action) · `shared-state` (the membership select is read by more than one service) · `consumer` (changes the cycle model, a stored field, and an exported function).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | The link is built only in `reportingUrlFor`, from one template + code + phase, with no result-type input | location | `server/src/assessment/reporting-link.ts:14-29` | 39778503 | DD-1 moves elsewhere (High) | — |
| P-2 | Review button: assessment view → `assessment.service.ts:3449` → `reportingUrlFor`; SP button: `sp-view.service.ts:452` → `reportingUrlOf` `:479` → `reportingUrlFor`. No result-type branch on either path | live-path | as cited | 39778503 | Fix would miss a path (High) | — |
| P-3 | Both callers get `reportingPhaseId` from `buildMembershipQuery` (`assessment.store.ts:698-729`, record `:127`, mapping `:860`); the SP view reaches it through `findMembership` (`sp-view.service.ts:336`) | shared-state | `assessment.store.ts:698,729,860`; `sp-view.service.ts:336` | 39778503 | DD-6 must read elsewhere (High) | — |
| P-4 | `resultTypeKey` is on the membership record | location | `assessment.store.ts:102,717,850` | 39778503 | Callers need another read (Low) | — |
| P-5 | The package result type key is `innovation_package` | data-env | `grep -oE '"result_types":\[[^]]*\]' server/src/admin-config/field-config/fixtures/reporting-qa-catalog-2026.json` → keys include `innovation_package` | 39778503 | DD-1 matches nothing (High) | — |
| P-6 | No branch already fixes this | existence | `git log --all -i -E --grep="ipsr\|F-063\|open in reporting\|reporting link"` → no IPSR fix; `git grep -i "ipsr/detail"` over `server/src client/src` on 40 latest remote branches → 0 hits | 39778503 | Spec unnecessary (High) | — |
| P-7 | Next free migration is 0020 | data-env | `ls server/drizzle/` → last `0019_round_one_shared_assessment.sql`; rollback last `0019_…down.sql` | 39778503 | Renumber (Low) | — |
| P-8 | Every reader of `reportingPhaseId` / `reportingUrlFor` / `reportingResultUrl` | consumer | `grep -rln "reportingPhaseId\|reporting_phase_id\|reportingUrlFor\|reportingUrlOf\|reportingResultUrl" server/src server/test client/src` → **43** files (server/src 26: cycles module + specs, field-config and timelines specs, assessment service/store/specs, sp-view, config, schema + schema.spec, ingestion specs, `database/AGENTS.md`; server/test 9: 4 e2e suites + 5 supports; client/src 8: cycles api/models/store/view + specs). Same 43 with `git grep -l` | 0769d8af | A fixture or consumer missed → type or test break (Low) | — |
| P-9 | The Cycle screen's PRMS phase field was built by Santi and nobody touched those files in the last 3 days | other | `git log -S reportingPhaseId -- client/src` → `14673ac7`, `8c1d4d11` (SantiagoSC1999); `git log --all --since=3.days -- cycle-view.html cycle-store.ts cycles-api.ts cycles.models.ts` → none | 39778503 | Front belongs to Yeck (Low) | — |
| P-10 | PRMS serves packages at `/ipsr/detail/{code}/general-information?phase=<IPSR phase>`, 9 for IPSR 2026 in PROD | data-env | UNVERIFIED — confirm at source before relying on it | — | DD-2 template value wrong (**High**) | user-stated (Santi, PROD screenshot 2026-12-11); settled at T-5 by clicking 28866's link on qatest/PROD |
| P-11 | IPSR phase = PRMS phase + 1 as a PRMS rule | data-env | UNVERIFIED — confirm at source before relying on it | — | Only a possible default; no decision rests on it (Low) | PRMS team via Santi; not required to ship |
| P-12 | Yeck is changing the same membership select for F-064 (2026-12-10 map); merge order unknown | other | UNVERIFIED — confirm at source before relying on it | — | One-line conflict to resolve (Low) | T-2 first step (the task that edits `assessment.store.ts`): ask Yeck, check `origin/staging` for F-064 |
| P-13 | The audit action is a closed union, already asserted by name in unit and e2e tests | consumer | `admin-config.context.ts:4-14`; `cycles.service.ts:191`; `cycles.service.spec.ts:715,736`; `admin-config-cycles.e2e-spec.ts:705,714` | 0769d8af | New action not typed → build red (Low) | — |
| P-14 | `npx tsc --noEmit -p tsconfig.json` type-checks specs and `test/` (the build config excludes them) | data-env | `server/tsconfig.json` has no `include`/`exclude`; `server/tsconfig.build.json` excludes `test` and `**/*spec.ts` | 0769d8af | Fixture breaks go unseen (Low) | — |

## 12. Budget (Step 2.4)

| Expected | Value |
|---|---|
| Tasks | 5, in compile order (J-S-3): T-1 regression test (red) · **T-2 data first**: column, migration 0020 + rollback, membership select, endpoint, audit action, pinned tests · T-3 builder + callers + config + docs · T-4 Cycle field · T-5 qatest/PROD walk |
| LOC | ~520 hand-written (tests and fixtures ~280, Cycle field ~70) + generated drizzle snapshot (J-6) |
| Review rounds | 1 per task (5); T-2 may take 2 (many pinned tests) |

Lite depth with a migration; the estimate grew after judgment day but stays one bounded bug — no re-depth.
