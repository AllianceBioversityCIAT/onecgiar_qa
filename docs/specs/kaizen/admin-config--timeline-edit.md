# Kaizen Entry — admin-config/timeline-edit

## Document Control

| Field | Value |
|---|---|
| Spec Path | `admin-config/timeline-edit` |
| Date | 2026-12-15 |
| Branch | docs/archive-done-specs-2026-12-15 |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 8 of 9 (T-9 HITL never recorded; accepted 2026-12-15) | tasks.md; execution.md — Archive Reconciliation |
| Reviewer FAIL rework attempts | 4 (T-4 ×1, T-7 ×2, T-8 ×1) | execution.md — T-4, T-7, T-8 |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 (one spec tension at the T-4 gate, decided as NFR-5 amendment) | execution.md — Gate after T-4 |
| PRODUCT_BUGs | n/a (no test-report.md, absence accepted) | — |
| Judgment-day severe findings | none recorded | — |
| Validation FAIL / WARN | n/a (no validation-report.md, absence accepted) | — |
| Tasks closed under `REVIEW_WAIVED` / `REVIEW_SKIPPED` | 0 / 0 | execution.md |
| Escaped defects (§3) | 0 recorded (a later no-op/stale fix ran as `bugfix/timeline-edit-noop-stale`) | kaizen/bugfix--timeline-edit-noop-stale.md |
| Budget | ≈ 6,700 server LOC vs ≈ 3,900 (×1.7, accepted at T-4 gate) | execution.md — Summary |

## Lessons

- **KZ-admin-config--timeline-edit-1 — A Disqualifier of the form "every X also Y" was briefed without a sweep instruction.** (Product + Methodology, Medium)
  - Root cause: T-7's Disqualifier required every refusal to be followed by a read-back, but the first brief gave no way to enumerate the refusals. Attempt 1 fixed the cases the Reviewer listed; attempt 2 fixed only that list and missed others. Attempt 3 passed only after the brief required a Leader-checkable sweep table of every non-2xx.
  - Evidence: execution.md — T-7 attempts 1–3 (Reviewer FAIL ×2; "Two FAILs on the same Disqualifier").
  - Standardization: → P1 (local), P2 (upstream)

## Noted, not a lesson

- T-8 attempt 1 wrote contract claims from expectation, not code (caught by the Reviewer). Single occurrence.
- A cross-branch file location (`origin/staging-center`) was left out of the T-8 brief (P-11). Single occurrence.
- An Implementer spawn ran past the 60-call checkpoint at T-2. Friction only.
- A HITL task (T-9) stayed open while the code went to production; same pattern as `changes/review-open-in-reporting` T-3. Feeds the recurrence check.
- T-8's pending `server/src/common/AGENTS.md` catalog-count item is refuted at HEAD: that guide lists no per-code counts, so nothing to sync.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `docs/specs/general-setup/task.md` — Disqualifier guidance |
| Edit | `- A Disqualifier of the form "every X also Y" names the sweep that enumerates every X (a grep or a test-name list) and asks the Implementer to report it as a table the Leader can re-run.` |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P2

| Field | Value |
|---|---|
| Kind | upstream |
| Target | methodology |
| Edit | Task template: a universal ("every X also Y") Disqualifier must ship with its enumeration command and a sweep-table report requirement in the first brief, not after a Reviewer FAIL. |
| Severity | Medium |
| Status | upstreamed (2026-12-15, docs/specs/kaizen/upstream-2026-12-15.md) |

### P3

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-admin-config--cycle-timelines-2 |
| Edit | Add source spec `admin-config/timeline-edit`: T-7 attempt 2 reported the NFR-7 case as reworked while the tree held no read-back (execution.md — T-7 "Leader note"). Recurrence 2. |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P4

| Field | Value |
|---|---|
| Kind | factual-sweep |
| Target | `docs/trd/trd.md` § 5.1 — `timelines` row (line 175) and a new row after it |
| Edit | `timelines` adds `version` (unsigned int, starts at 1, +1 per applied edit), `updated_at`, `updated_by` (both set or both null). New row `timeline_audit_events`: id, timeline_id, actor_id, action, changes (json `{ field: { before, after } }`), request_id, created_at. Append-only (migration `0004_timeline_edit`). Full text: archived `execution.md` — T-8 "Pending (TRD…)". |
| Severity | Low |
| Status | applied (2026-12-15) |

### P5

| Field | Value |
|---|---|
| Kind | factual-sweep |
| Target | `docs/trd/trd.md` § 6 — "Initial resource map" (line 217) |
| Edit | Name `PATCH /timelines/:id` (ADMIN, idempotent, version-checked partial edit; 409 `TIMELINES_VERSION_STALE`, `TIMELINES_IN_PROGRESS_UNCONFIRMED`) and the timeline status `waiting_for_load`. |
| Severity | Low |
| Status | applied (2026-12-15) |

### Archive Step 3 (constitution sync)

- **Guide sync:** `server/src/admin-config/AGENTS.md` was updated inside T-8; nothing more.
- **Factual sweep:** TRD § 5.1 / § 6 → P4, P5. Root guides: no claim falsified.
- **TRD & ADR:** no ADR overturned.
- **CodeGraph:** `.codegraph/` is absent; no re-index.
