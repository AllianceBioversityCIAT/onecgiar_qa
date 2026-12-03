# Validation Report — Round 2 review: wrong counts, labels and headings

## 1. Document Control

| Spec path | Validated | Validator | Code validated | Verdict |
|---|---|---|---|---|
| docs/specs/bugfix/round-2-review-labels | 2026-12-03 | Claude (Opus 5.5) for Santi; the T-1, T-2 and T-5 implementer and reviewer were separate subagents | Local merge, not pushed: `fix/review-round2-uat-findings` (f30d762) + `fix/review-round2-labels-front` (cf36928). This is what `staging` would receive | **PASS with warnings: ready to archive** |

## 2. Summary

| Result | Count | Where |
|---|---|---|
| PASS | 7 / 7 FR | FR-1 … FR-7 |
| WARN | 6 | NFR-1 inconclusive; FR-1 not seen live; FR-5 "before first write" not seen live; front execution log missing; commit format of the front; budget over |
| FAIL | 0 | — |
| BLOCKED | 0 | — |

All six tasks are `[x]`. Builds, lint and tests are green on the combined code; the only failures are the 6 known pre-existing ones. Every FR except FR-1 was also seen working on qatest on 2026-12-03.

## 3. Task Completion

| Task | Owner | Status | Execution evidence | Result |
|---|---|---|---|---|
| T-1 FR-2 answered count | Santi | [x] | `execution.md` T-1: red run, Leader re-run, Reviewer PASS, qatest 3 = 3 | PASS |
| T-2 FR-5 header step | Santi | [x] | `execution.md` T-2: red run, Leader re-run, Reviewer PASS, qatest TPB step 4 / PPU step 5 | PASS |
| T-5 FR-7 back | Santi | [x] | `execution.md` T-5: attempt 1 FAIL → attempt 2 PASS; labels addendum PASS | PASS |
| T-3 FR-1, FR-6 front | Yeck | [x] (f30d762) | Status line, red-spec commits `28cec7e`, `7b3ac9b` before the fixes; no `execution.md` entry | WARN (W-4) |
| T-4 FR-3, FR-4 front | Yeck | [x] (f30d762) | Status line, red-spec commits; no `execution.md` entry | WARN (W-4) |
| T-6 FR-7 front | Yeck | [x] (f30d762) | Status line, red spec `6bc7602` before `93e4145`; no `execution.md` entry | WARN (W-4) |

## 4. File Existence

Every file in design § 4 changed as listed. Checked with `git diff c91ae1e..origin/fix/review-round2-labels-front --stat` and the back commits.

| Design entry | Present | Note |
|---|---|---|
| `server/src/assessment/program-side-state.sql.ts` (new) | ✅ | |
| `sp-view.store.ts`, `worklist.store.ts` and specs | ✅ | |
| `assessment.service.ts`, `assessment-view.ts`, `models/assessment.model.ts` and specs | ✅ | |
| `review.mapper.ts`, `review-model.ts`, `review-footer.{ts,html}`, `review-view.html`, `review-toc-section.{ts,html}` | ✅ | |
| `results-table.ts`, `timeline-people.logic.ts`, `overview-live.ts`, `overview-view.ts`, `assessors.models.ts`, `assessor-drawer.ts` | ✅ | |
| `client/src/app/core/api/assessment.models.ts` (FR-7 mirror) | ✅ | |
| `review-field-card.html` | ✅ not listed in § 4 | FR-7 line on field cards; § 9 says "the component that renders the tag", so this is in scope |
| `client/tsconfig.spec.json` (`types: node`) | ✅ not listed | Lets the T-4 guard spec read real source files (real-artifact lock); test config only |
| `docs/sp-view/README.md:60`, LRL-R-2 | ✅ | |

## 5. Build Integrity

Run on the combined code in a separate worktree (`D:\PRMS\onecgiar_qa-validate`).

| Check | Command | Result |
|---|---|---|
| Server lint | `npx oxlint --type-aware src/ test/` | ✅ exit 0 |
| Server build | `npx nest build` | ✅ exit 0 |
| Server unit | `npx vitest run` | ⚠️ `6 failed \| 4653 passed \| 6 skipped (4665)`: the 6 known pre-existing failures only (`no-qa-tokens.spec.ts` ×5 on Windows paths, `ai-contract.spec.ts` ×1 manifest) |
| Server e2e | `npx vitest run --config ./vitest.config.e2e.ts` | ✅ `1471 passed (1471)` |
| Client build | `npx ng build` | ✅ exit 0. A bundle-budget warning (677.54 kB vs 500 kB) also appears; this spec's front diff is text and VM fields only |
| Client tests | `npx ng test --watch=false` | ✅ `1415 passed \| 1 skipped (1416)`, 109 files |

## 6. Requirement Coverage

| FR | Clause | Task | Automated evidence | Live evidence (qatest, 2026-12-03) | Result |
|---|---|---|---|---|---|
| FR-1 | One escalated → "9 fields reviewed, 1 escalated to the TPB."; BUT not "0 with comments" | T-3 | `review-footer.spec.ts` (3 cases); `review.mapper.judge.spec.ts` D1 (escalated = 1, non-core ignored, null outside the Lead's round 2) | Not seen: no result sits at step 3 on TEST | PASS · W-2 |
| FR-1 | No escalation → "N fields reviewed."; BUT no "0 escalated"/"with comments"; AND other texts unchanged | T-3 | same specs (`escalated: 0`; `commentedCount` path for others) | — | PASS |
| FR-2 | Count survives round 2; BUT clarification / withdrawn / deleted not counted; AND equals the SP list | T-1 | `worklist.store.spec.ts` program-side assertion; sp-view specs unchanged and green | 10199: "3 answered by SP" in the QA list = "Answered by SP 3 / 3" in the SP list | PASS |
| FR-3 | "3 comments", "No comments", sort labels; BUT no "open" | T-4 | `results-view.spec.ts` (cell, empty text, sort-label source) | Results list DOM, narrow-layout spans included: "3 comments", "2 comments", no "open"; Yeck checked 390 px | PASS |
| FR-4 | Lead and TPB hints; AND Overview and Assessors say "escalated"; BUT no reachable "highlight" | T-4 | `timeline-people.logic.spec.ts`: exact hints, plus a guard that reads the real source files | `grep -rniE highlight client/src/app` (specs and mocks out) leaves only the unreachable old-design files listed in design § 8 and one code comment (`ov-your-work.ts:22`) | PASS |
| FR-5 | TPB step 4, PPU step 5, Admin acting sees the role's step; BUT Lead/assessor/Admin-without-role unchanged; AND IT MUST NOT change writes, status or worklist | T-2 | `assessment.service.spec.ts` role matrix on a fixture with no step-4 row; status asserted | 10200 Act as TPB "Step 4 · Third-Party Broker review"; Act as PPU "Step 5 · PPU review"; Lead/Read only "Step 5" (DD-3) | PASS · W-3 |
| FR-6 | TPB: Title "Comments 1", Climate "Escalated comments 1"; PPU: "Comments" / "Cases"; BUT badges count cases only | T-3 | `review.mapper.judge.spec.ts` D6 (TPB, PPU, Lead, non-case not pending) | 10200 as TPB: "Comments 1", "Escalated comments 1"; as PPU: "Comments 1", "Cases 1" | PASS |
| FR-7 | PPU sees "Not Targeted", the tag, and "Now in Reporting: Significant" | T-5, T-6 | Back e2e: value and labels present, cut to the field's lists; front `review-field-card.spec.ts` and mapper FR-7 specs (label from the sent labels, lists, Not applicable) | API `changedInReporting: { detectedAt, value: "2", labels: { tag_levels: { "2": "Significant" } } }`; screen "Now in Reporting: Significant" | PASS |
| FR-7 | BUT no line when the value is not read (failed read, other readers) | T-5, T-6 | e2e: feed throws → no `value`; TPB reader → no `value`; front: no value → no line | Seen: before Reporting TEST was fixed (see § 8) the field showed only the tag, no empty line | PASS |
| FR-7 | AND IT MUST NOT store the value or change snapshot, validation or case | T-5 | Reviewer: no new DB write in the diff; field `value` and `labels` unchanged in e2e | Field main value still "Not Targeted" | PASS |
| NFR-1 | List query time within ± 10 % | T-1 | — | 87 ms on 2 results; no baseline before the change | WARN (W-1) |

Coverage is closed at the clause level: every scenario, BUT clause and AND IT MUST clause above has a named task and evidence. AI agent eval gate: not applicable (`AI Agent: no`).

## 7. Linting & Code Quality

Lint is clean (§ 5). The code follows `client/CLAUDE.md`: signals and `input()`, native control flow, theme tokens, no new tokens.

**4R advisory notes (do not affect the verdict):**

| # | Lens | Note | Suggested follow-up |
|---|---|---|---|
| A-1 | Resilience / observability | `checkReportingChanges` returns nothing and logs nothing when Reporting leaves the result out of `details.results` (e.g. `not_eligible` after a `qaed` release). This silent path is why the qatest check took a long time to diagnose. | Log `reporting_change_check_skipped membership=<id> reason=not_in_results` (ids only); one small fix |
| A-2 | Readability | `nowInReporting: ''` is added again on later ToC cards, alongside `states: []` | None needed |
| A-3 | Risk | The unreachable "highlight" UI (`review-card-actions.ts`, `review-comments-drawer.html`, `review-model.ts` chips) is still in the code | A separate cleanup, as design § 8 says |
| — | Carried from `execution.md` | T-1, T-2 and T-5 ADVISORY items (4R) are unchanged and remain non-gating | — |

## 8. Design Conformance

| Item | Result |
|---|---|
| DD-1 the program-side rule moved verbatim to one shared builder | PASS (Reviewer T-1) |
| DD-2 header-only change for an effective TPB or PPU | PASS |
| DD-3 core-field escalations, Lead, round 2 only | PASS (`escalated` is null elsewhere) |
| DD-4 per-field title, non-case history kept as "Comments" | PASS |
| DD-5 as amended: raw `value` + `labels` of the same read; one front formatter over merged labels | PASS. The front also sets `notApplicable: false` for the current value (`4d5ee57`); that fits the intent, since the snapshot's N/A flag is not the current value's |
| Cross-document figures | design § 1 still says "FR-1…FR-6", while § 9 and DD-5 cover FR-7. Owners in design § 1 list only T-1…T-4. Both are stale headers, not contradictions in behavior → fixed at archive |
| Proposal intent and non-goals | Kept: words and counts only; no flow, state or schema change |

**qatest data used for the FR-7 check, outside the code:** 10200 was reopened by hand on 2026-12-03 to check FR-7 at a pending PPU step. In QA's database: assessment 74 set back to `pending`, release row 40 deleted, membership 587 un-ended, and comment 77 set back to `tpb_sided_assessor` (event 137 deleted). In Reporting TEST, result 12668 was set to Submitted with `in_qa = 1`. 10200 should not be closed again as PPU without telling the team.

## 9. Test Evidence Summary

No `test-report.md` (Lite Bug Mode; tests are per task). Each FR's red run is recorded:
- Back: quoted in `execution.md` (T-1, T-2, T-5, and the T-5 addendum).
- Front: shown by commit order, a red-spec commit before each fix (`28cec7e` → `6779802`; `7b3ac9b` → `1b11ec7`; `6bc7602` → `93e4145`). The red output is not quoted (W-4).

## 10. Agent Guide / Constitution Impact

No module was created or moved, and no public route was added; one response type was widened (`changedInReporting`), which is additive and optional. No `## Constitution Impact` note was needed. Pending for `staging`, from `execution.md` run notes:
- The leader, reviewer and tester personas are outdated.
- The Skill Map lists the retired `nestjs-expert`.

## 11. Remediation

| ID | Level | Item | Owner | Action |
|---|---|---|---|---|
| W-1 | WARN | NFR-1 has no baseline (87 ms on 2 results) | Santi | Accept; re-measure on a larger timeline before production |
| W-2 | WARN | FR-1 is not seen live: no result at step 3 on TEST | Yeck | Accept on the specs; look at it the next time a Lead finishes in round 2 |
| W-3 | WARN | The FR-5 "before first write" moment is not seen live; the TPB row still proves the branch | Santi | Accept |
| W-4 | WARN | T-3, T-4 and T-6 have no `execution.md` entry with the quoted red run | Yeck | Accept; the commit order shows test-first |
| W-5 | WARN | Front commits lack the AKILI format (`<emoji> <type>(<module>) <TICKET>: [SPEC:…]`) | Yeck | Accept; use it on the next spec |
| W-6 | WARN | Budget over: production ≈ 175 / ~140 LOC, tests ≈ 345 / ~250, caused by the labels addendum after qatest | — | Accept; Kaizen input |
| A-1 | Advisory | Silent skip when Reporting leaves out the result | Santi | Optional follow-up fix |

## 12. Archive Readiness Recommendation

**Ready to archive.** All six tasks are `[x]`. There are no FAIL items. The WARNs are evidence gaps already explained above, with nothing to fix in the code.

```text
/akili-archive bugfix/round-2-review-labels
```

Then merge both branches (`fix/review-round2-uat-findings`, `fix/review-round2-labels-front`) to `staging` with `git merge --no-ff`, with Yeck's OK. The local combination of the two merged cleanly with no conflicts.
