# Proposal: show whether each result is new or an update

| Field | Value |
|---|---|
| Type | Change |
| Deliverable | software |
| Spec Path | `changes/result-origin-new-updated` |
| Slug | `result-origin-new-updated`, derived from the free-text argument |
| Stack (detected) | NestJS (`server/package.json`) → nestjs-feature, nestjs, nestjs-data, nestjs-testing · Angular (`client/package.json`) → angular-developer · Tailwind CSS (`client/package.json`) → tailwind-design-system |
| Approval Mode | gated |
| Proposal approved | Santi, 2026-12-14 ("si apruebo, sigamos"). The QA build starts after move-ahead-early reaches staging; the Reporting twin starts now |
| Source | MG in the Excel log and the group chat (2026-12-14), relayed by Yeck in Slack the same day ("NEW vs UPDATE"). Santi confirmed in Reporting that the `result.is_replicated` column exists. No Jira ticket yet |
| Owner | Santi (back end, QA and Reporting). Front: Yeck (label, column, filter) |
| Branch | `feat/result-origin-new-updated`, from `origin/staging` `a5045fd2`, in worktree `D:\PRMS\onecgiar_qa-origin` (move-ahead-early runs in the main checkout) |
| Depends on | Reporting adds `is_replicated` to `GET /api/qa/results` items (twin change in `onecgiar_pr`). Shares files with `changes/move-ahead-early` (see § 12) |
| Parallel-safe | no: same load and worklist files as move-ahead-early, and it needs migration 0024 |
| Verified at | QA `origin/staging` `a5045fd2`; Reporting `onecgiar_pr` `staging` (local, clean) |

## 1. Intent

Assessors and MG want to know, for each result in the QA list, whether it is **new** this year or an **update** of a result that already existed in an earlier phase. The old QA platform showed this. The new one does not.

Reporting already stores the flag (`result.is_replicated`). This change carries it to QA, stores it at load, and shows it in the list with a filter.

## 2. Problem / Current Behavior

| # | Today | Source |
|---|---|---|
| C1 | Reporting marks a result as replicated when it was copied from an earlier phase: the copy query selects `true as is_replicated` | `onecgiar_pr/onecgiar-pr-server/src/api/results/result.repository.ts:144`; column `result.entity.ts:472-478` (boolean, nullable, default `false`) |
| C2 | The original back-fill set `is_replicated` = "this `result_code` already had a row in an earlier version of the same module" | `onecgiar_pr/.../migrations/1694634071188-setIsReplicated.ts:7-11` |
| C3 | Reporting's QA list item carries only `result_id`, `result_code`, `program`, `result_type_key`, `submitted_at` | `onecgiar_pr/.../api/qa-catalog/qa-results.repository.ts:58-65` |
| C4 | The QA catalog has `general.is_replicated` only for innovation development, innovation use and innovation packages, from 2026 | `onecgiar_pr/.../api/qa-catalog/definitions/sections/general-information.ts:95,356-368` |
| C5 | QA's feed port and adapter read the same five list fields. `is_replicated` is not read | `server/src/ingestion/results-feed.port.ts:20-27`; `server/src/ingestion/reporting-results-feed.client.ts:194-203` |
| C6 | `timeline_results` has no column for it | `server/src/database/drizzle/schema/timeline-results.ts:92-152` |
| C7 | The worklist row already has a field called `updated`, but it means something else: "a round-2 re-entry whose fields changed since the previous round" | `server/src/assessment/models/worklist.model.ts:147-152`; `server/src/assessment/worklist.store.ts:680` |
| C8 | The worklist filters are status, program, result type, text, sort and paging. There is no origin filter | `server/src/assessment/dto/worklist.query.ts:51-140` |

## 3. Proposed Outcome

- Every QA list row says **New** or **Update** (Yeck's label), or says nothing when QA does not know.
- The list can be filtered by origin: new, update, or both.
- The value is read once, when the result is loaded, and stays fixed for that membership, like the snapshot.

## 4. Scope

**Reporting (`onecgiar_pr`), twin change:**
- Add `is_replicated: boolean` to each item of `GET /api/qa/results`. This is an additive change to the contract (ADR-004), read from `result.is_replicated`, with `NULL` sent as `false`.
- Bump the contract version in `qa-catalog.en.md` and add a repository test.

**QA (`onecgiar_qa`), this spec:**
- Feed port and adapter: read `is_replicated`. A missing or non-boolean value becomes `null`, so QA keeps working against an older Reporting.
- Migration **0024**: `timeline_results.is_replicated` boolean NULL. `NULL` means unknown.
- Load: store the value on the membership it creates. This covers round-1 loads, round-2 loads and early loads.
- Worklist: expose `isReplicated: boolean | null` on the row, and add the `origin` query filter (`new`, `updated`, comma-separated). Unknown rows show only when no origin filter is set.
- OpenAPI docs and front contract note for Yeck.

## 5. Non-Goals

- **Showing last year's values.** MG's question about «original values» is separate. QA already shows the round-1 value (F-064, Before/Now), and last year's value cannot be read because the catalog starts in 2026. Santi asks MG what she means.
- Changing the meaning of the existing `updated` flag (C7).
- Re-snapshotting or changing the snapshot hash.
- Any rule that treats new and updated results differently in the QA flow (fields, rounds, AI).
- Front-end work. Yeck owns the label, the column and the filter UI.

## 6. Affected Users, Systems, And Specs

| Who / what | Effect |
|---|---|
| Assessors, Lead assessors, TPB, PPU, QA Admin | See New/Update in the list and can filter by it |
| Reporting `GET /api/qa/results` | One additive field |
| `server/src/ingestion/**` (port, adapter, load-runner, loads.store) | Read and store the flag |
| `server/src/assessment/worklist.*`, `dto/worklist.query.ts`, `models/worklist.model.ts` | Row field and filter |
| `server/drizzle` | Migration 0024 |
| Specs | `ingestion/step-1-loads` (feed contract), `changes/move-ahead-early` (same files), the worklist specs behind `worklist.store.ts` |

## 7. Visual Reference

- Source: None.
- Notes: this change is back end only. Yeck designs the label, the column and the filter in the front.

## 8. Requirement Delta Preview

### ADDED Requirements

- Reporting's QA list item carries `is_replicated` (boolean).
- QA stores `is_replicated` on each new membership at load time. It is `null` when Reporting does not send it.
- The worklist row carries `isReplicated: true | false | null`.
- The worklist accepts `origin=new,updated`: `new` = `false`, `updated` = `true`. Both values = both. No filter = every row, including unknown ones.

### MODIFIED Requirements

- The feed list item contract (`results-feed.port.ts`) gains one optional field.

### REMOVED Requirements

- None.

## 9. Approach Options

| Option | How | For | Against |
|---|---|---|---|
| **A. List item + column (recommended)** | Reporting sends `is_replicated` in the list. QA stores it in `timeline_results` and filters in SQL | Known at load, before details. Filterable in SQL. One field, every result type | Needs a Reporting release and a migration |
| B. Catalog field for every type | Extend `general.is_replicated` to every result type and read it from the snapshot | Uses the existing details call | The snapshot lives in DynamoDB, so the worklist cannot filter on it in SQL; it would still need a column. Also changes the catalog |
| C. QA works it out alone | Compare the `result_code` with earlier cycles in QA | No Reporting change | QA has no data before its first cycle, so 2026 results would all look new. Wrong |

## 10. Recommended Approach

**Option A.** It is the smallest correct path: one additive field on each side, stored once, filtered in SQL. If Reporting has not deployed yet, QA reads `null` and nothing breaks.

## 11. Risks, Dependencies, And Open Questions

| # | Item | Proposal |
|---|---|---|
| R1 | **Name clash with `updated`** (C7). An "Updated" label next to the existing round-2 `updated` flag would confuse readers | Back end uses `isReplicated` and `origin`. Yeck picks labels that do not clash, for example "New / Update of 2025" against "Changed since round 1" |
| R2 | **Same files as move-ahead-early** (load-runner, loads.store, worklist). Doing both at once means merge conflicts | Start the QA build only after move-ahead-early reaches staging. The Reporting twin can start now |
| R3 | **Migration order.** Dev has 0021 and 0022. Move-ahead-early becomes 0023 | This one is **0024**, generated on top of whatever staging holds when it starts, with a `when` higher than everything before it |
| R4 | **Results already loaded** (December batch) get `null` | Q1 |
| Q1 | Should the results already loaded be filled in? | Recommend no for December (test batch). If MG wants it, run a one-off back-fill script like the 10-dic snapshot one: read the list per timeline and update the column |
| Q2 | Does `is_replicated` in Reporting mean "update" for **every** result type, or only for innovations? C1/C2 say every result copied from an earlier phase | Santi confirms with the Reporting data before the twin change |
| Q3 | What does MG mean by «original values»? | Santi asks MG. Out of scope here (§ 5) |
| Q4 | Jira ticket? | Santi adds one if it exists |

Kaizen: KZ-auth--user-management--core-2 applies. Size the tests from the gates (adapter, migration, load, worklist filter, e2e), not from a ratio.

## 12. Success Criteria

- A result copied from an earlier phase in Reporting shows `isReplicated: true` in the QA worklist after a load. A new result shows `false`.
- `origin=new` and `origin=updated` return the right rows. No filter returns the same rows as today.
- Against a Reporting without the field, loads still work and rows show `null`.
- Existing load and worklist test suites still pass, with no behaviour assertion edited.

## 13. Next Step

After approval, and once move-ahead-early reaches staging:

```text
/akili-specify changes/result-origin-new-updated
```

The Reporting twin can start now: `/akili-propose` in `onecgiar_pr` for the `is_replicated` list field.
