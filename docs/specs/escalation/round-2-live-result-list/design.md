# Round 2: one live row per result, and removed states — Design

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/escalation/round-2-live-result-list` |
| Status | Draft (Phase 2), r2 after the inline review (`judgment.md` R-1 … R-6) |
| Requirements | `requirements.md` (LRL-R-1 … R-7, NFR-1 … 4) |
| Verified at | `onecgiar_qa` `f5c86e3` (origin/staging); `onecgiar_pr` `44266c9c3` |
| Backend route | `nestjs-expert` (NestJS + Drizzle/MySQL, project conventions); `software-architect` not loaded: no new module, integration or topology (the check reuses the existing feed port) |
| Front route | `angular-developer`, `tailwind-design-system`, `spartan`; no new screen (two chips, two filter options, a round switch on an existing view) |

## 2. Executive Summary

Read-side changes plus one small write path:
1. The worklist and the Science Program list pick **one membership per result code** (the highest round in the caller's scope) and count comments over the **chain**.
2. The Science Program view decides ownership by the **latest** membership's program.
3. Two nullable columns on `timeline_results` hold the **Reporting state** of a returned, not-resubmitted round-1 membership. They are written by a check that runs at the end of a round-2 load and on a periodic sweeper. Both reuse the feed port's `details` call.
4. The status table gains two rows, `removed` and `removed_not_submitted`, read before the returned rows.

## 3. Architecture Overview

| Piece | Where | Change |
|---|---|---|
| Worklist page and counters | `server/src/assessment/worklist.store.ts` | Latest-in-scope predicate; chain comment counts; counters reuse the predicate |
| Science Program list and open | `server/src/assessment/sp-view/sp-view.store.ts`, `sp-view.service.ts` | Owner = latest membership's program; list and open read the round-1 membership |
| Status | `server/src/assessment/qa-status.ts` | Two statuses, one new input (`reportingState`) |
| Reporting state check | new `server/src/ingestion/reporting-state.check.ts` (one service) | Picks the returned, not-resubmitted memberships of a timeline, calls `feed.details` in lots of 50, writes the state |
| Hook at load end | `server/src/ingestion/load-runner.ts` | Round-2 load: runs the check after the lots, its failure logged, never failing the load |
| Sweeper | new `server/src/ingestion/reporting-state-sweeper.ts` | Self-rescheduling timer, same pattern as `release-sweeper.ts` |
| Config | `server/src/config` | `REPORTING_STATE_SWEEP_INTERVAL_MS`, default 3600000 (1 h), `0` = off |
| Front | `client/src/app/pages/workspace/...` results list, SP list, review view | Labels, chips, filter options; round switch for admin on the review view (exists through `round`) |

## 4. Extended Directory Structure

```
server/drizzle/0016_reporting_state.sql               (+ server/drizzle/rollback/)
server/src/ingestion/reporting-state.check.ts          (+ spec)
server/src/ingestion/reporting-state-sweeper.ts        (+ spec)
server/src/config/reporting-state.config.ts
```

## 5. Data Model

`timeline_results` gains:

| Column | Type | Meaning |
|---|---|---|
| `reporting_state` | `ENUM('removed','not_submitted') NULL` | Last answer of the check; NULL = served as submitted, or never checked |
| `reporting_checked_at` | `DATETIME NULL` | Time of the last successful check of this membership |

- Written only on round-1 memberships ended `returned` with no round-2 membership in the timeline.
- No index needed: the check selects by `timeline_id` and `end_reason`, already covered by the timeline index (P-9).
- Rollback drops both columns.

## 6. API Design

| Endpoint | Change |
|---|---|
| `GET /timelines/:id/results` (worklist) | One row per code (LRL-R-1); `comments`/`answeredBySp` over the chain (LRL-R-2); `status` may read `removed` / `removed_not_submitted`; both are accepted in the `status` filter |
| Worklist counters | One per row; the two statuses fold into `finished` (D-2) |
| SP results list and SP result open | Owner = latest membership's program (LRL-R-3); `status` may read the two new values |
| `GET …/results/:code/assessment` | Unchanged: the admin `round` query already opens round 1 (`dto/assessment-params.ts:55`). A Lead/TPB/PPU already sees the round-1 thread in the round-2 view (`assessment.store.ts:651`). LRL-R-4 is met by exposing the admin round switch in the client |

No new route. Front contract: two status values and their labels.

## 7. Backend Module Design

**7.1 Latest in scope (LRL-R-1, R-7).** A `NOT EXISTS` on a later membership of the same `(timeline_id, result_code)` that the caller's scope also admits. Same scope SQL (`scopeCondition`) inside the sub-select. An assessor's scope admits only round 1, so its round-1 row stays (D-7); an admin's admits both, so round 1 drops. The counters statement adds the same predicate, so counters equal rows (LRL-R-7). The later membership hides the earlier one whatever its own end: the sub-select does not ask whether the later membership is listed. A code whose round 2 ended `timeline_closed` is therefore not listed, like any membership ended at the close (Santi, 2026-11-30, T2 gate).

**7.2 Chain counts (LRL-R-2).** The comment and answered sub-selects count comments of **every assessment** (every step) whose membership is the row's membership or its `previous_membership_id`. Withdrawn and deleted excluded, as today. Behaviour change, stated (R-3): a round-2 row today counts only its current step's assessment; it will count every comment of the result in the timeline (round 1, Lead, TPB, PPU).

**7.3 Science Program owner (LRL-R-3).** The SP list keeps round-1 memberships, and filters on the program of the latest membership of the code: the round-2 one when it exists, else its own. `membershipFor` returns the round-1 membership only when the asked program is that owner; any other program is the 404. The respond path (`sp-response.service.ts:130-163`) checks the **session's** program against that owner, not the comment membership's program (R-2), and refuses with 409 `SP_STEP_CLOSED` when the code has a round-2 membership, whatever the step window (R-1, P-7 refuted). A Reporting-admin session is judged against the owner the same way.

**7.4 Status (LRL-R-6).** `StatusInputs` gains `reportingState`. Two rules go **before** `clarification_requested` and `returned_to_program`: `removed` (end reason `returned`, state `removed`) and `removed_not_submitted` (end reason `returned`, state `not_submitted`). The SQL `CASE` is generated from the same table (DD-4, LRL-NFR-2). The SP view's status input adds the same column.

**7.5 Check (LRL-R-5).** For a timeline:
1. Select round-1 memberships ended `returned` that have no round-2 membership in the timeline.
2. Call `feed.details({phaseYear, resultIds})` in lots of 50 (the load's `LOT_SIZE`, `load-runner.ts:83`).
3. For each id: in `results` → state NULL; in `notEligible` with `not_found` → `removed`; with `not_submitted` → `not_submitted`; any other reason → state left as it was.
4. Write state and `reporting_checked_at` per lot, one statement.

A failed lot (timeout, 5xx) writes nothing for that lot and is logged; the next lot proceeds.

**Comes back (D-3), amended 2026-11-30 (Santi, T4 gate).** The same check also clears the state: a round-1 membership whose `reporting_state` is not NULL and that now has a round-2 membership of the same `(timeline_id, result_code)` gets `reporting_state = NULL` (no Reporting call needed; `reporting_checked_at` unchanged). The per-lot state write repeats the round-2 `NOT EXISTS` in its own WHERE, so a round-2 membership inserted between the select and the write is never marked.

**7.6 When it runs.**
- At the end of a completed round-2 load (`load.round = 2`), on that timeline.
- The sweeper: every interval (±20 % jitter), over timelines of the active cycle that have a completed round-2 load or whose last step's `closesAt` has passed (D-6). It never overlaps itself, is `unref`ed, and is cleared on shutdown (as `release-sweeper.ts:20-31`).

## 8. Frontend / UX Component Architecture

- Status labels and chip tones: `removed` → neutral/grey; `removed_not_submitted` → neutral/grey with the full label. They use the existing status chip and palette tokens.
- Status filter: two new options in the results list and the SP list.
- Review view (admin): a **new** "Round 1 / Round 2" switch (no such control exists today, R-5) when the membership has `previousMembershipId`, reading `?round=1` (existing API). Read only. **Amended 2026-11-30 (Santi, T6):** the view response does not expose the previous membership today; the view gains a top-level `previousMembershipId: number | null` (the membership's `previous_membership_id`, beside `round`), so the switch can appear. **Amended 2026-12-10 (qatest, Round switch drew "Round 2" on round-1-only results):** the switch shows on a **round-2** view whose `previousMembershipId` is set, and the view sets it only for the round-1 membership of the **same timeline** that the round-2 one follows (a re-submission or a carry). It is `null` on round 1 and on a new round 2: their stored `previous_membership_id` is the cycle's latest membership of the code (load DD-6), on another timeline, kept for the snapshot comparison; `?round=1` on this timeline would answer 404. The client also checks `round === 2`. Open (back, Santi): for such a new round 2 the membership statement still joins that other timeline's step-1 assessment and end reason (`prev_assessment` / `prev_membership`), so its greens, round-1 thread and Lead scope would come from there; no such case on qatest today.
- Row click on `removed*`: opens read only (the server already refuses writes on an ended membership).

## 9. Shared Contracts

- `QA_STATUSES` gains `removed`, `removed_not_submitted`; `QA_STATUS_LABELS`: "Removed", "Removed from QA process (Not submitted)".
- `docs/specs/escalation/round-2-live-result-list/front-contract.md` (written in T1) lists the new values for Yeck.

## 10. Design Decisions

| DD | Decision | Why | Rejected |
|---|---|---|---|
| DD-1 | Latest **in the caller's scope**, not latest overall | Role rows are bound to a round (P-2). "Latest overall" would empty an assessor's list of its own finished work | Latest overall (assessors lose their work); dedupe in the client (paging and counters would be wrong) |
| DD-2 | State stored on the round-1 membership, not a new `end_reason` | The membership already ended `returned`; the state can change back (D-3). A column is reversible, an end reason is a lifecycle | New end reasons (would break timeline-sync FR-4 re-entry, which keys on `returned`) |
| DD-3 | Reuse `feed.details`, no PRMS change | It already answers `not_found` / `not_submitted` (P-5) | A new PRMS endpoint |
| DD-4 | Sweeper hourly by default, plus the load hook | Closed timelines get no more loads (D-4). The release sweeper is the proven pattern | An admin button (declined by Santi) |
| DD-5 | Unknown reasons (`other_phase`, `not_w1w2`, …) leave the state as it was | Only the two reasons have a business meaning here | Mapping them to `removed` (would hide a real problem) |
| DD-6 | SP view keeps round-1 content, owner by latest program; no answer once round 2 exists | The program's work is round 1 (FR-15); the new lead must see what was asked; the step window alone does not stop an answer (R-1) | Showing round 2 to programs; relying on the step window |

Reversion challenge (Step 2.3): DD-1 removes the round-1 row from the admin list. **What does removing it break?** The admin's path to round-1 comments of a resubmitted result. It is covered: the round-2 review view carries the round-1 thread (`assessment.store.ts:651`) and the round switch opens round 1 (§ 8). No other reversion.

## 11. Premise Ledger

Count: 11 verified · 1 refuted (P-7, handled in 7.3) · 0 UNVERIFIED.
Blast-radius triggers: `shared-state` (the worklist predicate and status table are read by the list, the counters, the SP view and the export); `consumer` (the worklist response and status vocabulary are a contract); `live-path` (the list the admin opens).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | The worklist lists ended memberships with end reason `released_qaed` or `returned` | location | `server/src/assessment/worklist.store.ts:410-414` | f5c86e3 | DD-1 targets the wrong predicate (High) | — |
| P-2 | Each reviewer role row is bound to one round | location | `worklist.store.ts:295` (`eq(t.entryRound, row.round)`) | f5c86e3 | DD-1 collapses to "latest overall" (High) | — |
| P-3 | Comment counts read only the row's own assessment | location | `worklist.store.ts:454-465` | f5c86e3 | 7.2 unneeded (Low) | — |
| P-4 | Counters use the list's scope predicate, by status | location | `worklist.store.ts` `buildCountQuery` (`.where(this.scopeWhere(scope))`) | f5c86e3 | 7.1 counter change differs (Low) | — |
| P-5 | Reporting's details answers `not_found` for a soft-deleted result and `not_submitted` for one not Submitted | data-env | `onecgiar_pr` `onecgiar-pr-server/src/api/qa-catalog/qa-results.repository.ts:244-250` | 44266c9c3 | DD-3 needs a PRMS change (High) | — |
| P-6 | QA's feed client parses `not_eligible` into `notEligible[{resultId, reason}]` | existence | `server/src/ingestion/reporting-results-feed.client.ts:257`; `results-feed.port.ts:68` | f5c86e3 | 7.5 needs parsing work (Low) | — |
| P-7 | **Refuted.** The program's answer is guarded only by the round-1 membership's program, the membership and the programs step being in progress; nothing reads a round-2 membership | other | `server/src/assessment/sp-view/sp-response.service.ts:130-163` | f5c86e3 | 7.3 adds the refusal (done, r2) | — |
| P-8 | The SP list and open use round 1 and the round-1 membership's program | location | `sp-view.store.ts:316-328`; `sp-view.service.ts:303-328` | f5c86e3 | 7.3 targets the wrong code (High) | — |
| P-9 | `timeline_results` has an index leading with `timeline_id` | data-env | `server/src/database/drizzle/schema/timeline-results.ts:138-142` (unique `timeline_id, result_code, entry_round`) | f5c86e3 | The check needs an index (High) | — |
| P-10 | The release sweeper is a self-rescheduling, unref'ed timer with `0` = off | location | `server/src/assessment/release-sweeper.ts:20-31`; `src/config/AGENTS.md:18, 46` | f5c86e3 | DD-4 needs its own pattern (Low) | — |
| P-11 | The admin review view can read round 1 through `?round=` | existence | `server/src/assessment/dto/assessment-params.ts:55`; `assessment.controller.ts:96` | f5c86e3 | § 8 needs an API change (High) | — |
| P-12 | `timeline_loads` records the round of a load | existence | `server/src/database/drizzle/schema/timeline-loads.ts:99` | f5c86e3 | 7.6 cannot tell a round-2 load (Low) | — |

Consumers (`consumer` trigger), run: `grep -rln "QA_STATUSES\|QaStatus\b\|returned_to_program" server/src client/src --include=*.ts` (non-spec), 19 files:
- server: `assessment/qa-status.ts`, `worklist.store.ts`, `worklist.service.ts` (finished counter), `assessment.service.ts`, `dto/worklist.query.ts`, `models/worklist.model.ts`, `models/assessment.model.ts`, `sp-view/sp-view.service.ts`, `sp-view/dto/sp-view.query.ts`, `sp-view/models/sp-view.model.ts`;
- client: `core/api/assessment.models.ts`, `core/api/sp.models.ts`, `pages/workspace/results/qa-status.ts`, `results-store.ts`, `results-table.ts`, `results-view.ts`, `pages/workspace/review/review.mapper.ts`, `pages/sp/sp-format.ts`, `pages/sp/sp-fixtures.ts`;
- plus the SP CSV (`sp-view.controller.ts`, `client/src/app/pages/sp/sp-csv-download.ts`), which reads the SP list and follows LRL-R-3 by itself (R-6).
Copied into the tasks' `Consumers`.

## 12. Budget

| Expected | Value |
|---|---|
| Tasks | 6 |
| LOC | ~650 (server ~450 with specs, client ~200) |
| Review rounds | 8 |

Tripwire: `/akili-execute` stops and escalates past 8 tasks, ~850 LOC or 11 rounds.

**Re-baselined 2026-11-30 (Santi, T3 gate, tripwire hit at ~1047 LOC):** expected ~1600 LOC and 14 review rounds; tripwire ~1900 LOC or 17 rounds. Cause: e2e test-world work (fakes learning round 2) and consumer spec literals were not in the estimate.

**Re-baselined again 2026-11-30 (Santi, T4 gate, tripwire hit at ~1984 LOC):** expected ~2600 LOC and 21 review rounds; tripwire ~2900 LOC or 24 rounds. Cause: test-world code is ~65 % of each task; T3b added; T4 gained the D-3 clear.

**Re-baselined a third time 2026-11-30 (Santi, T5 gate):** after T5 the run is at ~2740 LOC; T6 (~200) would reach the ~2900 tripwire. Tripwire raised to ~3300 LOC or 24 rounds; expected ~2950 LOC. Server tasks T1–T5 are closed.
