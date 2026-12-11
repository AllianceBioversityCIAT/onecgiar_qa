# Reopen step 1 after the close (F-060) — Execution Log

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | docs/specs/changes/reopen-step-one |
| Branch / worktree | `feat/reopen-step-one` · `D:\PRMS\onecgiar_qa-reopen` |
| Approval mode | gated (proposal Document Control) |
| Leader | Claude Opus 5.5 (T1) · Implementer `akili-implementer` wrapper · Reviewer `akili-reviewer` wrapper |
| Started | 2026-12-11 |

### Pre-flight (2026-12-11)

- **Persona drift** (`akili doctor --agents`, akili-specs v2.47.0): `implementer.md` CURRENT; `leader.md` primary-instructions + test-harness OUTDATED; `reviewer.md` audit-checklist OUTDATED; `tester.md` context-alignment + prove-behavior OUTDATED; `AGENTS.md:171` lists the retired `nestjs-expert`. Not fixed here: `.agents/` is a shared file and this is a spec branch (shared-file discipline). Reported to Santi; to be fixed on its own branch.
- **Environment:** Node is not on the session PATH; it lives in `C:\Program Files\nodejs` (v26.13.1). Commands prepend it. `server/node_modules` was missing in this worktree: `pnpm install --frozen-lockfile` run.
- **Staging merged in** (`a863dde9`): the branch was cut from `906b7ce6`; `origin/staging` (`bb08f31b`) now carries migration `0020_cycle_reporting_ipsr_phase`. Merged before T-2 so the new migration chains after 0020.
- **Migration number for T-2: `0022`.** `0020` is on `staging`; `0021_review_presence` is taken by `feat/review-presence` (worktree `D:\PRMS\onecgiar_qa-presence`, not pushed). Whichever of the two merges second re-checks the journal.
- **G-1 answers committed** (`a9a19343`): P-14a and P-14b answered yes by the Reporting team (via Santi); the Reporting TEST call, Q-2, N-2, P-15 and P-16 are still owed. G-1 stays `[ ]`.

### Baseline failures (server, start of T-2, tree `a863dde9`)

`pnpm lint` exit 0 · `pnpm build` exit 0 · `pnpm test --reporter=dot` exit 1: `Tests 6 failed | 5088 passed | 9 skipped (5103)`, `Test Files 2 failed | 151 passed | 2 skipped (155)`. All six are Windows path / line-ending failures:

1. `src/ai-suggestions/ai-contract.spec.ts` > AI worker contract copy (T-2, NFR-4) > every copied file matches the manifest of the synced worker commit
2. `src/auth/no-qa-tokens.spec.ts` > FR-17 … > the tree > scans the real source tree (a wrong path could pass vacuously)
3. … > the tree > signs no token in server/src
4. … > the tree > reads secrets only in their config file: COGNITO_CLIENT_SECRET (auth), DYNAMODB_SECRET_ACCESS_KEY (dynamodb), …
5. … > the tree > reads CLARISA_API_KEY only in config/catalogs.config.ts …
6. … > the tree > reads SP_ACCESS_API_KEY only in config/sp-access.config.ts … (`config\\sp-access.config.ts` vs `config/sp-access.config.ts`)

Gate for every task: no failing test beyond this list.

## 2. Task Execution History

### T-2: Add the reopen schema and migration — PASS (2026-12-11)

- **Final status:** PASS on attempt 1 · Review: full (conformance Reviewer; overrides b, f apply: stored field + shared table DDL).
- **Requirements covered:** NFR-6; data for FR-4, FR-5, FR-7, FR-8 (design § 5, DD-7, P-5, P-13, P-17).
- **Attempt 1**
  - Files changed: `server/drizzle/0022_reopen_step_one.sql` (new), `server/drizzle/rollback/0022_reopen_step_one.down.sql` (new), `server/drizzle/meta/0022_snapshot.json` (new), `server/drizzle/meta/_journal.json`, `server/src/database/drizzle/schema/{assessment-releases,assessment-audit-events,timeline-audit-events,index,schema.spec}.ts`, new `assessment-relocks.ts`, `timeline-reopens.ts`.
  - Implementer verification: `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot` → lint 0, build 0, `Tests 6 failed | 5101 passed | 9 skipped (5116)`; the 6 are the baseline.
  - Evidence re-run (Leader inline, non-author): same command → lint 0, build 0, `Test Files 2 failed | 151 passed | 2 skipped (155)`, `Tests 6 failed | 5101 passed | 9 skipped (5116)` → **VERIFIED**.
  - Observed reds (mutation applied to the committed SQL, reverted, hash-checked):
    1. `DROP INDEX uq_assessment_releases_assessment` moved above the plain index → `committed migration 0022 (reopen step one) > creates the plain index before the old unique key is dropped (P-17)`: `AssertionError: expected 10 to be less than 9`; `> follows the seven-step order of design 5`: `expected [ +0, 4, 7, 8, 10, 11, 12, 13, …(4) ] to deeply equal [ Array(12) ]`.
    2. `live_key` without `OR superseded_at IS NOT NULL` → `> gives live_key NULL for a release with superseded_at set`: `AssertionError: expected 7 to be null`; `> accepts a cancelled or superseded release plus a live one, and any number of dead rows`: `expected false to be true`; `> declares on the schema the same live_key expression…`: expression mismatch.
  - Reviewer: **PASS** — up script in the § 5 seven-step order, `live_key` STORED expression verbatim, old unique dropped last (P-17 holds: FK at `0009_assessment.sql:109`); down script lists the seven reverse steps with the "SAFE ONLY BEFORE THE FIRST REOPEN" header; the new tables carry every column § 5 and § 7 use; snapshot `prevId` chains to 0020; Disqualifier not triggered (the spec reads the expression and the UNIQUE from the committed SQL and feeds two live rows through it; MySQL's NULL-in-unique behaviour is simulated, gap recorded).
  - runtime events: none.
- **spawns:** implementer 52 calls, 159,035 tokens, ended complete; reviewer 9 calls, 60,414 tokens, ended complete.
- **ADVISORY (4R, recorded only):**
  - RISK: G-2 walk must check on TEST: (a) 0022 applies cleanly; (b) a second live release for one assessment is refused (ER_DUP_ENTRY); (c) a cancelled + a live row is accepted; (d) the down script runs on a copy before any reopen.
  - RISK: migration numbering — when `feat/review-presence` (0021) merges, re-stamp journal `when` strictly increasing and re-chain snapshot `prevId`, or the migrator skips it silently.
  - READABILITY: `ix_` (design § 5) next to `idx_` names; a comment would prevent a later "fix". `liveKeyExpr` IIFE runs `expect` at collection time.
  - RELIABILITY: no `(status, lease_until)` index on `assessment_relocks` for the T-6 claim; fine at ≤ 2,000 rows.
  - RESILIENCE: down-script pre-check SELECTs live only in comments.
- **Decisions made:** migration number 0022 (Leader, pre-flight); journal entry `idx` 21, tag `0022_reopen_step_one`, `when` 1797010271880 (strict maximum, asserted). drizzle-kit's generated SQL was replaced by a hand-written file in the § 5 order. Skills as listed (nestjs-data, nestjs-testing), effort high (DDL + key swap).
- **Issues encountered:** a `prettier --write` on the schema folder rewrote 33 untouched files (line endings); the Implementer restored them.
- **Budget running totals:** tasks 1/10 · production LOC ≈ 292 / ≈ 1,230 · test LOC ≈ 374 / ≈ 1,800 · review rounds 1 / ≈ 16 → within budget.
- **Final verification:** VERIFIED (above).
