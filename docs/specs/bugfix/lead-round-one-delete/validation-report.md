# Validation Report — Lead deletes other assessors' comments in round 1

> **Verdict: WARN → archive-ready.** Remediation items 1–6 were fixed on 2026-12-02 (§ 11). Item 7 (CI/Linux) and item 8 (advisory) remain open. The behavior matches the spec. Every FR, NFR and gate clause is owned by a task and has code and test evidence. There is no FAIL. The WARNs are documentation and evidence gaps, not behavior defects.

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/bugfix/lead-round-one-delete` |
| Branch / commits | `fix/lead-assessor-round-one` · `f132b66` (T-0), `df23435` (T-1), `adb90de` (T-2), `e6198e0` (T-3), on `0043749` |
| Date | 2026-12-02 |
| Validated by | T3 Auditor (opus Reviewer wrapper, independent of the sonnet Implementers) for the coverage, design and quality audit; Leader session (Opus 5.5) for build integrity |
| Inputs | `proposal.md`, `requirements.md`, `design.md`, `tasks.md`, `execution.md`, the code and tests at `HEAD`. No `test-report.md`: `/akili-test` was not run; the test evidence comes from `execution.md` and the test files |
| Deliverable / AI Agent | software / no (no eval gate) |

## 2. Summary

| Area | Result |
|---|---|
| Task completion | 2 PASS · 2 WARN |
| File existence | PASS (1 WARN: a file missing from the design tree) |
| Build integrity | PASS (1 pre-existing WARN) |
| Requirement coverage | PASS on every clause; 3 WARN on evidence depth |
| Quality & security | PASS; 2 WARN on route and contract wording |
| Design conformance | PASS; 3 WARN on cross-document figures and decisions |
| Constitution impact | WARN: no Constitution Impact block for the F-036 surface |
| **Remediation items** | **7 (1 Medium, 6 Low) + 1 advisory** |

## 3. Task Completion

| Task | Result | Evidence / gap |
|---|---|---|
| T-0 Port F-036 server part | WARN | P-13 re-run, red run, the 18 files, both diffs empty against `HEAD`, Reviewer PASS (`execution.md` § T-0). Done-when says "full server suite green", but 6 Windows checkout failures remain. They are accepted and recorded, and CI/Linux confirmation is still owed |
| T-1 `leadsType` | PASS | Stub red run, falsifiers 1–2 red, Reviewer PASS on attempt 2 |
| T-2 Round-1 delete | WARN | Falsifiers (a)–(d), two Reviewer PASS verdicts on attempt 3. The red-run text was re-captured under falsifier (a), not taken from the original base-code run. The `ingestion-ai-jobs` e2e is flaky under full load |
| T-3 `canDeleteComments` | PASS | Red run, falsifiers, Reviewer PASS; the false Falsifier 3 claim was corrected in `tasks.md` |

## 4. File Existence

| Item | Result | Evidence |
|---|---|---|
| T-0 block (18 files) | PASS | `git diff --stat 0dc7415 f132b66 -- server` empty |
| T-1…T-3 files (`scope.ts`, `assessment.service.ts`, `models/assessment.model.ts`, `assessment.controller.ts`, `AGENTS.md`, tests, both front contracts) | PASS | All present at `HEAD` |
| `server/test/assessment-round-two-delete.e2e-spec.ts` | WARN | Changed under FR-4 as amended and listed in `tasks.md` T-2, but missing from the `design.md` § 4 tree |
| No client file | PASS | `git diff --name-only origin/staging HEAD -- client` empty |

## 5. Build Integrity

| Command (`server/`) | Result |
|---|---|
| `pnpm lint` (oxlint) | PASS, clean |
| `pnpm build` (nest build) | PASS |
| `pnpm test` (unit) | PASS with known noise: `6 failed \| 4553 passed \| 6 skipped`. The 6 are Windows checkout artifacts (`no-qa-tokens` ×5 for path separators, `ai-contract` ×1 for the checkout hash), unchanged from `0043749` |
| `pnpm test:e2e` | PASS: `49 files / 1421 passed`. `ingestion-ai-jobs` failed once under full load, then passed alone 3/3 and in a full rerun |
| `tsc --noEmit -p tsconfig.json` | WARN, pre-existing: 28 errors, all in test files this spec never touched (e.g. `token-verifier.service.spec.ts`, `test/sp-view.e2e-spec.ts`); 0 errors in the spec's files. The repo has no `typecheck` script, and `nest build` does not compile specs |
| Environment boot smoke | Not run: the spec's behavior is fully covered by the e2e suite, which needs no database |

`pnpm` runs as `npx --no-install pnpm` (not on PATH); Node v26 locally, against 22.x in the infra contract.

## 6. Requirement Coverage

| Clause | Result | Code | Test |
|---|---|---|---|
| FR-1 "200 with `deletedAt` and `deletedBy` = the Lead" | PASS | `assessment.service.ts:2453-2478` | e2e "FR-1 Delete: the Lead of the type deletes it…"; `assessment-delete.service.spec.ts:750` |
| FR-1 "AND C leaves R's thread, counts and the program view" | PASS / WARN | Readers unchanged (P-4) | Thread checked in e2e; program view and counts checked through the real round-1 end path. The reviewer-side worklist counters rest on existing store tests, with no round-1 test |
| FR-1 "AND IT MUST record … `LEAD_ASSESSOR` … audit row" | PASS | `:2579-2596` | e2e `actor_role` + one `comment_delete` row |
| FR-1 "BUT … NOT change any field validation, nor end the assessment" | PASS | `:2532-2534`, `:2598` | e2e status still `pending`; core-field case |
| FR-1 Refusals: own / withdrawn / deleted / answered → 409 | PASS | `:2520-2529` | e2e, one case each |
| FR-1 Refusals: not pending → 409 `ASSESSMENT_FINISHED` | PASS | `:2484` | e2e; T-3 rows 3–4 |
| FR-1 Refusals: step 1 not in progress → 409 `ASSESSMENT_STEP_CLOSED` | PASS / WARN | `resolveWrite` | Only "step closed" is tested; "step upcoming" is not |
| FR-1 Refusals: type not led → 404, same body | PASS | `scope.ts:249-258`; callback `:2456` | e2e "a Lead of another result type" (step open and closed); unit; T-1 case 2 |
| FR-1 "AND IT MUST keep the 404 for a plain Assessor" | PASS | callback | e2e step open and closed; unit |
| FR-2 Admin acting `ASSESSOR` → 200, event `ASSESSOR` | PASS | `:2580-2581` | e2e (step closed) |
| FR-2 "BUT … without the header keeps today's 403" | PASS | `writeDecision` | e2e; T-3 row 8a |
| FR-3 flag true (round 1 and round 2) | PASS | `:2975-2980` | T-3 rows 1, 6, 8b, 9 |
| FR-3 "false in every other case" | PASS | — | T-3 rows 2, 3, 4, 5, 7a, 7b, 8a |
| FR-3 "BUT … never true where the route would refuse every comment" | PASS | — | Every row also calls the route on the same fixture |
| FR-4 as amended 2026-12-02 | PASS | Round-2 production branch unchanged | Only the 3 round-1-fixture cases changed; the rest are unchanged and green |
| FR-5 (all clauses) | PASS | Yeck's port | `scope-lead-assessor.spec.ts` (ported) |
| NFR-1 Scope 404 | PASS | Callback runs before the step check | e2e plain Assessor and Lead of another type, step open and closed |
| NFR-2 Concurrency | WARN | Same conditional `UPDATE` as round 2 (`:2527`, P-4) | Only a sequential second delete is tested (stopped by the pre-check at `:2522`). No round-1 race test (concurrent delete or a racing program answer); this relies on the shared round-2 path |
| Defect-class gate table | PASS | — | build, unit + e2e, row table, `actor_role`, diff checks; "front reads the flag" is an accepted risk |

## 7. Linting & Code Quality

| Item | Result | Evidence |
|---|---|---|
| NFR-1: no step state reaches a non-Lead | PASS | Callback `:2453-2458` runs before `writeDecision` |
| Admin paths | PASS | 403 without the header; 200 when acting; with grants and no header, deletes as a Lead (design § 7.2) |
| Error codes | PASS | Match design § 6 |
| Logging (§ 7.4) | PASS | `loggedWrite` action `delete` (`:2428`); trace fields (`:2479-2481`) |
| English | PASS | Code and docs in English (`execution.md` quotes Santi's decisions in his own words) |
| Route description, `assessment.controller.ts:342` | WARN | "409 `ASSESSMENT_STEP_CLOSED` otherwise, and the history names LEAD_ASSESSOR" is wrong for a round-1 assessment that is not pending (`FINISHED`) and for an acting Admin (`ASSESSOR`) |
| `front-contract.md` § 6.3b, line 314 | WARN | "marked as written by an Admin": no such marker found in `insertCommentEvent` (`:2574-2587`) |

**4R advisory (not gating), carried from `execution.md`:**
- T-1: an Admin acting as `LEAD_ASSESSOR` gets `leadsType` false (as designed); no case covers `programs.mode === 'in'`; the type/program check is a copy of `rowCovers`.
- T-2: the e2e SP reader is the in-memory fake (Drizzle `deleted_at IS NULL` is covered by `sp-view.store.spec.ts:54`); an Admin without the header who holds only Assessor grants gets 409 before 404 on a closed step (no leak, order not pinned); the "Lead of another type" fixtures are written twice; falsifier (d) cannot fire in round 1; `ingestion-ai-jobs` is flaky.
- T-3: the view and the route read the role through different paths (no shared helper); an Admin without the header who holds Lead grants gets the flag `false` but can delete through the route (a false negative that FR-3 allows).

## 8. Design Conformance

| Item | Result | Evidence |
|---|---|---|
| § 6, § 7.1–7.4, § 9, DD-1…DD-6 | PASS | Checks 1–11 run in order; `leadsType` does not use `rowCovers`; DD-3 skips at `:2532`, `:2598` |
| Drift recorded | PASS | The FR-4 amendment (Santi) and the T-3 Falsifier correction are both in `execution.md` |
| Figure: "12 tests" for the new e2e (`execution.md` T-2) | WARN | The file now has 14; no final count is recorded |
| Figure: T-3 commit "this commit" (`execution.md` § 3) | WARN | Should read `e6198e0` |
| Figures: unit / e2e / LOC / review rounds | PASS | Consistent across entries; the overrun was escalated and accepted |
| Proposal alignment | WARN | Proposal success criterion (`proposal.md:134`): the flag is "true only for a Lead". FR-3 also makes it true for an acting Admin (OQ-2) and in round 2 (OQ-3). `requirements.md:17` still says OQ-3 is "to confirm with Yeck"; `proposal.md:35` says "agreed with Yeck" |

## 9. Test Evidence Summary

| Suite | New / changed | State |
|---|---|---|
| `scope-lead-assessor.spec.ts` | Yeck's (T-0) + `describe('leadsType')` (6 cases) | Green |
| `assessment-delete.service.spec.ts` | Round-1 describe + FR-4 fixture fixes | Green |
| `assessment.service.spec.ts` | 9-row flag-vs-route table (11 cases) + header `toEqual` | Green |
| `test/assessment-round-one-delete.e2e-spec.ts` | New, 14 tests (regression, refusal matrix, program view) | Green |
| `test/assessment-round-two-delete.e2e-spec.ts` | One FR-4 fixture | Green |
| `test/assessment-view.e2e-spec.ts` | Header `toEqual` | Green |

Every red run and falsifier is quoted in `execution.md`.

## 10. Agent Guide / Constitution Impact

| Item | Result | Evidence |
|---|---|---|
| `canDeleteComments` (public response field) | PASS | OpenAPI, `server/src/assessment/AGENTS.md:72`, both front contracts |
| F-036 surface (the Lead works step 1 through `roleCovers`/`IMPLIED_ROLES`; the worklist `step` meaning and the new `roleSteps`) | WARN | Not mentioned in any module guide or front contract; `execution.md` has no `## Constitution Impact` block. A pending item for `/akili-archive` |

## 11. Remediation

| # | Severity | Where | Fix |
|---|---|---|---|
| 1 | Medium | `execution.md` | Add `## Constitution Impact: T-0/T-3`: the new header field and the AGENTS.md row; the F-036 changes (Lead ⇒ Assessor in step 1, worklist `step`/`roleSteps`) not yet in `server/src/assessment/AGENTS.md`, `server/src/users` or the front contract. These are pending for `/akili-archive` |
| 2 | Low | `server/src/assessment/assessment.controller.ts:342` | Route description: a round-1 assessment that is not pending → 409 `ASSESSMENT_FINISHED`; an acting Admin's history names `ASSESSOR` |
| 3 | Low | `docs/specs/assessment/step-1-assessment/front-contract.md:314` | Check "marked as written by an Admin" against the code, or remove it |
| 4 | Low | `design.md` § 4 | Add `server/test/assessment-round-two-delete.e2e-spec.ts` (FR-4 amendment) |
| 5 | Low | `execution.md` | Record the final e2e count (14); replace "this commit" with `e6198e0` |
| 6 | Low | `requirements.md:17`, `proposal.md:134` | Close OQ-3 as agreed with Yeck; align the success criterion with FR-3 (acting Admin, round 2) |
| 7 | Low | CI / Linux | Confirm the 6 Windows unit failures and `ingestion-ai-jobs` pass, which closes T-0's "full suite green" |
| 8 | Advisory | tests | Optional: round-1 "step upcoming", and a real NFR-2 race (stub `deleteComment` returning false in round 1) |

### Remediation status (2026-12-02, user chose "fix 1–6")

| # | Status | What changed |
|---|---|---|
| 1 | Fixed | `execution.md` § Constitution Impact: T-0, T-3. The F-036 guide lines (`server/src/assessment/AGENTS.md`, a `server/src/users` guide, the step-1 front contract) and the CodeGraph re-index are pending for `/akili-archive` |
| 2 | Fixed | `assessment.controller.ts:342`: `FINISHED` when the assessment is not pending or the review ended, `STEP_CLOSED` when step 1 is not in progress, history `LEAD_ASSESSOR` or `ASSESSOR` for an acting Admin |
| 3 | Fixed | `front-contract.md` § 6.3b: no marker exists in code; reworded to "the history names the acting role" |
| 4 | Fixed | `design.md` § 4 tree lists `assessment-round-two-delete.e2e-spec.ts` |
| 5 | Fixed | `execution.md`: final e2e count 14; § 3 reads `e6198e0` |
| 6 | Fixed, partly | `proposal.md:134` aligned with FR-3. OQ-3 is **not** closed: `proposal.md:126` still says "confirm with Yeck" (the Yeck agreement at `proposal.md:35` covers the flag contract, not round 2). `requirements.md:17` now reads "implemented as recommended (T-3); still to confirm with Yeck" |
| 7 | Open | Needs CI/Linux |
| 8 | Open (advisory) | Optional tests |

Re-check after the fixes: `pnpm lint` clean, `pnpm build` OK, `test/openapi.e2e-spec.ts` + `test/assessment-round-one-delete.e2e-spec.ts` 32/32 passed; the diff touches only the 6 files above.

## 12. Archive Readiness Recommendation

**Archive-ready.** All 4 tasks are `[x]` with closing records, there is no FAIL, and items 1–6 are fixed. Two things stay open and are carried to the merge and the archive: confirming the suite on CI/Linux (item 7) and Yeck's answer on OQ-3 (the flag in round 2).
