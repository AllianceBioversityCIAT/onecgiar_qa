# Review evidence per complementary entry (QA-15 back) — Requirements

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/review-evidence-per-entry` |
| Status | Draft — awaiting Santi |
| Type | Change |
| Deliverable | software |
| AI Agent | no |
| Depth | Lite |
| Approval Mode | gated |
| Source | `proposal.md` (approved by Santi, 2026-12-15) · decision `onecgiar-qa-a1` 2026-12-15 |
| Related | QA-15 front: `feat/review-field-evidence-links`, `feat/review-evidence-more-fields`; F-066 complementary layout |
| Last updated | 2026-12-15 |

## 2. Executive Summary

The assessment view and the program (SP) view name **which** complementary innovation / enabler / solution each entry of `ipsr_step_3.complementary_components` is, so the evidence already shown on each row is attributed to a named innovation. Back-end only, additive, fail closed.

## 3. Glossary

| Term | Meaning |
|---|---|
| Complementary field | `ipsr_step_3.complementary_components`: one entry per complementary element of an Innovation Package, each with its levels and its own evidence lists |
| Bundle field | `ipsr_step_2_1.complementary_innovations`: the same elements, each with `result` (the element's result id) |
| Element | `{ resultId, label }` — the element's result id and its display label (`result_code - title`) |
| `entryElements` | The new property: one element per entry of the complementary field's `value`, same index |

## 4. System Context & Scope

- **In scope:** the field shape returned by the assessment view (`assessment.service.ts:3352`) and the SP view (`sp-view/sp-view.service.ts:404`), both built by `buildAssessmentView` (`assessment-view.ts:271`).
- **Out of scope:** `client/`, `onecgiar_pr`, migrations, `value`, comment value copies, F-064 previous values, the FR-7 "Reporting now" read, the AI package worker.
- **Current behavior:**
  - Step 3 entries carry their own `readiness_evidences` / `use_evidences` but no element identity — `onecgiar_pr/onecgiar-pr-server/src/api/qa-catalog/definitions/sections/ipsr-step-3.ts:710-800`.
  - The front numbers the rows generically — `client/src/app/pages/workspace/review/review-complementary-table.ts:185`.
  - Bundle entries carry `result`, labelled by `ipsr_bundle_candidates` as `result_code - title` — `ipsr-step-2.ts:128-135`; `values/label-sources.ts:250-255,353`.
  - The view passes snapshot values through unchanged — `server/src/assessment/assessment-view.ts:303-312`.

## 5. Stakeholders / Personas

| Role | Need |
|---|---|
| Assessor, Lead, TPB, PPU, Admin | Know which innovation a row's evidence supports |
| Program (SP view) | Same, on its own package |
| Yeck (front) | An exact, stable shape to label the rows (`front-contract.md`) |

## 6. Functional Requirements

### FR-1: Each complementary entry names its element

The view SHALL return, on the complementary field, `entryElements`: an array with exactly one item per entry of `value`, in the same order, each `{ resultId: number, label: string | null }` taken from the bundle entry at the same index.

#### Scenario: Lists align

- GIVEN a package snapshot whose bundle field holds 3 entries with `result` 101, 102, 103 and labels `"P-101 - Seed kit"`, `"P-102 - Credit"`, `"P-103 - Training"`
- AND its complementary field holds 3 entries
- WHEN a reviewer or the program opens the view
- THEN the complementary field carries `entryElements = [{101,"P-101 - Seed kit"},{102,"P-102 - Credit"},{103,"P-103 - Training"}]`
- AND `value` is byte-identical to the snapshot's
- BUT it must NOT add `entryElements` to any other field
- AND IT MUST give `label: null` (and keep `resultId`) when the snapshot has no label for that id
- AND IT MUST emit `resultId` as a number even when the snapshot holds the id as a digit string
- AND when both lists are empty, `entryElements` is `[]`

### FR-2: Fail closed when the alignment cannot be trusted

The view SHALL omit `entryElements` (key absent) whenever the pairing is not certain.

#### Scenario: Mismatch

- GIVEN the bundle field is absent, not a list, or holds a different number of entries than the complementary field (e.g. 2 vs 3)
- OR any bundle entry is not an object, or its `result` is not a positive integer (a number, or a digit string without sign, dot, blank or leading zero)
- OR the complementary field's `value` is not a list
- WHEN the view is built
- THEN the complementary field has no `entryElements` key
- AND the rest of the response is identical to today
- BUT it must NOT return a partial or guessed list

### FR-3: Independent of QA visibility of the bundle field

`entryElements` SHALL be read from the snapshot values, so it is returned even when the bundle field is Hidden in the QA configuration; it only appears on the complementary field when that field itself is returned.

## 7. Non-Functional Requirements

| ID | Requirement |
|---|---|
| NFR-1 | Additive and backward compatible: an older front ignores the key; no migration. |
| NFR-2 | Pure and deterministic: same snapshot → same `entryElements`. |
| NFR-3 | Documented in the OpenAPI field model (optional property). |

### Defect classes → gate

| Defect class | Gate |
|---|---|
| Wrong pairing / partial list on mismatch | Unit tests on the pure builder (FR-1, FR-2), `npm test` in `server/` |
| Key leaks onto other fields / `value` mutated | Unit tests on `buildAssessmentView` (FR-1 BUT, FR-3) |
| Shape mismatch with the model / types | `npm run build` in `server/` |
| SP view or round view drops the key | Unit test through the SP view service |
| Reporting changes the filter/order of either list | No automated check — accepted risk, documented coupling in design (P-2, P-3); real data checked on the qatest walk |

## 8. Requirement ID Index

| ID | Title |
|---|---|
| FR-1 | Each complementary entry names its element |
| FR-2 | Fail closed when the alignment cannot be trusted |
| FR-3 | Independent of QA visibility of the bundle field |
| NFR-1..3 | Compatibility, purity, OpenAPI |
