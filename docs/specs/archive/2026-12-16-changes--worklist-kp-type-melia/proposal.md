# Proposal: show the KP type and MELIA on the worklist, and filter by them

| Field | Value |
|---|---|
| Type | Change |
| Deliverable | software |
| Spec Path | `changes/worklist-kp-type-melia` |
| Slug | `worklist-kp-type-melia`, from the argument |
| Stack (detected) | NestJS (`server/package.json`) → nestjs-feature, nestjs, nestjs-data, nestjs-testing · Angular (`client/package.json`) → angular-developer · Tailwind CSS (`client/package.json`) → tailwind-design-system |
| Approval Mode | gated |
| Proposal approved | Santi, 2026-12-15 ("si apruebo, sigamos con akili-specify"). D1–D3 and A1 decided by the coordinator session `onecgiar-qa-a1` on Santi's behalf |
| Source | qa-task-list QA-16 (Sara 1 + F-073: see the KP type on the board, filter by it, tell first from second review) and QA-17 (F-074, MG: filter KPs by MELIA; MELIA KPs need two assessors), relayed by Santi on 2026-12-15. Filter contract proposed by Yeck in Slack (2026-12-14 10:27). No Jira ticket. No Figma: back end only |
| Owner | Santi (back end). Front: Yeck (already on staging, hidden until the server sends `kp`) |
| Branch | `feat/worklist-kp-type-melia`, from `origin/staging` `fbd41d10`, worktree `D:\PRMS\onecgiar_qa-kp` |
| Depends on | none to start. Shares the worklist files with `changes/result-origin-new-updated` (QA-11, migration 0024) and `feat/lead-round-two-counts` (QA-03); both reach staging first |
| Parallel-safe | no: same worklist store, query DTO, row model and `timeline_results` schema as QA-11 |
| Migration | **0027** (assigned to Santi; 0024 QA-11, 0025 step-two, 0026 reopen). Landed as 0027; reopen landed as 0029 (2026-12-16) |
| Verified at | QA `origin/staging` `fbd41d10` |

## 1. Intent

Assessors and MG review Knowledge Products by kind: a Journal Article is not read like a Working Paper, and a MELIA KP needs two assessors. Today the worklist shows only "Knowledge product". This change gives each KP row its **KP type** and its **MELIA** flag, and lets the list be filtered by both.

The data already reaches QA at load. QA reads it to classify KPs and then drops it. This change keeps it.

## 2. Problem / Current Behavior

| # | Today | Source |
|---|---|---|
| C1 | Each loaded result carries every catalog value, `knowledge_product.type` and `knowledge_product.is_melia` included, and the whole `values` map is written to the DynamoDB snapshot | `server/src/ingestion/load-runner.ts:515-527` |
| C2 | The KP rule reads `knowledge_product.type` (text, "journal article") and `knowledge_product.is_melia` (true/1) to pick the KP group, then keeps only the group | `server/src/ingestion/kp-classifier.ts:96-117` |
| C3 | `knowledge_product.type` is a free **text** field in the 2026 catalog (no control list); `is_melia` is a boolean | `server/src/admin-config/field-config/fixtures/reporting-qa-catalog-2026.json` (`knowledge_product.type` `"type":"text"`; `is_melia` `"type":"boolean"`) |
| C4 | `timeline_results` stores `kp_group` (`not_in_qa`, `auto_checked`, `review`) but neither the type nor MELIA | `server/src/database/drizzle/schema/timeline-results.ts:107-110` |
| C5 | The worklist filters are status, program, result type, text, sort and page. No KP filter | `server/src/assessment/dto/worklist.query.ts` |
| C6 | `/worklist/options` returns programs, result types and statuses from the catalog, scoped by the caller's reviewer rows | `server/src/assessment/worklist.service.ts:512-551` |
| C7 | The row already says which round it is (`round`, F-036): round 1 = first review, round 2 = the Lead's second review | `client/src/app/core/api/assessment.models.ts:144-149` (front reads it); server row `round` in `worklist.service.ts` `WorklistRow` |
| C8 | The front (Yeck, on staging) already reads `row.kp: { type, isMelia, group } \| null`, shows the type and a MELIA pill, and hides both when `kp` is absent. It sends no `kpType` or `melia` filter yet and reads no `kpTypes` option yet | `client/src/app/core/api/assessment.models.ts:134-166`; `client/src/app/pages/workspace/results/results.mapper.ts:45-46` |
| C9 | Memberships already loaded (current timelines) have their type and MELIA only inside the snapshot. A title backfill already reads snapshots once at boot to fill a column added later | `server/src/assessment/title-backfill.ts:19-24` |

## 3. Proposed Outcome

- Every KP row carries `kp: { type, typeKey, isMelia, group }`; any other row carries `kp: null`.
- The list can be filtered by one or more KP types (`kpType=<key>,<key>`) and by MELIA (`melia=true`).
- `/worklist/options` offers `kpTypes: { key, label }[]`: the KP types present in the timeline, empty when the caller's scope has no KPs.
- Current timelines get the values too, from their snapshots, with no manual SQL.
- "First or second review" is already answered by `round` (C7) plus the MELIA pill; no new field (A1).

## 4. Scope

- **Migration 0027**: `timeline_results.kp_type varchar(255) NULL`, `kp_type_key varchar(64) NULL`, `kp_is_melia boolean NULL`. `NULL` = unknown or not a KP. No default, so no old row reads as "not MELIA".
- **Load** (round 1, round 2, early): write the three columns on the membership it creates, from `result.values`, only for `result_type_key = knowledge_product`.
  - `kp_type` = the trimmed text as Reporting sends it; empty → NULL.
  - `kp_type_key` = a stable slug of it (lower case, runs of non-alphanumerics → `_`, e.g. `journal_article`), so the filter key never carries commas or spaces.
  - `kp_is_melia` = true for `true`/`1`, false for `false`/`0`, NULL otherwise.
- **Backfill**: KP memberships with `kp_type_key` and `kp_is_melia` both NULL get them from their snapshot, once, on boot, in pages of 50, with conditional updates (the title-backfill pattern, C9).
- **Worklist row**: `kp` as above (`group` = `kp_group`).
- **Worklist filters**: `kpType` (csv of keys, max like `resultTypeKey`) and `melia` (`true` only, 400 otherwise, D2). Both return KP rows only (D3). AND with the other filters.
- **Options**: `kpTypes` = distinct `(kp_type_key, kp_type)` of the timeline's KP memberships inside the caller's scope (KP type allowed, programs allowed), sorted by label, empty when the caller sees no KPs (D1).
- OpenAPI, the front contract note for Yeck, and `docs/qa-context.md` (KP type and MELIA now shown).

## 5. Non-Goals

- Front-end work (Yeck). `client/` is not touched.
- Enforcing "MELIA needs two assessors" in the flow (assignment, sign-off counts). QA-17 asks only for the filter. Recorded as a follow-up idea.
- A new "first/second review" field: `round` covers it (C7).
- Changes to Reporting (`onecgiar_pr`): the data already comes in the feed.
- Re-classifying KPs or changing the snapshot or its hash.
- `melia_type` (the MELIA study type): not asked.

## 6. Affected Users, Systems, And Specs

| Who / what | Effect |
|---|---|
| Assessors, Lead assessors, TPB, PPU, QA Admin | See the KP type and MELIA in the list; filter by them |
| `server/drizzle` | Migration 0027 + rollback |
| `server/src/database/drizzle/schema/timeline-results.ts` | Three columns |
| `server/src/ingestion/kp-classifier.ts`, `load-runner.ts`, `loads.store.ts`, `loads.unit-of-work.ts` | Read and write the values at load |
| `server/src/assessment/` new `kp-backfill.ts` + `assessment.module.ts` | One-time backfill |
| `server/src/assessment/worklist.store.ts`, `worklist.service.ts`, `worklist.controller.ts`, `dto/worklist.query.ts`, `models/worklist.model.ts` | Row field, filters, options |
| Specs | `ingestion/step-1-loads` (KP rule), `changes/result-origin-new-updated` (same files, same pattern), the worklist specs behind `worklist.store.ts` |

## 7. Visual Reference

- Source: None.
- Notes: back end only. The front column, pill and filter are Yeck's and already on staging (C8).

## 8. Requirement Delta Preview

### ADDED Requirements

- A KP membership stores its KP type, type key and MELIA flag at load; a non-KP one stores NULL.
- KP memberships loaded before 0027 get the values from their snapshot once, without overwriting a value a load wrote.
- Each worklist row carries `kp` (`null` for non-KPs; values `null` when unknown).
- `GET /timelines/:id/worklist` takes `kpType` (csv of keys) and `melia=true`.
- `GET /timelines/:id/worklist/options` returns `kpTypes`.

### MODIFIED Requirements

- The worklist row and options payloads grow (additive); nothing existing changes meaning.

### REMOVED Requirements

- None.

## 9. Approach Options

| Option | How | For | Against |
|---|---|---|---|
| **A. Columns on `timeline_results` + backfill** (recommended) | Store at load, filter in SQL, backfill old rows from snapshots | Filter and paging stay in SQL, like QA-11; cheap reads; old timelines covered | A migration and a backfill job |
| B. Read the snapshot per row | Fetch `knowledge_product.*` from DynamoDB for each page | No migration | Cannot filter or page in SQL; one DynamoDB read per KP row per page |
| C. Columns, no backfill | Like A, only new loads | Smallest | Every timeline loaded so far shows no type and can't be filtered, which is exactly the data MG wants now |

## 10. Recommended Approach

**Option A.** It mirrors QA-11 (`is_replicated`, migration 0024) for the column, filter and row, and the title backfill for old rows. The key is a slug computed in TypeScript once at write time, so the SQL filter is a plain `IN` on `kp_type_key`.

## 11. Risks, Dependencies, And Open Questions

| # | Item | Plan |
|---|---|---|
| R1 | QA-11 and QA-03 touch the same worklist files and the schema; they merge first | Additive edits; merge `origin/staging` into this branch when they land; expect trivial conflicts in `worklist.store.ts`, `worklist.query.ts`, `timeline-results.ts`, `_journal.json` |
| R2 | Migration 0027 is generated on a base without 0024–0026; the drizzle snapshot/journal chain will conflict, and drizzle applies by `when` | Generate it with `drizzle-kit`, rename it to `0027_worklist_kp`; regenerate the meta snapshot after those land; keep its `when` above every entry on dev (design P-13, P-16) |
| R3 | KP type is free text from CGSpace: spelling variants ("Journal article" vs "Journal Article") | The slug lower-cases, so case variants share one key; the label shown is the most frequent spelling (or the first) per key |
| R4 | Backfill load on boot | Pages of 50, not awaited, conditional updates; KP rows only |
| D1 | `kpTypes` scope | **Decided** (coordinator `onecgiar-qa-a1` for Santi, 2026-12-15, per Yeck's Slack contract 2026-12-14): inside the caller's scope like the other option lists: the KP types of the timeline's KP memberships in the programs the caller can see; empty when the caller sees no KPs |
| D2 | `melia` values | **Decided** (same): only `true`; anything else is a 400. `melia=false` can come later if asked |
| D3 | KP filters and non-KP rows | **Decided** (same): both filters return KP rows only; a KP with an unknown type matches no `kpType` |
| A1 | "Identify first/second review" (QA-16) | **Assumption**, not blocking (same): covered by the existing `round` plus the MELIA pill (MELIA KPs are the ones that need a second assessor). No new field. To confirm with Ángel / Sara |

## 12. Success Criteria

- A new load stores the type, key and MELIA on each KP membership; a non-KP stays NULL (unit + e2e).
- After boot, an old KP membership with a snapshot has the values; a second run writes nothing.
- The worklist returns `kp` on KP rows and `null` elsewhere; `kpType` and `melia=true` filter as described; options list `kpTypes`.
- `npm run build`, lint and the server test suite green; OpenAPI e2e updated.
- On qatest, timeline 58's KPs show their type and the MELIA filter works.

## 13. Next Step

```text
/akili-specify changes/worklist-kp-type-melia
```
