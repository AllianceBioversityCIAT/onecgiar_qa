# Round 1 Finish needs every field reviewed — Execution

## Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/round-one-finish-all-fields` |
| Approval Mode | gated |
| Branch | `feat/round-one-finish-all-fields` (spec committed at `1afff418`) |
| Leader | Claude Opus 5.5 (T1) |
| Implementer / Reviewer | `akili-implementer` (sonnet) / `akili-reviewer` (opus) |
| Started | 2026-12-19 |
| Persona drift | `akili doctor --agents` 2026-12-19: reviewer `audit-checklist` and leader `test-harness` OUTDATED (2.30.0). Reported to Santi; not fixed on this feature branch |

## Task Execution History

### T-1: Server — `drawnOnPage` pure rule and its parity table

- **Final status:** PASS
- **Date:** 2026-12-19
- **Attempts:** 1
- **Skills / effort:** nestjs, nestjs-testing, tdd (task list, no deviation) · effort `high` (deadlock guard)
- **Requirements covered:** RFA-R-1 (*A field the page hides does not block*; *Withdrawn or deleted comment does not count* — rule 1 keeps a withdrawn-only field drawn), RFA-NFR-1 (server side of the DD-5 table)

**Attempt 1**
- files changed: `server/src/assessment/assessment-rules.ts` (+123), `server/src/assessment/assessment-rules.spec.ts` (+423); additions only
- verification (Implementer): `npx vitest run src/assessment/assessment-rules.spec.ts` → 93 passed (44 existing + 49 new); `pnpm build` exit 0; oxlint `--type-aware` clean
- red run (observed): whole table against a stub returning `[]` → 49 failed | 44 passed. First behavioral red: row "whitespace string -> drawn" — `AssertionError: expected [] to deeply equal [ 'general.optional' ]` at `assessment-rules.spec.ts:362:65`
- falsifiers (observed, each reverted): M1 `[null]` non-empty → 4 red (`[null]`, `['']`, `[[]]`, `[{}, null]`); M2 falsy `required` → 1 red (required undefined); M3 rule 2 on ToC → 1 red (ToC field empty kept); M4 drop `changedInReporting` → 3 red
- evidence re-run (Leader inline): VERIFIED — 93/93, build exit 0
- Reviewer: **PASS** — every hide rule and empty branch traced to `field-state.ts:211-247` and `review.mapper.ts:362-372, 405-416, 432-481, 527-541, 1483-1491`; expected values derived from the page formatter; DD-5 rows all present
- runtime events: none
- spawns: implementer 41 calls, 133004 tokens, ended partial (assumptions only, no owed item); reviewer 10 calls, 56838 tokens, ended complete

**Not Done / Assumptions (Implementer, verbatim)**
- `readsAsDash` ports the branches design 6.2 enumerates. It does not model a scalar string or label that literally formats to `'—'`, such as a select label that is `'—'`. I judged that outside the DD-5 table.
- The page's `asContext` (auto-validated results) turns Assessed fields into view mode, so they have no marks. `drawnOnPage` follows the `mode` it receives. T-4 should pass the view the page would receive for an auto-validated result, or skip the sign-off check there.
- `allAssessedAsked` (page `:1483`, `:1490`) is the step-closed case. It is not ported, because the sign-off runs only when step 1 is not closed (§6.1).
- Fixtures use the full `RoundViewField` shape (`thread: []`, `comments: []`, `updated`, `actionable` and so on), per KZ-ingestion--timeline-sync-1. The rule reads `field.thread.length` directly, as the type declares `thread` required.
- The `[{ a: [null] }]` row expects "drawn" because `isBlankEntry(null)` is false (`:372`). That matches the DD-5 list but is subtle, so a reviewer may want to check that cite.

Leader: assumptions only, no owed item and no blocker → not a continuation. Reviewer accepted (b)–(e); (a) see ADVISORY 1.

**ADVISORY (Reviewer, not gating)**
1. RELIABILITY — parity edge on the deadlock side of RFA-NFR-1: `readsAsDash` decides on the raw value, the page compares the formatted text to `'—'`. A top-level string literally `'—'`, a select id whose label is `'—'` (`labelOf`, `:413`), or a one-item list of either: page hides, server asks. Unlikely; outside §6.2's enumerated branches. Raised to Santi at the T-1 gate as a possible spec amendment (not minted as a task).
2. RISK — auto-validated results (`asContext`, `:514`): **forward pointer to T-4** — confirm the sign-off branch cannot be reached for `auto_validated`, or return early.
3. RELIABILITY — the front copy of the DD-5 table: owned by T-5 (scope already lists it).
4. READABILITY — rows expecting `[]` pass against the stub; their proof is M1. A spec comment would keep the evidence next to the test.

**Decisions made:** at the T-1 gate Santi approved ADVISORY 1 as a spec amendment (2026-12-19): `design.md` §6.2 *Empty* gains the literal-`'—'` scalar / label / one-item-list cases; `tasks.md` T-4 scope (plus the ADVISORY 2 forward pointer) and T-5 tests carry them. Named conformance check for the T-4 and T-5 Reviewers: "conformance to `design.md` §6.2 as amended 2026-12-19". **Issues:** none.
**Budget running totals:** tasks 1/6 · LOC 546/~800 (all T-1: 123 prod, 423 test) · review rounds 1/9. LOC ahead of plan — test table larger than sized; watched at each gate.

### T-2: Server — transaction-store reads for the sign-off

- **Final status:** PASS
- **Date:** 2026-12-19
- **Attempts:** 1
- **Skills / effort:** nestjs-data, nestjs-testing (task list) · effort `medium`
- **Requirements covered:** RFA-NFR-2 (reads on the tx handle, no second pool connection — P-10), RFA-R-1 (withdrawn kept, deleted excluded — P-6)

**Implementations and fakes (first step, grep `AssessmentWriteStore|RelockWriteStore`, 22 files):**
- Real: `DrizzleAssessmentWriteStore` (`assessment.store.ts`), `DrizzleRelockWriteStore` (`relock.store.ts`).
- Fakes: `InMemoryAssessmentWriteStore` (`test/support/in-memory-assessment.ts:1588`), `InMemoryRelockWriteStore` (`test/support/in-memory-relock.ts:164`).
- Reuse, not separate implementations: `in-memory-sp.ts`, `in-memory-step-close.ts`, `in-memory-step-two-move.ts` instantiate the assessment fake; `in-memory-assessment.ts` wires the relock fake; subclass `DeadlockAfterAuditStore` (`assessment-ends.service.spec.ts:1103`); module mock with empty stub (`assessment-ends.service.spec.ts:49`).
- Unit-of-work builders (construct the Drizzle store on a tx): `assessment.unit-of-work.ts`, `sp-view/sp-response.unit-of-work.ts`, `step-close.store.ts`, `step-two-move.unit-of-work.ts`.
- Interface-only consumers: `assessment.service.ts`, `quick-comments.service.ts`, `step-two-move.store.ts` (comment).
- Store specs on `drizzle.mock()`: `assessment.end-store.spec.ts`, `assessment.reviewer-store.spec.ts`, `assessment.store-ppu.spec.ts`, `assessment.system-end-store.spec.ts`, `assessment.write-store.spec.ts`, `relock.store.spec.ts`.

**Attempt 1**
- files changed: `server/src/assessment/assessment.store.ts`, `assessment.write-store.spec.ts`, `relock.store.ts`, `relock.store.spec.ts`, `server/test/support/in-memory-assessment.ts`, `in-memory-relock.ts` (+211 / −8)
- verification (Implementer): `npx vitest run src/assessment` → 113 files passed | 2 skipped, 2859 tests passed | 9 skipped; `pnpm build` green; `tsc --noEmit` 55 errors before and after (pre-existing, spec/e2e files)
- red run: not red-first (code written before specs); the falsifiers stand in, both failing on the behavioral assertion: (1) `findComments` through another handle → `AssertionError: expected [] to have a length of 1 but got +0`; (2) filter withdrawn → `AssertionError: expected [ [ 1, 'open' ] ] to deeply equal [ [ 1, 'open' ], [ 2, 'withdrawn' ] ]`. Reviewer accepted the substitution
- evidence re-run (Leader inline): VERIFIED — 2859 passed | 9 skipped, build exit 0
- Reviewer: **PASS** — delegation through `this.reads` on the write store's own handle; `takenRelockQuery` is the old `buildHasTaken` chain moved as is (same SQL, spec asserts tx SQL = pool SQL); all four implementations gain the methods
- runtime events: none
- spawns: implementer 47 calls, 131550 tokens, ended partial (assumptions only); reviewer 5 calls, 34494 tokens, ended complete

**Not Done / Assumptions (Implementer, verbatim)**
- The statement-count assertions rely on the recording client, which stands in for MySQL; real execution against `qatest` is not covered, which matches the repo's rule of no local DB.
- `findReportingChanges` and `hasTakenRelock` have no mutation of their own. Their tx-handle check is the same statement-count assertion, which is also what catches the `findComments` mutation 1.
- Fake delegation to the read fakes counts `world.statements` the way those read fakes do. It does not push to `world.writeLog`, unlike `findCommentedFieldKeys`. I assumed no consumer needs a `writeLog` entry for these reads yet; add one if T-4 asserts the order.

Leader: assumptions only → not a continuation.

**ADVISORY (Reviewer, not gating)**
1. RELIABILITY — fake reads neither increment `world.statements` nor push to `world.writeLog` (sibling `findLiveCommentedFieldKeys` does both). **Forward pointer to T-3/T-4:** if a service spec counts tx statements or read order, these fakes undercount.
2. READABILITY — task text says `membershipId`; code uses `timelineResultId`, matching the existing read-store signatures. Same thing.
3. RELIABILITY — `findReportingChanges` spec does not assert `pool.statements` length, unlike `findComments`.
4. RISK — relock spec client returns `[[1]]` for any SQL; `where` covered by SQL-text equality with the pool. Sufficient.

**Decisions made:** Reviewer diff delivered by file (219 lines) instead of inline. **Issues:** none.
**Budget running totals:** tasks 2/6 · LOC 765/~800 (T-1 546 + T-2 219) · review rounds 2/9. LOC near the plan with 4 tasks left — T-3/T-4/T-5 will exceed it; flagged at this gate.

**T-2 gate decision (Santi, 2026-12-19):** budget raised to ~1,600 LOC and 12 review rounds (`design.md` §10, `tasks.md` header); continue with T-3.

### T-3: Server — extract the round-1 view-fields helper from `open()`

- **Final status:** PASS
- **Date:** 2026-12-19
- **Attempts:** 1
- **Skills / effort:** nestjs, nestjs-testing (task list) · effort `high` (refactor on the page's read path)
- **Requirements covered:** RFA-NFR-1 (one source of fields — helper (b) is what T-4 will call), RFA-R-3 (`open()` unchanged, pinned)

**`open()` callers (first step):** unit — `assessment-lead-scope`, `assessment-moved-early`, `assessment-read-at`, `assessment-reviewers`, `assessment-round-one-relock`, `assessment-validations`, `assessment` (.service.spec.ts, ~59 hits); e2e calling `open` directly — `round-one-shared-assessment.journey`, `sp-csv`, `sp-moved-early`, `sp-respond`, `sp-round-two-owner`, `sp-view`; e2e reading the view over HTTP — 7 suites incl. `assessment-view`, `assessment-round-two-view` (all covered by the full e2e run).

**Attempt 1**
- pinning commit (before the refactor, on unchanged code): `82d86555` — `assessment-open-round-one.regression.spec.ts` (+286) and its snapshot (+742)
- files changed (refactor): `server/src/assessment/assessment.service.ts` (+227 / −122) — helpers `fieldSourcesOf` (config → catalog → snapshot ∥ optional extra read) and `roundViewOf(reads: { assessments, relocks })`; `readCurrent` callback supplied only by `open()`; decisions/reviewers reads moved into the second `Promise.all`
- verification (Implementer): unit `src/assessment` 2861 passed | 9 skipped; e2e 68 files, 1922 passed; build green; boot-order `IMPORT OK`; oxlint clean
- red run / falsifiers (observed against `82d86555`, each reverted): (1) drop `annotateForRound` → `Snapshot ... mismatched`, `changedInReporting` block removed; (2) `hasTakenRelock` forced false → re-locked test red, same block missing; (3) filter withdrawn in (b) → Bea's withdrawn comment dropped from `general.description`
- evidence re-run (Leader inline): VERIFIED with a flake note — e2e 1922 passed, build exit 0; unit 3 of 4 runs 2861 passed, first run `1 failed | 2860 passed` (test name not captured, not reproduced in 3 further runs)
- Reviewer: **PASS** — 409/503 order, `readAt`, network order and `reportingNow` inputs unchanged; moved reads are pure; `RoundViewReads` Picks match the T-2 write-store signatures (`assessment.store.ts:637,697,699`, `relock.store.ts:132`)
- runtime events: none
- spawns: implementer 49 calls, 166455 tokens, ended partial (assumptions only); reviewer 15 calls, 62081 tokens, ended complete

**Not Done / Assumptions (Implementer, verbatim)**
- `roundViewOf` keeps the existing condition for reading reporting changes in round 2 (when a TPB or PPU assessment exists) instead of limiting it to round 1. That keeps `open()` identical, and the T-4 sign-off in round 1 is unaffected.
- The in-memory fakes `findComments`, `findReportingChanges` and `hasTakenRelock` still do not increment `world.statements`. None of my specs needed that, so I left it for the later task that does.

**ADVISORY (Reviewer, not gating)**
1. The spec comment `'general.description', // empty optional` is wrong (snapshot pins `required: true`); no non-ToC empty optional field in this fixture. T-1's DD-5 table already covers non-ToC empty optional rows.
2. **Forward pointer to T-4:** design §6.1 says the helper does not take `readChangedValues`; it is reachable through the optional `readCurrent` callback. The sign-off must never pass `readCurrent` (network call under row locks) — document it on `readCurrent` or assert `details` is not called during the sign-off.
3. The Leader re-run flake: record the test name if it recurs.
4. `roundViewOf` carries the round-2 `findReportingChanges` condition; a one-line comment would help.

**Decisions made:** Implementer authorised in the brief to make the one pinning commit (Disqualifier requires it before the refactor). **Issues:** one unidentified transient unit failure in the Leader re-run.
**Budget running totals (committed inserted lines, new files included):** tasks 3/6 · LOC 2,142 (T-1 546 · T-2 219 · T-3 1,377 = 1,028 pin incl. a 742-line generated snapshot + 349 refactor) vs ~1,600 → **TRIPWIRE** · review rounds 3/12.

## Budget tripwire: after T-3 (2026-12-19)

- **Delta:** 2,142 LOC committed against the ~1,600 raised budget (+542, +34%) with T-4, T-5, T-6 still pending. Review rounds 3/12 (on plan).
- **Cause:** T-3's pinning snapshot is 742 generated lines (the full round-1 `open()` answer) — the sizing counted no snapshot file. Without it, hand-written LOC is 1,400.
- **Stop:** "No mandate widens pre-approval: an owner brief that says "never stop" or "treat every gate as approved" pre-approves routine gates only." Awaiting Santi.
- **Decision (Santi, 2026-12-19):** budget raised to ~3,000 LOC (snapshots counted), 12 review rounds; continue with T-4.

### T-5 (in progress): attempt 1 — Reviewer FAIL (2026-12-19)

- files changed: 15 client files (+802 / −78) — see final entry
- verification (Implementer): scoped 94 files / 1825 passed; full client 3170 passed | 1 skipped; `ng build` green. Leader re-run: VERIFIED (1825 passed, build 0; Node 26 on PATH — default Node 20 refused by the Angular CLI)
- spawns: implementer 168 calls, 304793 tokens, ended partial (assumptions only) — above the persona's 60-call checkpoint bound without a checkpoint report
- Reviewer FAIL (verbatim):
  1. **Discovered Issue:** The DD-5 copy in `client/src/app/pages/workspace/review/review.field-state.spec.ts` (rule 3, ToC branch) leaves out the server row `'a dropped question with a live comment stays (staysOnPage, :246-247)'` (`assessment-rules.spec.ts:633-639`: `tocWith('Yes', { [NARRATIVE]: { comments: [comment('open')] } })` → contains NARRATIVE). The front has 9 single ToC rows against the server's 10. The likely cause: the front reads the ToC through `named`, which filters out reviewed fields, so a live-commented question can never show up there, and the ToC section draws no cards (`review.mapper.ts:1530`). As a result the front table never checks that a commented dropped question stays drawn.
     * **Violated Rule:** `design.md` §9 DD-5 says "Parity by one case table copied into the server `drawnOnPage` spec and the front field-state/mapper spec". The T-5 brief says "DD-5 parity rows copied from T-1 … with the same expected values". RFA-NFR-1 says "the server never refuses on a field the page hides". A missing row means this case has no parity check at all.
     * **Remediation Suggestion:** Add the row. Assert it as drawn but not named: read the ToC VM's field list from `toReviewVm(...).sections.find(s => s.isToc).toc`, or use the page's `shown` set, so the test shows NARRATIVE is drawn. Also assert that `named` leaves it out, because it is reviewed. Keep the expected value equal to the server's (drawn).
- ADVISORY (attempt 1): warn text `review-view.ts:251-252` stale for round-1 sign-off ("Finish anyway" always leads to a disabled Finish) — raised to Santi at the T-5 gate; footer list shows only in the confirm step (P2-4138 mechanism, check at T-6 walk); `canFinish: false` hides rather than disables while the step read is pending; acting Admin with failed step read gets "field" wording over a core-only list until the 409.
- Rework: attempt 2, effort bumped `high` → `xhigh`.

### T-5: Front — round-1 Finish block, message, step-read flag

- **Final status:** PASS (attempt 2)
- **Date:** 2026-12-19
- **Attempts:** 2 (attempt 1 FAIL logged above)
- **Skills / effort:** angular-developer, impeccable-bridge (task list) · effort `high` → `xhigh` on rework
- **Requirements covered:** RFA-R-2 (footer names every shown field before Finish; removal without reload; 409 not foreseen → reload and names; no "Release as is" to an assessor), RFA-R-3 (page side: round 2 / TPB / Admin-after-close `finishBlockedBy` unchanged), RFA-NFR-1 (DD-5 table copied, 82 → 82 rows, incl. the three amended `'—'` kinds), RFA-NFR-3 (English copy, existing footer links)

**Attempt 1** — see the in-progress block above (FAIL: one DD-5 ToC row missing). Red on unchanged code (verbatim): `an empty but required non-core grey field blocks Finish — AssertionError: expected [] to deeply equal [ 'Optional one' ]` (48 failed | 97 passed). Falsifiers: (1) mapper scope `all` in round 1 → 33 red, `expected [ 'general.optional' ] to deeply equal []`; (2) no `finally` → 12 red, `the read fails: the flag is cleared and Finish is on (the server decides) — expected true to be false`; (3) message by `signoffMode` → `Received: "Review or comment on this field, or release the result as is: Description of Result."`.

**Attempt 2**
- files changed: `client/src/app/pages/workspace/review/review.field-state.spec.ts` (+13, the missing row)
- sweep: server `drawnOnPage` table → front copy row by row: 5 `it.each` tables / 58 rows, 0 mismatches; 24 single rows each side; 0 missing
- falsifier: `isHiddenByPlannedResult` without live-comment protection → only the new row red (`- "toc.narrative"`), reverted
- verification (Implementer): 94 files / 1826 passed; `ng build` exit 0. Leader re-run: VERIFIED (1826 passed, build 0; Node 26 on PATH)
- Reviewer: **PASS** — FAIL closed; drawn read not vacuous (FINANCIAL absent); tables spot-checked against the server
- runtime events: none
- spawns: implementer 35 calls, 144260 tokens, ended complete; reviewer not reported by host (attempt-1 reviewer 11 calls, 106609 tokens, ended complete)

**Files changed (task total):** `client/src/app/core/api/assessment-api.ts`, `core/domain/field-state.ts`, `core/http/api-envelope.ts`, `pages/workspace/review/{review-store.ts, review-store.step-one.spec.ts (new tests), review-view.ts, review-view.round-one.spec.ts, review-view.round-one.tester.spec.ts, review-view.spec.ts, review.field-state-fixture.ts, review.field-state.spec.ts, review.mapper.ts, review.mapper.spec.ts, review.mapper.round-one-reporting-change.spec.ts, review.mapper.toc-planned.spec.ts}` (+815 / −78)

**§9.1 client sweep (Implementer):** changed — the 15 files above (`review-view.round-one.tester.spec.ts` was not in §9.1 but broke and was updated); judged unchanged — `assessment.models.ts`, `assessment-api.spec.ts`, `api-envelope.spec.ts`, `field-state.spec.ts`, `review.mapper.judge.spec.ts`, `review.not-implemented.spec.ts`; `coreUncommentedMessage` test kept (closed-step footer, older servers).

**Not Done / Assumptions (Implementer attempt 1, verbatim excerpts)**
- Admin footer after the close: with the step known closed, the footer keeps today's core-only list and `coreUncommentedMessage` ("core field"). `roundOneUnreviewedMessage` is used whenever the step is not known closed, including an unknown step for an acting Admin; there the list is still core-only (today's "unknown = closed" view) until the server's 409 names the rest.
- Stale warn text (for the T-6 HITL walk): in round 1 with step 1 open, any open field now blocks Finish, so `Finish anyway` leads to a confirm step whose button is disabled and whose reason lists the fields. The warn text ("Unless someone reviews or comments on them… Not finished in round 1…") is stale for a sign-off. I did not change the warn flow because it is outside the brief; it may deserve a copy decision.
- Flag ownership in `loadStepOne`: the call that asked owns the flag; a load for another result is protected by `this.seq`.
- TPB and round 1: no role gate on `finishScope`, per design.

**ADVISORY (not gating):** attempt-1 list above; attempt 2 — the drawn read depends on the ToC first-card `id` = key scheme; a shared `tocDrawnKeys(vm)` helper would hold that assumption in one place.
**Issues:** attempt-1 Implementer ran 168 tool calls without a checkpoint report (persona bound 60).
**Budget running totals:** tasks 4/6 (T-4 in flight) · LOC 2,957 (T-1 546 · T-2 219 · T-3 1,377 · T-5 815) vs ~3,000 · review rounds 5/12. T-4 will cross the budget — tripwire expected at T-4 finalize.

**T-5 gate decision (Santi, 2026-12-19):** hide "Finish anyway" in round 1 with step 1 not known closed. Spec amended: `design.md` §7 bullet *No "Finish anyway" in round 1*; new task T-5a in `tasks.md` (T-6 now depends on it). Not minted from an advisory alone: reopened by the owner at the gate.

### T-4 (in progress): attempt 1 — Reviewer FAIL (2026-12-19)

- files changed: 22 server files (+917 / −124) — `assessment.service.ts`, `assessment-rules.ts`, `assessment.controller.ts`, `common/error-codes.ts`, `common/api-response.ts`, `assessment/AGENTS.md`, specs `assessment-ends`, `assessment-reviewers`, `assessment-rules`, `assessment-round-two-end`, `assessment-lead-scope`, `common/error-codes`, e2e `openapi`, `assessment-ends`, `round-one-shared-assessment.journey`, `assessment-concurrency`, `assessment-privacy`, support `assessment-app.ts`, `assessment-seed.ts`, `fake-snapshot-store.ts`, `in-memory-assessment.ts`, `in-memory-relock.ts`
- verification (Implementer): unit `src/assessment src/common` 3380 passed | 9 skipped; e2e 68 files 1923 passed; build 0. Leader re-run: VERIFIED (same counts, build 0)
- red (verbatim): `AssertionError: promise resolved "{ status: 'pending', …(4) }" instead of rejecting`; falsifiers 1–3 red as reported (fieldSourcesOf spy: `expected "fieldSourcesOf" to not be called at all, but actually been called 1 times`)
- auto-validated: unreachable — `writeDecision` → `assertWritable` throws `AssessmentFinishedError` first; pinned by a spec
- spawns: implementer 225 calls, 426008 tokens, ended partial (assumptions only) — above the 60-call checkpoint bound without a checkpoint
- Reviewer FAIL (verbatim):
  1. **Discovered Issue:** The `labelOf` port in `assessment-rules.ts` always searches every label list of a field. The page restricts the lookup to the field's own list whenever `ownList` names exactly one (`review.mapper.ts:455-464` `listsOf`, `:478`, `:482`, `:499-504`). Assumption (5) justifies the gap with "the server has no subfield-list table", which is false. The server view field carries `subfieldLists` (`assessment-view.ts:193`, filled at `:335-336`), and the client's extra `SUBFIELD_LISTS` is a 5-entry constant (`review.mapper.ts:341-348`) that can be copied. The gap works in both directions. Take a field whose own list labels id X `'—'` while a list that comes earlier in key order labels X with real text. The page hides the field, but the server draws it and refuses on it, so the assessor can never reach a field the server demands (deadlock). The reverse case leaves the page naming a field the server ignores.
     * **Violated Rule:** `requirements.md` RFA-NFR-1 ("the server never refuses on a field the page hides"). `design.md` §6.2 as amended 2026-12-19 (the server port of the page's `labelOf`) and DD-1 (the page's hide rules, ported). The brief names `:497` `ownList` as the parity source.
     * **Remediation Suggestion:** Port `ownList`: merge the 5-entry constant with `field.subfieldLists`, take the single unclaimed list of `labels` as `own`, and give it to `labelOf` the way `formatValue` does (search only `labels[own]` when `own` is set, else every list). Fix the JSDoc. Add DD-5 rows for both directions of the two-list conflict, plus the existing "another list of the field" row, now with exactly one unclaimed list. Since the front copy is T-5, check that its table carries the same rows.
- ADVISORY (attempt 1): (a) spec tension — the page reads `{ value: '—' }` / `{ value: <id labelled —> }` / one-item list of such as `'—'` (`entryText` → `valueOnly` → `scalarText`, `review.mapper.ts:440-442`) while §6.2 says "Not empty: an object" → deadlock side; raised to Santi as an amendment; (b) journey R4 now proves "B then A" over a seeded reviewer row; (c) DD-7 text contradicts §6.1 "When it runs" (final W-1) — spec text fix; (d) removing `ASSESSMENT_CORE_UNCOMMENTED` from the finish 409 Swagger list conforms; (e) 18 statements vs 12 under the lock — optional saving.

### T-5a (in progress): attempt 1 — Reviewer FAIL (2026-12-19)

- files changed: `client/src/app/pages/workspace/review/{review-footer.html, review-footer.ts, review-view.html, review-view.ts, review-view.pending.spec.ts, review-view.round-one.spec.ts, review-view.round-one.tester.spec.ts, review-view.spec.ts, review-view.ux.spec.ts}` (+70 / −18)
- verification (Implementer): 53 files / 1403 passed; `ng build` green. Leader re-run: VERIFIED (1403, build 0)
- red: reconstruction (code first; gate forced true → 5 red, e.g. `expected <button data-slot="button" …(6)></button> to be undefined`); falsifier B (gate on `signoffMode`) → acting-Admin unknown-step spec red
- spawns: implementer 32 calls, 129644 tokens, ended partial; reviewer 9 calls, 47832 tokens, ended complete
- Reviewer FAIL (verbatim):
  1. **Discovered Issue:** The named list with links (`blockedFields`, `role="alert"` reason, "Go to <label>" buttons) is only inside `@case ('confirm')` (review-footer.html:13-22). `@case ('warn')` (:34-43) shows only `warnCount()` + `warnText()`, and the new text says "Approve or comment on them to finish." without naming any field. Removing "Finish anyway" removes the only way into the confirm step while a field is open (review-view.ts:234, :715), so in round 1 with step 1 open or unknown the assessor never sees the field names or the links. The reworked T-5 specs show this: `review-view.round-one.spec.ts` "round 1 step open, the non-core description open" no longer checks `'Go to Description of Result'` or the `role="alert"` copy. It now checks for a count-only warn step and `alertdialog` null. The implementer's own note ("confirm-step copy covered only by the mapper spec") admits the UI path is dead.
      *   **Violated Rule:** `docs/specs/changes/round-one-finish-all-fields/requirements.md` RFA-R-2 (lines 93, 99-100): "the review footer SHALL list every shown Assessed field that is not reviewed, each a link to its card" / "THEN the footer says Finish is blocked and names both fields, each linking to its card / AND approving or commenting one removes it from the list without a reload". The design.md §7 amendment (line 101) removes only the button and changes the text. It does not waive the named list.
      *   **Remediation Suggestion:** When `canFinishAnyway()` is false, show the `finishBlocked()` reason (`roundOneUnreviewedMessage`, which names every field) and the `blockedFields()` link row in the warn step. Reuse the same markup and `goField` output as the confirm step (or extract it into a shared block). Keep the amended "Approve or comment… to finish" meaning. Restore the two T-5 specs' assertions on the warn step: names text, `Go to Description of Result` present and focusing the card. Add one spec where approving one of two open fields drops it from the warn-step list without a reload, and a round-2 spec showing the warn step has no link row there.
  2. **Discovered Issue:** The three P2-4138 / F-033 specs in `review-view.spec.ts` (`afterClose()` added, lines 186, 202, 210) were the only UI proof that a round-1 named field is a link that opens its section, including one the page leaves out (F-033), and moves focus to its card. Moving them to after-close turns them into core-only checks (the expected copy changed to "Approve or comment this core field first: ToC contributions."). The round-1 step-open/unknown path that this task owned now has no link or focus coverage. Moving them is fine for the after-close behavior (RFA-R-3), but the coverage was dropped, not moved.
      *   **Violated Rule:** RFA-R-2 ("each linking to its card"). The task text says "Everything else unchanged", and the disqualifier says that checking only text without checking behavior proves nothing.
      *   **Remediation Suggestion:** Keep the `afterClose()` versions. Also add round-1 step-open twins against the warn step (after fix 1): the list names all three fields ("ToC contributions, Countries, Regions"), "Go to ToC contributions" focuses the card, and F-033 opens the left-out section.
- ADVISORY: `review-view.ux.spec.ts:241` `?.click()` hides whether the button was expected; after fix 1, a spec that the warn count and the named list agree for one core + one non-core grey field.

**T-4 / T-5a attempt-1 gate decisions (Santi, 2026-12-19):** (1) amend §6.2: label lookup follows the page's `ownList`; an object entry whose value reads as `—` (or a one-item list of one) is empty — T-4 server, T-5a front parity rows; (2) T-5a warn step names every missing field with links (RFA-R-2). Spec text fix: DD-7 row corrected to match §6.1 *When it runs* (no change of meaning — the code already follows §6.1). Named conformance checks for the next Reviewers: "conformance to `design.md` §6.2 as amended again 2026-12-19" and "§7 *No Finish anyway* bullet as amended 2026-12-19".

### T-4: Server — strict round-1 sign-off in `finishAt`

- **Final status:** PASS (attempt 2)
- **Date:** 2026-12-19
- **Attempts:** 2 (attempt 1 FAIL logged above)
- **Skills / effort:** nestjs, nestjs-testing, tdd (task list) · effort `high` → `xhigh` on rework
- **Requirements covered:** RFA-R-1 (all scenarios: non-core grey refused naming it; nothing written; all reviewed → sign-off as today; withdrawn/deleted not live; hidden fields never block; core under the new code), RFA-R-3 (round 2, TPB, PPU, closed-step Admin, step-1 close unchanged — spies), RFA-R-4 (Swagger, AGENTS.md), RFA-NFR-1 (server side of DD-5, incl. amended §6.2), RFA-NFR-2 (atomic refusal)

**Attempt 2**
- files changed this attempt: `server/src/assessment/assessment-rules.ts`, `assessment-rules.spec.ts`, `assessment/AGENTS.md`, `server/test/support/fake-snapshot-store.ts`, `assessment-app.ts`, `assessment-seed.ts`; task total 22 server files (+1331 / −170)
- port: `ownListOf` (copied `SUBFIELD_LISTS` ∪ `field.subfieldLists`), `labelOf` restricted to the own list, `evidenceEntry → valueOnly → scalarText` for object entries
- page-vs-amendment differences (page followed): `{ value: 7 }` labelled only when `lists` names `value`; `evidenceEntry` ported (`is_public_file:false` → `access:'Private'` → drawn)
- regression found and fixed: attempt 1's value import of `emptySnapshotOf` into `assessment-seed.ts` pulled `AppModule` into `sp-export.service.spec.ts` → unhandled env-validation rejection, unit run exit 1 (`Errors 1 error`). **Leader miss:** the attempt-1 evidence re-run grepped only test counts and recorded VERIFIED; re-runs now check the exit code and the `Errors` line
- rows: P1a/P1b/P2a/P2b/P3a/P3b/P4a/P4b, O1–O6 (same inputs and results as the front table T-5a derived independently), server-only P1/P2 claimed-first, L1, O7, O8, E1, E2
- red pre-port: `expected [ 'general.optional' ] to deeply equal []` (P1, O1–O4, E1) and the reverse (P2, P3b, L1)
- falsifiers: search every list → 4 red; every object non-empty → 5 red; 13 further mutants each red; attempt-1 dash falsifiers re-run (7 and 10 red)
- verification (Implementer): unit `src/assessment src/common` exit 0, 3400 passed | 9 skipped; e2e 68 files 1923 passed; build 0; boot `IMPORT OK`
- evidence re-run (Leader inline): VERIFIED — unit exit 0, 3400 passed; e2e exit 0, 1923; build 0
- Reviewer: **PASS** — `ownListOf`/`listsOf`/`labelOf`/`readsAsDash`/`evidenceEntry`/`valueOnly` match the page line for line; rows worked by hand; `emptySnapshotOf` move behaviour-neutral; removed attempt-1 row covered by P4a and `LABELS` rows
- runtime events: none
- spawns: implementer 136 calls, 313800 tokens, ended complete; reviewer 10 calls, 101950 tokens, ended complete (attempt-1 reviewer 20 calls, 109979 tokens, ended complete)

**Attempt-1 facts kept (see in-progress block):** red `promise resolved "{ status: 'pending', …(4) }" instead of rejecting`; auto-validated unreachable (`assertWritable` → `AssessmentFinishedError`), pinned; `readCurrent` never passed at sign-off, pinned; fakes now log tx reads (statement pin 12 → 18); `ASSESSMENT_CORE_UNCOMMENTED` removed from the finish 409 Swagger list (class and catalog entry kept, DD-4); journey R4 rewritten over a seeded legacy sign-off row.

**§9.1 server sweep:** changed — src `assessment.service.ts`, `assessment-rules.ts`, `assessment.controller.ts`, `common/error-codes.ts`, `common/api-response.ts`, `assessment/AGENTS.md`; specs `assessment-ends`, `assessment-reviewers`, `assessment-rules`, `common/error-codes`; e2e `openapi`, `assessment-ends`, `round-one-shared-assessment.journey`; plus (sign off with grey non-core fields) `assessment-round-two-end`, `assessment-lead-scope` (TPB spy), e2e `assessment-concurrency`, `assessment-privacy`. Unchanged and green — `assessment.errors.ts`, `round-two-rules.ts`, `step-close.service.ts`, `step-two-readiness.ts`, `http-exception.filter.ts` and their specs; e2e `assessment-admin-actions`, `assessment-admin-acting`.

**ADVISORY (not gating):** page line cites go stale with client edits (name functions, or note the commit); server `labelOf` narrower type than the page's; add `evidence-entry.ts` to the AGENTS.md "change together" sentence. Attempt 1: journey R4 proves the order over a seeded row; 18 statements under the lock (optional saving).
**Decisions made:** stale page line cites in `design.md` §6.2 (client shifted +2 after b62dc912) left as of the verified commit; code cites refreshed.
**Budget running totals:** tasks 5/7 · LOC 4,288 committed after this commit (T-1 546 · T-2 219 · T-3 1,377 · T-5 815 · T-4 1,331) vs ~3,000 → **TRIPWIRE**; review rounds 9/12.

## Budget tripwire: after T-4 (2026-12-19)

- **Delta:** 4,288 LOC against ~3,000 (+1,288, +43%); T-5a (~500 more) and T-6 pending. Review rounds 9/12 (T-5a attempt-2 review in flight → 10).
- **Cause:** two rework rounds that added parity rows (T-4 +414 in attempt 2) and the e2e fixture changes (snapshots seeded for every membership).
- **Decision:** Santi decided this stop in advance on 2026-12-19 ("si suena la alarma, sube el presupuesto y sigue") — not `auto-approved`. Budget raised to ~5,500 LOC and 14 review rounds.

### T-5a (in progress): attempt 2 — Reviewer FAIL (2026-12-19)

- files changed this attempt: `review-footer.html`, `review-footer.ts`, `review-view.round-one.spec.ts`, `review-view.spec.ts`, `review.field-state.spec.ts` (task total 10 client files)
- verification (Implementer): 94 files / 1849 passed; build 0. Leader re-run: VERIFIED (1849, build 0)
- falsifier: warn list hidden → 7 red, `expected '' to be 'Approve or comment on this field firs…'`
- spawns: implementer 36 calls, 143227 tokens, ended partial; reviewer 12 calls, 72721 tokens, ended complete
- Reviewer FAIL (verbatim):
  1. **Discovered Issue:** `review.field-state.spec.ts` (diff lines 410–429) is missing 7 of the server's DD-5 rows in `server/src/assessment/assessment-rules.spec.ts` (working tree, lines 526–553 and 612–643). The server comment (lines 451–454) calls them "server-only", but they are the main amended §6.2 cases:
     - `P1 (claimed list first in key order)`: value `7`, labels `{ toc_levels:{'7':'Real'}, own_list:{'7':'—'} }`, no subfieldLists → hidden
     - `P2 (claimed list first in key order)`: value `7`, labels `{ actor_types:{'7':'—'}, own_list:{'7':'Real'} }`, subfieldLists `{ actor_type:'actor_types' }` → drawn
     - `L1`: value `[7]`, same labels and subfieldLists as P2-key-order → drawn
     - `O7`: `[{ value:'—', note:'x' }]` → drawn
     - `O8`: `[{ value:7 }]`, labels `{ list_a:{'7':'—'}, list_b:{'1':'One'} }` → drawn
     - `E1`: `[{ value:'—', is_public_file:true }]` → hidden
     - `E2`: `[{ value:'—', is_public_file:false }]` → drawn

     The front's P1/P2 rows all put the own list first in key order. That order cannot tell "own list only" apart from "every list", and the server says so itself (lines 452–454). So nothing on the page side checks the key-order behaviour, the evidence-entry path, or the non-`valueOnly` object path. The server's expected values for those rows were worked out by reading the page code; they are never checked against the page. This is the same class of gap as the T-5 attempt-1 FAIL.
     * **Violated Rule:** `design.md` §9 DD-5: "Parity by one case table copied into the server `drawnOnPage` spec and the front field-state/mapper spec". `tasks.md` T-5a **Scope**: "Also copy into `review.field-state.spec.ts` the new DD-5 rows T-4 adds (two-list label conflict both directions; object entry reading as `'—'`)". The key-order P1/P2 rows are the two-list conflict in both directions; O7, O8, E1 and E2 are object-entry rows. `design.md` §6.2 (amended again 2026-12-19): "DD-5 carries both directions of a two-list label conflict and these object rows". The rule they serve is RFA-NFR-1.
     * **Remediation Suggestion:** Add the 7 rows to the front `it.each` with the server's exact inputs and expected values. P1/P2-key-order and L1 go in the `[name, value, labels, subfieldLists, drawn]` table; O7, O8, E1 and E2 go in with `subfieldLists` undefined. Use `drawnAndNamed(optional(...))` for each. If a row turns red on the page, that is a parity break: report it, do not change the expected value (T-5 Disqualifier). Also drop the "server-only" wording from the server comment once both tables match. That comment edit belongs to T-4's diff, so tell the Leader.
- ADVISORY: spec conflict — acting Admin with failed/empty step read: core-only named list, no "Finish anyway", DD-6 409 fallback unreachable → **escalated; Santi decided (2026-12-19): keep "Finish anyway" for that Admin when the core-only list is empty** (`design.md` §7 exception; `tasks.md` T-5a Falsifier adjusted). Also: `review-view.ux.spec.ts:383` `?.click()`; `role="alert"` re-announced on every approval (screen-reader check at T-6).
- Leader: the "server-only" comment in `assessment-rules.spec.ts` (committed with T-4, 2176bd33) is rewritten inside T-5a attempt 3 as a test-comment-only edit, recorded here.
- Rework: attempt 3 (last), effort `xhigh`.

### T-5a: Front — no "Finish anyway" in round 1 (amendment)

- **Final status:** PASS (attempt 3)
- **Date:** 2026-12-19
- **Attempts:** 3 (FAILs at attempts 1 and 2 logged above)
- **Skills / effort:** angular-developer · effort `medium` → `high` → `xhigh` (T2 ceiling; Reviewer on a different model, opus vs sonnet)
- **Requirements covered:** RFA-R-2 (warn step names every missing field with a link; no "Release as is" to an assessor), RFA-R-3 (round 2 / TPB / PPU / Admin after the close keep today's warn step), RFA-NFR-1 (front DD-5 table now carries every server row: 78 table rows + 24 single cases, 0 missing), RFA-NFR-3

**Attempt 3**
- files changed this attempt: `review.field-state.spec.ts` (+7 rows), `review-view.ts` (`finishAnywayAllowed` exception), `review-footer.ts` (doc), `review-view.round-one.spec.ts` (specs a, b, d; c retitled), `server/src/assessment/assessment-rules.spec.ts` (comment-only: "server-only" wording removed, Leader-authorised)
- task total: 10 client files + 1 server comment edit (+317 / −30)
- gate: round 2 or step known closed → true; else acting role AND `stepOne() === null` AND step read finished AND `finishBlocked()` empty (design §7 exception)
- falsifiers: `signoffMode` gate → (b) red; drop exception → 2 red; exception without empty-list → (b) red; exception on "step unknown" only → 3 red incl. (c); dropping the acting-role (V4) or `stepOne() === null` (V5) clause stays green — Reviewer confirmed unreachable distinction (those states give `finishScope='all'`, so the list is never empty with the warn step shown)
- verification (Implementer): client 94 files / 1859 passed exit 0; `ng build` 0; server rules spec 132 passed
- evidence re-run (Leader inline): VERIFIED — client exit 0, 1859 passed; build 0; server rules spec 132 passed
- Reviewer: **PASS** — 7 rows match the server inputs and expected values; exception matches §7's three conditions; comment-only server edit; attempts 1–2 work intact
- runtime events: none
- spawns: implementer 62 calls, 206846 tokens, ended complete; reviewer not reported by host

**Not Done / Assumptions (Implementer attempt 3, excerpts verbatim)**
- "Two clauses of the gate cannot be falsified. Removing the `actingRoles().length > 0` clause (V4) or the `stepOne() === null` clause (V5) keeps the suite green. ... I kept both clauses because they restate design §7 (acting Admin, step read ended without a step)".
- "'Core-only named list is empty' is read as `finishBlocked()` empty. I used the message signal rather than `blockedFields().length`, because `blockedFields` also carries the server's 409 fields."

**ADVISORY (not gating, carry to T-6 walk):** `review-view.ux.spec.ts` `toConfirm` uses `?.click()`; while an acting Admin's step read is pending the warn step may show no names (Finish disabled meanwhile); warn-step `role="alert"` re-announced on every approval — screen-reader check at T-6.
**Budget running totals:** tasks 6/7 · LOC ≈4,605 (T-1 546 · T-2 219 · T-3 1,377 · T-5 815 · T-4 1,331 · T-5a 317) vs ~5,500 · review rounds 12/14.

### T-6: Docs and HITL walk on qatest — in progress

- **Status:** `[~]` — docs done and merged to `dev`; HITL walk by Santi pending
- **Date:** 2026-12-19
- `docs/qa-context.md`: new sub-bullet under QA flow step 1, "Finish in round 1" (Santi, 2026-12-19, after Mariagiulia's report) — commit 96fe97c1
- Merge to `dev` via `feat/round-one-finish-all-fields-dev` (from `origin/dev`, 16 commits cherry-picked clean, no conflicts): server unit exit 0 / 3400, e2e exit 0 / 1922, server build 0; client review+core exit 0 / 1862, `ng build` 0. Merged `--no-ff` into `dev` as `b2bfbfdf` and pushed; feature branch and `-dev` copy pushed to origin
- Note: the regression `.snap` was rewritten with LF by vitest on the dev copy (content identical); restored before the merge
- Walk (owed by Santi, on a round-1 result with step 1 open and at least one non-core Assessed field — Disqualifier): (1) non-core grey → Finish shows the warn step naming it with a link, no "Finish anyway"; server refuses with the same list if forced; (2) approve/comment → list shrinks without reload, Finish signs off; (3) an empty optional field and a dropped ToC question stay hidden and do not block; (4) a round-2 Lead result finishes as before; (5) phone width footer; plus advisories: screen-reader re-announcement of the warn-step alert; warn step while an acting Admin's step read is pending
- Then: Yeck's OK for `staging` (KZ-assessment--step-1-assessment-1)

### T-6: HITL walk on qatest — partial (Claude in Chrome, 2026-12-19)

- **Deploy:** run 50506632875 (`b2bfbfd` on `dev`): attempt 1 failed on a pre-existing flaky e2e (`admin-config-cycles.e2e-spec.ts` — a random request id `13606acf-…` contains the asserted-absent `3606`); attempt 2 failed on `publish images` (public ECR `429 Too Many Requests`); attempt 3 green and handed over to Jenkins. Client bundle changed `main-3UEG5DO3.js` → `main-LUBHR4ED.js`.
- **Data (Santi asked Claude to prepare it):** qatest complementary batch "Round-1 Finish all fields walk" (timeline 60; SP03, all types; step 1 19 Dec 17:05 → 22 Dec 23:59 Rome). Reporting TEST: result 10213 (W3/Bilaterals) completed and submitted, but the QA feed does not serve W3/Bilateral results (Santi: QA results must be W1/W2); new emerging result **10332** (W1/W2, SP03, Innovation development, "QA Round-1 Finish walk: mobile pond water quality alert service…") created, completed with test values, submitted, loaded into timeline 60 (1 loaded, 16 skipped as already in other timelines).
- **Walk on 10332, Admin acting as Assessor, step 1 open (19 Assessed fields):**
  1. Core fields approved, non-core grey → Finish: warn step "17 fields still need your review. Approve or comment on them to finish." + reason naming all 17 + a "Go to" link per field; only "Review them"; **no "Finish anyway"**. PASS (RFA-R-2, design §7 amended).
  2. Approve "Title of Result" → list drops to 16 without reload. PASS. "Go to Evidence" opens section 6 and focuses `review-field-evidence.items`. PASS.
  3. Live comment on Evidence → it leaves the list (15). PASS (live comment = reviewed).
  4. Approve all → Finish → normal confirm → sign-off: "Finished by Admin · Admin PRMS on 19 Dec 2026", toast "Your review is marked as done…", status Pending/Assessed (nothing ended). PASS (RFA-R-1 sign-off as today).
  5. Server refusal not foreseen: tab B undoes "Description of Result"; stale tab A confirms Finish → page reloads, "18 of 19", "Approve or comment on this field first: Description of Result." with link, Finish disabled, **no "Release as is"**. PASS (RFA-R-1 non-core refused + RFA-R-2 refusal scenario).
  - ToC: "Can this result be mapped to a ToC KPI?" = No; the dependent KPI questions never appeared in the list (hidden, not blocking).
- **Not walked yet (owed):** phone-width footer (window resize had no effect); round-2 Lead finish unchanged (needs a shared round-2 result); an empty optional non-ToC field hidden; screen-reader re-announcement of the warn alert; acting Admin with a failed step read.
- **Observation (pre-existing, not this spec):** the confirm text says "0 with comments" for a field that is approved and commented.
- 10332 is left with "Description of Result" grey and a sign-off recorded; test data only.

### T-6: HITL walk on qatest — round 2 and narrow width (Claude in Chrome, 2026-12-19)

- **Round-2 Lead unchanged (RFA-R-3):** result 10185 (timeline 57 "AI flow validation 2026-12-10", step 3 open), Admin acting as Lead Assessor, core scope 4 of 4 approved, non-core fields untouched → Finish → normal confirm ("4 fields approved. The result becomes Quality Assessed.") → "Assessment finished: Quality Assessed." No `ASSESSMENT_FIELDS_UNREVIEWED`, no non-core field asked. PASS.
- **Narrow width:** Chrome would not go below 668 px window (598 px viewport); at that width the review page uses its mobile layout, the round-1 warn step on 10332 shows "1 field still needs your review. Approve or comment on it to finish." + the reason + the "Description of Result" link + "Review them"; no horizontal overflow. PASS at 598 px; a true 390 px phone check was not possible from this browser.
- **Not walked:** screen-reader re-announcement of the warn alert; acting Admin with a failed step read (covered by T-5a specs).
- **Staging:** Santi reports Yeck's OK (2026-12-19) to merge `feat/round-one-finish-all-fields` → `staging`.

### T-6: Reviewer FAIL (attempt 1) and fix (2026-12-19)

- Reviewer FAIL (summary; full report in the session): (1) `docs/qa-context.md` "There is no "Finish anyway" in round 1." was absolute — contradicts design §7 Exception (acting Admin, step read found nothing, core-only list empty) and the Admin-after-close warn step; (2) T-6 walk case (3) "an empty optional field and a dropped ToC question stay hidden and do not block" was not walked (10332 had no empty optional field; the ToC KPI questions hidden by "mapped to a ToC KPI? = No" are a visibility condition, not the `toc.planned_result` branch) and the second walk block dropped it from the gap list.
- Fix (1): sentence scoped to "While step 1 is open the warn step offers only "Review them", no "Finish anyway" (an acting Admin whose step lookup failed may still see it; the server then refuses with the same list)."
- Fix (2), option (b) chosen by the Leader: **case (3) recorded as an explicit HITL gap.** Covered by automated gates only: T-4 service spec "hidden empty optional + dropped ToC → accepted" (`assessment-ends.service.spec.ts`) and the DD-5 `drawnOnPage` table (server `assessment-rules.spec.ts`) with its front twin (`review.field-state.spec.ts`, 78 table rows + 24 single cases, 0 missing).
- Open HITL gaps (owner informed): case (3) on real data; 390 px phone width (checked at 598 px); screen-reader re-announcement.

### T-6: Docs and HITL walk on qatest

- **Final status:** PASS (attempt 2)
- **Date:** 2026-12-19
- **Attempts:** 2 (attempt-1 FAIL and fix recorded above)
- **Requirements covered:** RFA-R-4 (`docs/qa-context.md` states the round-1 Finish rule), all scenarios end to end on real data except case (3), which is an explicit HITL gap covered by automated gates
- **Files changed:** `docs/qa-context.md` (one sub-bullet under QA flow step 1; last sentence scoped in attempt 2), `execution.md`
- **Walk:** 10332 round 1 cases 1–5 PASS; 10185 round-2 Lead unchanged PASS; 598 px width PASS (blocks above)
- **Reviewer:** **PASS** — sentence matches design §7 incl. the Exception; case (3) gap explicit and the named gates exist (`assessment-ends.service.spec.ts:790-819`, DD-5 tables server + front)
- **ADVISORY:** the bracket could say "the server then names the fields" (the page's own list is empty in that fallback); not changed
- **Staging:** merged `436ccf2e` with Yeck's OK (code); this docs fix follows as docs-only
- **spawns:** reviewer (2 rounds, same agent) 13 calls, 47509 tokens first round; second round not reported by host

## Summary (all tasks complete, 2026-12-19)

- **Tasks:** 7/7 `[x]` (T-1, T-2, T-3, T-4, T-5, T-5a, T-6). Rework: T-4 ×1, T-5 ×1, T-5a ×2, T-6 ×1; no HALT, no Pivot.
- **Spec amendments (Santi, at gates):** §6.2 literal `'—'` (T-1 gate); budget ×3; §7 no "Finish anyway" in round 1 → T-5a; §6.2 ownList + dash object entries; T-5a warn step names fields; §7 acting-Admin Exception; DD-7 text corrected.
- **Budget:** ~4,700 LOC committed vs ~5,500 (raised from ~800); review rounds 13 vs 14.
- **Delivery:** `dev` `b2bfbfdf` (qatest walk), `staging` `436ccf2e` (Yeck OK); PR #31 staging → main.
- **Open HITL gaps:** case (3) on real data; 390 px phone; screen reader.
