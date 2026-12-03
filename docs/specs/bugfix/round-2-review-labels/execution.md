# Round 2 review: wrong counts, labels and headings — Execution Log

## Document Control

| Spec path | Approval Mode | Branch | Executor | Started |
|---|---|---|---|---|
| docs/specs/bugfix/round-2-review-labels | gated | `fix/review-round2-uat-findings` | Santi (back tasks T-1, T-2, T-5); front tasks T-3, T-4, T-6 belong to Yeck on `fix/review-round2-labels-front` | 2026-12-03 |

Run notes:
- Persona drift at start (`akili doctor --agents`, v2.47.0): `leader.md` primary-instructions and test-harness sections outdated, `reviewer.md` audit-checklist section outdated, `tester.md` outdated; `implementer.md` current. Not fixed on this spec branch (shared-file write discipline) — pending item for `staging`.
- Skill Map lists `nestjs-expert`, which is retired; Implementers load `nestjs` + the official set instead (pending Skill Map update on `staging`).

## Task Execution History

### T-1: Count "answered by SP" by the program-side state

- **Status:** PASS (code) · HITL on qatest pending → task held `[~]`
- **Date:** 2026-12-03
- **Requirements covered:** FR-2 (Count survives round 2; BUT clarification / withdrawn / deleted not counted; AND equals the SP list — the last by P-9 and the HITL check), NFR-1 (HITL)
- **Attempts:** 1
- **Skills:** nestjs, nestjs-data, nestjs-testing, tdd (task list kept)
- **Effort:** medium, brief asked for careful thought (shared SQL builder)

#### Attempt 1
- **Files changed:** `server/src/assessment/program-side-state.sql.ts` (new), `server/src/assessment/sp-view/sp-view.store.ts`, `server/src/assessment/worklist.store.ts`, `server/src/assessment/worklist.store.spec.ts`, `docs/sp-view/README.md`, `docs/specs/escalation/round-2-live-result-list/requirements.md`
- **Red run (observed, tests written first on today's code):** `AssertionError: expected 'withdrawn|accepted|accepted_with_comm…' to contain 'escalated|lead_sided_program|tpb_side…'` (`worklist.store.spec.ts:370`, "reads the program-side state…"); also red "does not filter on the raw comment state" and the chain-count test (`expected '(select COUNT(*)…' to contain '`sp_comment_responses`'`). 3 failed | 28 passed. Differs from the predicted line: the builder binds review states as params, so the assertion reads the joined params, not the SQL text.
- **Falsifier executed:** `answeredCount` reverted to raw `inArray(state, [accepted, accepted_with_comment, disagreed])` → 5 failed | 26 passed, including the review-state test; restored.
- **Implementer verification:** `npx oxlint --type-aware src/ test/` exit 0 · `npx nest build` exit 0 · `npx vitest run --reporter=dot` 6 failed | 4645 passed | 6 skipped (`pnpm` not on PATH; same package scripts via npx).
- **Pre-existing failures (not this task):** `src/auth/no-qa-tokens.spec.ts` ×5 (Windows backslash paths) and `src/ai-suggestions/ai-contract.spec.ts` ×1 (manifest hash) — fail identically on the baseline.
- **Evidence re-run (Leader inline):** VERIFIED — lint exit 0, build exit 0, `Tests 6 failed | 4645 passed | 6 skipped (4657)`, same 6 pre-existing failures.
- **Reviewer (full, lens checklist):** PASS — verbatim move confirmed line for line; `answeredCount` filters by program-side state in `ANSWERED_STATES` with `deleted_at IS NULL`; sort and `answeredBySp` follow it (P-10); clarification / withdrawn / deleted not counted; both docs amended; red fails on the behavioral assertion; disqualifier not triggered. Importing `ANSWERED_STATES` from `sp-view.store.js` conforms (design § 7 cites it at `sp-view.store.ts:53-57`; the reverse edge is `import type` only).
- **runtime events:** none
- **spawns:** implementer 31 calls, ~130k tokens, ended partial (HITL owed by the human); reviewer 10 calls, ~48k tokens, ended complete

#### ADVISORY (4R, not gating)
- Risk/readability: `worklist.store.ts` now imports `sp-view.store.ts` at runtime (type-level cycle remains). Later cleanup: move `ANSWERED_STATES` to `sp-view/sp-state.ts` and re-export.
- Reliability: SQL-text gate proves the expression, not the number — HITL 10199 (3 = 3 in both lists) stays mandatory; equality rests on P-9.
- Resilience/performance: one correlated `latestOf('kind')` subquery per chain comment (plus one in clarification `EXISTS`), also in ORDER BY on the answered sort — measure NFR-1 (±10 % on timeline 52) at the HITL pause, sort included.
- Readability: "DD-11 in SQL" restated in file header and JSDoc.

#### Not Done / Assumptions (verbatim from the Implementer)
- HITL on qatest (10199 reads 3 answered in QA list and SP list; NFR-1 query time) is the human's; SQL tests only read text.
- Working-tree line endings: worklist.store.ts/spec are CRLF (kept); sp-view.store.ts and the new file are LF; index is LF, git only warns about autocrlf.
- The `ANSWERED` expected constant was hand-composed from the verbatim builder text before the implementation was run; it matched on first run (not edited to fit the output).

- **Decisions made:** task held `[~]` after PASS because its Done-when includes the qatest HITL check, which needs a deploy to qatest.
- **Issues encountered:** `pnpm` not on PATH in the agent shell (npx used).
- **Final verification:** server lint + build green; tests green except the 6 pre-existing failures.
- **Budget running totals:** tasks 1 / 6 · production LOC ≈ 46 (+29 new file, net −17 in sp-view.store, +17/−6 worklist.store) / ~140 · test LOC ≈ 27 / ~250 · review rounds 1 / 8

### T-2: Header shows the TPB/PPU reader's own step

- **Status:** PASS (code) · HITL on qatest pending → task held `[~]`
- **Date:** 2026-12-03
- **Requirements covered:** FR-5 (TPB before first write; AND PPU step 5; AND Admin acting as TPB/PPU; BUT Lead / Admin-without-acting unchanged; AND status unchanged)
- **Attempts:** 1
- **Skills:** nestjs, nestjs-testing, tdd (task list kept)
- **Effort:** medium

#### Attempt 1
- **Files changed:** `server/src/assessment/assessment.service.ts`, `server/src/assessment/assessment.service.spec.ts`
- **Red run (observed, tests first):** TPB `expected 3 to be 4`; PPU `expected 4 to be 5`; Admin acting as TPB `expected 3 to be 4`; Admin acting as PPU `expected 4 to be 5`; Lead, Admin-without-acting and the 2 status guards green. 4 failed | 4 passed.
- **Fixture note:** TPB / Lead / Admin / Admin-acting-TPB rows use the round-2 fixture with only the step-3 assessment (no step-4 row, disqualifier cleared). PPU rows use step-3 + step-4 because a PPU without a step-4 row is out of scope (`AssessmentNotFoundError`); DD-3 gives 4 there and the PPU's own step is 5, so the rows still diverge. Accepted by the Reviewer.
- **Falsifier executed:** `ownRow` replaced with `undefined` (role branch removed) → the same 4 rows red; restored.
- **Implementer verification:** `npx nest build` clean · `npx oxlint --type-aware src/ test/` clean · `npx vitest run --reporter=dot` 6 failed | 4653 passed | 6 skipped (the 6 known pre-existing failures); consumer specs (assessment.service, worklist.service, assessment-view-tpb, assessment-view-ppu) 131/131.
- **Evidence re-run (Leader inline):** VERIFIED — lint 0, build 0, `Tests 6 failed | 4653 passed | 6 skipped (4665)`, same pre-existing set.
- **Reviewer (lens checklist):** PASS — only `header.step` changes, via `stepOfRole(findRoleStep(role), timeline.steps)` under the existing `tpb` flag (`round !== 1` and effective role TPB or PPU, Admin acting included, `:2795-2797`); `stepPosition`, `resolveMembership`, writes, worklist untouched; status reads `membership.assessment` / `audienceAt` (`:2974-2985`), unreachable by the change.
- **runtime events:** none
- **spawns:** implementer 30 calls, ~115k tokens, ended complete; reviewer ended complete (counts not reported by host)

#### ADVISORY (4R, not gating)
- Reliability: the "Lead stays on step 3" row runs where Lead's own step = DD-3's step, so it would not catch a guard widened to every role; a Lead row on the step-4 fixture (expect 4) and an assessor row would make FR-5's BUT discriminating. Not in the task's test list.
- Reliability: no round-1 TPB/PPU row for the header path (guard comes from the existing `tpb` flag).
- Readability: `tpb` flag means "TPB or PPU in round 2"; a note or later rename would prevent misreading.

#### Not Done / Assumptions (verbatim from the Implementer)
- The status assertions pass on today's code too. They are guards that the status does not move with the role, not red-to-green tests.
- Nothing is committed and I did not use `git stash`. HITL on qatest and the client `review.mapper.ts` are left alone as instructed.

- **Decisions made:** task held `[~]` after PASS — Done-when includes the qatest HITL check (TPB/PPU headers on 10200).
- **Final verification:** server lint + build green; tests green except the 6 pre-existing failures.
- **Budget running totals:** tasks 2 / 6 · production LOC ≈ 50 / ~140 · test LOC ≈ 90 / ~250 · review rounds 2 / 8

### T-5: `changedInReporting` carries the current Reporting value

- **Status:** PASS (attempt 2)
- **Date:** 2026-12-03
- **Requirements covered:** FR-7 back part (PPU corrected climate; BUT value absent when not read; AND nothing stored, snapshot / validation / case unchanged)
- **Attempts:** 2
- **Skills:** nestjs, nestjs-testing, tdd (task list kept)
- **Effort:** attempt 1 medium → attempt 2 high (bump after FAIL)

#### Attempt 1 — FAIL
- **Files changed:** `server/src/assessment/assessment.service.ts`, `server/src/assessment/assessment-view.ts`, `server/src/assessment/models/assessment.model.ts`, `server/test/assessment-round-two-ppu-reporting.e2e-spec.ts`
- **Red run (observed):** `FAIL test/assessment-round-two-ppu-reporting.e2e-spec.ts > Changed in Reporting Tool (e2e, P2-3917 AC6) > marks the changed case field with the date first seen, and keeps that date on a later open — AssertionError: expected { Object (detectedAt) } to deeply equal { …(2) }` — 1 failed | 4 passed (5).
- **Falsifier:** `return new Map(Object.entries(now))` → `return none` → same red; restored.
- **Implementer verification:** oxlint clean · nest build clean · unit 6 failed | 4653 passed | 6 skipped (pre-existing set) · e2e 49 files, 1467 passed.
- **Evidence re-run (Leader inline):** VERIFIED — identical.
- **Reviewer:** FAIL (verbatim):
  > ISSUES:
  > 1. **Discovered Issue:** In `checkReportingChanges`, `if (changed.length === 0) return none;` (assessment.service.ts, the hunk at about line 3117) returns an empty map even though `feed.details` succeeded and `now` holds the current values. The view still marks the field from its stored date (`findReportingChanges`), so the PPU sees the tag with no "Now in Reporting" line, even though the current value was read in this request. The behavior also depends on the other fields. A field that went back to its snapshot gets `value` = the snapshot value (shown correctly) when any other case field still differs. When it is the only one, or all fields went back, `value` is absent. This is the edge the Leader asked about. When `value` is present it is never wrong: it is the real current value, and showing the snapshot text again is truthful. The problem is that `value` goes missing when it was available.
  >    * **Violated Rule:** `docs/specs/bugfix/round-2-review-labels/requirements.md` § FR-7: "When the PPU view marks a case field 'Changed in Reporting Tool on <date>', it SHALL also show the field's current Reporting value under the tag". The BUT clause allows only the tag "when the current value is not available (the Reporting read failed, or the reader is not the PPU checking it)", and neither is the case here. `design.md` § 9: "When the read fails or does not run (other readers, ended result), `value` is absent", so it must be present when the read succeeds.
  >    * **Remediation Suggestion:** After a successful read, return `new Map(Object.entries(now))` on the no-change path as well. Keep the early exit from `recordReportingChanges`, but not from returning the values. For example, compute `now`, and if `changed.length > 0` run the unit of work, then return the map. Add an e2e case: first open with Reporting changed, which stores the date; second open with Reporting back to the snapshot value. Expect `changedInReporting` to equal `{ detectedAt, value: <snapshot raw> }`. Falsifier: put back the `return none` and the case goes red.
  >
  > ADVISORY (attempt 1): positive snapshot equality instead of `.not.toBe(...)`; test location in e2e acceptable (record as deviation); assert the feed `details` call count; note on `reportingNow`; `value?: unknown` untyped in OpenAPI — T-6 must type it `unknown`.
- **runtime events:** none

#### Attempt 2 — PASS
- **Files changed:** `server/src/assessment/assessment.service.ts` (record only when `changed.length > 0`; return the picked values after every successful read), `server/test/assessment-round-two-ppu-reporting.e2e-spec.ts` (snapshot value injected via a spy on `a.snapshots.get` in `seed()`; positive `toBe(SNAPSHOT_VALUE)`; new "back to the snapshot" case; `details` call-count assertions). View and model files unchanged from attempt 1.
- **Red run of the new case (against attempt-1 code):** `AssertionError: expected { Object (detectedAt) } to deeply equal { …(2) }` missing `"value": "Original in snapshot"` — 1 failed | 5 passed (6).
- **Falsifier executed:** restored `if (changed.length === 0) return none;` → new case red; fix restored → 6/6.
- **Implementer verification:** oxlint clean · nest build 0 · unit 6 failed | 4653 passed | 6 skipped (pre-existing set) · e2e 49 files, 1468 passed.
- **Evidence re-run (Leader inline):** VERIFIED — lint 0, build 0, unit identical, e2e `Tests 1468 passed (1468)`.
- **Reviewer (lens checklist):** PASS — prior FAIL resolved; all four read paths give the right `value` presence; DD-5 raw value; no new DB write (same call, now inside an `if`); task tests and disqualifier satisfied; the `snapshots.get` spy is a sound seam (compare and response read through it).
- **runtime events:** none
- **spawns:** implementer (a1) 33 calls, ~121k tokens, ended complete; reviewer (a1) 6 calls, ~37k tokens, ended fail; implementer (a2) 29 calls, ~114k tokens, ended complete; reviewer (a2) 5 calls, ~37k tokens, ended complete

#### ADVISORY (4R, not gating)
- Readability: `reportingHas` doc comment (test file ~:186) still says "the snapshot holds neither key" — stale after the `seed()` overlay.
- Readability: `assessment-view.ts:390` docstring on `changedInReporting` describes only the date; add that `value` is present only when this request read Reporting.
- Reliability: a case field missing from Reporting's answer gets no `value` (correct BUT behavior), untested.
- Reliability: `recordReportingChanges` throwing after a successful read → no values and no tag (date unstored); accepted, NFR-4 logged skip.
- Risk: `value?: unknown` is untyped in OpenAPI; **T-6 (Yeck) must type the client mirror as `unknown`, not `string`** — forward pointer for T-6's brief.

#### Not Done / Assumptions (verbatim from the Implementer, attempt 2 — assumptions only, no owed item)
- If `recordReportingChanges` throws after a successful read, the existing catch returns no values and logs a warning. The date stays unstored, so the tag does not appear either. I left this as it was, since it is a logged skip and consistent with NFR-4.
- I injected the snapshot value with a spy on the in-memory store's `get`. The shared fixtures (`round-two-fixture.ts`, `real-load-writer.ts`) are untouched.
- The edits to the e2e file landed through the Edit tool because it is CRLF.

- **Decisions made:** test location deviation — task named the service spec; tests live in `server/test/assessment-round-two-ppu-reporting.e2e-spec.ts` because only the e2e world seeds a Reporting feed and a case thread (accepted by both Reviewers).
- **Final verification:** server lint + build green; unit green except the 6 pre-existing failures; e2e 1468/1468.
- **Budget running totals:** tasks 3 / 6 · production LOC ≈ 85 / ~140 · test LOC ≈ 190 / ~250 · review rounds 4 / 8

#### T-5 reopened — labels addendum (2026-12-03) — PASS

- **Trigger:** qatest check by Yeck (10200 as PPU): "Now in Reporting: 2" instead of "Significant" — the field's `labels` come from the snapshot, which holds only the option chosen at snapshot time (`{"tag_levels":{"1":"Not Targeted"}}`).
- **Decisions made (execute-time spec edits, FR-7 meaning unchanged):** `design.md` § 9 (contract widened to `{ detectedAt; value?; labels? }`, back and front paragraphs) and § 10 DD-5 amended; `tasks.md` T-5 Scope and T-6 Scope amended. Option chosen by Yeck, agreed by Santi 2026-12-03: Reporting labels of the same read, cut to the field's lists; rejected: merging full lists into the field's own `labels` (also feeds the DD-8 value copy). Work done in a separate git worktree (`D:\PRMS\onecgiar_qa-r2labels`) because the main checkout held another session's uncommitted work.
- **Attempts:** 1 · effort medium · skills nestjs, nestjs-testing, tdd
- **Files changed:** `server/src/assessment/assessment-view.ts` (`ReportingNow`, `reportingNowOf` cutting with `labelsForField`; `changedInReporting` gains `labels?`), `server/src/assessment/assessment.service.ts` (`checkReportingChanges` returns `{ values, labels? }` from the same read), `server/src/assessment/models/assessment.model.ts` (`@ApiPropertyOptional` `labels`), `server/test/assessment-round-two-ppu-reporting.e2e-spec.ts` (3 new cases)
- **Red run (observed):** `FAIL … > carries the Reporting labels of the field lists next to the value, and only those (FR-7) — AssertionError: expected { …(2) } to deeply equal { …(3) }` missing `"labels": { "initiatives": { "21": "Not Targeted", "22": "Significant" } }`. The two negative cases were green on old code (regression locks).
- **Falsifier executed:** `reportingRead.labels` → `undefined` → 1 failed | 8 passed (9); restored.
- **Implementer verification:** oxlint clean (one TS2322 fixed with `@ApiPropertyOptional`) · nest build 0 · unit 6 failed | 4653 passed | 6 skipped (pre-existing set) · e2e 49 files, 1471 passed (incl. openapi).
- **Evidence re-run (Leader inline, worktree):** VERIFIED — lint 0, build 0, unit identical, e2e `Tests 1471 passed (1471)`.
- **Reviewer (lens checklist, with named checks design § 9 / DD-5 as amended):** PASS — labels from the same `feed.details` read, cut with `labelsForField` against catalog `controlLists`, only inside a `reportingNow` entry (so only with `value`), omitted on a null cut; nothing stored; field `value`/`labels` untouched; the four read paths keep their behavior; cut asserted (unrelated list excluded).
- **runtime events:** none
- **spawns:** implementer 52 calls, ~135k tokens, ended complete; reviewer 14 calls, ~47k tokens, ended complete

##### ADVISORY (4R, not gating)
- Reliability: ended-result path untested (holds by construction via `!membership.ended`); add one e2e assertion next time the suite is touched.
- Reliability: positive case does not pin the field's own `labels` unchanged (DD-5 rejected merging) — one assertion would guard against that regression.
- Readability: the new failure test lacks the `callsOf('details')` +1 check its sibling at `:150` has.
- Readability: `catalog.fields.find(...)` lists lookup duplicates `:1807`; a small helper would dedupe.

##### Not Done / Assumptions (verbatim from the Implementer — assumptions only, no owed item)
- The cut uses the catalog `controlLists` in the service, because `ViewField` does not carry them. `reportingNowOf` takes a `listsOf` callback and calls the existing `labelsForField`. When it returns null, `labels` is omitted.
- The field's own `labels` and `value` are unchanged. Nothing is stored.
- The fixture has no field whose snapshot labels hold an option and whose Reporting value differs, so the test seeds Reporting labels directly. They contain new options (21 and 22) that the snapshot never carried.
- The e2e test file has CRLF line endings, and the Edit tool preserved them.

- **Final verification:** server lint + build green; unit green except the 6 pre-existing failures; e2e 1471/1471.
### HITL on qatest (Leader, Claude in Chrome as Admin, 2026-12-03)

Build on qatest at check time carried T-1, T-2 and T-5 (value) via Yeck's cherry-pick to `dev` (9e43c82).

| Task | Check | Observed | Result |
|---|---|---|---|
| T-1 | Timeline 52 results list, 10199 | "3 comments" · "3 answered by SP" (no "open") | ✅ QA list |
| T-1 | SP list, 10199 | Not reachable from the Admin session (`/sp` opens only inside Reporting's iframe). Checked by Santi in Reporting TEST (`prtest.ciat.cgiar.org/quality-assurance`), screenshot 2026-12-03: "Answered by SP 3 / 3" | ✅ equals the QA list (3 = 3) |
| T-1 / NFR-1 | `GET /api/v1/timelines/52/worklist?limit=25` | 87 ms (2 results; no pre-change baseline on this timeline) | ⚠️ inconclusive, no regression seen |
| T-2 | 10200 round 2, Act as TPB | "P2-3912 Lead UAT · Step 4 · Third-Party Broker review" | ✅ (DD-3 alone would give step 5 here, so the branch is what shows 4) |
| T-2 | 10200, Act as PPU | "Step 5 · PPU review" | ✅ |
| T-2 | 10200, Act as Lead Assessor / Read only | "Step 5 · PPU review" (DD-3, unchanged) | ✅ BUT clause |

Limit: 10200 is already Quality Assessed, so this is not the "before first write" moment of FR-5; the TPB row still proves the role branch since it diverges from DD-3.

Observation outside this spec (not acted on): the SP view of 10199 shows the status badge "Returned to program" while the QA list shows "Quality Assessed" for the same result. To check with Yeck whether the SP view is meant to show the round-1 outcome.

T-1 closed: QA list and SP list both read 3 for 10199. NFR-1 left as observed (87 ms, no baseline).

- **Budget running totals:** tasks 3 / 6 (T-5 reopened once) · production LOC ≈ 175 / ~140 — **over budget** (cause: the labels addendum, ~90 LOC, a spec amendment after qatest) · test LOC ≈ 345 / ~250 — over · review rounds 5 / 8
