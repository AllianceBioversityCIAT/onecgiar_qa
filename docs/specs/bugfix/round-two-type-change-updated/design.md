# Design — Round-2 fields of a result that changed type

## Document Control

| Field | Value |
|-|-|
| Spec Path | `bugfix/round-two-type-change-updated` |
| Type / Depth | Bug · Lite (Bug Mode) |
| Requirements | `requirements.md` (FR-1…FR-4, NFR-1…3) |
| Verified at | `bfd7db15` (`origin/staging`) |
| Skills | nestjs, nestjs-data, nestjs-testing (server) · angular-developer (client) |

## Executive Summary

The stored changed-field list is the single source of truth. Fix it where it is written (the loader, FR-1) and repair the rows already written (a startup backfill, FR-3). Every reader keeps reading the list as it does today (FR-2), so no reader changes. The front gets one extra condition as a second line (FR-4).

## Architecture Overview

| Piece | Change |
|-|-|
| `ingestion/load-rules.ts` | New pure rule `typeChangeFields(previous, current)`: the type marker, plus `changedFields` over the **current** snapshot's keys only. Over 96 → the marker alone (FR-1) |
| `ingestion/load-runner.ts` `compareWithPrevious` | The type-change branch reads the earlier snapshot (as the same-type branch already does) and stores `typeChangeFields` |
| `assessment/type-change-backfill.ts` (new) | Startup backfill, copy of `lead-center-backfill.ts`: pages legacy rows, reads both snapshots, writes the list with a conditional update (FR-3) |
| `assessment/assessment.module.ts` | Registers the backfill and its store (add-only) |
| `client/.../review.mapper.ts` | `unchanged` also requires value then = value now (FR-4) |
| Readers (`assessment-view.ts:835`, `assessment.service.ts:912-918`, `:3646-3653`, `:4210`) | **Not touched**: they read field keys from the list, which now holds them (FR-2) |

## Extended Directory Structure

- `server/src/ingestion/load-rules.ts` (+ spec), `load-runner.ts` (+ spec)
- `server/src/assessment/type-change-backfill.ts` (new, + spec), `assessment.module.ts`
- `server/src/ingestion/AGENTS.md`, `server/src/assessment/AGENTS.md` (rule text)
- `client/src/app/pages/workspace/review/review.mapper.ts` (+ spec)
- Not touched: `assessment-view.ts`, `assessment.service.ts`, `worklist.store.ts`, `sp-view.store.ts`, every other `*-backfill.ts`, `server/src/database/**`

## Data Model

No schema change (NFR-3). `timeline_results.changed_fields` on a type change: `["result_type_key", <changed keys of the new type>…]`, sorted after the marker. Stays within the CHECK of 96 (largest type: 70 keys, P-3).

## API Design

No endpoint or response shape changes. `updated`, `previous` and the carried green take correct values on type-changed results.

## Backend Module Design

1. **Rule (FR-1).** `typeChangeFields` keeps only the keys present in the current values, compares them with `changedFields` (canonical JSON, a key missing before counts as changed), puts `result_type_key` first. If the result would pass 96 entries, it returns the marker alone; the caller logs `type_change_fields_overflow` with the result code only.
2. **Loader (FR-1).** In `compareWithPrevious` the type-change branch reads the earlier snapshot with the same `SnapshotStore.get`, parallelism (10) and retries as the "otherwise" branch, and stores `typeChangeFields`. **Unlike** that branch, a missing or malformed earlier snapshot on a type change does not fail the lot (today this branch never fails, JD-5): it stores the marker alone and logs `type_change_previous_snapshot_missing` with the result code. The same-type branch keeps its `INTERNAL`. The branch also runs for a round-1 "new" membership that has a previous in the cycle (`skipVerdict`, `load-rules.ts:219-226`); harmless, since every reader of the list filters round 2 (`worklist.store.ts:994`, `assessment.service.ts:4208`) (JD-7).
3. **Backfill (FR-3).** On `onApplicationBootstrap`, not awaited, pages of 50 in id order over rows where `entry_round = 2`, `previous_membership_id` is set and `changed_fields` is exactly the marker (`JSON_LENGTH = 1` and contains `"result_type_key"`). For each: read the current and the previous snapshot (previous `snapshot_sk` through `previous_membership_id`), compute `typeChangeFields`, write with `UPDATE … WHERE id = ? AND JSON_LENGTH(changed_fields) = 1 AND JSON_CONTAINS(changed_fields, '"result_type_key"')`. A snapshot read that throws → row left as is, `type_change_backfill_failed` with ids, retried next start. When the computed list is still the marker alone, the backfill skips the write and counts the row. Only an overflow can produce this, because `general.result_type` is a `*` field whose value follows the type (P-11). Such a row is read again on the next start: a bounded cost, made visible by the end-of-run log `type_change_backfill_done scanned=… repaired=… still_marker=… failed=…` (counts only, JD-6). That log also gives the PROD count proposal Q-1 asks for. The previous snapshot is the previous membership's `snapshot_sk`, the same one the loader compared (`take.previous`, `load-runner.ts:565`, `:703`). Relock writes `reporting_field_changes` and never rewrites `changed_fields` (`relock.service.ts:342`), so the two never race (JD-9). Shutdown follows the copied pattern (`beforeApplicationShutdown` waits for the row in hand).
4. **Readers (FR-2).** No change: `annotateForRound` marks `updated` from the list, `previousValuesOf` builds Before from the listed keys, `effectiveOf` does not carry green on a listed key, and the worklist lead-pending classes (`lead-pending.sql.ts:93`, `JSON_CONTAINS` of the field key) stop counting a changed field as "accepted unchanged" (JD-2). Until the backfill has run on a server, legacy rows still read as today in all four. Tests pin each with a type-changed fixture.
5. **Rollout (proposal R-3, JD-8).** Once the backfill runs, a field in an open round 2 that was carried green but changed with the type turns pending. This is the correct state. A stored mark always wins over the carried green, so finished assessments do not move. The end-of-run log gives the count per server, and Santi decides whether to warn the Leads.

Backend route: data → nestjs-data (backfill store, conditional write); ingestion → project conventions (`server/src/ingestion/AGENTS.md`); tests → nestjs-testing.

## Frontend / UX Component Architecture

`then`/`now` are display strings, and `then` comes from a copy that is cut when it is too large (`valueTruncated`, `review.mapper.ts:779`, `:786`). They are not used for the guard (JD-1). The guard compares the **raw** values instead: the comment's `valueCopy.value` against the field's current value, in canonical form. `unchanged` becomes `mode === 'lead' && acceptedButSame(f, t) && (t.valueTruncated || sameValue(t.valueCopy.value, f.value))`. A cut copy cannot prove a change, so it keeps today's rule (it trusts the server's `updated`). `acceptedUnchangedOf` (`:715-716`), `threadOpen` (`:1028`, `:1230`) and the ToC section icon (`review-toc-section.html:36`) read `t.unchanged` / `acceptedUnchanged`, so they follow. The worklist "accepted unchanged" chip comes from server SQL (JD-2), not from this mapper. No template, copy or style change.

## Shared Contracts or Package Extensions

`typeChangeFields` is exported from `load-rules.ts` and used by the loader and the backfill only.

## Design Decisions

| ID | Decision | Rejected | Why | Reqs |
|-|-|-|-|-|
| DD-1 | Fix the stored list, not each reader | Compute on read (option A) | Writes (sign-off, decisions) use the carried green and must not read DynamoDB (NFR-1, P-6) | FR-1, FR-2 |
| DD-2 | Count only the current snapshot's keys | Union of both types | The union can pass 96 (30 + 40 + 40); a key the new type lacks is not a round-2 field | FR-1 |
| DD-3 | Startup backfill, conditional write | Drizzle migration; manual script | SQL cannot read DynamoDB; the pipeline already restarts the app on TEST and PROD; precedent `lead-center-backfill.ts` (P-8) | FR-3 |
| DD-4 | Keep `result_type_key` as the first entry | Drop it | The worklist and SP view read "non-empty" (P-2); the marker keeps the type change recorded | FR-1 |
| DD-5 | Front guard on the raw values, skipped for a cut copy | Trust `updated` only; compare display strings | Defends an older server or a row not yet repaired; the display string of a cut copy never equals the value now (JD-1) | FR-4 |
| DD-6 | A missing earlier snapshot on a type change stores the marker, never fails the lot | Reuse the same-type `INTERNAL` | The type-change branch never failed before; a load must not regress (JD-5) | FR-1 |

**Reversion challenge (Step 2.3) — DD-1/DD-2 remove the "no read on a type change" shortcut. What does removing it break?** (1) The overflow it guarded: covered by DD-2 (≤ 71 entries) and the 96 fallback. (2) One more snapshot read per type-changed result in a load: rare, same parallelism and retries as the same-type path; a missing snapshot keeps today's outcome (DD-6). (3) The two specs that pin `['result_type_key']` (`load-runner.spec.ts:1382`, `:1411`): rewritten by T-1 (KZ-ingestion--timeline-sync-2). No unaddressed breakage.

## Budget

| Expected tasks | Expected LOC (prod / test) | Expected review rounds |
|-|-|-|
| 5 (4 code + 1 HITL) | ~180 / ~320 | 6 |

## Premise Ledger

Count: 11 premises — 10 verified, 1 `UNVERIFIED` (Low). Judgment-day round 1: `judgment.md`.
Blast-radius triggers: `live-path` (the Lead opens a round-2 result), `shared-state` (`changed_fields` is read by several readers), `consumer` (a stored field's content changes) — all fired, rows P-2, P-4, P-5.

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|-|-|-|-|-|-|-|
| P-1 | A type change stores only `['result_type_key']`, no value read | location | `server/src/ingestion/load-runner.ts:697-698` | bfd7db15 | No bug at the loader; DD-1 void (High) | — |
| P-2 | Readers of `changed_fields`: view `updated` by field key, carried green, Before values, earlier-snapshot read; worklist and SP view only test non-empty | shared-state | `git grep -n "changedFields\|changed_fields" -- 'server/src'` → `assessment-view.ts:748,835`; `assessment.service.ts:912-918,3646-3653,4210`; `worklist.store.ts:993-994`; `sp-view.store.ts:385`; `lead-pending.sql.ts:91,93` (per-field `JSON_CONTAINS`); `assessment.store.ts:838` and `round-two-rules.ts:102` carry the list; `relock.service.ts:332`, `sp-view.service.ts:636`, `assessment.service.ts:3890` call the rule on their own keys | bfd7db15 | A reader missed → FR-2 not met (High) | — |
| P-3 | A snapshot holds at most 70 keys (the catalog's largest type: 30 shared + 40) | data-env | `UNVERIFIED — confirm at source before relying on it`. Catalog count by `node` over `server/src/admin-config/field-config/fixtures/reporting-qa-catalog-2026.json` → `*:30, innovation_use:40, innovation_development:40, knowledge_product:39, innovation_package:35 …`; but snapshot `values` are the feed's object, unfiltered (`server/src/ingestion/reporting-results-feed.client.ts:251`) | — | The fallback to the marker fires; FR-1 degrades for that type (Low) | T-1 asserts the 96 fallback; T-5 (HITL) reads the backfill's `still_marker` count on TEST |
| P-4 | No code reads the marker string itself | consumer | `git grep -n "result_type_key'\]" -- 'server/src/**/*.ts' 'client/src/**/*.ts'` → only `load-runner.ts:677,698`, `load-runner.spec.ts:1382,1411` | bfd7db15 | A reader of the marker breaks (High) | — |
| P-5 | The 10336 reproduction runs the type-change branch | live-path | Load `compareWithPrevious` (`load-runner.ts:681`) → `:697` types differ → list → `open` → `annotateForRound` `changed.has` (`assessment-view.ts:835`) → `acceptedButSame` (`review.mapper.ts:709`). qatest read 21-dic: round 1 `policy_change`, round 2 `other_output`, prev membership 802 | bfd7db15 | Root cause not confirmed (High) | — |
| P-6 | Write paths get the carried green without a snapshot | other | `effectiveOf(assessments, membership)` (`assessment.service.ts:896-899`) takes no snapshot; called from `:775, :1312, :1864, :2106, :2781, :3303, :3349` | bfd7db15 | Option A would be viable (Low) | — |
| P-7 | Snapshot value keys are the view's field keys | data-env | Same-type `updated` works from the same set (`assessment-view.ts:835`); F-064 commits `a6b03a3e`, `c6f8fae2` guard ToC previous values | bfd7db15 | FR-2 needs a key map (High) | — |
| P-8 | A startup backfill pattern exists and is registered | existence | `server/src/assessment/lead-center-backfill.ts:126` (`onApplicationBootstrap`, not awaited); `assessment.module.ts:256-259` | bfd7db15 | DD-3 needs another vehicle (Low) | — |
| P-9 | The front already has value then and now per thread item | location | `client/src/app/pages/workspace/review/review.mapper.ts:786` (`then === now ? null : …`) | bfd7db15 | FR-4 needs a new field (Low) | — |
| P-10 | `changed_fields` CHECK is ≤ 96 entries | data-env | `server/src/database/drizzle/schema/timeline-results.ts:231` | bfd7db15 | The cap value changes (Low) | — |
| P-11 | `general.result_type` applies to every type and its value follows the type, so a type change always lists at least that key | data-env | Catalog entry `{"key":"general.result_type",…,"result_types":["*"]}` (`grep -o` over the 2026 catalog fixture); 10336 read: `general.result_type` 1 → 8 with the type change | bfd7db15 | The backfill re-reads more marker-only rows each start (Low) | — |
