# Execution log: show Auto-validated results in Results (F-010)

## Document Control

| Field | Value |
|---|---|
| Spec | bugfix/show-auto-validated |
| Branch | `fix/F-010-show-auto-validated` (from `origin/staging-center`) |
| Created | 2026-12-15, at archive — the spec ran without an execution log; T-1's result is in `tasks.md` and `design.md` § Tests |

## Archive Reconciliation (2026-12-15)

Read-only reconciliation against git (`main` = `e27e415c`) before `/akili-archive`. No checkbox flipped.

| Task | Verdict | Evidence |
|---|---|---|
| T-1 List Auto-validated by default and count it apart | DELIVERED (`[x]` PASS 2026-11-24 in `tasks.md`) | `server/src/assessment/models/worklist.model.ts:218` (`autoValidated`) on `main`; merged to `staging` in `9d92e48a` |
| T-2 (front, Yeck, optional) | DELIVERED outside the triad loop | `c7b05c5f` (the total says how many results are auto-validated), `e03a5777` (one line on phones), both in `9d92e48a`; `client/src/app/core/api/assessment.models.ts:196` (`autoValidated?`) on `main` |
