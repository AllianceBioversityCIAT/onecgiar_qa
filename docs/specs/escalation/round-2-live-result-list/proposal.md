# Proposal: the results list shows the live result after round 2

| Field | Value |
|---|---|
| Type | Change |
| Deliverable | software |
| Spec Path | `escalation/round-2-live-result-list` (literal path from the argument) |
| Approval Mode | gated |
| Source | Santi, test on qatest, 2026-11-30: timeline 50 "First Complementary batch - 2026" (results 10179, 10182, 10186, 10193). No Jira ticket yet |
| Owner | Santi (business, QA). Implementation: back (Juanda) + front (Yeck) |
| Verified at | `onecgiar_qa` `f5c86e3` (origin/staging); `onecgiar_pr` `44266c9c3` |
| Out of scope (separate PRMS proposal) | AoW in the ToC section; the "Can this result be mapped to a ToC KPI" question made mandatory; ToC lost when the result type changes |

## 1. Intent

After a result goes through round 1 and comes back, the results list must show **one row per result, with the data Reporting holds today**. It must also say plainly when a returned result left the QA process because the program deleted it or did not submit it again.

## 2. Problem / Current Behavior

Test sequence: QA returned 4 results to their programs in round 1 (the `not_qaed` release sets `in_qa = 0`, PRMS TEST shows exactly those 4 at 0 and 136 at 1). The programs then changed them in Reporting, and the step-3 load ran.

| # | What the user sees | Why (today's code) |
|---|---|---|
| P1 | 10179 is listed twice: round 1 as *Innovation development* (Returned to program, 6 comments) and round 2 as *Capacity sharing* (Updated, Pending) | The list keeps an ended membership whose end reason is `returned` or `released_qaed` (`server/src/assessment/worklist.store.ts:410-414`), so the round-1 row stays next to the round-2 row the sync created |
| P2 | 10186 is listed twice: SP09 (old lead, now contributor) and SP02 (new lead). SP09 users still see it as theirs | Same as P1. Reviewer scope reads each membership's own program (`worklist.store.ts:303-309`), and the round-1 row keeps SP09 |
| P3 | The round-2 row shows "–" comments although the round-1 comments are carried into its review | The count reads only the comments of the assessment the row reads (`worklist.store.ts:454-465`, `eq(assessmentComments.assessmentId, a.id)`); round-1 comments sit on the round-1 assessment, reached through `previous_membership_id` (`assessment.store.ts:651`) |
| P4 | 10193, deleted in Reporting (`is_active = 0`), still reads *Returned to program* | QA never asks Reporting again about a returned result that the feed stops listing. The timeline-sync spec only counts it in the load summary as `returnedNotResubmitted` (archived `ingestion--timeline-sync` FR-9) |
| P5 | 10182, left in Editing (`status_id = 1`), also still reads *Returned to program* | Same as P4 |
| P6 | Header counters ("136 pending · 8 finished · 144 in this timeline") count both rows of one result | They count memberships, not result codes. `UNVERIFIED — confirm at source before relying on it` (counter query not read) |

Reporting already gives the signal QA needs for P4 and P5: `POST /api/qa/results/details` answers each id it cannot serve in `not_eligible` with a reason, and a soft-deleted result is `not_found` while an unsubmitted one is `not_submitted` (`onecgiar_pr` `onecgiar-pr-server/src/api/qa-catalog/qa-results.repository.ts:244-250`).

## 3. Proposed Outcome

- **One row per result code per timeline**: the latest membership, with its type, lead program and status. The earlier rounds stay readable inside the result (history), not as rows of their own.
- **Comments count every round** of that result in the timeline (withdrawn and deleted still excluded).
- **Scope follows the latest lead program**: after a lead change, the old program no longer sees the result in its list.
- **Two new end states for a returned result that does not come back**:
  - **Removed**: the program deleted it in Reporting (`not_found`).
  - **Removed from QA process (Not submitted)**: the program left it in Editing (`not_submitted`).
- **Counters count result codes**, not rows.

## 4. Scope

- Server: list query (one row per code, latest membership), comment and answered counts over the membership chain, scope on the latest membership, a check against Reporting that sets the two new end states, counters.
- Client: the two new status chips, and filter options for them; the round history reachable from the result view.
- Contract: new status values in the worklist response (front contract update).

## 5. Non-Goals

- Following Reporting changes in real time for results that are **In QA** (they are locked; unchanged).
- Any change in Reporting (PRMS). The details endpoint already answers what is needed.
- Changing who returns a result or when (round rules unchanged).
- The PRMS items listed as out of scope in Document Control.

## 6. Affected Users, Systems, And Specs

| Who / what | Effect |
|---|---|
| Assessors, Lead, TPB, PPU | One row per result, correct comment count |
| Science program users | See only results their program leads today; see the new removed states |
| QA Admin | Clear end state for returned results that never come back; correct counters |
| `assessment/step-1-assessment` (list FR-4, design 7.2) | Listing rule modified |
| archived `ingestion--timeline-sync` (FR-6, FR-9) | `returned` membership gains a follow-up end state |
| Export (Jira P2-3914) | Must use the same "one row per code" and the new states. `UNVERIFIED — confirm at source before relying on it` |

## 7. Visual Reference

- Source: screenshots from qatest (Santi, 2026-11-30): results list of timeline 50, search "10179".
- Location: not stored in the repo (shared in the session).
- Notes: no mockup needed beyond two new status chips; they reuse the existing chip component and palette.

## 8. Requirement Delta Preview

### ADDED
- A returned round-1 result that Reporting reports `not_found` ends as **Removed**; one reported `not_submitted` ends as **Removed from QA process (Not submitted)**. Both are listed, read only, with their comments.
- The result view shows the result's earlier rounds in this timeline (type, program, comments, end state).

### MODIFIED
- Listing: one row per result code per timeline, the latest membership (was: every listed membership, `worklist.store.ts:410-414`).
- Comment and answered counts: summed over the membership chain (was: the row's own assessment).
- Reviewer scope: decided by the latest membership's lead program (was: each membership's).
- Counters: by result code.

### REMOVED
- The ended round-1 row of a result that has a later round in the same timeline is no longer a row of its own.

## 9. Approach Options

| Option | What | Pros | Cons |
|---|---|---|---|
| **A. Check at each sync + on demand** | Each round-2 load (and an admin "Refresh status" action) calls `results/details` for the returned, not-resubmitted results and writes the new end state | One call per load, uses the existing feed port and its timeout; no new job | State is as fresh as the last load or refresh |
| B. Scheduled job | A periodic check of every returned membership | Always fresh | New job to run, monitor and secure; more Reporting calls |
| C. Compute at read time | The list calls Reporting while rendering | Always fresh | Makes the list depend on Reporting being up; slow pages |

## 10. Recommended Approach

**Option A.** It uses the call QA already makes in every load and adds no job and no Reporting change. The listing and count changes are read-side only (no migration for them). The new end states need the `end_reason` enum to gain two values (one migration).

## 11. Risks, Dependencies, And Open Questions

| # | Item | Owner |
|---|---|---|
| Q1 | Should the old lead program (SP09 for 10186) keep **read** access to its round-1 comments, or lose the result entirely? | Santi / Ángel |
| Q2 | Exact labels: "Removed" and "Removed from QA process (Not submitted)"; do they count as *finished* in the counters? | Santi |
| Q3 | If a result marked *Not submitted* is submitted again later in the cycle, does a later load bring it back (round 2) or is it final? | Ángel |
| Q4 | Is "Refresh status" on demand needed, or is the next load enough? | Santi |
| R1 | The ended round-1 row is today how reviewers reach round-1 comments; hiding it must not lose that path (history in the result view covers it) | Design |
| R2 | The export must apply the same rules, or the two will disagree | Design |
| R3 | A Reporting outage during the check must not fail the load; the state just stays *Returned to program* until the next check | Design |

## 12. Success Criteria

On qatest, after the next load of timeline 50:
- 10179 and 10186 show one row each, with Capacity sharing / SP02, and the round-1 comment count.
- SP09 users no longer see 10186 in their list (subject to Q1).
- 10193 reads **Removed**; 10182 reads **Removed from QA process (Not submitted)**.
- Header counters count each result code once.

## 13. Next Step

```text
/akili-specify escalation/round-2-live-result-list
```
