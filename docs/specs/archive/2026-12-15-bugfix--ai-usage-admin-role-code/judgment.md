# Judgment Day — bugfix/ai-usage-admin-role-code (design)

## Transaction

| Field | Value |
|---|---|
| Target | `requirements.md` + `design.md` @ `e83642b` (draft, uncommitted) |
| Mode | judgment_day — two blind read-only judges (`akili-reviewer`, model sonnet; author opus) |
| Round | 2 of 2 — closed |
| Result | **JUDGMENT: APPROVED ✅** (2026-12-07) |
| Date | 2026-12-07 |

## Merged ledger

| ID | Judges | Severity (A / B) | Finding | Status |
|---|---|---|---|---|
| F-1 | A (J-A1), B (J-B1) | WARNING / **SEVERE** — contradiction | `uq_ai_usage_once` keeps its name, so up and down must drop before add; as two statements the table can be left with no once-key (MySQL DDL is not transactional), and the down script's "refusal" happens after the drop. 0008's precedent used a new name. Fix options: one `ALTER TABLE … DROP INDEX …, ADD CONSTRAINT … UNIQUE(…)` statement (atomic; A) or a new key name `_v2` added first (B) | confirmed by both — severity escalated to Santi |
| F-2 | A (J-A2), B (J-B4) | WARNING / WARNING | Migration `0018` collides with `0018_round_one_second_assessment.sql` (uncommitted on `feat/round-one-second-assessment`); both bump the journal and `schema.spec.ts:310` (`toHaveLength(18)`) | confirmed (warning) |
| F-3 | A (J-A6), B (J-B5) | INFO / WARNING | Distinct-key counting counts a key when **any** `shown` row passes the 2+ filter; `reportedLevel` can differ between an Admin row and a reviewer row. Not stated in DD-3; no fixture | confirmed (warning) |
| F-4 | A (J-A4), B (J-B2) | INFO / SEVERE | P-10 stays `UNVERIFIED`; 0008 is not a precedent for a same-name swap; T-1 hand-writes the SQL after `generate` (never `--custom`) | confirmed — already the ledger's plan |
| F-5 | B (J-B3) | WARNING | `ai-usage.store.spec.ts:35-36` forbids `timeline_result_id` in the `missingReasons` SELECT; a `COUNT(DISTINCT CONCAT(…timeline_result_id…))` turns it red | suspect (one judge) — **settled by the architect**: pin read at source, real |
| F-6 | A (J-A3) | WARNING | P-1 cites `ai-suggestions-store.ts:139` without its path (`client/src/app/pages/workspace/review/ai/…`) | suspect — trivially true |
| F-7 | A (J-A8) | INFO | `docs/qa-context.md:41` says "like any assessor's" (not "counts like an assessor") and still says the fix is "on branch `fix/ai-events-acting-admin`" | suspect — read at source, real |
| F-8 | A (J-A9) | INFO | e2e asserting the old label: `ai-suggestions.e2e-spec.ts:663, 689-693, ~975`; store spec `:51, 69` (B, P-4 note) | info |
| F-9 | B (J-B6) | INFO | Budget production items sum to 20, not ~25 | info |
| F-10 | A (J-A7), B (J-B7) | INFO | Proposal R-3 ("`EXISTS` / `inArray`") is wrong for `missingReasons`; DD-3 already corrects it | info |
| F-11 | A, B | INFO | Confirmed safe: FK indexes independent of `uq_ai_usage_once`; NULL `dedupe_action` keeps `comment_saved` outside the key; deploy order free; no CHECK on `role_code`; label lengths 17 / 22 ≤ 32 | not a finding |

Premise Ledger: P-1..P-9 confirmed by both (P-1 path fix F-6); P-10 not refuted, not settled (F-4). Missing rows to add: key-name reuse (F-1), migration collision (F-2), `reportedLevel` per row (F-3), the store-spec pin (F-5), `schema.spec.ts:310` count (F-2).

## Proposed round-1 correction (pending approval)

| Finding | Change |
|---|---|
| F-1 | DD-2 / § 5: up and down are each **one** `ALTER TABLE` (drop + add in one statement — atomic in InnoDB; a duplicate fails the whole statement and leaves the old key); header pre-check SELECT for the down script; new ledger row |
| F-2 | § 13 risk + ledger row: whichever branch merges to `staging` second renumbers its migration and regenerates its snapshot / journal; T-1 updates `schema.spec.ts:310` |
| F-3 | DD-3 states "a key counts when any `shown` row passes the filter"; § 8 gate + fixture with differing `reportedLevel` |
| F-4 | T-1 first step: `generate`, then hand-write the single `ALTER` |
| F-5 | DD-3: aggregate over a subquery grouped by key, so the outer SELECT keeps no membership column and the pin stays |
| F-6..F-10 | Path fix; NFR-4 gate phrase "like any assessor's" + drop the stale branch note; T-1 names the tests; budget 20; note R-3 refuted |

## Round 1 — correction and scoped re-judgment

- Santi chose "Fix and re-judge" (2026-12-07). F-1..F-10 applied to `design.md` / `requirements.md`.
- Re-judgment: both judges → F-1..F-10 resolved. One fix-caused defect confirmed by both (R-A1 / R-B1): the rollback pre-check grouped NULL `dedupe_action` (`comment_saved`) rows and would list legitimate comment rows as duplicates. INFO: the other branch's `0018` is committed (`33c5937`), not a draft (R-A2); `ai-usage.store.spec.ts:17-25` also pin the query text (R-A3); InnoDB single-ALTER atomicity has no pinned MySQL version (R-B2).

## Round 2 — correction and scoped re-judgment (final)

- Applied: pre-check restricted to `dedupe_action IS NOT NULL` (§ 5, NFR-2); P-12 / DD-2 / R-3 say "committed"; P-14 lists `:17-36`; new R-4 and the § 8 G-1 gate record `SELECT VERSION()` + `SHOW INDEX`.
- Re-judgment: **both judges APPROVE**; R1..R4 resolved at source.
- INFO applied after approval (bookkeeping, no decision changed): P-11 split — the atomicity clause is now P-16, `UNVERIFIED`, settled by G-1 (count 14 verified · 2 UNVERIFIED); P-14 notes `:51, 69` only pass `roleCode` as input and `:26-33` (params) are confirmed by T-1.

**JUDGMENT: APPROVED ✅** — confirmed 3 (F-1 contradiction escalated and fixed, F-2, F-3 + fix-caused R1) · suspect 3 (F-5..F-7, all settled at source) · INFO 5 · correction rounds 2 · re-judgment 2/2 approve.
