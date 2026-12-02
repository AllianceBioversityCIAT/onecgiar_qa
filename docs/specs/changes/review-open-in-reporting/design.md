# Open in Reporting from the review page — Design

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/review-open-in-reporting` |
| Status | Approved (Santi, 2026-12-02) |
| Depth | Lite |
| Requirements | `requirements.md` FR-1, FR-2, NFR-1, NFR-2 |
| Verified at | `0043749` |
| Stack skills | server: `nestjs`, `nestjs-feature` · client: `angular-developer`, `tailwind-design-system` |
| Backend route | Lead: `nestjs-feature` (one response field on an existing endpoint, no persistence) |
| Last updated | 2026-12-02 |

## 2. Executive Summary

The server already turns `SP_REPORTING_RESULT_URL` into a per-result address for the SP view. This change moves that one-line template fill into a shared function, adds `reportingUrl` to the assessment view header, and the review page renders it as a secondary **Open in Reporting** button in the title row. No new configuration, no persistence, no new endpoint.

## 3. Architecture Overview

`SP_REPORTING_RESULT_URL` → `spAccessConfig` → shared `reportingResultUrl(template, code)` → (a) `SpViewService` header (unchanged behavior), (b) `AssessmentService.open` header (new) → `GET …/assessment` → client `AssessmentView.header.reportingUrl` → `toHeaderVm` → review title row.

## 4. Extended Directory Structure

| Path | Change |
|---|---|
| `server/src/assessment/reporting-link.ts` (+ `.spec.ts`) | New: the pure template fill |
| `server/src/assessment/sp-view/sp-view.service.ts` | `reportingUrlOf` delegates to the shared function |
| `server/src/assessment/assessment.service.ts` | Optional `spAccessConfig` injection; the `AssessmentHeader` interface (`:164`, used by `AssessmentView.header` at `:228`) gains `reportingUrl`; `open()` fills it |
| `server/src/assessment/models/assessment.model.ts` | `AssessmentHeaderModel.reportingUrl` (nullable, Swagger-documented) |
| `client/src/app/core/api/assessment.models.ts` | `header.reportingUrl?: string \| null` |
| `client/src/app/pages/workspace/review/review-model.ts`, `review.mapper.ts` | `ResultHeaderVm.reportingUrl` |
| `client/src/app/pages/workspace/review/review-view.html` | The link in the title row |

## 5. Data Model

None. Nothing stored.

## 6. API Design

`GET /timelines/:timelineId/results/:resultCode/assessment` — `data.header` gains `reportingUrl: string | null` (FR-2). Additive; older clients ignore it. Same value as the SP view's `header.reportingUrl` for the same result.

## 7. Backend Module Design

- **Shared function** — given the template (or nothing) and a result code, returns the template with every `{resultCode}` replaced by the URI-encoded code, or `null` when there is no template. Exactly today's `SpViewService.reportingUrlOf` logic (`sp-view.service.ts:471-476`).
- **AssessmentService** — receives `spAccessConfig` as an **optional 13th constructor parameter, after `feed`**, in the form `@Optional() @Inject(spAccessConfig.KEY)` typed `ConfigType<typeof spAccessConfig>` (the SP view's form, `sp-view.service.ts:149-150`, made optional like `RESULTS_FEED`, `assessment.service.ts:366-369`). The eight unit specs that build the service by hand pass 11 positional arguments, so they keep compiling and read `null` (P-10). `open()` — the only producer of the assessment header (P-11) — sets `header.reportingUrl` from the membership's result code; the `AssessmentHeader` interface and the Swagger `AssessmentHeaderModel` both gain the field.
- **Tests:** the shared function has its own unit spec (template set, unset, code substituted); one `AssessmentService` spec builds the service **with** a template so the non-null path is gated; the existing strict header pins expect `reportingUrl: null` (unit, no config) and the e2e URL (`assessment-view.e2e-spec.ts:157`, P-6).
- Env validation is unchanged (`env.validation.ts:205-213` already enforces `https://` + `{resultCode}`).

## 8. Frontend / UX Component Architecture

| Screen | Page mode | Environment | Direction |
|---|---|---|---|
| Review page (`/results/:code`) | Product UI, existing | ENV-1 — existing product with its design system (spartan + `qaBtn` tokens, `docs/ux-ui/design.md`) | Reuse the SP view's button as is; no new visual language |

- **Placement:** title row's right-hand action group (where *Check all* sits, `review-view.html:90-94`). The group's condition becomes `reportingUrl || (canValidate && total > 0)`; inside it, the link renders when `reportingUrl` is set and *Check all* keeps its own condition (`canValidate && total > 0`). So the link shows for read-only, TPB, PPU and Admin views too. Link first, then *Check all*. The compact *Sections* group (`:96`) is untouched.
- **Element:** `<a hlmBtn qaBtn tone="secondary" size="sm">` with `target="_blank"`, `rel="noopener noreferrer"`, visible text "Open in Reporting", sr-only " (opens in a new tab)" — the same as the SP link (`sp-result-page.ts:74-78`), **plus** a new `data-testid="review-open-in-reporting"` (the SP anchor has none).
- **Client specs:** link present (assessor view), absent (`reportingUrl: null` and field absent), present on a read-only view (`writable: false`) and on a TPB and a PPU view (round-two judge fixtures), plus `target`, `rel` and sr-only text on the rendered anchor.
- **States:** link present → shown; `null`/absent → not rendered. No loading/error state of its own (it arrives with the view, which has its skeleton and error states already).
- **Responsive:** the action group is `flex-none flex-wrap`; on phones the title column takes full width (`flex-[1_1_320px]`) and the group wraps below it.

## 9. Shared Contracts or Package Extensions

Client `AssessmentView.header.reportingUrl` is **optional** (NFR-1: absent on an older server reads as no link). `ResultHeaderVm.reportingUrl` is required `string | null`; its only producer is `toHeaderVm`.

## 10. Design Decisions

| ID | Decision | Why | Rejected |
|---|---|---|---|
| DD-1 | One shared fill function used by both views | FR-2 "same address as the SP view"; one place to change | Copy the logic into `AssessmentService` (drift) |
| DD-2 | Optional injection of `spAccessConfig` into `AssessmentService` | Module already registers it (P-3); hand-built specs stay valid | Required injection (touches 8 specs for no gain) |
| DD-3 | Keep the env var name `SP_REPORTING_RESULT_URL` | No deploy change in TEST/PROD | Rename now (proposal option C; later, with Yeck) |
| DD-4 | Link points to Reporting's current phase, no phase parameter | QA works only on the active phase (P-8) | Add `?phase=` (needs Reporting contract, Juanda) |
| DD-5 | Link in the title row, not in the side panel (`review-aside`) | The aside renders only `@if (!compact())` (`review-view.html:21`, `compact` from a media query, `review-view.ts:124`, `:310`); the title row (`:69`) shows on every width | Aside only |

Reversion challenge (Step 2.3): no decision removes or disables delivered behavior; `SpViewService.reportingUrlOf` keeps its output — not applicable.

## 11. Premise Ledger

Count: 11 rows — 8 verified, 3 `UNVERIFIED` (0 High, 3 Low).
Note: inside the table, `\|` is markdown escaping of `|`; the commands were run with a plain `|` alternation (e.g. P-2: `grep -rniE "reportingUrl|open in reporting|reporting\.cgiar|prms\.cgiar" client/src/app/pages/workspace/review | wc -l` → `0`).
Blast-radius triggers: `live-path` (names a user action: opening the review page) · `shared-state` (changes `reportingUrlOf`, a service method) · `consumer` (changes a response shape and `ResultHeaderVm`).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | Opening a result from the list reaches the header built in `AssessmentService.open` and rendered from `page.header` | live-path | route `results/:code` → `ReviewView` (`app.routes.ts:69-70`) → `ReviewStore` `api.view` (`review-store.ts:313`) → `AssessmentApi.view` (`assessment-api.ts:75`) → `GET timelines/:timelineId/results/:resultCode/assessment` (`assessment.controller.ts:85-97`) → `AssessmentService.open` (`assessment.service.ts:2699`), header at `:2880` → `toHeaderVm` (`review.mapper.ts:791`, called `:931`) → `@let h = page.header` (`review-view.html:39`) | 0043749 | High — the change lands in code the user does not reach; DD-5 and T-1/T-2 retarget | — |
| P-2 | The review page has no Reporting link today | existence | `grep -rniE "reportingUrl\|open in reporting\|reporting\.cgiar\|prms\.cgiar" client/src/app/pages/workspace/review \| wc -l` → `0` | 0043749 | Low — T-2 reuses the existing link instead of adding one | — |
| P-3 | `AssessmentModule` already registers `spAccessConfig` | data-env | `assessment.module.ts:66` (import), `:114` `ConfigModule.forFeature(spAccessConfig)` | 0043749 | Low — T-1 adds the registration | — |
| P-4 | `reportingUrlOf` has one reader: the SP view header | shared-state | `grep -rn "reportingUrlOf" server/src server/test \| wc -l` → `2` (definition `sp-view.service.ts:471`, use `:447`) | 0043749 | Low — T-1 updates the extra readers | — |
| P-5 | Readers that pin the assessment header shape strictly: `server/test/assessment-view.e2e-spec.ts:157` and `server/src/assessment/assessment.service.spec.ts:227` (`toEqual` on `header`); `ResultHeaderVm` readers: `review-aside.ts`, `review-model.ts`, `review.mapper.ts`; client header fixtures (`review.api-fixture.ts:62`, `review.round2-fixture.ts:39,130`, `review.round2-judge-fixture.ts:76,110,147`) | consumer | `grep -n "header).toEqual\|header: {\|header).toStrictEqual" server/test/assessment-view.e2e-spec.ts server/src/assessment/assessment.service.spec.ts`; `grep -rn "ResultHeaderVm" client/src --include=*.ts -l` → 3 files; `grep -rn "header: {" client/src/app --include=*.ts` (non-spec) | 0043749 | Low — T-1 / T-2 update the extra readers | — |
| P-6 | E2E env sets the template, so the e2e header reads a non-null URL | data-env | `server/vitest.config.e2e.ts:37-38` → `https://reporting.test.invalid/result/{resultCode}/general-information` | 0043749 | Low — e2e expectation is `null` instead | — |
| P-7 | `SP_REPORTING_RESULT_URL` is set in TEST and PROD | data-env | `UNVERIFIED — confirm at source before relying on it` | — | Low — the button stays hidden there until it is set | Yeck / Juanda, at deploy (env check) |
| P-8 | QA works only on the active phase, so Reporting's current phase is the right target | other | `UNVERIFIED — confirm at source before relying on it` (secondary: `docs/qa-context.md:52`, Angel 2026-10-21) | — | Low — DD-4 adds a phase parameter (new spec with Juanda) | Santi, at the validate pause |
| P-10 | A new optional last constructor parameter is safe for the hand-built specs | other | `grep -rl "new AssessmentService(" server/src \| wc -l` → `8`; each passes 11 positional args (judges A and B, round 1); `feed` is the 12th, `@Optional()` (`assessment.service.ts:366-369`); the only DI provider is `AssessmentModule` (`assessment.module.ts:141`), which registers `spAccessConfig` (`:114`) | 0043749 | Low — T-1 updates the hand-built specs | — |
| P-11 | `AssessmentService.open()` is the only producer of the assessment view header | existence | `grep -rn "header: {" server/src --include=*.ts` (non-spec) → `assessment.service.ts:2880` (assessment) and `sp-view.service.ts:426` (SP view) only | 0043749 | High — another read path would ship without the link; T-1 widens | — |
| P-9 | The old QA app linked to the result's general-information page | other | `UNVERIFIED — confirm at source before relying on it` (user-stated) | — | Low — template path changes in env, no code | Santi, at the validate pause |

## 12. Budget (tripwire)

| Measure | Expected |
|---|---|
| Tasks | 3 |
| LOC (prod + tests) | ~110 (≈45 prod, ≈65 tests) |
| Review rounds | 3 (one per task) |
