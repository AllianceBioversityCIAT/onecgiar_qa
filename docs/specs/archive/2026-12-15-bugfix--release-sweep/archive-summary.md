# Archive Summary — Release sweep (P2-3910 bug)

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/release-sweep` |
| Archive Path | `docs/specs/archive/2026-12-15-bugfix--release-sweep/` |
| Archive Date | 2026-12-15 |
| Branch | `docs/archive-done-specs-2026-12-15` (spec branch; integration branch `staging`) |
| Depth | Bug Mode · Lite (requirements live in `design.md`; no `requirements.md` — accepted) |
| Final Status | **Delivered** — in `main` (production). Code check 2026-12-15: `server/src/assessment/release-sweeper.ts` exists in `origin/main`; `release.service.ts` carries `ignoreBackoff` |

## 2. Outcome

A release row whose first dispatch failed no longer waits forever, keeping the result locked in Reporting (`in_qa = 1`). A periodic sweeper sends pending rows with backoff (1, 2, 4, 8, 16, then every 30 min), never twice at once, and logs `release_stuck` at 10 attempts.

## 3. Requirements Delivered

| ID | What | Evidence |
|---|---|---|
| R-1 | A failed `pending` release is sent by the sweep, no end, no admin | regression e2e (red first) |
| R-2 | Backoff table; one row never sent twice at once | unit backoff table; two parallel sweeps e2e |
| R-3 | Finish / validate / decide never wait on the sweep | Disqualifier: end transaction and post-end dispatch unchanged |
| R-4 | `release_stuck` at ≥ 10 attempts, row stays `pending` | unit |
| R-5 (amended) | Admin retry sends now, except rows in flight or due within ~90 s | unit + controller text |

## 4. Files Changed

New `server/src/assessment/release-sweeper.ts`; `release.service.ts` (backoff lease on every failure path, `dispatch({ ignoreBackoff, maxRounds })`), `release.store.ts` (fenced backoff `UPDATE`), `releases.controller.ts`, `assessment.module.ts`, `config/release.config.ts` + env validation, `server/src/assessment/AGENTS.md`, `server/src/config/AGENTS.md`, and their specs.

## 5. Test Evidence

| Check | Result |
|---|---|
| Red (regression e2e before code) | "expected 'pending' to be 'sent'" |
| Attempt 2 red (fence) | late defer touched a re-claimed row — quoted in `execution.md` |
| Reviewer | Attempt 1 **FAIL** (unfenced defer, R-5 partly met, shutdown wait) · Attempt 2 **PASS** |
| Suites | unit 3955 / 6 skipped · e2e 1265 · lint · build · client ok |

No `test-report.md` and no `validation-report.md` — absence accepted by Santi (2026-12-15, "archiva todo lo que necesites"; delivered to production).

## 6. Validation Summary

No formal validation run. Reviewer PASS on attempt 2 with Leader re-run (`VERIFIED`); code confirmed in `main`.

## 7. Accepted Warnings And Follow-Ups

| # | Item | Outcome |
|---|---|---|
| 1 | R-5 amended (back lead, 2026-11-20): without a migration a backoff ending within the in-flight tolerance cannot be told from a send in flight | Accepted |
| 2 | The defer fence stops at the 255-attempt cap (~5 days of 30-min backoffs) | Accepted by the back lead |
| 3 | Why 10153's first dispatch failed is unknown (no qatest log access) | Open; the sweep makes it non-permanent |

## 8. Historical Notes

- Found at the P2-3912 qatest HITL (2026-11-20, finding F-1); branch `fix/P2-3910-release-sweep` was cut from `staging-center` (retired 2026-12-03).
- `release.service.ts` later gained pacing and a stop signal (`changes/round-one-shared-assessment`).

## 9. Constitution Sync And Diagrams

- Guide sync: none owed — both module guides updated inside the spec. Factual sweep / TRD: nothing. CodeGraph: absent. Diagrams: none.
