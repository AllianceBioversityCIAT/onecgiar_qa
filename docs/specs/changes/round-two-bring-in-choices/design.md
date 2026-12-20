# Round 2 bring-in choices — Design

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/round-two-bring-in-choices` |
| Requirements | `requirements.md` (RBC-R-1..8, RBC-N-1..4) |
| Depth | Standard |
| Approval Mode | gated |
| Stack | Angular 22 (`client/package.json`) → angular-developer; UI → impeccable-bridge (existing patterns, no new direction) |
| Back | none — every read and write already exists |
| Verified at | `2845acac` (code identical to `origin/staging`; the commits after it touch `docs/` only) |
| Judgment | `judgment.md`: lineage 1 escalated → Santi chose option A; lineage 2 round 1 (M-1..M-8) corrected here |

## 1. Executive summary

A new `RoundTwoChoiceDrawer` (front only) sits in front of the two drawers that already work. The catch-up strip's button opens it. Each card hands off to today's drawer: the matrix in catch-up mode, or the load drawer. A view-scoped `RoundTwoChoice` service remembers the opener, so focus returns to the strip button after the hand-off. The finished load remembers which way started it, so the summary title can say so. The server, the matrix drawer and the load drawer stay as they are.

## 2. Architecture overview

| Piece | Today | After |
|---|---|---|
| Strip (catch-up kind) | Button only when a group is ready → `EarlyMove.openDrawerFor(id, true)` | Button whenever readiness is `available` → `RoundTwoChoice.openFor(apiId, opener)` |
| Choice drawer | — | New. Card A reads `EarlyMove` (fresh read on open); card B reads one preview via `LoadsApi.preview` |
| Card A action (`Pick programs and result types`) | — | `RoundTwoChoice.handOff('catch-up')` focuses the strip button and closes the choice drawer. When the choice sheet is disposed (`QaDrawer` `afterClosed`), the service calls `EarlyMove.openDrawerFor(apiId, true)` (unchanged path) |
| Card B action (`Review and load`) | — | `RoundTwoChoice.handOff('sync')`, same order. After disposal the service emits `openLoad` with the view id `t.id`, and the view calls `openLoad({ timelineId })` (same as the `···` item) |
| `QaDrawer` (`ui/drawer`) | Syncs `open` when the sheet is disposed (`onClosed`) | Also emits a new `afterClosed` output at that moment (additive) |
| `CycleLoads` | Follows any load; `FinishedLoad` has no way | `ActiveLoad`/`FinishedLoad` carry an optional `way` set by whoever started the load |
| Summary title | `Results loaded` / `The load stopped` | By way (RBC-R-7) |

## 3. Directory structure (touched)

```
client/src/app/pages/workspace/cycle/
  round-two-choice.ts             NEW  view-scoped service: open, timeline (whole Timeline), opener, session counter, handOff
  round-two-choice.spec.ts        NEW
  round-two-choice-drawer.ts      NEW  the drawer with cards A and B
  round-two-choice-drawer.spec.ts NEW
  round-two-choice.copy.ts        NEW  every RBC text, the state precedence and the pure formatters
  round-two-choice.copy.spec.ts   NEW
  early-ready-strip.ts            catch-up branch only
  early-ready-strip.spec.ts       catch-up pins listed in § 8
  cycle-loads.ts                  `way` on start/track/follow/end
  cycle-loads.spec.ts             way carried to `finished`; resume and poll paths
  early-move.ts                   passes its kind to `track`
  early-move.spec.ts              two `track` pins gain the kind
  load-summary-drawer.ts          title by way
  load-summary-drawer.spec.ts     title cases
  cycle-view.ts / cycle-view.html provide RoundTwoChoice, mount the drawer, wire (openLoad) to openLoad({ timelineId })
  cycle-view.spec.ts              add RoundTwoChoice to the four `set` provider overrides
client/src/app/core/api/loads.models.ts   additive optional `toLoad.carried`, `roundOneOpen` on LoadPreview
client/src/app/ui/drawer/qa-drawer.ts      additive `afterClosed = output<void>()`, emitted in `onClosed()` (DD-10)
client/src/app/ui/drawer/qa-drawer.spec.ts one case: `afterClosed` emits once per disposal, for a close from code and from Esc
```

Not touched (same folder, KZ-changes--round-two-sync-guard-1): `early-move-drawer.ts`, `load-drawer.ts`, `early-copy.ts`, `load.copy.ts` (read only; constants reused), `early-groups.ts` (read only; helpers reused), `early-reads.ts`, `cycle.logic.ts`, `timeline-steps.ts`, `step-*.ts`, `people-drawer.ts`, `progress-drawer.ts`, `cycle-view.main-batch.spec.ts` (uses `add`, P-12). Never: `server/**`, `pages/workspace/review/**`.

## 4. Data model

None.

## 5. API design

No new endpoint. Reads:
- `GET timelines/:id/loads/early-readiness`, through `EarlyMove`. One fresh read per drawer open; no extra read at the hand-off (DD-8).
- `GET timelines/:id/loads/preview`, once per drawer open (RBC-N-1). `rxResource` params are `open() ? apiId : undefined`, the `load-drawer.ts:253-256` pattern, so a closed drawer never reads and a reopen re-reads. On the sync path the load drawer then reads its own preview (`load-drawer.ts:253-256`): two reads in total, accepted (RBC-N-1 bans only the strip from reading).

The client `LoadPreview` gains the two optional fields the server already sends (P-6). The change is additive, so no shape pin breaks (P-9).

## 6. Backend module design

None (RBC-R-8).

## 7. Frontend / UX

### 7.1 `RoundTwoChoice` (service, provided by `CycleView` next to `EarlyMove`)
- Signals: `open`, `timeline: Timeline | null` (the whole view timeline, so both `apiId` and the view `id` are at hand — J-9), `session: number` (incremented on every open, read by card A's fresh guard — R-B-3).
- `openFor(apiId, opener)`: resolves the `Timeline` from `CycleStore.timelines()` by `apiId`, as `EarlyMove.openDrawerFor` does (`early-move.ts:110-111`). A missing timeline opens nothing. It records the opener element (the strip button), **clears `next`**, increments `session` and opens (R-A-2 / R-B-2, M-4).
- `handOff(way)` does nothing when `next` is already set (a second click during the exit). Otherwise it runs in this order (DD-3, DD-10):
  1. Focus the recorded opener when it is still connected; otherwise focus the page title (`cycle-view.html:154`, `#mainTitle`, `tabindex="-1"`).
  2. Record `next = way` and set `open` to false. The choice sheet plays its exit animation.
  3. The drawer's `(afterClosed)` calls `RoundTwoChoice.closed()`. That handler only reads and clears `next`, then **schedules** the open with `queueMicrotask` (M-1). It never opens a drawer synchronously.
  4. In the microtask, the service re-checks that the way can still run (`EarlyMove.canMove()` for catch-up; `CycleStore.canWrite() && !CycleLoads.running()` for sync, M-7). If it can, it opens the target:
     - `catch-up`: `EarlyMove.openDrawerFor(apiId, true)`;
     - `sync`: the service emits `openLoad(t.id)`, which the view routes to `openLoad({ timelineId })`.

     If it cannot, nothing opens; focus stays on the strip button, which now shows the running/closed state.
  5. A plain close (Cancel, Esc, X) leaves `next` unset, so `closed()` opens nothing.

  Why it works (P-13, P-14, P-16, P-17, read in the CDK and spartan sources):
  - The open dialog stack is shared by every `qa-drawer` (root `Dialog`, P-17), but each drawer keeps its own record of what it hid (`_ariaHiddenElements`). That record is restored only when the shared stack empties.
  - When the choice sheet is disposed, one synchronous `closed` emission first reaches spartan → `QaDrawer.onClosed()` → `afterClosed` → `closed()`, and only then the CDK's `_removeOpenDialog`, which empties the stack and restores the app root's `aria-hidden` (P-14).
  - The microtask runs after that emission has finished, so the target's `Dialog.open` always sees an empty stack and hides the app with a clean record (L-1). The target's own open path is also deferred (an effect on `state()`, P-13), but the design does not rely on that alone.
  - Focus stays on the strip button while the choice sheet animates out, because the CDK restore guard does not move it (P-13).
  - The target records the strip button when it attaches and restores focus to it on close.

  `next` lives only between a card click and the choice sheet's disposal. Every `closed()` and every `openFor` clears it, and `handOff` ignores repeats, so no stale target can fire later. That also covers reopening the strip button with the keyboard during the exit (M-4). RBC-N-2.

### 7.2 `RoundTwoChoiceDrawer`
- `QaDrawer` titled `Bring results into round 2`, with the subtitle from RBC-R-1; under it the line `{timeline name} · QA round 2`.
- Body: two `<section>` cards, each `aria-labelledby` its heading; one grid column, two at `sm`.
- Card style reuses the load drawer's hero:
  - enabled card: the tinted hero, `load-drawer.ts:105` (in the `total > 0` branch at `:103`);
  - disabled card: the neutral card, `load-drawer.ts:130` (J-3).
- Each card holds one reason line (`id`) and a button with `aria-disabled` (never `disabled`) plus `aria-describedby` on that line (P-7).
- The state is decided by one pure function per card in `round-two-choice.copy.ts`, in the precedence order of RBC-R-3 and RBC-R-5 (J-6).
- **Card A**
  - Reads `EarlyMove.stateOf(apiId)`. On each open it captures `asked = session` **when it calls** `EarlyMove.read(apiId)`. When that read settles, it records `freshSession = asked` only if `asked` still equals the current `session`; a slow read from an earlier open never marks a later open fresh (L-3). Unlike the strip's per-`apiId` mark (`early-ready-strip.ts:148-150`), this mark is per open, so a second open of the same timeline waits for its own read (R-B-3).
  - Until the read of this open lands, the card shows the skeleton and a disabled button (state 1), even over a cached answer (J-7).
  - Count: G = `movableKeys(cells, true).size` (`early-groups.ts:94-97`, the strip's `cells` count). N = `heroCount(cells, movableKeys(cells, true))` (`early-groups.ts:181-183`, the sum of `cellBack` = `resubmitted + carried`; R-B-4).
  - State order is checked "ready" (G > 0) before "nothing left", which is the strip's order (`early-ready-strip.ts:63, 83`), so card A and the strip cannot disagree (R-B-5).
  - "Nothing left" uses the strip's expression (`early-ready-strip.ts:178-185`) (J-5).
  - "No group ready" applies when G = 0 and candidates remain. Its sentence names the usual cause; a cell that is back but not ready on the server is rare and accepted (R-A-6).
- **Card B**
  - Reads the preview (§ 5). Errors map as `load-drawer.ts:257-263` does.
  - "Cycle closed" comes from `CycleStore.canWrite()`; "a load is running" from `CycleLoads.running()`.
- Footer: `Cancel` closes; it is not a hand-off, so the drawer's own focus return applies.

### 7.3 Strip (catch-up kind only)
- The readiness block is one `@if` chain whose first branch is `!r.available` (`early-ready-strip.ts:59-92`); there is no separate "available" wrapper. For the catch-up, a new block after that chain, `@if (kind() === 'catch-up' && r.available)`, renders the button **once**, followed by `Refresh` only when no group is ready (`@if (!label())`, so the ready state keeps today's "no Refresh while the move is offered", N-B-8) (M-2).
  - Because the button is outside the sub-branches, a re-read that moves the strip from ready to none-ready or nothing-left keeps the same DOM node, so the target sheet's recorded opener stays connected while the target is open (L-2).
  - With `available: false` the block does not render, so there is no button and today's reason text plus `Refresh` stay (RBC-R-6).
- Inside the chain, the ready sub-branch (shared by all three kinds, `early-ready-strip.ts:63-82`) wraps its inline button in `@if (kind() !== 'catch-up')`, so only the catch-up loses it (N-A-8). The none-ready and nothing-left sub-branches render their `Refresh` only when `kind() !== 'catch-up'`. The step-two and step-three strips therefore keep exactly today's markup and order.
- DOM order for the catch-up: the sub-branch text (inside the tinted `early-strip` box when ready), then the button, then `Refresh`, so the strip's buttons read `['Bring into round 2', 'Refresh']` when no group is ready, and `['Bring into round 2']` when some group is ready. The button sits under the tinted box, not inside it. It uses a `viewChild` reference, so `open()` passes it as the opener.
- The `available` branch itself stays mounted while a re-read runs, because a loading state keeps the last readiness (`early-reads.ts:54`; the skeleton shows only when there is no readiness yet, `early-ready-strip.ts:40`).
- `open()` for catch-up → `RoundTwoChoice.openFor(apiId, button)` when the service is provided. When it is not (a strip outside Cycle — none today, P-2) it falls back to today's `openDrawerFor(apiId, true)`.
- Nothing-left text with `emptyCatchUp()` → `No resubmitted results to bring back.`, which replaces `NO_REVIEW_NEEDED`. Without `emptyCatchUp()`, `Nothing left to move` stays.
- Step-two and step-three branches are untouched.

### 7.4 Way through `CycleLoads`
- `LoadWay = 'sync' | 'catch-up' | 'step-three'`.
- `start(t)` follows with `'sync'`. `track(t, started, way?)`. `EarlyMove.move` passes its `kind` (`early-move.ts:139`).
- `resume` follows with no way, both on page load and after `LOADS_ALREADY_RUNNING` (`cycle-loads.ts:86, 110-115`). `poll` keeps the way through `{...a}`.
- At `end`, `FinishedLoad.way?` is copied from the active load.
- Summary title (`load-summary-drawer.ts:78`):

  | Load | Title |
  |---|---|
  | failed | `The load stopped` |
  | not early (`isEarlyLoad(detail)` false; `LoadDetail extends LoadItem`, P-11) | `Results loaded from the Reporting Tool` |
  | early + `catch-up` | `Resubmitted results brought into round 2` |
  | early + `step-three` | `Results moved ahead to step 3` |
  | early + no way | `Results brought into round 2` |

### 7.5 States and edges
| Case | Behaviour |
|---|---|
| A load starts elsewhere while the drawer is open | Both cards go to the "load is running" state (precedence 5 / 6) |
| Preview 409 catalog missing | Card B error, no retry; card A unaffected |
| Readiness 503 | Card A error with retry; card B unaffected |
| Lead step closes while open | The server refuses at the next drawer (existing messages) |
| Mock timeline (no `apiId`) | Strip not rendered (`catchUpApiId` null, `cycle.logic.ts:415`), so the drawer is unreachable |
| Matrix drawer move accepted (`early-move.ts:151` closes it) | The matrix sheet restores focus to the strip button it recorded at attach (P-13) |
| Choice drawer closed with Cancel / Esc / X | `next` unset → nothing opens; the choice sheet's own restore returns focus to the strip button |
| A re-read fails, or returns `available: false`, while the target is open (an error drops the readiness, `early-reads.ts:54`, and the strip shows the skeleton or the error, `early-ready-strip.ts:40`; `available: false` hides the button) | Rare; the strip button is destroyed and focus falls to `<body>` on the target's close. Accepted edge, checked at the qatest walk (T-4) (M-5) |
| Card A's fresh read fails while the choice drawer is open (the strip loses its button) | `handOff` finds the opener disconnected and focuses the page title instead (§ 7.1 step 1) |
| A load starts during the choice sheet's exit | The microtask re-check opens nothing (M-7) |
| Focus on the strip button while the app root is still `aria-hidden` (during the exit) | Allowed by the CDK; whether a screen reader announces it there is checked at the qatest walk (T-4) |
| Strip button clicked while it cannot move | `open()` returns early as today (`early-ready-strip.ts:210`). The "cycle closed" and "load running" reasons show only when that changes while the drawer is open (R-A-5) |

## 8. Shared contracts and consumers

| Symbol / hook | Change | Readers that pin it |
|---|---|---|
| Strip catch-up button and text | Shown in more states, opens the choice drawer, new nothing-left text | `early-ready-strip.spec.ts` (P-8). **Must change:**<br>• `:250` none-ready → button now present<br>• `:358-359` `toEqual(['Refresh'])` → `['Bring into round 2', 'Refresh']`<br>• `:354` test title ("no new button") and `:358` → button now present (NONE_READY case, N-A-9)<br>• `:362` test title and `:369` `toBeNull()` → button now present (ALL_MOVED case, M-3)<br>• `:364` neutral sentence → new text<br>• `:271` `NEUTRAL` const<br>**Green through the fallback (spec provides no `RoundTwoChoice`), edited to provide it and assert `openFor`:** `:235-236`, `:350-351`<br>**Unchanged:** `:220` (skeleton, button null), `:402` (step-three keeps "Nothing left to move") |
| `CycleLoads.track` | Optional 3rd arg | `early-move.ts:150`; `early-move.spec.ts:160, 300` two-arg pins gain the kind; `cycle-loads.spec.ts` two-arg call stays valid |
| `copy().action` `Bring into round 2` | Unchanged | `early-copy.spec.ts:57` stays green |
| `CycleView` providers | `+ RoundTwoChoice` | `cycle-view.spec.ts:98-99, 252-253, 404-405, 462-463` use `set` → add a `RoundTwoChoice` entry to each (J-4, P-12); `cycle-view.main-batch.spec.ts` uses `add` → unchanged |
| `FinishedLoad` | Optional `way` | `load-summary-drawer.ts`, `load-summary-drawer.spec.ts`, `cycle-loads.ts` |
| Summary title | New strings | No spec pins "Results loaded" (P-9) |
| `LoadPreview` | Optional fields | `load-drawer.ts` (ignores them); fixtures typed `LoadPreview` |
| `QaDrawer` | New `afterClosed` output (additive; nothing else changes) | 11 files use `<qa-drawer>` outside `ui/drawer` (`grep -rln "<qa-drawer" client/src/app --include=*.ts`), including the non-consumers `ui-gallery.ts` and `ui-kit.spec.ts`; the new choice drawer becomes the 12th. None binds `afterClosed`, so none changes. `qa-drawer.spec.ts` gains one case (P-15) |

## 9. Design decisions

| # | Decision | Why | Rejected |
|---|---|---|---|
| DD-1 | A chooser in front of the two drawers (proposal Option A; Santi confirmed 2026-12-20) | Zero change to two tested drawers (RBC-R-8) | Merged drawer (Option B) |
| DD-2 | Card A count comes from the same `EarlyMove` readiness, through the strip's helpers | Same number as the strip by construction | A second readiness path |
| DD-3 | `handOff` focuses the strip button, closes the choice drawer, and opens the target only after the choice sheet is disposed | The sheets never overlap, so the app's `aria-hidden` is restored correctly (L-1, P-14). The target records the strip button as its return target (P-13). Santi chose this option on 2026-12-20 after the escalation | Opening the target in the same tick (overlap leaves the app `aria-hidden`, L-1); a watcher on the target's close |
| DD-10 | `QaDrawer` gains an additive `afterClosed` output, emitted when the sheet is disposed; the consumer opens the next drawer in a microtask after it | The only reliable "fully closed" moment. The open stack is shared (root `Dialog`), but each `qa-drawer`'s own `Dialog` keeps a private `aria-hidden` record restored only when the stack empties (P-17), so the next sheet must open after that emptying (P-14) | A timer matched to the 200 ms animation (fragile, breaks with reduced motion); opening inside the `afterClosed` handler itself (runs before the stack empties) |
| DD-11 | The catch-up strip renders its button once, outside the sub-branch chain | A re-read that switches the sub-branch keeps the same node, so focus can return to it (L-2) | Re-resolving the opener at restore time (the CDK has already captured it) |
| DD-4 | The way is kept client-side on the followed load; an unknown way gets the generic early title | No server field (RBC-R-8); a reload loses the starter, so the title stays true instead of guessing | Inferring from dates |
| DD-5 | The strip shows the button in every `available` sub-state | The amber "nothing in Round 2" always points at an action (archive § 9) | Reading the preview in the strip (RBC-N-1) |
| DD-6 | Card B shows `new` as `new − carried` | The server counts carried under `new` (P-6) | Raw `new` (double count) |
| DD-7 | `NO_REVIEW_NEEDED` becomes `No resubmitted results to bring back.` (reverts the RSG-R-2 text) | A sync may still bring new results | Keeping it |
| DD-8 | Card A reads fresh on every open with a per-open `session` guard; the hand-off adds no read of its own (the matrix drawer's own `openDrawer` read stays as today) | No stale enabled button (J-7); the target drawer is unchanged | Trusting the cache |
| DD-9 | Disabled state is decided by a pure precedence function per card | One reason, testable without the DOM (J-6) | Template `@if` cascades |

**Step 2.3 reversion challenge (DD-5, DD-7).** Question asked: "What does removing this break?"
- DD-5 removes "no button when none ready". A click with nothing ready still lands on a drawer that explains why A is disabled, and B may still run. The only breakage is the strip pins listed in § 8, owned by T-3.
- DD-7 removes the neutral sentence. The constant is local to the strip (P-10), so the Lead's Results line (RSG-R-5) does not read it.

No unaddressed breakage.

## 10. Budget (tripwire)

| Measure | Estimate |
|---|---|
| Tasks | 5 (4 code + 1 qatest walk; the choice drawer split from its logic in `tasks.md`) |
| LOC | ~1900 (raised by Santi 2026-12-20 at the T-2 budget tripwire: 1018 after T-1 + T-2, specs larger than estimated; the first estimate was ~950, ≈370 production + ≈580 specs) |
| Review rounds | 6 |

## 11. Premise Ledger

Count: 17 rows — 17 verified, 0 `UNVERIFIED`.

Blast-radius triggers:
- `live-path`: the Admin clicks the Lead card button.
- `shared-state`: the strip component serves three kinds; `CycleLoads` follows every load; the view's provider list.
- `consumer`: `track`, `FinishedLoad`, the strip button hook, `LoadPreview`, the `CycleView` providers.

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | Live path: Cycle → `timelineVM` sets `catchUpApiId` for the active Lead step (`cycle.logic.ts:415`) → `timeline-steps.ts:170-171` renders the `kind="catch-up"` strip → `open()` (`early-ready-strip.ts:208-214`) → `EarlyMove.openDrawerFor(id, true)` (`early-move.ts:110-124`) | live-path | cited lines (both judges) | 2845acac | High: the new drawer is unreachable | — |
| P-2 | The strip has three template usages (step-two, step-three, catch-up), all in `timeline-steps.ts`. It branches on `kind()` | shared-state | `grep -rn "qa-cycle-early-strip" client/src/app --include=*.ts` → selector `early-ready-strip.ts:29`, usages `timeline-steps.ts:165, 168, 171`, query-only hits `cycle.logic.spec.ts:381, 454, 466`; `kind` reads at `early-ready-strip.ts:111-117, 150` | 2845acac | High: the change leaks into the move strips | — |
| P-3 | `EarlyMove` exposes `stateOf`, `read`, `canMove` (`early-move.ts:63`) and `openDrawerFor`, which resolves the timeline (`:110-111`) | location | cited lines; the strip calls `stateOf` at `:142` and `read` at `:203` | 2845acac | Low: the service API adjusts | — |
| P-4 | Card B can reuse `openLoad({ timelineId })`, which takes the view id `t.id` | location | `cycle-view.ts:208, 395`; `load-drawer.ts:15-21, 231-235` (matches `targets()[].id`) | 2845acac | Low | — |
| P-5 | Every load ends through `CycleLoads.end` → `finished` → summary drawer. Early moves enter via `track` | location | `cycle-loads.ts:120-123, 167-182`; `early-move.ts:150`; `cycle-view.html:332` | 2845acac | High: the title cannot know the way | — |
| P-6 | The server preview sends `toLoad.carried?` (counted under `new`) and `roundOneOpen?` (round 2 only). The client model lacks both | data-env | `server/src/ingestion/loads.service.ts:139, 147, 155-160, 423-424`; `client/src/app/core/api/loads.models.ts:61-80` | 2845acac | High: the card B count or the round-1 reason is wrong | — |
| P-7 | The strip's button uses `aria-disabled` so it keeps focus | other | `early-ready-strip.ts:76-79` | 2845acac | Low | — |
| P-8 | Strip specs that pin the catch-up button and the neutral text | consumer | `grep -n "bring into round 2\|NEUTRAL\|No results need" client/src/app/pages/workspace/cycle/early-ready-strip.spec.ts` (case-sensitive) → `:220, 235, 250, 271, 350, 358, 364, 369, 402`; plus `toEqual(['Refresh'])` at `:359`; `grep -rln "Bring into round 2\|No results need a Round 2" client/src --include=*.spec.ts` → `early-copy.spec.ts`, `early-ready-strip.spec.ts` | 2845acac | Low: T-3 owns them | — |
| P-9 | No spec pins "Results loaded". The `track` and `FinishedLoad` readers are listed in § 8 | consumer | `grep -rn "Results loaded\|The load stopped" client/src --include=*.spec.ts` → 0; `grep -rn "track(" client/src/app --include=*.ts \| grep -v spec` → `cycle-loads.ts:120`, `early-move.ts:150`; `grep -n "track" …/early-move.spec.ts` → two-arg pins `:160, :300`; `grep -rln "FinishedLoad\|ActiveLoad" client/src` → 3 files | 2845acac | Low | — |
| P-10 | `NO_REVIEW_NEEDED` is local to the strip | existence | `grep -rn "No results need a Round 2" client/src --include=*.ts` → `early-ready-strip.ts:13`, `early-ready-strip.spec.ts:271` | 2845acac | Low | — |
| P-11 | `isEarlyLoad` works on a `LoadDetail` | data-env | `loads.models.ts:127` (`LoadDetail extends LoadItem`), `:201-204`; server detail spreads `loadItem` (`loads.service.ts:932`) | 2845acac | High: the title is wrong for early loads | — |
| P-12 | Four `cycle-view.spec.ts` blocks replace the view providers with `set`; `main-batch` uses `add` | consumer | `grep -n "overrideComponent(CycleView" -A2 client/src/app/pages/workspace/cycle/cycle-view.spec.ts` → `:98-99, 252-253, 404-405, 462-463` | 2845acac | High: the view suite throws NullInjector | — |
| P-13 | The drawers use the CDK `Dialog` with `restoreFocus: true`. A sheet records the element focused when it attaches. On close it restores focus to that element only when focus is on `<body>`, on the sheet itself, or inside it | other | `client/node_modules/@spartan-ng/brain/fesm2022/spartan-ng-brain-dialog.mjs:8` (`Dialog` from `@angular/cdk/dialog`), `:26, :231, :349` (`restoreFocus: true`); `client/node_modules/@angular/cdk/fesm2022/dialog.mjs:240-245` (`_elementFocusedBeforeDialogWasOpened` captured in `_initializeFocusTrap`), `:206-227` (restore guard at `:219`); `_recaptureFocus` only on a backdrop click (`:371`). Spartan opens the sheet from an effect on `state()` (`spartan-ng-brain-dialog.mjs:369-377`) and disposes it only after the exit animations (`:82-94`, `_finishClose` `:158-173`) | 2845acac | High: DD-3's ordering does not return focus. Caught by the qatest keyboard check (T-4); a refutation goes to the Pivot Protocol | — |
| P-14 | On disposal, one synchronous `closed` emission reaches spartan's subscriber **first** (→ `QaDrawer.onClosed()` → `afterClosed`), and the CDK's `_removeOpenDialog` (which empties the stack and restores `aria-hidden`) **second**. So code in the `afterClosed` handler still sees the closing sheet in the stack; a microtask after it does not | other | Spartan builds `BrnDialogRef` in the `providers` callback (`spartan-ng-brain-dialog.mjs:238-241`). The CDK runs that callback in `_attachDialogContent` (`client/node_modules/@angular/cdk/fesm2022/dialog.mjs:490` → `:566, :579` → `:596`), so spartan subscribes to `closed` at `:74-76` before the CDK subscribes `_removeOpenDialog` at `dialog.mjs:492`. `DialogRef.close` emits synchronously (`dialog.mjs:380-389`); restore at `:614-626`; `closed.emit` at spartan `:393-397`; `qa-drawer.ts:65, 152-154`. Corrected after lineage 2 (both judges; the first wording had the order reversed) | 9291977f | High: the target opens before the stack empties (L-1 returns); guarded by the microtask (§ 7.1 step 3) and a service spec | — |
| P-15 | 11 files outside `ui/drawer` use `<qa-drawer>` (including `ui-gallery.ts`, `ui-kit.spec.ts`); none binds an `afterClosed` output today | consumer | `grep -rln "<qa-drawer" client/src/app --include=*.ts` → 14 files, 11 outside `ui/drawer`; `grep -rn "afterClosed" client/src/app` → 0 | 9291977f | Low: an additive output breaks nothing | — |
| P-16 | `QaDrawer.onClosed()` runs for every disposal: Esc, X, overlay, close from code and overlay detachment. It is skipped only on component destroy, when `next` no longer matters | other | Every close ends in `_cdkDialogRef.close` (`spartan-ng-brain-dialog.mjs:119, 171`) → `closed$` → `closed.emit` (`:393-397`), skipped when `_destroyed` (`:365, 396`); detachments `dialog.mjs:374-377` | 9291977f | High: the target never opens after a card click | — |
| P-17 | `Dialog` is a root service. A `qa-drawer`'s own `Dialog` delegates `openDialogs` to its parent, so the stack is shared across drawers, while `_ariaHiddenElements` is per instance | other | `dialog.mjs:447-450` (`_parentDialog = inject(Dialog, {skipSelf})`), `:456` (`_ariaHiddenElements`), `:458-460` (`openDialogs` getter), `:657-671` (`ɵngDeclareService`; root by the Angular v22 `@Service` default, inferred — not stated in the file); `qa-drawer.ts:51-58` | 9291977f | Low: DD-10's reason changes, the mechanism stays | — |
