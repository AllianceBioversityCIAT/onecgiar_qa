# Archive Summary — Round 2, step 5: the PPU

## 1. Document Control

| Field | Value |
|---|---|
| Spec | Round 2, step 5: the PPU (P2-3917) |
| Branch | `feature/P2-3917-ppu-close-cases` (from the retired `staging-center`) |
| On staging | `0450342d` (Yeck's OK, 27-nov); in production at `main` = `e27e415c` |
| Archived by | archive agent, `/akili-archive`, docs branch `docs/archive-done-specs-2026-12-15` |

## 2. Original Spec Path

`docs/specs/escalation/round-2-ppu/`

## 3. Archive Date

2026-12-15

## 4. Final Status

**Delivered to production.** All tasks T-0 to T-8 are `[x]` in the `execution.md` task table.

## 5. Requirements Delivered

| Req | What | Evidence |
|---|---|---|
| FR-3, FR-6, FR-8 | `ppu` transition, Unresolved / Pending PPU rows (TS = SQL) | T-1 `da9dd31` |
| FR-2, FR-8, FR-10, FR-12 | PPU row, scope, counters | T-2 `73de985` |
| FR-1, FR-3 | Thread with the TPB decision, PPU view | T-3 `63b97c2` |
| FR-4…FR-7, FR-11…FR-13 | Done / undo, auto-end, Admin as PPU, quick comments | T-4, T-6 `7f47122` |
| FR-9 | Migration `0015`, AC6 change detection | T-5 `31a404e` |
| all | Full-flow e2e | T-7 `7524a8d` |

## 6. Files Changed Summary

| Area | Files |
|---|---|
| Migration | `0015` + rollback + schema |
| Server | `server/src/assessment/**` (rules, scope, view, decisions, end), OpenAPI members |
| Docs | `front-contract.md`, `server/src/assessment/AGENTS.md` "Round 2: the PPU" |

## 7. Test Evidence Summary

No `test-report.md`. Gate before the push: unit 4424 passed, e2e 1379 passed, lint and build clean (`execution.md` § Gate). The absence is accepted: the code is in production.

## 8. Validation Summary

No `validation-report.md`. Santi accepted the absence on 2026-12-15: the code is in production.

## 9. Accepted Warnings Or Follow-Ups

None open. Findings F-1 to F-3 were handled in the run.

## 10. Historical Notes

- The branch came from `staging-center`, which was retired on 2026-12-03.
- The tasks ran with a single executor and gate checks, not the Implementer/Reviewer triad.
