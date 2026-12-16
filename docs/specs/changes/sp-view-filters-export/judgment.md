# Judgment Day — `changes/sp-view-filters-export` design

| Field | Value |
|---|---|
| Target | `design.md` against `requirements.md` and `proposal.md`, at `fbd41d10` (uncommitted spec docs) |
| Mode | judgment_day, round 1 |
| Judges | A and B, blind, read-only, `akili-reviewer` on Sonnet (the author ran on Opus) |
| Skills given to both | `nestjs-feature`, `nestjs-data`, `nestjs-testing` |
| Verdicts | A: PASS-WITH-FINDINGS · B: FAIL |

## Confirmed — reported by both judges

| ID | Severity (A / B) | Finding | Fix |
|---|---|---|---|
| JD-1 | warning / severe | **Migration order.** Drizzle applies a migration only when its journal `when` is later than the last one applied. dev already has `0024_result_origin` (`when` 1797288017046) and `0025_move_ahead_early_step_two` (1797332916103); `0022_reopen_step_one` is on dev too (`git show origin/dev:server/drizzle/meta/_journal.json`, run 2026-12-15). A 0026/0027 merged to dev **after** 0028, with an earlier `when`, would be skipped on qatest. No ledger row covered it | Treated as severe. New premise P-13. T-1 gives 0028 a `when` later than every entry on `origin/dev`. The merge note to `a1` says that any later 0026/0027 needs a `when` later than 0028's |
| JD-2 | warning / severe | **Round-2 row not yet read.** `CASE WHEN round_two.id IS NULL …` returns the round-2 row's NULL center while the backfill has not reached it, or forever if its read keeps failing, so the result drops out of the filter and options | Treated as severe. The CASE keys on `round_two.lead_center_read_at IS NOT NULL`: an unread round-2 row falls back to round 1. A round-2 row read with no center stays "none", because the latest truth wins. A spec covers it |
| JD-3 | warning / warning | The backfill must call `SNAPSHOT_STORE.get(code, snapshotKeyOf(snapshot_sk))`. The column holds the prefixed key. Taken literally, every get misses, and every old row would be marked "read, no center" for good | § 7.2 names `snapshotKeyOf`. The spec's fake store answers only the suffix key |
| JD-4 | warning / warning | The new join alias `round_two` clashes in name with the `updated` subquery's alias (`sp-view.store.ts:310`) | Alias `latest_round` (Drizzle `alias()`) |
| JD-5 | warning / suggestion | `toList` does not trim, so "trimmed" in § 6.1/§ 7.3 is false. `CENTER-02, CENTER-05` would not match | `center` gets its own transform: split, trim, drop empties; then `MaxLength(32)` per value |
| JD-6 | warning / warning | Export with no assessors' step (`assessmentStepPosition` null): the statement is undefined | No assessors' step, or `commentsVisibleIn` false → no comment statement runs |
| JD-7 | warning / warning | "Latest clarification answer" was ambiguous | Column 14 is the answer whose `response_id` is the latest response's id; `latestAnswered` uses the same rule (`sp-thread.ts:144-150`). Test: clarification, then answer, then a later disagree gives an empty cell |
| JD-8 | suggestion / suggestion | "The program code matches `[A-Z0-9-]+`" had no source; the fallback is `String(id)` (`sp-view.service.ts:165-169`) | Claim dropped. The sanitizer alone guarantees a safe name |

## Premise Ledger settled by both judges

| Row | Before | After |
|---|---|---|
| P-2 | UNVERIFIED | Confirmed: `server/src/common/configure-app.ts:70-72` (`whitelist: true, forbidNonWhitelisted: true`) |
| P-5 | UNVERIFIED | Confirmed at source for the shape: `onecgiar_pr/.../qa-results.golden-bindings.spec.ts:141` (`'CENTER-02'`), `label-collector.ts:62-63`; `results-feed.port.ts:51` (a label may be null). The qatest walk stays the final check of a real snapshot |

## Suspect — one judge; settled by the architect with one re-run

| ID | Judge | Finding | Re-run (2026-12-15) | Outcome |
|---|---|---|---|---|
| JS-1 | A (severe by rule) | P-9 citation `rows.ts:146-151, :183` does not show nicknames | `grep -n "authorNickname\|authorAsAdmin\|nickname" comments-export.rows.ts comments-export.store.ts` → `rows.ts:59-60, :191-192`, `store.ts:115-116` | **Confirmed**: re-cite |
| JS-2 | A | P-4's `LotMembership\b` grep also matches `AiLotMembership` (a different interface) | `grep -rn "interface LotMembership\|interface AiLotMembership"` → `loads.unit-of-work.ts:135`, `ai-enqueue.service.ts:44` | **Confirmed**: fix row and § 7.1 |
| JS-3 | B | `listed()` returning records and rows "in the same order" is index-aligned and fragile | — | Taken: `listed()` filters the records, then maps; the export reads `membershipId` from the filtered records |
| JS-4 | B | A thrown page query or UPDATE aborts the whole backfill run | — | Taken: one sentence (log once, retry next start, SVF-R-5) |
| JS-5 | B | The front cannot download with a plain `<a href>`, because the session goes in a header (`sp-api.ts:51-69`) | — | Taken: `front-contract.md` says fetch a blob with the session header |
| JS-6 | A | New varchar columns have no explicit charset | — | Taken: `utf8mb4` / `utf8mb4_0900_ai_ci`, spelled out like `title` |
| JS-7 | A | Four correlated subqueries per comment for the latest response | — | Taken: one LEFT JOIN on the latest response, as the admin store does |
| JS-8 | A | The case rule of the center match is not stated | — | Taken: exact, case-sensitive, in the contract |

## Counts

Confirmed 8 (2 treated as severe) · suspect 8 (all taken after re-run or as cheap fixes) · contradictions 0 · info 0.

## Round 1 correction

Santi chose **Fix and re-judge** (2026-12-15). All 16 ledger items were applied to `design.md` and `requirements.md`. `a1`'s rule was added to § 5: re-read dev's journal before the dev merge, because 0027 is about to land.

## Scoped re-judgment

| Judge | Verdict | Notes |
|---|---|---|
| A | PASS: 16/16 fixed | N-1 (no requirements scenario for JD-6/JD-7) and N-2 (CASE alias naming), both suggestions |
| B | PASS: 14 fixed, JD-1 and JD-6 partly | N-1 warning: § 4 still said "generated" for the journal. N-2: the same missing scenarios. N-3: "has none" was ambiguous |

Info closed with no new judgment (no severe item):

- B N-1: § 4 row now says "generated, then edited by hand", with `when` checked against dev.
- A N-1 / B N-2: SVF-R-7 gains the "No assessors' step" and "Answer to an older response" scenarios.
- B N-3: § 7.3 now reads "no round-2 row".
- A N-2: the implementer follows the store's `sql` fragment naming. Noted for T-3.

JUDGMENT: APPROVED ✅
