# Validation Report — Reopen step 1 after the close (F-060)

**Verdict: PASS with warnings — ready for `/akili-archive changes/reopen-step-one`.** No FAIL. Six WARN items; none blocks the archive, and each has an owner below.

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/reopen-step-one` |
| Validated tree | `origin/main` 376ead6c (PR #24, merged 2026-12-16 13:13 UTC), detached worktree |
| Validator | Claude Opus 5.5, leader session. The Implementer and Reviewer were `akili-*` sub-agents on the same model family, so author ≠ auditor holds only at the agent level (WARN W-6) |
| Date | 2026-12-16 |
| Inputs | `proposal.md`, `requirements.md`, `design.md`, `tasks.md`, `execution.md`, `judgment.md`. There is no `test-report.md`: coverage is read from `execution.md` and from this run |

## 2. Summary

| Area | Result |
|---|---|
| Tasks | T-2 … T-12 PASS · G-2 PASS (with gaps) · G-1 WARN (4 Low answers still owed) |
| Files | PASS — every file in the design tree is present on `main` |
| Build | PASS — server lint 0 errors, server build, client `ng build` |
| Tests | PASS — server unit 6,222 passed, 6 known Windows failures and 2 environment failures re-run green on Node 26 · e2e 1,897 / 1,897 · client 2,857 / 2,858, 1 skipped |
| Requirements | FR-1 … FR-9 PASS · NFR-1 … NFR-7 PASS or WARN |
| PROD smoke | PASS — `api.qa.cgiar.org` health 200. The reopen routes answer 401 without a token, where an unknown route answers 404. With Santi's session, the step-1 drawer of *December testing batch* called `reopen-preview` (200) and showed "Can't be reopened. A science program has already responded…", which is correct under T-12. Read-only: nothing was saved |

## 3. Task Completion

| Task | Status | Evidence |
|---|---|---|
| G-1 | WARN `[~]` | P-14a, P-14b and P-22 are verified on Reporting TEST. Q-2 and N-2 (Reporting), P-15 (Mariagiulia) and P-16 (Cris) are still owed, all Low |
| T-2 … T-8 | PASS | `execution.md`, each with the observed red, the Reviewer PASS and the Leader's re-run |
| T-9 | PASS | Yeck's commits on `feat/cycle-reopen-step-one`, in `main`. `step-reopen-dialog.spec.ts` and `step-drawer.spec.ts` are green. Status corrected from `[ ]` to `[x]` in this validation |
| T-10 | PASS | Server part in `execution.md`. Client part in c84abe65 with `review.mapper.round-one-reporting-change.spec.ts`. Status corrected from `[~]` to `[x]` |
| T-11, T-12 | PASS | `execution.md` (reviews 19 and 17 PASS) |
| G-2 | PASS with gaps | Walked on qatest on 2026-12-15: a refused case; a reopen with step 2 in progress (timeline 55); the re-lock round trip on Reporting TEST (timeline 59, result 10197). Status corrected to `[x]`. Gaps are in W-3 |

## 4. File Existence

PASS. Checked on `origin/main`:

- **Server:** `step-reopen-rules`, `step-reopen.service`, `step-reopen.store`, `step-reopen.controller`, `dto/reopen-step-one.dto`, `relock.service`, `relock.store`, with their specs, and `test/step-reopen.e2e-spec.ts`.
- **Schema:** `assessment-relocks.ts`, `timeline-reopens.ts`.
- **Migration:** `drizzle/0029_reopen_step_one.sql`, its rollback and its snapshot. 0029 is the last of the 28 journal entries. There is no `0022_reopen_step_one` on `main`, as intended.
- **Client:** `step-reopen-dialog.ts`, `.html`, `.spec.ts`, `step-reopen.logic.ts`, `step-reopen-skeleton.ts`.

## 5. Build Integrity

| Command (Node 26.13.1) | Result |
|---|---|
| `server: pnpm lint` | exit 0 · 1 old warning (`schema.spec.ts:4051`) |
| `server: tsc --noEmit` | 55 errors, all in `*.spec.ts` or `test/**`, none in reopen files. The same count was recorded at the 0029 regeneration (staging 56). Not a gate: vitest does not type-check. WARN W-5 |
| `server: vitest run` | 6,222 passed / 8 failed / 15 skipped. Six are the known Windows baseline: `ai-contract` 1 and `no-qa-tokens` 5. Two are environment-only, because the first run picked up Node 20 from PATH: `schema.spec.ts` 0019 backfill needs `node:sqlite`, and `qa-status.spec.ts` timed out. Re-run on Node 26: those files plus every reopen, relock and release spec, 659 passed / 0 failed |
| `server: vitest run --config vitest.config.e2e.ts` | 65 files, 1,897 passed |
| `client: ng build` | OK |
| `client: ng test --watch=false` | 175 files, 2,857 passed, 1 skipped |

## 6. Requirement Coverage

The scenario and clause owners are the `tasks.md` § Coverage table. Every row maps to a task above that has a recorded red and a Reviewer PASS.

| Req | Result | Evidence |
|---|---|---|
| FR-1 | PASS | T-3 and T-12 rules matrix (step states × program response × round 2), T-8 and T-12 e2e (403 per role, every 409 code, `BEFORE_TODAY`, PATCH still `LOCKED`). qatest: refused and allowed cases. PROD: refusal shown |
| FR-2 | PASS | T-4 counts recomputed under the lock; the T-8 preview e2e; T-9 dialog spec. qatest preview "1 back, 1 re-lock, 0 cancelled" |
| FR-3 | PASS | T-4 fixture with every kind of end; T-11 moved-early exclusion. qatest: 9130 and 9604 back, 9637 and 9787 kept Quality Assessed |
| FR-4 | PASS | T-4 cancellation; T-5 in-flight acknowledgement by outcome |
| FR-5 | PASS | T-6 fake feed (taken, not_taken final, 5xx, timeout). **End to end on Reporting TEST:** 10197 re-locked, and prtest showed "Under QA review" again |
| FR-6 | PASS | T-6 field-change check with a retry that calls no intake; T-10 server and client |
| FR-7 | PASS | T-7 walk stop, guarded marker, reopen → close → reopen → close. qatest: the second close ended the results once |
| FR-8 | PASS | T-4 and T-6 counts and settled counts; T-8 `latest` and the log-privacy spy. qatest summary "1 locked again · 0 not locked again" |
| FR-9 | PASS | T-4 rollback after 50 results; T-5 and T-7 races. The MySQL suites skip locally (no local DB); the MySQL behaviour was observed on qatest |
| NFR-1, 3, 4, 5, 7 | PASS | Unit and e2e evidence as above |
| NFR-2 | WARN | The re-lock was answered in about 1 minute on qatest. The 5-second save was not measured at 2,000 results |
| NFR-6 | WARN | The 0029 SQL is safe to run twice (spec plus catalog simulation). The real DDL path first ran on PROD; PROD answers correctly. The down script was never tried on a copy |

AI Agent: no, so there is no eval gate.

## 7. Linting & Code Quality

The architecture follows design § 7:

- the controller is Admin-only at class level (`@RequirePermission(Permission.ADMIN_ACCESS)`);
- the re-lock dispatch runs inside the release sweeper (`release-sweeper.ts:110`);
- the store stays out of Yeck's `assessment.store.ts`.

**Advisory (4R, carried forward from `execution.md`, not spec violations):**

- **RISK:** any later `MODIFY` of `assessment_audit_events.action` must keep `'reopen'`.
- **RELIABILITY:** the close-walk re-read uses a second pool connection (T-7 advisory 3). There is no `(status, lease_until)` index on `assessment_relocks`; this is fine at ≤ 2,000 rows.
- **READABILITY:** the NFR-5 line reads `marker: existing` where it should read `not_reached` when a reopen commits mid-walk (T-7 advisory 2).
- **RESILIENCE:** a crash-window idempotency replay is not tested (T-8 advisory 2).

## 8. Design Conformance

- PASS for intent, scope and non-goals (`proposal.md`). The T-12 pivot is recorded in requirements, design and tasks.
- **Fixed in this validation:** `design.md` P-26 said no comment of the timeline is shown after a reopen. Santi had accepted the exception for moved-early results on 2026-12-15, and only `requirements.md` FR-3 carried it. P-26 now states it.
  - Forward sweep: "no comment of the timeline is shown" appears only in P-26.
  - Backward sweep: § 6 and § 7 cite P-26 for the lock order, not for visibility.
- The design-route UI review (impeccable-bridge) was not run for this validation, and no detector evidence was recorded at T-9. The dialog uses spartan and Tailwind tokens, and Yeck walked it on qatest. WARN W-4.

## 9. Test Evidence Summary

There is no `test-report.md`. Evidence:

- every task's observed red and the Leader's non-author re-runs (`execution.md`);
- the full re-run on `main` in this validation (§ 5);
- the human walks on qatest and Reporting TEST (G-2);
- the read-only PROD smoke (§ 2).

## 10. Agent Guide / Constitution Impact

`execution.md` has no `## Constitution Impact` section. New public surfaces are the three reopen routes and two tables, inside the existing `assessment` module. For `/akili-archive`: add the routes and tables to the TRD and to any assessment module guide.

## 11. Remediation

| # | Level | Item | Owner |
|---|---|---|---|
| W-1 | WARN | G-1 answers still owed: Q-2 and N-2 (Reporting), P-15 (MG), P-16 (Cris). Santi also owes MG the note that T-12 supersedes her Q-5 answer. If an answer contradicts the design, it becomes a new change spec | Santi |
| W-2 | WARN | `tasks.md` statuses for T-9, T-10 and G-2 were stale | **Fixed** in this validation |
| W-3 | WARN | Not recorded in G-2: the down script tried on a copy; the reviewer log checks (one close row per close, no `marker_failed`); `settledCounts` from `reopens/latest` | Santi (optional) or accepted |
| W-4 | WARN | No 360 px or dark-mode check and no design detector run recorded for the reopen dialog | Yeck, a quick check in PROD or qatest |
| W-5 | WARN | 55 pre-existing type errors in spec and test files (outside this spec) | Team backlog |
| W-6 | WARN | The audit ran on the same model family as the implementation | Accepted |
| — | Advisory | The § 7 items | Future specs |

## 12. Archive Readiness Recommendation

**Ready.** Every task is done, no FAIL remains, the WARN items have owners or are accepted, the feature is in production, and the PROD smoke is correct. Next step:

```text
/akili-archive changes/reopen-step-one
```
