# PR — Shared round-1 assessment

**Branch:** `feat/round-one-shared-assessment` → `staging` (after it has been on `dev` / qatest and G-1 passed)
**Spec:** `docs/specs/changes/round-one-shared-assessment/` · **Supersedes:** `feat/round-one-second-assessment` (must leave `dev` first)

## What this changes

In round 1, Finish no longer ends a result for everyone. It is now each reviewer's **sign-off**, and the result ends only when step 1 closes.

- **Shared review.** Several assessors work the same result. "Assessed by" lists them all. A sign-off notice shows who changed something after someone signed off.
- **Step-1 close timer.** When step 1 closes, every open round-1 result ends as **Returned**, **Quality Assessed** or **Not finished in round 1**.
- **Admin actions.** The Admin can finish a not-finished result or **Release as is**, from Review and from Results.
- **Round 2.** The step-3 load carries not-finished results to the Lead. The Lead can review every field there, but can escalate core fields only. The load is refused while round 1 is still open.
- **Reminder.** An email goes to assessors three days before step 1 closes.
- **Paced releases.** Releases are sent to Reporting in batches of 50, with a configurable pause.

## Review first

1. `server/drizzle/0019_round_one_shared_assessment.sql`: new tables, the relaxed CHECK and the backfill. It is applied over the superseded 0019 on qatest.
2. `server/src/assessment/assessment.service.ts`: `finishAt` (the sign-off, the Admin finish after the close) and `releaseAsIs` (ADMIN checked in the service).
3. `server/src/assessment/step-close.service.ts` and `step-close.store.ts`: the close walk, the marker and the reminder.
4. `server/src/ingestion/load-rules.ts` and `loads.unit-of-work.ts`: the `carried` verdict and the `LOAD_ROUND_ONE_OPEN` guard.
5. `server/src/assessment/release.service.ts`: the per-send gate and `stop()`.
6. `client/src/app/pages/workspace/review/` and `results/`: the sign-off notice, the Admin banner, and Release as is.

## Contract and config changes

- `assessedBy` is now a **list** (`Person[]`), not one person. The client in this same PR consumes it, so **deploy the server and the client together**.
- New error codes:
  - `ASSESSMENT_FIELDS_UNREVIEWED` (409, with `error.fields`);
  - `ASSESSMENT_NOT_UNFINISHED` (409);
  - `LOAD_ROUND_ONE_OPEN` (409, with the new optional `error.count`).
- New route: `POST /api/v1/timelines/:timelineId/results/:resultCode/assessment/release-as-is` (ADMIN only).
- New env vars (documented in `docs/infrastructure.md`; Cris sets them on TEST and PROD):

  | Var | Default | `0` means |
  |---|---|---|
  | `STEP_CLOSE_SWEEP_INTERVAL_MS` | `60000` | timer off |
  | `RELEASE_BATCH_PAUSE_MS` | `3000` | no pause |

## Evidence

| Suite | Result |
|---|---|
| Server unit | 5,068 passed; the 6 failures are the known Windows CRLF baseline |
| Server e2e | 52 files, 1,559 passed, including 37 cross-task journeys |
| Client | 113 files, 1,576 passed |
| Reviews | 14 tasks, each with an independent Reviewer PASS (`execution.md`) |
| Test report | `test-report.md`: PASS |
| Validation | `validation-report.md`: PASS with WARN; no FAIL |
| G-1 on qatest | PASS (2026-12-10, timeline 56): the walk (FR-1…FR-12), the read-only checks A–D on TEST and the server logs. The reminder email and the release pacing are proven by the automated suites only (see `execution.md` → G-1 log) |

## Out of scope / accepted risks

- **Not run on any database** (the organization allows no scratch database): the 0019 down → re-apply, and the automated concurrent-close spec `step-close.mysql.spec.ts`. In an incident, hide the feature rather than run the down script.
- Before PROD: P-18 (pacing with several API instances, Cris) and D-2 (WAF / internal route, Infra).
- Shared-file updates (agent guides, the TRD) are applied on `staging`, as listed in `execution.md` → "Pending items for staging (consolidated …)".

🤖 Generated with [Claude Code](https://claude.com/claude-code)
