# Lead escalations not sent to the TPB — Archive Summary

**Outcome:** delivered and on `staging` (`94c03c3f`, Yeck OK), in PR #32 to `main` (Cris to merge). The Lead and the QA Admin now see which round-2 results hold a live escalation whose Lead review was never finished, so the TPB cannot see them yet: a Results notice, a "Not sent to TPB" row chip, an `unsent=true` filter and a Review footer reminder. Nothing is sent automatically.

## 1. Document Control

| Field | Value |
|---|---|
| Spec | `changes/lead-unsent-escalation-warning` (proposal-only, urgent fix from a qatest walk) |
| Approval Mode | gated (Santi chose option 2 of 3) |
| Branch | `feat/lead-unsent-escalation-warning` → `-dev` copy → `dev` (`6236f6fb`) → `staging` (`94c03c3f`) |
| Kaizen entry | `docs/specs/kaizen/changes--lead-unsent-escalation-warning.md` |

## 2. Original Spec Path

`docs/specs/changes/lead-unsent-escalation-warning/`

## 3. Archive Date

2026-12-21

## 4. Final Status

| Item | Status |
|---|---|
| Server: count, row flag, filter (`dfd560c1`) | done |
| Client: notice, chip, filter, footer reminder (`56d1309d`) | done |
| qatest walk on result 10336 | done, one check not captured (§ 8) |

There is no `requirements.md`, `design.md` or `tasks.md`. The proposal holds the requirements (LUE-R-1..R-5) and the verification plan. Santi asked for the archive with that shape (2026-12-21).

## 5. Requirements Delivered

| Requirement | Delivered by | Check |
|---|---|---|
| LUE-R-1 "escalated, not sent" rule + `counters.roundTwoLead.unsent` | `worklist.store.ts` `leadUnsentSql()`, `worklist.service.ts` | unit (SQL text) |
| LUE-R-2 row `leadUnsent` + "Not sent to TPB" chip | store, service, `results-table.ts` | unit + mapper spec |
| LUE-R-3 `unsent=true` filter (other values 400), URL + applied chip | DTO, controller, `results-view.ts` | e2e (400 cases), qatest (200, chip) |
| LUE-R-4 Results notice for Lead/Admin, three texts, toggle | `results.mapper.ts` `leadUnsentText`, `results-view.html` | mapper spec |
| LUE-R-5 Review footer reminder | `review-footer.html` | build |

## 6. Files Changed Summary

| Area | Files |
|---|---|
| Server | `worklist.store.ts`, `worklist.service.ts`, `worklist.controller.ts`, `dto/worklist.query.ts`, `models/worklist.model.ts` |
| Server tests | new `worklist.store-lead-unsent.spec.ts`; updated `worklist.service.spec.ts`, `worklist.store-round-two-lead.spec.ts`, `comments-export.service.spec.ts`, 4 e2e specs |
| Client | `assessment.models.ts`, `results-store.ts`, `results-table.ts`, `results.mapper.ts`, `results-view.ts/.html`, `review-footer.html` (+ `results.mapper.spec.ts`) |

22 files, +407 / −18 (staging merge diff). No migration.

## 7. Test Evidence Summary

- Server `src/assessment`: 3003 passed. Server e2e: 1936 passed (68 files).
- Client: 186 test files passed; `ng build` OK (the existing `qa-tokens.css` budget warning).
- `-dev` copy: server green, client results/review 58 files green, build OK.
- PR #32 CI: server checks, client checks and the Jenkins staging CI all green.
- Known failures on Windows that are not from this change: `ai-contract`, `no-qa-tokens`, `schema.spec` 0019.

## 8. Validation Summary

No `/akili-validate` run. The qatest walk is the validation:

- ✅ The new front was served and the server answered `unsent=true` with 200 and the applied chip.
- ✅ The TPB does not see the notice.
- ✅ After Finish as Lead, the TPB sees 10336 as "Pending for TPB review" (R2, Escalated 1).
- ⚠️ The Admin view before Finish (notice + chip on 10336) was done in Santi's session and not captured by Claude.

## 9. Accepted Warnings Or Follow-Ups

| Item | Owner |
|---|---|
| PR #32 `staging → main` | Cris |
| Admin notice/chip check before Finish not captured; repeat on another escalated, unfinished result if wanted | Santi |
| Kaizen pending items P1–P3 (guide sync, qa-context rule, digest recurrence) | next apply pass on `staging` |

## 10. Historical Notes

- Found in the qatest walk "QA Test walkthrough 21 Dec" (timeline 63): the Lead escalated a comment on 10336 and never clicked Finish. Step 3 then closed, and the step close ends round 1 only, so the TPB saw 0 results.
- Options offered: auto-send at the step close, warn, or do nothing. Santi chose to warn. Auto-send was rejected because it would send a review the Lead never confirmed.

## 11. Diagrams

No `diagrams/` folder. No baseline diagram slot became stale: the change adds a count and a notice inside the existing worklist and Results page.
