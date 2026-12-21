# Round-2 fields of a result that changed type — Tasks

Bug Mode: T-1 holds the regression test for the root cause; T-2 and T-4 hold the regression tests for the readers and the card.

## Dependency graph

```
T-1 → T-2
T-1 → T-3
T-4 (independent, client)
T-1, T-2, T-3, T-4 → T-5 (HITL)
```

## T-1: Store the changed fields on a type change

- **Status:** [x]
- **Size:** M
- **Depends on:** none
- **Requirements:** FR-1 (Scenario: The 10336 case, its BUT about absent keys, its AND IT MUST about the 96 cap, its AND IT MUST NOT about failing the load; Scenario: Same type unchanged), NFR-2, NFR-3
- **Design refs:** design.md § Backend 1–2, DD-2, DD-4, DD-6, P-1, P-3, P-10; judgment.md N-3
- **Scope:** `server/src/ingestion/load-rules.ts` (new exported `typeChangeFields`), `server/src/ingestion/load-runner.ts` (`compareWithPrevious` type-change branch), `server/src/ingestion/load-rules.spec.ts`, `server/src/ingestion/load-runner.spec.ts`, `server/src/ingestion/AGENTS.md` (rule text). Not touched: the same-type branch's `INTERNAL`, `loads.store.ts`, `loads.unit-of-work.ts`, the other `server/src/ingestion/*` files, `server/src/database/**`.
  - Backend route: ingestion → none — project conventions (`server/src/ingestion/AGENTS.md`); tests → nestjs-testing.
- **Tests:**
  - `load-rules.spec.ts`: `typeChangeFields` returns the marker first, then the sorted keys that differ, counting a key absent before as changed. It never lists a key absent from the current values. It returns the marker alone above 96 entries (fixture: 96 changed keys).
  - `load-runner.spec.ts`: a type change (`policy_change` → `other_output`) with Result level 3 → 4 stores `['result_type_key', 'general.result_level', 'general.result_type', …]`. A type change whose earlier snapshot get returns `null` stores the marker alone and logs `type_change_previous_snapshot_missing` with the code, and the lot does not fail. A get that **throws** still fails the lot, as today (N-3). The same-type cases are unchanged.
- **Verification:** `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot && npx tsc --noEmit -p tsconfig.json`
- **Falsifier:** Restore `membership.changedFields = ['result_type_key']` in the type-change branch. Fixture: previous `policy_change` with `general.result_level: 3`, current `other_output` with `general.result_level: 4`. The new 10336 test goes red. Drop the "current keys only" filter: the absent-key test goes red on a fixture with a key only the old type has (`policy_change.policy_type`).
- **Red run:** predicted: the 10336 test fails on its `toEqual` of the stored list (received `['result_type_key']`). Observed and quoted in `execution.md` before the fix.
- **Disqualifier:** The test asserts the list with `toContain('result_type_key')` only (the pre-fix value passes). The snapshot store mock returns the same object for both reads, so values never differ. The red comes from the mock not being called (setup), not from the list assertion.
- **Consumers:** `server/src/ingestion/load-runner.spec.ts:1382`, `:1411` pin `['result_type_key']` (`git grep -n "result_type_key'\]" -- 'server/src/**/*.ts' 'client/src/**/*.ts'` → those two plus `load-runner.ts:677,698`). Rewrite them to the new list (KZ-ingestion--timeline-sync-2).
- **Review:** full — changes a stored field's content read by several modules
- **Done when:** All tests green. The two pinned specs are rewritten. The falsifier is executed and goes red. `server/src/ingestion/AGENTS.md` states the new rule (the design § 7.3 step 5 type-change bullet is amended there).
- **Skills:** nestjs, nestjs-testing, systematic-debugging, tdd

## T-2: Pin every round-2 reader on a type-changed membership

- **Status:** [ ]
- **Size:** S
- **Depends on:** T-1
- **Requirements:** FR-2 (Scenario: Updated and Before/Now; Scenario: No carried green on a changed field, and its BUT for an unchanged field), NFR-1
- **Design refs:** design.md § Backend 4, P-2, P-6, P-7; judgment.md N-6
- **Scope:** Tests only, in `server/src/assessment/` specs beside `assessment-view.ts`, `assessment.service.ts` (`effectiveOf`, `previousValuesOf`) and `lead-pending.sql.ts`. No production change. If a test shows a reader needs a change, that is a Pivot (stop and escalate), not a quiet edit. Not touched: `assessment-view.ts`, `assessment.service.ts`, `worklist.store.ts`, `sp-view.store.ts`, `lead-pending.sql.ts`.
  - Backend route: assessment → none — project conventions (`server/src/assessment/AGENTS.md`); tests → nestjs-testing.
- **Tests:** A round-2 membership with `changedFields: ['result_type_key', 'general.result_level']`, plus the earlier snapshot:
  - `general.result_level` reads `updated: true` and carries `previous` 3 (Outcome).
  - A core field green and uncommented in round 1 and listed is not carried green.
  - A core field green and uncommented in round 1 and **not** listed is still carried green.
  - `lead-pending` SQL text: a listed field key is "changed". Also cite or test whether a round-1 row with a previous can reach that SQL (N-6), and record the answer in `execution.md`.
- **Verification:** the server command of T-1
- **Falsifier:** Give the same fixture `changedFields: ['result_type_key']` (the pre-fix value). The `updated` and carried-green tests go red.
- **Red run:** predicted: on `['result_type_key']` the `updated` assertion fails (received false). Observed and quoted in `execution.md`.
- **Disqualifier:** The fixture's field key differs from the listed key (for example `result_level` vs `general.result_level`), so the test passes for the wrong reason. The carried-green test has no round-1 green mark, so "not carried" holds trivially.
- **Consumers:** none (no shared symbol changed)
- **Review:** checklist — tests only, over readers the design says need no change
- **Done when:** The four cases pass with the T-1 list and fail with the marker alone. The N-6 answer is recorded.
- **Skills:** nestjs-testing, tdd

## T-3: Repair legacy rows on start

- **Status:** [ ]
- **Size:** M
- **Depends on:** T-1
- **Requirements:** FR-3 (Scenario: Repair; the BUT on a row a load rewrote; the AND IT MUST on a failed read), NFR-1, NFR-2, NFR-3
- **Design refs:** design.md § Backend 3, 5, DD-3, P-8, P-11; judgment.md N-4
- **Scope:** new `server/src/assessment/type-change-backfill.ts` (+ `type-change-backfill.spec.ts`), copying `lead-center-backfill.ts` (store port, Drizzle store, service, `onApplicationBootstrap` not awaited, pages of 50, `beforeApplicationShutdown`); `server/src/assessment/assessment.module.ts` (add the provider and the store, add-only); `server/src/assessment/AGENTS.md` (one row on the backfill). Not touched: `lead-center-backfill.ts`, `title-backfill.ts`, `kp-backfill.ts`, `origin-backfill.ts`, `assessment.service.ts`, `assessment-view.ts`, `server/src/database/**`.
  - Backend route: data → nestjs-data (paged read, conditional UPDATE); tests → nestjs-testing.
- **Tests:**
  - Generated SQL (`toSQL()`): the page selects `entry_round = 2`, a non-null `previous_membership_id`, `JSON_LENGTH(changed_fields) = 1`, contains `"result_type_key"`, `id > ?`, ordered by id, limit 50. The write is conditional on the same marker-only predicate.
  - Service: a repaired row is written with `typeChangeFields(previous, current)`. A row still marker-only after recompute is not written and is counted `still_marker`. A read that throws, or a `null` previous or current snapshot (N-4), leaves the row unchanged, counts it `failed` and logs ids only. A write that matches no row (a load rewrote it) counts nothing as repaired. The end-of-run log carries `scanned`, `repaired`, `still_marker` and `failed` only.
- **Verification:** the server command of T-1, then the boot-order check: `cd server && node -e "import('./dist/app.module.js').then(()=>console.log('IMPORT OK')).catch(e=>{console.error(e);process.exit(1)})"` (KZ-changes--sp-changed-in-reporting-1)
- **Falsifier:** Drop the marker-only condition from the UPDATE. The "load rewrote it" test (the store reports 0 rows changed for a row whose list is no longer the marker) goes red. Drop the `null`-snapshot guard: the N-4 test goes red.
- **Red run:** predicted — greenfield artifact (observed in T-3): the red is quoted in `execution.md` before the code lands.
- **Disqualifier:** The SQL test builds its own query instead of reading the store's `buildPage`/`buildWrite` output. The log assertion checks a substring that also matches a value.
- **Consumers:** `server/src/assessment/assessment.module.ts` (provider list). `grep -rn "LeadCenterBackfill" server/src --include=*.spec.ts` lists any module spec that pins the provider set; update it.
- **Review:** full — writes stored data on TEST and PROD
- **Done when:** All tests green. `IMPORT OK` prints. The falsifiers are executed and go red. The AGENTS row is added.
- **Skills:** nestjs, nestjs-data, nestjs-testing, tdd

## T-4: The card never says "Not changed" when the value changed

- **Status:** [x]
- **Size:** S
- **Depends on:** none
- **Requirements:** FR-4 (Scenario: Server still says not updated; its BUT for an equal value; its AND IT MUST for a cut copy)
- **Design refs:** design.md § Frontend, DD-5, P-9; judgment.md N-1, N-2
- **Scope:** `client/src/app/pages/workspace/review/review.mapper.ts` (the `unchanged` condition; a key-sorted value compare that treats `undefined` as `null`, local to the review folder or a small shared helper beside it). Specs: `review-view.spec.ts` and/or `review.accepted-unchanged.spec.ts`. Not touched: the templates (`review-lead-thread.html`, `review-toc-section.html`, `review-field-card.html`), `client/src/app/pages/sp/sp-format.ts` (its `sameValue` is not reused, N-1), `client/src/app/{spartan,ui,theme}/**`.
  - Design route: no UI change — mapper logic only; platform web; evidence is the spec run.
- **Tests:**
  - Accepted, `updated: false`, value then Outcome (3), value now Output (4) → no "Not changed since round 1", and no accepted-unchanged alert.
  - Accepted, `updated: false`, equal values → still says it.
  - Equal **object** values whose keys come in a different order → still says it (N-1).
  - `undefined` now vs `null` then → still says it (N-2).
  - Cut copy (`valueTruncated: true`), `updated: false` → still says it.
- **Verification:** `cd client && npx ng build && npx ng test --watch=false`
- **Falsifier:** Remove the new value condition. The Outcome → Output test goes red. Replace the compare with `JSON.stringify` equality: the key-order test goes red.
- **Red run:** predicted: on current code the Outcome → Output test fails on "not contain Not changed since round 1". Observed and quoted in `execution.md`.
- **Disqualifier:** A fixture where `updated` is true, so the note is hidden by the old rule. A fixture whose object keys are already in the same order.
- **Consumers:** `client/src/app/pages/workspace/review/review-view.spec.ts:1832-1841`, `review.accepted-unchanged.spec.ts` (pin the note). `grep -rn "Not changed since round 1\|acceptedUnchanged\|unchanged:" client/src --include=*.spec.ts` must be run and listed before the change.
- **Review:** checklist — one condition plus a helper, covered by specs
- **Done when:** All five cases are green. The existing "Not changed" specs are still green. The falsifiers are executed. `ng build` is green.
- **Skills:** angular-developer, tdd

## T-5: HITL — walk 10336 on qatest

- **Status:** [ ]
- **Size:** S
- **Depends on:** T-1, T-2, T-3, T-4
- **Requirements:** FR-2 (Scenario: Updated and Before/Now on the real data), FR-3 (repair on TEST), P-3
- **Design refs:** design.md § Backend 5, P-3
- **Scope:** No code. The branch goes to `dev` (via the `-dev` copy if `dev` diverged), the pipeline deploys qatest and restarts the server, and the backfill runs.
- **Checks (Santi, as Lead or Admin, in Chrome):**
  1. Check that the served `main-*.js` changed (KZ-quick--remove-stale-clarification-labels-1).
  2. `/results/10336?timeline=63&round=2`: Result level shows "Updated" with Before Outcome / Now Output; the thread does not say "Not changed since round 1"; Result type shows "Updated".
  3. Server log on TEST: one `type_change_backfill_done` line; read its `repaired`, `still_marker` and `failed` counts (P-3: `still_marker` = 0 expected).
  4. Evidence (unchanged, carried green) is still green.
- **HITL access & impact:** Santi's own qatest session; the log is read by Cris or Santi on the TEST server. The backfill rewrites `changed_fields` of the TEST legacy rows. That is the intended repair; it is permanent and correct.
- **Verification:** the four checks, recorded in `execution.md` with a screenshot of the card
- **Falsifier:** n/a (manual walk). A card still reading "Not changed since round 1" after a confirmed new bundle fails it.
- **Red run:** n/a (no test gate). The pre-fix state is the screenshot from 21-dic (the proposal's reproduction).
- **Disqualifier:** The old bundle is still served (check 1 skipped). The result was re-synced by hand, so the loader, not the backfill, fixed it.
- **Consumers:** none (no shared symbol changed)
- **Review:** skip-eligible — manual walk; its evidence is the screenshot and the log counts in `execution.md`
- **Done when:** All four checks pass and are recorded. This task gates the merge to `staging` (HITL merge gate).
- **Skills:** claude-in-chrome

## Coverage

| Requirement clause | Task |
|-|-|
| FR-1 10336 case · BUT absent keys · AND 96 cap · AND NOT fail load · Same type | T-1 |
| FR-2 Updated + Before/Now · No carried green · BUT unchanged still carried | T-2 (unit), T-5 (real data) |
| FR-3 Repair · BUT load rewrote · AND failed read · next start (still_marker) | T-3, T-5 |
| FR-4 Server says not updated · BUT equal value · AND cut copy | T-4 |
| NFR-1 no DynamoDB on writes | T-2 (readers untouched) |
| NFR-2 ids-only logs | T-1, T-3 |
| NFR-3 no schema change | T-1, T-3 (no `server/src/database/**` edit) |

## Estimate

~180 LOC production, ~320 LOC tests. One PR (branch → `dev` → `staging`).
