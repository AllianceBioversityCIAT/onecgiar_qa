# Review presence — Execution Log

## Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/review-live-presence` |
| Branch | `feat/review-presence` (worktree `D:\PRMS\onecgiar_qa-presence`), from `origin/staging` at `906b7ce6` |
| Approval Mode | gated (from `proposal.md`) |
| Started | 2026-12-11 by Santi (`/akili-execute changes/review-live-presence`) |
| Leader | Claude Opus 5.5 (T1) |
| Implementer / Reviewer | `akili-implementer` (sonnet, T2) / `akili-reviewer` (opus, T3) — author ≠ auditor |
| Budget (design § 10) | 7 tasks · ~650 production LOC + ~700 test LOC · 10 review rounds |

### Run-level notes

- **Persona drift** (`akili doctor --agents`, akili-specs v2.47.0): `leader.md` (primary-instructions, test-harness) and `reviewer.md` (audit-checklist) are outdated; `implementer.md` is current. Not fixed here: the shared-file write discipline (`AGENTS.md` § Branches) forbids editing `.agents/` personas on a spec branch. Reported to the user; `akili doctor --agents --fix` belongs on `staging`.
- **Environment:** Node is not on the shell PATH on this machine; every command runs with `C:\Program Files\nodejs` prepended. The worktree had no `node_modules`; installed from the lockfiles (`pnpm install --frozen-lockfile` in `server/`, `npm ci` in `client/`).
- **Migration number (Leader decision, before T-1):** drizzle-kit names a migration by its journal position, so on this `staging` base it generates `0020_*`. The spec (tasks T-1, design § 4–5, P-12) requires `0021_review_presence`, because `0020_cycle_reporting_ipsr_phase` is on `dev`. The Implementer generates with drizzle-kit and then renames the SQL file, the snapshot file and the journal `tag` to `0021`; the journal `idx` and `when` stay as generated. `schema.spec.ts` only requires the journal tags to equal the sorted `.sql` file names (`schema.spec.ts:1167`), so this holds. When `0020` merges, the journal gets both entries in file order (design § 4).

## Task Execution History

### T-4: Add the client presence API and the `NOT_A_WRITE` request token — PASS

| Field | Value |
|---|---|
| Final status | PASS (attempt 1) |
| Date | 2026-12-11 |
| Attempts | 1 |
| Requirements covered | FR-5 Offline write queue (never queued or counted), FR-5 Server error (no toast, API layer), FR-1 acting header reaches the beat |
| Skills / effort | angular-developer · medium (as the task lists; no deviation) |
| Parallel with | T-1 (disjoint package, separate `node_modules`) |

**Attempt 1**
- Files changed: `client/src/app/core/http/request-context.ts`, `client/src/app/core/api/assessment-api.ts`, `client/src/app/core/api/assessment.models.ts`, `client/src/app/core/http/request-safety.interceptor.spec.ts`, `client/src/app/core/api/acting-role.spec.ts`.
- Implementer verification: `cd client && npx ng build && npx ng test --watch=false` → build 0 errors (one budget warning on `qa-tokens.css`, untouched); `Test Files 115 passed (115)`, `Tests 1619 passed | 1 skipped (1620)`.
- Falsifier 1 (`isWrite` ignores the token): `request-safety.interceptor.spec.ts` 3 failed / 10 passed — `AssertionError: expected true to be false // Object.is equality` on "adds no Idempotency-Key and leaves WriteEvents untouched"; also red: "is sent while a write of the same timeline sits in the unsent queue, without draining it", "a failed beat shows no toast and is not queued". Reverted.
- Falsifier 2 (path `…/results/:c/presence`, outside `/assessment/`): `acting-role.spec.ts` 2 failed / 12 passed — red on "sends the picked role on the presence beat and leave of that result (changes/review-live-presence)". Reverted.
- Red run: no pre-code red was captured (the token was written first); the falsifier reds above are the red evidence, both at assertion level.
- Evidence re-run (Leader inline): same command → `Test Files 115 passed (115)`, `Tests 1619 passed | 1 skipped (1620)`, bundle generation complete → **VERIFIED**.
- Reviewer (akili-reviewer, opus): **PASS** — token opt-in, `isWrite` keeps one non-test caller (P-8); the queued-write case holds a real undecided `PUT …/timelines/7/results/1/assessment/validations` so the Disqualifier does not apply; `Person` matches the server `ReviewerAuthor` (`assessment-view.ts:57-61`); `readAt?` optional.
- Diff delivered to the Reviewer by scratchpad path (195 lines; below the 300-line inline threshold — path used for brief economy).
- runtime events: none.

spawns: implementer 31 calls, 109296 tokens, ended complete; reviewer 14 calls, 51272 tokens, ended complete.

**ADVISORY (not gating)**
- Reliability: no test asserts that `AssessmentApi.beat()`/`leave()` themselves set `NOT_A_WRITE` and `SILENT_ERRORS`; dropping `.set(NOT_A_WRITE, true)` would keep every T-4 test green. Candidate for coverage in T-5's tests through the real API.
- Reliability: `round` is asserted on the PUT, not on the DELETE.
- Readability: `leave()` passes an unsent label through `silent()` that can never show, since the request is never queued.
- Risk: low; a future misuse of the token on a real write would silently drop the `Idempotency-Key` and ordering (JSDoc warns).

**Implementer assumptions (verbatim from the report)**
- `ReviewerAuthor` does not exist as a client type. The existing client `Person` (`id`, `nickname`, `admin?`) is the shape the view uses, so I reused it for `PresenceAnswer`.
- `leave()` returns `Observable<void>`. It reads the 204 raw and does not unwrap an envelope.
- The `since` body is `{}` when no `readAt` is available.
- `assessment.models.ts` has CRLF line endings.

Decisions: none beyond the run-level notes. Issues: none.
Final verification: VERIFIED + Reviewer PASS.
Running totals vs budget: tasks 1/7 closed · production LOC ≈ 47 client (T-4) · review rounds 1/10 (2 with T-1's in flight).
