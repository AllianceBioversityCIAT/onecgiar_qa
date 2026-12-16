# Validation Report — An Admin acting as Assessor can save the IRL / IUL reason

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-events-acting-admin` |
| Date | 2026-12-07 |
| Auditor | Claude Opus 5.5 (T3) — the code was written by `akili-implementer` (sonnet, T2): author ≠ auditor |
| Code audited | `fix/ai-events-acting-admin` @ `1e6418a`; identical code on `staging` @ `d42692b` and `dev` @ `1f46642` |
| Verdict | **PASS with 5 WARN** — no FAIL; archive-ready once the WARNs are accepted |

## 2. Summary

| Area | Result |
|---|---|
| Tasks (T-1, T-2, G-1) | PASS |
| Files vs design | PASS |
| Build, lint, tests | PASS |
| Requirement coverage (FR-1, FR-2, NFR-1..3) | PASS — 1 advisory gap (non-Admin header on `GET`) |
| Design conformance | PASS |
| Follow-ups | 5 WARN (metrics role code, test budget, no `test-report.md`, flaky e2e, persona drift) |

The bug is fixed end to end: on qatest an Admin acting as Assessor saved the IRL reason on 10208 (events `POST` → 204, field Validated), where it answered 403 `ASSESSMENT_READ_ONLY` before.

## 3. Task Completion

| Task | Status | Evidence (`execution.md`) | Result |
|---|---|---|---|
| T-1 server | `[x]` | Red run quoted · 3 falsifiers red · 2 parallel lens Reviewers PASS · Leader re-run VERIFIED | PASS |
| T-2 client | `[x]` | Red run quoted · 2 falsifiers red · Reviewer PASS · Leader re-run VERIFIED | PASS |
| G-1 qatest | done | 10208, timeline 54: events 204, validation 200, field Validated | PASS |

## 4. File Existence

| Design § 3 / § 4 file | Change | Result |
|---|---|---|
| `client/src/app/core/api/acting-role.ts` | `RESULT_ROUTE` matches `assessment\|ai-suggestions`; comments updated | PASS |
| `server/src/assessment/ai-suggestions.controller.ts` | `@ActingRole()` + `asCaller` + `@ApiActingRole()` on `list` and `record`; both descriptions name the acting Admin | PASS |
| `server/src/assessment/ai-suggestions.service.ts` | `list` / `record` take `ReviewerCaller`; bodies unchanged | PASS |
| `server/src/assessment/AGENTS.md` | Header row names the two AI routes | PASS |
| Tests: `acting-role.spec.ts`, `ai-suggestions.e2e-spec.ts`, new `ai-suggestions.controller.spec.ts` | Added | PASS |
| Not touched: `aiAudienceOf`, `scope.ts`, usage store, schema, `contract/**`, `missing-reasons` | Confirmed absent from the diff | PASS |

## 5. Build Integrity

Re-run by the auditor on 2026-12-07:

| Command | Result |
|---|---|
| `server`: `npm run build` (Node 20) | exit 0 |
| `server`: `npm run lint` (oxlint type-aware) | exit 0 |
| `server`: unit `ai-suggestions.controller.spec.ts` + `acting-role.spec.ts` | 7 / 7 |
| `server`: e2e `ai-suggestions`, `assessment-admin-acting`, `openapi` | 73 / 73 |
| `client`: `ng lint` | exit 0 · 6 warnings, none in `acting-role.*` |
| `client`: `ng test` `acting-role.spec.ts` | 13 / 13 |
| `client`: full `ng test` + `ng build` (Leader re-run during execute) | 1498 passed / 1 skipped · build OK (pre-existing `qa-tokens.css` budget warning, +163 B) |
| `server`: full `npm run test:e2e` (execute) | 1480 / 1480 on run 2; run 1 had 2 flaky OpenAPI checks in unrelated suites (W-4) |

## 6. Requirement Coverage

| Clause | Evidence | Result |
|---|---|---|
| FR-1 sc.1 `validated_above_ai` accepted (204) and stored | e2e acting ASSESSOR → 204 + row `roleCode: 'ASSESSOR'`; G-1 204 | PASS |
| FR-1 sc.1 AND the IRL field is validated | G-1: validation 200, field Validated | PASS |
| FR-1 sc.1 BUT must NOT 403 | Red run `expected 403 to be 204` → green; falsifier 1 red | PASS |
| FR-1 sc.2 `shown` / `copied` / `comment_saved` recorded, counted as assessor | e2e: 204 + stored rows as ASSESSOR | PASS |
| FR-1 sc.3 list as the acted role (TPB marks; PPU refused; Assessor/Lead same list) | e2e acting TPB marks, acting PPU 403; Assessor/Lead same body by design (P-9, existing `:288/:300`) | PASS |
| FR-1 sc.3 AND IT MUST send the role only for the picked result | `acting-role.spec.ts` other-result and other-timeline → null; falsifier 2 red | PASS |
| FR-2 plain Admin 403 | Existing e2e `:621` unchanged; falsifier 3 red | PASS |
| FR-2 acting TPB / PPU refused as the real role | e2e TPB 403 `ASSESSMENT_READ_ONLY`, PPU 403 `AI_SUGGESTIONS_FORBIDDEN` | PASS |
| FR-2 BUT a non-Admin's header must NOT change its access | e2e on `POST` (row stays ASSESSOR); `GET` not exercised — enforcement shared in `resolveAccess` (advisory A-1) | PASS |
| FR-2 off-round → 403 | e2e acting ASSESSOR on round-2 → 403; falsifier 3 red | PASS |
| NFR-1 header only; unknown value → 400 | e2e 400 `VALIDATION_FAILED` on both routes; `openapi` e2e green | PASS |
| NFR-2 no schema change, no rewrite | Diff has no schema or migration file | PASS |
| NFR-3 builds | § 5 | PASS |

No `AI Agent: yes` → no eval gate.

## 7. Linting & Code Quality

Lint clean (§ 5). Pattern matches `assessment.controller.ts` (`@ActingRole()` → `asCaller`). `// @akili-spec` marker present.

**Advisory (4R, not spec violations):**

| ID | Lens | Note |
|---|---|---|
| A-1 | Risk | No e2e sends a non-Admin's `X-Acting-Role` on `GET`; low risk (shared `resolveAccess`) |
| A-2 | Risk | `ApiActingRole` text says "Ignored for any other caller", yet any invalid value gets 400 — doc wording only |
| A-3 | Reliability | Acting-TPB list test asserts default marks (`copiedByReviewer: false`); seeding a `copied` row would prove the read |
| A-4 | Reliability | `shown/copied/comment_saved` e2e does not assert the comment `POST` status it depends on |
| A-5 | Readability | Round-2 `world()` repeats the AI item shape of the top-level describe |
| A-6 | Reliability | Usage is once per (suggestion, membership, step, action): a second `POST` is a 204 no-op (Yeck). Tests must not assume a row is always inserted — current tests use fresh worlds |

## 8. Design Conformance

| Check | Result |
|---|---|
| DD-1 reuse `asCaller`; `aiAudienceOf` not widened | PASS |
| DD-2 `list` takes it too (acting TPB marks — Yeck confirmed coherent, OQ-2) | PASS |
| DD-3 interceptor tags only the picked result's AI routes | PASS |
| § 9 header-only contract; deploy order free | PASS |
| Proposal intent (Option A) | PASS |
| Cross-document figures: FR-1 sc.1 levels 7 / 5 = G-1 dialog ("reported level 7 … AI … 5"); budget ~20 prod LOC = actual (controller +16/-5, service +3/-3); test LOC ~285 vs ~150 (W-2) | PASS / W-2 |
| UI design review | N/A — no visual change |

## 9. Test Evidence Summary

No `test-report.md`: Lite · Bug Mode spec, tests authored test-first inside each task (W-3). Evidence lives in `execution.md`: red runs before the fix, 5 falsifiers observed red, 3 Reviewer PASS verdicts, 2 non-author re-runs, G-1 on qatest.

## 10. Agent Guide / Constitution Impact

No new module or boundary. `server/src/assessment/AGENTS.md` was updated in T-1 itself (acting-role header row) — not stale. No `## Constitution Impact` block needed.

## 11. Remediation

| ID | Severity | Finding | Recommendation |
|---|---|---|---|
| W-1 | WARN | Metrics (Yeck, 2026-12-07): acting-Admin rows are stored as `ASSESSOR` / `LEAD_ASSESSOR`; with F-035's default act-as, an Admin only viewing a result logs `shown` as an assessor, mixing coordinator activity into future shown-vs-copied metrics (P2-4193 / P2-4194). The unique key (suggestion, membership, step, action) also lets the first event win, so an Admin's event can take the real assessor's slot. No report reads the table yet | **Accepted as follow-up** — Santi decided 2026-12-07: new bugfix spec storing acting-Admin rows under a separate role code (`ADMIN_AS_ASSESSOR` / `ADMIN_AS_LEAD_ASSESSOR`; `role_code` is `varchar(32)`, no schema change), and correct the 7-dic decision in `docs/qa-context.md` there |
| W-2 | WARN | Test LOC ~285 vs ~150 budget | Accepted by Santi at the execute gate (2026-12-07) |
| W-3 | WARN | No `test-report.md` | Accept: evidence in `execution.md` (§ 9) |
| W-4 | WARN | 2 OpenAPI e2e checks (`ingestion-loads`, `users-admin-idempotency`) failed once in a full run, passed alone and on re-run | Out of scope; track as flaky |
| W-5 | WARN | `.agents/` persona drift (`akili doctor --agents`) | Santi: update in a separate branch |

## 12. Archive Readiness Recommendation

**Ready to archive** once W-1..W-5 are accepted (W-1 and W-2 already decided by Santi). Next:

```text
/akili-archive bugfix/ai-events-acting-admin
```
