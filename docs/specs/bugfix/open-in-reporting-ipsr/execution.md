# "Open in Reporting" opens Innovation Packages on their IPSR page — Execution Log

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `bugfix/open-in-reporting-ipsr` |
| Branch | `fix/open-in-reporting-ipsr` |
| Approval Mode | gated |
| Leader | Claude Opus 5.5 (session as Santi, `66971253+SantiagoSC1999@users.noreply.github.com`) |
| Implementer / Reviewer | `akili-implementer` (sonnet, T2) / `akili-reviewer` (opus, T3) wrappers |
| Persona drift at start | `akili doctor --agents` (v2.47.0): implementer current; leader `primary-instructions`, `test-harness` and reviewer `audit-checklist` outdated (matched 2.30–2.32). Not fixed on this spec branch (Shared-File Write Discipline); reported to the user |
| Started | 2026-12-11 |

## 2. Task Execution History

### T-1: Regression tests for the package link (red first) — PASS

- **Date:** 2026-12-11
- **Attempts:** 1
- **Skills:** nestjs-testing, tdd (as listed). **Effort:** medium.
- **Attempt 1**
  - files changed: `server/src/assessment/reporting-link.spec.ts`, `server/src/assessment/assessment.service.spec.ts`, `server/src/assessment/sp-view/sp-view.service.spec.ts`, `server/test/support/in-memory-assessment.ts` (146 insertions, 2 deletions)
  - Implementer verification: `cd server && npx vitest run src/assessment/reporting-link.spec.ts src/assessment/assessment.service.spec.ts src/assessment/sp-view/sp-view.service.spec.ts` → 3 files failed, 6 failed / 63 passed (69). All 63 pre-existing cases green; the 6 failures are the new cases.
  - evidence re-run (Leader inline): **VERIFIED** — same command, same 6 failed / 63 passed, same failing names and lines.
  - Reviewer: **PASS** — tests cover the package/IPSR case and the three FR-2 types with both templates and both phases set; service fixtures use `resultTypeKey: 'innovation_package'`; pre-existing cases untouched; the `in-memory-assessment.ts` edit is a test double listed in design § 4 and is needed for T-3 to go green honestly.
  - runtime events: none
- **spawns:** implementer 22 calls, 109435 tokens, ended complete; reviewer not reported by host, ended complete
- **Observed red (Falsifier / Red run — the behavioral evidence):**

  Assessment service, "opens an innovation package on the IPSR link with the IPSR phase, not the result-detail link":
  ```
  AssertionError: expected 'https://reporting.cgiar.org/result/re…' to be 'https://reporting.cgiar.org/ipsr/deta…' // Object.is equality
  Expected: "https://reporting.cgiar.org/ipsr/detail/28866/general-information?phase=9"
  Received: "https://reporting.cgiar.org/result/result-detail/28866/general-information?phase=8"
   ❯ src/assessment/assessment.service.spec.ts:324:38
  ```

  SP view, "is the IPSR link with the IPSR phase, not the result-detail link":
  ```
  AssertionError: expected 'https://reporting.cgiar.org/result/re…' to be 'https://reporting.cgiar.org/ipsr/deta…' // Object.is equality
  Expected: "https://reporting.cgiar.org/ipsr/detail/28866/general-information?phase=9"
  Received: "https://reporting.cgiar.org/result/result-detail/28866/general-information?phase=8"
   ❯ src/assessment/sp-view/sp-view.service.spec.ts:178:31
  ```

  Builder level (4 cases): `TypeError: template.split is not a function` at `reporting-link.ts:21` — excluded by the Disqualifier (not a red on behavior); they become meaningful once the options signature exists.
- **Requirements covered:** FR-1 "Package 28866" (red), FR-1 "SP view gives the same link" (red, both services against one exact string), FR-2 (builder level).
- **Decisions made:**
  - Leader narrowed scope item 3: the Implementer did not commit; the Leader commits after PASS.
  - Builder call shape used by the tests: `reportingUrlFor({ templates: { result, ipsr }, resultCode, resultTypeKey, phaseId, ipsrPhaseId })` — `templates` key inferred from design § 3 "Builder signature (J-S-5)"; T-3 implements this shape (or renames the key in the spec).
  - `server/test/support/in-memory-assessment.ts`: `FakeTimeline.reportingIpsrPhaseId` (optional) and the fake `membershipFor` forwarding it are **done in T-1** — T-2 skips that item of its § 4 list.
- **Issues encountered:** none blocking. Expected gap: `npx tsc --noEmit -p tsconfig.json` reports type errors in the new cases (options signature, `reportingIpsrResultUrl`, `reportingIpsrPhaseId` do not exist yet) until T-2/T-3 land — red-first by design, not a regression. Do not push the T-1 commit to `dev` alone.
- **ADVISORY (Reviewer, non-gating):**
  - RELIABILITY: tsc gap above — record it, keep T-1 off `dev` alone.
  - READABILITY: `assessment.service.spec.ts` uses `Object.assign(world.timelines[0]!, {…})`; direct field writes now type-check.
  - READABILITY: extra trailing blank line at the end of `sp-view.service.spec.ts`.
  - RISK: the SP-view case builds the service directly instead of extending `serviceWith`; reuse it in T-3 if `serviceWith` gains an IPSR template.
- **Final verification:** red as required (2 service-level behavioral reds quoted above), 63 pre-existing green.
- **Running totals vs budget (design § 12):** tasks 1/5 · LOC ~146/~520 · review rounds 1/5–6 — within budget.

### T-2 pre-start (Leader, 2026-12-11)

- **Spec tension resolved (amendment approved by Santi, 2026-12-11, "sí, agrega esa línea a T-2"):** T-2's Verification demanded `tsc --noEmit` and `pnpm test` green, but T-1's red-first cases stay red until T-3 and `tsc` already reports errors outside this spec. `tasks.md` T-2 gains a **Pass rule**: nothing new beyond the baseline captured at `7476fc61`, stored in `baseline/tsc-before-t2.txt` (34 errors: 5 from T-1 — `assessment.service.spec.ts:159`, `reporting-link.spec.ts:81,97`, `sp-view.service.spec.ts:22,140`; 29 pre-existing) and `baseline/unit-before-t2.txt` (`pnpm test`: 12 failed / 5068 passed / 9 skipped; 6 from T-1, 6 pre-existing in `ai-contract.spec.ts` (1) and `no-qa-tokens.spec.ts` (5)). Requirement meaning unchanged.
- **Scope step 1 (P-12):** `git fetch origin`; `origin/staging` = `906b7ce6` = this branch's base — nothing new. F-064's store change (Yeck, `a6b03a3e`, `MembershipRecord` + `prevT` JOIN in `assessment.store.ts`) is on `origin/dev` only, not on `staging`. Expected: a small conflict in `MembershipRecord` / membership select when this branch reaches `dev`. Asking Yeck directly is Santi's (human) action — still owed, along with the "warn Yeck before pushing" note (design R-2). Migrations: `origin/staging` and `origin/dev` both end at `0019` → 0020 free (P-7 holds).
