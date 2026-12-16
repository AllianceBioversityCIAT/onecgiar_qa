# Review evidence per complementary entry (QA-15 back) — Execution

## Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/review-evidence-per-entry` |
| Branch | `feat/review-evidence-per-entry` (worktree `D:\PRMS\onecgiar_qa-evidence`) |
| Approval Mode | gated (Santi) |
| Started | 2026-12-15 |

## Task Execution History

### T-1: Server — `entryElements` on the complementary field — PASS

- **Date:** 2026-12-15
- **Attempts:** 2
- **Requirements covered:** FR-1, FR-2, FR-3, NFR-1..3
- **Skills:** nestjs, nestjs-testing, tdd (effort medium → high on attempt 2)

**Attempt 1**
- Files changed: `server/src/assessment/complementary-elements.ts` (new), `complementary-elements.spec.ts` (new), `assessment-view.ts`, `assessment-view.spec.ts`, `models/assessment.model.ts`, `sp-view/sp-view.service.spec.ts`.
- Implementer verification: targeted 3 files / 129 passed; `nest build` OK; e2e `assessment-view` + `sp-view` 41 passed; full `pnpm test` 7 failed in `ai-contract.spec.ts`, `no-qa-tokens.spec.ts`, `schema.spec.ts`.
- Red run (observed, assertion-level): stub returning null → `AssertionError: expected null to deeply equal [ { resultId: 101, …(1) }, …(2) ]`; view before wiring → `AssertionError: expected undefined to deeply equal [ { resultId: 101, …(1) }, …(1) ]`.
- Falsifiers (executed on finished code, restored): (a) length check dropped → `expected [ { resultId: 101, …(1) }, …(1) ] to be null`, view mismatch `expected true to be false`; (b) key on every field → `expected [ …(3) ] to deeply equal []`; (c) `resultId` unnormalized → `expected [ { resultId: '101', …(1) } ] to deeply equal [ { resultId: 101, …(1) } ]`.
- Evidence re-run (Leader inline): targeted 129 passed, build OK → **VERIFIED**. The 7 full-suite failures re-run on baseline with the changes stashed (`git stash push -u -- src`, then popped): same `7 failed | 314 passed` → pre-existing (Windows paths, `node:sqlite`, copied manifest), not this task.
- Reviewer: **FAIL** — `shape` gated only on the key, so an `other` field (catalog lacking the complementary field) would get `entryElements`; violates design §7 "never on `other` fields (J-8)". Remediation: gate on the catalog path; test with a catalog without the field.
- runtime events: none.

**Attempt 2**
- Files changed: `assessment-view.ts` (`shape` 5th param `pairEntries = false`, `fieldOf` passes `true`), `assessment-view.spec.ts` (J-8 case), `sp-view/sp-view.service.spec.ts` (advisory: `type`, `labels?: unknown`).
- Implementer verification: targeted 130 passed; build OK; lint clean on touched files.
- Falsifiers: gate removed for every caller → `AssertionError: expected true to be false` (J-8 test); key on every field → 2 red (`expected [ …(3) ] to deeply equal []`, `expected true to be false`).
- Evidence re-run (Leader inline): targeted 130 passed; e2e 41 passed; build OK → **VERIFIED**.
- Reviewer: **PASS** — J-8 fixed, only the catalog path pairs; FR-1..FR-3, §6, §7, DD-2/DD-4 conform.
- runtime events: none.

- **ADVISORY:** (attempt 1, applied) sp-view spec param naming / lint; (attempt 2) `AssessmentFieldModel.entryElements` repeats the inline type instead of importing `EntryElement` — recorded, not acted on.
- **spawns:** implementer not reported by host per call (attempt 1: 41 tool uses, ~150k tokens, ended complete; attempt 2: resumed, ended complete); reviewer 1: 10 tool uses, ~52k tokens, ended complete (FAIL); reviewer 2: ended complete (PASS).
- **Decisions:** none beyond the spec. Full-suite pre-existing failures left untouched (out of scope).
- **Running totals vs budget (design § 11):** tasks 1/2 · LOC 437 changed (424+ / 13−; production ~105, tests ~315, model 16) vs ~260 budget for the whole spec · review rounds 2/2. **Budget tripwire: exceeded on LOC** — cause: test coverage larger than estimated (35 pure cases + 7 view cases + SP case); production code within estimate. Escalated to Santi before T-2.
- **Final verification:** 130 unit + 41 e2e passed, `nest build` OK.
- **Budget tripwire decision:** Santi, 2026-12-15 — "Continua": accept the LOC overrun (tests) and proceed to T-2.

### T-2: `front-contract.md` for Yeck — PASS

- **Date:** 2026-12-15
- **Attempts:** 1 (Leader inline — documentation only)
- **Requirements covered:** FR-1, FR-2 (communicated)
- **Files changed:** `docs/specs/changes/review-evidence-per-entry/front-contract.md` (new).
- **Evidence:** the JSON example was dumped from `buildAssessmentView` over the real TEST catalog fixture by a throwaway vitest file (`zz-contract-dump.spec.ts`, deleted after the run; tree clean): bundle `101`, `"102"`, `103` with labels for 101/102 → `entryElements` `[{resultId:101,label:"P-101 - Seed kit"},{resultId:102,label:"P-102 - Credit"},{resultId:103,label:null}]`; bundle of length 2 vs 3 → key absent (`Object.hasOwn` false). Keys and types match `AssessmentFieldModel.entryElements` → **VERIFIED**.
- **Endpoints checked:** `assessment.controller.ts:86`, `sp-view.controller.ts:134`, prefix `api/v1` (`common/configure-app.ts:15`).
- **REVIEW_SKIPPED:** task marked `skip-eligible`; claim proved above (example from code output, not design text).
- **Running totals vs budget:** tasks 2/2 · LOC ~507 vs ~260 (overrun accepted by Santi) · review rounds 2/2.

## qatest walk — P-7

- **Date:** 2026-12-15 · dev `cf68ad30` (merged by `onecgiar-qa-a1`), deployed to qatest.
- **Package:** 10212 (Innovation package, timeline 57), opened as admin in Chrome; response of `GET /api/v1/timelines/57/results/10212/assessment?round=1` read in the page.
- **Observed:** bundle field (`view`) `[{ result: "11532", … }]`; complementary field (`assessed`) carries `entryElements: [{ resultId: 11532, label: "9064 - testing- data platforms for dairy cattle recording …" }]` — digit-string id normalized to a number, label non-null.
- **Result:** P-7 **VERIFIED**; design Premise Ledger updated. No writes made on qatest.
