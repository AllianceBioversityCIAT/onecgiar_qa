# Record an acting Admin's AI usage under its own role code — Proposal

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-usage-admin-role-code` |
| Type | Bug |
| Deliverable | software |
| Stack (detected) | NestJS (`server/package.json`) → nestjs, nestjs-data, nestjs-testing · Angular (`client/package.json`) → angular-developer (client not touched) |
| Approval Mode | gated |
| Branch | `fix/ai-usage-admin-role-code` (from `origin/staging` @ `d42692b`) |
| Source | Yeck's review of `fix/ai-events-acting-admin` (Slack, 2026-12-07, point 1) · Santi's decision 2026-12-07: "Separate role code" · `docs/specs/archive/2026-12-07-bugfix--ai-events-acting-admin/validation-report.md` W-1 |
| Depends on | `bugfix/ai-events-acting-admin` (archived; on `staging`) |
| Parallel-safe | yes — touches only the AI usage write path |
| Status | Approved — Santi, 2026-12-07 (Option B; no Jira ticket) |
| Last updated | 2026-12-07 |

## 2. Intent

Keep the AI metrics about assessors. Since `bugfix/ai-events-acting-admin`, an Admin acting as Assessor or Lead Assessor records AI usage. Those rows must be told apart from a real reviewer's, so the future shown-vs-copied metrics (P2-4193 / P2-4194) can include or exclude the coordinator on purpose.

## 3. Problem / Current Behavior

- An acting Admin's usage row stores the acted role: `aiAudienceOf` returns the `byAdmin` row's role (`server/src/assessment/ai-suggestions-rules.ts:53-56`), and `record` writes it as `roleCode: audience.roleCode` (`server/src/assessment/ai-suggestions.service.ts:161`). A real assessor's row and an acting Admin's row are identical.
- Admins open every result acting as the round's reviewer by default (F-035, `feat/review-admin-default-act-as`, merged to `staging`, Yeck 2026-12-07). The page posts `shown` as soon as the chip is visible (`client/src/app/pages/workspace/review/ai/ai-suggestions-store.ts:139`). So an Admin who only looks at a result logs a `shown` as an assessor.
- Usage is once per (suggestion, membership, step, action): unique `uq_ai_usage_once` (`server/src/database/drizzle/schema/ai-suggestion-usage.ts:77-82`); a repeat is a 204 no-op (`ai-usage.store.ts:61`, `'duplicate'`). The first writer wins the slot: if the Admin looks first, the real assessor's later `shown` (or `copied`, `validated_above_ai`) is not stored.
- Nothing reads `role_code` today: the only reader of the table, `ai-usage.store.ts`, uses it in no query (`marksFor` `:86-101`, `missingReasons` `:166`). There is no metrics report yet, so no stored data has been read wrongly.

## 4. Proposed Outcome

- An acting Admin's usage rows carry `ADMIN_AS_ASSESSOR` or `ADMIN_AS_LEAD_ASSESSOR`; a real reviewer's rows keep `ASSESSOR` / `LEAD_ASSESSOR`.
- An acting Admin's event never takes a real reviewer's slot, and the reverse (recommended option B).
- Everything else stays: the reason saves (204), the field validates, the missing-reasons check and the TPB copied marks keep counting the acting Admin, as decided on 2026-12-07.

## 5. Scope

- Server: the role code `record` writes for a `byAdmin` caller; the once-per-key rule (option B).
- One migration (option B: the unique key).
- Tests: the acting-Admin e2e cases from `ai-events-acting-admin` now expect `ADMIN_AS_*`; new cases for the slot.
- Docs: `docs/qa-context.md` (correct the 2026-12-07 decision), `server/src/assessment/AGENTS.md` header row, the `record` Swagger description.

## 6. Non-Goals

- No metrics report (P2-4193 / P2-4194 own that).
- No client change, no UI.
- No rewrite of rows stored before the fix (they are few, from qatest; none read yet).
- No change to who may write (that is `ai-events-acting-admin`).

## 7. Affected Users, Systems, And Specs

| Affected | How |
|---|---|
| QA Admin acting as reviewer | Rows labelled `ADMIN_AS_*`; no visible change |
| Real Assessor / Lead | Their events always stored, even after an Admin looked first (B) |
| Future AI metrics (P2-4193 / 4194) | Can filter the coordinator by `role_code` |
| `ai_suggestion_usage` table | New `role_code` values; unique key gains `role_code` (B) |
| Specs | Extends `assessment/ai-suggestions` (FR-8 usage), `bugfix/ai-events-acting-admin` (archived) |

## 8. Visual Reference

- Source: None
- Notes: server-only change, no UI.

## 9. Bug Diagnosis

### Observed Symptom

Not a crash — a data-quality defect found in review (Yeck, 2026-12-07): coordinator activity is stored as assessor activity, and can push a real assessor's event out of its slot.

### Reproduction Steps

1. As Admin, open a round-1 result with an AI suggestion (the page acts as Assessor by default).
2. The chip renders → `POST …/ai-suggestions/:id/events {action:'shown'}` → 204.
3. Expected: a row the metrics can tell from an assessor's. Actual: row `role_code = 'ASSESSOR'`.
4. As the assigned assessor, open the same result → `shown` → 204 `'duplicate'`, no row: the assessor's view is lost.

Covered by the existing e2e "acting ASSESSOR … recorded as ASSESSOR" in `server/test/ai-suggestions.e2e-spec.ts` (asserts `roleCode: 'ASSESSOR'` today) — UNVERIFIED for step 4 (no test posts the assessor after the Admin) — confirm at source in `/akili-specify`.

### Root Cause (confirmed)

`AiSuggestionsService.record` takes the role code from the audience (`ai-suggestions.service.ts:161`), and the audience has no notion of who is behind the row: `aiAudienceOf` returns `{ kind: 'reviewer', roleCode }` for a `byAdmin` row exactly as for a real one (`ai-suggestions-rules.ts:53-56`). The `byAdmin` flag exists on the access row (`scope.ts:60, 107`; helper `actsAsAdmin` `scope.ts:167-169`) but the AI path never reads it. The dedupe key has no role component (`ai-suggestion-usage.ts:77-82`).

### Blast Radius

| Check | Recorded as | Result |
|---|---|---|
| **Already fixed?** | `git log --all -i -G 'ADMIN_AS_\|byAdmin.*roleCode\|roleCode.*byAdmin' -- server/src` → only `df23435` (`leadsType`, unrelated); `git log --all -i --grep='ADMIN_AS'` → none | Not fixed |
| **Live path?** | `POST events` → `AiSuggestionsController.record` → `AiSuggestionsService.record` → `resolveForAi` (`assessment.service.ts:3217-3229`, returns `access`) → `aiAudienceOf` → `base.roleCode` (`:161`) → `AiUsageStore.record` (`ai-usage.store.ts:61`) | On the path (G-1 on qatest stored the Admin's `validated_above_ai` this way, 2026-12-07) |
| **Siblings on the same state** | Other records of an acting Admin mark it with a boolean: `assessment_comments.acted_as_admin` (`schema/assessment-comments.ts:77`), `comment_decisions.acted_as_admin` (`schema/comment-decisions.ts:57`), `result_assessments.finished_as_admin` (`schema/result-assessments.ts:68`); decision log `trace.actingRole = actingRoleOf(access)` (`assessment.service.ts:460, 809, 1772`) | The AI usage table is the only acting-Admin write with no marker — the fix closes the gap |
| **Downstream consumers** | `ai-usage.store.ts` (`record`, `marksFor`, `missingReasons` — none filter by role); `server/test/ai-suggestions.e2e-spec.ts` (acting cases assert `ASSESSOR` / `LEAD_ASSESSOR`); `schema.spec.ts:2591` (pins the `uq_ai_usage_once` DDL — option B); `server/src/assessment/AGENTS.md` header row; `record` Swagger text ("recorded as that role"); `docs/qa-context.md` 2026-12-07 decision; future P2-4193 / 4194 | Feeds scope |

Data / security: no access change. Rows already stored by acting Admins on qatest keep `ASSESSOR` (non-goal).

### Fix Strategy

Logic + data → `/akili-specify` (Lite) in **Bug Mode**, with a regression test red before the fix (acting Admin row stored as `ASSESSOR`).

## 10. Approach Options

| Option | What | Schema | Fixes the label | Fixes the slot | Cost |
|---|---|---|---|---|---|
| **A** — role code only (Yeck's) | `record` writes `ADMIN_AS_<role>` when `actsAsAdmin(access)` | none (`role_code` is `varchar(32)`) | yes | **no** — first writer still wins | ~10 LOC + tests |
| **B** — A + role code in the key | A, and `uq_ai_usage_once` becomes (suggestion, membership, step, dedupe_action, `role_code`) | index-only migration (drop + add unique); existing rows stay unique | yes | yes | A + 1 migration + rollback |
| **C** — boolean like the siblings | new `acted_as_admin` column (role code stays `ASSESSOR`), added to the key | column + index migration | yes (by column) | yes | largest; contradicts the "separate role code" decision |

## 11. Recommended Approach

**Option B.** It keeps Santi's decision (separate role code, the cheapest filter for the metrics), and closes the slot problem with an index-only migration while the table has no reader. Option A leaves a bias that grows with F-035: every Admin look before the assessor deletes the assessor's `shown`, so a metric that filters the Admin out would undercount. Option C is the most uniform with the siblings but costs a column and reverses the decision just taken.

Implementation sketch (for specify): `record` computes `roleCode = actsAsAdmin(context.access) ? \`ADMIN_AS_${audience.roleCode}\` : audience.roleCode`; migration `0018` swaps the unique index; rollback restores it (only safe while no Admin and reviewer rows share a narrower key — the rollback script must say so).

## 12. Risks, Dependencies, And Open Questions

| # | Item |
|---|---|
| R-1 | Migration on a shared table — `server/src/database/drizzle/schema/` is serial with any other schema task (leader.md boundaries). Santi owns `server/` and DB checks; Cris runs env/deploy for TEST/PROD |
| R-2 | Rollback of B fails if both an Admin and a reviewer row exist for one narrower key — the rollback must delete or merge `ADMIN_AS_*` duplicates first (document, do not automate) |
| R-3 | `missingReasons` and TPB `copied` marks would see two rows for one suggestion under B — confirm both still read as "at least one" (they use `EXISTS` / `inArray`; UNVERIFIED — confirm at source in specify) |
| R-4 | Test budget: size from the gates **and their fixture setup** (KZ-auth--user-management--core-2, recurrence noted in `docs/specs/kaizen/bugfix--ai-events-acting-admin.md` P3) |
| OQ-1 | Should an acting Admin's `copied` still light the TPB "copied by reviewer" mark? Recommended: yes (unchanged — the Admin did the reviewer's work) |
| OQ-2 | Jira ticket for this follow-up? (none known; P2-4193 / 4194 are the metrics tickets) |

## 13. Success Criteria

- An acting Admin's `shown` / `copied` / `comment_saved` / `validated_above_ai` rows read `ADMIN_AS_ASSESSOR` or `ADMIN_AS_LEAD_ASSESSOR`; a real reviewer's read `ASSESSOR` / `LEAD_ASSESSOR`.
- The reason still saves (204) and the field validates for the acting Admin (no regression of `ai-events-acting-admin`).
- (B) An assessor's event after an Admin's on the same suggestion and step is stored, and the reverse.
- `docs/qa-context.md` states the corrected decision.

## 14. Next Step

```text
/akili-specify bugfix/ai-usage-admin-role-code
```

Bug Mode (Lite): the regression test is the acting-Admin row stored as `ASSESSOR` (red before, `ADMIN_AS_ASSESSOR` after), plus — under B — the assessor-after-Admin slot case.
