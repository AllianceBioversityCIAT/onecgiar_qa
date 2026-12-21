# Lead round-2 count of core comments to decide — Requirements

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/lead-round-two-worklist-counts` |
| Type | Change |
| Deliverable | software |
| AI Agent | no |
| Depth | Standard |
| Approval Mode | gated |
| Gates | Phase 1, Phase 2 (Judgment Day APPROVED after 1 fix round, `judgment.md`) and Phase 3 approved by Santi, 2026-12-20 |
| Proposal | `proposal.md`, Option A approved by Santi 2026-12-20 ("apruebo vamos con el specify") |
| Open choices | Q-1, Q-2, Q-3, Q-5, Q-6 defaults (§ 3.1) **confirmed** by Santi at the Phase 1 gate, 2026-12-20 ("1" = Continue, as the gate stated). S-2 (judgment round 1): disagreed pending covers every field the Lead must decide — Santi, 2026-12-20, "Match the page" |
| Branch | `feat/lead-round-two-worklist-counts` (from `origin/staging` `6335ef01`), worktree `D:\PRMS\onecgiar_qa-lrc` |
| Visual source | https://claude.ai/artifact/6sogigWu21k2wG4jwhRUV5 (*Main* desktop, *Phone* 390 px) |
| Extends | `archive/2026-12-15-changes--lead-round-two-counts` (the ring stays as is) |

## 1. Executive summary

In round 2, the Results page tells the Lead assessor **how many core comments still need their decision**: a card with the total and a progress bar, a column with the pending kinds per result, and a filter. The numbers come from the server, in the statements the list already runs, and they equal what the Lead counts when opening the result. Source: Héctor 2026-12-19 ("a counter, a filter, that goes down until it reaches zero"); Miro R2-4, R2-5.

## 2. Glossary

| Term | Meaning |
|---|---|
| Round-2 row | A worklist row whose membership is round 2 |
| Core field | A field the field-config version of the result marks `is_core` (the version the review page reads: the Lead row's pinned one, else the cycle's effective one) |
| Live comment | A round-1 comment of the row's chain, neither withdrawn nor deleted |
| Lead decision | *Agree with the program*, *Escalate to TPB* or *Not implemented*, stored on a live comment |
| **Disagreed, pending** | A live comment on a field the Lead must decide (core; or any assessed field when the result came to round 2 "Not finished in round 1", S-2) that the program answered **Disagree** (plus Q-2 / Q-5 states), with no Lead decision, while the Lead can still decide |
| **Accepted unchanged, pending** | A live core comment the program answered **Accept** or **Accept with comment**, whose field is **not** among the fields that changed for round 2, with no Lead decision (and, Q-1, whose field the Lead has not approved) |
| **Accepted changed** | A live core comment answered Accept / Accept with comment whose field changed: nothing to decide, the Lead validates the change |
| Pending | Disagreed pending + accepted unchanged pending |
| Decided | A comment in the two pending kinds' scope that is no longer pending |
| Ended review | No decision can be taken by the Lead: the Lead review finished, step 3 is closed or not open yet by date (unless the result was moved early), or the result is not pending (e.g. auto-validated) |

## 3. System context and scope

- **The Lead sees one ring per result today**, not per comment (`client/src/app/pages/workspace/results/round-two-lead-summary.ts:29-33`; server `server/src/assessment/worklist.service.ts:230-247`).
- **Comments / Answered by SP count every comment of the chain**, all fields (`server/src/assessment/worklist.store.ts:763-783`).
- **What the Lead must decide inside a result:** a core round-1 comment in `disagreed`, `open` or `clarification_requested` (`server/src/assessment/round-two-rules.ts:152-187`); the page marks it with `isPendingItem` (`client/src/app/core/domain/field-state.ts:94-95`).
- **The ⚠️ "accepted, value unchanged"** shows on a core assessed field with an Accept / Accept with comment response when the field's `updated` is false (`client/src/app/pages/workspace/review/review.mapper.ts:709-716`); `updated` = the key is in the membership's `changed_fields` (`server/src/assessment/assessment-view.ts:748, 835`). The ⚠️ does not look at the Lead's decision (`review.mapper.ts:791`).
- **An accepted comment never blocks** the Lead's green or Finish (`round-two-rules.ts:189-219`, `undecidedCommentFields`).
- **The list runs one page statement and one counters statement** (`worklist.store.ts:882-939, 964-994`).

In scope: worklist rows, counters, filter and sort (server); card, column, filter, phone layout (Results page); Swagger; `docs/qa-context.md`. Out of scope: the review page (`pages/workspace/review/**`), the ⚠️ itself, decision rules, TPB/PPU counts (Q-4 → `docs/ideas.md`), piece 3 (confirm on approve).

### 3.1 Proposed defaults — Santi to confirm

| # | Choice | Proposed default | Why |
|---|---|---|---|
| Q-1 | Accepted unchanged, field approved (green) by the Lead with no option chosen | **Resolved** (not pending) | Approving is allowed today and never blocked; else the count may never reach 0 |
| Q-2 | Stored clarification (`clarification_requested`) | **Counts as disagreed pending** | The review page counts it "to decide" (parity) |
| Q-3 | QA Admin (with no acting role) | **Sees the card, column and filter** over the Admin scope | Same as the ring (`roundTwoLead`) |
| Q-5 | Comment the program never answered (`open`) | **Counts as disagreed pending** | Same as Q-2 |
| Q-6 | Ended review | **Nothing pending**. When the Lead finished, its comments read decided; when the step is closed or not open yet and the Lead never finished, undecided comments leave the total (judgment RA-1) | No decision can be taken any more; the bar never reads 100 % before the step opens |

## 4. Stakeholders

| Who | Interest |
|---|---|
| Lead assessor | Knows what is left without opening each result; filters to it |
| QA Admin (Mariagiulia) | Follows every Lead's progress (Q-3) |
| Héctor / Santi | R2-4, R2-5 |
| Yeck | Approves the merge to `staging` |

## 5. Functional requirements

### LWC-R-1: Each round-2 row carries its pending counts

The worklist SHALL give each round-2 row, in the caller's scope: the number of **disagreed pending** comments, the number of **accepted unchanged pending** comments, and the number of **accepted changed** comments without a Lead decision. Other rows SHALL carry zeros or no block, and never a wrong count.

#### Scenario: Mixed result

- GIVEN a round-2 result whose core field A holds 2 comments the program disagreed with and core field B holds 1 accepted comment, B not changed, and none decided
- WHEN the Lead lists Results
- THEN the row reads 2 disagreed pending and 1 accepted unchanged pending
- BUT it must NOT count a comment on a field the Lead does not decide (non-core, unless the result came "Not finished in round 1"; never non-core for accepted unchanged), a withdrawn or deleted comment, or a comment the Lead already decided
- AND IT MUST count per comment, not per field

#### Scenario: Accepted, field changed

- GIVEN the only core comment of a result was accepted and its field changed for round 2
- WHEN the Lead lists Results
- THEN the row reads 0 pending and 1 accepted changed

#### Scenario: Decision lowers the count

- GIVEN a row with 2 disagreed pending
- WHEN the Lead chooses *Agree with the program* on one and reloads Results
- THEN the row reads 1 disagreed pending
- AND *Escalate to TPB* and *Not implemented* lower it the same way (Not implemented applies to accepted comments)

#### Scenario: Approved accepted-unchanged field (Q-1 default)

- GIVEN an accepted unchanged comment and the Lead approves its field (green) without choosing an option
- WHEN the Lead reloads Results
- THEN that comment no longer counts as pending

#### Scenario: Ended review (Q-6 default)

- GIVEN a result whose Lead review ended Quality Assessed, Pending for TPB review or Pending PPU, or whose step 3 is closed, or not open yet and the result was not moved early
- WHEN anyone lists Results
- THEN the row reads 0 pending
- AND when the Lead finished, its comments stay counted as decided, so "X of Y decided" never goes down at Finish
- BUT it must NOT count as decided a comment the Lead never decided on a step that is closed or not open yet (it leaves both decided and total)

### LWC-R-2: Counters give the totals

`counters` SHALL give, over the round-2 rows of the caller's scope: disagreed pending, accepted unchanged pending, decided, and total (= pending + decided). Same scope as `total`: filters, search and page SHALL NOT change them.

#### Scenario: Progress

- GIVEN 23 comments in the two kinds' scope, 14 decided, 5 disagreed pending and 4 accepted unchanged pending
- WHEN the Lead lists Results with a filter on
- THEN counters read 5 / 4 / 14 / 23 whatever the filter
- AND IT MUST hold that total = disagreed pending + accepted unchanged pending + decided

#### Scenario: No round 2

- GIVEN a timeline with no round-2 rows in the caller's scope
- THEN every new counter is 0

### LWC-R-3: Filter by what needs a decision

The worklist SHALL accept a filter with the values *Program disagreed* (≥ 1 disagreed pending), *Accepted, value unchanged* (≥ 1 accepted unchanged pending) and *Nothing left to decide* (round-2 row with 0 pending). Several values SHALL combine with OR; the filter SHALL combine with the other filters with AND.

#### Scenario: Filter
- GIVEN rows 10332 (2 disagreed, 1 accepted unchanged), 8634 (3 accepted unchanged), 10214 (0 pending)
- WHEN the Lead picks *Program disagreed*
- THEN only 10332 is listed
- AND picking *Nothing left to decide* too lists 10332 and 10214
- BUT it must NOT list a round-1 row under *Nothing left to decide*

#### Scenario: Unknown value
- WHEN the request carries an unknown filter value
- THEN the server answers 400 like the other worklist filters

### LWC-R-4: Sort by pending

The worklist SHALL sort by pending count (disagreed + accepted unchanged), with the same tie-break and paging as the other count sorts. On Results, the Lead (and an Admin, Q-3) in round 2 with no order chosen SHALL get it descending (most pending first).

#### Scenario: Default order
- GIVEN the Lead opens Results with no sort in the address or memory
- THEN rows with most pending come first, ties by code ascending
- BUT it must NOT change the default order of an Assessor, TPB, PPU, or of a Lead who chose another order — "Default order" chosen explicitly counts as a choice and is kept when the Lead comes back to Results (Q-7, Santi, 2026-12-20)

### LWC-R-5: The card

On Results, for the Lead (and Admin, Q-3) when the timeline has round-2 rows in scope, the page SHALL show beside the existing ring a card with: the pending total and "comments still need your decision"; "X of Y decided" with a bar; a link "N the program disagreed" and a link "N accepted, value unchanged" (with the ⚠️ icon), each applying its filter value; and the line "Goes down to 0 as you choose Agree with the program, Escalate to TPB or Not implemented."

#### Scenario: Card
- GIVEN counters 5 / 4 / 14 / 23
- THEN the card reads 9, "14 of 23 decided", a bar at 61 %, "5 the program disagreed", "4 accepted, value unchanged"
- AND clicking "5 the program disagreed" sets the filter to *Program disagreed* only and lists the matching rows

#### Scenario: All done
- GIVEN 0 pending and total > 0
- THEN the card reads 0, the bar is full, and the two links are not offered as actions (no empty filter)

#### Scenario: Hidden
- BUT it must NOT show the card to an Assessor, TPB, PPU or Program, nor when the timeline has no round-2 row in scope, nor on an older server without the counters (no error)

#### Scenario: States
- WHILE the list loads, the card shows the same skeleton as the ring; on a list error it is not shown; the counters ignore filters, so with a filter on the card keeps the unfiltered numbers (as the ring)

### LWC-R-6: The column

On Results, for the same viewers, the table SHALL have a column "Needs your decision": chips "N disagreed" (indigo) and "N accepted, unchanged" (amber, ⚠️) when > 0; "Nothing left" (green, check icon) when 0 pending and the row holds no accepted-changed comment; "Nothing to decide · check the changes" when 0 pending and ≥ 1 accepted changed; empty on a round-1 row. The header SHALL sort by LWC-R-4.

#### Scenario: Column
- GIVEN the rows of LWC-R-3 plus 10046 (0 pending, 3 accepted changed)
- THEN 10332 shows "2 disagreed" and "1 accepted, unchanged"; 10214 "Nothing left"; 10046 "Nothing to decide · check the changes"
- AND IT MUST use text plus color (never color alone) and AA contrast in light and dark

### LWC-R-7: Phone

Under 640 px, the card SHALL sit above the list and each result card SHALL show the same chips or text as the column. The new filter SHALL be reachable like the others. Touch targets ≥ 44 px; no horizontal page scroll at 390 px.

### LWC-R-8: Parity with the review page

For every round-2 row, **disagreed pending** SHALL equal the number of comments the **Lead's** review page marks "to decide" (`isPendingItem`), and **accepted unchanged pending** SHALL equal the number of core comments the Lead's page shows with the ⚠️ and no Lead decision while the Lead can still decide (minus approved fields, Q-1). Parity is with the real Lead's page: an Admin's read-only page and an Admin acting as Lead on a closed step are recorded deviations (design § 2.1 rows 28, 29). A field present in the config but absent from the catalog is an accepted gap (row 27). The parity table (design § Parity) lists every case; `tasks.md` carries its completeness check (KZ-changes--round-one-finish-all-fields-1).

#### Scenario: qatest walk
- GIVEN 3 round-2 results on qatest (one with disagreed, one with accepted unchanged, one with only accepted changed)
- WHEN the Lead opens each one
- THEN the counts by hand equal the row's chips

### LWC-R-9: Documentation

Swagger SHALL describe the new row block, counters block, filter and sort. `docs/qa-context.md` § QA flow step 3 SHALL state the count rule (source: Santi, date of approval).

## 6. Non-functional requirements

| ID | Requirement |
|---|---|
| LWC-NFR-1 | **Same statement count:** a worklist page runs the same number of SQL statements as before (page + counters + existing per-page statements); the store spec asserts it |
| LWC-NFR-2 | One rule in one place: the pending kinds are decided by the server; the front only draws them |
| LWC-NFR-3 | Additive API: an older front ignores the new keys; the new front treats missing keys as "no card, no column" |
| LWC-NFR-4 | Page latency on qatest for a Lead's full timeline: no visible regression; EXPLAIN shows index use on the comment and decision lookups |
| LWC-NFR-5 | English copy; WCAG AA; tokens of the app (no hard-coded hex) |

## 7. Defect classes and gates

| Defect class | Gate | Substitute / accepted risk |
|---|---|---|
| SQL counts differ from the review rule (parity) | Store/service spec over the parity table cases; qatest walk (LWC-R-8) | Real data (pinned config, chains) only on qatest — HITL walk, no local DB |
| SQL invalid on MySQL (syntax, JSON functions) | qatest deploy + list load | No local DB (org rule): qatest is the gate |
| Extra statement per page | Store spec counting statements | — |
| Filter / sort / keyset paging wrong | Store spec (SQL text) + service spec; qatest walk | — |
| Counters change with filters | Service spec | — |
| Card/column wrong per role or missing-key fallback | Front component specs | — |
| Step window / ended review read wrong (upcoming, closed, moved early, returned) | Service spec on the step literal + store spec cases (design § 2.1 rows 17-22) | — |
| Layout at 390 px, contrast, dark mode | impeccable-bridge review vs mockup at desktop and 390 px (T6 visual) | jsdom cannot measure layout |
| Type errors | `npx ng build`, server `npm run build` | — |
| Stale bundle on qatest walk | Check served `main-*.js` changed (KZ-quick--remove-stale-clarification-labels-1) | — |
| Structural pins (SQL text, OpenAPI, model shapes) | Listed per task in `Consumers` (KZ-ingestion--timeline-sync-2) | — |

## 8. Requirement ID index

| ID | Title | Proposal item |
|---|---|---|
| LWC-R-1 | Row pending counts | ADDED |
| LWC-R-2 | Counters totals | ADDED |
| LWC-R-3 | Filter | ADDED |
| LWC-R-4 | Sort, Lead default | ADDED / MODIFIED |
| LWC-R-5 | Card | ADDED |
| LWC-R-6 | Column | ADDED |
| LWC-R-7 | Phone | ADDED |
| LWC-R-8 | Parity | ADDED |
| LWC-R-9 | Documentation | Scope |
| LWC-NFR-1..5 | Statements, one rule, additive, latency, a11y | — |
