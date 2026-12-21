# Kaizen Entry — changes/round-one-shared-assessment

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/round-one-shared-assessment` |
| Date | 2026-12-15 |
| Branch | docs/archive-done-specs-2026-12-15 (spec branch; apply-capable branch is `staging`) |
| Archive Run | 1 |
| Approval Mode | gated (pre-approved from T-5) |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 14 (+ G-1) | tasks.md |
| Reviewer FAIL rework attempts | 6 (T-3, T-6, T-8, T-10, T-11, T-13 ×1 each) | execution.md — task entries |
| HALTs / FATAL_FAILs | 0 | execution.md — Summary |
| Pivots | 0 formal; spec tensions amended at gates (T-1 backfill, T-5 `_it` guard, T-9 escalation) | execution.md — T-1 amendment, Summary |
| Budget tripwire | 3 re-baselines (5,500 → 9,000 → 15,000 → 18,000; final ≈ 16,080) | execution.md — Document Control, T-4, T-5 |
| PRODUCT_BUGs | 0 | test-report.md |
| Judgment-day severe findings | 0 open | judgment.md |
| Validation FAIL / WARN | 0 / 11 (7 resolved, 2 recorded, 2 closed by G-1) | validation-report.md |
| Tasks closed under `REVIEW_WAIVED` (by flag) | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` (by task) | 0 | execution.md |
| Escaped defects (§3) | 0 (5 minor UI findings at G-1, not regressions) | execution.md — G-1 log |

## Lessons

None new. The two main root causes repeat existing lessons and are recorded as `digest-update` items (P1, P3).

## Noted, not a lesson

- T-10: the Implementer added a 200-row cap to the reminder email that no spec text allowed. Caught by review; single sighting.
- T-11 / T-13: client rework on per-site design rows (`ROLE_PENDING`, re-read after a release past 100 rows). Caught by review.
- Persona drift (`akili doctor --agents`) was reported on 12-03 and 12-09 and deferred to `staging` in prose only; it never reached a kaizen pending item until this archive (P4).

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-admin-config--cycle-timelines-1 |
| Edit | Add source `changes/round-one-shared-assessment`: T-8 — the real `findMemberships` second query never ran in any test (every test used the in-memory `assessmentEnded` flag); T-6 — the injected pause recorded the requested gap, not the jittered production wait. Two Reviewer FAILs from fake-only evidence for a real adapter / timer. Recurrence noted (also in `changes--move-ahead-early-step-two` T-3, `users-admin-write-safety` T-7). |
| Severity | High |
| Status | applied (2026-12-15) |

### P2

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Add source `changes/round-one-shared-assessment`: budget 5,500 LOC re-baselined three times to 18,000; final ≈ 16,080. |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P3

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-3 |
| Edit | Add source `changes/round-one-shared-assessment`: FR-5 and design § 8 said "Assessed by" shows in the Overview list "as before"; no such list existed (test-report gap 1, clause dropped). T-6's docstring and `docs/infrastructure.md` claimed sends "at least `RELEASE_BATCH_PAUSE_MS` apart" while the code jittered the gap. |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P4

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `.agents/` (personas) |
| Edit | Run `akili doctor --agents --fix` on `staging`: leader `primary-instructions`, `test-harness`; reviewer `audit-checklist`; tester `context-alignment`, `prove-behavior` reported OUTDATED (akili-specs v2.47.0). |
| Severity | Low |
| Status | applied (2026-12-21) — same persona fix as round-two-bring-in-choices P5 (dedupe) |
| Apply note | Persona drift needs an `akili doctor --agents` run, not a verbatim edit. |

### P5

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/database/AGENTS.md` |
| Edit | Add migration `0019_round_one_shared_assessment`: tables `assessment_reviewers` (PK `assessment_id`, `user_id`; `as_admin`, sign-off, `last_change_at` — copy the column names from the 0019 SQL) and `timeline_step_jobs` (one `reminder` / `close` marker per step); columns `result_assessments.ended_by_system`, `timeline_results.round_one_unfinished_at`, `round_one_unreviewed_keys`. |
| Severity | Medium |
| Status | applied (2026-12-17) |
| Apply note | No verbatim edit (VAGUE): column names must be copied from the 0019 SQL. |

### P6

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/assessment/AGENTS.md` |
| Edit | Round 1: Finish is a per-reviewer sign-off (no end); the step-1 close timer (`step-close.*`, reminder 3 days before) ends open results as Returned / Quality Assessed / Not finished; `assessedBy` lists every reviewer; the Admin can finish after the close or *Release as is*. Round 2: the Lead reviews every field of a carried result but escalates core fields only. Refresh the statement counts. |
| Severity | Medium |
| Status | applied (2026-12-21) — rule bullet in server/src/assessment/AGENTS.md § Rules; the statement-count refresh was not done (needs a recount, not a one-check probe) |
| Apply note | No verbatim edit (VAGUE): "refresh the statement counts" needs a recount. |

### P7

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/config/AGENTS.md` |
| Edit | Add `step-close.config.ts`: `STEP_CLOSE_SWEEP_INTERVAL_MS` (close / reminder sweep) and `RELEASE_BATCH_PAUSE_MS` (gap between release sends, no jitter). |
| Severity | Low |
| Status | applied (2026-12-15) |

### P8

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/test/AGENTS.md` |
| Edit | Add `support/in-memory-step-close.ts` (in-memory step-close store for service and e2e suites). |
| Severity | Low |
| Status | applied (2026-12-15) |

### P9

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/ingestion/AGENTS.md` (+ its front-contract § 8) |
| Edit | Add: the step-3 load is refused with 409 `LOAD_ROUND_ONE_OPEN` (`error.count`) while round 1 is open; the preview carries `roundOneOpen` and `toLoad.carried`; a not-finished round-1 membership is `carried` into round 2. |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P10

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/common/AGENTS.md` (error envelope) and `docs/trd/trd.md` § 6 |
| Edit | The error envelope may carry `error.count` (number) next to `code` and `fields` (validation W-3). |
| Severity | Low |
| Status | applied (2026-12-15) |
| Apply note | Applied to server/src/common/AGENTS.md and docs/trd/trd.md § 6 (`count?` in the error shape). |

### P11

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/AGENTS.md` (`src/notifications/` row) |
| Edit | `notifications` exports `EmailClient` and the shared email style (`email-style.ts`); `assessment` uses them for the step-1 reminder and imports nothing from `access-email.ts` (W-8). |
| Severity | Low |
| Status | applied (2026-12-15) |

### P12

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `docs/trd/trd.md` § 3 (QAS) and § 7.4 Closure (TRD content; no ADR superseded) |
| Edit | § 3: add the NFR-1 statement-count measure under QAS-PERF-2 and a QAS row for NFR-3 (paced release sends). § 7.4: the step-1 close timer ends open round-1 results and releases them paced by `RELEASE_BATCH_PAUSE_MS` (W-10). |
| Severity | Low |
| Status | applied (2026-12-21) — TRD § 3 QAS-PERF-3 (NFR-1 pacing) and QAS-TIME-1 (NFR-3 close within 15 min; the item paired NFR-3 with pacing, the source requirements pair it with timeliness) and a § 7.4 sentence |
| Apply note | No verbatim edit (VAGUE): QAS rows for NFR-1 / NFR-3 must be composed. |

### P13

| Field | Value |
|---|---|
| Kind | factual-sweep |
| Target | `docs/infrastructure.md` (MySQL row, ~line 28) |
| Edit | Replace "TEST/PROD instances to confirm" with the confirmed TEST and PROD instances (owner: Cris / Infra; no hosts or credentials in the repo). |
| Severity | Low |
| Status | deferred |
| Apply note | Needs Cris's confirmed TEST/PROD instance names (not in the repo). |
