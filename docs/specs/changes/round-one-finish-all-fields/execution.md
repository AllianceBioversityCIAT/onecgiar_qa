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
