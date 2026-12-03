# Round 2 review: wrong counts, labels and headings — Design

## 1. Document Control

| Spec path | Requirements | Status | Last updated |
|---|---|---|---|
| docs/specs/bugfix/round-2-review-labels | requirements.md (FR-1…FR-6, NFR-1) | Draft | 2026-12-03 |

| Field | Value |
|---|---|
| Depth | Lite, Bug Mode |
| Stack skills | Angular → `angular-developer`; Tailwind → `tailwind-design-system` (no new tokens); NestJS → `nestjs`, `nestjs-data`, `nestjs-testing` |
| Back owner | Santi (T-1, T-2) · Front owner: Yeck (T-3, T-4) |
| Kaizen | KZ-auth--user-management--core-2 applied to the budget (one suite per defect-class gate) |

## 2. Executive Summary

Five read-side fixes, no schema, no route, no state change. Back: the worklist "answered" count reuses the SP view's program-side rule (FR-2); the review header uses the reader's own step for TPB and PPU, the rule the view already uses to pick their assessment (FR-5). Front: the Lead finish text counts escalations (FR-1), the list drops "open" (FR-3), People hints are rewritten (FR-4), and TPB/PPU thread titles depend on whether the field holds a case (FR-6).

## 3. Architecture Overview

No new component. Changes sit inside existing functions of `server/src/assessment/` (worklist SQL, view header) and `client/src/app/pages/workspace/` (review mapper and footer, results table, cycle people logic).

## 4. Extended Directory Structure

```
server/src/assessment/
  worklist.store.ts            FR-2  answered count
  worklist.store.spec.ts       FR-2  SQL-text test
  assessment.service.ts        FR-5  header step
  assessment.service.spec.ts   FR-5  header test
client/src/app/pages/workspace/
  review/review.mapper.ts            FR-1 page count · FR-6 thread title per field
  review/review-footer.{ts,html}     FR-1 text
  review/review-view.html            FR-1 binding
  review/review.mapper*.spec.ts      FR-1, FR-6
  results/results-table.ts           FR-3
  cycle/timeline-people.logic.ts     FR-4
  overview/overview-{live,view}.ts   FR-4
  assessors/assessors.models.ts      FR-4
```

## 5. Data Model

No change. FR-2 reads `sp_comment_responses` (latest row per `comment_id`, index `idx_sp_comment_responses_comment`, `server/src/database/drizzle/schema/sp-comment-responses.ts:48`).

## 6. API Design

No new route. Two response fields change value, not shape:

| Route | Field | Before | After |
|---|---|---|---|
| Worklist page (QA results list) | `answeredBySp` | comments in state accepted / accepted_with_comment / disagreed | comments whose **program-side** state is one of those (FR-2) |
| Review view | `header.step` | step of the latest round-2 assessment (DD-3) | for a TPB or PPU reader, the reader's own step (FR-5); unchanged for everyone else |

## 7. Backend Module Design

**FR-2 — answered count (`worklist.store.ts` `answeredCount`).** Filter the chain's comments by the same program-side state the SP view computes in SQL (`sp-view.store.ts:271-288`, `programState`): a comment in a review state (`REVIEW_STATES`, `sp-state.ts:14-20`) reads the kind of its latest `sp_comment_responses` row mapped by `STATE_OF_KIND`; any other comment reads its own state. Count those whose program-side state is in `ANSWERED_STATES` (`sp-view.store.ts:53-57`). Keep the existing `deleted_at IS NULL`; withdrawn comments never reach a review state, so the current state filter already excludes them. Preferred shape: lift the SP view's program-state expression into one shared SQL builder both stores call (DD-1). `commentCount` is unchanged (FR-3 is copy only).
Backend route: `nestjs-data` (query change inside an existing repository).

**FR-5 — header step (`assessment.service.ts`, view build).** The view already derives the reader's effective role (`effectiveRow(access, facts)`, `:2789`) and reads that role's own assessment (`ownAssessment`, DD-T7, `:2790-2793`). Header step: when `membership.round !== 1` and the role is `TPB` or `PPU`, use the timeline step whose audience is `tpb` / `ppu`; otherwise keep `stepPosition` (DD-3). Only the `header.step` value changes; `stepPosition` itself, the status (`:2970`, "reads the CURRENT step"), writes and the worklist keep DD-3.
Backend route: `nestjs` (service logic, no new provider).

## 8. Frontend / UX Component Architecture

| FR | Where | Change |
|---|---|---|
| FR-1 | `review.mapper.ts` page counts (`:988`), footer input, `review-footer.html:7` | Add an "escalated" count for the Lead in round 2 (fields where the existing `isEscalated` holds, `:427`). The footer reads "N fields reviewed, M escalated to the TPB." in that mode; every other mode keeps "N with comments" |
| FR-3 | `results-table.ts:179` (and the doc comment `:21`) | Text "N comment(s)", no "open"; the count is unchanged |
| FR-4 | `timeline-people.logic.ts:19-20`; also the user-visible "highlighted" texts `overview-live.ts:69`, `overview-view.ts:691`, `assessors.models.ts:74` (say "escalated") | Lead: "Decide the core-field comments in step 3: agree with the program or escalate to the TPB." TPB: "Side with the program or the assessor on each escalated comment (step 4)." Exact wording may be polished by Yeck; it must not say "highlight" |
| FR-6 | `review.mapper.ts:994` (`threadTitle`) | Per field in `tpb` / `ppu` mode: `THREAD_TITLES[mode]` when any thread item passes `isCase` (`:900-903`), else "Comments". Badge counts keep using `isCase` (`:945`) |

UI states: no new loading, empty or error state; text only. No new tokens.

## 9. Shared Contracts or Package Extensions

None. `answeredBySp` and `header.step` keep their types (`client/src/app/core/api/assessment.models.ts`).

## 10. Design Decisions

| ID | Decision | Alternatives rejected | Consequence | Requirements |
|---|---|---|---|---|
| DD-1 | "Answered" uses the SP view's program-side state, shared in one SQL builder | Count `EXISTS` any response row (wrong after a response change to a clarification request); keep two copies of the rule | QA list and SP list cannot drift again; a store edit in `sp-view/` | FR-2 |
| DD-2 | The header step follows the reader's own step only for TPB and PPU; DD-3 stays the rule for `stepPosition`, status and writes | Change `currentStepPosition` (would move writes and the worklist status); show the timeline's open step (wrong for a Lead reading after step 3 closed) | Smallest change; Lead/assessor/admin unchanged | FR-5 |
| DD-3 | Finish text counts escalated fields for the Lead in round 2 only | Count every decided thread item (agrees would read like "comments") | Matches what Finish does: escalated fields go to the TPB | FR-1 |
| DD-4 | Non-case history is titled "Comments", not hidden | Hide non-case threads (Santi chose the neutral title, 2026-12-03) | TPB/PPU keep context | FR-6 |

Reversion challenge (Step 2.3): no DD removes delivered behavior. DD-2 narrows what the header shows for two roles; "what does it break?" → the only client logic reading `header.step` checks `position !== 1` (`review.mapper.ts:411`), never true in round 2, so nothing.

**Budget (tripwire):** 4 tasks · ~70 production LOC + ~160 test LOC (one suite per gate: worklist SQL text, header role matrix TPB/PPU/Lead/admin, mapper title/count, list text) · 6 review rounds.

## 11. Premise Ledger

Count: 8 rows · 7 verified · 1 UNVERIFIED (Low).
Blast-radius triggers: `consumer` (response values of `answeredBySp`, `header.step`; changed UI strings) and `shared-state` (the program-side state rule shared by SP view and worklist; `header.step` read by client logic). `live-path`: the UAT screens render these exact functions (proposal § 9 Blast Radius).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | The SP view already counts answered by program-side state, so it shows 3 for 10199 | location | `server/src/assessment/sp-view/sp-view.store.ts:271-288` (`programState`), `:334` (`visibleCount(ANSWERED_STATES)` over that state); `sp-thread.ts:144` (`programSideState`) | 52c1340 | FR-2 must also fix the SP view (scope +1 task) — High | — |
| P-2 | The worklist answered count filters on the raw state | location | `server/src/assessment/worklist.store.ts:540-548` | 52c1340 | No D2 bug in QA list — High | — |
| P-3 | The view picks the reader's own step assessment for TPB/PPU | location | `assessment.service.ts:2789-2793` (`effectiveRow`, `ownAssessment`, DD-T7) | 52c1340 | FR-5 needs its own role resolution — Low | — |
| P-4 | `stepPosition` also drives status and writes, so it must not change | shared-state | `assessment.service.ts:3171-3174`; `role-steps.ts:214-233` (DD-3 "the worklist SQL and the view read the same"); status comment `assessment.service.ts:2970` | 52c1340 | DD-2 could change `currentStepPosition` directly — High | — |
| P-5 | Client logic reading `header.step` | consumer | `grep -rn "header.step\|\.step\.position\|step?.position" client/src --include=*.ts` → `review.mapper.ts:411` (`position !== 1`), `:802-803`, `:840` (labels) | 52c1340 | A client branch could change for TPB/PPU — Low | — |
| P-6 | Test files pinning changed strings / symbols | consumer | `grep -rln` over `client/src`, `client/cypress`, `client/e2e` for "Escalated comments", "open comment", "with comments", "mark as highlight", "highlighted field", "threadTitle", "commentedCount", "answered by SP" → specs: `review-view.judge.spec.ts`, `review.mapper.judge.spec.ts`, `results.mapper.spec.ts`, `review-store.spec.ts`, `review-view.spec.ts`, `review.mapper.spec.ts`, `sp-result-page.spec.ts`, `results-view.spec.ts`; server: `worklist.store.spec.ts` (`ANSWERED` constant `:350`), `assessment.service.spec.ts`, `worklist.service.spec.ts` (header step) | 52c1340 | Missed suites go red after the change — Low | — |
| P-7 | "highlight" also appears in live UI text: `overview-live.ts:69`, `overview-view.ts:691`, `assessors.models.ts:74`; and in mocks / doc comments (`overview-roles.mock.ts`, `overview.mock.ts`, `review.mock.ts`, `review-model.ts:267-269`) | consumer | same grep as P-6 ("mark as highlight", "highlighted field") | 52c1340 | FR-4 covers the three live texts (in scope); mocks and doc comments are updated in the same task when touched, not required — Low | — |
| P-8 | A comment's program response can change after the first one (e.g. accept → request clarification), so "any response exists" is not the same as "answered" | data-env | UNVERIFIED — confirm at source before relying on it | — | DD-1 alternative "EXISTS any response" becomes acceptable — Low | T-1 first step: read the SP response route (`sp-response.service.ts`) for a change-of-response path |
