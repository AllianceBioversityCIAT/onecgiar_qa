# Archive Summary — Users admin write safety

## 1. Document Control

| Field | Value |
|---|---|
| Spec | Users admin write safety: idempotent writes and the aggregate edit (`FR-1` … `FR-10`) |
| Branch | `feat/users-admin-write-safety` (worktree `onecgiar_qa-users`) |
| Merged | `staging-center` `617d560`, `dev` `83980f0` (T-1…T-7, 2026-10-20) |
| In production | yes — every SPEC-tagged commit is in `main` (verified by the Leader, 2026-12-15) |
| Operator | back lead (Juanda), 2026-10-20 |
| Archived by | Leader session, `/akili-archive` (batch archive on `docs/archive-done-specs-2026-12-15`) |

## 2. Original Spec Path

`docs/specs/changes/users-admin-write-safety/`

## 3. Archive Date

2026-12-15

## 4. Final Status

**Delivered to production.** All 8 tasks are `[x]` (T-2 and T-7 on attempt 2; T-8 on attempt 3, record corrections only). There is no `test-report.md` or `validation-report.md`: Santi accepted their absence ("archiva todo lo que necesites", 2026-12-15) because the change is in production and was verified by the T-8 HITL run on the shared database recorded in `execution.md`.

## 5. Requirements Delivered

| Req | What | Evidence |
|---|---|---|
| FR-1 | The `Idempotency-Key` header is optional | T-3; T-8 (no key → 200, 200, no replay header) |
| FR-2, FR-3 | First execution is stored; a replay returns the first answer | T-2..T-4; T-8 on the local API (`PATCH` value compare) |
| FR-4 | Key reused for a different request → 422 `IDEMPOTENCY_KEY_REUSED` | T-3 |
| FR-5 | Concurrent repeat → 409 `IDEMPOTENCY_IN_PROGRESS` | T-2, T-4; P-12 on real MySQL (T-8) |
| FR-6, FR-7 | Keys per admin, validated; 24 h retention, 120 s lease | T-2, T-3 |
| FR-8 | Aggregate edit `PUT /users/:id` (`replaceUser`) | T-5, T-6 |
| FR-9 | Remembered answers stay private (log spy) | T-7 |
| FR-10 | Contract docs: OpenAPI, module guides, front addendum | T-6, T-7 |

## 6. Files Changed Summary

| Area | Files |
|---|---|
| Migration | `0002_idempotency_keys` (+ `idem_key` binary collation amendment), applied on `qadb` |
| Common | `server/src/common/idempotency/` (fingerprint, store with CAS take-over and owner-token fence, interceptor, `@Idempotent()`), `error-codes.ts` |
| Users | `markExecuted` in each change's transaction; `replaceUser`; `@Idempotent()` on 11 routes; DTO + OpenAPI |
| Tests | SQL-executing driver, contract suite on fake and adapter, privacy e2e, log spy, opt-in overhead measure |
| Docs | `common`, `users`, `database`, `test` `AGENTS.md`; `front-contract.md` addendum |

≈ 8,200 LOC (≈ 75 % tests) against ~3,600 planned; the tripwire fired after T-3 and was re-baselined to ≈ 8,000 by the back lead.

## 7. Test Evidence Summary

| Gate | Result |
|---|---|
| build / lint / tsc | clean; tsc baseline only |
| unit | 1316 passed |
| e2e | 538 passed |
| T-8 HITL (local API on `qadb`) | FR-1, FR-3, FR-5 confirmed; P-12 locking on real MySQL confirmed |

## 8. Validation Summary

No `validation-report.md` (absence accepted by Santi, see § 4). 20 Reviewer verdicts (≈ 14 planned), every task closed on a PASS.

## 9. Accepted Warnings Or Follow-Ups

| # | Item | Owner |
|---|---|---|
| 1 | NFR-3 on MySQL unmeasured (in-memory p95 ≈ 5 ms only) | open gap, Santi (back end) |
| 2 | P-14: the front treats 409 `IDEMPOTENCY_IN_PROGRESS` as transient (`front-contract.md` addendum) | Yeck |
| 3 | A resend after a take-over can send a second invitation email | product decision |
| 4 | Replayed `data` key order differs from the first answer (MySQL `JSON` normalization) | accepted (JSON members are unordered) |
| 5 | Invitation deliverability to CGIAR `+alias` addresses | back end with the pool owner |
| 6 | Two identical `isDuplicateKeyError` copies; test user 1036 left in `qadb` and the Cognito pool | later cleanup |
| 7 | TRD § 5.1 / § 6 / logging not synced | pending items in `docs/specs/kaizen/changes--users-admin-write-safety.md` (apply on `staging`) |

## 10. Historical Notes

- Run by Juanda (back lead), who left CIAT on 2026-12-03; Santi now owns `server/`.
- It went through `staging-center`, a branch retired on 2026-12-03.
- The T-8 record commits were on the feature branch only at the time of execution.

## 11. Diagrams

The spec has no `diagrams/` folder and fills no baseline diagram slot. Nothing is stale.
