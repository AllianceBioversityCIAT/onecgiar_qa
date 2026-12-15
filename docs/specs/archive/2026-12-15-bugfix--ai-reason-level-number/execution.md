# IRL / IUL reason check reads the level number (ITSM-1833) — Execution Log

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-reason-level-number` |
| Branch | `fix/ai-reason-level-number` |
| Approval Mode | gated |
| Leader | Claude Opus 5.5 (T1) · run by Santi |
| Implementer / Reviewer | `akili-implementer` (sonnet, T2) / `akili-reviewer` (opus, T3) |
| Persona drift | `akili doctor --agents` 2026-12-06: implementer current; leader `primary-instructions`/`test-harness`, reviewer `audit-checklist`, tester outdated. Not fixed here: `.agents/` is a shared file, so the fix belongs on `staging` (shared-file discipline). The Reviewer brief named the spec as the audit authority |
| Started | 2026-12-06 |

## 2. Task Execution History

### T-1: Map each AI level field to its PRMS number and expose it on the review field

- **Final status:** PASS
- **Date:** 2026-12-06
- **Attempts:** 1 (+1 continuation)
- **Skills / effort:** nestjs, nestjs-testing, tdd · medium (as listed in the task; no deviation). Continuation: nestjs-testing · low.

**Attempt 1**
- Files changed: `server/src/ai-suggestions/ai-config.ts` (`AI_LEVEL_NUMBER_KEYS`, `reportedLevelFrom`), `server/src/assessment/assessment-view.ts` (`ViewField.reportedLevel?`, conditional spread for `AI_LEVEL_FIELDS`), `server/src/assessment/models/assessment.model.ts` (`@ApiPropertyOptional reportedLevel`); tests `ai-config.spec.ts`, `assessment-view.spec.ts`, `sp-view/sp-view.service.spec.ts`.
- Red, before the production code: `assessment-view.spec.ts > gives IRL with value 18 and number 7 reportedLevel 7` → `AssertionError: expected undefined to be 7 // Object.is equality`.
- Falsifiers (each reverted):
  1. Swap the map values → `AssertionError: expected null to be 7` (IRL) and the key-string test red.
  2. Reader returns `values[fieldKey]` → IRL `expected null to be 7`, IUL `expected 6 to be 5`. Differs from the task's prediction ("18 ≠ 7"): the 0–9 guard turns 18 into null. The IUL case is the proof that the raw value is not read.
  3. Drop the `AI_LEVEL_FIELDS` condition → `expected true to be false` on the non-level field (view spec and SP spec).
- Implementer verification: `npm run build` green. `npx vitest run src/ai-suggestions src/assessment src/admin-config` → 2276 passed, 1 failed. Full `npm test` → 4669 passed, 6 failed, 6 skipped.
- Consumers: unit `assessment-view.spec.ts`, `assessment-view-ppu.spec.ts`, `assessment-view-tpb.spec.ts`, `assessment.service.spec.ts`, `sp-view/sp-csv.spec.ts`, `field-config/field-config-diff.spec.ts` → 156 passed. E2E (`npx vitest run --config ./vitest.config.e2e.ts`) `assessment-round-two-ppu-reporting`, `assessment-round-two-view` (Swagger `required` at :520), `assessment-view`, `openapi` → 67 passed.
- Evidence re-run (Leader, inline): `npm run build` green; `npx vitest run src/ai-suggestions src/assessment` → 1243 passed, 1 failed (the contract sha below) → **VERIFIED**.
- Reviewer: **PASS**. "The production changes stay inside the three scoped files… FR-1 / FR-2 server side… Disqualifier respected… all three falsifiers hold." One gap noted: no test pinned "the CSV output is unchanged" (T-1 Tests line).
- runtime events: none.

**Continuation 1** — owed item: the CSV half of the SP Tests line.
- Files changed: `server/src/assessment/sp-view/sp-csv.spec.ts` (test `leaves the CSV unchanged for an IRL field that carries reportedLevel (ai-reason-level-number)`; exact header + row equality; IRL value 18, `reportedLevel` 7).
- Falsifier: an extra `String(field.reportedLevel ?? '')` cell in `buildCommentsCsv` → red on a row ending `"7"`; `sp-csv.ts` restored (`git diff --stat` empty).
- Implementer verification: build green; `npx vitest run src/assessment/sp-view` → 8 files, 61 passed.
- Evidence re-run (Leader, inline): build green; `npx vitest run src/assessment/sp-view src/ai-suggestions/ai-config.spec.ts src/assessment/assessment-view.spec.ts` → 10 files, 141 passed → **VERIFIED**.
- Reviewer (same context, delta only): **PASS**. "T-1 now covers every item on its Tests line."
- runtime events: none.

- continuations: 1 (the CSV-unchanged assertion of the SP Tests line)
- spawns: implementer 33 calls, 123610 tokens, ended complete; reviewer 6 calls, 40558 tokens, ended complete; implementer 8 calls, 72191 tokens, ended complete; reviewer (resumed) 1 call, 42696 tokens cumulative, ended complete.
- **Known environment failures (not "full npm test green"):** 6 tests in 2 files outside the diff fail on this Windows checkout. `ai-suggestions/ai-contract.spec.ts` (1): the sha of the unmodified `contract/production.json` differs from the manifest — the working copy has CRLF under `core.autocrlf=true`. `auth/no-qa-tokens.spec.ts` (5): expects `config/x.ts`, gets `config\x.ts` (path separator). Not re-run at `de9a982`; the mechanism is environmental and neither file nor its inputs are in the diff. Linux CI is the authority.
- ADVISORY (4R, not gating):
  - Reliability: confirm the 6 failures at `de9a982` or on Linux CI.
  - Readability: `AI_LEVEL_FIELDS` and the keys of `AI_LEVEL_NUMBER_KEYS` are two lists of the level fields; the test pins one direction only.
  - Readability: the CSV test writes the header as a literal; `CSV_HEADER` could be reused if exported.
- Requirements covered: FR-1 (server), FR-2 (server reader: no fallback), NFR-1 (`contract/**` untouched), NFR-3 (server build).
- Decisions: Reviewer diff delivered by file (347 lines > 300). The continuation was used instead of closing on PASS because the T-1 Tests line names the CSV check (Step 2.3 item 0).
- Issues: the task's falsifier 2 prediction ("18 ≠ 7") is imprecise — the observed red is null ≠ 7 (IRL) and 6 ≠ 5 (IUL). The task text is left as approved; this entry records what was seen.
- Running totals vs budget (design § 12): tasks 1 / 3 · LOC 52 production (~100) + 256 test (~260) · review rounds 2 / 4 (3 + 1 margin). **Test LOC already at ~98 % of the whole-spec budget after T-1**, with T-2's new service spec and e2e fixtures still to come — flagged at this gate.
- Final verification: build green; scoped suites green; 6 known Windows-only failures outside the diff.

### T-2: Check the reason and record `shown` against the snapshot level

- **Final status:** PASS
- **Date:** 2026-12-06
- **Attempts:** 1 (ran in parallel with T-3; disjoint packages, separate `node_modules`)
- **Skills / effort:** nestjs, nestjs-testing, tdd · high (raised from the medium default: server-side trust guard, override f).

**Attempt 1**
- Files changed: `server/src/assessment/assessment.service.ts` (public `snapshotValuesFor`), `server/src/assessment/ai-suggestions-rules.ts` (`checkAboveAi(item, event, reportedLevel)`; no longer reads `item.reportedValue`), `server/src/assessment/ai-suggestions.service.ts` (read inside `shown` / `validated_above_ai`, level fields only, via `reportedLevelFrom`; miss → `ai_level_snapshot_missing membership=<id>` at error level, null); tests `ai-suggestions-rules.spec.ts` (rewritten block), `ai-suggestions.service.spec.ts` (new, 8 tests), `server/test/ai-suggestions.e2e-spec.ts` (snapshot `readiness_level_number: 6`, items `reportedValue: 18`; the difference-of-1 case is now AI 5 vs level 6).
- Red, before the production change: `checkAboveAi(irl{suggestedValue:3,reportedValue:18}, {aiLevel:3,validatedLevel:6,…}, 6)` → `AssertionError: expected 'reported_level_mismatch' to be null` (5 rule tests red; service spec red: `shown` recorded null, not 7; miss test logged 0 errors).
- Falsifiers (each reverted, diffed against a backup):
  1. Restore the comparison with `item.reportedValue` → 6 rule tests red (`expected 'reported_level_mismatch' to be null`).
  2. Compare with the request → 5 red, e.g. "validated 8" `expected null to be 'reported_level_mismatch'`.
  3. Hoist the snapshot read above the `switch` → 4 service tests red, `copied reads no snapshot` `expected +0 times, but got 1 times`.
- Implementer verification: `npm run build` exit 0; `npm test` 4681 passed / 6 failed (the known Windows-only failures, see T-1) / 6 skipped; `npm run test:e2e` 49 files, 1471 passed; oxlint clean.
- Consumers: `checkAboveAi` → service + rules spec, updated. `snapshotValuesFor` fake only in the new service spec; the e2e suite uses the real `AssessmentService`.
- Evidence re-run (Leader, inline): build green; `npx vitest run src/assessment src/ai-suggestions` → 1255 passed / 1 failed (`ai-contract.spec.ts`, known); `npx vitest run --config ./vitest.config.e2e.ts test/ai-suggestions.e2e-spec.ts` → 37 passed → **VERIFIED**.
- Reviewer (full, risk lens emphasized): **PASS**. "The validated level from the client is now compared only with the level number the server reads from the snapshot… `item.reportedValue` is gone from `checkAboveAi`'s `Pick`… Each event does exactly one read."
- runtime events: none.
- spawns: implementer 44 calls, 155331 tokens, ended complete; reviewer 11 calls, 55664 tokens, ended complete.
- Assumptions (Implementer): a non-level `shown` keeps `levelOrNull(item.reportedValue)` — Reviewer: allowed, FR-4 / DD-5 cover IRL / IUL only and FR-11 filters on `AI_LEVEL_FIELDS` (`ai-usage.store.ts:158`). The log line is one string to `Logger.error`.
- ADVISORY (4R, not gating):
  - Resilience: `reportedLevelOf` catches every error, so a transient DynamoDB failure is logged as `snapshot_missing` and leaves a permanent null `shown` row (P-15). Narrowing it to the known miss error would need a DD-3 amendment.
  - Reliability: the log line drops the caught error; add `err.message`.
  - Readability: `Parameters<AssessmentService['snapshotValuesFor']>[0]` vs importing `MembershipRecord`; the duplicated `AI_LEVEL_FIELDS.includes(…) ? await …` in two cases.
  - Coverage: the snapshot-miss path is unit-only (accepted by DD-3).
- Requirements covered: FR-2 (server refuses / records null), FR-3, FR-4, NFR-2, NFR-4.
- Final verification: build, unit, e2e green apart from the 6 known Windows-only failures.

### T-3: The client reads the server's reported level

- **Final status:** PASS
- **Date:** 2026-12-06
- **Attempts:** 1 (parallel with T-2)
- **Skills / effort:** angular-developer, tdd · medium (as listed).

**Attempt 1**
- P-3 settled: no mapper strips the member — `client/src/app/core/api/assessment-api.ts:78-83` returns `AssessmentView` through `unwrap`; `review-store.ts:327`, `:849` `firstValueFrom(this.api.view(...))`; store rewrites spread the field (`:675`, `:939`, `withMarks` `:1000-1008`).
- Files changed: `client/src/app/core/api/assessment.models.ts` (`readonly reportedLevel?: number | null`), `client/src/app/pages/workspace/review/ai/ai-reason.ts` (`reportedLevelOf(field: Pick<AssessmentField,'reportedLevel'>)`: integer 0–9 else null); tests `ai-reason.spec.ts`, `review-ai-hook.spec.ts`, and `review-view.spec.ts` (outside the brief: one IRL fixture gained `reportedLevel: 6`, else three "reason before an IRL / IUL validation" tests went red — Reviewer: a necessary consumer fixture, design § 10 scopes such rewrites into T-3).
- Red, before production: `ai-reason.spec.ts > reportedLevelOf > reads the server level number, not the option id (PROD case 31823: value 18, level 7)` → `AssertionError: expected null to be 7 // Object.is equality` (7 failed).
- Falsifiers (each reverted): (1) `levelOf(field.value)` with the 0–9 clamp → `expected null to be 7` (31823); (2) always null (hotfix stand-in) → hook (d) `expected null to deeply equal { …(3) }`.
- Implementer verification: `npx ng test --watch=false` 111 files, 1500 passed, 1 skipped; `npx ng build` exit 0 (pre-existing `qa-tokens.css` budget warning only).
- Consumers: `review.mapper.spec.ts`, `review.mapper.judge.spec.ts`, `core/domain/evidence-entry.spec.ts` green, not edited.
- Evidence re-run (Leader, inline, Node 26): `ng test` 111 files / 1500 passed / 1 skipped; `ng build` green → **VERIFIED**.
- Reviewer (checklist): **PASS**. "`reportedLevelOf` now reads only that member… It no longer reads `value` or `labels` at all… `needsReason`, the dialog, the template, spartan and the UI are not in the diff."
- runtime events: none.
- spawns: implementer 28 calls, 119076 tokens, ended complete; reviewer 8 calls, 40362 tokens, ended complete.
- ADVISORY (4R, not gating):
  - Reliability: two flow fixtures have value == member (`review-view.spec.ts:878`, `review-ai-hook.spec.ts:174`), so they would not catch a reintroduced value fallback; the discriminating evidence sits in the value ≠ member fixtures.
  - Readability: hook test (e) repeats the `run(...)` boilerplate inline.
- Requirements covered: FR-1 (client, all three scenarios), FR-2 (client: no fallback), NFR-3 (client build).
- Final verification: `ng test` and `ng build` green.

## Budget Tripwire: after T-2 and T-3

| Measure | Budget (design § 12) | Actual | Delta |
|---|---|---|---|
| Tasks | 3 | 3 | 0 |
| Production LOC (added) | ~100 | ~130 (T-1 52 · T-2 69 · T-3 9) | +30 % |
| Test LOC (added) | ~260 | ~645 (T-1 256 · T-2 341 · T-3 48) | ×2.5 |
| Review rounds | 3 + 1 margin | 4 (T-1 2 · T-2 1 · T-3 1) | at the margin |

Cause: the test budget was sized by ratio; T-1 alone used 256 test lines (reader cases, view, SP JSON and CSV pins), and T-2's new service spec is 272 lines (eight cases with a counted fake and the miss path). This repeats active lesson KZ-auth--user-management--core-2 (size the test budget from the defect-class gates). Production overrun: the T-2 miss path and private reader.
Status: T-2 and T-3 passed review; their evidence is recorded above. `tasks.md` is **not** flipped and nothing is committed until the user decides (tripwire stop, never auto-approved).

**Tripwire decision:** Santi accepted the overrun on 2026-12-06 ("acepto el sobrepaso, marca y haz los commits"). T-2 and T-3 flipped to `[x]` after this record.

## 3. Summary

| Task | Result | Attempts | Commit |
|---|---|---|---|
| T-1 | PASS (+1 continuation) | 1 | `a6d0bf4` |
| T-2 | PASS | 1 | `d9530c3` |
| T-3 | PASS | 1 | `09f0c7b` |
| G-1 | Pending — HITL on qatest after the branch reaches `dev` (owner: Santi; settles P-11) | — | — |

- No HALT, no Pivot, no `REVIEW_WAIVED`, no `REVIEW_SKIPPED`. Budget tripwire fired after T-2/T-3 (test LOC ×2.5); accepted by Santi 2026-12-06.
- Known Windows-only failures (6 tests, `ai-contract.spec.ts`, `no-qa-tokens.spec.ts`) to be confirmed on Linux CI.
- Advisories recorded per task; none became a task.
- Next: push `fix/ai-reason-level-number`, merge to `dev`, run G-1; then `--no-ff` to `staging` with Yeck's OK.

## G-1 preparation — test data on Reporting TEST (2026-12-07)

Created by the Leader in Santi's Chrome session, at Santi's request ("crealos para que cuando reinicie creemos otro batch y pasemos estos resultados"). Both reported as emerging results of SP02 – Sustainable Farming, W1/W2, cycle Reporting 2026, and **submitted**:

| Result | Type | Level set in Reporting | Evidence |
|---|---|---|---|
| **10208** "QA G-1 test - IRL level number - Chilli accessions resistant to leaf curl disease" | Innovation development (Output) | Readiness **7** | `https://hdl.handle.net/10568/186786` (same handle that gave 10207 an available AI suggestion) |
| **10209** "QA G-1 test - IUL level number - Use of leaf curl resistant chilli accessions by farmers" | Innovation use (Outcome) | Use level **5** | same handle |

- Levels chosen so the row id differs from the level (IRL 7 ↔ id 18 on PROD; IUL 5 ↔ id 6), so a G-1 reading of the id would show.
- Lead contact typed as free text (the directory search did not find the name). Other fields: impact areas 0, Global, CIAT (Alliance) lead center, external partners not applicable, investment "yet to be determined".
- Next: a QA TEST batch (SP02, Innovation development + Innovation use) that holds 10208 and 10209, then the G-1 check (`reportedLevel` in `GET …/assessment`).

## G-1 on qatest — PARTIAL PASS (2026-12-07)

Run by the Leader in Santi's Chrome session, at Santi's request ("crea tu el batch y todo y revisa"). Build on qatest through `dev` @ `543ee63`.

- **Batch:** QA TEST complementary batch **"G-1 AI level number test"** (timeline **54**; SP02; Innovation development + Innovation use; step 1 opened 07 Dec 12:17 Rome after Santi moved it, closes 10 Dec; steps 2–5 on 11–14 Dec). "Load results into QA round 1": **2 loaded** (10208, 10209), 39 skipped.
- **`reportedLevel` in `GET /timelines/54/results/{code}/assessment?round=1`** (read from the app's own response):
  - 10208 `innovation_dev.readiness_level`: `value: 18`, **`reportedLevel: 7`** ✅
  - 10209 `innovation_use.use_level.innovation_use_level`: `value: "6"` (a string), **`reportedLevel: 5`** ✅; the view also lists `innovation_use.use_level.innovation_use_level_number: 5` as its own read-only field.
  - **P-11 settled:** TEST snapshots already carry both `_number` keys, IRL included (the catalog is ≥ 2026.40 on TEST).
- **FR-1, 2+ above (10208):** AI suggestion available, level **5**. Approve on IRL opened the reason dialog: "The reported level 7 is 2 or more above the level the AI found in the evidence (5)." ✅ (Before this fix, IRL would never ask.)
- **FR-3, the reason saves — NOT verified.** `POST /timelines/54/results/10208/ai-suggestions/12f64b89…/events` with `{"action":"validated_above_ai","aiLevel":5,"validatedLevel":7,…}` → **403 `ASSESSMENT_READ_ONLY`**. Cause: the session is an Admin "acting as Assessor"; the AI events route does not honour the acting role and accepts only a real reviewer (`ai-suggestions.service.ts:142`, "only a reviewer's use measures the AI"). Not the level check — the body carried the right levels. The dialog was cancelled; IRL stays Not validated.
- **IUL (10209):** AI suggestion **not available** ("No quote in the evidence supports a level"), so the FR-1 IUL scenario (AI 4) could not run. Approve validated IUL with no dialog ✅ (FR-2-like path).
- **Still owed:** FR-3 save and FR-4 `shown` row, by a **real assessor account** on 10208 (timeline 54). Santi to run, or ask an assessor.
- **Finding (pre-existing, outside ITSM-1833):** an Admin acting as Assessor cannot validate an IRL / IUL whose reported level is 2+ above the AI level: the dialog opens, the save gets 403, and the field stays unvalidated ("The reason could not be saved, so nothing was validated"). Before this fix the dialog never opened for these fields, so the gap was hidden. Decision for Yeck/Santi: let the acting Admin skip the event (validate without recording usage), or keep it reviewer-only.

### G-1 follow-up — FR-3 PASS with a real assessor (2026-12-07)

- The assessor account was assigned to the G-1 batch (Cycle → "Assign people" → Assessors: Cami Asesora). The type grant alone is not enough: access also needs a `timeline_users` row for the timeline (`server/src/assessment/scope.ts:72-125`). Before that the result answered "This result is not available to you in this timeline" (404).
- Santi signed in as that assessor; the Leader ran the check in that tab.
- 10208, IRL → Approve → dialog "The reported level 7 is 2 or more above the level the AI found in the evidence (5)" → one-line reason → Save and validate:
  - `POST /timelines/54/results/10208/ai-suggestions/12f64b89…/events` `{"action":"validated_above_ai","aiLevel":5,"validatedLevel":7,"reason":"…"}` → **204** ✅ (the server checked 7 against the snapshot level number and accepted it — FR-3).
  - `PUT /timelines/54/results/10208/assessment/validations` `{"validated":true,"fieldKeys":["innovation_dev.readiness_level"]}` → **200**; the field shows **Validated** ✅.
- **FR-4 (`shown` row with `reportedLevel` 7):** not read — it needs a DB query on TEST (`ai_suggestion_usage`, action `shown`, suggestion `12f64b896abc5bbfa9fc980a542f5e42`). Owner: Santi.
- **G-1 status:** PASS for FR-1, FR-2 (reader), FR-3; FR-4 pending the DB read. Ready for Yeck's OK to merge to `staging`.
