# Kaizen Entry — changes/users-admin-write-safety

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/users-admin-write-safety` |
| Date | 2026-12-15 |
| Branch | docs/archive-done-specs-2026-12-15 (spec branch; apply-capable branch is `staging`) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 8 (+ T-1 amendment) | tasks.md |
| Reviewer FAIL rework attempts | 4 (T-2 lens B ×1, T-7 ×1, T-8 record ×2) | execution.md — T-2, T-7, T-8 |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 formal; 1 spec tension (T-7 NFR-3 harness) | execution.md — T-7 Leader adjudication |
| Budget tripwire | 1 (after T-3: ≈ 3,670 of ~3,600; final ≈ 8,200, ≈ 75 % tests) | execution.md — Budget Tripwire |
| PRODUCT_BUGs | — (no test-report.md) | — |
| Judgment-day severe findings | — (none recorded) | — |
| Validation FAIL / WARN | — (no validation-report.md) | — |
| Tasks closed under `REVIEW_WAIVED` (by flag) | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` (by task) | 0 | execution.md |
| Escaped defects (§3) | 0 | execution.md — T-8 |

## Lessons

None new. Its root causes are covered by existing lessons, most of which were written after this spec ran (2026-10-20); they are recorded as `digest-update` items.

## Noted, not a lesson

- T-2 lens B: an `@Injectable()` store with an untokened constructor default, and `common/` importing a `users` helper. Caught by review; the helper duplication stays a follow-up.
- T-8: the HITL record claimed the invitation email and replay `data` equality beyond the evidence, twice. Same family as KZ-admin-config--cycle-timelines-2 (reports claiming what the evidence does not hold), here in a Leader-written record.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-admin-config--cycle-timelines-1 |
| Edit | Add source `changes/users-admin-write-safety`: T-7 measured NFR-3 (≤ 20 ms) on the in-memory key store, which cannot evaluate the four MySQL round trips; the task text itself named that harness. Reviewer FAIL; NFR-3 on MySQL left an open gap. |
| Severity | High |
| Status | applied (2026-12-15) |

### P2

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Add source `changes/users-admin-write-safety`: ~3,600 LOC planned, ≈ 8,200 actual (≈ 75 % tests); cause named in the log: the concurrency harness (SQL-executing driver, contract suite on fake and adapter) and the interceptor decision table. |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P3

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `docs/trd/trd.md` § 5.1 MySQL (TRD content; no ADR superseded) |
| Edit | Add table `idempotency_keys` (migration `0002_idempotency_keys`, `idem_key` binary collation): one row per admin and key, request fingerprint, stored answer, lease owner token, `expires_at` (24 h). |
| Severity | Low |
| Status | applied (2026-12-15) |

### P4

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `docs/trd/trd.md` § 6 API Surface & Contracts |
| Edit | Writes marked `@Idempotent()` accept `Idempotency-Key`; a replay answers with the first response and the `Idempotency-Replayed` header; 409 `IDEMPOTENCY_IN_PROGRESS` (120 s lease) is transient; 422 `IDEMPOTENCY_KEY_REUSED` for a different request; `PUT /users/:id` is the aggregate edit. |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P5

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `docs/trd/trd.md` § 11 Error Handling & Observability (the spec said "§ 7 logging"; the TRD was renumbered since) |
| Edit | Request log lines carry an `idempotency` field; the interceptor writes `event:idempotency` lines with ids only, never the stored body. |
| Severity | Low |
| Status | applied (2026-12-15) |
