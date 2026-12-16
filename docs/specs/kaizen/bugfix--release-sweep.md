# Kaizen Entry — bugfix/release-sweep

## Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/release-sweep` |
| Date | 2026-12-15 |
| Branch | docs/archive-done-specs-2026-12-15 (spec branch — Integration Branch: staging) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 1 | tasks.md |
| Reviewer FAIL rework attempts | 1 (T-1 attempt 1: unfenced defer, R-5 partly met, shutdown wait) | execution.md — T-1 |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 (one spec amendment: R-5 reworded by the back lead) | execution.md — Spec amendment |
| PRODUCT_BUGs | n/a (no test-report.md, absence accepted) | — |
| Judgment-day severe findings | n/a (Lite, no judgment) | — |
| Validation FAIL / WARN | n/a (no validation-report.md, absence accepted) | — |
| Tasks closed under `REVIEW_WAIVED` (by flag) | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` (by task) | 0 | execution.md |
| Escaped defects (§3) | 0 | — |

## Lessons

- **KZ-bugfix--release-sweep-1 — A column was given a second meaning without checking which requirement must tell the two meanings apart.** (Product + Methodology, Medium)
  - Root cause: D2 reused `lease_until` as "next attempt at" so no migration was needed. R-5 (admin retry ignores the backoff but never takes a row in flight) needs exactly the distinction that the shared column erased. The design did not check R-5 against D2; the Reviewer found it, and the fix took a fence on `attempts`, a 30 s tolerance and an amended R-5.
  - Evidence: design.md — D2 and R-5 (amended); execution.md — T-1 attempt 1 Reviewer FAIL (2), Spec amendment.
  - Standardization: → P1 (local), P2 (upstream)

## Noted, not a lesson

- The first dispatch failure on qatest (10153) has no known cause; logs were not reachable. Environment access gap.
- The shutdown-wait finding (D7) was a design bound the first attempt did not meet; fixed by one batch per sweep. Part of the same FAIL, not a separate signal.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `docs/specs/general-setup/design.md` (Conventions → Decisions) |
| Edit | A decision that reuses an existing column or field for a second meaning (lease as backoff, status as flag) names every requirement that must tell the two meanings apart and how it still can; if none can, it says so before approval. |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P2

| Field | Value |
|---|---|
| Kind | upstream |
| Target | methodology |
| Edit | Design decisions: when a stored field is given a second meaning to avoid a migration, check every requirement that must distinguish the two meanings, and record the check in the decision row. |
| Severity | Medium |
| Status | upstreamed (2026-12-15, docs/specs/kaizen/upstream-2026-12-15.md) |

### Archive Step 3 (constitution sync)

- **Guide sync:** none — `server/src/assessment/AGENTS.md` and `server/src/config/AGENTS.md` updated inside the spec.
- **Factual sweep of root `CLAUDE.md` / `AGENTS.md`:** no claim falsified.
- **TRD & ADR:** no ADR overturned.
- **CodeGraph:** `.codegraph/` absent.
