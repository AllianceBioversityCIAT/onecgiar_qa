# IRL/IUL reason check reads the level, not the option id — Tasks

> Bug Mode · Lite. Requirements: `requirements.md`. Design: `design.md` (gates G-1 done, G-2; DD-1…DD-3; Premise Ledger P-1…P-10).
> Branch: a new `fix/review-ai-reason-level` from `origin/staging` (not `feat/results-assessed-by`). Commits: `🐛 fix(review-page) …` with `[SPEC:bugfix/ai-reason-reported-level]`.
> **Pivot 2026-12-04** (G-1 failed, Santi: "Solo hotfix"): a field with labels gives no level. See `execution.md` § Pivot Record: T-1.

## Dependency graph

T-1 → T-2

## Coverage (scenario / clause → task)

| Requirement clause | Task |
|---|---|
| FR-1 · Captured case: "validated with no reason dialog" | T-2 (+ G-2 on qatest) |
| FR-1 · Captured case: "BUT it must NOT read `16` as the level" | T-1 (helper), T-2 (hook) |
| FR-1 · No labels (kept behavior) | T-1, T-2 |
| FR-2 · Out-of-range without labels: "validated with no dialog" | T-2 |
| FR-2 · Out-of-range without labels: "BUT it must NOT send `13` as a level" | T-1 |
| NFR-1 client only | T-1, T-2 (Disqualifier) |
| NFR-2 build green | T-2 |

## T-1: Add `reportedLevelOf` (labels → no level; raw value 0–9 only without labels)

- **Status:** [x]
- **Size:** S
- **Depends on:** none
- **Requirements:** FR-1 (BUT not `16`; no labels kept), FR-2 (BUT not `13`), NFR-1
- **Design refs:** design.md § Gates G-1 (done), DD-1, DD-2; P-1, P-5
- **Scope:**
  1. G-1 is done (captured 2026-12-04, quoted in `execution.md`). Use that capture as the fixture.
  2. Add the pure `reportedLevelOf(field)` to `client/src/app/pages/workspace/review/ai/ai-reason.ts`, following DD-1/DD-2: `labels` an object with at least one list → `null`; otherwise `levelOf(value)` kept only when it is an integer 0–9, else `null`.
  - Not touched: `levelOf` and its tests (`ai-reason.spec.ts:93-99`), `needsReason`, `server/**`.
- **Tests:** `ai-reason.spec.ts` — one `describe('reportedLevelOf')`: the captured IRL field (`value: 16`, `labels: { readiness_levels: { '16': 'Model/Early Prototype' } }`) → `null`; labels present and value `6` (an id ≤ 9) → `null`; no labels (`null`) and value `6` → `6`; no labels and value `'6'` → `6`; no labels and value `13` → `null`; no labels and value `'-1'` → `null`; no labels and value `null` / an array → `null`; `labels: {}` (no lists) and value `6` → `6`.
- **Verification:** `cd client && npx ng test --watch=false --include='**/ai-reason.spec.ts'`
- **Falsifier:** Make `reportedLevelOf` return `levelOf(field.value)` → "captured field → null" goes red (16 ≠ null), and so does "no labels, value 13 → null". Drop the 0–9 bound → "no labels, value 13 → null" goes red.
- **Red run:** predicted — greenfield artifact. The tests are written before the helper body (a stub returning `levelOf(field.value)`); the Implementer quotes the failing assertion (not a compile or import error) in its report.
- **Disqualifier:** Fixtures that use invented label text instead of the G-1 capture for the labelled case; a red that is a TypeScript or import error rather than a failed `expect`.
- **Consumers:** none yet (new export); T-2 wires it in.
- **Review:** checklist — a small pure function, with its edge cases enumerated in DD-1/DD-2.
- **Done when:** the red quoted; every listed case green; `levelOf` tests unchanged and green.
- **Skills:** angular-developer, tdd

## T-2: Use `reportedLevelOf` in the reason check (regression test first)

- **Status:** [~]
- **Size:** S
- **Depends on:** T-1
- **Requirements:** FR-1 (captured case; no labels kept), FR-2 (out of range → no dialog), NFR-1, NFR-2
- **Design refs:** design.md DD-1, DD-3, § Gates G-2, § Accepted residual risks (J-10); P-3, P-6, P-8, P-10
- **Scope:**
  1. **Regression test first** in `client/src/app/pages/workspace/review/ai/review-ai-hook.spec.ts`:
     - (a) the captured IRL field (`value: 16`, label `'Model/Early Prototype'`), AI 2 → `reasonAsk(IRL)` and `reasonAsk('*')` are `null`.
     - (b) no labels, value `13`, AI 2 → `null`.
     - (c) no labels, value `6`, AI 3 → asks with `6`. This is the existing fixture behavior.
     - Plus one round-2 case on the same map with the captured field (P-10).
  2. `review-ai-hook.ts:128`: `levelOf(field.value)` → `reportedLevelOf(field)`. Remove the import of `levelOf` if it becomes unused.
  3. Add the J-10 follow-up to `docs/ideas.md` (2026-12-04, author Santi, 🟡): "IRL/IUL reasons are off for fields with labels. Ask the AI worker to expose `reportedLevel` in the suggestion view so the reason can be asked again."
  4. **G-2** (HITL pause, after the branch is on qatest): Santi opens a result whose IRL has labels and an available AI suggestion, clicks Approve on IRL → validated with no dialog. The dialog still opens → **stop**: do not merge to `staging`.
- **Tests:** the cases above. Existing `review-ai-hook.spec.ts` and `review-view.spec.ts` (`:940` failure copy) stay green.
- **Verification:** `cd client && npx ng test --watch=false && npx ng build`
- **Falsifier:** Revert line 128 to `levelOf(field.value)` → case (a) goes red: `reasonAsk` returns `{ …, reportedLevel: 16 }` instead of `null` (`levelOf(16)=16`; `needsReason(IRL, 16, ai 2)` is true because 16 − 2 ≥ 2, `ai-reason.ts:18-20`). The Implementer must run it and quote it.
- **Red run:** case (a) on the current code, before step 2, is expected to fail with `expected { fieldKey: 'innovation_dev.readiness_level', aiLevel: 2, reportedLevel: 16 } to be null` (walked, not yet executed). The Implementer quotes the observed message and records any difference.
- **Disqualifier:** A red caused by fixture setup (a field missing from the view, or an AI suggestion not loaded) rather than by the `toBeNull` assertion. A green for case (a) with a fixture that has no `labels`, which cannot tell the old code from the new.
- **Consumers:** `grep -rnE "needsReason|levelOf|reasonAsk|reportedLevel" client/src --include=*.ts --include=*.html` → `ai-reason-dialog.ts:89,103`, `review-view.html:140,264,265`, `review-view.ts:199,287,367,370,379,387,391,393`. Specs: `ai-reason.spec.ts`, `review-ai-hook.spec.ts`, `ai-chip.indicative.spec.ts`. None change; the full `ng test` run covers them.
- **Review:** full — this is the behavior fix on the reviewer's validation path, and it is in production.
- **Done when:** the red (a) is quoted, then everything is green; `ng build` is green; `docs/ideas.md` has the follow-up; G-2 is passed and recorded in `execution.md` by Santi.
- **Skills:** angular-developer, tdd
