# Judgment Day — design.md

| Field | Value |
|---|---|
| Target | `design.md` (draft, 2026-12-15) against `requirements.md` and `proposal.md` |
| Mode | Two blind read-only judges (Sonnet; author Opus), identical scope |
| Skills passed | nestjs-data, nestjs-feature, nestjs-testing |
| Round | 1 |

## Frozen ledger (round 1)

| ID | Judges | Severity | Finding | Architect re-run |
|---|---|---|---|---|
| J-1 | A-1 | **severe (suspect — one judge)** | `worklist.store.spec.ts:323` anchors the count group-by tail: `/group by status_key, \`result_assessments\`.\`status\`$/`; appending the bucket breaks it (not key-only) | Re-read: confirmed at `:323` |
| J-2 | A-2 | **severe (suspect — one judge)** | No rule for a round-2 membership with `status = auto_validated` (reviewer scope admits it, counters run with Auto-validated): DD-1 would count it `notYetAssessed` forever | Scope at `worklist.store.ts:359` admits `auto_validated`; round-2 creation of one not proven either way |
| J-3 | B-1, A-3 | warning (both) | RTL-R-2's example "removed / removed_not_submitted" is a **round-1** state (`end_reason = 'returned'`, a round-1 take-back); a round-2 membership in scope ends only `released_qaed` (`endedListed`), `timeline_closed` rows are not listed | Re-read `timeline-results.ts:62-71`, `qa-status.ts:153-158`, `worklist.store.ts:379-384`, `loads.store.ts:403-409`: confirmed |
| J-4 | B-4, A-5 | warning (both) | The bucket needs a correlated sub-select of the Lead row **status** at `leadStepSql()`; not spelled out, no ledger row (uniqueness P-3, outer alias `t`) | — |
| J-5 | B-5, A-6 | warning (both) | No row stating that an extra group column leaves `total` / `byStatus` / `pending` / `finished` / `autoValidated` sums unchanged; the fake's group key `${status}\|${assessmentStatus}` must add the bucket; absent bucket reads none | — |
| J-6 | B-6, A-7 | warning (both) | TPB-only / PPU-only scopes hold only Lead-escalated round-2 memberships, so their `validated` and `notYetAssessed` are always 0 — state it in the contract and tests | — |
| J-7 | B-2, A-8 | warning/suggestion (both) | DD-1 does not say what a Lead row `returned` does (impossible in round 2 per `round-two-rules.ts`) | — |
| J-8 | B-7, A-4 | suggestion/warning (both) | "9 test sites" mixes edit sites and relational ones: real edit sites are `worklist.service.spec.ts:296`, the const at `:536-541`, `:1437`, `assessment-round-two-scope.e2e-spec.ts:498`, `assessment-worklist.e2e-spec.ts:187`, the typed fixture `comments-export.service.spec.ts:49`, plus J-1 | — |
| J-9 | B-3, A-9 | suggestion (both) | Line drift: `leadStepSql` body `:318-321`; literal counters `:350-358` | — |

Counts: severe suspect 2 (one judge each, architect-confirmed J-1) · warnings agreed 6 · suggestions 1 · contradictions 0.

## Round 1 — fix and scoped re-judgment

| Field | Value |
|---|---|
| Fixed | J-1..J-9 (J-1 via DD-5 "bucket first in the group-by") |
| Judge A / Judge B | J-2..J-9 RESOLVED; **J-1 NOT RESOLVED** (both): `group by lead_bucket, status_key, …` breaks the literal `group by status_key,` start of the anchor; no group-column position keeps it |

## Round 2 — fix and scoped re-judgment (final round)

| Field | Value |
|---|---|
| Fixed | J-1 via DD-5 rewritten: three conditional `SUM` aggregates per existing group, group-by unchanged; `Number(...)` mapping added (judge A warning) |
| Judge A | J-1 **RESOLVED**; warnings: map `SUM` through `Number()` (applied), § 3 row 2 wording (already aggregate form) |
| Judge B | J-1 **RESOLVED**; **N-2 severe (one judge, fix-caused)**: `worklist.store.spec.ts:174-182` asserts the count SQL with `hideAutoValidated: false` does **not** contain `<> 'auto_validated'`; DD-1's rule written as `status <> 'auto_validated'` inside the new SUM would emit that substring |
| Architect re-run | N-2 confirmed at `worklist.store.spec.ts:175-179`. Membership statuses are only `pending`, `auto_validated`, `not_in_qa` (`timeline-results.ts:37-41`) and `not_in_qa` is outside every scope (P-12), so `t.status = 'pending'` is the equivalent form that emits no `<> 'auto_validated'` |
| Remaining | N-2 (one-line wording fix, not applied: the two-fix-round ceiling is spent) |

JUDGMENT: ESCALATED ⚠️ — N-2 open after round two; proposed fix: DD-1 writes the Auto-validated rule as `status = 'pending'` (plus a premise row citing `worklist.store.spec.ts:175-179`). Awaiting Santi's decision.

## Closure

Santi chose option 1 (2026-12-15): N-2 fixed in `design.md` DD-1 (`status = 'pending'`) and P-13 added.

fixed, not re-judged — N-2
