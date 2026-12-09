# An optional second assessment in round 1 — Tasks

| Field | Value |
|---|---|
| Spec path | docs/specs/changes/round-one-second-assessment |
| Status | Approved — Santi, 2026-12-07 (Phase 3 "1") |
| Requirements / Design | `requirements.md` (FR-1..FR-11, NFR-1..5) · `design.md` (JUDGMENT: APPROVED, round 1) |
| Budget (design § 10) | 9 tasks · ~6,500 LOC · 26 review rounds (re-baselined twice by Santi 2026-12-07; was ~1,200 / 14, then ~4,000 / 20) — tripwire for `/akili-execute` |
| Branch | Own branch from `origin/staging`, e.g. `feat/round-one-second-assessment` (CLAUDE.md § 2); not `fix/ai-events-acting-admin` |
| Verification | server `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot` · HTTP `cd server && pnpm test:e2e --reporter=dot` · client `cd client && npx ng build && npx ng test --watch=false` (`AGENTS.md` § Verification commands) |

## Dependency graph

```
T-1 → T-2 → T-3 → T-4 → T-7
             T-3 → T-5 → T-6 → T-7
       T-2 → T-8 → T-9
T-7, T-9 → G-1 (qatest check, human)
```

T-1..T-7 touch `server/src/assessment` and `server/src/database` (shared boundary): serial. T-8 may start after T-2 (contract fixed) in parallel with T-3..T-7.

---

## T-1: Add the second-assessment columns and audit actions (migration 0019, renumbered from 0018)
- **Status:** [x]
- **Size:** M
- **Depends on:** none
- **Requirements:** NFR-2 (unmarked rows behave as today); data for FR-1, FR-2, FR-4, FR-7
- **Design refs:** design.md § 5, § 4; P-1, P-7, P-8
- **Scope:** `server/src/database/drizzle/schema/result-assessments.ts` (5 columns, FK `first_ended_by → users.id`, CHECK `chk_result_assessments_first_end`), `schema/assessment-audit-events.ts` (`flag_set`, `flag_clear`, `first_end`, `validate_first`), `server/drizzle/0019_round_one_second_assessment.sql`, `drizzle/meta/_journal.json` + `0019_snapshot.json` (generated), `drizzle/rollback/0019_round_one_second_assessment.down.sql` (CHECK, FK, columns, enum values). No service code.
  - Backend route: lead `nestjs-data` · tests `nestjs-testing`.
- **Tests:** schema spec beside the existing schema specs: the CHECK rejects a row with `first_ended_by` set and `first_end_outcome` NULL; defaults on an inserted row are `false / NULL`.
- **Verification:** server command; apply 0019 then its `.down.sql` then 0019 again on a local DB holding existing ended and pending rows (record the three outputs in `execution.md`).
- **Falsifier:** drop the CHECK from the migration → the "outcome NULL with first_ended_by set" insert succeeds and the spec goes red.
- **Red run:** predicted — greenfield artifact (observed in T-1).
- **Disqualifier:** a migration run on an empty DB (proves nothing about existing rows); a schema spec that builds its own table instead of the migrated one.
- **Consumers:** `grep -rln "resultAssessments\|assessmentAuditActions" server/src server/test` — every hit must still build; none expected to change behaviour.
- **Review:** checklist — additive DDL, but the rollback and CHECK need a reader.
- **Done when:** migration, rollback and re-apply succeed on a DB with existing rows; server command green; quoted red recorded.
- **Skills:** nestjs-data, nestjs-testing

## T-2: Read the new state and add the rules and error types
- **Status:** [x]
- **Size:** M
- **Depends on:** T-1
- **Requirements:** FR-2 (first outcome returned on every later read), FR-8 (`firstAssessedBy` exposed), FR-9 (view read-only reason `awaiting_second_reviewer`, `canValidateFirst`, `canSetFlag`, worklist `awaitingSecond`)
- **Design refs:** design.md § 6 (response fields), § 7 Reads, Errors; DD-5; P-9, P-13, P-17
- **Scope:** `assessment.store.ts` (membership statement → `MembershipRecord.assessment.furtherAssessment / firstEndedById`; `buildAssessmentLock`; view select with second `users` alias), `assessment-view.ts`, `models/assessment.model.ts`, `models/worklist.model.ts`, `worklist.store.ts` (select + join; sort by `assessedBy` unchanged), `assessment-rules.ts` (`firstEndApplies`, `autoEndAllowed`), `assessment.errors.ts` (5 classes, all 409). No write path changes.
  - Backend route: lead `nestjs` · data `nestjs-data` · tests `nestjs-testing` · test-first (`tdd`) for the pure rules.
- **Tests:** rules unit (`assessment-rules.spec.ts`): truth table of `firstEndApplies(round, flag, firstEndedBy)` and `autoEndAllowed`; store specs: a seeded first-ended row reads back `firstAssessedBy`, `firstEndOutcome`, `awaitingSecond: true`; view spec: first-end reviewer gets read-only reason `awaiting_second_reviewer`, another assessor `canValidateFirst: true`; worklist sort by `assessedBy` unchanged.
- **Verification:** server command.
- **Falsifier:** make `firstEndApplies` ignore `round` → the case `(2, true, null)` returns true and the table test goes red; drop the second `users` join → `firstAssessedBy` nickname null on the seeded row.
- **Red run:** predicted — greenfield artifact (observed in T-2).
- **Disqualifier:** view tests that stub the store (the select is the thing under test); a truth table missing the round-2 rows.
- **Consumers:** P-9 list (17 files) — server files compile with the additive fields; `grep -rln "assessedBy" server/src server/test --include=*.spec.ts` suites stay green unchanged (NFR-2).
- **Review:** full — shared read statement used by every write path (`held`).
- **Done when:** new fields read correctly for marked / unmarked / first-ended rows; existing suites untouched and green.
- **Skills:** nestjs, nestjs-data, nestjs-testing, tdd

## T-3: Record the first end and gate the second review
- **Status:** [x]
- **Size:** M (service write paths only; split T-3a lock checks / T-3b first-end branch if it runs past half a day)
- **Depends on:** T-2
- **Requirements:** FR-2 (all 3 scenarios incl. BUT "must NOT answer `quality_assessed` as a final end", AND IT MUST "still refuse … `ASSESSMENT_CORE_UNCOMMENTED`"), FR-3 (all 3 scenarios incl. BUT "validation, comment, Finish, withdraw or delete by A → 409", AND IT MUST NOT "let B edit or withdraw A's comments"), FR-5 ("No silent end in the second review"), FR-6 (Two first ends at once), NFR-1, NFR-2, NFR-4
- **Design refs:** design.md § 7 Write flow 1–3, Withdraw; DD-2, DD-3, DD-4, DD-8, DD-10; P-2, P-3, P-4, P-5, P-13
- **Scope:** **first step: settle P-18** (read `ingestion/loads.store.ts` `endAsReleasedQaed` / `endAsReturned` WHERE clause; record the outcome in `execution.md`; if it is not a no-op on an ended membership → Pivot). Then `assessment.service.ts`: `lockForWrite` checks 1(a) / 1(b) with the `firstEndCheck` option; `validateAt` gated by `autoEndAllowed`; `applyEnd` first-end branch; `withdrawAt` first-end-reviewer check; `assessment.store.ts` `recordFirstEnd` (conditional UPDATE). Round-2 paths (880, 907, 1408, 2228, 2641) untouched.
  - Backend route: lead `nestjs` · data `nestjs-data` · tests `nestjs-testing` · test-first (`tdd`).
- **Tests:** service specs (`assessment-second.service.spec.ts`): auto first end (no release row, status pending, `firstEndOutcome`), Finish first end `returned` (comment not visible), uncommented grey core still 409, A's validate/comment/finish/withdraw/delete → 409 `ASSESSMENT_SECOND_REVIEWER_REQUIRED`, B comments OK, B cannot withdraw A's comment (403), B greys a field, B validates last core field → still pending, unmarked result ends exactly as today; concurrency spec on the real DB (pattern of `assessment.unit-of-work.deadlock.spec.ts`): two simultaneous finishes → one first end, one 409 `ASSESSMENT_FIRST_END_TAKEN`, one `first_end` audit row, zero releases.
- **Verification:** server command.
- **Falsifier:** remove the first-end branch from `applyEnd` → the "no release row after first end" assertion goes red (one `release` row counted); remove check 1(a) → A's comment after the first end returns 201.
- **Red run:** predicted — greenfield artifact (observed in T-3).
- **Disqualifier:** release counts taken from a mocked store; a concurrency test whose two requests run sequentially (prove overlap: both read `held` before either commits); counting pre-existing release rows.
- **Consumers:** existing `assessment-*.spec.ts`, `assessment.service.spec.ts`, `assessment-round-two-*.spec.ts`, `test/*.e2e-spec.ts` — `grep -rln "applyEnd\|finish(\|validate(" server/src server/test --include=*spec.ts` run at start; all stay green unchanged (NFR-2).
- **Review:** full — changes the shared end path and lock checks.
- **Done when:** P-18 settled; all listed tests green; existing suites unchanged and green.
- **Skills:** nestjs, nestjs-data, nestjs-testing, tdd

## T-4: Add the Further assessment and Validate first assessment routes
- **Status:** [x]
- **Size:** M
- **Depends on:** T-3
- **Requirements:** FR-1 (both scenarios incl. BUT round 2 → 409 `ASSESSMENT_FLAG_ROUND_ONE_ONLY`, AND IT MUST closed step / ended → 409, "Not a reviewer" → 404 for PROGRAM / TPB / PPU, 403 for an ADMIN with no acting role (amended 2026-12-07)), FR-4 (both scenarios incl. BUT "not offered to A" / "before a first end" → 409), FR-5 ("Second reviewer returns the result"), FR-7 BUT (ASSESSOR clearing after a first end → `ASSESSMENT_FLAG_LOCKED`)
- **Design refs:** design.md § 6 rows 1–2, § 7 Flag, Validate first; DD-7
- **Scope:** `assessment.service.ts` (`setFlagAt`, `validateFirstAt`), `assessment.controller.ts` (PUT `…/further-assessment`, POST `…/validate-first`, `@Idempotent` as `finish`, Swagger text), audit `flag_set` / `flag_clear` / `validate_first`.
  - Backend route: lead `nestjs` · tests `nestjs-testing` · test-first (`tdd`).
- **Tests:** service + controller specs: flag set/clear/no-op (no audit on no-op), round-2 409, closed step 409, PROGRAM/TPB/PPU/admin-without-role 403, first-end reviewer and any assessor after a first end → `FLAG_LOCKED`; validate-first: agree → `quality_assessed`, Assessed by A then B, one `qaed` release, audit `validate_first` + `end_quality_assessed`; first outcome `returned` → ends `returned`, comments visible; by A → 409; before first end → 409 `ASSESSMENT_NO_FIRST_END`; B comments + Finish → `returned`, both comments visible.
- **Verification:** server command.
- **Falsifier:** let `validateFirstAt` skip the caller ≠ first-end check → "by A → 409" goes red.
- **Red run:** predicted — greenfield artifact (observed in T-4).
- **Disqualifier:** controller specs that bypass guards (role matrix must go through the real guard); idempotency not exercised.
- **Consumers:** none beyond the controller (new routes).
- **Review:** checklist — routes over T-3's tested core.
- **Done when:** listed tests green; Swagger shows both routes with their error codes.
- **Skills:** nestjs, nestjs-testing, tdd

## T-5: Admin release with one assessment
- **Status:** [x]
- **Size:** M
- **Depends on:** T-3
- **Requirements:** FR-7 (Scenario "Nobody did the second check" incl. AND "end audit row names the Admin", AND IT MUST refusals and the `timeline_closed` exception)
- **Design refs:** design.md § 6 row 3, § 7 Admin release; DD-6; P-14, P-16
- **Scope:** `assessment.service.ts` (`releaseSingleAt`, own minimal context; finisher override on `applyEnd`), `assessment.store.ts` (`endAssessment` finisher), `assessment.controller.ts` (POST `…/release-single`, ADMIN guard without acting role).
  - Backend route: lead `nestjs` · auth `nestjs-auth` (admin-only route) · tests `nestjs-testing` · test-first (`tdd`).
- **Tests:** step closed + first end → final end, Assessed by A in the answer and in `finished_by`, end audit actor = admin, one release; repair path: membership ended `timeline_closed` + first-ended pending → released; refusals: non-admin 403, round 2 409, no first end 409, ended assessment 409, membership ended with another reason 409.
- **Verification:** server command.
- **Falsifier:** drop the override → `assessedBy` in the answer is the admin and the "Assessed by A" assertion goes red.
- **Red run:** predicted — greenfield artifact (observed in T-5).
- **Disqualifier:** tests that pass an acting role header (the route must work without it).
- **Consumers:** `applyEnd` callers (P-3) — override optional; their specs unchanged.
- **Review:** full — the only admin write without acting role.
- **Done when:** listed tests green; existing admin/acts-as-reviewer specs unchanged and green.
- **Skills:** nestjs, nestjs-auth, nestjs-testing, tdd

## T-6: Keep waiting results out of the expiry (FR-11)
- **Status:** [x]
- **Size:** S
- **Depends on:** T-5
- **Requirements:** FR-11 (Scenario incl. BUT "plain pending still ended"), NFR-1 (race covered by the T-5 repair path)
- **Design refs:** design.md § 7 Expiry guard; DD-9; P-15
- **Scope:** `server/src/ingestion/loads.store.ts` `endMemberships`: `NOT EXISTS` guard only for `reason = 'timeline_closed'`.
  - Backend route: lead `nestjs-data` · tests `nestjs-testing`.
- **Tests:** loads store spec on the real DB: expired membership with first-ended pending assessment → not ended; plain pending → ended; `released_qaed` / `returned` reasons unaffected; forced interleaving (expiry UPDATE committed between `held` read and `recordFirstEnd`) → membership ended, then T-5's repair path releases it.
- **Verification:** server command.
- **Falsifier:** apply the guard to every reason → the `released_qaed` case stops ending and goes red.
- **Red run:** predicted — greenfield artifact (observed in T-6).
- **Disqualifier:** a fake store that does not run the SQL.
- **Consumers:** `grep -rn "endMemberships" server/src server/test` — `loads.unit-of-work.ts`, release ack paths; their specs stay green.
- **Review:** checklist — one SQL guard with a real-DB test.
- **Done when:** listed tests green; ingestion suites unchanged.
- **Skills:** nestjs-data, nestjs-testing

## T-7: End-to-end suite for the second assessment
- **Status:** [x]
- **Size:** M
- **Depends on:** T-4, T-6
- **Requirements:** FR-10 (two authors in the round-1 thread), NFR-1 (one release per assessment), NFR-3 (log spy), NFR-4 (no `new Date()` outside the module clock providers), FR-2..FR-7 happy paths over HTTP
- **Design refs:** design.md § 6, § 7
- **Scope:** `server/test/second-assessment.e2e-spec.ts` (new). No production code.
  - Backend route: tests `nestjs-testing`.
- **Tests:** mark → A finishes → B validates first → outbox has exactly one row; mark → A finishes → admin release-single; A and B comment, result returned and re-submitted → Lead round-2 thread lists both authors; log spy over every new route: 0 lines with title/value/body/nickname/email; `grep -rn "new Date()" server/src/assessment` → 0 non-spec hits outside the clock providers in `assessment.module.ts` (amended 2026-12-07).
- **Verification:** `cd server && pnpm test:e2e --reporter=dot` + the grep.
- **Falsifier:** temporarily disable the first-end branch → the "exactly one row" assertion sees two flows each releasing and goes red.
- **Red run:** predicted — greenfield artifact (observed in T-7).
- **Disqualifier:** e2e that seeds the end state directly instead of driving the routes.
- **Consumers:** none (new suite).
- **Review:** checklist — tests only.
- **Done when:** suite green on a cold run; grep 0 outside the module clock providers.
- **Skills:** nestjs-testing

## T-8: Client contract, mappers and the Assessed-by list
- **Status:** [x]
- **Size:** M
- **Depends on:** T-2
- **Requirements:** FR-8 (Scenario incl. BUT no names/emails), FR-9 (data for tags), NFR-2 (old/new compatibility, design § 9)
- **Design refs:** design.md § 8, § 9; DD-5; P-9, P-10
- **Scope:** `client/src/app/core/api/assessment.models.ts` (optional fields, 5 `ASSESSMENT_ERROR` codes), `assessment-api.ts` (3 calls), `results/results.mapper.ts`, `overview/overview-live.ts`, `review/review.mapper.ts`, `review/review-model.ts`, `review/review-store.ts` (Finish / validation answer with `status: 'pending'` + `firstAssessedBy` = not locked, refresh), fixtures `review.round2-fixture.ts`, `review.round2-judge-fixture.ts`, error message catalog.
  - Design route: lead `angular-developer` · platform web · n/a visual (data layer).
- **Tests:** mapper specs: Assessed by "A, B", "A (first assessment)", "A" after admin release, de-dup when A = B never shown twice; store spec: Finish answering a first end leaves the review writable for others and read-only for A; each new error code maps to a message.
- **Verification:** client command.
- **Falsifier:** treat any Finish answer as locked (today's behaviour, `review-store.ts:910`) → store spec "not locked after first end" goes red.
- **Red run:** predicted — greenfield artifact (observed in T-8).
- **Disqualifier:** mapper tests fed hand-written shapes that differ from the server models.
- **Consumers:** `grep -rln "assessedBy" client/src --include=*.spec.ts` — results, review, overview specs stay green.
- **Review:** checklist — additive contract.
- **Done when:** client command green; existing specs unchanged.
- **Skills:** angular-developer

## T-9: Review and Results UI for the second assessment
- **Status:** [~]
- **Size:** M
- **Depends on:** T-8
- **Requirements:** FR-9 (bullets + Scenario "First-end reviewer reopens the result"), FR-1 (toggle), FR-4 (Validate first action), FR-7 (admin "Release with one assessment" with confirm), NFR-5
- **Design refs:** design.md § 8
- **Scope:** `review/review-view.html` (QA kit `qa-switch`), new `review/review-second-assessment.ts` (banner + action), `review/review-footer.*`, `results/results-table.ts` (tags, admin row action with QA kit `qa-dialog`). Reuse spartan/ui and the QA kit; no new tokens (amended Santi 2026-12-07).
  - Design route: lead `impeccable-bridge` · stack `angular-developer` · platform web · page mode: existing screen.
- **Tests:** component specs: toggle visible only with `canSetFlag` and has an accessible name; banner `role="status"` shows A and the first outcome; Validate first visible for B, absent for A; footer Finish absent for A (amended Santi 2026-12-07: Finish follows the view's write rights, design § 8); results tags; admin action only for ADMIN on `awaitingSecond` rows and asks for confirmation.
- **Verification:** client command + **UI HITL pause**: Santi checks on desktop and 360 px (`npm start -- --port 4300`) contrast, focus order and wording.
- **Falsifier:** render the banner action for every reviewer → "absent for A" goes red.
- **Red run:** predicted — greenfield artifact (observed in T-9).
- **Disqualifier:** jsdom cannot judge layout/contrast — those are the HITL check, not the specs.
- **Consumers:** `grep -rln "review-footer\|results-table" client/src --include=*.spec.ts` specs stay green.
- **Review:** full — user-facing; design route evidence: screenshots at desktop and 360 px in `execution.md`.
- **Done when:** client command green; HITL OK recorded.
- **Skills:** impeccable-bridge, angular-developer

## G-1: qatest check (human)
- **Status:** [ ]
- **Depends on:** T-7, T-9, merged to `dev`
- **Requirements:** FR-1..FR-9 end to end
- **Check:** on qatest, Santi marks an innovation result, assessor A finishes, A sees "waiting", B validates first → Reporting receives one release; a second marked result is released by the Admin with one assessment. Recorded in `execution.md`.

## Coverage (scenario and clause level)

| Requirement | Scenario / clause | Task |
|---|---|---|
| FR-1 | Assessor marks; BUT round 2; AND IT MUST closed/ended | T-4 (T-9 UI) |
| FR-1 | Not a reviewer → 404 (PROGRAM / TPB / PPU) · 403 (ADMIN, no acting role) | T-4 |
| FR-2 | Automatic first end; BUT not final | T-3 |
| FR-2 | Finish as first end; AND IT MUST CORE_UNCOMMENTED | T-3 |
| FR-2 | Unmarked unchanged | T-3 (NFR-2 suites) |
| FR-3 | B comments; BUT A's writes 409; AND IT MUST NOT B withdraw A's | T-3 |
| FR-3 | Withdraw blocked (W-1) | T-3 |
| FR-3 | B greys a field | T-3 |
| FR-4 | Agree; Outcome follows state; BUT not A / not before | T-4 |
| FR-5 | B returns the result | T-4 |
| FR-5 | No silent end | T-3 |
| FR-6 | Two first ends | T-3 (concurrency) |
| FR-7 | Nobody did the second check; audit admin; BUT FLAG_LOCKED; AND IT MUST refusals + exception | T-5 (FLAG_LOCKED in T-4; UI T-9) |
| FR-8 | List; BUT no names | T-8 |
| FR-9 | First-end reviewer reopens | T-9 (data T-2, T-8) |
| FR-10 | Two authors in round-1 thread | T-7 |
| FR-11 | Later load; BUT plain pending ended | T-6 |
| NFR-1 | Integrity | T-3, T-6, T-7 |
| NFR-2 | Compatibility | T-1..T-8 (existing suites) |
| NFR-3 | Privacy | T-7 |
| NFR-4 | Time | T-7 |
| NFR-5 | Accessibility | T-9 |
