# Round-2 catch-up: only results with round-1 core comments — Design

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/round-two-core-comments-only` |
| Status | Draft, awaiting Santi at the Phase 2 gate |
| Depth | Standard |
| Approval Mode | gated |
| Stack skills | Back: `nestjs`, `nestjs-data`, `nestjs-testing`. Front: `angular-developer`, `tailwind-design-system` |
| Requirements | RCC-R-1..3, RCC-NFR-1..3 |

## 1. Executive summary

- **One SQL condition.** `findEarlyCandidateCodes` takes an option `coreCommentsOnly`. When it is on, a returned round-1 row qualifies only if an `EXISTS` finds a live round-1 comment on a field that is core in the assessment's pinned version for the row's result type. Carried rows are unaffected.
- **Both callers pass the option** from the same window test: the readiness passes `inLeadWindow`, and the run passes `run.catchUp`, which is now computed **before** the candidates are kept.
- **Codes per cell.** `earlyReadiness` adds `backCodes` and `waitingCodes` to every cell.
- **Drawer block.** In catch-up, the drawer lists the waiting codes by program.

## 2. Architecture overview

```mermaid
flowchart LR
  Store["loads.store findEarlyCandidateCodes(timelineId, {coreCommentsOnly})"] --> Svc["loads.service countEarlyCells: coreCommentsOnly = inLeadWindow"]
  Store --> Run["load-runner keepEarlyCandidates: coreCommentsOnly = run.catchUp (computed first)"]
  Svc --> ER["earlyReadiness: counts + backCodes / waitingCodes per cell"]
  ER --> API["GET early-readiness (additive)"]
  API --> Drawer["early-move-drawer (catch-up): Not back yet block"]
```

## 3. Directory structure (touched)

| File | Change |
|---|---|
| `server/src/ingestion/loads.store.ts` | `buildEarlyCandidateCodes` / `findEarlyCandidateCodes` get the `coreCommentsOnly` option (interface and implementation) |
| `server/test/support/in-memory-loads.ts` | Same option. The fake holds no comments or config versions (J-1, P-13), so it gets a seedable set of "core-commented" result codes; with the option on, a returned code qualifies only if it is in that set. The e2e therefore prove the wiring, not the SQL |
| `server/src/ingestion/loads.service.ts` | `countEarlyCells` passes `inLeadWindow(bundle.steps, nowMinute)`; the readiness and the start gate (`judgeEarlyStart`) both go through it (P-14); `EarlyReadinessCellView` gains `backCodes?` / `waitingCodes?` (J-7) |
| `server/src/ingestion/load-runner.ts` | Compute `run.catchUp` before `keepEarlyCandidates`; pass it to the store |
| `server/src/ingestion/early-readiness.ts` | `EarlyCellCounts.backCodes` / `waitingCodes` |
| `server/src/ingestion/models/early-readiness.model.ts` | Swagger fields on `EarlyCellModel` |
| `client/src/app/core/api/loads.models.ts` | Optional `backCodes?` / `waitingCodes?` on `EarlyReadinessCell` |
| `client/src/app/pages/workspace/cycle/early-copy.ts` | `waitingListTitle` copy (catch-up only) |
| `client/src/app/pages/workspace/cycle/early-move-drawer.ts` | Catch-up block listing waiting codes by program |
| Specs | store statement spec, readiness spec, runner spec, service early-readiness spec, drawer spec, e2e catch-up |

## 4. Data model

No change.
- Read: `assessment_comments` (`round`, `field_key`, `state`, `deleted_at`, `assessment_id`) → `result_assessments` (`timeline_result_id`, `field_config_version` number) → `field_config_versions` (`cycle_id`, `number`) → `field_config_version_items` (`version_id`, `result_type_key`, `field_key`, `visibility = assessed`, `is_core`).

## 5. API

`GET /timelines/:id/loads/early-readiness`: every cell gains `backCodes: number[]` and `waitingCodes: number[]`, sorted ascending; existing fields are unchanged (RCC-R-2, RCC-NFR-1). `POST /timelines/:id/loads` is unchanged; only its candidate set narrows in the Lead window.

## 6. Backend module design

### 6.1 Core condition (RCC-R-1)

| Element | Rule |
|---|---|
| Applies to | The **returned** branch of the candidate statement only; the carried branch (`ended_at IS NULL`, mark set) is untouched (Q-2 default) |
| Comment | Same membership (the round-1 row), `round = 1`, `deleted_at IS NULL`, `state <> 'withdrawn'` |
| Core | The item of the version `(cycle_id of the row, number = assessment.field_config_version)`, with `result_type_key` = the row's type, `field_key` = the comment's, `visibility = 'assessed'` and `is_core = true` |
| Off | `coreCommentsOnly` false or absent: the statement is byte-for-byte today's (step-1 → 2, step-2 → 3) |

### 6.2 Window source (one per caller, same test)

- **Readiness.** It passes `inLeadWindow(bundle.steps, nowMinute)`, the same value it already passes as `allowWaiting`.
- **Run.** It reads its steps and sets `run.catchUp` **before** `keepEarlyCandidates` (today it does so after, `load-runner.ts:266-272`), then passes `run.catchUp`. The statement and the run's later uses of `catchUp` (no `movedEarlyAt` stamp, the Reporting check) are unchanged.

### 6.3 Codes per cell (RCC-R-2)

`earlyReadiness` pushes the code into `backCodes` where it increments `resubmitted` or `carried`, and into `waitingCodes` where it increments `waiting`. Both lists are sorted at the end. `moved` keeps its count only.

## 7. Frontend

- **Where.** In the drawer, kind `catch-up` only: below the matrix and above the hero, a muted block titled `Not back yet`. It has one line per program, `SP09: 28859, 28886`, built from the cells' `waitingCodes` and grouped by `programCode`. The title is neutral on purpose: `waiting` also counts results that are not listed, listed twice or held elsewhere (`client/src/app/core/api/loads.models.ts:153-156`, J-6).
- **When hidden.** The block is hidden when the list is empty and in the other kinds.
- **Styling.** Existing drawer tokens and text sizes; no new layout; English.
- **Design route.** Existing Cycle admin view · page mode: admin tool · `ENV` unchanged · platform: web.

## 8. Shared contracts

Additive optional fields on `EarlyReadinessCell` (client) and `EarlyCellModel` (server Swagger). The store method gains an optional second argument, so existing callers and the in-memory store keep today's rule by default.

## 9. Design decisions

| ID | Decision | Why | Rejected |
|---|---|---|---|
| DD-1 | Filter in the candidate **statement** (SQL `EXISTS`), behind an option | One definition for the readiness and the run (S-2/DD-4 of move-ahead-early); one statement (RCC-NFR-2) | A second pass in TypeScript per code (round trips; two definitions) |
| DD-2 | Core read from the **pinned** version of the round-1 assessment | The assessors judged under that version; a later config edit must not change who qualifies | Today's effective config (moves with edits) |
| DD-3 | Carried rows exempt (**unconfirmed default**, Q-2 still open, J-11) | Proposal Q-2 default: MG's rule speaks of returned results with comments; carried ones are unfinished. Timeline 2 has none (35 finished, 0 pending, PROD Results 2026-12-18) | Requiring a core comment on carried (might drop an unfinished core review) |
| DD-4 | `run.catchUp` computed before keeping candidates | The run's filter must use the same window as its readiness; today it is computed after | A separate window read inside `keepEarlyCandidates` (two reads, can split across a minute) |
| DD-5 | Codes in the readiness, shown only in the catch-up drawer | MG asked to see which are not resubmitted; other moves have no such need | A new endpoint (new route, NFR-1) |
| DD-6 | Live = not withdrawn and not deleted, any other state | Same as the round-1 `returned` rule's "non-withdrawn comment" plus the export's default exclusion of deleted ones; matches the 18/9 PROD split | Only `open` (most commented results are already answered by the SP: accepted/disagreed) |

Reversion challenge: DD-1 narrows the catch-up (RTM-R-2/R-6), which shipped today. **What does removing this break?** The 9 non-core results in timeline 2 stop being movable by the button. That is the requested behavior (MG, 2026-12-18). The step-2 → 3 and step-1 → 2 moves are untouched because the option is off outside the Lead window.

## 10. Premise Ledger

Count: 12 verified · 4 `UNVERIFIED` (High: 3, Low: 1). Judgment Day round 1 (`judgment.md`) added P-13..P-16 and corrected P-3, P-8 and P-11.
Blast-radius triggers: `consumer` (store method signature, readiness response shape) → P-7, P-8, P-13; `live-path` (Admin taps "Bring into round 2") → P-9, P-14; `shared-state` (the candidate statement is shared by three moves) → P-6.

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | The candidate statement is `buildEarlyCandidateCodes`, with a returned branch and a carried branch | location | `server/src/ingestion/loads.store.ts:727-761` | `9adc331a` | DD-1 site changes (Low) | — |
| P-2 | A round-1 result ends `returned` on any non-withdrawn comment | location | `server/src/assessment/assessment-rules.ts:44-48` `endOnFinish` | `9adc331a` | No need for the filter (High) | — |
| P-3 | An assessment pins its config as a version **number**, resolved to the version row by `(cycle_id, number)`; one assessment per round-1 membership | location | `server/src/database/drizzle/schema/result-assessments.ts:56-59`, unique `(membership, step)` `:77-80`; the round-1 join `server/src/assessment/assessment.store.ts:927-933` | `9adc331a` | DD-2 join wrong (High) | — |
| P-4 | Core is `field_config_version_items.is_core`, keyed by `version_id`, `result_type_key`, `field_key` | location | `server/src/database/drizzle/schema/field-config-version-items.ts:25-29` | `9adc331a` | DD-2 join wrong (High) | — |
| P-5 | A comment carries `round`, `field_key`, `state` (with `withdrawn`), `deleted_at`, `assessment_id` | location | `server/src/database/drizzle/schema/assessment-comments.ts:54-75` | `9adc331a` | DD-6 condition wrong (High) | — |
| P-6 | The candidate statement feeds the step-1 → 2 / step-2 → 3 early moves and the catch-up, through the readiness and the run only | shared-state | `grep -rn "findEarlyCandidateCodes\|buildEarlyCandidateCodes" --include=*.ts server` → `load-runner.ts` ×2, `loads.service.ts` ×1, `loads.store.ts` ×4, `loads.store.early-readiness.spec.ts` ×1, `test/support/in-memory-loads.ts` ×1 | `9adc331a` | A missed caller keeps the old rule (Low: option defaults off) | — |
| P-7 | Readers of the store method: the service, the runner, the store spec, the in-memory store | consumer | same grep as P-6 | `9adc331a` | Build break (Low: optional arg) | — |
| P-8 | Readers of the readiness cell shape: client `EarlyReadinessCell` (`loads.models.ts:162`), server view `EarlyReadinessCellView` (`loads.service.ts:210-221`), server `EarlyCellModel` (`models/early-readiness.model.ts:29`); the service spreads `...cell` into the answer | consumer | `server/src/ingestion/loads.service.ts:677-684`; `grep -rn "EarlyReadinessCell" client/src` | `9adc331a` | Codes not typed or not exposed (Low) | — |
| P-9 | The readiness already passes `inLeadWindow` as `allowWaiting`; the run sets `catchUp` after `keepEarlyCandidates` | live-path | `server/src/ingestion/loads.service.ts:721-728`; `server/src/ingestion/load-runner.ts:266-272` | `9adc331a` | DD-4 shape (Low) | — |
| P-10 | The strip's "N not resubmitted in this timeline" is built from the cells' counts (`totals`) | location | `server/src/ingestion/loads.service.ts:681` `earlyTotals(counted)` | `9adc331a` | Line not narrowed (Low) | — |
| P-11 | Timeline 2 (PROD) has no carried rows: 0 pending, 35 finished of 37 | data-env | PROD Results page, December testing batch, read 2026-12-18 09:30 ("0 pending · 35 finished · 37 in this timeline") | — (PROD UI read, not a repo fact) | DD-3 matters now (Low) | — |
| P-12 | On real MySQL, the `EXISTS` returns, for timeline 2, exactly the core-commented returned codes (back + waiting codes ⊆ the 18 of `judgment.md` J-3, none of the 9) | data-env | `UNVERIFIED — confirm at source before relying on it` | — | Wrong move in PROD (High) | No automated gate runs the SQL (J-2). (1) qatest: a readiness read on a timeline **in its Lead step** with mixed core/non-core comments, codes compared one by one with its comments export. (2) PROD, before any move: readiness codes compared with the 18/9 list (Santi, HITL) |
| P-13 | The in-memory loads store holds no comments, assessments or config versions | consumer | `server/test/support/in-memory-loads.ts:96-116, 280-294`; comments live in `test/support/in-memory-assessment.ts:501`, versions in `in-memory-field-config.ts:116-117` | `9adc331a` | Fake needs a seeded set (Low) | — |
| P-14 | The start gate (`judgeEarlyStart`) also counts through `countEarlyCells`, with `nowInRome(now)`; the run uses `nowInRome(load.startedAt)`, and both read the same minute under the start's lock | live-path | `server/src/ingestion/loads.service.ts:879`; `server/src/ingestion/load-runner.ts:273` | `9adc331a` | A start at a minute boundary judges one window and runs another (Low: Known limit of RTM, `started_at` is the judged minute) | — |
| P-15 | The 18/9 baseline holds under the **pinned** version: the round-1 assessments of timeline 2 pinned the version that is current today | data-env | `UNVERIFIED — confirm at source before relying on it` | — | Baseline ambiguous (High) | PROD: Fields "published version" and its date vs the round-1 assessments' dates (01–09 Dec), before any move (Santi, HITL) |
| P-16 | No non-core result of timeline 2 was moved by today's button, and the readiness gap (27 returned vs 26 candidates) is one result held elsewhere or already in round 2 | data-env | `UNVERIFIED — confirm at source before relying on it` | — | A non-core result already sits in round 2 for the Lead (High) | PROD Cycle load history of timeline 2 before the deploy: any catch-up load and its codes (Santi, HITL) |

## 11. Budget

| Item | Estimate |
|---|---|
| Tasks | 2 (T-1 back: rule + codes; T-2 front: drawer block) |
| LOC | ~260 (≈90 production, ≈170 tests) |
| Review rounds | 3 |
