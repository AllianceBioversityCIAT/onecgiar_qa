# Review evidence per complementary entry (QA-15 back) — Design

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/review-evidence-per-entry` |
| Status | Draft — awaiting Santi |
| Depth | Lite |
| Requirements | `requirements.md` (approved by Santi, 2026-12-15) |
| Stack skills | `nestjs` (Skill Map); backend route: `nestjs-feature` lead · `nestjs-testing` |
| Last updated | 2026-12-15 |

## 2. Executive Summary

One pure function pairs the complementary field's entries with the bundle field's entries by position, inside the same snapshot, and `buildAssessmentView` puts the result on the complementary field as the optional key `entryElements` — the same "key only on its own field" pattern as `reportedLevel` (`assessment-view.ts:322-324`). Both views and the round view inherit it because they build from, or spread, that field.

## 3. Architecture Overview

Snapshot `values` + `labels` → `complementaryElementsOf(values, labels)` (pure) → `ViewField.entryElements` on `ipsr_step_3.complementary_components` only → assessment view, round view (`assessment-view.ts:804,831` spread the field), SP view (`sp-view.service.ts:421-424` spreads the field). No store, no HTTP change beyond the additive key.

## 4. Extended Directory Structure

| Path | Change |
|---|---|
| `server/src/assessment/complementary-elements.ts` | New — the pure pairing function and its constants |
| `server/src/assessment/complementary-elements.spec.ts` | New — unit tests |
| `server/src/assessment/assessment-view.ts` | `ViewField.entryElements?`; set in `shape` for the complementary key |
| `server/src/assessment/assessment-view.spec.ts` | View-level cases |
| `server/src/assessment/models/assessment.model.ts` | Optional OpenAPI property beside `reportedLevel` |
| `server/src/assessment/sp-view/sp-view.service.spec.ts` | One case: the SP view carries the key |
| `docs/specs/changes/review-evidence-per-entry/front-contract.md` | New — shape and rules for Yeck |

## 5. Data Model

None (no table, no migration; 0029 unused).

## 6. API Design

Additive optional key on the field object of the assessment view and SP view responses:

| Key | Type | Present when |
|---|---|---|
| `entryElements` | array of `{ resultId: number; label: string \| null }`, same length and order as `value` | Only on `ipsr_step_3.complementary_components`, only when FR-1 holds; absent in every FR-2 case |

## 7. Backend Module Design

Pairing rules (`complementaryElementsOf`), in order — any failed rule returns "none" (key absent):

1. The complementary value is a list.
2. The bundle value (`ipsr_step_2_1.complementary_innovations`) is a list of the same length. Two empty lists give `[]` (J-7). Reporting can only make the bundle shorter (a NULL `result_id` drops from it, never from step 3 — P-8), so equal length means no row was dropped.
3. Every bundle entry is an object whose `result`, normalized, is a safe positive integer: a number, or a string of digits with no sign, dot, exponent, blank or leading zero (`"0"`, `"007"`, `1.5`, `-3` fail). `resultId` is always emitted as a number (J-3).
4. Label = `labels.ipsr_bundle_candidates[String(resultId)]`, read with `Object.hasOwn` on both levels, when it is a non-blank string; otherwise `null` (also when `labels` is undefined or the list is missing — J-5).

`shape` in `buildAssessmentView` adds the key only when the field key is the complementary key, the field is present in the snapshot, and the function returned a list — mirroring the conditional spread of `reportedLevel`. It is set in both `assessed` and `view` modes; never on `other` fields (J-8). `values` is never written. The round view needs no change: it spreads the field (`assessment-view.ts:804,831`).

## 8. Frontend / UX Component Architecture

Not in this change. `front-contract.md` tells Yeck to read `entryElements[i]` beside `value[i]` **before** `complementaryEntries` drops empty entries and renumbers (`client/src/app/core/domain/complementary-innovations.ts:106-111`).

## 9. Shared Contracts

`front-contract.md` (exact JSON, absent cases, zip rule, fallback to today's numbering).

## 10. Design Decisions

| ID | Decision | Why | Rejected |
|---|---|---|---|
| DD-1 | Pair by position with the bundle field in the same snapshot | Both lists come from the same Reporting rows, same filter, same order (P-2, P-3); no Reporting change, works on every loaded package | Identity subfield in Reporting — cleaner, recorded as follow-up (proposal); inject into `value` — breaks F-064 and DD-8 copies |
| DD-2 | Sibling key, `value` untouched | F-064 compares values across snapshots and comments copy `value` (`assessment-view.ts:82-83`); a mutated value would read as a change | Mutating each entry |
| DD-3 | Fail closed on any doubt (FR-2) | A wrong name is worse than a number; length check catches any drift that changes counts. Only the bundle can lose a row (P-8), so two offsetting drops cannot happen; a package with a NULL `result_id` element shows numbered rows (today's behavior) | Best-effort partial pairing |
| DD-4 | Read the bundle from snapshot values, not from the view's fields | Works when the bundle field is Hidden (FR-3); configuration hides fields from the response, not from the snapshot (`assessment-view.ts:303,312`) | Requiring the bundle field to be visible |
| DD-5 | Coupling documented here and mirrored | Condition (1) of `onecgiar-qa-a1`. The pairing holds while, in `onecgiar_pr`: (a) both fields read `result_by_innovation_package` with `ipsr_role_id = 2, is_active = 1` (P-2); (b) both are read in one plan group, so one SELECT `ORDER BY` primary key (P-3) — which stays true only while neither field gets a field-level `control_list` and `ipsr_bundle_candidates` is not added to `CLOSED_CONTROL_LISTS` (J-2); (c) step 3's value column stays the primary key (P-8). Any change to (a)-(c) must change this pairing in the same release, or move to the follow-up identity subfield | — |

Reversion challenge (Step 2.3): n/a — nothing already delivered is removed or inverted.

## 11. Budget (tripwire)

| Item | Estimate |
|---|---|
| Tasks | 2 |
| LOC (incl. tests and contract doc) | ~260 (raised from ~220 after judgment J-9) |
| Review rounds | 2 |

## 12. Premise Ledger

Count: 9 verified · 0 `UNVERIFIED` (P-7 settled on the qatest walk, 2026-12-15). Judgment Day 2026-12-15: all rows re-read by two judges, none refuted (`judgment.md`).
Blast-radius triggers: `consumer` — the response shape gains a key (rows P-6); `live-path` and `shared-state` none apply — no user action branch and no shared state changes, only a pure read added to a pure builder.

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | Step 3 complementary entries carry no element identity | existence | `onecgiar_pr/onecgiar-pr-server/src/api/qa-catalog/definitions/sections/ipsr-step-3.ts:710-800` (subfields: current levels, levels, level numbers, evidence lists) | `7a170fea6` | The front could read the identity directly; spec unnecessary (High) | — |
| P-2 | Bundle and complementary fields read the same rows: `result_by_innovation_package`, `ipsr_role_id = 2`, `is_active = 1` | location | `ipsr-step-2.ts:60` (`ELEMENT_FILTER`), `:179-185`; `ipsr-step-3.ts:703-709` | `7a170fea6` | Positional pairing invalid; DD-1 falls (High) | — |
| P-3 | Both fields are one read-plan group (key `table\|fk\|filter`, closed-list predicates included), so one SELECT ordered by primary key ascending, and the resolver keeps that order | data-env | `onecgiar_pr/.../values/read-plan.ts:290-305` (group key), `:375` (`orderBy: plan.primaryKey`), `:422` (`ORDER BY … ASC`); `values/relation.resolver.ts:76-89` (order kept) | `7a170fea6` | Same rows could come in different orders; DD-1 falls (High) | — |
| P-4 | Bundle entries carry `result` (element result id) labelled through `ipsr_bundle_candidates` as `result_code - title` | data-env | `ipsr-step-2.ts:128-135`; `values/label-sources.ts:250-255,353` | `7a170fea6` | Label lookup changes (Low) | — |
| P-5 | The QA snapshot holds every catalog field of the result (not only visible ones) and the view passes values through | data-env | The load sends no `fieldKeys` (`server/src/ingestion/load-runner.ts:487-490`); the other narrowings write no snapshot (`loads.service.ts:493` KP rule read, `assessment.service.ts:3627-3631` "Reporting now"); `assessment-view.ts:274,303-312` passes `values` unfiltered | `fbd41d10` | Bundle may be absent from the snapshot → FR-3 fails, key always absent (High) | — |
| P-6 | Consumers of the field object: assessment view, round view, SP view (spread), SP CSV, client mapper; no e2e pin covers the complementary field | consumer | `rg "buildAssessmentView\(" server/src` → `assessment.service.ts:3352`, `sp-view.service.ts:404`; spreads at `assessment-view.ts:804,831`, `sp-view.service.ts:421-424`; `rg "complementary\|ipsr_step" server/test` → 1 hit, a comment (`round-one-shared-assessment.journey.e2e-spec.ts:121`); client reads `complementary-innovations.ts:106` | `fbd41d10` | A strict pin or CSV column would change (Low) | — |
| P-7 | Real package snapshots on TEST carry `labels.ipsr_bundle_candidates` for the bundle ids (expected: Reporting's label collector walks select subfields with a `control_list`, keys stringified — `label-collector.ts:39-48,62-70`) | data-env | qatest walk 2026-12-15 (dev `cf68ad30`): `GET /api/v1/timelines/57/results/10212/assessment?round=1` → bundle `[{result:"11532",…}]`, complementary `entryElements: [{resultId: 11532, label: "9064 - testing- data platforms for dairy cattle recording…"}]` | dev `cf68ad30` | Labels null → front shows ids only (Low) | qatest walk after deploy to dev: a real package shows a non-null `label` (`onecgiar-qa-a1` / Santi) |
| P-8 | Reporting drops a relation element whose value column is NULL; the bundle's is `result_id` (nullable), step 3's is the primary key (never NULL), so only the bundle can be shorter | data-env | `onecgiar_pr/.../values/relation.resolver.ts:39-43`; `ipsr-step-2.ts:183`; `ipsr-step-3.ts:707` | `7a170fea6` | Offsetting drops could pair wrong names at equal length; DD-3 falls (High) | — |
| P-9 | The table, filter and storage of both fields have not changed since they were catalogued, so every QA snapshot was read with the same pairing | other | `git -C onecgiar_pr log -S"ELEMENT_FILTER" -- …/ipsr-step-2.ts` → only `e4d2a91fc` (2026-10-09); `git log -S"result_by_innovation_package_id'" -- …/ipsr-step-3.ts` → `277df403a` (2026-10-06), `374c63558` (2026-10-09); later commits on both files (`57ac70ee8`, `f106093d4`, `940cc8fee`) do not touch storage or filter | `7a170fea6` | Older snapshots could pair differently (Low: length check still guards) | — |
