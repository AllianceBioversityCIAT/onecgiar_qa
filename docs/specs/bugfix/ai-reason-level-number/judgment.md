# Judgment Day — `bugfix/ai-reason-level-number` design

| Field | Value |
|---|---|
| Target | `design.md` (against `requirements.md`, `proposal.md`), base `de9a982`, working tree 2026-12-06 |
| Mode | judgment_day · two blind read-only judges (akili-reviewer, sonnet; author opus) |
| Round | 1 (no fix round: no severe finding) |
| Skills passed | angular-developer, nestjs |

## Counts

| Class | Count |
|---|---|
| Severe, confirmed by both | 0 |
| Severe, one judge (suspect) | 0 |
| Contradictions | 0 |
| INFO (WARNING / SUGGESTION) | 17 raw → 10 merged |

## Premise Ledger attack

| Row | Judge A | Judge B |
|---|---|---|
| P-1..P-5, P-7, P-8 | confirmed | confirmed |
| P-6 | partly (callers confirmed; SP impact open) | confirmed (impact understated) |
| P-9 | not re-run | not re-run |
| P-10 | not re-run (related grep = 0) | confirmed |
| P-11, P-12 | UNVERIFIED, not refutable | UNVERIFIED, not refutable |

## Merged INFO findings

| ID | Raised by | Finding | Proposed handling |
|---|---|---|---|
| J-1 | A-1, B-1 | §11 count line says 9 verified; the table has 10 | Fix the count |
| J-2 | A-4, B-2 | The SP view spreads `...field` (`sp-view.service.ts:418-420`), so its JSON gains `reportedLevel`; the CSV reads named members only | State it is accepted (the level is already in the snapshot); add an SP test |
| J-3 | A-5, B-4 | No row: `snapshotOf` is private (`assessment.service.ts:3337`); `AiSuggestionsService` already injects `AssessmentService` (`ai-suggestions.service.ts:67`), so there is no DI cycle | Add a row |
| J-4 | A-2 | The `shown` usage row dedupes (`uq_ai_usage_once`, `schema/ai-suggestion-usage.ts:77-82`): a suggestion already shown before the fix keeps its old `reportedLevel`; FR-11 is correct for new `shown` rows only | Add a row; narrow FR-4 to new `shown` rows |
| J-5 | B-5 | No row: the usage store takes `reportedLevel?: number \| null` (`ai-usage.store.ts:33, 75`), column `tinyint unsigned` (`schema/ai-suggestion-usage.ts:69`) | Add a row |
| J-6 | B-6 | DD-3 must read inside the two `case`s, level fields only; a missing snapshot throws a plain Error (`assessment.service.ts:3349`) → 500 | State the place of the read and the snapshot-miss behavior |
| J-7 | B-3 | Swagger `AssessmentFieldModel` (`models/assessment.model.ts:351`) is not in the file list | Add it to §3 |
| J-8 | A-3, B-7 | Tests: there is no `ai-suggestions.service.spec.ts`; files to update are `review-ai-hook.spec.ts:227`, `ai-suggestions-rules.spec.ts:288-338`, and `test/ai-suggestions.e2e-spec.ts:350, 372, 494, 729` (fixtures drive refusals by `reportedValue`) | List them in §4 and the task scopes |
| J-9 | A-6, B-9 | P-3 / P-9 partly not re-run (store mapper; grep keyed on `notApplicable`) | Note it on the rows |
| J-10 | B-8, B-10 | The DD-1 citation for the Hidden drop should be `assessment-view.ts:274-278`; FR-11 drops IRL rows (null) until the 2026.40 reload | Fix the citation; add a note to the risks |

## Fix round 1 (Santi chose "Fix and re-judge", 2026-12-06)

All of J-1..J-10 were applied to `requirements.md` (FR-4 narrowed) and `design.md`. The forward sweep over the spec folder found no stale value.

## Scoped re-judgment 1

| Judge | J-rows | New findings |
|---|---|---|
| A | 10/10 closed | D-1 WARNING (no test for the snapshot-miss path), D-2 citation `:350` → `:351`, D-3/D-4 row order (cosmetic) |
| B | 10/10 closed (J-8 with a gap) | B-11 citation `:350` → `:351`, B-12 e2e lines `:372` and `:707` missing, B-13 P-3/P-9 count as partial, B-14 a null `shown` stays after a miss, B-15 row order (cosmetic) |

Severe: 0 from both judges. Both judges reported the same INFO slip (`:351`). It was applied with the other INFO rows: the `:351` citation, the e2e lines `:372` and `:707`, a test row for the miss path, the DD-3 clause on the null that stays, and "partial" on the count line. The row order is left as it is (cosmetic).

## Status

**JUDGMENT: APPROVED ✅**. Round 1 plus one scoped re-judgment, 0 severe findings at any point.
