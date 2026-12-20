# Round 2 sync guard — Execution Log

## Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/round-two-sync-guard` |
| Branch | `feat/round-two-sync-guard` |
| Leader | Claude Code, `opus` (T1) |
| Implementer / Reviewer | `akili-implementer` (`sonnet`, T2) / `akili-reviewer` (`opus`, T3) |
| Approval Mode | `gated` in the spec; on 2026-12-19 Santi asked for an unattended run to the end of the spec, qatest walk included ("Continua esta spec hasta que termines todas las tareas…") — routine gates pass; HALT, Pivot, tripwire, `FATAL_FAIL` and destructive actions still stop |
| Started | 2026-12-19 |

## Pre-run notes

- **BA acceptances (2026-12-19, Santi, at execute start):** DD-5 (one message on Overview/Results), Q-2 (amber only while Round 2 is empty), Q-3 (reminder from the last working day). Recorded in `tasks.md` Document Control, `requirements.md` § 5 RSG-R-3 + § 7 + § 8, `design.md` DD-5. No requirement meaning changed (the defaults were already the written text).
- **Persona drift** (`akili doctor --agents`, v2.47.0): `reviewer.md` audit-checklist, `leader.md` test-harness and two `tester.md` sections OUTDATED (matched 2.30.0); `leader.md` primary-instructions and `implementer.md` reporting CUSTOM-EDITED. Not fixed on this spec branch (shared-file discipline: `.agents/` personas are applied on `staging`); reported to Santi.
- **Server unit baseline on this Windows box:** 7 failures in untouched files — `src/auth/no-qa-tokens.spec.ts` (×5, `\` path separators, e.g. `src\\auth\\cognito-auth.client.ts: createHmac`), `src/ai-suggestions/ai-contract.spec.ts` (manifest / CRLF), `src/database/drizzle/schema/schema.spec.ts` 0019 (`node:sqlite` missing). `npx tsc --noEmit -p tsconfig.json` errors only in unrelated spec/test files (31 files, none touched by this spec). Treated as the baseline for every server task.

## Task Execution History

### T-1: Timeline list carries `roundTwoHasResults` (admin-config) — PASS

- **Date:** 2026-12-19 · **Attempts:** 1 · **Final:** PASS (Reviewer, attempt 1)
- **Skills:** nestjs, nestjs-data, nestjs-testing, tdd (as listed) · **Effort:** medium
- **Attempt 1**
  - files changed: `server/src/admin-config/timelines/timeline-loads.ts`, `timelines.service.ts`, `timeline-response.ts`, `models/timeline.model.ts`, `timeline-loads.spec.ts`, `timelines.service.spec.ts`, `server/src/admin-config/AGENTS.md` (lines 36, 40 → "eight"), `server/test/support/in-memory-admin-config.ts`, `server/test/admin-config-timelines.e2e-spec.ts`
  - Implementer verification: lint pass · build pass · unit 6776 pass / 7 baseline failures · e2e 68 files, 1924 pass · tsc errors only in baseline files
  - Red run (before code): SQL spec log empty (`toHaveLength(1)`); answer `expected Set{} to deeply equal Set{ 12 }`; real-adapter count `expected 7 to be 8`; world-fake count `expected 7 to be 8`; list field `expected undefined to be true`
  - Falsifiers (run, reverted): (1) `gte(entryRound, 1)` → "asks once … for a membership of round 2" red (SQL regex mismatch); (2) `read()` passing `{ roundTwo: true }` → 4 red incl. "get, detail and the answer of an edit do not carry the field" (`expected [...] to not include 'roundTwoHasResults'`)
  - Pins: `timeline-loads.spec.ts` 7 → 8, `many.asked` 1 → 2 (50 ids each); `timelines.service.spec.ts` world fake 7 → 8 + `roundTwo:` entry, `calls` stays 1 (separate `roundTwoCalls`); e2e list exact shape + `roundTwoHasResults: false`, NFR-5 list 7 → 8; unchanged: "six, NoTimelineLoads"
  - Evidence re-run (Leader inline): lint pass, build pass, unit `7 failed | 6776 passed` (same 7 baseline), e2e `1924 passed`, tsc no error in changed files → **VERIFIED**
  - Reviewer: **PASS** — "T-1 conforms to spec … only `listByCycle` passes `{ roundTwo: true }` … Swagger text matches § 8 verbatim … count pins read on both required sources … RSG-N-1 holds."
  - runtime events: none
- **spawns:** implementer 82 calls, 168061 tokens, ended complete; reviewer 7 calls, 49685 tokens, ended complete
- **ADVISORY (not gating):** RISK — adapter filtering proven only by SQL shape over the stub driver; T-6 must check on qatest that a round-1-only timeline reads `false` and an early-moved one `true`. READABILITY — count spec distinguishes statements by `sql.includes('entry_round')`; `respond(rows, undefined, { roundTwo: true })` positional `undefined`. STABILITY — whitespace-only reformat of `setReportingIpsrPhase` in `in-memory-admin-config.ts` (formatter output, behaviour-neutral, kept). COVERAGE — assign response not pinned directly (same `read()` path).
- **Requirements covered:** RSG-R-1 (round-2 load counts, server), RSG-R-3 (moved early, server half), RSG-N-1, RSG-N-3
- **Decisions:** line-ending-only change to `server/src/assessment/__snapshots__/assessment-open-round-one.regression.spec.ts.snap` restored (empty diff); forward pointer → T-6: real-MySQL check of `withRoundTwo` (round-1-only → false, early-moved → true).
- **Running totals:** tasks 1/6 · LOC see commit stat · review rounds 1/8
