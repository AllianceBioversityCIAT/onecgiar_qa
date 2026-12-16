# Kaizen Entry — bugfix/catalog-visible-when

## Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/catalog-visible-when` |
| Date | 2026-12-15 |
| Branch | docs/archive-done-specs-2026-12-15 (spec branch — Integration Branch: staging) |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 1 | tasks.md |
| Reviewer FAIL rework attempts | 0 | execution.md |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 | execution.md |
| PRODUCT_BUGs | n/a (no test-report.md, absence accepted) | — |
| Judgment-day severe findings | n/a (Lite, no judgment) | — |
| Validation FAIL / WARN | n/a (no validation-report.md, absence accepted) | — |
| Tasks closed under `REVIEW_WAIVED` (by flag) | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` (by task) | 0 | execution.md |
| Escaped defects (§3) | 0 | — |

## Lessons

Clean run — one task, one attempt, falsifier red, no rework. Nothing new to learn.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `server/src/admin-config/AGENTS.md` — *Field configuration* file table, after the `field-config-catalog.ts` row |
| Edit | `\| \`visible-when.ts\` \| Pure \`isVisible(condition, resultType, values)\`: Reporting's \`visible_when\` (\`eq\`, \`in\`, \`any\`, \`all\`; \`$result_type\`), loose equality, fails open on a missing or non-scalar value; \`assessment-view.ts\` drops a hidden top-level field except ToC and core Assessed fields (F-015), and reads it for \`required_when\` too \|` |
| Severity | Low |
| Status | applied (2026-12-15) |

### Archive Step 3 (constitution sync)

- **Guide sync:** P1 above (new file in `field-config/`, not listed).
- **Factual sweep of root `CLAUDE.md` / `AGENTS.md`:** no claim falsified.
- **TRD & ADR:** no ADR overturned.
- **CodeGraph:** `.codegraph/` absent.
