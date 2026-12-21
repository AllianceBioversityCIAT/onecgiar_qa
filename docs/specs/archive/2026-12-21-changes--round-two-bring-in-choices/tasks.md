# Round 2 bring-in choices — Tasks

| Field | Value |
|---|---|
| Spec | `changes/round-two-bring-in-choices` (Standard, front only) |
| Design | `design.md` at `4fdbcc35`, `JUDGMENT: APPROVED ✅` (lineage 2) |
| Branch | `feat/round-two-bring-in-choices` → `-dev` copy → `dev` (qatest) → `staging` with Yeck's OK |
| Node | 22+ (`C:\Program Files\nodejs`) for `ng build` / `ng test` |
| Off limits | `server/**`, `client/src/app/pages/workspace/review/**` |
| Budget | 5 tasks (the design's 4, with the choice drawer split from its logic so each review reads one file set); ~1900 LOC (raised from ~950 by Santi 2026-12-20, T-2 tripwire); 6 review rounds |

Verification for every code task (AGENTS.md § Verification commands): `cd client && npx ng build && npx ng test --watch=false`. The baseline before T-1 is recorded in `execution.md`.

## Dependency graph

```
T-1 (way + titles) ─────────────┐
T-2 (afterClosed + service + copy) ─→ T-3 (choice drawer) ─→ T-4 (strip + view wiring) ─→ T-5 (qatest walk, HITL)
T-1 ────────────────────────────────────────────────────────→ T-4
```

T-1 and T-2 can run in parallel (no shared file). T-3, T-4 and T-5 are serial.

## T-1: Carry the way of each load and title the summary by it

- **Status:** [x]
- **Size:** M
- **Depends on:** none
- **Requirements:**
  - RBC-R-7: all titles and the scenario "Catch-up ends", including "BUT a sync must NOT be titled with an early-move title, nor an early move with `Results loaded from the Reporting Tool`".
  - RBC-R-4 / RBC-R-5 data prerequisite: the optional `toLoad.carried` and `roundOneOpen` on the client `LoadPreview`.
  - RBC-R-8 for the `track` pins.
- **Design refs:** § 7.4, § 8 (`CycleLoads.track`, `FinishedLoad`, `LoadPreview` rows), DD-4, P-5, P-6, P-9, P-11.
- **Scope:**
  - Change `client/src/app/pages/workspace/cycle/cycle-loads.ts`:
    - `LoadWay` type;
    - `ActiveLoad.way?` / `FinishedLoad.way?`;
    - `start(t)` follows with `'sync'`;
    - `track(t, started, way?)`;
    - `end` copies the way.
  - Change `early-move.ts` (pass `kind` to `track`).
  - Change `load-summary-drawer.ts` (title by `isEarlyLoad(detail)` + `way`, the § 7.4 table).
  - Change `client/src/app/core/api/loads.models.ts` (additive optional `toLoad.carried?: number`, `roundOneOpen?: number`).
  - Not touched: `early-move-drawer.ts`, `load-drawer.ts`, `early-copy.ts`, `load.copy.ts`, `early-groups.ts`, `early-reads.ts`, `cycle.logic.ts`, `timeline-steps.ts`, `step-*.ts`, `people-drawer.ts`, `progress-drawer.ts`, `server/**`.
- **Tests:**
  - `load-summary-drawer.spec.ts`: five title cases — failed; not early; early + `catch-up`; early + `step-three`; early + no way.
  - `cycle-loads.spec.ts`:
    - way `'sync'` from `start`;
    - way from `track`;
    - way kept through a poll;
    - no way after `resume`, both on page load and after `LOADS_ALREADY_RUNNING`.
  - `early-move.spec.ts:160, 300`: both pins gain the kind `'step-three'` (both open with `openDrawer(T58)`, no catch-up flag); the `'catch-up'` kind is pinned by a new case in `describe('EarlyMove, round-2 catch-up')` (corrected at execute time, 2026-12-20, see `execution.md` T-1).
- **Verification:** the client command above.
- **Falsifier:**
  - Return the old constant `'Results loaded'` for a non-failed load. The "not early" and "early + catch-up" cases go red: predicted `expected 'Results loaded' to be 'Results loaded from the Reporting Tool'`.
  - Drop the `way` copy in `end`. The `catch-up` title case goes red: it falls to `Results brought into round 2`.
  - Make `title` test `way === 'sync'` instead of `!isEarlyLoad(detail)`. The fixture "resumed sync (no way, not early)" diverges.
- **Red run:** predicted — greenfield artifact (observed in T-1): the new title and way cases do not exist yet. T-1 quotes in `execution.md` the red of each new case against the pre-change `load-summary-drawer.ts` / `cycle-loads.ts` before the change lands.
- **Disqualifier:**
  - The title spec builds `FinishedLoad` without an `early` key on the "early" fixtures. The early branch is then never exercised.
  - A green that comes only from the `failed` case.
- **Consumers:**
  - `early-move.spec.ts:160, 300` (two-arg `track` pins). Found with `grep -n "track" client/src/app/pages/workspace/cycle/early-move.spec.ts`.
  - `cycle-loads.spec.ts:172`: a two-arg call that stays valid.
  - `load-summary-drawer.spec.ts`.
  - The `LoadPreview` fixtures typed in `load-drawer.spec.ts` stay valid, because the fields are optional.
- **Review:** checklist — a small, typed, additive change with an existing harness.
- **Done when:**
  - All five titles are pinned.
  - The way survives poll and resume as specified.
  - Each falsifier was observed red and reverted.
  - `ng build` and `ng test` are green.
  - No assertion was edited outside the listed pins.
- **Skills:** angular-developer

## T-2: Add `QaDrawer.afterClosed`, the `RoundTwoChoice` service and the choice copy

- **Status:** [x]
- **Size:** M
- **Depends on:** none
- **Requirements:**
  - RBC-R-2 count rule and the AND IT MUST "singular forms for 1"; RBC-R-2 BUT "count must NOT differ from what the strip counts".
  - RBC-R-3: the full precedence table, and the scenarios "Nothing resubmitted", "Everything already brought in" and "Stale answer" (pure part).
  - RBC-R-4 count rule (`new − carried`, zero parts omitted).
  - RBC-R-5: the full precedence table and the scenario "Round 1 still open" with its singular AND IT MUST.
  - RBC-N-2: the hand-off focus and no app left `aria-hidden` (service part).
  - RBC-N-4.
  - RBC-R-8: the `QaDrawer` allowance only.
- **Design refs:** § 7.1, § 7.2 (state functions), DD-3, DD-9, DD-10, P-13, P-14, P-16, P-17.
- **Scope:**
  - Change `client/src/app/ui/drawer/qa-drawer.ts`: add `afterClosed = output<void>()`, emitted in `onClosed()` on every disposal. This is the only change to a shared UI file, named per the shared-boundary rule.
  - Create `client/src/app/pages/workspace/cycle/round-two-choice.ts`, a service provided by the view (not root):
    - signals `open`, `timeline`, `session`;
    - `openFor(apiId, opener)`, which clears `next`;
    - `handOff(way)`, which ignores a call while `next` is set: it focuses the opener (or `#mainTitle`), sets `next` and closes;
    - `closed()`: reads and clears `next` and schedules a `queueMicrotask`. The microtask re-checks `canMove` / `canWrite() && !running()`, then calls `EarlyMove.openDrawerFor(apiId, true)` or emits `openLoad(t.id)`.
  - Create `round-two-choice.copy.ts`:
    - every RBC text;
    - `cardAState(...)` and `cardBState(...)` (pure, precedence order; "ready" checked before "nothing left");
    - the count formatters (reusing `movableKeys`, `heroCount`, `cellBack` from `early-groups.ts`).
  - Not touched: every other `ui/**` file; `early-groups.ts` (read only); the not-touched list of T-1; `server/**`.
- **Tests:**
  - `qa-drawer.spec.ts`: `afterClosed` emits once for a close from code and once for Esc.
  - `round-two-choice.spec.ts`:
    - (a) `handOff` focuses the connected opener, or `#mainTitle` when the opener is detached, **before** `open` turns false;
    - (b) nothing opens synchronously inside `closed()`; the target opens only after `await Promise.resolve()`;
    - (c) a plain close opens nothing;
    - (d) a second `handOff` during the exit is ignored;
    - (e) `openFor` clears a pending `next`;
    - (f) the re-check opens nothing while `loads.running()` is true;
    - (g) a missing timeline opens nothing.
  - `round-two-choice.copy.spec.ts`:
    - one case per precedence row of RBC-R-3 and RBC-R-5;
    - the scenario numbers (`5 results ready in 2 groups`, `6 not resubmitted yet stay out`, `12 results: 5 new · 5 resubmitted · 2 carried`, `3 round-1 results have not been closed…`);
    - the singular forms;
    - card A's G and N equal the strip's `readyCounts(...).cells` and `heroCount(...)` on the same fixture.
- **Verification:** the client command above.
- **Falsifier:**
  - Move the open inside `closed()` synchronously. Case (b) goes red: predicted `expected openDrawerFor not to have been called` before the microtask.
  - Swap precedence rows 6 and 7 of card A. The "Everything already brought in" fixture (moved 3, back 0, waiting 0) reads the not-resubmitted sentence and goes red.
  - Show raw `new`. The 7/5/2 fixture reads `7 new` and goes red.
  - Remove the `emit` in `onClosed`. The `qa-drawer` case goes red.
- **Red run:** predicted — greenfield artifact (observed in T-2): the service, the copy file and the new `qa-drawer` case do not exist yet. T-2 quotes each falsifier's observed red in `execution.md`.
- **Disqualifier:**
  - Case (b) passes because `openDrawerFor` is a mock that is never wired. The spec must assert that it IS called after the microtask.
  - Focus assertions run without the opener attached to `document`.
  - The count parity case uses a fixture with one cell, so G = N trivially. Use ≥ 2 cells, one with `carried > 0`.
- **Consumers:**
  - `qa-drawer.ts`: 11 files outside `ui/drawer` use `<qa-drawer>`, none binds `afterClosed` (`grep -rln "<qa-drawer" client/src/app --include=*.ts`); `qa-drawer.spec.ts`.
  - No other shared symbol changes.
- **Review:** full — shared UI file plus ordering logic whose failure class (focus, `aria-hidden`) jsdom cannot show.
- **Done when:**
  - Cases (a)–(g) and every precedence row are green.
  - Each falsifier was observed red and reverted.
  - `qa-drawer` behaviour is unchanged for the other 11 users (their suites green).
  - `ng build` is green.
- **Skills:** angular-developer, impeccable-bridge
- **Design route:** existing patterns (`qa-drawer`, `qaBtn`); no new direction. Evidence: copy matches requirements word for word (diff of strings in the copy spec).

## T-3: Build the choice drawer with cards A and B

- **Status:** [x]
- **Size:** M
- **Depends on:** T-2
- **Requirements:**
  - RBC-R-1, scenario "Admin opens the drawer from the Lead card": BUT "must NOT start any load by itself"; AND IT MUST "name the timeline".
  - RBC-R-2: the hand-off part of the scenario "Some groups ready" (`Pick programs and result types` opens today's matrix drawer in catch-up mode, and the choice drawer closes).
  - RBC-R-3: the rendering of each state, BUT "card B must NOT be disabled by card A's state", and the scenario "Stale answer" (skeleton + disabled until this open's read lands).
  - RBC-R-4, scenario "Preview with results": AND IT MUST "show a skeleton while the preview is read"; BUT "must NOT start a load before the Admin confirms".
  - RBC-R-5: the rendering of each state.
  - RBC-N-1: one preview read per open, none while closed.
  - RBC-N-2: labelled regions, `aria-disabled` + `aria-describedby`.
  - RBC-N-3 (structure only; the visual check is in T-5).
- **Design refs:** § 5, § 7.2, § 7.5, DD-2, DD-6, DD-8.
- **Scope:**
  - Create `client/src/app/pages/workspace/cycle/round-two-choice-drawer.ts` (inline template; reuses `QaDrawer`, `qaBtn`, `qa-loading` skeleton).
    - Card A: on each open it calls `EarlyMove.read(apiId)` with the per-open `session` guard, capturing `asked` at call time.
    - Card B: `rxResource` preview with params `open() ? apiId : undefined`.
    - Buttons call `RoundTwoChoice.handOff(...)`.
  - Not touched: `early-move-drawer.ts`, `load-drawer.ts`, the T-1 not-touched list, `server/**`.
- **Tests:** `round-two-choice-drawer.spec.ts`
  - one rendering case per state of RBC-R-3 and RBC-R-5;
  - card B is still enabled while card A is disabled;
  - skeleton over a cached readiness until this open's read resolves, including a second open of the same timeline;
  - a slow read from open 1 resolving after open 2 does not mark open 2 fresh;
  - preview called once per open and not while closed;
  - no `LoadsApi.start` / `startEarly` call on any click;
  - each button calls `handOff` with its way;
  - `aria-describedby` points at the reason line;
  - the timeline name is shown.
- **Verification:** the client command above.
- **Falsifier:**
  - Drop the `open()` gate on the preview params. The "not while closed" case goes red: predicted `expected preview to have been called 0 times, got 1`.
  - Mark fresh at settle time with the current `session`. The slow-read case goes red.
  - Bind `disabled` instead of `aria-disabled`. The focusability case goes red.
- **Red run:** predicted — greenfield artifact (observed in T-3).
- **Disqualifier:**
  - States asserted only by a CSS class. Assert the reason text and the `aria-disabled` attribute.
  - Preview call count read from a mock that `rxResource` never subscribes to (no `TestBed.flushEffects` / stable wait).
- **Consumers:** none (new component; no shared symbol changed).
- **Review:** full — the main UI surface and the state matrix.
- **Done when:**
  - Every state renders its single reason.
  - The scenarios above are pinned.
  - The falsifiers were observed red and reverted.
  - Build and tests are green.
- **Skills:** angular-developer, impeccable-bridge, tailwind-design-system
- **Design route:** existing patterns. The enabled card uses the load hero's tinted card (`load-drawer.ts:105`), the disabled card the neutral card (`:130`); `qa-loading` skeletons. Evidence: side-by-side check against the mockup `mockup/round-two-choice.html` at T-5.

## T-4: Open the drawer from the strip and wire it into the Cycle view

- **Status:** [x]
- **Size:** M
- **Depends on:** T-1, T-3
- **Requirements:**
  - RBC-R-6, scenario "None ready, Round 2 empty": BUT "when readiness is `available: false` the strip must NOT show the button"; AND IT MUST "keep the step 1 → 2 and step 2 → 3 strips exactly as today".
  - RBC-R-6: the nothing-left text `No resubmitted results to bring back.` (amends RSG-R-2).
  - RBC-R-8, scenario "Existing suites": no assertion edits beyond the § 8 list, and `git diff` shows no `server/` or `review/**` file.
  - RBC-N-2: the stable opener, so focus returns after a re-read.
  - RBC-R-1: the scenario's WHEN (clicking `Bring into round 2` opens the choice drawer).
- **Design refs:** § 7.3, § 7.5, § 8, DD-5, DD-7, DD-11, P-1, P-2, P-8, P-12.
- **Scope:**
  - Change `client/src/app/pages/workspace/cycle/early-ready-strip.ts`:
    - wrap the shared ready sub-branch's inline button in `@if (kind() !== 'catch-up')`;
    - gate the none-ready and nothing-left sub-branches' `Refresh` with `kind() !== 'catch-up'`;
    - add a new block after the chain, `@if (kind() === 'catch-up' && r.available)`, holding the button (`viewChild`) and then `Refresh` under `@if (!label())`;
    - `open()` for catch-up calls `RoundTwoChoice.openFor(apiId, button)` when provided, and falls back to `openDrawerFor(apiId, true)` otherwise;
    - `NO_REVIEW_NEEDED` → `No resubmitted results to bring back.`.
  - Change `cycle-view.ts` / `cycle-view.html`: provide `RoundTwoChoice`, mount `<qa-cycle-round-two-choice-drawer>`, and route its `openLoad` to `openLoad({ timelineId })`.
  - Change `cycle-view.spec.ts`: add a `RoundTwoChoice` entry to the four `set` overrides.
  - Not touched: `timeline-steps.ts`, `cycle.logic.ts`, `cycle-view.main-batch.spec.ts`, the T-1 not-touched list, `server/**`, `pages/workspace/review/**`.
- **Tests:** `early-ready-strip.spec.ts`, edited exactly as design § 8:
  - `:250`, `:354`/`:358`, `:362`/`:369`: the button is now present;
  - `:358-359`: `['Bring into round 2', 'Refresh']`;
  - `:364`: new text;
  - `:271`: the `NEUTRAL` const;
  - `:235-236` and `:350-351`: provide `RoundTwoChoice` and assert `openFor`.

  New cases:
  - with READY, the catch-up shows the button and no `Refresh`;
  - a re-read from READY to NONE_READY keeps the same button node (`===`);
  - with `available: false`, no button;
  - the step-three and step-two strips keep their markup (button inside the box, `Refresh` where it was).

  Plus `cycle-view.spec.ts` green with the provider entries.
- **Verification:** the client command above, plus `git diff --stat origin/staging...HEAD -- server client/src/app/pages/workspace/review` → empty.
- **Falsifier:**
  - Render the button inside the sub-branches. The "same node after a re-read" case goes red: predicted `expected <button> to be <button>` (identity).
  - Drop the `r.available` gate. The `available: false` case goes red.
  - Drop the `kind() !== 'catch-up'` wrap. The step-three spec at `:154-156` sees two buttons and goes red.
- **Red run:** predicted — the edited pins at `:250`, `:358-359` and `:369` run red against the pre-change template once edited (observed in T-4, quoted in `execution.md`). The new identity case is greenfield (observed in T-4).
- **Disqualifier:**
  - The identity case re-queries the button after a full re-mount (a new fixture) instead of after a readiness change on the same fixture.
  - The step-three markup check compares only text, not button count and order.
- **Consumers:**
  - `early-ready-strip.spec.ts`: the lines listed in design § 8.
  - `early-copy.spec.ts:57`: unchanged.
  - `cycle-view.spec.ts:98-99, 252-253, 404-405, 462-463`.
  - `cycle.logic.spec.ts:381, 454, 466`: query only, unchanged.
- **Review:** full — it changes a component shared by three strips, with explicit non-regression clauses.
- **Done when:**
  - The § 8 list is applied, with no other assertion edits (`git diff` of spec files reviewed line by line).
  - The new cases are green.
  - The falsifiers were observed red and reverted.
  - Build and tests are green.
  - The diff is clean of `server/` and `review/**`.
- **Skills:** angular-developer, impeccable-bridge
- **Design route:** existing strip markup; no new direction. Evidence: the strip's buttons in each state listed in the T-5 walk.

## T-5: Walk the change on qatest (HITL)

- **Status:** [x]
- **Size:** S
- **Depends on:** T-4, deployed to `dev` through the `-dev` copy (memory: dev merge via `-dev` copy).
- **Requirements:** every requirement's observable behaviour on real data; RBC-N-2 (real focus return and screen-reader visibility); RBC-N-3 (393 px, 768 px, desktop; light and dark); the counts gate ("card A = strip; card B = load drawer total").
- **Design refs:** § 7.5 (accepted edges), requirements § 7.
- **Scope:** a manual walk on qatest with Santi's Admin account. No code. Results are recorded in `execution.md`.
- **Checklist:**
  1. On a timeline with the Lead step in progress, the Lead card shows `Bring into round 2` in the ready, none-ready and nothing-left states, and not when unavailable.
  2. The drawer shows both cards with counts. Card A's count equals the strip's ready count. Card B's total equals the load drawer's preview total.
  3. Each disabled reason that the data allows is seen, at least none-ready (A) and one of B's.
  4. `Pick programs and result types` closes the choice drawer, then opens the matrix drawer in catch-up mode. `Review and load` opens the load drawer with this timeline selected.
  5. Keyboard only, through both hand-offs:
     - after closing the target drawer, focus is on `Bring into round 2`;
     - after a confirmed catch-up, focus is on the same button.
  6. After each hand-off and close, in DevTools: the app root (sibling of `.cdk-overlay-container`) has no `aria-hidden`.
  7. Screen reader (NVDA or Narrator): the strip button is announced after closing.
  8. Summary titles: `Resubmitted results brought into round 2` after a catch-up; `Results loaded from the Reporting Tool` after a sync.
  9. Responsive at 393 px, 768 px and desktop, light and dark. Compare against `mockup/round-two-choice.html`.
- **Verification:** each checklist item recorded as observed / not observed with a screenshot or note.
- **Falsifier:** n/a (manual).
- **Red run:** n/a (no test gate).
- **Disqualifier:** a step observed on a timeline that is not in the Lead step, or with a mock timeline (no `apiId`), proves nothing. A real catch-up or sync must not be run on a timeline without Santi's OK, because it writes round-2 memberships.
- **HITL access & impact:** Santi's own Admin login in the browser; no credential in chat. A confirmed catch-up or sync writes round-2 memberships on TEST, which is acceptable on a test timeline only. Choose a test timeline (memory: QA results must be W1/W2).
- **Consumers:** none.
- **Review:** checklist — a HITL record, not code.
- **Done when:** items 1–9 are recorded, or waived by Santi by name with the owed checks listed. HITL merge gate: no merge to `staging` before that.
- **Skills:** claude-in-chrome (optional, for screenshots)

## Coverage check (scenario and clause level)

| Requirement clause | Owner |
|---|---|
| RBC-R-1 scenario, BUT no load, AND IT MUST name the timeline | T-3 (render, no start); T-4 (WHEN: click opens) |
| RBC-R-2 count rule, singular, BUT same as strip | T-2 (pure); T-3 (hand-off) |
| RBC-R-3 table rows 1–8, scenarios ×3, BUT B not disabled by A | T-2 (precedence); T-3 (render, stale answer, B independent) |
| RBC-R-4 count, scenario, AND IT MUST skeleton, BUT no load before confirm | T-2 (count); T-3 (skeleton, no start) |
| RBC-R-5 table rows 1–8, scenario, AND IT MUST singular | T-2; T-3 |
| RBC-R-6 scenario, BUT no button when unavailable, AND IT MUST other strips unchanged, new nothing-left text | T-4 |
| RBC-R-7 titles, scenario, BUT no cross-titles | T-1 |
| RBC-R-8 scenario (suites, `git diff` clean), `QaDrawer` allowance | T-4 (suites, diff); T-2 (allowance) |
| RBC-N-1 | T-3 |
| RBC-N-2 regions/aria, focus return, no `aria-hidden` | T-3 (aria); T-2 (hand-off logic); T-4 (stable opener); T-5 (real browser + screen reader) |
| RBC-N-3 | T-5 |
| RBC-N-4 | T-2 |

13 rows, 0 clauses without an owner.
