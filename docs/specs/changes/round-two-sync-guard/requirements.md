# Round 2 sync guard — Requirements

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/round-two-sync-guard` |
| Type | Change |
| Deliverable | software |
| AI Agent | no |
| Depth | Standard |
| Approval Mode | gated |
| Proposal | `proposal.md`, Option B approved by Santi 2026-12-19, on the condition that the early moves are not affected (RSG-R-6) |
| Source | Miro "QA process 2026", Round 2 actions, R2-2 "Prevent an empty review" (Héctor + Santi, 2026-12-19) |
| Amends | `changes/round-two-move-existing-only` (catch-up strip gets an amber "nothing in Round 2 yet" state) |
| Off limits | `client/src/app/pages/workspace/review/**` |

## 1. Executive summary

When the Lead step (step 3, QA round 2) is open and **no result of the timeline is in Round 2**, the platform says so: the QA Admin sees an amber notice on the Cycle Lead card and on Overview, with the existing action to bring results in; the Lead sees a notice on Results saying the QA Admin has not brought results into Round 2 yet. When there is genuinely nothing for Round 2, the Cycle Lead card reads a neutral "nothing needs Round 2" (Overview and Results cannot tell the two cases apart, design DD-5). Nothing is blocked and no early move changes.

## 2. Glossary

| Term | Meaning |
|---|---|
| Lead step | The timeline step whose audience is Lead assessors (step 3, starts QA round 2) |
| Round-2 result | A result with a round-2 membership in the timeline, whatever brought it in: round-2 load, early move (step 2 → 3) or catch-up |
| Round 2 empty | The timeline holds no round-2 result (whole timeline, not the viewer's scope) |
| Something to bring in | The catch-up readiness counts at least one candidate not yet in Round 2 (resubmitted, carried or waiting; `changes/round-two-core-comments-only` rules) |
| Nothing for Round 2 | Round 2 empty **and** nothing to bring in (proposal case E-4) |
| Early moves | Step 1 → 2, step 2 → 3 (`changes/move-ahead-early`) and the catch-up (`changes/round-two-move-existing-only`) |

## 3. System context and scope

- **Steps open by date.** A step is `in_progress` from its opening minute; there is no "open round" action (`server/src/admin-config/timelines/timeline-view.ts:79-87`).
- **Only step 1 has a hold.** With step 1 open and no load the timeline reads `waiting_for_load` (`timeline-view.ts:76-77, 101-108`); Overview words it "Waiting for results to be loaded" (`client/src/app/pages/workspace/overview/overview-live.ts:268`). After the first load, step 3 opens on its date with or without round-2 results.
- **The catch-up strip** shows on the Cycle Lead card only while that step is active (`client/src/app/pages/workspace/cycle/cycle.logic.ts:392`); with no candidate it reads "Nothing left to move" (`early-ready-strip.ts:80-82`). Its `moved` count covers early moves only, not a round-2 load (`server/src/ingestion/early-readiness.ts:196, 217-218`).
- **Before step 3 opens** a load goes into the step in force (`cycle.logic.ts:134-147` `stepInForce`), so the only way into Round 2 is the step 2 → 3 early move (step-2 card strip, `cycle.logic.ts:388`).
- **What a Lead sees with Round 2 empty.** A Lead also works round 1 as Assessor on the types they lead (F-036, `server/src/assessment/scope.ts:113-117`), so their Results list holds round-1 rows (returned, finished…) and no round-2 row; a round-1 row hides only once a later membership exists (`server/src/assessment/worklist.store.ts:692-697`). Exact rendering `UNVERIFIED — confirm at source before relying on it` (qatest walk with a Lead account, task of the qatest walk in `tasks.md`).
- **The Lead's round-2 counter** sums round-2 memberships in the caller's scope by Lead outcome (`worklist.store.ts:437-453`, `changes/lead-round-two-counts`).
- **Step gap.** The real gap between step 2's close and step 3's opening on an existing timeline: `UNVERIFIED — confirm at source before relying on it` (qatest timeline read, same walk).

In scope: notices for Admin (Cycle, Overview) and Lead (Results). Out of scope: blocking the step (proposal Option C, Q-1), any change to who is a candidate, the round-1 banner (PR #31), `pages/workspace/review/**`, notifications.

## 4. Stakeholders

| Who | Need |
|---|---|
| Mariagiulia (QA Admin) | Never lets the Lead step run empty without knowing; reaches the fix in one click |
| Lead assessors | Know an empty Round 2 is not a platform fault |
| Héctor | The platform guides the process; no new screens or features |

## 5. Functional requirements

### RSG-R-1: Admin warning on the Cycle Lead card while the step is open and Round 2 is empty

While the Lead step is `in_progress` and Round 2 is empty with something to bring in, the Lead card SHALL show an amber notice "Nothing in Round 2 yet. Lead assessors have no results to review." above whatever the catch-up strip shows today: the ready groups with the existing "Bring into round 2" action (which opens the existing drawer where the Admin picks the scope and confirms), the "none ready yet · N not resubmitted" line when every candidate still waits for its program, or the strip's "not available" reason. The amber SHALL clear as soon as the Admin starts a catch-up or a move on this timeline, without a page reload (judgment C-4).

#### Scenario: Step 3 opened, nothing brought in
- GIVEN a live timeline whose Lead step is in progress, with no round-2 result and 4 resubmitted candidates
- WHEN the Admin opens Cycle
- THEN the Lead card shows the amber notice and the existing "Bring into round 2" button
- AND the button opens the existing catch-up drawer (scope + confirmation), unchanged
- BUT it must NOT add a new button, drawer or step state

#### Scenario: Some results already in Round 2 (partial sync)
- GIVEN the same timeline after the Admin brought 2 groups in (Round 2 not empty) and other groups are still ready
- WHEN the Admin opens Cycle
- THEN the Lead card shows today's catch-up strip (ready groups, "N not resubmitted"), with no amber notice

#### Scenario: Every candidate still waits for its program
- GIVEN a Lead step in progress, Round 2 empty, and 6 candidates none of which was resubmitted
- WHEN the Admin opens Cycle
- THEN the amber notice shows above today's "none ready yet · 6 not resubmitted in this timeline" line
- BUT it must NOT show a move button that today's strip does not show

#### Scenario: The Admin brings results in
- GIVEN the amber notice of the first scenario
- WHEN the Admin confirms "Bring into round 2" and the load starts
- THEN the amber notice is gone while the load runs and after it ends (a catch-up stays covered by the session; after a plain round-2 load, once the list re-reads)

#### Scenario: Results loaded with the round-2 load
- GIVEN Round 2 holds results brought by "Load results into QA round 2" (not by a move)
- WHEN the Admin opens Cycle
- THEN no amber notice shows
- AND IT MUST count those results as in Round 2 even though the catch-up `moved` count is 0

### RSG-R-2: Neutral state when nothing needs Round 2

While the Lead step is `in_progress` and there is nothing for Round 2, the Lead card SHALL read "No results need a Round 2 review in this timeline." in the neutral style, with no amber and no move action (today's Refresh link stays).

#### Scenario: No candidate at all
- GIVEN a Lead step in progress, Round 2 empty, and the catch-up readiness counts 0 candidates
- WHEN the Admin opens Cycle
- THEN the Lead card reads the neutral sentence
- BUT it must NOT show the amber notice

### RSG-R-3: Reminder on the Lead card the working day before the step opens

From the start of the last working day before the Lead step's opening day (Rome; Saturday and Sunday are not working days; public holidays are ignored) until the opening minute, the opening day included, when Round 2 is empty the Lead card SHOULD add under its "Opens …" line: "Nothing is in Round 2 yet: bring results in when it opens." Default "one working day" accepted by Santi 2026-12-19 (proposal Q-3).

#### Scenario: Opening day, before the opening minute
- GIVEN the Lead step opens today at 15:00, it is 10:00, Round 2 empty
- WHEN the Admin opens Cycle
- THEN the card reads "Opens today at 15:00" and the reminder

#### Scenario: Step opens on a Sunday
- GIVEN the Lead step opens Sunday 00:00, Round 2 empty
- THEN the reminder shows from Friday 00:00 until Sunday 00:00

#### Scenario: Step 3 opens on Monday
- GIVEN today is Friday and the Lead step opens Monday 09:00, Round 2 empty
- WHEN the Admin opens Cycle
- THEN the Lead card shows the reminder
- AND the step-2 card keeps its own "Move ahead early" strip unchanged

#### Scenario: Results already moved early
- GIVEN the same timeline with 3 results moved early to step 3
- WHEN the Admin opens Cycle
- THEN no reminder shows (Round 2 is not empty) and the card keeps its "Open early" tag

### RSG-R-4: Admin warning on Overview

While a timeline's Lead step is `in_progress` and Round 2 is empty, its row in Overview's "Where each timeline stands" section SHALL read "Lead assessor step open · nothing in Round 2 yet" in the warning tone; the section's existing "Open Cycle" link leads to the fix. It shows in RSG-R-2's case too (true there; Overview has no candidate count — design DD-5, adjusted at the Phase 2 gate).

#### Scenario: Admin lands on Overview
- GIVEN the timeline of RSG-R-1
- WHEN the Admin opens Overview
- THEN its row shows "Lead assessor step open · nothing in Round 2 yet" in the warning tone, and the section's "Open Cycle" link is there as today
- BUT it must NOT show for a Lead, Assessor, TPB, PPU or Program

### RSG-R-5: Lead notice on Results

While the Lead step is `in_progress` and Round 2 is empty, a user assigned as Lead assessor on the timeline SHALL see, on Results, a status line above the list (an Admin without a Lead assignment does not: the Results list has no "act as" role, and the Admin is told in Cycle and Overview — judgment C-1): "The QA Admin has not brought results into Round 2 yet. They show here once they do." One sentence in both cases (Results has no candidate count — design DD-5, adjusted at the Phase 2 gate).

#### Scenario: Lead opens Results before the sync
- GIVEN a Lead on a timeline whose Lead step is in progress and Round 2 empty, with candidates
- WHEN they open Results
- THEN the sentence shows as a status line; their round-1 rows stay listed as today
- BUT it must NOT show to an Assessor-only, TPB, PPU or Program user, nor to an Admin without a Lead assignment
- AND IT MUST show even when a read-only banner of the page shows (its own line, not part of that banner chain)

#### Scenario: After the sync
- GIVEN the Admin brought results into Round 2
- WHEN the Lead reloads Results
- THEN the status line is gone

#### Scenario: Results moved early before the step opened
- GIVEN results moved early to step 3 and the Lead working them before the step's date
- WHEN the Lead opens Results
- THEN no status line shows

### RSG-R-6: Early moves are unchanged

The step 1 → 2 move, the step 2 → 3 move and the catch-up MUST keep their rules, readiness, counts, buttons, drawers, confirmations and server paths. This change only reads. Results moved early count as Round-2 results.

#### Scenario: Existing early-move suites
- GIVEN the existing early-move unit, component and e2e suites
- WHEN this change is applied
- THEN they pass with no edit to their assertions, except additive keys for the new field in exact-shape pins (amended, accepted by Santi 2026-12-20)
- BUT it must NOT add the amber state to the `step-three` or `step-two` strip

## 6. Non-functional requirements

| ID | Attribute | Scenario | Measure |
|---|---|---|---|
| RSG-N-1 | Performance | Admin opens Overview with N live timelines | No per-timeline readiness call added to Overview: at most one extra request for the whole page |
| RSG-N-2 | Accessibility | Notices are read by screen readers | `role="status"`, AA contrast in light and dark, no colour-only meaning (text says it) |
| RSG-N-3 | Compatibility | Front deployed before the back field exists | No notice shows (absent field = unknown, never "empty") |

### Defect classes and their gates

| Defect class | Gate | Substitute / accepted risk |
|---|---|---|
| Wrong "Round 2 empty" (a round-2 load or early move not counted) | Server unit + store spec with round-2 memberships from each source; front logic spec | qatest walk (tasks.md) |
| Notice on the wrong role / wrong step state | Component specs per role and state | — |
| Early moves regress (RSG-R-6) | Existing early-move suites unchanged and green; `git diff` shows no assertion edits in them beyond additive keys for the new field in exact-shape pins | — |
| Compile-only defect (new optional field on typed contracts) | `npx ng build`, server `npm run build` | — |
| Copy/contrast/visual fit | Not automatable in jsdom | Human check at the qatest walk (tasks.md), light + dark, desktop + phone |

## 7. Requirement ID index

| ID | Title | Scenarios | Owning task(s) |
|---|---|---|---|
| RSG-R-1 | Cycle Lead card warning | 5 | T-1, T-3, T-4, T-6 |
| RSG-R-2 | Neutral "nothing needs Round 2" | 1 | T-4 |
| RSG-R-3 | Reminder before the step opens (1 working day, accepted) | 4 | T-3 |
| RSG-R-4 | Overview warning | 1 | T-5 |
| RSG-R-5 | Lead notice on Results | 3 | T-2, T-5 |
| RSG-R-6 | Early moves unchanged | 1 | T-4, T-6 |
| RSG-N-1..3 | Performance, a11y, compatibility | — | T-1..T-6 |

## 8. Open questions (BA to confirm)

| # | Question | Default used | Blocks |
|---|---|---|---|
| Q-1 | Must step 3 be blocked until synced? (Option C) | No block | Nothing here; a future spec |
| Q-2 | Amber only while Round 2 is empty, or whenever something is ready? | Only while empty (RSG-R-1) — **accepted by Santi 2026-12-19** | — |
| Q-3 | How early is the reminder? | 1 working day (RSG-R-3) — **accepted by Santi 2026-12-19** | — |
