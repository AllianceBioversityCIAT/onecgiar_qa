# Archive Summary — Lead deletes other assessors' comments in round 1

> **Delivered.** On the result types they lead, a Lead can delete another assessor's comment in round 1 while the round-1 assessment is open and the program has not answered. The view tells the front with `header.canDeleteComments`. Validation: WARN → archive-ready (no FAIL). Two items stay open: OQ-3 (Yeck) and a CI/Linux run.

## 1. Document Control

| Field | Value |
|---|---|
| Spec | Lead deletes other assessors' comments in round 1 (Bug Mode, Lite, gated) |
| Branch | `fix/lead-assessor-round-one` (from `origin/staging` `0043749`) |
| Commits | `8d665b3` spec · `f132b66` T-0 · `df23435` T-1 · `adb90de` T-2 · `e6198e0` T-3 · `b6d38d0` validation |
| Archived by | Santi (session), 2026-12-02 |

## 2. Original Spec Path

`docs/specs/bugfix/lead-round-one-delete/`

## 3. Archive Date

2026-12-02 → `docs/specs/archive/2026-12-02-bugfix--lead-round-one-delete/`

## 4. Final Status

| Item | Status |
|---|---|
| Tasks | 4/4 `[x]`, each closed by a Reviewer PASS |
| Validation | WARN → archive-ready; items 1–6 fixed, item 7 (CI/Linux) and item 8 (advisory) open |
| `test-report.md` | Not produced (`/akili-test` not run). Absence accepted: the test evidence is in `execution.md` and validation § 9 |
| Merge | Not merged. Next: push, `--no-ff` into `staging-center`, then Yeck's OK for `staging` |

## 5. Requirements Delivered

| Req | Delivered | Task |
|---|---|---|
| FR-1 Lead deletes in round 1 (+ every refusal) | Yes | T-1, T-2 |
| FR-2 Admin acting as `ASSESSOR` | Yes | T-1, T-2 |
| FR-3 `header.canDeleteComments` | Yes (round 2 per OQ-3, still to confirm with Yeck) | T-3 |
| FR-4 Round 2 unchanged (amended 2026-12-02 by Santi) | Yes | T-2, T-3 |
| FR-5 Lead works step 1 as Assessor (F-036, Yeck's port) | Yes | T-0 |
| NFR-1 Scope 404 | Yes | T-1, T-2 |
| NFR-2 Concurrency | Yes (shared conditional `UPDATE`; no round-1 race test) | T-2 |

## 6. Files Changed Summary

| Area | Files |
|---|---|
| T-0 port (18, Yeck's code unchanged) | `server/src/admin-config/timelines/*` (4), `server/src/assessment/*` (10, incl. new `scope-lead-assessor.spec.ts`), `server/src/users/permissions.ts`, 3 e2e specs |
| Production | `server/src/assessment/scope.ts` (`leadsType`), `assessment.service.ts` (`deleteAt` round-1 branch, `canDeleteComments`), `models/assessment.model.ts`, `assessment.controller.ts` (route text), `server/src/assessment/AGENTS.md` (Delete row) |
| Tests | `scope-lead-assessor.spec.ts`, `assessment-delete.service.spec.ts`, `assessment.service.spec.ts`, new `test/assessment-round-one-delete.e2e-spec.ts` (14 tests), `test/assessment-round-two-delete.e2e-spec.ts` (FR-4 fixture), `test/assessment-view.e2e-spec.ts` |
| Docs | `docs/specs/assessment/step-1-assessment/front-contract.md` § 6.3b, `docs/specs/escalation/round-2/front-contract.md` § 4.4 |
| Size | Prod 84 lines (~50 planned) · tests ~887 (~260 planned) · 8 Reviewer verdicts (5 planned). The overrun was escalated after T-2 and accepted |

## 7. Test Evidence Summary

| Suite | Result at close |
|---|---|
| Unit | `6 failed \| 4553 passed \| 6 skipped`; the 6 are pre-existing Windows checkout artifacts |
| e2e | `49 files / 1421 passed` (`ingestion-ai-jobs` flaky under full load) |
| Red runs / falsifiers | Every one is quoted in `execution.md` |

## 8. Validation Summary

WARN → archive-ready. No FAIL. All clauses are covered. The 6 remediation items (Constitution Impact block, route description, front-contract wording, design tree, figures, proposal criterion) are fixed in `b6d38d0`. See `validation-report.md`.

## 9. Accepted Warnings Or Follow-Ups

| # | Follow-up | Owner |
|---|---|---|
| 1 | OQ-3: `canDeleteComments` also in round 2 — implemented as recommended, to confirm | Yeck |
| 2 | CI/Linux run: the 6 Windows unit failures and the `ingestion-ai-jobs` flake | Yeck / CI |
| 3 | Front: show the delete button from `canDeleteComments`; the front part of F-036 | Yeck |
| 4 | Guide lines for the F-036 surface (Lead ⇒ Assessor in step 1, worklist `step`/`roleSteps`) — pending items in the Kaizen entry | apply phase on `staging` |
| 5 | Optional tests: round-1 "step upcoming", a real NFR-2 race | backlog |
| 6 | CodeGraph re-index (if `.codegraph/` is set up later) | — |

## 10. Historical Notes

- **Pivot (T-2):** FR-4 said the round-2 tests stay unchanged, but two of them sent the Lead's delete to a round-1 membership. Santi chose to amend FR-4 (`execution.md` § Pivot Record: T-2).
- **Budget tripwire after T-2:** test lines ×3.4, Reviewer verdicts 7/5. Santi chose to continue.
- **Spec correction (T-3):** the OpenAPI model is not type-linked to the header, so "remove the key → build red" was false (`tasks.md` T-3 Falsifier).
- **Yeck's branch** `fix/roles-lead-assessor-assesses` is not merged; its server part ships here with credit (`f132b66`).

## 11. Diagrams

None: the spec has no `diagrams/` folder or diagram slot, and no baseline diagram went stale.
