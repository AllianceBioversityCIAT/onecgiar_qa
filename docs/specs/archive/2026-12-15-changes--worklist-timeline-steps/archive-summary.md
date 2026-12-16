# Archive Summary — Every step's dates on each worklist timeline (F-096)

## 1. Document Control

| Field | Value |
|---|---|
| Original spec path | `docs/specs/changes/worklist-timeline-steps` |
| Archive path | `docs/specs/archive/2026-12-15-changes--worklist-timeline-steps` |
| Archive date | 2026-12-15 |
| Final status | **Done: 2/2 tasks `[x]`, Reviewer PASS on attempt 1 each. The qatest walk passed except the non-admin card view (§ 7). No `test-report.md` or `validation-report.md`: the gates and walk are in `execution.md` (same practice as QA-11 and QA-03, accepted by Santi)** |
| Branch | `feat/worklist-timeline-steps` → `dev` (`e87f4cfe`) → `staging` (`7c76e6fa`; Yeck's OK relayed by `onecgiar-qa-a1`, Santi confirmed the push) |
| Migration | None |
| Kaizen entry | `docs/specs/kaizen/changes--worklist-timeline-steps.md` |

## 2. Outcome

`GET /worklist/timelines` returns `steps: [{ position, name, audience, opensAt, closesAt, status }]` on every timeline:

- the key is always present (`[]` when a timeline has no steps)
- steps come in position order
- the list is the same for every caller
- `status` follows the Admin timeline rule, hold included

There is no person data and no new DB statement. Yeck's Overview "Timeline" card reads it.

## 3. Requirements Delivered

| Req | Delivered | Task |
|---|---|---|
| FR-1 | All steps, ordered, six fields, `status` = `viewTimeline` (hold included), same for every caller, `[]` with the key present | T-1 |
| FR-2 | Existing keys unchanged; no store/SQL change | T-1 |
| FR-3 | OpenAPI `WorklistTimelineStepModel` (required `steps`, enums) + `front-contract.md` | T-1, T-2 |
| NFR-1/2 | No new statement; additive | T-1, T-2 |

## 4. Files Changed Summary

| Area | Files |
|---|---|
| Server | `assessment/worklist.service.ts` (`steps` built with one `viewTimeline` per timeline), `assessment/models/worklist.model.ts` (`WorklistTimelineStepModel`) |
| Tests | `worklist.service.spec.ts` (F-096 a–f), `worklist-moved-early.service.spec.ts` and `test/assessment-worklist.e2e-spec.ts` (key-only pins + one caller-equality e2e), `test/openapi.e2e-spec.ts` |
| Docs | `front-contract.md` |

About 36 production lines and 320 test lines (budget ~35 + ~150; overrun accepted by Santi at the T-1 gate).

## 5. Test Evidence Summary

| Suite | Branch | dev merge | staging merge |
|---|---|---|---|
| Unit | 5511 passed, 7 known env failures | 6209 passed, 7 env + `0025` rollback (also fails on `8fcb96ec` without F-096) | 5840 passed, same 8 (`0025` also fails on `99a2e32c` without F-096) |
| e2e | 1701/1701 | 1897/1897 | 1835/1835 |
| Build / app import | green | green, `import ok [ 'AppModule' ]` | green, `import ok [ 'AppModule' ]` |
| CI | — | `qa-dev-cicd` 49699482956 success | — |

## 6. Validation Summary

The qatest walk (15-Dec, read-only, Admin, from the app's own `/worklist/timelines` response) found 11/11 timelines with `steps`, each with 5 steps in order and six keys. The statuses match the dates: on timeline 57 step 1 is in progress; on timeline 58 steps 1–2 are closed and step 3 is in progress; Main Batch is all upcoming. Yeck's Timeline card shows the 5 steps with Rome times.

## 7. Accepted Warnings and Follow-Ups

| Item | Owner | Follow-up |
|---|---|---|
| The Timeline card was not seen as a non-admin role (no Act as on qatest; this session cannot sign in as a reviewer) | Yeck | One look with an assessor or lead account. `steps` is caller-independent by design and test |
| `schema.spec.ts` 0025 rollback test fails on dev and staging, before F-096 | move-ahead-early step-two owner | Reported to `onecgiar-qa-a1` |
| PROD | Yeck / Cris | Rides the next staging → main release; no dependency |
| Advisories: the (c) test does not re-assert Lead `roleSteps`; `status` index typed non-optional; "caller own" typo in the model description | — | Recorded in `execution.md` T-1 |

## 8. Historical Notes

- The field is `status`, not `state`, by Yeck's request (Slack, 15-Dec); `position` and `audience` were kept.
- Judgment Day: two judges, 0 severe; ledger rows P-7..P-9 added (front enum parity, empty steps, Admin-only route).
- The T-1 spread falsifier first stayed green (an inert fixture: the fake's steps had exactly the five keys). The fixture was hardened with extra stored columns before closing.
- The dev merge waited for the qatest 503 (import-cycle fix `8fcb96ec`); the merged tree was checked with a real `app.module` import, as `onecgiar-qa-a1` asked.

## 9. Diagrams

The spec has no `diagrams/` folder and made no baseline diagram slot stale.
