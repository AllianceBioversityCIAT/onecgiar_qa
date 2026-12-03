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
