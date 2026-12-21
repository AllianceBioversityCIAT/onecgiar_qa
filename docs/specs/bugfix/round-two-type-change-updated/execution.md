# Execution — Round-2 fields of a result that changed type

## Document Control

| Field | Value |
|-|-|
| Spec Path | `bugfix/round-two-type-change-updated` |
| Branch | `fix/round-two-type-change-updated` (from `origin/staging` `bfd7db15`) |
| Approval Mode | gated |
| Leader | Claude Code, opus (T1) |
| Implementer / Reviewer | `akili-implementer` wrapper (T2) / `akili-reviewer` wrapper (T3) |
| Started | 2026-12-21 |
| Persona check | `akili doctor --agents` (v2.47.0): no blocking drift; `leader.primary-instructions` and `implementer.reporting` CUSTOM-EDITED (maintainer's call) |

## Task Execution History

### T-4: The card never says "Not changed" when the value changed — PASS

- Date: 2026-12-21
- Run in parallel with T-1 (client vs server boundary, no shared file).
- Attempts: 1
- Effort: medium. Skills: angular-developer, tdd (as listed in the task).
- Attempt 1
  - Files changed: `client/src/app/pages/workspace/review/review.mapper.ts`, `review.accepted-unchanged.spec.ts`, `review-view.accepted-unchanged.spec.ts`, `review-view.spec.ts`, `review.mapper.spec.ts` (all under `client/src/app/pages/workspace/review/`).
  - Pre-change consumer grep (`grep -rn "Not changed since round 1\|acceptedUnchanged\|unchanged:" client/src --include=*.spec.ts`): results-list counters only in `lead-decision-card.spec.ts`, `lead-decision-cell.spec.ts`, `results-view.spec.ts`, `results.mapper.spec.ts` (unaffected); note pins in `review-view.spec.ts:1832,1835,1841`, `review.accepted-unchanged.spec.ts` (several lines), `review.mapper.spec.ts:1367,1560`. The pins of the old rule now give the accepted comment a `valueCopy` equal to the field's value, so `updated` stays the only variable (KZ-ingestion--timeline-sync-2).
  - Red run (new tests first, on the unchanged mapper; 16 tests, 1 failed):
    ```
    × value then Outcome (3), value now Output (4), updated false: no note and no alert
    AssertionError: expected true to be false // Object.is equality
    review.accepted-unchanged.spec.ts:104:41
      expect(f.leadThread[0].unchanged).toBe(false);
    ```
  - Falsifier 1 (value condition removed): `× value then Outcome (3), value now Output (4) …` — 1 failed | 15 passed.
  - Falsifier 2 (`JSON.stringify` equality): `× equal objects whose keys come in a different order: still says it`, `× undefined now against null then: still says it` — 2 failed | 14 passed.
  - Implementer verification: `cd client && npx ng build && npx ng test --watch=false` → build exit 0; 186 files, 3420 passed, 1 skipped.
  - Evidence re-run (Leader inline, non-author): same command under Node v26.13.1 → `ng build exit 0`; `Test Files 186 passed (186)`, `Tests 3420 passed | 1 skipped (3421)` → **VERIFIED**.
  - Reviewer: **PASS** (lens checklist, medium). The guard needs `updated === false` and raw value then = value now (key-sorted, `undefined` ≡ `null`); a cut copy keeps today's rule. All five task cases are present, and neither disqualifier applies. `t.valueCopy` is required by type and by the DB (`assessment.models.ts:335`, `assessment-comments.ts:70` `notNull`), so it cannot throw. `acceptedUnchangedOf` (`:733`), `threadOpen` (`:1047`, `:1249`) and the template (`review-lead-thread.html:58`) all follow `t.unchanged`.
  - runtime events: none
- ADVISORY (not gating):
  - READABILITY: the local `sameValue` shares its name with `sp-format.ts`'s `JSON.stringify` export; a different name (`sameRawValue`) would avoid a wrong import later.
  - RELIABILITY: `canonical` keeps a nested `undefined` as `key: null`, so `{a: undefined}` ≠ `{}`; values parsed from JSON never hold `undefined`, so this is not a defect today.
- Not Done / Assumptions (Implementer, verbatim summary): the new tests assert at the mapper (`leadThread[0].unchanged`, `acceptedUnchanged`), not on rendered text for the 3→4 case, because the template prints the mapper's `unchanged`; `review-view.spec.ts:1832` still pins the rendered note on equal values. Raw numeric values 3/4 are used in a text-type fixture (the rule compares raw values). `review.accepted-unchanged.spec.ts` line endings were normalized to CRLF. No owed item, no blocker → not a continuation.
- spawns: implementer 26 calls, 118197 tokens, ended complete; reviewer 9 calls, 50483 tokens, ended complete
- Requirements covered: FR-4 (Scenario: Server still says not updated; BUT equal value; AND IT MUST for a cut copy)
- Decisions: none beyond the design. No skill deviation.
- Issues: the default shell Node is v20, which `ng` refuses; run the client with `PATH="/c/Program Files/nodejs:$PATH"` (Node v26).
- Running totals vs budget (5 tasks · ~180/~320 LOC · 6 rounds): 1/5 tasks, LOC 19 prod / 52 test (`git diff --stat`), 1/6 review rounds — within budget.
- Final verification: VERIFIED + Reviewer PASS.
