# Validation Report — KP type and MELIA on the worklist

## 1. Document Control

| Field | Value |
|---|---|
| Spec | `changes/worklist-kp-type-melia` (QA-16, QA-17) |
| Validated against | `origin/staging` `ae8fdb7f` (contains the KP staging merge `4f11a56b`), as asked by the coordinator `onecgiar-qa-a1` |
| Date | 2026-12-16 |
| Auditor | Independent read-only audit (clause table) + Leader-run gates; neither wrote the code |
| `test-report.md` | Not present (no `/akili-test` run); coverage verified directly from the suites and `execution.md` |
| AI Agent / Deliverable | no / software (no eval gate, no video look) |

## 2. Summary

**Verdict: PASS with 6 WARN, 0 FAIL, 0 BLOCKED.** Every scenario and every `BUT` / `AND IT MUST` clause of KPM-R-1..7 and KPM-NFR-1..4 is implemented and covered by unit or e2e tests; the qatest walk of 2026-12-16 verified real Reporting data (P-12) and the backfill on TEST. The WARNs are missing test evidence for three clauses, one OpenAPI assertion, and stale wording in four documents — no behavior defect.

**Archive readiness:** ready once PR #24 reaches `main` (coordinator's rule) and the WARNs are accepted or fixed (§11).

## 3. Task Completion

| Task | Status | Evidence in `execution.md` | Result |
|---|---|---|---|
| T-1 reading rule | [x] | red run, 2 falsifiers, Reviewer PASS | PASS |
| T-2 migration 0027 | [x] | 2 red runs, 2 falsifiers, P-16 values, Reviewer PASS | PASS |
| T-3 write at load | [x] | 2 falsifiers, e2e, Reviewer PASS | PASS |
| T-4 backfill | [x] | attempt 1 FAIL (counts on failure log), attempt 2 PASS, 4 falsifiers | PASS |
| T-5 worklist store | [x] | red run, 3 falsifiers, Reviewer PASS | PASS |
| T-6 service + HTTP | [x] | 4 falsifiers, Reviewer PASS | PASS |
| T-7 contract + docs | [x] | attempt 1 FAIL (`"KP"` in the example), attempt 2 PASS | PASS |

Merges (staging into branch, dev, staging ×3) each have a recorded Reviewer PASS and evidence re-run.

## 4. File Existence

Every file in design §4 exists on staging: `server/drizzle/0027_worklist_kp.sql`, `drizzle/rollback/0027_worklist_kp.down.sql`, `meta/0027_snapshot.json` + journal entry, `server/src/ingestion/kp-classifier.ts` (`kpFieldsOf`), `server/src/assessment/kp-backfill.ts`, the worklist store / service / controller / DTO / model changes, `server/test/support/*` parity, `front-contract.md`, `server/src/assessment/AGENTS.md`, `docs/qa-context.md`, `docs/ideas.md`. Added beyond §4 by Santi's amendment: `server/test/support/without-title-backfill.ts` (KP store override). **PASS**.

## 5. Build Integrity

| Check (on `ae8fdb7f`) | Result |
|---|---|
| `pnpm build` | PASS |
| `pnpm lint` | PASS — one pre-existing warning (`schema.spec.ts` `require-array-sort-compare`) |
| `node -e "import('./dist/app.module.js')"` (circular-import check) | PASS — `import ok` |
| `pnpm exec vitest run src` | 6223 passed / 7 failed / 15 skipped — all 7 environment-only on Windows + Node 20: `ai-contract.spec.ts` (CRLF hash), `no-qa-tokens.spec.ts` ×5 (backslash paths), `schema.spec.ts` 0019 backfill (`node:sqlite`) |
| KP suites (`kp-classifier`, `kp-backfill`, `worklist.store`, `worklist.service`, `load-runner`, `load-runner.early`) | 6 files / 301 passed |
| `pnpm test:e2e` | 65 files / 1897 passed; 0 `[KpBackfill]` lines |
| Migration on TEST | 0027 applied by the qatest pipeline; journal on staging: 0025 → **0027 (1797387167073)** → 0028 → 0029, `when` strictly increasing |

## 6. Requirement Coverage

| Requirement | Result | Note |
|---|---|---|
| KPM-R-1 reading rule (both values, MELIA readings incl. *BUT* no string, unusable type incl. *MUST NOT fail*, no-key type, long type, not a KP) | PASS | `kp-classifier.ts:138-166`; table in `kp-classifier.spec.ts` |
| KPM-R-1 every load kind (round 1, round 2, early) | PASS | `load-runner.spec.ts`, `load-runner.early.spec.ts`, `ingestion-loads.e2e-spec.ts` |
| KPM-R-1 *Fixed at load* | **WARN** | Holds by structure (only the insert and an all-NULL-guarded backfill write the columns); no test asserts the earlier membership kept its values |
| KPM-R-2 all scenarios incl. *BUT* no non-KP / other column / snapshot / hash | PASS | `kp-backfill.spec.ts` (SQL shape, guard, shutdown, failure counts); qatest: timeline 57's 6 KPs filled |
| KPM-R-3 rows (`kp` object / unknown / `null`; other fields unchanged) | PASS | service + e2e exact-row `toEqual`; qatest 100 rows |
| KPM-R-4 one or more keys, AND, paging; validation | PASS | store SQL + service + e2e; qatest (6 rows, AND with SP09 → 4) |
| KPM-R-5 MELIA only, any other value 400, counters unchanged | PASS | e2e 400 on the `melia` field; qatest. No MELIA KP on TEST today → positive case rests on unit + e2e |
| KPM-R-6 label, tie, sort, nothing to offer, existing lists | PASS | service spec, e2e |
| KPM-R-6 case-exact grouping on real MySQL | **WARN** | `utf8mb4_bin` pinned by `schema.spec.ts`; never exercised with two spellings on qatest (requirements §8 gate) |
| KPM-R-6 *BUT* no key from outside the caller's scope | **WARN** | Unit test (program, result type) + SQL test (scope predicate equals the counters'); requirements §8 asks for an e2e with an out-of-scope KP — the e2e uses an admin, and the qatest walk used admin only |
| KPM-R-7 OpenAPI + front note | **WARN** | Query names asserted; no OpenAPI assertion on `WorklistRowModel.kp` / `WorklistOptionsModel.kpTypes`. Front note delivered (Slack to Yeck 2026-12-16) |
| KPM-NFR-1 additive | PASS | |
| KPM-NFR-2 statements | PASS | Page 4 (unchanged); KP adds 1 to options (total 4 with F-095's two assessor reads) |
| KPM-NFR-3 migration | PASS | three nullable ADDs, rollback, applied on TEST |
| KPM-NFR-4 count-only logs | PASS | failure-log test asserts no host, message or type |

## 7. Linting & Code Quality

Lint clean (baseline warning only). Architecture: modular boundaries kept (constant import of `KP_TYPE_KEY` only); SQL filters, no per-row DynamoDB read on the page; boot job not awaited.

**4R advisory (not gating), carried from `execution.md`:** `NO_KP_FIELDS` not frozen · "slugs the uncut type" test proves the trim only · `İ` → key `i` · no runner fixture with only `kp_type` set · no `isNotNull(kpType)` in the `kpTypes` WHERE · weak `toContain(true)` in the MELIA test · `WorklistKp.group` typed `string`, not the group union · no comment on options assuming `hasLoad: true` · `withoutTitleBackfill` now covers three backfills (rename later) · no test combining `kpType`/`melia` with `origin` · `schema.spec` key order · JSDoc on `WorklistService.options` still names the removed load check · import order / `!` without guard in tests.

## 8. Design Conformance

| Item | Result |
|---|---|
| DD-1..DD-10 as built | PASS |
| Design 7.5 / T-6 say options = 2 statements; staging has 4 after F-095 (KP's share is still 1, recorded in `execution.md` and `server/src/assessment/AGENTS.md`) | **WARN** (doc drift: `design.md` not amended) |
| DD-8 / §13: final `when` values (dev/TEST 1797360541627, staging 1797387167073) recorded only in `execution.md`; requirements §1 still says reopen = 0026 (it landed as 0029) | **WARN** (doc drift) |
| Proposal intent and scope (back end only, no QA flow change) | PASS |
| Cross-document figures | PASS — 7 tasks everywhere; ~2,026 LOC vs budget ~2,050; 12 review rounds (9 task + 3 merge) vs 13 |

## 9. Test Evidence Summary

Unit + e2e cover every requirement (§6). Falsifiers observed red per task (`execution.md`). qatest walk 2026-12-16: P-12 verified, backfill verified, filters, validation, counters, options. Not walked: a real MELIA KP (none on TEST), a scoped assessor.

## 10. Agent Guide / Constitution Impact

`server/src/assessment/AGENTS.md` (options 4 statements; KP backfill row) and `server/test/AGENTS.md` (helper empties title, lead center and KP stores) are true on staging. No new module boundary. Pending for `/akili-archive`: CodeGraph re-index if the project uses one (no `.codegraph/` today).

**Stale text (WARN, CLAUDE.md §5 says correct it):** `docs/qa-context.md` *Open questions* and `front-contract.md` "Not verified yet" still call the TEST data unverified — the qatest walk verified it on 2026-12-16.

## 11. Remediation

| # | WARN | Fix | Size |
|---|---|---|---|
| 1 | Stale "unverified" in `docs/qa-context.md` and `front-contract.md` | Move P-12 to a dated fact (Santi, 2026-12-16); keep only "no MELIA KP on TEST yet" open | docs, minutes |
| 2 | Design drift (options 4; final `when`s; reopen 0029) | Amend `design.md` 7.5, DD-8/§13 and `requirements.md` §1, with the correction-closure sweep | docs, minutes |
| 3 | No OpenAPI assertion on `kp` / `kpTypes` | Add two assertions to `test/openapi.e2e-spec.ts` | test, small |
| 4 | No e2e with an out-of-scope KP | Add one e2e with a scoped assessor and a KP of another program | test, small |
| 5 | *Fixed at load* has no test on the earlier membership | Extend the round-2 runner test to assert the round-1 row kept its values | test, small |
| 6 | Case-exact grouping on real MySQL not exercised | Accept (pinned by collation test; no data with two spellings on TEST) or check on qatest when such data exists | accept / walk |

**Decision (Santi, 2026-12-16, on the coordinator's recommendation):** no follow-up branch now. Fixes 1–2 (docs) and 3 (the two OpenAPI assertions) are done in the `/akili-archive` branch after PR #24 is in `main`. WARN 4–6 are **accepted**: the scope exclusion is covered by the unit and SQL tests, *Fixed at load* holds by structure, and case-exact grouping is pinned by the collation test until TEST has data with two spellings.

## 12. Archive Readiness Recommendation

**Ready to archive after PR #24 is in `main`.** The archive branch carries fixes 1–3 (docs + two OpenAPI assertions); WARN 4–6 are accepted (§11). No FAIL blocks PROD.

```text
/akili-archive changes/worklist-kp-type-melia
```
