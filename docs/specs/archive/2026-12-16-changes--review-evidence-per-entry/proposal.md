# Proposal — Review evidence per complementary entry (QA-15 back)

## Document Control

| Field | Value |
|-|-|
| Spec Path | `changes/review-evidence-per-entry` |
| Slug | `review-evidence-per-entry` — derived from the branch name the brief mandated |
| Type | Change |
| Deliverable | software |
| Stack (detected) | NestJS (`server/package.json`) → nestjs, nestjs-testing · Angular (`client/package.json`) → angular-developer (not touched by this change) |
| Approval Mode | gated — Santi approves each gate |
| Requirement source | QA task list QA-15 (Edwin 3 + F-071); Yeck, Slack 15-dic-2026 08:55: "the back data to know which evidence belongs to each complementary innovation / enabler"; Santi's brief 15-dic-2026 |
| Technical decision | `onecgiar-qa-a1` (coordinator, delegated by Santi), 15-dic-2026: QA-only option, with three conditions (see Recommended Approach) |
| Visual source | None — back-end only; the front table already exists (`feat/review-evidence-more-fields`) |
| Branch | `feat/review-evidence-per-entry` from `origin/staging` (worktree `D:\PRMS\onecgiar_qa-evidence`) |
| Depends on | none · Parallel-safe: yes (no migration, no shared API change beyond one additive property) |
| Author | Santi Sánchez (back-end) with Claude |
| Date | 2026-12-15 |

## Intent

Let the review page say **which** complementary innovation / enabler / solution each row of the step 3 table is, so the evidence already shown on that row is attributed to a named innovation instead of "01, 02…".

## Problem / Current Behavior

- The evidence per entry is already in the snapshot: each `ipsr_step_3.complementary_components` entry carries its own `readiness_evidences` and `use_evidences` (catalog subfields, `server/src/admin-config/field-config/fixtures/reporting-qa-catalog-2026.json`, field `ipsr_step_3.complementary_components`; Reporting spec `onecgiar_pr/onecgiar-pr-server/src/api/qa-catalog/qa-results.ipsr-legacy-evidence.28866.spec.ts:139-152`).
- The front already lists them per row (`client/src/app/core/domain/complementary-innovations.ts:87-98`, `client/src/app/pages/workspace/review/review-complementary-table.ts:183-188`).
- What is missing is the **identity** of each entry: the step 3 field has no subfield for the element's result (no id, no title) — its subfields are only the levels, level numbers and evidence lists (`onecgiar_pr/.../definitions/sections/ipsr-step-3.ts:710-800`). So the row header falls back to a generic index: `pad(row.n)` (`review-complementary-table.ts:185`).
- The identity does exist in the same snapshot, in another field: `ipsr_step_2_1.complementary_innovations` entries carry `result` (the element's result id), labelled through `ipsr_bundle_candidates` as `result_code - title` (`onecgiar_pr/.../definitions/sections/ipsr-step-2.ts:128-135`; `values/label-sources.ts:250-255,353`).
- Both fields read the same Reporting rows: table `result_by_innovation_package`, filter `ipsr_role_id = 2, is_active = 1` (`ipsr-step-2.ts:60,179-185`; `ipsr-step-3.ts:703-709`), ordered by primary key (`values/read-plan.ts:375,422`).
- QA ingests every catalog field of a result in its snapshot (field keys are only narrowed for the KP rule read, `server/src/ingestion/loads.service.ts:493`), and the view passes values through unchanged (`server/src/assessment/assessment-view.ts:303-312`).

## Proposed Outcome

The assessment view (reviewer, Lead, Admin) and the program (SP) view return, **on the `ipsr_step_3.complementary_components` field only**, an additive property `entryElements`: one item per entry of `value`, same index, naming the element (`resultId` + `label`). `value` is not changed. When the identity cannot be read with certainty, the property is absent and the front keeps today's numbered rows.

## Scope

- Pure function in `server/src/assessment/` that builds `entryElements` from the snapshot values and labels.
- `ViewField.entryElements?` on the complementary field, set inside `buildAssessmentView` (so both callers get it: `assessment.service.ts:3352`, `sp-view/sp-view.service.ts:404`).
- Fail closed: absent when step 2.1 is missing, not a list, a different length from step 3, or an entry has no usable `result`.
- Unit tests (including the length-mismatch case returning no `entryElements`).
- `front-contract.md` for Yeck with the exact shape and the zip rule.

## Non-Goals

- No change to `client/` (Yeck wires the row header).
- No change to `onecgiar_pr` (the identity subfield in Reporting is the cleaner follow-up, below).
- No migration (0029 stays unused).
- No change to the AI package evidence worker (`ipsr_step_3` bug in memory "AI package evidence bug") — a different read.
- No change to `value`, comment value copies (DD-8), F-064 previous values, or the FR-7 "Reporting now" read.
- Other QA-15 fields (organization types, levels, use numbers, Impact Area tags) — already served by the existing per-field evidence.

## Affected Users, Systems, And Specs

| Who / what | Effect |
|-|-|
| Reviewers, Leads, Admins, programs (SP view) | See which innovation each complementary row is (after Yeck's front change) |
| `server/src/assessment/assessment-view.ts` | New optional property on one field |
| `GET` assessment view and SP view responses | Additive JSON property; old fronts ignore it |
| Specs | QA-15 front specs (`feat/review-field-evidence-links`, `feat/review-evidence-more-fields`); F-066 complementary layout |

## Visual Reference

- Source: None
- Location: —
- Notes: back-end only. The visual (row header with the innovation name) is Yeck's, on the existing table.

## Requirement Delta Preview

### ADDED Requirements

- The view returns `entryElements` on `ipsr_step_3.complementary_components`, aligned by index with `value`, each item `{ resultId, label }`.
- `entryElements` is absent whenever the alignment cannot be trusted (step 2.1 missing / not a list / length differs / an entry lacks `result`).

### MODIFIED Requirements

- None (`value` and every other field are unchanged).

### REMOVED Requirements

- None.

## Approach Options

| Option | How | Pros | Cons |
|-|-|-|-|
| A. QA-only zip (recommended) | QA back aligns step 3 entries with step 2.1 entries by position, in the same snapshot | No Reporting change, no new snapshot needed, works on every package already loaded, no migration | Relies on Reporting reading both lists with the same filter and order — must be documented and mirrored |
| B. Identity subfield in Reporting | Add `result` (element result id, `ipsr_bundle_candidates`) to step 3 entries in `onecgiar_pr` | Identity travels with each entry; no positional inference | Touches Reporting (other team, other deploy), packages need a fresh snapshot, slower |
| C. Inject the name into `value` | Add a key to each step 3 entry in QA | One place for the front to read | Changes `value`: breaks F-064 change detection against older snapshots and comment value copies |

## Recommended Approach

**Option A**, decided by `onecgiar-qa-a1` on 15-dic-2026, with its conditions:

1. `design.md` documents that the zip relies on Reporting reading both lists from `result_by_innovation_package`, role 2, `is_active = 1`, `ORDER BY` primary key, citing the `onecgiar_pr` lines above, and that a change there must be mirrored here.
2. A test for the length-mismatch case returning no `entryElements`.
3. Option B is recorded as the cleaner follow-up (below).

## Risks, Dependencies, And Open Questions

| Item | Note |
|-|-|
| Ordering contract | If Reporting changes the filter or order of either list, the zip could pair the wrong names. Mitigation: fail closed on any length mismatch; documented coupling (condition 1); follow-up B removes it. |
| Same count, different rows | Only possible if the two fields stop sharing the filter; today they share it byte for byte. Not detectable from the snapshot alone — covered by the documented coupling. |
| Missing labels | A snapshot without `ipsr_bundle_candidates` labels → `label: null`, `resultId` still given; the front can show the id. |
| Hidden step 2.1 | QA configuration hides fields from the view, not from the snapshot: the zip reads the snapshot values, so it works even when step 2.1 is Hidden. The label is not a hidden value leak: it is the name of the innovation already listed in the package. — confirm at specify. |
| Follow-up (cleaner) | Option B in `onecgiar_pr`: add the identity subfield to `ipsr_step_3.complementary_components`; then QA reads it directly and drops the zip. |

## Success Criteria

- For a package whose step 2.1 and step 3 lists have the same length, every complementary row in the view response has `entryElements[i] = { resultId, label }` for the same element.
- Mismatch / missing cases return no `entryElements`, and the response is otherwise identical to today.
- `npm test` (server) and `npm run build` (server) green.
- `front-contract.md` lets Yeck wire the row header without reading back-end code.

## Next Step

```text
/akili-specify changes/review-evidence-per-entry
```
