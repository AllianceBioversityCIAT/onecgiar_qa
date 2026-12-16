# Archive Summary — Reopen step 1 after the close (F-060)

**Outcome: delivered and in production.** An Admin can reopen a closed step 1 while step 2 is upcoming, or in progress with no program response. QA moves the closed results back to step 1, cancels unsent releases, locks sent ones again in Reporting, and runs the close again on the new date.

## 1. Document Control

| Field | Value |
|---|---|
| Original spec path | `docs/specs/changes/reopen-step-one` |
| Archive date | 2026-12-16 |
| Final status | Done — in `main` through PR #24 (merged 2026-12-16 13:13 UTC) |
| Branch | `feat/reopen-step-one` (server) · Yeck's `feat/cycle-reopen-step-one` (client) |
| Validation | PASS with 6 WARN, 0 FAIL (`validation-report.md`) |

## 2. Requirements Delivered

| Req | Delivered |
|---|---|
| FR-1 | The reopen action is Admin-only. It is refused with `REOPEN_NOT_CLOSED`, `REOPEN_STEP_TWO_STARTED`, `REOPEN_PROGRAMS_RESPONDED` or `REOPEN_ROUND_TWO_STARTED`. With step 2 in progress, step 2 goes back to upcoming (T-12, Santi 2026-12-15) |
| FR-2 | A preview with counts before confirming; counts are recomputed under the lock at save time |
| FR-3 | Ended results go back to Pending. Kept as they are: results Quality Assessed in Reporting, results active in another timeline, and results moved early to step 2 (T-11) |
| FR-4 | Unsent releases are cancelled; a release acknowledged in flight is handled by its outcome |
| FR-5 | A re-lock outbox calls Reporting intake, in batches of ≤ 50, with back-off; `not_taken` is final |
| FR-6 | "Changed in Reporting Tool" shows on a re-locked round-1 result |
| FR-7 | The close marker is cleared and the close runs again once; a close walk running during a reopen stops |
| FR-8 | Reopen record, audit rows and the summary with `latest`; logs carry ids and counts only |
| FR-9 | One transaction for the QA part |

## 3. Files Changed Summary

- **Schema and migration:**
  - `drizzle/0029_reopen_step_one.sql`: safe to run twice. It adds `cancelled`, `reopen_id`, `superseded_at` and `live_key` to releases, and creates the new tables `assessment_relocks` and `timeline_reopens`.
  - The audit enums gain the reopen values.
  - The rollback script and the snapshot are included.
- **Server (`server/src/assessment/`):**
  - `step-reopen-rules.ts`;
  - `step-reopen.service.ts` and `step-reopen.store.ts`;
  - `step-reopen.controller.ts` with `dto/reopen-step-one.dto.ts`;
  - `relock.service.ts` and `relock.store.ts`;
  - changes to `release.service.ts`, `release.store.ts`, `release-sweeper.ts`, `step-close.service.ts`, `step-close.store.ts`, `assessment.service.ts` (`releaseAsIsAt` and the round-1 view) and `assessment.errors.ts`.
- **Tests:** rules, service, store, MySQL (skip-gated), relock, release, step-close and e2e (`test/step-reopen.e2e-spec.ts`), plus the in-memory fakes.
- **Client (Yeck):**
  - `pages/workspace/cycle/step-reopen-dialog.*`, `step-reopen.logic.ts`, `step-reopen-skeleton.ts`, the `step-drawer.ts` action and the cycles API models;
  - the review mapper for the round-1 "Changed in Reporting Tool" tag.
- **Size:** about 3,952 production LOC and 6,961 test LOC on the server, over 20 review rounds.

## 4. Test Evidence Summary

| Source | Result |
|---|---|
| Server unit on `main` (Node 26) | 6,222 passed. The only failures are the 6 known on Windows |
| Server e2e | 1,897 / 1,897 |
| Client | 2,857 passed, 1 skipped; `ng build` OK |
| qatest (G-2) | Refused case; reopen with step 2 in progress (timeline 55); the re-lock round trip on Reporting TEST (timeline 59, result 10197) |
| PROD smoke | `reopen-preview` 200, and the refusal is shown on *December testing batch* |

## 5. Validation Summary

PASS with warnings: 0 FAIL and 6 WARN. Three `tasks.md` statuses and one `design.md` premise (P-26) were corrected during validation.

## 6. Accepted Warnings and Follow-Ups

| # | Follow-up | Owner |
|---|---|---|
| 1 | G-1 answers: Q-2 and N-2 (Reporting team), P-15 (Mariagiulia), P-16 (Cris). Also tell MG that T-12 supersedes her Q-5 answer. An answer that contradicts the design becomes a new change spec | Santi |
| 2 | Not recorded in G-2: the down script tried on a copy, the close-log checks, and `settledCounts` | Accepted |
| 3 | No 360 px or dark-mode check recorded for the reopen dialog | Yeck |
| 4 | 55 pre-existing type errors in spec files | Team backlog |
| 5 | Any later `MODIFY` of `assessment_audit_events.action` must keep `'reopen'` | Whoever writes the next migration on that column |

## 7. Historical Notes

- **Pivot on 2026-12-15 (T-12).** The approved rule allowed the reopen only before step 2 opened. QA timelines run back to back, so the rule was unusable. Santi chose option A: allow the reopen while step 2 is in progress with no program response.
- **Migration renumbered twice.** The migration was written as 0022 at T-2. That branch reached `dev` first, so TEST applied 0022. The migration was then regenerated as 0029 for staging, with SQL that is safe to run twice. `dev` keeps its 0022 journal row.
- **Budget.** The budget was raised three times (2026-12-11, and twice on 2026-12-14). T-9 and the client part of T-10 were done outside the branch by Yeck.

## 8. Diagrams

This spec has no `diagrams/` folder and no diagram slot.
