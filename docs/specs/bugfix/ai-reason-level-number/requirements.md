# IRL / IUL reason check reads the level number (ITSM-1833) — Requirements

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-reason-level-number` |
| Status | Approved — Santi, 2026-12-06 |
| Type | Bug |
| Deliverable | software |
| AI Agent | no — the spec changes how the app reads a level; the AI worker is untouched |
| Depth | Lite · Bug Mode |
| Approval Mode | gated |
| Source | `proposal.md` (approved by Santi, 2026-12-06, Option A) · PRMS `qa-catalog.en.md` v1.36, v1.40 |
| Replaces | `bugfix/ai-reason-reported-level` FR-2 (hotfix: a field with labels gives no level) |
| Last updated | 2026-12-06 |

## 2. Executive Summary

The Review page reads the IRL / IUL row id as the reported level, so it asks for a reason that is not needed, and the server refuses it. The `staging` hotfix stops the dialog by never reading a level. This spec reads the real level number that PRMS now sends (`*_level_number`) on the server. The reason dialog then comes back only when the real level is 2+ above the AI level, and the server checks the reason against that same number.

## 3. Glossary

| Term | Meaning |
|---|---|
| Row id | The CLARISA id PRMS stores in the level field (PROD: id 18 = IRL level 7) |
| Level number | The read-only 0–9 value PRMS sends next to the level field: `innovation_dev.readiness_level_number` (catalog 2026.40), `innovation_use.use_level.innovation_use_level_number` (catalog 2026.36) |
| Reported level | The level number of the result's snapshot, or none |
| AI level | `suggestedValue` of an available AI suggestion of kind `level` |

## 4. System Context & Scope

Current behavior (on `staging` at `de9a982`):

- The review field value is the raw snapshot value (the row id): `server/src/assessment/assessment-view.ts:261`.
- The client reads the reported level with `reportedLevelOf`, which returns none for any field with labels, so IRL / IUL never ask: `client/src/app/pages/workspace/review/ai/ai-reason.ts` (`reportedLevelOf`), `review-ai-hook.ts:129`.
- The server refuses `validated_above_ai` when `validatedLevel` differs from the worker's stored `reportedValue`: `server/src/assessment/ai-suggestions-rules.ts:331`. What the worker stores there: `UNVERIFIED — confirm at source before relying on it`.
- The `shown` usage records `reportedLevel` from the worker's `reportedValue`: `server/src/assessment/ai-suggestions.service.ts:173`.
- The snapshot keeps every key PRMS sends under `values`: `server/src/ingestion/reporting-results-feed.client.ts:247`. Whether TEST / PROD snapshots already hold `*_level_number` keys: `UNVERIFIED — confirm at source before relying on it`.

In scope: IRL and IUL (`AI_LEVEL_FIELDS`), server and client.
Out of scope: PRMS, the AI worker and its vendored contract, IPSR step 3 (no AI level field), re-opening results in PRMS, rewriting stored usage rows, the dialog's design.

## 5. Stakeholders / Personas

| Role | What they need |
|---|---|
| Assessor, Lead Assessor | A reason dialog only when the real level is 2+ above the AI's; a reason that saves |
| Admin | FR-11 counts that hold the real reported level |
| Santi (product) | 31823 / 4622 / 31602 no longer flagged falsely |

## 6. Functional Requirements

### FR-1: The reported level is the PRMS level number

For IRL and IUL, the system SHALL take the reported level from the result snapshot's level number for that field, and only when it is one integer 0–9.

#### Scenario: PROD case 31823 — real level equals the AI level

- GIVEN IRL with value `18` (row id) and level number `7`, and an available AI suggestion of level 7
- WHEN the reviewer clicks Approve on IRL (or Check all)
- THEN the field is validated with no reason dialog
- BUT it must NOT read `18` as the level

#### Scenario: Real level 2+ above the AI level

- GIVEN IRL with value `18` and level number `7`, and an AI level of 4
- WHEN the reviewer clicks Approve on IRL
- THEN the reason dialog opens with reported level 7 and AI level 4
- AND the reason saves, and the field is validated

#### Scenario: IUL uses its own number (id = level + 1)

- GIVEN IUL with value `6` (row id) and level number `5`, and an AI level of 4
- WHEN the reviewer clicks Approve on IUL
- THEN the field is validated with no dialog (5 − 4 < 2)
- BUT it must NOT read `6` as the level

### FR-2: No level number → no comparison

When the level number is missing, null, out of 0–9, or not one integer, the system SHALL validate the field with no reason dialog.

#### Scenario: Snapshot loaded before catalog 2026.40

- GIVEN IRL with value `13` and no `innovation_dev.readiness_level_number` key, and an AI level of 2
- WHEN the reviewer clicks Approve on IRL
- THEN the field is validated with no dialog
- BUT it must NOT fall back to the raw value or its label

### FR-3: The server checks the reason against the same number

The system SHALL accept a `validated_above_ai` event only when its validated level equals the snapshot's level number for that field, read on the server.

#### Scenario: Reason for a real gap is stored

- GIVEN a result whose IRL level number is 7, and a stored AI level of 4
- WHEN the client posts `validated_above_ai` with AI level 4, validated level 7 and a one-line reason
- THEN the server stores the event
- BUT it must NOT refuse it with `reported_level_mismatch`, whatever the worker stored as `reportedValue`

#### Scenario: Client sends a level the snapshot does not hold

- GIVEN the same result
- WHEN the client posts validated level 8, or the snapshot has no level number
- THEN the server refuses with `reported_level_mismatch`
- AND IT MUST read the level from the snapshot, never from the request

### FR-4: Usage records the real reported level

A `shown` usage event recorded after this fix SHALL hold the snapshot's level number as the reported level for IRL / IUL, or none when FR-2 applies. A suggestion already shown before the fix keeps its stored row: `shown` is recorded once per suggestion (`uq_ai_usage_once`, `server/src/database/drizzle/schema/ai-suggestion-usage.ts:77-82`), and NFR-2 forbids rewriting it.

#### Scenario: Shown on 31823

- GIVEN IRL with value `18` and level number `7`, and no `shown` row yet for that suggestion
- WHEN the chip is shown to a reviewer
- THEN the usage row records reported level 7
- BUT it must NOT record a value read from the worker's `reportedValue`

## 7. Non-Functional Requirements

| ID | Attribute | Requirement |
|---|---|---|
| NFR-1 | Contract safety | No change to `server/src/ai-suggestions/contract/**` or to the AI view shape. The assessment field gains one optional, additive member. |
| NFR-2 | Data safety | No write to PRMS. Stored usage rows are not rewritten. |
| NFR-3 | Build | `npx ng build` (client) and `npm run build` (server) are green. |
| NFR-4 | Cost | At most one extra snapshot read per `shown` / `validated_above_ai` event; the review page reads nothing new. |

## 8. Defect Classes And Gates

| Defect class | Gate |
|---|---|
| Row id read as the level (client) | Unit tests in `ai-reason.spec.ts`, `review-ai-hook.spec.ts` (`npx ng test`) — 31823 / 4622 / IUL fixtures |
| Wrong key mapping (IRL ↔ IUL number swapped, typo in key) | Server unit test on the mapping with both fields, asserting the exact key strings from PRMS `qa-catalog.en.md` v1.36 / v1.40, plus a test that every `AI_LEVEL_FIELDS` member has a mapping. The repo's catalog fixture (2026.30) holds no `_number` key (`grep -c` = 0), so no fixture-based contract test is possible |
| Server refuses a true reason / accepts a false one | `ai-suggestions-rules.spec.ts` + `server/test/ai-suggestions.e2e-spec.ts` |
| Usage stores the wrong reported level | `ai-suggestions.service` unit test + e2e |
| Type error the test runner misses | `npx ng build`, server `npm run build` |
| Real TEST data lacks the number key, or holds a different shape | **No automated check.** Substitute: manual check on qatest at the HITL pause — open an IUL result and an IRL result after a new load; with catalog < 2026.40, IRL must show no dialog |

## 9. Requirement ID Index

| ID | Title | Tasks |
|---|---|---|
| FR-1 | Reported level = PRMS level number | T-1, T-2, T-3 |
| FR-2 | No number → no comparison | T-1, T-2, T-3 |
| FR-3 | Server checks the reason against the same number | T-2 |
| FR-4 | Usage records the real level | T-2 |
| NFR-1..4 | Contract, data, build, cost | T-1..T-3 |
