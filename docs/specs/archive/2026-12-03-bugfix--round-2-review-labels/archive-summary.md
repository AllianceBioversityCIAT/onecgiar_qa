# Archive Summary — Round 2 review: wrong counts, labels and headings

## 1. Document Control

| Field | Value |
|---|---|
| Original spec path | `docs/specs/bugfix/round-2-review-labels` |
| Archive path | `docs/specs/archive/2026-12-03-bugfix--round-2-review-labels` |
| Archive date | 2026-12-03 |
| Final status | **Done: validated PASS with warnings** |
| Tickets | P2-3912, P2-3916, P2-3917 |
| Branches | Back `fix/review-round2-uat-findings` (Santi) · Front `fix/review-round2-labels-front` (Yeck) |
| Kaizen entry | `docs/specs/kaizen/bugfix--round-2-review-labels.md` |

## 2. Outcome

Six round-2 defects from the UAT are fixed. Each was seen on qatest (dev) on 2026-12-03, except the Lead's finish text, which is covered by specs only. No flow, state or schema changed.

## 3. Requirements Delivered

| FR | What the user sees now | Task |
|---|---|---|
| FR-1 | The Lead's round-2 finish text: "N fields reviewed, M escalated to the TPB." (or "N fields reviewed.") | T-3 |
| FR-2 | "Answered by SP" keeps the program's answer after round 2, the same count as the SP list (10199: 3 = 3) | T-1 |
| FR-3 | The results list says "3 comments" / "No comments", with no "open" | T-4 |
| FR-4 | Help texts say "escalated" and describe round 2; no reachable "highlight" | T-4 |
| FR-5 | TPB and PPU headers show their own step (Step 4 / Step 5) | T-2 |
| FR-6 | Only fields with a case are titled "Escalated comments" / "Cases"; other fields say "Comments" | T-3 |
| FR-7 | The PPU sees "Now in Reporting: Significant" under "Changed in Reporting Tool on …" | T-5, T-6 |

## 4. Files Changed Summary

| Area | Files |
|---|---|
| Server: answered count | new `server/src/assessment/program-side-state.sql.ts`; `sp-view/sp-view.store.ts`; `worklist.store.ts` (+ spec) |
| Server: header step and Reporting value | `assessment.service.ts`, `assessment-view.ts`, `models/assessment.model.ts` (+ unit and e2e specs) |
| Client: review | `review.mapper.ts`, `review-model.ts`, `review-footer.{ts,html}`, `review-view.html`, `review-toc-section.{ts,html}`, `review-field-card.html` (+ specs) |
| Client: texts | `results-table.ts`, `timeline-people.logic.ts`, `overview-live.ts`, `overview-view.ts`, `assessors.models.ts`, `assessor-drawer.ts`; API model `assessment.models.ts` |
| Docs | `docs/sp-view/README.md`; LRL-R-2 in `escalation/round-2-live-result-list/requirements.md` |

## 5. Test Evidence Summary

| Suite | Result |
|---|---|
| Server unit | 4653 passed; the 6 known pre-existing failures only |
| Server e2e | 1471 / 1471 |
| Client | 1415 passed, 1 skipped |
| Red runs | Back: quoted in `execution.md`. Front: a red-spec commit before each fix |

## 6. Validation Summary

`validation-report.md`: 7 / 7 FR PASS, 0 FAIL, 6 WARN (all accepted).

## 7. Accepted Warnings and Follow-Ups

| Item | Owner | Follow-up |
|---|---|---|
| NFR-1 has no baseline (87 ms on 2 results) | Santi | Re-measure on a larger timeline before production |
| FR-1 not seen live | Yeck | Look at it the next time a Lead finishes in round 2 |
| Front tasks have no `execution.md` entries; front commits are not in the AKILI format | Yeck | Use the format on the next spec |
| Silent skip when Reporting leaves the result out of `details` | Santi | Optional fix: log `reporting_change_check_skipped` (validation A-1) |
| SP view shows "Returned to program" where QA shows "Quality Assessed" for 10199 | Yeck | Question outside this spec |
| 10200 changed by hand on qatest and Reporting TEST (validation § 8) | Team | Do not close 10200 as PPU without telling the team |

## 8. Historical Notes

- T-5 failed once at review: the no-change path dropped `value`. It passed on attempt 2.
- T-5 was reopened after qatest. The snapshot labels hold only the option chosen at snapshot time, so "Now in Reporting: 2" showed the raw id instead of the label. Reporting's `labels` from the same read were added (DD-5 amended, agreed by Yeck and Santi).
- Checking FR-7 live took a long time. Closing the PPU released the result as `qaed`, so Reporting stopped returning it in `details`. Reopening it needed hand edits in QA's database and in Reporting TEST (see the Kaizen entry).

## 9. Diagrams

None. This spec has no `diagrams/` folder and makes no baseline diagram slot stale.
