# Open in Reporting from the review page — Tasks

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/review-open-in-reporting` |
| Depth | Lite |
| Budget (design § 12) | 3 tasks · ~110 LOC · 3 review rounds |
| Branch | `feat/review-open-in-reporting` (from `origin/staging`) |
| PR strategy | Single PR (~110 LOC) |

## Dependency graph

T-1 → T-2 → T-3

## Coverage (scenario / clause → task)

| Requirement clause | Task |
|---|---|
| FR-2 · template filled with the code; same address as the SP view | T-1 |
| FR-2 · AND IT MUST be `null` when the template is unset | T-1 |
| FR-2 · BUT must NOT change any other field nor any write route | T-1 (strict header pins changed only by `reportingUrl`; no write-route file in diff) |
| NFR-1 · older server without the field → no error, no link | T-2 (mapper), T-3 (render) |
| FR-1 · Link configured: header shows it; opens result in a new tab; QA stays open | T-3 |
| FR-1 · BUT must NOT depend on role, round, step, read-only, status | T-3 (assessor, read-only, TPB, PPU specs) |
| FR-1 · AND IT MUST: sr-only "opens in a new tab", keyboard reachable, `noopener noreferrer` | T-3 |
| FR-1 · Link not configured: nothing shown; BUT no empty/disabled/broken link, no error | T-3 |
| FR-1 · Phone width: visible, no horizontal scroll | T-3 (human check, 375 px + desktop) |
| NFR-2 · visible focus, accessible name | T-3 |

---

## T-1: Server — `reportingUrl` in the assessment view header

- **Status:** [x]
- **Size:** M
- **Depends on:** none
- **Requirements:** FR-2 (all clauses)
- **Design refs:** design.md § 4, § 6, § 7, DD-1, DD-2, DD-3; Premise Ledger P-3, P-4, P-5, P-6, P-10, P-11
- **Scope:**
  - New `server/src/assessment/reporting-link.ts`: the pure fill (template | undefined, code) → string | null, same logic as `sp-view.service.ts:471-476`.
  - `sp-view.service.ts`: `reportingUrlOf` delegates to it (no output change).
  - `assessment.service.ts`: `AssessmentHeader` (`:164`) gains `reportingUrl: string | null`; optional 13th constructor parameter `@Optional() @Inject(spAccessConfig.KEY)` after `feed`; `open()` header (`:2880`) sets it.
  - `models/assessment.model.ts`: `AssessmentHeaderModel.reportingUrl` (nullable `ApiProperty` with description).
  - Not touched: env validation, env var name, any write route, `server/src/config/**` beyond reading.
  - Backend route: `nestjs-feature` (lead) · `nestjs-testing` · stack: `nestjs` (Skill Map)
- **Tests:**
  - New `server/src/assessment/reporting-link.spec.ts`: template set → code substituted (incl. two `{resultCode}` occurrences); unset → `null`.
  - `assessment.service.spec.ts`: header pin at `:227` adds `reportingUrl: null`; one new case building the service with a template → `reportingUrl` is the filled URL for result 5001.
  - `server/test/assessment-view.e2e-spec.ts:157`: header pin adds `reportingUrl: 'https://reporting.test.invalid/result/5001/general-information'`.
  - `sp-view` unit/e2e (`server/test/sp-view.e2e-spec.ts:155`) stay green unchanged.
- **Verification:** `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot` and `cd server && pnpm test:e2e --reporter=dot`
- **Falsifier:** in `open()`, set `reportingUrl: null` unconditionally → the new "with template" unit case and the e2e pin go red while the `null` pin stays green; in the shared fill, drop `encodeURIComponent`/the replace (return the template) → `reporting-link.spec` goes red on `{resultCode}` still present.
- **Red run:** predicted — greenfield artifact (observed in T-1): the new specs fail on the missing field/function before the code lands; quote the assertion-level red (e.g. `expected … to deeply equal … reportingUrl`) in `execution.md`, not a compile error.
- **Disqualifier:** a green where the "with template" case still passes after applying the falsifier (the template never reached the service); an e2e run that skipped `assessment-view.e2e-spec.ts`; a red caused by a TS compile error rather than the assertion.
- **Consumers:** `server/src/assessment/assessment.service.spec.ts:227`, `server/test/assessment-view.e2e-spec.ts:157` (strict header pins); 8 hand-built `new AssessmentService(` specs under `server/src/assessment/` (P-10, compile only); `server/test/sp-view.e2e-spec.ts:155` (SP output must not change); client `AssessmentView` type (T-2).
- **Review:** `full` — changes an API response contract and a shared service constructor.
- **Done criteria:** all verification commands green; both falsifiers observed red then reverted; SP view output unchanged; Swagger shows the nullable field.
- **Skills:** `nestjs`, `nestjs-feature`, `nestjs-testing`

## T-2: Client — contract and header view model

- **Status:** [x]
- **Size:** S
- **Depends on:** T-1
- **Requirements:** NFR-1; FR-1 (data for "configured" / "not configured")
- **Design refs:** design.md § 8, § 9
- **Scope:**
  - `client/src/app/core/api/assessment.models.ts`: `header.reportingUrl?: string | null` (doc comment: absent on an older server).
  - `review-model.ts`: `ResultHeaderVm.reportingUrl: string | null`.
  - `review.mapper.ts` `toHeaderVm`: `reportingUrl: h.reportingUrl ?? null`.
  - Not touched: fixtures that spread `...base.header` (optional field).
  - Design route: n/a — no rendered change in this task
- **Tests:** `review.mapper.spec.ts`: header VM carries the URL when present; `null` when the field is `null`; `null` when the field is absent.
- **Verification:** `cd client && npx ng build && npx ng test --watch=false`
- **Falsifier:** map `reportingUrl: null` always → the "present" case goes red; map `h.reportingUrl` without `?? null` → the "absent" case goes red (`undefined` ≠ `null`).
- **Red run:** predicted — greenfield artifact (observed in T-2): the new mapper cases fail on the missing property; quote the assertion red in `execution.md`.
- **Disqualifier:** the "absent" case built from a fixture that already sets the field (it would not test NFR-1).
- **Consumers:** `ResultHeaderVm` readers — `review-aside.ts:23`, `review-view.html` (`@let h = page.header`, `:39`), `review.mapper.ts:931`; `grep -rn "ResultHeaderVm" client/src --include=*.ts -l` → 3 files (P-5).
- **Review:** `checklist` — additive optional field and a one-line mapping.
- **Done criteria:** build and tests green; falsifiers observed red then reverted.
- **Skills:** `angular-developer`

## T-3: Client — Open in Reporting link on the review page

- **Status:** [~]
- **Size:** S
- **Depends on:** T-2
- **Requirements:** FR-1 (all scenarios and clauses), NFR-1, NFR-2
- **Design refs:** design.md § 8, DD-5
- **Scope:**
  - `review-view.html` title row action group (`:90-94`): condition `h.reportingUrl || (page.canValidate && page.total > 0)`; inside, the link when `h.reportingUrl` is set, then *Check all* with its unchanged condition. Anchor as the SP link (`sp-result-page.ts:74-78`) plus `data-testid="review-open-in-reporting"`.
  - Not touched: `review-aside`, the compact *Sections* group (`:96`), `client/src/app/spartan/**`.
  - Design route: ENV-1 · existing product UI · lead `impeccable-bridge` (reuse the existing secondary button, no new direction) · platform: web
- **Tests (`review-view.spec.ts` and `review-view.judge.spec.ts`):**
  - assessor view with URL → link present, `href` = URL, `target="_blank"`, `rel="noopener noreferrer"`, sr-only "(opens in a new tab)";
  - `reportingUrl: null` and field absent → no `[data-testid=review-open-in-reporting]`, no error;
  - read-only view (`writable: false`) with URL → link present;
  - TPB view (`tpbViewFixture`) and PPU view (`ppuViewFixture`) with URL → link present;
  - *Check all* still present/absent exactly as before (existing specs green).
- **Verification:** `cd client && npx ng build && npx ng test --watch=false`; manual: app on port 4300, open a result at 375 px and at desktop width — link visible in the title area, no horizontal scroll, keyboard Tab reaches it with a visible focus ring, it opens PRMS in a new tab.
- **Falsifier:** wrap the link in `@if (page.canValidate)` → read-only, TPB and PPU cases go red; drop `rel` → attribute case red; render the anchor with `[href]="h.reportingUrl"` unconditionally → the "null" case goes red.
- **Red run:** predicted — greenfield artifact (observed in T-3): new specs fail on the missing `data-testid`; quote the assertion red in `execution.md`.
- **Disqualifier:** a spec that queries a selector which also matches the SP page or another anchor; a TPB/PPU case whose fixture does not set `reportingUrl` (would pass vacuously on "absent"); jsdom cannot measure layout — the 375 px check is only valid as the manual browser check, never from the unit run.
- **Consumers:** existing `review-view.spec.ts`, `review-view.judge.spec.ts`, `review-view.ux.spec.ts` assertions on the title row and *Check all* (must stay green); the `review-header-meta` / `review-back-to-results` test ids are untouched.
- **Review:** `checklist` — template-only change with spec coverage; plus the human visual check at the validate pause.
- **Done criteria:** build and tests green; falsifiers observed red then reverted; manual check done at 375 px and desktop, with screenshots in `execution.md`. Design evidence: the link matches the SP view's secondary button (same tone, size, text) and adds no new tokens.
- **Skills:** `angular-developer`, `tailwind-design-system`, `impeccable-bridge`
