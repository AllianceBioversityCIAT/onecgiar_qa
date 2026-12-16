# IRL / IUL reason check reads the level number (ITSM-1833) — Design

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-reason-level-number` |
| Status | Approved — Santi, 2026-12-06 |
| Depth | Lite · Bug Mode |
| Requirements | `requirements.md` (FR-1..FR-4, NFR-1..NFR-4) |
| Base commit | `de9a982` on `fix/ai-reason-level-number` (from `origin/staging`) |
| Stack skills | NestJS → `nestjs`, `nestjs-testing` · Angular → `angular-developer` |
| Backend route | Lead `nestjs` (change inside an existing module, no new endpoint, no persistence change); `software-architect/references/backend-routing.md` not read — not architecturally significant |
| Last updated | 2026-12-06 |

## 2. Executive Summary

The server becomes the single reader of the level number. One pure function maps IRL / IUL to their PRMS `_number` key and reads a 0–9 level from the snapshot values. The review field of IRL / IUL carries that level as a new optional member. The AI event route reads the same level from the snapshot to check the reason (FR-3) and to record `shown` (FR-4). The client stops guessing from `value` / `labels` and uses the member the server sends.

## 3. Architecture Overview

| Step | Where | What changes |
|---|---|---|
| 1 | `server/src/ai-suggestions/ai-config.ts` | Map `AI_LEVEL_FIELDS` member → `_number` key; pure reader `reportedLevelFrom(fieldKey, values)` → 0–9 or null |
| 2 | `server/src/assessment/assessment-view.ts` (`shape`) | IRL / IUL view fields gain `reportedLevel: number \| null`; other fields unchanged |
| 3 | `server/src/assessment/assessment.service.ts` | Public `snapshotValuesFor(membership)` over the private `snapshotOf` |
| 2b | `server/src/assessment/models/assessment.model.ts` (`AssessmentFieldModel`, :351) | Optional `reportedLevel` in the Swagger model |
| 4 | `server/src/assessment/ai-suggestions.service.ts` (`record`) | Inside the `shown` and `validated_above_ai` cases, on a level field only, read the snapshot once and pass the level to the rule / usage row (DD-3) |
| 5 | `server/src/assessment/ai-suggestions-rules.ts` (`checkAboveAi`) | Compare `validatedLevel` with the snapshot level, not `item.reportedValue`; null → `reported_level_mismatch` |
| 6 | `client/src/app/core/api/assessment.models.ts` | `AssessmentField.reportedLevel?: number \| null` |
| 7 | `client/src/app/pages/workspace/review/ai/ai-reason.ts` (`reportedLevelOf`) | Read `field.reportedLevel` (0–9 integer) else null; drop the `value` / `labels` reading |

## 4. Extended Directory Structure

One new test file: `server/src/assessment/ai-suggestions.service.spec.ts` (none exists today; `ai-suggestions-rules.spec.ts` is the only `ai-suggestions*` spec in `server/src/assessment/`). Test files to change:

| File | Why |
|---|---|
| `server/src/assessment/ai-suggestions.service.spec.ts` (new) | `record`: the level comes from the snapshot, the read happens only for level fields, and a snapshot miss gives `validated_above_ai` refused and `shown` null (DD-3, DD-5) |
| `server/src/ai-suggestions/ai-config.spec.ts` | Map and reader (DD-1) |
| `server/src/assessment/assessment-view.spec.ts` | `reportedLevel` on IRL / IUL only (DD-2) |
| `server/src/assessment/sp-view/` specs | SP JSON carries the member; CSV unchanged (DD-2) |
| `server/src/assessment/ai-suggestions-rules.spec.ts:288-338` | `checkAboveAi` takes the snapshot level (DD-4) |
| `server/test/ai-suggestions.e2e-spec.ts:350, 372, 494, 707, 729` | Fixtures drive refusals with `reportedValue` and assert `shown` `reportedLevel` (:372, :707); they need snapshot `_number` values (DD-4, DD-5) |
| `client/src/app/pages/workspace/review/ai/ai-reason.spec.ts:103-133` | Hotfix cases rewritten (DD-6) |
| `client/src/app/pages/workspace/review/ai/review-ai-hook.spec.ts:225-228` and the other raw-value cases | Raw `value` no longer gives a level (DD-6) |

## 5. Data Model

No schema change. Stored usage rows are not rewritten (NFR-2). Snapshot `values` already hold every key PRMS sends (P-4).

## 6. API Design

`GET …/timelines/:t/results/:r/assessment`: each IRL / IUL field gains `reportedLevel` (integer 0–9 or `null`). Additive; absent on every other field. `POST …/ai-suggestions/:id/events`: same body; `validated_above_ai` is now checked against the snapshot level. Error code unchanged (`reported_level_mismatch`).

## 7. Backend Module Design

- **DD-1 — One reader, on the server.** The map and the reader live beside `AI_LEVEL_FIELDS` so the list and its mapping cannot drift. Keys, from PRMS `qa-catalog.en.md`: `innovation_dev.readiness_level` → `innovation_dev.readiness_level_number` (v1.40); `innovation_use.use_level.innovation_use_level` → `innovation_use.use_level.innovation_use_level_number` (v1.36). Valid level = integer 0–9 (same test as `levelOrNull`, `ai-suggestions.service.ts:293-300`). Rejected: reading the number on the client from the view (the `_number` field can be Hidden by the config and dropped: `fieldOf` returns null when `modeOf` gives none, `assessment-view.ts:274-278`, and unknown keys at `:317-318`; and the server would still need it for FR-3).
- **DD-2 — The level rides on the level field.** `shape` adds `reportedLevel` only when the field key is in `AI_LEVEL_FIELDS` (conditional spread, like `required`), so field objects of every other key stay byte-identical and existing equality tests on them hold. Round 2 keeps it: `annotateForRound` spreads the field (`assessment-view.ts:695, 720`). The SP view also gets it: `withComments` spreads `...field` (`sp-view.service.ts:418-421`). This is accepted, because the level comes from the same snapshot that the SP view already reads. The SP CSV reads named members only, so it does not change. A test pins both.
- **DD-3 — The AI route reads the snapshot only when it needs it.** The read happens inside the `shown` and `validated_above_ai` cases of `record`, after the item lookup, and only for a field in `AI_LEVEL_FIELDS`. An unavailable item and a non-level field pay nothing (NFR-4: at most one read per event). `copied` / `comment_saved` and the `list` route read nothing new. **Snapshot miss:** `snapshotOf` throws a plain Error (`assessment.service.ts:3344-3349`). `record` catches it, logs `ai_level_snapshot_missing membership=<id>` at error level, and uses a null level: `validated_above_ai` is then refused with `reported_level_mismatch`, and `shown` records null. A missing snapshot is a defect elsewhere; a usage event must not turn it into a 500. Because `shown` is stored once (DD-5), a null written during a miss stays for that suggestion. The service spec covers the miss path for both events.
- **DD-4 — `checkAboveAi` takes the reported level as an argument.** Signature: the item (field key, AI level) plus the snapshot level; the item's `reportedValue` is no longer read by it. Null level → `reported_level_mismatch` (FR-3, FR-2). The order of refusals stays: field, AI level, reported level, difference, reason.
- **DD-5 — `shown` records the snapshot level** (`reportedLevel` of the usage row, `ai-usage.store.ts:33, 75`), null when FR-2 applies (FR-4). `aiLevel` stays from the item. `shown` is stored once per suggestion (`uq_ai_usage_once`); a repeat returns `duplicate` (`ai-usage.store.ts:81`). So a suggestion shown before the fix keeps its old row, and the FR-11 count (`ai-usage.store.ts:155-160`, `reportedLevel >= aiLevel + 2`) is right for new `shown` rows only. Accepted (NFR-2).

## 8. Frontend / UX Component Architecture

- **DD-6 — The client trusts the server member only.** `reportedLevelOf` returns `field.reportedLevel` when it is an integer 0–9, else null. Absent member (an older server during a deploy) → null → no dialog, which is today's hotfix behavior. `needsReason`, the dialog and `recordReason` are unchanged. No visual change.

## 9. Shared Contracts

- `AssessmentField` (client) and `ViewField` (server) gain one optional member. AI contract under `server/src/ai-suggestions/contract/**` untouched (NFR-1).

## 10. Design Decisions — reversion challenge (Step 2.3)

**DD-6 reverts the hotfix rule** "a field with labels gives no level; without labels the raw 0–9 value counts" (`bugfix/ai-reason-reported-level` FR-1/FR-2). Challenge — *what does removing it break?*
- With labels: the hotfix gave null; now the server level is used. Intended (FR-1).
- Without labels and a raw 0–9 value: the hotfix read the raw value; now null unless the server sends a level. Real IRL / IUL always carry labels (TEST capture 8565, hotfix `execution.md` G-1), so the no-labels branch only exists in unit fixtures. Breakage: the hotfix tests `ai-reason.spec.ts:103-133` and the hook tests that use raw values must be rewritten — owned by T-3.
- Deploy skew (new client, old server): member absent → null → no dialog. Same as today. No breakage.
Outcome: no real-data breakage; test rewrite scoped into T-3.

## 11. Premise Ledger

Count: 15 verified (P-3 and P-9 partial: their limits are stated in the row and settled by a task) · 2 `UNVERIFIED` (1 High, 1 Low).
Blast-radius triggers: `live-path` (names the Approve / Check all action), `shared-state` (changes the shared `shape` of every view field and the `checkAboveAi` rule), `consumer` (changes the assessment response shape and an exported function signature).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | The review field value is the raw snapshot value (row id) | location | `server/src/assessment/assessment-view.ts:261` `value: present ? values[field.key] : null`; view built from `snapshot.values` at `assessment.service.ts:2876` | de9a982 | DD-2 wrong place — High | — |
| P-2 | Live path: Approve / Check all → `ReviewAiHook.reasonAsk` (`review-ai-hook.ts:123-135`) → `reportedLevelOf(field)` (`:129`) → `needsReason` (`ai-reason.ts:13`) → `recordReason` → `POST events` → `AiSuggestionsService.record` (`ai-suggestions.service.ts:121`) → case `validated_above_ai` → `checkAboveAi` (`:204`) | live-path | the cited lines, read at base | de9a982 | DD-4 / DD-6 patch code the user does not reach — High | — |
| P-3 | The hook reads the API `AssessmentField` directly (no mapper drops members) | location | `review-ai-hook.ts:3, 60-63` `computed<ReadonlyMap<string, AssessmentField>>` built from `review.view()` sections. The store side (`review-store.ts`, filled from `api.view`) was not traced for a mapper | de9a982 | DD-6 needs a mapper change — Low | T-3 first step: confirm no store mapper strips `reportedLevel` |
| P-4 | The snapshot keeps every key PRMS sends | data-env | `server/src/ingestion/reporting-results-feed.client.ts:247` `const values = obj(o.values)` | de9a982 | DD-1 reads nothing — High | — |
| P-5 | PRMS key names and semantics (0–9 of the row, null when unset) | other | `onecgiar_pr/onecgiar-pr-server/docs/qa-catalog.en.md` change-log rows v1.36 (line 870) and v1.40 (line 873) | PRMS doc as read 2026-12-06 | DD-1 map wrong — High | — |
| P-6 | Shared state of `shape`: every view field of the review page and of the SP view goes through it | shared-state | `grep -rn "buildAssessmentView(" server/src --include=*.ts \| grep -v spec` → `assessment.service.ts:2872`, `sp-view/sp-view.service.ts:401`; `annotateForRound` spreads the field (`assessment-view.ts:695, 720`) | de9a982 | DD-2 leaks a member onto other fields or the SP CSV — Low | — |
| P-7 | Consumers of `checkAboveAi` | consumer | `grep -rn "checkAboveAi" server/src server/test --include=*.ts` → `ai-suggestions.service.ts:26,204`, `ai-suggestions-rules.spec.ts:11,288-338` | de9a982 | DD-4 breaks an unlisted caller — Low | — |
| P-8 | Consumers of `reportedLevelOf` | consumer | `grep -rn "reportedLevelOf" client/src --include=*.ts` → `ai-reason.ts:46`, `review-ai-hook.ts:8,129`, `ai-reason.spec.ts:4,103-133` | de9a982 | DD-6 breaks an unlisted caller — Low | — |
| P-9 | Consumers of the field shape that compare whole field objects | consumer | `grep -rln "notApplicable" server/src server/test client/src --include=*.ts \| grep -i "spec\|test"` → `field-config-diff.spec.ts`, `assessment-view-ppu.spec.ts`, `assessment-view-tpb.spec.ts`, `assessment-view.spec.ts`, `assessment.service.spec.ts`, `sp-view/sp-csv.spec.ts`, `test/assessment-round-two-ppu-reporting.e2e-spec.ts`, client `evidence-entry.spec.ts`, `review.mapper.judge.spec.ts`, `review.mapper.spec.ts`. The pattern finds whole field objects written out in tests; a strict-equality test that does not spell `notApplicable` is not found by it | de9a982 | A strict-equality test on an IRL / IUL field goes red — Low | T-1: run the server and client suites in full after DD-2 |
| P-13 | `snapshotOf` is private, and `AiSuggestionsService` already injects `AssessmentService` (no DI cycle from a new public method) | location | `assessment.service.ts:3337` `private async snapshotOf(`; `ai-suggestions.service.ts:67` `@Inject(AssessmentService) private readonly assessments` | de9a982 | DD-3 needs another way to reach the snapshot — Low | — |
| P-14 | The usage store accepts `reportedLevel` for any action, as a `tinyint unsigned` | location | `ai-usage.store.ts:33` `reportedLevel?: number \| null`, `:75` `reportedLevel: row.reportedLevel ?? null`; `schema/ai-suggestion-usage.ts:69` | de9a982 | DD-5 needs a store change — Low | — |
| P-15 | `shown` is stored once per suggestion; a repeat is `duplicate` | data-env | `schema/ai-suggestion-usage.ts:77-82` `unique('uq_ai_usage_once')`; `ai-usage.store.ts:81` `return 'duplicate'` | de9a982 | FR-4 would cover old suggestions — Low | — |
| P-16 | The SP view spreads every view field into its output; the SP CSV reads named members | shared-state | `sp-view/sp-view.service.ts:418-421` `withComments = (field) => ({ ...field, … })` | de9a982 | DD-2 leaks into the CSV — Low | T-1 SP test |
| P-17 | The assessment field has a Swagger model | consumer | `server/src/assessment/models/assessment.model.ts:351` `export class AssessmentFieldModel` | de9a982 | The API docs miss the member — Low | — |
| P-10 | The repo's catalog fixture has no `_number` key | data-env | `grep -c "innovation_use_level_number\|readiness_level_number" server/src/admin-config/field-config/fixtures/*.json` → `0` (catalog 2026.30) | de9a982 | A fixture contract test would be possible — Low | — |
| P-11 | TEST / PROD snapshots already hold `innovation_use.use_level.innovation_use_level_number` (2026.36 in PROD per brief); `readiness_level_number` appears only after 2026.40 deploys and a new load | data-env | `UNVERIFIED — confirm at source before relying on it` | — | IUL also gives null until a reload: the fix is inert, no false flag — High (decides whether the fix is visible after deploy) | G-1 HITL on qatest: Santi opens one IUL and one IRL result after a new load and reads `reportedLevel` in the response (owner: Santi) |
| P-12 | What the AI worker stores as `reportedValue` | data-env | `UNVERIFIED — confirm at source before relying on it` | — | Nothing: DD-4 / DD-5 stop reading it; only historical FR-11 rows depend on it — Low | Not needed for this spec; noted for the QA app team |

## 12. Budget (Step 2.4)

| Measure | Expected |
|---|---|
| Tasks | 3 |
| LOC | ~100 production + ~260 test (new service spec, e2e fixtures) |
| Review rounds | 1 per task (3), margin 1 |

Matches Lite depth (three small tasks across server and client).

## 13. Risks / Rollback

- Rollback: revert the branch merge; the hotfix behavior returns (no dialog). No data migration.
- Deploy order: server first is safe; client first is also safe (DD-6 skew).
- FR-11 counts: until catalog 2026.40 is deployed and the results are loaded again, IRL `shown` rows record null and drop out of the "reported 2+ above" count. Old rows keep their old values (DD-5).
