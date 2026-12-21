# QA context — the team's shared memory

> What holds now, not the history. Every fact with its source and date. Anything doubtful goes to *Open questions*.
> 🛑 No passwords, tokens, user names or personal data (rules in `CLAUDE.md` § 5).

## What it is
- A new **Quality Assurance (QA)** platform for the results reported in PRMS (Reporting Tool), built from scratch in Q4 2026. *(Yeck, 2026-10-05)*
- It replaces the current QA app (`qa.cgiar.org`), which PRMS today only shows inside an iframe, with no data exchange. *(Yeck, 2026-10-05)*
- Team: Yeck (front), Juanda (back), Juanpa (design), Santi (QA business). *(Yeck, 2026-10-06)*
- QA process owner: **Mariagiulia (MG)**. She decides the rules of the QA process (who reviews what, in which step, what each role may do); questions about the flow or role powers go to her. *(Santi, 2026-12-02)*

## QA flow (per result)
1. **Assessor** reviews each field: approves it or comments what to change. They can withdraw a comment while the program has not answered it. Any answer from the program, a rejection included, opens the field again for the assessor. *(Santi via Yeck, 2026-11-12)*
   - **Finish in round 1** (the sign-off, while step 1 is open) needs **every field shown on the page** approved or carrying a live comment (not withdrawn, not deleted), core or not. Fields the page hides (an empty optional field, a ToC question the planned-result answer drops, a field that does not apply) never block. The page names the missing fields, each a link to its card, and the server refuses with the same list (409 `ASSESSMENT_FIELDS_UNREVIEWED`). While step 1 is open the warn step offers only "Review them", no "Finish anyway" (an acting Admin whose step lookup failed may still see it; the server then refuses with the same list). *(Santi, 2026-12-19, after Mariagiulia's report; spec `changes/round-one-finish-all-fields`)*
2. **Program member (SP)** accepts or rejects each comment; when accepting, corrects it in the Reporting Tool. The program answers inside the Reporting Tool embed: there is no program screen in the new QA.
   - A program can no longer request a clarification on a comment. Clarifications already stored still show, the assessor can still answer them, and the Lead decides them in round 2. *(Mariagiulia, 2026-12-14; spec `changes/lead-review-mg-feedback`)*
3. **Lead assessor** (step 3, round 2) works on core fields only. They validate what the program corrected, and on each core comment the program disagreed with they choose *Agree with the program* (the field turns green; the comment closes when the review ends; the comment is optional) or *Escalate to TPB*, with a required comment. The Lead may also escalate a core comment the program accepted: this is optional, never blocks validation, and *Finish review* still needs every grey core field validated or escalated. When every core field is green the result becomes Quality Assessed by itself; otherwise the Lead finishes the review explicitly and the result is Pending for TPB review. *(P2-3912; back lead, 2026-11-19, spec `escalation/round-2`; replaces the earlier "highlight, no final step" reading of 2026-11-12; escalating accepted comments and the optional *Agree* comment: Mariagiulia, 2026-12-14, spec `changes/lead-review-mg-feedback`)*
   - **Not implemented:** on a core comment the program **accepted**, the Lead may instead choose *Not implemented* (a comment text is required): the program accepted the change but it is not in the Reporting Tool. It is optional like *Escalate*, is offered only when the timeline has a PPU step, and keeps the field grey until the PPU marks it Done, so the result cannot end Quality Assessed before then. With no escalation the result goes **straight to the PPU** (Pending PPU) and the TPB never sees it. With both kinds the TPB decides only the escalated ones; the PPU then gets the not-implemented cases too. The program keeps reading *Accepted*. *(Santi, 2026-12-16; spec `changes/lead-not-implemented-highlight`)*
   - The Lead may delete another reviewer's comment **only while the program has not answered it**; an answered comment cannot be deleted. *(Santi, 2026-12-03, after the P2-3912 UAT)*
   - In the Lead's view, a comment shows "Value when commented" **only when that value differs from today's value**. *(Santi, 2026-12-03)*
   - **Moving a group ahead early:** while step 2 is in progress, the QA Admin may move a group (science program × result type) to step 3 (round 2) before step 3's date, but only when **every** result of the group is back: resubmitted in Reporting after the return, or carried to the Lead as not finished. The move is always manual, never automatic. The Lead works on moved results right away, and the program can no longer respond on them; the other results keep their dates, and their program keeps responding until step 2 closes. *(Santi, 2026-12-14; spec `changes/move-ahead-early`, checked on qatest the same day)*
   - **Comments still to decide (Results page):** in round 2 the Lead (and the QA Admin) sees, per result and in total, how many comments still need the Lead's decision, counted **per comment**: *Program disagreed* = a live comment on a field the Lead decides (core; every assessed field when the result came "Not finished in round 1") that the program disagreed with, never answered, or left in clarification, with no Lead decision; *Accepted, value unchanged* = a core comment the program accepted whose field did not change for round 2, with no Lead decision and the field not approved. Accepted with a changed field = nothing to decide. The count goes down with *Agree with the program*, *Escalate to TPB* or *Not implemented*; nothing is pending once the Lead finished or when step 3 is closed or not open yet. Filters never change the totals. *(Santi, 2026-12-20; spec `changes/lead-round-two-worklist-counts`, checked on qatest the same day)*
   - **TPB on results moved early:** the TPB may decide an escalated result that was moved early before step 4 opens by date, until step 4 closes; results not moved keep step 4's dates. *(Santi, 2026-12-14; spec `changes/move-ahead-early` Q3)*
4. **Third-party broker (TPB)** decides each escalated core comment: *Agree with the program* or *Agree with the assessor*, with a comment. *Agree with the assessor* opens a case for the PPU (result: Pending PPU). *(P2-3916; checked end to end in the P2-3912 UAT on qatest, Santi, 2026-12-03)*
5. **PPU** applies the required change in the Reporting Tool and marks it as done in QA (*Mark as done*). While the result is In QA the program cannot edit it, so a QA Admin un-submits it in Reporting, applies the change and re-submits it. When the last case is done the result becomes Quality Assessed in QA and in Reporting. The PPU does not see AI suggestions. The PPU's cases are the ones the TPB sided with the assessor on and the Lead's *Not implemented* ones; both close with *Mark as done*. *(Ángel, meeting with Juanpa, 2026-11-17; admin un-submit decided by Santi with Ángel, 2026-11-30; checked in the UAT, 2026-12-03)*

*(Santi, 2026-09-30; steps 1, 2, 4 and 5 detailed by Santi via Yeck, 2026-11-11 and 2026-11-12; step 3 sourced inline)*

- Every reviewer sees the result with **the same sections as the Reporting Tool form, in the same order** (P2-3912 AC 1). Today the review shows Theory of Change and leaves out Geographic location and Evidence; to be built. *(Santi, 2026-12-03)*
- **Step 1 close** (the step's closing minute, Rome time) does not depend on the assessor's Finish, which is only a sign-off ("Assessed"). Each result still in round 1 ends as follows: at least one live comment → **Returned to program**, and its unreviewed fields are kept for the Lead · no comment and every Assessed field green → **Quality Assessed**, released to Reporting · no comment and any field unreviewed, or never opened → **Not finished in round 1**, carried to the Lead in round 2. Until the close, signed-off results still count as pending. *(Santi, 2026-12-11; `server/src/assessment/assessment-rules.ts` `closeOutcome`)*
- **Evidence per complementary entry (QA-15).** Each entry of an innovation package's complementary components names its innovation / enabler / solution (`entryElements`), paired by position with the bundle list; when the two lists do not match, no names are shown. *(Santi, 2026-12-15; spec `changes/review-evidence-per-entry`)*
- **Filter results by assessor (F-095).** Results filters by who appears in **Assessed by**: round 1 = anyone who validated, commented or signed off on the current-step assessment; round 2 = who finished it. Counters ignore the filter. *(Santi, 2026-12-15; spec `changes/worklist-assessor-filter`)*

## Knowledge Products (KPs)
When a load brings results into step 1, each KP falls into one of three groups (the 2025 rule):

| Group | Rule | In QA | In Reporting |
|---|---|---|---|
| Not in QA | Not MELIA and type ≠ Journal Article | Not assessed | Released as `qaed` right after the load |
| Auto-validated | Journal Article whose CGSpace and WoS data match (year, ISI, peer reviewed, accessibility) | "Auto-validated", not assessed | Released as `qaed` right after the load |
| Any other KP | — | "Pending", **assessed in step 1 like any other result** | Stays In QA until reviewed |

- KPs to review do **not** wait for step 3. Ticket P2-3905 AC13 and P2-3906 AC6 said the opposite; both were corrected by comment. *(Juanda, back lead, 2026-11-04; Angel to confirm on Jira)*
- Taking a result into QA ("intake") locks it In QA in Reporting: its program can no longer edit or unsubmit it until QA releases it. *(Reporting contract v1.29; step-1-loads spec, 2026-11-04)*

- **KP type and MELIA on the worklist (QA-16, QA-17).** Each KP row shows its type and a MELIA pill, and the worklist filters by KP type and by MELIA. KP rows only: other result types never match these filters. A KP with an unknown type matches no type filter. *(Santi, 2026-12-15; spec `changes/worklist-kp-type-melia`)*
- Reporting sends the KP type and MELIA flag (`knowledge_product.type`, `knowledge_product.is_melia`): on TEST the loaded KPs show "Journal Article" and MELIA false, and the backfill filled the KPs loaded before the change. No MELIA KP exists on TEST yet. *(Santi, qatest walk, 2026-12-16)*
- MELIA KPs need two assessors (F-074). QA does not enforce this yet: any assessor can finish a MELIA KP; the idea is in `docs/ideas.md`. *(Santi, 2026-12-15)*

## AI suggestions on IRL / IUL
- Reporting sends the innovation readiness (IRL) value as an **option id, not the level**. The level lives only in the option name, and the name carries no number. Seen on TEST: 11 "Idea", 13 "Formulation", 16 "Model/Early Prototype", 17 "Semi-Controlled Testing" (level 6). *(captured on qatest, results 8605, 8568, 8565, 10207; Santi, 2026-12-04)*
- So QA cannot tell the reported level of a labelled IRL/IUL: the reason check is off for those fields, and Approve validates them with no reason. To ask for the reason again, the AI worker has to expose the reported level (follow-up in `docs/ideas.md`). *(Santi, 2026-12-04; spec `bugfix/ai-reason-reported-level`)*
- The AI only suggests a level when the result's evidence is a public link with a quote that supports it. Otherwise the suggestion is `unavailable` (`private_link`, `no_supporting_quote`). *(seen on qatest, 2026-12-04)*
- An Admin acting as Assessor is an assessor: the Admin account belongs to the person who coordinates and runs the QA process. So an acting Admin can validate an IRL / IUL that needs a reason (reported level 2+ above the AI level), and that reason and the AI usage **still count in the AI metrics** (FR-11). The usage is stored as `ADMIN_AS_ASSESSOR` / `ADMIN_AS_LEAD_ASSESSOR`, not as the real role, so the metrics can tell the coordinator apart from the reviewers, and an Admin's row never takes a real reviewer's once-per slot. *(Santi + Yeck, 2026-12-07)*

## Platform roles
- Six roles: **Admin** (QA coordination: opens and closes phases, builds batches, assigns assessors) · **Assessor** · **Lead assessor** · **Third-party broker (TPB)** · **PPU** · **Program**. There is no PCU and no Guest role. *(Santi via Yeck, 2026-11-11)*
- The server stores them as `ADMIN`, `ASSESSOR`, `LEAD_ASSESSOR`, `TPB`, `PPU`, `PROGRAM` (`client/src/app/core/auth/auth.models.ts`).
- Reviewers stay **anonymous**: screens show their nickname, by default "Assessor" + initials, for every reviewer role (Lead and TPB included). *(Santi, 2026-12-03)*

## Fields and comments export (P2-3914)
- Purpose: the QA coordinator downloads the fields and comments per step and per science program to analyse the process and keep a record. Works like the Excel export of the Reporting Tool's Result Center: the user picks the fields. *(Jira P2-3914, 2026-11-23)*
- The server builds the .xlsx (one endpoint) and checks each role's scope; the front only has the drawer and the download. *(Juanda, 2026-11-11)*
- Filters: timeline, step, science programs, result types, QA status, which fields (a checklist by review section, all checked at first), and "include deleted comments" (off by default). *(Juanda, 2026-11-11; Jira P2-3914 and Juanpa, 2026-11-23)*
- For each result and field the file has: the field value, every comment on it with the reviewer's nickname, date and time and the step it was made in, the program's response (Accept, Accept with comment, Disagree, or the Request clarification of older responses) and its text, the field's validation status (green or grey) and the result's current QA status. Per result: code, title, science program, result type, timeline, "Assessed by". *(Jira P2-3914, 2026-11-23)*
- Results in Editing are never exported; no scheduled or automatic exports. *(Jira P2-3914, 2026-11-23)*
- The three "Export comments" buttons (a result's menu in Results, a timeline's menu and a step's progress drawer in Cycle) open the same drawer with that scope set. *(Juanda, 2026-11-11)*
- One row per comment with the whole path, then the lead's decision and comment, the TPB's decision and the PPU's "done". Only step 1 exists today; the later columns come out empty until those steps are built. *(Juanda, 2026-11-11)*
- Who downloads: the QA Admin, any timeline; lead assessors, TPB and assessors, only their scope. *(Juanda, 2026-11-11)*
- Not in the December batch. *(Juanda, 2026-11-11)*
- **SP export (QA-24):** the Science Program downloads all its comments of a timeline from the SP view (`GET /sp/timelines/:id/comments.xlsx`). It names no reviewer (a role per comment, no nickname or email); each comment state is the one the program sees (a *Not implemented* case reads *Accepted*), and it shows the Lead and TPB decision words, e.g. *Escalated to TPB* or *Not implemented (to PPU)*. *(`changes/sp-view-filters-export` SVF-R-8, amended 2026-12-16; `feat/sp-export-all-rounds`)* *(Yeck Slack, 2026-12-14; a1, 2026-12-15)*

## What coordination asks for
- Open and close phases without depending on the technical team.
- Batches and mini-batches with timelines; each program moves at its own pace.
- A reliable second round (round 2); automatic AI input; several processes in parallel.
*(Jira Discovery NOST-451, 2026-10-05)*
- Everything is configured from QA, on the **active phase**. There is no need to look at past years' phases from QA. *(Angel, 2026-10-21)*
- Each timeline (the official one and the sub-timelines) has its own steps; not all of them have the same ones. *(Juanpa, 2026-10-21)*
- One QA cycle corresponds to one PRMS phase (version); when a cycle and its batches close, the next cycle opens a new PRMS phase. The admin records the PRMS phase id on the active cycle so the Open in Reporting link opens that version. *(Santi, 2026-12-02)*

## Mockup screens
Overview · Results (+ per-field detail with "AI match") · Cycle (phases + batches) · Fields (configuration per result type) · Assessors. *(Juanpa's mockup, 2026-10-05)*

## Glossary
- **Result**: what a program reports in PRMS and goes through QA.
- **Batch / mini-batch**: a group of results that enters QA together.
- **Phase / cycle**: a QA period that coordination opens and closes.
- **PRMS phase id**: the numeric id of a reporting phase (version) in PRMS. It is not the QA "phase / cycle" term above; one QA cycle maps to one PRMS phase, and the admin records the id on the cycle. *(Santi, 2026-12-02)*
- **Escalated**: a core-field comment (usually one the program disagreed with; the Lead may also escalate an accepted one) which the Lead Assessor sends to the TPB ("Escalate to TPB"). Replaces the earlier term "Highlighted". *(P2-3912; back lead, 2026-11-19)*

- **Not implemented**: a core comment the program accepted that the Lead marks as not carried out in the Reporting Tool; it goes to the PPU, not the TPB. The admin comments export has a *Highlight* column that tells it apart from *Escalated to TPB*. *(Santi, 2026-12-16)*

## Open questions (do not assume an answer)
- Can Program and PPU download the comments export? Not in P2-3914; Juanda to confirm with Ángel (2026-11-11).
- Export: does a field with no comments still get its own row (value and validation status)? The drawer says so (P2-3914 asks for the value and status of each field); Juanda to confirm the file's shape (2026-11-23).
- Can a user have several roles? The mockup assumes one. Ángel (2026-11-17): a person can be lead assessor in one result type and assessor in another, never both in the same type. To confirm with Santi.
- Can P2-3912 close with the AI suggestion showing only "not available" (AC 6), leaving it to the AI story? Santi has no answer; for Ángel (2026-12-03).
- **KPs to review:** step 1 (Juanda, 2026-11-04) or straight into round 2 for the lead assessor (Ángel, 2026-11-17)?
- A module inside the Reporting Tool, or a standalone platform?
- The mockup's "AI match" is not the same as the AI input that exists today.
- When moving to the next year (2027), is a new phase created, or is the active one reconfigured (name and dates of the official timeline)?
- What does the business call the cycle tied to a reporting year ("cycle", "phase", "Annual report 2026"), and who names it? Do "Official timeline" and "Sub-timelines" work? (Question for Angel, 2026-10-21.)
- **A1, assumption (QA-16):** "first or second review" needs no new field; `round` plus the MELIA pill stand in for it. To confirm with Ángel / Sara. *(Santi, 2026-12-15)*
- Releasing "Not in QA" KPs as `qaed` makes Reporting show them as Quality Assessed although QA never looked at them. Is that the wanted meaning, or should they go as `not_qaed`? (For Angel, 2026-11-04.)
