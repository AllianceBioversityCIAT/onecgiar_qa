# Validation Report — Shared round-1 assessment

**Verdict: PASS with WARN.** All 13 code tasks are closed with a Reviewer PASS. Every FR-1 … FR-13 scenario has code and test evidence. No requirement clause is unmet. The warnings are new test-only type errors, design text that drifted from the code, stale counts across the spec documents, and pending guide updates. Archiving must wait for G-1 (human MySQL and qatest checks), which is still open.

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/round-one-shared-assessment` |
| Branch / commit | `feat/round-one-shared-assessment` at `b3fb5f1` (merge base `origin/staging` `dba9f8b`) |
| Date | 2026-12-10 |
| Auditor | Independent T3 Auditor (`/akili-validate`), Claude Code `opus`. It did not write or orchestrate the code |
| Inputs read | Root `CLAUDE.md`, `AGENTS.md`, `docs/trd/trd.md` (§ 4, 6, 10–13), `server/AGENTS.md`, `client/CLAUDE.md`, and the whole spec folder (proposal, requirements, design, tasks, execution, test-report, judgment verdict). `docs/prd.md` and `docs/ux-ui/design.md` were only checked for status vocabulary and tokens |
| Re-run here | `tsc --noEmit` on HEAD and on `origin/staging` (scratch worktree, since removed); `npx ng lint` on the client; `git diff` file, LOC and date checks; code reads of the routes, services, migration and UI |
| Reused evidence | The Leader's 2026-12-10 run of server lint, build, unit and e2e, and the client build and test (§ 5). `test-report.md` § 7 matrix |
| Mode | Read-only. This file is the only one written |

## 2. Summary

| Level | Count |
|---|---|
| PASS | 14 |
| WARN | 11 |
| FAIL | 0 |
| BLOCKED | 0 (G-1 is a human gate for archiving, not a validation block) |

**Top warnings**

1. **W-1:** `tsc --noEmit` finds **5 new** type errors, all in test files. HEAD has 34 and the baseline has 29.
2. **W-2:** the `step_close_releases refused=…` log line in design § 7.3 is not implemented, and no spec edit records the gap.
3. **W-3:** the new `error.count` field changes the error envelope, but neither TRD § 6 nor `server/src/common/AGENTS.md` is on the pending list.
4. **W-4:** counts disagree across the documents:
   - "12 tasks" appears in design § 10 and in the tasks.md Document Control and PR strategy;
   - the execution.md Document Control still shows the original budget;
   - the requirements § 8 index undercounts scenarios;
   - the approval dates read 2026-12-10, but the approval commits are from 2026-12-09.
5. **W-6:** FR-7 says "the close never runs again for T's step 1". Design § 7.3 says the marker is **not** a filter, so late memberships are still closed.

## 3. Task Completion

| Task | `tasks.md` | Closing record in `execution.md` | Attempts / reviews | Result |
|---|---|---|---|---|
| T-1 Schema + migration 0019 | `[x]` | PASS (attempt 2, amendment) · Leader re-run VERIFIED | 2 lens + 1 | PASS |
| T-2 End core, system actor | `[x]` | PASS (attempt 1) · VERIFIED | 1 | PASS |
| T-3 Sign-off, no R1 auto-end, reviewer upsert | `[x]` | PASS (attempt 2) after a production FAIL · VERIFIED | 3 | PASS |
| T-4 Read side, statuses | `[x]` | PASS (attempt 1) · VERIFIED | 2 lens | PASS |
| T-5 Step-1 close timer | `[x]` | PASS + amendment (`_it` guard) · VERIFIED | 2 lens + 1 | PASS |
| T-6 Release pacing, stop | `[x]` | PASS (attempt 2) after a FAIL · VERIFIED | 2 | PASS |
| T-7 Admin finish after close, Release as is | `[x]` | PASS (attempt 1) · VERIFIED | 2 lens | PASS |
| T-8 Round-2 guard + carry | `[x]` | PASS (attempt 2) after a FAIL · VERIFIED | 2 | PASS |
| T-9 Lead scope + tags (+ escalation amendment) | `[x]` | PASS + amendment · VERIFIED | 2 | PASS |
| T-10 Reminder email | `[x]` | PASS (attempt 2) after a FAIL · VERIFIED | 2 | PASS |
| T-11 Client models, Results, Overview | `[x]` | PASS (attempt 2) after a FAIL · VERIFIED | 2 | PASS |
| T-12 Client Review | `[x]` | PASS (attempt 1) · VERIFIED | 1 | PASS |
| T-13 Results "Release as is" row action | `[x]` | PASS (attempt 2) after a FAIL · VERIFIED | 2 | PASS |
| **G-1** Human checks (MySQL `_it`, qatest walk, UI) | `[ ]` | Open — owner Santi | — | Noted, not failed |

No HALT, FATAL_FAIL, REVIEW_WAIVED or REVIEW_SKIPPED appears in the log. Each red run is quoted.

## 4. File Existence

`git diff --name-status origin/staging...HEAD`: 161 files, of which 31 are added. Design § 4 tree compared with the branch:

| Design § 4 entry | Present |
|---|---|
| `drizzle/0019_round_one_shared_assessment.sql`, `rollback/…down.sql`, snapshot, journal (idx 19, `when` 1796836157029 > 1796667429621) | ✅ |
| Schema `assessment-reviewers.ts`, `timeline-step-jobs.ts` (new); `result-assessments.ts`, `assessment-audit-events.ts`, `timeline-results.ts` | ✅ |
| `assessment.service.ts`, `assessment.store.ts`, `release-sweeper.ts`, `assessment-rules.ts`, `release.service.ts`, `qa-status.ts`, `round-two-rules.ts`, `assessment.controller.ts`, worklist store, service and models | ✅ |
| `step-close.service.ts`, `step-close.store.ts`, `step-close-sweeper.ts`, `step-close-reminder.ts` (new) | ✅ |
| `ingestion/load-rules.ts`, `loads.unit-of-work.ts`; `notifications.module.ts`; `config/step-close.config.ts`, `env.validation.ts`, `.env.example` | ✅ |
| Client `assessment.models.ts`, `assessment-api.ts`, `review/`, `results/`, `overview/` | ✅ |
| `dto/worklist.query.ts` (named in design § 4 / § 7.6) | Unchanged on purpose: its `@IsIn(QA_STATUSES)` picks up `not_finished` by itself |

**Extra files, all named in a task scope or execution record:**
- **server:** `reviewers-view.ts`, `assessment-view.ts`, `assessment-log.ts`, `release.store.ts`, `releases.controller.ts`, `release.config.ts`, `step-close.it-guard.ts`, `sp-view/*`, `load-runner.ts`, `loads.{controller,errors,service,store}.ts`, `models/load.model.ts`, `notifications/access-email.ts`;
- **common:** `common/{error-codes,http-exception.filter,api-response}.ts`;
- **client:** `acting-role.ts`, `field-state.ts`, `sp-format.ts`;
- **docs:** `docs/infrastructure.md`.

No shared guide (`AGENTS.md`, `CLAUDE.md`, `.agents/`, `docs/trd/trd.md`) was edited, as the shared-file discipline requires. **PASS.**

## 5. Build Integrity

| Check | Result | Source |
|---|---|---|
| Server `pnpm lint && pnpm build` | exit 0 | Leader 2026-12-10 |
| Server unit | `6 failed \| 5067 passed \| 9 skipped`. The 6 are the Windows CRLF baseline (`ai-contract.spec.ts` 1, `no-qa-tokens.spec.ts` 5), recorded before T-1 | Leader; `execution.md` line 15 |
| Server e2e | 52 files, 1559 passed | Leader; test-report § 5 |
| Client `npx ng build` / `ng test` | exit 0 / 113 files, 1576 passed \| 1 skipped | Leader; test-report § 4 |
| Client `npx ng lint` | exit 0, 4 warnings, all in files this spec did not touch (`fields-section.ts`, `review-ai-note.ts`, `ui/menu/qa-menu.ts`, `ui/switch/qa-switch.ts`) | **Re-run here** |
| Server `tsc --noEmit` (not an official gate) | HEAD 34 errors, `origin/staging` 29 → **5 new**, all in test files | **Re-run here** (W-1) |

**`tsc` new vs baseline.** Errors were compared by file and message, with line numbers removed. 24 errors are identical. 5 baseline errors in `load-runner.spec`, `loads.service.spec`, `loads.unit-of-work.spec`, `ingestion-loads.e2e` and `in-memory-loads.ts` only changed text, because the `TimelineResult` type gained `roundOneUnfinishedAt` and `roundOneUnreviewedKeys`. They are pre-existing. The new errors:

| File:line | Error | Cause | Hides a behavior problem? |
|---|---|---|---|
| `server/src/assessment/assessment-validations.service.spec.ts:905` (×2) | TS18047 `'x'` / `'y'` possibly null | T-2 made the audit `actorId` `number \| null`, and a sort comparator subtracts them | No |
| `server/src/assessment/step-close.mysql.spec.ts:513` | TS2345 `number \| null` → `number` | `assessmentMembership.get(audit.assessmentId)` with a nullable id (skip-gated spec) | No |
| `server/test/assessment-releases.e2e-spec.ts:362` | TS2345 missing `batchPauseMs` | A second `ReleaseSweeper` is built with `{ sweepIntervalMs: 0 }`. The sweeper never reads `batchPauseMs`, which only `ReleaseService` uses | No |
| `server/test/ingestion-reporting-state.e2e-spec.ts:33` | TS2322 | The `TimelineResult` fixture lacks the two new nullable columns | No |

The other spec-touched files with `tsc` errors (`sp-view.e2e-spec.ts` ×6, `in-memory-assessment.ts`, `release.service.spec.ts`, `release.store.spec.ts`, `loads.unit-of-work.spec.ts`, …) already fail the same way on `origin/staging`.

## 6. Requirement Coverage

Each clause was traced to code and to a test. Primary test evidence is `test-report.md` § 7, with code spot-checked here.

| Req | Clause checked (quoted) | Code | Test | Result |
|---|---|---|---|---|
| FR-1 | "BUT it must NOT be refused because A signed off · AND IT MUST still be refused with `step_closed` once step 1 has closed" | A sign-off leaves `status` `pending`, and `lockForWrite`/`writeDecision` are unchanged | J1 "FR-1 …"; `assessment-reviewers.service.spec.ts` | PASS |
| FR-1 | "B cannot withdraw A's comment … BUT it must NOT change A's comment" | Existing author check | `assessment-comments.e2e-spec.ts` (403) | PASS |
| FR-2 | "BUT it must NOT queue a release, end the assessment, or make R's comments visible … AND IT MUST refuse … 409 `ASSESSMENT_CORE_UNCOMMENTED`" | `assessment.service.ts:1199-1240`: every state but `closed` is a sign-off, after the core check | J1; reviewers spec (on hold / upcoming → sign-off) | PASS |
| FR-2 | "Two sign-offs … no 409 `ASSESSMENT_FINISHED`"; "Signing off again … appears once" | `upsertReviewer` on PK (`assessment_id`, `user_id`) | J1; reviewers spec | PASS |
| FR-3 | "R must NOT end … AND IT MUST keep the round-2 automatic end" | `endAfterValidation` is reached only through `round-two-rules.ts:93` | `assessment-ends.e2e`; round-2 pins unchanged | PASS |
| FR-4 | "a write by A after A's own sign-off does not add 'changed later by A'"; a bare sign-off is not a change (amended) | `last_change_at` is not moved by a sign-off; `reviewers-view.ts` | J1; `reviewers-view.spec.ts`; client tester spec | PASS |
| FR-5 | "BUT it must NOT show a reviewer who only opened R · AND IT MUST show no assessor names to the PROGRAM role" | Rows are written only on writes and sign-offs; SP view selects no identity | J1 "[gap]" (opener, quick-comment, GET); `sp-results-page.spec.ts` | PASS |
| FR-5 | Overview-list clause | Dropped 2026-12-10 (Santi) | — | Dropped (see W-5 for leftovers) |
| FR-6 | All four table rows; "recorded as done by the system"; "visible … without assessor identity"; "Complementary batch" | `closeOutcome`/`unreviewedKeys`; `applyEndCore` system arm (`ended_by_system = 1`, NULL actor) | `step-close.service.spec.ts` (32); J1; `assessment-step-close.e2e` | PASS |
| FR-7 | "ends the other 700 · BUT must NOT end any of the 300 again" · "keep their outcome" · "record the close as done" | Per-row conditional end under `FOR UPDATE`; `INSERT IGNORE` marker | "restart after 3 of 8"; J1 second sweep; MySQL two-close proof at G-1 | PASS (wording: W-6) |
| FR-8 | "at most 50 per call … configurable pause · BUT NOT one call per result · AND IT MUST deliver each release exactly once, retrying … with back-off" | Per-send gate, exact gap (`jitter: false`), short claim ends the drain | 2,000-row simulation; fake-timer exact-gap test | PASS |
| FR-9 | Status, filter, Overview count; "offer the actions … to ADMIN only (403 for anyone else)" | `worklist.service.ts:458-463`; `qa-status.ts` | J2; `results-view.spec.ts`; tester spec ×11 | PASS |
| FR-10 | "BUT it must NOT happen without the confirmation step · AND IT MUST refuse a non-Admin with 403, and refuse with 409 `ASSESSMENT_NOT_UNFINISHED` … membership has already ended" | Controller `@RequirePermission(ADMIN_ACCESS)` **and** service `authorization.can(...)` at `assessment.service.ts:945`; `qa-dialog` in Review and Results | `assessment-admin-actions.e2e` (5 roles); J2 race; client specs (dialog before the API call) | PASS |
| FR-10 | "Admin finishes with fields still unreviewed → 409 `ASSESSMENT_FIELDS_UNREVIEWED`, naming those fields" | `assessment.service.ts:1199-1206`; filter forwards `fields` | J2 | PASS |
| FR-11 | "BUT it must NOT change which other results enter round 2 · AND IT MUST keep core-only review for every other round-2 result"; "409 `LOAD_ROUND_ONE_OPEN`, giving the count 2 · BUT must NOT drop · AND IT MUST accept the load once …" | `carried` placed before rule 2; `endCarried` fence; `countOpenRoundOne`; `leadScopeOf` | `load-rules.spec` order pin; J3; `loads.unit-of-work.spec` | PASS (MySQL at G-1) |
| FR-12 | "AND no other field carries the mark" | Kept `round_one_unreviewed_keys`, never recomputed | `assessment-lead-scope.service.spec.ts`; J3; client spec | PASS |
| FR-13 | "BUT it must NOT email an assessor whose covered results all have a sign-off · AND IT MUST send nothing when … `NOTIFICATION_EMAIL_ENABLED=false`, and never send twice" | Claim (`INSERT IGNORE`), then send; Rome-date moment; no cap | `step-close-reminder.spec.ts` (DST, 250 links); J4/J4b; differential test (P-12 settled) | PASS (reminder SQL at G-1) |

| NFR | Evidence | Result |
|---|---|---|
| NFR-1 | 2,000 → 40 calls ≤ 50, paced (unit simulation) | PASS |
| NFR-2 | Fakes, plus the J2 race. Real MySQL concurrency at G-1 | PASS on fakes · MySQL pending (W-11) |
| NFR-3 | 60 s sweep default, Rome-minute due query, un-awaited dispatch | PASS |
| NFR-4 | Round-2 suites unchanged apart from the amended shape-only updates and the one round-1 pin | PASS |
| NFR-5 | `step_close` JSON line (`step-close.service.ts:350-357`), `step_close_reminder`, `assessment_release outcome=paced pause_ms` | PASS (W-2, W-7 on naming and the refusal line) |
| NFR-6 | Additive migration; manual lossy down script with pre-checks; enum is a superset of the superseded 0019 (checked); superseded 0019 does not touch `chk_result_assessments_finished` (checked) | Code PASS · apply/down/re-apply at G-1 |
| NFR-7 | Route guard + service check; e2e it.each over 5 roles | PASS |

## 7. Linting & Code Quality

| Area | Finding | Level |
|---|---|---|
| Architecture | `ingestion` imports nothing from `assessment`. The load guard is one query on shared tables (DD-7) | PASS |
| Architecture | `step-close-reminder.ts:12` imports `EMAIL_COLORS`, `escapeHtml` and `EMAIL_FONT` from `notifications/access-email.ts`, which re-exports them only for this purpose. `server/AGENTS.md` says modules "talk through exported providers, never through each other's internals" | WARN (W-8) |
| API conventions | 3 new codes in `error-codes.ts`. `@ApiErrorResponses` on finish, release-as-is and loads start. OpenAPI e2e pins finish and release-as-is. `LOAD_ROUND_ONE_OPEN` is checked only by the generic catalog test (carried T-8 advisory) | PASS |
| API conventions | New optional `error.count` in the envelope (`api-response.ts`, `http-exception.filter.ts`). TRD § 6 and `server/src/common/AGENTS.md:14` still list `{ status, code, message, fields?, retryAfter? }` | WARN (W-3) |
| Security | ADMIN is checked in both the controller and the service. `X-Acting-Role` is ignored on release-as-is. The SP view shows `not_finished` as Pending and never shows names. Logs carry ids and counts only. The MySQL spec guard allows loopback hosts and `_it` schemas only | PASS |
| Error handling / observability | `step_close` carries per-outcome counts, `failed` and `duration_ms`. Failures log the error class, never its message. The design's `step_close_releases refused=…` line is missing (T-5 "Not Done", never closed) | WARN (W-2) |
| a11y / responsive (code level) | `role="status"` notices; `aria-haspopup="dialog"`; `[loading]` on the Results confirm and on the Review banner button; focus returns to the code link after a Results release; `max-sm:w-full`. Visual checks belong to G-1 | PASS (code level) |

**4R advisory (recorded only, not counted).** These items come from `execution.md` and are still open.

- **RISK**
  - The release-as-is vs step-3 load race is only partly fenced. The `NOT EXISTS` fence cannot see an uncommitted step-1 write. Closing it needs release-as-is to lock the `timeline_results` row (T-8).
  - P-18 is unverified: pacing is per instance, so 2 instances would double the rate. Cris must confirm before PROD.
  - D-2: WAF behavior and an internal `https://` route are open with Infra.
- **RELIABILITY**
  - The `close` marker is not written when nothing is open, when the process crashes before the `INSERT IGNORE`, or on `marker_failed`. Nothing reads it today (T-5).
  - Pacing reads the injected admin clock (T-6).
  - The `applyEndCore` system arm accepts `round: 2` (T-2).
  - In the Review page, `loadStepOne` can briefly show the end copy (T-12).
- **RESILIENCE**
  - With no cap, a very large reminder email may be clipped by Gmail at about 102 KB (T-10).
  - A step 1 shorter than three days sends its reminder on the first sweep, and § 7.4 does not document this (T-10).
  - The `assessedBy` sort uses a correlated subquery per row, which matters on timelines of 2,000+ results (T-4).
- **READABILITY**
  - Rename `core` → `scoped` in `assessedOf` (T-9).
  - The `review-view.html` "Not finished" banner is a `role="status"` live region that holds a button. A plain region with a heading would be cleaner (this audit).

## 8. Design Conformance

| Design section | Implementation | Result |
|---|---|---|
| § 5 Data model | Columns, CHECK predicate, enum order (enum and nullable actor before the backfill), journal `when`, down script | Conforms |
| § 6 API | Routes and fields conform. Release-as-is also returns 409 `ASSESSMENT_NO_FIELD_CONFIG` (never-opened result with no config). This is documented in OpenAPI and execution T-7, but not in the § 6 Errors column | WARN (W-7) |
| § 7.1 Finish | Non-`closed` states are a sign-off (T-3 rework); after the close, `closeOutcome` applies | Conforms |
| § 7.3 Close | Keyset walk, `status = 'pending'`, marker not a filter, un-awaited dispatch. The refusal-count line is missing | WARN (W-2) |
| § 7.5 / § 7.7 | Release as is; carry before rule 2; `endCarried` before the insert; Lead `all` scope; escalation core-only (amended) | Conforms |
| § 7.8 Pacing | Exact gap, per-send gate, `stop()`, short-batch break on the sweeper path | Conforms |
| § 7.9 | The log is named `assessment_release outcome=paced`, not `release_dispatch` (advisory accepted at T-6) | WARN (W-7) |
| § 7.10 | Matches the amendments, but the sentence "The live path and the backfill use the same action list" is no longer true: the live path is 6 writes + sign-off, the backfill is 6 writes + `quick_comment_save` | WARN (W-7) |
| § 8 UI | Copy matches: "Finish your assessment? Other assessors can still add…", "Your assessment is finished.", "Not finished in round 1 — review the remaining fields…", "Release as is?", "Finished by … · changed later by …". Existing tokens only | Conforms |

**Execute-time amendments.** All nine are logged with an owner and date. They are T-1 finisher row, T-3 round-2 pin and quick-comment, T-4 `last_change_at`, NFR-4 shape-only, T-7 Admin reviewer row, T-5 `_it` guard, T-8 carry sentence, T-9 escalation and T-13 added. Each one appears in requirements, design and tasks.

**Cross-document figures**

| Figure | requirements | design | tasks | execution | test-report | Status |
|---|---|---|---|---|---|---|
| Task count | — | § 10 "Tasks \| 12" | DC "12 tasks"; PR strategy "T-11..T-12" (no T-13) | DC "12 tasks"; Summary "13" | "13 tasks" | ❌ W-4 |
| Budget | — | ≈ 18,000 / ≈ 55 | ≈ 18,000 / ≈ 55 | DC ≈ 5,500 / ≈ 24 (original); Summary ≈ 16,080 / 29 | — | ❌ W-4. The diff now has about 18,000 changed code and test lines, so the tripwire was reached after `/akili-test` |
| Scenario index | § 8: FR-6 "Four outcome scenarios" (3 + complementary), FR-10 lists 2 of 3, FR-11 lists 1 of 2 | — | Coverage table complete | — | complete | ❌ W-4 |
| Test counts | — | — | — | e2e 1522 / client 1550 (pre-test) | e2e 1559 (+37) / client 1576 (+26) | ✅ consistent |
| New 409 codes | FR-10 ×2, FR-11 ×1 | § 6 "three" | T-7, T-8 | ✅ | ✅ | ✅ |
| Approval dates | DC "Approved — Santi, 2026-12-10" | same | same | T-1 PASS 2026-12-09 | — | ❌ W-4. The approval commits `13ba5f0` and `d65fd1d` are from 2026-12-09, so the docs show execution starting before approval |
| FR-5 Overview clause dropped | ✅ | ✅ § 8 | ✅ T-11 | ❌ T-11 "Requirements covered: FR-5 (Results meta, Overview row)" (line 290) | ✅ | W-5. `proposal.md` § 4 also still says "in Results, Review and Overview" (line 67) |

**Proposal intent and non-goals still hold.**
- `origin/feat/round-one-second-assessment` is not an ancestor of HEAD, and the branch has no merges.
- No "Further assessment" switch exists.
- Field validations stay shared.
- No cross-author withdraw is allowed.
- Migration numbering: proposal R-2 asked for a number "after 0019". The design reuses tag 0019 with a strictly greater `when` (W-5 / P-9 rationale, recorded).

### Design Review (UI)

| Item | Value |
|---|---|
| Skill source | Impeccable `user-installed (4.11.0)`, through `impeccable-bridge` |
| Engine probe / consent | Never probed or consented in this project; launcher not called (per T-11, T-12 and T-13 completion lines) |
| Detector rows (scan matrix) | **Unevaluated — engine not installed or not probed** |
| Running app | None. No server was started for this audit |
| Code-level checks | Existing tokens only (`--st-editing-*`, `--text-2`, `--surface`); `qa-dialog` reused; native control flow; `[loading]` rule followed on the new action buttons |
| First visit, 360 px, dark mode, focus after a Results release, ⋯ trigger variant | Deferred to the G-1 UI walk (`tasks.md` G-1 step 5) |
| **Design gate** | **WARN** (W-9) |

## 9. Test Evidence Summary

| Suite | Count | Notes |
|---|---|---|
| Server unit | 5,067 passed · 6 baseline failures · 9 skipped (3 MySQL) | About 300 new tests across the 13 tasks; red runs quoted per task |
| Server e2e | 52 files · 1,559 passed | Includes `round-one-shared-assessment.journey.e2e-spec.ts` (37 tests, J1–J4b, 3 stable runs) |
| Client | 113 files · 1,576 passed · 1 skipped | 26 added at `/akili-test` |
| Mutation evidence | Server Tester made 4 mutations, each going red. The client Tester's mutation attempt was blocked by the permission layer | — |
| Not automated | MySQL behavior (locks, CHECK, backfill, reminder SQL, carry fence); browser visuals; real Reporting pacing | Owned by G-1 |

## 10. Agent Guide / Constitution Impact

These pending items for `staging` are recorded in the `execution.md` Summary. They were correctly not applied on this branch.

| Pending item | Recorded | Level |
|---|---|---|
| `akili doctor --agents --fix` (persona drift) | ✅ | WARN pending |
| `server/src/database/AGENTS.md`: 0019, new tables | ✅ | WARN pending |
| `server/src/assessment/AGENTS.md`: Finish, statement counts, `assessedBy`, step-close files, the Lead "Core only" line (`:66`) | ✅ | WARN pending |
| `server/src/config/AGENTS.md`: two env vars, `step-close.config.ts` | ✅ | WARN pending |
| `server/test/AGENTS.md`: `in-memory-step-close.ts` | ✅ | WARN pending |
| `server/src/ingestion/AGENTS.md` and its front-contract § 8 | ✅ | WARN pending |
| `docs/infrastructure.md`: TEST/PROD DB hosts "to confirm" | ✅ | WARN pending |
| **Not recorded:** `server/src/common/AGENTS.md` (envelope `count`), TRD § 6 error shape, TRD § 3 QAS rows for NFR-1 ("QAS-PERF-2 new measure") and NFR-3 ("new"), TRD § 4 / § 7.4 (step-1 close timer and release timing) | ❌ | WARN (W-3, W-10) |
| `server/AGENTS.md` notifications row: `EmailClient` is now exported | ❌ not recorded | WARN (W-10) |

## 11. Remediation

| # | Finding | Action | Suggested owner |
|---|---|---|---|
| 1 | W-1: 5 new test-only `tsc` errors | Type the 5 fixtures and comparators. Optionally add `tsc --noEmit -p tsconfig.json` as a CI or verification gate, because 29 errors predate this spec | Santi (server) |
| 2 | W-2: no `step_close_releases refused=…` line | Either log the dispatch result after the close's un-awaited dispatch, or record a design § 7.3 amendment that the per-release `assessment_release outcome=refused` lines are enough | Santi / Leader |
| 3 | W-3: `error.count` not in TRD § 6 or `common/AGENTS.md` | Add both to the pending list for `/akili-archive` | Leader at archive |
| 4 | W-4: figure drift | Set task count 13 in design § 10 and the tasks.md DC; add T-13 to PR 3 (or say it travels with it); refresh the execution.md DC budget; fix the requirements § 8 scenario counts; correct the approval dates to 2026-12-09, or record why they read 12-10 | Leader (doc-only commit) |
| 5 | W-5: FR-5 Overview leftovers | Fix `execution.md:290` ("Overview row"). Add a dated note in `proposal.md` § 4, or leave the proposal as historical intent and say so | Leader |
| 6 | W-6: FR-7 clause "never runs again" vs the marker not being a filter | Reword FR-7 to "a processed result is never processed again, and the marker is written once" (Correction Closure) | Santi (requirement owner) |
| 7 | W-7: design text drift (§ 6 `ASSESSMENT_NO_FIELD_CONFIG`, § 7.9 log name, § 7.10 "same action list") | Three one-line design edits | Leader |
| 8 | W-8: reminder imports `access-email.ts` internals | Move the email palette and `escapeHtml` to a shared `notifications/email-style.ts`, or expose them through a provider | Santi (server), later |
| 9 | W-9: design gate unevaluated | Run the G-1 UI walk (wording, 360 px, dark mode, focus); optionally probe the Impeccable engine with consent | Santi at G-1 |
| 10 | W-10: unrecorded constitution items | Add the `server/AGENTS.md` notifications row and the TRD rows to the pending list | Leader at archive |
| 11 | W-11: G-1 open | Run every MySQL check on a local `_it` schema (0019 apply → down → re-apply, plus over the superseded 0019; finisher `NOT EXISTS`; step-close spec; reminder SQL; `countOpenRoundOne`, `findMemberships`, `endCarried`). Then the qatest walk, merging to `dev` together with the client. Also resolve P-18 (Cris) and D-2 (Infra) before PROD | Santi · Yeck (dev merge) · Cris |

## 12. Archive Readiness Recommendation

**Not ready to archive yet.** The code and automated evidence pass. `/akili-archive` must wait for:

1. **G-1 closed** by Santi. That needs the MySQL `_it` run, the qatest walk after the superseded branch leaves `dev` (proposal R-3, with Yeck), and the UI walk.
2. The doc-only fixes for remediation 4–7 (recommended, quick).
3. Remediation 1 and 2, or recorded decisions to accept them.

After that, archive on `staging` with the pending guide and TRD items of § 10, including the three this audit added.

## 13. Remediation closure (2026-12-10, after the report)

Santi chose "fix all I can now". Status of each finding after the fixes (Leader re-run on `server/` and the spec folder; T-14 reviewed by an independent Reviewer, PASS):

| Finding | Status | Evidence |
|---|---|---|
| W-1 5 new test-only `tsc` errors | **Resolved** | T-14: `tsc --noEmit` 34 → 29 (= `origin/staging`), no assertion changed |
| W-2 `step_close_releases refused=…` line | **Resolved** | T-14: line logged when the un-awaited dispatch settles; test fails if `refused=` is dropped |
| W-3 `error.count` not in TRD / `common/AGENTS.md` | **Recorded** for `staging` | `execution.md` → "Pending items for staging (consolidated …)" |
| W-4 figure drift | **Resolved** | 14 tasks and the ≈ 18,000 / ≈ 55 budget everywhere; approval dates 2026-12-09 per commits; requirements § 8 counts (commit `331a333`) |
| W-5 FR-5 Overview leftovers | **Resolved** | dated note in `proposal.md`; `execution.md` history kept with a pointer note |
| W-6 FR-7 wording | **Resolved** | FR-7 worded per result, marker written once; closure sweep fixed 3 design copies |
| W-7 design text drift | **Resolved** | § 6 `ASSESSMENT_NO_FIELD_CONFIG`, § 7.9 log names, § 7.10 action list |
| W-8 reminder imports notification internals | **Resolved** | T-14: shared `notifications/email-style.ts`; `assessment` imports nothing from `access-email.ts` |
| W-9 design gate unevaluated | **Open — G-1** | UI walk (wording, 360 px, dark mode, focus) |
| W-10 unrecorded constitution items | **Recorded** for `staging` | consolidated pending list |
| W-11 G-1 open (MySQL, qatest, P-18, D-2) | **Open — G-1** | owner Santi; Yeck for the dev merge; Cris/Infra for P-18, D-2 |

**Updated recommendation:** PASS with WARN — no FAIL; W-9 and W-11 remain and both close at G-1. **Do not archive until G-1 is recorded in `execution.md`;** then run `/akili-archive changes/round-one-shared-assessment`.

**Update (2026-12-10, Santi):** no local `_it` database is allowed by the organization; G-1's MySQL checks move to the qatest deploy (0019 over the superseded 0019) plus read-only data checks and the qatest walk. The 0019 down → re-apply and the automated concurrent-close spec are **accepted risks, not run** (W-11 narrowed accordingly).
