# Judgment Day — `design.md` (reopen-step-one)

| Field | Value |
|---|---|
| Target | `design.md` (draft, 2026-12-11) against `requirements.md` and `proposal.md` |
| Commit | `2193564a` |
| Mode | judgment_day, two blind read-only judges (Sonnet; the design was written on Opus) |
| Round | 2 (final) |
| Status | approved |

## Frozen ledger

### Confirmed severe (both judges)

| ID | Judges | Finding | Evidence |
|---|---|---|---|
| C-1 | A-1, B-3 | `live_key` refers to a column `superseded` that does not exist; only `superseded_at` is defined. The migration SQL as written is invalid | design § 5 |
| C-2 | A-2, B-4 | Dropping `uq_assessment_releases_assessment` fails (MySQL 1553): it is the only index behind the `assessment_id` FK. Needs a plain index first; the down script must reverse it | `server/drizzle/0009_assessment.sql:93,109` |
| C-3 | A-3, B-1 | A snapshot key "that names the reopen" cannot be built: the key is only `snapshotSortSuffix({phaseYear, cycleId, timelineId, loadId})`, a reused load id with a new hash throws `SnapshotConflictError`, and `aiRunIdOfSnapKey` expects 4 parts ending in a load id | `result-snapshot.entity.ts:22`; `dynamo-snapshot-store.ts:86-87`; `ai-suggestions-rules.ts:388-397` |
| C-4 | A-4, B-2 | The timeline `FOR UPDATE` only delays the close, it does not stop it: `closeMembership` takes the timeline `FOR SHARE` but never re-checks that step 1 is still closed, so a walk that started before the reopen ends the reopened results after the commit | `step-close.service.ts:366-405`; `step-close.store.ts:225-265` |

### Confirmed, severity split (both found it; one says severe, one warning)

| ID | Judges | Finding |
|---|---|---|
| C-5 | A-7 (severe), B-13 (warning), B-18 | FR-8 wants "locked again / not locked again" in the audit, but `timeline_reopens.counts` is written at save time and never updated. Count names differ between § 5, § 6 and § 8; § 8 says "four numbers" where FR-2 has three plus a statement |
| C-6 | B-5 (severe), A-8 (warning) | "`finished_at` ≥ old closing moment" has no Rome → instant helper, the pool sets no `timezone`, and the step stays open through `:59` of its closing minute. No premise row |

### Suspect (one judge only — recorded, not auto-fixed)

| ID | Judge | Severity | Finding |
|---|---|---|---|
| S-1 | A-5 | severe | A pending re-lock is not ordered against a second close: the re-lock can lock a result QA already ended and released again |
| S-2 | A-6 | severe | One batch of 50 per 60 s sweep is ~750 re-locks in 15 min; NFR-2 with 2,000 results needs several rounds per sweep |
| S-3 | B-6 | severe | Marking `taken` before the snapshot refresh leaves a failed refresh with no retry |
| S-4 | B-7 | severe | P-14 is partly refuted by the repo: a `qaed` release moves the result to Quality Assessed in Reporting, and the feed lists only Submitted results (`docs/specs/archive/2026-11-09-ingestion--timeline-sync/design.md` P-2, P-3). Intake of a `qaed` result is likely `not_taken`. Q-1 must be split by outcome |
| S-5 | B-9 | warning | `active_key` collision checked by a pre-read; a concurrent load in another timeline makes the reopen fail with a duplicate key |
| S-6 | B-12 | warning | The reopen transaction does not call `markExecuted` for `@Idempotent()` |
| S-7 | B-14 | warning | DD-1 keeps `LOCKED` unchanged, but FR-1 / NFR-7 / proposal § 9 speak of changing the `LOCKED` rule: needs a requirements amendment |
| S-8 | B-16 | warning | `checkMergedState` is private; reusing it means exporting it from `timeline-rules.ts`, so DD-1's "unchanged" is not exact |
| S-9 | A-11 | warning | The ack cannot tell "acked by another dispatcher" from "cancelled" on a 0-row settle without one more read; re-lock reason must be cut to 32 |
| S-10 | A-16 | suggestion | `reporting_state` / `reporting_checked_at` of un-ended memberships are not addressed |

### INFO (warnings both judges raised, not severe)

| ID | Judges | Finding |
|---|---|---|
| I-1 | A-10, B-11 | `releaseAsIs` assumes the unfinished mark is never cleared and re-checks it outside the lock |
| I-2 | A-9, B-10 | Un-ending must name its end reasons (`released_qaed`, `returned`) and refuse when a round-2 membership or load exists |
| I-3 | A-12, A-13, B-15 | New error codes belong in `common/error-codes.ts`; the POST error list lacks 401 / 403 / 404 |
| I-4 | A-14, B-19 | The budget (14 review rounds for 9 tasks) shows no arithmetic |
| I-5 | A-15, B-20 | Deleting the reminder marker re-sends the reminder: make it Santi's explicit choice |
| I-6 | A (P-11), own re-run | P-11 lists 5 of its 6 hits; the sixth is the schema column `assessment-comments.ts:71` (re-run: 6 non-spec hits) |

## Premise Ledger status (merged)

P-1, P-2, P-3, P-5, P-6, P-7, P-9, P-10, P-12, P-13 confirmed by both. P-4 and P-8: citations confirmed, conclusions contradicted (C-4, C-3). P-11: count right, list incomplete (I-6). P-14: UNVERIFIED, partly refuted (S-4). P-15: UNVERIFIED, not refuted.

Missing rows to add: close walk re-check (C-4), snapshot key shape (C-3), FK index (C-2), timezone and closing minute (C-6), `releaseAsIs` assumption (I-1), end reasons and round-2 state (I-2), re-lock ordering (S-1), sweeper throughput (S-2), error-code registry (I-3).

## Rounds

| Round | Action | Result |
|---|---|---|
| 1 | Two blind judges | 4 confirmed severe, 2 confirmed with split severity, 10 suspect, 6 INFO |
| 1 fix | Santi chose *Fix and Re-judge*. Fixed C-1…C-6 and S-1…S-4 in `design.md`; requirements amended (FR-1, FR-3, FR-5, FR-6, FR-8, NFR-7; `design.md` § 12) | Delta: `fix-delta-round1.diff` (scratchpad) |
| 1 re-judge | Both judges, scoped to the ledger + delta | Resolved by both: C-1, C-2, C-5, C-6, S-1, S-3, S-4. Partly resolved by both: **C-3** (the round-1 "Changed in Reporting" tag needs a server branch: B2-1 severe, A2-1 warning) and C-4 (walk stop and stale marker: A2-3, B2-2). S-2: mechanism right, numbers loose (A2-6, B2-3). New warnings from both: in-flight `qaed` ack (A2-4, B2-5), down-script gaps (A2-2, B2-4), Q-6 undefined (A2-5, B2-7). Suggestions: A2-7, A2-8, B2-6, B2-8, B2-9. P-20 citation wrong (B); P-14b only secondary (A, B) |
| 2 fix | Final bounded round (C-3 not resolved): round-1 view branch for changed fields (§ 7, T-10 server + client); walk stops with `step_open` and the marker is guarded; late `qaed` ack listed, no intake; full migration order and down script; throughput restated; Q-6 defined; FR-4, FR-9, NFR-6 amended; `activeElsewhere` scenario; P-6, P-14b, P-20, P-21 corrected; ledger count 22 → 18 verified, 4 UNVERIFIED | Delta: `fix-delta-round2.diff` (scratchpad) |
| 2 re-judge | Both judges, scoped to the ledger + round-2 delta | Both: every listed item resolved; **no severe findings remain**. Citations re-run at source reproduce (P-20, P-21, `0009:93,109`, the walk loop, `recordClose`, the sweeper). |

## Carried to `tasks.md` as INFO (not fixed here)

| ID | Judges | Note | Owner task |
|---|---|---|---|
| N-1 | B3-1 (warning), A3-3 | A late ack can add a re-lock row after `settled_counts` was written: the late-ack path must rewrite `settled_counts` / `settled_at` for its `reopen_id`, with a test | T-5, T-6 |
| N-2 | B3-2 (warning) | A `qaed` result accepted in flight stays Pending in QA; the next close sends it a new release that Reporting will probably refuse. Ask Reporting with P-14a / P-14b, or accept it | T-1 |
| N-3 | A3-2 | Add `step_open` to `CloseResult` and keep it out of `counts` | T-7 |
| N-4 | A3-1 | The client already types and maps `changedInReporting` (`review.mapper.ts:454,510-515`, `assessment.models.ts:347`); T-10 states whether any client change beyond a mapper test is needed | T-10 |
| N-5 | A3-4 | Right after a mass close the release drain runs first; the 5–7 min re-lock estimate assumes a quiet outbox | T-6 |
| N-6 | I-1…I-6 of round 1 | Already folded into the design (I-1, I-2, I-3, I-5, I-6) or into the budget arithmetic (I-4) | — |

## Receipt

| Field | Value |
|---|---|
| Target | `design.md` + `requirements.md` (amended), reopen-step-one, at `2193564a` |
| Rounds | 2 fix rounds, 2 scoped re-judgments (ceiling reached, not exceeded) |
| Confirmed severe | 4 in round 1 (C-1…C-4), plus 2 split (C-5, C-6) — all resolved |
| Suspect | 10 in round 1; S-1…S-4 fixed, the rest folded or carried |
| Skill resolution | judgment-day (this file); judges: Explore subagents on Sonnet, design authored on Opus |

JUDGMENT: APPROVED ✅
