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

### T-3: Build the choice drawer with cards A and B — PASS (attempt 2)

#### Attempt 1 — FAIL (2026-12-20 / 21)

- Implementer: `akili-implementer` (T2), effort `high`, skills `angular-developer`, `impeccable-bridge`, `tailwind-design-system`.
- runtime events: provider-limit death ×1 (rate limit, tree probe: `round-two-choice-drawer.ts` and `.spec.ts` present, untracked) → rung 3 (resume by message); idle stall ×1 (600 s, stream watchdog) after the resume → rung 4 (fresh worker audited the partial draft and continued). No attempt consumed.
- Files changed: new `client/src/app/pages/workspace/cycle/round-two-choice-drawer.ts` (227), `round-two-choice-drawer.spec.ts` (513) — +740.
- The rung-4 worker found the draft complete and green and changed no code beyond reverted falsifier edits. No red run before the code; falsifiers carry the red:
  1. `open()` gate dropped: 3 red, e.g. `expected "vi.fn()" to not be called at all, but actually been called 1 times` ("reads nothing while closed").
  2. Fresh marked with the current `session` at settle: 1 red, `expected null not to be null` (slow-read case).
  3. `[disabled]` instead of `aria-disabled`: 20 red, incl. "an off button stays focusable…" `expected false to be true`.
- Row counts: RBC-R-3 8 rows, 0 missing; RBC-R-5 8 rows, 0 missing.
- Implementer verification: build green (two pre-existing warnings); `Test Files 184 passed`, `Tests 3364 passed | 1 skipped (3365)`.
- Evidence re-run (Leader inline): VERIFIED — same counts.
- Reviewer (`akili-reviewer`, T3, full, checklist, effort high): **FAIL**, 2 issues (full report relayed verbatim to attempt 2):
  1. Skeleton labels `'Checking which results can come back'` / `'Checking what the Reporting Tool would load'` inline in the drawer — RBC-N-4 ("All copy in English, kept in the copy files …").
  2. `isError(c)` returns `c.retry`, so a non-retryable error (card B catalog missing, card A `retry: false`) gets no `role="alert"` — `client/CLAUDE.md` Accessibility (WCAG 2.2 SC 4.1.3), RBC-R-5 row 2 vs `load-drawer.ts:90`.
  Advisory: RBC-N-3 layout only class-checked (walk at T-5); body removed on `open` false may flash empty during the exit animation (check on the walk); no `aria-live` on non-error results; error line styling and `Try again` tone differ from the load drawer.
- Leader decision on issue 1: the Reviewer offered (a) widen T-3 to `round-two-choice.copy.ts` or (b) a deviation. `tasks.md` T-3 "Not touched" does **not** list `round-two-choice.copy.ts` — only the Leader's brief did (a narrowing). Lifting that narrowing stays inside the approved task text, so (a) applies: an additive `loading` key per card in `CHOICE_COPY`, no other change to the copy file.
- spawns: implementer #1 not reported by host, ended died (provider limit, then stall after resume); implementer #2 (rung 4) 22 calls, 138915 tokens, ended complete; reviewer not reported by host, ended complete.

#### Attempt 2 — PASS (2026-12-21)

- Implementer: `akili-implementer` (T2), effort `xhigh` (one-level bump after the FAIL), skills `angular-developer`, `tailwind-design-system`.
- Files changed: `round-two-choice-drawer.ts` (labels from `CHOICE_COPY.*.loading`; `CardView.error` from `kind === 'read-error'`; reason binds `[attr.role]="c.error ? 'alert' : null"`; `isError` deleted), `round-two-choice-drawer.spec.ts` (retryable and both non-retryable error cases assert `role="alert"`), `round-two-choice.copy.ts` (additive `loading` in `cardA` and `cardB`, texts unchanged), `round-two-choice.copy.spec.ts` (word-for-word `toEqual` case gained the two keys).
- Falsifier: binding reverted to `c.retry ? 'alert' : null`; `npx ng test --watch=false --include='**/round-two-choice-drawer.spec.ts'` gave `Tests 2 failed | 35 passed (37)` — `row 2: a read error that cannot be retried has no Try again` and `row 2: catalog missing …`, both `AssertionError: expected null to be 'alert'`; reverted.
- Implementer verification: build exit 0; `Test Files 184 passed`, `Tests 3364 passed | 1 skipped (3365)`.
- Evidence re-run (Leader inline): VERIFIED — build green with the two pre-existing budget warnings, same test counts.
- Reviewer (same reviewer context resumed, full, checklist): **PASS** — "Both attempt-1 issues are closed. The rest of T-3 is unchanged from attempt 1 and still matches RBC-R-1..R-5, RBC-N-1, RBC-N-2, RBC-N-4, design § 5, § 7.2, § 7.5, DD-2, DD-6, DD-8 and the ux-ui token, dark-mode and accessibility rules."
- spawns: implementer 33 calls, 127411 tokens, ended complete; reviewer not reported by host, ended complete.

#### T-3 close

- **Final status:** PASS on attempt 2.
- **Requirements covered:** RBC-R-1 (no load by itself, names the timeline), RBC-R-2 (hand-off), RBC-R-3 (rendering, B independent of A, "Stale answer"), RBC-R-4 (skeleton, no load before confirm), RBC-R-5 (rendering), RBC-N-1, RBC-N-2 (regions, `aria-disabled` + `aria-describedby`, `role="alert"` on every error), RBC-N-3 (structure), RBC-N-4.
- **Decisions made:** Leader lifted its own brief narrowing on `round-two-choice.copy.ts` (not in the `tasks.md` T-3 "Not touched" list) to allow one additive edit for the loading labels — within the approved task text, no spec edit.
- **ADVISORY (not gating), carried to the T-5 walk:** RBC-N-3 layout (393 px, 768 px, desktop, dark) is class-checked only; the drawer body empties on close (`@if (choice.open())`) and may slide out blank; non-error results replacing the skeleton have no `aria-live`; error-line styling and `Try again` tone differ from the load drawer.
- **Final verification:** `cd client && npx ng build && npx ng test --watch=false` — green, `Tests 3364 passed | 1 skipped (3365)`.
- **Budget running totals:** tasks 3 / 5 · LOC 1018 + 772 = **1790 / ~1900** · review rounds 5 / 6. T-4 will likely pass 1900 LOC; the tripwire is evaluated at its finalize.

### T-4: Open the drawer from the strip and wire it into the Cycle view — PASS (attempt 1)

#### Attempt 1 — PASS (2026-12-21)

- Implementer: `akili-implementer` (T2), effort `high`, skills `angular-developer`, `impeccable-bridge`.
- Files changed: `client/src/app/pages/workspace/cycle/early-ready-strip.ts`, `early-ready-strip.spec.ts`, `cycle-view.ts`, `cycle-view.html`, `cycle-view.spec.ts` (+149/−30).
- Red run (spec edited first, template unchanged): `Tests 7 failed | 30 passed (37)` — `:250` `expected null not to be null`; `:236` `expected "vi.fn()" to be called with arguments: [ 58, <button …> ]`; `:364` `… to contain 'No resubmitted results to bring back.'`; new cases `expected <button …> to be null`, `expected [ 'Refresh' ] to deeply equal [ 'Bring into round 2', 'Refresh' ]`.
- Falsifiers (each applied, run, restored, restore confirmed with `cmp`):
  1. Button inside the sub-branches: `Tests 6 failed`; identity case `expected <button data-slot="button" …> to be <button …> // Object.is equality`.
  2. `r.available` dropped: `Tests 1 failed | 36 passed`; `catch-up with the matrix not available: no button… expected <button …> to be null`.
  3. `kind() !== 'catch-up'` wrap dropped: `Tests 2 failed | 35 passed`; `expected [ 'Bring into round 2', …(1) ] to deeply equal [ 'Bring into round 2' ]` plus the identity case. The predicted red at `:154-156` (a step-three case) did not occur — the wrap only changes catch-up output; the Reviewer judged this expected and the step-strip coverage adequate (full label-array checks for step-two and step-three).
- § 8 spec edits: only the listed lines (`:250`, `:354`/`:358`, `:358-359`, `:362`/`:369`, `:364` via `:271`, `:235-236`, `:350-351`); `:220` and `:402` unchanged; one added `openDrawerFor.not.toHaveBeenCalled()` check. New cases: catch-up READY (button, no `Refresh`), identity across READY → loading → NONE_READY on one fixture, `available: false` (no button), step-three and step-two markup (labels, order, button inside the box), fallback without `RoundTwoChoice` → `openDrawerFor(58, true)`.
- Removed controls (KZ-changes--round-one-finish-all-fields-2): on the catch-up strip only, the ready-box button and the none-ready / nothing-left `Refresh` now live once under the box (button, then `Refresh` under `!label()`); with `available: false`, `Refresh` stays and no button. The catch-up matrix drawer stays reachable through card A; the `···` menu item is untouched. Step-two and step-three strips unchanged.
- Implementer verification: build green (two pre-existing warnings); `Test Files 184 passed`, `Tests 3370 passed | 1 skipped (3371)`; `git diff --stat origin/staging...HEAD -- server client/src/app/pages/workspace/review` and its working-tree form both empty.
- Evidence re-run (Leader inline): VERIFIED — same counts; both diff-cleanliness commands empty.
- Reviewer (`akili-reviewer`, T3, full, checklist, effort high): **PASS** — "I found no FAIL issues in T-4." The `#action` `ng-template` (instead of inline markup) keeps the button's attributes and position, so step-two and step-three DOM output is unchanged apart from a comment anchor.
- ADVISORY (not gating): the `aria-disabled` comment now appears twice; `return mover.openDrawerFor(...)` returns a void call; the `actionButton` doc comment says "rendered once", true only for catch-up; the § 7.5 edge (a re-read destroying the opener while the target is open) stays a T-5 keyboard check.
- spawns: implementer 43 calls, 172609 tokens, ended complete (assumptions only); reviewer not reported by host, ended complete.
- **Requirements covered:** RBC-R-1 (WHEN), RBC-R-6 (scenario, BUT, AND IT MUST, nothing-left text), RBC-R-8 (suites, `git diff` clean), RBC-N-2 (stable opener).
- **Final verification:** `cd client && npx ng build && npx ng test --watch=false` — green, `Tests 3370 passed | 1 skipped (3371)`.
- **Budget running totals:** tasks 4 / 5 · LOC 1790 + 179 = **1969 / ~1900** · review rounds **6 / 6**. **Budget tripwire fired** (LOC over the raised estimate). Run stopped for Santi's decision.

## Budget Tripwire: after T-4 (2026-12-21)

- Raised estimate (Santi, after T-2): ~1900 LOC, 6 review rounds. Actual after T-4: 1969 LOC (+69, about 4 % over); review rounds 6 / 6 (at the limit).
- Cause: T-4's spec additions (the step-two / step-three markup cases and the fallback case) on top of an estimate already near the T-3 total.
- Remaining: T-5, the HITL qatest walk — no code, no review rounds expected. It needs the branch deployed to `dev` through the `-dev` copy first.
- Status: all code tasks committed; no task in flight. Waiting for Santi.
- **Decision (Santi, 2026-12-21, answer to the tripwire question):** "Accept, deploy to dev". The 1969 LOC / 6 review rounds overrun is accepted as is (no further budget edit); the Leader brings the branch to `dev` through the `-dev` copy for the T-5 walk. Not logged as auto-approved.

## Deploy to dev (for T-5), 2026-12-21

- Work branch pushed: `origin/feat/round-two-bring-in-choices`.
- `dev` copy: `feat/round-two-bring-in-choices-dev` from `origin/dev` `2e7e2a1d` (memory: dev merge via `-dev` copy). The four code commits were cherry-picked as `431b032b`, `17c279bd`, `167d1c03` and `fdea6714`, with code only. The spec docs are not on `dev` and were left out. No conflicts.
- Verification on the `-dev` copy (Leader inline):
  - `ng build`: green, with the two pre-existing budget warnings.
  - `ng test`: `Test Files 184 passed`, `Tests 3373 passed | 1 skipped (3374)`.
  - The diff against `origin/dev` touches nothing under `server/` or `review/**`.
- Merged into `dev`: `e06461f6 🔀 merge(dev): bring feat/round-two-bring-in-choices to qatest`, pushed. The pipeline deploys qatest.
- Before the walk (KZ-quick--remove-stale-clarification-labels-1): a green GitHub run only triggers Jenkins, so confirm that the served `main-*.js` on qatest changed.
- T-5 remains `[ ]` until Santi records the walk, or waives it by name. HITL merge gate: no merge to `staging` before that.

### T-5: Walk the change on qatest (HITL) — partial (2026-12-21)

Walked by the Leader in Santi's browser (his Admin session already signed in; no credential handled), at Santi's request. Build check first: qatest served `main-RFRHUZNN.js`, and its lazy chunk `chunk-BkEFfcFa.js` contains `Pick programs and result types`, so the new build is live. Two test timelines are in the Lead step, both SP03: "Round-2 sync guard Lead walk" (api 61, Round 2 empty, 1 group ready) and "Round-1 Finish all fields walk" (api 60, nothing left). Nothing was loaded or moved.

| # | Item | Result |
|---|---|---|
| 1 | Strip button per state | **Observed:** ready (61), button only; nothing-left (60), button then `Refresh`, text `Nothing left to move` (Round 2 not empty, design § 7.3). **Not observed:** none-ready and `available: false` (no such data) |
| 2 | Counts | **Observed:** card A `1 result ready in 1 group` = strip `1 group ready` = matrix `1 resubmitted`; card B on 60 `Nothing to load right now…` = load drawer `0 results to load`. Card B on 61: preview answered **503 after ~10 s** on both opens (server/Reporting side; the client endpoint and call are unchanged) |
| 3 | Disabled reasons | **Observed:** A row 6 `No resubmitted results to bring back.` (60); B row 2 server error with `Try again` and `role="alert"` (61); B nothing-to-load (60). Buttons have `aria-disabled="true"` and `aria-describedby` = the reason id; regions are labelled by their headings |
| 4 | Hand-offs | **Observed:** `Pick programs and result types` closed the choice drawer and opened the matrix drawer in catch-up mode ("From step 2", 1 ready group). **Not observed:** `Review and load` (card B never enabled: 503 on 61, nothing to load on 60) |
| 5 | Keyboard focus | **Observed:** after Esc on the matrix drawer (A hand-off), focus was on `Bring into round 2`; after a plain close, focus was on the opener; opened with Enter, closed with Esc on 60, focus back on that timeline's button. **Not observed:** after a confirmed catch-up (would write round-2 memberships; not run without Santi's OK) |
| 6 | No `aria-hidden` left | **Observed:** `app-root` has no `aria-hidden` and is not `inert` after every close; 0 overlay panes |
| 7 | Screen reader | **Not observed** (no NVDA/Narrator in this walk) |
| 8 | Summary titles | **Not observed** (needs a real catch-up or sync) |
| 9 | Responsive and dark | **Observed:** desktop, light only. **Not observed:** 393 px and 768 px (the browser window did not resize) and dark mode |

Notes from the walk:
- The card A button moves down when card B's answer lands, because both cards stretch to equal height. A click aimed during the read can miss. Cosmetic; recorded, not a FAIL.
- Preview call per open confirmed: two opens of 61 made two preview requests, and none while closed.

Status: T-5 stays `[~]`. Owed by Santi, or waived by him by name:
- items 7, 8 and 9 (393 px, 768 px, dark);
- the `Review and load` hand-off and the focus after a confirmed catch-up (item 4 part, item 5 part);
- the none-ready and unavailable strip states (item 1 part);
- whether the 503 on the timeline 61 preview also happens in the existing load drawer (a server check, outside this spec).

HITL merge gate: no merge to `staging` before then.

#### T-5 walk, second pass (2026-12-21, Santi asked why card B failed)

- **The 503 was transient (Reporting).** The preview route answers 503 `SERVICE_UNAVAILABLE` when the Reporting `GET /qa/results` call passes the 10 s timeout. `ReportingResultsFeedClient` timeouts map to `UpstreamUnavailableError` in `loads.service.ts`, and both failed requests took about 10.1 s. A few minutes later the existing load drawer for timeline 61 answered `1 result will be loaded into QA round 2` in about 1.2 s. The choice drawer then showed card B as `1 result: 1 carried` with `Review and load` enabled. No code problem, nothing to fix. The card shows the error with `Try again`, as designed.
- **Item 2, card B equals the load drawer total.** Observed on 61: 1 = 1.
  - Card B reads `1 carried` while the catch-up matrix labels the same result `1 resubmitted`. The two server reads classify a result that is both resubmitted and carried differently:
    - the preview counts it as `carried` (`loads.service.ts` preview, `take.kind`);
    - readiness counts it per `verdict.kind` (`early-readiness.ts:321-325`).
  - This predates the spec, is a server behaviour, and is outside its off-limits boundary. Totals agree. Recorded as a question for Santi, not a defect of this change.
- **Item 4, `Review and load` hand-off.** Observed with real clicks: the choice drawer closed and the load drawer opened with `Round-2 sync guard Lead walk` selected. Nothing was loaded.
- **Item 5, focus after closing the load drawer (B hand-off).** Observed: with a real Esc, focus is on `Bring into round 2`.
- **Item 6 after the B hand-off.** Observed: `app-root` has no `aria-hidden` and there are 0 overlay panes, after a clean reload using only real clicks and keys. An earlier reading of `aria-hidden="true"` came from the walk's own synthetic JavaScript `Escape` / `click()` events, which stacked drawers. The clean repeat does not reproduce it, so it is not a defect.

Owed now: items 7 and 8, 393 px / 768 px / dark mode (item 9), the none-ready and unavailable strip states (item 1 part), and focus after a confirmed catch-up (item 5 part). T-5 stays `[~]`.

#### T-5 walk, third pass and close (2026-12-21)

Santi set the browser to phone width and asked for the phone, title and screen-reader checks, then for the spec to close. A real catch-up was run on the test timeline at his request.

- **Item 9, 393 px (light).** Observed: the viewport is 393 × 852 and the page `scrollWidth` is 393, so there is no horizontal scroll. The drawer is full width and the cards are stacked in one column, each 344 px wide. All text and both buttons fit. Screenshot taken.
- **Item 7, screen reader.** Proxy observed via the browser accessibility tree:
  - a `dialog` named "Bring results into round 2";
  - two `region`s, each with its heading;
  - the count lines as text;
  - buttons "Pick programs and result types" and "Review and load", plus Close and Cancel.

  Combined with the earlier DOM checks (`aria-labelledby`, `aria-disabled` + `aria-describedby`, `role="alert"` on errors). No NVDA or Narrator was run; Santi does not use one. The live screen-reader announcement is waived below.
- **Item 8, catch-up title.** Observed on "Round-2 sync guard Lead walk" (api 61), with only real data on a test timeline:
  1. `Pick programs and result types` opened the matrix drawer;
  2. SP03 was switched on, then `Bring 1 result into round 2`, then `Yes, bring results`;
  3. the summary drawer opened titled **`Resubmitted results brought into round 2`**, subtitle `Round-2 sync guard Lead walk · QA round 2, step 3`, `1 loaded · 0 skipped`.

  This wrote one round-2 membership on TEST, as Santi asked.
- **Item 8, sync title.** Not observable: after the catch-up, both cards read nothing left (card A `No resubmitted results to bring back.`, card B `Nothing to load right now…`). The title is pinned by the T-1 tests and falsifiers (`Results loaded from the Reporting Tool` for a non-early load, including a resumed one). Waived below.
- **Item 5, focus after a confirmed catch-up.** Observed: with the matrix drawer closed and 0 panes, focus was on `Bring into round 2` and `app-root` had no `aria-hidden`.
- **Item 1, strip after the catch-up.** Observed: `Nothing left to move`, then `Bring into round 2`, then `Refresh`.

**T-5 close (Santi, 2026-12-21: "cuando pruebes ya cerramos la spec").** Waived by Santi by name, with the owed checks listed:
- the live screen-reader announcement (accessibility-tree proxy only);
- the sync summary title on qatest (unit-tested);
- 768 px and dark mode;
- the none-ready and `available: false` strip states, which have no data on qatest and are unit-tested in T-4.

Every other checklist item was observed. T-5 is closed `[x]` and the HITL merge gate is cleared. Yeck's OK for `staging` was relayed by Santi on 2026-12-21.

## Summary

| Task | Result | Attempts | Notes |
|---|---|---|---|
| T-1 way + titles | PASS | 2 | Attempt 1 missed the `'catch-up'` `track` pin |
| T-2 `afterClosed`, service, copy | PASS | 1 | `tdd` swapped in for `impeccable-bridge` |
| T-3 choice drawer | PASS | 2 | Provider-limit death and a stall recovered by rungs 3–4. Attempt 1 had loading labels inline and no `role="alert"` on non-retryable errors |
| T-4 strip + view wiring | PASS | 1 | — |
| T-5 qatest walk | closed | — | Partial walk plus Santi's named waivers |

- **Totals:** 1969 LOC changed in code commits, 6 review rounds. Budget raised to ~1900 at T-2 and the overrun accepted at T-4, both by Santi.
- **Final verification:** `Tests 3370 passed | 1 skipped` on the branch, 3373 on the `-dev` copy.
- **Open question for Santi (outside this spec, server):** a result that is both resubmitted and carried reads `carried` in the sync preview and `resubmitted` in readiness. The totals agree.
