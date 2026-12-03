# Round 2 review: wrong counts, labels and headings — Design

## 1. Document Control

| Spec path | Requirements | Status | Last updated |
|---|---|---|---|
| docs/specs/bugfix/round-2-review-labels | requirements.md (FR-1…FR-6, NFR-1) | Draft — judgment round 1 fixes applied | 2026-12-03 |

| Field | Value |
|---|---|
| Depth | Lite, Bug Mode |
| Stack skills | Angular → `angular-developer`; Tailwind → `tailwind-design-system` (no new tokens); NestJS → `nestjs`, `nestjs-data`, `nestjs-testing` |
| Owners | Back: **Santi** (T-1, T-2) — decided by Santi 2026-12-03, overrides the proposal's first draft. Front: **Yeck** (T-3, T-4) |
| Kaizen | KZ-auth--user-management--core-2 applied to the budget (one suite per defect-class gate) |
| Judgment | `judgment.md` (round 1: JD-1…JD-16 applied here) |

## 2. Executive Summary

Five defects (D1, D2, D4, D5, D6) → six requirements (D2 splits into FR-2 and FR-3). All are read-side: no schema, no route, no state change. Back: the worklist "answered" count reuses the SP view's program-side rule, extracted to one shared builder (FR-2); the review header shows the TPB/PPU reader's own step with the existing `stepOfRole` (FR-5). Front: the Lead finish text counts escalated core fields (FR-1), the list drops "open" (FR-3), every reachable "highlight" text is rewritten (FR-4), and each field's thread gets its own title in TPB/PPU mode (FR-6).

## 3. Architecture Overview

No new component. Changes sit inside existing functions of `server/src/assessment/` (worklist SQL, view header) and `client/src/app/pages/workspace/` (review mapper, footer and templates, results table, cycle, overview and assessors texts). One new server file holds the shared program-side SQL builder (DD-1).

## 4. Extended Directory Structure

```
server/src/assessment/
  program-side-state.sql.ts       FR-2  NEW: program-side state SQL, moved verbatim from sp-view.store.ts:271-289
  sp-view/sp-view.store.ts        FR-2  calls the shared builder (behavior unchanged)
  worklist.store.ts               FR-2  answeredCount → shared builder (count, sort key, row select)
  worklist.store.spec.ts          FR-2  SQL-text tests (ANSWERED constant :350)
  assessment.service.ts           FR-5  header step
  assessment.service.spec.ts      FR-5  header role matrix
client/src/app/pages/workspace/
  review/review.mapper.ts             FR-1 page.escalated · FR-6 per-field thread title
  review/review-model.ts / VM types   FR-6 field VM gains its thread title
  review/review-footer.{ts,html}      FR-1 escalated input + text
  review/review-view.html             FR-1 binding · FR-6 per-field title (:128, :150)
  review/review-toc-section.{ts,html} FR-6 per-field title (:38, :83)
  review/review.mapper*.spec.ts       FR-1, FR-6
  results/results-table.ts            FR-3 (:21, :69-70, :179, :185)
  cycle/timeline-people.logic.ts      FR-4 (:19-20)
  overview/overview-live.ts           FR-4 (:69)
  overview/overview-view.ts           FR-4 (:691, :699)
  assessors/assessors.models.ts       FR-4 (:73-74)
  assessors/assessor-drawer.ts        FR-4 (:48)
docs/
  sp-view/README.md                                         FR-2 (:60) rule wording
  specs/escalation/round-2-live-result-list/requirements.md FR-2 LRL-R-2 (:87) amended
```

## 5. Data Model

No change. FR-2 reads `sp_comment_responses` (latest row per `comment_id`, index `idx_sp_comment_responses_comment`, `server/src/database/drizzle/schema/sp-comment-responses.ts:48`).

## 6. API Design

No new route. Values change, shapes do not:

| Route | Field | Before | After |
|---|---|---|---|
| Worklist page (QA results list) | `answeredBySp`, and the `answered` sort key | comments in state accepted / accepted_with_comment / disagreed | comments whose **program-side** state is one of those (FR-2); the sort follows the same count |
| Review view | `header.step` | step of the latest round-2 assessment (DD-3) | for a reader whose effective role is TPB or PPU (an Admin acting as one included), that role's step (FR-5); unchanged for everyone else |

## 7. Backend Module Design

**FR-2 — answered count.** Move the program-side state expression of `sp-view.store.ts:271-289` (`programState`) **verbatim** into `server/src/assessment/program-side-state.sql.ts`, outside both stores, so neither store imports the other for it (no cycle: `sp-view.store.ts` already imports from `worklist.store`). The expression keeps all its cases: a comment in a review state (`REVIEW_STATES`, `sp-state.ts:14-20`) reads the kind of its latest `sp_comment_responses` row through `STATE_OF_KIND` (`sp-state.ts:6`); a clarification request the assessor answered reads `open`; a review-state comment with no response reads `open`; any other comment reads its own state. `sp-view.store.ts` calls the moved builder; its existing specs prove its behavior unchanged. `worklist.store.ts` `answeredCount` filters `chainComments` by "program-side state in `ANSWERED_STATES`" (`sp-view.store.ts:53-57`) and keeps `deleted_at IS NULL`. The builder is qualified on `assessment_comments`, the table `chainComments` already selects from. `answeredCount` feeds the count (`:640`) and the `answered` sort (`:565-568`); both change together on purpose. `commentCount` is unchanged.
Equality with the SP list holds because only round-1 comments carry program responses (P-9): the worklist counts the chain, the SP view counts the step-1 assessment (`sp-view.store.ts:339-343`).
Backend route: `nestjs-data` (query change inside existing repositories).

**FR-5 — header step (`assessment.service.ts`, view build).** The view already derives the reader's effective role (`effectiveRow(access, facts)`, `:2789`; an Admin's acting row when `X-Acting-Role` is sent, `scope.ts:309-318`) and reads that role's own assessment (`ownAssessment`, DD-T7, `:2790-2793`) through `stepOfRole(findRoleStep(role), timeline.steps)` (`role-steps.ts:100-106`, used from `assessment.service.ts:3047-3052`). Header step: when `membership.round !== 1` and the role is `TPB` or `PPU`, use that same `stepOfRole` result; otherwise keep `stepPosition` (DD-3). Only `header.step` changes; `stepPosition`, the status (`:2970-2972`, "reads the CURRENT step"), writes and the worklist keep DD-3.
Backend route: `nestjs` (service logic, no new provider).

## 8. Frontend / UX Component Architecture

| FR | Where | Change |
|---|---|---|
| FR-1 | `review.mapper.ts` page counts (`:988`); `review-footer.ts` (its `mode` is `'normal' \| 'confirm'`, `:20`, unrelated); `review-footer.html:7`; `review-view.html` | New page count `escalated`: core fields where `isEscalated` holds (`:427`), computed only when round 2 and reviewer mode is `lead`. New footer input bound to it. Text: escalated > 0 → "N fields reviewed, M escalated to the TPB."; escalated = 0 → "N fields reviewed." (the existing "The result becomes …" clause still follows, from `finishOutcome`, `:884-888`). Every other reviewer mode keeps "N with comments" |
| FR-3 | `results-table.ts` | `:179` "N comment(s)"; `:185` "No comments"; `:69-70` "Comments (most first)" / "Comments (fewest first)"; `:21` doc comment. The count is unchanged |
| FR-4 | `timeline-people.logic.ts:19-20`; `overview-live.ts:69`; `overview-view.ts:691`, `:699`; `assessors.models.ts:73-74`; `assessor-drawer.ts:48` | Lead hint: "Decide the core-field comments in step 3: agree with the program or escalate to the TPB." TPB hint: "Side with the program or the assessor on each escalated comment (step 4)." Other texts: "highlighted fields" → "escalated fields"; Lead role: "Escalates core-field disagreements to the TPB"; TPB role: "Decides escalated fields". Wording may be polished by Yeck; it must not say "highlight" |
| FR-4 (out) | `review-card-actions.ts:20-24`, `review-comments-drawer.html:4,149`, chips in `review-model.ts:299-301` | Not changed: unreachable in the live app — the mapper always sets `highlight: null` (`review.mapper.ts:472`) and `highlighted: false` (`:496`, `:1202`). Old-design remnants; removal is a separate cleanup |
| FR-6 | `review.mapper.ts:178`, `:994`; field VM; `review-view.html:128`, `:150`; `review-toc-section.ts:38` / `.html:83` | `threadTitle` moves from the page to each field VM. In `tpb` / `ppu` mode: `THREAD_TITLES[mode]` when any of the field's thread items passes `isCase` (`:900-903`), else "Comments"; other modes keep today's title. Templates read the field's title. Badge counts keep using `isCase` (`:945`) |

UI states: no new loading, empty or error state; text only. No new tokens.

## 9. Shared Contracts or Package Extensions

`answeredBySp` and `header.step` keep their types. **FR-7 widens one type:** `changedInReporting` goes from `{ detectedAt }` (`server/src/assessment/assessment-view.ts:391`, model `models/assessment.model.ts:296-304`) to `{ detectedAt; value?; labels? }`, `value` being the raw current Reporting value, present only when the view read it in this request, and `labels` the Reporting labels of that same read cut to the field's control lists (same shape as the field's `labels`), present only next to `value` and only when Reporting sent labels for those lists. Mirrored in `client/src/app/core/api/assessment.models.ts`.

**FR-7 back (Santi).** `checkReportingChanges` (`assessment.service.ts:3075-3113`) already reads `current.values` from Reporting for the case fields (`:3089-3097`) when a PPU opens a pending result (`:2850-2860`); the same answer carries `current.labels` (`FeedDetailsResult.labels`, `server/src/ingestion/results-feed.port.ts:52-61`). It returns those picked values and labels to the view build, which passes them with the stored dates into `assessment-view.ts` (`:688-699`) to fill `value` and `labels` next to `detectedAt`; `labels` is cut with the existing `labelsForField` rule. Nothing new is stored. When the read fails or does not run (other readers, ended result), `value` and `labels` are absent.

**FR-7 front (Yeck).** Under the existing tag, "Now in Reporting: <text>", the text formatted from `value` with the field's own formatter over the field's `labels` merged with `changedInReporting.labels` — the snapshot labels hold only the options chosen at snapshot time, so an option picked later in Reporting has its label only in `changedInReporting.labels`. No `value` → only the tag.

## 10. Design Decisions

| ID | Decision | Alternatives rejected | Consequence | Requirements |
|---|---|---|---|---|
| DD-1 | "Answered" uses the SP view's program-side state, moved verbatim to one neutral builder both stores call | Count `EXISTS` any response (wrong: a program can change its response, P-8); keep two copies of the rule (they drift) | QA and SP lists cannot drift; `sp-view.store.ts` changes only its import, proven by its own specs | FR-2 |
| DD-2 | The header step follows the reader's own step (`stepOfRole`) only for an effective TPB or PPU role; DD-3 stays the rule for `stepPosition`, status and writes | Change `currentStepPosition` (moves writes and the worklist status); show the timeline's open step (wrong for a Lead reading after step 3 closed) | Lead, assessor and Admin without an acting role unchanged; an Admin acting as TPB/PPU sees that role's step, like the role itself | FR-5 |
| DD-3 | Finish text counts escalated **core** fields for the Lead in round 2 only | Count every decided thread item (agrees read like "comments"); count non-core escalations (`finishOutcome` ignores them) | Matches where Finish sends the result | FR-1 |
| DD-5 | `changedInReporting` carries the raw `value` plus the Reporting `labels` of the same read, cut to the field's control lists; the front formats with its one formatter over the field's `labels` merged with those (amended 2026-12-03 after qatest: snapshot labels hold only the snapshot's chosen option, so a later option showed as its id — Yeck, agreed by Santi) | Back sends a display `label` (the back has no display formatter, so a second formatter would drift); merge Reporting's full lists into the field's own `labels` (also feeds the comment value copy, DD-8, and every other reader of the field) | One formatter; no new Reporting read; field `labels` unchanged | FR-7 |
| DD-4 | Non-case history is titled "Comments", not hidden; the title becomes per field | Hide non-case threads (Santi chose the neutral title, 2026-12-03) | TPB/PPU keep context; two templates read a field property | FR-6 |

Reversion challenge (Step 2.3): no DD removes delivered behavior. DD-2 narrows what the header shows for two roles; "what does it break?" → the only client **branch** on `header.step` is `review.mapper.ts:411` (`position !== 1`), never true in round 2; the labels at `:802-803` and `:840` change on purpose.

**Budget (tripwire):** 6 tasks (T-1 FR-2, T-2 FR-5, T-5 FR-7 back — Santi; T-3, T-4, T-6 FR-7 front — Yeck) · ~140 production LOC + ~250 test LOC (one suite per gate: worklist SQL text, SP store unchanged, header role matrix TPB/PPU/Lead/Admin/Admin-acting, view `changedInReporting.value` present/absent, mapper count and per-field title, list and help texts, changed-tag line) · 8 review rounds.

## 11. Premise Ledger

Count: 12 rows · 12 verified · 0 UNVERIFIED.
Blast-radius triggers: `consumer` (`answeredBySp` and its sort, `header.step`, changed UI strings, `threadTitle`) and `shared-state` (program-side state rule shared by SP view and worklist; `header.step` read by client logic). `live-path`: the UAT screens render these functions (proposal § 9 Blast Radius).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | The SP view already counts answered by program-side state | location | `sp-view.store.ts:271-289` (`programState`), `:334` (`visibleCount(ANSWERED_STATES)` over it); `sp-state.ts:26-35` (`programSideState`), called at `sp-thread.ts:144` | 7e697ae | FR-2 must also fix the SP view — High | — |
| P-2 | The worklist answered count filters on the raw state | location | `worklist.store.ts:540-548` | 7e697ae | No D2 bug in the QA list — High | — |
| P-3 | The view resolves the reader's role and its own step | location | `assessment.service.ts:2789-2793` (`effectiveRow`, `ownAssessment`); `stepOfRole` `role-steps.ts:100-106`, used from `assessment.service.ts:3047-3052` | 7e697ae | FR-5 needs its own lookup — Low | — |
| P-4 | `stepPosition` also drives status and writes, so it must not change | shared-state | `assessment.service.ts:3171-3174`; `role-steps.ts:214-233` (DD-3); status `assessment.service.ts:2970-2972` | 7e697ae | DD-2 could edit `currentStepPosition` — High | — |
| P-5 | Client code reading `header.step` | consumer | `grep -rn "header.step\|\.step\.position\|step?.position" client/src --include=*.ts` → `review.mapper.ts:411` (branch), `:802-803`, `:840` (labels); no server reader outside the builder | 7e697ae | A client branch could change for TPB/PPU — Low | — |
| P-6 | Test files pinning changed strings / symbols | consumer | `grep -rln` over `client/src`, `client/cypress`, `client/e2e` for "Escalated comments", "open comment", "with comments", "mark as highlight", "highlighted field", "threadTitle", "commentedCount", "answered by SP" → `review-view.judge.spec.ts`, `review.mapper.judge.spec.ts`, `results.mapper.spec.ts`, `review-store.spec.ts`, `review-view.spec.ts`, `review.mapper.spec.ts`, `sp-result-page.spec.ts`, `results-view.spec.ts`; server `worklist.store.spec.ts` (`ANSWERED` `:350`), `assessment.service.spec.ts`, `worklist.service.spec.ts`, sp-view store specs | 7e697ae | Missed suites go red — Low | — |
| P-7 | Reachable user-visible "highlight" texts are exactly 8 (in 5 files) | consumer | `grep -rniE highlight client/src/app --include=*.ts --include=*.html` (specs and mocks excluded) → live: `timeline-people.logic.ts:19,20`, `overview-live.ts:69`, `overview-view.ts:691,699`, `assessors.models.ts:73,74`, `assessor-drawer.ts:48`; unreachable: `review-card-actions.ts:20-24`, `review-comments-drawer.html:4,149`, `review-model.ts:299-301` (mapper `highlight: null` `review.mapper.ts:472`, `highlighted: false` `:496`, `:1202`) | 7e697ae | FR-4 BUT fails on a missed live text — High | — |
| P-8 | A program can change its response, so "latest response" ≠ "any response" | data-env | `sp-response.service.ts:94` ("…or changes its response"), `:180-186`; `comment-transitions.ts:27-33`; latest by `ORDER BY id DESC` `sp-response.unit-of-work.ts:126-137` | 7e697ae | DD-1's "EXISTS any response" alternative would be acceptable — Low | — |
| P-9 | Only round-1 comments carry program responses, so chain count = round-1 count | data-env | `sp-response.service.ts:156-162` (comment must sit on the programs step of round 1), `:166-171` (the listed round-1 membership), `:173-179` (blocked once a round-2 membership exists); SP list counts the step-1 assessment `sp-view.store.ts:339-343` | ccb290e | FR-2's "AND IT MUST equal the SP list" could fail on a round-2 response — Low | — |
| P-10 | `answeredCount` also drives the `answered` sort and the row select | consumer | `worklist.store.ts:565-568` (sort), `:640` (`answeredBySp`) | 7e697ae | The sort would drift from the shown count — Low | — |
| P-11 | The PPU view already reads the current Reporting values of the case fields, only for a PPU reader of a pending result, and stores only the date | location | `assessment.service.ts:2850-2860` (guard), `:3089-3097` (`feed.details` → `current.values`), `:3104-3113` (`recordReportingChanges` stores fields + date) | ccb290e | FR-7 back needs a new Reporting read — High | — |
| P-12 | The view sends raw values plus `labels`; display text is built in the client | location | `assessment-view.ts:236-239` (`value`, `labels`); `changedInReporting` filled at `:688-699` | ccb290e | DD-5 would have to send a display label — Low | — |
