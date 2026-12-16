# Judgment Day — design.md

| Field | Value |
|---|---|
| Target | `design.md` (draft, 2026-12-14) against `requirements.md` and `proposal.md` |
| Mode | Two blind read-only judges (Sonnet; author was Opus), identical scope |
| Skills passed | nestjs-feature, nestjs-data, nestjs-testing |
| Round | 1 |

## Frozen ledger (round 1)

| ID | Judges | Severity | Finding | Architect re-run |
|---|---|---|---|---|
| J-1 | A-1, B-1 | **severe (confirmed)** | P-1 citation does not reproduce: `git grep "is_replicated\|isReplicated" server/src server/test` returns 2 hits (`field-config-catalog.spec.ts:112`, catalog fixture `general.is_replicated`), not 0. Claim about the feed item still true; design never relates the catalog key to the new column | Re-run: 2 hits, confirmed |
| J-2 | A-2, B-2 | **severe (confirmed)** | P-2 / § 3 / requirements § 4 line citations stale: `planned = detailed.map` at `load-runner.ts:506`, `LotMembership` literal `:530-549`, early spread `:548` | Re-run: 506 / 530 / 548, confirmed |
| J-3 | A-5, B-4 | warning (both) | No premise row for the fakes: `in-memory-loads.ts:496-523` copies fields one by one; `in-memory-assessment.ts` seeds, filters (`:586-607`) and builds records (`:732-745`) by hand — optional types let a missed wire compile and the e2e pass vacuously unless fixtures use `true`/`false` | — |
| J-4 | A-3, B-5 | warning (both) | Staging journal has idx 21 then 23 (no 22): drizzle-kit may emit idx 23 / `0023_*`; the design gives no post-generate check of tag, idx and snapshot `prevId` | — |
| J-5 | A-4, B-7 | warning (both) | P-10: proposal C1/C2/C4 already bear on it (copy query, back-fill; catalog field only for innovations); cite them, mark cross-repo `not re-run`; Reporting sends `NULL` as `false` | — |
| J-6 | A-6, B-9 | warning (both) | Null mapping not specified: the store maps flags with `Number(x) === 1`, which would turn `null` into `false`; must use the drizzle column select and `?? null` | — |
| J-7 | A-8, B-8 | suggestion (both) | "~13 feed fixtures" uncited (measured: `submittedAt:` 34 hits in 19 files); ledger count overstated | — |
| J-8 | B-3, A (P-6 note) | warning (both) | Minor drifts: schema `movedEarlyAt` at `:157`, controller description at `:70` | Re-run: 157 / 70, confirmed |
| S-1 | B-6 | suspect | `origin` values not de-duplicated (`toList` keeps duplicates); "both" must be set-based | — |
| S-2 | A-7 | suspect | ROU-R-6 is process-only; row field and filter should be one task / one commit | — |
| S-3 | A-9 | suspect | `WorklistFilters.origins` optional lets a missed wire compile; only one production caller | — |

Counts: confirmed severe 2 · warnings/suggestions agreed 6 · suspect 3 · contradictions 0.

## Round 1 — fix and scoped re-judgment

| Field | Value |
|---|---|
| Fixed | J-1, J-2 (severe, confirmed); J-3..J-8 and S-1..S-3 applied as well (cheap, no design change) |
| Re-judgment | Both judges, scope = frozen ledger + fix delta |
| Judge A | All RESOLVED except J-8 minor (P-9 line `:733` → `:730`); suggestions: DD-2 cited "judge A count", budget silent on `origins` builder edits |
| Judge B | All RESOLVED; suggestions: same DD-2 citation, § 3 row 2 "fakes untouched", P-11 span `:126-155` → `FakeMembership` `:136-163`, same budget note |
| Follow-up (suggestions, no re-judgment needed) | P-9 → `:730-745`; DD-2 → `git grep -l "submittedAt:" -- server` (19 files, 34 hits); row 2 → "feed fixtures untouched"; P-11 → `:136-163`; budget → ~300 test LOC incl. `origins: []` builders |
| New severe / warnings from fixes | none |

JUDGMENT: APPROVED ✅
