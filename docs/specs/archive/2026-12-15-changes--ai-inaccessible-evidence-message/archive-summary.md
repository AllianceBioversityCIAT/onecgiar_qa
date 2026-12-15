# Archive Summary — Clear message when the AI cannot open the evidence

## 1. Document Control

| Field | Value |
|---|---|
| Spec | AI card headline "No accessible document to be validated with AI" |
| Delivered as | `/akili-quick` `quick/ai-inaccessible-evidence-message` (`docs/specs/quick/quick-log.md`, 2026-12-10) |
| Archived by | `/akili-archive` on `docs/archive-done-specs-2026-12-15` (reconciliation against `main` `e27e415c`) |

## 2. Original Spec Path

`docs/specs/changes/ai-inaccessible-evidence-message/`

## 3. Archive Date

2026-12-15

## 4. Final Status

**Delivered outside the AKILI flow; in production.** Only `proposal.md` exists; the absence of `requirements.md`, `design.md` and `tasks.md` is accepted (the proposal itself routed the change to `/akili-quick`, § 14). Fix `537f9864`, merged to `staging` in `906b7ce6` (Yeck OK 10-dic).

## 5. Requirements Delivered

| Item | Answer | Evidence |
|---|---|---|
| Headline for an unreachable document | "No accessible document to be validated with AI" | `client/src/app/pages/workspace/review/ai/ai-chip.vm.ts:126` |
| OQ-1: does `no_readable_evidence` get it? | **Yes** — `no_readable_evidence` and `private_link` both take it (the worker sends `no_readable_evidence` for a private SharePoint link) | `ai-chip.vm.ts:127` |
| OQ-2: wording | Sentence case as proposed | `ai-chip.vm.ts:126` |

## 6. Files Changed Summary

`ai-chip.vm.ts`, `ai-chip.vm.spec.ts` (client only; no server or worker change).

## 7. Test Evidence Summary

AI specs 109/109, `ng build` pass (quick-log). No `test-report.md` — absence accepted.

## 8. Validation Summary

No `validation-report.md` — absence accepted.

## 9. Accepted Warnings Or Follow-Ups

None from this change. Related, separate: the AI package evidence bug (packages always `no_readable_evidence`) is tracked outside this spec.

## 10. Historical Notes

- Proposed and delivered the same day (2026-12-10).
