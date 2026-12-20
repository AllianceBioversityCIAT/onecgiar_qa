# Round 2 bring-in choices — Design

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/round-two-bring-in-choices` |
| Requirements | `requirements.md` (RBC-R-1..8, RBC-N-1..4) |
| Depth | Standard |
| Approval Mode | gated |
| Stack | Angular 22 (`client/package.json`) → angular-developer; UI → impeccable-bridge (existing patterns, no new direction) |
| Back | none — every read and write already exists |
| Verified at | `cc0651a2` (branch `feat/round-two-bring-in-choices` = `origin/staging` + proposal) |

## 1. Executive summary

A new `RoundTwoChoiceDrawer` (front only) sits in front of the two drawers that already work. The catch-up strip's button opens it; each card hands off to today's drawer (matrix in catch-up mode, or the load drawer). The finished load remembers which way started it, so the summary title can say so. Server, matrix drawer and load drawer stay as they are.

## 2. Architecture overview

| Piece | Today | After |
|---|---|---|
| Strip (catch-up kind) | Button only when a group is ready → `EarlyMove.openDrawerFor(id, true)` | Button whenever readiness is `available` → `RoundTwoChoice.openFor(id)` |
| Choice drawer | — | New: reads the readiness already held by `EarlyMove` (card A) and one preview via `LoadsApi.preview` (card B) |
| Card A action | — | Closes the choice drawer, then `EarlyMove.openDrawerFor(id, true)` (unchanged path) |
| Card B action | — | Closes the choice drawer, then the view's `openLoad({ timelineId })` (same as the `···` item) |
| `CycleLoads` | Follows any load; `FinishedLoad` has no way | `ActiveLoad`/`FinishedLoad` carry an optional `way` set by whoever started the load |
| Summary title | `Results loaded` / `The load stopped` | By way (RBC-R-7) |

## 3. Directory structure (touched)

```
client/src/app/pages/workspace/cycle/
  round-two-choice.ts            NEW  view-scoped service: open, timeline (apiId + name)
  round-two-choice-drawer.ts     NEW  the drawer with cards A and B
  round-two-choice-drawer.spec.ts NEW
  round-two-choice.copy.ts       NEW  every RBC text and its pure formatters
  round-two-choice.copy.spec.ts  NEW
  early-ready-strip.ts           catch-up branch only
  early-ready-strip.spec.ts      catch-up pins listed in § 8
  cycle-loads.ts                 `way` on start/track/follow/end
  cycle-loads.spec.ts            way carried to `finished`
  early-move.ts                  passes its kind to `track`
  load-summary-drawer.ts         title by way
  load-summary-drawer.spec.ts    title cases
  cycle-view.ts / cycle-view.html provide RoundTwoChoice, mount the drawer, wire card B to openLoad
client/src/app/core/api/loads.models.ts   additive optional `toLoad.carried`, `roundOneOpen` on LoadPreview
```

Not touched (same folder, KZ-changes--round-two-sync-guard-1): `early-move-drawer.ts`, `load-drawer.ts`, `early-copy.ts`, `load.copy.ts` (read only, constants reused), `early-groups.ts`, `cycle.logic.ts`, `timeline-steps.ts`, `step-*.ts`, `people-drawer.ts`, `progress-drawer.ts`. Never: `server/**`, `pages/workspace/review/**`.

## 4. Data model

None.

## 5. API design

None new. Reads: `GET timelines/:id/loads/early-readiness` (already cached per timeline in `EarlyMove`), `GET timelines/:id/loads/preview` (once per drawer open, RBC-N-1). The client `LoadPreview` gains the two optional fields the server already sends (P-6); additive, no shape pin breaks (P-9).

## 6. Backend module design

None (RBC-R-8).

## 7. Frontend / UX

### 7.1 `RoundTwoChoice` (service, provided by `CycleView` next to `EarlyMove`)
- `open` signal, `timeline` signal (resolved from `CycleStore` by `apiId`, as `EarlyMove.openDrawerFor` does, P-3).
- `openFor(apiId)`; a missing timeline opens nothing.

### 7.2 `RoundTwoChoiceDrawer`
- `QaDrawer` titled `Bring results into round 2`, subtitle as RBC-R-1; timeline name as a line under the subtitle (`{timeline} · QA round 2`).
- Body: two `<section>` cards, `aria-labelledby` their heading; grid one column, two at `sm`. Card style: the load hero's tinted card (`load-drawer.ts:96` classes) for an enabled card, the neutral `surface-2` card (`load-drawer.ts:126`) for a disabled one.
- Card A reads `EarlyMove.stateOf(apiId)`; on open it calls `EarlyMove.read(apiId)` (fresh, as the strip does, DD-8 of the catch-up). Count from `movableKeys(cells, true)` plus the per-cell `resubmitted + carried` sum (`early-groups.ts:152-158`, same helper the strip uses → RBC-R-2 "same as strip"). States: loading skeleton · error (message + `Try again` → `EarlyMove.read`) · unavailable (`unavailableText('catch-up', r)`) · none ready · ready.
- Card B reads the preview with `rxResource` keyed on the open timeline's `apiId` (pattern of `load-drawer.ts:253-263`), errors mapped the same way (`CATALOG_MISSING_MESSAGE`, retry for others). States: skeleton · error · round 1 open · window closed · zero · ready.
- Both buttons: `aria-disabled` (never `disabled`) + `aria-describedby` → the reason line (RBC-N-2, strip pattern `early-ready-strip.ts` P-7). Disabled when the card's state is not ready, or `!EarlyMove.canMove()` / `!(store.canWrite() && !loads.running())`; running load reason `Another load is running. Wait for it to finish.`
- Footer: `Cancel` closes.
- Hand-off order: set choice `open` false, then open the next drawer in the same tick (DD-3).

### 7.3 Strip (catch-up kind only)
- In the `available` branch, the button renders in the ready, none-ready and nothing-left sub-states (RBC-R-6); label `copy().action` unchanged. Not in the unavailable/error/loading branches.
- `open()` for catch-up → `RoundTwoChoice.openFor(apiId)` when the service is provided; falls back to today's `openDrawerFor(apiId, true)` when not (strip used outside Cycle — none today, P-7).
- Nothing-left text with `emptyCatchUp()` → `No resubmitted results to bring back.` (replaces `NO_REVIEW_NEEDED`); without it `Nothing left to move` stays.
- Step-two and step-three branches: untouched (each change guarded by `kind() === 'catch-up'`).

### 7.4 Way through `CycleLoads`
- `LoadWay = 'sync' | 'catch-up' | 'step-three'`. `start(t)` follows with `'sync'`; `track(t, started, way?)`; `EarlyMove.move` passes its `kind` (`early-move.ts:139`). `resume` follows with no way.
- `FinishedLoad.way?` copied from the active load at `end`.
- Summary title (`load-summary-drawer.ts:78`): failed → `The load stopped`; not early (`isEarlyLoad(detail)` false) → `Results loaded from the Reporting Tool`; early + `catch-up` → `Resubmitted results brought into round 2`; early + `step-three` → `Results moved ahead to step 3`; early + no way → `Results brought into round 2`. Decided on `detail` (early) + `way`, so a `'sync'` mislabel can never yield an early title.

### 7.5 States and edges
| Case | Behaviour |
|---|---|
| Load starts elsewhere while drawer open | `canMove`/`canLoad` flip → both buttons aria-disabled with the running reason |
| Preview 409 catalog missing | Card B error, no retry; card A unaffected |
| Readiness 503 | Card A error with retry; card B unaffected |
| Lead step closes while open | Server refuses at the next drawer (existing messages); the choice drawer does not re-validate dates |
| Mock timeline (no `apiId`) | Strip not rendered (`catchUpApiId` null, `cycle.logic.ts:415`) → drawer unreachable |

## 8. Shared contracts and consumers

| Symbol / hook | Change | Readers (P-8, P-9) |
|---|---|---|
| `qa-cycle-early-strip` catch-up button | Shown in more states; opens the choice drawer | `early-ready-strip.spec.ts` catch-up tests at `:220` (skeleton, stays null), `:227-236` (click target → choice), `:239-251` (none ready → button now present), `:271` `NEUTRAL` constant and `:354`, `:362` sync-guard tests; step-three/step-two tests unchanged |
| `CycleLoads.track` | Optional 3rd arg | `early-move.ts:150`; `early-move.spec.ts:160, 300` pin `toHaveBeenCalledWith(T58, {…})` with two args → gain the kind (`'step-three'` / `'catch-up'`), owned by T-1 (P-9) |
| `copy().action` `Bring into round 2` | Unchanged | `early-copy.spec.ts:57` stays green |
| `FinishedLoad` | Optional `way` | `load-summary-drawer.ts`, `load-summary-drawer.spec.ts`, `cycle-loads.ts` |
| Summary title | New strings | No spec pins "Results loaded" (P-9) |
| `LoadPreview` | Optional fields | `load-drawer.ts` (ignores them), fixtures typed `LoadPreview` |

## 9. Design decisions

| # | Decision | Why | Rejected |
|---|---|---|---|
| DD-1 | A chooser in front of the two drawers (proposal Option A) | Zero change to two tested drawers (RBC-R-8) | Merged drawer (Option B) |
| DD-2 | Card A count from the readiness `EarlyMove` already caches and the strip's helpers | Same number as the strip by construction | A second readiness call path |
| DD-3 | Close choice, then open target drawer | Only one drawer at a time; focus returns to the strip button on the target's close as today | Stacked drawers |
| DD-4 | Way kept client-side on the followed load; unknown way → generic early title | No server field (RBC-R-8); a reload loses the starter, so the title stays true instead of guessing | Inferring from dates (fragile across step edits) |
| DD-5 | Strip shows the button in every `available` sub-state | The amber "nothing in Round 2" always points at an action (archive § 9) | Reading the preview in the strip (RBC-N-1) |
| DD-6 | Card B `new` shown as `new − carried` | Server counts carried under `new` (P-6) | Showing raw `new` (double count) |
| DD-7 | `NO_REVIEW_NEEDED` replaced by `No resubmitted results to bring back.` in the catch-up nothing-left state (reversion of RSG-R-2 text) | A sync may still bring new results; the old sentence could be false | Keeping it |

**Step 2.3 reversion challenge (DD-5, DD-7).** "What does removing this break?" — DD-5 removes "no button when none ready": a click with nothing ready still lands on a drawer where card A explains why and B may run; the only breakage is the three spec pins listed in § 8, owned by T-3. DD-7 removes the neutral sentence: the constant is local to the strip (P-10), so the Lead's Results line (RSG-R-5) does not read it, so nothing outside the strip changes. No unaddressed breakage.

## 10. Budget (tripwire)

| Measure | Estimate |
|---|---|
| Tasks | 4 (3 code + 1 qatest walk) |
| LOC | ~650 (≈300 production, ≈350 specs) |
| Review rounds | 5 |

## 11. Premise Ledger

Count: 10 rows — 10 verified, 0 `UNVERIFIED`.
Blast-radius triggers: `live-path` (Admin clicks the Lead card button), `shared-state` (the strip component serves three kinds; `CycleLoads` follows every load), `consumer` (`track`, `FinishedLoad`, strip button hook, `LoadPreview`).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | Live path: Cycle → `timelineVM` sets `catchUpApiId` for the active Lead step (`cycle.logic.ts:415`) → `timeline-steps.ts:170-171` renders `kind="catch-up"` strip → `open()` `early-ready-strip.ts:208-214` → `EarlyMove.openDrawerFor(id, true)` `early-move.ts:110-124` | live-path | cited lines | cc0651a2 | High: the new drawer is unreachable | — |
| P-2 | The strip has three usages (step-two, step-three, catch-up) and branches on `kind()` | shared-state | `grep -rn "qa-cycle-early-strip" client/src/app --include=*.ts` → `timeline-steps.ts` only; `early-ready-strip.ts:111-117, 151` | cc0651a2 | High: change leaks into move strips | — |
| P-3 | `EarlyMove` resolves a timeline from `apiId` and exposes `stateOf`, `read`, `canMove`, `openDrawerFor` | location | `early-move.ts:63, 110-124`; strip calls `stateOf`/`read` `early-ready-strip.ts:142, 199` | cc0651a2 | Low: service API adjusts | — |
| P-4 | Card B can reuse `openLoad({ timelineId })`, the `···` item's path | location | `cycle-view.ts:208, 394-395`; `RunRequest` `load-drawer.ts:15-21` | cc0651a2 | Low | — |
| P-5 | Every load ends through `CycleLoads.end` → `finished` → summary drawer; early moves enter via `track` | location | `cycle-loads.ts:120-123, 167-185`; `early-move.ts:150`; `cycle-view.html:332` | cc0651a2 | High: title cannot know the way | — |
| P-6 | The server preview sends `toLoad.carried?` (counted under `new`) and `roundOneOpen?`; the client model lacks both | data-env | `server/src/ingestion/loads.service.ts:139, 147, 155-160`; `client/src/app/core/api/loads.models.ts:61-80` | cc0651a2 | High: card B count/round-1 reason wrong | — |
| P-7 | The strip's button uses `aria-disabled` to keep focus | other | `early-ready-strip.ts:75-79` comment and binding | cc0651a2 | Low | — |
| P-8 | Strip specs pinning the catch-up button/neutral text | consumer | `grep -n "bring into round 2\|NEUTRAL\|No results need" client/src/app/pages/workspace/cycle/early-ready-strip.spec.ts` → `:220, 227-236, 250, 271` + sync-guard block `:338-410`; `grep -rln "Bring into round 2\|No results need a Round 2" client/src --include=*.spec.ts` → `early-copy.spec.ts`, `early-ready-strip.spec.ts` | cc0651a2 | Low: T-3 owns them | — |
| P-9 | No spec pins "Results loaded"; `track` / `FinishedLoad` readers are `early-move.ts`, `cycle-loads.ts`, `load-summary-drawer.ts` and their specs | consumer | `grep -rn "Results loaded\|The load stopped" client/src --include=*.spec.ts` → 0 hits; `grep -rn "track(" client/src/app --include=*.ts \| grep -v spec` → `cycle-loads.ts:120`, `early-move.ts:150`; `grep -n "track" client/src/app/pages/workspace/cycle/early-move.spec.ts` → two-arg pins `:160, :300`; `grep -rln "FinishedLoad\|ActiveLoad" client/src` → 3 files | cc0651a2 | Low | — |
| P-10 | `NO_REVIEW_NEEDED` is local to the strip | existence | `grep -rn "No results need a Round 2" client/src --include=*.ts` → `early-ready-strip.ts:13` and its spec | cc0651a2 | Low | — |
