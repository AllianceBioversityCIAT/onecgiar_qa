# Round-2 catch-up: only results with round-1 core comments — Tasks

| Field | Value |
|---|---|
| Budget | 2 tasks · ~260 LOC (≈90 prod, ≈170 tests) · 3 review rounds |
| Branch | `fix/round-two-core-comments-only` (from `origin/staging`); to `dev` via a `-dev` copy |
| Depth | Standard |
| PR strategy | One PR `staging → main` (Cris), under 400 LOC |

T-1 → T-2

## T-1: Server — core-comment candidate rule in the Lead window, codes per cell

- **Status:** [x] (reviewer PASS, attempt 1; `execution.md`)
- **Size:** M
- **Depends on:** —
- **Requirements:** RCC-R-1 (all scenarios: core makes a candidate; non-core only, BUT not in "N not resubmitted" or the hero counts; withdrawn or deleted; pinned version; AND IT MUST use one definition; AND IT MUST leave the other moves and the normal load unchanged), RCC-R-2 (codes match counts; AND IT MUST keep the existing fields), RCC-NFR-1, RCC-NFR-2
- **Design refs:** §3, §5, §6.1–6.3, §8, DD-1..DD-4, DD-6; P-1..P-10, P-13, P-14
- **Scope:**
  - `server/src/ingestion/loads.store.ts`: `buildEarlyCandidateCodes(timelineId, opts?)` / `findEarlyCandidateCodes(timelineId, opts?)` with `coreCommentsOnly`. When it is on, the returned branch gains the `EXISTS` of §6.1. When it is off, the statement is today's, byte for byte.
  - `server/src/ingestion/loads.service.ts`: `countEarlyCells` passes `coreCommentsOnly: inLeadWindow(bundle.steps, nowMinute)`; `EarlyReadinessCellView` gains `backCodes?` / `waitingCodes?`.
  - `server/src/ingestion/load-runner.ts`: compute `run.catchUp` before `keepEarlyCandidates` and pass it through.
  - `server/src/ingestion/early-readiness.ts`: `backCodes` / `waitingCodes` per cell, sorted.
  - `server/src/ingestion/models/early-readiness.model.ts`: Swagger fields.
  - `server/test/support/in-memory-loads.ts`: same option, over a seedable set of core-commented codes (P-13).
  - Not touched: the client, migrations, the round-1 end rule.
- **Backend route:** lead `nestjs-data` (statement) · support `nestjs`, `nestjs-testing` · test-first
- **Tests:**
  - `loads.store.early-readiness.spec.ts`:
    - With the option off, the SQL text equals today's.
    - With the option on, the SQL contains the `EXISTS` with `round = 1`, `deleted_at IS NULL`, `state <> 'withdrawn'`, `is_core`, the join on `cycle_id` + `number` and `result_type_key`. The carried branch has no `EXISTS`.
  - `early-readiness.spec.ts`: `backCodes` / `waitingCodes` per cell match the counts (2 back + 1 waiting → 2 + 1 codes, sorted).
  - `loads.service.early-readiness.spec.ts`: in the Lead window the store is called with `coreCommentsOnly: true`; in the programs window with `false`. A cell with only a non-core result is absent from cells and from `totals`.
  - `load-runner.early.spec.ts`: a catch-up run asks for core-only candidates and takes the core result, not the non-core one, from the same feed. A step-2 → 3 early run asks with `false`.
  - An e2e in `regression-without-step-two-move.e2e-spec.ts` (or the catch-up e2e): in step 3, seed one core and one non-core returned, resubmitted result. The readiness counts 1 back with codes `[core]`, and the start moves only the core one.
- **Verification:** `cd server && npx vitest run src/ingestion` · `npx vitest run --config ./vitest.config.e2e.ts` · `npm run build`
- **Falsifier:**
  - Drop the option from the runner call → the runner spec takes the non-core result (red).
  - Pass `true` outside the Lead window → the step-2 → 3 service spec is red.
  - Remove `state <> 'withdrawn'` → the store SQL-text spec is red.
  - Join on today's version instead of the pinned number → the store spec is red.
- **Red run:** predicted — greenfield artifact (observed in T-1); quote the first behavioral red in `execution.md`.
- **Disqualifier:** a store spec that only checks that "EXISTS" appears proves nothing about the conditions; it must pin each condition. No spec here runs the SQL: P-12 stays `UNVERIFIED` until the qatest and PROD reads (HITL, Santi). Do not report it as verified.
- **Consumers:**
  - `loads.service.ts`, `load-runner.ts`, `loads.store.early-readiness.spec.ts`, `test/support/in-memory-loads.ts` (P-7).
  - `EarlyReadinessCellView` / `EarlyCellModel` readers (P-8).
  - The existing early specs: `early-readiness*.spec.ts`, `load-runner.early.spec.ts`, `loads.service.early-*.spec.ts`, and the e2e `ingestion-early-*.e2e-spec.ts`, `regression-without-step-two-move*.e2e-spec.ts`. All must stay green.
- **Review:** full — shared statement read by three moves; data-loss-adjacent (who reaches the Lead).
- **Done:** tests above green; existing ingestion unit + e2e green; build green; red quoted; P-12/P-15/P-16 left `UNVERIFIED` with the HITL owner.
- **Skills:** nestjs-data, nestjs, nestjs-testing, tdd

## T-2: Front — "Not back yet" codes in the catch-up drawer

- **Status:** [x] (reviewer PASS, attempt 1; `execution.md`)
- **Size:** S
- **Depends on:** T-1
- **Requirements:** RCC-R-3 (codes shown grouped by program; BUT not in the step-2 → 3 or step-1 → 2 drawers; with no waiting code, no block), RCC-NFR-3
- **Design refs:** §5, §7, §8, DD-5; P-8
- **Scope:**
  - `client/src/app/core/api/loads.models.ts`: optional `backCodes?` / `waitingCodes?` on `EarlyReadinessCell`.
  - `early-copy.ts`: `waitingListTitle` ("Not back yet"), catch-up only.
  - `early-move-drawer.ts`: a muted block below the matrix, one line per program (`SP09: 28859, 28886`), only for the `catch-up` kind with at least one waiting code.
- **Design route:** existing Cycle admin view · page mode: admin tool · `ENV` unchanged · lead `impeccable-bridge` · platform: web · reuse drawer tokens and text sizes
- **Tests:** `early-move-drawer.spec.ts`:
  - In catch-up, readiness cells with `waitingCodes` show "Not back yet" and "SP09: 28859, 28886".
  - The same cells in step-three show no block.
  - In catch-up with empty `waitingCodes`, there is no block.
  - A cell without the field (older server) shows no block and nothing breaks.
- **Verification:** `cd client && npx ng test --include='src/app/pages/workspace/cycle/**/*.spec.ts' --watch=false` · `npx ng build`
- **Falsifier:**
  - Render the block for every kind → the step-three test is red.
  - Read `backCodes` instead of `waitingCodes` → the codes test is red.
- **Red run:** predicted — greenfield artifact (observed in T-2).
- **Disqualifier:** a test that sets the block's input by hand instead of from readiness cells proves nothing about the wiring.
- **Consumers:** `EarlyReadinessCell` readers (`grep -rn "EarlyReadinessCell" client/src`), drawer specs (`early-move-drawer*.spec.ts`).
- **Review:** checklist — additive UI on one kind; the copy is fixed.
- **Done:** tests green, build green; layout checked at the qatest walk (desktop and 390 px).
- **Skills:** angular-developer, tailwind-design-system, impeccable-bridge

## Coverage

| Clause | Task |
|---|---|
| RCC-R-1 all scenarios, BUT not counted, AND one definition, AND other moves unchanged | T-1 |
| RCC-R-2 codes match counts, AND existing fields kept | T-1 |
| RCC-R-3 codes shown, BUT not in other drawers, empty → no block | T-2 |
| P-12, P-15, P-16 (HITL before any PROD move) | Santi, after T-1 on qatest and before the move on PROD |
