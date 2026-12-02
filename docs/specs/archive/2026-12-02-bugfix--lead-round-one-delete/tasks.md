# Lead deletes other assessors' comments in round 1 — Tasks

| Field | Value |
|---|---|
| Spec path | docs/specs/bugfix/lead-round-one-delete |
| Mode | Bug Mode, Lite depth, gated |
| Branch | `fix/lead-assessor-round-one`, from `origin/staging` (`0043749`). Yeck's `fix/roles-lead-assessor-assesses` will not be merged (Yeck, 2026-12-02); T-0 ports its server part |
| Red runs | **Deviation, recorded:** the code T-1…T-3 build on only exists after T-0, so no red could be observed at specify time. Each `Red run` below is the expected red; the owning task must observe it and quote it verbatim in `execution.md` **before** changing production code. It is not the greenfield exception — the target code exists on `0dc7415` |

## Dependency graph

```text
T-0 → T-1 → T-2 → T-3
```

T-0 brings the code every later task edits. T-2 and T-3 both edit `server/src/assessment/assessment.service.ts`, so they are serial.

## T-0: Port the server part of F-036 (Yeck's Lead round-1 access)

- **Status:** [x]
- **Size:** S
- **Depends on:** none
- **Requirements:** FR-5 (*Lead sees and works step 1* — all clauses: worklist, step in force, writable view with `reviewerRole = 'ASSESSOR'`; BUT no Lead power for an Assessor; AND IT MUST keep the no-overlap rule)
- **Design refs:** design.md § 2 item 0, § 4 (T-0 block), DD-6, P-13, P-14
- **Scope:**
  - First step: re-run P-13 (`git merge-base origin/staging origin/fix/roles-lead-assessor-assesses` = `0043749`; `git diff --name-only 0043749 origin/staging -- server` empty). If either changed, stop and report (Pivot).
  - `git checkout 0dc7415 -- server/` limited to the 18 paths of `git diff --name-only 0043749 0dc7415 -- server` — **no** `client/` path, no other server file.
  - One commit, no edits on top: `🔧 fix(assessment): let lead assessors work step 1 as assessors (port of F-036 server part)`, body naming `7317e60`, `0dc7415` and Yeck as author of the code, plus the team attribution lines.
  - Not touched: anything in `client/`; any file outside the 18.
  - Backend route: stack NestJS; implement lead existing design support nestjs-testing
- **Tests:** Yeck's, ported as they are: `scope-lead-assessor.spec.ts` (192 lines), `scope.spec.ts`, `scope-effective-role.spec.ts`, `quick-comments.service.spec.ts`, `worklist.service.spec.ts`, `timelines.service.spec.ts`, `timeline-view.spec.ts`; e2e `admin-config-timelines`, `assessment-round-two-scope`, `assessment-worklist`.
- **Verification:** `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot && pnpm test:e2e --reporter=dot`; then `git diff --stat 0dc7415 HEAD -- server` → empty and `git diff --name-only origin/staging HEAD -- client` → empty.
- **Falsifier:** leave `server/src/users/permissions.ts` out of the port → `pnpm build` red (`roleCovers` not exported) — proves the file list is checked by the build. Leave `scope-lead-assessor.spec.ts` in but `scope.ts` out → the Lead round-1 cases red. The two `git diff` checks go non-empty if any server file is missing or a client file slips in.
- **Red run:** on `origin/staging` before the port, `scope-lead-assessor.spec.ts` does not exist; the regression is shown by copying **only** that spec first and running it → its Lead round-1 cases fail on the assertion (no round-1 row). Quote it in `execution.md`, then port the rest.
- **Disqualifier:** a green suite with a missing file is possible only if the file has no test touching it — the `git diff --stat 0dc7415 HEAD -- server` check (empty) is what proves completeness, not the green suite.
- **Consumers:** P-14 — `client/src/app/core/api/assessment.models.ts:82`, `client/src/app/pages/workspace/overview/overview-live.ts:6,126` read the worklist `step` (meaning changes for a Lead only, as intended; `roleSteps` is additive). No client file is edited here.
- **Review:** checklist — a verbatim port; the Reviewer checks the two diffs and that no line was edited after the checkout
- **Done when:** P-13 re-run quoted; the red run quoted; full server suite green; both `git diff` checks empty; one commit crediting Yeck
- **Skills:** nestjs-testing

## T-1: Add `leadsType` to the scope rules

- **Status:** [x]
- **Size:** S
- **Depends on:** T-0
- **Requirements:** FR-1 (*Delete*: "a Lead of type T"; *Refusals*: "a result type the caller does not lead → 404"), FR-2 (*Admin acting*), NFR-1
- **Design refs:** design.md § 7.1, DD-1, P-3, P-10, P-11
- **Scope:** `server/src/assessment/scope.ts` — one exported pure function `leadsType(access, facts)`. It reads the caller's `LEAD_ASSESSOR` row (types and programs, **round ignored**, not through `rowCovers`) or a `byAdmin` `ASSESSOR` row. Not touched: `resolveAccess`, `WorklistAccess`, `rowCovers`, `effectiveRow`, `writeDecision`.
  - Backend route: stack NestJS; implement lead nestjs-feature support nestjs-testing; test-first lead tdd support nestjs-testing
- **Tests:** `server/src/assessment/scope-lead-assessor.spec.ts`, new `describe('leadsType')`:
  1. Lead of T (grant on T, assigned as Lead), round-1 facts of type T → `true`
  2. Assessor on X and Lead on Y: facts of X → `false`, facts of Y → `true` (P-3 case)
  3. Lead of T, program excluded from the user's scope → `false`
  4. Plain Assessor of T → `false`
  5. Admin acting as `ASSESSOR` (any type) → `true`; Admin with no acting role and no grants → `false`
  6. Lead with a `*` grant → `true` for any type
- **Verification:** `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot`
- **Falsifier:** implement `leadsType` with `rowCovers(row, facts)` → case 1 goes red (the Lead row is round 2, the facts round 1). Read the type from the round-1 `ASSESSOR` row instead → case 2 goes red (`X` reads `true`).
- **Red run:** expected red before the function exists: the spec fails on the import (`leadsType` is not exported). **Not enough as evidence** — after adding a stub that returns `false`, case 1 must fail on the assertion (`expected false to be true`); quote that in `execution.md`.
- **Disqualifier:** fixtures that build `ReviewerRow`s by hand with the wrong round (e.g. a Lead row with `round: 1`) make case 1 pass under the `rowCovers` mutation — rows must come from `resolveAccess` or match its real output (`round: 2` for the Lead row).
- **Consumers:** none (new export; `git grep -n "leadsType" -- server` returns nothing before the task)
- **Review:** checklist — one pure function with a closed case table
- **Done when:** cases 1–6 green; both falsifiers observed red and recorded; `pnpm build` green
- **Skills:** nestjs-feature, nestjs-testing, tdd

## T-2: Allow the round-1 delete (regression test first)

- **Status:** [x]
- **Size:** M
- **Depends on:** T-1
- **Requirements:** FR-1 (*Delete* — all clauses incl. "AND IT MUST record … `LEAD_ASSESSOR`", "BUT it must NOT change any field validation, nor end the assessment"; *Refusals* — every bullet and "AND IT MUST keep the 404 for a plain Assessor"), FR-2 (*Admin acting*, incl. "BUT it must NOT delete without the header" → 403), FR-4, NFR-1, NFR-2
- **Design refs:** design.md § 6, § 7.2 (checks 1–11, actor role, Admin-with-grants note), DD-2, DD-3, DD-4, P-1, P-4, P-5, P-6, P-11
- **Scope:**
  - `server/src/assessment/assessment.service.ts` — `deleteAt`: narrow the `refuse` callback (check 3: `round === 1 && !access.admin && !leadsType(access, membershipFacts(membership))` → 404); round-1 role check (check 6); `membership.ended` / held pending (check 7); round-1 target = held assessment (check 8); keep `assessedOf` (check 9); in the transaction skip the decision drop and the round-2 end check for round 1; comment event `actorRole` per § 7.2. Round-2 branch unchanged.
  - `server/src/assessment/assessment.controller.ts:342` — route description: round 1 for the Lead of the type.
  - `server/src/assessment/AGENTS.md:72` — "Delete (DD-9)" row: add the round-1 rule and this spec.
  - Not touched: `assessment.store.ts` (the conditional `UPDATE` is reused), round-2 tests.
  - Backend route: stack NestJS; implement lead nestjs-feature support nestjs-testing; test-first lead tdd support nestjs-testing
- **Tests:**
  - **Regression (first, red):** `server/test/assessment-round-one-delete.e2e-spec.ts` — Lead of T deletes another assessor's open comment on a **non-core** field of a pending round-1 result → 200, `deletedBy` = Lead.
  - Same file: the comment is gone from the view thread and from the program view; `comment_events` row has `actor_role = 'LEAD_ASSESSOR'`; one `comment_delete` audit row; validations and assessment status unchanged (still `pending`).
  - Refusals: own comment 409 `ASSESSMENT_COMMENT_NOT_DELETABLE`; withdrawn 409; already deleted (second delete) 409 (NFR-2); answered by the program 409; assessment finished 409 `ASSESSMENT_FINISHED`; step 1 closed (Lead) 409 `ASSESSMENT_STEP_CLOSED`; type not led 404; plain Assessor 404 **with step open and with step closed** (NFR-1: never 409); Admin without header 403 `ASSESSMENT_READ_ONLY`; Admin with `X-Acting-Role: ASSESSOR` 200 and `actor_role = 'ASSESSOR'`.
  - `server/src/assessment/assessment-delete.service.spec.ts`: a round-1 `describe` with the Lead allowed case and the plain-Assessor 404 (unit level, no DB).
  - Round 2: existing `assessment-delete.service.spec.ts` (`:285-644`) and `test/assessment-round-two-*.e2e-spec.ts` run unchanged (FR-4), except the round-1-fixture cases FR-4 (amended 2026-12-02) names: `assessment-delete.service.spec.ts` `noMembership` / `otherType` and the `assessment-round-two-delete.e2e-spec.ts` "outside the result types of the Lead" case.
- **Verification:** `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot && pnpm test:e2e --reporter=dot`
- **Falsifier:** (a) drop `!leadsType(…)` from the callback (refuse all of round 1 again) → the regression test red with 404. (b) Remove the callback narrowing entirely (let round 1 through for everyone) → "plain Assessor, step closed" red: 409 instead of 404. (c) Write `actorRole: context.roleCode` in round 1 → the `actor_role` assertion red (`'ASSESSOR'` ≠ `'LEAD_ASSESSOR'`). (d) Run the round-2 end check in round 1 → the "status still pending" assertion must stay green; if a fixture can make it end, use one with every core field green except the commented one.
- **Red run:** expected on the base code: regression test → `expected 200, got 404` (`ASSESSMENT_NOT_FOUND`), from the F-036 callback `found.round === 1 && !scoped.admin` (`assessment.service.ts:2443`). Observe and quote it before editing `deleteAt`.
- **Disqualifier:** a 404 red caused by fixture setup (no Lead assignment, comment on another result, timeline not loaded) is not the assertion — the fixture must first show the Lead's view of the result opens writable (200, `writable: true`) and the comment is in the thread. An e2e green under a mocked clock that keeps step 1 open for every case proves nothing for "step closed": that case needs the step dates set closed.
- **Consumers:** `server/src/assessment/assessment-delete.service.spec.ts` (`:470` non-Lead 404, `:501` Admin 403 — round 2, must stay green); `server/test/assessment-round-two-*.e2e-spec.ts` delete scenarios; `server/src/assessment/scope-lead-assessor.spec.ts` (F-036). Run `git grep -n "deleteComment\|/delete'" -- server/test server/src` at task start and add any other hit.
- **Review:** full — scope rule, refusal order and an NFR-1 leak path
- **Done when:** the regression red quoted, then green; every refusal case green with the exact code; falsifiers (a)–(c) observed red; round-2 suites green (unchanged but for the FR-4 round-1-fixture cases); `pnpm build` green
- **Skills:** nestjs-feature, nestjs-testing, tdd

## T-3: Add `header.canDeleteComments` to the view

- **Status:** [x]
- **Size:** S
- **Depends on:** T-2
- **Requirements:** FR-3 (*Flag values* — both rounds, "false in every other case", "BUT it must NOT be true where the route would refuse every comment…"), FR-4
- **Design refs:** design.md § 7.3, § 9, DD-5, P-7, P-8, P-12
- **Scope:**
  - `server/src/assessment/assessment.service.ts` — `AssessmentHeader.canDeleteComments`, set in `open` per § 7.3 (`writable AND NOT facts.ended AND role rule`).
  - `server/src/assessment/models/assessment.model.ts` — OpenAPI property.
  - `server/src/assessment/assessment.service.spec.ts:227` and `server/test/assessment-view.e2e-spec.ts:157` — whole-header `toEqual` gains the key.
  - `docs/specs/assessment/step-1-assessment/front-contract.md` — round-1 delete + flag; `docs/specs/escalation/round-2/front-contract.md` § 4.4 — one line pointing at it.
  - Not touched: the SP header (`sp-view`), the client.
  - Backend route: stack NestJS; api-contract lead api-design-principles support nestjs-feature; implement lead nestjs-feature support nestjs-testing; test-suite lead the spec's scenarios support nestjs-testing
- **Tests:** `assessment.service.spec.ts`, a flag-vs-route table, each row opening the view **and** calling the delete on the same fixture:
  1. Lead of T, round 1, pending → flag `true`, delete 200
  2. Plain Assessor → `false`, delete 404
  3. Lead, round-1 assessment finished → `false`, delete 409 `FINISHED`
  4. Lead, membership ended (`returned`) → `false`, delete 409 `FINISHED` (R-1)
  5. Lead, step 1 closed → `false`, delete 409 `STEP_CLOSED`
  6. Lead, round 2, Lead review pending → `true` (unchanged route)
  7. TPB / PPU on round 2 → `false`
  8. Admin without header → `false`; Admin acting `ASSESSOR` round 1 → `true`
  9. Lead, round 1, no assessment row yet → `true` (edge pinned; no comment to delete)
- **Verification:** `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot && pnpm test:e2e --reporter=dot`
- **Falsifier:** drop `NOT facts.ended` → row 4 red (`true` while the route answers 409). Use `access.admin` instead of the acting row → row 8 red. ~~Remove the key from the model → `pnpm build` red (typed contract).~~ Corrected 2026-12-02 (T-3): `AssessmentHeaderModel` (OpenAPI) is not type-linked to `AssessmentHeader`, so removing the model key leaves `pnpm build` green. The OpenAPI property is checked by review only; the header value is pinned by the `toEqual` header specs (P-8) and the row table.
- **Red run:** expected before the change: row 1 → `expected undefined to be true` (the key does not exist). Quote it in `execution.md`.
- **Disqualifier:** asserting only the flag without calling the route on the same fixture proves nothing about FR-3's "BUT" clause; every row must check both.
- **Consumers:** `server/src/assessment/assessment.service.spec.ts:227`, `server/test/assessment-view.e2e-spec.ts:157` (P-8); client readers of the header read keys only (`client/src/app/core/api/assessment.models.ts:361`, `review-store.ts:246`, `review.mapper.ts:55,65`) — no change. Re-run `git grep -n -E "header\)?\.toEqual" -- server` at task start.
- **Review:** checklist — additive field with a closed table
- **Done when:** rows 1–9 green; falsifiers observed red; the two header specs updated and green; both front contracts updated; `pnpm build` green
- **Skills:** api-design-principles, nestjs-feature, nestjs-testing

## Coverage (scenario and clause level)

| Clause | Task |
|---|---|
| FR-5 Lead sees and works step 1 (worklist, step in force, writable, `reviewerRole = 'ASSESSOR'`) | T-0 (Yeck's ported tests) |
| FR-5 BUT: no Lead power for an Assessor | T-0 (`roleCovers` one-way, `scope-lead-assessor.spec.ts`), T-1 (case 4) |
| FR-5 AND IT MUST: no-overlap rule kept | T-0 (`role-assignments.repository.ts` untouched; its tests run in the suite) |
| FR-1 Delete: 200, `deletedBy` | T-2 (regression) |
| FR-1 Delete: leaves thread, counts, program view | T-2 |
| FR-1 AND IT MUST: event `LEAD_ASSESSOR` + audit row | T-2 |
| FR-1 BUT: no validation change, no end | T-2 |
| FR-1 Refusals: own / deleted / withdrawn / answered → 409 | T-2 |
| FR-1 Refusals: finished → 409 `FINISHED` | T-2, T-3 (row 3) |
| FR-1 Refusals: step not in progress → 409 | T-2, T-3 (row 5) |
| FR-1 Refusals: type not led → 404 | T-1 (case 2), T-2 |
| FR-1 AND IT MUST: plain Assessor 404 | T-1 (case 4), T-2 (step open and closed) |
| FR-2 Admin acting: 200, event `ASSESSOR` | T-1 (case 5), T-2 |
| FR-2 BUT: Admin without header → 403 | T-2, T-3 (row 8) |
| FR-3 Flag values, round 1 and round 2 | T-3 rows 1, 6 |
| FR-3 false in every other case | T-3 rows 2–5, 7, 8 |
| FR-3 BUT: never true where the route refuses all | T-3 (each row checks the route) |
| FR-4 Round-2 regression | T-2, T-3 (suites unchanged) |
| NFR-1 Scope 404 | T-2 (plain Assessor on closed step) |
| NFR-2 Concurrency | T-2 (second delete 409; conditional `UPDATE` reused, P-4) |
