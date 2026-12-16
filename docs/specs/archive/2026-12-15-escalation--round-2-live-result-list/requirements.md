# Round 2: one live row per result, and removed states — Requirements

## 1. Document Control

| Spec path | Status | Ticket | Depth | Last updated |
|---|---|---|---|---|
| `docs/specs/escalation/round-2-live-result-list` | Draft (Phase 1) | none yet | Standard (one migration, one contract change) | 2026-11-30 |

| Field | Value |
|---|---|
| Type / Deliverable | Change / software |
| Approval Mode | gated |
| Source | `proposal.md` (this folder, commit `26693cf`); test by Santi on qatest, timeline 50, 2026-11-30 |
| Verified at | `onecgiar_qa` `f5c86e3`; `onecgiar_pr` `44266c9c3` |
| Requirement IDs | `LRL-R-<n>`, `LRL-NFR-<n>` |
| Extends | `assessment/step-1-assessment` (list FR-4, status FR-5) · archived `ingestion--timeline-sync` (FR-4, FR-6, FR-9) · `escalation/round-2` |
| Decisions | Santi, 2026-11-30: Q1 → D-1 confirmed (the old program loses the result, comments included); Q3 → D-3 confirmed; Q4 → no admin action, an automatic periodic check instead (D-4). Q2 → D-2 confirmed. D-5, D-6 still to confirm (§ 9) |

## 2. Executive Summary

After a round-2 sync, a result that QA returned in round 1 and the program submitted again shows twice in the results list: the ended round-1 row and the new round-2 row. The round-2 row shows no comments, and the old lead program keeps seeing it. A returned result that the program deleted, or left in Editing, keeps reading *Returned to program* forever.

This change makes the list show **one row per result code per timeline**, the latest round, with comments counted across rounds and scope taken from the latest lead program. It adds two states that QA learns from Reporting: **Removed** and **Removed from QA process (Not submitted)**.

## 3. Glossary

| Term | Meaning |
|---|---|
| Membership | One result in one timeline for one round (`timeline_results` row) |
| Chain | The memberships of one result code in one timeline: round 1 and, when it came back, round 2 (linked by `previous_membership_id`) |
| Latest membership | The membership of the chain with the highest round |
| Returned, not resubmitted | A round-1 membership ended `returned` with no round-2 membership in the timeline |
| Reporting state check | Asking Reporting, through the existing details call, whether a returned, not-resubmitted result is still submitted |
| Removed | Reporting answers the result does not exist (soft-deleted, `not_found`) |
| Not submitted | Reporting answers the result is not in Submitted status (`not_submitted`) |

## 4. System Context & Scope

Today:

- The list shows every membership that has not ended, or ended `released_qaed` or `returned` (`server/src/assessment/worklist.store.ts:410-414`). A round-1 membership ended `returned` and its round-2 membership are both listed.
- The comment and answered counts read only the comments of the row's own assessment (`worklist.store.ts:454-465`, `:468-480`).
- A reviewer sees a membership when one of its role rows covers it, and each role row is bound to one round (`eq(t.entryRound, row.round)`, `worklist.store.ts:279-299`): an assessor sees round-1 memberships, a Lead, TPB or PPU round-2 ones. An admin sees all but `not_in_qa` (`worklist.store.ts:303-309`). So the duplicate rows show only to a caller whose scope covers both rounds: an admin, or a user holding a round-1 and a round-2 role.
- The Science Program view has its own list: round-1 memberships of the program, listed by the same ended predicate (`server/src/assessment/sp-view/sp-view.store.ts:316-328`); opening a result checks the round-1 membership's program (`sp-view.service.ts:303-328`). The program never reads a round-2 step (round-2 FR-15).
- The status of a row is computed from its own membership and assessment (`server/src/assessment/qa-status.ts:66-122`); `returned_to_program` matches end reason `null` or `returned` (`qa-status.ts:107-113`).
- A round-2 sync skips a returned, not-resubmitted result and only counts it in the load summary (`server/src/ingestion/load-rules.ts:107, 180, 271`).
- Reporting's details call answers an id it cannot serve in `not_eligible` with a reason: soft-deleted → `not_found`, not Submitted → `not_submitted` (`onecgiar_pr` `onecgiar-pr-server/src/api/qa-catalog/qa-results.repository.ts:244-250`); QA reads `not_eligible` (`server/src/ingestion/reporting-results-feed.client.ts:257`).
- The header counters (pending, finished, total) count listed memberships by status: `buildCountQuery` groups `COUNT(*)` under the same `scopeWhere` as the list (`worklist.store.ts`, `buildCountQuery`).

### In scope
- Results list (Review and SP views share the worklist): one row per chain, counts across the chain, scope by the latest membership, counters.
- The result view: the earlier round reachable from the latest row.
- Reporting state check of returned, not-resubmitted results (at each round-2 load and on a periodic timer), and the two new statuses with labels, filters and chips.
- Front contract update for the new status values.

### Out of scope
- Any change in Reporting (PRMS), including AoW in ToC, the ToC KPI question, ToC lost on a type change (separate PRMS proposal).
- Results that are In QA (locked in Reporting; unchanged).
- Round rules: who returns a result, when a sync takes it.
- The export (P2-3914): follows in its own change once this ships (§ 9, D-5).

## 5. Stakeholders / Personas

| Persona | What changes |
|---|---|
| Assessor, Lead, TPB, PPU | One row per result; the comment count includes round 1 |
| Science program user | Sees only results its program leads now (SP09 loses 10186, SP02 gains it read only); sees *Removed* / *Not submitted* on its returned results |
| QA Admin | Clear state for returned results that never came back; counters per result |

## 6. Functional Requirements

### LRL-R-1: One row per result code per timeline

The results list SHALL show, for each result code in a timeline, one row: the latest membership of its chain **among those in the caller's scope**. For a caller whose scope covers both rounds (an admin, or a user with a round-1 and a round-2 role), a round-1 membership whose result has a round-2 membership in the same timeline SHALL NOT be a row. A caller whose roles cover round 1 only (an assessor) keeps the round-1 row of its own work (D-7).

#### Scenario: Resubmitted with a new type
- GIVEN result 10179 has a round-1 membership ended `returned` (Innovation development) and a round-2 membership (Capacity sharing) in timeline T
- WHEN an admin opens T's results list
- THEN exactly one row for 10179 is shown, with type Capacity sharing and the round-2 status
- BUT it must NOT show a second row for 10179
- AND IT MUST keep the round-1 membership, assessment and comments stored, unchanged

#### Scenario: Not resubmitted
- GIVEN result R has only a round-1 membership ended `returned`
- THEN R is listed once, from that membership, as today

### LRL-R-2: Comment counts cover the chain

The list's comment count SHALL count the non-withdrawn, non-deleted comments of every membership in the row's chain. Its answered count SHALL count the non-deleted comments of that chain whose program-side state (the state the program reads, as in the SP view) is accepted, accepted with a comment or disagreed.

#### Scenario
- GIVEN 10179's round-1 assessment holds 6 counted comments and its round-2 (Lead) assessment holds 2
- THEN its single row shows 8 comments: every comment of the result in the timeline, all steps (a round-2 row today counts only its current step's)
- BUT it must NOT count a withdrawn or deleted comment

### LRL-R-3: Scope follows the latest membership

In the Science Program view, a result SHALL belong to the program of the **latest** membership of its chain. The view still shows the round-1 content (round-2 FR-15), and opening the result checks the latest membership's program. Round-2 reviewers are already scoped by the round-2 membership (unchanged); the admin rule is unchanged.

#### Scenario: Lead program changed
- GIVEN 10186's round-1 membership is led by SP09 and its round-2 membership by SP02
- WHEN an SP09 user opens the Science Program view
- THEN 10186 is not listed, and opening it directly is the same 404 as a missing result (D-1)
- AND an SP02 user sees 10186 once, with its round-1 comments, read only
- BUT it must NOT let SP02 answer a round-1 comment (the program's step is over for that result)

### LRL-R-4: Earlier round reachable from the result

From the result view of the latest membership, a user who sees the row SHALL be able to open the earlier round's membership read only (type, program, status, comments as they were).

#### Scenario
- GIVEN the 10179 row (round 2)
- WHEN the user opens the result and chooses round 1
- THEN the round-1 view opens read only, type Innovation development, its 6 comments shown
- BUT it must NOT allow any write on round 1

### LRL-R-5: Reporting state check

The system SHALL check with Reporting, through the existing details call, every returned, not-resubmitted result of a timeline:
- at the end of each round-2 load of that timeline; and
- on a periodic timer, for timelines that already had a round-2 load or are closed, so a closed timeline with no more loads still gets the state (D-4). The timer is off when its interval is 0, never overlaps itself and never blocks a request (same pattern as the release sweeper, `server/src/assessment/release-sweeper.ts:20-31`).

The answer SHALL be stored on the round-1 membership with the time of the check: `removed` for `not_found`, `not_submitted` for `not_submitted`, cleared when Reporting serves the result as submitted.

#### Scenario: Deleted and unsubmitted
- GIVEN in timeline T, 10193 is soft-deleted in Reporting and 10182 is in Editing, both returned and not resubmitted
- WHEN a round-2 load of T completes
- THEN 10193's membership reads Reporting state `removed` and 10182's reads `not_submitted`, each with the check time

#### Scenario: Reporting down
- GIVEN Reporting fails or times out during the check
- THEN the load still completes as it does today
- AND the stored states are left as they were
- BUT it must NOT mark any result removed on a failed call

#### Scenario: Comes back
- GIVEN 10182 reads `not_submitted` and the program submits it again
- WHEN a later round-2 load of T runs
- THEN 10182 enters round 2 as today (timeline-sync FR-4), and its single row shows the round-2 membership (D-3)

#### Scenario: Timeline closed
- GIVEN T is closed and no load will run again
- WHEN the periodic check runs
- THEN it checks T's returned, not-resubmitted results and stores the states as above
- BUT it must NOT check a timeline that has had no round-2 load and is still open (D-6)

### LRL-R-6: Two new statuses

The QA status SHALL read, for a returned, not-resubmitted membership:
- **Removed** when its stored Reporting state is `removed`;
- **Removed from QA process (Not submitted)** when it is `not_submitted`;
- otherwise as today (*Returned to program* or *Clarification requested*).

Both are filter options and have their own chip. Both count as **finished** in the header counters (D-2). A row in either status opens read only, with its comments.

#### Scenario
- GIVEN 10193 reads Reporting state `removed`
- THEN its row reads "Removed"; filtering by "Removed" lists it
- BUT it must NOT accept any assessment write on it

### LRL-R-7: Counters count result codes

The header counters (pending, finished, total) SHALL count one per row of LRL-R-1, under the same scope as the list.

#### Scenario
- GIVEN timeline T lists 144 memberships, of which 2 are round-1 rows hidden by LRL-R-1
- THEN "in this timeline" reads 142

## 7. Non-Functional Requirements

| ID | Requirement |
|---|---|
| LRL-NFR-1 | The list stays one statement per page plus the counter statement; p95 list time on qatest within 20 % of today's for timeline 50 |
| LRL-NFR-2 | The status keeps one source: the TS rule table and the SQL `CASE` read the same rules (`qa-status.ts` DD-4) |
| LRL-NFR-3 | The check uses the feed port's existing timeout and batching; a failed call never fails a load nor stops the timer |
| LRL-NFR-4 | No stored row is deleted or rewritten except the new Reporting-state fields |

### Defect classes and their gates

| Defect class | Gate |
|---|---|
| Duplicate row still listed, or the latest one hidden | Server Vitest on the list query with a two-round fixture (SQL run on the test DB) |
| Count off by the chain (only one round counted, withdrawn counted) | Server Vitest with comments on both rounds, one withdrawn |
| Old program still sees the row (authorization leak) / new program misses it | Server Vitest: SP09-only and SP02-only scopes |
| TS and SQL status disagree | `qa-status.spec.ts` parity cases for the two new statuses |
| Check marks removed on a failed call | Server Vitest with a failing feed stub |
| Timer overlaps, blocks shutdown or runs when disabled | Server Vitest with fake timers (as `release-sweeper.spec.ts`) |
| Counter disagrees with the list | Server Vitest: counters equal list length for the same scope |
| Type drift in the contract | `pnpm build` (server and client) |
| Chip, filter and round-1 navigation look wrong | No automated visual check: manual check on qatest at the HITL pause (timeline 50: 10179, 10182, 10186, 10193) |

## 8. Requirement ID Index

| ID | Title |
|---|---|
| LRL-R-1 | One row per result code per timeline |
| LRL-R-2 | Comment counts cover the chain |
| LRL-R-3 | Scope follows the latest membership |
| LRL-R-4 | Earlier round reachable from the result |
| LRL-R-5 | Reporting state check |
| LRL-R-6 | Two new statuses |
| LRL-R-7 | Counters count result codes |
| LRL-NFR-1…4 | Non-functional |

## 9. Defaults to confirm

| # | Default taken | From | Confirm with |
|---|---|---|---|
| D-1 | **Confirmed.** The old lead program loses the result entirely, its round-1 comments included; those comments stay readable only to whoever sees the latest row | Proposal Q1 | Santi, 2026-11-30 |
| D-2 | **Confirmed.** Labels "Removed" and "Removed from QA process (Not submitted)"; both count as finished | Proposal Q2 | Santi, 2026-11-30 |
| D-3 | **Confirmed.** Not final: a result submitted again later enters round 2 at the next load, as today | Proposal Q3 | Santi, 2026-11-30 |
| D-4 | **Decided.** No admin action: check at each round-2 load and on a periodic timer (interval set in design) | Proposal Q4 | Santi, 2026-11-30 |
| D-5 | The only export today is the Science Program CSV; it reads the SP list and follows LRL-R-3 by itself. The P2-3914 coordinator export, when built, applies these rules | Proposal R2; `judgment.md` R-6 | Santi |
| D-7 | An assessor (round-1 role only) keeps its round-1 row with the round-1 type and program: it is the record of its own work, and its role cannot read round 2 | Derived: role rows are bound to a round (`worklist.store.ts:279-299`) | Santi |
| D-6 | Before any round-2 load, a returned result in Editing still reads *Returned to program*: the program is expected to unsubmit it to correct it | Derived: CB-9 of timeline-sync (a `not_qaed` result stays editable until resubmitted) | Santi |
