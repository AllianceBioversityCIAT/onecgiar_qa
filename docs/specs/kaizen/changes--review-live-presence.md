# Kaizen Entry — changes/review-live-presence

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/review-live-presence` |
| Date | 2026-12-14 |
| Branch | feat/review-presence (spec branch; apply-capable branch: `staging`) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 7 (T-1..T-6 build, T-7 human walk) plus 2 hardening reworks (H-1 on T-4, H-2 on T-2) | tasks.md, execution.md |
| Reviewer FAIL rework attempts | 3 (T-1 sign-off fixture; T-2 raw `Date` in a `sql` template; T-6 ticking time inside the live region) | execution.md — T-1, T-2, T-6 |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0; execute-time spec edits 2 (label rule, 12-Dec; H-1/H-2 design amendments) | execution.md — T-6, Leader note 12-Dec |
| Budget tripwires | 2 (after T-3: LOC ~650 → ~1,000, rounds 10 → 14; before T-6: ~1,100) | execution.md — Budget tripwire |
| Implementer past the 60-call checkpoint bound | 1 (T-3: 73 calls, no checkpoint) | execution.md — T-3 |
| PRODUCT_BUGs | n/a (no `test-report.md`, accepted) | — |
| Validation FAIL / WARN | n/a (no `validation-report.md`, accepted) | — |
| Tasks closed under `REVIEW_WAIVED` | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` | 0 (T-7 was manual, closed with Santi's OK) | execution.md — T-7 |
| Human checks waived | T-7 check 5, NFR-1 p95, U-1, T-6 visual and AA check | execution.md — T-7 close |
| Escaped defects | 0 | — |
| Drift attributable | none recorded | docs/specs/audits/ |

## Lessons

- **KZ-changes--review-live-presence-1 — A time value written inside a Drizzle `sql` template skipped the column's encoding.** (Product, High)
  - Root cause: `presence.store.ts` passed `cutoff` and `now` as raw `Date` objects inside `sql\`if(...)\``. Drizzle sends a raw template value to mysql2 unchanged, and mysql2 (no `timezone` set on the pool) writes it in the server's local zone. Every other `datetime` in the repo goes through the column, which encodes UTC. The unit tests used `toSQL()`, so they saw a parameter and not its encoding. The fix was `sql.param(value, column)`.
  - Evidence: execution.md — T-2 attempt 1, Reviewer FAIL, issue 1 (`presence.store.ts:57`, `sql/sql.js:190`).
  - Standardization: → P1

- **KZ-changes--review-live-presence-2 — A test fixture built a row the store never returns.** (Product, Medium; recurrence of KZ-ingestion--timeline-sync-1)
  - Root cause: the `presence-rules.spec.ts` helper gave every reviewer `signedAt: null`, including the "signed off only" row. The store returns that row with `lastChangeAt: null` and `signedAt` set (`assessment.store.ts:202-205`). The "sign-off is not a change" test passed for the wrong reason. This is the same class as timeline-sync-1, where tests used hand-built keys instead of the stored form.
  - Evidence: execution.md — T-1 attempt 1, Reviewer FAIL, issue 1.
  - Standardization: → P2 (digest-update)

- **KZ-changes--review-live-presence-3 — The qatest walk lost time on a result whose step had already closed.** (Product, Low)
  - Root cause: moving `timeline_steps` dates reopens the step state, which is computed from the dates. It does not undo the step-close job, which had already finished the reviewers, returned the result to the program and written its run-once marker. Every caller on that result was read only, so presence correctly showed nobody. Nothing told the tester to use a result that no one had finished.
  - Evidence: execution.md — T-7 "Setup note" (8634 vs 9400).
  - Standardization: → P3

## Noted, not a lesson

- The budget was sized for the whole feature at ~650 lines. The server part alone took ~650. Two tripwires fired, and both were raised by Santi. Recorded once.
- The T-3 Implementer ran 73 tool calls without a checkpoint (persona bound 60). Persona drift was already noted in earlier entries.
- Two T-2/T-6 falsifiers could not go red as written: Drizzle orders the `SET` list by schema column, and the 'Assessor' fallback is dead code. Each was proven another way or fixed by a spec amendment.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `server/src/database/AGENTS.md` — rules section |
| Edit | "A `Date` inside a hand-written `sql` template goes through `sql.param(value, column)`, never raw: a raw `Date` reaches mysql2 unencoded and is written in the server's local zone, not UTC. (KZ-changes--review-live-presence-1)" |
| Severity | High |
| Status | applied (2026-12-15) |

### P2

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | `docs/specs/kaizen-log.md` — Active Lessons row of KZ-ingestion--timeline-sync-1 |
| Edit | Recurrence +1 (KZ-changes--review-live-presence-2): widen the lesson from "stored keys" to "fixtures carry the shape the store returns (same nulls, same set fields)"; raise severity to High. |
| Severity | Medium |
| Status | applied (2026-12-17) — re-targeted to KZ-ingestion--timeline-sync-1 (new digest row) |
| Apply note | Irregular Target (a file path, not a KZ-id) — re-target to KZ-ingestion--timeline-sync-1 at next pass. |

### P3

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `docs/infrastructure.md` § 5 — Infrastructure Rules & Constraints |
| Edit | "Re-testing a step on TEST: moving `timeline_steps` dates reopens the step, but does not undo the step-close job (finished reviewers, returned results, `timeline_step_jobs` marker). Use a result no one has finished, or a new timeline." |
| Severity | Low |
| Status | applied (2026-12-15) |

### P4

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/assessment/AGENTS.md` — new section after "The QA Admin acting as a reviewer" |
| Edit | "## Review presence (spec `changes/review-live-presence`) — `presence.*` files, table `review_presence` (0021). A caller is present only when `writeDecision.writable && !finished`; the answer carries `Person` (id, nickname, admin) only, never a name or email. One beat = 6 statements in round 1. The sweeper deletes rows idle > 10 min (`PRESENCE_SWEEP_INTERVAL_MS`, 0 = off)." |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P5

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `client/CLAUDE.md` — Services or a new "HTTP request context" rule |
| Edit | "`NOT_A_WRITE` makes the request-safety interceptor treat a PUT/DELETE as a read, and is honoured only on URLs ending in `/assessment/presence` (H-1). Never put it on a real write: the write would lose its `Idempotency-Key` and its queue." |
| Severity | Low |
| Status | pending |
| Apply note | front — left for Yeck (Santi, 2026-12-15) |
