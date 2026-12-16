# Lead "Accepted but not implemented" highlight → PPU (QA-02 a) — Execution Log

## Document Control

| Field | Value |
|---|---|
| Spec path | `changes/lead-not-implemented-highlight` |
| Approval mode | gated |
| Branch | `feat/lead-not-implemented-highlight` (staging merged in at `2ced737b` before T1; brings `feat/sp-export-all-rounds`, DD-7) |
| Leader | Claude Code, `opus` (T1 tier) |
| Implementer / Reviewer | `akili-implementer` (`sonnet`) / `akili-reviewer` (`opus`) wrappers |
| Persona drift | `akili doctor --agents` (v2.47.0) reports leader `test-harness`, reviewer `audit-checklist`, tester `context-alignment`/`prove-behavior` outdated; implementer current. Not fixed: a `--fix` run at 09:19 today was reverted (backups in `.agents/.backup/`); reported to Santi |
| Started | 2026-12-16 |

## Task Execution History

### T1 — Migration, enums, transitions, OpenAPI literals, DTO

- **Status:** PASS · 2026-12-16 · attempts: 1
- **Skills / effort:** nestjs-data, nestjs-feature, nestjs-testing · medium (as listed)
- **Attempt 1**
  - Files changed: `server/drizzle/0030_lead_not_implemented.sql` (new), `server/drizzle/meta/0030_snapshot.json` (new), `server/drizzle/meta/_journal.json`, `server/drizzle/rollback/0030_lead_not_implemented.down.sql` (new), `server/src/database/drizzle/schema/{assessment-comments,comment-decisions,schema.spec}.ts`, `server/src/assessment/{comment-transitions,comment-transitions.spec,round-two-rules}.ts`, `server/src/assessment/dto/decide-comment.body{,.spec}.ts`, `server/src/assessment/models/assessment.model.ts`, `server/src/assessment/comments-export/comments-export.rows.ts`
  - Migration: four `MODIFY COLUMN` with `not_implemented` last; `from_state` nullable, `to_state` NOT NULL. Journal idx 30, `when` 1797440907842 (> 0029's 1797389480792); snapshot `prevId` b145d1b7-4437-4428-b045-2415623a141a = 0029 `id`. drizzle-kit's reformat of journal idx 24/25 was reverted; only idx 30 appended.
  - Red run (pre-change): DTO spec `AssertionError: {"decision":"not_implemented"}: expected [ 'decision', 'body' ] to deeply equal [ 'body' ]` (`isIn`); transitions `expected [ …(34) ] to have a length of 37 but got 34`.
  - Falsifiers executed: member mid-list → `expected 'lead_sided_program' to be 'not_implemented'`; ppu transition dropped → `expected [ …(36) ] to have a length of 37 but got 36`; body rule dropped → `expected [] to deeply equal [ 'body' ]`.
  - Implementer gate: lint 0 errors; unit 7 failed (baseline: ai-contract 1, no-qa-tokens 5, schema 0019 `node:sqlite` 1) | 6256 passed; e2e 65 files / 1899 passed; build OK; IMPORT OK then expected env-validation error. `tsc` errors only in untouched spec files (baseline noise, not diffed).
  - Evidence re-run (Leader inline, non-author): **VERIFIED** — schema, transitions, DTO, comments-export, sp-export.rows specs: 1 failed (0019 baseline) | 447 passed; `test/openapi` e2e 22 passed; migration SQL and journal inspected.
  - Reviewer: **PASS** — scope matched; disqualifiers checked (spec reads committed SQL; `when` ordering vs every entry); falsifiers trace correctly.
- **spawns:** implementer 42 calls, 177242 tokens, ended partial (assumptions only, no owed item); reviewer 13 calls, 64393 tokens, ended complete
- **ADVISORY (4R, not gating):**
  - `AssessmentOwnCommentModel.choices` enum (`assessment.model.ts:354`) lists `not_implemented` though LNI-R-1 never offers it on the Lead's own comment → forward pointer to T8 (`front-contract.md` states it never appears on own comments).
  - `choices` prose (`assessment.model.ts:302`) omits the DD-6 "when the timeline has a PPU step" clause → forward pointer to T2/T3 `[advisory-grade]`.
  - Migration `when` checked against this branch only → re-check before merge to `dev`/`staging` (design §5, W-5).
- **Not Done / Assumptions (verbatim summary):** labels interim `Not implemented` / `Not implemented (to PPU)` (T8 owns final text); existing specs pinning the old state were edited to keep the gate green — transition count 34 → 37 with refusal rows, schema migration-file count → 29, "last journal entry is 0029" tests now pin 0030 or look up idx 29; `DecisionChoice` gained the value (no runtime path emits it yet); CRLF kept in edited files; no MySQL run.
- **Decisions:** the two edited inventory pins (transition count, 0029 "ends the journal") are deliberate edits under LNI-NFR-2 — intent kept, 0030 block takes over the "greatest when" check.
- **Requirements covered:** LNI-NFR-1; LNI-R-1 (DTO text refusal); LNI-R-8 (event columns accept the value).
- **Running totals vs budget:** tasks 1/8 (tripwire 10) · diff +228/−22 tracked + 3 new files (tripwire ~1,800 LOC) · review rounds 1 (tripwire 15).
- **Final verification:** VERIFIED + Reviewer PASS.

#### Forward pointers
- T2/T3: add the DD-6 PPU-step clause to the `choices` prose at `assessment.model.ts:302` `[advisory-grade]`.
- T8: `front-contract.md` states `not_implemented` never appears in own-comment `choices`.
- Before push to `dev`/`staging`: re-check migration 0030 `when` against any branch that landed a migration first.

### T2 — Pure rules

- **Status:** PASS · 2026-12-16 · attempts: 1
- **Skills / effort:** nestjs-testing, tdd · medium (as listed)
- **Attempt 1**
  - Files changed: `server/src/assessment/{round-two-rules,round-two-rules.spec,round-two-tpb-rules.spec,round-two-ppu-rules.spec,assessment-lead-scope.service.spec,assessment-view,assessment.service}.ts`, `server/src/assessment/models/assessment.model.ts` (+171/−21)
  - `isDecidable` gains a required 5th parameter `timelineHasPpuStep`; accepted-core round-1 → `['escalate','not_implemented']` / `['escalate']`. `isPpuDecidable` accepts `not_implemented`. `tpbFieldGreen(items, hasLiveNi)` returns `false` before the empty-items check. `isTpbDecidable` untouched.
  - Placeholder call-site values (behavior-preserving; real values wired later): `assessment-view.ts` ~634 and ~810 → `false` (T3); `assessment.service.ts:2624` decide → `false` (T3); `assessment.service.ts:2055` `tpbFieldGreen` → `false` (T6); `undecidedCommentFields` → `'core', false` (required states only, flag never matters).
  - Red run (pre-change): 6 failed — `AssertionError: expected [ 'escalate' ] to deeply equal [ 'escalate', 'not_implemented' ]` (×3); `expected [] to deeply equal [ 'ppu_done' ]`; `expected null to be false`; `expected true to be false`.
  - Falsifiers executed: flag ignored → `expected [ 'escalate', 'not_implemented' ] to deeply equal [ 'escalate' ]`; disagreed gets NI → `expected [ 'agree_program', 'escalate', …(1) ] to deeply equal [ 'agree_program', 'escalate' ]`; `hasLiveNi` ignored → `expected null to be false`.
  - Implementer gate: lint clean (pre-existing warning `schema.spec.ts:4052`); tsc 55 errors before / 55 after, none in touched files; unit 7 failed (baseline set) | 6584 passed; e2e 65 files / 1899 pass; build OK; IMPORT OK.
  - Evidence re-run (Leader inline): **VERIFIED** — `vitest run src/assessment`: 112 files, 2749 passed, 0 failed.
  - Reviewer: **PASS** — only the accepted-core branch changed; disqualifier satisfied (flag looped true/false); placeholders correct for T2 scope; every direct caller updated.
- **spawns:** implementer 37 calls, 144782 tokens, ended complete; reviewer reported on completion
- **ADVISORY (4R, not gating):** `scope: LeadScope = 'core'` default now precedes a required parameter (dead default); a few spec lines exceed Prettier width; `tpbFieldGreen`'s `hasLiveNi` must be the **per-field** flag (T6), not per-result, or every core field of a mixed result reads grey.
- **Decisions:** `round-two-ppu-rules.spec.ts` "offers nothing on a not_implemented comment" narrowed — it encoded the behavior LNI-R-5 replaces (deliberate edit under LNI-NFR-2). T1 forward pointer (DD-6 clause in `assessment.model.ts:302` prose) closed here.
- **Requirements covered:** LNI-R-1 Offered / Not offered (rule side); LNI-R-2 (green false); LNI-R-4 (TPB not offered); LNI-R-5 (PPU decidable).
- **Running totals vs budget:** tasks 2/8 · diff T1+T2 ≈ +399/−43 plus 3 new files · review rounds 2/15.
- **Final verification:** VERIFIED + Reviewer PASS.

#### Forward pointers
- T3: replace the `false` placeholders at `assessment-view.ts` ~634/~810 and `assessment.service.ts:2624` with the real `timelineHasPpuStep`.
- T6: replace the `false` at `assessment.service.ts:2055` with the **per-field** live-NI flag.
