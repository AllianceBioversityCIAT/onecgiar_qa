# Judgment Day — design review

| Field | Value |
|---|---|
| Target | `requirements.md` + `design.md` (draft), commit `220cbab` |
| Mode | judgment_day, `/akili-specify` Step 2.5 Review Design |
| Judges | A and B, blind, read-only, model `sonnet` (author: `opus`) |
| Round | 1 of 2 |
| Date | 2026-12-02 |

## Result (round 1)

Both judges: **not ready**. One severe finding confirmed by both (J-1), one severe by the ledger rule (J-5, a citation that does not reproduce, reported by both), and one finding both raised with split severity (J-2). Premises P-1, P-2, P-4, P-5, P-6, P-10, P-12 reproduced at the source by both; P-8, P-11, P-13 could not be refuted from the repository.

## Ledger

| ID | Judges | Severity | Finding | Status |
|---|---|---|---|---|
| J-1 | A-1 · B-1 | **severe** (both) | The Cycle screen only ever holds the **active** cycle (`cycle-store.ts:104-107`); a closed or draft cycle is unreachable, so FR-1 "closed cycle" and FR-3 "closed cycle after a new one opens" cannot be done from the screen, and FR-2 does not say which cycle it edits. No ledger row | confirmed — needs a product decision (asked to Santi) |
| J-2 | A-2 (severe) · B-2 (warning) | split | The cited DTO idiom (`update-timeline.dto.ts:20`, `ValidateIf(v !== undefined)`) lets a missing field pass; the contract "null clears, missing → 400" needs `ValidateIf(v !== null)` + `IsInt/Min/Max` (`common/validation.ts:43-51`). No ledger row | confirmed by both; to fix in the round-1 delta |
| J-3 | A-3 · B-3 | warning | URL API round-trip normalizes (host case, default port, trailing `/`, query re-encoding) and `new URL` can throw on a template that passes env validation → FR-3 "must NOT change the rest" not guaranteed; no fallback | confirmed by both, info |
| J-4 | A-4 · B-5 | warning | § 4 omits files that must change: `CyclesStore` port + `test/support/in-memory-admin-config.ts` (`:246`, `:316-335`), `cycles.service.spec.ts`, `cycles.unit-of-work.spec.ts`, `admin-config-cycles.e2e-spec.ts`; `FakeTimeline` in `in-memory-assessment.ts` (`:112`, `:809`) needs a phase field | confirmed by both, info |
| J-5 | A-5 · B (not re-run) | **severe** (ledger rule: citation does not reproduce) | P-7's client count `grep -rnE "\bCycle\b" client/src` → "6 files" does not reproduce (A: 32 files; B: ~20 with a looser search); the "type imports" qualifier is not re-runnable. Server counts reproduce but miss `cycle-view.ts`, `cycle.model.ts` | confirmed by both |
| J-6 | A-7 · B-4 | warning | Count line "(1 High, 3 Low)" — wording; P-9 mixes a verified count with an unverified claim | confirmed by both, info |
| J-7 | B-6 | warning | Whether the new PUT is queued in the client's Unsent list (`cycles-api.ts:35-50`, `silent()` vs `NO_QUEUE`) is undefined | suspect (one judge), info |
| J-8 | B-7 | suggestion | Name `CYCLES_NOT_FOUND` / `CycleNotFoundError` (`cycles.service.ts:186`, controller `:128`) and `400 MALFORMED_JSON` | one judge, info |
| J-9 | A-8 · B-9 | suggestion | Requirement index says "Phase 3"; no tasks yet | expected (tasks are Phase 3), info |
| J-10 | B-8 | suggestion | Phase ids 30 / 36 in FR-3 are illustrative | one judge, info |
| J-11 | A-6 | info | P-9 typed literals confirmed in several files (B) — compiler catches them | info |

## Round 1 fix and scoped re-judgment

- Fix delta: commit `ff53614` (requirements FR-1/FR-2/FR-3, design § 2/4/6/7/8/10/11, proposal Q1). J-1 resolved by Santi's decision (screen edits the active cycle only; draft/closed via API — DD-8, P-14). J-2 → `ValidateIf(value !== null)` + `IsInt/Min/Max` (P-15). J-3 → text insertion, no URL parsing (DD-4, P-16). J-4 → § 4 files. J-5 → P-7 counts re-derived (5 server files, 4 client files). J-6 → count line. J-7 → `NO_QUEUE`. J-8 → error codes named.
- Re-judgment (same two judges, scope = this ledger + delta): **both judges: J-1…J-8 resolved, no severe new defect.** P-7, P-14, P-15, P-16 reproduced by both.
- New items (info, not fixed):
  - J-12 (A warning · B suggestion): a template that already holds `phase=` gets a second one, and a template ending in `&` gives `&&phase=`; no deployed template does either (P-12). Accepted as out of scope; T-2 records it in the link function's doc comment.
  - J-13 (A warning): P-9 cites a judge's typing check, not a command — it stays `UNVERIFIED`, settled by T-1's build.
  - J-14 (B suggestion): P-7 lists the strict `Cycle` importers only; other `cycles.models` imports are other types, caught by the compiler.

JUDGMENT: APPROVED ✅
