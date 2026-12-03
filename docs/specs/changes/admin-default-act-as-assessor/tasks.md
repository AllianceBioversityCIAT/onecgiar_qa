# Admin opens results acting as Assessor by default — Tasks

## Dependency graph

T-1 (independent) · T-2 (independent) — different files, parallel-safe.

## T-1: Every Admin opens as the round's offered reviewer role

- **Status:** [x]
- **Size:** S
- **Depends on:** none
- **Requirements:** FR-1 (Scenario: Pure Admin, round 1 — incl. AND IT MUST no flash, BUT not TPB/PPU nor unoffered; Scenario: Pure Admin, round 2; Scenario: Nothing to act as), FR-2 (Scenario: Back to Read only — incl. BUT no re-pick), FR-3 (non-Admins unchanged; pick never travels), NFR-1
- **Design refs:** design.md DD-1, DD-2, DD-3, P-1…P-4
- **Scope:** `client/src/app/pages/workspace/review/review-store.ts` — the auto-pick drops the grant check and its assignments parameter (rename, e.g. `defaultActingRole`); the `load` caller and the F-035 comments updated; `reload` untouched. `review-store.acting.spec.ts` — rewrite the F-035 describe for "any Admin" and update the first describe (its `beforeEach` opens as a pure Admin, so `:50` "reads only until the Admin picks a role" now opens as Assessor). Not touched: `acting-role.ts`, `admin-role-picker.ts`, server.
- **Tests (in `review-store.acting.spec.ts`):**
  - pure Admin, round 1, offered `['ASSESSOR']` → `actingRole()` Assessor, writable, `api.view` called 2× (no flash)
  - pure Admin, round 2, offered `['LEAD_ASSESSOR','ASSESSOR']` → Lead Assessor; round 1 same offer → Assessor
  - offered `['TPB']` or `[]` → stays read only, `api.view` 1×
  - offered `['LEAD_ASSESSOR']` on round 1 → Lead Assessor (first offered in order)
  - server reads caller as reviewer (`readOnlyReason` not `admin_read_only`) → no pick
  - `actAs(null)` after an auto-pick → read only, 3 reads, no new pick (FR-2)
  - existing "pick never travels" / "leaving the page drops the pick" stay green
- **Verification:** `cd client && npx ng test --watch=false --include=src/app/pages/workspace/review/review-store.acting.spec.ts --include=src/app/pages/workspace/review/review-store.judge.spec.ts && npx ng build`
- **Falsifier:** restore `holds(role)` in the auto-pick → the pure-Admin round-1 case goes red (`expected null to be 'ASSESSOR'`); add `'TPB'` to the round order → the `['TPB']` case goes red; call the auto-pick inside `reload` → the FR-2 case goes red.
- **Red run:** observed on `c91ae1e` (assertion changed in place, then reverted): `× a pure Admin still reads only … AssertionError: expected null to be 'ASSESSOR'` — `Tests 1 failed | 13 passed (14)`.
- **Disqualifier:** green while `api.view` is mocked to return the same view whatever the header (the fake must answer by `acting.pick()`, as today); a "no flash" claim without the 2-reads-before-ready assertion.
- **Consumers:** `ownActingRole` → `review-store.ts`, `review-store.acting.spec.ts` (`grep -rln "ownActingRole" client server --include=*.ts`, 2 files). `review-store.judge.spec.ts:203` (offers only TPB) — must stay green.
- **Review:** checklist — small logic change with a behavior shift for all Admins.
- **Done criteria:** all listed tests green; falsifiers above observed red against the post-change code; `ng build` green.
- **Skills:** angular-developer, tdd

## T-2: Admin banner copy on the results list

- **Status:** [x]
- **Size:** S
- **Depends on:** none
- **Requirements:** FR-4 (Scenario: Admin opens the results list — incl. BUT other banners unchanged)
- **Design refs:** design.md DD-4, P-5
- **Scope:** `client/src/app/pages/workspace/results/results.mapper.ts` — the `admin_read_only` string only. `results.mapper.spec.ts` — exact-text assertion for it, plus exact text for the other three. Not touched: `sp-result-page.ts` (own unrelated `readOnlyText`).
- **Design route:** n/a — copy-only, no layout or token change.
- **Tests:** `readOnlyText('admin_read_only')` equals the FR-4 text exactly; `step_upcoming`, `step_closed`, `no_step` equal their current strings exactly.
- **Verification:** `cd client && npx ng test --watch=false --include=src/app/pages/workspace/results/results.mapper.spec.ts`
- **Falsifier:** leave the old string → red (observed below); edit any other banner → its exact-text assertion red.
- **Red run:** observed on `c91ae1e`: `AssertionError … Expected: "…results open as Assessor (Lead Assessor in round 2). Switch to Read only in Act as." Received: "…results open read only."` — `Tests 1 failed | 26 passed (27)`.
- **Disqualifier:** a `toContain` assertion (would pass on a partial string).
- **Consumers:** `results-view.ts:306` (reads it); `results.mapper.spec.ts:126-127`; no e2e pins (grep in P-5).
- **Review:** skip-eligible — one exact string with an exact-text test; claim to prove: diff touches only that string and its spec.
- **Done criteria:** test green; diff limited to the one string + spec.
- **Skills:** angular-developer

## Estimate

~60 LOC (≈10 prod, ≈50 tests) · single PR.
