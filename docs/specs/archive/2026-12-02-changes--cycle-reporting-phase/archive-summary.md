# Archive Summary — Reporting phase per cycle

> **Delivered.** The QA admin sets the PRMS phase id per cycle on the Cycle screen, and **Open in Reporting**, on the review page and in the SP view, now opens that exact PRMS version (`?phase=<id>`). All 5 tasks are `[x]`. Validation is archive-ready, and the change was seen working on qatest. It is in `staging` (`7c3b90f`), and PR #16 to `main` is open.

## 1. Document Control

| Field | Value |
|---|---|
| Spec | `changes/cycle-reporting-phase` |
| Type / Depth | Change / Standard |
| Owner | Santi (product), executed via Claude Code |
| Branch | `feat/cycle-reporting-phase` (stacked on `feat/review-open-in-reporting`) |
| Archived on | 2026-12-02 |

## 2. Original Spec Path

`docs/specs/changes/cycle-reporting-phase/`

## 3. Archive Date

2026-12-02

## 4. Final Status

| Item | Status |
|---|---|
| Tasks | 5 / 5 `[x]` |
| Validation | WARN, then archive-ready once R-1 (manual browser check) was closed |
| Deploy | `dev` → qatest (`d403f25`), checked by Santi · `staging-center` (`eaa5dae`, `7d6cc57`) · `staging` (`0827922`, `7c3b90f`) · PR #16 → `main` open |
| Budget | ~1,212 LOC against ~520 planned (×2.3; raised to ~1,200 by Santi); 8 review rounds against 7 (overrun approved) |

## 5. Requirements Delivered

| ID | Delivered | Note |
|---|---|---|
| FR-1 | ✅ | `PUT /cycles/:id/reporting-phase` (ADMIN, repeat-safe, locked write, one log line) |
| FR-2 | ✅ | "PRMS phase" row and inline form on the Cycle screen (active cycle only) |
| FR-3 | ✅ | `?phase=` on both views, read from the result's own cycle. The closed-cycle scenario is **forward-looking** (amended 2026-12-02: both views serve only the active cycle today) |
| FR-4 | ✅ | Rule recorded in `docs/qa-context.md` (Santi, 2026-12-02) |
| NFR-1…4 | ✅ | Nullable additive column, additive response fields, a manual down script, and a11y (label, focus, error announced) |

## 6. Files Changed Summary

| Area | Files |
|---|---|
| Server, data | `schema/cycles.ts`, migration `0017_cycle_reporting_phase` with its snapshot and journal, manual down script |
| Server, cycles | controller (new route), service, store, unit of work, DTO, view and model, `admin-config.context.ts` (new action) |
| Server, link | `reporting-link.ts`, `assessment.store.ts` (membership reads the phase), `assessment.service.ts`, `sp-view.service.ts` |
| Client | `cycles.models.ts`, `cycles-api.ts`, `cycle-store.ts`, `cycle-view.html` / `.ts` |
| Tests | cycles e2e (90), link and view unit and e2e cases, the new `cycle-view.spec.ts` (11), API and store specs, and the P-9 sweep (10 hand-built `cycles` rows) |
| Docs | `docs/qa-context.md`, `server/src/admin-config/AGENTS.md`, `server/src/database/AGENTS.md`, plus comments in 2 e2e cases |

## 7. Test Evidence Summary

| Suite (at `710ca1b`) | Result |
|---|---|
| Server unit | 4540 passed; 6 failed, all the known Windows baseline (`no-qa-tokens` ×5, `ai-contract` ×1) |
| Server e2e | 1441 / 1441 |
| Client | 1305 passed, 1 skipped |
| Falsifiers | Every task's falsifiers were observed red and then reverted (`execution.md`) |
| Manual | qatest: desktop check by the Leader through Claude in Chrome; phone check by Santi (`evidence/`) |

No `test-report.md`: `/akili-test` was not run. Validation checked coverage directly against the code and `execution.md`, and the gap is accepted (validation R-5).

## 8. Validation Summary

All FR and NFR clauses PASS or were amended. The design gate read `WARN (unverified)` until the manual check, which then closed it: the Impeccable engine was not installed, so its detector rows stay `Unevaluated`. Spec figure drift (budget, requirement index) was corrected during validation.

## 9. Accepted Warnings Or Follow-Ups

| Follow-up | Owner |
|---|---|
| Before the PROD deploy: migration `0017` applies with the deploy; `COGNITO_USERNAME_MODE=generated` must be set in the PROD API secret (from another branch in PR #16) | Juanda / Cris |
| After the PROD deploy: set the PROD PRMS phase id of the 2026 cycle on the Cycle screen | Santi |
| `docs/qa-context.md:75` open question (2027: new phase or reconfigure?) | Santi |
| 14 advisory 4R findings (e.g. the generic "This value is not valid." message, `aria-live` region inserted together with its content) | Backlog |
| Possible bug: drawer `[attr.aria-describedby]` on `hlmInput` may never land | Yeck (bug proposal) |
| Shared-file items deferred to `staging` | `docs/specs/kaizen/changes--cycle-reporting-phase.md` § Pending Items |

## 10. Historical Notes

- This spec supersedes `changes/review-open-in-reporting` DD-4 ("no phase parameter"); that spec's premise P-8 was falsified on qatest.
- Two budget tripwires fired: at T-1 (LOC) and at T-4 (review rounds). Both overruns were approved by Santi.
- Spec tension found in T-2's review: FR-3's closed-cycle scenario cannot happen through either view, because both resolve the timeline through active-cycle-only queries. Santi chose "forward-looking" (P-1 corrected).
- Reworks: T-4 (the stored value was not shown after a server error) and T-5 (a stale route count in the same guide table).

## 11. Diagrams

The spec has no `diagrams/` folder or diagram slot. No baseline diagram was made stale.
