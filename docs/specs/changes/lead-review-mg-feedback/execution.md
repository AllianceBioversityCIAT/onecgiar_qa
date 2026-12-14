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

### Gate after T1 — budget and continue

- Santi, 2026-12-14, answering "¿sigo con T2? ¿subo el límite a 900 líneas o paro cuando se pase?": *"si sigue hasta que termines"*. Recorded as: LOC tripwire raised from 450 to **~900** (overrun is test code only); continue gates after a PASS auto-pass for T2–T5. Exceptions still stop (HALT, Pivot, FATAL_FAIL, a tripwire beyond the new limit, and the merge to `dev`).

### T2 — `decisionRequired` in the view

| Field | Value |
|---|---|
| Status | **PASS** |
| Date | 2026-12-14 |
| Attempts | 1 |
| Requirements | LRM-R-4, LRM-R-1 "Not offered" (view), LRM-NFR-3, LRM-NFR-4 |
| Skills / effort | nestjs-feature, nestjs-testing · medium |

**Attempt 1**
- Files changed (server/): `src/assessment/assessment-view.ts`, `src/assessment/models/assessment.model.ts`, `src/assessment/assessment.controller.ts`, `src/assessment/assessment-view.spec.ts`, `test/assessment-round-two-view.e2e-spec.ts`.
- Implementation: `decisionRequired = choices.length > 0 && role !== TPB && role !== PPU && isDecisionRequired(head.state)`; own comments untouched.
- Red run (new tests, old code): 12 failed — `AssertionError: expected undefined to be false // Object.is equality` ×6, `expected undefined to be true` ×1, `expected [ { commentId: 11, …(10) } ] to deeply equal [ { commentId: 11, …(11) } ]`.
- Falsifiers: `decisionRequired = decidable` → 4 failed (`expected true to be false` on accepted / accepted_with_comment core and TPB rows; 4th uncaptured, likely PPU). `isDecisionRequired(state) || choices.length > 0` → 6 failed. Literal "true for every role" not run; Reviewer: the decidable-only variant implies it (TPB row asserts decidable true / required false).
- Implementer verification: lint 0 errors; build green; unit 5288 passed / 7 failed (known); e2e 54 / 1641 passed (OpenAPI e2e includes the key); NFR-1 statement-count e2e unchanged.
- Evidence re-run (Leader inline): **VERIFIED** — build 0; unit 5288 passed / 7 failed (`ai-contract.spec.ts` ×1, `no-qa-tokens.spec.ts` ×5, `schema.spec.ts` node:sqlite ×1 — unchanged set); e2e 54 / 1641; lint 0 errors.
- Reviewer: **PASS** — conforms to LRM-R-4 table and both AND IT MUST, NFR-3, NFR-4, front-contract item 1.
- runtime events: none.

spawns: implementer not reported by host (33 tool calls, ~112k tokens, 331 s), ended complete; reviewer not reported by host, ended complete.

**ADVISORY (4R, not gating)**
- Readability: the `decisionRequired` model description says "must be decided before the Lead can finish"; Finish is field-level (design § 7.1, JD-3) — what a required comment blocks is validation. Not in any task's scope; reported to Santi.
- Reliability: no unit row pins "disagreed, non-core, scope `all` → `decisionRequired: true`" (design § 7.1 row 2; covered by code).
- Risk: keep the 7 known unit failures named (done above).

**Running totals:** tasks 2 / 5 · LOC ≈ +587 (≈50 prod) vs ~900 raised tripwire · review rounds 2 / 6.

### T3 — Programs can no longer send *Request clarification*

| Field | Value |
|---|---|
| Status | **PASS** |
| Date | 2026-12-14 |
| Attempts | 1 |
| Requirements | LRM-R-5 |
| Skills / effort | nestjs-feature, nestjs-testing · medium |

**Attempt 1**
- Files changed (server/): `src/assessment/sp-view/dto/sp-response.body.ts`, `src/assessment/sp-view/sp-view.controller.ts`, `test/sp-respond.e2e-spec.ts`.
- Implementation: local `sendableKinds` (accept, accept_with_comment, disagree) in `@IsIn`; OpenAPI enum / descriptions updated; schema enum, `STATE_OF_KIND`, `programSideState`, thread builder, CSV, clarification-answer route untouched; no migration.
- Red run (new cases, old DTO): `Error: expected 400 "Bad Request", got 200 "OK"` ×2 with a valid body — `Tests 2 failed | 26 passed (28)`.
- Falsifier: `request_clarification` re-added to `sendableKinds` → same 2 reds; restored → 28 / 28.
- Implementer verification: lint 0; build 0; e2e 54 / 1643; unit 5288 / 7 known failures.
- Evidence re-run (Leader inline): **VERIFIED** — build 0; unit 5288 passed / 7 failed (known Windows set); e2e 54 / 1643; lint 0 errors.
- Reviewer: **PASS** — R-5 both scenarios incl. BUT; reversion challenge items (1)–(3) hold; P-7, P-14 hold.
- runtime events: none.

spawns: implementer not reported by host (24 tool calls, ~106k tokens, 264 s), ended complete; reviewer not reported by host, ended complete.

**Consumers:** `sp-respond.e2e-spec.ts` route senders (67, 129–130, 299, 334, 397, 499) converted to 400 checks or store planting (`plantClarification`). Others unchanged and green.

**ADVISORY (4R, not gating)**
- Reliability: `expect(res.text).toContain('kind')` is loose; match `/kind must be one of/` in the validation messages.
- Readability: `kind!: SpResponseKind` still types `request_clarification`; a `SendableSpResponseKind` from `as const` would align type and rule.
- Readability: `plantClarification` writes the in-memory row shape directly; switch to a seeding helper if one appears.

**Running totals:** tasks 3 / 5 · LOC ≈ +670 (≈55 prod) vs ~900 tripwire · review rounds 3 / 6.

### T4 — Optional comment on *Agree with the program* (option A)

| Field | Value |
|---|---|
| Status | **PASS** |
| Date | 2026-12-14 |
| Attempts | 1 |
| Requirements | LRM-R-6 (Real database → T5 walk) |
| Skills / effort | nestjs-data, nestjs-feature, nestjs-testing · high |

**Attempt 1**
- Files changed (server/): `src/assessment/dto/decide-comment.body.ts`, `src/assessment/dto/decide-comment.body.spec.ts` (new), `src/assessment/assessment.store.ts`, `src/assessment/assessment.write-store.spec.ts`, `src/assessment/assessment.store.spec.ts`, `src/assessment/assessment.store-tpb.spec.ts`, `src/assessment/assessment.store-ppu.spec.ts`, `src/assessment/comments-export/comments-export.store.ts`, `src/assessment/comments-export/comments-export.store.spec.ts`, `test/assessment-round-two-decisions.e2e-spec.ts`.
- Implementation: DTO turns empty-after-trim into null for `agree_program` only; `ppu_done` `''` still 400; write seam `''` for `agree_program` + null in `buildUpsertDecision` (ON DUPLICATE `values(body)` carries it); `nullIfEmpty` → `nullif(col, '')` at the 5 store selects and 2 export selects. In-memory store unchanged; no migration.
- Red run (old DTO / store, new tests): e2e `AssertionError: expected 400 to be 200 // Object.is equality` ×4 (agree omitted / null / `''` / blank); DTO spec 4 failed (blank: `{ fields: ['body'], body: '' }` vs `{ fields: [], body: null }`); store specs 6 failed (`expected 'select ...' to contain 'nullif(...)'` ×5 + `''` insert param).
- Falsifiers: empty→absent also for `ppu_done` → 2 failed `expected [] to deeply equal [ 'body' ]`; write seam off → 1 failed (params equality); `tpbDecisionBody` NULLIF removed → 2 failed `to contain 'nullif(\`tpb_decision\`.\`body\`, '')'`.
- Implementer verification: lint 0 errors; build green; unit 5312 / 7 known; e2e 54 / 1648.
- Not Done / Assumptions (verbatim, no owed item, no blocker): "`assessment-round-two-tpb.e2e-spec.ts:266` (TPB blank body stays 400) still passes. I did not change the DTO class doc comment above `DecideCommentBody`. `nullIfEmpty` is duplicated as a 3-line local helper in the two store files, to avoid coupling the export store to the assessment store. Please confirm P-9 … on qatest during the walk." → P-9 is T5's by design.
- Evidence re-run (Leader inline): **VERIFIED** — build 0; unit 5312 passed / 7 failed (known Windows set); e2e 54 / 1648; lint 0 errors.
- Reviewer: **PASS** — read seam complete (7 selects, re-searched), write seam only for agree, DTO matches § 7.4 cell by cell, no other body comparison breaks; P-9 left to T5 as designed.
- runtime events: none.

spawns: implementer not reported by host (45 tool calls, ~122k tokens, 468 s), ended partial (assumptions only); reviewer not reported by host, ended complete.

**ADVISORY (4R, not gating)**
- Risk: on the T5 walk also re-decide an existing agree with an empty comment (duplicate-key update path on MySQL).
- Readability: `decide-comment.body.ts` OpenAPI `minLength: 1` and the class doc comment ("1 to 2,000") are stale for an empty agree. Reported to Santi (not in any task's scope).
- Readability: `nullIfEmpty` defined twice.
- Reliability: `OPTIONAL_BODY_DECISIONS` typed `readonly string[]`.

**Running totals:** tasks 4 / 5 · LOC measured (server/, since spec commit 9a099f3c): +557 / −53 committed + 179 / −15 uncommitted + new DTO spec 119 = +855 / −68 (≈95 prod) vs ~900 raised tripwire — at the limit; T5 adds docs only (no server code) · review rounds 4 / 6.

### T5 — Docs, contract and the qatest walk — docs part

| Field | Value |
|---|---|
| Status | **docs PASS · walk pending** (task stays `[~]` until the dev merge and the qatest walk; P-9 open) |
| Date | 2026-12-14 |
| Attempts | 2 (docs) |
| Requirements | LRM-NFR-3; NFR-5 and P-9 pending the walk |
| Skills / effort | cognitive-doc-design · medium → high on rework |

**Attempt 1**
- Files changed: `docs/specs/changes/lead-review-mg-feedback/front-contract.md`, `docs/specs/escalation/round-2/front-contract.md`, `docs/qa-context.md`, `docs/ideas.md`.
- Leader check: VERIFIED — only these 4 files; `grep lead-review-mg-feedback` hits qa-context ×2, round-2 contract ×1, ideas ×1.
- Reviewer: **FAIL** — issue 1 (verbatim summary): the new front-contract sentence said TPB / PPU items have `decidable: false` and `choices: []`; in code (`assessment-view.ts:585-600`) TPB / PPU keep their own decidable choices and only `decisionRequired` is forced false (`:659-660`). Violated LRM-R-4 AND IT MUST and LRM-NFR-3. Remediation: split the sentence so the "where" clause covers only the ADMIN read view.

**Attempt 2** (rework, effort high)
- Files changed: `docs/specs/changes/lead-review-mg-feedback/front-contract.md` (sentence split), `docs/specs/escalation/round-2/front-contract.md` (§ 3.1 note now says "on a core field" — advisory accuracy fix in a file already in scope).
- Leader check: VERIFIED — same 4 files.
- Reviewer: **PASS** — both sentences match `assessment-view.ts:585-600, 657-661` and `round-two-rules.ts:168, 174-176`.
- runtime events: none.

spawns: implementer (1 + resume) not reported by host, ended complete; reviewer (1 + resume) not reported by host, ended complete.

**Decisions made:** qa-context "Escalated" glossary entry and the export bullet corrected in the same change (CLAUDE.md § 5: a stale fact is corrected in the same change) — Reviewer: in scope.

**ADVISORY:** front-contract item 5 "`body: null` on save" on real MySQL is pending P-9 (walk step 3) — **not verified yet**.

**Running totals:** tasks 4 / 5 done (+ T5 docs) · server LOC +855 / −68 (unchanged by T5) · review rounds 6 / 6 (incl. 1 FAIL).

**Remaining for T5:** merge `feat/lead-review-mg-feedback` → `dev` (asks Santi first), qatest deploy, walk steps 1–4 (+ re-decide an existing agree with an empty comment — T4 advisory).

### T5 — qatest walk (dev 279d1697, merged by Yeck; QA Test, 2026-12-14)

| Step | Result | Evidence |
|---|---|---|
| 1 Accepted core comment offers only Escalate; not counted as "to decide" | ✅ | 10214 (timeline 58), Result level: "Mariagiulia Mariani · Program · Accepted", "Not changed since round 1", only "Escalate to TPB", no "to decide" counter (Santi as the real Lead + Leader in Chrome) |
| 2 Validate an accepted-only field without deciding | not run | 10214's only open core field; validating it would end the review Quality Assessed and consume the case |
| 3 P-9 empty Agree (+ re-decide) on MySQL | **not run — open** | No round-2 result with a disagreed comment on qatest (timeline 58: only 10214, accepted; timeline 52: 10199 already Quality Assessed) |
| 4 Escalate accepted → Finish → Pending for TPB review | ✅ | Lead escalated ("accepted but not changed"); Finish bar read "3 fields reviewed, 1 escalated to the TPB … Pending for TPB review"; after confirm: "Assessment finished: Pending for TPB review", "Finished by Assessor MC on 14 Dec 2026" |
| 4b TPB sees the escalated comment | not run | No TPB assigned on timeline 58 |
| 5 Program view: no Request clarification | not run in browser | Covered by T3 e2e; to glance with an SP account |

T5 stays `[~]`: P-9 open (needs a round-2 result with a disagreed core comment), 4b and 5 optional.

### T5 — qatest walk, P-9 (2026-12-14, later)

- Setup: Santi answered **Disagree** on 8634 (SP03 × Innovation development, *Result level*, core) and resubmitted the group's returned results in prtest; the group was moved early to round 2 (timeline 58).
- As the real Lead on 8634: the disagreed comment offered **Agree with the program** and **Escalate to TPB** ✅.
- **P-9 ✅ (settled):** *Agree with the program* saved **without** a comment and **with** a comment on qatest MySQL, no error (Santi, 2026-12-14). Option A (`''` under `chk_comment_decisions_body`) holds; no migration needed.
- Step 5 ✅ (earlier screenshot): the SP form shows only Accept / Disagree; Accept note optional.
- Not run (optional): TPB view of 10214's escalated comment (no TPB assigned on timeline 58).

T5 closed: docs PASS (attempt 2) + walk; P-9 verified.

## Summary

All five tasks done. Back end: T1 escalate accepted core comments (optional), T2 `decisionRequired`, T3 refuse new `request_clarification`, T4 optional Agree comment (`''` + `NULLIF`, no migration), T5 docs + qatest walk. Reviewer PASS on every task (T5 docs on attempt 2). Server ≈ +855 / −68 (≈95 prod). On dev `279d1697` (merged by Yeck). Next: staging (`merge --no-ff`, Yeck's OK), then the `staging → main` PR (Santi / Cris) before the step 2 → 3 move on 2026-12-16 night.

Follow-ups recorded (not in scope): OpenAPI `minLength: 1` / class doc on `DecideCommentBody` stale for an empty Agree; `decisionRequired` model description says "before the Lead can finish" (it blocks validation); duplicated `nullIfEmpty`; JD-4 sibling rule to review with MG (`docs/ideas.md`).
