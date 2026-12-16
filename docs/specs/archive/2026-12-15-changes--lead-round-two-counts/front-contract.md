# Lead round-2 counts — Front contract

For Yeck (front: counts + pie). Spec `changes/lead-round-two-counts` (QA-03, RTL-R-1..4). Server only: one new block inside the existing worklist `counters`. No new route, no new parameter. Live shape: Swagger UI (`/api/v1/docs`), model `WorklistRoundTwoLeadModel`.

## Review first

1. `GET /api/v1/timelines/:timelineId/worklist` → `data.counters.roundTwoLead` is **always present**, also `{0,0,0}` (no round 2, or a caller with no active role).
2. It counts the **Lead's** round-2 work. An escalated result **stays Escalated** after the TPB / PPU act — do not derive these numbers from `byStatus`.
3. The three numbers may add up to **less** than the round-2 results (see § 2).

## 1. Shape

```json
"counters": { "pending": 3, "finished": 1, "total": 9, "autoValidated": 0, "byStatus": { "…": 0 },
  "roundTwoLead": { "validated": 2, "escalated": 1, "notYetAssessed": 4 } }
```

| Field | Meaning | Pie slice |
|---|---|---|
| `validated` | The Lead finished and validated everything (Lead assessment `quality_assessed`) | "Validated in round 2" |
| `escalated` | The Lead finished with at least one Escalate (Lead assessment `escalated`), whatever the TPB / PPU did later | "Escalated" |
| `notYetAssessed` | Round 2 is open for the result (not ended, status `pending` — so never an Auto-validated one) and the Lead has not finished | "Not yet assessed" |

## 2. Rules

| Rule | Detail |
|---|---|
| Scope | Same as `total`: the caller's own results. Filters (`status`, `programId`, `resultTypeKey`, `q`) and paging do **not** change it |
| Round 1 | Never counted |
| Sum may be less | A round-2 result with no Lead finish that has **ended** (released by QA) or is **Auto-validated** counts in none of the three (it still shows in `byStatus`) |
| TPB-only / PPU-only callers | Their scope holds only results the Lead escalated, so `validated` and `notYetAssessed` are always `0` for them |
| Admin / Lead | Admin: the whole timeline; Lead: their own results |

## 3. Rollout

- No migration; ships with the branch `feat/lead-round-two-counts` (dev first, qatest walk on timeline 58 after its step-3 load).
- Additive: a front that does not read `roundTwoLead` is unaffected.
