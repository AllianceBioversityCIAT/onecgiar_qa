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
