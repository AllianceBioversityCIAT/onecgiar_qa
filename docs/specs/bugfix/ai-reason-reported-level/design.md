# Design — IRL/IUL reason check reads the level, not the option id

## Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-reason-reported-level` |
| Type / Depth | Bug · Lite · Bug Mode |
| Requirements | `requirements.md` (FR-1, FR-2, NFR-1, NFR-2) |
| Skills | `angular-developer` (client only; no backend route) |
| Verified at | `9459374` |
| Judgment | round 1 → fixes J-1…J-10 applied, scoped re-judgment clean: `JUDGMENT: APPROVED` (see `judgment.md`) |

## Executive Summary

A new pure helper in `ai-reason.ts` returns the reported level of a field: from its option label when the field has labels, from the raw value only when it has none, and `null` for anything that is not one integer 0–9. `ReviewAiHook.reasonAsk` uses it instead of `levelOf(field.value)`. A `null` level already means "no reason asked" in `needsReason`, so FR-2 comes from the same change. **No code is written until the real IRL and IUL value and labels are captured from TEST (P-1, gate G-1).**

## Architecture Overview

`review-view.ts:356/363` (Approve / Check all) → `setGreen` `:366` → `ReviewAiHook.reasonAsk` (`review-ai-hook.ts:122-133`) → **new `reportedLevelOf(field)`** → `needsReason` (unchanged) → dialog / direct validation. The event POST (`ai-suggestions-store.ts:172-185`) is unchanged; it sends whatever `reportedLevel` the ask carries.

## Extended Directory Structure

| File | Change |
|---|---|
| `client/src/app/pages/workspace/review/ai/ai-reason.ts` | add `reportedLevelOf`; `levelOf` and its tests (`ai-reason.spec.ts:93-99`) unchanged |
| `client/src/app/pages/workspace/review/ai/review-ai-hook.ts` | line 128 calls `reportedLevelOf(field)` |
| `…/ai/ai-reason.spec.ts`, `…/ai/review-ai-hook.spec.ts` | regression tests with the captured real value/labels |

## Data Model / API / Backend / Shared Contracts

None. Client only (NFR-1). The AI contract under `server/src/ai-suggestions/contract/**` is untouched.

## Frontend Component Architecture

No UI change. The dialog keeps its copy and shows the level the ask carries (`ai-reason-dialog.ts:89` input, `:103` copy; `review-view.html:264-265` binds it).

## Gates

| Gate | When | Pass | If it fails |
|---|---|---|---|
| **G-1** (P-1) | T-1 step 1, before any code | The real IRL **and** IUL `value` (type) and `labels` (list keys and label text) of one result are captured from TEST and quoted in `execution.md`. The level number is readable by one unambiguous pattern. | Labels absent, or no readable level → **stop**, report to Santi. Do not ship FR-2 alone without his decision (it would turn off every IRL/IUL reason). |
| **G-2** (P-2) | HITL pause after T-2, on TEST | A result with a real gap (label level ≥ AI + 2): Save returns 2xx and the field validates. | 4xx `reported_level_mismatch` → **stop, Pivot Protocol**: the worker stores something other than the label level; the approach is reopened (back to the AI-contract option). The build is not merged to `staging`. |

## Design Decisions

| ID | Decision | Covers | Rejected |
|---|---|---|---|
| DD-1 | **Label first.** When `labels` has at least one list, look up `String(value)` in **every** list. The level is read from the label(s) found. The result is `null` when: the value is `null`/`undefined` (not applicable) or not a scalar (array/object); no list has the id; the label is `null` or empty; or labels in different lists give different levels. The raw value is never used as a level when labels exist. | FR-1, FR-2 | Raw value first: an id ≤ 9 (older catalogs) would pass as a wrong level. One named list: the list name is not known (G-1 will show it, but scanning all is the precedent in `reportedCategory`, `review-ai-hook.ts:170-174`). |
| DD-2 | **Raw value only without labels.** `labels` null or with no lists: `levelOf(value)`, and the 0–9 bound is applied **inside `reportedLevelOf` only**. `levelOf` keeps its current contract. | FR-1 (kept behavior), FR-2 | Bounding `levelOf` itself: it changes an exported helper and its tests for no gain. |
| DD-3 | **Unreadable → `null` → no ask.** `needsReason` already returns false on `null` (`ai-reason.ts:18`). | FR-2 | Ask anyway with the id: that is the bug. |
| DD-4 | **Parse rule fixed by G-1.** The level pattern is written to the captured label text. It accepts only one unambiguous integer 0–9 (e.g. a leading `2` or `Level 2`), never a number inside the description. Test fixtures copy the captured text verbatim; none is invented. | FR-1, FR-2 | A generic "first digit" pattern: "…in 3 countries" would be misread. |

**Accepted residual risks:**
- (J-6) A field with **no labels** and an old-catalog id ≤ 9 is still read as a level (DD-2). Accepted: G-1 shows whether IRL/IUL come with labels. If they always do, this path is only the existing test fixtures.
- (J-10) If Reporting later rewords the labels so that the pattern no longer matches, reasons silently stop being asked (FR-2 path). T-2 records it in `docs/ideas.md` as a follow-up: move to the AI-contract option (`reportedLevel` in the worker's view).

**Reversion challenge (Step 2.3):** DD-3 takes away the reason request where the level cannot be read. *What does removing it break?* FR-10/FR-11 collect no reason for those validations. Today they collect none either (every POST fails), so nothing is lost now. The future risk is J-10, and G-1 keeps it from becoming the common case.

## Premise Ledger

Verified 8 · UNVERIFIED 2 (High 2, Low 0)
Blast-radius triggers: `live-path` (user action: Approve / Check all) → P-3; `consumer` (the ask's `reportedLevel` changes meaning for its readers) → P-8. `shared-state`: none apply, because no state, service or signal changes; the hook reads the same `fields()` map (P-10).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | On TEST, IRL and IUL carry `labels` holding their option id, and each label carries the level as one readable 0–9 number | data-env | UNVERIFIED — confirm at source before relying on it. No label text in the repo: searched `readiness_levels\|use_levels`, `Level \d` over `*.ts,*.json,*.md` in the repo (design review, round 1); only invented mocks (`review.mock.ts:230`) | — | High: DD-1/DD-4 have no input; G-1 stops the spec | G-1, T-1 step 1 (Santi captures from TEST) |
| P-2 | The level read from the label equals the worker's stored `reportedValue` | data-env | UNVERIFIED — confirm at source before relying on it. `reportedValue` is `type: any` (`server/src/database/dynamodb/entities/ai-suggestion.entity.ts:33`); the only example is `1` (`server/src/ai-suggestions/contract/examples/ai-suggestion-item.available.json:16`) | — | High: real-gap reasons stay refused; G-2 → Pivot | G-2, HITL pause after T-2 (Santi) |
| P-3 | The reported level is read from the raw value | live-path | `review-view.ts:356,363` → `setGreen :366` → `reasonAsk review-ai-hook.ts:122` → `levelOf(field.value) :128` → `needsReason :130` | 9459374 | — | — |
| P-4 | The API refuses `validatedLevel` > 9 | existence | `server/src/assessment/dto/ai-suggestion-event.body.ts:92-96` (`@Max(9)`) | 9459374 | Low: another cause too; the fix still applies | — |
| P-5 | The `AssessmentField` type allows `labels: { list: { id: label \| null } }` and `value: unknown` | location | `client/src/app/core/api/assessment.models.ts:199,312-314` (type only; whether IRL/IUL carry labels is P-1) | 9459374 | High: DD-1 has no input | — |
| P-6 | `needsReason` returns false for a `null` level | existence | `client/src/app/pages/workspace/review/ai/ai-reason.ts:18` | 9459374 | High: DD-3 needs its own guard | — |
| P-7 | The AI view cannot gain a field without a worker contract change | other | `server/src/ai-suggestions/contract/manifest.json` (sha256 per file); `server/src/ai-suggestions/ai-contract.spec.ts:37-43`; `server/src/ai-suggestions/contract/schema/ai-suggestion-view.schema.json:4` (`additionalProperties: false`) | 9459374 | Low: the AI-contract option would become available | — |
| P-8 | Readers of the reason check and of `reportedLevel` | consumer | `grep -rnE "needsReason\|levelOf\|reasonAsk\|reportedLevel" client/src --include=*.ts --include=*.html` (non-spec) → `ai-reason-dialog.ts:89,103`; `ai-reason.ts:12-33`; `review-ai-hook.ts:7,21,122,128,130,131,138`; `review-view.html:140,264,265`; `review-view.ts:199,287,367,370,379,387,391,393`. Specs: `ai-reason.spec.ts`, `review-ai-hook.spec.ts`, `ai-chip.indicative.spec.ts`. `client/e2e`: no hits | 9459374 | Low: an extra test to update | — |
| P-9 | The server accepts the reason only if `validatedLevel === item.reportedValue` | existence | `server/src/assessment/ai-suggestions-rules.ts:331-333` | 9459374 | Low: P-2 would not matter | — |
| P-10 | Round 1 and round 2 read the same `fields()` map (current `value`/`labels`) and skip non-actionable or already green fields | location | `review-ai-hook.ts:59-64` (map from `view.sections[].fields`), `:127` (actionable / `effectiveValidated` skip) | 9459374 | Low: a round-2 test is added | — |

## Budget (Step 2.4)

| Expected tasks | Expected LOC | Expected review rounds |
|---|---|---|
| 2 | ~80 (≈25 code, ≈55 tests) | 2 |

The estimate matches Lite. It is not a `/akili-quick` case because it changes logic and needs a regression test.
