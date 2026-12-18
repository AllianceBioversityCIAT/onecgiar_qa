# Round-2 move of the timeline's own results during step 3 — Execution Log

## Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/round-two-move-existing-only` |
| Approval Mode | gated |
| Branch | `fix/round-two-move-existing-only` |
| Leader | Claude Opus 5.5 (`/akili-execute`, 2026-12-18) |
| Persona drift | `akili doctor --agents` 2026-12-18: implementer CURRENT (reporting custom-edited); reviewer `audit-checklist` OUTDATED (2.30.0), reported to the user, not fixed |

T-1 (server) closed before this log existed: `b3e433c6`, reviewer round 2 PASS, recorded in `requirements.md` → Gates.

## Task Execution History

### T-2: Front rules and copy — `catch-up` kind, `allowWaiting`, per-kind text

- **Final status:** PASS
- **Date:** 2026-12-18
- **Attempts:** 1
- **Skills:** angular-developer, tdd (impeccable-bridge dropped: the copy strings are fixed verbatim by design §6.2, so there was no copy judgment to make)
- **Effort:** medium

**Attempt 1**
- Files changed: `client/src/app/pages/workspace/cycle/early-copy.ts`, `early-copy.spec.ts` (new), `early-groups.ts`, `early-groups.spec.ts`, `load.copy.ts`
- Implementer verification: `npx ng test --include='src/app/pages/workspace/cycle/**/*.spec.ts' --watch=false` → 30 files, 620 tests passed; `npx ng build` → green (two budget warnings that predate this change). Run with Node v26.13.1 (`PATH="/c/Program Files/nodejs:$PATH"`); the shell default Node 20 is rejected by the Angular CLI.
- Red run (groups): with a stub that accepted the flag and ignored it, `early-groups.spec.ts` had 4 of 24 tests failing. First red: `early groups in the round-2 catch-up (allowWaiting) > a cell with 2 resubmitted, 1 waiting and server ready is movable` → `AssertionError: expected false to be true // Object.is equality`. Copy spec: no red, because it did not compile before the new fields existed. The falsifiers M3 and M4 stand in for it.
- Falsifiers executed, each reverted afterwards:
  - M1: `selectedCells` without the flag → RTM-R-6 scenario test `expected [] to deeply equal [ { programId: 3, …(1) } ]`.
  - M2: flag default `true` → 2 tests red (`expected true to be false`), including the "without the flag" control.
  - M3: step-three title changed → verbatim test `expected 'Move results early' to be 'Move results ahead early'`.
  - M4: kind-blind `earlyMoveErrorMessage` → forbidden-phrase test red.
- Evidence re-run (Leader inline, non-author): same two commands → 30 files / 620 tests passed, build complete. **VERIFIED**.
- Reviewer verdict: **PASS**. Every catch-up string matches §6.2 character for character: 19 `EarlyCopy` fields and 8 refusal/reason rows. The step-three and step-two values are today's P-4 literals, moved verbatim. `allowWaiting` is threaded through all 8 functions of §6.3. The scenario test passes `allowWaiting: true`, and the control test keeps today's answers. DD-11 holds: every catch-up reason and start code has its own text, and the kind-neutral codes fall through. The Implementer's assumptions were judged within spec.
- runtime events: none
- spawns: implementer 30 calls, 144393 tokens, ended partial (Not Done / Assumptions carried assumptions only); reviewer 10 calls, 66059 tokens, ended complete

**Not Done / Assumptions (Implementer, verbatim; assumptions only, no owed item, so no continuation was run)**
- `EarlyCopy.heroNotes(rest)` takes the already formatted count as a string and returns lines of `{ text, strong?, figure? }` parts. DD-10 names only `text` and `strong`. I added `figure` so T-3 can render the "other N" part with today's `tabular-nums` class and keep the existing bold exactly.
- `movedToast` is typed `string | null`. Step-two is `null` because its service builds its own message (`stepTwoMovedMessage`); the spec table only says "keeps its own service text".
- The strip's `matrixCaption`, `back`, `waiting`, `groupHint`, `cellHint`, `pickHint`, `noneReady`, `how`, `confirm` and `subtitle` keep their existing values for step-three and step-two. The new catch-up values are character for character from §6.2.
- I put `earlyReasonText`/`earlyMoveErrorMessage` kind as a new type `EarlyMoveTextKind` in `load.copy.ts`. It avoids an import cycle with `early-copy.ts`. It defaults to `'step-three'`, so today's texts are unchanged.
- No caller was edited. `early-move-drawer.ts`, `early-ready-strip.ts` and `early-move.ts` still use today's literals and the default `allowWaiting = false`, so the catch-up copy and rule are not yet used anywhere. That is the T-3 wiring.

**ADVISORY (Reviewer, recorded only)**
- Reliability: `FORBIDDEN` in `early-copy.spec.ts` does not cover RTM-R-7's second banned phrase, "without waiting for the step to open". The catch-up subtitle is free of it today.
- Readability: `EarlyMoveTextKind` (`load.copy.ts`) duplicates `EarlyKind` by hand, so the two lists can drift apart.
- Risk: the catch-up copy is not rendered yet. The strip, drawer, toast, hidden "whole" line and `+N out` are checked in T-3 and at the qatest walk.

- **Requirements covered:** RTM-R-6 (rules), RTM-R-7 (copy and forbidden-phrase test), RTM-R-5 (`noneReady` copy)
- **Decisions made:**
  - `HeroNotePart.figure` was added beside `text`/`strong`; the Reviewer judged it within the §6.2 paragraph on `tabular-nums`. No spec edit.
- **Issues encountered:** Node 20 is the shell default and the Angular CLI needs 22 or later, so every run used Node v26.
- **Final verification:** 620/620 cycle specs pass, build green.
- **Budget running totals:** tasks 2/3 (T-1, T-2) · front LOC 371 added / 23 deleted (≈160 prod, ≈211 tests) against ~450 for T-2 + T-3 · review rounds 1/3. Not exceeded yet, but T-3 is likely to push LOC past ~450.
- **Gate:** gated mode, so T-3 waits for Santi.

### T-3: Front surfaces — Lead card strip, drawer, service

- **Final status:** PASS
- **Date:** 2026-12-18
- **Attempts:** 1
- **Skills:** angular-developer, tdd, tailwind-design-system. impeccable-bridge was dropped: there is no new layout and the copy is fixed by T-2.
- **Effort:** medium

**Attempt 1**
- **Files changed** (`client/src/app/pages/workspace/cycle/`):
  - `cycle-view.html`, `cycle-view.spec.ts`, `cycle-view.main-batch.spec.ts`
  - `cycle.logic.ts`, `cycle.logic.spec.ts`
  - `early-move-drawer.ts`, `early-move-drawer.spec.ts`
  - `early-move.ts`, `early-move.spec.ts`
  - `early-ready-strip.ts`, `early-ready-strip.spec.ts`
  - `timeline-steps.ts`
- **Implementer verification:**
  - Cycle `ng test`: 30 files, 638 tests passed (620 before + 18 new).
  - `ng build`: green, with the same two budget warnings as T-2 (initial bundle +195 kB, `qa-tokens.css` +275 B).
- **Red run:** none observed. The implementation was written before the specs, and the Implementer stated this and made no TDD claim. The falsifiers stand in.
- **Falsifiers executed, each reverted:**
  - **M1:** `catchUpApiId` set on `'programs'` → 2 red: `expected [ null, null, null ] to deeply equal [ null, null, 58 ]`.
  - **M2:** strip uses `ensure` instead of `read` → 3 red: `expected "vi.fn()" to be called with arguments: [ 58 ]`.
  - **M3:** `catchUp.set` removed from `openDrawer` → 4 red, including the reset test and the snapshot refusal test.
  - **M4:** drawer `submit` called without the flag → 2 red: `expected [] to deeply equal [ [ { programId: 3, …(1) } ] ]`.
- **Evidence re-run** (Leader inline, non-author): 30 files / 638 tests passed, build complete → **VERIFIED**.
- **Reviewer verdict: PASS.**
  - Every P-4 literal now comes from the copy table.
  - `allowWaiting` reaches every drawer reader listed in §6.3 (`mode`, `movableCells`/`canPick`, `groups`, `matrix`, `selected`, `submit`), and the strip passes it to `readyCounts`.
  - `StepTwoMove.openDrawerFor` keeps a single argument (P-10).
  - The tests are driven from readiness cells, so the disqualifier does not apply.
  - The falsifiers fail on behavioral assertions.
- **Runtime events:** none.
- **Spawns:**
  - implementer: 86 calls, 218883 tokens, ended partial (Not Done / Assumptions held assumptions and the HITL walk only).
  - reviewer: 8 calls, 66930 tokens, ended complete.

**Not Done / Assumptions** (Implementer, condensed; no owed item, so no continuation)
- **Manual qatest walk not done.** Focus after a move that empties the strip (F-11) and the layout of `+N out` and the group tag were not seen in a browser. This is a HITL item owned by Santi.
- **`catchUpApiId` does not exclude `held` timelines.** RTM-R-5 and DD-4 say only "live" and "active". The Reviewer judged this conforming.
- **The group tag counts the group's whole `waiting` total.** For SP03 it shows 2, which includes the waiting-only cell. The Reviewer judged this correct under DD-7.
- **The FakeEarly stubs in the two cycle-view specs gained a `catchUp` signal.** This is a consumer fix.
- **New lines use LF endings in files that use CRLF.** The files were not normalized.

**ADVISORY** (Reviewer, recorded only)
- **Reliability:** the strip's `read(id).then(() => freshFor.set(id))` would leave the skeleton up for good if `read` rejected. Leader check: `early-reads.ts:55-64` catches every fetch error, so `read` does not reject.
- **Readability:**
  - The toast's `?? … ?? ''` chain could be replaced by a narrower type.
  - The `+N out` sr-only text and the group tag repeat the same wording; one helper would keep them in step.
- **Risk:**
  - The strip re-reads on every remount, as DD-8 intends. Watch the request volume at qatest.
  - Mixed line endings.
- **Test:** "Nothing left to move" is not pinned under `kind="catch-up"`.

- **Requirements covered:** RTM-R-5, RTM-R-6 (drawer emit, `+N out`, group tag), RTM-R-7 (the surfaces read the copy).
- **Decisions made:** none beyond the spec.
- **Issues encountered:** none beyond the Node 20 default (same as T-2).
- **Final verification:** 638/638 cycle specs pass, build green.
- **Budget running totals:** 3/3 tasks · front LOC ≈ 767 added (≈ 245 production, ≈ 520 tests) against ~450 · 2/3 review rounds.
  - **Tripwire exceeded.** The stop was presented to Santi with the delta and the cause (mostly tests: rendering coverage carried over from the T-2 advisory, plus tests driven from readiness cells).
  - **Santi accepted the overrun, 2026-12-18 ("Si acepto").** Not auto-approved.

## Summary

All three tasks closed with a Reviewer PASS (T-1 in round 2; T-2 and T-3 on attempt 1).

**Open before the merge to `staging`:**
- The qatest HITL walk (Santi):
  - the Lead card strip;
  - the drawer at desktop and at 390 px;
  - focus returning to the strip;
  - the real-MySQL run of the T-1 catch-up.
- Yeck's OK.
