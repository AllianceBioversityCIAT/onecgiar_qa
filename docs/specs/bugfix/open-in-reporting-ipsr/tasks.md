# "Open in Reporting" opens Innovation Packages on their IPSR page — Tasks

| Field | Value |
|---|---|
| Spec Path | `bugfix/open-in-reporting-ipsr` |
| Depth | Lite · Bug Mode |
| Branch | `fix/open-in-reporting-ipsr` (from `origin/staging`) |
| Base | `120f1a36` |
| Budget (design § 12) | 5 tasks · ~520 hand-written LOC (tests/fixtures ~280, Cycle field ~70) + generated drizzle snapshot · 1 review round per task (T-2 may take 2) |
| Tooling | Server: `pnpm` (`pnpm install --frozen-lockfile`); client: `npm ci`. Node from `C:\Program Files\nodejs` |
| Type gate (P-14) | `cd server && npx tsc --noEmit -p tsconfig.json` — the only check that type-checks specs and `test/` |

## Dependency graph

```
T-1 (regression tests, red) ──> T-2 (data + endpoint) ──> T-3 (builder + callers + config + docs) ──> T-5 (qatest/PROD walk, HITL)
                                   └──────────────> T-4 (Cycle field, client) ─────────────────────────┘
```

## T-1: Regression tests for the package link (red first)

- **Status:** [x]
- **Size:** S
- **Depends on:** none
- **Requirements:** FR-1 "Package 28866 (the regression)" incl. BUT "must NOT be `…/result/result-detail/28866/…?phase=8`"; FR-1 "SP view gives the same link"; FR-2 (KP/innovation/policy keep today's link, incl. BUT "must NOT use the IPSR template or phase")
- **Design refs:** § 3 decision table, builder signature · DD-1 · P-1, P-2, P-5
- **Scope:**
  1. `server/src/assessment/reporting-link.spec.ts`: new describe for the type-aware builder (options object, design § 3): package + IPSR template + IPSR phase 9 → `https://reporting.cgiar.org/ipsr/detail/28866/general-information?phase=9`; `knowledge_product`, `innovation_development`, `policy_change` with both phases set → `…/result/result-detail/<code>/general-information?phase=8`.
  2. `server/src/assessment/assessment.service.spec.ts` and `sp-view/sp-view.service.spec.ts`: a package membership (`resultTypeKey: 'innovation_package'`, `reportingPhaseId: 8`, `reportingIpsrPhaseId: 9`) with both templates in the config → `header.reportingUrl` / `reportingUrl` is the IPSR link, and both services return the same string.
  3. Commit the tests red, before any production change (T-2/T-3 turn them green).
  - Backend route: lead `nestjs-testing` · test-first (`tdd`).
- **Tests:** the three files above.
- **Verification:** `cd server && npx vitest run src/assessment/reporting-link.spec.ts src/assessment/assessment.service.spec.ts src/assessment/sp-view/sp-view.service.spec.ts` → the new cases red, every pre-existing case green.
- **Falsifier:** run the new package cases against the current code → they must fail on the URL assertion (`expected '…/result/result-detail/28866/general-information?phase=8' to be '…/ipsr/detail/28866/general-information?phase=9'`), not on setup.
- **Red run:** predicted — greenfield artifact (observed in T-1): the options signature, `reportingIpsrResultUrl` and `reportingIpsrPhaseId` do not exist at specify time. T-1 quotes in `execution.md` the observed red of the two service-level cases (they run today because vitest erases types: extra config/membership keys are ignored, so the current code returns the result-detail link and the assertion fails).
- **Disqualifier:** a red that comes from a thrown `TypeError` (calling the not-yet-existing options signature) or from a missing fixture is not a red on the behavior; only the service-level URL assertion counts. A package case whose fixture leaves `resultTypeKey` at a non-package value cannot tell the buggy and fixed code apart.
- **Consumers:** none (tests only).
- **Review:** checklist — tests only, but they are the regression proof the whole spec rests on.
- **Done when:** the observed red of both service-level cases is quoted verbatim in `execution.md`; pre-existing cases green; committed before T-2.
- **Skills:** nestjs-testing, tdd

## T-2: IPSR phase per cycle — column, migration 0020, endpoint, audit, membership read

- **Status:** [x]
- **Size:** M
- **Depends on:** T-1
- **Requirements:** FR-3 "Set and read" incl. AND IT MUST "only a whole number 1 to 4294967295, or `null`" and BUT "must NOT change the PRMS phase or anything else"; FR-3 "Not an Admin"; NFR-2; NFR-3
- **Design refs:** § 3 (membership read, deploy/rollback order) · § 4 · § 5 · § 6 · DD-3, DD-4, DD-6 · P-3, P-7, P-12, P-13, P-14
- **Scope:**
  1. **First step (P-12, S-9):** ask Yeck whether F-064 (membership select in `assessment.store.ts`) has merged; `git fetch origin && git log origin/staging -- server/src/assessment/assessment.store.ts`; confirm `ls server/drizzle` on `origin/staging` still ends at 0019. Record both in `execution.md`.
  2. Schema: `reportingIpsrPhaseId: int('reporting_ipsr_phase_id', { unsigned: true })` in `schema/cycles.ts` beside `:56`; `pnpm db:generate --name cycle_reporting_ipsr_phase` (never `--custom`, `server/src/database/AGENTS.md`); hand-write `server/drizzle/rollback/0020_cycle_reporting_ipsr_phase.down.sql` (drop the column).
  3. Cycles module: `setReportingIpsrPhase` in `cycles.store.ts`; service method mirroring `cycles.service.ts:189-195`, logging the new `cycle_reporting_ipsr_phase_update` (add to `admin-config.context.ts:4-14`); `PUT :id/reporting-ipsr-phase` in `cycles.controller.ts` (mirror `:148-174`, inherits `:60` guard); new `dto/update-cycle-reporting-ipsr-phase.dto.ts`; `reportingIpsrPhaseId` in `cycle-view.ts` and `models/cycle.model.ts`; `server/src/admin-config/AGENTS.md` action list.
  4. Membership read: `reportingIpsrPhaseId` in `MembershipRecord` (`assessment.store.ts:127`), the select (`:729`) and the mapping (`:860`). Warn Yeck before pushing (design R-2).
  5. Fixtures and pins (design § 4): test doubles (`in-memory-admin-config.ts`, `in-memory-assessment.ts` `FakeTimeline` + `:116`, `:918`, `ingestion-app.ts:105`, `real-load-writer.ts:85`), every `Cycle` literal listed in design § 4, `schema.spec.ts` (`:309-310` → 21, `:3339-3342` → `0020`, `:713-727` + new column), `cycles.unit-of-work.spec.ts` (`:25-30`, `:209`), `admin-config-cycles.e2e-spec.ts` (`:936-972` OpenAPI pin, new e2e for the endpoint).
  - Backend route: lead `nestjs-data` (column, migration) + `nestjs-feature` (endpoint) · tests `nestjs-testing`.
- **Tests:** `cycles.service.spec.ts` (set, clear, same value twice, logs `cycle_reporting_ipsr_phase_update`, leaves `reportingPhaseId` untouched); `admin-config-cycles.e2e-spec.ts` (200 set/clear; 400 for `0`, `-1`, `1.5`, `"9"`, `4294967296`; 403 for a non-Admin; PRMS phase unchanged after an IPSR write; OpenAPI pin); `schema.spec.ts` (21 files, journal 0020, column present, down file drops it).
- **Verification:** `cd server && pnpm run build && npx tsc --noEmit -p tsconfig.json && pnpm run lint && pnpm test && pnpm run test:e2e -- test/admin-config-cycles.e2e-spec.ts test/assessment-view.e2e-spec.ts test/sp-view.e2e-spec.ts`. **Pass rule (amended 2026-12-11, Santi):** `tsc` and `pnpm test` show nothing new beyond the baseline recorded before T-2 — T-1's expected reds and the pre-existing errors/failures in `baseline/tsc-before-t2.txt` (34 errors: 5 from T-1, 29 pre-existing) and `baseline/unit-before-t2.txt` (12 failed: 6 from T-1, 6 pre-existing in `ai-contract.spec.ts` and `no-qa-tokens.spec.ts`). Every other command fully green.
- **Falsifier:**
  1. Make the service write `reportingPhaseId` instead of `reportingIpsrPhaseId` → the "PRMS phase unchanged" e2e goes red.
  2. Drop the `@IsInt`/range validator from the new DTO → the `1.5` / `4294967296` cases go red (200 instead of 400).
  3. Log the old action key → the service spec's action assertion goes red.
  4. Remove `reportingIpsrPhaseId` from one `Cycle` literal → `tsc --noEmit -p tsconfig.json` red while `pnpm test` stays green.
- **Red run:** predicted — greenfield artifact (observed in T-2): the endpoint, DTO, column and action do not exist at specify time; T-2 quotes the observed red of falsifiers 1–4 in `execution.md`.
- **Disqualifier:** an e2e that only reads back the value it just wrote cannot see falsifier 1 — it must also read the PRMS phase. `pnpm test` green is not evidence for the fixtures (vitest erases types); only the `tsc` gate is. MySQL behavior of 0020 is not evidenced locally (no local DB) — it is evidenced only at T-5.
- **Consumers:** design § 11 P-8 (43 files) and P-13; the cycles client (T-4); `assessment.service.ts`, `sp-view.service.ts` (read the new membership field in T-3).
- **Review:** full — migration, stored field, new endpoint, shared membership select.
- **Done when:** falsifiers 1–4 observed red and reverted (quoted in `execution.md`); all verification commands green; Yeck told about the `assessment.store.ts` lines; generated drizzle output recorded.
- **Skills:** nestjs-data, nestjs-feature, nestjs-testing

## T-3: Type-aware link builder, both callers, IPSR template config, docs

- **Status:** [x]
- **Size:** S
- **Depends on:** T-1, T-2
- **Requirements:** FR-1 (all four scenarios, incl. BUT "must NOT borrow the PRMS phase" and AND IT MUST "still `null` when the result template is unset too"); FR-2; NFR-1; NFR-3
- **Design refs:** § 3 decision table, `phase=` rule, builder signature · § 9 · DD-1, DD-2, DD-5 · P-1, P-2, P-4, P-5
- **Scope:**
  1. `reporting-link.ts`: options-object builder per the § 3 table; header comment updated; the 6 positional call sites in `reporting-link.spec.ts` migrated.
  2. `sp-access.config.ts`: `reportingIpsrResultUrl: process.env.SP_REPORTING_IPSR_RESULT_URL || undefined` (doc comment `:9-11`); `env.validation.ts`: same block as `:251-261` for the new var; `server/.env.example`; `docs/infrastructure.md`; `server/vitest.config.e2e.ts:43` (IPSR template); `assessment-app.ts` `spAccess` override type.
  3. Callers: `assessment.service.ts:3449` (keep `this.spAccess?.`), `sp-view.service.ts:452,479`; config literals at `assessment.service.spec.ts:158`, `sp-view.service.spec.ts:22` gain `reportingIpsrResultUrl: undefined`.
  4. Docs/descriptions: `server/src/config/AGENTS.md:17,47`, `docs/sp-view/README.md:75`, `docs/sp-view/reporting-integration.md:105`, `models/assessment.model.ts:95`, `sp-view/models/sp-view.model.ts:292`.
  - Backend route: lead `nestjs-feature` · tests `nestjs-testing` · test-first (`tdd`).
- **Tests:** `reporting-link.spec.ts` (every row of the § 3 table: package + IPSR set + phase; package + IPSR set + null phase → no `phase=`; package + IPSR unset → today's link; package + both unset → `null`; other types unchanged; `#` in a template keeps the rule); `env.validation.spec.ts` (invalid IPSR template stops startup, unset is fine); e2e `assessment-view.e2e-spec.ts` and `sp-view.e2e-spec.ts` (package → IPSR link; KP → today's link).
- **Verification:** `cd server && pnpm run build && npx tsc --noEmit -p tsconfig.json && pnpm run lint && pnpm test && pnpm run test:e2e -- test/assessment-view.e2e-spec.ts test/sp-view.e2e-spec.ts` → T-1's red cases now green. **Pass rule (amended 2026-12-11, Santi):** `tsc` and `pnpm test` show only the pre-existing entries of `baseline/tsc-before-t2.txt` (29) and `baseline/unit-before-t2.txt` (6 in `ai-contract.spec.ts`, `no-qa-tokens.spec.ts`); T-1's 5 tsc errors and 6 reds are gone.
- **Falsifier:**
  1. Drop the type branch (always the result template) → T-1's package cases red again.
  2. Use the PRMS phase for packages when the IPSR phase is null → the "null IPSR phase → no `phase=`" case red.
  3. Return `null` for a package when the IPSR template is unset → the "IPSR unset → today's link" case red.
  4. Remove the env validation block → the invalid-template case red.
- **Red run:** T-1's observed red is this task's red (quoted in `execution.md` under T-1); falsifiers 2–4: predicted — greenfield artifact (observed in T-3).
- **Disqualifier:** a builder test that passes `resultTypeKey` but sets only one template cannot distinguish rows 1 and 3 of the § 3 table; each row needs both templates set or unset exactly as the row says.
- **Consumers:** client review header and `pages/sp/sp-result-page.ts` read `reportingUrl` only (no change); e2e suites above.
- **Review:** checklist — pure function plus two one-line call sites, covered by T-1's regression.
- **Done when:** T-1 cases green; falsifiers 1–4 observed red and reverted; all verification green; docs updated.
- **Skills:** nestjs-feature, nestjs-testing, tdd

## T-4: "PRMS IPSR phase" field on the Cycle screen (client)

- **Status:** [~]
- **Size:** S
- **Depends on:** T-2 (endpoint and cycle model)
- **Requirements:** FR-3 "Cycle screen"; FR-3 AND IT MUST (same input rules)
- **Design refs:** § 8 · DD-3 · P-9
- **Scope:** mirror Santi's PRMS phase field (`8c1d4d11`, `14673ac7`): `cycles.models.ts` (`reportingIpsrPhaseId: number | null`), `cycles-api.ts` (`setReportingIpsrPhase` → `PUT /cycles/:id/reporting-ipsr-phase`), `cycle-store.ts` (signal + save, same loading/error handling), `cycle-view.ts/.html` (field beside `:30-44`, label "PRMS IPSR phase", helper "The `phase=` number of Innovation Packages in PRMS (IPSR)", own ids/testids). Tell Yeck before the merge.
  - Design route: `angular-developer` + `tailwind-design-system`; page mode/environment unchanged; no new token or pattern.
- **Tests:** `cycles-api.spec.ts` (PUT path and body), `cycle-store.spec.ts` (set/clear, error keeps old value), `cycle-view.spec.ts` (field renders, saves, shows the value in the read view, invalid input blocked like the PRMS phase).
- **Verification:** `cd client && npx ng test --watch=false --include="src/app/core/api/cycles-api.spec.ts" --include="src/app/pages/workspace/cycle/**/*.spec.ts" && npx ng build`; manual: Cycle screen at desktop and 390 px.
- **Falsifier:** point `setReportingIpsrPhase` at `/reporting-phase` → the api spec's path assertion red; render the IPSR field from `reportingPhaseId()` → the view spec's value assertion red.
- **Red run:** predicted — greenfield artifact (observed in T-4).
- **Disqualifier:** a view test that only checks the label exists proves presence, not that the value saves; it must assert the PUT body and the shown value.
- **Consumers:** `cycles-api.spec.ts`, `cycle-store.spec.ts`, `cycle-view.spec.ts` (P-8 client files).
- **Review:** checklist — copy of an existing field.
- **Done when:** falsifiers observed red and reverted; specs and `ng build` green; checked at desktop and 390 px.
- **Skills:** angular-developer, tailwind-design-system

## T-5: qatest and PROD walk (HITL, Santi)

- **Owner:** Santi (Cris sets the env var; Yeck OK before `staging`).
- **Depends on:** T-3, T-4 on `dev`.
- **Requirements:** FR-1 (live PRMS route and phase — P-10), NFR-1 (env on TEST), NFR-2 (0020 on MySQL)
- **Check:**
  1. Cris sets `SP_REPORTING_IPSR_RESULT_URL=https://reporting.cgiar.org/ipsr/detail/{resultCode}/general-information` on TEST (and later PROD). Never paste secrets in a chat (runbook rule).
  2. The `dev` deploy applies 0020 (pipeline); the API starts.
  3. As Admin on qatest, set the cycle's "PRMS IPSR phase" (the IPSR phase PRMS uses for that cycle's packages); confirm the PRMS phase did not change.
  4. Open a package on the review page and in the SP view → "Open in Reporting" opens the package in PRMS (settles P-10). Open a KP → today's link still works.
  5. After `staging → main`: in PROD set IPSR phase 9, click package **28866** → opens `…/ipsr/detail/28866/general-information?phase=9`. Move F-063 to *Fixed* in the Excel log.
  - **Pass:** 3–5 hold. **Fail:** any link lands on "Not reported…" → stop; do not merge to `staging`.
- **Falsifier:** a package link that lands on PRMS's "Not reported in …" page fails the check. **Red run:** observed 2026-12-11 in PROD by Santi on 28866 (`…/result/result-detail/28866/general-information?phase=8` → "Not reported in Reporting 2026"). **Disqualifier:** a click on a package whose PRMS phase happens to equal the IPSR phase cannot tell old and new apart; use 28866 (PROD) or a package whose two phases differ. **Consumers:** n/a — human check. **Review:** n/a — HITL gate. **Skills:** n/a.

## Coverage (scenario and clause)

| Requirement clause | Owner |
|---|---|
| FR-1 Package 28866 — THEN IPSR link | T-1 (red), T-3 (green), T-5 (live) |
| FR-1 Package 28866 — BUT not result-detail?phase=8 | T-1, T-3 falsifier 1 |
| FR-1 SP view gives the same link | T-1 (service level), T-3 (e2e) |
| FR-1 No IPSR phase — THEN no `phase=` · BUT not the PRMS phase | T-3 tests + falsifier 2 |
| FR-1 IPSR template unset — THEN today's link | T-3 tests + falsifier 3 |
| FR-1 IPSR template unset — AND IT MUST `null` when both unset | T-3 tests |
| FR-2 other types — THEN today's link · BUT not IPSR | T-1, T-3 |
| FR-3 Set and read — THEN reads back 9, next link uses it | T-2 (endpoint), T-3 (link), T-5 |
| FR-3 AND IT MUST whole number 1–4294967295 or null | T-2 e2e (400 cases), T-4 (input rules) |
| FR-3 BUT must NOT change the PRMS phase or anything else | T-2 e2e + falsifier 1 |
| FR-3 Not an Admin — refused as today | T-2 e2e (403) |
| FR-3 Cycle screen field | T-4 |
| NFR-1 env validated, listed | T-3 |
| NFR-2 one migration, rollback | T-2 (files), T-5 (MySQL) |
| NFR-3 additive contract | T-2 (OpenAPI pin), T-3 |

## skip-eligible tasks

None — no task carries `Review: skip-eligible`.
