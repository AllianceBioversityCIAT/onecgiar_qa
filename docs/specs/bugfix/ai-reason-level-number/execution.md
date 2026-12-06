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
