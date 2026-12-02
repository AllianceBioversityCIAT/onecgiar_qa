# Reporting phase per cycle — Tasks

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/cycle-reporting-phase` |
| Depth | Standard |
| Budget (design § 12) | 5 tasks · ~1,200 LOC (amended from ~520, Santi 2026-12-02) · 7 review rounds (8 used, overrun approved by Santi 2026-12-02) |
| Branch | `feat/cycle-reporting-phase` (stacked on `feat/review-open-in-reporting`) |
| Worktree | `D:/PRMS/onecgiar_qa-review-open` |
| Merge strategy | Two reviewable units: **server** (T-1, T-2, T-5 guide lines) then **client** (T-3, T-4); the branch merges to `staging-center` once both pass |

## Dependency graph

```
T-1 ─┬─ T-2 ──┐
     └─ T-3 ── T-4
T-1, T-2 ───── T-5
```

T-2 and T-3 are independent of each other (server link vs client contract) and may run in parallel.

## Coverage (scenario / clause → task)

| Requirement clause | Task |
|---|---|
| FR-1 Set · repeat-safe (`AND IT MUST`) · one log line | T-1 |
| FR-1 Change or clear | T-1 |
| FR-1 Closed cycle (API) · `BUT` status/other fields unchanged | T-1 |
| FR-1 Invalid value (`0`, negative, decimal, text, above range, missing) · `BUT` value unchanged | T-1 |
| FR-1 Not an admin → 403 · `BUT` unchanged | T-1 |
| FR-1 Unknown cycle → 404 | T-1 |
| FR-2 Show and edit (value / "Not set", edit, help text, no reload) | T-4 (data: T-3) |
| FR-2 States: saving, 400 field error keeps value, other error toast, digits only, keyboard + label | T-4 (store result: T-3) |
| FR-2 No active cycle · `BUT` no edit for draft/closed on screen | T-4 |
| FR-2 Phone width | T-4 (human check) |
| FR-3 Has phase — both views, same address | T-2 |
| FR-3 Without phase → address unchanged | T-2 |
| FR-3 Closed cycle after a new one opens (forward-looking, amended 2026-12-02; own-cycle phase tested) | T-2 |
| FR-3 Query string → `&`, before `#` · `BUT` no second `?`, nothing re-encoded · `AND IT MUST NOT` fail | T-2 |
| FR-3 No template → `null` | T-2 |
| FR-3 `BUT` not dependent on role/round/step/read-only/status | T-2 (unchanged path; existing review-page specs stay green) |
| FR-4 Business rule in `docs/qa-context.md` | T-5 |
| NFR-1 Existing cycles read no value | T-1 |
| NFR-2 Additive response fields; client tolerates absence | T-1, T-3 |
| NFR-3 Down script | T-1 |
| NFR-4 Label, focus, error announced | T-4 |

---

## T-1: Server — phase id column, edit route and cycle view field

- **Status:** [x]
- **Size:** M
- **Depends on:** none
- **Requirements:** FR-1 (all scenarios), NFR-1, NFR-2 (cycle response), NFR-3
- **Design refs:** design.md § 4, § 5, § 6, § 7 (Controller, Service/UoW, View), DD-1, DD-2, DD-5; Premise Ledger P-4, P-5, P-6, P-7, P-9, P-15
- **Scope:**
  - **First step:** settle P-9 — add the column, run `pnpm build`, and record in `execution.md` every hand-built `cycles` row the compiler flags (each gets `reportingPhaseId: null`).
  - `schema/cycles.ts`: `reportingPhaseId` (`INT UNSIGNED NULL`); generate `drizzle/0017_cycle_reporting_phase.sql` (+ `meta/`), review the SQL (one `ADD`); write `drizzle/rollback/0017_cycle_reporting_phase.down.sql` on the pattern of `0016_reporting_state.down.sql`. Never run `db:migrate` against `qadb`.
  - `CyclesStore` port + Drizzle store: the summary select and `CycleSummaryRow` add the column; a write method updating only `reporting_phase_id` by id.
  - `cycles.unit-of-work.ts` / `cycles.service.ts`: one READ COMMITTED transaction, cycle row `FOR UPDATE`, `CycleNotFoundError` when absent, update, one `logged()` line with new action `cycle_reporting_phase_update` (`admin-config.context.ts`).
  - `dto/update-cycle-reporting-phase.dto.ts`: `ValidateIf(value !== null)` + `IsInt` + `Min(1)` + `Max(4294967295)` (design § 7 — not `sentOnly`, not `IsOptional`).
  - `cycles.controller.ts`: `PUT :id/reporting-phase`, `@HttpCode(200)`, no `@Idempotent()`, inherits the class-level ADMIN guard; returns `this.cycles.get(id)`; Swagger summary and error responses (`400 VALIDATION_FAILED`, `400 MALFORMED_JSON`, `401`, `403`, `404 CYCLES_NOT_FOUND`).
  - `cycle-view.ts` / `toCycleView` / `models/cycle.model.ts`: `reportingPhaseId: number | null` (nullable `ApiProperty`, description).
  - `test/support/in-memory-admin-config.ts`: the fake store's write and field, with its cycle lock.
  - Not touched: the assessment and SP views (T-2), client (T-3/T-4), module guides (T-5).
  - Backend route: implement → `nestjs-feature` (lead) · persistence → `nestjs-data` · tests → `nestjs-testing`
- **Tests:**
  - `schema.spec.ts:616-631`: `cycles` column map gains `reporting_phase_id` (nullable, unsigned int).
  - `cycles.service.spec.ts` / `cycles.unit-of-work.spec.ts`: set, change, clear; closed cycle saved with status and other columns unchanged; unknown id → not found; one log line with the new action; existing summary pins gain `reportingPhaseId: null`.
  - `server/test/admin-config-cycles.e2e-spec.ts`: strict pins `:204-213`, `:311` gain `reportingPhaseId: null`; new cases — `PUT` 36 → 200 and `GET /cycles` reads 36; same value twice → 200, still 36; `null` → cleared; closed cycle → 200, status still `closed`; `0`, `-1`, `1.5`, `"36"`, `4294967296`, missing field, extra key → 400 `VALIDATION_FAILED` on `reportingPhaseId` (`REQUIRED` for missing) and stored value unchanged; non-admin (every grantable role) → 403 and unchanged; unknown id → 404 `CYCLES_NOT_FOUND`; OpenAPI: the route is documented with its errors and `CycleModel.reportingPhaseId` is nullable.
- **Verification:** `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot` and `cd server && pnpm test:e2e --reporter=dot`. The 6 known Windows-only unit failures (`src/auth/no-qa-tokens.spec.ts`, `src/ai-suggestions/ai-contract.spec.ts` — `changes/review-open-in-reporting/execution.md`, T-1) are the baseline; any other failure is a FAIL.
- **Falsifier:** (1) DTO with `IsOptional()` instead of `ValidateIf(value !== null)` → the "missing field → 400 REQUIRED" e2e case goes green-to-red (it returns 200); (2) the write updates `status` too (e.g. reuses a full-row update) → the closed-cycle case goes red on `status`; (3) drop the class-level guard inheritance by adding the route to another controller → the 403 cases go red; (4) the summary select omits the column → `GET /cycles` reads `undefined`, the 36 case goes red.
- **Red run:** predicted — greenfield artifact (observed in T-1): the new route cases fail with 404 (route missing) — that is setup, not the assertion; the assertion-level reds to quote are the falsifier runs above, plus the `schema.spec` column-map diff.
- **Disqualifier:** a 400 case that passes because the body never reached the DTO (e.g. wrong path → 404 asserted as "refused"); an e2e run that skipped `admin-config-cycles.e2e-spec.ts`; a red from a TS compile error presented as an assertion red; the "unchanged value" check read from the request body instead of a fresh `GET`.
- **Consumers:** `schema.spec.ts:616-631`; `server/test/admin-config-cycles.e2e-spec.ts:204-213`, `:311`, `:684-694`; server view files `cycle-view.ts`, `cycles.controller.ts`, `cycles.service.ts`, `models/cycle.model.ts` (P-7); hand-built `cycles` rows found in the first step (P-9, candidates: 14 files from `grep -rlE "activatedBy:" server/src server/test`); client `Cycle` importers (T-3).
- **Review:** `full` — a migration, a new admin write route (auth surface) and a changed response contract (overrides b, f).
- **Done criteria:** all verification green on the baseline; P-9 outcome recorded; the four falsifiers observed red then reverted, reds quoted in `execution.md`; generated SQL is a single `ALTER TABLE cycles ADD …` and the down script drops it; OpenAPI shows the route and the nullable field.
- **Skills:** `nestjs-feature`, `nestjs-data`, `nestjs-testing`

## T-2: Server — the link carries the cycle's phase

- **Status:** [x]
- **Size:** S
- **Depends on:** T-1
- **Requirements:** FR-3 (all scenarios)
- **Design refs:** design.md § 7 (Link), DD-3, DD-4, DD-7; Premise Ledger P-1, P-2, P-10, P-12, P-16; judgment J-12
- **Scope:**
  - `reporting-link.ts`: `reportingUrlFor(template, code, phaseId?)` — fill as today; with a number, insert `phase=<digits>` as text before the first `#`, joined with `?` when the part before it has no `?`, else `&`; no URL parsing. Doc comment records J-12 (a template already holding `phase=` or ending in `&` is not handled; none deployed).
  - `assessment.store.ts`: membership select adds `reportingPhaseId: cycles.reportingPhaseId` next to `cycleYear` (`:611`); `MembershipRecord` and its mapper; `test/support/in-memory-assessment.ts`: `FakeTimeline` optional phase id (`:106-112`) carried at `:809`.
  - `assessment.service.ts:2927-2930` and `sp-view.service.ts:472-474`: pass `membership.reportingPhaseId`.
  - Not touched: the client, env validation, the template.
  - Backend route: implement → `nestjs-feature` · tests → `nestjs-testing`
- **Tests:**
  - `reporting-link.spec.ts`: no phase → unchanged (existing cases green); phase 36 on a plain template → `…/8561/general-information?phase=36`; template with `?tab=1` → `?tab=1&phase=36`; template with `#top` → `?phase=36#top`; template with `?tab=1#top` → `?tab=1&phase=36#top`; template with an upper-case host, explicit `:443` port and `%20` → only `phase` added, every other character identical; no template + phase → `null`.
  - `assessment.service.spec.ts`: with template and a membership whose cycle has 36 → `header.reportingUrl` ends `?phase=36`; cycle without phase → today's URL (existing pin green).
  - SP view unit spec: same two cases; the SP view and the assessment view return the same address for the same result.
  - `server/test/assessment-view.e2e-spec.ts` and `server/test/sp-view.e2e-spec.ts`: existing pins unchanged (no phase in the fake world by default); one new case each with a fake cycle phase 36 → `…/5001/general-information?phase=36`; one case with a 2025 closed-cycle result (phase 30) while a 2026 cycle (phase 36) is active → `phase=30`.
- **Verification:** `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot` and `cd server && pnpm test:e2e --reporter=dot` (same Windows baseline as T-1).
- **Falsifier:** (1) build the link with `new URL()` + `searchParams.set` → the upper-case host / `:443` / `%20` case goes red (normalized); (2) always join with `?` → the `?tab=1` case goes red (`??`/second `?`); (3) pass `phaseId` in the assessment view only → the SP view case and the "same address" case go red; (4) read the phase from the active cycle instead of the membership's cycle → the closed-cycle 2025 case goes red (`phase=36`).
- **Red run:** predicted — greenfield artifact (observed in T-2): the new link cases fail on the missing `phase` (`expected '…/general-information' to be '…?phase=36'`); quote the assertion red.
- **Disqualifier:** a fake-world case where the phase is set on the active cycle only, so the closed-cycle case cannot tell (4) apart; a "nothing else changed" case whose template has no character the URL API would normalize; an e2e run that skipped either view suite.
- **Consumers:** `reportingUrlFor` callers `assessment.service.ts:2927`, `sp-view.service.ts:473` (P-1, P-2); `MembershipRecord` literals `assessment.store.ts`, `server/test/support/in-memory-assessment.ts` (P-10); strict header pins `assessment.service.spec.ts:227`, `server/test/assessment-view.e2e-spec.ts:157`, `server/test/sp-view.e2e-spec.ts:155`; client review-page specs (`review-view*.spec.ts`) stay green with fixture URLs.
- **Review:** `full` — changes a shared function, a response value on a live path and a store contract read by two views (overrides b).
- **Done criteria:** verification green on the baseline; the four falsifiers observed red then reverted, reds quoted; both views return identical addresses in the shared case.
- **Skills:** `nestjs-feature`, `nestjs-testing`

## T-3: Client — cycle contract, API call and store action

- **Status:** [x]
- **Size:** S
- **Depends on:** T-1
- **Requirements:** FR-2 (data and save result), NFR-2
- **Design refs:** design.md § 8 (State), § 9; Premise Ledger P-7; judgment J-7
- **Scope:**
  - `core/api/cycles.models.ts`: `Cycle.reportingPhaseId?: number | null` (doc comment: absent on an older server).
  - `core/api/cycles-api.ts`: `setReportingPhase(cycle, value: number | null)` → `PUT cycles/:id/reporting-phase` with `NO_QUEUE` (like `activate`).
  - `pages/workspace/cycle/cycle-store.ts`: `setReportingPhase(value)` — on success replace the `cycle` signal with the response; on refusal return the store's existing `{ ok: false, message, fields }` shape; on other errors the existing toast path; never touches `draft`.
  - Not touched: the template (T-4), other `Cycle` importers beyond compile fixes (`fields-store.ts`, `shell/active-cycle.ts`, `shell/active-cycle.spec.ts`).
  - Design route: n/a — no rendered change in this task
- **Tests:** `cycles-api` spec: method, URL, body `{ reportingPhaseId: 36 }` and `{ reportingPhaseId: null }`, `NO_QUEUE` context set. `cycle-store` spec: success updates `cycle()` to the response (36, then `null` after clear); 400 returns `ok: false` with the `reportingPhaseId` field error and leaves `cycle()` unchanged; a cycle without the field reads as `null` through the store.
- **Verification:** `cd client && npx ng build && npx ng test --watch=false`
- **Falsifier:** (1) send without `NO_QUEUE` → the context assertion goes red; (2) update `cycle()` before the response (optimistic) → the 400 case goes red (value changed); (3) send `{ reportingPhaseId: undefined }` for clear → the `null` body case goes red.
- **Red run:** predicted — greenfield artifact (observed in T-3): the new specs fail on the missing method; quote the assertion red, not a compile error.
- **Disqualifier:** a store test whose mocked API never emits an error, so the 400 path is not exercised; an HTTP test that does not flush the request.
- **Consumers:** `Cycle` importers `core/api/cycles-api.ts`, `pages/workspace/cycle/cycle-store.ts`, `pages/workspace/fields/fields-store.ts`, `shell/active-cycle.ts`; literal `shell/active-cycle.spec.ts` (P-7).
- **Review:** `checklist` — additive client contract and one store action (still reviewed: `Consumers` is not `none`).
- **Done criteria:** build and tests green; the three falsifiers observed red then reverted.
- **Skills:** `angular-developer`

## T-4: Client — PRMS phase on the Cycle screen

- **Status:** [~] (code PASS 2026-12-02; manual browser check at desktop + 375 px owed — see `execution.md` T-4)
- **Size:** M
- **Depends on:** T-3
- **Requirements:** FR-2 (all scenarios), NFR-4
- **Design refs:** design.md § 8 (Placement, States, Gating, Responsive), DD-6, DD-8; Premise Ledger P-14
- **Scope:**
  - `cycle-view.html` / `cycle-view.ts`: under the header subtitle (`cycle-view.html:4-8`), rendered only when `store.cycle()` is set: label "PRMS phase", value (mono) or "Not set" (muted), **Edit** (secondary, small). Edit swaps to an inline form: `hlmInput` with visible label "PRMS phase", `inputmode="numeric"`, digits only, described by the help text "The number after `phase=` in the PRMS address of a result."; **Save** (primary, `loading` while saving, disabled while saving), **Clear** (only when a value exists), **Cancel**. Form state in component signals; on success the form closes and the new value shows; on `ok: false` the field error shows under the input (announced, `aria-describedby`/`aria-invalid`) and the typed value stays.
  - Not touched: `client/src/app/spartan/**`, the drawers, the `no-cycle` / draft start UI.
  - Design route: ENV-1 · existing product UI · lead `impeccable-bridge` (reuse the page's existing input and button styles, no new direction) · platform: web
- **Tests (new `cycle-view.spec.ts` — none exists today):** active cycle with 36 → shows "36" and Edit; with `null` → "Not set"; Edit → form with labelled input and help text; typing letters leaves the input empty / digits only; Save 37 → store called with 37, form closes, shows 37; Save while pending → button disabled (no second call); Clear → store called with `null`, shows "Not set"; Cancel → no call, previous value shown; store returns `ok: false` with a `reportingPhaseId` error → message under the input, input keeps "0"; no active cycle (`no-cycle`, a draft present) → no `[data-testid=cycle-reporting-phase]` row.
- **Verification:** `cd client && npx ng build && npx ng test --watch=false`; manual: the Cycle screen at desktop and 375 px — row and form visible, no horizontal scroll, Tab reaches Edit/input/Save/Clear/Cancel with a visible focus ring, error read next to the field.
- **Falsifier:** (1) render the row also for the draft (`store.draft()`) → the no-active-cycle case goes red; (2) clear the input on a refusal → the "keeps 0" case goes red; (3) no disabled state while saving → the double-click case goes red (two calls); (4) Clear sends `0` → the `null` call assertion goes red.
- **Red run:** predicted — greenfield artifact (observed in T-4): the new specs fail on the missing `data-testid`; quote the assertion red.
- **Disqualifier:** a spec querying a selector that also matches another field on the page; a store stub that resolves synchronously so the saving state is never observed; jsdom cannot measure layout — the 375 px check is valid only as the manual browser check.
- **Consumers:** no `cycle-view` spec exists (`ls client/src/app/pages/workspace/cycle/*.spec.ts` → 12 files, none for the view); `cycle-store.spec.ts` and the drawer specs must stay green; the new `data-testid` values (`cycle-reporting-phase`, `cycle-reporting-phase-input`, …) are new hooks with no prior readers (`grep -rn "cycle-reporting-phase" client/src` → 0 before this task).
- **Review:** `full` — visible UI on an admin screen with states and accessibility clauses; plus the human visual check at the validate pause.
- **Done criteria:** build and tests green; the four falsifiers observed red then reverted; manual check at desktop and 375 px recorded with screenshots in `execution.md` (owner: Santi when no local stack is available, as in `changes/review-open-in-reporting` T-3). Design evidence: the row and form reuse the page's existing input/button styles and add no new tokens.
- **Skills:** `angular-developer`, `tailwind-design-system`, `impeccable-bridge`

## T-5: Docs — business rule and module guides

- **Status:** [x]
- **Size:** XS
- **Depends on:** T-1, T-2
- **Requirements:** FR-4; keeps the module guides true after T-1
- **Design refs:** design.md § 4 (docs rows); Premise Ledger P-5, P-8
- **Scope:**
  - `docs/qa-context.md`: in *What coordination asks for* (or *Glossary*), the rule "One QA cycle corresponds to one PRMS phase (version); when a cycle and its batches close, the next cycle opens a new PRMS phase. The admin records the PRMS phase id on the active cycle so the Open in Reporting link opens that version. *(Santi, 2026-12-02)*"; a glossary entry distinguishing **PRMS phase id** from the QA "phase / cycle" term.
  - `server/src/admin-config/AGENTS.md`: the `AdminConfigAction` row (`:15`, "the nine logged writes") becomes "ten" and the log-line list (`:39`) gains `cycle_reporting_phase_update`; the no-key list (`:78`) gains the reporting-phase route.
  - `server/src/database/AGENTS.md`: the `cycles` guarantees paragraph (`:25`) names the nullable `reporting_phase_id`; migration `0017` is additive with a manual down script.
  - These three files are this task's named deliverables (Shared-File Write Discipline exception).
- **Tests:** none (documentation).
- **Verification:** `grep -n "PRMS phase" docs/qa-context.md` → the rule and the glossary entry; `grep -n "cycle_reporting_phase_update" server/src/admin-config/AGENTS.md` → 1; `grep -n "reporting_phase_id" server/src/database/AGENTS.md` → ≥ 1; the count word in `admin-config/AGENTS.md` matches the length of the list it introduces.
- **Falsifier:** leave "nine" while the list has ten entries → the count check fails on read; a rule with no date/source → fails `CLAUDE.md` § 5.
- **Red run:** `grep -c "cycle_reporting_phase_update" server/src/admin-config/AGENTS.md` → `0` at `66fdfae` (observed before the task).
- **Disqualifier:** a rule written as a fact without its source; an AGENTS line that contradicts T-1's actual route (method, path, key policy).
- **Consumers:** none (prose read by people and agents; no test pins these files).
- **Review:** `checklist` — rules documents other agents read; the Reviewer reads each edited paragraph whole (restatement sweep).
- **Done criteria:** the three greps hold; the paragraph around each insertion reads true.
- **Skills:** none — project conventions (`cognitive-doc-design` for wording)
