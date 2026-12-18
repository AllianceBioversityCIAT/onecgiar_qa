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
