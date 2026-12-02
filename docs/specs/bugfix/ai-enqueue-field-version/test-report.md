# AI jobs read the assessor's field config version (F-027) — Test Report

**Overall: PASS.** Every FR/NFR clause has automated evidence, except two accepted gaps: the SQL is not run against MySQL, and the e2e world has no assessment store. No product bug found.

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/bugfix/ai-enqueue-field-version` |
| Depth | Lite (Bug Mode) |
| Date | 2026-12-02 |
| Branch / base | `fix/ai-enqueue-field-version` @ `73d5d15` |
| Leader | Claude Code, `opus` (T1) |
| Tester | **Inline, by the Leader** (`opus`) — Deployment Rule: Lite, one suite. The `akili-tester` wrapper is bound to `sonnet`, which is the Implementer's model, so it was not used (Tester model rule step 1 fails; the Leader's model differs from every Implementer model) |

## 2. Summary

| Suite | Command (from `server/`) | Result |
|---|---|---|
| Backend unit | `npx -y pnpm@10.6.5 test` (`vitest run`) | 4529 passed · 6 failed · 6 skipped — the 6 failures are the pre-existing Windows baseline (below), none in this spec's files |
| Integration (HTTP e2e) | `npx -y pnpm@10.6.5 test:e2e` | 1407 passed · 0 failed |
| Build / lint | `pnpm build`, `pnpm lint` | green |
| Frontend unit / browser E2E | — | not applicable (backend-only fix, design § 8) |

- **Suites run:** 2 (backend unit, HTTP e2e). Testers spawned: 0 (inline).
- **Author TDD coverage cited, not rewritten:** `server/src/ingestion/ai-enqueue.service.spec.ts` (T-2, red→green), `server/src/ingestion/loads.store.ai-jobs.spec.ts` (T-1), `server/test/ingestion-ai-jobs.e2e-spec.ts` (T-3).
- **Added by this run:** 1 new unit test and 2 extra assertion groups, all in `ai-enqueue.service.spec.ts`. They close the gaps the T-2 and T-3 Reviewers flagged (§ 7).
- **Pre-existing baseline failures** (present before any change in this spec; Windows path separators and a file manifest): `src/auth/no-qa-tokens.spec.ts` ×5, `src/ai-suggestions/ai-contract.spec.ts` "every copied file matches the manifest of the synced worker commit" ×1.
- **Lookup note:** `pnpm` is not on PATH in this worktree; commands run through `npx -y pnpm@10.6.5` (the `packageManager` pin).

## 3. Backend Unit Tests

| File | Tests (this spec) | Proves |
|---|---|---|
| `src/ingestion/loads.store.ai-jobs.spec.ts` | 5 | One statement; filters kept; lowest-step assessment join; version join on (cycle, number); both pin columns selected |
| `src/ingestion/ai-enqueue.service.spec.ts` — `field resolution` block | 7 | Regression (opened before every version, lot + requeue); pinned N vs latest N+1; missing pin; no-version across two lots; error→reason mapping; **mixed reasons in one line (new)**; read counts |

Run: `npx vitest run src/ingestion/ai-enqueue src/ingestion/loads.store.ai-jobs` → 2 files, 23 tests passed.

## 4. Frontend Unit Tests

Not applicable — backend-only change (design § 8).

## 5. Integration Tests

| File | Case | Proves |
|---|---|---|
| `test/ingestion-ai-jobs.e2e-spec.ts` | "POST recovers a load whose timeline had no started version, repeatably and without touching memberships" | FR-3 through HTTP: `{expected:110, sent:110, failed:0}`, the same sorted job keys on a repeat, membership rows unchanged |

The 6 existing cases in that file are still green. The full e2e suite has 1407 tests.

## 6. E2E Tests

No browser E2E: there is no UI change (the Review page already renders suggestions that exist). The prod recovery is a manual runbook (`execution.md` → *Post-deploy runbook*).

## 7. Coverage & Traceability

| Requirement | Scenario / clause | Type | Test | Result | Notes |
|---|---|---|---|---|---|
| FR-1 | Opened before every version — THEN one job per (membership, eligible field) | Unit + e2e | `regression: a timeline opened before every version…`; e2e "POST recovers…" | PASS | Job keys asserted on the lot and, since this run, on the requeue |
| FR-1 | … AND `skippedTypes=0`, `outcome=ok` | Unit | same regression test | PASS | Since this run the requeue line also asserts no `skipReasons` |
| FR-1 | … BUT NOT "no version" because of the opening time | Unit | regression (fake `effectiveFor` throws, `currentFor` answers) | PASS | Disqualifier avoided: the fake makes the two methods disagree |
| FR-1 | Pinned kept — THEN N's fields; AND unstarted gets N+1 | Unit | `a pinned membership keeps its version N…` | PASS | — |
| FR-1 | … AND IT MUST equal the read route's eligible fields | Unit (indirect) | same test + P-14 (`live-visibility.ts:35-40`) | PASS (indirect) | Accepted gap A-3 |
| FR-1 | First row = lowest step | Unit (SQL shape) | `joins the assessment row of the LOWEST step…` | PASS | Accepted gap A-1 |
| FR-1 | Missing pin — THEN no job, counted once per (type, number); BUT no fallback | Unit + SQL shape | `a pin whose version row is missing…`; `joins the version row on the membership cycle AND the pinned number` | PASS | — |
| FR-2 | Reasons counted per resolution, add up to `skippedTypes` | Unit | `maps each error…`; **`mixed skips in one requeue…` (new)** | PASS | The new test covers `type_not_in_timeline`, which had no case before, and two reasons in one line |
| FR-2 | Every lot of the load carries its reason | Unit | `a cycle with no version: every lot of the load carries its reason…` | PASS | — |
| FR-2 | BUT no result codes, field values or error messages | Unit | no-version test; **mixed-skips test (new)** asserts the line has no code and no error text | PASS | — |
| FR-2 | AND IT MUST NOT fail the lot or load | Unit | no-version test (`enqueueLot` resolves); `never throws when SQS or DynamoDB fail` | PASS | — |
| FR-3 | Recovering load 1 — THEN `expected` = sum of eligible fields | e2e | "POST recovers…" | PASS | — |
| FR-3 | AND a repeat sends the same keys | e2e | same | PASS | — |
| FR-3 | BUT no membership/assessment change | e2e | same | PASS (memberships) | Accepted gap A-2 |
| NFR-1 | Lot and load complete on any config/store error | Unit | `never throws…`, no-version test | PASS | — |
| NFR-2 | Ids, counts, reason codes only | Unit | no-version and mixed-skips tests | PASS | — |
| NFR-3 | Reads: one `currentFor` per type per load; one `versionItems` per (type, pin); one store statement | Unit | `reads once per resolution per load…`; SQL-shape `is one select…` | PASS | — |
| Prod outcome, P-12 | Jobs reach SQS; timestamps confirmed | Manual | `execution.md` runbook | Pending | Human check after deploy (Santi / Cris) |

## 8. Remediation

None: no failure belongs to this spec.

The 6 baseline failures are Windows-environment issues in other modules. They should get their own fix and are out of this spec's scope.

## 9. Accepted Gaps

| ID | Gap | Why accepted | Covered by |
|---|---|---|---|
| A-1 | The store SQL never runs against MySQL; the shape test proves the text, not the rows MySQL returns | Requirements defect-class table: no MySQL in CI | Re-enqueue on TEST before prod |
| A-2 | The e2e "no change" check compares membership rows only | The ingestion e2e world has no assessment store (`test/support/ingestion-app.ts`). `requeue` has no assessment write path (`ai-enqueue.service.ts:221-245`) | Runbook step 6 in prod |
| A-3 | Equality with the AI read route is shown indirectly | The read route lives in the assessment module and has no shared harness with ingestion. P-14 proves the overlay never changes the Assessed set | Unit test 2 + design DD-1 |
| A-4 | A round-2 later step pinned to a different version than the first round-2 row | Accepted risk (requirements defect table, judgment J-2) | — |
| A-5 | The new mixed-skips test was not mutation-run | It asserts exact reason strings and job keys; a wrong mapping changes the string | — |
