# An Admin acting as Assessor can save the IRL / IUL reason — Tasks

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-events-acting-admin` |
| Depth | Lite · Bug Mode |
| Branch | `fix/ai-events-acting-admin` (from `origin/staging`) |
| Base | `09ec19b` |
| Budget (design § 12) | 2 tasks · ~20 production (+ ~10 doc lines) + ~150 test LOC · 1 review round per task (+1 margin) |
| Node | Server: Node 20 (`C:\nvm4w\nodejs`). Client: Node ≥ 22 (`C:\Program Files\nodejs`) |

## Dependency graph

```
T-1 (server) ─┐
T-2 (client) ─┴─> G-1 (HITL on qatest, Santi)
```

T-1 and T-2 touch different packages and run in parallel.

## T-1: The AI routes take the acting role (server)

- **Status:** [ ]
- **Size:** S
- **Depends on:** none
- **Requirements:** FR-1 (sc. "Acting Admin saves the IRL reason" — BUT must NOT 403; sc. "other usage events are recorded"; sc. "reads the AI chips as the acted role", server side); FR-2 (all three scenarios, incl. BUT "a non-Admin's `X-Acting-Role` must NOT change its access"); NFR-1 (400 on an unknown header); NFR-2; NFR-3 (server build)
- **Design refs:** design.md § 3 rows 2, 3, 4 (server docs) · DD-1 · DD-2 · § 6 · § 11 P-1..P-7, P-9
- **Scope:** `server/src/assessment/ai-suggestions.controller.ts` (`list`, `record`: `@ActingRole()` + `asCaller`; `@ApiActingRole()`; the `list` and `record` descriptions name the acting Admin); `server/src/assessment/ai-suggestions.service.ts` (`list` / `record` take a `ReviewerCaller`; bodies unchanged); `server/src/assessment/AGENTS.md` (acting-role row: the AI routes take the header too). Not touched: `aiAudienceOf`, `scope.ts`, the usage store, the schema, `contract/**`, `missing-reasons`.
  - Backend route: lead `nestjs` · tests `nestjs-testing` · test-first (`tdd`).
- **Tests:** `server/test/ai-suggestions.e2e-spec.ts` (exemplar for the header: `server/test/assessment-admin-acting.e2e-spec.ts`; `a.send(…, { headers: { 'X-Acting-Role': … } })`, `test/support/assessment-app.ts:309-316`):
  - acting ASSESSOR, round-1 result: `validated_above_ai` → 204 and a usage row with `roleCode: 'ASSESSOR'`; `shown`, `copied`, `comment_saved` → 204 and stored;
  - `GET …/ai-suggestions`: acting TPB on a round-2 result → the TPB body with the copied / edited marks (a plain Admin gets none, `:288`); acting PPU on its round → 403 `AI_SUGGESTIONS_FORBIDDEN`;
  - acting LEAD_ASSESSOR on a round-2 result → event 204, `roleCode: 'LEAD_ASSESSOR'`;
  - acting TPB on a round-2 result → 403 `ASSESSMENT_READ_ONLY` (as a real TPB); acting PPU on its round → 403 `AI_SUGGESTIONS_FORBIDDEN` (as a real PPU);
  - off-round: acting ASSESSOR on a round-2 result → 403 `ASSESSMENT_READ_ONLY`;
  - non-Admin assessor with `X-Acting-Role: LEAD_ASSESSOR` → unchanged (its own role code stored); unknown header value → 400 `VALIDATION_FAILED`;
  - the existing plain-Admin cases (`:288` GET read-only, `:621` events 403) stay unchanged.
  Server unit (`server/src/assessment/` beside the controller, or the existing controller spec if one exists): the controller passes `asCaller(user, actingRole)` to `list` and `record`.
- **Verification:** `cd server && npm run build && npm test && npx vitest run --config ./vitest.config.e2e.ts test/ai-suggestions.e2e-spec.ts test/openapi.e2e-spec.ts test/assessment-admin-acting.e2e-spec.ts`, then the full `npm run test:e2e` once (Node 20). Known Windows-only unit failures to ignore: `ai-contract.spec.ts` (CRLF sha), `no-qa-tokens.spec.ts` (path separator).
- **Falsifier:** (1) drop `asCaller` from `record` (pass the raw user) → the acting ASSESSOR `validated_above_ai` case goes 204 → 403, red. (2) drop it from `list` only → the acting TPB `list` case loses the copied mark, red. (3) widen `aiAudienceOf` so `admin` is a reviewer (proposal Option B) → the plain-Admin `:621` case goes 403 → 204, red.
- **Red run:** observed at `ff8134f` (temporary probe in `test/ai-suggestions.e2e-spec.ts`, removed after the run): `POST events(code, id(1))` as `sub-admin` with `X-Acting-Role: ASSESSOR`, body `{ action: 'copied' }` → `AssertionError: expected 403 to be 204 // Object.is equality`.
- **Disqualifier:** a fixture whose result round differs from the acted role's round tests the off-round path, not the fix (P-7). An acting case asserted only on the HTTP status, with no stored row checked, does not prove the usage counts (FR-1 sc.2) — every 204 case also reads `a.aiUsage.rows`.
- **Consumers:** `server/test/ai-suggestions.e2e-spec.ts`, `assessment-round-two-effective-role.e2e-spec.ts`, `assessment-round-two-ppu.e2e-spec.ts`, `assessment-round-two-tpb.e2e-spec.ts`, `assessment-round-two-view.e2e-spec.ts`, `ingestion-ai-jobs.e2e-spec.ts`, `openapi.e2e-spec.ts` (P-6; all run by the full e2e).
- **Review:** full — it changes who may write on an access-checked route (override f).
- **Done when:** the red above is reproduced and quoted in `execution.md` before the fix; every listed e2e case and the unit test are green; the 3 falsifiers were run, observed red, reverted; server build, `npm test` (minus the two known Windows failures) and the full e2e are green.
- **Skills:** nestjs, nestjs-testing, tdd

## T-2: The interceptor tags the picked result's AI routes (client)

- **Status:** [x]
- **Size:** XS
- **Depends on:** none
- **Requirements:** FR-1 (sc. "reads the AI chips as the acted role" — AND IT MUST send the acting role only for the picked result; and the client half of sc. "saves the IRL reason"); NFR-3 (client build)
- **Design refs:** design.md § 3 rows 1, 4 (client comments) · DD-3 · § 11 P-1, P-6, P-8
- **Scope:** `client/src/app/core/api/acting-role.ts` (`RESULT_ROUTE` / `actingRoleFor` also match `/timelines/:t/results/:r/ai-suggestions` and its sub-paths for the picked result; update the comments at `:7-15` and `:62-65` that list the routes). Not touched: the hook, the dialog, the store, any UI.
  - Design route: n/a — no visual change.
- **Tests:** `client/src/app/core/api/acting-role.spec.ts`: the picked result's `ai-suggestions` and `ai-suggestions/<id>/events` → the role; another result's (other code, other timeline) `ai-suggestions` → null; no pick → null; the existing cases unchanged.
- **Verification:** `cd client && npx ng test --watch=false && npx ng build` (Node ≥ 22).
- **Falsifier:** (1) revert the route match → the AI events case gives null ≠ 'ASSESSOR', red. (2) match `ai-suggestions` without the timeline/result check → the other-result case gives 'ASSESSOR' ≠ null, red.
- **Red run:** observed at `09ec19b` (temporary probe in `acting-role.spec.ts`, removed after the run): `actingRoleFor(\`${API}/timelines/3/results/9890/ai-suggestions/abc/events\`, pick)` → `AssertionError: expected null to be 'ASSESSOR' // Object.is equality`.
- **Disqualifier:** a URL fixture for the picked result only cannot catch a match that ignores the ids — the other-result case is required. `ng test` green without `ng build` is not enough.
- **Consumers:** `acting-role.ts`, `acting-role.spec.ts`, `app.config.ts` (interceptor registration) (P-6).
- **Review:** checklist — one pure function and its comments.
- **Done when:** both falsifiers were run, observed red, reverted; `ng test` and `ng build` green.
- **Skills:** angular-developer, tdd

## G-1: HITL on qatest (after T-1 and T-2 reach `dev`)

- **Owner:** Santi.
- **Check:** as Admin, act as Assessor on a round-1 IRL / IUL result whose reported level is 2+ above an available AI level (e.g. 10208 in timeline 54 after undoing its validation, or a fresh one) → Approve → reason → Save.
  - **Pass:** no "could not be saved" error; the field shows Validated; the events call answers 204.
  - **Fail:** 403 again → stop; do not merge to `staging`.

## Coverage (scenario and clause)

| Requirement clause | Owner |
|---|---|
| FR-1 sc.1 event accepted · BUT not 403 | T-1 (server), T-2 (header) |
| FR-1 sc.1 AND the IRL field is validated | G-1 (client flow after 204, design § 4) |
| FR-1 sc.2 other events recorded and counted | T-1 (stored rows) |
| FR-1 sc.3 view of the acted role · AND IT MUST only the picked result | T-1 (`list`: acting TPB marks, acting PPU 403), T-2 (other-result case) |
| FR-2 plain Admin 403 | T-1 (existing `:621`, falsifier 3) |
| FR-2 TPB / PPU as the real role · BUT non-Admin unchanged | T-1 |
| FR-2 off its round → 403 | T-1 |
| NFR-1 header only; 400 on an unknown value | T-1 |
| NFR-2 no schema / no rewrite | T-1 (scope) |
| NFR-3 builds | T-1, T-2 |
| End-to-end on real data | G-1 |
