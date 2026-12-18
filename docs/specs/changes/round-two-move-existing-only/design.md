# Round-2 move of the timeline's own results during step 3 — Design

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/round-two-move-existing-only` |
| Status | Approved by Judgment Day (round 2, both judges APPROVE; `judgment.md`) — awaiting Santi at the Phase 2 gate |
| Depth | Standard for the front (raised from Lite after the judgment; back done) |
| Approval Mode | gated |
| Stack skills | Back: `nestjs`, `nestjs-testing` (done). Front: `angular-developer`, `tailwind-design-system`, `impeccable-bridge` |
| Requirements | `requirements.md` RTM-R-1..7 |

## 1. Executive summary

The back (T-1, `b3e433c6`) already opens the existing-only cell load during the Lead step and serves a readiness where a cell is `ready` with what is back. The front reuses the step-2 → 3 strip and drawer as a third kind, **`catch-up`**, mounted on the Lead step card while that step is in progress. In that kind a cell with waiting results can move, a whole program or type moves everything it has back, and every text the Admin reads (strip, drawer, hero, buttons, toast, refusals) says what the catch-up does. The two existing kinds keep their rules and their text, now read from the copy table instead of literals.

## 2. Architecture overview

```mermaid
flowchart LR
  VM["cycle.logic timelineVM<br/>catchUpApiId on the Lead card"] --> Steps["timeline-steps<br/>strip kind=catch-up"]
  Steps --> Strip["EarlyReadyStrip<br/>fresh readiness read on mount"]
  Strip -->|"openDrawerFor(id, true)"| Move["EarlyMove service<br/>catchUp signal, set on every open"]
  Move --> Drawer["EarlyMoveDrawer<br/>kind from EarlyMove.catchUp"]
  Drawer -->|"POST loads earlyCells"| API["server (T-1)"]
  Groups["early-groups rules<br/>allowWaiting flag"] -.-> Strip
  Groups -.-> Drawer
  Copy["early-copy + load.copy<br/>per-kind text and refusals"] -.-> Strip
  Copy -.-> Drawer
  Copy -.-> Move
```

## 3. Directory structure (touched)

| File | Change |
|---|---|
| `client/src/app/pages/workspace/cycle/early-copy.ts` | `EarlyKind` gains `'catch-up'`; `EarlyCopy` gains the fields of §6.2 for all three kinds; `unavailableText` answers per kind |
| `client/src/app/pages/workspace/cycle/load.copy.ts` | `earlyMoveErrorMessage` takes the kind; catch-up wording for `EARLY_STEP_NOT_PROGRAMS` and `EARLY_CELLS_NOT_READY` |
| `client/src/app/pages/workspace/cycle/early-groups.ts` | optional `allowWaiting` (default `false`) threaded through every ready rule (§6.3) |
| `client/src/app/pages/workspace/cycle/cycle.logic.ts` | `StepCardVM.catchUpApiId` |
| `client/src/app/pages/workspace/cycle/timeline-steps.ts` | mount the strip with `kind="catch-up"` on `catchUpApiId` |
| `client/src/app/pages/workspace/cycle/early-ready-strip.ts` | button text from copy; catch-up opens with `true`; fresh read on mount for catch-up; `allowWaiting` |
| `client/src/app/pages/workspace/cycle/early-move.ts` | `catchUp` signal set by `openDrawer(t, catchUp = false)` and `openDrawerFor(apiId, catchUp = false)`; toast and refusal text by kind |
| `client/src/app/pages/workspace/cycle/early-move-drawer.ts` | every literal of §6.2 from copy; `allowWaiting` threaded (§6.3); pickable cell shows its waiting count (§6.1) |
| `client/src/app/pages/workspace/cycle/cycle-view.html` | the step-three drawer's `kind` reads `EarlyMove.catchUp` |
| Specs | `early-groups.spec.ts`, `cycle.logic.spec.ts`, `early-ready-strip.spec.ts`, `early-move.spec.ts`, `early-move-drawer.spec.ts`, a `load.copy` spec if one exists (else in `early-move.spec.ts`) |

## 4. Data model / API

No change. Same `GET /timelines/:id/loads/early-readiness` and `POST /timelines/:id/loads` with `earlyCells` (contract of `changes/move-ahead-early`, behavior of T-1).

## 5. Backend module design

Done in T-1 (see `requirements.md` RTM-R-1..4): `earlyTimeGate` open in the Lead window, `allowWaiting` readiness, catch-up runs not stamped and with the Reporting check.

## 6. Frontend / UX

### 6.1 Surfaces

| Surface | Behavior | Req |
|---|---|---|
| Lead step card | Strip shown only when the timeline is live and the Lead step is `active`. Same states as today: skeleton, error with Try again, unavailable reason, "N groups ready" + button, `noneReady` + Refresh, "Nothing left to move" + Refresh | RTM-R-5 |
| Strip read | Catch-up reads the readiness **fresh on mount** (`read`, not `ensure`) and shows the skeleton until that read of this mount lands: a cached answer (e.g. the step-2 strip's, before step 3 opened) is never rendered, and the button cannot be tapped on it (F-9, N-3) | RTM-R-5 |
| Group row | In catch-up, a ready group with waiting results shows, beside "Ready", a muted "N not resubmitted stay out" tag (J-D) | RTM-R-6, R-7 |
| Strip button | `action` from copy | RTM-R-7 |
| Drawer | Title, subtitle, hints, "will move to" line, hero notes, "how it works" title and lines, confirm, button labels from copy (§6.2) | RTM-R-7 |
| Pickable cell | In catch-up, a pickable cell with waiting results shows its count as `back` plus a muted `+N out` (aria: "N not resubmitted stay out") so what stays out is visible per cell (F-10). Other kinds unchanged | RTM-R-6, R-7 |
| Toast after a move | `movedToast` from copy | RTM-R-7 |
| Refusals | §6.2 refusal rows by kind | RTM-R-7 |

Page mode: existing Cycle admin view, no new layout; environment class unchanged (reuses the strip/drawer components, tokens and focus handling as shipped). No new motion. Focus after a move that empties the strip: same as the step-2 → 3 strip today (accepted, F-11, checked by hand at the walk).

### 6.2 Copy (all English, shown to the user)

New `EarlyCopy` fields, filled for the three kinds; the step-three and step-two values are today's literals moved verbatim, so their screens do not change.

| Field | step-three (today, verbatim) | step-two (today, verbatim) | catch-up |
|---|---|---|---|
| from / to | 2 / 3 | 1 / 2 | 2 / 3 |
| title | Move results ahead early | Move results ahead early | Bring results into round 2 |
| action | Move ahead early | Move ahead early | Bring into round 2 |
| willMove | will move to | will move to | will enter |
| heroNotes(rest) | "Lead assessors can review them **from today**, before their step opens." · "Programs can no longer respond on these results. The other **{rest}** stay in step 2 with their dates." | "Their science program can respond **from today**, before step 2 opens." · "Assessors can no longer work on these results. The other **{rest}** stay in step 1 until it closes." | "Lead assessors can review them **now**." · "The other **{rest}** stay in round 1 with their current status." |
| howTitle | How moving ahead works | How moving ahead works | How bringing results into round 2 works |
| submit(n) / yes | Move N result(s) · Move results / Yes, move results | same | Bring N result(s) into round 2 · Bring results into round 2 / Yes, bring results |
| movedToast | Results are moving to step 3. Lead assessors can review them as they arrive. | (step-two keeps its own service text) | Results are entering round 2. Lead assessors can review them as they arrive. |
| matrixCaption | as today | as today | Resubmitted results by science program and result type |
| subtitle | as today | as today | Sends this timeline's results that were resubmitted in the Reporting Tool, or carried to the Lead, into QA round 2 now. No new result is loaded. |
| back / waiting | resubmitted / not resubmitted | as today | resubmitted / not resubmitted |
| groupHint | as today | as today | A group is ready when at least one of its results was resubmitted or carried. Only those move; the rest stay out. |
| cellHint | as today | as today | Each cell is one program and one result type. Only its resubmitted and carried results move; a dashed cell has nothing to move yet. |
| pickHint | as today | as today | Pick a ready group above. Its resubmitted and carried results move; the rest stay out. |
| noneReady | as today | as today | No group has resubmitted results yet |
| how | as today | as today | 1. Only results already in this timeline move: resubmitted in the Reporting Tool, or carried to the Lead. No new result is loaded. 2. Results not resubmitted stay out and keep their status. 3. Moved results enter QA round 2 for the Lead assessors, with the same rules as the step 3 load. 4. A move cannot be undone. |
| confirm(n) | as today | as today | Bring N result(s) into round 2 for the Lead assessors? Results not resubmitted stay out. This cannot be undone. |

`heroNotes` is a list of lines, each a list of parts `{ text, strong }`; `{rest}` is a part rendered with today's emphasis (semibold, `--text`, `tabular-nums`) and "from today" / "now" are strong parts. The template renders the parts with today's span classes, so the existing kinds keep their bold exactly (N-1); the drawer specs pin both existing hero texts.

Refusals and unavailable reasons in catch-up (other kinds unchanged). Every reason and code the step-three path can show has a catch-up row, so no "move early" wording reaches the Lead card (N-2):

| Code / reason | catch-up text |
|---|---|
| `STEP_NOT_PROGRAMS` (readiness) and `EARLY_STEP_NOT_PROGRAMS` (start) | The Lead assessors step is no longer in progress, so results can no longer be brought into round 2. |
| `ROUND_ONE_OPEN` (readiness) | With a count: Step 1 is still closing N result(s). Bringing results into round 2 opens once it finishes. Without: Step 1 is still closing some results. Bringing results into round 2 opens once it finishes. |
| `LOAD_ROUND_ONE_OPEN` (start) | today's text (kind-neutral: "Step 1 is still closing some results of this timeline. Wait a minute, then try again.") |
| `NO_LEAD_STEP` / `EARLY_NO_LEAD_STEP` | This timeline has no Lead assessors step, so results cannot be brought into round 2. |
| `WINDOW_CLOSED` (readiness) and `LOADS_WINDOW_CLOSED` (start) | The last step of this timeline has closed, so results can no longer be brought into round 2. |
| `CYCLE_CLOSED` (readiness) and `CYCLES_CLOSED` (start) | This cycle is closed, so no results can be brought into round 2. |
| `EARLY_CELLS_NOT_READY` | Some chosen groups have nothing left to bring: their results were taken meanwhile. The groups were refreshed: review them and try again. |
| unknown reason (default) | Results cannot be brought into round 2 right now. |
| other start codes (idempotency, validation, network, 5xx, `LOADS_ALREADY_RUNNING`, `TIMELINES_NOT_FOUND`) | today's text (kind-neutral) |

Strip extras in catch-up: the secondary "N whole programs · N whole result types" line is **hidden** (under DD-7 a ready program may be only partly brought in, so "whole" would mislead; J-B). The literal "N moved ahead to step 3" is kept as is: catch-up rows carry no `movedEarlyAt`, so it shows only for earlier stamped early moves, where it is true (J-E).

### 6.3 Ready rules (`allowWaiting`, true only for catch-up)

| Rule | step-three / step-two (unchanged) | catch-up |
|---|---|---|
| cell movable | server `ready`, `waiting == 0`, something back | server `ready`, something back |
| group ready | every candidate cell movable and at least one movable | at least one movable cell |
| group sends | its movable cells, only when ready | its movable cells (waiting-only cells are shown, never sent) |

Threading (every reader, so a cell shown as pickable is always sent): in `early-groups.ts` — `cellReady`, `movableKeys`, `groupReady`, the internal `group`, `programGroups`, `typeGroups`, `readyCounts`, `selectedCells`; in the drawer — `canPick` / `movableCells`, the `mode` linked signal, `groups`, the `selected` linked signal (still-ready filter), `submit`; in the strip — `readyCounts`. `heldKeys` is unaffected (the by-move mark never shows in step 3).

## 7. Shared contracts

`EarlyKind` and `EarlyCopy` readers: the strip, the drawer, the service and their specs (P-9). `StepTwoMove.openDrawerFor` keeps its one-argument signature; the strip calls `EarlyMove.openDrawerFor(id, true)` in a catch-up branch, not through the mover union (P-10). The group functions keep their signatures with one optional trailing argument, so every existing call keeps today's rule (P-8).

## 8. Design decisions

| ID | Decision | Why | Rejected |
|---|---|---|---|
| DD-1 | A third `EarlyKind`, `catch-up`, reusing the step-three mover (`EarlyMove`) and endpoints | Same API, same drawer; only rules and text differ | A new strip/drawer (duplicate of ~650 lines) |
| DD-2 | `allowWaiting` as an optional argument, default `false`, passed only by `catch-up` and threaded through every reader of §6.3 | Additive: the existing moves keep `waiting == 0`; one flag, one place per reader | Trusting the server's `ready` for everyone (removes a guard the step-2 → 3 drawer relies on) |
| DD-3 | `EarlyMove.catchUp` set on **every** open (`openDrawer(t, catchUp = false)`, `openDrawerFor(apiId, catchUp = false)`) | A step-2 → 3 open after a catch-up always resets it (F-5) | Setting it only in `openDrawerFor` (a direct `openDrawer` call inherits a stale `true`) |
| DD-4 | `catchUpApiId` only when the Lead step is `active` | Matches the server gate (`inLeadWindow`) | Showing it on `done` (catch-up rows carry no `movedEarlyAt`, `moved` stays 0) |
| DD-5 | Load history label unchanged | Cosmetic; out of the urgent scope | Relabelling needs a load-row signal the back does not send |
| DD-6 | Every user-facing string of the drawer, strip, toast and refusals comes from the per-kind copy (§6.2); today's literals move verbatim into the step-three / step-two entries | One place per kind; catch-up never shows "before their step opens" or "Use a normal load" (F-1, F-2) | A `@if (kind() === 'catch-up')` branch beside each literal (text spread over the template) |
| DD-7 | In catch-up a whole program or type is ready with at least one movable cell and sends its movable cells | Matches RTM-R-6 "groups follow the same rule" and the catch-up hint; otherwise one waiting-only type blocks a whole program (F-3) | Keeping the Q1 rule (whole groups mostly disabled in a real catch-up) |
| DD-8 | The catch-up strip reads fresh on mount | The cache is per timeline, read once; the step-2 answer would show on the Lead card if the page stayed open across the step change (F-9) | A cache key per kind (the same endpoint answers both) |
| DD-9 | A pickable catch-up cell shows `+N out`; a ready catch-up group shows "N not resubmitted stay out" | What stays out is visible per cell and per group (F-10, J-D) | Hint text only |
| DD-10 | Hero notes are parts `{ text, strong }`, rendered with today's span classes | Moving the text into copy keeps the existing kinds' emphasis exactly (N-1) | Plain strings (drops the bold on the existing drawers) |
| DD-11 | Catch-up has its own row for every reason and refusal the step-three path can show; kind-neutral texts are kept and named | No "move early" wording reaches the Lead card (N-2) | "Any other: today's text" |
| DD-12 | `move()` snapshots `EarlyMove.catchUp` when it starts and words the refusal from that snapshot; a spec pins a refusal after the drawer closed | The drawer kind can change only on a new open (DD-3); the snapshot removes even that race (N-4, N-C) | Passing the kind through `move()` (same result, wider signature) |

Reversion challenge (Step 2.3): DD-6 moves literals into copy without changing their text for the existing kinds (verbatim), so nothing shipped is removed; DD-2, DD-7 and DD-9 apply only under `catch-up`. Not a reversion.

## 9. Premise Ledger

Count: 13 verified · 0 `UNVERIFIED`. Blast-radius triggers: `consumer` (exported `EarlyKind`, `EarlyCopy`, group functions, `StepCardVM`, `openDrawerFor`, `earlyMoveErrorMessage`) → P-8, P-9, P-10; `shared-state` (`EarlyMove` readiness cache read by two strips, now and over time) → P-7, P-11, P-13; `live-path` (Admin opens the Cycle view and taps the strip) → P-1, P-3, P-6.

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | The step-three strip mounts only on the programs card, while it is active or chained | live-path | `client/src/app/pages/workspace/cycle/cycle.logic.ts:383`; `timeline-steps.ts:164-165` mounts on `earlyApiId` | `b3e433c6` | DD-4 / T-2 VM change (High) | — |
| P-2 | A cell is movable only with `waiting == 0`; a group needs every candidate cell movable | location | `early-groups.ts:75-77` `cellReady`; `:101-103` `groupReady` | `b3e433c6` | DD-2 / DD-7 unnecessary (Low) | — |
| P-3 | The strip picks `EarlyMove` for every kind but `step-two` | live-path | `early-ready-strip.ts:108` | `b3e433c6` | DD-1 needs a mover branch (Low) | — |
| P-4 | User-facing literals of the move: drawer title `early-move-drawer.ts:47`; "will move to" `:193`; hero notes `:207-211`; "How moving ahead works" `:227`; "Yes, move results" `:249`; "Move N results" `:254`; strip button `early-ready-strip.ts:71`; toast `early-move.ts:143` | location | read at those lines | `b3e433c6` | DD-6 misses a site (High: RTM-R-7) | — |
| P-5 | In the Lead window the server answers `available: true` and marks a cell ready with waiting results | existence | `server/src/ingestion/early-readiness.ts` `inLeadWindow`, `allowWaiting`; `loads.service.ts:726`; e2e `server/test/regression-without-step-two-move.e2e-spec.ts` "in step 3 the readiness is available" | `b3e433c6` | The strip shows "unavailable" (High) | — |
| P-6 | `EarlyMove.openDrawerFor(apiId)` and `openDrawer(t)` take no kind | location | `early-move.ts:107-119` | `b3e433c6` | DD-3 shape (Low) | — |
| P-7 | The step-2 card strip and the Lead card strip are never mounted together | shared-state | a live step's `active` comes from the server's `in_progress` (`cycle.logic.ts:72`), set per step by its own dates (`server/src/admin-config/timelines/timeline-view.ts:79-88`), and steps cannot overlap (`server/src/admin-config/timelines/timeline-rules.ts:228-231` `OVERLAPS_PREVIOUS_STEP`) | `b3e433c6` | Two strips share one cache and one drawer at once (Low) | — |
| P-8 | Readers of the group functions are the strip, the drawer and their specs only | consumer | `grep -rln "cellReady\|movableKeys\|programGroups\|typeGroups\|readyCounts\|selectedCells\|groupReady" client/src client/e2e` → `early-groups.ts`, `early-groups.spec.ts`, `early-groups.step-two.spec.ts`, `early-move-drawer.ts`, `early-ready-strip.ts`, `review/review.mapper.ts` (local variable `programGroups`, not this symbol); no `client/e2e` folder | `b3e433c6` | A missed caller keeps the old rule (Low: default) | — |
| P-9 | Readers of `EarlyKind` / `EARLY_COPY` / `earlyApiId` / the strip / `openDrawerFor` | consumer | `grep -rln "EarlyKind\|EARLY_COPY\|earlyApiId\|qa-cycle-early-strip\|openDrawerFor" client/src` → 14 files: `cycle-view.spec.ts`, `cycle-view.main-batch.spec.ts`, `cycle.logic.spec.ts` (pins `earlyApiId` per step, `:366-371`), `cycle.logic.ts`, `early-copy.ts`, `early-move-drawer.step-two.spec.ts`, `early-move-drawer.ts`, `early-move.ts`, `early-ready-strip.spec.ts`, `early-ready-strip.step-two.spec.ts`, `early-ready-strip.ts`, `step-two-move.spec.ts`, `step-two-move.ts`, `timeline-steps.ts` | `b3e433c6` | A spec pinning the VM shape breaks (Low) | — |
| P-10 | The strip opens through the mover union; `StepTwoMove.openDrawerFor(apiId)` has one parameter | consumer | `early-ready-strip.ts:176-179`; `step-two-move.ts:119` | `b3e433c6` | A second argument on the union fails to compile (Low: build catches) | — |
| P-11 | The readiness cache reads once per timeline (`ensure`), and only the drawer re-reads on open | shared-state | `early-reads.ts` `ensure` ("Read once per timeline"); `early-move.ts:112-118` `openDrawer` calls `read` | `b3e433c6` | DD-8 unnecessary (Low) | — |
| P-12 | Refusal and unavailable texts are kind-blind | location | `load.copy.ts:73-90` `earlyReasonText` (`STEP_NOT_PROGRAMS` → "…only while the programs step is in progress.") and `load.copy.ts:98-118` `earlyMoveErrorMessage` (`EARLY_STEP_NOT_PROGRAMS` → "…Use a normal load in any other step.", `EARLY_CELLS_NOT_READY` → "…a result is waiting again…"); `early-copy.ts:108-112` | `b3e433c6` | DD-6 refusal rows unnecessary (Low) | — |
| P-13 | The cached readiness is kept while a re-read loads, and the strip shows the skeleton only with no readiness | shared-state | `client/src/app/pages/workspace/cycle/early-reads.ts:50-54` (`loading` keeps `before.readiness`); `early-ready-strip.ts:33` (skeleton only when `!s` or `loading` with no readiness) | `b3e433c6` | DD-8 needs no own skeleton state (Low) | — |

## 10. Budget

| Item | Estimate |
|---|---|
| Tasks | 3 (T-1 back done; T-2 copy + rules; T-3 surfaces) |
| LOC (T-2 + T-3, incl. tests) | ~450 (≈170 production, ≈280 tests) |
| Review rounds | 3 (two per task for T-2/T-3 at most, one shared margin) |
