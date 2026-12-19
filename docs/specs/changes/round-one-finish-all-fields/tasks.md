# Round 1 Finish needs every field reviewed — Tasks

| Field | Value |
|---|---|
| Budget | 7 tasks · ~5,500 LOC · 14 review rounds (raised from ~800 / 9, then ~1,600, then ~3,000, by Santi 2026-12-19) (`design.md` §10) |
| Branch | `feat/round-one-finish-all-fields` (from `origin/staging`); to `dev` via a `-dev` copy |
| Depth | Standard |
| PR strategy | Same branch: `dev` (qatest) → `staging` with Yeck's OK → `staging → main` PR by Cris. Over 400 LOC but mostly test renames; one PR, reviewed back first (T-1..T-4), then front (T-5) |

T-1 ─┐
T-2 ─┼→ T-3 → T-4 ─┐
     │             ├→ T-6
T-5 ───────────────┘ (T-5 needs only the 409 contract, which already exists)

## T-1: Server — `drawnOnPage` pure rule and its parity table

- **Status:** [x]
- **Size:** S
- **Depends on:** —
- **Requirements:** RFA-R-1 (scenario *A field the page hides does not block*: BUT it must NOT refuse on a field the page does not draw; scenario *Withdrawn or deleted comment does not count*), RFA-NFR-1
- **Design refs:** §6.2, DD-1, DD-5; P-4, P-6
- **Scope:** `server/src/assessment/assessment-rules.ts`: `drawnOnPage(sections)` → Assessed keys in view order. Rule 1 stays-on-page (core, any comment, non-empty thread, `changedInReporting`); rule 2 empty-and-optional outside ToC (`required === false` and (`notApplicable` or empty)); rule 3 ToC branch (`toc.planned_result`, same key lists and value parsing as `field-state.ts:217-247`). Empty = the exact port of §6.2.
- **Backend route:** lead `nestjs` (pure rule) · support `nestjs-testing` · test-first
- **Tests:** `assessment-rules.spec.ts`, a `drawnOnPage` table with one row per DD-5 case: whitespace, `0`, `false`, `[null]`, `['']`, `[[]]`, `[{}, null]`, `[{a:[null]}]`, `[null, null]`, `[[null]]`, blank-object list, object, `notApplicable`, `required` undefined, withdrawn-only comment, `changedInReporting`, core empty, ToC Yes/No/unknown branches, ToC field empty (not hidden by emptiness).
- **Verification:** `cd server && npx vitest run src/assessment/assessment-rules.spec.ts` · `npm run build`
- **Falsifier:** treat `[null]` as non-empty → its row red; drop the `required === false` check (use falsy) → the `required` undefined row red; apply rule 2 to the ToC section → the "ToC field empty" row red; drop `changedInReporting` from rule 1 → its row red.
- **Red run:** predicted — greenfield artifact (observed in T-1); quote the first behavioral red in `execution.md`.
- **Disqualifier:** a row whose expected value was derived from this task's own code, not from `review.mapper.ts:364-372, 465-481, 528` and `field-state.ts:211-247`, proves nothing. Each expected value cites the page line it mirrors.
- **Consumers:** `assessment-rules.spec.ts` (existing `endOnFinish` / `unreviewedKeys` / `closeOutcome` cases stay green).
- **Review:** full — the parity rule is the deadlock guard (RFA-NFR-1).
- **Done:** table green; existing rules spec green; build green; red quoted.
- **Skills:** nestjs, nestjs-testing, tdd

## T-2: Server — transaction-store reads for the sign-off

- **Status:** [x]
- **Size:** S
- **Depends on:** —
- **Requirements:** RFA-NFR-2 (atomic refusal), RFA-R-1 (same live definition)
- **Design refs:** §6.1 (in-tx reads), DD-7; P-10
- **Scope:** first step: grep every implementation and fake of the assessment write store and the relock write store (`implements AssessmentWriteStore`, `RelockWriteStore`, in-memory fakes under `server/test/support` and spec harnesses) and list them in `execution.md`. Then: the write store gains `findComments(assessmentId)` and `findReportingChanges(membershipId)` delegating to its tx-bound `reads` (`assessment.store.ts:1439-1443`); the relock write store gains `hasTakenRelock(membershipId)` on the tx handle. Fakes implement them. No behavior change elsewhere.
- **Backend route:** lead `nestjs-data` · support `nestjs-testing`
- **Tests:** store spec: the tx-bound `findComments` returns withdrawn (not deleted) comments, the same rows as the read store for one seeded assessment; `findReportingChanges` and `hasTakenRelock` return the read store's answer.
- **Verification:** `cd server && npx vitest run src/assessment` · `npm run build`
- **Falsifier:** implement the new `findComments` on the pool store instead of the tx reads → the spec that asserts the tx handle is used goes red; filter withdrawn in it → the withdrawn row red.
- **Red run:** predicted — greenfield artifact (observed in T-2).
- **Disqualifier:** a spec that only checks the method exists on the interface proves nothing; it must read through the tx handle.
- **Consumers:** every fake / implementation listed in the first step (KZ-ingestion--timeline-sync-1: fakes return the stored shape).
- **Review:** checklist — additive store methods, delegation only.
- **Done:** specs green; build green; fake list in `execution.md`.
- **Skills:** nestjs-data, nestjs-testing

## T-3: Server — extract the round-1 view-fields helper from `open()`

- **Status:** [x]
- **Size:** M
- **Depends on:** T-2
- **Requirements:** RFA-NFR-1 (one source of fields), RFA-R-3 (open() unchanged)
- **Design refs:** §6.1, DD-1, DD-7; P-8, P-9
- **Scope:** `assessment.service.ts`: split the round-1 slice in two private helpers: (a) pool/network reads `configOf`, `catalogOf`, `snapshotOf`; (b) given (a) and a store (pool or tx), read comments, validations, relock + reporting changes and build `buildAssessmentView` → `annotateForRound` with round-1 inputs. `open()` calls both with the pool store and keeps `readAt`, `readChangedValues`, `checkReportingChanges` and every round-2 input itself. First step: grep every spec that calls `open()` and record the list.
- **Backend route:** lead `nestjs` · support `nestjs-testing`
- **Tests:** an `open()` regression spec: for a round-1 result (with a re-locked change, an empty optional field, a ToC branch, a withdrawn comment) the answer equals a snapshot taken on the pre-change code (deep equal). Existing `open()` specs green.
- **Verification:** `cd server && npx vitest run src/assessment` · `npx vitest run --config ./vitest.config.e2e.ts` · `npm run build`
- **Falsifier:** drop `annotateForRound` from helper (b) → `changedInReporting` missing → regression spec red; omit the relock read → regression spec red; filter withdrawn comments in (b) → the withdrawn row differs → red.
- **Red run:** the regression snapshot is taken first on unchanged code; quote the red produced by the falsifier mutation in `execution.md`.
- **Disqualifier:** a snapshot regenerated after the change proves nothing; it must be committed before the refactor.
- **Consumers:** every `open()` spec found in the first step; `test/*review*.e2e-spec.ts` that read the view.
- **Review:** full — refactor on the page's read path.
- **Done:** regression green; all server unit + e2e green; build green.
- **Skills:** nestjs, nestjs-testing

## T-4: Server — strict round-1 sign-off in `finishAt`

- **Status:** [x]
- **Size:** M
- **Depends on:** T-1, T-3
- **Requirements:** RFA-R-1 (all scenarios, incl. BUT it must NOT accept because non-core; AND IT MUST use the step-1 close "live" definition; nothing written on refusal), RFA-R-3 (round 2 unchanged; step-1 close unchanged; Admin-after-close unchanged), RFA-R-4 (Swagger), RFA-NFR-2
- **Design refs:** §5, §6.1, §6.3, §6.4, DD-2, DD-4, DD-7; P-1, P-2, P-3, P-8, P-10; §9.1
- **Scope:**
  - `finishAt`: before the unit of work, when round 1 and the pre-lock step judgment is not closed, run helper (a). In the sign-off branch (`:1302` false), run helper (b) on the tx store (or (a) too in the race case), `drawnOnPage` → `unreviewedKeys(drawn, state, live)` → non-empty: `AssessmentFieldsUnreviewedError(missing)`. Replace the `endOnFinish` call at `:1333` only.
  - `error-codes.ts`: role-neutral `ASSESSMENT_FIELDS_UNREVIEWED` message.
  - `assessment.controller.ts:272`, `api-response.ts:65,161`: Swagger text. `server/src/assessment/AGENTS.md`: the rule.
  - Update the §9.1 server specs and e2e that pin the old round-1 code or sign off with non-core grey fields.
  - `assessment-rules.ts` `readsAsDash` (amended §6.2, Santi 2026-12-19): a scalar `'—'`, a select id whose label is `'—'`, and a one-item list of either read as empty; add the three rows to the `drawnOnPage` table.
  - Auto-validated results (T-1 ADVISORY 2): confirm the sign-off branch cannot be reached for `auto_validated` (the page turns every field into context, `review.mapper.ts:514`), or return early before `drawnOnPage`; record which in `execution.md`.
  - Amended again 2026-12-19 (Santi, after the attempt-1 FAIL): port the page's `ownList` label lookup and the object-entry `'—'` case (design §6.2); DD-5 rows for both directions of a two-list label conflict and for the object rows.
- **Backend route:** lead `nestjs` · support `nestjs-testing` · test-first
- **Tests:** `assessment-ends.service.spec.ts` / `assessment-reviewers.service.spec.ts`: non-core grey → 409 `FIELDS_UNREVIEWED` naming it, no sign-off / audit / reviewer row; all reviewed → sign-off as today; withdrawn-only → refused; hidden empty optional + dropped ToC → accepted; core grey → refused under the new code; round-2 core-scope Lead with a non-core grey → ends as today; step closed Admin → FR-6 table as today; round 2 / TPB never call the view reads (spy). e2e `round-one-shared-assessment.journey` and `assessment-ends` updated; `openapi.e2e-spec` green.
- **Verification:** `cd server && npx vitest run src/assessment src/common` · `npx vitest run --config ./vitest.config.e2e.ts` · `npm run build`
- **Falsifier:** keep the `endOnFinish` call → the non-core grey spec stays green-accepted → red; call helper (a) for every finish → the round-2 spy spec red; count the view's comments (withdrawn included) as "reviewed" instead of the live keys → the withdrawn-only spec accepts → red.
- **Red run:** write the non-core grey spec first on unchanged code; quote its red (expected 409, got 201) in `execution.md`.
- **Disqualifier:** a 409 asserted without asserting "nothing written" does not cover RFA-NFR-2; a spec with an empty field config passes vacuously — fixtures carry core and non-core Assessed fields.
- **Consumers:** §9.1 server rows (src, specs, e2e); `step-close.service.ts` and `step-two-readiness.ts` use `unreviewedKeys` — unchanged, their specs stay green.
- **Review:** full — business rule on the main write path.
- **Done:** all specs/e2e green; build green; red quoted; Swagger updated.
- **Skills:** nestjs, nestjs-testing, tdd

## T-5: Front — round-1 Finish block, message, step-read flag

- **Status:** [x]
- **Size:** M
- **Depends on:** —
- **Requirements:** RFA-R-2 (footer before click; removal without reload; refusal the page did not foresee; BUT it must NOT show "Release as is" to an assessor), RFA-R-3 (page side), RFA-NFR-1, RFA-NFR-3
- **Design refs:** §7, DD-3, DD-6; P-5; §9.1 client rows
- **Scope:**
  - `review.mapper.ts`: pass the field reader `scope: 'all'` when `round !== 2 && !allAssessedAsked`, else today's; mapper `scope` untouched. `roundOneUnreviewedMessage`.
  - `review-view.ts`: footer (`:270`) and refusal (`:774-786`) pick the message by round + code (round 1, step not known closed → round-one message; "or release as is" only when known closed). `canFinish` honours the store's "step read pending".
  - `review-store.ts`: "step read pending" set before the view is ready, cleared in `finally` on every `loadStepOne` exit, reset on result change. Comments on `FIELDS_UNREVIEWED`.
  - `field-state.ts`, `assessment-api.ts:180`, `api-envelope.ts:49,76`: doc comments.
  - Update the §9.1 client specs that pin the core-only round-1 footer.
- **Design route:** existing review page · page mode: work tool · `ENV` unchanged · lead `impeccable-bridge` · platform: web · reuse the footer reason and field links
- **Tests:** field-state / mapper: round-1 assessor with an empty-but-required non-core grey field → `blocksFinish`; hidden empty optional → not listed and still hidden; round-2 core Lead, TPB, Admin-after-close → `finishBlockedBy` equal to today (table over the existing fixtures). DD-5 parity rows copied from T-1 (plus the three amended `'—'` rows from T-4) into `review.field-state.spec.ts` with the same expected values. review-view: footer copy round 1; 409 with unknown step → round-one copy; Admin closed → "release as is". review-store: flag cleared on not-found, on failed read, on `!still` return; Finish never stays disabled.
- **Verification:** `cd client && npx ng test --include='src/app/pages/workspace/review/**/*.spec.ts' --include='src/app/core/**/*.spec.ts' --watch=false` · `npx ng build`
- **Falsifier:** set the mapper `scope` to `all` in round 1 → the hidden-optional row shows the field → red; forget the `finally` → the failed-read spec keeps Finish disabled → red; pick the message by `signoffMode` → unknown-step 409 shows "release as is" → red.
- **Red run:** write the round-1 non-core `blocksFinish` spec first on unchanged code; quote its red in `execution.md`.
- **Disqualifier:** a parity row whose expected value differs from T-1's for the same input is a parity break, not a test to adjust.
- **Consumers:** §9.1 client rows (src and specs, incl. `review.field-state-fixture.ts`, `review.mapper.spec.ts:1016` message test, `review-view.round-one.spec.ts`).
- **Review:** full — shared reader state across five roles.
- **Done:** specs green; `ng build` green; red quoted; desktop + phone check of the footer at the HITL walk (T-6).
- **Skills:** angular-developer, impeccable-bridge

## T-5a: Front — no "Finish anyway" in round 1 (amendment, Santi 2026-12-19)

- **Status:** [x]
- **Size:** S
- **Depends on:** T-5
- **Requirements:** RFA-R-2 (the page names the missing fields before Finish; BUT it must NOT show "Release as is" to an assessor), RFA-R-3 (page side), RFA-NFR-3
- **Design refs:** §7 bullet *No "Finish anyway" in round 1* (amended 2026-12-19)
- **Scope:** `review-view.ts` / `review-view.html` (and the footer component the warn step renders, if the button lives there): in round 1 with the step not known closed (the same condition T-5 uses for `roundOneUnreviewedMessage`), the warn step shows no "Finish anyway" and its text says Finish needs those fields approved or commented. Everything else unchanged. Specs that click "Finish anyway" in that mode are updated. The warn step names every missing field with a link to its card (reuse the confirm step's `finishBlocked` reason + `blockedFields` row), RFA-R-2. Also copy into `review.field-state.spec.ts` the new DD-5 rows T-4 adds (two-list label conflict both directions; object entry reading as `'—'`).
- **Tests:** round 1, step open, open fields → warn step has "Review them", no "Finish anyway", the new text; round 2 Lead / TPB / Admin after the close → "Finish anyway" and today's text unchanged.
- **Verification:** `cd client && npx ng test --include='src/app/pages/workspace/review/**/*.spec.ts' --watch=false` · `npx ng build`
- **Falsifier:** gate the button on `signoffMode` instead of the round-1 step-not-known-closed condition → an assessor with an unknown step sees "Finish anyway", or an acting Admin with an unknown step and a non-empty named list sees it → red (an acting Admin with an unknown step and an empty named list keeps it — design §7 exception, Santi 2026-12-19); drop the gate → the round-1 spec sees the button → red.
- **Red run:** write the round-1 "no Finish anyway" spec first on current code; quote its red.
- **Disqualifier:** a spec that only checks the text but not the absence of the button proves nothing.
- **Consumers:** `review-view*.spec.ts` that click `finishAnyway` in round 1.
- **Review:** full — footer behaviour across roles.
- **Done:** specs green; `ng build` green; red quoted.
- **Skills:** angular-developer

## T-6: Docs and HITL walk on qatest

- **Status:** [ ]
- **Size:** S
- **Depends on:** T-4, T-5, T-5a
- **Requirements:** RFA-R-4 (`docs/qa-context.md`), all scenarios end to end on real data
- **Design refs:** §1, §9.1
- **Scope:** `docs/qa-context.md` round-1 Finish rule (source Santi 2026-12-19 after Mariagiulia's report; replace the old Finish sentence). Merge to `dev` via `feat/round-one-finish-all-fields-dev`, wait for the qatest deploy, then walk as an assessor (or Admin acting as Assessor) on a round-1 result with step 1 open: (1) non-core grey → footer names it, Finish refused with the same list; (2) approve/comment → list shrinks, Finish signs off; (3) an empty optional field and a dropped ToC question stay hidden and do not block; (4) a round-2 Lead result finishes as before; (5) phone width footer.
- **Backend route:** n/a — docs and manual walk
- **Tests:** the walk; notes with result codes in `execution.md`.
- **Verification:** HITL walk by Santi on qatest.
- **Falsifier:** case (1) on the old build accepts Finish — walk it once before the deploy lands if a step-1-open result exists, or rely on T-4's red.
- **Red run:** n/a — manual walk; T-4/T-5 carry the automated reds.
- **Disqualifier:** a walk on a result whose config has no non-core grey field proves nothing; pick one with at least one.
- **Consumers:** none.
- **Review:** skip-eligible — docs + manual walk; claim to prove: the qa-context diff only changes the round-1 Finish sentence.
- **Done:** walk notes; qa-context updated; Yeck's OK requested for `staging` (KZ-assessment--step-1-assessment-1).
- **Skills:** —

## Coverage (scenario / clause → task)

| Clause | Task |
|---|---|
| RFA-R-1 non-core grey refused; BUT not accepted because non-core | T-4 |
| RFA-R-1 nothing written | T-4 |
| RFA-R-1 every shown field reviewed → sign-off as today | T-4 |
| RFA-R-1 withdrawn/deleted; AND IT MUST use close's live definition | T-1, T-4 |
| RFA-R-1 hidden field does not block; BUT must NOT refuse on undrawn | T-1, T-4, T-5 |
| RFA-R-1 core still counts (new code) | T-4 |
| RFA-R-2 footer before click, links, removal without reload | T-5 |
| RFA-R-2 refusal not foreseen → reload, names fields; BUT no "Release as is" to assessor | T-5 |
| RFA-R-3 round 2 unchanged; BUT not refused for non-core | T-4 (server), T-5 (page) |
| RFA-R-3 step-1 close unchanged | T-4 |
| RFA-R-4 Swagger / qa-context | T-4 / T-6 |
| RFA-NFR-1 parity | T-1, T-3, T-5, T-6 |
| RFA-NFR-2 atomic | T-2, T-4 |
| RFA-NFR-3 copy, AA | T-5, T-6 |
