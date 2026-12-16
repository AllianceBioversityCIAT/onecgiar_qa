# Archive Summary — Review updates for the QA Admin (notifications)

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `notifications/review-updates` |
| Archive Path | `docs/specs/archive/2026-12-15-notifications--review-updates/` |
| Archive Date | 2026-12-15 |
| Branch | `docs/archive-done-specs-2026-12-15` (spec branch; integration branch `staging`) |
| Final Status | **Delivered (mock phase)** — bell and `/notifications` page with mock data, in `main` (production), verified by the Leader 2026-12-15. The API phase was never specified |

## 2. Outcome

The QA Admin gets a bell in the top bar and a Notifications page: grouped progress, individual exceptions, and actions that open Results with the same filter and the same count. Data comes from `notifications.mock.ts`, isolated so a developer can swap in an API. Juanpa marked the section provisional and not a priority (team meeting, 2026-10-27).

## 3. Requirements Delivered

| ID | What | Status |
|---|---|---|
| FR-1 | Bell in the top bar (admins only) | Delivered |
| FR-2 | Notifications panel | **Superseded** 2026-10-27: the bell opens the page, no panel (Juanpa) |
| FR-3, FR-4 | Content (9 types) and grouping | Delivered (mock) |
| FR-5, NFR-4 | Action targets; counts match Results / Overview | Delivered; browser-checked |
| FR-6, FR-7, FR-8 | Page, read state, empty / loading / error states | Delivered (mock) |
| FR-9, NFR-1 | Responsive and AA contrast | Delivered; lowest ratio 4.77 light / 6.08 dark |
| NFR-2, NFR-3 | Bundle +0.72 kB (≤ 5 kB); mock replaceable | Delivered |

## 4. Files Changed

| Area | Files |
|---|---|
| New feature | `pages/workspace/notifications/` — model, mock, store, row, list, bell, view (+ specs) |
| Shared (additions) | `app.routes.ts` (+3), `shell/qa-shell.html` (+1), `qa-shell.ts` (import), `ui/segmented/qa-segmented.ts` (grey count) |
| Shared (tokens only) | `ui/select/qa-select.ts`, `ui/multi-select/qa-multi-select.ts` — `--text-muted` → `--text-4` |
| Logic (confirmed in writing) | `results/results-view.ts` — re-reads filters on every navigation |
| Docs | `docs/ux-ui/design.md` §§ 4, 5, 13; `docs/ideas.md`; `docs/notifications-2026-10-27.md` |

## 5. Test Evidence

| Check | Result |
|---|---|
| Reviewers | T-1, T-2, T-3, T-5 PASS · T-4 PASS on attempt 2 · T-6 PASS on attempt 3 |
| Client suite | 31 files / 260 passed (after the panel removal); eslint 0; build green |
| T-7 browser | Bell, page, counts, sidebar, placeholders and contrast measured at 390 / 768 / 1440 px |

No `test-report.md` and no `validation-report.md` — absence accepted by Santi (2026-12-15, "archiva todo lo que necesites"; delivered to production).

## 6. Validation Summary

No formal validation run. Reviewer PASS per task, T-7 browser check with Juanpa's sign-off.

## 7. Accepted Warnings And Follow-Ups

| # | Item | Owner |
|---|---|---|
| 1 | Real data (API) needs `evaluation`, `comments`, `escalation` specs | Future spec; not a priority |
| 2 | T-7 fixes and the post-close panel removal ran Leader inline, no Reviewer (review rounds at budget) | Accepted by Juanpa |
| 3 | Non-admin "no gap" not checked in a browser; no AXE tool | Accepted (unit test covers it) |
| 4 | `panel` variant of row / list left unused | Pending the talk with María Julia |
| 5 | Kit-wide `--text-muted` text in `qa-menu`, `qa-tabs`, `qa-date-picker`, `qa-pagination`, `qa-badge` | `docs/ideas.md` |
| 6 | `notifications` domain and the archived spec path not in the shared docs | kaizen P4, P5 |

## 8. Historical Notes

- Authored by Juanpa (design) on `jp-design/mockup-completo`; later design changes (no tabs, no filters, "Not now", 2026-10-28/29) live in `docs/ux-ui/design.md` § 4, not in this spec.
- Integrity note: `tasks.md` showed `[x]` for T-2 and T-6 with no code and no PASS; both were reset (cause not found).

## 9. Constitution Sync And Diagrams

- Guide sync and factual sweep: 2 pending items. TRD: nothing. CodeGraph: absent. Diagrams: none (`mockup/` holds the round-1 screenshot).
