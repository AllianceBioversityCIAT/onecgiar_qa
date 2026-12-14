# Lead review and program answers (MG, 2026-12-14) — Execution

## Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/lead-review-mg-feedback` |
| Branch | `feat/lead-review-mg-feedback` |
| Approval Mode | gated |
| Leader | Opus 5.5 (session) · Implementer: `akili-implementer` wrapper · Reviewer: `akili-reviewer` wrapper |
| Budget (design § 10) | 5 tasks / ~300 LOC / 6 review rounds — tripwire 7 / 450 / 9 |
| Started | 2026-12-14 |

## Task Execution History

### T1 — Rules and transitions (accepted comments are escalable, never required)

| Field | Value |
|---|---|
| Status | **PASS** |
| Date | 2026-12-14 |
| Attempts | 1 |
| Requirements | LRM-R-1, LRM-R-2, LRM-R-3 |
| Skills / effort | nestjs-feature, nestjs-testing, tdd · effort high (shared rule, three callers) |

**Attempt 1**
- Files changed (server/): `src/assessment/round-two-rules.ts`, `src/assessment/comment-transitions.ts`, `src/assessment/round-two-rules.spec.ts`, `src/assessment/comment-transitions.spec.ts`, `src/assessment/assessment-decisions.service.spec.ts`, `src/assessment/assessment-round-two-end.service.spec.ts`, `src/assessment/assessment-view.spec.ts`, `test/assessment-round-two-decisions.e2e-spec.ts`, `test/assessment-round-two-view.e2e-spec.ts`.
- Red run (prod files restored to HEAD, new tests run): `expected [] to deeply equal [ 'escalate' ]` (isDecidable accepted / accepted_with_comment, 4 table rows); `expected false to be true` (transition accepted* → escalated by lead); `expected [ …(32) ] to have a length of 34 but got 32`; view accepted item `to match object { decidable: true, … }`. Not counted: `isDecisionRequired is not a function`; service escalate cases throwing `AssessmentDecisionInvalidError` from the arrange step. "Validate accepted-only" and "agree on D greens F" pass pre-change by design (guards for the split), proven by F2.
- Falsifiers on post-change code (restored after): F1 remove `accepted` from the optional list → 6 failures (`[]` vs `['escalate']`, 3 × `AssessmentDecisionInvalidError`). F2 undecided helper back on `isDecidable` → 8 failures (`AssessmentCoreCommentUndecidedError` on validate accepted-only, Check all; `expected [ 'F', 'G' ] to deeply equal []`). F3 drop transition rows → `expected [ [ 7001, 'accepted' ] ] to deeply equal [ [ 7001, 'escalated' ] ]` + transition reds.
- Implementer verification: `pnpm build` green; `pnpm lint` 0 errors (1 pre-existing warning `schema.spec.ts:3720`); `pnpm test:e2e` 54 files / 1641 passed; `pnpm test` 5277 passed / 7 failed (pre-existing, Windows env, none in changed files).
- Evidence re-run (Leader inline, non-author): **VERIFIED** — `pnpm build` exit 0; `pnpm test` 7 failed / 5277 passed / 9 skipped (same 7: `ai-contract.spec.ts` manifest hash — hashes files of the AI contract copy, unrelated; `no-qa-tokens.spec.ts` ×5 — `\` path separators; `schema.spec.ts` migration 0019 — `No such built-in module: node:sqlite`); `pnpm test:e2e` 54 / 1641 passed; lint 0 errors.
- Reviewer: **PASS** — conformance to LRM-R-1/2/3, design § 7.1, § 7.2, DD-1/2/3 as written; reds at assertion; falsifiers valid; pinned-expectation changes all follow from LRM-R-1.
- runtime events: none.

spawns: implementer not reported by host (61 tool calls, ~183k tokens, 539 s), ended complete; reviewer not reported by host, ended complete.

**Consumers — pinned expectations changed (all follow from LRM-R-1):**
- `assessment-decisions.service.spec.ts` "FR-8 Not decidable": accepted / accepted_with_comment now refuse only `agree_program` (409 `ASSESSMENT_DECISION_INVALID`).
- `assessment-view.spec.ts`: the "closed state" test now uses `withdrawn`; new test accepted → `['escalate']`; T-17 item 7004 (accepted) → `decidable: true, choices: ['escalate']`.
- `test/assessment-round-two-view.e2e-spec.ts`: accepted core thread item → `decidable: true, choices: ['escalate']`.
- Ran unchanged and green: `assessment-lead-scope.service.spec.ts`, round-two flow / effective-role / admin-acting / TPB / PPU e2e, TPB / PPU rule specs.

**Decisions made**
- Service cases placed in `assessment-decisions.service.spec.ts` instead of `assessment-round-two-writes.service.spec.ts` (that file has no round-1 comment fixture). Reviewer: does not matter. No spec edit.
- `tdd` kept as listed.

**ADVISORY (4R, not gating)**
- Reliability: the Check-all accepted test leaves every core field green but does not assert the Quality Assessed end + `qaed` release (code path unchanged, `assessment.service.ts:790`).
- Readability: in `undecidedCommentFields` the `isDecidable` call after the `isDecisionRequired` guard is now redundant.
- Risk: `OPTIONAL_LEAD_FROM_STATES` (transitions) and `OPTIONAL_DECISION_STATES` (rules) duplicate the accepted states; drift would let a decision be stored whose end transition is skipped.

**Issues encountered:** mixed line endings in `comment-transitions.ts` / `round-two-rules.spec.ts` working copies (git normalizes; harmless). The machine has no Python.

**Running totals (budget tripwire):** tasks 1 / 5 · LOC +389 / −20 (≈41 prod, ≈348 tests) vs ~300 planned (tripwire 450) · review rounds 1 / 6. ⚠️ Test LOC is running about 3× the estimate: the 450 tripwire will very likely trip during T2–T4. Flagged at the T1 gate.
