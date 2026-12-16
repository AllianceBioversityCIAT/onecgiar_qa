# Kaizen Entry — bugfix/ai-events-acting-admin

## Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/ai-events-acting-admin` |
| Date | 2026-12-15 |
| Branch | docs/archive-done-specs-2026-12-15 (spec branch — Integration Branch: staging) |
| Archive Run | 2 (run 1: 2026-12-07 on `fix/ai-events-acting-admin`, commit `3502e889`, never reached `staging`; carried forward unchanged) |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 2 + G-1 | tasks.md |
| Reviewer FAIL rework attempts | 0 | execution.md |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 | execution.md |
| PRODUCT_BUGs | 0 (no test-report.md, absence accepted) | — |
| Judgment-day severe findings | 0 (INFO J-1..J-9 only) | judgment.md |
| Validation FAIL / WARN | 0 / 5 | validation-report.md |
| Tasks closed under `REVIEW_WAIVED` (by flag) | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` (by task) | 0 | execution.md |
| Escaped defects (§3) | 0 against a skipped review; 1 design gap found post-merge by Yeck (W-1, fixed by `bugfix/ai-usage-admin-role-code`) | validation-report.md W-1 |
| Budget | test LOC ~285 vs ~150 (×1.9) — tripwire fired, accepted | execution.md T-1 |

## Lessons

- **KZ-bugfix--ai-events-acting-admin-1 — A new writer to a once-per-key metrics table was not checked against who else writes that key.** (Product + Methodology, Medium)
  - Root cause: the premise ledger verified the usage row's shape (P-5: role code, no user) but not the paths that now write it. With F-035 an Admin opens every result acting as Assessor by default, so merely viewing logs `shown` as an assessor, and the unique key (suggestion, membership, step, action) lets the Admin's first event take the real assessor's slot. Every gate passed; Yeck found it after the merge to `staging`, and it needed a follow-up spec.
  - Evidence: design.md § 11 P-5; validation-report.md § 11 W-1; Yeck's review 2026-12-07 (point 1).
  - Standardization: → P1 (local), P2 (upstream)

## Noted, not a lesson

- Full server e2e flaked once on 2 OpenAPI checks (`ingestion-loads`, `users-admin-idempotency`); both passed alone and on re-run (execution.md T-1 re-run). Recurrence feed.
- `akili doctor --agents` persona drift (leader, reviewer, tester sections outdated; `nestjs-expert` retired at `AGENTS.md:171`) — Santi chose a separate branch.
- Client build `qa-tokens.css` budget warning (+163 B), pre-existing file.
- Run 2 note: an archive commit made on a spec branch after that branch merged never reaches `staging`. Second archive of this spec for that reason; one sighting, below the lesson bar.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `docs/specs/general-setup/design.md` (Conventions → Premise Ledger) |
| Edit | When a change adds a caller or role to a write that is deduplicated or feeds metrics (unique key, once-per-step row), the ledger lists the key and every path that now reaches the write — including default entries such as the Admin's automatic act-as (F-035) — and states whose row wins. |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P2

| Field | Value |
|---|---|
| Kind | upstream |
| Target | methodology |
| Edit | Premise Ledger: a change that widens who may call a deduplicated or metrics write must list the dedupe key and every path (including default/implicit ones) that now reaches it, and say whose record wins the key. |
| Severity | Medium |
| Status | upstreamed (2026-12-15, docs/specs/kaizen/upstream-2026-12-15.md) |

### P3

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Add source `bugfix/ai-events-acting-admin` — recurrence (×1.9): sized from the gates (9 e2e cases + unit + client spec) but the per-gate fixture setup (a second round-2 world with its own AI item) was not counted. Note: budget each gate's fixture/world setup, not only its assertions. |
| Severity | Medium |
| Status | applied (2026-12-15) |

### Archive Step 3 (constitution sync)

- **Guide sync:** none — `server/src/assessment/AGENTS.md` updated inside the spec.
- **Factual sweep of root `CLAUDE.md` / `AGENTS.md`:** no claim falsified.
- **TRD & ADR:** no ADR overturned.
- **CodeGraph:** `.codegraph/` absent, no re-index applies.
