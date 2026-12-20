# Proposal: show the Lead how many core comments still need a decision

| Field | Value |
|---|---|
| Type | Change |
| Deliverable | software |
| Spec Path | `changes/lead-round-two-worklist-counts` |
| Slug | `lead-round-two-worklist-counts` — taken from the branch the brief names (`feat/lead-round-two-worklist-counts`); the skill argument was free text |
| Source | Santi, 2026-12-20; meeting with Héctor 2026-12-19 ("a counter, a filter, that goes down until it reaches zero"); Miro "QA process 2026", Round 2 actions **R2-4** (Build a lead review list) and **R2-5** (Track remaining reviews), both Step 3, To build. No Jira ticket |
| Stack (detected) | NestJS (`server/package.json`) → nestjs-feature, nestjs-data, nestjs-testing · Angular (`client/package.json`) → angular-developer, tailwind-design-system, spartan |
| Approval Mode | gated |
| Proposal approved | Santi, 2026-12-20 ("apruebo vamos con el specify"); Q-1..Q-6 carried as proposed defaults in `requirements.md` § 3.1 |
| Owner | Santi (back end and front in one spec). Merge to `staging`: Yeck's OK |
| Branch / worktree | `feat/lead-round-two-worklist-counts` from `origin/staging` `6335ef01`, worktree `D:\PRMS\onecgiar_qa-lrc` (the main worktree is on `feat/round-two-bring-in-choices`, another session) |
| Depends on | none (reads data round 2 already stores; **no migration**) |
| Parallel-safe | yes with `feat/round-two-bring-in-choices`: this spec does not touch `client/src/app/pages/workspace/review/**` or `pages/workspace/cycle/**` |
| Verified at | `origin/staging` `6335ef01` |

## 1. Intent

In round 2 the Lead assessor should see, on the Results page, **how many core comments still wait for their decision**, which results hold them, and be able to filter to those results. The number goes down as the Lead decides, and reaches 0 when nothing is left.

## 2. Problem / Current Behavior

| # | Today | Source |
|---|---|---|
| C1 | Results shows the Lead one ring **per result**: Approved in round 2 / Escalated / Not yet assessed | `client/src/app/pages/workspace/results/round-two-lead-summary.ts:29-33`; server `counters.roundTwoLead` `server/src/assessment/worklist.service.ts:230-247` |
| C2 | The table's **Comments** and **Answered by SP** columns count every comment of the result's chain, all fields, core or not | `server/src/assessment/worklist.store.ts:763-783` (`commentCount`, `answeredCount`) |
| C3 | Inside a result, the Lead must decide a core round-1 comment in state `disagreed`, `open` or `clarification_requested` (*Agree with the program* / *Escalate to TPB*); an accepted one (`accepted`, `accepted_with_comment`) is optional (*Escalate* / *Not implemented*) | `server/src/assessment/round-two-rules.ts:152-187` (`isDecisionRequired`, `isDecidable`) |
| C4 | The review page's "to decide" mark is `isPendingItem` = `decisionRequired && !decision` | `client/src/app/core/domain/field-state.ts:94-95`; `review.mapper.ts:806` |
| C5 | The ⚠️ "accepted, value unchanged" shows on a core, assessed field when a comment's program response is Accept / Accept with comment and the field's `updated === false`; it does **not** look at whether the Lead already decided | `client/src/app/pages/workspace/review/review.mapper.ts:709-716, 791` |
| C6 | A field's `updated` is "its key is in the membership's `changed_fields`" | `server/src/assessment/assessment-view.ts:748, 835` |
| C7 | The worklist row already reads `changed_fields` as a boolean only (DD-11: keys never leave the store) | `server/src/assessment/worklist.store.ts:891-892` |
| C8 | A Lead decision is a `comment_decisions` row (`agree_program`, `escalate`, `not_implemented`), live only while its comment is not withdrawn and not deleted | `server/src/database/drizzle/schema/comment-decisions.ts:20-40`; `server/src/assessment/assessment.service.ts:421-423` (`isLiveDecision`) |
| C9 | Which fields are core comes from the field-config version the Lead's assessment row pins, else the cycle's effective version, per result type | `server/src/assessment/assessment.service.ts:2335-2375` (`assessedOf`); `field_config_version_items.is_core` |
| C10 | The page is one statement, the counters another; `movedEarly` / `roundTwoHasResults` were added as columns of existing statements, not new ones | `server/src/assessment/worklist.store.ts:888-930, 939-970, 557-566` |

So the only way for the Lead to know what is left is to open each result.

## 3. Proposed Outcome

Mockup approved by Santi: https://claude.ai/artifact/6sogigWu21k2wG4jwhRUV5 (artboards *Main* = desktop, *Phone* = 390 px).

| Piece | What the Lead sees |
|---|---|
| **Card** (beside the existing ring, which stays as is) | Big number "**N** comments still need your decision" (core only) · bar "**X** of **Y** decided" · two links that filter the table: "**N** the program disagreed" (indigo) and "**N** accepted, value unchanged" (amber, same ⚠️ as inside the result) · help line "Goes down to 0 as you choose Agree with the program, Escalate to TPB or Not implemented." |
| **Column** "Needs your decision" | Per row: chips "2 disagreed" / "1 accepted, unchanged"; "Nothing left" in green when none is left; "Nothing to decide · check the changes" when the result holds only accepted comments whose field changed (the Lead only validates). Default order for the Lead: most pending first |
| **Filter** "Needs your decision" | Multi-select: *Program disagreed* · *Accepted, value unchanged* · *Nothing left to decide* (same `qa-multi-select` as the other filters) |
| **Phone** | The card on top; the chips inside each result card |

Counting rules (back end, one place):

| Rule | Content |
|---|---|
| Rows | Round-2 rows of the caller's scope only |
| Fields | Core fields only (C9) |
| Comments | Live round-1 comments of the row's chain: not withdrawn, not deleted. Counted **per comment** |
| **Disagreed, pending** | The program answered Disagree (see Q-2 / Q-5 for `clarification_requested` and `open`) and no live Lead decision |
| **Accepted unchanged, pending** | Accept / Accept with comment, the field's key is **not** in `changed_fields`, and no live Lead decision. Same rule as the ⚠️ (C5, C6) |
| Ended review | A row whose Lead review ended (or whose step 3 closed) has nothing pending: every comment reads decided (DD candidate) |
| Counters | `counters` gains the totals (pending by kind + decided + total), same scope as `total`: filters and page do not change them |

## 4. Scope

- **Server** (`server/src/assessment/`): per-row counts in the page statement, totals in the counters statement, a filter and a sort key on the same expressions; OpenAPI on the worklist models; store spec proves the SQL and the statement count.
- **Front** (`client/src/app/pages/workspace/results/**`, `client/src/app/core/api/assessment.models.ts`): the card (new component), the column, the filter, the phone card rows; reuses `qa-multi-select`, the results table and the existing card style.
- `docs/qa-context.md` § QA flow step 3: one line once approved and walked.

**Not touched** (KZ-changes--round-two-sync-guard-1): `client/src/app/pages/workspace/review/**` (the ⚠️ rule stays where it is; parity is proved by test, not by sharing code), `client/src/app/pages/workspace/cycle/**`, `round-two-lead-summary.ts` (the ring), the decision routes, `round-two-rules.ts`.

## 5. Non-Goals

- No change to what the Lead may decide, or to the ⚠️ inside the result.
- **Piece 3**: asking the Lead to confirm when they approve a field with an accepted-unchanged comment — a separate decision.
- TPB / PPU counters for their own cases (Q-4).
- Non-core comments, round-1 rows, the program's view.
- Changing `Comments`, `Answered by SP`, `roundTwoLead`, `pending` / `finished` / `byStatus`.

## 6. Affected Users, Systems, And Specs

| Who / what | Effect |
|---|---|
| Lead assessor | New card, column, filter on Results in round 2 |
| QA Admin (Mariagiulia) | Sees them with Admin scope if Q-3 is approved |
| Assessor, TPB, PPU, Program | Nothing changes (zeros never drawn) |
| `GET` worklist | New per-row block, new counters block, new filter param, new sort key (additive; an older front ignores them) |
| Related specs | `changes/lead-round-two-counts` (the ring, archived 2026-12-15), `changes/lead-review-mg-feedback` (accepted comments, ⚠️), `changes/lead-not-implemented-highlight` (Not implemented), `changes/round-one-finish-all-fields` (parity-table model) |

## 7. Visual Reference

- Source: Generated mockup (Design canvas), approved by Santi.
- Location: https://claude.ai/artifact/6sogigWu21k2wG4jwhRUV5 — `project/Main.dc.html` (desktop), `project/Phone.dc.html` (390 px).
- Notes: the mockup uses hand-drawn colors; the build uses the app's tokens (indigo = `--st-indigo-*` as the ring's Escalated, amber = the ⚠️ tokens of the review page, green = `--st-approved-*`). Visual check with impeccable-bridge against the mockup, desktop and 390 px.

## 8. Requirement Delta Preview

### ADDED Requirements

- The worklist gives each round-2 row, in the caller's scope, the number of core comments pending the Lead's decision by kind (disagreed, accepted unchanged), and whether it holds accepted-changed comments only.
- `counters` gives the same totals over the caller's scope, plus decided and total, ignoring filters.
- The worklist filters by those kinds (*Program disagreed*, *Accepted, value unchanged*, *Nothing left to decide*) and sorts by pending count.
- Results shows the card, the column and the filter to the Lead in round 2 (desktop and phone).
- **Parity**: for every result, the row's counts equal what the Lead counts when opening it (table in `requirements.md`, one row per case, with the copied-table completeness check of KZ-changes--round-one-finish-all-fields-1).
- **Performance**: the page and the counters stay one statement each; the store spec asserts the statement count.

### MODIFIED Requirements

- The Lead's default sort on Results in round 2 becomes "Needs your decision", most pending first (other roles keep theirs).

### REMOVED Requirements

- None.

## 9. Approach Options

| Option | How | Trade-off |
|---|---|---|
| **A. SQL in the existing statements (recommended)** | Correlated subqueries over `assessment_comments` (chain) × `comment_decisions` (Lead, live) × `field_config_version_items` (core) × `JSON_CONTAINS(changed_fields, key)` as new columns of the page statement and summed columns of the counters statement; the filter and sort reuse the same expressions | Same statement count (like `movedEarly`); one rule in one place. Cost: SQL that must mirror the review rule exactly → parity table + store spec + qatest check |
| B. Front counts by opening each result | Front calls the assessment view per row | N requests per page, breaks counters (scope beyond the page), no filter. Rejected |
| C. A separate counts endpoint / statement | New query per page | Extra statement per page (the brief forbids it) and two sources to keep in sync. Rejected |

## 10. Recommended Approach

Option A. It is the smallest safe path: no migration, no new statement, additive API, and the front only draws server numbers. The rule is written once in SQL and pinned against the review's TypeScript rule (`isDecisionRequired`, `acceptedButSame`) by a shared case table in the store spec and a parity walk on qatest (open each result, compare).

## 11. Risks, Dependencies, And Open Questions

### Risks

| Risk | Mitigation |
|---|---|
| SQL and review rule drift (the whole value is parity) | Parity table server ↔ front; store spec cases from that table; qatest walk comparing 3+ results by opening them |
| Core per field depends on the pinned config version (C9): a SQL that reads "latest" would differ | The SQL reads the Lead row's pinned version, else the cycle's effective one — premise to confirm in design (Premise Ledger) |
| The ⚠️ also requires the field to be *assessed* (shown) on the page (C5 `isAssessed`) | `UNVERIFIED — confirm at source before relying on it`: whether a round-1 comment can sit on a field the round-2 page hides; design settles it |
| Slower list (correlated subqueries per row and in the filter) | Indexes exist on `assessment_comments.assessment_id` and `comment_decisions.comment_id` — `UNVERIFIED — confirm at source`; EXPLAIN on qatest; statement count pinned in spec |
| Structural pins (SQL text, model shape, OpenAPI snapshot) break | KZ-ingestion--timeline-sync-2: list them in design; the owning task updates them |
| qatest walk on a stale bundle | KZ-quick--remove-stale-clarification-labels-1: check the served `main-*.js` changed before walking |
| Test budget | KZ-auth--user-management--core-2: one suite per gate (SQL/parity, statement count, card/column/filter, phone) |

### Open questions (recommendation given, not decided)

| # | Question | Recommendation |
|---|---|---|
| **Q-1** | An accepted-unchanged comment whose field the Lead **approved** (green) without choosing an option: resolved? | **Yes, count it as resolved once the field is green.** Approving is a legitimate decision today (the ⚠️ never blocks), and *Finish review* does not need it; if it stayed pending, the counter would never reach 0 for a Lead who validates, and a Quality Assessed result would show a pending comment. The mockup's "resolved only by choosing an option" fits better if piece 3 (confirm on approve) is built later |
| **Q-2** | Stored clarifications from before 2026-12-14 (`clarification_requested`, decided by the Lead in round 2): count as disagreed? | **Yes.** The review page already treats them as "to decide" (C3, C4) and the server refuses a green while they are undecided; leaving them out breaks parity. Label stays "disagreed" (they are few and old) or "disagreed / asked" — Santi's call |
| **Q-3** | Does the Admin (Mariagiulia) see the card and column with every Lead's counts? | **Yes**, with the Admin's scope (same as `roundTwoLead`) |
| **Q-4** | Does the TPB need the same for its escalated cases? | Out of scope; recorded in `docs/ideas.md` |
| **Q-5** (new) | A core round-1 comment the program **never answered** (`open`) reaching round 2: the review page counts it "to decide" (C3). Count it under "disagreed"? | **Yes**, same reason as Q-2 (parity with the review page and the server's block). Copy: "the program disagreed or did not answer" in the card's link if any exist on qatest; else keep the mockup's text |
| **Q-6** (new) | Once the Lead's review ended (Quality Assessed / Pending for TPB / Pending PPU) or step 3 closed: does anything stay pending? | **No**: nothing can be decided any more, so the row reads "Nothing left" (as the mockup's TPB and QA rows) and its comments count as decided |

## 12. Success Criteria

- On qatest, for at least 3 round-2 results (one with disagreed, one with accepted-unchanged, one with only accepted-changed), the row chips equal what the Lead counts by opening the result.
- Deciding a comment (Agree / Escalate / Not implemented) lowers the card by 1 after reload; the bar's X goes up by 1.
- Filter and sort work and the counters ignore filters.
- Store spec: page and counters remain one statement each.
- impeccable-bridge visual review against the mockup, desktop and 390 px, with no P1/P2 left.

## 13. Next Step

After approval (and answers to Q-1..Q-6, or "go with your recommendations"):

```text
/akili-specify changes/lead-round-two-worklist-counts
```
