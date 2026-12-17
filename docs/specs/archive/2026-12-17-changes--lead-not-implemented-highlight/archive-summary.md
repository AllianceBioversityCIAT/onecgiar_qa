# Archive Summary: Lead "Not implemented" highlight → PPU (QA-02 a)

## Document Control

| Field | Value |
|---|---|
| Original Spec Path | `changes/lead-not-implemented-highlight` |
| Archive Path | `docs/specs/archive/2026-12-17-changes--lead-not-implemented-highlight/` |
| Archive Date | 2026-12-17 |
| Branch | `feat/lead-not-implemented-highlight` (spec branch; Integration Branch: `staging`) |
| Final Status | **Done.** On `staging` (`149c694f`, with Yeck's front `feat/review-lead-not-implemented`); PR #28 `staging → main` open for Cris |

## Outcome

In round 2, the Lead assessor can mark an **accepted** core comment *Not implemented* (the program accepted it but did not change the field). A result whose only highlights are not-implemented goes **straight to the PPU**, skipping the TPB. The PPU closes each case with *Done*. A mixed result goes to the TPB first, and the PPU then gets both kinds of case. The program keeps reading *Accepted*.

## Requirements Delivered

| ID | Requirement | Evidence |
|---|---|---|
| LNI-R-1 | The Lead may mark an accepted core comment "Not implemented" | T1–T3 unit + e2e; walk rows 1–3 |
| LNI-R-2 | A not-implemented field stays grey until the PPU's Done | T3, T6; walk row 3 |
| LNI-R-3 | Straight to the PPU when there is no TPB case | T4, T5 (`scope-ppu-straight.spec.ts`, `assessment-round-two-straight-ppu.e2e-spec.ts`); walk rows 4, 6 |
| LNI-R-4 | Mixed: TPB first, then the PPU gets both kinds | T6 (`assessment-round-two-tpb-ni.e2e-spec.ts`); mixed walk copies not run |
| LNI-R-5 | The PPU closes a not-implemented case with Done | T7 (`assessment-round-two-straight-ppu-decide.e2e-spec.ts`, chained case); walk rows 7–8 |
| LNI-R-6 | The program keeps reading Accepted | T8 `sp-state.spec.ts`; walk rows 9–10 waived by Santi |
| LNI-R-7 | Statuses and counts place the new route | T5; walk row 5 |
| LNI-R-8 | Audit trail | T4 (`end_escalated` on the step-5 row creation) |
| LNI-R-9 | Both exports name the two highlights apart | T8; walk row 11 (admin export, 29 columns) |
| LNI-R-10 | Contract for the front | `front-contract.md` (fixed after the T8 FAIL and after Yeck's question on §3 vs §5) |
| LNI-NFR-1..5 | Migration, no regression, boot order, reader completeness, privacy | `schema.spec.ts` 0030 block; full suites; walk row 0 |

## Files Changed Summary

| Area | Files |
|---|---|
| Migration | `server/drizzle/0030_lead_not_implemented.sql`, `meta/0030_snapshot.json`, journal idx 30, `rollback/0030_lead_not_implemented.down.sql` |
| Rules and transitions | `comment-transitions.ts`, `round-two-rules.ts`, `dto/decide-comment.body.ts`, `models/assessment.model.ts`, schema enums |
| Service and stores | `assessment.service.ts` (Lead end routing, step-5 row creation, TPB NI set, PPU without a TPB row), `assessment.store.ts` (`ppuStepSql`), `scope.ts` (`ppuStraight`), `worklist.store.ts` (`ppuStraightSql`), `assessment-view.ts`, in-memory twins |
| Exports and program side | `comments-export.rows.ts` (*Highlight*, 28 → 29 columns), `sp-view/sp-state.ts` |
| Tests | 3 new e2e files, `scope-ppu-straight.spec.ts`, schema migration checks |
| Docs | `front-contract.md`, `qatest-walk.md`, `docs/qa-context.md` |

The full per-task trail is in `execution.md`.

## Test Evidence Summary

- No `test-report.md`; the absence is accepted (evidence lives in `execution.md`).
- Each task had a non-author evidence re-run (VERIFIED) and a Reviewer PASS.
- Merged `staging` tree: e2e 68 files / 1922 passed. Unit: 7 failures, all local-environment baselines (`node:sqlite`, tree scan, worker manifest), identical on the untouched branch.
- `dev` CI green (run 50068695022).

## Validation Summary

- No `validation-report.md`; the absence is accepted. The HITL qatest walk stands in for validation.
- Walk on result 10217, timeline 58, 2026-12-17: rows 0–8 and 11 pass. Row 6 was run as the admin acting as TPB. Rows 9–10 were waived by Santi ("lo del programa dalo por cubierto"). The optional mixed copies were not run (e2e only).

## Accepted Warnings Or Follow-Ups

| # | Item | Owner |
|---|---|---|
| 1 | `assessment.controller.ts:193` Swagger prose does not list `not_implemented` among the Lead decisions (advisory from T3). Code change, outside the archive's writable set | Santi (back end), next small fix |
| 2 | `server/src/assessment/AGENTS.md` scope rows (:93, :112) and Field green row (:99) are stale. Recorded as pending items P1–P2 in the kaizen entry | Kaizen apply on `staging` |
| 3 | Optional mixed walk copies A/B never run on MySQL | Santi, if wanted |
| 4 | A dedicated audit action for the step-5 row creation (today `end_escalated` is reused) | Backlog |
| 5 | Admin acting as TPB on a straight-to-PPU result showed "In review / Step 4". Fixed by Yeck in `fix/review-admin-tpb-straight-ppu-labels` | Yeck |
| 6 | Persona drift (`akili doctor --agents`): leader, reviewer and tester outdated; not fixed during the run | Santi |

## Historical Notes

- The budget tripwire fired after T8: ≈2,164 inserted lines against ~1,800, all of the excess in tests. Santi accepted the overrun as is.
- Four execute-time spec edits corrected falsifier or red-run predictions (T4, T5, T6, T7) plus one error code (LNI-R-1). None changed a requirement's meaning; each was carried to the next Reviewer.
- `dev` and `staging` diverge: `dev` got the change through a `-dev` cherry-pick copy, rebuilt once on Yeck's 0029 merge (`ec1a9802`), merged as `6d6bcae4`.
- The first `dev` deploy of the merge failed on an ECR Public 429 (infra); the next run carried it green.

## Diagrams

No `diagrams/` folder and no baseline diagram slot made stale.
