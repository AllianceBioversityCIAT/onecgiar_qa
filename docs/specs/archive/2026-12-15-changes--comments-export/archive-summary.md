# Archive Summary — Timeline comments export (.xlsx)

## 1. Document Control

| Field | Value |
|---|---|
| Spec | Timeline comments export (.xlsx) — F-061, Jira P2-3914 |
| Branch | `feat/timeline-comments-export` |
| Archived by | `/akili-archive` on `docs/archive-done-specs-2026-12-15` (reconciliation against `main` `e27e415c`) |

## 2. Original Spec Path

`docs/specs/changes/comments-export/`

## 3. Archive Date

2026-12-15

## 4. Final Status

**Delivered outside the AKILI flow; in production.** Only `design.md` exists; the absence of `proposal.md`, `requirements.md` and `tasks.md` is accepted. Its stale status line ("Draft — pending Santi's approval… not merged anywhere") was corrected at archive.

| Part | Commit |
|---|---|
| Server: `GET /timelines/:id/comments.xlsx` (`server/src/assessment/comments-export/`) | `c6706f67` |
| Client: Export comments with a real download | `56c416c3` |
| Fix: Programs step found by audience | `c741425c` |

## 5. Requirements Delivered

Design §§ 3–4: Admin-only streamed `.xlsx`, one row per comment (plus results with none), worklist filters and `step` / `includeDeleted`, errors before the first byte.

## 6. Files Changed Summary

New `server/src/assessment/comments-export/` (controller, service, store, rows, xlsx writer, DTO, specs), e2e `comments-export.e2e-spec.ts`, dependency `exceljs` 4.4.0; client export drawer and download; `server/src/assessment/AGENTS.md`.

## 7. Test Evidence Summary

Unit and e2e specs ship with the commits. No `test-report.md` — absence accepted.

## 8. Validation Summary

No `validation-report.md` — absence accepted.

## 9. Accepted Warnings Or Follow-Ups

| # | Item | Status |
|---|---|---|
| 1 | Design § 3 "decisions for Santi" (`step=2` meaning, withdrawn as deleted) | shipped as designed; never recorded as approved |
| 2 | Out of scope v1 (field values, field picker, Results button, non-Admin roles) | open ideas |

## 10. Historical Notes

- `exceljs` is a new server dependency; the TRD stack list is not updated (pending item in the kaizen entry).
