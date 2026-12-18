# Round-2 move of the timeline's own results during step 3 — Requirements

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/round-two-move-existing-only` |
| Status | Implemented — AKILI review PASS (round 2), awaiting qatest walk |
| Type | Change |
| Deliverable | software |
| Depth | Lite |
| Approval Mode | gated |
| Source | Santi, 2026-12-18: the December testing batch is in step 3 (Lead assessors, opened 16 Dec 23:00) but no round-2 load ran; the Admin may not run a normal load because it would also bring new results into the timeline. "We have to work with the same results that are already there and sync only those." |
| Branch | `fix/round-two-move-existing-only` (from `origin/staging`, `e647de8d`) |
| Owner | Back: Santi. Front: none in this change (API-only, see Q-2); the move is started through `POST /timelines/:id/loads` with `earlyCells`, e.g. from Swagger |

## Summary

The "move ahead early" load (`earlyCells`) already moves into round 2 **only results that were in this timeline in round 1**: the returned ones the program resubmitted, and the ones the step-1 close carried as not finished. It never takes a new result (`load-runner.ts` `keepEarlyCandidates`). Until now it was refused once step 3 was in force (`STEP_NOT_PROGRAMS`), and each group had to have **every** result back. This change opens it while the Lead step is in force, as a catch-up.

## Current behavior (before)

- `earlyTimeGate` is open only while the `programs` step is in progress, or inside the by-move window (`server/src/ingestion/early-readiness.ts:64-95` at `e647de8d`). With step 3 in force it answers `STEP_NOT_PROGRAMS`.
- A cell is ready only when `waiting == 0` and `resubmitted + carried > 0` (`early-readiness.ts:300-302` at `e647de8d`).
- A normal round-2 load takes new results too (`LoadPreview.toLoad.new`, `client/src/app/core/api/loads.models.ts:72`).

## Functional requirements

### RTM-R-1: The existing-only move is open during the Lead step

`earlyTimeGate` SHALL answer `reason: null` while the step in force by date is the `lead_assessors` step and its closing minute is still open.

- GIVEN steps 1 assessors, 2 programs, 3 lead_assessors (7–18 Dec)
- WHEN now is inside step 3, or its last minute
- THEN the gate is open, with the Lead step as target
- BUT once a later step (TPB) is in force, it is `STEP_NOT_PROGRAMS` again
- AND every other answer (step 1, gaps, after step 2, window, cycle, no Lead step) is unchanged
- AND the open round-1 check still applies (`LOAD_ROUND_ONE_OPEN`), as for a normal load

### RTM-R-2: During the Lead step a group is ready with what is back

While the Lead step is in force, a cell SHALL be ready when `resubmitted + carried > 0`, whatever `waiting` is. Outside it, the rule stays `waiting == 0`.

- GIVEN SP03 with one resubmitted and one not resubmitted, and SP09 with only one not resubmitted
- WHEN the readiness is read in step 3
- THEN SP03 is ready and SP09 is not
- AND a move of SP03 takes the resubmitted result only; the other stays `RETURNED_NOT_RESUBMITTED` (the load's own `skipVerdict`)

### RTM-R-3: Never a new result

No change: the run keeps only early candidates (round-1 rows of this timeline, returned or carried, with no round-2 row). Recorded so a reviewer can check it.

### RTM-R-4: A catch-up is not a move ahead

An early load run while the Lead step is in force (`Run.catchUp`, `load-runner.ts`) SHALL NOT stamp `movedEarlyAt` on its round-2 rows, and SHALL run the Reporting-state check at its end, like a normal round-2 load.

- Why: a stamped row makes the TPB step `earlyOpen` (`role-steps.ts:69`, `scope.ts:459-465`), so the TPB could act before step 4 opens; and the early path skips `checkReportingState`, which would leave the not-resubmitted results without their Reporting state (AKILI review, 2026-12-18).
- GIVEN the Lead step in force WHEN a cell load runs THEN its rows have `movedEarlyAt = null` AND the Reporting-state check is called once.

## Non-functional

| ID | Requirement |
|---|---|
| RTM-NFR-1 | No migration, no new route, no DTO change. |
| RTM-NFR-2 | Step-2 early move and the step-1 → 2 chain behave as before (existing specs stay green, only their step-3 rows change). |

## Open questions

| ID | Question | Owner |
|---|---|---|
| Q-1 | Results with round-1 core comments that the program did **not** resubmit stay out of round 2. Should they go to the Lead anyway? | Mariagiulia |
| Q-2 | Front, two changes: (a) in step 3 the move strip is not mounted, because `earlyApiId` is set only while the programs step is active or chained (`client/src/app/pages/workspace/cycle/cycle.logic.ts:383`); (b) the drawer treats a cell with waiting results as not ready (`early-groups.ts:75-77`). Until Yeck aligns both, the catch-up is started from Swagger. Cosmetic: catch-up loads show as early moves in the load history. | Yeck |

## Gates

| Defect class | Gate | Result (2026-12-18) |
|---|---|---|
| Gate / readiness / runner rules | `npx vitest run src/ingestion` | 25 files passed, 857 tests passed |
| Independent review | `akili-reviewer` round 2: PASS. Round 1 | FAIL: front not reachable (recorded as Q-2, API-only), stale Swagger text (fixed), catch-up stamp and skipped Reporting check (fixed, RTM-R-4) |
| HTTP behavior | `npx vitest run --config ./vitest.config.e2e.ts` | 68 files, 1921 tests passed |
| Types | `npm run build` | passed |
| Whole unit suite | `npx vitest run` | 7 failures, the same without this change (Windows paths, `node:sqlite`, contract hash): environment, not this change |
| Real MySQL | No local DB (org rule): qatest walk after the merge to `dev` | pending |

## Known limits (accepted)

- `Run.catchUp` is decided from the load's `started_at`, the minute the gate was judged under the lock.
- A timeline with only catch-up loads stays out of the periodic Reporting-state sweep (`loads.store.ts:1322-1328`) until its last step closes; the states are written at the end of each catch-up, but not refreshed between runs. Follow-up if needed.
