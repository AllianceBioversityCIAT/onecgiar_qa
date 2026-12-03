# Judgment Day — design of bugfix/lead-round-one-delete

| Field | Value |
|---|---|
| Target | `design.md` (against `requirements.md`, `proposal.md`), draft of 2026-12-02 |
| Base code | `origin/fix/roles-lead-assessor-assesses` @ `0dc7415` |
| Judges | 2 blind read-only judges (Sonnet; the design was authored on Opus) |
| Round | 1 |
| Status | Findings frozen; round-one correction awaiting the user's OK |

## Confirmed by both judges

| ID | Severity | Finding | Judge A | Judge B |
|---|---|---|---|---|
| C-1 | **severe** | P-8 is false: two specs assert the whole header with `toEqual` (`server/src/assessment/assessment.service.spec.ts:227`, `server/test/assessment-view.e2e-spec.ts:157`), so adding `canDeleteComments` breaks them; P-8's grep only looked for `toStrictEqual`. Judge A also lists `server/test/sp-view.e2e-spec.ts:148` (to check: the SP header may be another object) | J-1 | J-1 |
| C-2 | **severe** | § 7.2 row 2 says the `refuse` callback is removed for round 1, while DD-2 and the reversion fix say it stays and narrows; DD-2 also lists the adopted option as rejected. Following § 7.2 leaks the step state to a non-Lead (NFR-1) | J-2 | J-2 |
| C-3 | warning | § 7.2 omits `assessedOf` (still needed for the pinned `version` checked by `lockForWrite`, and it can answer 409 `ASSESSMENT_NO_FIELD_CONFIG`) and the `membership.ended` → `ASSESSMENT_FINISHED` check | J-4 | J-4 |
| C-4 | warning | `server/src/assessment/AGENTS.md:72` still says delete is "in step 3"; not in § 4 | J-7 | J-6 |
| C-5 | warning | DD-2 cites an F-036 test "round-1 delete is 404" that does not exist; the nearest are `assessment-delete.service.spec.ts:470-500` (non-Lead 404, Admin 403). Round-1 regression tests are new | J-8 | J-5 |

## Reported by one judge (suspect — not auto-fixed)

| ID | Severity | Finding | Judge |
|---|---|---|---|
| S-1 | severe (A) | The narrowed callback wording ("refuse unless leads the type or Admin acting") would turn a plain Admin's 403 `ASSESSMENT_READ_ONLY` into 404; today's callback exempts every Admin (`!scoped.admin`, service:2443) | A J-3 |
| S-2 | warning | `actorRole` keyed on "Admin vs non-admin": an Admin without the header who also holds Lead grants gets grant rows and would be mislabelled; key on `byAdmin`/`actingRoleOf` | B J-3 |
| S-3 | suggestion | `leadTypes` may be redundant: the existing round-2 `LEAD_ASSESSOR` row already holds exactly the Lead grants' types (`scope.ts:132-146`); DD-1 did not weigh it | B J-7 |
| S-4 | warning | § 6: TPB/PPU have no round-1 row, so they get 404, not 403, in round 1 | A J-5 |
| S-5 | warning | `auto_validated` round-1 result: 409 `ASSESSMENT_FINISHED` before any step answer; not mentioned | A J-6 |
| S-6 | suggestion | `leadTypes` for an Admin acting as `LEAD_ASSESSOR` is unreachable in round 1 | A J-9 |
| S-7 | suggestion | Flag true with no assessment yet, and it ignores `membership.ended`; harmless, pin in the flag-vs-route spec | B J-8 |
| S-8 | suggestion | P-9: `scope.ts:132` is a local, not a literal; literals are `scope.ts:100`, `:111`, `sp-view.service.ts:138`; 5 of 7 files are specs | B J-9 |
| S-9 | suggestion | "admin/acts-as-reviewer R2": only a proposal exists; cite code (`writeDecision`, byAdmin) | B J-10 |

## Premise Ledger verdicts

| Row | Judge A | Judge B |
|---|---|---|
| P-1…P-7 | confirmed | confirmed |
| P-8 | contradicted | contradicted |
| P-9 | confirmed (count) | partly confirmed (S-8) |

Missing rows named by both: callback-before-step ordering; `assessedOf` / `membership.ended` in round 1; the deleted-comment exclusion of readers (both found it holds: `assessment.store.ts:830,1423,1444,1463`, `worklist.store.ts:527,534`, `sp-view.store.ts:303,418`).

## Contradictions between judges

None.

## Round 1 correction (user OK: "Fix and Re-judge", Santi 2026-12-02)

`design.md` rewritten: § 2, § 4, § 6, § 7.1–7.3, § 9, § 10 (DD-1, DD-2, DD-4), Reversion challenge, § 11 (P-8 corrected, P-9 reworded, P-10 and P-11 new), § 12. `proposal.md`: two sentences aligned (C-5, S-3).

## Scoped re-judgment (round 1 delta)

| Item | Judge A | Judge B |
|---|---|---|
| C-1 … C-5 | resolved | resolved |
| S-1 … S-5 | resolved | resolved |
| P-10, P-11 (new) | confirmed | confirmed |
| § 7.2 check order vs code | matches | matches |

New findings from the delta (each from one judge, so `info`, not auto-fixed):

| ID | Severity | Finding | Judge |
|---|---|---|---|
| R-1 | warning | § 7.3: "an ended membership is out of scope" is false — `listedFor` keeps ended memberships (`released_qaed`, `returned`) in scope (`scope.ts:328-341`), so the flag could be `true` while the route answers 409 `ASSESSMENT_FINISHED` (FR-3). Fix: add `!facts.ended` to the flag (`MembershipFacts.ended`, `scope.ts:204`) | B |
| R-2 | suggestion | P-7: `finished` is at `assessment.service.ts:2838`, not `:2846` | B |
| R-3 | suggestion | § 7.1: `leadsType` must not call `rowCovers` as is (it checks the round); compare types and programs directly; unit case for a Lead row on a round-1 membership | B (A says the same in prose) |
| R-4 | suggestion | P-9: `scope.ts:100-112` is one literal, not two | A |
| R-5 | suggestion | An Admin without the header who holds Lead grants deletes as a Lead (P-11); say it in § 7.2 | A |

JUDGMENT: APPROVED ✅ — every confirmed finding resolved by both judges; R-1…R-5 are info.

Post-approval: R-1…R-5 applied to `design.md` at the user's request (Santi, 2026-12-02) — fixed, not re-judged: R-1, R-2, R-3, R-4, R-5.
