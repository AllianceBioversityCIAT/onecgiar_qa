# Reporting phase per cycle — Execution Log

## Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/cycle-reporting-phase` |
| Branch | `feat/cycle-reporting-phase` (worktree `D:/PRMS/onecgiar_qa-review-open`) |
| Approval Mode | gated |
| Leader | Claude Code, `opus` (T1) — run started 2026-12-02 by Santi |
| Implementer / Reviewer | `akili-implementer` (`sonnet`, T2) / `akili-reviewer` (`opus`, T3) — author ≠ auditor |
| Persona drift | `akili doctor --agents` (v2.47.0): `leader.md` primary-instructions + test-harness, `reviewer.md` audit-checklist, `tester.md` context-alignment + prove-behavior OUTDATED; `implementer.md` current. Not fixed on this spec branch (Shared-File Write Discipline) — pending item for `staging`: run `akili doctor --agents --fix`; also retire `nestjs-expert` in `AGENTS.md:171` (doctor RETIRED notice). Reported to Santi. |

## Task Execution History

### T-1: Server — phase id column, edit route and cycle view field

- **Final status:** PASS (attempt 1)
- **Date:** 2026-12-02
- **Requirements covered:** FR-1 (Set · Change/clear · Closed · Invalid · Not an admin · Unknown cycle), NFR-1, NFR-2 (cycle response), NFR-3
- **Skills / effort:** `nestjs-feature`, `nestjs-data`, `nestjs-testing` (as listed) · Implementer effort `high` (auth surface + migration; one level above the T2 default) · Reviewers `high`
- **Review mode:** parallel lens reviewers (task touches a security surface and a migration): A = conformance + reliability/risk (data, migration); B = conformance + security/resilience

#### Attempt 1

- **Files changed (server/):** `src/database/drizzle/schema/cycles.ts`; `drizzle/0017_cycle_reporting_phase.sql`, `drizzle/meta/0017_snapshot.json`, `drizzle/meta/_journal.json`; `drizzle/rollback/0017_cycle_reporting_phase.down.sql`; `src/admin-config/admin-config.context.ts`; `src/admin-config/cycles/cycles.store.ts`, `cycles.service.ts`, `cycles.unit-of-work.ts`, `cycles.controller.ts`, `cycle-view.ts`, `models/cycle.model.ts`, `dto/update-cycle-reporting-phase.dto.ts` (new); `test/support/in-memory-admin-config.ts`, `test/support/admin-config-app.ts`; specs `schema.spec.ts`, `cycles.service.spec.ts`, `cycles.unit-of-work.spec.ts`, `test/admin-config-cycles.e2e-spec.ts`; P-9 fixes (below). `cycles.module.ts`, `dto/create-cycle.dto.ts`, `dto/cycle-params.ts` showed as modified in `git status` with an empty content diff (stat-only) — not part of the change.
- **P-9 outcome (settled):** `nest build` excludes specs and `test/`, so `tsc --noEmit -p tsconfig.json` was used. It flagged 11 hand-built `cycles` rows; 10 got `reportingPhaseId: null`: `src/admin-config/field-config/field-config.service.spec.ts:90`, `src/admin-config/field-config/field-config.unit-of-work.spec.ts:691`, `src/admin-config/timelines/timeline-loads.spec.ts:118`, `src/admin-config/timelines/timelines.unit-of-work.spec.ts:890`, `src/ingestion/load-runner.spec.ts:73`, `src/ingestion/loads.service.spec.ts:74`, `src/ingestion/loads.unit-of-work.spec.ts:107`, `test/ingestion-reporting-state.e2e-spec.ts:75`, `test/support/ingestion-app.ts:94`, `test/support/real-load-writer.ts:74`. The 11th, the fake insert at `test/support/in-memory-admin-config.ts:246`, maps `values.reportingPhaseId ?? null`. No production `src` row flagged. ~39 pre-existing unrelated `tsc` errors; none mention `reportingPhaseId`.
- **Generated SQL:** ``ALTER TABLE `cycles` ADD `reporting_phase_id` int unsigned;`` (single additive ADD) · **Down:** ``ALTER TABLE `cycles` DROP COLUMN `reporting_phase_id`;`` with lossy-rollback header and the `__drizzle_migrations` row note.
- **Implementer verification** (`pnpm` not on PATH; same scripts run via `npx`: `oxlint --type-aware src/ test/`, `nest build`, `vitest run`, `vitest run --config ./vitest.config.e2e.ts`): lint clean; build exit 0; unit `Test Files 2 failed | 135 passed | 1 skipped`, `Tests 6 failed | 4531 passed` (6 = Windows baseline: 1 `ai-contract.spec.ts`, 5 `no-qa-tokens.spec.ts`); e2e `Test Files 48 passed (48)`, `Tests 1437 passed (1437)`, `admin-config-cycles.e2e-spec.ts` 90 green.
- **Falsifiers (observed red, then reverted):**
  - F1 `IsOptional()` in the DTO → e2e `refuses a missing field with 400 VALIDATION_FAILED …`: `AssertionError: expected 200 to be 400`.
  - F2 write also updates `status` → e2e (fake) `saves on a closed cycle and changes neither its status nor any other field`: `AssertionError: expected 'draft' to be 'closed'`; Drizzle UoW spec: `expected 'update `cycles` set `status` = ?, `re…' to be 'update `cycles` set `reporting_phase_…'` and `expected [ 'draft', null, 3 ] to deeply equal [ null, 3 ]`.
  - F3 weaker guard (simulated by a handler-level `@RequirePermission(Permission.READ)` overriding the class guard, instead of moving the route to another controller — same effect) → 13 reds: 6 FR-16 + 6 new 403 role cases `AssertionError: expected 200 to be 403`, plus "declares ADMIN_ACCESS on each of its 4 routes".
  - F4 summary select omits the column → `sets the value …`: `AssertionError: expected { id: 1, year: 2026, …(6) } to deeply equal { id: 1, year: 2026, …(7) }`; full file 23 failures incl. `a cycle starts without a value` reading `undefined` from `GET /cycles`; Drizzle select list/span tests red.
  - Red run (setup): new route cases 404 before the route existed — not quoted as evidence.
- **Evidence re-run (Leader-inline, non-author):** VERIFIED — `npx oxlint --type-aware src/ test/` exit 0; `npx nest build` exit 0; `npx vitest run` `Test Files 2 failed | 135 passed | 1 skipped (138)`, `Tests 6 failed | 4531 passed | 6 skipped (4543)` (same 6 baseline failures); `npx vitest run --config ./vitest.config.e2e.ts` `Test Files 48 passed (48)`, `Tests 1437 passed (1437)`.
- **Reviewer A (conformance + reliability/risk):** PASS — FR-1 all six scenarios, NFR-1..3, design § 5–7, DD-1/2/5 met; migration chains to 0016, nullable, no default/index; down script follows the 0016 pattern; UoW spec pins READ COMMITTED, `FOR UPDATE`, single-column update; no disqualifier hit (fresh `GET` reads, exact field/code pins, `begun` unchanged on 400).
- **Reviewer B (conformance + security/resilience):** PASS — route inherits class-level `ADMIN_ACCESS`; 401/403 cases show no rows/queries touched; no implicit conversion (`"36"` refused); store sets only `reportingPhaseId`; log line carries no value; OpenAPI documents 200/400/401/403/404, no `Idempotency-Key`, nullable model field; repeat-safe; 404 rolls back.
- **runtime events:** none
- **spawns:** implementer 66 calls, 204117 tokens, ended partial (report carried `Not Done / Assumptions` — assumptions only, no owed item, no blocker; no continuation); reviewer A 17 calls, 86516 tokens, ended complete; reviewer B 15 calls, 73714 tokens, ended complete

#### Not Done / Assumptions (Implementer, verbatim)

> - **F3 and the weaker guard.** Moving the route to another controller was simulated by a handler-level `@RequirePermission(Permission.READ)`, which overrides the class guard on that route.
> - **F2 and F4 on the fake store.** The e2e runs on the in-memory fake store, so I applied those mutations to the fake as well as to the Drizzle store. The Drizzle store is covered by the unit-of-work spec's SQL pins.
> - **"Extra key" case.** The global pipe reports the unknown key itself, so the e2e pins `[['other','UNKNOWN_FIELD']]`, not a `reportingPhaseId` field. The other invalid cases pin `reportingPhaseId`: `0`, `-1` and `4294967296` give `INVALID`; `1.5` and `"36"` give `INVALID_TYPE`; a missing field gives `REQUIRED`.
> - **Unrequested edits.** I changed the `schema.spec.ts` migration-file count from 17 to 18 and added a 0017 SQL pin; the existing count test would otherwise fail. I added `'put'` to `send` in `test/support/admin-config-app.ts`; the new PUT cases need it. Prettier also reflowed one unrelated line in `schema.spec.ts` (the 0015 `not.toMatch` expression).
> - **CRLF warnings.** Git prints "LF will be replaced by CRLF" warnings for the edited files; I did not change line endings.

#### Decisions made

- **Extra-key reading accepted (both Reviewers):** `tasks.md` T-1 Tests says the extra-key case fails "on `reportingPhaseId`"; design § 7 / P-15 say the global pipe refuses the unknown key, which names that key. Shipped pin: `400 VALIDATION_FAILED` with `[['other','UNKNOWN_FIELD']]`, stored value unchanged (fresh `GET`). FR-1 ("naming the field") holds. No spec edit; this entry records the reading so later audits do not re-flag it.
- Error codes `INVALID` (range) / `INVALID_TYPE` (type) / `REQUIRED` (missing) match design § 6 and `common/validation.ts` `CONSTRAINT_CODES`.

#### ADVISORY (4R, recorded — no rework)

- RELIABILITY (A, B): the e2e case "is not keyed: an Idempotency-Key on it stores nothing" makes one request and checks the replay header is absent — it cannot fail; the OpenAPI "no Idempotency-Key parameter" check is the real guard. Stronger form: same key twice with 36 then 37, fresh `GET` reads 37, no replay header.
- RELIABILITY (A): the in-memory `setReportingPhase` has no range check (MySQL `int unsigned` would reject); only the DTO protects it today.
- RISK (B): `undefined` reaching `DrizzleCyclesStore.setReportingPhase` would throw "No values to set" (500); unreachable today through the DTO.
- RISK (A): applying 0017 to `qadb`/TEST/PROD remains a human step (Juanda / Cris); `database/AGENTS.md:14` inventory is T-5's.
- READABILITY (B): `tasks.md` T-1 extra-key wording is loose (see Decisions).

#### Budget running totals (design § 12)

| Measure | Budget (whole spec) | After T-1 |
|---|---|---|
| Tasks | 5 | 1 done |
| LOC (prod + tests) | ~520 (≈190 prod, ≈330 tests) | **~649** (+609/−16 tracked, +40 new files; prod ≈130, tests/fixtures ≈519; generated snapshot JSON excluded) |
| Review rounds | 7 | 2 (parallel lens A + B, one round of T-1) |

**Budget tripwire fired:** LOC after T-1 alone exceeds the whole-spec budget. Cause: the T-1 test plan (≈ 40 e2e cases incl. every-role 403/401 table rows, OpenAPI pins, falsifier-backed SQL pins) and the P-9 sweep across 10 test files were sized at a fraction of what they cost; production code (≈130) is within its share. Run stopped for Santi's decision before T-2.

#### Tripwire decision

- 2026-12-02 — Santi: "seguir con presupuesto ampliado". LOC budget raised to ~1,200 (`design.md` § 12 amended, same commit). Tasks (5) and review rounds (7) unchanged. Not auto-approved — explicit user decision.
- Next wave: T-2 (server link) and T-3 (client contract) in parallel — disjoint packages (`server/` pnpm vs `client/` npm), no shared build output, both depend only on T-1.
