# IRL/IUL reason check reads the level, not the option id — Tasks

> Bug Mode · Lite. Requirements: `requirements.md`. Design: `design.md` (gates G-1, G-2; DD-1…DD-4; Premise Ledger P-1…P-10).
> Branch: a new `fix/review-ai-reason-level` from `origin/staging` (not `feat/results-assessed-by`). Commits: `🐛 fix(review-page) …` with `[SPEC:bugfix/ai-reason-reported-level]`.

## Dependency graph

T-1 → T-2

## Coverage (scenario / clause → task)

| Requirement clause | Task |
|---|---|
| FR-1 · Screenshot case: "validated with no reason dialog" | T-2 |
| FR-1 · Screenshot case: "BUT it must NOT read `13` as the level" | T-1 (helper), T-2 (hook) |
| FR-1 · Real gap: "dialog says level 5 and Save sends `validatedLevel: 5`" | T-2 (ask carries 5) + G-2 (POST on TEST) |
| FR-1 · Real gap: "AND IT MUST send only an integer 0–9" | T-1 |
| FR-1 · No labels (kept behavior) | T-1, T-2 |
| FR-2 · Unreadable label: "validated with no dialog" | T-2 |
| FR-2 · Unreadable label: "BUT it must NOT fall back to the raw id `13`" | T-1 |
| NFR-1 client only | T-1, T-2 (Disqualifier) |
| NFR-2 build green | T-2 |

## T-1: Capture the real IRL/IUL labels (G-1) and add `reportedLevelOf`

- **Status:** [ ]
- **Size:** S
- **Depends on:** none
- **Requirements:** FR-1 (BUT not `13`; AND IT MUST 0–9; no labels kept), FR-2 (BUT no fallback to the raw id), NFR-1
- **Design refs:** design.md § Gates G-1, DD-1, DD-2, DD-4; P-1, P-5
- **Scope:**
  1. **First step: G-1, settles P-1.** Santi captures on TEST (Network → the assessment view of one result with IRL and one with IUL) the `value` (and its JSON type) and the `labels` object (list keys and label text) of both fields. Quote them verbatim in `execution.md`. If labels are absent or carry no readable 0–9 level → **stop and report to Santi** (design § Gates).
  2. Add the pure `reportedLevelOf(field)` to `client/src/app/pages/workspace/review/ai/ai-reason.ts`, following DD-1/DD-2, with the level pattern written to the captured text (DD-4).
  - Not touched: `levelOf` and its tests (`ai-reason.spec.ts:93-99`), `needsReason`, `server/**`.
- **Tests:** `ai-reason.spec.ts` — one `describe('reportedLevelOf')` with fixtures copied **verbatim** from the G-1 capture: the captured IRL label → its level; a captured IUL label → its level; id `13` with a label carrying level 2 → `2`; a label with no level → `null`; a `null` label → `null`; the id in no list → `null`; two lists with different levels → `null`; value `null` / an array → `null`; no labels and value `6` → `6`; no labels and value `13` → `null`; no labels and value `'-1'` → `null`.
- **Verification:** `cd client && npx ng test --watch=false --include='**/ai-reason.spec.ts'`
- **Falsifier:** Make `reportedLevelOf` return `levelOf(field.value)` → "id 13 with a level-2 label → 2" goes red (13 ≠ 2), and so does "no labels, value 13 → null". Drop the 0–9 bound → "no labels, value 13 → null" goes red.
- **Red run:** predicted — greenfield artifact (observed in T-1). The tests are written before the helper body; the Implementer quotes the failing assertion (not a compile or import error) in `execution.md`.
- **Disqualifier:** Fixtures that use invented label text instead of the G-1 capture; a red that is a TypeScript or import error rather than a failed `expect`.
- **Consumers:** none yet (new export); T-2 wires it in.
- **Review:** checklist — a small pure function, with its edge cases enumerated in DD-1.
- **Done when:** G-1 capture quoted in `execution.md`; the red quoted; every listed case green; `levelOf` tests unchanged and green.
- **Skills:** angular-developer, tdd

## T-2: Use the label level in the reason check (regression test first)

- **Status:** [ ]
- **Size:** S
- **Depends on:** T-1
- **Requirements:** FR-1 (screenshot case; real gap; no labels kept), FR-2 (unreadable → no dialog), NFR-1, NFR-2
- **Design refs:** design.md DD-1, DD-3, § Gates G-2, § Accepted residual risks (J-10); P-3, P-6, P-8, P-10
- **Scope:**
  1. **Regression test first** in `client/src/app/pages/workspace/review/ai/review-ai-hook.spec.ts`, using the captured IRL value/labels from T-1:
     - (a) id `13`, level-2 label, AI 2 → `reasonAsk(IRL)` and `reasonAsk('*')` are `null`.
     - (b) a label with level 5, AI 2 → `reasonAsk(IRL)?.reportedLevel === 5`.
     - (c) a label with no readable level, AI 2 → `null`.
     - (d) no labels, value `6`, AI 3 → asks with `6`. This is the existing fixture behavior.
     - Plus one round-2 case on the same map (P-10).
  2. `review-ai-hook.ts:128`: `levelOf(field.value)` → `reportedLevelOf(field)`. Remove the import of `levelOf` if it becomes unused.
  3. Add the J-10 follow-up to `docs/ideas.md` (date, author Santi, 🟡): "Ask the AI worker to expose `reportedLevel` in the suggestion view."
  4. **G-2, settles P-2** (HITL pause): Santi, on TEST or qatest, opens one result whose label level is at least the AI level + 2, writes a reason and saves → 2xx and the field turns green. A 4xx `reported_level_mismatch` → **stop, Pivot**: do not merge to `staging`.
- **Tests:** the cases above. Existing `review-ai-hook.spec.ts` and `review-view.spec.ts` (`:940` failure copy) stay green.
- **Verification:** `cd client && npx ng test --watch=false && npx ng build`
- **Falsifier:** Revert line 128 to `levelOf(field.value)` → case (a) goes red: `reasonAsk` returns `{ …, reportedLevel: 13 }` instead of `null`. This was walked at 9459374: `levelOf(13)=13`, and `needsReason(IRL, 13, ai 2)` is true because 13 − 2 ≥ 2 (`ai-reason.ts:18-20`), so the hook returns the ask (`review-ai-hook.ts:128-131`). The Implementer must run it and quote it. Compile gate: pass a field where a number is expected → `ng build` red.
- **Red run:** case (a) on the current code, before step 2, is expected to fail with `expected { fieldKey: 'innovation_dev.readiness_level', aiLevel: 2, reportedLevel: 13 } to be null` (walked, not yet executed). The Implementer quotes the observed message in `execution.md` and records any difference.
- **Disqualifier:** A red caused by fixture setup (a field missing from the view, or an AI suggestion not loaded) rather than by the `toBeNull` assertion. A green with a fixture that has no `labels`, which cannot tell the old code from the new. G-2 judged on a result without a real gap: a 2xx there proves nothing about P-2.
- **Consumers:** `grep -rnE "needsReason|levelOf|reasonAsk|reportedLevel" client/src --include=*.ts --include=*.html` → `ai-reason-dialog.ts:89,103`, `review-view.html:140,264,265`, `review-view.ts:199,287,367,370,379,387,391,393`. Specs: `ai-reason.spec.ts`, `review-ai-hook.spec.ts`, `ai-chip.indicative.spec.ts`. None change; the full `ng test` run covers them.
- **Review:** full — this is the behavior fix on the reviewer's validation path, and it is in production.
- **Done when:** the red (a) is quoted, then everything is green; `ng build` is green; `docs/ideas.md` has the follow-up; G-2 is passed and recorded in `execution.md` by Santi.
- **Skills:** angular-developer, tdd
