# Move groups of results ahead to step 2 early — Proposal

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/move-ahead-early-step-two` |
| Slug | `move-ahead-early-step-two` (from the brief) |
| Type | Change |
| Deliverable | software |
| Stack (detected) | NestJS (`server/package.json`) → nestjs-feature, nestjs-data, nestjs-testing · Angular (`client/package.json`) → angular-developer (front is Yeck's, not in this spec) |
| Approval Mode | gated |
| Source | Santi in chat, 2026-12-14 (no Jira ticket yet); requirement source questions answered in chat |
| Verified at | `origin/staging` `7632e68e` |
| Builds on | `changes/move-ahead-early` (step 2 → 3, on staging, PR #23) |
| Status | Approved (Santi, 2026-12-14): "aprobamos y seguimos con el specify", with decisions D1–D4 in § 12 |

## 2. Intent

Let the QA Admin send a group of results (a whole result type such as Knowledge products, a science program, or program × type) from **step 1 to step 2 before step 2's date**, once the assessors have finished that group. The science programs then start answering the comments early. Results left in step 1 are not affected: their assessors keep working until step 1 closes, exactly as today.

## 3. Problem / Current Behavior

| Today | Citation |
|---|---|
| An assessor's **Finish** in round 1 is only a sign-off while step 1 is open. The assessment stays `pending`, nothing is released and no comment becomes visible to the program | `server/src/assessment/assessment.service.ts:1253-1293` (at `7632e68e`) |
| Round 1 ends only at the **step-1 close**, a sweep per timeline that walks every open membership once step 1's date has passed. It cannot target chosen memberships | `assessment/step-close.store.ts:232-266`, `step-close.service.ts:276-331` |
| At the close each result ends as `returned` (live comments), `quality_assessed` (nothing to fix) or is marked `not_finished` (unreviewed fields or never opened) | `assessment/assessment-rules.ts:100-108`, `step-close.service.ts:367-465` |
| Reporting hears that a result was returned or QA'd only at that close (outbox release) | `assessment/release.service.ts:136-140, 484-490` |
| A program can respond only while the **programs step is `in_progress` by date**, for the whole timeline; comments become visible to it only when its step has started | `assessment/sp-view/sp-response.service.ts:158-163, 179, 211-218`; `sp-thread.ts:77-78`; `sp-view.service.ts:426-476` |
| The only per-result override that exists (`moved_early_at`) is for round 2 only | `ingestion/load-runner.ts:546-548`; `assessment/role-steps.ts:214-228` |

So today a group the assessors already finished still waits for step 1's date, and its program cannot start answering.

## 4. Proposed Outcome

1. The admin sees, per cell (program × result type) of a timeline in step 1, whether the cell is **ready**: every one of its round-1 results is *Assessed*, meaning every assessor who wrote on that result gave Finish after their last change (one assessor or two, whoever worked on it: two is never required), and it would end as *Returned to program* or *Quality assessed*, not as *not finished*.
2. The admin moves chosen ready cells. Each of their results **ends round 1 right away, as the step-1 close would end it**: comments become visible, Reporting is told (returned / QA'd), and the result is stamped as moved early to step 2.
3. The program **can respond on moved results immediately**, even though step 2 has not started by date, and until step 2 closes by date like everyone else.
4. **Results left in step 1 are untouched.** Their assessors keep writing and withdrawing, the step-1 close still runs on its date and ends them as today, and their programs see nothing early.

## 5. Scope

- A readiness read for step 1 (per cell), mirroring the step-2 matrix of `changes/move-ahead-early`.
- An early "end of round 1" for chosen ready cells, reusing the step-1 close's own per-result end (`closeOutcome` + `applyEndCore`), scoped to those memberships, with audit and the Reporting release.
- A per-membership mark ("moved early to step 2") and the program-side gates it opens: comment visibility, respond, the assessor's clarification answer, the QA stage shown, and the round-1 withdraw window (which must stay closed once the assessment has ended).
- **Chaining, one step at a time (D4):** a group moved early to step 2 counts as being in step 2 even while the timeline is still in step 1 by date. Once its program has resubmitted every result, it can be moved to step 3 with the existing early move (`changes/move-ahead-early`). That move's gate is widened from "the timeline's step 2 is in progress and the step-1 close reached every round-1 result" to the same conditions judged **for the chosen cells only**. A group never jumps from step 1 straight to step 3.
- `front-contract.md` for Yeck, including the **confirmation warning** before a step-1 move (D3): *"These N results close for the assessors and are sent to the program. This cannot be undone."*

## 6. Non-Goals

- Moving cells that still have a result not signed off or that would end `not_finished` (same rule as Q1 of the previous spec: only complete groups).
- An automatic move. It is always a manual QA Admin action.
- Undoing a move: once Reporting is told the result was returned, it cannot be taken back.
- Moving straight from step 1 to step 3 in one move (D4: always one step at a time).
- Any change in Reporting (PRMS).
- The front (Yeck).

## 7. Affected Users, Systems, And Specs

| Who / what | Effect |
|---|---|
| QA Admin | New readiness read and move action for step 1 |
| Assessors | Lose write access only on the results of moved cells, which are finished; unchanged on everything else |
| Science programs (SP view, Reporting embed) | Can answer moved results before step 2's date |
| Reporting (PRMS) | Receives the returned / QA'd release earlier for moved results; same message as at the close |
| Lead / step 2→3 early move | Moved results become normal round-1 *returned* results, so they feed the existing step 2→3 matrix (chained per D4) |
| Specs | `changes/move-ahead-early` (pattern, `moved_early_at`), `changes/round-one-shared-assessment` (two assessors, sign-off), `assessment/step-1-assessment` (close rules), `feat/reopen-step-one` / F-060 (dev only; reopens step 1 — interaction to check) |

## 8. Visual Reference

- Source: None (back-end spec).
- Location: the step 2→3 mockup `https://claude.ai/artifact/Bi67HUGzek6pWvjhXot3cr` can be extended by Yeck for step 1.
- Notes: the front is Yeck's; this spec delivers `front-contract.md`.

## 9. Requirement Delta Preview

### ADDED Requirements
- A step-1 readiness matrix per timeline (per cell: signed off, not yet signed off, would end not finished, moved; ready flag; whether a move is possible now and why not).
- An early move of chosen ready cells to step 2: ends their round-1 results now, with the close's outcome rules, release to Reporting, comment visibility and audit; stamps them as moved early; refused with nothing written when a chosen cell is not ready or the moment is wrong.
- The program can see and answer comments on a result moved early to step 2 while step 2 is still upcoming.
- The load history / audit shows each early step-2 move: who, when, which cells, how many results.

### MODIFIED Requirements
- SP comment visibility, respond and clarification-answer gates: also open for a moved-early-to-step-2 membership while the programs step is `upcoming`. `closed` is never opened.
- QA stage of a moved result: *Returned to program* (not *Assessed*) even though step 2 has not started.

### REMOVED Requirements
- None. Without the new action and the new mark, every route and gate answers exactly as today.

## 10. Approach Options

| Option | What | Trade-offs |
|---|---|---|
| **A. Early per-result end (recommended)** | New action that runs the step-1 close's own end (`closeOutcome` → `applyEndCore`) on the memberships of chosen ready cells and stamps them. The SP gates read the stamp | Reuses the tested end path, the Reporting outbox and the close's idempotency. The normal close later skips them by itself (it only takes open round-1 memberships, `step-close.store.ts:214-223`). One new column, gates follow the `moved_early_at` pattern |
| B. Per-cell step dates (sub-timeline) | Move the cells into a new complementary timeline whose step 1 closes now | No gate changes, but splits a timeline's results across two timelines, breaks the step 2→3 move and counts, and needs a membership transfer that does not exist |
| C. Open the SP window only, end at the normal close | Let programs answer early but end round 1 at the date | Programs would answer comments the assessors can still change or withdraw; Reporting would not have returned the result, so the program cannot edit it in Reporting. Not safe |

## 11. Recommended Approach

**Option A.** It is the smallest safe path: the end of round 1 for a moved result is exactly the end the step-1 close would apply, only earlier, so the outcome rules, Reporting message, comment visibility and audit are the ones already in production. The step-1 close needs no change, because it already skips memberships whose assessment has ended. The SP side follows the same opt-in pattern as `move-ahead-early`: a stamp on the membership opens `upcoming` and never opens `closed`, and every gate without the stamp answers as today.

## 12. Risks, Dependencies, And Open Questions

**Decisions (Santi, 2026-12-14):**

| # | Decision |
|---|---|
| D1 | **Ready** = every round-1 result of the cell is *Assessed*: every assessor who wrote on it gave Finish after their last change (QA has no per-result assignment; corrected 2026-12-14 at design). One or two assessors, whoever worked on it; two is not required. A result that would end `not_finished` (signed off but with unreviewed fields and no comment) keeps its cell **not ready**. Auto-validated and not-in-QA KPs are not candidates (already released at load) |
| D2 | **Read-only for assessors after the move**, exactly as after the step-1 close: no new comment, withdraw, validation or Finish on moved results. **Results not moved stay open** to their assessors until step 1 closes by date |
| D3 | **Extra protection:** readiness is re-checked under lock right before writing. If an assessor edited after Finish and the result is no longer *Assessed*, the move is refused and nothing is written. The front shows the irreversible confirmation warning (§ 5) |
| D4 | **Chaining, one step at a time:** a group is in the step it was moved to, whatever the timeline's date. Step 1 → 2 (this spec), then 2 → 3 (existing move, gate widened to the chosen cells). Never 1 → 3 in one move |

| # | Item | Note |
|---|---|---|
| Q4 | A group can be moved while other groups are still in step 1 | Yes. That is the point of the feature |
| Q5 | Q3 of `changes/move-ahead-early` (TPB window on moved results) | Decided yes by Santi, 2026-12-14: chained groups reach the TPB before step 4 like any moved result |
| R1 | Irreversible: Reporting is told the result was returned or QA'd | Q1 readiness is re-checked under lock before writing; the move is refused with nothing written if any cell is not ready |
| R2 | `feat/reopen-step-one` (F-060, dev only) reopens step 1 | Check its interaction in specify (premise ledger); its migration also has to be renumbered |
| R3 | Every SP gate reads the timeline-wide programs step state (`sp-response.service.ts`, `sp-view.service.ts`, `sp-thread.ts`) | All of them must read the stamp, or one screen says "read only" on an answerable result. Enumerated in the design's premise ledger |
| R4 | Budget sizing | KZ-auth--user-management--core-2: size tests from the defect-class gates. The previous spec overran its first estimate 8× |

## 13. Success Criteria

- On qatest: in a timeline in step 1, a fully signed-off group (e.g. Knowledge products) is moved to step 2. Its program answers a comment the same day, and Reporting shows those results as returned.
- In the same timeline, an assessor still writes and withdraws on a result of another group, and that result ends only at the step-1 close, as today.
- Every existing step-1 close, SP, scope and role-step suite passes with no behaviour assertion edited.

## 14. Next Step

```text
/akili-specify changes/move-ahead-early-step-two
```
