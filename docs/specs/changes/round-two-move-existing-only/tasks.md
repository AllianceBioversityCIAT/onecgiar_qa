# Round-2 move of the timeline's own results during step 3 — Tasks

| Field | Value |
|---|---|
| Budget | 3 tasks (T-1 done) · ~450 LOC front (≈170 prod, ≈280 tests) · 3 review rounds |
| Branch | `fix/round-two-move-existing-only` (from `origin/staging`); to `dev` via a `-dev` copy |
| Depth | Standard (front) |

T-1 → T-2 → T-3

## T-1: Server — existing-only move while the Lead step is in force

- **Status:** [x] (`b3e433c6`, in `dev` at `b7a54851`; reviewer round 2 PASS)
- **Requirements:** RTM-R-1..4, RTM-NFR-1..2
- **Review:** full (done)

## T-2: Front rules and copy — `catch-up` kind, `allowWaiting`, per-kind text

- **Status:** [x] (reviewer PASS, attempt 1; `execution.md`)
- **Size:** M
- **Depends on:** T-1
- **Requirements:** RTM-R-6 (cell rule, group rule, scenario "whole program with a waiting-only type", BUT not sent, AND IT MUST keep `waiting == 0` elsewhere); RTM-R-7 (all catch-up text, BUT no "move ahead early" / "before their step opens"); copy part of RTM-R-5 (`noneReady`)
- **Design refs:** §6.2, §6.3, §7, DD-1, DD-2, DD-6, DD-7, DD-10, DD-11; P-2, P-8, P-9, P-12
- **Scope:** `early-copy.ts` (`EarlyKind` + `'catch-up'`; `EarlyCopy` fields of §6.2 for the three kinds, existing values verbatim; `unavailableText` per kind with the §6.2 catch-up rows), `load.copy.ts` (`earlyReasonText` / `earlyMoveErrorMessage` take the kind; catch-up rows), `early-groups.ts` (optional `allowWaiting`, default `false`, through `cellReady`, `movableKeys`, `groupReady`, `group`, `programGroups`, `typeGroups`, `readyCounts`, `selectedCells`; group rule of §6.3). Not touched: templates, services, server.
- **Design route:** existing Cycle admin view · page mode: admin tool · `ENV` unchanged · lead `impeccable-bridge` (copy only) · platform: web
- **Tests:**
  - `early-groups.spec.ts`: catch-up cell 2 resubmitted / 1 waiting / server ready → movable; waiting-only cell → not movable; the RTM-R-6 scenario (SP03 policy 2/1 + innovation 0/1): program group ready, `selectedCells` with the group's keys → only SP03 × policy, hero 2; same inputs without the flag → today's answers (cell not movable, group not ready).
  - copy spec (in `early-move.spec.ts` or a new `early-copy.spec.ts`): every catch-up string free of `/move(d)? (ahead )?early|moving early|before their step opens|normal load/i`; step-three and step-two values equal today's literals (title, action, willMove, howTitle, submit, yes, heroNotes parts, toast); every reason of `EarlyUnavailableReason` and every code of `LOAD_ERROR` used by `earlyMoveErrorMessage` returns a catch-up text for `catch-up`.
- **Verification:** `cd client && npx ng test --include='src/app/pages/workspace/cycle/**/*.spec.ts' --watch=false` and `npx ng build`.
- **Falsifier:** drop `allowWaiting` from `selectedCells` → the RTM-R-6 scenario test sends nothing (red); make the flag default `true` → "without the flag" test red; change one step-three literal → verbatim test red; leave `EARLY_STEP_NOT_PROGRAMS` kind-blind → forbidden-phrase test red ("Use a normal load").
- **Red run:** predicted — greenfield artifact (observed in T-2): the new tests fail before the flag/copy exist; quote the first red in `execution.md`.
- **Disqualifier:** a green with the flag never passed by any caller proves nothing for catch-up; the scenario test must call with `allowWaiting: true`.
- **Consumers:** P-8 (`early-groups.spec.ts`, `early-groups.step-two.spec.ts`, `early-move-drawer.ts`, `early-ready-strip.ts`), P-9 (copy readers), `load.copy.ts` readers (`early-move.ts`, `early-copy.ts`, load drawer specs — grep `earlyMoveErrorMessage\|earlyReasonText` at start).
- **Review:** full — shared rules read by two existing moves.
- **Done:** tests above green, existing cycle specs green, build green, forbidden-phrase test in place.
- **Skills:** angular-developer, tdd, impeccable-bridge

## T-3: Front surfaces — Lead card strip, drawer, service

- **Status:** [x] (reviewer PASS, attempt 1; `execution.md`)
- **Size:** M
- **Depends on:** T-2
- **Requirements:** RTM-R-5 (strip on the Lead card only while active; BUT not on other cards, closed timeline, Lead upcoming/closed; other strips unchanged; states), RTM-R-6 (drawer pick and send, `+N out`, group tag), RTM-R-7 (drawer, strip, toast, refusals read the copy)
- **Design refs:** §6.1, §6.2 (hero parts, strip extras), §7, DD-3, DD-4, DD-8, DD-9, DD-10, DD-12; P-1, P-3, P-4, P-6, P-7, P-10, P-11, P-13
- **Scope:** `cycle.logic.ts` (`StepCardVM.catchUpApiId`), `timeline-steps.ts` (mount `kind="catch-up"`), `early-ready-strip.ts` (action from copy; catch-up opens `EarlyMove.openDrawerFor(id, true)`; fresh read on mount with skeleton until it lands; whole line hidden; `allowWaiting`), `early-move.ts` (`catchUp` signal set in `openDrawer` / `openDrawerFor`; toast and refusal by kind snapshot in `move()`), `early-move-drawer.ts` (every P-4 literal from copy; hero parts with today's span classes; `allowWaiting` through `canPick`/`movableCells`, `mode`, `groups`, `selected`, `submit`; `+N out`; group tag), `cycle-view.html` (`[kind]` from `early.catchUp()`).
- **Design route:** existing Cycle admin view · page mode: admin tool · `ENV` unchanged · lead `impeccable-bridge` · platform: web · reuse strip/drawer tokens, `qaBtn [loading]`, `qa-loading` skeleton
- **Tests:**
  - `cycle.logic.spec.ts`: `catchUpApiId` set only on the Lead step when live and `active`; null when the Lead step is upcoming, done, the timeline closed, or on any other step; `earlyApiId` answers unchanged (`:366-371`).
  - `early-ready-strip.spec.ts`: catch-up shows the skeleton with a cached answer until the fresh read lands; "Bring into round 2" opens `EarlyMove` with `catchUp = true`; whole line hidden; step-three strip still opens with `false`.
  - `early-move.spec.ts`: `openDrawer(t)` after a catch-up open resets `catchUp` to `false`; a refusal after the drawer closed uses the kind snapshot; catch-up toast text.
  - `early-move-drawer.spec.ts`: catch-up title/hero/buttons/how from copy; step-three hero text and bold unchanged; pick a cell with waiting → confirm → emitted cells contain it; program group with a waiting-only type → emits only the movable cell; `+N out` and group tag shown only in catch-up.
- **Verification:** same `ng test` command and `npx ng build`; manual at the qatest walk: Lead card strip, drawer at desktop and 390 px, focus back to the strip button.
- **Falsifier:** `catchUpApiId` on the programs step → logic spec red; `ensure` instead of `read` → skeleton test red; `openDrawer` not resetting → reset test red; drawer `submit` without the flag → emitted-cells test red.
- **Red run:** predicted — greenfield artifact (observed in T-3); quote the first red in `execution.md`.
- **Disqualifier:** a drawer test that sets cells already "movable" by hand (not from readiness cells) proves nothing about the threading.
- **Consumers:** P-9 files, `cycle-view.spec.ts`, `cycle-view.main-batch.spec.ts`, `early-ready-strip.step-two.spec.ts`, `early-move-drawer.step-two.spec.ts`, `step-two-move.spec.ts`.
- **Review:** full — UI behaviour on a production admin screen.
- **Done:** tests green, build green, existing step-two/step-three specs green; manual checks recorded at the qatest walk.
- **Skills:** angular-developer, tailwind-design-system, impeccable-bridge, tdd

## Coverage

| Clause | Task |
|---|---|
| RTM-R-5 show while Lead active; states; BUT other cards / closed / upcoming / closed Lead; other strips unchanged | T-3 (logic + strip specs) |
| RTM-R-6 cell rule; group rule; scenario; BUT waiting-only not sent; AND IT MUST keep `waiting == 0` elsewhere | T-2 (rules), T-3 (drawer emit) |
| RTM-R-7 all text; BUT no forbidden wording | T-2 (copy + phrase test), T-3 (template reads copy) |
