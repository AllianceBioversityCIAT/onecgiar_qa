# Judgment Day — design of `changes/round-two-bring-in-choices`

| Field | Value |
|---|---|
| Target | `design.md` + `requirements.md` + `proposal.md` at `2845acac` |
| Judges | A and B, blind, read-only (`akili-reviewer`, sonnet; author opus) |
| Round | 2 of 2 used — final re-judgment done |
| Status | escalated (see end) |

## Frozen ledger (round 1)

| ID | Sev | Source | Finding | Settled |
|---|---|---|---|---|
| J-1 | severe | A-2 + B-5 | Hand-off choice → target drawer: "focus returns to the strip button as today" has no row; the opener of the target becomes a card button being destroyed → focus may fall to `<body>` (RBC-N-2) | both judges |
| J-2 | severe | A (P-8) + B (P-8) | P-8 grep does not reproduce: case-sensitive hits are `:220, 235, 250, 271, 350, 358, 364, 369, 402`; `:227-236` is a title match | both judges |
| J-3 | severe | A-1 | Card style citations wrong: tinted hero is `load-drawer.ts:105` (branch `:103`), neutral card `:130`, not `:96` / `:126` | architect re-run confirms |
| J-4 | severe | B-1 | `cycle-view.spec.ts:98-99, 252-253, 404-405, 462-463` override `CycleView` providers with `set` → a new view-provided `RoundTwoChoice` is missing → NullInjector; not in § 8 nor RBC-R-8's allowlist | architect re-run confirms |
| J-5 | warning | A-4 + B-8 | Card A has no "nothing left" state (all moved); the none-ready text would be false there | both |
| J-6 | warning | A-5 + B-6 | No precedence among disabled reasons; no reason text for "cycle not writable" | both |
| J-7 | warning | A-6 + B-9 | Card A fresh read: stale count with enabled button until the read lands; extra read on hand-off | both |
| J-8 | warning | A-3 + B-7 | Strip pin list incomplete (`:250, 358-359, 364, 369`); `:236, :351` stay green only via the fallback | both |
| J-9 | warning | A-12 + B-2 | Card B hand-off needs the view `t.id`, not `apiId`; output wiring unspecified | both |
| J-10 | info | A-P3 + B-P3, A-P2 + B-P2, B-10, B-12, A-P5 | Citation drift (strip `read` `:203`; `kind` `:150`; helper `movableKeys` `early-groups.ts:94-97` + `cellBack` `:22`; `cycle-loads.ts:167-182`; header SHA) | both / one |
| J-11 | suspect | B-3 | Card B not gated on `loadTargets` → load drawer falls back to another timeline | one judge |
| J-12 | suspect | B-4 | Preview `rxResource` params must be gated on `open()` (re-read per open) | one judge |
| J-13 | suspect | A-7 | Strip template: button reused in three sub-branches needs a shared template | one judge |
| J-14 | suspect | A-9 | Card B shows `new − carried`, load drawer shows raw `new` → visible mismatch | one judge |
| J-15 | suspect | A-10 | Budget ~650 LOC likely low (900+) | one judge |
| J-16 | suspect | A-11 | No spec planned for `way` on resume / poll paths | one judge |
| J-17 | suspect | B-11 | No singular for card B total 1 | one judge |
| J-18 | info | A-8 | `isEarlyLoad(detail)` holds (`LoadDetail extends LoadItem`, `loads.models.ts:127`) — add a row | one judge, confirmed by B |

Counts: 4 severe confirmed (J-1..J-4), 5 warning confirmed, 7 suspect, 2 info.

## Round 1 re-judgment (scoped, at `2587f305`)

J-2..J-9 resolved (both judges). J-1 resolved on paper by A, not resolved by B. Both report the same new gap.

| ID | Sev | Source | Finding | Round-2 fix |
|---|---|---|---|---|
| K-1 | severe | R-A-1 + R-B-1 | `targetClosed` runs at the signal edge, before the sheet is disposed. Focus is still inside the closing sheet, so the guard never fires and focus later falls to `<body>` | `handOff` focuses the strip button **before** closing the choice drawer and opening the target. The target records it at attach and restores it on close. CDK source verified (P-13) |
| K-2 | warning | R-A-2 + R-B-2 | The strip has only `apiId` and no opener element | `openFor(apiId, opener)` resolves the timeline through the store; the button is passed as `$event.currentTarget` |
| K-3 | warning | R-A-3 + R-B-6 | A pending target could linger and steal focus later | No pending state is left (removed with K-1) |
| K-4 | warning | R-B-3 | The strip's `freshFor` is per `apiId`, so a second open would show a stale answer | Per-open `session` counter |
| K-5 | info | R-A-4, R-A-5, R-A-6, R-B-4, R-B-5 | Ledger count; strip early return; state-7 wording; reuse `heroCount`; check "ready" before "nothing left" | All applied in § 7.2, § 7.5 and § 11 |

## Final re-judgment (scoped, at `5b625b92`)

K-2, K-3 and K-4 are resolved (both judges). K-1 is resolved for the focus capture and restore order (P-13 citations reproduce for both judges), but two gaps remain:

| ID | Sev | Source | Finding | Architect re-run |
|---|---|---|---|---|
| L-1 | severe | F-A-1 | Each `qa-drawer` provides its own CDK `Dialog` (`qa-drawer.ts:56`). Overlapping the closing choice sheet and the opening target sheet makes the target record the app root's `aria-hidden="true"` (set by the choice). It restores that value on close, so the app stays hidden from screen readers (RBC-N-2) | Confirmed: `dialog.mjs:480-488` (hides only when its own `openDialogs` is empty), `:633-641` (records the previous value), `:619-626` (restores it) |
| L-2 | severe | F-B-1 + F-A-2 | The recorded opener (the strip button) can be destroyed while the target is open. `read()` switches the strip's sub-branch and the button is re-instantiated, so the target restores focus to a detached node and focus falls to `<body>` | Both judges |
| L-3 | warning | F-A-3 | Card A must capture `session` when the read is called, not when it settles | — |
| L-4 | warning | F-B-2 | Add the BrnSheet open/close timing citations to P-13 | — |

**Terminal:** fix rounds exhausted (2 of 2) with severe items open → escalated to Santi with a recommendation.

JUDGMENT: ESCALATED ⚠️

## Decision after escalation (Santi, 2026-12-20)

Santi saw the mockup (`mockup/round-two-choice.html`) and chose **option A**. He also renamed the card A button to `Pick programs and result types`.

| Item | Applied in the design |
|---|---|
| L-1 | DD-3 + DD-10: the target opens only after the choice sheet is disposed (`QaDrawer` `afterClosed`, additive). Order verified in the CDK and spartan sources (P-14) |
| L-2 | DD-11: the catch-up strip renders its button once, outside the sub-branch chain |
| L-3 | § 7.2: `session` is captured when the read is called |
| L-4 | P-13: spartan open/close timing citations added |

This lineage stays `ESCALATED`. A new judgment transaction reviews the amended design (below).

## Lineage 2 — review of the amended design (at `9291977f`)

Two new blind judges (A, B). Merged:

| ID | Sev | Source | Finding | Fix |
|---|---|---|---|---|
| M-1 | severe | A-1 + B-1 | P-14 had the order reversed: spartan's `closed` subscriber (→ `afterClosed`) runs before the CDK empties the stack. The outcome only held through effect deferral | `closed()` schedules the open with `queueMicrotask`; P-14 rewritten; service spec pins it |
| M-2 | severe | B-3 (A-2 warning) | The "after the chain" button would come after `Refresh`, and it needs its own `available` gate | New block `@if (kind()==='catch-up' && r.available)` renders the button and then `Refresh`; catch-up sub-branches drop theirs |
| M-3 | warning | A-3 + B-4 | Spec pin `:369` (and title `:362`) flips to button present | § 8 corrected |
| M-4 | warning | A-4 + B-6 | `next` could linger (keyboard reopen during exit, double click) | `openFor` clears `next`; `handOff` ignores repeats |
| M-5 | warning | B-5 + A-7d | Opener destroyed when `available` turns false or card A's read fails | § 7.5 rows (title fallback at hand-off; accepted edge at the target's close) |
| M-6 | warning | A-1 + B-2 | DD-10 rationale wrong: the stack is shared (root `Dialog`), `aria-hidden` records are per instance | DD-10 and P-17 |
| M-7 | warning | B-7 | A load could start during the exit, and the target would still open | Microtask re-checks `canMove` / `canLoad` |
| M-8 | info | A-5, A-6, A-7, B-8, B-9, B-10 | Focus while `aria-hidden` (T-4 check), consumer count wording, missing rows (P-16, P-17), stale header, ready-before-nothing-left note, two preview reads on the sync path | Applied |

Correction applied in round 1 of lineage 2 (Santi's standing instruction: "corrige los graves y los avisos").

## Lineage 2 — scoped re-judgment (at `f36caef1`)

Both judges: M-1..M-7 resolved (7/7), 0 severe. Judge A: 0 warnings; Judge B: 1 warning (N-B-8: `Refresh` would appear in the ready state). Suggestions N-A-8 (guard the shared ready sub-branch's inline button with `kind() !== 'catch-up'`), N-A-9 (pin `:354`/`:358`), N-B-9 (citation detail) and the `:59` line start were applied. N-B-8 was applied as `@if (!label())` on the new block's `Refresh`.

JUDGMENT: APPROVED ✅
