# Round 2 review: wrong counts, labels and headings — Proposal

> **Answer first.** The P2-3912 UAT on qatest (2026-12-03) ran the full round on real data (results 10199 and 10200, timeline 52, through Lead → TPB). The Lead decisions and end states work. Five display defects remain: two wrong counts, one wrong step label, one wrong heading, one stale help text (D3 was withdrawn on 2026-12-03). All five have a confirmed cause in the code and are small. Three other observations are behavior the spec asks for, and they go to Open Questions, not to the fix.

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/round-2-review-labels` |
| Slug | `round-2-review-labels`, derived from the free-text argument (UAT findings list) |
| Type | Bug |
| Deliverable | software |
| Stack (detected) | Angular (`client/package.json`) → `angular-developer`<br>Tailwind CSS (`client/package.json`) → `tailwind-design-system`<br>NestJS (`server/package.json`) → `nestjs-feature`, `nestjs`, `nestjs-auth`, `nestjs-data`, `nestjs-testing`, `nestjs-production` |
| Tickets | P2-3912 (Lead), P2-3916 (TPB) |
| Sources | UAT by Santi on qatest, 2026-12-03, run through Claude in Chrome. Accounts: assessor, lead, TPB, PPU test users; program answers given in the prtest QA module |
| Visual source | None. Text and count fixes on existing screens |
| Approval Mode | gated |
| Branch | `fix/review-round2-uat-findings`, from `origin/staging` |
| Owners | Front: Yeck (`review-*`, `results-*`, `cycle/*`, `assessors/*`, `overview/*`). Back: **Santi** (decided by Santi, 2026-12-03; Juanda left 2026-11-27) |
| Requested by | Santi (business / QA product), 2026-12-03 |

## 2. Intent

Make the round-2 screens tell the truth about what happened: the counts, who finished, which step is open, and which comments were really escalated. Reviewers and admins rely on these words to know what is left to do.

## 3. Problem / Current Behavior

Seen on qatest, timeline 52 "P2-3912 Lead UAT", 2026-12-03. Every row cites the code that causes it, checked on `origin/staging`.

| # | What the user sees | Cause | Source |
|---|---|---|---|
| D1 | Lead finishes 10200 with one comment escalated; confirm text says **"9 fields reviewed, 0 with comments"** | In round 2 the "with comments" count reads only `f.comments` (the Lead's own new comments). Round-1 comments and the Lead's agree/escalate decisions live in `f.thread`, so they are never counted | `client/src/app/pages/workspace/review/review.mapper.ts:988`; `review-footer.html:7` |
| D2 | 10199 is **Quality Assessed** but the list still says **"3 open comments · 2 answered by SP"**. Before round 2 it said 3 · 3 | "Comments" counts every live comment in the chain in any state, closed ones included, and the client calls them "open". "Answered by SP" counts only the states `accepted`, `accepted_with_comment`, `disagreed`; a Lead/TPB decision moves a `disagreed` comment to another state, so the answer stops counting | `server/src/assessment/worklist.store.ts:532`, `:540-548`; `client/src/app/pages/workspace/results/results-table.ts:179`, `:181` |
| ~~D3~~ | Banner **"Finished by Assessor MC"** and list subtitle **"SP01 · Assessor MC"** for the Lead | Not a role label: it is the user's nickname. The Assessors drawer pre-fills every new user's nickname as `'Assessor ' + initials`, whatever the role | `client/src/app/pages/workspace/assessors/assessor-drawer.ts:261`; `client/src/app/core/api/acting-role.ts:92` |
| D4 | Cycle → People, Lead assessors help text: **"…mark as highlight the comments that need the broker, with an instruction (step 3)."** TPB text: **"Decide each highlighted field…"** | Hard-coded text from the earlier "highlight" design, which round 2 replaced with Agree with the program / Escalate to TPB (P2-3912 Jira comment, Yeck 2026-11-20) | `client/src/app/pages/workspace/cycle/timeline-people.logic.ts:19-20` |
| D5 | TPB opens 10200 while step 4 is open; header says **"Step 3 · QA open for Lead Assessors"** | The header step is the latest assessment of the round. The TPB's step-4 assessment does not exist until its first write, so the Lead's step 3 is shown | `server/src/assessment/assessment.service.ts:3171-3174`; `docs/specs/escalation/round-2-tpb/front-contract.md:52` |
| D6 | TPB view of 10200: the **Title** (comment accepted by the program, then approved by the Lead) shows a block **"Escalated comments 1"**. Same in the PPU view: **"Cases 1"** on the Title | The heading is fixed per reader mode (`tpb: 'Escalated comments'`, `ppu: 'Cases'`) and the thread lists every live comment, not only escalated ones | `review.mapper.ts:209-210`, `:567`, `:994`; `round-2-tpb/front-contract.md:60` |

**Also seen in the PPU step (same UAT, later the same day):**

- D5 repeats for the PPU: the header reads "Step 4 · Third-Party Broker review" while step 5 is open. Same cause as D5.
- **D7 (diagnosed by Yeck, 2026-12-03 — in scope as FR-7):** the PPU changed climate to Significant in Reporting and re-submitted. The PPU view showed the tag "Changed in Reporting Tool on 03 Dec 2026", but the value still read "Not Targeted". Not a bug of P2-3917 FR-9: the view shows the value the Lead and TPB judged (the round-2 snapshot); when a PPU opens the result the back compares with Reporting and stores only the date (`assessment.service.ts:3075-3113`, `checkReportingChanges`). Change agreed by Santi with Yeck (Slack, 2026-12-03): show the current Reporting value under the tag ("Now in Reporting: Significant").

## 4. Proposed Outcome

| # | After the fix |
|---|---|
| D1 | In round 2, the confirm text counts what the reviewer decided: for the Lead, "N escalated" (and agreed), for the TPB, the cases decided. It never says "0 with comments" when a comment was escalated |
| D2 | "Comments" keeps counting every live comment of the chain, closed ones included, and the word "open" is dropped from its text (Santi, 2026-12-03). "Answered by SP" keeps counting a comment the program answered, even after a Lead/TPB decision changes its state |
| ~~D3~~ | **Withdrawn — not a defect.** Reviewers must stay anonymous, so the default nickname "Assessor XX" is right for every role, the Lead and the TPB included (Santi, 2026-12-03) |
| D4 | Help text matches round 2: Lead = agree with the program or escalate to the TPB, on core fields (step 3). TPB = side with the program or the assessor on each escalated comment (step 4) |
| D5 | The header shows the step the reader is working in (step 4 for the TPB, step 5 for the PPU), even before their first write |
| D6 | The TPB sees "Escalated comments" only on fields that have an escalated comment. Other fields show their history under the neutral heading **"Comments"** (Santi, 2026-12-03). Same rule for the PPU heading "Cases" |

## 5. Scope

- D1, D2, D4, D5, D6 above, round-2 Lead and TPB views, results list and Cycle People panel.
- A regression test per defect (Bug Mode).
- Check the same patterns in the PPU view (`ppu: 'Cases'`) while fixing D5 and D6.

## 6. Non-Goals

| Item | Why it is out |
|---|---|
| **AC 11: Lead deletes other reviewers' comments** | Built and working. Delete is offered only on comments the program has **not** answered, as the spec says (`docs/specs/escalation/round-2/requirements.md:258-267`, OQ-8; `review.mapper.ts:597`). In the UAT every comment was answered, so no Delete showed. Business confirmed this rule (Q1) |
| "Value when commented" missing on the Title thread | By design: hidden when the value at comment time equals today's value (`review.mapper.ts:575`). Business confirmed it (Q2) |
| Review shows every Reporting section (AC 1) | Business confirmed it is wanted (Q3). New behavior → its own proposal |
| PPU view value after a Reporting change (D7) | Moved in scope as FR-7 (2026-12-03) |
| Approving the last core field opens "Finish as Quality Assessed?" at once | By design: FR-12 auto-end (`round-2/requirements.md:293-301`; `review-view.ts:397-404`) |
| First "Load results" failed with "We could not reach the QA service", then worked | Seen once, not reproduced. Track only if it repeats |
| Step 2 window closed before the program answered | Admin set a one-minute window during the UAT. Not a defect |
| Review sections differ from Reporting (ToC shown; Geographic location and Evidence not shown) | Needs a business decision → Q3 |
| AI suggestion shows only "not available" | Belongs to the AI story → Q4 |
| Deletion history ("Deleted by … on …") | P2-3915 |

## 7. Affected Users, Systems, And Specs

| Area | Files |
|---|---|
| Review page (front) | `client/src/app/pages/workspace/review/review.mapper.ts`, `review-footer.html` |
| Results list (front + back) | `client/src/app/pages/workspace/results/results-table.ts`; `server/src/assessment/worklist.store.ts` |
| Review header (back) | `server/src/assessment/assessment.service.ts` |
| Cycle People panel, Assessors drawer (front) | `client/src/app/pages/workspace/cycle/timeline-people.logic.ts`; `client/src/app/pages/workspace/assessors/assessor-drawer.ts` |
| Users | Lead Assessor, TPB, PPU, QA Admin |
| Specs touched | `escalation/round-2`, `escalation/round-2-tpb`, `escalation/round-2-live-result-list` (LRL-R-2 count wording) |

## 8. Visual Reference

- Source: None
- Notes: wording and counts on existing screens. The UAT screenshots are in the session with Santi, 2026-12-03.

## 9. Bug Diagnosis

### Observed Symptom

The six rows of § 3, all on qatest, timeline 52, results 10199 (ended Quality Assessed) and 10200 (Pending for TPB → Pending PPU).

### Reproduction Steps

1. Admin creates a complementary batch with all five steps and assigns one assessor, Lead, TPB, PPU.
2. Program submits two results in Reporting; admin loads them into round 1.
3. Assessor comments on two core fields of each result and finishes → both "Returned to program".
4. Program (prtest → Quality Assurance): result A disagrees on one core comment and accepts the other; result B accepts one and disagrees on the other. Fix the accepted ones in Reporting, re-submit both.
5. Admin opens step 3 and loads round 2.
6. Lead: on A, agree with the program and approve the rest → Quality Assessed (**D2**). On B, escalate the disagreed comment and finish → read the confirm text (**D1**).
7. Admin opens step 4. TPB opens B → header (**D5**), Title block (**D6**).
8. Admin → Cycle → People (**D4**).

Expected vs actual: § 3 and § 4.

### Root Cause (confirmed)

One cause per row, cited in § 3. In short:

- **D1, D6:** the round-2 front reuses round-1 counters and a fixed heading per mode. Neither reads the round-2 thread items or their decisions.
- **D2:** the list counts were defined for round 1 (LRL-R-2) and use the comment's *current* state, which round-2 decisions change.
- **D3:** withdrawn; the default nickname is anonymous on purpose.
- **D4:** text left from the earlier "highlight" design.
- **D5:** the header falls back to the latest existing assessment, and the TPB/PPU assessment is created lazily.

### Blast Radius

| Check | Recorded as | Result |
|---|---|---|
| **Already fixed?** | `git fetch origin; git log --all --since=2026-12-01 --oneline -- <review.mapper.ts> <worklist.store.ts> <assessment.service.ts> <timeline-people.logic.ts> <assessor-drawer.ts> <results-table.ts>` and `git log --all -i --grep=P2-3912 --since=2026-12-01`, run 2026-12-03 | No commit touches D1–D6. Hits are F-036 (Lead deletes in round 1, rows open their own round) and an assessors CLARISA fix — not these symptoms |
| **Live path?** | Each cause sits on the code the qatest screens render: footer → `page.commented` (`review.mapper.ts:988`); list → `worklist.store.ts` counts → `results-table.ts`; header → `assessment.service.ts:3171`; thread → `THREAD_TITLES[mode]` (`:994`) | On the live path for all six |
| **Siblings on the same state** | `ppu: 'Cases'` heading (`review.mapper.ts:210`) and the PPU header use the same mechanisms as D5/D6; the TPB help text (`timeline-people.logic.ts:20`) shares D4 | In scope (check PPU while fixing) |
| **Downstream consumers** | `answeredBySp` / `comments` feed the results list and `docs/sp-view/README.md:60` (SP view uses the same count); `header.step` is read by the review header and the overview. Unit tests of `review.mapper` and `worklist.store` | UNVERIFIED — confirm at source before relying on it. Owner: Yeck, in `/akili-specify` (list every consumer of `answeredBySp`, `commentCount` and `header.step`) |

No data integrity or security effect: all five are read-side wording and counts.

### Fix Strategy

Smallest safe correction per row; one Lite spec in Bug Mode with a regression test per defect (red before, green after).

| # | Fix | Layer | Size |
|---|---|---|---|
| D1 | Round 2: count decided thread items (escalated / agreed) and change the wording to match | front | small logic |
| D2 | "Answered by SP" counts comments that have an SP response, not by current state; drop "open" from the column text; keep counting all live comments | back + front | small logic + copy |
| D4 | Rewrite the Lead and TPB help texts | front | copy |
| D5 | `header.step` = the reader's role step for round 2, not the latest assessment | back | small logic |
| D6 | TPB/PPU heading only where a case exists (filter with the existing `isCase`, `review.mapper.ts:900-903`); "Comments" elsewhere | front | small logic |

D4 alone would fit `/akili-quick`. They ride in this spec because they are the same UAT and the same reviewer, and splitting adds overhead with no gain.

## 10. Approach Options

| Option | What | Trade-off |
|---|---|---|
| **A. One Lite bug spec (recommended)** | D1–D6 in one spec, one branch, one regression suite | Smallest overhead; one review. Mixes front and back, but each change is small; back owned by Santi, front by Yeck |
| B. Two specs: front (D1, D4, D6) and back (D2, D5) | Split by layer | Cleaner ownership if a new back dev joins; twice the ceremony for ~6 small changes |
| C. Quick fix only for D4; defer the rest | Ship copy now | Leaves the misleading counts (D1, D2) that confuse users during the real cycle |

## 11. Recommended Approach

**Option A.** All six come from one UAT, are small, and split cleanly into back (Santi) and front (Yeck). One spec keeps the regression tests together. D2 changes the round-1 count rule in LRL-R-2, so `/akili-specify` must update that requirement in the same change.

## 12. Risks, Dependencies, And Open Questions

| Type | Item |
|---|---|
| Risk | D2 changes a server count also used by the SP view. A wrong rule could change what programs see. Mitigation: consumer list in specify, test both views |
| Risk | D5 changes a field the overview may read. Same mitigation |
| Dependency | Back owner: Santi (2026-12-03), since Juanda left 2026-11-27 |
| Q1 — answered | **No.** The Lead must not delete a comment the program already answered (Santi, 2026-12-03). Current behavior and FR-10 / OQ-8 stay. Only the Jira AC 11 wording needs that clarification |
| Q2 — answered | **Only when the value changed** (Santi, 2026-12-03). Current behavior (`review.mapper.ts:575`) stays; no fix |
| Q3 — answered | **Yes: the review shows every Reporting section, in the Reporting order** (Santi, 2026-12-03). This is new behavior (AC 1), not a label fix → separate proposal, outside this spec |
| Q4 (Angel) | Is AI suggestion "not available" acceptable for closing P2-3912, with the AI story separate? Santi has no answer yet; ask Angel |
| Open from Jira | The three back questions in Yeck's comment of 2026-12-03 (Lead deciding own round-1 comment; `leadsType` per assignment vs grant; `applyEnd` sending `not_qaed` after the first assessor) |

## 13. Success Criteria

- Re-running the UAT steps of § 9 on qatest shows none of D1, D2, D4, D5, D6.
- Each defect has a regression test that fails on today's code and passes after.
- The PPU view does not show the D5/D6 pattern.
- Q1–Q4 answered and recorded in `docs/qa-context.md` or the round-2 spec.

## 14. Next Step

```text
/akili-specify bugfix/round-2-review-labels
```

Bug Mode, Lite depth: converts D1–D6 into a fix plan with one regression test each.
