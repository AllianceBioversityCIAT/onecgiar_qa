# Round 1 Finish needs every field reviewed — Design

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/round-one-finish-all-fields` |
| Requirements | `requirements.md` (Phase 1 approved by Santi, 2026-12-19) |
| Depth | Standard |
| Approval Mode | gated |
| Version | v3 — after Judgment Day fix round 2 (`judgment.md`: J-1..J-3 fixed in v2; J-9..J-13 fixed in v3) |
| Verified at | `1e3a1f4d` (`origin/staging`) |
| Backend route | nestjs + nestjs-testing (rule and service change in an existing module; no new endpoint, no schema) |
| Design route | n/a — no new UI; the existing footer reason and field links are reused |

## 1. Executive summary

At a round-1 sign-off the server builds **the same fields the review page receives** (the view `open()` builds, through one shared helper) and keeps those the page draws, using the page's own three hide rules on those fields. Any of them neither green nor carrying a live comment refuses Finish with 409 `ASSESSMENT_FIELDS_UNREVIEWED` and its `fields`. The page, in round 1 as an assessor, blocks Finish on every shown Assessed field instead of only core ones, without un-hiding anything.

## 2. Architecture overview

| Layer | Today | After |
|---|---|---|
| Service, view assembly (`open()`) | builds config, catalog, snapshot, reporting changes, comments → `buildAssessmentView` → `annotateForRound` inline | the field-building part moves to one private helper used by `open()` and by the sign-off (no behavior change for `open()`) |
| Rule (`assessment-rules.ts`) | `endOnFinish` (core), `unreviewedKeys` (all Assessed) | + `drawnOnPage` (pure, over view fields): the page's three hide rules |
| Service (`finishAt`, round-1, step not closed) | `endOnFinish(coreStates)` → `ASSESSMENT_CORE_UNCOMMENTED` | `unreviewedKeys(drawn Assessed keys, state, live)` → `ASSESSMENT_FIELDS_UNREVIEWED` |
| Page (`field-state.ts` reader, `review.mapper.ts`) | round 1 `blocksFinish` = core only | round 1, step not taken as closed (any role): every shown Assessed field not handled |
| Page messages (`review-view.ts`, mapper) | `coreUncommentedMessage` (footer `:270`, refusal `:774-786`) | `roundOneUnreviewedMessage` for both; `fieldsUnreviewedMessage` ("or release as is") only for the Admin after the close |

## 3. Directory structure (touched)

```text
server/src/assessment/assessment-rules.ts              (+ drawnOnPage)
server/src/assessment/assessment.service.ts            (view-fields helper extracted from open(); round-1 sign-off branch of finishAt)
server/src/assessment/assessment.store.ts              (write store: findComments, findReportingChanges via tx reads)
server/src/assessment/relock.store.ts                  (relock write store: hasTakenRelock read)
server/src/common/error-codes.ts                       (ASSESSMENT_FIELDS_UNREVIEWED message: role-neutral)
server/src/assessment/assessment.controller.ts         (Swagger text)
server/src/assessment/AGENTS.md                        (finish rule note)
client/src/app/core/domain/field-state.ts              (no rule change; reader scope documented)
client/src/app/pages/workspace/review/review.mapper.ts (finish scope passed to the field reader; message)
client/src/app/pages/workspace/review/review-view.ts   (message selection, footer + refusal)
client/src/app/pages/workspace/review/review-store.ts  (round-1 Finish waits for the step state, acting Admin)
docs/qa-context.md
```

## 4. Data model

No change. No migration.

## 5. API design

| Endpoint | Change |
|---|---|
| `POST /timelines/:t/results/:c/assessment/finish`, round 1, step not closed | Refusal moves from 409 `ASSESSMENT_CORE_UNCOMMENTED` (core keys) to 409 `ASSESSMENT_FIELDS_UNREVIEWED` (`error.fields` = every drawn Assessed key not reviewed, in view order). Can now also answer the view's own 409/503 (no field configuration, catalog unavailable, snapshot missing) — the same answers the page got when it loaded. Success answer unchanged |
| Same endpoint, other paths | Unchanged (RFA-R-3) |
| `ASSESSMENT_FIELDS_UNREVIEWED` message | Role-neutral ("Some fields are still grey with no comment. Approve or comment on them."). Clients pick their copy from the code + context; the text is a fallback |

## 6. Backend module design

### 6.1 One source of fields (fixes J-1, J-2, J-3; v3: J-10, J-12)

The **round-1 slice** of `open()` becomes a private helper used by `open()` and by the sign-off: `configOf` + `catalogOf` + `snapshotOf` + the assessment's comments (`findComments`, withdrawn included, deleted excluded — P-6) and validations → `buildAssessmentView` → `annotateForRound` with round-1 inputs (the Reporting-change tag is set there, `assessment-view.ts:837-847`, `:863`; source `hasTakenRelock` → `findReportingChanges`). It does **not** take `readChangedValues` (the live Reporting `feed.details` call that only fills the current value, not the tag) nor `checkReportingChanges` (PPU only); `open()` keeps calling those itself. `readAt` stays in `open()`. `open()`'s answer is unchanged (regression spec in T-2).

**When it runs (J-10, final W-1).** Two parts, so no network read and no second pool connection happens while the row locks are held:
- **Before the unit of work**, only when the membership is round 1 and the pre-lock step judgment (the same `timing` / `writeDecision` facts `finishAt` already reads) says step 1 is not closed: `configOf`, `catalogOf`, `snapshotOf` (pool + network; the snapshot of a load is immutable). Round 2, TPB, PPU and a closed step skip them, so they gain no failure mode (RFA-R-3).
- **Inside the unit of work**, in the sign-off branch (`:1302` false), through the **transaction store**: comments (`findComments`), validations, live comment keys, relock state and reporting changes. The write store gains `findComments` and `findReportingChanges` by delegating to its tx-bound reads (`assessment.store.ts:1439-1443`); the relock write store gains the `hasTakenRelock` read. Fakes follow.
- **Race:** if the locked state says "not closed" but the pre-lock judgment said closed (a reopen between the two reads), the branch does the three pool/network reads there, inside the unit of work. This is rare and the only case that holds the locks during them; accepted. The task's spec covers it.

The drawn set and the missing list come from the same transaction (no stale window).

Consequences, by construction:
- a field `visible_when` drops, or one not applicable to the type, is not in the fields (J-1);
- `required`, `notApplicable`, `changedInReporting`, `thread` and comments carry what the page receives (J-2, J-7);
- the sign-off can now answer the page load's own 409/503 (no config, catalog unavailable, snapshot missing) — only on this branch.

### 6.2 `drawnOnPage` (pure, new)

Input: the view sections (fields as built in 6.1). It is the server port of the page's three hide rules, over the same field shape:
1. **Stays on page** (never hidden): Assessed core; any comment; a non-empty `thread`; `changedInReporting` (`field-state.ts:211-212`).
2. **Empty and optional** (non-ToC sections only): `required === false` (undefined counts as required, J-7) and (`notApplicable` or empty value) (`review.mapper.ts:527-528`). Round 1 has no `previous`, so `quietlyEmpty` = this rule.
3. **ToC branch** (ToC section only): the `toc.planned_result` answer drops the key (`field-state.ts:225-247`); unknown answer drops nothing.

**Empty** = the page's rule-2 test `notApplicable || formatValue(f) === '—'` (`review.mapper.ts:528`, `:364-372`, `:465-481`), ported branch by branch (J-11): `notApplicable`; or `isEmpty(value)` (`null`, `undefined`, `''`, `[]`); or a list that, after dropping blank object entries (`isBlankEntry`), has no item, or has exactly one item, not an object, that is `isEmpty` (`[null]`, `['']`, `[[]]` → `—`). Not empty: an object, a whitespace string, `0`, `false`, `[null, null]` (`—, —`). The DD-5 table carries every one of these. **Amended 2026-12-19 (Santi, T-1 gate):** the page compares the *formatted* text, so a scalar string that is literally `'—'`, a select id whose label in `labels` is `'—'` (`review.mapper.ts:413` `labelOf`), and a one-item list of either also read as empty; the DD-5 table carries a row for each (server fix in T-4, front copy in T-5). **Amended again 2026-12-19 (Santi, T-4 attempt-1 gate):** the label lookup follows the page's `ownList` (`review.mapper.ts:455-464`, `:478-504`: only the field's own list when exactly one unclaimed list exists, else every list; server side from `field.subfieldLists` plus the page's `SUBFIELD_LISTS` constant `:341-348`); and an object entry whose value reads as `'—'` (`{ value: '—' }`, `{ value: <id labelled —> }`, `{ value, directory_user }` — `entryText` → `valueOnly` → `scalarText`, `:440-442`), or a one-item list of one, is empty too. DD-5 carries both directions of a two-list label conflict and these object rows.

A field with only a withdrawn comment stays on the page (rule 1) and is **not** reviewed: it is drawn and in the missing list (J-9).

Output: the Assessed keys drawn, in view order. `unreviewedKeys(drawn, state, live)` gives the missing list.

### 6.3 Sign-off branch of `finishAt`

Only the round-1, step-not-closed branch (`assessment.service.ts:1324-1337`, after the closed block at `:1302`) changes: the `endOnFinish` call (`:1333`) is replaced by the missing-list check; a non-empty list throws `AssessmentFieldsUnreviewedError(missing)` (same rollback). The sign-off writes after it are unchanged. Round 2, TPB and the closed branch keep their calls; `endOnFinish` still serves round 2 (`round-two-rules.ts:81`).

### 6.4 Errors and filter

`AssessmentFieldsUnreviewedError` and the filter's `fields` forwarding already cover the code (`http-exception.filter.ts:194-198`). `AssessmentCoreUncommentedError` stays (no round-1 caller after this; removal is a follow-up).

## 7. Frontend design

- **Finish scope (J-6, v3 J-13).** The field reader's `scope` is read only by `blocksFinish` (`field-state.ts:268`; P-5). The mapper passes the reader `all` when `round !== 2 && !allAssessedAsked` (the server's sign-off branch looks at no role; round 1 has no TPB/PPU), else today's value. The mapper's own `scope` (show rules, `greyCores`, `othersGreen`) is untouched, so nothing is un-hidden and round 2 / TPB / PPU / Admin-after-close read exactly what they read today.
- **Step unknown (J-4, v3 J-12).** In round 1 an acting Admin's Finish is disabled only **while** the step read is in flight. If the read ends without a step (not found, or the timelines call failed: `review-store.ts:501-516` sets nothing), Finish is enabled with today's "unknown = closed" page view, and the server decides: a 409 `ASSESSMENT_FIELDS_UNREVIEWED` reloads and names the fields (`review-store.ts:803-807`). No state leaves Finish disabled for good. The button is driven by `canFinish` / `signoffMode` (`review-view.ts:241-246`) from a new store flag "step read pending", set before the view is marked ready (`review-store.ts:481-486`), cleared in a `finally` on every exit of `loadStepOne` (`:503-515`, early returns included) and reset on result change (final W-3). On the fallback 409 the refusal copy is chosen by the view's round (1) and the error code, not by `signoffMode`: round 1 with an unknown step shows `roundOneUnreviewedMessage`; "or release as is" only when the step is known closed.
- **Messages.** Footer (`review-view.ts:270`) and refusal (`:774-786`) use `roundOneUnreviewedMessage` ("Approve or comment on these fields first: …") in round 1 with step open; `fieldsUnreviewedMessage` stays for the Admin after the close.
- **No "Finish anyway" in round 1 (amended 2026-12-19, Santi, T-5 gate).** In round 1 with the step not known closed, every open field now blocks Finish, so the warn step (`review-view.ts:248-253`, `finishAnyway` `:720`) leads only to a disabled confirm. There the warn step offers "Review them" and no "Finish anyway", and its text says Finish needs those fields approved or commented (no "Not finished in round 1 when step 1 closes"). Round 2, TPB, PPU and the Admin after the close keep today's warn step. The warn step still names every missing field with a link to its card (the `finishBlocked` reason and `blockedFields` row the confirm step shows), so RFA-R-2 holds without the confirm step. **Exception (Santi 2026-12-19, T-5a attempt-2 gate):** an acting Admin whose step read ended without a step (DD-6 fallback: page view "unknown = closed", core-only list) keeps "Finish anyway" when that core-only list is empty, so the server's 409 `ASSESSMENT_FIELDS_UNREVIEWED` can still name the fields (DD-6). An assessor, or any caller with the step known open, never gets the button.
- **Store.** The `FIELDS_UNREVIEWED` path already reloads and returns the keys (`review-store.ts:803-807`); comment updated only.

## 8. Shared contracts

`client/src/app/core/api/assessment-api.ts:180`, `api-envelope.ts:49,76`, `server/src/common/api-response.ts:65,161` comments name which codes carry `fields`; wording updated. No type change.

## 9. Design decisions

| DD | Decision | Covers | Rejected alternative |
|---|---|---|---|
| DD-1 (v2) | The sign-off builds the page's own fields through a helper shared with `open()`, then applies the page's three hide rules (`drawnOnPage`) | RFA-R-1 (all scenarios), RFA-NFR-1 | v1: mirror hide rules over config keys + catalog — missed `visible_when`, applicability, `changedInReporting` (J-1, J-2). Un-hide every field in round 1 — brings back the ToC questions removed 10-dic and still deadlocks on `visible_when` |
| DD-2 | Reuse 409 `ASSESSMENT_FIELDS_UNREVIEWED`, role-neutral message; client copy by context | RFA-R-1, RFA-R-2 | New code: error-codes, filter, OpenAPI enum, client models for no behavior gain |
| DD-3 (v3) | Widen only the field reader's finish scope, gated on round 1 + step not closed (no role gate, like the server) | RFA-R-2, RFA-R-3 | Set the mapper `scope = 'all'`: also un-hides fields (`review.mapper.ts:1488-1491`) |
| DD-4 | Leave `endOnFinish` and `AssessmentCoreUncommentedError` in place | RFA-R-3 | Delete: round 2 still calls `endOnFinish` |
| DD-5 | Parity by one case table copied into the server `drawnOnPage` spec and the front field-state/mapper spec (incl. whitespace, `0`, `false`, `[null]`, `['']`, `[[]]`, `[{}, null]`, `[{a:[null]}]`, `[null, null]`, `[[null]]`, blank-object list, withdrawn-only comment, `changedInReporting`, `required` undefined, ToC branch) | RFA-NFR-1 | Shared JSON fixture: no shared test root |
| DD-6 (v3) | Acting Admin's round-1 Finish waits while the step read is in flight; an unknown result falls back to today's view and the server's 409 | RFA-NFR-1 | v2 "wait until known": a failed or empty read disabled Finish for good (J-12). Keep "unknown = closed" with no wait: page names fields the server ignores during the read |
| DD-7 | The sign-off reads only what needs the lock inside the unit of work (comments, validations, relock, reporting changes on the tx store); config, catalog and snapshot are read before it, round 1 with the pre-lock step judgment not closed only (§6.1 *When it runs*; corrected 2026-12-19 to match final W-1) | RFA-R-3, RFA-NFR-1 | Before the unit of work (v2): the step state is only known under the lock, so every finish path would gain the view's failure modes (J-10) |

**Reversion challenge (Step 2.3).** DD-2 removes the round-1 use of `ASSESSMENT_CORE_UNCOMMENTED`; DD-6 removes "unknown step = closed" for the Finish button. *What does removing this break?* (1) The tests listed in §9.1 that pin the old code, the core-only footer, or a round-1 sign-off with non-core grey fields go red until updated. (2) An acting Admin sees Finish disabled for the moment the step loads; the step read already exists (`stepOne()`), no new call. No production client other than this page calls the endpoint (P-7).

### 9.1 Consumers (sweep as run)

`grep -rlE "CORE_UNCOMMENTED|core_uncommented|coreUncommentedMessage|AssessmentCoreUncommentedError|FIELDS_UNREVIEWED|fieldsUnreviewedMessage|unreviewedKeys|blocksFinish|finishBlockedBy|endOnFinish" server/src server/test client/src --include=*.ts --include=*.md` → 42 files (2026-12-19, `1e3a1f4d`; `client/e2e` does not exist):

| Side | Files |
|---|---|
| Server src | `assessment-rules.ts`, `assessment.service.ts`, `assessment.controller.ts`, `assessment.errors.ts`, `round-two-rules.ts`, `step-close.service.ts`, `step-two-readiness.ts`, `common/api-response.ts`, `common/error-codes.ts`, `common/http-exception.filter.ts`, `assessment/AGENTS.md` |
| Server specs | `assessment-rules.spec.ts`, `assessment-ends.service.spec.ts`, `assessment-reviewers.service.spec.ts`, `assessment.errors.spec.ts`, `common/error-codes.spec.ts`, `common/http-exception.filter.spec.ts` |
| Server e2e | `test/assessment-admin-acting.e2e-spec.ts`, `test/assessment-admin-actions.e2e-spec.ts`, `test/assessment-ends.e2e-spec.ts`, `test/openapi.e2e-spec.ts`, `test/round-one-shared-assessment.journey.e2e-spec.ts` |
| Client src | `core/api/assessment-api.ts`, `core/api/assessment.models.ts`, `core/domain/field-state.ts`, `core/http/api-envelope.ts`, `review/review-store.ts`, `review/review-view.ts`, `review/review.mapper.ts` |
| Client specs | `core/api/assessment-api.spec.ts`, `core/domain/field-state.spec.ts`, `core/http/api-envelope.spec.ts`, `review/review-store.spec.ts`, `review/review-view.round-one.spec.ts`, `review/review-view.spec.ts`, `review/review.field-state-fixture.ts`, `review/review.field-state.spec.ts`, `review/review.mapper.judge.spec.ts`, `review/review.mapper.round-one-reporting-change.spec.ts`, `review/review.mapper.spec.ts`, `review/review.mapper.toc-planned.spec.ts`, `review/review.not-implemented.spec.ts` |

Plus every server spec that calls `open()` (the helper extraction) and the store fakes that implement the write store / relock write store (`findComments`, `findReportingChanges`, `hasTakenRelock` added) — the owning task greps them as its first step.

## 10. Budget (tripwire)

| Expected tasks | Expected LOC (prod + test) | Expected review rounds |
|---|---|---|
| 6 | ~800 (≈260 prod, ≈540 test; most of the 24 spec/e2e files in §9.1 change by a code or message name only; store fakes add ≈40) | 9 |

**Raised 2026-12-19 (Santi, T-2 gate):** ~1,600 LOC and 12 review rounds. Cause: the T-1 parity table (423 test lines) and the T-2 tx-handle specs ran far above the sizing; 765 LOC after 2 of 6 tasks.

**Raised again 2026-12-19 (Santi, T-3 tripwire):** ~3,000 LOC (generated snapshots counted) and 12 review rounds. Cause: the T-3 pinning snapshot (742 generated lines); 2,142 LOC after 3 of 6 tasks.

**Raised a third time 2026-12-19 (Santi, decided in advance at the T-4 tripwire):** ~5,500 LOC and 14 review rounds. Cause: two rework rounds that added parity rows and the e2e snapshot fixtures; 4,288 LOC after T-4.

## 11. Premise Ledger

Count: 10 rows — 10 verified, 0 `UNVERIFIED`.
Blast-radius triggers: `live-path` (the sign-off click), `consumer` (error code on the finish response), `shared-state` (the view-field assembly shared by `open()` and the sign-off; the field reader's scope).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | Clicking Finish in round 1 with step 1 open reaches the `endOnFinish` call in `finishAt` | live-path | `review-view.ts:768` → `review-store` `finish()` → `assessment-api.ts:186` POST `…/assessment/finish` → `assessment.controller.ts` → `assessment.service.ts:975` `finish` → `finishAt`; TPB and round 2 return earlier; round 1 passes the closed block (`:1302`) when `stepState !== 'closed'` → `:1324-1337`, call at `:1333` (judges A, B confirmed) | `1e3a1f4d` | §6.3 targets the wrong branch (High) | — |
| P-2 | Round 1 always reads `core` scope on the server | location | `assessment.service.ts:540-544` `leadScopeFor` | `1e3a1f4d` | §6.3 needs a scope change (Low) | — |
| P-3 | `unreviewedKeys` + `findLiveCommentedFieldKeys` define "reviewed" for the step-closed path | existence | `assessment-rules.ts:80-91`; `assessment.store.ts:1770-1781` | `1e3a1f4d` | DD-2 needs its own definition (Low) | — |
| P-4 | The page hides an Assessed field only by: not built in the view (`visible_when`, applicability), empty-and-optional outside ToC, or the ToC branch; never one that stays on page (core, comment, thread, `changedInReporting`) | location | `assessment-view.ts:349-361` (`fieldOf`); `field-state.ts:211-215`, `:225-247`; `review.mapper.ts:527-528`, `:1484-1492` | `1e3a1f4d` | §6.2 misses a rule → deadlock or over-block (High) | — |
| P-5 | The field reader's `scope` is read only by `blocksFinish`; the mapper's own `scope` drives show rules and `greyCores` | shared-state | `field-state.ts:136`, `:268`; `review.mapper.ts:1478`, `:1488`, `:1491`, `:1497` (judge A confirmed) | `1e3a1f4d` | DD-3 leaks into show rules (Low) | — |
| P-6 | The view's `comments` include withdrawn comments and exclude deleted ones; "reviewed" uses live comments only | data-env | `assessment.service.ts:3493` `findComments` → `assessment.store.ts:1162` → `buildCommentsQuery` `:1105-1131` (filters only `deletedAt IS NULL`); live: `findLiveCommentedFieldKeys` `:1785` (`state <> 'withdrawn'`, `deletedAt IS NULL`). v2 cited the thread query `:1224-1228` by mistake (J-9) | `1e3a1f4d` | Rule 1 vs reviewed diverge → a withdrawn-only field mis-handled (High) | — |
| P-7 | The finish refusal codes are read only by this client and the server's own tests/docs | consumer | §9.1 sweep as run (42 files); Reporting Tool does not call this endpoint (`dist/` hits are build output) | `1e3a1f4d` | A consumer breaks unlisted (Low) | — |
| P-8 | `finishAt` reads neither snapshot nor catalog; `open()` reads config, catalog and snapshot before any unit of work | location | `assessment.service.ts:3461-3466` (`configOf`, `catalogOf`, `snapshotOf`); `finishAt` `:1166-1345` reads keys only via `assessedOf` `:2280-2331` (judges A, B) | `1e3a1f4d` | §6.1 placement changes (High) | — |
| P-9 | In round 1 the tag `changedInReporting` comes from the DB (`hasTakenRelock` → `findReportingChanges`); the live feed call `readChangedValues` only fills the current value; `checkReportingChanges` runs for the PPU only; the round-1 slice of `open()` writes nothing | other | `assessment.service.ts:3542-3551` (`ppu && …` → `checkReportingChanges`), `:3553-3565` (relock + `findReportingChanges`), `:3904-3935` (`readChangedValues`, try/catch → none); tag set at `assessment-view.ts:837-847`, `:852-865`; `readAt` stamped at `:3450` (judges A, B) | `1e3a1f4d` | The helper needs the feed call or carries a write (Low) | — |
| P-10 | The transaction store has no `findComments` / `findReportingChanges`, and `hasTakenRelock` is on the pool relock store; the tx store already holds tx-bound reads; the pool defaults to 10 connections | location | `assessment.store.ts:617-706` (write store: only `findCommentedFieldKeys` `:690`, `findLiveCommentedFieldKeys` `:695`), `:362`, `:398` (read store), `:1439-1443` (tx-bound `reads`); `relock.store.ts:100`, `:115`, `:374`; `config/mysql.config.ts:5` (judges A, B) | `1e3a1f4d` | §6.1 in-tx reads take a second pool connection → pool starvation (High) | — |
