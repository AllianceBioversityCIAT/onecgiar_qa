# Kaizen Entry — bugfix/latest-config-for-unstarted

## Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/latest-config-for-unstarted` |
| Date | 2026-12-15 |
| Branch | docs/archive-done-specs-2026-12-15 |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 2 (T-1 PASS; T-2 front delivered outside the loop, `cc5fb682`) | execution.md; tasks.md |
| Reviewer FAIL rework attempts | 0 | execution.md; tasks.md |
| HALTs / FATAL_FAILs / Pivots | 0 / 0 / 0 | execution.md; tasks.md |
| PRODUCT_BUGs | n/a (no test-report.md, absence accepted) | — |
| Validation FAIL / WARN | n/a (no validation-report.md, absence accepted) | — |
| Tasks closed under `REVIEW_WAIVED` / `REVIEW_SKIPPED` | 0 / 0 | execution.md; tasks.md |
| Escaped defects (§3) | 0 | — |

## Lessons

- **KZ-bugfix--latest-config-for-unstarted-1 — A front task inside a back-led spec had no closing hook, so its checkbox never moved.** (Product, Low)
  - Root cause: T-2 was assigned to another developer (Yeck) by name only. His commit `cc5fb682` carries the finding number (`F-005`) but no `[SPEC:<path>]` tag, and nothing in the spec told its owner to reconcile it. The task stayed `[ ]` for three weeks after delivery and was found only by a git reconciliation at archive. The same happened in `bugfix/live-field-visibility` T-2 and `bugfix/show-auto-validated` T-2.
  - Evidence: tasks.md — T-2 `[ ]`; execution.md — Archive Reconciliation (`cc5fb682`, `fields-publish-confirm.ts:78`).
  - Standardization: → P1

## Noted, not a lesson

- The F-005 and F-012 copy tasks were served by one combined sentence; the F-005 T-2 text was never shipped as written. No harm.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `docs/specs/general-setup/task.md` — task owner fields |
| Edit | `- A task owned by someone outside the spec's run names the \`[SPEC:<path>]\` tag its commit must carry; the spec owner closes it from that commit (sha in execution.md) before archive.` |
| Severity | Low |
| Status | applied (2026-12-15) |

### Archive Step 3 (constitution sync)

- **Guide sync:** `server/src/admin-config/AGENTS.md` was updated in T-1. **Factual sweep:** none. **TRD & ADR:** none. **CodeGraph:** absent.
