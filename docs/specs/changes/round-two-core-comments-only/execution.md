# Round-2 catch-up: only results with round-1 core comments — Execution Log

## Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/round-two-core-comments-only` |
| Approval Mode | gated |
| Branch | `fix/round-two-core-comments-only` |
| Leader | Claude Opus 5.5 (`/akili-execute`, 2026-12-18) |
| Persona drift | Reviewer `audit-checklist` OUTDATED (reported earlier today, not fixed) |

## Task Execution History

### T-1: Server — core-comment candidate rule in the Lead window, codes per cell

- **Final status:** PASS
- **Date:** 2026-12-18
- **Attempts:** 1
- **Skills:** nestjs-data, nestjs, nestjs-testing, tdd
- **Effort:** high

**Attempt 1**
- **Files changed (15):**
  - `server/src/ingestion/`: `loads.store.ts`, `loads.service.ts`, `load-runner.ts`, `early-readiness.ts`, `models/early-readiness.model.ts`, plus the specs `loads.store.early-readiness.spec.ts`, `early-readiness.spec.ts`, `loads.service.early-readiness.spec.ts`, `loads.service.early-start.spec.ts`, `loads.service.early-chain.spec.ts` and `load-runner.early.spec.ts`.
  - `server/test/`: `support/in-memory-loads.ts`, `ingestion-early-start.e2e-spec.ts`, `ingestion-early-readiness.e2e-spec.ts` and `regression-without-step-two-move.e2e-spec.ts`.
- **Implementer verification:**
  - `npx vitest run src/ingestion`: 25 files, 871 passed, 6 skipped.
  - e2e: 68 files, 1922 passed.
  - `npm run build`: green.
- **Red run (pre-implementation):**
  - The store SQL lacked the EXISTS. Assertion: `AssertionError: expected '`timeline_results`.`end_reason` = ? a…' to contain 'exists (select 1 from `assessment_comments`'`. 4 of 7 failed.
  - Readiness codes were missing: `- "backCodes": [3001, 3009]`.
  - The service and runner were called without the option: `expected "findEarlyCandidateCodes" to be called with arguments: [ 11, { coreCommentsOnly: true } ]`.
- **Falsifiers executed and reverted:**
  1. Runner passes `false` → runner spec red.
  2. Service passes `true` always → the non-Lead service specs are red.
  3. `state <> 'withdrawn'` removed → store spec red.
  4. Pinned join made a tautology → store spec red.
- **Evidence re-run (Leader inline, non-author):** the same three commands gave 871 / 1922 / build green. **VERIFIED**.
- **Reviewer verdict: PASS.** The Reviewer confirmed:
  - The EXISTS sits only in the returned branch, and the off statement is pinned unchanged.
  - The join matches `assessment.store.ts:928-934`.
  - The item key is the table's primary key.
  - Liveness is checked per DD-6.
  - Codes are pushed at all 4 increment sites.
  - The disqualifier is met.
  - RCC-R-1, RCC-R-2 and NFR-1/2 are met.
- **Runtime events:** none.
- **Spawns:**
  - implementer: 71 calls, 194201 tokens, ended partial (assumptions and HITL only).
  - reviewer: not reported by host (single pass), ended complete.

**Not Done / Assumptions (Implementer, condensed; no owed item)**
- P-12, P-15 and P-16 stay UNVERIFIED (HITL, Santi).
- The e2e is placed in `ingestion-early-start.e2e-spec.ts`.
- The code lists are optional on the view and in Swagger, but always filled.
- The off-SQL relies on the existing literal pin.
- There are LF/CRLF warnings.
- 6 path-separator failures in the auth and ai-suggestions specs are claimed to predate this change. They are outside the diff, and neither the Reviewer nor the Leader re-verified them.

**ADVISORY (Reviewer, recorded only)**
- **Readability:** `EarlyCandidateOptions` was inserted between the `LoadsStore` doc comment and its interface (about `loads.store.ts:258`).
- **Risk (P-12):** the outer `timeline_results.cycle_id` is referenced inside the ON clause of the subquery's inner join. MySQL 8 accepts this; the qatest and PROD walks confirm it.
- **Reliability:**
  - A returned row with a NULL `result_type_key` silently drops out in the Lead window.
  - The runner and readiness specs do not share a fixture. The e2e in `ingestion-early-start.e2e-spec.ts` runs readiness and then start on one world, and stands in for the requirements §7 "same fixture" gate.

**Leader check (P-16, partial), PROD 2026-12-18 ~10:20:** Results for the December testing batch reads "0 pending · 35 finished · 37 in this timeline". No round-2 row exists, so the shipped button has moved nothing yet. The 27-against-26 gap is still open.

- **Requirements covered:** RCC-R-1, RCC-R-2, RCC-NFR-1, RCC-NFR-2.
- **Decisions made:** none beyond the spec.
- **Budget running totals:** 1 of 2 tasks · LOC 525 added / 12 deleted (≈150 production, ≈375 tests) against ~260 for the whole spec · 1 of 3 review rounds.
  - Tripwire exceeded. The stop was presented to Santi with the delta and the cause: existing specs that pinned the old cell shape and the Lead-window seeding had to be updated (KZ-ingestion--timeline-sync-2).
  - **Santi accepted the overrun, 2026-12-18 ("Sí acepto el exceso").** Not auto-approved.

### T-2: Front — "Not back yet" codes in the catch-up drawer

- **Final status:** PASS
- **Date:** 2026-12-18
- **Attempts:** 1
- **Skills:** angular-developer, tailwind-design-system. `impeccable-bridge` was dropped because there is no new layout and the copy is fixed by design §7.
- **Effort:** medium

**Attempt 1**
- **Files changed:** `client/src/app/core/api/loads.models.ts`, plus `early-copy.ts`, `early-move-drawer.ts` and `early-move-drawer.spec.ts` in `client/src/app/pages/workspace/cycle/` (64 added, 2 removed).
- **Implementer verification:** the cycle specs ran 30 files with 642 passed (638 before, plus 4 new). `ng build` was green.
- **Red run:** none before the change, because the source and the tests were written together. The falsifiers below stand in for it.
- **Falsifiers executed and reverted:**
  - The block rendered for every kind, so the step-three test went red: `AssertionError: expected <div …(2)><p …(1)></p>`.
  - Reading `backCodes` instead of `waitingCodes` made the codes test red: `expected '' to contain 'Not back yet'`.
- **Evidence re-run (Leader inline):** 642/642, build green. **VERIFIED**.
- **Reviewer verdict: PASS.** RCC-R-3 is met: codes are grouped by program and merged and sorted, the block is gated on `catchUp()`, and it is hidden when there are no codes. The design §7 placement, the neutral title, the existing tokens, the §8 additive fields and RCC-NFR-3 are all met. The disqualifier is met: every test is driven from the readiness state.
- **Runtime events:** none.
- **Spawns:** the implementer made 21 calls (115436 tokens) and ended partial (assumptions only). The reviewer's figures were not reported by the host; it ended complete.

**Not Done / Assumptions (condensed)**
- No browser check was done.
- The block also shows in list mode.
- When `programCode` is null, the program name comes from `names().program(id)`.
- Step-two cells are guarded with `'waitingCodes' in c`.
- The tests use SP03.

**ADVISORY (Reviewer)**
- The merge of codes across two cells of the same program is untested.
- The `in` guard is redundant.
- Wrapping and contrast of long code lists are unchecked; jsdom cannot evaluate them. This is checked at the qatest walk.

- **Requirements covered:** RCC-R-3, RCC-NFR-3.
- **Budget running totals:**
  - 2 of 2 tasks.
  - LOC ≈ 589 added / 14 deleted (≈180 production), against ~260.
  - 2 of 3 review rounds.
  - The overrun was already accepted by Santi at T-1 (2026-12-18); T-2 adds 64 lines.

## Summary

T-1 and T-2 both closed with a Reviewer PASS on attempt 1.

**Open HITL checks (Santi), before any PROD move:**
- **P-12:** a qatest readiness read on a timeline in its Lead step with mixed core and non-core comments, then a PROD codes check against the 18/9 split.
- **P-15:** the pinned version equals today's.
- **P-16:** the 27 vs 26 gap. The "nothing moved yet" part was confirmed.
- The drawer layout at desktop and at 390 px.

## HITL: PROD readiness read, 2026-12-18 ~11:00 (after PR #30)

Read by Claude in Chrome as Santi's admin session; the drawer was opened and closed, and nothing was moved.

**Strip.** It changed from "7 groups ready · 12 not resubmitted" before the change to "6 groups ready · 8 not resubmitted".

**Drawer, by program:**

| Program | Back | Waiting |
|---|---|---|
| SP03 | 5 | 2 (4623, 12713) |
| SP09 | 4 | 6 (7949, 28849, 28859, 28866, 28904, 31444) |

**Drawer, by program and type:**

| Program | Capacity sharing | Innovation development | Policy change | Innovation package |
|---|---|---|---|---|
| SP03 | 1 | 3 back, 2 out | 1 | — |
| SP09 | 1 back, 1 out | 2 | — | 1 back, 5 out |

There is no Other output cell. Both SP03 Other output results have only non-core comments.

**Comparison with the 18/9 baseline (`judgment.md` J-3):**

- **SP09 matches exactly (10):**
  - Capacity sharing: 31444 and 31631.
  - Innovation development: 28804 and 28809.
  - Innovation package: 7949, 28849, 28859, 28866, 28886 and 28904.
- **SP03 counts 7 of the 8 core-commented results:**
  - Capacity sharing: 31578.
  - Policy change: 22643.
  - Innovation development: 5 of the 6 core results, which are 4623, 12713, 31591, 31598, 31599 and 31601.
  - The missing one is the known 27-vs-26 gap (P-16). It was not a candidate before this change either.
- **Not counted:** none of the 9 non-core results. The waiting codes are all core, and the cells hold no type that has only non-core results.

**P-12:** confirmed on PROD MySQL. The `EXISTS` runs, and the counts follow the core rule.

**P-15:** not checked separately. The PROD counts agree with the baseline taken from today's config in every cell except the known gap, so the pinned version gives the same answer here.

**P-16:** the gap of one SP03 Innovation development result is still unexplained. It predates this change.

**Not verified:** the back codes are not shown in the UI, so the SP03 back set {3 of 31591, 31598, 31599, 31601} is inferred from counts per cell.
