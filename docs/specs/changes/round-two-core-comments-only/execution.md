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
