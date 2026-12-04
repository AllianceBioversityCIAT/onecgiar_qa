# Execution — bugfix/ai-reason-reported-level

## Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-reason-reported-level` |
| Approval Mode | gated |
| Branch | `fix/review-ai-reason-level` |
| Leader | Claude Opus 5.5 (T1) |
| Started | 2026-12-04 |

## Task Execution History

### G-1 capture (T-1 step 1) — 2026-12-04

Captured by the Leader in Santi's logged-in Chrome session on qatest (TEST), admin view, timeline 51, round 1. The assessment response came from `GET https://qatest-serv.ciat.cgiar.org/api/v1/timelines/51/results/8565/assessment`.

Result 8565 "Test for Inno Dev in 2026" (Innovation development), field `innovation_dev.readiness_level`:

```json
{ "value": 16, "labels": { "readiness_levels": { "16": "Model/Early Prototype" } } }
```

- `value` JSON type: `number`.
- The label is a name with no level number. **G-1 failed** (design § Gates).
- IUL was not captured. That field is on Innovation use results, and 8565 has none. After the pivot below, every field with labels is handled the same way, so IUL needs no separate capture.
- Repo cross-check: `server/src/admin-config/field-config/fixtures/reporting-qa-catalog-2026.json` names the lists (`readiness_levels`, `use_levels`, `innovation_use_levels`) but holds no name → level mapping.

## Pivot Record: T-1

- **Blocker:** P-1 is false. IRL labels carry no 0–9 level, so DD-1/DD-4 (read the level from the label) have no input.
- **Alternatives presented to Santi (2026-12-04):**
  1. Hotfix only: a labelled field gives no level, so no reason is asked (recommended).
  2. A fixed name → level table in the client. Rejected: the scale is not in the repo, it breaks on renames, and P-2 is unverified.
  3. Wait for the AI worker to expose `reportedLevel`. Rejected for now: reviewers stay blocked.
- **Decision:** Santi, 2026-12-04: **"Solo hotfix"**.
- **Revised direction:** `reportedLevelOf(field)` returns `null` when `labels` has at least one list. Without labels it returns the raw value only when it is an integer 0–9. The reason ask comes back only once the AI worker exposes the level (J-10 follow-up in `docs/ideas.md`, T-2 step 3).
- **Spec amended (same commit):** `requirements.md` (Document Control pivot row, summary, scope, FR-1 rewritten, FR-2 scenario, defect gates); `design.md` (summary, G-1 result, G-2 replaced, DD-1 replaced, DD-4 removed, residual risks, P-1 settled false, P-2 moot, budget ~60 LOC); `tasks.md` (T-1 and T-2 rewritten to the hotfix). No ADR is affected (client-only bug fix).
- **Correction closure:** grep `label carrying level|Real gap|DD-4|validatedLevel: 5` over the spec folder. Hits left only in `proposal.md` and `judgment.md`, which are history.

### T-1: Add `reportedLevelOf` — PASS (2026-12-04)

- **Final status:** PASS · attempts: 1
- **Attempt 1**
  - files changed: `client/src/app/pages/workspace/review/ai/ai-reason.ts` (+13), `client/src/app/pages/workspace/review/ai/ai-reason.spec.ts` (+35/−1); plus the pivot amendments to `requirements.md`, `design.md`, `tasks.md` (same commit)
  - red run (stub `return levelOf(field.value)`): `AssertionError: expected 16 to be null` · `expected 6 to be null` · `expected 13 to be null` — Tests 3 failed | 19 passed (22)
  - falsifier A (body = `levelOf(field.value)`): 3 failed · falsifier B (no 0–9 bound): 1 failed ("reads no level outside 0-9 without labels") — restored
  - Implementer verification: `npx ng test --watch=false --include='**/ai-reason.spec.ts'` → 22 passed (22)
  - evidence re-run (Leader inline, non-author): same command → 22 passed (22) — **VERIFIED**
  - Reviewer: **PASS** (checklist; override (b), new exported symbol). DD-1 check `Object.keys(labels).length > 0` matches `FieldLabels` (`assessment.models.ts:190,305`); DD-2 bound only inside `reportedLevelOf`; all 8 cases present; fixture copies G-1 verbatim; falsifier counts traced and match.
  - runtime events: none
- **spawns:** implementer 17 calls, 93966 tokens, ended complete; reviewer 8 calls, 34268 tokens, ended complete
- **ADVISORY:** none
- **Requirements covered:** FR-1 (no id read as level; no labels kept), FR-2 (out-of-range → null), NFR-1
- **Decisions made:** environment — `node` not on PATH in this session; used `C:\Program Files\nodejs`; ran `npm ci` in `client/` (no new libraries). Execute-time spec edits: the pivot amendments listed in § Pivot Record: T-1.
- **Issues encountered:** qatest was unreachable on the first tries (curl timeout), reachable on retry.
- **Final verification:** 22 passed (22)
- **Running totals vs budget:** tasks 1/2 · LOC ≈ 48 (code 13, tests 35) / ~60 · review rounds 1/2 — within budget

### T-2: Use `reportedLevelOf` in the reason check — code PASS, waiting on G-2 (2026-12-04)

- **Final status:** `[~]`. The Reviewer PASSed the code; Done-when still owes **G-2**, Santi's HITL check on qatest.
- **Attempt 1**
  - files changed: `client/src/app/pages/workspace/review/ai/review-ai-hook.ts` (+2/−2: line 129 `levelOf(field.value)` → `reportedLevelOf(field)`; import `{ needsReason, reportedLevelOf }`, unused `levelOf` dropped), `client/src/app/pages/workspace/review/ai/review-ai-hook.spec.ts` (+48: cases a, b, c, round 2), `docs/ideas.md` (+5: J-10 follow-up, 2026-12-04, Santi, 🟡)
  - red run before the fix: 3 failed | 16 passed. (a) `AssertionError: expected { …(3) } to be null` · `+ Received: { "aiLevel": 2, "fieldKey": "innovation_dev.readiness_level", "reportedLevel": 16 }`. Difference from the walked prediction: (b) and round 2 also went red (13 and 16), which is expected now that values outside 0–9 are rejected; (c) green before and after.
  - falsifier (line 129 reverted): 3 failed | 16 passed. (a) 16, (b) 13, round 2 16. Restored.
  - Implementer verification: `npx ng test --watch=false` → 111 files, 1497 passed | 1 skipped; `npx ng build` → complete
  - evidence re-run (Leader inline, non-author): same commands → 1497 passed | 1 skipped; build complete; budget warnings (`qa-tokens.css` +163 B, initial bundle) come from files outside the diff — **VERIFIED**
  - Reviewer: **PASS** (full, checklist). The captured fixture is verbatim and the AI suggestion is loaded (case c proves it), so the red is on `toBeNull`; `'*'` and round 2 are covered; (c) kept; `docs/ideas.md` format and English OK; no `server/**`. Note: the line is 129, not 128 as tasks.md says (cosmetic).
  - runtime events: none
- **spawns:** implementer 14 calls, 96659 tokens, ended partial (Not Done / Assumptions: assumptions only, no owed item); reviewer 8 calls, 47488 tokens, ended complete
- **Not Done / Assumptions (verbatim from the Implementer):** "Round-2 case: I used a round-2 view with the captured field (value 16, labels, AI 2, core and not validated) and assert null for the field key and for `'*'`." · "Line endings: `git diff` warns that `docs/ideas.md` will go from LF to CRLF the next time Git touches it. I appended with LF."
- **ADVISORY:** none
- **Requirements covered:** FR-1 (captured case; no labels kept), FR-2 (13 without labels → no ask), NFR-1, NFR-2
- **Owed:** G-2. Once the branch is on qatest, Santi opens a result whose IRL has labels and an available AI suggestion and clicks Approve on IRL. Pass = validated with no dialog. Fail = stop, no merge to `staging`.
- **Running totals vs budget:** tasks 2/2 · LOC ≈ 103 in client code and tests (T-1 48 + T-2 50; +5 in docs) against ~60 · review rounds 2/2

### G-2 on qatest — PASS (2026-12-04)

Run by the Leader in Santi's Chrome session, at Santi's request ("pruébalo tú mismo… crea resultados en prtest y otro batch"). The build is on qatest through `dev` @ `4c567a2`.

- **Test data created on TEST (Santi asked for it):**
  - Reporting TEST (prtest) SP02, submitted:
    - **10206** "QA G-2 test - AI reason check on innovation readiness level". Evidence `https://www.cgiar.org/`; the AI marked IRL `unavailable: no_supporting_quote`, so it was not usable.
    - **10207** "QA G-2 test 2 - Chilli accessions resistant to leaf curl disease". Evidence `https://hdl.handle.net/10568/186786`, the handle of KP 10196. No KP was deleted.
  - QA TEST: complementary batch **"G-2 AI reason check test"** (timeline 53; SP02, Innovation development; step 1 opens 04 Dec 21:02 and closes 06 Dec). It holds 10206 and 10207.
- **Field under test:** 10207 `innovation_dev.readiness_level`, `value: 17`, `labels: { readiness_levels: { "17": "Semi-Controlled Testing" } }` (level 6 in Reporting, readiness picker).
- **AI suggestion:** `available`, `valueKind: level`, `suggestedValue: 5`, `signal: amber`, quote verified from the handle.
- **Old code would have asked:** `levelOf(17) = 17`, and 17 − 5 ≥ 2, so the dialog opens and the event POST fails at `@Max(9)`.
- **Action:** Act as Assessor → Approve on IRL.
- **Observed:**
  - No reason dialog.
  - The field shows **Validated**, and the counter went from 0 to 1 of 18 resolved.
  - Network: only `PUT /timelines/53/results/10207/assessment/validations` `{"validated":true,"fieldKeys":["innovation_dev.readiness_level"]}` → 200. No `ai-suggestions/…/events` POST.
- **Result:** G-2 **PASS**. It also confirms that the deployed qatest build carries the fix: the old build would have opened the dialog.
- **New fact (TEST):** the IRL option ids seen are 11 "Idea", 13 "Formulation", 16 "Model/Early Prototype" and 17 "Semi-Controlled Testing" (results 8605, 8568, 8565, 10207). The id is never the level.

### T-2 — closed PASS (2026-12-04)

- Reviewer PASS on the code (entry above), and G-2 PASS on qatest. T-2 is `[x]`.

## Summary

| Task | Result | Attempts | Review |
|---|---|---|---|
| T-1 `reportedLevelOf` | PASS | 1 | Reviewer PASS (checklist) |
| T-2 reason check uses it | PASS | 1 | Reviewer PASS (full) + G-2 PASS on qatest |

- Pivot at G-1 (labels carry no level), approved by Santi: "Solo hotfix".
- Budget: 2/2 tasks, ~103 LOC in client code and tests against ~60 (overrun reported, accepted by Santi), 2/2 review rounds.
- Follow-up: `docs/ideas.md`, 2026-12-04. The AI worker should expose `reportedLevel` so the reason can be asked again for IRL/IUL.
- Next: Yeck OK → `git merge --no-ff fix/review-ai-reason-level` into `staging`.
