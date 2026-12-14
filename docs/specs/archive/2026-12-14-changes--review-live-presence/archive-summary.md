# Archive Summary — Live presence on the review page

## 1. Document Control

| Field | Value |
|---|---|
| Original spec path | `docs/specs/changes/review-live-presence` |
| Archive path | `docs/specs/archive/2026-12-14-changes--review-live-presence` |
| Archive date | 2026-12-14 |
| Final status | **Done: 7 / 7 tasks `[x]`; walked on qatest with Santi's OK; no `test-report.md` or `validation-report.md` (absence accepted by Santi, 14-Dec)** |
| Branch | `feat/review-presence` → `dev` (`1d44bc16`) → `staging` (`b1544e90`, Yeck's OK) |
| Migration | `0021_review_presence` (table `review_presence`), run on TEST by the qatest pipeline |
| Kaizen entry | `docs/specs/kaizen/changes--review-live-presence.md` |

## 2. Outcome

Two reviewers on the same round-1 result now see each other. The review page shows "Also here: …" within 25 s. When someone else changes the result, a notice with **Refresh** appears. While that notice shows, Check all / Uncheck all write nothing and show a toast. The server never sends a name or an email.

## 3. Requirements Delivered

| FR | What the user sees now | Tasks |
|---|---|---|
| FR-1 | "Also here" strip with the page's reviewer label; read-only callers (closed step, finished review, Admin reading) never appear | T-1, T-3, T-6 |
| FR-2 | Change notice with Refresh, round 1 only, from `last_change_at` since `readAt` | T-1, T-3, T-5, T-6 |
| FR-3 | Check all / Uncheck all re-read instead of writing while the notice shows | T-5 |
| FR-4 | Presence stops when the tab is hidden or the result is left (DELETE) | T-3, T-5 |
| FR-5 | The beat never enters the write queue (`NOT_A_WRITE`, honoured only on presence URLs: H-1) | T-4 |
| NFR-1 / NFR-3 / NFR-4 | 6 statements per beat (round 1); no names or emails; polite live region with no re-announcement on the clock tick | T-3, T-6 |

## 4. Files Changed Summary

| Area | Files |
|---|---|
| Schema and migration | `schema/review-presence.ts`, `drizzle/0021_review_presence.sql` (+ snapshot, journal, rollback), `schema.spec.ts` |
| Server presence | `presence-rules.ts`, `presence.store.ts`, `presence-sweeper.ts`, `presence.service.ts`, `presence.controller.ts`, `dto/presence.dto.ts`, `models/presence.model.ts`, `config/presence.config.ts` (+ unit and e2e specs, in-memory fake) |
| Server shared (additions only) | `assessment.service.ts` (`readAt`, `resolvePresence`), `assessment.module.ts`, `env.validation.ts`, `config/AGENTS.md`, `.env.example` |
| Client | `core/http/request-context.ts`, `core/api/assessment-api.ts`, `assessment.models.ts`, `review/review-presence.ts`, `review-presence-strip.ts`, `review-store.ts`, `review-view.{ts,html}` (+ specs; `beat`/`leave` stubs in 8 FakeApis) |

Production lines ≈ 1,040 of a ~1,100 budget (raised twice: ~650 → ~1,000 → ~1,100).

## 5. Test Evidence Summary

| Suite | Result (merged tree on `dev`) |
|---|---|
| Server unit | 5235 passed; the 6 known pre-existing failures only (`no-qa-tokens`, `ai-contract`) |
| Server e2e | 1640 / 1640 |
| Client | 2125 passed, 1 skipped |
| CI | qatest pipeline 49286596474 and staging CI 49312933036: success |
| Red runs and falsifiers | Quoted per task in `execution.md` |

## 6. Validation Summary

No `validation-report.md` (accepted). The human walk on qatest (T-7, result 9400, timeline 58) passed checks 1–4 and 6. Check 5 (a read-only Admin is not seen) was waived and is covered by the T-3 e2e.

## 7. Accepted Warnings and Follow-Ups

| Item | Owner | Follow-up |
|---|---|---|
| Check 5, NFR-1 p95 and U-1 not measured on qatest | Santi | Waived 14-Dec; re-check if presence load matters in production |
| T-6 screenshots at 390 / 768 / 1440 px and the AA check not taken | Santi | Waived; the strip's look will be improved later (new idea, outside this spec) |
| Docs commits `784816ee`, `fce56bd0` and this archive are not on `staging` yet | Santi | Small docs merge to `staging` |
| Screen-reader users hear who changed the result, not how long ago | — | Advisory from T-6 |
| The live region is created inside `@if` | — | Advisory from T-6; same as the sign-off strip |

## 8. Historical Notes

- Design was judged blind by two judges (`judgment.md`). The two severe findings were fixed before execution: finished reviewers must not appear, and the beat must not be a write to the request-safety interceptor.
- Yeck reviewed the branch on 12-Dec. Two hardening changes were added: H-1 (`NOT_A_WRITE` only on presence URLs) and H-2 (`PRESENCE_SWEEP_INTERVAL_MS`, 0 = off, ±20 % jitter).
- The label rule was amended by Santi on 12-Dec: "same as the page", "Assessor #<id>" without a nickname, and the real name beside the alias for a QA Admin viewer.
- On qatest, a result whose step 1 had already closed could not be reused by moving `timeline_steps` dates. The step-close job had finished the reviewers and returned the result.

## 9. Diagrams

The spec has no `diagrams/` folder and made no baseline diagram slot stale.
