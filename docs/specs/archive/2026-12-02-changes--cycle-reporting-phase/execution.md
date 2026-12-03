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

### T-3: Client — cycle contract, API call and store action

- **Final status:** PASS (attempt 1)
- **Date:** 2026-12-02
- **Requirements covered:** FR-2 (data and save result), NFR-2
- **Skills / effort:** `angular-developer` (as listed) · Implementer `medium` · Reviewer `high` · review mode: lens checklist
- **Ran in parallel with T-2** (disjoint packages; the Leader re-ran both after both workers had reported).

#### Attempt 1

- **Files changed (client/src/app/):** `core/api/cycles.models.ts`, `core/api/cycles-api.ts`, `core/api/cycles-api.spec.ts`, `pages/workspace/cycle/cycle-store.ts`, `pages/workspace/cycle/cycle-store.spec.ts` (5 files, +59).
- **Implementer verification:** `npx ng build` success; `npx ng test --watch=false` Test Files 102 passed (102); Tests 1294 passed, 1 skipped (1295) (1292 before).
- **Falsifiers (red, reverted):** (1) no `NO_QUEUE` → `AssertionError: expected false to be true // Object.is equality`; (2) optimistic `cycle.set` before the response → `AssertionError: expected +0 to be 36 // Object.is equality` (refusal case); (3) clear sent as `undefined` → `AssertionError: expected { reportingPhaseId: undefined } to deeply equal { reportingPhaseId: null }`.
- **Evidence re-run (Leader-inline):** VERIFIED — `npx ng build` exit 0; `npx ng test --watch=false` Test Files 102 passed (102), Tests 1294 passed | 1 skipped (1295).
- **Reviewer:** PASS — model, API (`PUT …/reporting-phase`, `NO_QUEUE`, like `activate`) and store (cycle set only from the response, `draft` untouched, errors through the existing `failure()`) conform to design § 8 State, § 9 and J-7. "Existing toast path" is met: every cycle write is `silent()`, and the existing path is the view toasting `outcome.message` (`cycle-view.ts:157`, `:253`, `:262`); the visible toast is FR-2 States in T-4 (coverage table "T-4 (store result: T-3)"). No disqualifier hit (real 400 flush; every request flushed).
- **runtime events:** none
- **spawns:** implementer 19 calls, 97591 tokens, ended partial (assumptions only — no owed item, no blocker; no continuation); reviewer 11 calls, 42676 tokens, ended complete

#### Not Done / Assumptions (Implementer, verbatim)

> - **No separate red run.** I did not produce a pre-implementation red run. The new specs would have failed on a type error from the missing method, not on an assertion. I wrote the implementation straight after the specs, so the three falsifiers are the only reds I observed.
> - **Error handling.** The request is silent like `activate`, so the interceptor does not toast. Both a refusal and any other error come back as `{ ok: false, message, fields }`, and the view shows the toast, as it already does for `create` and `update`. No success toast is added; T-4 can add one.
> - **No active cycle.** `setReportingPhase` returns `{ ok: false, ... }` without sending a request.
> - **`server/` untouched.** Its `git status` entries come from the parallel T-2 work.

#### ADVISORY (recorded — no rework)

- READABILITY: an extra store `reportingPhaseId` computed (not in the scope list, additive, used by the spec). If T-4 reads `cycle()` directly, keep only one way to read the value.
- READABILITY: the action returns `TimelineSaveOutcome` for a cycle-level save (the "existing result shape").
- TESTS: the refusal case seeds 36 with `store.cycle.set(...)` instead of a server answer (acceptable: the success loop proves the answer path).

#### Forward pointers → T-4 (copy into the T-4 brief)

- The store has no in-flight guard: double-save protection depends on the view's `[loading]`/disabled Save (FR-2 States).
- The view must toast `outcome.message` **only when `fields` is empty**; on a 400 the field error shows under the input and there is no toast (FR-2 "on a refusal (400) the field shows the error message").
- No success toast exists; T-4 decides deliberately whether one is wanted (FR-2 only requires the new value to show without a reload).

### T-2: Server — the link carries the cycle's phase

- **Final status:** PASS (attempt 1)
- **Date:** 2026-12-02
- **Requirements covered:** FR-3 (Has phase · Without · Query string · No template · `BUT` unchanged); "Closed cycle after a new one opens" — see the spec tension below
- **Skills / effort:** `nestjs-feature`, `nestjs-testing` (as listed) · Implementer `medium` · Reviewer `high` · review mode: lens checklist

#### Attempt 1

- **Files changed (server/):** `src/assessment/reporting-link.ts`, `reporting-link.spec.ts`, `assessment.store.ts`, `assessment.service.ts`, `assessment.service.spec.ts`, `sp-view/sp-view.service.ts`, `sp-view/sp-view.service.spec.ts` (new); `test/support/in-memory-assessment.ts`, `test/assessment-view.e2e-spec.ts`, `test/sp-view.e2e-spec.ts` (+169/−6 tracked, +32 new; prod +28).
- **Implementer verification (via `npx`):** lint exit 0; build OK; unit 4540 passed, 6 failed (baseline); e2e 48 files, 1441 passed, both view suites ran; `tsc --noEmit` 28 errors, none on `reportingPhaseId` / `MembershipRecord` / new files.
- **Reds (red, reverted):**
  - predicted (phase ignored): `Expected "…/8561/general-information?phase=36"`, `Received "…/8561/general-information"`;
  - (1) URL API: `Expected "https://R.Example.ORG:443/a%20b/8561?phase=36"`, `Received "https://r.example.org/a%20b/8561?phase=36"`;
  - (2) always `?`: `Received "…general-information?tab=1?phase=36"` (the `?tab=1#top` case also red);
  - (3) SP view passes `null`: SP e2e same-address `Received "…/5001/general-information"`, and the closed-cycle case red;
  - (4) fake reads the first (active) timeline's phase: assessment e2e and SP e2e `Expected "…?phase=30"`, `Received "…?phase=36"`.
- **Evidence re-run (Leader-inline):** VERIFIED — `npx oxlint --type-aware src/ test/` exit 0; `npx nest build` exit 0; `npx vitest run` Test Files 2 failed | 136 passed | 1 skipped (139), Tests 6 failed | 4540 passed | 6 skipped (4552) (same 6 baseline failures); e2e Test Files 48 passed (48), Tests 1441 passed (1441).
- **Reviewer:** PASS — text insertion before `#` with `?`/`&`, no parsing, J-12 doc comment; `reportingPhaseId` selected through the existing `innerJoin(cycles…)` (`assessment.store.ts:614`, mapper `:733`, DD-3); both views pass `membership.reportingPhaseId`; existing pins untouched; the normalizable-character case meets the Disqualifier; both view suites ran.
- **runtime events:** none
- **spawns:** implementer 32 calls, 126429 tokens, ended partial (assumptions only — no owed item, no blocker; no continuation); reviewer 19 calls, 62029 tokens, ended complete

#### Not Done / Assumptions (Implementer, verbatim)

> - **Closed-cycle case:** the fake world's timeline lookups drop non-active cycles, which gave 404 on the assessment view and the SP view. The 2025 / phase 30 timeline therefore keeps its fake cycle status `active`, with `cycleYear` 2025 and phase 30. Timeline 1 (2026) holds phase 36. The check still tells (4) apart, as the red above shows, but it is not a literal closed cycle.
> - **SP unit spec:** it tests `reportingUrlOf`. Calling `SpViewService.result()` from a unit test would need heavy stubs. The call site and the same-address check are covered by the SP e2e case. Falsifier (3) went red there, not in the unit spec.
> - **Spec deviations:** the spec lists the "same address" check under the SP view unit spec. It lives in the SP e2e instead. The test count is slightly above the list because of the new `sp-view.service.spec.ts`.
> - **Prettier:** it flags 79 files across the repo, so I did not reformat. I reverted prettier's accidental reformat of 3 pre-existing lines in `assessment.service.spec.ts`.

#### Spec tension (raised to Santi at this gate — not an implementation FAIL)

FR-3 "Closed cycle after a new one opens" cannot be observed through either view today. The membership query has no cycle-status filter (`assessment.store.ts:698-706`), but both views resolve the timeline first through queries that keep only the active cycle: the assessment view via `assessment.service.ts:3084-3085` → `worklist.store.ts:356-359` (`eq(cycles.status, 'active')`); the SP view via `sp-view.service.ts:213-214` → `sp-view.store.ts:213-216`. At most one cycle is active (`schema/cycles.ts:60`, `uq_cycles_active_key`), so a 2025 result returns 404 once 2026 is active. Premise P-1 traced the path but missed the active-only timeline filter. The shipped code already takes the phase from the result's own cycle, so it is correct whenever closed-cycle results become readable. The e2e "closed-cycle" cases model a state production cannot reach (two active cycles). Amendment proposal pending Santi's answer.

**Decision (Santi, 2026-12-02):** "Mark as future". Execute-time spec edits (meaning of approved requirements unchanged for current behavior): `requirements.md` FR-3 closed-cycle scenario marked forward-looking with an amendment note; `design.md` § 11 P-1 corrected; `tasks.md` coverage row annotated. Also approved: a comment in the two e2e closed-cycle cases explaining why the fake 2025 cycle is `active` — carried into the T-5 brief. Next Reviewer briefs (T-4, T-5) carry "conformance to `requirements.md` FR-3 and `design.md` § 11 P-1 as amended 2026-12-02".

#### ADVISORY (recorded — no rework)

- RISK: add a comment to the two e2e "closed-cycle" cases explaining why the 2025 cycle is `active` in the fake (pending the tension decision).
- READABILITY: `reportingUrlFor` takes `phaseId?: number | null` while `reportingUrlOf` requires it; making both required would stop a future caller from silently dropping the phase.
- RELIABILITY: `sp-view.service.spec.ts` builds the service with six positional `{} as never` arguments.
- RELIABILITY: `typeof phaseId !== 'number'` accepts `NaN`/`0`; harmless under the DB/DTO range.

#### Budget running totals (amended budget ~1,200 LOC)

| Measure | Budget | After T-1, T-2, T-3 |
|---|---|---|
| Tasks | 5 | 3 done |
| LOC (prod + tests) | ~1,200 | ~909 (T-1 ~649, T-2 ~201, T-3 ~59) |
| Review rounds | 7 | 4 (T-1 ×2 parallel lens, T-2 ×1, T-3 ×1) |

Within the amended budget.

### T-5: Docs — business rule and module guides

- **Final status:** PASS (attempt 2)
- **Date:** 2026-12-02
- **Requirements covered:** FR-4; module guides kept true after T-1; plus the comment-only e2e notes Santi approved at the T-2/T-3 gate
- **Skills / effort:** none required (`cognitive-doc-design` optional) · Implementer `low` → `medium` on rework · Reviewer `high` · lens checklist
- **Ran in parallel with T-4** (docs/server comments vs `client/`).

#### Attempt 1 — FAIL

- **Files changed:** `docs/qa-context.md` (rule `:54`, glossary `:63`, both "Santi, 2026-12-02"), `server/src/admin-config/AGENTS.md` (`:15` "ten logged writes", `:39` log list + `cycle_reporting_phase_update`, `:78` no-key sentence + `PUT /cycles/:id/reporting-phase`), `server/src/database/AGENTS.md` (`:25` nullable `reporting_phase_id`, 0017 additive, manual down script), comment-only notes in `server/test/assessment-view.e2e-spec.ts:159-161` and `server/test/sp-view.e2e-spec.ts:141-143`.
- **Red run:** `grep -c "cycle_reporting_phase_update" server/src/admin-config/AGENTS.md` → `0` before the edit.
- **Implementer verification:** "PRMS phase" at qa-context `:54`, `:63`; `cycle_reporting_phase_update` count 1; `reporting_phase_id` count 1; "ten" = 10 `AdminConfigAction` members; sweep for "nine" → none; the two e2e files 35 tests passed.
- **Leader pre-review sweep / re-run:** the four greps re-run, identical (VERIFIED).
- **Reviewer:** FAIL (verbatim issue):
  > 1. **Discovered Issue:** `server/src/admin-config/AGENTS.md:18`, in the same Files table as the edited `:15` row, still says `CyclesController (3 routes)`. Since T-1 the controller has 4 routes: `POST /`, `GET /`, `POST :id/activate` and `PUT :id/reporting-phase` (`cycles.controller.ts:96`, `:116`, `:135`, `:161`). This is a count written for the old state, and the guide is now false.
  >     * **Violated Rule:** `docs/specs/changes/cycle-reporting-phase/tasks.md` § T-5. "Requirements: … keeps the module guides true after T-1". "Done criteria: … the paragraph around each insertion reads true". "Review: … restatement sweep". The Disqualifier also forbids "an AGENTS line that contradicts T-1's actual route".
  >     * **Remediation Suggestion:** Change it to `CyclesController (4 routes: create, list, activate, reporting-phase)`, following the `TimelinesController (7 routes: …)` style at `:20`. Re-run the sweep grep `routes` on that file.
- **runtime events:** none

#### Attempt 2 — PASS

- **Files changed:** `server/src/admin-config/AGENTS.md:18` → `CyclesController (4 routes: create, list, activate, reporting-phase)`.
- **Sweep:** `grep -n -iE "[0-9]+ routes|\b(one|…|ten)\b|routes:"` over both AGENTS files — `:13`, `:15`, `:24`, `:39`, `:78` true; `database/AGENTS.md:25` consistent; other hits unrelated.
- **Evidence re-run (Leader-inline):** VERIFIED — `CyclesController` 4 routes at `:18`; `cycle_reporting_phase_update` 1; `reporting_phase_id` 1; "the ten logged" 1; "PRMS phase" 2 lines; full server e2e after T-4/T-5 landed: Test Files 48 passed (48), Tests 1441 passed (1441).
- **Reviewer:** PASS — FR-4 met with date and source; counts and lists match the code; AGENTS route text matches `@HttpCode(200)`, class-level `@RequirePermission`, no `@Idempotent()`; e2e comments are comment-only and agree with the amended FR-3 and P-1.
- **runtime events:** none
- **spawns:** implementer (attempt 1) 8 calls, 84130 tokens, ended partial (assumptions only); reviewer 19 calls, 82756 tokens, ended fail; implementer (attempt 2) 5 calls, 74179 tokens, ended complete; reviewer 15 calls, 64477 tokens, ended complete

#### Not Done / Assumptions (Implementer attempt 1, verbatim)

> - `server/src/database/AGENTS.md` line 14's migration list stops at 0008 and does not mention 0009–0016. I did not touch it; it is outside T-5.
> - The new comment in the two e2e files is 3 lines, not the 1–2 you asked for, because of line width.
> - Line endings: qa-context.md uses CRLF and I kept that. The two test files are LF; git warns it will convert them to CRLF.

#### ADVISORY (recorded — no rework)

- RISK / docs truth: `docs/qa-context.md:75` open question ("When moving to the next year (2027), is a new phase created, or is the active one reconfigured?") looks answered by the new rule at `:54` — ask Santi at the gate; do not settle it without him.
- READABILITY: `admin-config/AGENTS.md:31` lock-order list omits the new write (cycle row `FOR UPDATE`).
- RISK: `database/AGENTS.md:25` does not call the 0017 down script **lossy** (0006/0008 entries do).
- READABILITY: `sp-view.e2e-spec.ts:146` variable `closed` names a cycle the comment says is active; the comments say "marked active" where the fake defaults `cycleStatus` to `active`.
- READABILITY: `## Idempotency` parenthetical gives no repeat-safe reason for the reporting-phase route.
- Pending for `staging` (pre-existing, out of scope): `database/AGENTS.md:14` migration list stops at 0008.

#### Budget running totals

| Measure | Budget | After T-1, T-2, T-3, T-5 |
|---|---|---|
| Tasks | 5 | 4 done |
| LOC (prod + tests + docs) | ~1,200 | ~922 (T-5 ~13) |
| Review rounds | 7 | 6 (T-5 ×2) |

Within budget. T-4 attempt 1 already had one review round (FAIL) → 7 reached; the T-4 attempt-2 review will make 8 — the review-round tripwire will fire at the T-4 gate.

### T-4: Client — PRMS phase on the Cycle screen

- **Final status:** code PASS (attempt 2) · task **`[~]` — the manual browser check (Done criteria) is still owed**
- **Date:** 2026-12-02
- **Requirements covered:** FR-2 Show/edit, States, No active cycle (jsdom); NFR-4 label, `aria-invalid`, `role="alert"`, `aria-describedby` (jsdom). Owed: FR-2 Phone width and NFR-4 visible focus (manual).
- **Skills / effort:** `angular-developer`, `tailwind-design-system`, `impeccable-bridge` (as listed; impeccable-bridge in ENV-1 reuse mode, no engine run) · Implementer `medium` → `high` on rework · Reviewer `high` · lens checklist
- **Forward pointers carried from T-3:** all four copied into the brief (in-flight guard via `[loading]`, toast only when `fields` empty, deliberate success-toast choice, one read path).

#### Attempt 1 — FAIL

- **Files changed:** `client/src/app/pages/workspace/cycle/cycle-view.html` (+45), `cycle-view.ts` (+50), `cycle-view.spec.ts` (new, 11 tests).
- **Implementer verification:** `npx ng build` OK (only warning: pre-existing `qa-tokens.css` budget +163 B); `npx ng test --watch=false` Test Files 103 passed (103), Tests 1305 passed | 1 skipped (1306).
- **Falsifiers (red, reverted):** (1) row for the draft → `× shows no phase row without an active cycle, even with a draft` `AssertionError: expected <div …(2)>…(3)</div> to be null`; (2) clear the typed value on refusal → `× a field refusal shows under the input, keeps the typed value and raises no toast` `AssertionError: expected '' to be '0'`; (3) no guard/`[loading]` → `× Save while pending is disabled and sends nothing twice` `AssertionError: expected false to be true`; (4) Clear sends `0` → `× Clear sends null and shows "Not set"` `AssertionError: expected "vi.fn()" to be called once with arguments: [ null ]`.
- **Red run:** the predicted greenfield red was not observed (spec green on its first run). One genuine red: help-text test `TypeError: Cannot read properties of null (reading 'split')` — `aria-describedby` missing because `HlmInput` binds it as a host binding; fixed with `hlmField` on the `<form>` and `hlmFieldDescription` on the help/error spans (as the login pages do). The four assertion-level falsifier reds stand in for the greenfield red (Reviewer-accepted).
- **Evidence re-run (Leader-inline):** VERIFIED — `npx ng build` exit 0; `npx ng test --watch=false` Test Files 103 passed (103), Tests 1305 passed | 1 skipped (1306); server e2e Test Files 48 passed (48), Tests 1441 passed (1441).
- **Reviewer:** FAIL (verbatim issue):
  > 1. **Discovered Issue:** When the save fails with a network or server error (`fields` empty), `savePhase` raises the toast but leaves the form open. The input shows the typed `37` and the stored `36` appears nowhere on screen. The test `'a server error without fields raises the toast and keeps the stored value'` only checks the toast and that no field error shows. Nothing in it checks the stored value, so the name claims more than the test proves.
  >    * **Violated Rule:** `docs/specs/changes/cycle-reporting-phase/requirements.md` FR-2 § Scenario: States, "on a network or server error the existing error toast appears **and the stored value stays shown**". `design.md` § 8 States: "other error → existing toast, stored value shown."
  >    * **Remediation Suggestion:** On a non-field error, make the stored value visible. The simplest way is to close the form (`cancelPhase()`) after the toast, so the row shows `store.reportingPhaseId()`. Then add `expect(q('cycle-reporting-phase-value')!.textContent).toContain('36')` and `expect(q('cycle-reporting-phase-input')).toBeNull()` to that test, and confirm it goes red when the form stays open. The other option is to keep the form open for a retry. Then the Leader needs a spec amendment from Santi that rewords FR-2/§ 8 (for example "stored value unchanged"), and the test must still assert `store.reportingPhaseId() === 36`.
- **Leader decision:** first remediation (close the form on a non-field error) — no spec amendment.
- **runtime events:** none

#### Attempt 2 — PASS

- **Files changed:** `cycle-view.ts` (`savePhase` non-field branch: toast, then `cancelPhase()`), `cycle-view.spec.ts` (server-error test asserts the value row shows 36 and the input is gone; `[advisory-grade]` extra: the field-refusal test asserts the error id is in `aria-describedby`).
- **New red (`cancelPhase()` commented out, reverted):** `× a server error without fields raises the toast and keeps the stored value` → `TypeError: Cannot read properties of null (reading 'textContent')` at the value-row assertion — judged **behavioural** by the Reviewer (earlier assertions in the test pass; the asserted element is absent).
- **Evidence re-run (Leader-inline):** VERIFIED — `npx ng build` exit 0; `npx ng test --watch=false` Test Files 103 passed (103), Tests 1305 passed | 1 skipped (1306).
- **Reviewer:** PASS — FR-2 States met (toast, form closes, stored value shown, focus to Edit); the 400-with-fields branch unchanged; disqualifiers hold (unresolved-promise pending state, unique `data-testid`s); FR-3 / P-1 amendments unaffected; scope limited to the three cycle-view files.
- **runtime events:** none
- **spawns:** implementer (attempt 1) 38 calls, 159397 tokens, ended partial (assumptions only); reviewer 20 calls, 61360 tokens, ended fail; implementer (attempt 2) 15 calls, 81275 tokens, ended complete; reviewer 9 calls, 46822 tokens, ended complete

#### Implementer choices (attempt 1, recorded)

- No success toast: the value sits in an `aria-live="polite"` span and focus returns to Edit (the store's `setReportingPhase` does not toast either).
- An empty Save is refused in the view with "Enter the PRMS phase number, or use Clear." and sends nothing.
- `0` and out-of-range values are sent as typed and left to the server's 400 (as FR-2 expects); `maxlength="10"` as a cheap digit-count guard.
- `hlmField` on the form adds its default styling; no new tokens.

#### Manual browser check — owed (Done criteria)

- **Probe (Leader, 2026-12-02), per *Deferring a check*:** assumption "the Cycle screen cannot be rendered with real data from this worktree". Checked: no `server/.env` in this worktree; migration `0017` is not applied to the shared `qadb` (human step — the server's cycle select now reads `reporting_phase_id`); the client has no mock/demo mode for cycles (`cycle.mock.ts` holds types only) and every route needs a Cognito login. Result: blocker confirmed for this session.
- **Owner:** Santi (per T-4 Done criteria), after Juanda/Cris apply `0017` to `qadb`: Cycle screen at desktop and 375 px — row and form visible, no horizontal scroll, Tab reaches Edit/input/Save/Clear/Cancel with a visible focus ring (check the input's 1 px border cue, `focus-visible:ring-0`), error read next to the field; screenshots into this entry. Then T-4 flips to `[x]`.

#### ADVISORY (recorded — no rework)

- A11Y: the `aria-live` span is created together with its content, so most screen readers will not announce the new value (focus to Edit is the effective feedback; NFR-4 does not require an announcement).
- COPY: the empty-Save message offers "Clear" even when no value exists (Clear is hidden then).
- VISUAL: `hlmField` adds `flex flex-col w-full gap-3 *:w-full`; `max-sm:w-full` on the form is now redundant — confirm at 375 px.
- A11Y: the input's focus cue is a 1 px border change (`focus-visible:ring-0`, copied from the drawers) — judge against "visible focus" in the manual check.
- TESTS: write `q(...)?.textContent` so a future red shows as an assertion diff, not a `TypeError`.
- RELIABILITY: the refusal branch shows `outcome.fields[0].message` whatever field it names; filter on `reportingPhaseId` if the DTO grows.
- Spotted by the Implementer, out of scope: the drawers' own `[attr.aria-describedby]` (e.g. `timeline-drawer.ts:121`) may never land on `hlmInput` for the same host-binding reason — candidate for a separate bug proposal.

#### Budget (amended ~1,200 LOC; 7 review rounds)

| Measure | Budget | Final |
|---|---|---|
| Tasks | 5 | 4 `[x]`, T-4 `[~]` (manual check owed) |
| LOC (prod + tests + docs) | ~1,200 | **~1,212** (T-4 ~290: +96 prod, 192 spec) |
| Review rounds | 7 | **8** (T-1 ×2, T-2 ×1, T-3 ×1, T-5 ×2, T-4 ×2) |

**Budget tripwire fired at the T-4 gate:** review rounds 8 > 7 (the two FAIL → rework loops on T-4 and T-5); LOC ~1,212 ≈ the amended ~1,200 (+1 %). Stopped for Santi.

#### Tripwire decision (T-4 gate)

- 2026-12-02 — Santi: "si apruebo sigue". Approves the overrun: 8 review rounds (budget 7) and ~1,212 LOC (amended budget ~1,200). Not auto-approved — explicit user decision.
- No further task is executable: T-1, T-2, T-3, T-5 `[x]`; T-4 `[~]` waits only for Santi's manual browser check (desktop + 375 px) after `0017` is applied to `qadb`.
- Open item for Santi (not settled): `docs/qa-context.md:75` open question about 2027 (new phase vs reconfigure) — looks answered by the rule at `:54`, kept until he confirms.

#### Manual browser check on qatest — desktop part (Leader, Claude in Chrome, 2026-12-02)

After the deploy of `dev` (`d403f25`), on `https://qatest.ciat.cgiar.org/cycle`, as ADMIN, desktop window 1366 px:

- Row: "PRMS phase 36" with **Edit** under the subtitle — PASS.
- Keyboard: Tab from the subtitle lands on **Edit** with a visible focus ring; Enter opens the form with focus in the input (teal border); Tab reaches **Save**, **Clear**, **Cancel**, each with a visible ring — PASS (the input cue is the border colour change only; visible, but the weakest of the four).
- Letters typed into the input are ignored (field stays empty) — PASS.
- `0` + Enter → server 400: red border, "This value is not valid." under the field, typed `0` kept; `aria-invalid="true"`, `aria-describedby` = help + error, error `role="alert"` — PASS.
- Cancel → the row shows 36 again and focus returns to **Edit** — PASS. No value was changed (no Save of a valid value, no Clear).
- Santi confirmed on qatest the same day that **Open in Reporting** carries `?phase=` after setting 36.
- **Not done — 375 px:** the browser window would not shrink below the screen width (`innerWidth` stayed 2560) and the app refuses to load inside a frame (`frame-ancestors`), so the phone-width check could not run from the automation. Owed: Santi, DevTools device mode at 375 px. T-4 stays `[~]` until then.
- Advisory: the 400 message "This value is not valid." is generic; a hint such as "Enter a whole number from 1" would help the admin.

#### Manual browser check — phone part (Santi, iPhone, qatest, 2026-12-02) → T-4 closed

- Phone viewport (~390 CSS px, iPhone Safari): the row "PRMS phase 36 · Edit" fits on one line with no horizontal scroll (`evidence/t4-phone-row.png`); with **Edit** open the input takes the full width, **Save / Clear / Cancel** sit below it and the help text is fully visible, no horizontal scroll (`evidence/t4-phone-form.png`) — PASS. 390 px rather than the specified 375 px: recorded as such; the layout has room to spare at this width.
- The "We couldn't load the cycle — could not reach the QA service" card in the first phone capture was a transient network failure of the timelines call (status 0, not part of this spec); the second capture, seconds later, loads normally.
- Desktop evidence: `evidence/t4-desktop-row.jpg`, `t4-desktop-edit-focus.png`, `t4-desktop-form.png`, `t4-desktop-error.png`.
- **T-4 Done criteria now met** (code PASS attempt 2 + manual check at desktop and phone width with screenshots) → T-4 `[x]`. Validation R-1 closed.
