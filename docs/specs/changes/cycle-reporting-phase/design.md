# Reporting phase per cycle — Design

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/cycle-reporting-phase` |
| Requirements | `requirements.md` FR-1…FR-4, NFR-1…NFR-4 |
| Status | Draft |
| Depth | Standard |
| Verified at | `3501a78` (worktree `D:/PRMS/onecgiar_qa-review-open`) |
| Stack skills | server: `nestjs-feature` (lead), `nestjs-data`, `nestjs-testing` · client: `angular-developer`, `tailwind-design-system` |
| Backend route | architecture: not significant → existing design (cycles module); api-contract → `api-design-principles`; implement → `nestjs-feature` + `nestjs-data` (migration) |
| Exploration | delegated scout, findings as citations (2026-12-02) |
| Last updated | 2026-12-02 |

## 2. Executive Summary

A nullable `reporting_phase_id` column on `cycles` holds the PRMS phase id. An ADMIN sets or clears it with `PUT /cycles/:id/reporting-phase`; the cycle response carries it. The membership query that both result views already use (it joins `cycles`) also reads it, and the shared link function appends `phase=<id>` with the URL API. The Cycle screen shows the value under the page title with an inline edit form.

## 3. Architecture Overview

```
Admin ─ Cycle screen ─ PUT /cycles/:id/reporting-phase ─ CyclesService ─ UoW (cycle row FOR UPDATE) ─ cycles.reporting_phase_id
                                                                                                            │
Reviewer ─ GET …/assessment ─ AssessmentService.open ─┐                                                     │
Program  ─ GET SP view      ─ SpViewService ──────────┴─ AssessmentStore.findMembership (joins cycles) ◄──────┘
                                                         └─ reportingUrlFor(template, code, phaseId) → header.reportingUrl
```

No new module, no new integration, no Reporting call.

## 4. Extended Directory Structure

| Path | Change |
|---|---|
| `server/src/database/drizzle/schema/cycles.ts` | `reportingPhaseId` column |
| `server/drizzle/0017_cycle_reporting_phase.sql` (+ `meta/`) | Generated, additive |
| `server/drizzle/rollback/0017_cycle_reporting_phase.down.sql` | Manual down script (pattern: `0016_reporting_state.down.sql`) |
| `server/src/database/drizzle/schema/schema.spec.ts` | `cycles` column pin (`:616-631`) |
| `server/src/admin-config/cycles/` (`controller`, `service`, `store`, `unit-of-work`, `cycle-view.ts`, `models/cycle.model.ts`, `dto/update-cycle-reporting-phase.dto.ts`) | Route, write, view field |
| `server/src/admin-config/admin-config.context.ts` | New `AdminConfigAction` value |
| `server/src/assessment/reporting-link.ts` (+ spec) | Optional phase id |
| `server/src/assessment/assessment.store.ts`, `server/test/support/in-memory-assessment.ts` | `MembershipRecord.reportingPhaseId` |
| `server/src/assessment/assessment.service.ts`, `sp-view/sp-view.service.ts` | Pass the phase id |
| `client/src/app/core/api/cycles.models.ts`, `cycles-api.ts` | Field + call |
| `client/src/app/pages/workspace/cycle/cycle-store.ts`, `cycle-view.html`/`.ts` (+ specs) | Show / edit |
| `docs/qa-context.md` | Business rule (FR-4) |
| `server/src/admin-config/AGENTS.md`, `server/src/database/AGENTS.md` | Module-guide lines for the new action, the no-key route and the column (named deliverables) |

## 5. Data Model

- `cycles.reporting_phase_id` — `INT UNSIGNED NULL`, no default, no index, no unique key (DD-1). Existing rows read `NULL` (NFR-1).
- Migration `0017_cycle_reporting_phase`: one `ALTER TABLE cycles ADD`; additive, no data rewrite. Applied to `qadb`, TEST and PROD by a person (`server/src/database/AGENTS.md:50`), never by an agent.
- Down script drops the column (lossy for set values; header says so, as `0016`'s does) and names the `__drizzle_migrations` row to delete (NFR-3).

## 6. API Design

| Method | Path | Roles | Request | Response | Errors |
|---|---|---|---|---|---|
| `PUT` | `/cycles/:id/reporting-phase` | ADMIN (class-level guard) | `{ reportingPhaseId: integer 1…4294967295 \| null }` | `200` + the cycle view | `400 VALIDATION_FAILED` (field `reportingPhaseId`), `401`, `403`, `404` (unknown cycle) |
| `GET` | `/cycles` | ADMIN | — | each cycle gains `reportingPhaseId: number \| null` | unchanged |
| `GET` | `…/results/:resultCode/assessment` and the SP view | unchanged | — | `header.reportingUrl` gains `phase` when the cycle has one | unchanged |

No `Idempotency-Key`: setting a value is repeat-safe, like activate (`admin-config/AGENTS.md:78`). Missing body field, `undefined`, or an extra key → `400`.

## 7. Backend Module Design

- **Controller:** new `PUT :id/reporting-phase` on `CyclesController`, inheriting `@RequirePermission(Permission.ADMIN_ACCESS)` (`cycles.controller.ts:58`); `@HttpCode(200)`; class-validator DTO (style of `dto/cycle-params.ts`, nullable idiom of `update-timeline.dto.ts:20`); ends with `this.cycles.get(id)` like the other writes (`:104`, `:143`).
- **Service / UoW:** one READ COMMITTED transaction (`cycles.unit-of-work.ts:52-63`): lock the target cycle row `FOR UPDATE` (first in the lock order, `admin-config/AGENTS.md:31`), `404` when absent, then update only `reporting_phase_id`. Status and other columns untouched (FR-1 closed-cycle `BUT`). One `admin_config` log line through `logged()` with the new action `cycle_reporting_phase_update` (`admin-config/AGENTS.md:39`, `admin-config.context.ts:15`).
- **View:** `CycleSummaryRow` and the `summaries()` select (`cycles.store.ts:30-38`, `:138-153`) add the column; `toCycleView` maps it; `CycleModel` documents it (nullable, description).
- **Link (FR-3):** `reportingUrlFor(template, code, phaseId?)` fills the code as today; when `phaseId` is a number, it parses the result with the URL API and sets the `phase` search parameter (replacing any existing `phase`, keeping other parameters and a fragment), then serializes. No template → `null` as today. The membership query (`assessment.store.ts:590-644`, already `innerJoin(cycles…)` at `:644`) selects `reportingPhaseId: cycles.reportingPhaseId` next to `cycleYear` (`:611`); `MembershipRecord` and its mapper (`:106`, `:729`) and the in-memory fake carry it. `AssessmentService.open` (`:2927-2930`) and `SpViewService.reportingUrlOf` (`:472-474`, membership from `findMembership` `:333`) pass `membership.reportingPhaseId`.
- **Errors:** validation via the existing `VALIDATION_FAILED` envelope with field errors; `404` via the module's existing not-found error.

## 8. Frontend / UX Component Architecture

| Screen | Page mode | Environment | Direction |
|---|---|---|---|
| Cycle (`/cycle`, ADMIN route `app.routes.ts:76`) | Product UI, existing | ENV-1 — existing product with its design system (spartan + `qaBtn`, `docs/ux-ui/design.md`) | Reuse inputs and buttons; no new visual language |

- **Placement:** under the page subtitle in the header block (`cycle-view.html:4-8`), a compact row: label "PRMS phase", value (`36` in mono, or "Not set" in muted text) and an **Edit** secondary small button. Edit swaps the row for an inline form: `hlmInput` (`inputmode="numeric"`, label "PRMS phase", described by the help text), **Save** (primary, `loading` while saving), **Clear** (shown when a value exists), **Cancel**. Help text: "The number after `phase=` in the PRMS address of a result."
- **State:** `Cycle.reportingPhaseId` (optional in the client model, read as `?? null` — NFR-2); `CyclesApi.setReportingPhase(cycle, value)`; `CycleStore.setReportingPhase` updates the `cycle` signal from the response and returns the store's existing result shape (`ok` / `message` + `fields`, `cycle-store.ts:16-25`). Form state in the view component (signals), closed on success.
- **States:** saving → Save loading and disabled; `400` → field error under the input, typed value kept; other error → existing toast, stored value shown. Non-digit characters are refused in the input before sending.
- **Gating:** the route is ADMIN-only (`app.routes.ts:76`), so no in-page role check; the edit is offered whatever the cycle status (FR-1 closed cycle).
- **Responsive:** the row wraps; at 375 px the form stacks (input full width, buttons below).

## 9. Shared Contracts or Package Extensions

- Cycle response gains `reportingPhaseId: number | null` (server `CycleView`, OpenAPI `CycleModel`, client `Cycle`). Additive.
- `header.reportingUrl` keeps its type; only its value gains `phase`.
- No env var added; `SP_REPORTING_RESULT_URL` unchanged.

## 10. Design Decisions

| ID | Decision | Alternatives rejected | Consequence | Requirements |
|---|---|---|---|---|
| DD-1 | Store the phase id on `cycles`, nullable, no unique key | Unique key (blocks correcting two cycles mid-swap); on timelines (several per cycle, duplicates one fact); env var (one value for all cycles, breaks closed cycles) | One column; P-8 must hold | FR-1, FR-3, NFR-1 |
| DD-2 | Dedicated `PUT /cycles/:id/reporting-phase`, value or `null`, no idempotency key | Generic `PATCH /cycles/:id` (no other editable field; would need a `version` like timelines) | Repeat-safe by nature; last write wins on one field | FR-1 |
| DD-3 | Read the phase id through the membership query both views already use | A second query per view; caching cycles | One select column; both views get it from one place | FR-3 |
| DD-4 | Append with the URL API, `set('phase', …)` | String concatenation (`?` vs `&`, fragments) | Templates with a query string stay valid | FR-3 |
| DD-5 | One log line per write; no cycle audit table | New audit table (scope growth; none exists for cycles) | Who changed it is in the logs only | FR-1 |
| DD-6 | Inline edit under the Cycle title | A drawer (the page's drawers are for timelines and people, heavier than one number) | Small change in one template | FR-2 |
| DD-7 | Supersedes `changes/review-open-in-reporting` DD-4 ("no phase parameter") | — | That spec's P-8 was falsified on qatest | FR-3 |

Reversion challenge (Step 2.3): no decision removes or disables delivered behavior — a cycle without a value keeps today's link exactly (FR-3 "without" scenario). Not applicable.

## 11. Premise Ledger

Count: 13 rows — 9 verified, 4 `UNVERIFIED` (1 High, 3 Low).
Blast-radius triggers: `live-path` (names a user action: opening the review page / SP view) · `shared-state` (changes the `cycles` table and `MembershipRecord`, read by many) · `consumer` (changes the cycle response shape and `reportingUrlFor`).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | Opening a result's review page reaches the link built from `membership` in `AssessmentService.open`, and the membership query joins `cycles` | live-path | route `results/:code` → `AssessmentService.open` (`assessment.service.ts:2708`) → `resolveMembership` (`:2714`) → header `reportingUrlFor(…, membership.resultCode)` (`:2927-2930`); membership from `buildMembershipQuery` (`assessment.store.ts:590`), `innerJoin(cycles, eq(cycles.id, t.cycleId))` (`:644`), `cycleYear: cycles.year` (`:611`) | 3501a78 | High — DD-3 retargets; T-2 widens | — |
| P-2 | The SP view's link takes its membership from the same `findMembership` | live-path | `sp-view.service.ts:333` (`this.assessments.findMembership`) → `:448` `reportingUrlOf(membership.resultCode)`, defined `:472-474`; `grep -rn "reportingUrlOf" src test` → 2 hits (def + `:448`) | 3501a78 | Low — T-2 adds a lookup for the SP view | — |
| P-3 | No Reporting phase id exists anywhere in QA today | existence | `grep -rniE "phase_id\|phaseId\|reporting_phase" server/src server/test client/src docs` (excluding this spec) → 0 | 3501a78 | Low — reuse it | — |
| P-4 | Cycle routes are ADMIN-only at class level, and a new route inherits it | other | `cycles.controller.ts:58`; `server/src/admin-config/AGENTS.md:24` | 3501a78 | Low — T-1 adds the guard explicitly | — |
| P-5 | Admin-config writes: lock order cycle row first; one `admin_config` log line per write with a listed action; activate-style routes take no key | other | `admin-config/AGENTS.md:31`, `:39`, `:78`; `cycles.service.ts:184-190`, `:217-249`; `admin-config.context.ts:15` | 3501a78 | Low — T-1 follows the actual rule | — |
| P-6 | Latest migration is `0016_reporting_state` with a manual down script; next is `0017` | data-env | `server/drizzle/meta/_journal.json` idx 16; `server/drizzle/rollback/0016_reporting_state.down.sql`; rules `database/AGENTS.md:14`, `:49-51` | 3501a78 | Low — T-1 renumbers | — |
| P-7 | Readers that pin the `cycles` shape or the cycle response: `schema.spec.ts:616-631` (column map `toEqual`), `server/test/admin-config-cycles.e2e-spec.ts:204-213` and `:311` (strict `toEqual`), `:684-694` (OpenAPI `required`, `arrayContaining`); client `Cycle` readers `cycles-api.ts`, `cycle/cycle-store.ts`, `fields/fields-store.ts`, `shell/active-cycle.ts`, `ui/state/qa-state-card.ts`, `ui/tabs/qa-tabs.ts`; client cycle literal `shell/active-cycle.spec.ts` | consumer | `grep -rnE "\bCycleView\b\|\bCycleModel\b\|toCycleView" server/src server/test` → controller 8, service 5, e2e 1; `grep -rnE "\bCycle\b" client/src --include=*.ts` (type imports) → 6 files; `grep -rn "timelineCount" client/src --include=*.spec.ts` → 1 | 3501a78 | Low — T-1/T-3 update the extra readers | — |
| P-8 | One QA cycle corresponds to exactly one PRMS phase; the next cycle opens a new phase | other | `UNVERIFIED — confirm at source before relying on it` (user-stated, Santi 2026-12-02) | — | **High** — DD-1 is wrong (one value per cycle cannot hold two phases); option A of the proposal returns | Santi (user-stated); recorded in `docs/qa-context.md` by T-5 |
| P-9 | Code that builds Drizzle `cycles` rows by hand (`$inferSelect`-typed literals) may need the new field | shared-state | `grep -rlE "activatedBy:" server/src server/test` → 14 files (cycles/field-config/timelines/ingestion specs, `test/support/in-memory-admin-config.ts`, `ingestion-app.ts`, `real-load-writer.ts`, `ingestion-reporting-state.e2e-spec.ts`); whether each is typed as the select type is `UNVERIFIED — confirm at source before relying on it` | 3501a78 | Low — T-1 adds `reportingPhaseId: null` where the compiler asks | T-1, first step (`pnpm build`) |
| P-10 | `MembershipRecord` literals exist in two files | shared-state | `grep -rcE "cycleYear:" server/src server/test` → `assessment.store.ts` (3), `server/test/support/in-memory-assessment.ts` (1) | 3501a78 | Low — T-2 updates the extra ones | — |
| P-11 | PRMS opens a given version with `?phase=<id>` on the general-information page | data-env | `UNVERIFIED — confirm at source before relying on it` (user-stated: `https://prtest.ciat.cgiar.org/result/result-detail/8561/general-information?phase=36`) | — | Low — parameter name changes in T-2 | Santi, at the validate pause on qatest |
| P-12 | The deployed templates contain no `?` today, but a `?` is allowed | data-env | `env.validation.ts:205-215` (https + `{resultCode}` only); `reporting-link.spec.ts:17-18` tests a template with `?`; values `docs/sp-view/reporting-integration.md:105`, `changes/review-open-in-reporting/execution.md` (Cris, PROD/TEST) | 3501a78 | Low — DD-4 already covers both | — |
| P-13 | The same year can carry a different phase id on TEST and PROD | data-env | `UNVERIFIED — confirm at source before relying on it` | — | Low — none: the value is data, set per environment | Santi / Juanda |

## 12. Budget (tripwire)

| Measure | Expected |
|---|---|
| Tasks | 5 |
| LOC (prod + tests) | ~520 (≈190 prod, ≈330 tests — sized from the defect-class gates, KZ-auth--user-management--core-2) |
| Review rounds | 7 (T-1 and T-4 at two each) |
