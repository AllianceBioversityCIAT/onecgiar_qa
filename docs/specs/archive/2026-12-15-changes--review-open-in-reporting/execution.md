# Open in Reporting from the review page — Execution Log

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/review-open-in-reporting` |
| Approval Mode | gated |
| Branch | `feat/review-open-in-reporting` (base `0043749`) |
| Leader | Claude Code `opus` (T1) |
| Implementer / Reviewer | `akili-implementer` (`sonnet`, T2) / `akili-reviewer` (`opus`, T3) |
| Budget (design § 12) | 3 tasks · ~110 LOC · 3 review rounds |
| Started | 2026-12-02 |

**Persona drift (2026-12-02, `akili doctor --agents`, akili-specs v2.47.0):** `leader.md` (`primary-instructions`, `test-harness`), `reviewer.md` (`audit-checklist`) and `tester.md` (`context-alignment`, `prove-behavior`) are outdated; `implementer.md` is current; `AGENTS.md:171` names the retired `nestjs-expert`. Not fixed here — `.agents/` and `AGENTS.md` are shared files (Shared-File Write Discipline). Santi chose to run with them as they are; **pending:** `akili doctor --agents --fix` on `staging`, with Yeck's OK.

## 2. Task Execution History

### T-1: Server — `reportingUrl` in the assessment view header — PASS

| Field | Value |
|---|---|
| Date | 2026-12-02 |
| Final status | PASS (attempt 1 of 3) |
| Requirements | FR-2 (all clauses) |
| Skills / effort | `nestjs`, `nestjs-feature`, `nestjs-testing` (as listed) · Implementer `medium`, Reviewer `high` |
| Review | `full` (task field) — conformance Reviewer, checklist lens mode |

**Attempt 1**

- Files changed: `server/src/assessment/reporting-link.ts` (new), `server/src/assessment/reporting-link.spec.ts` (new), `server/src/assessment/assessment.service.ts`, `server/src/assessment/models/assessment.model.ts`, `server/src/assessment/sp-view/sp-view.service.ts`, `server/src/assessment/assessment.service.spec.ts`, `server/test/assessment-view.e2e-spec.ts` (+87 / −4 incl. new files).
- Red run (pre-code, assertion level): unit header pin `expected { resultCode: 5001, …(7) } to deeply equal { resultCode: 5001, …(8) }` (`- "reportingUrl": null`); new unit case `expected undefined to be 'https://reporting.example.org/result/…'`; e2e pin `- "reportingUrl": "https://reporting.test.invalid/result/5001/general-information"`.
- Falsifier F1 (`open()` → `reportingUrl: null`): unit "with template" red `expected null to be 'https://reporting.example.org/result/…'`; e2e pin red; unit `null` pin stayed green (`1 failed | 29 passed`). Reverted.
- Falsifier F2 (fill returns the template): `reporting-link.spec` red `expected 'https://r.example.org/{resultCode}?x=…' to be 'https://r.example.org/7?x=7'`. Reverted.
- Verification (Implementer): `pnpm lint` exit 0 · `pnpm build` exit 0 · `pnpm test --reporter=dot` 6 failed / 4521 passed / 6 skipped · `pnpm test:e2e --reporter=dot` 48 files, 1406 passed.
- Evidence re-run (Leader-inline, non-author): **VERIFIED** — same outputs on every command (lint OK, build OK, unit `Tests 6 failed | 4521 passed | 6 skipped (4533)`, e2e `Tests 1406 passed (1406)`).
- Reviewer: **PASS** — shared fill moved as is, SP output unchanged, optional 13th constructor parameter per DD-2, header pins differ only by `reportingUrl`, no write route / env / config edit, falsifiers traced.
- runtime events: none.

spawns: implementer not reported by host (56 tool calls, 129170 tokens), ended complete; reviewer not reported by host (13 tool calls, 47984 tokens), ended complete. (Values from the host's task notification.)

**Not Done / Assumptions (verbatim, Implementer):** "The 6 `pnpm test` failures are `src/auth/no-qa-tokens.spec.ts` (5 tests) and `src/ai-suggestions/ai-contract.spec.ts` (1 test). I stashed all my changes and re-ran those two files, and they still showed `6 failed | 50 passed`. They look Windows-specific (static source-tree scans), but I did not dig into the cause." · "The Swagger field is declared with `nullable: true`. I did not boot the app to view the rendered Swagger document." — Assumptions only, no owed item, no blocker. Both settled by the Leader:
- The 6 unit failures are environmental, outside T-1: the tree scan receives Windows `\` separators where it expects `auth/token-verifier.service.ts`, and `ai-contract.spec` reads a different sha for `production.json` (CRLF checkout). Neither file nor what they scan is in the diff (Reviewer confirmed for `no-qa-tokens.spec.ts:238-247`). Recorded as a deferred environment issue, not a T-1 defect: the unit gate is green on every file T-1 touches (`vitest run src/assessment`: 52 files, 1127 passed, Implementer).
- Done criterion "Swagger shows the nullable field": Leader-inline probe (a throwaway e2e file calling `buildOpenApiDocument` on `buildAssessmentApp()`, deleted after) → `AssessmentHeaderModel.properties.reportingUrl = {"type":"string","nullable":true,…}`, listed in `required`. Settled.

**ADVISORY (4R, Reviewer — recorded, not work):**
- RISK: the "Swagger nullable" done criterion has no permanent test (`openapi.e2e-spec.ts` does not pin it); settled above by the probe.
- RISK: `AssessmentService` now receives the whole `spAccess` config, `apiKey` included, though it reads only `reportingResultUrl` (DD-2, same as `SpViewService`). If the injection spreads, consider a URL-only token.
- READABILITY: the spec's `setup()` gained a third positional argument with a literal `undefined` for `feed`; switch to an options object if another option arrives.

Decisions: none beyond the spec. Execute-time spec edits: none.
Running totals vs budget (3 tasks · ~110 LOC · 3 rounds): 1 task · ~91 LOC · 1 review round — within budget.

### T-2: Client — contract and header view model — PASS

| Field | Value |
|---|---|
| Date | 2026-12-02 |
| Final status | PASS (attempt 1 of 3) |
| Requirements | NFR-1; FR-1 (data for configured / not configured) |
| Skills / effort | `angular-developer` (as listed) · Implementer `low` (deviation from the `medium` default: mechanical, one field + one mapping line), Reviewer `high` |
| Review | `checklist` (task field); predicate not met (`Consumers` is not `none`) → conformance Reviewer ran |

**Attempt 1**

- Files changed: `client/src/app/core/api/assessment.models.ts`, `client/src/app/pages/workspace/review/review-model.ts`, `client/src/app/pages/workspace/review/review.mapper.ts`, `client/src/app/pages/workspace/review/review.mapper.spec.ts` (+29).
- Environment: `client/node_modules` was missing; `npm ci` (locked deps, no `package.json` change).
- Red run: with the mapper line removed, a TS2741 compile error (VM field required); for an assertion red, `reportingUrl: undefined as unknown as null` → 3 failed (`expected undefined to be 'https://reporting.example/result/9890'`, `expected undefined to be null`).
- Falsifier 1 (`reportingUrl: null` always): 1 failed — `expected null to be 'https://reporting.example/result/9890'`. Reverted.
- Falsifier 2 (no `?? null`, cast so it compiles): 1 failed — absent case `expected undefined to be null`. Without the cast strict TS refuses it at compile time. Reverted.
- Disqualifier: the absent case asserts `'reportingUrl' in view.header` is false on the plain `viewFixture()`.
- Verification (Implementer): `npx ng build` green · `npx ng test --watch=false` 102 files, 1286 passed, 1 skipped.
- Evidence re-run (Leader-inline, non-author): **VERIFIED** — build OK; `Tests 1286 passed | 1 skipped (1287)`, `Test Files 102 passed (102)`.
- Reviewer: **PASS** — matches design § 9 (client field optional, VM field required, `toHeaderVm` sole producer) and NFR-1; falsifiers traced through the fixture.
- runtime events: none.

spawns: implementer not reported by host (10 tool calls, 78578 tokens), ended complete; reviewer not reported by host, ended complete.

Not Done / Assumptions: none.

**ADVISORY (4R, Reviewer — recorded, not work):**
- READABILITY: `review.mapper.spec.ts:6` adds a second import from `./review.mapper`; fold `toHeaderVm` into the existing import (line 7).
- READABILITY: `withHeader(extra: object)` is loosely typed; `Partial<AssessmentView['header']>` would catch a misspelled key.

Decisions: Implementer effort `low` (see table). Execute-time spec edits: none.
Running totals vs budget (3 tasks · ~110 LOC · 3 rounds): 2 tasks · ~120 LOC · 2 review rounds — LOC already ~9 % over the ~110 estimate with one task left (see T-3 entry for the tripwire check).

### Budget tripwire — after T-2

- Delta: ~120 LOC after 2 of 3 tasks against a ~110 LOC budget (design § 12); T-3 expected to add ~40 → ~160 total. Tasks (3) and review rounds (2 of 3) within budget.
- Cause: estimate too low for test code and doc comments (T-1 ≈ 91, T-2 ≈ 29); no scope added beyond the approved tasks.
- Stopped and asked Santi (2026-12-02), quoting the rule that a "keep going" mandate does not cover the tripwire. **Decision (Santi): continue with T-3; budget raised to ~170 LOC.** Not auto-approved.

### Concurrency event — after T-2

- After the T-2 commit (`cd38ae3`), another session checked out `fix/lead-assessor-round-one` in the main checkout `D:/PRMS/onecgiar_qa` (reflog `HEAD@{0}`). The spec's commits were intact on `feat/review-open-in-reporting`. Per `AGENTS.md` (*one AKILI session per checkout; extra sessions use `git worktree`*), the Leader did not switch the shared checkout back; T-3 runs in the worktree `D:/PRMS/onecgiar_qa-review-open`.

### T-3: Client — Open in Reporting link on the review page — Reviewer PASS, task `[~]` (manual browser check owed)

| Field | Value |
|---|---|
| Date | 2026-12-02 |
| Final status | Reviewer PASS (attempt 1 of 3); task kept `[~]` — the manual 375 px / desktop check in its Done criteria is not done yet |
| Requirements | FR-1 (all scenarios), NFR-1, NFR-2 |
| Skills / effort | `angular-developer`, `tailwind-design-system` · Implementer `medium`, Reviewer `high`. Deviation: `impeccable-bridge` dropped — the task reuses the SP view's button, no new visual direction |
| Review | `checklist` (task field); predicate not met (`Consumers` not `none`, overrides (b) DOM hook) → conformance Reviewer ran |
| Worktree | `D:/PRMS/onecgiar_qa-review-open` (see *Concurrency event*) |

**Attempt 1**

- Files changed: `client/src/app/pages/workspace/review/review-view.html` (+12/−4), `review-view.spec.ts` (+42), `review-view.judge.spec.ts` (+19).
- Red run (specs before the template): 4 failed — TPB/PPU `TypeError: Cannot read properties of null (reading 'getAttribute')` (the missing anchor itself); assessor `expected null not to be null`; read-only `expected undefined to be 'https://reporting.example/result/9890'`.
- Falsifier F1 (link inside `page.canValidate`): 3 red (TPB, PPU, read-only). F2 (drop `rel`): 2 red `expected null to be 'noopener noreferrer'`. F3 (anchor unconditional): 2 red `expected <a … hlmbtn …> to be null`. All reverted (`cmp` against backup).
- Verification (Implementer): `npx ng build` green · `npx ng test --watch=false` 102 files, 1292 passed, 1 skipped.
- Evidence re-run (Leader-inline, non-author): **VERIFIED** — build OK; `Tests 1292 passed | 1 skipped (1293)`, `Test Files 102 passed (102)`.
- Reviewer: **PASS** — condition, link-first order, *Check all* unchanged, anchor identical to the SP link plus the test id, title row (DD-5), `flex-wrap` matches design § 8 *Responsive*; TPB/PPU/read-only fixtures set the URL explicitly (no vacuous pass).
- runtime events: none.

spawns: implementer not reported by host (24 tool calls, 107412 tokens), ended complete; reviewer not reported by host (9 tool calls, 41904 tokens), ended complete.

**Not Done (owed, no blocker):** the manual browser check from the Done criteria and requirements § 7 (*"human check in the browser at 375 px and desktop at the validate pause"*): link visible in the title area, no horizontal scroll at 375 px, Tab reaches it with a visible focus ring, it opens PRMS in a new tab — with screenshots here. It needs a logged-in session against a running API (VPN to the shared DB + Cognito login), which the Leader cannot do for Santi. Owner: Santi. T-3 stays `[~]` until it is recorded.

**ADVISORY (4R, Reviewer — recorded, not work):**
- READABILITY: the PPU judge case asserts `href` only; the TPB case also asserts `rel` — make them symmetric.
- RISK (low): `[href]` binds a server-built URL; Angular sanitizes unsafe schemes and the value comes from a validated `https://` env template.

Decisions: skill deviation above. Execute-time spec edits: none.
Running totals vs budget: 3 tasks · **192 added / 8 removed LOC** (T-1 ≈ 87, T-2 ≈ 29, T-3 ≈ 73 + 3 header lines) · 3 review rounds. **Over the raised ~170 LOC budget → tripwire stop, escalated to Santi.**

### Budget tripwire — after T-3

- Delta: 192 added / 8 removed LOC against the ~170 raised after T-2 (original ~110). Tasks 3/3, review rounds 3/3 (within budget).
- Cause: test code (T-3 alone +61 spec lines for six role/state cases); no scope beyond the approved tasks.
- Escalated to Santi (2026-12-02). **Decision (Santi): accepted ~192 LOC; continue.** Not auto-approved.

### Pending items — owners (2026-12-02)

- `SP_REPORTING_RESULT_URL` on TEST and PROD (design P-7): **owner Cris** (sets the server env vars). Santi asked Cris to validate it on 2026-12-02. Proposed PROD value: `https://reporting.cgiar.org/result/result-detail/{resultCode}/general-information`; the TEST value (production PRMS or the PRMS test instance) is still to be confirmed.
- **Update (Cris, Slack, 2026-12-02 10:10):** `SP_REPORTING_RESULT_URL` already exists on both QA servers — PROD `reporting.cgiar.org/result/result-detail/{resultCode}/general-information`, TEST `prtest.ciat.cgiar.org/result/result-detail/{resultCode}/general-information` (Slack hides the `https://` scheme; the server refuses to start without it, so a running server implies a valid value). Design P-7 is now confirmed; no deploy change needed for the link.

### Validation on qatest (Santi, 2026-12-02)

- **Phone width (FR-1):** Santi checked on a phone on qatest — the button shows correctly. Screenshots not yet attached; desktop, Tab focus and new-tab checks still to be reported.
- **P-8 falsified (DD-4, proposal R1):** for a result with more than one version, Reporting needs the phase id in the address — e.g. TEST result 8561 is `https://prtest.ciat.cgiar.org/result/result-detail/8561/general-information?phase=36`, while QA sends the address without `?phase=`, so PRMS opens another version. Root cause (Leader, read-only): QA never receives nor stores Reporting's phase id — the results feed sends `phase` as the **year** (`"phase": 2026`, `server/src/ingestion/fixtures/results-list.json:2`, `results-details.json:2`) and the snapshot keeps only `phaseYear` (`server/src/ingestion/snapshot-store.port.ts:13`). Passing a phase was out of scope for this spec (requirements § 4, DD-4), so the delivered behavior matches the approved spec; the fix is a **new change** (needs the phase id from Reporting or a per-cycle setting). Not a Pivot of this spec — escalated to Santi for a decision.

## Archive Reconciliation (2026-12-15)

Read-only reconciliation against git (`main` = `e27e415c`) before `/akili-archive`. No checkbox flipped: T-3 keeps `[~]`.

| Task | Verdict | Evidence |
|---|---|---|
| T-3 Client — Open in Reporting link on the review page | DELIVERED (Reviewer PASS above); manual check never fully recorded — accepted by Santi 2026-12-15 | Merge `e4e8f424`; `client/src/app/pages/workspace/review/review-view.html:211` on `main` (`data-testid="review-open-in-reporting"`). Phone width was checked on qatest (§ Validation on qatest). Owed: the desktop, Tab-focus and new-tab checks with screenshots (this log, T-3 "Not Done"). The link was walked again on qatest in `bugfix/open-in-reporting-ipsr` (`57e47513`) |
