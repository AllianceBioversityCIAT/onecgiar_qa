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
