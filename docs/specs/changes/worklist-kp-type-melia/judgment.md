# Judgment Day — design of `changes/worklist-kp-type-melia`

| Field | Value |
|---|---|
| Target | `design.md` (draft) against `requirements.md` and `proposal.md`, at `origin/staging` `fbd41d10` |
| Mode | judgment_day, round 1 |
| Judges | A and B, blind, read-only, in parallel (`akili-reviewer`, sonnet, a model other than the author) |
| Skills given to both judges | `nestjs-data`, `nestjs-feature`, `nestjs-testing` |

## Frozen ledger (round 1)

| ID | Finding | A | B | Status |
|---|---|---|---|---|
| J-1 | `kpTypes` GROUP BY `kp_type` under a `_ci` collation merges case variants, so the "most frequent spelling" label of KPM-R-6 is not reliable; the in-memory double would hide it | A-1 severe | B-2 severe | **confirmed severe** |
| J-2 | Design adds 2 statements to options (`withLoad`, `kpTypes`), but KPM-NFR-2 allows at most one. With `hideAutoValidated: false`, `scopeWhere` needs timing only for `clarificationWindowOpen` | A-2 severe | B-1 severe | **confirmed severe** |
| J-3 | Drizzle applies migrations by journal `when`. 0027's `when` must be above 0024–0026's, or one of them is skipped silently on an environment that already ran 0027. P-13 checked only the idx gap | A-3 severe | B-3 warning | **confirmed, severity contested** |
| J-4 | Existing tests that pin the shape break and are not listed: `schema.spec.ts:2105-2133` (exact column map) and `:3423-3430` (last journal tag `0023`); inline `WorklistFilters` in `worklist.store.spec.ts`, `scope-ppu.spec.ts`, `scope-tpb.spec.ts`; `toEqual` on insert payloads; `in-memory-loads.ts` | A-4 severe | — | suspect; **architect re-run confirms** (`schema.spec.ts` read at `fbd41d10`) |
| J-5 | Key cut to 64 can end in `_` (glossary forbids it) | A-6 warning | B-6 warning | confirmed warning |
| J-6 | `@MaxLength(64)` needs `context: { max: 64 }` (`common/validation.ts:54-57`) | A-7 warning | B-7 warning | confirmed warning |
| J-7 | Proposal says "hand-write the SQL", design says "generated"; proposal lists `load-rules.ts`, DD-4 rejects it | A-3 note | B-8 | confirmed suggestion |
| J-8 | Backfill UPDATE lacks `result_type_key = 'knowledge_product'` | A-5 warning | — | info |
| J-9 | P-12 evidence: the preview path already sends `fieldKeys: KP_RULE_KEYS` (`loads.service.ts:493`), and real KP groups on qatest show whether the keys arrive | A-8 warning | B-9 | info |
| J-10 | Rows with no usable snapshot are re-scanned on every boot | A-9 warning | — | info |
| J-11 | The left join to `a` in `buildKpTypesQuery` is not needed | A-10 | — | info |
| J-12 | P-7 wording: `results-table.ts` view model already has `kpType`/`melia` (from the mapper, not the API) | A-11 | — | info |
| J-13 | Label tie-break: `localeCompare` vs "alphabetically first" is ambiguous | — | B-4 warning | info |
| J-14 | A type with letters outside a–z/0–9 gets an empty slug, so the design drops its type, contradicting "null only with no letter or digit" | — | B-5 warning | info |
| J-15 | `assessment.module.spec.ts` lists providers and needs the backfill store | — | B-8 | info |

Premises: P-1..P-11 confirmed by both judges (P-6 count 32 vs 31 by pattern, P-7/P-11 partly). P-12 not re-run by either (stays UNVERIFIED). P-13 incomplete (J-3).

## Round 1 correction

Santi chose **Fix and Re-judge** (2026-12-15, "1"). Fixed: J-1..J-8, J-10, J-12..J-15 (J-9 recorded as evidence in P-12's settling; J-11 declined with reason in design 7.4).

| ID | Fix delta |
|---|---|
| J-1 | design 5 + DD-9: `kp_type`, `kp_type_key` declared `utf8mb4_bin`; requirements KPM-R-6: case-exact counting |
| J-2 | design 7.5 + DD-10 + P-14: options passes `hasLoad: true` (a timeline with a row has a load), no `withLoad`; options 1 → 2 statements |
| J-3 | design DD-8 + P-13 (rewritten, verified on the `origin/dev` journal) + P-16 (UNVERIFIED, owner T2 + coordinator) + 13 rollout; proposal R2 |
| J-4, J-15 | design 4 file list + P-15 |
| J-5 | design 7.1: trailing `_` removed after the cut; requirements glossary + Long type |
| J-6 | design 7.6: `context: { max: 64 }` |
| J-7 | proposal 6 and R2 aligned with DD-4 and DD-8 |
| J-8 | design 7.3: UPDATE also requires `result_type_key = 'knowledge_product'` |
| J-10 | design 7.3: accepted, sized by the logged `missing` count |
| J-12 | design P-7 wording |
| J-13 | design 7.5 + requirements KPM-R-6: tie by character code |
| J-14 | design 7.1 + requirements KPM-R-1 "Type with no key": type kept, key null |

## Scoped re-judgment (round 1)

| Judge | Result | Fix-caused findings |
|---|---|---|
| A | PASS; J-1..J-15 closed or handled; P-13 not re-run (no git in the judge tool set); P-14, P-15 re-run | F-1 warning (keyless type + MELIA unknown re-read and rewritten each boot); F-2 suggestion (P-14 line range); F-3 suggestion (wording) |
| B | PASS; same; P-13 not re-run; P-14, P-15 re-run | N-1 warning = F-1; N-2 suggestion (P-13 verified-at names the wrong commit); J-9 not written into P-12 |

Both judges report the same warning (F-1 = N-1) with the same fix. Warnings are info under this protocol; the architect applied it after the verdict as a post-judgment amendment, together with the suggestions, and it was not re-judged:

| ID | Amendment |
|---|---|
| F-1 / N-1 | design 7.3 and DD-5: the backfill gate and the UPDATE guard require all three columns NULL; requirements KPM-R-2 "Idempotent and safe" says a row with any value is neither re-read nor written |
| F-2 | P-14 cites `timeline-loads.ts:70-75` |
| N-2 | P-13 verified at `origin/dev` `b4160541` (journal) and `fbd41d10` (spec) |
| J-9 | P-12 "Settled by" carries the early evidence |
| F-3 | not changed (only astral characters differ) |

JUDGMENT: APPROVED ✅ (round 1; amendments F-1, F-2, N-2, J-9 applied after the verdict, not re-judged)
