# "Open in Reporting" opens Innovation Packages on their IPSR page — Execution Log

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/open-in-reporting-ipsr` |
| Branch | `fix/open-in-reporting-ipsr` |
| Approval Mode | gated |
| Leader | Claude Opus 5.5 (session as Santi, `66971253+SantiagoSC1999@users.noreply.github.com`) |
| Implementer / Reviewer | `akili-implementer` (sonnet, T2) / `akili-reviewer` (opus, T3) wrappers |
| Persona drift at start | `akili doctor --agents` (v2.47.0): implementer current; leader `primary-instructions`, `test-harness` and reviewer `audit-checklist` outdated (matched 2.30–2.32). Not fixed on this spec branch (Shared-File Write Discipline); reported to the user |
| Started | 2026-12-11 |

## 2. Task Execution History

### T-1: Regression tests for the package link (red first) — PASS

- **Date:** 2026-12-11
- **Attempts:** 1
- **Skills:** nestjs-testing, tdd (as listed). **Effort:** medium.
- **Attempt 1**
  - files changed: `server/src/assessment/reporting-link.spec.ts`, `server/src/assessment/assessment.service.spec.ts`, `server/src/assessment/sp-view/sp-view.service.spec.ts`, `server/test/support/in-memory-assessment.ts` (146 insertions, 2 deletions)
  - Implementer verification: `cd server && npx vitest run src/assessment/reporting-link.spec.ts src/assessment/assessment.service.spec.ts src/assessment/sp-view/sp-view.service.spec.ts` → 3 files failed, 6 failed / 63 passed (69). All 63 pre-existing cases green; the 6 failures are the new cases.
  - evidence re-run (Leader inline): **VERIFIED** — same command, same 6 failed / 63 passed, same failing names and lines.
  - Reviewer: **PASS** — tests cover the package/IPSR case and the three FR-2 types with both templates and both phases set; service fixtures use `resultTypeKey: 'innovation_package'`; pre-existing cases untouched; the `in-memory-assessment.ts` edit is a test double listed in design § 4 and is needed for T-3 to go green honestly.
  - runtime events: none
- **spawns:** implementer 22 calls, 109435 tokens, ended complete; reviewer not reported by host, ended complete
- **Observed red (Falsifier / Red run — the behavioral evidence):**

  Assessment service, "opens an innovation package on the IPSR link with the IPSR phase, not the result-detail link":
  ```
  AssertionError: expected 'https://reporting.cgiar.org/result/re…' to be 'https://reporting.cgiar.org/ipsr/deta…' // Object.is equality
  Expected: "https://reporting.cgiar.org/ipsr/detail/28866/general-information?phase=9"
  Received: "https://reporting.cgiar.org/result/result-detail/28866/general-information?phase=8"
   ❯ src/assessment/assessment.service.spec.ts:324:38
  ```

  SP view, "is the IPSR link with the IPSR phase, not the result-detail link":
  ```
  AssertionError: expected 'https://reporting.cgiar.org/result/re…' to be 'https://reporting.cgiar.org/ipsr/deta…' // Object.is equality
  Expected: "https://reporting.cgiar.org/ipsr/detail/28866/general-information?phase=9"
  Received: "https://reporting.cgiar.org/result/result-detail/28866/general-information?phase=8"
   ❯ src/assessment/sp-view/sp-view.service.spec.ts:178:31
  ```

  Builder level (4 cases): `TypeError: template.split is not a function` at `reporting-link.ts:21` — excluded by the Disqualifier (not a red on behavior); they become meaningful once the options signature exists.
- **Requirements covered:** FR-1 "Package 28866" (red), FR-1 "SP view gives the same link" (red, both services against one exact string), FR-2 (builder level).
- **Decisions made:**
  - Leader narrowed scope item 3: the Implementer did not commit; the Leader commits after PASS.
  - Builder call shape used by the tests: `reportingUrlFor({ templates: { result, ipsr }, resultCode, resultTypeKey, phaseId, ipsrPhaseId })` — `templates` key inferred from design § 3 "Builder signature (J-S-5)"; T-3 implements this shape (or renames the key in the spec).
  - `server/test/support/in-memory-assessment.ts`: `FakeTimeline.reportingIpsrPhaseId` (optional) and the fake `membershipFor` forwarding it are **done in T-1** — T-2 skips that item of its § 4 list.
- **Issues encountered:** none blocking. Expected gap: `npx tsc --noEmit -p tsconfig.json` reports type errors in the new cases (options signature, `reportingIpsrResultUrl`, `reportingIpsrPhaseId` do not exist yet) until T-2/T-3 land — red-first by design, not a regression. Do not push the T-1 commit to `dev` alone.
- **ADVISORY (Reviewer, non-gating):**
  - RELIABILITY: tsc gap above — record it, keep T-1 off `dev` alone.
  - READABILITY: `assessment.service.spec.ts` uses `Object.assign(world.timelines[0]!, {…})`; direct field writes now type-check.
  - READABILITY: extra trailing blank line at the end of `sp-view.service.spec.ts`.
  - RISK: the SP-view case builds the service directly instead of extending `serviceWith`; reuse it in T-3 if `serviceWith` gains an IPSR template.
- **Final verification:** red as required (2 service-level behavioral reds quoted above), 63 pre-existing green.
- **Running totals vs budget (design § 12):** tasks 1/5 · LOC ~146/~520 · review rounds 1/5–6 — within budget.

### T-2 pre-start (Leader, 2026-12-11)

- **Spec tension resolved (amendment approved by Santi, 2026-12-11, "sí, agrega esa línea a T-2"):** T-2's Verification demanded `tsc --noEmit` and `pnpm test` green, but T-1's red-first cases stay red until T-3 and `tsc` already reports errors outside this spec. `tasks.md` T-2 gains a **Pass rule**: nothing new beyond the baseline captured at `7476fc61`, stored in `baseline/tsc-before-t2.txt` (34 errors: 5 from T-1 — `assessment.service.spec.ts:159`, `reporting-link.spec.ts:81,97`, `sp-view.service.spec.ts:22,140`; 29 pre-existing) and `baseline/unit-before-t2.txt` (`pnpm test`: 12 failed / 5068 passed / 9 skipped; 6 from T-1, 6 pre-existing in `ai-contract.spec.ts` (1) and `no-qa-tokens.spec.ts` (5)). Requirement meaning unchanged.
- **Scope step 1 (P-12):** `git fetch origin`; `origin/staging` = `906b7ce6` = this branch's base — nothing new. F-064's store change (Yeck, `a6b03a3e`, `MembershipRecord` + `prevT` JOIN in `assessment.store.ts`) is on `origin/dev` only, not on `staging`. Expected: a small conflict in `MembershipRecord` / membership select when this branch reaches `dev`. Asking Yeck directly is Santi's (human) action — still owed, along with the "warn Yeck before pushing" note (design R-2). Migrations: `origin/staging` and `origin/dev` both end at `0019` → 0020 free (P-7 holds).

### T-2: IPSR phase per cycle — column, migration 0020, endpoint, audit, membership read — PASS

- **Date:** 2026-12-11
- **Attempts:** 1
- **Skills:** nestjs-data, nestjs-feature, nestjs-testing (as listed). **Effort:** high (raised from the `medium` default: migration + endpoint + shared select + ~20 fixture/pin sites; the risk is a missed site).
- **Attempt 1**
  - files changed (25 modified + 4 new, 565 insertions / 17 deletions excl. snapshot): `server/drizzle/0020_cycle_reporting_ipsr_phase.sql` (new), `server/drizzle/meta/0020_snapshot.json` (new, generated), `server/drizzle/meta/_journal.json`, `server/drizzle/rollback/0020_cycle_reporting_ipsr_phase.down.sql` (new), `server/src/database/drizzle/schema/cycles.ts`, `schema/schema.spec.ts`, `server/src/admin-config/admin-config.context.ts`, `server/src/admin-config/AGENTS.md`, `cycles/cycles.store.ts`, `cycles/cycles.service.ts`, `cycles/cycles.service.spec.ts`, `cycles/cycles.controller.ts`, `cycles/cycle-view.ts`, `cycles/models/cycle.model.ts`, `cycles/dto/update-cycle-reporting-ipsr-phase.dto.ts` (new), `cycles/cycles.unit-of-work.spec.ts`, `field-config/field-config.service.spec.ts`, `field-config/field-config.unit-of-work.spec.ts`, `timelines/timeline-loads.spec.ts`, `timelines/timelines.unit-of-work.spec.ts`, `server/src/assessment/assessment.store.ts` (record `:127`, select ~`:731`, mapping ~`:862`), `server/src/ingestion/load-runner.spec.ts`, `loads.service.spec.ts`, `loads.unit-of-work.spec.ts`, `server/test/admin-config-cycles.e2e-spec.ts`, `test/ingestion-reporting-state.e2e-spec.ts`, `test/support/in-memory-admin-config.ts`, `test/support/ingestion-app.ts`, `test/support/real-load-writer.ts`
  - generated drizzle output (`pnpm db:generate --name cycle_reporting_ipsr_phase`, no `--custom`): ``ALTER TABLE `cycles` ADD `reporting_ipsr_phase_id` int unsigned;`` · journal idx 20, `when` 1796994413304 (> 0019's 1796836157029) · snapshot `prevId` = 0019 `id`
  - Implementer verification: `pnpm run build` pass · `pnpm run lint` pass · `npx tsc --noEmit -p tsconfig.json` 34 errors, same file/code set as baseline (line shifts +1 in `load-runner.spec.ts`, `loads.service.spec.ts`, `loads.unit-of-work.spec.ts` from one inserted line each) · `pnpm test` 12 failed (exactly the baseline) / 5074 passed / 9 skipped · `pnpm run test:e2e` (3 named suites; full run 52 files / 1588 passed)
  - evidence re-run (Leader inline): **VERIFIED** — build 0, lint 0, tsc file/code set identical to baseline (`diff` empty, 34), `pnpm test` failure names identical to `baseline/unit-before-t2.txt` (12 failed / 5074 passed), e2e 52 files / 1588 passed.
  - Reviewer: parallel lens mode (migration). **PASS** (reliability + risk: migration additive and correctly numbered, journal/snapshot consistent, rollback states code-first order, membership select gains one field only, endpoint mirrors reporting-phase rules, contract additive, every § 4 literal covered) · **PASS** (readability + resilience: endpoint/DTO/service copy the exemplar; Disqualifier met — the PRMS-unchanged e2e reads both phases via a fresh `GET /cycles`; 400/403/404/audit cases complete; all English).
  - runtime events: none
- **spawns:** implementer 57 calls, 178929 tokens, ended complete; reviewer (risk) not reported by host, ended complete; reviewer (resilience) 13 calls, 63253 tokens, ended complete
- **Falsifiers observed red, then reverted (Implementer, verbatim excerpts):**
  1. Service writes `reportingPhaseId` (`cycles.setReportingPhase(target.id, reportingIpsrPhaseId)`) → `Tests 19 failed | 100 passed (119)`; e.g. `writing the PRMS phase does not touch the IPSR phase — AssertionError: expected { prms: 36, ipsr: null } to deeply equal { prms: 36, ipsr: 9 }`; `refuses an extra key … — expected { prms: 9, ipsr: null } to deeply equal { prms: 36, ipsr: 9 }`.
  2. `@IsInt`/`@Min`/`@Max` dropped from the DTO → `Tests 6 failed | 113 passed (119)`: refuses 0, -1, 1.5, "9", 4294967296, missing field — `AssertionError: expected 200 to be 400 // Object.is equality`.
  3. Old action key logged → `Tests 2 failed | 61 passed (63)`: `- "action": "cycle_reporting_ipsr_phase_update", + "action": "cycle_reporting_phase_update"`.
  4. `reportingIpsrPhaseId` removed from the `Cycle` literal in `load-runner.spec.ts` → tsc 34 → 35: `src/ingestion/load-runner.spec.ts(73,3): error TS2741: Property 'reportingIpsrPhaseId' is missing in type …`; `npx vitest run src/ingestion/load-runner.spec.ts` stayed green (63 passed).
- **Requirements covered:** FR-3 "Set and read" (incl. AND IT MUST range/null, BUT must NOT change the PRMS phase), FR-3 "Not an Admin", NFR-2 (files; MySQL at T-5), NFR-3.
- **Decisions made:** scope step 1 done by the Leader (see "T-2 pre-start"); `in-memory-assessment.ts` left as T-1 made it (optional field suffices for tsc); effort raised to high (reason above).
- **Not Done / Assumptions (Implementer, verbatim gist):** asking/warning Yeck is a human action (lines `assessment.store.ts` 127, ~731, ~862); MySQL behavior of 0020 evidenced only at T-5. Neither is owed implementation work → no continuation.
- **Issues encountered:** one transient 13th unit failure mid-run (positional summary row in `cycles.unit-of-work.spec.ts` "span stays in days") fixed before report. `prettier --write` dropped CRLFs in one file; restored.
- **ADVISORY (non-gating, recorded only):**
  - RESILIENCE: no stub-driver test pins the SQL of `DrizzleCyclesStore.setReportingIpsrPhase` (the PRMS twin has `cycles.unit-of-work.spec.ts:126-151`); a wrong column in the real store would only surface at T-5 on qatest. **Check this explicitly in the T-5 walk** (set IPSR phase, confirm PRMS phase unchanged — already step 3).
  - READABILITY: `server/src/admin-config/AGENTS.md:15` still says "the ten logged writes" (now eleven).
  - READABILITY: `cycles.unit-of-work.spec.ts` `draftRow` reformatted over 13 lines beside the one-line `activeRow`.
  - RESILIENCE: the 404 e2e does not assert nothing was written (service spec covers it).
  - RISK: `server/src/database/AGENTS.md:25` documents `reporting_phase_id`/0017 but not `reporting_ipsr_phase_id`/0020.
  - RISK: down-script wording "Nothing else reads it" vs. the code-first warning — read as "no other data depends on it".
  - RELIABILITY: at T-5, confirm `/assessment` and `/sp-view` reads do not fail between deploy and migration.
- **Final verification:** green under the amended Pass rule.
- **Running totals vs budget (design § 12):** tasks 2/5 · LOC ~711 (146 + 565, incl. tests/fixtures; snapshot excluded) / ~520 · review rounds 2 verdict rounds (T-2 ran 2 parallel lens Reviewers in one round) / 5–6. **LOC over the ~520 budget** — see the gate note.

### Budget tripwire after T-2 (Leader, 2026-12-11)

- Running LOC ~711 vs budget ~520 (design § 12); cause: T-2 tests (~500 lines — endpoint e2e mirrors every 400/403/404 case of the PRMS-phase twin) — the budget under-sized tests. Projected close ~1000.
- **Stop raised to Santi; decision: continue to T-3** (Santi, 2026-12-11, "sí, sigue con T-3"). Not auto-approved.

### T-3 pre-start (Leader, 2026-12-11)

- **Execute-time spec edit:** `tasks.md#T-3` Verification gains the same baseline Pass rule as T-2 (Santi's 2026-12-11 approval, same meaning): `tsc` and `pnpm test` show nothing beyond the **pre-existing** entries of the baseline — T-1's 5 tsc errors and 6 unit reds must now be gone (29 tsc errors / 6 unit failures remain, all pre-existing).

### Resume note (Leader, 2026-12-11, new session)

- The session that wrote "T-3 pre-start" ended without a T-3 or T-4 entry. The working tree holds uncommitted work matching **T-3** (server/docs: `reporting-link.ts/.spec.ts`, `assessment.service.ts`, `sp-view.service.ts/.spec.ts`, `sp-access.config.ts`, `env.validation.ts/.spec.ts`, `.env.example`, `vitest.config.e2e.ts`, `assessment-app.ts`, `assessment-view.e2e-spec.ts`, both model files, `config/AGENTS.md`, `docs/infrastructure.md`, `docs/sp-view/*`) and **T-4** (client: `cycles-api*`, `cycles.models.ts`, `cycle-store*`, `cycle-view*`) — 26 files, 541+/40-. No worker context survives.
- Treated as a runtime event (session death, no surviving context) → Implementer ladder **rung 4**: a fresh worker per task audits the partial diff and continues. T-3 and T-4 are independent (server vs client) → run in parallel (width 2). Attempt counters unchanged (attempt 1 each).
- `docs/specs/changes/reopen-step-one/` (untracked) belongs to another spec — unattributed to this one, not touched.
- `akili doctor --agents` could not run this session (`node` not on the Bash PATH); drift as recorded in Document Control.

### T-4: "PRMS IPSR phase" field on the Cycle screen (client) — Reviewer PASS · open: human check (task stays [~])

- **Date:** 2026-12-11
- **Attempts:** 1 (rung-4 resume of a partial diff left by the previous session)
- **Skills:** angular-developer, tailwind-design-system (as listed). **Effort:** medium.
- **Attempt 1**
  - files changed (client only, 8 files, 316 insertions, line endings preserved): `client/src/app/core/api/cycles.models.ts`, `cycles-api.ts`, `cycles-api.spec.ts`, `client/src/app/pages/workspace/cycle/cycle-store.ts`, `cycle-store.spec.ts`, `cycle-view.ts`, `cycle-view.html`, `cycle-view.spec.ts`. The Implementer audited the partial diff, found it complete and correct, and kept it unchanged.
  - Implementer verification: `npx ng test --watch=false --include="src/app/core/api/cycles-api.spec.ts" --include="src/app/pages/workspace/cycle/**/*.spec.ts"` → Test Files 15 passed, Tests 232 passed, exit 0 · `npx ng build` exit 0 (warnings: initial bundle budget and `qa-tokens.css` 4.16 kB budget, both pre-existing, files untouched).
  - evidence re-run (Leader inline): **VERIFIED** — 15 files / 232 tests passed, exit 0; build exit 0, same two warnings.
  - Reviewer (checklist, medium): **PASS**. The field mirrors the PRMS phase field one-for-one; label, helper text (word for word with design § 8), ids and testids are its own. The Disqualifier is met (PUT body and shown value asserted). The optional `reportingIpsrPhaseId?: number | null` conforms (the exemplar is optional too; NFR-3 is additive; consumers read it with `?? null`).
  - runtime events: session death (previous session) ×1 → rung 4 (fresh worker audited the partial diff)
- **spawns:** implementer 12 calls, 105171 tokens, ended partial (Not Done/Assumptions, no owed code); reviewer not reported by host, ended complete
- **Falsifiers observed red, then reverted (Implementer, verbatim):**
  1. `setReportingIpsrPhase` → `/reporting-phase`: `Error: Expected one matching request for criteria "Match URL: https://api.test/api/v1/cycles/3/reporting-ipsr-phase", found none. Requests received are: PUT https://api.test/api/v1/cycles/3/reporting-phase.` (3/7 failed)
  2. IPSR value rendered from `store.reportingPhaseId()`: `AssertionError: expected '36' to contain '9'`, `AssertionError: expected '36' to contain '12'` (4/23 failed)
- **Not Done / Assumptions (Implementer, verbatim gist):** (a) the greenfield red could not be observed because the implementation was already in the tree; the falsifiers stand in for it. (b) The client blocks non-digits and empty input exactly like the PRMS field but does not range-check `0` or values above 4294967295; the server's 400 shows as a field error, matching the exemplar. (c) No browser was launched; the desktop and 390 px layout check is a human item for Santi.
- **Owed before [x] (task "Done when"):** the manual Cycle-screen check at desktop and 390 px (Santi). This needs an Admin login and a running API, and there is no local DB (qatest only), so it moves to the qatest walk unless Santi decides otherwise. Also owed: "Tell Yeck before the merge" (design § 8, human).
- **Requirements covered:** FR-3 "Cycle screen"; FR-3 AND IT MUST (same input rules as the PRMS field).
- **ADVISORY (non-gating):** RELIABILITY: the client accepts 0 and values above 4294967295 (server rejects them); if client range checks ever come, change both phase fields together. READABILITY: ~45 lines duplicate the PRMS phase block; a shared phase-field component would remove that (out of scope).

### T-3: Type-aware link builder, both callers, IPSR template config, docs — PASS

- **Date:** 2026-12-11
- **Attempts:** 1 (rung-4 resume of a partial diff left by the previous session)
- **Skills:** nestjs-feature, nestjs-testing, tdd (as listed). **Effort:** medium.
- **Attempt 1**
  - files changed (server + docs, 21 files, 309 insertions / 44 deletions): `server/src/assessment/reporting-link.ts`, `reporting-link.spec.ts`, `assessment.service.ts`, `models/assessment.model.ts`, `sp-view/sp-view.service.ts`, `sp-view/sp-view.service.spec.ts`, `sp-view/models/sp-view.model.ts`, `server/src/config/sp-access.config.ts`, `env.validation.ts`, `env.validation.spec.ts`, `config/AGENTS.md`, `server/.env.example`, `server/vitest.config.e2e.ts`, `server/test/support/assessment-app.ts`, `server/test/assessment-view.e2e-spec.ts`, `server/test/sp-view.e2e-spec.ts`, `docs/infrastructure.md`, `docs/sp-view/README.md`, `docs/sp-view/reporting-integration.md`. Implementer kept the partial diff, reverted a stray prettier reformat of `ownerOf` (`sp-view.service.ts`), fixed a comma in `config/AGENTS.md:17`, added the missing sp-view e2e cases, and fixed the assessment-view package e2e (ASSESSOR grant on `innovation_package` + field config copied from `policy_change`).
  - Implementer verification: build pass · lint 0 · tsc 29 (all pre-existing; T-1's 5 gone) · `pnpm test` 6 failed (baseline pre-existing) / 5088 passed / 9 skipped · e2e two named suites 40 passed.
  - evidence re-run (Leader inline): **VERIFIED** — build 0, lint 0; tsc 29, file+code set vs `baseline/tsc-before-t2.txt` gives no new entries; `pnpm test` 6 failed / 5088 passed / 9 skipped, failures = `ai-contract.spec.ts` ×1 + `no-qa-tokens.spec.ts` ×5 (baseline); `pnpm run test:e2e -- test/assessment-view.e2e-spec.ts test/sp-view.e2e-spec.ts` (the script runs every e2e file) → 52 files / 1592 passed.
  - Reviewer (checklist, medium): **PASS** — options-object builder matches § 3 signature and every table row; a non-package type with only the IPSR template set returns `null` (row 4, FR-2); Disqualifier met; both callers pass the same membership fields (DD-1); env var validated, listed and documented; NFR-3 holds (`string | null` unchanged); e2e fixtures reproduce production state, not a bypass.
  - runtime events: session death (previous session) ×1 → rung 4 (fresh worker audited the partial diff)
- **spawns:** implementer 60 calls, 163876 tokens, ended complete; reviewer 10 calls, 68768 tokens, ended complete
- **Falsifiers observed red, then reverted (Implementer, verbatim excerpts):**
  1. Type branch dropped → 4 red, e.g. `links an innovation package to the IPSR template with the IPSR phase: AssertionError: expected 'https://reporting.cgiar.org/result/re…' to be 'https://reporting.cgiar.org/ipsr/deta…' // Object.is equality`.
  2. `ipsrPhaseId ?? phaseId` → `adds no phase to a package link when the IPSR phase is null, and never the PRMS phase: AssertionError: expected 'https://reporting.cgiar.org/ipsr/deta…' to be 'https://reporting.cgiar.org/ipsr/deta…'` (full-string `toBe`; the `?phase=8` suffix differs).
  3. Package → `null` when IPSR template unset → `falls back to the result-detail link and the PRMS phase when the IPSR template is unset: AssertionError: expected null to be 'https://reporting.cgiar.org/result/re…'`.
  4. Env validation disabled → `rejects an invalid SP_REPORTING_IPSR_RESULT_URL (http://reporting.example.org/ipsr/{resultCode})` and `(https://reporting.example.org/ipsr/123)`: `AssertionError: expected [Function] to throw an error`.
- **Red run:** T-1's observed red (quoted under T-1) is now green.
- **Requirements covered:** FR-1 (all four scenarios), FR-2, NFR-1, NFR-3.
- **Decisions made:** none beyond the T-3 pre-start Pass rule edit (already recorded).
- **Assumptions (Implementer):** e2e reuse of `policy_change` field config for `innovation_package`; sp-view e2e flips `memberships[0].resultTypeKey` on the seeded result (per-test world, no leak).
- **ADVISORY (non-gating):** READABILITY: the JSDoc in `reporting-link.ts` sits above `interface ReportingUrlInput`, so tooling attaches it to the interface, not `reportingUrlFor`. READABILITY: bare `'innovation_package'` string in the builder. RISK: P-10 (live PRMS IPSR route + phase 9) still UNVERIFIED, settled only at T-5. READABILITY: missing blank line after `it.each(...)` in `reporting-link.spec.ts`.
- **Final verification:** green under the amended Pass rule.
- **Running totals vs budget (design § 12):** tasks 4/5 run (T-3 [x], T-4 [~] owed human check) · LOC ~1380 (T-1 146 + T-2 565 + T-3 353 + T-4 316, incl. tests) / ~520 budget, ~1000 projected at the T-2 tripwire · review rounds 4 / 5–6. **Over the projection Santi approved → budget tripwire stop** (see below).

### Budget tripwire after T-3/T-4 (Leader, 2026-12-11)

- LOC ~1380 vs ~520 budget and ~1000 projected at the T-2 stop. Cause: T-4 tests (~200 lines; `cycle-view.spec.ts` alone 167, mirrors every PRMS-field case) and T-3 e2e fixtures (grant + field config for `innovation_package`). Production code stayed small (builder ~48, callers ~43, client ~115). Remaining work is T-5 (HITL, no code). Stop raised to Santi — not auto-approved.
- **Decision (Santi, 2026-12-11, "Sí a ambas"):** continue past the budget to T-5; commit T-4 now. T-4 stays `[~]` until Santi checks the Cycle screen (desktop + 390 px) on qatest during the T-5 walk, then it is marked `[x]`. Yeck to be told before the merge (human action, still owed). Not auto-approved.

### Merge to dev (Leader, 2026-12-11)

- Branch pushed to `origin/fix/open-in-reporting-ipsr`. `git merge --no-ff` into `dev` conflicted in `server/src/assessment/assessment.store.ts` (expected: F-064 membership fields, design R-2) and 4 files under `client/src/app/pages/workspace/review/` (not this spec: F-028 reached `dev` by cherry-pick and `staging` by merge). Aborted twice, nothing pushed to `dev`.
- Yeck (Slack, 2026-12-11 09:29) takes the merge: he merges the F-028 branch into `dev` first, then this one, keeping `reportingIpsrPhaseId` beside the F-064 field. He will report when it is on `dev`. Cris has set `SP_REPORTING_IPSR_RESULT_URL` on TEST (Santi, 2026-12-11).

### T-5 qatest walk — partial (Santi, 2026-12-11)

- `origin/dev` holds the fix (`100ef129`, Yeck's merge; `assessment.store.ts` carries both `reportingIpsrPhaseId` and F-064's `previousSnapshotSk`). Yeck: 0020 ran on TEST, `/cycles` and all timelines 200, Cycle shows "PRMS IPSR phase". Cris set `SP_REPORTING_IPSR_RESULT_URL` on TEST.
- Santi (2026-12-11): "Ya funciona el open in reporting los IPSR" — packages open on their IPSR page in qatest (step 4, package half; settles P-10 on TEST).
- Still to confirm for T-4 [x] / T-5: PRMS phase unchanged after the IPSR write (step 3), KP link unchanged (step 4), SP-view link, Cycle screen at desktop + 390 px (T-4). Step 5 (PROD 28866, phase 9) after `staging → main`.
- **Confirmed (Santi, 2026-12-11, "sí a todo"):** PRMS phase unchanged after the IPSR write (step 3); KP link unchanged and SP-view package link correct (step 4); Cycle screen fine at desktop and 390 px. T-5 steps 1–4 **pass on qatest**. Step 5 (PROD: IPSR phase 9, package 28866 → `…/ipsr/detail/28866/general-information?phase=9`, then F-063 → *Fixed* in the Excel) is still owed after `staging → main`, with Yeck's OK and Cris setting the variable in PROD.

### T-4 closure (Leader, 2026-12-11)

- The owed human check is done (above): Cycle screen at desktop and 390 px, value saved and shown, PRMS phase untouched. Yeck knew before the merge (he merged it, Slack 09:59). Reviewer PASS stands (T-4 entry). **T-4 → [x].**

### Merge to staging (Leader, 2026-12-11)

- Yeck's OK relayed by Santi ("ya tengo el ok de Yeck"). `origin/staging` was still `906b7ce6` (this branch's base), so `git merge --no-ff origin/fix/open-in-reporting-ipsr` was clean (no F-064 on staging → no `assessment.store.ts` conflict). Pushed: `906b7ce6..bb08f31b` (`🔀 merge(review-page): merge fix/open-in-reporting-ipsr into staging`). Done in a temporary worktree so the running validation was not disturbed.
- Santi: Cris has set `SP_REPORTING_IPSR_RESULT_URL` in PROD. Remaining: `staging → main` PR (Santi or Cris), then T-5 step 5 in PROD (IPSR phase 9, package 28866).
- PR `staging → main` opened: #22 (https://github.com/AllianceBioversityCIAT/onecgiar_qa/pull/22), on Santi's request 2026-12-11. Merge is Santi/Cris's; T-5 step 5 follows the PROD deploy.
