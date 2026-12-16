# KP type and MELIA on the worklist — Requirements

## 1. Document Control

| Spec path | Status | Ticket | Depth | Last updated |
|---|---|---|---|---|
| `docs/specs/changes/worklist-kp-type-melia` | Draft | QA-16, QA-17 | Standard (one migration, one load write, one backfill, one row field, two filters, one option list) | 2026-12-15 |

| Field | Value |
|---|---|
| Type / Deliverable | Change / software |
| AI Agent | no |
| Approval Mode | gated |
| Source | `proposal.md` (this folder), approved by Santi 2026-12-15, option A; D1–D3 and A1 decided by the coordinator session `onecgiar-qa-a1` for Santi |
| Verified at | `origin/staging` `fbd41d10` |
| Requirement IDs | `KPM-R-<n>`, `KPM-NFR-<n>` |
| Extends | `ingestion/step-1-loads` (load, KP rule) · the worklist (`GET /timelines/:timelineId/worklist`, `/worklist/options`) · `assessment/step-1-assessment` (title backfill pattern) |
| Front | Already on staging (Yeck): reads `row.kp: { type, isMelia, group } \| null`, shows the type and a MELIA pill, hides both when `kp` is absent. Filter UI to follow, on the contract of Slack 2026-12-14 10:27 |
| Migration | 0027 (assigned; 0024 QA-11, 0025 step-two, 0026 reopen). Landed as 0027; reopen landed as 0029 (2026-12-16) |

## 2. Executive Summary

Assessors and MG review Knowledge Products by kind, and MELIA KPs need two assessors. Reporting already sends each KP's type and MELIA flag in the load. QA keeps them on the membership (also for KPs loaded before this change, from their snapshot), returns them on each worklist row as `kp`, filters the list by `kpType` and `melia=true`, and offers the KP types the caller can see in `/worklist/options`. Nothing else in the QA flow changes.

## 3. Glossary

| Term | Meaning |
|---|---|
| KP | A result whose type key is `knowledge_product` |
| KP type | Reporting's `knowledge_product.type`, free text from CGSpace ("Journal Article", "Working Paper"…) |
| KP type key | A stable key derived from the KP type: lower case, every run of characters other than `a–z` and `0–9` replaced by one `_`, no leading or trailing `_`, at most 64 characters ("Journal Article" → `journal_article`). A type with no `a–z0–9` has no key |
| MELIA | Reporting's `knowledge_product.is_melia`: the KP is a MELIA product |
| KP group | The existing load classification `not_in_qa` / `auto_checked` / `review` (`timeline_results.kp_group`) |
| Unknown | A value QA does not know: `null` |
| Membership | One result in one timeline for one round (`timeline_results` row) |

## 4. System Context & Scope

Today (cited at `fbd41d10`):

- A load fetches every catalog value of each result it takes (`feed.details` is called without `fieldKeys`, `server/src/ingestion/load-runner.ts:486-490`) and writes the whole `values` map to the DynamoDB snapshot (`load-runner.ts:515-529`).
- The KP rule reads `knowledge_product.type` and `knowledge_product.is_melia` (true or `1`) and keeps only the KP group (`server/src/ingestion/kp-classifier.ts:96-117`).
- In the 2026 catalog `knowledge_product.type` is `"type":"text"` (no control list) and `knowledge_product.is_melia` is `"type":"boolean"` (`server/src/admin-config/field-config/fixtures/reporting-qa-catalog-2026.json`).
- Every load writes its memberships from one literal (`load-runner.ts:530-549`) through one insert that spreads it (`server/src/ingestion/loads.unit-of-work.ts:608-619` → `server/src/ingestion/loads.store.ts:983-999`).
- `timeline_results` keeps `kp_group` but not the type nor MELIA (`server/src/database/drizzle/schema/timeline-results.ts:107-110`). The journal ends at idx 23 (`server/drizzle/meta/_journal.json`).
- A boot-time backfill already fills a later column from the snapshot, in pages of 50, with a conditional update (`server/src/assessment/title-backfill.ts:19-24, 121-148`).
- The worklist filters are `status`, `programId`, `resultTypeKey`, `q`, `sort`, `dir`, `limit`, `cursor`; anything else is a 400 (`server/src/assessment/dto/worklist.query.ts:50-150`). The counters ignore the filters (`server/src/assessment/worklist.service.ts:420-421`).
- `/worklist/options` returns programs, result types and statuses, scoped by the caller's reviewer rows, reading no membership (`worklist.service.ts:512-551`).
- Each row already carries `round` (1 or 2) (`worklist.service.ts` `WorklistRow`; front `client/src/app/core/api/assessment.models.ts:144-149`).

### In scope
- Keep the KP type, its key and MELIA on each KP membership a load creates (migration 0027).
- Fill them once for KP memberships loaded before, from their snapshot.
- Return `kp` on each worklist row; filter by `kpType` and `melia`; offer `kpTypes` in the options.
- OpenAPI, a front contract note for Yeck, `docs/qa-context.md`.

### Out of scope
- The front end (Yeck).
- Enforcing "MELIA needs two assessors" in the QA flow (follow-up idea).
- A new "first / second review" field (A1: `round` + the MELIA pill).
- Reporting (`onecgiar_pr`), the snapshot, its hash, the KP rule, the counters, the SP view, the assessment view, the comments export.
- `knowledge_product.melia_type`.

## 5. Stakeholders / Personas

| Role | What they need |
|---|---|
| Assessor, Lead assessor, TPB, PPU, QA Admin | See each KP's type and MELIA in the list; filter by them |
| MG | Find the MELIA KPs (they need two assessors) |
| Yeck (front) | The keys his code already reads (`kp.type`, `kp.isMelia`, `kp.group`) plus the agreed `kp.typeKey`, `kpType`, `melia`, `kpTypes` |

## 6. Functional Requirements

### KPM-R-1: Keep the KP type and MELIA on each KP membership a load creates
Every membership a load creates (round 1, round 2, early move) SHALL store the KP type, the KP type key and MELIA read from the result's values at that load.

#### Scenario: A KP with both values
- GIVEN a KP whose values hold `knowledge_product.type: "  Journal Article "` and `knowledge_product.is_melia: true`
- WHEN the load writes its membership
- THEN it stores type `Journal Article` (trimmed), key `journal_article`, MELIA `true`

#### Scenario: Readings of MELIA
- GIVEN `knowledge_product.is_melia` is `true` or `1` → MELIA `true`; `false` or `0` → `false`; absent, `null`, `"true"`, `"yes"` or any other value → `null`
- BUT it must NOT read a non-boolean string as `true` or `false`

#### Scenario: Unusable type
- GIVEN `knowledge_product.type` is absent, `null`, not a string, empty or only spaces
- THEN the membership stores type `null` and key `null`
- AND IT MUST NOT fail the load, the lot, or the result

#### Scenario: Type with no key
- GIVEN a type with no character in `a–z0–9` (e.g. Cyrillic or CJK text)
- THEN the type is stored and shown, the key is `null`: it matches no `kpType` and is not offered in `kpTypes`

#### Scenario: Long type
- GIVEN a type longer than 255 characters
- THEN the stored type is cut to 255 characters and the key to 64 (a key cut at a separator loses its trailing `_`), and the load goes on

#### Scenario: Not a KP
- GIVEN a result of any other type
- THEN the membership stores type, key and MELIA `null`, whatever its values hold

#### Scenario: Fixed at load
- GIVEN a membership already written
- WHEN Reporting later changes the KP's type or MELIA
- THEN the membership keeps the values read at its load (like the snapshot); a later load writes its own membership with the new values

### KPM-R-2: Fill KP memberships loaded before this change
KP memberships whose type key and MELIA are both `null` SHALL get them once from their own snapshot, without manual SQL.

#### Scenario: Old KP membership
- GIVEN a KP membership written before migration 0027, whose snapshot holds a type and MELIA
- WHEN the server starts
- THEN, in the background, the membership gets type, key and MELIA by the rules of KPM-R-1
- AND the server start never waits for it

#### Scenario: Idempotent and safe
- GIVEN the backfill already ran, or a load wrote the values meanwhile
- WHEN it runs again
- THEN it writes nothing over a value already stored: a membership with any of the three values set is neither re-read nor written
- BUT it must NOT touch a non-KP membership, any other column, any snapshot or any hash

#### Scenario: Nothing to read
- GIVEN the snapshot is missing, or holds neither a usable type nor a readable MELIA
- THEN the membership stays `null` and the run goes on to the next row

#### Scenario: Shutdown and errors
- WHEN the server stops during the run → the run stops after the row in hand, before the pool closes
- WHEN a page or a snapshot read fails → the run ends, logged with counts and the error's class name only

### KPM-R-3: Return `kp` on each worklist row
Each worklist row SHALL carry `kp`: on a KP row an object `{ type, typeKey, isMelia, group }`, each value possibly `null`; on any other row `null`. The key is always present.

#### Scenario: Rows
- GIVEN a KP membership with type `Journal Article`, key `journal_article`, MELIA `true`, group `review`
- THEN its row reads `kp: { type: "Journal Article", typeKey: "journal_article", isMelia: true, group: "review" }`
- AND a KP with nothing known reads `kp: { type: null, typeKey: null, isMelia: null, group: <its group or null> }`
- AND a non-KP row reads `kp: null`
- AND every other field of every row is exactly what it is today

### KPM-R-4: Filter the worklist by KP type
The worklist SHALL accept `kpType`, comma-separated KP type keys.

#### Scenario: One or more keys
- GIVEN KP rows keyed `journal_article`, `working_paper`, an unknown-type KP and non-KP rows
- WHEN `kpType=journal_article` → only the `journal_article` rows
- AND `kpType=journal_article,working_paper` → both kinds
- THEN non-KP rows and unknown-type KPs are never listed under a `kpType` filter (D3)
- AND it combines with the other filters with AND; sort, paging and cursor work as for any filter
- AND repeated keys collapse

#### Scenario: Validation
- GIVEN `kpType=` empty, more than 50 values, or a value longer than 64 characters
- THEN the answer is 400 `VALIDATION_FAILED`
- AND a well-formed key that matches no row returns an empty page, not an error

### KPM-R-5: Filter the worklist by MELIA
The worklist SHALL accept `melia=true`.

#### Scenario: MELIA only
- GIVEN KP rows with MELIA `true`, `false`, `null` and non-KP rows
- WHEN `melia=true`
- THEN only the KP rows with MELIA `true` are listed
- AND it combines with `kpType` and every other filter with AND

#### Scenario: Any other value
- GIVEN `melia=false`, `melia=1`, `melia=` or `melia=yes`
- THEN the answer is 400 `VALIDATION_FAILED` (D2)

#### Scenario: Counters
- WHEN `kpType` or `melia` is set
- THEN the counters are unchanged (they ignore the filters)

### KPM-R-6: Offer the KP types in the caller's scope
`/worklist/options` SHALL return `kpTypes: { key, label }[]`: the distinct KP type keys of the memberships the caller's worklist lists in that timeline, filters ignored (D1).

#### Scenario: In scope
- GIVEN a timeline whose listed KP memberships carry `journal_article` (as "Journal Article" ×3 and "Journal article" ×1) and `working_paper`
- THEN `kpTypes` is `[{ key: "journal_article", label: "Journal Article" }, { key: "working_paper", label: "Working Paper" }]`, sorted by label
- AND a key's label is its most frequent stored spelling, case-exact ("Journal Article" and "Journal article" count apart); a tie goes to the first spelling by character code ("Journal Article" before "Journal article")
- BUT it must NOT include a key from a membership outside the caller's scope (a program, result type or round the caller's worklist does not list)

#### Scenario: Nothing to offer
- GIVEN the caller's scope lists no KP with a known type, or the caller has no enabled role
- THEN `kpTypes` is `[]`

#### Scenario: Existing lists
- THEN `programs`, `resultTypes` and `statuses` are exactly what they are today

### KPM-R-7: Document the contract
The OpenAPI document SHALL describe `kp` on the row, `kpType` and `melia` on the query and `kpTypes` on the options; the spec SHALL hand Yeck a front contract note.

## 7. Non-Functional Requirements

| ID | Requirement |
|---|---|
| KPM-NFR-1 | Additive and backward compatible: no existing row, query or option field changes; an older front ignores the new keys |
| KPM-NFR-2 | The page keeps its statement count with the filters in SQL (no per-row DynamoDB read); the options add at most one statement |
| KPM-NFR-3 | Migration 0027 only adds nullable columns with no default, and has a rollback; existing rows read `null` |
| KPM-NFR-4 | Logs carry counts only: never a type, a title or an error message |

## 8. Defect Classes and Gates

| Defect class | Gate |
|---|---|
| A reading rule wrong (trim, slug, MELIA truthiness, cuts) | Unit tests over the pure reading function (vitest) |
| The load forgets to write a column, or writes it for a non-KP | Load-runner unit test + `test/ingestion-loads.e2e-spec.ts` |
| The backfill overwrites or touches non-KPs | Backfill unit test + store SQL shape test (`toSQL()`) |
| Filter SQL wrong (non-KP or unknown leaks in, AND broken) | Store SQL shape test + in-memory store parity + `test/assessment-worklist.e2e-spec.ts` |
| Scope leak in `kpTypes` | Store SQL test (the scope predicate is in the statement) + e2e with an out-of-scope KP |
| Typed contract mismatch (row/store/model shapes) | `npm run build` (tsc stricter than vitest, which erases types) |
| Migration wrong on real MySQL, or a case-insensitive GROUP BY | No local DB (org rule): `schema.spec.ts` pins the column types and collation; the real migration and the label grouping are checked on the qatest walk at the HITL pause — accepted gap until then |
| A migration skipped by `when` order | Journal check before the merge to dev (design P-16) |
| Real Reporting values differ from the catalog (e.g. `is_melia` sent as `1`) | qatest walk on timeline 58's KPs at the HITL pause |

## 9. Requirement ID Index

| ID | Short name |
|---|---|
| KPM-R-1 | Keep KP type and MELIA at load |
| KPM-R-2 | Backfill old KP memberships |
| KPM-R-3 | `kp` on each row |
| KPM-R-4 | `kpType` filter |
| KPM-R-5 | `melia=true` filter |
| KPM-R-6 | `kpTypes` option in scope |
| KPM-R-7 | Contract docs |
| KPM-NFR-1..4 | Additive · SQL-only filters · nullable migration · count-only logs |
