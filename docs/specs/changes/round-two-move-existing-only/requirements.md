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
| Owner | Back and front: Santi (Yeck on holiday, 2026-12-18). Until T-2 ships the move is started through `POST /timelines/:id/loads` with `earlyCells`, e.g. from Swagger |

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

### RTM-R-5: The Admin reaches the catch-up from the Lead step card (front)

While the Lead assessors step of a live timeline is in progress, its step card SHALL show a strip that reads the readiness and opens a drawer for this catch-up. Added 2026-12-18: Yeck is on holiday, Santi owns the front (Q-2 resolved).

- GIVEN a live timeline whose Lead step is in progress
- WHEN the Admin opens the Cycle view
- THEN the Lead step card shows "N groups ready" and a "Bring into round 2" button that opens the drawer
- AND with nothing back it says so ("No group has resubmitted results yet") with Refresh, and with every candidate taken it says "Nothing left to move"
- BUT it must NOT show on any other step card, on a closed timeline, or while the Lead step is upcoming or closed
- AND the step-2 and step-1 strips behave exactly as before

### RTM-R-6: In the catch-up a group is ready with what is back (front)

In the catch-up drawer and strip, a cell SHALL be movable when the server marks it `ready` and it has resubmitted or carried results, even if some still wait. Whole-program and whole-type groups follow the same rule: a group is ready when at least one of its cells is movable, and moving it sends its movable cells only.

#### Scenario: whole program with a waiting-only type

- GIVEN SP03 with policy change (2 resubmitted, 1 not resubmitted) and innovation development (0 resubmitted, 1 not resubmitted)
- WHEN the Admin switches on the SP03 program group in the catch-up drawer
- THEN the move sends SP03 × policy change only, and the hero counts 2
- BUT SP03 × innovation development must NOT be sent

- GIVEN SP03 × policy change with 2 resubmitted and 1 not resubmitted (server `ready: true`)
- WHEN the Admin opens the catch-up drawer
- THEN SP03 × policy change can be picked and the hero counts 2
- AND the move sends that cell; the not-resubmitted result stays out
- BUT a cell with nothing back (only waiting) must NOT be pickable
- AND IT MUST keep `waiting == 0` as the rule in the step-2 → 3 and step-1 → 2 drawers

### RTM-R-7: The catch-up says what it does (front)

The strip, drawer title, subtitle, "how it works" lines and the confirmation SHALL say that the move brings this timeline's own resubmitted and carried results into round 2 for the Lead, loads no new result, leaves the not-resubmitted ones out, and cannot be undone.

- BUT it must NOT say "move ahead early" or "without waiting for the step to open" (the step is already open)

## Non-functional

| ID | Requirement |
|---|---|
| RTM-NFR-1 | No migration, no new route, no DTO change. |
| RTM-NFR-2 | Step-2 early move and the step-1 → 2 chain behave as before (existing specs stay green, only their step-3 rows change). |

## Open questions

| ID | Question | Owner |
|---|---|---|
| Q-1 | Results with round-1 core comments that the program did **not** resubmit stay out of round 2. Should they go to the Lead anyway? | Mariagiulia |
| Q-2 | RESOLVED 2026-12-18: Santi owns the front (RTM-R-5..7, T-2). Was: front, two changes: (a) in step 3 the move strip is not mounted, because `earlyApiId` is set only while the programs step is active or chained (`client/src/app/pages/workspace/cycle/cycle.logic.ts:383`); (b) the drawer treats a cell with waiting results as not ready (`early-groups.ts:75-77`). Until Yeck aligns both, the catch-up is started from Swagger. Cosmetic: catch-up loads show as early moves in the load history. | Yeck |

## Gates

| Defect class | Gate | Result (2026-12-18) |
|---|---|---|
| Gate / readiness / runner rules | `npx vitest run src/ingestion` | 25 files passed, 857 tests passed |
| Independent review | `akili-reviewer` round 2: PASS. Round 1 | FAIL: front not reachable (recorded as Q-2, API-only), stale Swagger text (fixed), catch-up stamp and skipped Reporting check (fixed, RTM-R-4) |
| HTTP behavior | `npx vitest run --config ./vitest.config.e2e.ts` | 68 files, 1921 tests passed |
| Types | `npm run build` | passed |
| Whole unit suite | `npx vitest run` | 7 failures, the same without this change (Windows paths, `node:sqlite`, contract hash): environment, not this change |
| Real MySQL | No local DB (org rule): qatest walk after the merge to `dev` | pending |
| Front logic (ready rule, which card shows the strip) | `npx ng test` on the cycle specs (`early-groups*.spec.ts`, `cycle.logic` specs, strip and drawer specs) | pending (T-2) |
| Front types / template | `npx ng build` | pending (T-2) |
| Visual and copy (strip on the Lead card, drawer text) | No automated check: human look at qatest (Santi) at the walk, desktop and phone width | pending |
| Accessibility (focus back to the strip, aria) | Existing strip/drawer patterns reused; axe not run in unit tests: checked at the qatest walk | accepted risk, checked by hand |

## Known limits (accepted)

- `Run.catchUp` is decided from the load's `started_at`, the minute the gate was judged under the lock.
- A timeline with only catch-up loads stays out of the periodic Reporting-state sweep (`loads.store.ts:1322-1328`) until its last step closes; the states are written at the end of each catch-up, but not refreshed between runs. Follow-up if needed.
