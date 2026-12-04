# Round 2 review: wrong counts, labels and headings — Requirements

## 1. Document Control

| Spec path | Status | Tickets | Type | Deliverable | AI Agent | Depth | Last updated |
|---|---|---|---|---|---|---|---|
| docs/specs/bugfix/round-2-review-labels | Draft | P2-3912, P2-3916, P2-3917 | Bug | software | no | Lite (Bug Mode) | 2026-12-03 |

| Field | Value |
|---|---|
| Source | `proposal.md` (approved by Santi, 2026-12-03), defects D1, D2, D4, D5, D6. D3 withdrawn. D7 added 2026-12-03 as FR-7 (diagnosed by Yeck, agreed by Santi) |
| Approval Mode | gated |
| Owners | **Back (FR-2, FR-5, FR-7 back): Santi.** **Front (FR-1, FR-3, FR-4, FR-6, FR-7 front): Yeck**, on `fix/review-round2-labels-front` from `staging` (Santi, 2026-12-03; overrides the proposal's first draft) |
| Branch | `fix/review-round2-uat-findings` |

## 2. Executive Summary

The round-2 screens show five defects (six requirements: D2 splits into FR-2 and FR-3) to reviewers and admins: a finish message that ignores escalations, an "answered by SP" count that drops after the Lead or TPB decides, the word "open" on closed comments, stale help text, a TPB/PPU header naming the previous step, and an "Escalated comments" / "Cases" heading on fields that have no case. This spec fixes the words and counts only; no flow, state or rule changes.

## 3. Glossary

| Term | Meaning |
|---|---|
| Case | A round-1 comment the Lead escalated (TPB view), or one the TPB sided with the assessor on (PPU view) — the existing `isCase` rule |
| Answered by SP | A comment whose program response is accept, accept with comment, or disagree. A clarification request is not an answer (P2-3911) |
| Reader's step | The step of the role reading the result: Lead → step with audience Lead, TPB → TPB step, PPU → PPU step |

## 4. System Context & Scope

- **In scope:** Lead finish confirmation (round 2); QA results list counts; Cycle → People help texts; review header step for TPB and PPU; TPB and PPU thread headings.
- **Out of scope:** nicknames (D3, anonymity is intended — `docs/qa-context.md`); review sections vs Reporting (AC 1, own proposal); Lead delete rule (unchanged, Q1); "value when commented" (unchanged, Q2); auto-finish dialog (FR-12, unchanged).
- **Current behavior** (cited in `proposal.md` § 3, verified on `origin/staging` 2026-12-03):
  - finish text counts only the reviewer's own round-2 comments — `client/src/app/pages/workspace/review/review.mapper.ts:988`;
  - "answered" in the QA worklist counts by the comment's current state — `server/src/assessment/worklist.store.ts:540-548`. The SP view does **not** have the defect: it maps every round-2 state back to the program's latest response before counting (`server/src/assessment/sp-view/sp-view.store.ts:271-289` in SQL, `sp-thread.ts:144` `programSideState` in memory);
  - the list calls every counted comment "open" — `client/src/app/pages/workspace/results/results-table.ts:179`;
  - help texts — `client/src/app/pages/workspace/cycle/timeline-people.logic.ts:19-20`;
  - header step = latest existing round-2 assessment — `server/src/assessment/assessment.service.ts:3171-3174`, `server/src/assessment/role-steps.ts:214-233`;
  - thread heading fixed per mode — `review.mapper.ts:206-211`, `:994`.

## 5. Stakeholders / Personas

| Role | What they need |
|---|---|
| Lead Assessor | A finish message that says what will be escalated |
| TPB, PPU | The step they are in; "case" headings only on real cases |
| QA Admin, reviewers (results list) | Counts that keep a program's answers after round 2 (as the SP view already does), and no "open" on closed comments |
| QA Admin | Help texts that describe the roles as built |

## 6. Functional Requirements

### FR-1: Lead finish message counts escalations (D1)
In round 2, the Lead's finish confirmation SHALL state how many **core** fields will be escalated to the TPB; with none, it SHALL state only the fields reviewed.

#### Scenario: One escalated comment
- GIVEN a round-2 result whose 9 core fields are decided and 1 of them holds an escalated round-1 comment
- WHEN the Lead clicks Finish assessment
- THEN the confirmation reads "9 fields reviewed, 1 escalated to the TPB" and the result becomes Pending for TPB review
- BUT it must NOT say "0 with comments"
- AND IT MUST keep the round-1 assessor text ("N with comments") and the TPB/PPU texts unchanged

#### Scenario: No escalation
- GIVEN every core field is decided and none is escalated
- WHEN the Lead's finish confirmation shows
- THEN it reads "N fields reviewed." followed by the existing "The result becomes Quality Assessed" clause
- BUT it must NOT say "0 escalated" or "with comments"

### FR-2: "Answered by SP" keeps the program's answer (D2)
The QA results list SHALL count a comment as answered by SP when its latest program response is accept, accept with comment, or disagree — whatever state a later Lead, TPB or PPU decision moved it to. This is the rule the SP view already applies; the SP view's behavior does not change (its rule moves to a shared builder). The docs that state the old rule (`docs/sp-view/README.md:60`, LRL-R-2 of `escalation/round-2-live-result-list`) are amended in the same change.

#### Scenario: Count survives round 2
- GIVEN a result with 3 comments the program answered (2 accept, 1 disagree)
- WHEN the Lead agrees with the program and the result ends Quality Assessed
- THEN the QA list still shows 3 answered by SP
- BUT it must NOT count a comment whose latest response is a clarification request, a withdrawn comment, or a deleted comment
- AND IT MUST give the same number as the SP list for the same result

### FR-3: The comments column does not say "open" (D2)
The results list SHALL keep counting every live comment of the chain, and its text SHALL NOT call them "open".

#### Scenario: Quality Assessed result
- GIVEN a Quality Assessed result with 3 live comments
- WHEN a reviewer opens the results list
- THEN the row reads "3 comments" (narrow layout and screen-reader text alike), a row with none reads "No comments", and the sort options read "Comments (most first)" / "Comments (fewest first)"
- BUT the comments column, its empty text and its sort labels must NOT contain the word "open"

### FR-4: Help texts describe round 2 (D4)
Cycle → People SHALL describe the Lead as deciding core-field comments in step 3 (agree with the program or escalate to the TPB) and the TPB as siding with the program or the assessor on each escalated comment in step 4. Every other reachable user-visible text that calls escalated fields "highlighted" (Overview, Assessors list and drawer) SHALL say "escalated". Texts of the old highlight design that the app can no longer render (the mapper never enables them) are out of scope.

#### Scenario: Help text
- GIVEN an admin opens Cycle → People on any timeline
- THEN the Lead and TPB hints match the sentence above
- AND the Overview texts, the Assessors role descriptions and the Assessors drawer say "escalated"
- BUT no reachable user-visible text may contain "highlight"

### FR-5: Header shows the reader's step (D5)
For a round-2 result, the review header SHALL show the step of the TPB or PPU reading it, even before that reader's first write.

#### Scenario: TPB before first write
- GIVEN step 4 is open and the Lead finished 10200 (Pending for TPB review)
- WHEN the TPB opens 10200
- THEN the header reads "Step 4 · Third-Party Broker review"
- AND for the PPU in step 5 it reads "Step 5 · PPU review"
- AND an Admin acting as TPB or PPU sees that role's step, like the role itself
- BUT the Lead, assessor and Admin-without-acting-role headers must NOT change from today
- AND IT MUST NOT change which assessment any write goes to, the status, or the worklist (DD-3 keeps its meaning for everything but the header label)

### FR-6: Case headings only on cases (D6)
In the TPB and PPU views, a field's thread SHALL be titled "Escalated comments" (TPB) or "Cases" (PPU) only when it holds at least one case; any other field's history SHALL be titled "Comments".

#### Scenario: Accepted title comment
- GIVEN 10200's Title comment was accepted by the program and approved by the Lead, and its Climate comment was escalated
- WHEN the TPB opens 10200
- THEN Title shows "Comments 1" and Climate shows "Escalated comments 1"
- AND the PPU sees "Comments 1" on Title and "Cases 1" on Climate
- BUT the "N to decide" / "N open" badges must NOT count non-case items

### FR-7: Show the current Reporting value of a changed case field (D7)
When the PPU view marks a case field "Changed in Reporting Tool on <date>", it SHALL also show the field's current Reporting value under the tag, formatted like the field's own value. The judged value (round-2 snapshot) stays the field's main value.

#### Scenario: PPU corrected climate
- GIVEN 10200's Climate case (TPB sided with the assessor) and Climate changed in Reporting from Not Targeted to Significant
- WHEN the PPU opens 10200 in step 5
- THEN Climate shows "Not Targeted", the tag "Changed in Reporting Tool on 03 Dec 2026", and under it "Now in Reporting: Significant"
- BUT when the current value is not available (the Reporting read failed, or the reader is not the PPU checking it) the field must NOT show an empty or wrong "Now in Reporting" line — only the tag, as today
- AND IT MUST NOT store the Reporting value or change the snapshot, the field's validation, or the case

## 7. Non-Functional Requirements

| ID | Attribute | Scenario | Measure |
|---|---|---|---|
| NFR-1 | Performance | Results list with the new answered count (and sort by answered) | Page query time on qatest timeline 52 no worse than today ± 10 %. The count adds correlated subqueries per comment (latest response kind, answered-clarification check) on `idx_sp_comment_responses_comment`; checked at the HITL pause |

### Defect classes and their gates

| Defect class | Gate | Substitute / accepted risk |
|---|---|---|
| Wrong count in SQL (FR-2) | `cd server && pnpm test` — worklist store SQL test (SQL-text tests, as today) | The SQL tests read text, not a database: the real count is checked on qatest (HITL) — 10199 must read 3 answered in both the QA list and the SP list |
| Wrong text / count in a view model (FR-1, FR-3, FR-4, FR-6) | `cd client && npx ng test` on `review.mapper`, `results-table`, `timeline-people.logic` | — |
| Compiler-only (typed view models) | `cd client && npx ng build`; `cd server && pnpm build` | — |
| Header step chosen wrongly for a role (FR-5) | `cd server && pnpm test` on the view header, TPB and PPU before first write | — |
| Visual regression on narrow list rows | none automated | HITL check on qatest at 390 px and 1440 px |

## 8. Requirement ID Index

| ID | Title | Scenarios | Owning task(s) |
|---|---|---|---|
| FR-1 | Lead finish message counts escalations | One escalated comment; No escalation | tasks.md |
| FR-2 | "Answered by SP" keeps the program's answer | Count survives round 2 | tasks.md |
| FR-3 | The comments column does not say "open" | Quality Assessed result | tasks.md |
| FR-4 | Help texts describe round 2 | Help text | tasks.md |
| FR-5 | Header shows the reader's step | TPB before first write | tasks.md |
| FR-6 | Case headings only on cases | Accepted title comment | tasks.md |
| FR-7 | Current Reporting value under the changed tag | PPU corrected climate | tasks.md |
| NFR-1 | List query time | — | tasks.md |
