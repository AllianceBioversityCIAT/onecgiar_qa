# Validation Report — Reporting phase per cycle

> **Update 2026-12-02: R-1 closed** — manual check done on qatest (desktop by the Leader via Claude in Chrome, phone by Santi; `execution.md` T-4, `evidence/`); T-4 `[x]`. **Archive-ready.** Original verdict below.
>
> **Verdict: WARN — not archive-ready yet.** The code meets FR-1, FR-3 (as amended) and FR-4, plus every FR-2 clause jsdom can test. The build, lint and all suites are green at `710ca1b`; the only failures are the 6 known Windows-only unit tests. **One thing blocks archive:** the manual browser check of the Cycle screen (desktop and 375 px), which is a T-4 done criterion. It is owned by Santi and needs migration `0017` applied to `qadb` first. Until then T-4 stays `[~]` and the design gate reads `WARN (unverified)`.

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/cycle-reporting-phase` |
| Validated at | `710ca1b` (branch `feat/cycle-reporting-phase`, worktree `D:/PRMS/onecgiar_qa-review-open`) |
| Date | 2026-12-02 |
| Validator | Claude Code `opus` (T3). The Implementers ran on `sonnet`, so author ≠ auditor; this session was also the Leader |
| Inputs | `proposal.md` (no Visual Reference: Santi declined a mockup), `requirements.md`, `design.md`, `tasks.md`, `execution.md`, `judgment.md`. No `test-report.md` (`/akili-test` was not run), so coverage was checked directly against `execution.md` and the code |
| Deliverable / AI Agent | software / no, so there is no eval gate and no final look |

## 2. Summary

| Area | Result | Note |
|---|---|---|
| Tasks | WARN | T-1, T-2, T-3, T-5 `[x]` with full evidence; T-4 `[~]` (code PASS, manual check owed) |
| Files | PASS | Every path in design § 4 exists; the extra files are recorded in `execution.md` (P-9 sweep, test support) |
| Build integrity | PASS | Lint, `nest build`, `ng build` and all suites are green apart from the known baseline |
| Requirement coverage | WARN | FR-2 *Phone width* and NFR-4 *visible focus* are manual only and still owed; FR-3 closed-cycle scenario is forward-looking (amended, approved) |
| Quality (4R) | PASS with advisories | No spec violation; 14 advisory items carried forward |
| Design conformance | WARN | The design gate cannot be PASS until the visual check is done; spec figure drift was corrected in this pass |
| Constitution impact | PASS | The module guides were updated in T-5 (named deliverables); 3 items are pending for `staging` |

Remediation items: **1 blocking** (R-1) · 4 non-blocking.

## 3. Task Completion

| Task | Status | Evidence in `execution.md` | Result |
|---|---|---|---|
| T-1 Server: column, route, view field | `[x]` | Attempt 1 PASS (parallel lenses A + B), 4 falsifier reds, P-9 list, Leader re-run VERIFIED | PASS |
| T-2 Server: link carries the phase | `[x]` | Attempt 1 PASS, 4 falsifier reds, VERIFIED; spec tension raised and decided | PASS |
| T-3 Client: contract, API, store | `[x]` | Attempt 1 PASS, 3 falsifier reds, VERIFIED | PASS |
| T-4 Client: Cycle screen row | `[~]` | Attempt 1 FAIL, then attempt 2 PASS, 4 + 1 falsifier reds, VERIFIED; blocker for the manual check probed and confirmed | **WARN**: done criterion "manual check at desktop and 375 px, screenshots" is owed |
| T-5 Docs: business rule, guides | `[x]` | Attempt 1 FAIL, then attempt 2 PASS, greps VERIFIED | PASS |

## 4. File Existence

Every file in design § 4 exists at HEAD, as do the `@akili-spec changes/cycle-reporting-phase` markers in the cycle controller, service, store, DTO and link function, and in the client API, store and view. Files changed outside the § 4 list, all accounted for in `execution.md`:

- the P-9 sweep (10 test files that build `cycles` rows by hand);
- `test/support/admin-config-app.ts` (adds `'put'`) and `test/support/ingestion-app.ts`;
- the new `sp-view/sp-view.service.spec.ts`;
- `drizzle/meta/0017_snapshot.json` and `_journal.json` (generated).

Result: **PASS**.

## 5. Build Integrity (run at `710ca1b`)

`pnpm` is not on PATH on this machine; the same scripts ran through `npx`.

| Command | Result |
|---|---|
| `server: npx oxlint --type-aware src/ test/` | exit 0 |
| `server: npx nest build` | exit 0 |
| `server: npx tsc --noEmit -p tsconfig.json` | 28 errors, all pre-existing; none mentions `reportingPhase`, `reporting-link`, `MembershipRecord` or `cycle-view` |
| `server: npx vitest run` | Test Files 2 failed · 136 passed · 1 skipped (139); Tests 6 failed · 4540 passed · 6 skipped. The 6 failures are the known Windows baseline (`no-qa-tokens.spec.ts` ×5, `ai-contract.spec.ts` ×1) |
| `server: npx vitest run --config ./vitest.config.e2e.ts` | Test Files 48 passed (48), Tests 1441 passed (1441) |
| `client: npx ng build` | exit 0; warning `bundle initial exceeded maximum budget` (677.05 kB vs 500 kB) is pre-existing, since the Cycle view is a lazy route and is not in the initial bundle |
| `client: npx ng test --watch=false` | Test Files 103 passed (103), Tests 1305 passed · 1 skipped (1306) |
| Environment boot smoke | **BLOCKED**: no `server/.env` in this worktree, `0017` not applied to the shared `qadb` (a human step), and the app requires a Cognito login (probe recorded in `execution.md` T-4) |

Result: **PASS** (boot smoke BLOCKED, which is why the T-4 manual check is owed).

## 6. Requirement Coverage

Checked per scenario and per `BUT` / `AND IT MUST` clause, with code spot-checked at HEAD.

| Requirement · clause | Task | Code evidence | Test evidence | Result |
|---|---|---|---|---|
| FR-1 Set · one log line · `AND IT MUST` repeat-safe | T-1 | `cycles.service.ts:186-199` (`logged('cycle_reporting_phase_update')`, `FOR UPDATE`) | e2e PUT 36 → 200, same value twice; UoW SQL pin; log-line test | PASS |
| FR-1 Change or clear | T-1 | `cycles.store.ts:143-148` sets only `reportingPhaseId` | e2e 37, `null` | PASS |
| FR-1 Closed cycle · `BUT` status and other fields unchanged | T-1 | single-column `UPDATE` | e2e compares the whole `world.cycles`; falsifier F2 red | PASS |
| FR-1 Invalid value · `BUT` stored value unchanged | T-1 | DTO `ValidateIf(v !== null)` + `IsInt` + `Min(1)` + `Max(UNSIGNED_INT_MAX)` | e2e `0`, `-1`, `1.5`, `"36"`, `4294967296`, missing, extra key → 400; value re-read with a fresh `GET`; F1 red | PASS (the extra-key case names `other` / `UNKNOWN_FIELD`, an accepted reading, see § 8) |
| FR-1 Not an admin → 403 · `BUT` unchanged | T-1 | class-level `@RequirePermission(ADMIN_ACCESS)` (`cycles.controller.ts:60`), no handler override | e2e every grantable role; F3 red | PASS |
| FR-1 Unknown cycle → 404 | T-1 | `CycleNotFoundError` | e2e 404 `CYCLES_NOT_FOUND` | PASS |
| FR-2 Show and edit (value or "Not set", edit, help text, no reload) | T-4 (T-3) | `cycle-view.html:8-49` | `cycle-view.spec.ts` | PASS |
| FR-2 States: loading, no double press | T-4 | `[loading]` + in-flight guard (`cycle-view.ts:341`) | pending-promise test; falsifier 3 red | PASS |
| FR-2 States: 400 shows the error next to the field and keeps the typed value | T-4 | `fields` branch, `role="alert"`, `aria-invalid`, `aria-describedby` | falsifier 2 red | PASS |
| FR-2 States: network or server error shows the toast and the stored value | T-4 | toast, then `cancelPhase()` | attempt-2 test asserts the row shows 36 | PASS |
| FR-2 States · `AND IT MUST` digits only, keyboard-reachable, visible label | T-4 | `inputmode="numeric"`, digit filter, `<label for>` | spec (letters ignored, label) | PASS in jsdom; keyboard focus ring is manual, see NFR-4 |
| FR-2 No active cycle · `BUT` no edit for draft or closed cycles | T-4 | `@if (store.cycle())` | falsifier 1 red | PASS |
| FR-2 Phone width (375 px, no horizontal scroll) | T-4 | `max-sm:w-full`, wrapping row | none (jsdom cannot measure layout) | **WARN: manual check owed** |
| FR-3 Has phase · both views, same address | T-2 | `reporting-link.ts`; `assessment.service.ts:2930`; `sp-view.service.ts:450` | unit + SP e2e same-address case | PASS |
| FR-3 Without a phase → unchanged | T-2 | `typeof phaseId !== 'number'` returns the filled template | existing pins green | PASS |
| FR-3 Closed cycle after a new one opens | T-2 | phase read from the membership's own cycle (`assessment.store.ts:614`) | two-cycle e2e; falsifier 4 red | PASS as amended (forward-looking, Santi 2026-12-02) |
| FR-3 Query string → `&` before `#` · `BUT` no second `?`, no re-encoding · `AND IT MUST NOT` fail | T-2 | text insertion, no URL parsing | `?tab=1`, `#top`, upper-case host, `:443`, `%20` cases; falsifiers 1 and 2 red | PASS |
| FR-3 No template → `null` | T-2 | `template === undefined` | unit case | PASS |
| FR-3 `BUT` independent of role, round, step, read-only state, status | T-2 | the code path does not branch on any of them | existing review-page specs green | PASS |
| FR-4 Business rule with date and source | T-5 | `docs/qa-context.md:54`, `:63` | greps | PASS |
| NFR-1 Existing cycles read no value | T-1 | nullable column, no default | `GET /cycles` pins `reportingPhaseId: null` | PASS |
| NFR-2 Response fields are additive; client tolerates a missing field | T-1, T-3 | optional `reportingPhaseId?` read as `?? null` | store test "missing field reads null" | PASS |
| NFR-3 Down script | T-1 | `drizzle/rollback/0017_…down.sql` (LOSSY header, `__drizzle_migrations` note) | review only | PASS |
| NFR-4 Label, focus, error announced | T-4 | label, `aria-invalid`, `role="alert"`, `aria-describedby` | spec asserts the help and error ids | PASS in jsdom; **visible focus is a manual check** (input cue is a 1 px border, `focus-visible:ring-0`) |

## 7. Linting & Code Quality

The lint is clean, and no spec violation was found in the spot-check.

**4R advisory findings** carried forward from `execution.md`. These are advisory only; none blocks archive.

| Lens | Finding | Source |
|---|---|---|
| Reliability | The e2e "not keyed" case cannot fail; the OpenAPI check is the real guard | T-1 A/B |
| Reliability | The in-memory `setReportingPhase` has no range check | T-1 A |
| Risk | `undefined` reaching the Drizzle store would cause a 500 (unreachable through the DTO) | T-1 B |
| Readability | `reportingUrlFor` takes an optional `phaseId`, while `reportingUrlOf` requires it | T-2 |
| Reliability | `sp-view.service.spec.ts` builds the service from 6 positional `{} as never` arguments | T-2 |
| Reliability | `typeof phaseId` accepts `NaN` and `0`; harmless under the DTO range | T-2 |
| Readability | The store's `reportingPhaseId` computed sits beside `cycle()`; `TimelineSaveOutcome` is used for a cycle save | T-3 |
| A11y | The `aria-live` span is inserted together with its content, so it is likely not announced; focus back to Edit is the effective feedback | T-4 |
| Copy | The empty-Save message offers "Clear" when no value exists | T-4 |
| Visual | `hlmField` defaults; `max-sm:w-full` is now redundant | T-4 |
| A11y | The input's focus cue is a 1 px border (check it in R-1) | T-4 |
| Tests | Use `q(...)?.textContent` so a red shows as an assertion diff | T-4 |
| Docs | `admin-config/AGENTS.md:31` lock order omits the new write; `database/AGENTS.md:25` does not say "lossy"; the e2e comments say "marked active" where the fake defaults the status | T-5 |
| Out of scope | The drawers' `[attr.aria-describedby]` on `hlmInput` may never land (same host-binding cause): candidate for a bug proposal | T-4 Implementer |

## 8. Design Conformance

| Check | Result | Note |
|---|---|---|
| DD-1 to DD-8 | PASS | Nullable column with no key; dedicated PUT with no Idempotency-Key; membership query read; text insertion; one log line; inline edit under the title; supersedes the prior DD-4; active cycle only on screen |
| Documented drift | PASS | The FR-3 closed-cycle amendment and the P-1 correction (Santi, 2026-12-02) are recorded in `requirements.md`, `design.md` and `execution.md` |
| Accepted readings | WARN (minor) | `tasks.md` T-1 says the extra-key case fails "on `reportingPhaseId`", but the shipped behaviour names `other` / `UNKNOWN_FIELD` (global pipe, P-15). `tasks.md` T-2 puts the "same address" check in the SP unit spec, while it lives in the SP e2e. Both readings are recorded in `execution.md` |
| Cross-document figures | Corrected in this pass | `tasks.md:7` still said "~520 LOC", after the `design.md` § 12 amendment, so it now reads ~1,200 with the overrun noted. `design.md` § 12 now records the final ~1,212 LOC and 8 rounds. The `requirements.md` § 8 owning-task column said "Phase 3", so it now names T-1 to T-5. Forward sweep: `grep -n "520"` finds only the historical rows in `design.md:140` (amended in place) and `execution.md:68` (log). Backward sweep: no document cites the corrected cells |
| Proposal alignment | PASS | Intent (open the reviewed version), scope (admin field plus link) and non-goals (no Reporting lookup, no per-timeline phase) all hold |

### Design Review (UI: Cycle screen)

| Item | Value |
|---|---|
| Skill source | `vendored (4.11.0)` at `C:/Users/santiagosanchez/.claude/skills/impeccable` (`UPSTREAM.md` present; hash verification not run). Home `C:/Users/santiagosanchez`. Other copies: none |
| Engine state | `consent needed`: no `IMPECCABLE_BIN`, no bundled binary, no `~/.impeccable/bin`, no `impeccable` on PATH. **Not asked in this phase:** no running app to scan (boot smoke BLOCKED); offered at the gate |
| Page mode | Operate (admin screen) |
| Scan matrix | Source scan `Unevaluated (engine not installed)` · URL desktop `1280x800` / mobile `390x844`: `Unevaluated (app not runnable in this worktree)` |
| First-visit pass | `Unevaluated (no running app)` at `1280x800`, `390x844`, `1366x768` and `375x667`. The new row is not the screen's primary CTA, so a first-visit failure is not expected; it still needs the manual fold check |
| Critique / audit | Code-level review only: reuses the drawer input style and `qaBtn`, existing tokens (`--field-bg`, `--danger`, `--qa-mono`, `--fs-13`), no new tokens; English copy |
| Waivers | none |
| **Gate** | **WARN (unverified first visit and layout)**: never PASS until the manual check (R-1) is recorded |

## 9. Test Evidence Summary

| Gate (requirements § 7 defect classes) | Evidence |
|---|---|
| Phase appended wrongly | `reporting-link.spec.ts` (6 new cases, falsifiers 1–2) |
| One view without the phase | assessment and SP unit specs plus both e2e suites (falsifier 3) |
| Column or migration drift | `schema.spec.ts` column map plus the 0017 SQL pin and migration count; `nest build` |
| Route open, bad validation, repeat not safe | `admin-config-cycles.e2e-spec.ts` (90 tests incl. OpenAPI; falsifiers F1–F4) |
| Response shape breaks a reader | strict e2e pins, `nest build`, `ng build` |
| Screen show/save/clear/states | `cycle-view.spec.ts` (11 tests), `cycle-store.spec.ts`, `cycles-api.spec.ts` |
| Layout at 375 px, focus ring | **Owed**: human browser check (R-1) |
| Admin types a wrong number | Accepted risk (help text; the value can be edited at any time) |

## 10. Agent Guide / Constitution Impact

`execution.md` has no `## Constitution Impact` block. No module was created; the cycles module's public surface grew by one route, and T-5 updated `server/src/admin-config/AGENTS.md` and `server/src/database/AGENTS.md` as named deliverables. **PASS.**

Pending for `staging` (Shared-File Write Discipline), to be taken up by `/akili-archive`:

1. `akili doctor --agents --fix` (persona drift in `leader.md`, `reviewer.md` and `tester.md`).
2. Retire `nestjs-expert` in `AGENTS.md:171`.
3. Complete the migration list in `server/src/database/AGENTS.md:14`, which stops at 0008 (pre-existing).
4. CodeGraph: not initialized, so there is nothing to re-index.

## 11. Remediation

| ID | Severity | What | Owner | Blocks archive |
|---|---|---|---|---|
| R-1 | **Blocking** | Manual browser check of the Cycle screen at desktop and 375 px: the row and form are visible, there is no horizontal scroll, Tab reaches Edit, input, Save, Clear and Cancel with a visible focus (judge the input's 1 px border cue), and the error is read next to the field. Add the screenshots to `execution.md` T-4, then flip T-4 to `[x]`. Prerequisite: Juanda or Cris apply `0017` to `qadb` | Santi (after Juanda/Cris) | Yes |
| R-2 | Low | `docs/qa-context.md:75` open question (2027: new phase or reconfigure the active one?). It may be about the QA timeline, not the PRMS phase, so Santi decides whether the new rule at `:54` answers it | Santi | No |
| R-3 | Low | Optional: install the Impeccable engine (with consent) and run the detector scan matrix on the Cycle screen once the app runs | Santi | No |
| R-4 | Low | Optional bug proposal: `[attr.aria-describedby]` on `hlmInput` in the drawers may never reach the input | Front lead (Yeck) | No |
| R-5 | Info | Run `/akili-test` if a `test-report.md` is wanted. The coverage above was verified directly | — | No |

## 12. Archive Readiness Recommendation

**Not yet.** Close R-1, flip T-4 to `[x]`, then run:

```text
/akili-archive changes/cycle-reporting-phase
```

Every other check is PASS or an accepted WARN; the advisories do not block.
