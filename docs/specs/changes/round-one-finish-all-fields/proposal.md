# Round 1 Finish needs every field reviewed — Proposal

| Field | Value |
|---|---|
| Spec Path | `docs/specs/changes/round-one-finish-all-fields` |
| Slug | `round-one-finish-all-fields` — derived from free-text argument |
| Type | Change (business rule tightened on a shipped feature) |
| Deliverable | software |
| Stack (detected) | NestJS + Drizzle/MySQL (`server/package.json`) → nestjs, nestjs-data, nestjs-testing · Angular 22 (`client/package.json`) → angular-developer |
| Approval Mode | gated |
| Branch | `feat/round-one-finish-all-fields` (from `origin/staging`) |
| Owner | Santi |
| Source | Mariagiulia, QA - GROUP (Teams), 2026-12-19, on result 31444: "the assessment in round 1 is complete only if all fields are approved or commented". PROD check by Claude the same day (timeline 2, read only). Decision to make it strict: Santi, 2026-12-19 |
| Depends on | none |
| Parallel-safe | yes |
| Related | `archive/2026-12-15-assessment--step-1-assessment` (FR-15), `archive/2026-12-15-changes--round-one-shared-assessment` (FR-2, FR-6, FR-10), `changes/round-two-core-comments-only` |

## 1. Intent

In round 1, an assessor can click **Finish** only when **every Assessed field** is approved or has a live comment, core or not. Today only the core fields are checked. With the new rule, the Lead no longer gets results with fields nobody looked at.

## 2. Problem / current behavior

- **The Finish check only reads core fields.** `endOnFinish` refuses only a grey core field with no non-withdrawn comment (`server/src/assessment/assessment-rules.ts:53-70`). The round-1 sign-off calls it with the core states only (`server/src/assessment/assessment.service.ts:1325-1338`), then records the sign-off.
- **The front mirrors the server.** The footer names the fields that block Finish from `blocksFinish` (`client/src/app/pages/workspace/review/review.mapper.ts:1541-1543`); in round 1 that flag is set only for a grey, uncommented core field (fixture `review.field-state-fixture.ts:46`).
- **A strict check already exists, for another case.** After step 1 closes, an Admin's Finish uses `unreviewedKeys` over every Assessed field and refuses with 409 `ASSESSMENT_FIELDS_UNREVIEWED` naming them (`assessment.service.ts:1302-1309`, `assessment-rules.ts:80-91`). The front already handles that code (`review-store.ts:803-807`).
- **What the step-1 close does with the gaps.** A result with a live comment ends *Returned to program* whatever is left unreviewed, and the gaps are kept for the Lead (`assessment-rules.ts:100-107` `closeOutcome`, `keepUnreviewedKeys`).
- **PROD evidence (December testing batch, timeline 2, round 1, read 2026-12-19):**

| Result | Type | Assessor | Signed off (UTC) | Fields not approved nor commented |
|---|---|---|---|---|
| 31631 | Capacity sharing | Assessor LL | 02 Dec 22:21 | 19 of 26 |
| 31444 | Capacity sharing | Assessor LL | 02 Dec 22:28 | 12 of 23 |
| 31578 | Capacity sharing | Assessor LL | 02 Dec 22:32 | 14 of 23 |
| 31576 | Capacity sharing | Assessor LL | 02 Dec 22:35 | 18 of 23 |
| 31336 | Other output | Assessor LL | — | 12 of 16 |

  The other assessors of the batch left 0–2 fields per result (19 results with 0). None of the gaps was a core field, so Finish let them through.

## 3. Proposed outcome

- Round 1, step 1 in progress: Finish is refused while any Assessed field is grey with no live comment. The answer names those fields, and nothing is written.
- The footer names the same fields **before** the click, with a link to each card, as it does today for core fields.
- Round 2 (Lead), TPB and PPU keep their rules.

## 4. Scope

- Back: the round-1 sign-off check moves from "grey core, uncommented" to "any Assessed field grey with no live comment" (reuse `unreviewedKeys`). Refusal: 409 `ASSESSMENT_FIELDS_UNREVIEWED` (existing code; message adjusted to fit the assessor, see §11 Q-2).
- Front: in round 1, `blocksFinish` covers every Assessed field that is grey and uncommented. The footer copy says "field", not "core field".
- Tests that pin the old rule (KZ-ingestion--timeline-sync-2): `assessment-rules.spec.ts`, the finish service specs, `review.field-state-fixture.ts` and the mapper specs. The list goes in `design.md`.
- Swagger text of `POST …/assessment/finish` (`assessment.controller.ts:272`).
- `docs/qa-context.md`: the round-1 Finish rule.

## 5. Non-goals

- The **step-1 close** table (`closeOutcome`) does not change. A result someone commented on is still returned when the step closes, even with gaps. Those gaps keep going to the Lead.
- The Admin's Finish **after** the close keeps the FR-6 table.
- No change to round 2, TPB or PPU Finish, or to *Release as is*.
- No reminder or notification to assessors.
- Results already signed off are not reopened. Timeline 2 step 1 is closed, so the rule applies from the next batch (or after a step-1 reopen).

## 6. Affected users, systems, specs

| Who / what | Effect |
|---|---|
| Assessor (and Admin acting as Assessor, step 1 open) | Must approve or comment every field before Finish |
| Lead assessor | Gets fewer unreviewed fields from Finished results |
| `server/src/assessment` | `assessment-rules.ts`, `assessment.service.ts` finish path, errors, controller doc |
| `client/src/app/pages/workspace/review` | mapper `blocksFinish`, footer message, store error path |
| Specs | Modifies step-1-assessment FR-15 (round-1 part) and round-one-shared-assessment FR-2 |

## 7. Visual reference

- Source: None.
- Notes: no new screen. The footer's existing "Finish blocked" line and field links are reused; only which fields it lists and its wording change.

## 8. Requirement delta preview

### MODIFIED Requirements

- **FR-15 (round 1) / FR-2 sign-off:** Finish in round 1, step 1 in progress, SHALL be refused while any Assessed field (core or not, not marked Not applicable) is grey with no live comment, naming those fields; previously only core fields counted.
- **Footer:** in round 1 the fields that block Finish are every grey, uncommented Assessed field.

### ADDED Requirements

- None beyond the modified rule.

### REMOVED Requirements

- The round-1 use of 409 `ASSESSMENT_CORE_UNCOMMENTED`. Whether the code stays for round 2 / other callers is a design point (§11 Q-1).

## 9. Approach options

| Option | What | Trade-off |
|---|---|---|
| **A. Reuse `unreviewedKeys` + `ASSESSMENT_FIELDS_UNREVIEWED`** | Round-1 sign-off runs the same check the Admin-after-close finish runs | Smallest; one rule for "unreviewed" in round 1; front already handles the code |
| B. Widen `endOnFinish` to all fields in round 1 | Keep `ASSESSMENT_CORE_UNCOMMENTED`, change its input | Error name lies ("core"); round 2 shares the function, so more risk |
| C. Front-only block | Disable Finish in the page | Server still accepts it (API, stale tab); not a real rule |

## 10. Recommended approach

**Option A.** It reuses a check that is already in PROD for the Admin after the close, so "reviewed" means the same thing in both places (approved, or a live comment: not withdrawn, not deleted). The server stays the authority, and the front only changes which fields it names.

## 11. Risks, dependencies, open questions

- **Risk: assessors in the middle of their work.** Anyone who used to Finish with non-core gaps is now stopped. That is the intent. The footer names the fields, so they know what's missing.
- **Risk: "not applicable" or empty fields.** A field marked Not applicable is outside the Assessed set and does not block. An empty field still needs approve or comment. The PROD gaps had values (31578 had one empty). To confirm at design.
- **Risk: ToC section.** The ToC card counts a commented field as reviewed (F-009); it must use the same definition. Check at design.
- **Q-1:** Does round 1 still return `ASSESSMENT_CORE_UNCOMMENTED` anywhere after this? Default: no. Round 2 never used it (`ASSESSMENT_CORE_UNDECIDED`).
- **Q-2:** The `ASSESSMENT_FIELDS_UNREVIEWED` message mentions "Release as is", which is Admin-only. Default: a separate message for the assessor's case, same code.
- KZ-assessment--step-1-assessment-1: an open HITL task (qatest walk) gates the merge to `staging`.

## 12. Success criteria

- On qatest, an assessor with one non-core field grey and uncommented cannot Finish. The footer and the 409 name that field.
- With every field approved or commented, Finish records the sign-off as today.
- Round 2 Finish behaves exactly as before (existing specs green).
- `npx ng build` and the server test suite green.

## 13. Next step

```text
/akili-specify changes/round-one-finish-all-fields
```
