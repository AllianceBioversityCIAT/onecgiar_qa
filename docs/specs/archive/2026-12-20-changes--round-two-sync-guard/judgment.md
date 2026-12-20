# Round 2 sync guard — Judgment Day (design)

| Field | Value |
|---|---|
| Target | `design.md` + `requirements.md` + `proposal.md`, branch `feat/round-two-sync-guard` @ f8de217e (spec files uncommitted) |
| Mode | Two blind read-only judges (Explore, Sonnet; author Opus), identical prompt |
| Round | 1 — both judges `VERDICT: FAIL` |
| Status | Approved after one fix round (2026-12-19) |

## Confirmed (both judges)

| ID | Severity | Finding | Judge A | Judge B | Fix |
|---|---|---|---|---|---|
| C-1 | Severe | P-8 contradicted: `GET /worklist/timelines` resolves access with no acting role (`worklist.service.ts:333-337`), so an Admin gets `roleSteps = []`; "Admin acting as Lead" in RSG-R-5 can never fire | J-1 | J-1 | Drop the Admin half of RSG-R-5 (the Admin has Cycle/Overview); P-8 → contradicted |
| C-2 | Severe | Reminder window narrower than RSG-R-3: nothing on the opening day before the minute; Sunday/holiday openings undefined | J-2 | J-4 | Predicate: from the previous working day of the opening day until the opening minute; opening day included |
| C-3 | Severe | Blast radius of the timeline read: `respond()`/`read()` also serve create/edit/assign (`timelines.service.ts:553, 627`); pins at `timeline-loads.spec.ts:289-312` (7 statements + `asked` length 1), `timelines.service.spec.ts:1631` (7), AGENTS.md "seven"; no ledger row | J-4, J-5 | J-7 | Run the round-2 check only on the list read (`GET /cycles/:id/timelines`); enumerate every pin and doc |
| C-4 | Severe | Notice goes stale after the Admin acts: `hasRoundTwo` comes from a list loaded once; a catch-up or move does not reload it until the load ends | J-9 | J-3 | Client also treats Round 2 as not empty when the timeline is in `earlyOpenIds`, the readiness `moved` > 0, or a load of this timeline is running |
| C-5 | Severe | Strip branches unspecified: Round 2 empty with only *waiting* candidates (most common), and `!available` (reason text) get neither amber nor neutral | J-10 | J-2 | Amber in every catch-up branch except `nothingLeft` (neutral) and loading/error; button only where it exists today |

## Suspect (one judge) — settled by the architect's re-run

| ID | Finding | Judge | Re-run | Outcome |
|---|---|---|---|---|
| S-1 | Admin-config in-memory fake stores no memberships; it needs an explicit `markRoundTwo` and its own log prefix | A J-3 (severe) | `server/test/support/in-memory-admin-config.ts:205-229` — only `markLoaded`, logs `loads:` | Confirmed; folded into the C-3 fix |
| S-2 | Fold the worklist fact into the existing `findTimelines` statement like `movedEarly` (`worklist.store.ts:550-558`), no extra statement | B J-6 | not re-run | Adopted as the design choice (cheaper, no pin change on the worklist path) |
| S-3 | P-2 does not prove catch-up rows: `load-runner.ts:579-583` skips `movedEarlyAt` on a catch-up | A J-8 | confirmed (cited lines) | P-2 re-cited: round-2 is `entry_round`, not the stamp |

## Info (warnings / suggestions)

- `hasRoundTwo` name already used with other meanings (`step-reopen.store.ts:355-384`, `sp-view.store.ts:461`) → rename `roundTwoHasResults`. (A J-6, B J-12)
- Results notice must be its own `@if`, not inside the read-only/early-open chain (`results-view.html:96-111`). (A J-12, B J-10)
- `laneNote` keeps returning a string; a separate tone; today's copy is "Lead assessor step open"; the section is "Where each timeline stands". (A J-13, B J-5)
- RSG-R-2 "no action" vs the kept Refresh link → "no move action". (A J-11)
- Citation fixes: P-3 lines, P-5 grep, P-6 spec location. (A J-15, B J-8)
- Task numbering (T-5 vs T-6) and budget too light. (A J-14, B J-11, B J-13)
- Edge: client clock vs server state at the opening minute; `role="status"` pre-filled is read on focus. (A J-16)

## RSG-R-6 (early moves) — both judges

No design element changes the step-two / step-three strips or any move path; only `timeline-steps.ts:168` passes the new input; no existing catch-up assertion pins the replaced text.

## Round 1 fix and scoped re-judgment

| Judge | C-1..C-5 | S-1..S-3 | Fix-caused | Verdict |
|---|---|---|---|---|
| A | all resolved | all resolved | J-R-1..J-R-3 warnings, J-R-4..J-R-5 suggestions | PASS |
| B | all resolved | all resolved | J-R-1..J-R-2 warnings, J-R-3 suggestion | PASS |

Info edits applied by the architect after the PASS (warnings, not re-judged): `earlyOpenIds` keyed by `apiId` (A J-R-1 = B J-R-1); §5 field present "when the loads port answers" (B J-R-2); plain-load gap and failed quiet reload named in §7.1 and the RSG-R-1 scenario narrowed (A J-R-2, B J-R-3); P-15 `findTimelines` consumers (A J-R-3); reminder gated on live timelines (A J-R-4); proposal section name (A J-R-5).

JUDGMENT: APPROVED ✅
