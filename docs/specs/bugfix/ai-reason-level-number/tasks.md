# IRL / IUL reason check reads the level number (ITSM-1833) — Tasks

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-reason-level-number` |
| Depth | Lite · Bug Mode |
| Branch | `fix/ai-reason-level-number` (from `origin/staging`) |
| Base | `de9a982` |
| Budget (design § 12) | 3 tasks · ~100 production + ~260 test LOC · 1 review round per task (+1 margin) |
| Node | Server: Node 20 (`C:\nvm4w\nodejs`). Client: Node ≥ 22 (`C:\Program Files\nodejs`, v26). The Angular CLI refuses Node 20 (observed 2026-12-06) |

## Dependency graph

```
T-1 (server: map, reader, view member) ─┬─> T-2 (server: AI event route)
                                        └─> T-3 (client: read the member)
T-2 + T-3 ─> G-1 (HITL on qatest, Santi)
```

T-2 and T-3 touch different packages and may run in parallel after T-1.

## T-1: Map each AI level field to its PRMS number and expose it on the review field

- **Status:** [x]
- **Size:** S
- **Depends on:** none
- **Requirements:** FR-1 (server side of every scenario: the level is the number, never `18` / `6`); FR-2 (Scenario: Snapshot loaded before 2026.40, server side; BUT must NOT fall back to the raw value or its label); NFR-1; NFR-3
- **Design refs:** design.md § 3 rows 1, 2, 2b · DD-1 · DD-2 · § 9 · P-5, P-6, P-9, P-16, P-17
- **Scope:** `server/src/ai-suggestions/ai-config.ts` (map + pure reader next to `AI_LEVEL_FIELDS`); `server/src/assessment/assessment-view.ts` (`ViewField` optional member; `shape` conditional spread for `AI_LEVEL_FIELDS` only); `server/src/assessment/models/assessment.model.ts` (`AssessmentFieldModel` optional `reportedLevel`). Not touched: `server/src/ai-suggestions/contract/**`, `server/src/database/**`, the client.
  - Backend route: lead `nestjs` · tests `nestjs-testing` · test-first (`tdd`).
- **Tests:** `server/src/ai-suggestions/ai-config.spec.ts`: the exact key strings (PRMS `qa-catalog.en.md` v1.36 / v1.40); every `AI_LEVEL_FIELDS` member has a mapping; reader cases 7 → 7, 0 → 0, `null`, absent key, `10`, `-1`, `7.5`, `'7'` → null, and value `18` with no number → null. `server/src/assessment/assessment-view.spec.ts`: IRL with value 18 and number 7 → `reportedLevel: 7`; IUL with value 6 and number 5 → `5`; a non-level field carries no `reportedLevel` key. SP view spec (`server/src/assessment/sp-view/`): SP JSON of IRL carries the member, and the CSV output is unchanged.
- **Verification:** `cd server && npm run build && npx vitest run src/ai-suggestions src/assessment` (Node 20), then the full `npm test` once (P-9).
- **Falsifier:** (1) swap the two map values → the IUL case (value 6, number 5) reads IRL's absent key → null ≠ 5, red. (2) Make the reader return `values[fieldKey]` (the raw value) → IRL case gives 18 ≠ 7, red. (3) Drop the `AI_LEVEL_FIELDS` condition in `shape` → the non-level field gains the key, red.
- **Red run:** predicted — greenfield artifact (observed in T-1). The reader and the member do not exist at `de9a982`. T-1 must quote in `execution.md` the red of the IRL view case (expected `reportedLevel: 7`, received `undefined`) before writing the code.
- **Disqualifier:** a fixture whose raw value equals its number (e.g. value 7, number 7) cannot tell the two readings apart, so a green on it is not evidence. Every level fixture uses value ≠ number.
- **Consumers:** `server/src/assessment/assessment-view.spec.ts`, `assessment-view-ppu.spec.ts`, `assessment-view-tpb.spec.ts`, `assessment.service.spec.ts`, `sp-view/sp-csv.spec.ts`, `field-config/field-config-diff.spec.ts`, `server/test/assessment-round-two-ppu-reporting.e2e-spec.ts`, `server/test/assessment-round-two-view.e2e-spec.ts:520` (Swagger `required` list; an optional member must not enter it) — P-9, P-17, `grep -rln "notApplicable"` as run at `de9a982`.
- **Review:** checklist. It is an additive member with a pure reader, and the risk is the key strings, which the tests pin.
- **Done when:** the red is quoted; the reader and member tests are green; server build and full `npm test` are green; the 3 falsifiers have been run and observed red, and then reverted.
- **Skills:** nestjs, nestjs-testing, tdd

## T-2: Check the reason and record `shown` against the snapshot level

- **Status:** [ ]
- **Size:** M
- **Depends on:** T-1
- **Requirements:** FR-3 (both scenarios; BUT must NOT refuse with `reported_level_mismatch` whatever the worker stored; AND IT MUST read from the snapshot, never from the request); FR-4 (Scenario: Shown on 31823; BUT must NOT record the worker's `reportedValue`); FR-2 (server: no number → refuse / record null); NFR-2; NFR-4
- **Design refs:** design.md § 3 rows 3, 4, 5 · DD-3 · DD-4 · DD-5 · P-2, P-7, P-12..P-15
- **Scope:** `server/src/assessment/assessment.service.ts` (public `snapshotValuesFor(membership)` over the private `snapshotOf`); `server/src/assessment/ai-suggestions-rules.ts` (`checkAboveAi` takes the snapshot level; it no longer reads `item.reportedValue`); `server/src/assessment/ai-suggestions.service.ts` (`record`: the read goes inside the two cases, level fields only; on a snapshot miss, log `ai_level_snapshot_missing` and use null). Not touched: the DTO, the usage store, the schema, `contract/**`.
  - Backend route: lead `nestjs` · tests `nestjs-testing` · test-first (`tdd`).
- **Tests:** `ai-suggestions-rules.spec.ts:288-338` rewritten. Stored `reportedValue: 18` with snapshot level 7, AI 4 → null (accepted). Snapshot level 7, validated 8 → `reported_level_mismatch`. Snapshot null → `reported_level_mismatch`. The refusal order is unchanged. New `server/src/assessment/ai-suggestions.service.spec.ts`: `shown` on IRL records the snapshot level 7 when the item holds 18; `copied` and non-level fields read no snapshot (the read counted on the fake); a snapshot miss gives `validated_above_ai` refused, `shown` null, and one error log. `server/test/ai-suggestions.e2e-spec.ts:350, 372, 494, 707, 729`: the fixtures give snapshot `_number` values, and the item `reportedValue` is set ≠ the number.
- **Verification:** `cd server && npm run build && npm test && npm run test:e2e` (Node 20; e2e per the project's e2e setup).
- **Falsifier:** (1) restore `event.validatedLevel !== item.reportedValue` → the 31823 rule case gives `reported_level_mismatch`, red. (2) Take the level from `event.validatedLevel` instead of the snapshot → the "validated 8" case is accepted, red. (3) Move the snapshot read above the `switch` → the "copied reads no snapshot" count is 1, red.
- **Red run:** observed at `de9a982` (temporary probe `src/assessment/zz-red-probe.spec.ts`, deleted after the run): `checkAboveAi({fieldKey:'innovation_dev.readiness_level', suggestedValue:4, reportedValue:18}, {aiLevel:4, validatedLevel:7, reason:'evidence holds'})` → `AssertionError: expected 'reported_level_mismatch' to be null`.
- **Disqualifier:** a fixture whose item `reportedValue` equals the snapshot number makes the old and the new code read the same, so a green there is no evidence. An e2e green whose snapshot fake has no `_number` key proves only the null path.
- **Consumers:** `checkAboveAi`: `ai-suggestions.service.ts:26, 204`, `ai-suggestions-rules.spec.ts:11, 288-338` (P-7). `AssessmentService` fakes in the AI unit and e2e suites gain `snapshotValuesFor`.
- **Review:** full. This is the server-side guard (the client level must never be trusted), and an event-path change.
- **Done when:** the rewritten rule tests and the new service spec are green; e2e is green; the 3 falsifiers have been run and observed red, and then reverted; the build is green.
- **Skills:** nestjs, nestjs-testing, tdd

## T-3: The client reads the server's reported level

- **Status:** [ ]
- **Size:** S
- **Depends on:** T-1 (member name and type)
- **Requirements:** FR-1 (Scenario: PROD case 31823 — BUT must NOT read `18`; Scenario: Real level 2+ above — the dialog shows 7 and 4; Scenario: IUL — BUT must NOT read `6`); FR-2 (Scenario: before 2026.40 — no dialog; BUT must NOT fall back to the raw value or its label); NFR-3
- **Design refs:** design.md § 3 rows 6, 7 · DD-6 · § 10 · P-3, P-8
- **Scope:** `client/src/app/core/api/assessment.models.ts` (`AssessmentField.reportedLevel?: number | null`); `client/src/app/pages/workspace/review/ai/ai-reason.ts` (`reportedLevelOf` reads the member only). First step: confirm that no store mapper strips the member (`review-store.ts`, filled from `api.view`), which settles P-3. Not touched: `needsReason`, the dialog, the template, spartan, the UI.
  - Design route: n/a — no visual change.
- **Tests:** `ai-reason.spec.ts:103-133` rewritten. Value 18 with labels and `reportedLevel` 7 → 7. Value 6 with no member → null. Members `null`, `10`, `-1`, `7.5`, `'7'` → null. Value 6 with no labels and no member → null. `review-ai-hook.spec.ts:225-228` and the other raw-value cases: IRL with value 18 and `reportedLevel` 7 against AI 7 → `reasonAsk` null. Against AI 4 → `{ reportedLevel: 7, aiLevel: 4 }`. IUL with value 6, member 5, AI 4 → null.
- **Verification:** `cd client && npx ng test --watch=false && npx ng build` (Node ≥ 22).
- **Falsifier:** (1) make `reportedLevelOf` return `levelOf(field.value)` → the 31823 case gives 18 ≠ 7, red. (2) Put back the hotfix (labels → null) → the "AI 4 asks with 7" case gets null, red.
- **Red run:** observed at `de9a982` (temporary probe `src/app/pages/workspace/review/ai/zz-red-probe.spec.ts`, deleted after the run): `reportedLevelOf({ value: 18, labels: { readiness_levels: { '18': 'Prototype' } }, reportedLevel: 7 })` → `AssertionError: expected null to be 7 // Object.is equality`.
- **Disqualifier:** a fixture with `reportedLevel` equal to `value` cannot tell the readings apart. A green under `ng test` alone is not enough: `ng build` (strict types) must also be green, because the runner does not stop on the type of an optional member.
- **Consumers:** `reportedLevelOf`: `ai-reason.ts:46`, `review-ai-hook.ts:8, 129`, `ai-reason.spec.ts:4, 103-133` (P-8). `AssessmentField`: client `review.mapper.spec.ts`, `review.mapper.judge.spec.ts`, `core/domain/evidence-entry.spec.ts` (P-9).
- **Review:** checklist. It is a small pure function and a model member.
- **Done when:** P-3 is settled and recorded; the rewritten tests are green; `ng build` is green; both falsifiers have been run and observed red, and then reverted.
- **Skills:** angular-developer, tdd

## G-1: HITL check on qatest (after T-2 and T-3 reach `dev`)

- **Owner:** Santi. It settles P-11.
- **Check:** after a new load on qatest, open one Innovation Use result and one Innovation Development result whose AI suggestion is available, and read `reportedLevel` in `GET …/assessment`.
  - **Pass:** IUL shows its 0–9 number, and Approve behaves per FR-1. IRL shows a number when the PRMS catalog is ≥ 2026.40; below that it shows null and there is no dialog (FR-2).
  - **Fail:** IUL shows null on a fresh load with catalog ≥ 2026.36. Stop, and do not merge to `staging`.
- **Why manual:** no repo test reaches real TEST snapshots (requirements § 8).

## Coverage (scenario and clause)

| Requirement clause | Owner |
|---|---|
| FR-1 31823: validated with no dialog · BUT not 18 | T-1 (server level), T-3 (client) |
| FR-1 2+ above: the dialog shows 7 / 4 · the reason saves | T-3 (ask), T-2 (save) |
| FR-1 IUL: no dialog · BUT not 6 | T-1, T-3 |
| FR-2 before 2026.40: no dialog · BUT no fallback to the value or label | T-1 (reader), T-3 (client), T-2 (server refuses) |
| FR-3 real gap stored · BUT no `reported_level_mismatch` from `reportedValue` | T-2 |
| FR-3 validated 8 / no number refused · AND IT MUST read from the snapshot | T-2 |
| FR-4 shown records 7 · BUT not `reportedValue` | T-2 |
| NFR-1 contract | T-1 (scope excludes `contract/**`) |
| NFR-2 no rewrite | T-2 (scope excludes the store and schema) |
| NFR-3 builds | T-1, T-2, T-3 |
| NFR-4 one read per event | T-2 (falsifier 3) |
| Real TEST data (§ 8 manual) | G-1 |
