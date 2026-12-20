# Archive Summary — changes/round-two-sync-guard

**Outcome:** delivered. Admin and Lead are told when Round 2 is still empty (Cycle Lead card reminder + amber, Overview lane warning, Results Lead line). Early moves unchanged. On `staging` 5833f020 (Yeck OK), in PR #31 to `main`. Two walk items owed (dark mode, a full step 2 → 3 early move).

## 1. Document Control

| Field | Value |
|---|---|
| Spec | `changes/round-two-sync-guard` (Miro R2-2, option B) |
| Archived by | Santi (via `/akili-archive`), branch `feat/round-two-sync-guard` |
| Archive Date | 2026-12-20 |
| Final Status | Done — 6/6 tasks `[x]`; T-6 closed with 2 items owed (accepted by Santi) |

## 2. Original Spec Path

`docs/specs/changes/round-two-sync-guard/`

## 3. Archive Date

2026-12-20

## 4. Final Status

| Gate | Result |
|---|---|
| Tasks | 6/6 `[x]` |
| Reviewer | PASS on T-1, T-2, T-3, T-5 (attempt 1) and T-4 (attempt 2); T-6 HITL walk |
| HITL merge gate | Yeck's OK for `staging` (relayed by Santi, 2026-12-20) |
| Deploy | `dev`/qatest 088d2580; `staging` 5833f020; PR #31 → `main` (Cris) |
| Budget | 945 LOC vs ~900 (raised from ~480 at the tripwire after T-3) |

## 5. Requirements Delivered

| Req | What | Where proven |
|---|---|---|
| RSG-R-1 | Amber on the catch-up strip while Round 2 is empty; partial sync shows none; no new button | T-4 specs; qatest (none-ready and ready branches) |
| RSG-R-2 | Neutral sentence when nothing is left to move and Round 2 is empty | T-4 specs |
| RSG-R-3 | Reminder from the last working day before the Lead step opens | T-3 specs; qatest (Sunday → Monday opening) |
| RSG-R-4 | Overview lane warning, Admin only | T-5 specs; qatest Admin and Lead |
| RSG-R-5 | Results Lead line, also beside a read-only banner; not for other roles | T-2 + T-5 specs; qatest before/after sync |
| RSG-R-6 | Early moves unchanged (amended: additive keys allowed in exact-shape pins) | suites green; qatest strips without amber |
| RSG-N-1..3 | One batched query, `role="status"` + AA, absent field = no notice | T-1/T-2/T-5 specs; qatest phone width |

## 6. Files Changed Summary

| Area | Files |
|---|---|
| Server — admin-config | `timelines/timeline-loads.ts`, `timelines.service.ts`, `timeline-response.ts`, `models/timeline.model.ts`, `AGENTS.md` (eight queries) |
| Server — assessment | `worklist.store.ts`, `worklist.service.ts`, `models/worklist.model.ts` |
| Client — cycle | `cycle.models.ts`, `cycle.mock.ts`, `cycle.mapper.ts`, `cycle.logic.ts`, `cycle-view.ts`, `timeline-steps.ts`, `early-ready-strip.ts` |
| Client — overview / results | `assessment.models.ts`, `overview-live.ts`, `overview-view.ts`, `ov-timeline-lanes.ts`, `results.mapper.ts`, `results-view.ts/.html` |
| Tests | specs beside each file; `test/support/in-memory-admin-config.ts`, `in-memory-assessment.ts`; e2e `admin-config-timelines`, `assessment-worklist` |

Commits: `bad6d07d` T-1 · `31e581b5` T-3 · `ca85b246` T-2 · `ed89ca7f` T-5 · `3625fd83` T-4 · docs `d9596353` … `5da01342` · merge `5833f020`.

## 7. Test Evidence Summary

| Suite | Result |
|---|---|
| Server lint / build | 0 errors / green |
| Server unit | 6785 passed; 7 known Windows-only failures in untouched files |
| Server e2e | 1924 passed |
| Client build / test | green / 3262 passed, 1 skipped |

No `test-report.md` (accepted: each task carried its own red run and falsifiers in `execution.md`).

## 8. Validation Summary

No `validation-report.md` (accepted). Validation was the T-6 qatest walk, recorded per checklist item in `execution.md`: items 1, 2, 3, 5 observed; item 4 partial; item 6 observed for light mode at desktop and 393 px.

## 9. Accepted Warnings Or Follow-Ups

- [ ] Dark mode check of the three notices (deferred by Santi).
- [ ] A full step 2 → 3 early move on qatest (no candidate on TEST).
- [ ] Santi's decision (20-dic): keep two ways to bring results into Round 2 but put both in the drawer with copy that says what each does; the end screen "Results loaded" and the none-ready amber pointing at no action go with it. Not yet specced.
- [ ] PR #31 merge to `main` (Cris).
- Accepted by design: after an edit save the reminder hides until reload (`read()` carries no `roundTwoHasResults`).
- Amber contrast `#B45309` on `#FEF3C7` ≈ 4.5:1 — AA at the limit.

## 10. Historical Notes

- Budget tripwire after T-3 (579 vs ~480); Santi raised it to ~900. Overrun was test lines.
- RSG-R-6 amended mid-run: design said the field is "always" on `/worklist/timelines`, so the early-move exact-shape pin gained one key.
- Design § 7.4 corrected at T-5 (the lane `aria-label` did not include the note while a step is open).
- TEST data left by the walk: timeline 60 dates compressed; batch 61 "Round-2 sync guard Lead walk"; Reporting TEST results 10332 (resubmitted) and 10346 (new); Santi's CGIAR account invited as Lead.

## 11. Diagrams

None: the spec has no `diagrams/` folder and made no baseline diagram slot stale.
