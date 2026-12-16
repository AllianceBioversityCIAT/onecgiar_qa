# Archive Summary — Review evidence per complementary entry (QA-15 back)

**Outcome:** delivered to production. The back end is on `main` through PR #24, merged on 2026-12-16. P-7 was verified on qatest with real data. The front display is Yeck's, from `front-contract.md`.

## 1. Document Control

| Field | Value |
|---|---|
| Spec | Review evidence per complementary entry (QA-15, back end) |
| Owner | Santi (back end) · Yeck (front, from `front-contract.md`) |
| Branch | `feat/review-evidence-per-entry` |
| Archive run | 1 |

## 2. Original Spec Path

`docs/specs/changes/review-evidence-per-entry/`

## 3. Archive Date

2026-12-16

## 4. Final Status

| Gate | Result |
|---|---|
| Design review | Judgment day: `JUDGMENT: APPROVED ✅`, 0 severe findings (`judgment.md`) |
| Tasks | 2 / 2 `[x]`. T-1 Reviewer PASS on attempt 2; T-2 `REVIEW_SKIPPED` (doc, skip-eligible) |
| Merges | dev `cf68ad30` · staging `94dbcff9` · main via PR #24 (2026-12-16) |
| Test report / validation report | None. Accepted by Santi when he approved the archive (2026-12-16): the evidence is the suites and falsifiers in `execution.md` plus the qatest walk (P-7) |

## 5. Requirements Delivered

| Requirement | What it does |
|---|---|
| FR-1 | The complementary field (`ipsr_step_3.complementary_components`) carries `entryElements: [{resultId, label}]`, paired by position with `ipsr_step_2_1.complementary_innovations` |
| FR-2 | Fails closed: on any mismatch the key is absent; `value` is never changed |
| FR-3 | The pairing works even when QA does not show the bundle field |
| NFR-1..3 | Additive and read-only; no migration; no new statement |

## 6. Files Changed Summary

| Area | Files |
|---|---|
| Pairing rule | `server/src/assessment/complementary-elements.ts` (new) and its spec |
| View | `assessment-view.ts` (`shape` gets `pairEntries`, set only on the catalog path), `models/assessment.model.ts` |
| Tests | `assessment-view.spec.ts`, `sp-view/sp-view.service.spec.ts` |
| Docs | `front-contract.md` (endpoints, JSON example produced by the code, absent cases, zip rule) |

Size: about 507 LOC against a ~260 budget. The overrun is tests and was accepted by Santi ("Continua").

## 7. Test Evidence Summary

| Evidence | Result |
|---|---|
| Unit + e2e | 130 unit + 41 e2e passed; `nest build` OK |
| Falsifiers | Length check dropped, key on every field, `resultId` not normalized, catalog gate removed: each went red and was restored |
| qatest walk (2026-12-15) | Package 10212: `entryElements [{resultId: 11532, label: "9064 - …"}]`. The id arrives as a digit string and is normalized to a number |

## 8. Validation Summary

No `/akili-validate` run (accepted). Every premise in the design's Premise Ledger is verified (9 / 9).

## 9. Accepted Warnings Or Follow-Ups

| # | Item | Outcome |
|---|---|---|
| 1 | Advisory: `AssessmentFieldModel.entryElements` repeats the inline type instead of importing `EntryElement` | Accepted; for the next change to that file |
| 2 | Front display of the entry names | Yeck's (`front-contract.md`) |

## 10. Historical Notes

- T-1, attempt 1: the Reviewer found that an `other` field (a catalog without the complementary field) would also get `entryElements`, which violates design §7 (J-8). Attempt 2 fixed this by applying the pairing only on the catalog path.
- 7 full-suite failures (Windows paths, `node:sqlite`) were pre-existing. They also failed on the baseline with the changes stashed.

## 11. Diagrams

None. The spec has no `diagrams/` folder or diagram slot.
