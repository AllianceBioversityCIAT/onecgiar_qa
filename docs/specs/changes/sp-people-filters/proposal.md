# Proposal: SP list, "My results", "Submitted by" and "Edited by" filters

## Document Control

| Field | Value |
|---|---|
| Spec Path | `changes/sp-people-filters` |
| Type | Change |
| Deliverable | software |
| Stack (detected) | NestJS + Drizzle/MySQL (`server/package.json`) → `nestjs`, `nestjs-feature`, `nestjs-data`, `nestjs-testing`. Reporting (`onecgiar_pr`, NestJS + TypeORM) for the twin change |
| Approval Mode | gated |
| Requirement source | Santi's brief (15-Dec-2026) and qa-task-list QA-24: "My results (created by me / submitted by me), Submitted by, Edited by". MG call 14-Dec. Spec 3 of the split approved by a1 for Santi (`changes/sp-view-filters-export/proposal.md`) |
| Decision | **Santi, 2026-12-16:** go ahead with **R-1 and R-2** in Reporting (branch `feat/qa-sp-people-data` in onecgiar_pr, prepared for his review, not merged). **R-3 (Edited by) is deferred**, because `last_updated_by` is not reliable. So the QA side covers "My results" (created by me / submitted by me) and "Submitted by"; `editors` stays unoffered |
| Scope of this document | **Proposal only** (a1, 15-Dec): it lists the Reporting changes. Santi decides on the Reporting twin before anyone specifies this |
| Depends on | **A Reporting (`onecgiar_pr`) change**, and `changes/sp-view-filters-export` (same column and backfill pattern, migration 0028). Parallel-safe: no (it needs a new QA migration and the Reporting twin) |
| Front contract already on staging | `client/src/app/core/api/sp.models.ts:76-119`. `SP_EXTRA_FILTERS = ['mine','centers','submitters','editors']`. Params `mine`, `submittedBy` and `editedBy` (csv). A filter shows only when `options` carries its key |
| Sources read | QA `feat/sp-view-filters-export`. Reporting `D:\PRMS\onecgiar_pr\onecgiar-pr-server` on `staging` (read only, 15-Dec). Citations: `RPT` = `onecgiar-pr-server/src`, `QAS` = `server/src` |

## Intent

The Science Program wants to narrow its QA list to its own results:
- the results it created;
- the results it submitted;
- the results a given person submitted;
- the results a given person last edited.

The front already shows these filters once the server offers them.

## Why none of the three works today

| Need | What QA has today | Gap |
|---|---|---|
| Who is asking ("me") | The SP session holds `email`, `name`, `programId` and `isReportingAdmin` only (`QAS/assessment/sp-view/sp-access.store.ts:15-26`; tables `sp_link_codes` and `sp_sessions`, `QAS/database/drizzle/schema/sp-access.ts:17-58`) | **No Reporting user id.** Reporting has it (`RPT/api/qa-sp-access/qa-sp-access.service.ts:42,57`) but does not send it (payload at `:79-84`) |
| Created by | Already in the QA snapshot: `values['general.created_by']` = the Reporting user id (`result.created_by`, an FK to users, `RPT/api/results/entities/result.entity.ts:280-291`), and the name sits in `labels.users[id]` (`RPT/api/qa-catalog/values/label-sources.ts:354-359`) | QA does not read it out, and there is no column to filter on |
| Submitted by | Reporting `submission.user_id` (`RPT/api/results/submissions/entities/submission.entity.ts:12-63`). The QA feed list only sends `submitted_at` (`RPT/api/qa-catalog/qa-results.repository.ts:119-146`) | **Not sent to QA** |
| Edited by | Reporting `result.last_updated_by`, nullable (`result.entity.ts:299-310`). It is excluded from the catalog as audit data (`definitions/not-for-qa.ts:25`) | **Not sent to QA.** It is also **not a reliable "last editor"**: it is stamped only by some saves. Evidence, AI, IPSR and parts of `results.service` set it, while the partners save and the submit do not (`results_by_institutions.service.ts:294-297`, `submissions.service.ts:88-91`) |

## Reporting changes needed (minimal, additive)

| # | Change | Where (`onecgiar_pr`) | Needed for |
|---|---|---|---|
| R-1 | Send the Reporting user id when Reporting asks QA for an SP code: add `reportingUserId: user.id` to the payload and its type. Update the spec | `RPT/api/qa-sp-access/qa-sp-access.service.ts:79-84` (payload), `:98-103` (type), `qa-sp-access.service.spec.ts` | "My results", both options |
| R-2 | Feed list item `submitted_by: { id, name } \| null`: a sibling of `submitted_epoch` in the same SQL. It is the latest active submission (`is_active = 1 AND status = 1`, `ORDER BY created_date DESC, id DESC LIMIT 1`), with the name from `users` | `RPT/api/qa-catalog/qa-results.repository.ts:59-65` (`EligibleResultRow`), `:119-129` (SQL), `:135-147` (mapping); repository and service specs; `qa-catalog.en.md` | "Submitted by me", "Submitted by" |
| R-3 | Feed list item `last_updated_by: { id, name } \| null`: `r.last_updated_by` plus a LEFT JOIN on `users`. `not-for-qa.ts` stays as it is, because this is envelope metadata, not a catalog field | Same file and lines as R-2 | "Edited by" |

All three are additive (the feed's ADR-004 rule, "additive-only"). A QA build that does not read them yet keeps working, and so does a Reporting build that does not send them yet: QA treats a missing value as "unknown".

## QA changes (once Reporting ships R-1..R-3)

| Area | Change |
|---|---|
| SP session | `IssueSpCodeBody.reportingUserId?` (int ≥ 1, optional so older callers still work). Stored on `sp_link_codes` and `sp_sessions`, and carried on `SpSessionPrincipal` |
| Migration (next number, assigned at specify time) | `sp_link_codes.reporting_user_id` and `sp_sessions.reporting_user_id`. On `timeline_results`: `created_by_id`, `created_by_name`, `submitted_by_id`, `submitted_by_name`, `edited_by_id` and `edited_by_name`, with collation spelled out the same way as `lead_center_*` |
| Feed port and client | `FeedListItem.submittedBy?` and `editedBy?` (`QAS/ingestion/results-feed.port.ts:20-27`), parsed leniently, absent → null (`reporting-results-feed.client.ts:191-204`) |
| Load | `createdByOf(values, labels)` next to `leadCenterOf` (`load-rules.ts:410`). The submitter and editor come from the list item (`load-runner.ts:546-550`) |
| Backfill | `created_by` can be backfilled from snapshots, like the lead center. The submitter and editor **cannot**: rows loaded before stay unknown until the next load |
| List | The latest-round value wins, as for the center (`sp-view.store.ts:321-343`). `mine=created\|submitted` matches the session's `reportingUserId`. `options.mine` is offered only when the session has one. `submitters` and `editors` are the distinct `{ key: "<id>", label: name }`, sorted by label. The params are `mine` (IsIn), `submittedBy` and `editedBy` (csv of digit strings). The SP export takes the same filters |

## Open Questions (for Santi)

| ID | Question | Recommendation |
|---|---|---|
| Q-1 | Do we make the Reporting twin (R-1..R-3)? Who builds it, and when? | Yes, as one small additive PR in `onecgiar_pr` (R-1 + R-2 + R-3). Without R-1, "My results" would have to match by email, which is worse for privacy |
| Q-2 | "Edited by" is `last_updated_by`, which only some saves stamp. Is "the last person whose save stamped the result" good enough? | Ship it **labelled as "Last edited by"** and accept the gap, or drop "Edited by" until Reporting stamps it on every save. A real "anyone who edited" needs a Reporting history table, which is out of scope |
| Q-3 | Submitter and editor names in the SP list and export: are they allowed? These are Reporting people, not assessors | Yes, because they are the program's own people. Still no emails |
| Q-4 | Results loaded before the change have no submitter or editor until the next load. Is that acceptable? | Yes. The filter options show only what is known, and the next load fills them in |

## Next Step

Santi decides Q-1 (the Reporting twin). Once R-1..R-3 are merged in Reporting TEST: `/akili-specify changes/sp-people-filters`.
