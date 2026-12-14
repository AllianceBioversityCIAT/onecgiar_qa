# Lead review and program answers (MG, 2026-12-14) — Design

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/lead-review-mg-feedback` |
| Depth | Standard |
| Requirements | `requirements.md` (LRM-R-1 … LRM-R-6, LRM-NFR-1 … 5) — approved by Santi 2026-12-14, with **option A** for LRM-R-6 (no migration) |
| Stack | NestJS + Drizzle/MySQL (`server/`). Front is Yeck's, already on the branch |
| Backend route | Rules and DTO validation: `nestjs-feature` lead, `nestjs-testing` for suites; persistence seam: `nestjs-data` (no migration) |
| Verified at | `feat/lead-review-mg-feedback` `e2641c0a` |
| Last updated | 2026-12-14 |

## 2. Executive Summary

- **One rule file decides everything for item 1.** `round-two-rules.ts` gets two state lists: the **required** states (today's three) and the **optional** states (`accepted`, `accepted_with_comment`). `isDecidable` offers `['escalate']` on an optional-state comment of a core field. `undecidedCommentFields` and the new `decisionRequired` read the **required** list only, so an accepted comment never blocks.
- **Transitions** add `accepted` / `accepted_with_comment` → `escalated` by `lead`. Never → `lead_sided_program`.
- **View** adds `decisionRequired` per thread item, computed in memory.
- **SP DTO** narrows the accepted response kinds to `accept`, `accept_with_comment`, `disagree`. The schema enum is untouched.
- **Decision DTO** makes the body optional for `agree_program`. The MySQL store writes `''` for an empty agree (passes `chk_comment_decisions_body`), and every read of a decision body turns `''` into `null` (option A).

## 3. Architecture Overview

No new module, route, table or migration. Changes sit in the existing `assessment` module:

| Layer | File | Change | Req |
|---|---|---|---|
| Pure rules | `server/src/assessment/round-two-rules.ts` | Required / optional state lists; `isDecidable` (accepted → `['escalate']` on core); `undecidedCommentFields` on required only; new pure `isDecisionRequired` | R-1, R-2, R-4 |
| Pure rules | `server/src/assessment/comment-transitions.ts` | `accepted*` → `escalated` by `lead` | R-3 |
| View | `server/src/assessment/assessment-view.ts` | `decisionRequired` on each `thread[]` item; model doc | R-4 |
| OpenAPI model | `server/src/assessment/models/assessment.model.ts` | `decisionRequired` property | R-4 |
| DTO | `server/src/assessment/sp-view/dto/sp-response.body.ts` | `@IsIn` over the three sendable kinds; description | R-5 |
| DTO | `server/src/assessment/dto/decide-comment.body.ts` | Body optional for `agree_program` only: omitted, `null`, or empty after trim → absent. `ppu_done` keeps today's rule (omitted / `null` allowed, `''` refused). Every other decision: required | R-6 |
| Service | `server/src/assessment/assessment.service.ts` | Passes `null` body through for an empty agree (no rule change); controller already maps `body ?? null` (`assessment.controller.ts:226`) | R-6 |
| Store (MySQL) | `server/src/assessment/assessment.store.ts` | Write seam (`buildUpsertDecision`, shared by Lead / TPB / PPU): `agree_program` with `null` body stored as `''`; the ON DUPLICATE `values(body)` carries it. Read seam: `NULLIF(…, '')` at the five decision-body selects `:1056` (`buildDecisions` → own decisions), `:1114`, `:1195` (`decisionBody`), `:1198` (`leadDecisionBody`), `:1201` (`tpbDecisionBody`) | R-6 |
| Store (export) | `server/src/assessment/comments-export/comments-export.store.ts` | Same read seam for `lead.body` (`:120`) and `tpb.body` (`:122`) — scope amended in requirements § 4 (JD-8) | R-6 |
| OpenAPI text | `server/src/assessment/assessment.controller.ts:193` (decide route: decidable states, body rule), `server/src/assessment/models/assessment.model.ts:290` (`choices`), `server/src/assessment/sp-view/sp-view.controller.ts:151` and `sp-response.body.ts:39` (sendable kinds) | Describe the new decidable states, `decisionRequired`, optional agree body, three sendable kinds | NFR-3 |
| Docs | `front-contract.md`, `escalation/round-2/front-contract.md` § 3.1 note, `docs/qa-context.md` § Lead, `docs/ideas.md` (JD-4) | — | NFR-3 |

## 4. Extended Directory Structure

No new file in `server/src`. New or extended suites only (see `tasks.md`).

## 5. Data Model

Unchanged. Option A: an `agree_program` row without a comment stores `body = ''`. `chk_comment_decisions_body` (`body IS NOT NULL OR decision = 'ppu_done'`) accepts it because MySQL treats `''` as not null. Readers never see `''` (read seam). A later cleanup migration may relax the CHECK and turn `''` into `NULL`; it is out of scope.

## 6. API Design

| Route | Change |
|---|---|
| `GET …/timelines/:t/results/:code/assessment` (round 2) | `thread[]` items gain `decisionRequired: boolean`. Accepted core comments: `decidable: true`, `choices: ['escalate']` for the Lead |
| `PUT …/assessment/decisions/:commentId` | `agree_program`: body optional (omitted, `null`, empty after trim → stored with no text, answered `body: null`). Other decisions unchanged. `escalate` on an accepted core comment: 200 |
| `PUT /sp/comments/:commentId/response` | `kind: 'request_clarification'` → 400 validation error on `kind` |

No new error code. Existing codes keep their meaning.

## 7. Backend Module Design

### 7.1 Decidable and required (R-1, R-2, R-4)

| Comment origin / state | Field | Lead `isDecidable` | Counts as undecided | `decisionRequired` |
|---|---|---|---|---|
| round 1, `disagreed` / `open` / `clarification_requested` | core | `['agree_program','escalate']` | yes, until decided | true (when decidable) |
| round 1, same states | non-core, scope `all` | `['agree_program']` (unchanged) | yes (unchanged) | true (when decidable) |
| round 1, `accepted` / `accepted_with_comment` | core | `['escalate']` | **never** | false |
| round 1, same accepted states | non-core (any scope) | `[]` | never | false |
| round 1, `withdrawn` / deleted / `escalated` / `lead_sided_program` / TPB / PPU states | any | `[]` | never | false |
| Lead's own round-2 comment, `open` | core | `['escalate']` (unchanged) | never (unchanged) | n/a (not a thread item) |
| any | any, caller TPB / PPU / ADMIN without acting role | not the Lead's rule | — | false |

- The view's existing "another live escalate blocks `agree_program`" filter (`assessment-view.ts:576-605`) and the decide route's twin (409 `ASSESSMENT_FIELD_ESCALATED`, `assessment.service.ts:2600-2605`; escalate drops the field's agrees, `:2646-2657`) are unchanged. Consequence, now met more often (JD-4, option "a" kept): escalating an accepted comment A on field F makes every other comment on F escalate-only and drops an existing agree on F. Recorded in requirements § 4 and `docs/ideas.md`; covered by one test (T1).
- *Check all* stays refused whole while any targeted field is escalated (409 `ASSESSMENT_FIELD_ESCALATED`, `assessment.service.ts:709-715`; JD-6). Unchanged; the front validates by `fieldKeys`.
- *Finish review* is field-level and unchanged (`endRoundTwoOnFinish`, `round-two-rules.ts:58-87`; called at `assessment.service.ts:1204-1215`): a grey core field without a live escalate is refused with 409 `ASSESSMENT_CORE_UNDECIDED`, also when its only comment is accepted. That answers LRM-R-2's last BUT; covered by one test (T1).
- `decisionRequired = decidable && state ∈ required` — the view already has `decidable` and `state` in hand, so no statement is added (NFR-4).
- `undecidedCommentFields` keeps its signature; internally it checks state ∈ required instead of calling `isDecidable`.

### 7.2 End of review (R-3)

`applyLeadDecisions` is unchanged: it already skips a move missing from the table and writes one comment event per move. Adding `accepted` / `accepted_with_comment` → `escalated` (by `lead`, reachable) makes an escalated accepted comment move. No row `accepted* → lead_sided_program` is added; `agree_program` on an accepted comment is refused earlier (409), so none can exist.

### 7.3 SP response kinds (R-5)

The DTO accepts `['accept', 'accept_with_comment', 'disagree']`. The schema enum `spResponseKinds`, `STATE_OF_KIND`, `programSideState`, the thread builder, the CSV labels and the clarification-answer route keep `request_clarification` for stored rows. The OpenAPI description of the route and the DTO drop it from the sendable list.

### 7.4 Optional agree body (R-6)

- DTO, by decision:

  | Decision | Body omitted / `null` | Body `''` or blanks after trim | Body 1–2,000 |
  |---|---|---|---|
  | `agree_program` | 200, no text (**new**) | 200, no text (**new**) | 200 (today) |
  | `ppu_done` | 200 (today) | 400 (today, **kept** — LRM-R-6 BUT) | 200 (today) |
  | `escalate`, `tpb_agree_program`, `tpb_agree_assessor` | 400 (today) | 400 (today) | 200 (today) |

  Only `agree_program` turns an empty-after-trim body into absent.
- Write seam (MySQL store `buildUpsertDecision`, shared by Lead / TPB / PPU writes at `assessment.service.ts:1763, 1994, 2606`): body `null` **and** decision `agree_program` → `''`. `ppu_done` keeps `NULL` (the CHECK allows it); other decisions never reach it with `null` (DTO).
- Read seam: the five selects in § 3 and the two export selects read `NULLIF(body, '')`. The in-memory store used by e2e keeps `null` as is, so the seam has no automated behavioral coverage: the SQL-text store specs (`assessment.store.spec.ts`, and the TPB / PPU store specs that pin the same selects) change shape, and the behavior is checked on qatest (P-9).

## 8. Frontend / UX Component Architecture

Not in this spec's scope: Yeck built it (`e2641c0a`). The front reads `decisionRequired ?? decidable`, so it works before and after this back end.

## 9. Shared Contracts or Package Extensions

`front-contract.md` (this folder) states items 1, 3, 4, 5. Corrected after judgment (JD-3): *Finish review* stays field-level, so a grey accepted-only field still answers 409 `ASSESSMENT_CORE_UNDECIDED`; the escalate-only sibling rule and *Check all* refusal are stated (JD-4, JD-6). T5 adds: `decisionRequired` is `false` for TPB / PPU / ADMIN-read items, and an empty agree answers `body: null`.

## 10. Design Decisions

| ID | Decision | Alternatives rejected | Req | Lead skill |
|---|---|---|---|---|
| DD-1 | Two state lists (required / optional) in `round-two-rules.ts`; required drives undecided and `decisionRequired` | Widen `isDecidable` only (makes accepted blocking, P-3); a new decision kind `highlight` (migration, TPB/PPU/export changes) | R-1, R-2, R-4 | nestjs-feature |
| DD-2 | Escalate only on accepted; no `agree_program` | Offer both: validating the field already is the agreement (proposal OQ-2) | R-1 | — |
| DD-3 | Transition `accepted*` → `escalated` only | Also → `lead_sided_program` (unreachable, would widen the table for nothing) | R-3 | — |
| DD-4 | Narrow the SP DTO, keep the enum and every reader | Drop the enum value (migration; breaks stored rows and their display) | R-5 | nestjs-feature |
| DD-5 | Option A: `''` on write, `NULLIF` on read, in the MySQL store only | Migration 0024 relaxing the CHECK (numbering clash with `feat/reopen-step-one`; Santi chose A, 2026-12-14) | R-6 | nestjs-data |

### Reversion challenge (Step 2.3)

- **DD-4 removes delivered behavior** (a program could send `request_clarification`). *What does removing it break?* (1) e2e `server/test/sp-respond.e2e-spec.ts` sends it through the route at lines 67, 129–130, 299, 334, 397, 499: those cases must plant the response through the store or expect 400 — T3 owns them. (2) A stored open clarification must stay answerable: the answer route does not read the DTO (P-7). (3) An old front still showing the button would get 400: Yeck removed it on this branch (`c4d748e3`), and both ship together. No unaddressed breakage.
- DD-1, DD-3, DD-5 add behavior; DD-2 keeps today's refusal. No other reversion.

### Budget (Step 2.4)

| Expected tasks | Expected LOC (incl. tests) | Expected review rounds |
|---|---|---|
| 5 | ~300 (≈90 prod, ≈210 tests/docs) | 6 |

Matches Standard. Tripwire: more than 7 tasks, more than 450 LOC, or more than 9 review rounds → stop and ask Santi.

Kaizen KZ-auth--user-management--core-2 applied: one suite per defect-class gate (rules table, view, DTOs, end transition, e2e), not a ratio.

## 11. Premise Ledger

Count: 12 verified · 2 UNVERIFIED (1 High: P-9, 1 Low: P-13). Corrected after judgment round 1: P-2, P-6, P-7, P-10, P-12 re-cited; P-14 added.
Blast-radius triggers: `shared-state` (the decidable rule is read by the view, the decide service and the undecided helper) · `consumer` (thread item shape; SP response kinds; decision body) · `live-path` (Lead decide action; program respond action).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | Accepted comments are not decidable today | existence | `server/src/assessment/round-two-rules.ts:136-161` (`ROUND_ONE_DECIDABLE_STATES` = disagreed, open, clarification_requested) | e2641c0a | Nothing to change for R-1 (High) | — |
| P-2 | The decidable rule is called at exactly these five sites in `server/src` (three callers: view, decide service, undecided helper) | shared-state | `grep -rn "isDecidable(\|undecidedCommentFields(" server/src --include=*.ts \| grep -v .spec.ts` → `assessment-view.ts:599` (thread), `assessment-view.ts:764` (own comments), `assessment.service.ts:2580` (decide), `assessment.service.ts:869` (undecided), `round-two-rules.ts:185` (inside undecided) | e2641c0a | DD-1 misses a reader (High) | — |
| P-3 | Undecided is computed through `isDecidable`, so widening it alone would block on accepted comments | shared-state | `round-two-rules.ts:175-193` calls `isDecidable` and blocks on any non-empty choice | e2641c0a | DD-1 split unnecessary (Low) | — |
| P-4 | The end moves a comment only along a declared, reachable Lead transition | live-path | `assessment.service.ts:1499-1525` (`applyLeadDecisions` → `isTransitionAllowed(d.commentState, to, 'lead')`, `continue` otherwise); table `comment-transitions.ts:42-82` | e2641c0a | Escalated accepted comments would not reach the TPB without DD-3, or would move without it (High) | — |
| P-5 | The decide route re-checks `isDecidable` before storing, so offering = accepting | live-path | `assessment.controller.ts:226` → `assessment.service.ts:2580-2596` (`isDecidable` → `AssessmentDecisionInvalidError`) | e2641c0a | R-1 needs a service change too (Low) | — |
| P-6 | The program reads its own state from the latest response, never the Lead outcome | location | `server/src/assessment/sp-view/sp-state.ts:13-36` (`REVIEW_STATES` includes `escalated`; `programSideState` returns the latest kind's state) | e2641c0a | Program would see "escalated" (High) | — |
| P-7 | The SP response route is the only writer of a program response kind; the clarification answer has its own body/route | location | `server/src/assessment/sp-view/dto/sp-response.body.ts:41` (`@IsIn(spResponseKinds)`); the kind is written only through `insertResponse`, whose single caller is `sp-response.service.ts:227` (`grep -rn "insertResponse(" server/src --include=*.ts \| grep -v .spec.ts`) | e2641c0a | R-5 would need more sites (Low) | — |
| P-8 | `chk_comment_decisions_body` refuses a NULL body for every decision but `ppu_done` | data-env | `server/src/database/drizzle/schema/comment-decisions.ts:82-85` | e2641c0a | DD-5 unnecessary (Low) | — |
| P-9 | MySQL 8 accepts `''` under `body IS NOT NULL` | data-env | UNVERIFIED — confirm at source before relying on it | — | Empty agree is a 500 on qatest; fall back to the migration (High) | qatest walk after the `dev` deploy (T5), owner Santi |
| P-10 | Decision bodies are selected from the database at these seven sites only (corrected after JD-1) | consumer | `grep -rniE "commentDecisions\.body\|contextDecision\.body\|tpbDecision\.body\|ppuDecision\.body\|\b(lead\|tpb\|ppu)\.body\|decisionbody" server/src --include=*.ts \| grep -v .spec.ts` → selects `assessment.store.ts:1056, 1114, 1195, 1198, 1201`; `comments-export.store.ts:120, 122`. In-memory readers of those rows: `assessment-view.ts:648, 661, 673`; `assessment.service.ts:3425` (own decisions). (`assessment.service.ts:309` is a comment body, not a decision body.) | 61f5d1ee | A reader shows `''` instead of no comment (Low) | — |
| P-11 | Tests pin the old behaviors | consumer | `grep -rln "request_clarification" server/test server/src --include=*.spec.ts --include=*.e2e-spec.ts` → 10 files; route senders only in `server/test/sp-respond.e2e-spec.ts` (67, 129-130, 299, 334, 397, 499); others plant rows. `grep -rln "ASSESSMENT_DECISION_INVALID\|LEAD_FROM_STATES\|decidable" server/test server/src --include=*.spec.ts --include=*.e2e-spec.ts` → 15 files (`round-two-*.e2e`, `assessment-view*.spec`, `assessment-decisions.service.spec`, `assessment-lead-scope.service.spec`, `error-codes.spec`, …) | e2641c0a | A suite breaks silently (Low) | — |
| P-12 | The front reads `decisionRequired ?? decidable` and sends `accept` without body | consumer | `client/src/app/core/domain/field-state.ts:54-55` (`isPendingItem`, called from `review.mapper.ts`; Yeck, `d44731c1`); `client/src/app/pages/sp/sp-response-form.ts:33` | e2641c0a | Contract mismatch (Low) | — |
| P-14 | No replay path can send `request_clarification` past the DTO: the SP response route has no idempotency interceptor, and the service's retry guard only compares against stored rows | live-path | `server/src/assessment/sp-view/sp-view.controller.ts:162` (no `@Idempotent`); `sp-response.service.ts:195-209` (judges A and B, round 1) | 61f5d1ee | R-5 needs a second guard (Low) | — |
| P-13 | Production holds open `clarification_requested` comments that still need an answer | data-env | UNVERIFIED — confirm at source before relying on it (no DB access from here) | — | None: they keep working (R-5); only the size of the walk changes (Low) | Santi, read-only count on qatest/prod if wanted |
