# Validation Report — AI jobs read the assessor's field config version (F-027)

**Verdict: PASS with warnings. 0 FAIL, 6 WARN, 0 BLOCKED.**

The code conforms to FR-1..FR-3 and NFR-1..NFR-3, and every scenario clause has evidence. The warnings are accepted gaps or pending housekeeping; none blocks the merge.

**Archive:** after the TEST re-enqueue check. That is the team's pattern (`bugfix/sign-out-stuck-shell` was archived after its TEST check), and it is the gate the requirements set for the unrun SQL.

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/bugfix/ai-enqueue-field-version` |
| Validated at | `b22383c` on `fix/ai-enqueue-field-version` (base `0043749`) |
| Date | 2026-12-02 |
| Auditor | Claude Code, `opus` (T3). Not the Implementer's model (`sonnet`) |
| Inputs | `proposal.md`, `requirements.md`, `design.md`, `tasks.md`, `execution.md`, `test-report.md`, code at HEAD |
| Proposal Visual Reference | None (backend only) |
| `AI Agent` / `Deliverable` | `no` / `software`, so there is no eval gate and no final look |

## 2. Summary

| Area | Result |
|---|---|
| Task completion (3/3) | PASS |
| File existence (design § 4) | PASS |
| Build integrity | PASS (lint, build); WARN on the 6 baseline unit failures, which come from the environment and are outside this spec |
| Requirement coverage | PASS; WARN on the accepted gaps A-1..A-4 |
| Code quality and 4R | PASS; advisories below |
| Design conformance | PASS; WARN on the budget overrun (accepted) and the pending `ai-suggestions#FR-1` text |
| Test evidence | PASS (`test-report.md` reused, cross-checked) |
| Constitution impact | PASS; nothing needs a sync now |

## 3. Task Completion

| Task | Status | Evidence in `execution.md` | Result |
|---|---|---|---|
| T-1 store pin | `[x]` | Red quoted; falsifiers ×2 red; Leader re-run VERIFIED; Reviewer PASS | PASS |
| T-2 resolution and skip reasons | `[x]` | Red quoted; falsifiers ×4 red; re-run VERIFIED; Reviewer PASS (full) | PASS |
| T-3 e2e, doc, runbook | `[x]` | Red via falsifier on the T-1 service; re-run VERIFIED; Reviewer PASS; runbook written | PASS |

## 4. File Existence

| Design § 4 entry | Expected | Found at HEAD | Result |
|---|---|---|---|
| `server/src/ingestion/ai-enqueue.service.ts` | changed | changed (T-2) | PASS |
| `server/src/ingestion/ai-enqueue.service.spec.ts` | changed | changed (T-2, `/akili-test`) | PASS |
| `server/src/ingestion/loads.store.ts` | changed | changed (T-1) | PASS |
| `server/src/ingestion/loads.store.ai-jobs.spec.ts` | new | new (T-1) | PASS |
| `server/src/ingestion/AGENTS.md` | changed (:58) | changed (T-3) | PASS |
| `server/test/support/in-memory-loads.ts` | changed | changed (T-1) | PASS |
| `server/test/support/fake-ai-jobs.ts` | changed | changed (T-3) | PASS |
| `server/test/ingestion-ai-jobs.e2e-spec.ts` | changed | changed (T-3) | PASS |
| `load-runner.ts`, `field-config*`, schema | untouched | untouched | PASS |

`git diff --stat 0043749..HEAD -- server`: 8 files, +624 / −45. No file outside the design tree changed.

## 5. Build Integrity

Commands are run from `server/` with `npx -y pnpm@10.6.5`, because `pnpm` is not on PATH.

| Command | Result |
|---|---|
| `pnpm lint` (oxlint --type-aware) | PASS, no findings |
| `pnpm build` (nest build) | PASS, exit 0 |
| `pnpm test` | 4529 passed · 6 failed · 6 skipped: **WARN** (baseline) |
| `pnpm test:e2e` | 1407 / 1407: PASS |

The 6 unit failures existed before T-1 (recorded in `execution.md`, *Run notes*): `src/auth/no-qa-tokens.spec.ts` ×5 (Windows `\` path separators) and `src/ai-suggestions/ai-contract.spec.ts` (manifest) ×1. None touches this spec's files.

No environment boot smoke was run. The behaviour is proven in-process (in-memory world + HTTP e2e). A live MySQL check is the TEST step (A-1).

## 6. Requirement Coverage

Checked clause by clause against `requirements.md` § 6–7. Coverage evidence comes from `test-report.md` § 7, cross-checked against the code at HEAD.

| Requirement | Clause | Owning task | Code evidence | Test evidence | Result |
|---|---|---|---|---|---|
| FR-1 | Opened before every version: THEN jobs | T-2, T-3 | `resolve()` calls `currentFor`, never `effectiveFor` (`ai-enqueue.service.ts`, `resolve`) | unit regression (lot + requeue keys); e2e "POST recovers…" | PASS |
| FR-1 | AND `skippedTypes=0`, `outcome=ok` | T-2 | lot and requeue outcome rule | unit regression (both lines, no `skipReasons`) | PASS |
| FR-1 | BUT not "no version" because of the opening time | T-2 | no `effectiveFor` call in `server/src/ingestion/` (grep, non-spec: none) | fake whose `effectiveFor` throws while `currentFor` answers | PASS |
| FR-1 | Pinned kept: THEN N's fields; AND unstarted gets N+1 | T-1, T-2 | `resolutionKeyOf` gives `pinned:<type>:<id>`, read with `versionItems` | unit "pinned N vs latest N+1" | PASS |
| FR-1 | AND IT MUST match the read route (round 1, round-2 first reviewer) | T-1, T-2 | Lowest-step join (`buildAiJobMemberships`); the overlay is skipped because P-14 shows it never changes the Assessed set | indirect (unit 2 + P-14) | WARN (A-3, accepted) |
| FR-1 | Missing pin: THEN no job, one count per (type, number) | T-1, T-2 | `missing:<type>:<n>` gives `pinned_version_missing`, with no read | unit "missing pin" (2 memberships, count 1) | PASS |
| FR-1 | BUT no fallback to latest | T-2 | `resolve()` returns the reason before any read | same test (`currentCalls` empty) | PASS |
| FR-2 | `skipReasons` per reason, summing to `skippedTypes`, on every lot | T-2 | both counters move in the same branch; the cached reason is counted again per lot | unit "no version, two lots"; "mixed skips" | PASS |
| FR-2 | BUT no codes, values or messages | T-2 | the line carries ids, counts, `reason=count` | regex assertions on the logged lines | PASS |
| FR-2 | AND IT MUST NOT fail the lot or load | T-2 | errors caught in `resolve()`; outer catch in `enqueueLot` unchanged | unit (`enqueueLot` resolves) | PASS |
| FR-3 | THEN `expected` = sum of eligible fields | T-2, T-3 | `requeue` → `listAiJobMemberships` → `sendFor` | e2e `{110,110,0}` | PASS |
| FR-3 | AND a repeat sends the same keys | T-3 | — | e2e sorted-key equality | PASS |
| FR-3 | BUT no membership, assessment, validation or comment change | T-3 | `requeue` has no write path except SQS and the run counter | e2e (memberships equal) | WARN (A-2, accepted) |
| NFR-1 | Lot and load complete | T-1, T-2 | as FR-2 | unit | PASS |
| NFR-2 | Log privacy | T-2 | as FR-2 | unit | PASS |
| NFR-3 | One store statement; `currentFor` once per type per load; `versionItems` once per (type, pin) | T-1, T-2 | single builder; tally cache keyed by resolution | SQL shape "is one select"; unit read counts | PASS |
| Defect table | SQL runs on MySQL and returns the right row | — | — | none in CI | WARN (A-1, checked on TEST) |
| Defect table | Round-2 later-step divergence | — | — | none | WARN (A-4, accepted risk J-2) |

There is no `PRODUCT_BUG` in `test-report.md`. Its matrix is consistent with the code at HEAD: it was written after the last code commit, so it is not stale.

## 7. Linting & Code Quality

The lint is clean. Identifiers, comments and docs are in English, and the `@akili-spec` tags are present at the store builder, the resolution key and the resolution loop.

**Advisory (4R, carried from `execution.md` and this audit — do not affect the verdict):**

| Lens | Finding | Source |
|---|---|---|
| Readability | `buildAiJobMemberships` is public only as a test seam; it is not on the `LoadsStore` port | T-1 Reviewer |
| Reliability | `min(\`step_position\`)` is emitted unqualified inside the subquery. MySQL resolves it to `lowest_step`, but only implicitly | T-1 Reviewer |
| Resilience | The in-memory fake reads the pin through a cast on the result row, so a typo in a fixture reads as "not started" | T-1 Reviewer |
| Resilience | A pinned version with no items for its type gives `{fields: []}`: no jobs and no skip count. This matches the read route and the old behaviour; worth knowing when reading the log | T-2 Reviewer |
| Readability | The spec's `build()` casts any fake to `FakeFieldConfigEffective` | T-2 Reviewer |
| Risk | Operators must filter the JSON log (`"route":"requeue"`), not `route=requeue`, and include warn level. Already applied in the runbook | T-3 Reviewer |
| Risk | Merge conflict with Yeck's `cea9a53` (`ai-enqueue.service.ts` `status()`, plus `ai-suggestions.service.ts` and the `ai-suggestions` spec docs) when this branch meets `dev` or `fix/ai-suggestions-stuck-pending` (P-13) | design § 11 |

**WARN (team convention):** commit `b22383c` uses `🧪 test(ingestion)`, but `CLAUDE.md` § 2.2 lists only feat / fix / style / refactor / docs / merge / revert. It is cosmetic; the history is not rewritten (no `--force`).

## 8. Design Conformance

| Decision | Implementation | Result |
|---|---|---|
| DD-1: resolve by what the reviewer sees | `latest` → `currentFor`; `pinned` → `versionItems`; `missing` → skip; no overlay | PASS |
| DD-2: the lot route reads no pins | `AiLotMembership` unchanged; optional `Pinnable` on `sendFor` | PASS |
| DD-3: lowest-step row, in the one existing statement | correlated `min(step_position)` + version join on (cycle, number) | PASS |
| DD-4: one cache, entry = fields or reason | `AiTally.resolutions: Map<string, Resolution>` | PASS |
| DD-5: `skipReasons` on the existing line, omitted when empty | lot and requeue lines | PASS |
| DD-6: `effectiveFor` / `versionFor` untouched | `field-config*` untouched; no ingestion caller | PASS |

**Cross-document figure check:**
- `requirements.md` NFR-3, `design.md` § 7.2 / DD-2 and `tasks.md` T-2 test 5 agree on the read counts.
- The design budget (~250 LOC, ≈80 production) is contradicted by the shipped size (+624 / −45 in `server/`). The budget tripwire fired and Santi re-baselined it on 2026-12-02 (`execution.md`): **WARN, accepted**. The cause is test volume; the production change follows the design.
- No other figure conflicts.

**Proposal alignment:** the intent (suggestions exist wherever the assessor can work; skips say why; a re-enqueue recovers load 1), the non-goals (worker, SQS, schema, AI read route untouched) and the success criteria hold.

**Spec text pending (WARN):** design § 10 says the `assessment/ai-suggestions#FR-1` sentence "(`effectiveFor` …, or the version its assessment pinned)" is updated at archive. It still states the superseded rule. It belongs to `/akili-archive`.

## 9. Test Evidence Summary

- `test-report.md` (2026-12-02) reports Overall PASS and covers every clause, with A-1..A-5 accepted.
- Author TDD evidence: T-1 red (SQL shape), T-2 red (0 of 6 jobs), T-3 red (`expected: 0` on the T-1 service). Every falsifier was executed and observed red.
- `/akili-test` added one case (mixed reasons, `type_not_in_timeline`) and strengthened the regression's requeue half.
- Manual, outside the merge gate: the prod recovery runbook (`execution.md`) and the P-12 timestamps (Cris).

## 10. Agent Guide / Constitution Impact

- No module was created or reshaped and no public API changed. `AiJobMembership` is internal to `server/`. `execution.md` has no Constitution Impact block, which is correct.
- `server/src/ingestion/AGENTS.md:58` matches the shipped log line (`skipReasons`, comma-joined `reason=count`, omitted when empty).
- Pending on `staging`, outside this spec (shared-file discipline): `akili doctor --agents --fix` (persona drift), and the retired `nestjs-expert` row in the `AGENTS.md` Skill Map. Both are recorded in `execution.md`.

## 11. Remediation

| # | Item | Level | Owner / when | Action |
|---|---|---|---|---|
| R-1 | Unrun SQL (A-1) | WARN | Santi / Cris, on TEST after merge | Re-enqueue a load on TEST: `expected > 0`, `"outcome":"ok"` |
| R-2 | `ai-suggestions#FR-1` text still names `effectiveFor` | WARN | `/akili-archive` | Update the sentence to "the pinned version, else the cycle's latest" |
| R-3 | Merge conflict with `cea9a53` | WARN | Yeck, at merge | Different method; a manual merge is expected to be trivial |
| R-4 | 6 baseline unit failures on Windows | WARN (out of scope) | Separate fix | `no-qa-tokens.spec.ts` path normalisation; `ai-contract` manifest line endings |
| R-5 | Commit type `🧪 test` | WARN (cosmetic) | — | Future commits use the § 2.2 types |
| R-6 | Prod recovery + P-12 | Manual | Santi / Cris, after the prod deploy | Follow the runbook; record the result in `execution.md` |

None of these requires a code change on this branch.

## 12. Archive Readiness Recommendation

**Ready to merge** (to `staging-center`, then `staging` with Yeck's OK).

**Archive after R-1.** Run `/akili-archive bugfix/ai-enqueue-field-version` once the TEST re-enqueue confirms the SQL. Archive then also covers R-2 and the Kaizen retrospective (budget overrun from test volume). It is the same pattern as `bugfix/sign-out-stuck-shell`.
