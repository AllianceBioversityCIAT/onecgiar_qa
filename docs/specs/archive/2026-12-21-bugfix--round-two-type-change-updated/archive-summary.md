# Round-2 fields of a result that changed type — Archive Summary

**Outcome:** delivered and on `staging` (`ce18d35f`, Yeck's OK relayed by Santi), and carried in PR #32 to `main` (section 2). A result that changes type between rounds now stores the fields whose value changed, not just the type marker. A start-up repair rewrites the rows loaded with the old rule. The review card says "Not changed since round 1" only when the value is really the same. On qatest, 10336 shows Updated with Before Outcome / Now Output on Result level.

## 1. Document Control

| Field | Value |
|---|---|
| Spec | `bugfix/round-two-type-change-updated` (Bug Mode) |
| Approval Mode | gated |
| Branch | `fix/round-two-type-change-updated` (from `staging` `bfd7db15`) → `-dev` copy → `dev` (`aa1ca0c2`) → `staging` (`ce18d35f`) → PR #32 |
| Kaizen entry | `docs/specs/kaizen/bugfix--round-two-type-change-updated.md` |

## 2. Original Spec Path

`docs/specs/bugfix/round-two-type-change-updated/`

## 3. Archive Date

2026-12-21

## 4. Final Status

| Task | Status | Attempts | Review |
|---|---|---|---|
| T-1 store the changed fields on a type change | PASS | 1 | full, PASS |
| T-2 pin the round-2 readers | PASS | 1 | checklist, PASS |
| T-3 repair legacy rows on start | PASS | 1 | full, PASS |
| T-3 follow-up: malformed snapshot counts `failed` | PASS | 1 | checklist, PASS |
| T-4 the card never says "Not changed" when the value changed | PASS | 1 | checklist, PASS |
| T-5 qatest walk of 10336 (HITL) | closed: checks 1, 2, 4 pass; check 3 owed (January) | — | — |

## 5. Requirements Delivered

| Requirement | Delivered by | Live check (T-5) |
|---|---|---|
| FR-1 store marker + changed keys; absent keys out; 96 cap; never fail the load; same type unchanged | T-1 | ✅ (via the repair) |
| FR-2 Updated + Before/Now; no carried green on a changed field; unchanged still carried | T-2 (readers untouched) | ✅ Result level and Result type Updated; Evidence still green |
| FR-3 repair on start; skip a row a load rewrote; failed read leaves the row | T-3 + follow-up | ✅ 10336 repaired after the redeploy; log counts owed |
| FR-4 the card's note needs value then = value now | T-4 | ✅ no "Not changed since round 1" |
| NFR-1 no DynamoDB on writes | T-2 | — |
| NFR-2 ids-only logs | T-1, T-3 | — (log owed) |
| NFR-3 no schema change | T-1, T-3 | ✅ no `server/src/database/**` in the diff |

## 6. Files Changed Summary

| Area | Files |
|---|---|
| Loader | `server/src/ingestion/load-rules.ts`, `load-runner.ts`, `AGENTS.md` (+ `load-rules.spec.ts`, `load-runner.spec.ts`) |
| Start-up repair (new) | `server/src/assessment/type-change-backfill.ts` (+ spec), `assessment.module.ts` (+ spec), `server/src/assessment/AGENTS.md`, `server/test/support/without-title-backfill.ts` |
| Reader pins (new) | `server/src/assessment/type-change-readers.spec.ts` |
| Review card | `client/src/app/pages/workspace/review/review.mapper.ts` (+ 4 specs) |

Total: about 340 production lines and about 840 test lines (budget ~180 / ~320). There were 5 review rounds, against a budget of 6.

## 7. Test Evidence Summary

- No `test-report.md`. The per-task red runs, falsifiers and the Leader's non-author re-runs in `execution.md` stand in, as in the earlier round-2 specs.
- Server on `staging` after the merge: lint 0 errors, build OK, tests 6 failed / 6897 passed, tsc 55, `IMPORT OK`. The 6 failures (`ai-contract` ×1, `no-qa-tokens` ×5) and the 55 tsc errors also fail on the baseline on the Windows checkout.
- Client on `staging`: build OK, 3,426 tests passed.
- CI: `qa-dev-cicd` green on `dev`.

## 8. Validation Summary

- No `validation-report.md`. The T-5 HITL walk on qatest stands in.
- Check 1: the bundle changed (`main-U6QJSJI2.js` → `main-AGOY5FLK.js`).
- Check 2: 10336 Result level Updated, Before Outcome / Now Output; Result type Updated, Before Policy change / Now Other output; no "Not changed since round 1".
- Check 4: Evidence still green.
- Before the redeploy the same page showed no Updated mark, so the repair, not a manual re-sync, fixed the row.

## 9. Accepted Warnings Or Follow-Ups

| Item | Owner | When |
|---|---|---|
| T-5 check 3: the `type_change_backfill_done` counts (`scanned`, `repaired`, `still_marker`, `failed`) from the TEST server log; `still_marker` = 0 expected | Cris | January (on vacation) |
| PR #32 merge to `main`; the repair runs on PROD at the next server start | Cris | January |
| Advisories left as is: `sameValue` name clash in `review.mapper.ts`; `typeChangeDiff` computed twice on overflow; the ingestion `AGENTS.md` "it" sentence; a separate log reason for a malformed earlier snapshot in the loader; a throwing write ends the repair run (same as the lead-center pattern); the `failed` doc comment at `type-change-backfill.ts:59` | — | not planned |

## 10. Historical Notes

- The type-change branch of `compareWithPrevious` stored `['result_type_key']` by design. Every reader of `changed_fields` then took the result as unchanged.
- The repair uses `typeChangeFields` only, the same rule as the loader, and writes only while the row is still marker-only.
- On its first run the repair's review asked for a malformed-snapshot guard. The red run showed a worse case than expected: an array `values` was written into the row as `['result_type_key', '0']`. Santi asked for the fix before `dev`.
- Another session switched the shared checkout to its own branch mid-run. The first T-3 re-run was taken on the wrong branch, discarded, and retaken.

## 11. Diagrams

The spec has no `diagrams/` folder and no baseline diagram slot it made stale.
