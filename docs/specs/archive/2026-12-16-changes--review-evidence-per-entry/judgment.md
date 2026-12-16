# Judgment Day — design of `changes/review-evidence-per-entry`

| Field | Value |
|---|---|
| Target | `design.md` + `requirements.md` + `proposal.md` (QA `fbd41d10`, Reporting `7a170fea6`) |
| Mode | Two blind read-only judges (Judge A, Judge B), same prompt and scope |
| Date | 2026-12-15 |
| Round | 1 (no fix round needed: no severe finding) |

## Result

| Count | Value |
|---|---|
| Severe confirmed by both | 0 |
| Severe suspect (one judge) | 0 |
| Contradictions | 0 |
| WARNING / SUGGESTION (info) | 16 rows → 9 distinct items below |

## Premises

| # | Judge A | Judge B | Merged |
|---|---|---|---|
| P-1 | confirmed | confirmed | confirmed |
| P-2 | confirmed (NULL caveat) | confirmed (NULL caveat, history) | confirmed + J-1, J-4 |
| P-3 | confirmed (one plan) | confirmed (one plan) | confirmed + J-2 |
| P-4 | confirmed | confirmed | confirmed |
| P-5 | confirmed | confirmed (cite `load-runner.ts:487`) | confirmed + J-6 |
| P-6 | partly re-run | confirmed | confirmed |
| P-7 | not refuted, not verified | not refuted, not verified | stays `UNVERIFIED`, Low; collector evidence added |

## Merged findings (all info; applied to the design as clarifications)

| ID | Judges | Finding | Applied |
|---|---|---|---|
| J-1 | A F-1, B F-2 | Reporting drops a relation element whose `value_column` is NULL (`relation.resolver.ts:39-43`): the bundle (`result_id`) can be shorter, step 3 (primary key) never drops. Length check fails closed; equal length means no drop. | New premise P-8; DD-3 note; unit case "bundle shorter by one" |
| J-2 | A F-2, B F-1 | Both fields are one read-plan group (`read-plan.ts:290-305`, key `table\|fk\|filter` incl. closed-list predicates): one SELECT, one ORDER BY. A field-level `control_list` or adding `ipsr_bundle_candidates` to `CLOSED_CONTROL_LISTS` would split it. | P-3 reworded; DD-5 coupling list extended |
| J-3 | A F-3, B F-3 | `result` may be a number or a digit string (`value-typing.ts:137-144`); normalize to a safe positive integer, emit a number, look up the label with the normalized string; reject `"0"`, `"007"`, `1.5`, signs, blanks. FR-2 wording aligned to "positive integer". | §7 rule 3; FR-2; unit cases |
| J-4 | B F-4 | Snapshots are written by the Reporting deployed at load time; pairing rests on the filter/order being the same then. `git log` on `ipsr-step-2.ts` / `ipsr-step-3.ts`: `ELEMENT_FILTER` introduced `e4d2a91fc` (2026-10-09), step 3 storage since `277df403a` (2026-10-06), unchanged after. | New premise P-9 (history as run) |
| J-5 | A F-4 | Label lookup: `labels` undefined, list missing, inherited keys → use `Object.hasOwn`. | §7 rule 4; unit cases |
| J-6 | B F-6 | P-5 wording: cite `load-runner.ts:487-490` (load sends no `fieldKeys`); the "Reporting now" narrowing (`assessment.service.ts:3627-3631`) writes no snapshot. | P-5 reworded |
| J-7 | A F-5 | Empty lists (0 vs 0) → `entryElements: []`; state and test. | FR-1 note; unit case |
| J-8 | B F-7, A F-6 | Key set in both `assessed` and `view` modes; only for the complementary key and only when the key is present in the snapshot. | §7 |
| J-9 | A F-7, F-8; B F-8 | Round view needs no change (spread at `assessment-view.ts:804,831`); one round-view assertion added; SP CSV reads values only. Budget LOC raised to ~260. | §11; T-1 tests |

JUDGMENT: APPROVED ✅ (no severe finding; info items applied as clarifications, no behavior change to the approved approach)
