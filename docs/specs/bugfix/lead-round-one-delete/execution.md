# Lead deletes other assessors' comments in round 1 — Execution Log

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | docs/specs/bugfix/lead-round-one-delete |
| Branch | `fix/lead-assessor-round-one` |
| Approval Mode | gated |
| Started | 2026-12-02 (Santi) |
| Leader | Claude Opus 5.5 (session) · Implementer / Reviewer via `.claude/agents/akili-*` wrappers |
| Environment notes | Local Node v26.13.1 (infra contract says 22.x). `pnpm` not on PATH: every `pnpm` command runs as `npx --no-install pnpm` (10.6.5). Unit and e2e suites need no database (`server/vitest.config.e2e.ts` uses dummy env; pools connect lazily) |

## 2. Task Execution History

### T-0: Port the server part of F-036 (Yeck's Lead round-1 access) — PASS

- **Date:** 2026-12-02
- **Attempts:** 1
- **Skills / effort:** nestjs-testing (as listed) · medium (a verbatim port)
- **P-13 re-run (Leader and Implementer):** `git merge-base origin/staging origin/fix/roles-lead-assessor-assesses` → `00437498dfdb70dc9acb6bd48ab53dc6b488c52c`; `git log --oneline 0043749..origin/staging` → empty; `git diff --name-only 0043749 origin/staging -- server` → empty; `git diff --stat 0043749 0dc7415 -- server` → `18 files changed, 501 insertions(+), 61 deletions(-)`. Premise holds.
- **Red run (Implementer, only `server/src/assessment/scope-lead-assessor.spec.ts` checked out from `0dc7415` on the base):** 6 failed, 4 passed; the spec compiled and imported. Failures, verbatim:
  - `TypeError: roleCovers is not a function`
  - `AssertionError: expected [ [ 'LEAD_ASSESSOR', 2, …(2) ] ] to deeply equal [ [ 'ASSESSOR', 1, …(2) ], …(1) ]` (no round-1 row)
  - `AssertionError: expected false to be true // Object.is equality` (list/write round-1 membership)
  - `AssertionError: expected [] to deeply equal [ 'ASSESSOR' ]`
  - `AssertionError: expected [ [ 'ASSESSOR', …(1) ], …(1) ] to deeply equal [ [ 'ASSESSOR', [ …(2) ] ], …(1) ]`
  - `AssertionError: expected [ [ 'LEAD_ASSESSOR', …(1) ] ] to deeply equal [ [ 'ASSESSOR', …(1) ], …(1) ]`
- **Files changed (18, `git checkout 0dc7415 -- <paths>`, no edit on top):**
  - `server/src/admin-config/timelines/{timeline-view.spec.ts, timeline-view.ts, timelines.service.spec.ts, timelines.service.ts}`
  - `server/src/assessment/{assessment.service.ts, models/worklist.model.ts, quick-comments.service.spec.ts, quick-comments.service.ts, scope-effective-role.spec.ts, scope-lead-assessor.spec.ts (new), scope.spec.ts, scope.ts, worklist.service.spec.ts, worklist.service.ts}`
  - `server/src/users/permissions.ts`
  - `server/test/{admin-config-timelines, assessment-round-two-scope, assessment-worklist}.e2e-spec.ts`
- **Verification (Implementer):** `pnpm lint` pass · `pnpm build` pass · `pnpm test --reporter=dot` → `Test Files 2 failed | 135 passed | 1 skipped (138)`, `Tests 6 failed | 4533 passed | 6 skipped (4545)` · `pnpm test:e2e --reporter=dot` → `Test Files 48 passed (48)`, `Tests 1407 passed (1407)`. Working-tree diff checks: `git diff --stat 0dc7415 -- server` empty; `git status --porcelain` = the 18 paths only (17 M, 1 A); `git diff --name-only origin/staging -- client` empty.
- **Evidence re-run (Leader-inline, non-author):** same four commands → identical counts (lint, build pass; unit 6 failed / 4533 passed; e2e 1407 passed). **VERIFIED.**
- **The 6 unit failures — pre-existing Windows checkout artifacts, outside the port:**
  - `src/auth/no-qa-tokens.spec.ts` (5 tests: `scans the real source tree…`, `signs no token in server/src`, `reads secrets only in their config file…`, `reads CLARISA_API_KEY only in config/catalogs.config.ts…`, `reads SP_ACCESS_API_KEY only in config/sp-access.config.ts…`): the tree scan returns `admin-config\\admin-config.clock.ts` style keys (`relative()` uses `\` on Windows) while the test expects `/` paths.
  - `src/ai-suggestions/ai-contract.spec.ts` (1 test, `every copied file matches the manifest of the synced worker commit`): `production.json` on disk hashes `d333d7a0…`; the committed blob (`git show HEAD:server/src/ai-suggestions/contract/production.json | sha256sum`) hashes `1c052cc4…`, the manifest value — a local checkout conversion (`core.autocrlf=true`), not a content change.
  - Neither spec file nor `src/ai-suggestions/contract/` differs from `0043749` (`git diff --name-only 0043749 -- <paths>` → 0 files), and none is among the 18. They are expected to be green on Linux/CI. T-1…T-3 inherit this same count of 6; any other failure is theirs.
- **Reviewer (checklist):** `STATUS: PASS` — verbatim port: both diffs empty against `0dc7415`, exactly the 18 paths, no client path, `role-assignments.repository.ts` untouched (FR-5 no-overlap kept); `roleCovers` is one-way (`permissions.ts:95-106`, Lead implies Assessor, never back). Red run accepted: 5 of 6 failures are the behavioural assertion; the `TypeError` is the missing export on the base. The 6 unit failures accepted as environment artifacts, provided they are recorded here (done).
- **ADVISORY (4R, not gating):**
  - RELIABILITY: "Full server suite green" is not literal on this Windows machine; failures recorded above with cause; confirm green in CI/Linux.
  - RISK: re-run both diff checks against `HEAD` after the commit (done below).
- **Post-commit diff checks (HEAD form, per Verification):** after commit `f132b66`, `git diff --stat 0dc7415 HEAD -- server` → empty and `git diff --name-only origin/staging HEAD -- client` → empty.
- **Falsifiers:** not observed (the brief made them optional); completeness is proven by the empty `git diff --stat 0dc7415 -- server` (the task's Disqualifier).
- **Requirements covered:** FR-5 (worklist, step in force, writable view with `reviewerRole = 'ASSESSOR'`; no Lead power for an Assessor; no-overlap rule kept) via Yeck's ported tests.
- **Decisions made:** none beyond the brief. The Done-when's "full server suite green" is read as "green except the 6 pre-existing Windows artifacts", accepted by the Reviewer.
- **spawns:** implementer 8 calls, 79255 tokens, ended complete (reported with `Not Done / Assumptions` only on the 6 environment failures — no owed item, closed by the baseline check above); reviewer 10 calls, 51346 tokens, ended complete.
- **Running totals (budget: 4 tasks, ~310 LOC written + ~560 ported, 5 review rounds):** tasks 1/4 · LOC written 0, ported 501+/61− · review rounds 1/5. Within budget.
- **Gate:** gated mode — stopping for the user before T-1.

### T-1: Add `leadsType` to the scope rules — PASS (attempt 2)

- **Date:** 2026-12-02
- **Attempts:** 2 (1 Reviewer FAIL, out-of-scope whitespace edit)
- **Skills / effort:** nestjs-feature, nestjs-testing, tdd (as listed) · attempt 1 medium, attempt 2 high (effort bump per FAIL)
- **Approval:** user asked to run to the end ("continua hasta que termines", 2026-12-02) — routine gates pass; exceptions still stop.
- **Pre-check:** `git grep -n "leadsType" -- server` → empty before the task.
- **Red run (stub returning `false`):** 5 failed | 1 passed — `AssertionError: expected false to be true // Object.is equality` on case 1 ("a Lead of T leads a round-1 result of type T …"), and on the P-3, excluded-program, Admin-acting and `*` cases; "plain Assessor of T → false" passes (correct for a stub).
- **Falsifier 1 (`rowCovers(row, facts)` for the Lead row):** case 1 red `expected false to be true`; also P-3, excluded, `*` — 4 failed | 2 passed. Restored.
- **Falsifier 2 (type read from the round-1 `ASSESSOR` row):** P-3 case red `expected true to be false` (X reads `true`); plain Assessor also red — 2 failed | 4 passed. Restored.
- **Attempt 1:**
  - Files: `server/src/assessment/scope.ts` (+`leadsType`), `server/src/assessment/scope-lead-assessor.spec.ts` (+`describe('leadsType')`, 6 cases, `RoleCode` import).
  - Verification: lint clean · build OK · unit `6 failed | 4539 passed | 6 skipped (4551)` (= the 6 T-0 baseline artifacts) · Leader re-run identical, `scope-lead-assessor.spec.ts` 16/16 — VERIFIED.
  - Reviewer: `STATUS: FAIL` — (1) Discovered Issue: the diff changes `const REVIEWED_STATUSES: readonly TimelineResultStatus[]` to `const REVIEWED_STATUSES:readonly TimelineResultStatus[]` (`scope.ts:261`), unrelated to `leadsType`. Violated Rule: tasks.md § T-1 *Scope* ("one exported pure function `leadsType(access, facts)`"); reviewer checklist *Stability & Integrity*. Remediation: restore the space so the `scope.ts` diff holds only the `leadsType` block; re-run lint and build. Logic, fixtures (Disqualifier: rows from `resolveAccess`), red run and both falsifiers accepted.
- **Attempt 2:**
  - Files: `server/src/assessment/scope.ts` (space restored). `git diff -U0` → one hunk `@@ -236,0 +237,24 @@`, 0 lines removed.
  - Verification: lint exit 0 · build OK · unit `6 failed | 4539 passed | 6 skipped (4551)`. Leader re-run (non-author): identical — **VERIFIED**.
  - Reviewer (same reviewer context, resumed): `STATUS: PASS` — the blocker is fixed; `leadsType` unchanged; § 7.1, DD-1, P-3, P-10, P-11 hold.
- **ADVISORY (4R, not gating):**
  - RISK: an Admin acting as `LEAD_ASSESSOR` gets `false` from `leadsType` — as § 7.1 is written (only a `byAdmin` `ASSESSOR` row counts, FR-2). Not a gap for T-2's refusal order.
  - RELIABILITY: no case covers `programs.mode === 'in'` (non-empty `programScope`).
  - READABILITY: the type/program check copies `rowCovers` (`scope.ts:229-234`); a shared private helper is a candidate for a later spec.
- **Requirements covered:** FR-1 (Lead of type T; type not led), FR-2 (Admin acting), NFR-1 (plain Assessor → false).
- **Decisions made:** none.
- **spawns:** implementer 19 calls, 113700 tokens, ended complete; reviewer 8 calls, 41324 tokens, ended complete (FAIL); implementer 5 calls, 68741 tokens, ended complete; reviewer (resumed) not reported by host, ended complete (PASS).
- **Running totals (budget: 4 tasks, ~310 LOC written, 5 review rounds):** tasks 2/4 · LOC written 93 (24 prod + 69 tests) · review rounds 3/5. Within budget.

### T-2: Allow the round-1 delete (regression test first) — PASS (attempt 3; paused once for a spec tension)

- **Date:** 2026-12-02 · **Attempts:** 1 (no Reviewer yet) · **Skills / effort:** nestjs-feature, nestjs-testing, tdd · high (scope rule + NFR-1 leak path)
- **Files (uncommitted, kept in the tree):** `server/src/assessment/assessment.service.ts` (`deleteAt` round-1 branch, checks 3/6/7/8, `actorRole`), `assessment.controller.ts` (route description), `server/src/assessment/AGENTS.md` (Delete row), `assessment-delete.service.spec.ts` (+round-1 `describe`, 2 tests), new `server/test/assessment-round-one-delete.e2e-spec.ts` (12 tests at T-2 close; final count after attempt 3: 14 tests).
- **Disqualifier pre-check:** the Lead's view → 200, `writable: true`, `header.reviewerRole: 'ASSESSOR'`, the non-core field thread = `[7001]`; step-closed case uses a clock after step 1 closes.
- **Red run (base code):** `AssertionError: {"status":404,"code":"ASSESSMENT_NOT_FOUND","message":"This result is not available to you in this timeline."}: expected 404 to be 200` (text re-captured under falsifier (a), which restores the same refusal).
- **Falsifiers:** (a) 8/12 red, the 404 above · (b) only "plain Assessor, step closed" red, `expected 409 to be 404` · (c) regression red, `"actorRole": "ASSESSOR"` vs `"LEAD_ASSESSOR"` · (d) 12/12 stay green — the end check is guarded by `comment.assessmentId === membership.previousAssessmentId`, never true in round 1.
- **Verification (Implementer):** lint, build clean · unit 7 failed / 4540 passed (6 baseline + 1) · e2e 1 failed / 1418 passed (new file 12/12).

## Pivot Record: T-2

- **Evidence (spec tension, two approved clauses):** FR-4 ("the existing round-2 delete tests … pass unchanged") vs design § 7.2 check 3 (a Lead of the type passes the `refuse` callback on a round-1 membership). Two existing round-2 tests send the Lead's delete to a **round-1** membership of a type the Lead leads, ended (`returned`), and expect 404 — the F-036 behavior "refuse every round-1 membership" that this bug reverses:
  - `server/src/assessment/assessment-delete.service.spec.ts` (~`:470`), sub-cases `noMembership` and `otherType`;
  - `server/test/assessment-round-two-delete.e2e-spec.ts`, "…comment outside the result types of the Lead is the same 404 body…" → now `expected 409 to be 404` (409 `ASSESSMENT_STEP_CLOSED`, check 4). In the `otherType` fixtures only the round-2 row was retyped, so the round-1 row stays in the Lead's type.
- **Not an NFR-1 leak:** the 409 reaches only a Lead of that type (in scope); a non-Lead still gets 404 (falsifier (b) proves it).
- **Options:** A) amend FR-4 to "round-2 behavior unchanged; round-2 test cases whose fixture reaches a round-1 membership of a led type are updated" — fix those fixtures so the type is really outside the Lead (retype the round-1 row too; assertion stays 404) and `noMembership` expects 409 `ASSESSMENT_STEP_CLOSED`. B) refuse an ended round-1 membership with 404 in the callback — contradicts § 6 / check 7 (`ASSESSMENT_FINISHED`) and T-3 row 4. Leader recommends A.
- **Status:** T-2 `[~]`; awaiting the user's decision before any rework.
- **User decision (Santi, 2026-12-02):** option A — "Ajustar FR-4". Execute-time spec edits (meaning of FR-4 narrowed, approved by the user): `requirements.md` FR-4 body + *Round-2 regression* THEN; `design.md` § 10 *Reversion challenge*; `tasks.md` T-2 Tests (Round 2) and Done-when. Correction sweep: `grep -n unchanged` over the spec folder — the remaining hits describe round-2 code paths, not the tests, and stay. T-2 resumes as attempt 2 (the attempt-1 consumer failures count as an implementer-reported verification failure).
- **Attempt 2 (after the user's FR-4 decision):** files `assessment-delete.service.spec.ts` (`otherType` retypes the round-1 row too, still 404; `noMembership` → 409 `ASSESSMENT_STEP_CLOSED`, observed, check 4 before check 7), `server/test/assessment-round-two-delete.e2e-spec.ts` (+6/−2, the "outside the result types of the Lead" case retypes both memberships, assertions untouched). Production code unchanged. Verification: lint 0, build 0, unit `6 failed | 4541 passed` (baseline), e2e `49 files / 1419 passed`; Leader re-run identical — VERIFIED.
  - Reviewer A (conformance + risk/security): `STATUS: FAIL` — **Discovered Issue:** no test shows the deleted comment "leaves … the program view"; the real risk is after the round-1 end, when comments become visible to the program; testable. **Violated Rule:** `requirements.md` FR-1 *Delete* "AND C leaves R's thread, counts and the program view"; `tasks.md` T-2 Tests "the comment is gone from the view thread and from the program view". **Remediation:** control comment + delete 7001 + make both visible (real end path or `visibleToProgramAt`) + GET the SP view, assert control present and 7001 absent. Otherwise no NFR-1 leak; checks 1–11 in order; DD-2/DD-3/DD-4/P-11 hold; FR-4 edits match the amendment.
  - Reviewer B (test reliability): `STATUS: FAIL` — (1) **Discovered Issue:** the e2e "NFR-1 a result type the caller does not lead is 404" gets its 404 from the scope miss in `resolveWrite` (the Lead is on timeline 1 only as `LEAD_ASSESSOR`; `scope.ts:118-127`), not from `leadsType`; it cannot fail on the FR-1 "type not led" rule. **Violated Rule:** T-2 *Disqualifier*; FR-1 *Refusals* "type not led → 404". **Remediation:** P-3 setup (also on timeline 1 as `ASSESSOR`, KP Assessor grant), pre-check the view 200 + writable + lists 7001, expect the identical 404; falsify by making `leadsType` ignore the type. (2) Same program-view gap as Reviewer A.
- **Attempt 3 (final; tests only; effort ceiling: held xhigh):**
  - Files: `server/test/assessment-round-one-delete.e2e-spec.ts` (+ "FR-1 Delete: when the round-1 end releases the comments, the program view and its counts show the live comment and never the deleted one": control 7005, real end path — PUT validations, POST finish → `returned`, `markCommentsVisible`; SP view thread `[7005]`, counts `{comments:1, answered:0}` on detail and list; re-read after stamping `visibleToProgramAt` on 7001. + `describe('a Lead of another result type')`, step open and step closed: caller is Assessor of policy change and Lead of KP, on timeline 1 in both roles; pre-check view 200 / writable / `ASSESSOR` / lists 7010; 404 = unknown-comment body; nothing written). `assessment-delete.service.spec.ts` (+ "BUT a Lead of another type … 404 with step 1 open and closed"). Production code and round-2 tests byte-identical to attempt 2 (Leader diff check).
  - Falsifiers: delete skipped → `AssertionError: expected [ 7001, 7005 ] to deeply equal [ 7005 ]` (:170) · in-memory SP reader not excluding deleted → same at :186 · `leadsType` `typeCovered` forced `true` → open `expected 200 to be 404`, closed `expected 409 to be 404`, unit red · callback replaced by `() => undefined` → closed-step and "plain Assessor, step closed" red `expected 409 to be 404`. All restored (`scope.ts` diff empty; service byte-identical).
  - Verification (Implementer): lint 0, build ok, unit `6 failed | 4542 passed | 6 skipped` (baseline), e2e `49 / 1421 passed`.
  - Evidence re-run (Leader): lint, build ok; unit identical. e2e run 1 → `1 failed | 1420 passed`; the failure is in `test/ingestion-ai-jobs.e2e-spec.ts` ("sends one job per pending result and eligible field, over two lots…"), a file this spec never touched (`git diff --name-only 0043749 -- src/ingestion test/ingestion-ai-jobs.e2e-spec.ts` → empty); alone 3/3 green; full e2e run 2 → `49 files / 1421 passed`. Classed as a load-dependent flake, not a MISMATCH on T-2's evidence. **VERIFIED.**
  - Reviewer A (resumed): `STATUS: PASS` — program view and counts covered through the real end path; DD-2 now pinned for both non-Lead actors; FR-4 hunks match the amendment.
  - Reviewer B (resumed): `STATUS: PASS` — both issues fixed; the 404 can only come from the type check; FR-1 "counts" also covered.
- **ADVISORY (4R, not gating):** RISK: the e2e SP reader is the in-memory fake; the real Drizzle exclusion `deleted_at IS NULL` is covered by `server/src/assessment/sp-view/sp-view.store.spec.ts:54`. RISK: an Admin without the header holding only Assessor grants gets 409 `ASSESSMENT_STEP_CLOSED` on a closed step before check 6's 404 (no leak, Admins see every scope; unpinned order). READABILITY: the controller description mixes round 1 into the step-3 sentence; the "Lead of another type" fixtures are written twice (unit user 30, e2e `sub-policy`). RELIABILITY: falsifier (d) is structurally unreachable in round 1 (end check guarded by `previousAssessmentId`). RELIABILITY: `ingestion-ai-jobs` e2e is flaky under full-suite load.
- **Final status:** PASS (attempt 3).
- **Requirements covered:** FR-1 (delete, event `LEAD_ASSESSOR`, audit, no validation change and no end, every refusal, plain Assessor 404, program view and counts), FR-2 (Admin acting 200 `ASSESSOR`; without the header 403), FR-4 (as amended), NFR-1 (plain Assessor and Lead of another type, step open and closed), NFR-2 (second delete 409).
- **Decisions made:** the FR-4 amendment (above, Santi). Skills as listed (nestjs-feature, nestjs-testing, tdd).
- **spawns:** implementer 61 calls, 194735 tokens, ended partial (consumer tension) · implementer 25 calls, 105808 tokens, ended complete · reviewer A 9 calls, 67232 tokens, ended complete (FAIL) · reviewer B 24 calls, 77122 tokens, ended complete (FAIL) · implementer 68 calls, 193896 tokens, ended complete · reviewer B resumed 2 calls, 90788 tokens, PASS · reviewer A resumed 4 calls, 75388 tokens, PASS.
- **Running totals vs budget (design § 12):** tasks 3/4 · prod LOC 62 (T-1 24, T-2 38+/12−) vs ~50 · test LOC 682 (T-1 69, T-2 613) vs ~260 · Reviewer verdicts 7 (T-0 1, T-1 2, T-2 4) vs 5. **Budget tripwire exceeded.**

## Budget Tripwire: after T-2

- **Delta:** test LOC 682 vs ~260 (×2.6). Reviewer verdicts 7 vs 5, and T-3 adds at least 1. Prod LOC 62 vs ~50.
- **Cause:** T-2 carries the whole FR-1/FR-2/NFR-1 refusal matrix as e2e cases (415 lines), plus the program-view release path the Reviewers required. The FR-4 spec tension cost one attempt, T-1 had one whitespace FAIL, and T-2 ran two parallel lens Reviewers (security surface). This is the same pattern as Active Lesson KZ-auth--user-management--core-2 (a test budget sized from a ratio, not from the gates).
- **Stop:** "No mandate widens pre-approval: an owner brief that says "never stop" or "treat every gate as approved" pre-approves routine gates only. The exceptions in `/akili-propose` Step 1 *Approval Mode* (HALT, Pivot, budget tripwire, `FATAL_FAIL`, `PRODUCT_BUG`, destructive actions) still stop, and the stop message quotes this sentence." Not auto-approved; awaiting the user before T-3.
- **User decision (Santi, 2026-12-02):** continue with T-3 ("Seguir con T-3"). The overrun is accepted and recorded; new running budget for T-3: about 1 more review round.

### T-3: Add `header.canDeleteComments` to the view — PASS (attempt 1)

- **Date:** 2026-12-02 · **Attempts:** 1 (+1 continuation) · **Skills / effort:** api-design-principles, nestjs-feature, nestjs-testing (as listed) · medium
- **Files:** `server/src/assessment/assessment.service.ts` (`AssessmentHeader.canDeleteComments`, computed in `open`: `readOnlyReason === null && !facts.ended && (round 1 ? role === ASSESSOR && leadsType(access, facts) : role === LEAD_ASSESSOR)`), `server/src/assessment/models/assessment.model.ts` (OpenAPI property), `server/src/assessment/assessment.service.spec.ts` (`:227` header `toEqual` + the 9-row flag-vs-route table, 11 `it.each` cases, each opening the view and calling the delete on the same fixture), `server/test/assessment-view.e2e-spec.ts` (`:157` `toEqual`), `docs/specs/assessment/step-1-assessment/front-contract.md` (header shape + § 6.3b), `docs/specs/escalation/round-2/front-contract.md` (§ 4.4 pointer). 227 server lines added, 0 removed.
- **Header `toEqual` hits** (`git grep -n -E "header\)?\.toEqual" -- server`): `assessment.service.spec.ts:227`, `assessment-view.e2e-spec.ts:157` updated; `sp-view.e2e-spec.ts:148` is the SP header, out of scope.
- **Red run (row 1, before implementing):** `AssertionError: expected undefined to be true // Object.is equality`; all 11 cases red.
- **Falsifiers:** (1) `!facts.ended` dropped → row 4 red (`- Expected false / + Received true`). (2) Run as `!access.admin && leadsType(...)` → row 8b red (expected `true`, received `false`). The literal `access.admin || (...)` reading is an equivalent mutant: an acting Admin always passes `leadsType` through its `byAdmin` `ASSESSOR` row (`scope.ts:250`), and an Admin without the header is already `admin_read_only`, so no row can kill it. (3) Removing the OpenAPI model key leaves `pnpm build` green: `AssessmentHeaderModel` is not type-linked to `AssessmentHeader`. The spec claim was false → corrected in `tasks.md` § T-3 Falsifier (execute-time edit, factual, 2026-12-02).
- **Continuation (1):** the first report carried a Prettier reflow of an unrelated FR-8 test (`assessment.service.spec.ts` ~`:407`, three `add(...)` lines). The Leader caught it before review and the Implementer restored the lines from HEAD. After that, every hunk in the four TS files is an addition. `continuations: 1 (revert unrelated reflow)`.
- **Verification (Implementer):** lint clean, build green, unit `6 failed | 4553 passed` (baseline), e2e `49 / 1421 passed`. **Evidence re-run (Leader):** identical → **VERIFIED**.
- **Reviewer (checklist; overrides b response shape, consumers):** `STATUS: PASS`. The formula matches § 7.3 term by term and the route's rule (`:2474-2475`). Every FR-3 "false" noun has its own row, and the "BUT" clause is met because every row opens the view and calls the route. The T-2 FR-4 amendment holds, and the Falsifier correction is accurate (`AssessmentHeaderModel` is used only in `models/assessment.model.ts:54,526-527`).
- **ADVISORY (4R, not gating):** RELIABILITY: the view reads `effectiveRow(...).role` while the route reads `decision.row.role`; they agree on rows 1–9, but there is no shared helper. CONTRACT: an Admin without the header who holds Lead grants can delete through the route (§ 7.2) but gets the flag `false` (the view is read-only), a false negative FR-3 allows; candidate one-liner for front-contract § 6.3b.
- **Requirements covered:** FR-3 (flag values in rounds 1 and 2; false otherwise; never true where the route refuses all), FR-4 (round-2 suites unchanged).
- **spawns:** implementer 42 calls, 154901 tokens, ended complete · implementer (continuation) 3 calls, ended complete · reviewer 13 calls, 58004 tokens, ended complete (PASS).
- **Running totals:** tasks 4/4 · prod LOC 84 (T-1 24, T-2 38, T-3 22) vs ~50 · test LOC ~887 vs ~260 · Reviewer verdicts 8 vs 5. The overrun was escalated after T-2 and accepted by the user; T-3 used the one round it was given.

## 3. Summary

| Task | Result | Attempts | Commit |
|---|---|---|---|
| T-0 Port F-036 server part (Yeck) | PASS | 1 | `f132b66` |
| T-1 `leadsType` | PASS | 2 | `df23435` |
| T-2 Round-1 delete | PASS | 3 (one Pivot: FR-4 amended with Santi) | `adb90de` |
| T-3 `header.canDeleteComments` | PASS | 1 (+1 continuation) | e6198e0 |

- **Behavior shipped:** on the result types they lead, a Lead can delete another assessor's comment in round 1 while the round-1 assessment is open and the program has not answered. An Admin acting as `ASSESSOR` can too. Everyone else gets the same 404 as before, step open or closed. The view tells the front with `header.canDeleteComments`.
- **Spec edits during execution:** FR-4 amended (Santi, 2026-12-02: round-2 behavior unchanged; the round-2 test cases whose fixture reached a round-1 membership of a led type were updated), plus the T-3 Falsifier correction (the OpenAPI model is not typed against the header).
- **Known environment noise:** 6 unit failures on this Windows checkout (`no-qa-tokens` ×5 for path separators, `ai-contract` ×1 for the checkout hash), unchanged from `0043749`. `ingestion-ai-jobs` e2e is flaky under full-suite load. Confirm green in CI/Linux.
- **Budget:** exceeded on tests (~887 vs ~260 lines) and Reviewer verdicts (8 vs 5); escalated after T-2 and accepted by the user. A Kaizen input for `/akili-archive`, with the same pattern as KZ-auth--user-management--core-2.
- **Open for the merge:** `fix/lead-assessor-round-one` → `staging-center` with `--no-ff`; `staging-center` → `staging` needs Yeck's OK. The client part of F-036 (Yeck's front) and the front's use of `canDeleteComments` are out of this spec.

## Constitution Impact: T-0, T-3

- **Module reshaped:** `server/src/assessment`. New public response field `header.canDeleteComments` (T-3) and the round-1 delete rule (T-1/T-2). `server/src/assessment/AGENTS.md:72` (Delete row) is already updated, and the front contracts (`assessment/step-1-assessment`, `escalation/round-2` 4.4) too.
- **T-0 (F-036, Yeck's port) changed a public surface not yet in any guide:**
  - A Lead assessor works step 1 as an Assessor: `LEAD_ASSESSOR` implies `ASSESSOR` through `IMPLIED_ROLES` and `roleCovers(held, wanted)` (`server/src/users/permissions.ts`), the one rule the reviewer checks read.
  - The worklist `step` now means the step of the caller's role in force (the one in progress, else the next to open, else the last closed), and there is a new `roleSteps` array with the step of each reviewer role of the caller (`server/src/assessment/models/worklist.model.ts`).
- **Pending for `/akili-archive` (not edited here, shared-file discipline):** whether `server/src/assessment/AGENTS.md`, a `server/src/users` guide and the step-1 front contract need a line for the T-0 surface above.
- **Pending:** CodeGraph re-index.
