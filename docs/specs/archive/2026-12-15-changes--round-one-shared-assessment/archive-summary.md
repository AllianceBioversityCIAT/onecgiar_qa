# Archive Summary — Shared round-1 assessment

## 1. Document Control

| Field | Value |
|---|---|
| Spec | Shared round-1 assessment (`FR-1` … `FR-13`, `NFR-1` … `NFR-5`) |
| Branch | `feat/round-one-shared-assessment` (from `origin/staging` `dba9f8b`) |
| On dev | `042dd12a` (Yeck, 2026-12-10; Jenkins dev build 143 applied 0019 on TEST) |
| In production | yes — every SPEC-tagged commit is in `main` (verified by the Leader, 2026-12-15) |
| Supersedes | `feat/round-one-second-assessment` (removed from `dev`, `b543aa89`) |
| Archived by | Leader session, `/akili-archive` (batch archive on `docs/archive-done-specs-2026-12-15`) |

## 2. Original Spec Path

`docs/specs/changes/round-one-shared-assessment/`

## 3. Archive Date

2026-12-15

## 4. Final Status

**Delivered to production.** All 14 tasks and G-1 are `[x]`. `test-report.md` is PASS with no `PRODUCT_BUG`. `validation-report.md` is **PASS with 11 WARN, 0 FAIL**: 7 WARNs resolved (T-14 and doc fixes), 2 recorded as pending items, and W-9 / W-11 closed by G-1 on 2026-12-10.

## 5. Requirements Delivered

| Req | What | Evidence |
|---|---|---|
| FR-1..FR-4 | Shared review: Finish is a per-reviewer sign-off; no round-1 auto-end; "changed later by" notice | T-3, T-4; journey e2e J1; G-1 walk (9121, 9128) |
| FR-5 | "Assessed by A, B" in the Results row and Review sidebar (Overview clause dropped, 2026-12-10) | T-4, T-11; G-1 walk |
| FR-6, FR-7 | Step-1 close timer: Returned / Quality Assessed / Not finished, idempotent | T-5; G-1 walk + SQL C1–C5 + logs (timeline 56) |
| FR-8 | Paced releases (50 per call, configurable pause, no jitter) | T-6; unit + 2,000-row simulation (not seen in qatest logs) |
| FR-9, FR-10 | Not-finished status; Admin finish after close and *Release as is* | T-7, T-12, T-13; G-1 walk (9092, 9125) |
| FR-11 | Round-2 load guard (`LOAD_ROUND_ONE_OPEN`) and carry of not-finished results | T-8; G-1 walk + SQL D1–D3 |
| FR-12 | Lead full scope on carried results, "Not reviewed in round 1" tag, core-only escalation | T-9; G-1 walk (9120) |
| FR-13 | Reminder email 3 days before step 1 closes | T-10; unit (delivery not seen on qatest) |
| NFR-1..NFR-5 | Statement counts, no double end / release, logs | suites; MySQL checks at G-1 |

## 6. Files Changed Summary

| Area | Files |
|---|---|
| Migration | `server/drizzle/0019_round_one_shared_assessment.sql` (`assessment_reviewers`, `timeline_step_jobs`, `ended_by_system`, `round_one_unfinished_at`, `round_one_unreviewed_keys`, finisher backfill) |
| Assessment | `assessment.service.ts` (`finishAt`, `releaseAsIs`), `step-close.{service,store}.ts`, `step-close-reminder.ts`, `release.service.ts`, `reviewers-view.ts`, `qa-status.ts`, `worklist.service.ts` |
| Config | `step-close.config.ts` (`STEP_CLOSE_SWEEP_INTERVAL_MS`, `RELEASE_BATCH_PAUSE_MS`) |
| Ingestion | `load-rules.ts`, `loads.{store,unit-of-work}.ts` (`carried`, `LOAD_ROUND_ONE_OPEN`) |
| Notifications | `notifications/email-style.ts` (shared email style, T-14) |
| Client | Results (Assessed by, *Release as is* row action), Overview counts, Review (sign-off notice, Admin banner, Lead tags) |
| Tests | journey e2e (37 tests), ≈ 300 unit tests, client specs; `support/in-memory-step-close.ts` |

≈ 16,080 LOC; budget re-baselined three times by Santi (5,500 → 9,000 → 15,000 → 18,000).

## 7. Test Evidence Summary

| Gate | Result |
|---|---|
| server unit | 5067 passed; 6 Windows-only baseline failures |
| server e2e | 52 files, 1559 passed (journey file stable 3 runs) |
| client | 113 files, 1576 passed, 1 skipped |
| G-1 qatest walk + SQL on TEST + server logs | PASS (2026-12-10); step 4 closed with a note |

## 8. Validation Summary

`validation-report.md`: **PASS with 11 WARN, 0 FAIL**, 14 PASS rows. No HALT, Pivot, FATAL_FAIL, `REVIEW_WAIVED` or `REVIEW_SKIPPED`. No shared guide was edited on the branch.

## 9. Accepted Warnings Or Follow-Ups

| # | Item | Owner |
|---|---|---|
| 1 | Reminder delivery and the `assessment_release outcome=paced` line rest on the automated suites only | accepted at G-1 (Santi) |
| 2 | TEST email send `failed` on timeline 54 (~13:12Z, 2026-12-10); check TEST/PROD email sending | Cris |
| 3 | Minor UI findings 1–4: signer's own header "Pending" after sign-off; Admin Finish confirm text when the server refuses; Lead comment label mismatch; "Not finished" mark visible to Lead and assessors | follow-up tickets |
| 4 | Minor finding 5: a batch created < 3 days before its close may send no reminder | product decision |
| 5 | Guides, TRD, `docs/infrastructure.md` and persona drift not synced (W-3, W-10) | pending items in `docs/specs/kaizen/changes--round-one-shared-assessment.md` (apply on `staging`) |

## 10. Historical Notes

- This spec replaced `feat/round-one-second-assessment`; 0019 was applied on TEST over the superseded 0019.
- Execute-time decisions by Santi (2026-12-09/10): finisher backfill row (T-1), a bare sign-off is not a change (FR-4), escalation stays core-only (T-9), T-13 added, FR-5 Overview clause dropped, T-14 added after validation.
- Approval mode switched to pre-approved during T-5; T-11 (client) ran in parallel with the server chain.

## 11. Diagrams

The spec has no `diagrams/` folder and fills no baseline diagram slot. Nothing is stale.
