# Validation Report — "Open in Reporting" opens Innovation Packages on their IPSR page

> **Verdict: PASS WITH WARNINGS — not archive-ready.** The code meets every automated requirement clause, and every gate re-run on HEAD matches the baseline. The PROD clause (T-5 step 5: package 28866 opens `…/ipsr/detail/28866/general-information?phase=9`, then F-063 → *Fixed*) is still owed after `staging → main`. That clause is **BLOCKED**, not failed. Ten warnings: none blocks the merge, two stale agent guides must be fixed at `/akili-archive`, and the rest are advisories and stale document fields.

| Level | Count |
|---|---|
| PASS | 31 |
| WARN | 10 |
| FAIL | 0 |
| BLOCKED | 3 |

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/open-in-reporting-ipsr` |
| Type / Depth | Bug · Lite · Bug Mode · gated |
| Branch / HEAD | `fix/open-in-reporting-ipsr` @ `57e47513` |
| Base used for the diff | `906b7ce6`, the merge-base with `origin/staging` when T-2 started (see § 8 W-3) |
| Diff size | 66 files, 6784+/60−. Without the drizzle snapshot and `docs/**`: 54 files, **1345+ / 59−** |
| Auditor | Independent T3 validation (Claude Opus 5.5). It did not implement the spec |
| Date | 2026-12-11 |
| Inputs read | `CLAUDE.md`, `AGENTS.md`, `docs/prd.md`, `docs/ux-ui/design.md`, `docs/trd/trd.md` (skimmed), `server/AGENTS.md`, `server/src/assessment/AGENTS.md`, `server/src/config/AGENTS.md`, `client/CLAUDE.md`, and the spec folder (`proposal`, `requirements`, `design`, `tasks`, `execution`, `judgment`, `baseline/`) |
| Note | While this audit ran, `origin/staging` moved to `bb08f31b` ("merge fix/open-in-reporting-ipsr into staging", 11:34). HEAD is now an ancestor of `origin/staging`, so `git diff origin/staging...HEAD` is empty. The audit used base `906b7ce6` |

## 2. Summary

| Area | Level | One line |
|---|---|---|
| Tasks | PASS (5) · BLOCKED (1) | T-1..T-4 `[x]` with evidence. T-5 steps 1–4 pass on qatest. Step 5 (PROD) is owed |
| Files | PASS | Every path in design § 4 is in the diff |
| Build | PASS (7) | Server build, lint, tsc (29 = baseline), unit (6 = baseline), e2e 159/159. Client 232/232 and `ng build` |
| Requirements | PASS (16) · BLOCKED (2) | Every scenario and every BUT / AND IT MUST clause has an owner and evidence. PROD link and PROD env are owed |
| Code quality | PASS · WARN (2) | Lint clean. Two advisories carried forward that are still open |
| Design | PASS · WARN (6) | Code matches design § 3–§ 8. Budget overrun was accepted. Stale doc fields. Design gate WARN by rule |
| Tests | PASS | The behavioural red was observed and quoted, and falsifiers were observed red for T-2, T-3 and T-4 |
| Agent guides | WARN (2) | `database/AGENTS.md` lacks 0020. `admin-config/AGENTS.md` still says "ten logged writes" |
| Archive | **Not ready** | Waits for T-5 step 5 in PROD |

## 3. Task Completion

| Task | Status in `tasks.md` | Evidence in `execution.md` | Level |
|---|---|---|---|
| T-1 regression tests (red first) | `[x]` | 2 service-level URL reds quoted verbatim (`assessment.service.spec.ts:324`, `sp-view.service.spec.ts:178`). The 4 builder `TypeError`s were correctly excluded by the Disqualifier. Committed before T-2 (`7476fc61`) | PASS |
| T-2 column, 0020, endpoint, audit, membership read | `[x]` | Falsifiers 1–4 observed red and reverted. Generated SQL is recorded. Two lens Reviewers passed it. Leader re-ran and VERIFIED | PASS |
| T-3 type-aware builder, callers, config, docs | `[x]` | T-1 reds now green. Falsifiers 1–4 observed red. Reviewer PASS. Leader VERIFIED | PASS |
| T-4 "PRMS IPSR phase" Cycle field | `[x]` | Falsifiers 1–2 observed red. Reviewer PASS. Santi checked desktop and 390 px on qatest (2026-12-11, "sí a todo"). Closed in "T-4 closure" | PASS |
| T-5 steps 1–4 (qatest) | HITL | Cris set the env var on TEST. 0020 ran on TEST (Yeck). Package opens on the IPSR page. PRMS phase unchanged. KP link unchanged. SP-view link correct (Santi, 2026-12-11) | PASS |
| T-5 step 5 (PROD 28866, phase 9; F-063 → Fixed) | owed | Depends on `staging → main` (Yeck OK, PR by Santi/Cris) and on Cris setting `SP_REPORTING_IPSR_RESULT_URL` in PROD | **BLOCKED** |

## 4. File Existence (vs design § 4)

| Design § 4 group | Present in diff | Level |
|---|---|---|
| Config: `sp-access.config.ts`, `env.validation.ts`, `.env.example`, `docs/infrastructure.md` | yes (4/4) | PASS |
| Builder and callers: `reporting-link.ts` (+spec), `assessment.service.ts`, `assessment.store.ts`, `sp-view.service.ts` | yes | |
| Data: `schema/cycles.ts`, `0020_cycle_reporting_ipsr_phase.sql`, snapshot + journal, `rollback/0020_….down.sql` | yes | |
| Cycles module: store, service, controller, `cycle-view.ts`, `cycle.model.ts`, new DTO | yes (6/6) | |
| Client: `cycles.models.ts`, `cycles-api.ts`, `cycle-store.ts`, `cycle-view.ts/.html` + 3 specs | yes (8/8) | |
| Audit action: `admin-config.context.ts`, `admin-config/AGENTS.md` | yes | |
| Test doubles and e2e config (J-3): `in-memory-admin-config.ts`, `in-memory-assessment.ts`, `assessment-app.ts`, `ingestion-app.ts`, `real-load-writer.ts`, `vitest.config.e2e.ts` | yes (6/6) | |
| `Cycle` literals (8 files) | yes (8/8) | |
| Pinned tests: `schema.spec.ts`, `cycles.unit-of-work.spec.ts`, `admin-config-cycles.e2e-spec.ts`, `env.validation.spec.ts` | yes | |
| Docs and descriptions (J-5): `config/AGENTS.md`, `docs/sp-view/README.md`, `reporting-integration.md`, both model files | yes | |

There are no files outside the design list except the spec's own docs and `baseline/`.

## 5. Build Integrity (re-run on HEAD `57e47513`, 2026-12-11)

| Command | Result | Pass rule | Level |
|---|---|---|---|
| `server: pnpm run build` | exit 0 | green | PASS |
| `server: pnpm run lint` (oxlint type-aware) | exit 0 | green | PASS |
| `server: npx tsc --noEmit -p tsconfig.json` | exit 2, **29 errors**. Their file + error-code set is **identical** to the 29 pre-existing entries of `baseline/tsc-before-t2.txt` (diff empty after removing T-1's 5) | only the 29 pre-existing | PASS |
| `server: pnpm test` | **6 failed / 5088 passed / 9 skipped** (5103). Failures: `ai-contract.spec.ts` ×1, `no-qa-tokens.spec.ts` ×5 | only those 6 | PASS |
| `server: vitest e2e` (`assessment-view`, `sp-view`, `admin-config-cycles`) | **3 files, 159/159 passed** | green | PASS |
| `client: ng test` (cycles-api + `pages/workspace/cycle/**`) | **15 files, 232/232 passed** | green | PASS |
| `client: ng build` | exit 0. Two warnings, both pre-existing (initial bundle 677.99 kB vs 500 kB, `qa-tokens.css` 4.16 kB vs 4 kB) | two known warnings | PASS |

These numbers match `execution.md` T-3 (5088 passed, tsc 29) and T-4 (15 / 232).

## 6. Requirement Coverage (scenario and clause)

| # | Clause (quoted) | Owner | Evidence | Level |
|---|---|---|---|---|
| 1 | FR-1 Package 28866: "THEN `header.reportingUrl` is `https://reporting.cgiar.org/ipsr/detail/28866/general-information?phase=9`" | T-1 / T-3 | `assessment.service.spec.ts` red → green. Builder `reporting-link.spec.ts:88`. e2e `assessment-view.e2e-spec.ts:159` | PASS |
| 2 | FR-1 Package 28866 live in **PROD** (P-10, Success Criteria) | T-5 step 5 | qatest proved the route (Santi: "Ya funciona el open in reporting los IPSR"). PROD click is owed | **BLOCKED** |
| 3 | FR-1 "BUT it must NOT be `…/result/result-detail/28866/general-information?phase=8`" | T-1, T-3 F-1 | Full-string `toBe`. T-3 falsifier 1 observed red | PASS |
| 4 | FR-1 SP view: "THEN its `reportingUrl` equals the review page's link" | T-1, T-3 | `sp-view.service.spec.ts:178` red → green, same literal. e2e `sp-view.e2e-spec.ts` package case. Both callers pass the same five fields (DD-1) | PASS |
| 5 | FR-1 No IPSR phase: "THEN it is the IPSR address without `phase=`" | T-3 | `reporting-link.spec.ts:132` | PASS |
| 6 | FR-1 No IPSR phase: "BUT it must NOT borrow the PRMS phase" | T-3 F-2 | The same case uses a full-string assertion. Falsifier 2 (`ipsrPhaseId ?? phaseId`) observed red | PASS |
| 7 | FR-1 Template unset: "THEN it is today's link (result template + PRMS phase)" | T-3 F-3 | `reporting-link.spec.ts:138`. Falsifier 3 observed red. Code: `ipsr` is true only when `templates.ipsr !== undefined` | PASS |
| 8 | FR-1 Template unset: "AND IT MUST still be `null` when the result template is unset too" | T-3 | `reporting-link.spec.ts:146` | PASS |
| 9 | FR-2: "THEN it is `…/result/result-detail/<code>/general-information?phase=8`" | T-1, T-3 | `it.each` over `knowledge_product`, `innovation_development`, `policy_change` (`:102`). e2e KP case in both suites. qatest KP click | PASS |
| 10 | FR-2: "BUT it must NOT use the IPSR template or the IPSR phase" | T-1, T-3 | Both templates and both phases are set in the `it.each`. `:160` gives null for another type with only the IPSR template | PASS |
| 11 | FR-3 Set and read: "THEN the cycle reads back `reportingIpsrPhaseId: 9`, and the next package link uses it" | T-2, T-3, T-5 | e2e `admin-config-cycles.e2e-spec.ts:748+` (`phasesOf` via fresh `GET /cycles`). Link verified on qatest | PASS |
| 12 | FR-3: "AND IT MUST accept only a whole number 1 to 4294967295, or `null` to clear" | T-2 (server), T-4 (client input) | e2e 400 for `0`, `-1`, `1.5`, `"9"`, `4294967296`, missing field. DTO `@ValidateIf/@IsInt/@Min(1)/@Max(UNSIGNED_INT_MAX)`. T-2 falsifier 2 observed red. Client strips non-digits like the PRMS twin | PASS |
| 13 | FR-3: "BUT it must NOT change the PRMS phase or anything else on the cycle" | T-2 F-1 | e2e asserts `{ prms: 36, ipsr: 9 }` after writes. Falsifier 1 observed red (19 failed). qatest step 3 | PASS |
| 14 | FR-3 Not an Admin: "the request is refused exactly as the PRMS phase endpoint refuses it today" | T-2 | e2e 403 `AUTH_PERMISSION_DENIED` per role, stored value unchanged. The class-level guard is inherited | PASS |
| 15 | FR-3 Cycle screen: "a 'PRMS IPSR phase' field sits beside it, with the same input rules, and saves the same way" | T-4 | `cycle-view.spec.ts` (PUT body + shown value; Disqualifier met). Santi checked desktop and 390 px | PASS |
| 16 | NFR-1: env optional, validated like the result template, listed in `.env.example` and `infrastructure.md` | T-3 F-4 | `env.validation.ts` block. `env.validation.spec.ts` invalid cases. Falsifier 4 observed red. Both docs list it | PASS |
| 17 | NFR-1 in PROD: `SP_REPORTING_IPSR_RESULT_URL` set by Cris | T-5 step 5 | TEST is set. PROD is owed | **BLOCKED** |
| 18 | NFR-2: "One migration (0020): one nullable column … rollback script drops it" | T-2, T-5 | SQL is one `ALTER … ADD … int unsigned`, journal idx 20, down script present. Ran on TEST MySQL (Yeck) | PASS |
| 19 | NFR-3: additive contract, `reportingUrl` keeps its type | T-2, T-3 | OpenAPI pin updated. `string \| null` unchanged. New field only | PASS |

*(19 rows: 17 PASS, 2 BLOCKED. The tally counts NFR-1 in rows 16/17 as one PASS plus one BLOCKED, giving 16 PASS. Row 1 and row 2 are the same scenario split into its automated and live halves.)*

## 7. Linting & Code Quality

**Lint:** oxlint `--type-aware` clean (§ 5).

**4R advisory (this audit):**

| R | Finding | Level |
|---|---|---|
| Reliability | The builder is pure, and the branch condition (`resultTypeKey === 'innovation_package' && templates.ipsr !== undefined`) matches design § 3 row for row. The config turns `''` into `undefined` (`\|\| undefined`), so an empty env var falls back safely | info |
| Resilience | **No stub-driver test pins the SQL of `DrizzleCyclesStore.setReportingIpsrPhase`.** The PRMS twin has one (`cycles.unit-of-work.spec.ts:126-151`). A wrong column would only show on MySQL. Mitigated: qatest step 3 confirmed the right column. This is carried from T-2 and still open | **WARN (W-1)** |
| Risk | `no-qa-tokens.spec.ts` fails before this spec (5 cases, including "scans the real source tree"), so its config-file pin is blind on this machine. This audit checked by hand that the new variable is read only in `sp-access.config.ts` and is not a secret. The suite itself needs a separate fix | **WARN (W-2)** |
| Readability | Client and server code follow the conventions: signals, `@if`, `hlmBtn qaBtn [loading]`, tokens only, `@akili-spec` tags, English | info |

**Carried forward from `execution.md` (ADVISORY, not gating):**

| From | Advisory | Status now |
|---|---|---|
| T-1 | `Object.assign(world.timelines[0]!, …)` could be direct writes. Extra blank line in `sp-view.service.spec.ts`. SP case builds the service directly | open, cosmetic |
| T-2 | No SQL pin for `setReportingIpsrPhase` | open → W-1 |
| T-2 | `admin-config/AGENTS.md:15` "the ten logged writes" | open → § 10 W-9 |
| T-2 | `draftRow` reformatted over 13 lines | open, cosmetic |
| T-2 | 404 e2e does not assert nothing was written (the service spec covers it) | open, accepted |
| T-2 | `database/AGENTS.md:25` lacks `reporting_ipsr_phase_id` / 0020 | open → § 10 W-10 |
| T-2 | Down-script wording "Nothing else reads it" | open, cosmetic |
| T-2 | Reads between deploy and migrate | **closed**: Yeck reported `/cycles` and every timeline answering 200 after 0020 on TEST |
| T-3 | JSDoc in `reporting-link.ts` sits above `interface ReportingUrlInput`, not above the function | open, cosmetic |
| T-3 | Bare `'innovation_package'` literal in the builder | open, cosmetic |
| T-3 | P-10 unverified | **TEST settled** (qatest). PROD is § 6 row 2 |
| T-3 | Missing blank line after `it.each` | open, cosmetic |
| T-4 | Client accepts `0` and values over 4294967295 (server answers 400, shown as a field error, same as the twin) | open, accepted (change both fields together) |
| T-4 | ~45 lines duplicate the PRMS phase block (a shared component would remove that) | open, out of scope |

## 8. Design Conformance

| Check | Finding | Level |
|---|---|---|
| Code vs design § 3–§ 8 | Options-object signature as J-S-5 says, with the 6 positional spec calls migrated. `phase=` rule unchanged (`#` case tested for IPSR, `:172`). Separate endpoint (DD-4). New audit action (J-2). One select line plus record plus mapping (DD-6). Config property required as `string \| undefined` (A2-1). Label and helper text word for word with § 8 | PASS |
| Budget (design § 12) | ~520 LOC planned vs **~1380** in `execution.md`. Audit count: 1345+/59− without snapshot and docs, consistent. Tripwire stops after T-2 and after T-3/T-4 were raised and **approved by Santi** (not auto-approved). Production code stayed small (builder ~48, callers ~43, client ~115). The overrun is tests: the endpoint e2e mirrors the twin's 400/403/404 matrix, and `cycle-view.spec.ts` has 167 lines. This repeats Active Lesson **KZ-auth--user-management--core-2** (test budget sized flat, not from the gates). Kaizen input for `/akili-archive` | **WARN (W-3, accepted)** |
| Doc status | `design.md` Document Control still says **"Draft — Phase 2"**, but judgment day approved it (round 2) and tasks were built on it | **WARN (W-4)** |
| `tasks.md` Base | Says `120f1a36`, a spec commit on this branch that is **not** on `origin/staging`. The real merge-base was `906b7ce6` (execution "T-2 pre-start") | **WARN (W-5)** |
| Staging merge record | `origin/staging` has `bb08f31b` (merge of this branch, 11:34 today). `execution.md` does not record that merge or Yeck's OK, which `CLAUDE.md` § 2 requires | **WARN (W-6)** |
| F-064 repeat conflict | `origin/dev:assessment.store.ts` carries both `reportingIpsrPhaseId` (`:129/:777/:913`) and F-064's `previousSnapshotSk` (`:151/:780/:915`). `origin/staging` now has only `reportingIpsrPhaseId`. **When F-064 reaches `staging`**, the same three-spot conflict (record, select, mapping) will come back. Resolve it by keeping both fields, as Yeck did in `100ef129` | **WARN (W-7)** |
| UI design gate (light review vs `docs/ux-ui/design.md`) | The field is a one-for-one clone of the PRMS phase field. It uses `qa-tokens` variables only (no hex), `hlmBtn qaBtn` with `[loading]` on Save (§ 8 and the loading rule), a visible label with `for`/`id`, `role="alert"` errors, `aria-invalid`, `aria-live` value, focus returned to Edit on cancel, and `max-sm:w-full` responsive classes. Santi confirmed desktop and 390 px. Impeccable detector rows: **Unevaluated** (engine not run; no browser in this audit). Not marked N/A: it is a cloned field, but it is still new rendered UI. The `aria-describedby` link to the helper text is missing, and the twin lacks it too | **WARN (W-8, by rule)** |

**Cross-document figure check:**

| Figure | requirements | design | tasks | execution | Audit | Match |
|---|---|---|---|---|---|---|
| Tasks | — | 5 | 5 | 5 | 5 | yes |
| LOC budget | — | ~520 | ~520 | ~520 → actual ~1380 | 1345+ (no snapshot/docs) | yes (overrun recorded) |
| P-8 consumer files | — | 43 | 43 | — | not re-run (history) | yes (J-1 fixed 44 → 43) |
| Builder positional call sites | — | 6 | 6 | — | — | yes (A2-2) |
| tsc baseline | — | — | 34 = 5 + 29 | 34 → 29 | 29, same set | yes |
| Unit baseline | — | — | 12 = 6 + 6 | 12 → 6 | 6, same names | yes |
| Unit passed (T-3) | — | — | — | 5088 | 5088 | yes |
| Client tests (T-4) | — | — | — | 15 / 232 | 15 / 232 | yes |
| SQL file count pin | — | 20 → 21 | 21 | — | 0000–0020 | yes |
| Phase range | 1–4294967295 | 1–4294967295 | same | 400 at `4294967296` | DTO `UNSIGNED_INT_MAX` | yes |
| Requirement index | "Tasks: Phase 3" (not T-ids) | — | coverage table by T-id | — | — | info only |

## 9. Test Evidence Summary

| Evidence | Where | Level |
|---|---|---|
| Behavioural red before the fix (2 service-level URL assertions, quoted verbatim) | `execution.md` T-1 | PASS |
| Falsifiers observed red and reverted: T-2 ×4, T-3 ×4, T-4 ×2 | `execution.md` | |
| Disqualifiers respected (no `TypeError` reds counted; PRMS-unchanged e2e reads both phases; view test asserts PUT body and shown value) | `execution.md`, spec files | |
| Re-run on HEAD by this audit | § 5 | |
| HITL on qatest (steps 1–4) | `execution.md` "T-5 qatest walk" | |
| MySQL 0020 | TEST only (no local DB, org rule) | covered by the T-5 walk |

## 10. Agent Guide / Constitution Impact

| Guide | Finding | Level |
|---|---|---|
| `server/src/config/AGENTS.md` | Updated: file row and env table list `SP_REPORTING_IPSR_RESULT_URL` | ok |
| `server/src/admin-config/AGENTS.md` | Updated: 5 routes, new action in the NFR-7 list, idempotency paragraph. **But `:15` still says "`AdminConfigAction` (the ten logged writes)"**, and the union now has eleven | **WARN (W-9)** |
| `server/src/database/AGENTS.md` | `:25` documents `reporting_phase_id` / `0017` and its down script. **It does not mention `reporting_ipsr_phase_id` / `0020_cycle_reporting_ipsr_phase.sql` / its down script** | **WARN (W-10)** |
| `docs/infrastructure.md`, `docs/sp-view/*` | Updated | ok |
| `docs/trd/trd.md`, `docs/prd.md`, `docs/ux-ui/design.md` | No baseline change needed (a bug fix in an existing link; one cloned admin field) | ok |
| Agent personas | `execution.md` records `akili doctor --agents` drift (leader and reviewer personas outdated), not fixed on this branch | info |

## 11. Remediation

| ID | Action | Owner | When |
|---|---|---|---|
| B-1 | After `staging → main`: Cris sets `SP_REPORTING_IPSR_RESULT_URL` in PROD. Admin sets IPSR phase 9. Click package 28866 → `…/ipsr/detail/28866/general-information?phase=9`. Record it in `execution.md`. F-063 → *Fixed* | Santi, Cris (Yeck OK) | before `/akili-archive` |
| W-9, W-10 | `admin-config/AGENTS.md:15` → "eleven logged writes". `database/AGENTS.md:25` → add `reporting_ipsr_phase_id` (0020, additive, down script) | archive step | `/akili-archive` |
| W-4, W-5, W-6 | `design.md` status → Approved. `tasks.md` Base → `906b7ce6` (or note "spec base"). Record the staging merge `bb08f31b` and Yeck's OK in `execution.md` | Leader | `/akili-archive` |
| W-7 | When F-064 goes to `staging`, keep both `reportingIpsrPhaseId` and `previousSnapshotSk` in `assessment.store.ts` (record, select, mapping) | Yeck | F-064 merge |
| W-1 | Optional: add a stub-driver SQL pin for `setReportingIpsrPhase`, like the PRMS twin | backlog | — |
| W-2 | Separate fix: `no-qa-tokens.spec.ts` (and `ai-contract.spec.ts`) fail before this spec | backlog | — |
| W-3 | Kaizen: test budget undersized again (KZ-auth--user-management--core-2) | `/akili-archive` Kaizen | — |

## 12. Archive Readiness

| Gate | State |
|---|---|
| All code tasks `[x]` with evidence | yes |
| Build and test gates green under the pass rules | yes (re-run on HEAD) |
| Every clause owned and evidenced | yes, except the PROD clause (§ 6 rows 2, 17) |
| HITL T-5 complete | **no**: step 5 (PROD) owed |
| No FAIL | yes |

**Not archive-ready: BLOCKED on T-5 step 5 (PROD).** Run `/akili-archive bugfix/open-in-reporting-ipsr` once the PROD click on 28866 is recorded in `execution.md`, and fix W-4, W-5, W-6, W-9 and W-10 in that step.
