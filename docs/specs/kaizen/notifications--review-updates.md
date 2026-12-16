# Kaizen Entry — notifications/review-updates

## Document Control

| Field | Value |
|---|---|
| Spec Path | `notifications/review-updates` |
| Date | 2026-12-15 |
| Branch | docs/archive-done-specs-2026-12-15 (spec branch — Integration Branch: staging) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 7 | tasks.md |
| Reviewer FAIL rework attempts | 3 (T-4 ×1, T-6 ×2) | execution.md — T-4, T-6 |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 1, lightest (T-6 spec tension → scope widened to the shared selectors) | execution.md — T-6 attempt 2 |
| PRODUCT_BUGs | n/a (no test-report.md, absence accepted) | — |
| Judgment-day severe findings | not counted here | judgment.md |
| Validation FAIL / WARN | n/a (no validation-report.md, absence accepted) | — |
| Tasks closed under `REVIEW_WAIVED` (by flag) | 0 recorded; T-7 fixes and the post-close change ran Leader inline with no Reviewer (rounds at budget) | execution.md — T-7 |
| Tasks closed under `REVIEW_SKIPPED` (by task) | 0 | execution.md |
| Escaped defects (§3) | 1 outside §3: `?mock=` stuck state found by Juanpa in T-7 (T-6 had a Reviewer) | execution.md — T-7 |
| Budget | ~2,300 LOC vs ~1,100 (×2.1), tests ~55 %; continuation approved by Juanpa | execution.md — Budget tripwire |

## Lessons

- **KZ-notifications--review-updates-1 — A feature-wide token ban was written without checking the shared components the same design reuses.** (Product + Methodology, Medium)
  - Root cause: design § 8 *Tokens used* banned `--text-muted` for every text in the feature, and § 8 *Page* prescribed the shared `qa-select` with groups and search, which renders its tag, group headings and placeholder in `--text-muted`. Nobody grepped the reused components for the banned token, so T-6 failed review twice and needed a scope change into `ui/select` and `ui/multi-select`.
  - Evidence: design.md § 8 *Tokens used*; execution.md — T-6 attempts 1–2 Reviewer FAIL, "Spec tension", Juanpa's decision "Arreglarlo en el selector".
  - Standardization: → P1 (local), P2 (upstream)

## Noted, not a lesson

- Integrity note: `tasks.md` showed `[x]` on T-2 and T-6 with no code and no PASS; cause not found. One sighting.
- The `?mock=` stuck-loading defect came from reading the query once from the route snapshot on a reused view. One sighting.
- T-4's first FAIL (static import of `results.mock.ts` into the row) broke NFR-3; caught by review as designed.
- Later design changes (no tabs, no filters, "Not now") were made after the spec closed and recorded only in `docs/ux-ui/design.md`.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `docs/specs/general-setup/design.md` (Conventions → Tokens) |
| Edit | When the design bans a token or sets a contrast floor for the feature, grep each reused component from `client/src/app/ui/` and `client/src/app/spartan/` for it; a hit is a scope decision made before approval. |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P2

| Field | Value |
|---|---|
| Kind | upstream |
| Target | methodology |
| Edit | Design: a feature-wide constraint (banned token, contrast floor, forbidden import) must be checked against every shared component the design reuses before approval; a conflict becomes an explicit scope decision. |
| Severity | Medium |
| Status | upstreamed (2026-12-15, docs/specs/kaizen/upstream-2026-12-15.md) |

### P3

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-auth--user-management--core-2 |
| Edit | Add source `notifications/review-updates` — recurrence (×2.1, tests ~55 % of ~2,300 lines: 11-entry mock checks, per-state view tests, T-4 / T-6 rework). |
| Severity | Medium |
| Status | applied (2026-12-15) |

### P4

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `AGENTS.md` — spec domain table, after the `dashboards` row |
| Edit | `` \| `notifications` \| In-app updates for people (bell, Notifications page); mock data today \| `` |
| Severity | Low |
| Status | applied (2026-12-15) |

### P5

| Field | Value |
|---|---|
| Kind | factual-sweep |
| Target | `docs/ux-ui/design.md:67` — Notifications row |
| Edit | Replace ``Spec `docs/specs/notifications/review-updates/` `` with ``Spec (archived) `docs/specs/archive/2026-12-15-notifications--review-updates/` ``. |
| Severity | Low |
| Status | applied (2026-12-15) |

### Archive Step 3 (constitution sync)

- **Guide sync:** P4 (new spec domain missing from the taxonomy; the proposal flagged it).
- **Factual sweep:** P5 (the archive move makes the spec path stale). `docs/ideas.md:52` and `docs/notifications-*.md` cite the old path too; they are dated notes, left as history.
- **TRD & ADR:** no ADR overturned.
- **CodeGraph:** `.codegraph/` absent.
