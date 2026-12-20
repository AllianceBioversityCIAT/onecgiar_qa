# Round 2 bring-in choices — Execution

## Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/round-two-bring-in-choices` |
| Approval Mode | gated (from `requirements.md`) |
| Branch | `feat/round-two-bring-in-choices` (base `origin/staging` `6335ef01`, an ancestor of HEAD) |
| Started | 2026-12-20 |
| Leader | Claude Code, `claude-opus-5-5` (T1) |
| Workers | `.claude/agents/akili-implementer.md` (T2) · `.claude/agents/akili-reviewer.md` (T3) |
| Budget (design § 10) | 5 tasks · ~950 LOC · 6 review rounds |
| Persona drift (`akili doctor --agents`, v2.47.0) | implementer: current (reporting custom-edited) · reviewer: `audit-checklist` outdated (matched 2.30.0) · leader: `test-harness` outdated · tester: two sections outdated. Not fixed on this spec branch (shared-file discipline: `.agents/` personas are applied on `staging`); recorded as a pending item for the next kaizen apply pass |

## Baseline (before T-1)

Command: `cd client && npx ng build && npx ng test --watch=false` (Node v26.13.1 resolved from `C:\Program Files\nodejs`), run by the Leader on HEAD `bc6c5e0a`.

| Check | Result |
|---|---|
| `ng build` | green; one pre-existing warning: `src/app/ui/tokens/qa-tokens.css exceeded maximum budget … 4.28 kB` (budget 4.00 kB) |
| `ng test` | 181 files passed · 3259 tests passed · 1 skipped (3260) |

## Task Execution History

### T-1: Carry the way of each load and title the summary by it — PASS (attempt 2)

#### Attempt 1 — FAIL (2026-12-20)

- Implementer: `akili-implementer` (T2), effort `medium`, skills `angular-developer`.
- Files changed: `client/src/app/core/api/loads.models.ts`, `client/src/app/pages/workspace/cycle/cycle-loads.ts`, `cycle-loads.spec.ts`, `early-move.ts`, `early-move.spec.ts`, `load-summary-drawer.ts`, `load-summary-drawer.spec.ts` (+122/−11).
- Implementer verification: build green; `Tests 3270 passed | 1 skipped` (181 files). Red run before implementation: `Tests 9 failed | 57 passed (66)` (e.g. `expected undefined to be 'sync'`). Falsifiers 1–3 observed red and reverted (falsifier 2 is caught in `cycle-loads.spec`, not in the drawer spec, because the drawer spec builds `FinishedLoad` with `way` directly).
- Evidence re-run (Leader inline): VERIFIED — `ng build` green, `Tests 3270 passed | 1 skipped`. The `bundle initial exceeded maximum budget … 695.61 kB` warning that the Implementer flagged also appears on a build without the diff (Leader stashed `client/src`, built, restored), so it predates this spec; the baseline above missed it because only the tail of the build output was captured.
- Reviewer (`akili-reviewer`, T3, checklist): **FAIL** — issue condensed here (wording kept); the full report was relayed verbatim to attempt 2:

> 1. **Discovered Issue:** No test proves `EarlyMove.move` passes `'catch-up'` to `CycleLoads.track`. Both edited pins (`early-move.spec.ts:160, :300`) open with `openDrawer(T58)`, so they only pin `'step-three'`. The catch-up suite (`early-move.spec.ts:330-389`) runs `move` with `catchUp` true but never checks `track`. The mutation `this.loads.track(t, started, 'step-three')` (ignoring `kind`) stays green on every suite; in the field it would title a catch-up summary `Results moved ahead to step 3`, which the RBC-R-7 BUT forbids. **Violated Rule:** requirements.md RBC-R-7 scenario "Catch-up ends"; design.md § 7.4 ("`EarlyMove.move` passes its `kind`"); reviewer.md "Red Run & Mutation Trace". **Remediation Suggestion:** add one new `it` in `describe('EarlyMove, round-2 catch-up')` without editing any existing assertion: `early.openDrawer(T58, true); await early.move(SP03);` then assert `track` was called with `(T58, { id: 50, status: 'running' }, 'catch-up')`; record a falsifier run with `track(t, started, 'step-three')` hard-coded showing the new case red.

  Advisory: closing brace on the same line in the last `load-summary-drawer.spec.ts` case; RBC-N-4 copy placement (titles inline in `load-summary-drawer.ts`, as design § 7.4 places them) — not a gate; falsifier 2 red site noted above.
- spawns: implementer 39 calls, 124816 tokens, ended partial (Not Done / Assumptions: assumptions only, no owed item); reviewer not reported by host, ended complete.

#### Attempt 2 — PASS (2026-12-20)

- Implementer: `akili-implementer` (T2), effort `high` (one-level bump after the FAIL), skills `angular-developer`.
- Files changed: `client/src/app/pages/workspace/cycle/early-move.spec.ts` (new case `an accepted catch-up tracks the load as a catch-up, so its summary is titled for round 2` in `describe('EarlyMove, round-2 catch-up')`), `load-summary-drawer.spec.ts` (closing-brace formatting, advisory). No production change; no existing assertion edited.
- Falsifier: `early-move.ts:150` hard-coded to `this.loads.track(t, started, 'step-three')`; `npx ng test --watch=false --include='**/early-move.spec.ts'` gave `1 failed | 35 passed (36)` with `AssertionError: expected "vi.fn()" to be called with arguments: [ Array(3) ]` on the new case; reverted.
- Implementer verification: build green (two pre-existing budget warnings); `Tests 3271 passed | 1 skipped (3272)`, 181 files.
- Evidence re-run (Leader inline): VERIFIED — same build warnings, `Tests 3271 passed | 1 skipped (3272)`.
- Reviewer (`akili-reviewer`, T3, checklist; same reviewer context resumed): **PASS** — "The attempt-1 issue is closed and the full T-1 diff now meets the spec." Each link of the RBC-R-7 "Catch-up ends" scenario is pinned (`EarlyMove` passes `'catch-up'`; `CycleLoads` keeps it through the poll and copies it in `end`; the drawer titles it), the BUT clause is pinned both ways, and RBC-R-8 holds (only the two listed `track` pins edited).
- spawns: implementer 13 calls, 94384 tokens, ended complete; reviewer not reported by host, ended complete.

#### T-1 close

- **Final status:** PASS on attempt 2.
- **Requirements covered:** RBC-R-7 (titles, "Catch-up ends", BUT both ways); RBC-R-4 / RBC-R-5 data prerequisite (`toLoad.carried?`, `roundOneOpen?`); RBC-R-8 (`track` pins only).
- **Decisions made:**
  - Execute-time spec edit, `tasks.md` T-1 → Tests (factual correction, no requirement meaning changed): both `early-move.spec.ts:160, 300` pins open with `openDrawer(T58)` (no catch-up flag), so both read `'step-three'`; the `'catch-up'` coverage the task intended is a new case in `describe('EarlyMove, round-2 catch-up')`. Corrected in the same commit. To be carried as a named conformance check into the T-2 Reviewer brief.
  - `early-move.ts:139`: `kind` narrowed to `Exclude<EarlyMoveTextKind, 'step-two'>` so it fits `LoadWay`; runtime unchanged.
- **ADVISORY (not gating):** the four title strings stay inline in `load-summary-drawer.ts` as design § 7.4 places them; RBC-N-4 prefers copy files — recorded, not actioned (advisories never become tasks).
- **Issues encountered:** the baseline captured only the build output tail and missed the pre-existing `bundle initial exceeded maximum budget … 695.61 kB` warning (confirmed pre-existing). System `node` on PATH is v20; `C:\Program Files\nodejs` (v26.13.1) must come first.
- **Final verification:** `cd client && npx ng build && npx ng test --watch=false` — green, `Tests 3271 passed | 1 skipped (3272)`.
- **Budget running totals:** tasks 1 / 5 · LOC +130 / −11 (141 changed) / ~950 · review rounds 2 / 6.

### T-2: Add `QaDrawer.afterClosed`, the `RoundTwoChoice` service and the choice copy — PASS (attempt 1)

#### Attempt 1 — PASS (2026-12-20)

- Implementer: `akili-implementer` (T2), effort `high` (ordering logic: focus, microtask, re-checks). Skills `angular-developer`, `tdd` — deviation from the task list (`impeccable-bridge` dropped, `tdd` added): T-2 has no rendering surface; it is a service plus pure precedence tables, where test-first pays.
- Files changed: `client/src/app/ui/drawer/qa-drawer.ts` (+`afterClosed = output<void>()`, emitted in `onClosed()`), `qa-drawer.spec.ts`; new `client/src/app/pages/workspace/cycle/round-two-choice.ts`, `round-two-choice.spec.ts`, `round-two-choice.copy.ts`, `round-two-choice.copy.spec.ts` (+876/−1).
- Red run: `qa-drawer` new cases red with the output declared and no emit (`AssertionError: expected +0 to be 1`, `qa-drawer.spec.ts:300`, `:308`). The service and copy specs were not run red before the implementation (written after it); their reds come from falsifiers 1–3, which the Reviewer traced through real fixtures and accepted.
- Falsifiers (each applied, run, reverted):
  1. Open synchronously inside `closed()`: 4 red, e.g. case (b) `AssertionError: expected true to be false` (`early.open()` before the microtask; the spec uses the real `EarlyMove`).
  2. Card A rows 6/7 swapped (nothing-left check removed, so none-ready wins): 3 red, `expected { kind: 'none-ready', …(3) } to deeply equal { kind: 'nothing-left', …(3) }`.
  3. Raw `new`: 3 red, `expected '12 results: 7 new · 5 resubmitted · 2…' to be '12 results: 5 new · 5 resubmitted · 2…'`.
  4. `afterClosed.emit()` removed: 2 red, `expected +0 to be 1` (close from code, Esc).
- Copied-table completeness: RBC-R-3 card A 8 rows, 0 missing; RBC-R-5 card B 8 rows, 0 missing (counted from spec structure).
- Count parity: 4-cell fixture (two ready, one with `carried: 1`; one not server-ready; one moved-only) — `readyCounts(...).cells` 2, `heroCount(...)` 5, card A `5 results ready in 2 groups`.
- Implementer verification: build green (two pre-existing warnings); `Test Files 183 passed`, `Tests 3327 passed | 1 skipped (3328)`.
- Evidence re-run (Leader inline): VERIFIED — same counts. Consumers: 11 files outside `ui/drawer` use `<qa-drawer`; none binds `afterClosed` (grep); their suites green.
- Reviewer (`akili-reviewer`, T3, full review, checklist lens, effort high): **PASS** — "T-2 (attempt 1) matches its task text and the cited spec sections." Copy matches RBC-R-1..5 word for word; card A row 6 reuses the strip's catch-up expression (`early-ready-strip.ts:183-184`); counts equal the strip by construction (DD-2). Implementer additions judged within scope: `1 result` singular for card B; colon dropped when every part is zero; count/waiting lines carried on card A rows 4–5; `previewFailure` export mirroring `load-drawer.ts:257-263`; `fresh` as an input; `openLoad` as a `Subject`. Named conformance check on the T-1 `tasks.md` amendment: no requirement meaning changed.
- Recorded gap (Reviewer, not a FAIL): RBC-N-2 "no app root left `aria-hidden`" is proved here only as the deferral (case (b)); the real CDK check stays with the qatest walk (T-5 item 6), as design § 7.5 says.
- ADVISORY (not gating): `handOff` while the drawer is closed still moves focus and sets `next` (an `if (!this.open()) return;` guard would make it explicit); `openFor` with an unknown `apiId` keeps the previous `timeline`/`opener`; `cardACountText` computed twice for the ready row; `openLoad` never completes — T-3/T-4 should subscribe with `takeUntilDestroyed` or `outputFromObservable`.
- spawns: implementer 42 calls, 191951 tokens, ended complete (assumptions only); reviewer not reported by host, ended complete.
- **Requirements covered:** RBC-R-2 (count, singular, same as strip), RBC-R-3 (precedence, three scenarios — pure part), RBC-R-4 (count rule), RBC-R-5 (precedence, scenario, singular), RBC-N-2 (service part), RBC-N-4, RBC-R-8 (`QaDrawer` allowance).
- **Final verification:** `cd client && npx ng build && npx ng test --watch=false` — green, `Tests 3327 passed | 1 skipped (3328)`.
- **Forward pointers:** T-3 sets `fresh` from `session` per design § 7.2; T-3/T-4 subscribe to `openLoad` with `takeUntilDestroyed` or `outputFromObservable` (advisory).
- **Budget running totals:** tasks 2 / 5 · LOC 141 + 877 = **1018 changed / ~950** · review rounds 3 / 6. **Budget tripwire fired** (LOC over the design § 10 estimate with T-3 and T-4 still to run) — run stopped for Santi's decision; see below.

## Budget Tripwire: after T-2 (2026-12-20)

- Design § 10 estimate: ~950 LOC (≈370 production, ≈580 specs). Actual after T-1 + T-2: 1018 changed lines (T-1 141; T-2 877, of which ≈274 production and ≈603 specs).
- Cause: T-2's specs are larger than estimated — one case per precedence row of two 8-row tables plus adjacent-row precedence cases, scenario cases and seven service cases (56 new tests); production lines are near the estimate.
- Projection: T-3 (new drawer + spec) and T-4 (strip + view wiring + spec edits) still to run; the total will likely land well above the estimate.
- Status: no task in flight; T-3 not started. Waiting for Santi.
- **Decision (Santi, 2026-12-20, answer to the tripwire question):** "Raise budget, continue". Execute-time spec edit: `design.md` § 10 LOC raised from ~950 to ~1900, mirrored in the `tasks.md` header; review rounds stay at 6. Tests stay exactly as `tasks.md` lists them. Not logged as auto-approved.
