# Judgment Day — design.md (round 1)

| Field | Value |
|-|-|
| Target | `design.md` (+ `requirements.md`, `proposal.md`) at `bfd7db15` + uncommitted spec files |
| Judges | 2 blind, read-only (sonnet; author opus) |
| Round | 1 of 2 |
| Status | Awaiting the owner's decision on round-one correction |

## Frozen ledger

| ID | Finding | Judge A | Judge B | Class | Owner check |
|-|-|-|-|-|-|
| JD-1 | The front guard `then === now` hides "Not changed since round 1" on an unchanged long value: `then` comes from the truncated copy (`review.mapper.ts:779`, `:786`), so it never equals `now`. This breaks FR-4's "MUST still say it" clause. `then` also uses the copy's labels | severe | warning | confirmed (both report it; severities differ) | Re-read `review.mapper.ts:776-792` at bfd7db15: reproduced |
| JD-2 | Reader `lead-pending.sql.ts:93` (`JSON_CONTAINS(changed_fields, field_key)`, the worklist lead-pending classes) has no row in P-2. Until the backfill runs, legacy rows count as "unchanged" there | — | warning | suspect → confirmed by owner grep | `grep -n changed_fields server/src/assessment/lead-pending.sql.ts` → `:91`, `:93` |
| JD-3 | P-2 cites `worklist.store.ts:892`; the code is at `:993-994`. P-8 module lines are `256-259` | warning | warning | confirmed | Owner grep: `worklist.store.ts:993`, `:994` |
| JD-4 | P-3: snapshot `values` come from the feed unfiltered (`reporting-results-feed.client.ts:251`), so the catalog count does not bound a snapshot. The `innovation_package` count is not shown | warning | warning | confirmed | Stays `UNVERIFIED`; source added |
| JD-5 | The loader's type-change branch now inherits `INTERNAL` on a missing earlier snapshot (`load-runner.ts:706-716`). Today that branch never fails, so one missing snapshot would now fail the lot | warning | warning | confirmed | — |
| JD-6 | The backfill re-reads marker-only rows on every start, with no stamp | warning | warning | confirmed | Refined: `general.result_type` is a `*` field whose value follows the type, so only an overflow stays marker-only |
| JD-7 | The loader change also reaches round-1 "new" memberships with a previous (`load-rules.ts:219-226`). This is harmless, but not stated | — | warning | suspect | Stated in the fix |
| JD-8 | Proposal R-3 (open round-2 fields going back to pending) and Q-1 (PROD count) are not carried into the design | — | warning | suspect | Carried as a rollout note |
| JD-9 | Relock never rewrites `changed_fields` (`relock.service.ts:342`); the backfill's previous snapshot is the one the loader compared. Both should be stated | suggestion | — | info | — |

No premise was refuted. P-1, P-4, P-6, P-9 and P-10 reproduced for both judges.

## Round 1 correction (owner chose "Fix and Re-judge", 21-dic-2026)

The fixes were applied to `design.md` (Backend 2–5, Frontend, DD-5, DD-6, P-2, P-3, P-8, P-11), `requirements.md` (FR-1, FR-3, FR-4) and `proposal.md` (S-3, citations).

## Scoped re-judgment

JD-1 … JD-9: **resolved** for both judges.

| ID | Finding (fix-caused) | A | B | Class | Carried to |
|-|-|-|-|-|-|
| N-1 | `sameValue` must be a key-sorted (canonical) compare. The client's existing `sameValue` (`client/src/app/pages/sp/sp-format.ts:203-209`) is `JSON.stringify`, but MySQL JSON reorders object keys (`valueCopy`) while the DynamoDB snapshot keeps the feed order | warning | warning | confirmed, info | T-4: a canonical compare plus a spec with an object value whose keys come in a different order |
| N-2 | `undefined` vs `null`: an absent value is copied as `null` (`comment-value-copy.ts:113`); compare them as equal | suggestion | — | info | T-4 |
| N-3 | DD-6 covers an absent or malformed earlier snapshot only. A thrown read error (DynamoDB outage) still fails the lot, as today | suggestion | no defect | info | T-1: tests both |
| N-4 | Backfill: a previous snapshot that is `null` (not thrown) must be specified. It is counted `failed`, left unchanged and retried | — | warning | suspect, info | T-3 |
| N-5 | P-11 reads "expected", not "always": a type change could leave a row marker-only (bounded, logged) | suggestion | no defect | info | — |
| N-6 | Does `lead-pending.sql.ts:93` read a round-1 row with a previous? | — | suggestion | info | T-2: test or cite |

No severe finding in the re-judgment. The WARNING and SUGGESTION rows stay `info`, carried into `tasks.md` as task obligations.

JUDGMENT: APPROVED ✅
