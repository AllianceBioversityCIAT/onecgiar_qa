# Round 2 bring-in choices — Archive Summary

**Outcome:** delivered and on `staging` (`29fefac7`, Yeck's OK relayed by Santi). On the Lead card, `Bring into round 2` opens one drawer with both ways to fill Round 2 side by side: the catch-up and the Reporting Tool sync. Each card shows its count and its disabled reason, and hands off to the existing drawer for its way. The load summary is titled by the way that ran. There is no server change.

## 1. Document Control

| Field | Value |
|---|---|
| Spec | `changes/round-two-bring-in-choices` (Standard, front only) |
| Approval Mode | gated |
| Branch | `feat/round-two-bring-in-choices` → `-dev` copy → `dev` (`e06461f6`) → `staging` (`29fefac7`) |
| Kaizen entry | `docs/specs/kaizen/changes--round-two-bring-in-choices.md` |

## 2. Original Spec Path

`docs/specs/changes/round-two-bring-in-choices/`

## 3. Archive Date

2026-12-21

## 4. Final Status

| Task | Status | Attempts |
|---|---|---|
| T-1 way + titles | PASS | 2 |
| T-2 `afterClosed`, `RoundTwoChoice`, copy | PASS | 1 |
| T-3 choice drawer | PASS | 2 (plus 2 runtime events) |
| T-4 strip + Cycle view wiring | PASS | 1 |
| T-5 qatest walk (HITL) | closed: walked, with Santi's named waivers | — |

## 5. Requirements Delivered

| Requirement | Delivered by | Live check (T-5) |
|---|---|---|
| RBC-R-1 one drawer, both ways, no load by itself, names the timeline | T-3, T-4 | ✅ |
| RBC-R-2 card A count, same as the strip, hand-off | T-2, T-3 | ✅ (1 group = 1 result) |
| RBC-R-3 card A states, B independent, stale answer | T-2, T-3 | ✅ ready and nothing-left states |
| RBC-R-4 card B count `new − carried` | T-2, T-3 | ✅ (`1 result: 1 carried`, equal to the load drawer's 1) |
| RBC-R-5 card B states | T-2, T-3 | ✅ error row 2, nothing to load |
| RBC-R-6 stable strip button, other strips unchanged | T-4 | ✅ ready and nothing-left; none-ready and unavailable waived (no data) |
| RBC-R-7 titles by way | T-1 | ✅ catch-up title; sync title waived (unit-tested) |
| RBC-R-8 nothing else changes | T-2, T-4 | ✅ no `server/` or `review/**` in the diff |
| RBC-N-1 one preview per open | T-3 | ✅ |
| RBC-N-2 a11y: regions, `aria-disabled`, focus return, no `aria-hidden` | T-2, T-3, T-4 | ✅ including after a confirmed catch-up; live screen reader waived |
| RBC-N-3 responsive | T-3 | ✅ 393 px light; 768 px and dark waived |
| RBC-N-4 copy in copy files | T-2, T-3 | ✅ |

## 6. Files Changed Summary

| Area | Files |
|---|---|
| Load way and titles | `cycle-loads.ts`, `early-move.ts`, `load-summary-drawer.ts`, `core/api/loads.models.ts` (+ specs) |
| Shared drawer | `ui/drawer/qa-drawer.ts` (`afterClosed` output, additive) (+ spec) |
| New | `round-two-choice.ts`, `round-two-choice.copy.ts`, `round-two-choice-drawer.ts` (+ 3 specs) |
| Strip and view | `early-ready-strip.ts`, `cycle-view.ts`, `cycle-view.html` (+ `early-ready-strip.spec.ts`, `cycle-view.spec.ts`) |

Total: 1969 LOC changed (budget ~950, raised to ~1900 at the T-2 tripwire, then the overrun accepted at T-4, both by Santi). There were 6 review rounds.

## 7. Test Evidence Summary

- Verification command per task: `cd client && npx ng build && npx ng test --watch=false`.
- Tests: 3259 → **3370 passed | 1 skipped** on the branch; 3373 on the `-dev` copy; 3370 after the `staging` merge.
- Every task's falsifiers were observed red and reverted, and a non-author re-run confirmed the evidence each time (`execution.md`).
- No `test-report.md`: there was no separate `/akili-test` run. Per-task falsifiers and the T-5 walk stand in.

## 8. Validation Summary

- There was no `/akili-validate` run and there is no `validation-report.md`. The T-5 qatest walk is the validation.
- Three passes ran on two SP03 test timelines and are recorded in `execution.md` § T-5.
- Santi waived by name:
  - the live screen reader;
  - the sync title on qatest;
  - 768 px and dark mode;
  - the none-ready and unavailable strip states.

## 9. Accepted Warnings Or Follow-Ups

| Item | Owner |
|---|---|
| PR `staging → main` | Cris |
| Server: a result that is both resubmitted and carried reads `carried` in the preview and `resubmitted` in readiness (totals agree) | Santi to decide whether it gets a spec |
| Advisories, not actioned: the card A button shifts when card B lands; non-error results have no `aria-live`; the drawer body empties during the exit animation; error styling and `Try again` tone differ from the load drawer | recorded only |
| Kaizen pending items P1–P5 (persona rule, upstream, two digest recurrences, persona drift fix) | next apply pass on `staging` |

## 10. Historical Notes

- Option A (sequential hand-off, stable strip button) was chosen by Santi after an escalated design judgment (`judgment.md`).
- Card B's preview answered 503 twice during the walk because Reporting `/qa/results` exceeded its 10 s timeout. It recovered minutes later. Environment, not code.
- A real catch-up on "Round-2 sync guard Lead walk" (TEST) moved 1 SP03 result into Round 2 to check the summary title, at Santi's request.

## 11. Diagrams

The spec has no `diagrams/` folder and no interactive views. No baseline diagram slot became stale: the change is front-only, inside the existing Cycle view.
