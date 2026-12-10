# Shared round-1 assessment — Test Report

**Overall: PASS.** Every automated suite is green, no product bug was found, and every FR-1 … FR-13 scenario has test evidence. The one spec gap found (FR-5's "Overview list" clause, with no screen to test) was resolved on 2026-12-10 by Santi by dropping the clause (§ 8). MySQL-only behaviour and the visual checks are owned by G-1.

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/round-one-shared-assessment` |
| Branch / commit tested | `feat/round-one-shared-assessment` at `228a60d` + the test files of this run |
| Date | 2026-12-10 |
| Leader | Claude Code, `claude-opus-5-5` (T1) |
| Testers | 2 `akili-tester` spawns on `opus` — the wrapper's `sonnet` is the Implementer model, so the per-spawn model was used (author ≠ tester) |
| Requirements | `requirements.md` FR-1 … FR-13, NFR-1 … NFR-7 (as amended 2026-12-09) |

## 2. Summary

| Suite | Status | Tests (after this run) | Added here |
|---|---|---|---|
| Backend unit (`server`, `pnpm test`) | PASS (baseline only) | 5,067 passed · 6 failed · 9 skipped | 0 (the 13 tasks' unit tests are cited) |
| Integration (`server`, `pnpm test:e2e`, HTTP over the in-memory world) | PASS | 52 files · 1,559 passed | 37 (`server/test/round-one-shared-assessment.journey.e2e-spec.ts`) |
| Frontend unit (`client`, `ng test`) | PASS — one spec gap | 113 files · 1,576 passed · 1 skipped | 26 |
| E2E (browser) | Not run — no browser runner in the project | — | — |
| MySQL integration (`step-close.mysql.spec.ts`) | Skip-gated — G-1 | 3 skipped | 0 |

- **The 6 backend failures are the pre-existing Windows CRLF baseline** (`src/ai-suggestions/ai-contract.spec.ts` 1, `src/auth/no-qa-tokens.spec.ts` 5), unchanged since before T-1; no new failure.
- **Delegation:** 2 suites, 2 Testers spawned in parallel (server and client are disjoint trees); no suite run inline. Skills — server: `nestjs-testing`, `systematic-debugging` at effort `xhigh`; client: `angular-developer` at effort `high`.
- **Mutation evidence (server Tester):** four deliberate production mutations, each restored — `leadScopeOf` always `core` (2 red), a sign-off counted as a change (1 red), reminder treats people as Admin (3 red), `LOAD_ROUND_ONE_OPEN` guard removed (1 red). The client Tester's mutation attempt was refused by the permission layer; no production file changed.
- **Stability:** the new server journey file passed 3 runs in a row.
- **Lookup note (client Tester):** `docs/ux-ui/design.md` read only for "Status vocabulary"; nothing visual judged.
- **Leader re-run (2026-12-10):** server lint exit 0; e2e `Tests 1559 passed (1559)`; unit `Tests 6 failed | 5067 passed | 9 skipped (5082)`; client `Tests 1576 passed | 1 skipped (1577)` — matches both Testers.

## 3. Backend Unit Tests

No new unit tests: the 13 tasks added ≈ 300 unit tests (rules truth tables, service-on-fakes, store SQL pins, the 2,000-row release simulation, the reminder moment across DST, the differential recipient test). They are cited per scenario in § 7. Command: `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot` → `6 failed | 5067 passed | 9 skipped` (baseline only).

## 4. Frontend Unit Tests

Command: `cd client && npx ng build && npx ng test --watch=false` → build exit 0 (pre-existing `qa-tokens.css` budget warning), `113 files, 1576 passed | 1 skipped`.

Added (26): `pages/workspace/review/review-view.round-one.tester.spec.ts` (new, 18), `results/results-view.spec.ts` (+4), `overview/overview-view.spec.ts` (+3), `pages/sp/sp-results-page.spec.ts` (+1). One inner-loop retry fixed a test defect (an "Updated" badge counted with the status badges).

## 5. Integration Tests

Command: `cd server && pnpm test:e2e --reporter=dot` → `52 files, 1559 passed`. New file `server/test/round-one-shared-assessment.journey.e2e-spec.ts`, 37 tests in 5 journeys:

| Journey | What it proves end to end |
|---|---|
| J1 Round 1 → close | Two assessors comment and sign off; "changed later by" and bare sign-offs; `assessedBy` order; status Assessed while pending; the step-1 close yields Returned / Quality Assessed / Not finished with keys kept; a second sweep changes nothing; one release per end |
| J2 Admin | 409 naming unreviewed fields; review → `returned` with comments program-visible; release as is → Quality Assessed; second release → 409; Finish vs Release-as-is fired together → one 200, one 409, one release |
| J3 Round 2 | `LOAD_ROUND_ONE_OPEN` with the count and nothing written; accepted after the close; the untouched result carried, the Admin-released one not; the Lead's `all` scope; non-core escalate → 409 `ASSESSMENT_FIELD_NOT_CORE`; tags equal the kept keys; round-2 writes add no reviewer row |
| J4 / J4b Reminder | One email per covered assessor with every result linked; none for a fully signed-off assessor, the Admin, a second run, or email off |

## 6. E2E Tests

Not run: the client has no browser test runner (no Playwright/Cypress), and choosing one is a TRD stack decision, not a test-run decision. The UI journeys are covered by component tests (§ 4) plus the G-1 UI walk (wording, 360 px, dark mode, focus).

## 7. Coverage & Traceability

| Requirement | Scenario | Test type | Test file or command | Result | Gap or notes |
|---|---|---|---|---|---|
| FR-1 | B comments after A signed off; refused `step_closed` after close | Integration | journey J1 "FR-1 …" | PASS | Also pins B's `lastChangeAt` after A's `signedAt` |
| FR-1 | B cannot withdraw A's comment | Integration | `assessment-comments.e2e-spec.ts` "Not someone else comment: 403…" | PASS | Cited |
| FR-2 | A signs off; Two sign-offs; Signing off again | Integration + unit | J1 "FR-2 …"; `assessment-reviewers.service.spec.ts` | PASS | No release, no end, no visibility |
| FR-2 | Confirm copy, toast, writable after a sign-off | Frontend | `review-view.round-one.spec.ts`; tester spec "…never says 'cannot be undone'…", "the toast is the sign-off one…" | PASS | |
| FR-3 | Last core green in round 1 does not end; round-2 auto-end kept | Integration + unit + frontend | J1; `assessment-ends.e2e-spec.ts`; `review-view.spec.ts:466,479,489` | PASS | |
| FR-4 | B changes after A's sign-off; a bare sign-off is not a change; nobody signed off | Integration + frontend | J1 "Two sign-offs"; tester spec "two bare sign-offs… never 'changed later by'" | PASS | |
| FR-5 | Two assessors (first-action order); an opener / quick-comment / GET adds no row | Integration | J1 "FR-5 …", "[gap]" | PASS | |
| FR-5 | Results meta "A, B"; Review header | Frontend | `results.mapper.spec.ts:40,72`; `review-view.round-one.spec.ts:189` | PASS | |
| FR-5 | ~~"Assessed by A, B" in the Overview list~~ | — | — | Dropped | No Overview screen lists results with assessors (`overview-live.ts:123` builds `OvRow.assessedBy`, no template reads it, also at `f09607d`). Clause dropped from FR-5 and design § 8 on 2026-12-10 (Santi) — see § 8 |
| FR-5 / FR-9 | No assessor names / no `not_finished` to PROGRAM | Integration + frontend | J1, J2 "[gap]"; `sp-results-page.spec.ts` | PASS | |
| FR-6 | Four outcomes; system end; complementary batch | Integration + unit | J1 "FR-6 …"; `step-close.service.spec.ts`; `assessment-rules.spec.ts` | PASS | |
| FR-7 | Not twice; results ended before; interrupted close | Integration + unit | J1 "FR-7 …"; `step-close.service.spec.ts` "a restart after 3 of 8" | PASS | Two real concurrent closes → G-1 |
| FR-7 | Dates of a closed step | Integration | `admin-config-timelines.e2e` "a closed step … 400 LOCKED" | PASS | Cited |
| FR-8 / NFR-1 | February batch: 2,000 → 40 calls, paced, once, back-off | Unit | `release.service.spec.ts` simulation | PASS | e2e pause is a no-op; pacing proven in unit |
| FR-9 | Admin list, filter, count; actions ADMIN only | Integration + frontend | J2 "FR-9 …"; `results-view.spec.ts`; tester spec it.each ×11 | PASS | |
| FR-10 | Reviews and finishes; releases as is (confirm first); unreviewed → 409; 403 / 409 `NOT_UNFINISHED` | Integration + frontend | J2; `assessment-admin-actions.e2e-spec.ts`; `review-view.round-one.spec.ts`; `results-view.spec.ts` | PASS | |
| FR-11 | Not fully closed → 409 with count; accepted after; untouched carried; Admin-released not carried; Lead all scope; non-core escalate refused | Integration | J3 | PASS | Two in-memory worlds bridged — one shared row proven only on MySQL (G-1) |
| FR-12 | Returned with gaps; no other field tagged | Integration + frontend | J3; `review-view.round-one.spec.ts` | PASS | |
| FR-13 | Reminder (list + links; not to signed-off; nothing when off; never twice) | Integration + unit | J4/J4b; `step-close-reminder.spec.ts` (DST, 250 links) | PASS | Reminder SQL → G-1 |
| NFR-2 | 0 double ends / releases | Integration + unit | J1, J2 race; `step-close.service.spec.ts` | PASS (fakes) | MySQL proof at G-1 |
| NFR-4 | Rounds 2–5 suites unchanged (shape-only updates allowed) | Regression | full `pnpm test:e2e` | PASS | |
| NFR-6 | Migration with or without the superseded 0019 | — | — | G-1 | Human MySQL apply |
| NFR-7 | 403 per route | Integration | `assessment-admin-actions.e2e-spec.ts` it.each (5 roles) | PASS | |

## 8. Remediation

| # | Finding | Type | Remediation |
|---|---|---|---|
| 1 | FR-5 "Assessed by A, B" in the **Overview list** — no such list exists (and none existed before this spec; design § 8 "as before" rested on a false premise) | Spec gap | **Resolved 2026-12-10 (Santi, option a):** the clause is dropped from `requirements.md` FR-5 (statement + "Two assessors" THEN) and `design.md` § 8 (Review aside / Results meta row); `tasks.md` T-11 requirement line updated. "Assessed by" stays in the Results row and the Review sidebar, both tested |

No `PRODUCT_BUG` was reported by either Tester.

## 9. Accepted Gaps (owned by G-1)

| Gap | Why not automated here | Where it is checked |
|---|---|---|
| MySQL: row-lock order / SKIP LOCKED, two concurrent closes, the system-end CHECK, migration 0019 + finisher backfill, reminder claim UNIQUE + people join, `countOpenRoundOne` / `endCarried`, one `timeline_results` row read by two modules | No local MySQL `_it` schema; the MySQL spec is skip-gated by design | G-1 step 1 (local `_it` schema, loopback only) |
| Browser E2E and visuals: wording, 360 px, dark mode, contrast, focus after a Results release, the Results ⋯ variant | No browser runner (TRD decision); jsdom cannot judge layout | G-1 step 5 (UI walk) |
| Real Reporting pacing in the field | e2e pause is a no-op | G-1 step 4 (logs) |
