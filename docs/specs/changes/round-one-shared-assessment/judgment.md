# Judgment Day — design of changes/round-one-shared-assessment

## Transaction

| Field | Value |
|---|---|
| Target | `proposal.md`, `requirements.md`, `design.md` at `24d29ed` (immutable) |
| Mode | judgment_day: two blind, read-only judges (Explore, `sonnet`; the author ran on `opus`) |
| Requested by | Santi, 2026-12-10 (`/akili-specify` Step 2.5, Review Design) |
| Round | 1 |
| State | open: round-one correction awaits the user's decision |

## Frozen ledger (round 1)

### Confirmed by both judges

| ID | Severity | Finding | Judge A | Judge B |
|---|---|---|---|---|
| C-1 | severe | The release pause covers only rounds inside one `dispatch`. The sweeper calls `dispatch({maxRounds:1})` up to 50 times in a row, unpaced (`release-sweeper.ts:96-103`), so restart, outage and backoff drains still burst | J1-2 | J1-1 |
| C-2 | severe | Single-flight "join" ignores the caller's options. The Admin retry's `ignoreBackoff` is lost. The sweeper's `maxRounds:1` gets the long run, and shutdown no longer waits for at most one send (`release-sweeper.ts:58-60`; `releases.controller.ts:85-88`) | J1-3 | J1-2 |
| C-3 | severe | FR-5 "Assessed by" list has no source. Today it comes from `finished_by` only (`worklist.store.ts:646-648`; `assessment.service.ts:3022-3035`). Validations keep only the last writer, and `assessedBy` is also a worklist sort key (`worklist.store.ts:59`, `:574`; client `WorklistSortKey`) | J1-1 | J1-4 |
| C-4 | severe | P-14 (and P-16) consumer lists cite a "scout report" that is not in the repo, and its grep returns a different file set. Missing: `assessment.service.ts:2983` (`statusOf` for the view), `results-store.ts`, `sp.models.ts`, `sp-view.model.ts`, `sp-view.query.ts`, the stores feeding `statusOf`, and `review-store.ts:910` (`assessedBy`) | J1-12 (P-14 refuted as complete) | J1-3 |

### Reported by one judge (suspect, not auto-fixed)

| ID | Severity | Finding | Judge |
|---|---|---|---|
| S-1 | severe (A) / suggestion (B J1-18) | `applyEnd` needs a user `WriteContext`. A system end needs a context-free end core (end + release + comments visible + audit with nullable actor) and request ids | A J1-4 |
| S-2 | severe | Close paging "until empty" never ends while a row keeps being skipped or failing. Fix: keyset by id, and count per-row failures | A J1-5 |
| S-3 | severe | A round-1 membership still pending and unmarked at the step-3 load (sweeper off or late) is dropped as `ALREADY_IN_THIS_TIMELINE`. Fix: the load runs the close for its timeline first | A J1-6 |
| S-4 | warning | The close awaits a paced drain per timeline, so several timelines at one minute could breach NFR-3 | B J1-7 |
| S-5 | warning | FR-12 "kept": compute at read time vs persist at close | B J1-8 |
| S-6 | warning | `release-as-is` must also require the membership not ended, or it double-releases after the step-3 carry | A J1-8 |
| S-7 | warning | `FINISHED_STATUSES` contains `assessed`, so a sign-off counts as finished. Decide now | B J1-11 |
| S-8 | warning | The never-opened `release-as-is` pin (version, step, `created_by`) is unspecified | B J1-12 |
| S-9 | warning | The carry needs the round-2 feed to still list never-released results (no premise row), and the round-1 end in the same `recordLot` transaction before the insert (`uq_timeline_results_active_key`) | B J1-13 |
| S-10 | warning | Round-2 `notReviewedInRoundOne` on core-scope Leads (non-core tags); a never-opened previous assessment means all fields | A J1-13 |
| S-11 | warning | `TakeVerdict.kind` readers and the `CycleMembership` field; e2e on load re-run | A J1-14 |

### Warnings both judges raised (info)

| ID | Finding | Judges |
|---|---|---|
| W-1 | The relaxed CHECK drops today's `finished_at` invariants. Write the full predicate | A J1-7, B J1-10 |
| W-2 | Reminder: marker vs send order unstated. FR-13 "3 days" vs "72 h" across DST | A J1-10, B J1-9 / J1-16 |
| W-3 | P-12 recipients: reuse the access logic (`timeline_users`, grants, `programScope`, exclusions, `is_active`) | A J1-11, B J1-5 |
| W-4 | New 409 codes (`ASSESSMENT_FIELDS_UNREVIEWED`, `ASSESSMENT_NOT_UNFINISHED`) absent from requirements FR-10; OpenAPI registration | A J1-9, B J1-14 |
| W-5 | Migration `when` must be > 1796667429621 (strictly); idx 19 tag collision with the other branch | A J1-15, B (P-9) |
| W-6 | qatest keeps the superseded columns and walk rows | B J1-15 |
| W-7 | Ledger nits: the P-1 line is off by one; sp-view sits at `server/src/assessment/sp-view/` | A, B |

Consistency check (both judges): no contradiction in counts, defaults, durations or budget across the three documents.

## Premise Ledger verdicts

| Row | Judge A | Judge B |
|---|---|---|
| P-1..P-4, P-7, P-8, P-10, P-13, P-15, P-17 | confirmed | confirmed or not re-run |
| P-5 | confirmed (path `server/src/assessment/sp-view/`) | confirmed |
| P-6 | confirmed, incomplete (`review-store.ts:910`) | confirmed, incomplete (sort key) |
| P-9 | confirmed | confirmed (an equal `when` is skipped too) |
| P-12 | partly settled (W-3) | partly refuted (W-3) |
| P-14 | refuted as complete | not reproducible |
| P-16 | confirmed (client not re-run) | partly confirmed; source not in repo |
| P-18 | UNVERIFIED, Cris | UNVERIFIED, Cris |

Unledgered premises named: active-cycle filter, Rome compare, `markCommentsVisible`, ack ends membership, `assessedBy` derivation and sort, `applyEnd` signature, sweep paging, round-2 feed listing never-released results, `ensureAssessment` pin, sweeper `maxRounds:1`, `FINISHED_STATUSES`.

## Round 1 — fix and scoped re-judgment

- **Fix round 1:** `4b18b67`, applied by the architect after Santi chose "Fix and Re-judge" (2026-12-10). It covers C-1..C-4, S-1..S-11 and W-1..W-5.
- **Scoped re-judgment 1** (two judges, delta `f09607d..4b18b67`):
  - Judge A: **FAIL**, with N-1 severe. The whole-call mutex breaks the sweeper shutdown bound and the Admin retry bound.
  - Judge B: **FAIL**, with N-2 severe. The close-before-carry call needs an ingestion → assessment dependency the code avoids (`assessment.module.ts:76`).
  - Each judge rated the other's item a warning, so both items are confirmed as defects.
  - Both judges marked every original C, S and W item resolved or partly resolved. The partly resolved ones are only those that depend on N-1 or N-2.
  - New warnings: N-3 (backfill action list and order, round-1 scope), N-4 (round-2 actions excluded), N-5 (stale summary line), N-6 (idle gap).

## Round 2 — final bounded fix

Fix round 2 (this commit), applied by the architect:

| Finding | Fix |
|---|---|
| N-1 | The whole-call mutex is replaced by a per-send gate: claim → send → ack, rounds interleave, each call keeps its own options. A `stop()` signal resolves queued waits without sending. Bounds: the sweeper at most one send plus one gap; the Admin retry at most 3 × (one send + 3 s); the gap counts from the previous send's end, so idle calls do not pay it (N-6) |
| N-2 | No cross-module call. The round-2 load refuses with 409 `LOAD_ROUND_ONE_OPEN` (count shown in the preview) while open round-1 memberships remain in a closed step 1; the timer clears them within a minute. Requirements FR-11 gained a scenario |
| N-3 / N-4 | `assessment_reviewers` is round-1 only. One explicit action list is shared by the live path and the backfill. The migration order is enum and nullable actor, then backfill. `as_admin` backfills only from `finished_as_admin` |
| N-5 | The summary line points to the end core |

## Round 2 — final scoped re-judgment

- **Judge A:** PASS. N-1..N-6 resolved, no new severe defect.
- **Judge B:** PASS. N-1..N-6 resolved, no new severe defect.
- **Warnings, recorded as info:**
  - DD-6 and § 10.1 row 7 still named the whole-call mutex. The wording is aligned in the closing commit; it is wording only, and no mechanism changes.
  - The round-2 load stays refused while a close row keeps failing, or where the timer is off outside e2e. The preview count makes this visible.
  - The Admin retry may wait behind sweeper sends, within its stated bound.

## Receipt

| Item | Value |
|---|---|
| Target | design at `24d29ed`, fixed in `4b18b67` and `cc5aafa` |
| Rounds | 2 fix rounds, 2 scoped re-judgments (the ceiling) |
| Confirmed severe | 4 (C-1..C-4) plus 2 introduced by fix round 1 (N-1, N-2), all resolved |
| Suspect | 11 (S-1..S-11), all fixed |
| Info | W-1..W-7, N-3..N-6 resolved; 3 round-2 warnings recorded above |

JUDGMENT: APPROVED ✅
