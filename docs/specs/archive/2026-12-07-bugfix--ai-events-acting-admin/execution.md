# An Admin acting as Assessor can save the IRL / IUL reason — Execution

## Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-events-acting-admin` |
| Branch | `fix/ai-events-acting-admin` (fast-forwarded from `09ec19b` to `75a7a4a`, the approved spec commits, at the start of the run) |
| Approval Mode | gated |
| Leader | Claude Opus 5.5 (T1) · Implementer `akili-implementer` (sonnet, T2) · Reviewer `akili-reviewer` (opus, T3) |
| Started | 2026-12-07 |
| Persona drift | `akili doctor --agents` (v2.47.0) reported outdated sections: leader `primary-instructions`, `test-harness`; reviewer `audit-checklist`; tester `context-alignment`, `prove-behavior`; implementer current; `nestjs-expert` retired in `AGENTS.md:171`. Santi chose to proceed and update `.agents/` later in a separate branch (2026-12-07). |

## Task Execution History

### T-2: The interceptor tags the picked result's AI routes (client) — PASS

- **Date:** 2026-12-07
- **Final status:** PASS (attempt 1 of 1)
- **Requirements covered:** FR-1 sc.3 (only the picked result carries the header), FR-1 sc.1 (client half: the events call carries the header), NFR-3 (client build)
- **Skills / effort:** angular-developer, tdd (as listed) · effort medium · T2 default model

#### Attempt 1

- **Files changed:** `client/src/app/core/api/acting-role.ts` (`RESULT_ROUTE` now matches `assessment|ai-suggestions`; route-list comments at `:12-15` and `:62-65`), `client/src/app/core/api/acting-role.spec.ts` (one new case)
- **Red run (before the fix, new spec first, Node v26.13.1):** `FAIL acting-role.spec.ts > actingRoleFor > covers the AI routes of the picked result and only that result — AssertionError: expected null to be 'ASSESSOR' // Object.is equality` (1 failed | 1497 passed)
- **Falsifiers (post-change code, reverted after):**
  1. regex back to `assessment` only → `AssertionError: expected null to be 'ASSESSOR'` — red
  2. `if (path.includes('/ai-suggestions')) return pick.role;` before the match (ids ignored) → `AssertionError: expected 'ASSESSOR' to be null` — red
- **Implementer verification:** `cd client && npx ng test --watch=false && npx ng build` → 111 files, 1498 passed / 1 skipped / 0 failed; build OK (warning: `qa-tokens.css` over its 4 kB budget by 163 bytes — file not touched by this task)
- **Evidence re-run (Leader inline, non-author):** same commands → 1498 passed / 1 skipped; build OK with the same warning — `VERIFIED`
- **Review intensity:** not met — `Consumers` is not `none`, and override (b) applies (exported function, emitted header). Conformance Reviewer spawned.
- **Reviewer verdict:** `PASS` — route match only for the picked timeline/result (id check `:71-73` unchanged; real URL built at `ai-suggestions-api.ts:47` matches); query string stripped; `ai-suggestionsx` lookalike rejected; other-result and other-timeline cases present (disqualifier met); both falsifiers have teeth; scope limited to the two files; comments updated (design § 3 row 4). Issues: none. Advisory: none (diff under 50 lines).
- **runtime events:** none
- **spawns:** implementer 14 calls, 89,699 tokens, ended complete; reviewer 5 calls, 33,033 tokens, ended complete
- **Decisions made:** none beyond the task.
- **Issues encountered:** the Implementer's first falsifier-2 attempt used a `sed` that mangled the regex; redone with an Edit (the quoted run). The `HttpClient`-level interceptor path for an `ai-suggestions` request is not separately covered; the spec exercises `actingRoleFor`, as the task lists.
- **Running totals vs budget (design § 12):** tasks 1/2 · LOC: 1 production + 2 comment lines + 12 test · review rounds 1 (budget 1 per task + 1 margin) — within budget
- **Final verification:** green.

### T-1: The AI routes take the acting role (server) — PASS

- **Date:** 2026-12-07
- **Final status:** PASS (attempt 1 of 1)
- **Requirements covered:** FR-1 (all three scenarios, server side), FR-2 (all three scenarios), NFR-1, NFR-2, NFR-3 (server build)
- **Skills / effort:** nestjs, nestjs-testing, tdd (as listed) · effort high (access-checked write route, override f) · T2 default model

#### Attempt 1

- **Files changed:** `server/src/assessment/ai-suggestions.controller.ts` (`@ActingRole()` + `asCaller(user, actingRole)` on `list` and `record`, `@ApiActingRole()` on both, both descriptions name the acting Admin, `// @akili-spec` comment); `server/src/assessment/ai-suggestions.service.ts` (`list` / `record` take a `ReviewerCaller`; bodies unchanged); `server/src/assessment/AGENTS.md` (acting-role header row names the two AI routes); `server/src/assessment/ai-suggestions.controller.spec.ts` (new, 3 unit tests); `server/test/ai-suggestions.e2e-spec.ts` (9 new e2e cases, a round-2 describe on `seedTpbWorld` / `seedPpuWorld`)
- **Red run (before the fix, production code unchanged):** 6 of 46 failed, all behavioural — acting ASSESSOR `validated_above_ai`: `AssertionError: expected 403 to be 204 // Object.is equality` (`shown` / `copied` / `comment_saved` and acting LEAD_ASSESSOR the same); unknown header: `AssertionError: expected 403 to be 400`; acting TPB `list`: `AssertionError: expected { status: 'available', …(11) } to match object { status: 'available', …(2) }`; acting PPU: `AssertionError: expected 200 to be 403`
- **Falsifiers (post-change code, each reverted; `npx vitest run --config ./vitest.config.e2e.ts test/ai-suggestions.e2e-spec.ts`):**
  1. `record` passes the raw user → 4 red, incl. acting ASSESSOR `validated_above_ai` `expected 403 to be 204`
  2. `list` passes the raw user → 2 red: acting TPB marks lost (`expected { status: 'available', …(11) } to match object …(2)`), acting PPU `expected 200 to be 403`
  3. `aiAudienceOf` widened (`if (access.admin) return { kind: 'reviewer', … }`) → 2 red: plain-Admin events `expected 204 to be 403`, off-round acting ASSESSOR `expected 204 to be 403`. `ai-suggestions-rules.ts` restored (not in the diff)
- **Implementer verification (Node 20):** `npm run build` OK, `npm run lint` clean; targeted e2e (`ai-suggestions`, `openapi`, `assessment-admin-acting`) 3 files / 73 passed; controller spec 3/3; `npm test` 4656 passed / 6 failed / 6 skipped — the 6 are the known Windows-only files (`ai-contract.spec.ts` 1, `no-qa-tokens.spec.ts` 5); full `npm run test:e2e` 49 files / 1480 passed (all consumer suites included)
- **Evidence re-run (Leader inline, non-author):** build OK; controller spec 3/3; targeted e2e 73/73; full e2e run 1: 2 failed / 1478 passed — `ingestion-loads.e2e-spec.ts` "documents round, stepPosition and the new counts…" and `users-admin-idempotency.e2e-spec.ts` "documents the header on no read route and on no error answer"; both files alone 176/176; full e2e run 2: 49 files / 1480 passed. Recorded `VERIFIED` — the two failures are full-run flakiness in suites the diff cannot reach (the security Reviewer confirmed `users-admin-idempotency.e2e-spec.ts:1050` inspects only `/users` routes)
- **Review intensity:** not met — `Review: full`; overrides (a), (b), (f) apply. Parallel lens Reviewers (security surface): RISK/SECURITY + RELIABILITY/TESTS, each with baseline conformance.
- **Reviewer verdicts:**
  - RISK/SECURITY: `PASS` — traced plain Admin (unchanged, 403), non-Admin with header (`resolveAccess` honours the header only when `isAdmin`, from `authorization.can`, never from the header), acting TPB/PPU (read-only / forbidden), off-round (403, falsifier 3 red), cross-result (same transversal reach the acting Admin already has on assessment writes; `comment_saved` still ties the comment to membership/step/field), stored `roleCode` from the server access row, 400 on an unknown header after the guards; the pattern matches `assessment.controller.ts`. Issues: none.
  - RELIABILITY/TESTS: `PASS` — every required case present; each 204 case reads `aiUsage.rows` and `roleCode`; each refusal checks rows `[]`; round-2 cases sit on the acted role's round (P-7); the unit test calls the real `asCaller` (not tautological); each falsifier traced to red. Issues: none.
- **ADVISORY (4R, never gating — recorded only):**
  - RELIABILITY: the acting-TPB `list` case asserts the default marks (`copiedByReviewer: false, editedByReviewer: null`); seeding a reviewer `copied` row first and asserting `true` would show the list reads stored usage.
  - RELIABILITY: the `shown/copied/comment_saved` case does not assert the status of the comment POST it depends on (`expect(created.status).toBe(201)` would give a clearer failure).
  - READABILITY: the round-2 `world()` helper repeats the AI item shape from the top-level describe; a shared module-level builder would remove it.
  - RISK: no e2e sends a non-Admin's `X-Acting-Role` on the GET route (POST only); enforcement is shared in `resolveAccess`, so the risk is low.
  - RISK: the shared `ApiActingRole` text says "Ignored for any other caller", yet any caller sending an invalid value gets 400 (matches NFR-1 and the assessment routes; doc wording only).
- **runtime events:** none
- **spawns:** implementer 38 calls, 147,704 tokens, ended complete; reviewer (risk) 13 calls, 53,461 tokens, ended complete; reviewer (reliability) 6 calls, 42,902 tokens, ended complete
- **Not Done / Assumptions (verbatim from the Implementer):** "the git CRLF warnings on the touched files are only line-ending noise. I nothing committed, switched branches or stashed." — no owed item, no blocker; no continuation.
- **Decisions made:** two parallel lens Reviewers (security surface rule); evidence re-run run twice on the full e2e to separate flakiness from a regression.
- **Issues encountered:** full-e2e flakiness in two unrelated OpenAPI checks (see the re-run line).
- **Running totals vs budget (design § 12):** tasks 2/2 · production ~20 lines (controller +16/-5, service +3/-3) + ~2 doc lines — on budget · **test ~285 lines (60 unit + 224 e2e) vs ~150 — over by ~135 (×1.9)**, mostly the inline round-2 item and world setup, not extra cases · review rounds: 2 Reviewer verdicts on T-1 (parallel lenses) + 1 on T-2 = 3, vs budget 2 + 1 margin = 3 — at the limit. **Budget tripwire: fired on test LOC** — escalated to Santi at this gate (not auto-approved).
- **Final verification:** green.

## Gate after T-1 — budget tripwire

- **Decision:** Santi accepted the test-LOC overrun (~285 vs ~150) as is and asked to proceed to `dev` for G-1 (2026-12-07, "si acepto haz lo que tengas que hacer"). Not auto-approved.
- **Next:** G-1 (HITL on qatest, Santi) after `fix/ai-events-acting-admin` reaches `dev`.

### G-1: HITL on qatest — PASS

- **Date:** 2026-12-07 · run by the Leader in Santi's browser at his request ("prueba tu"); Santi signed in as Admin himself
- **Build:** `dev` at `1f46642` (merge of `fix/ai-events-acting-admin`), deploy `qa-dev-cicd` run 47822111385 — success
- **Steps:** result 10208, timeline 54 (round 1, step 1), "Act as" = Assessor → Innovation development → readiness (IRL) was Validated → Undo → Approve → the reason dialog opened ("Why does the reported level hold?") → reason `G-1 test: acting Admin as Assessor saves the reason` → Save and validate
- **Observed (page Resource Timing, `responseStatus`):** `POST …/results/10208/ai-suggestions/12f64b896abc5bbfa9fc980a542f5e42/events` → **204**; then the validation save → 200; then `GET …/ai-suggestions` → 200. No "could not be saved" error; the field shows **Validated**. Earlier `shown` events on the same page also 204.
- **Verdict:** PASS — the 403 `ASSESSMENT_READ_ONLY` seen before the fix (requestId `415f31f0…`) no longer happens. Ready for `staging` with Yeck's OK.
- **qatest data left:** 10208 IRL validated again with the test reason above.
