# Round 2 bring-in choices — Requirements

| Field | Value |
|---|---|
| Spec path | `docs/specs/changes/round-two-bring-in-choices` |
| Type | Change |
| Deliverable | software |
| AI Agent | no |
| Depth | Standard |
| Approval Mode | gated |
| Proposal | `proposal.md`, Option A approved by Santi 2026-12-20 (Q-1: B unchanged with a warning; Q-2: `···` menu unchanged; RSG-R-6 read as "rules and server paths unchanged, entry button may change") |
| Source | Santi, 2026-12-20, follow-up of R2-2 (`docs/specs/archive/2026-12-20-changes--round-two-sync-guard/archive-summary.md` § 9) |
| Amends | `changes/round-two-move-existing-only` (catch-up strip entry); archived `round-two-sync-guard` RSG-R-2 (strip text when nothing is left) |
| Off limits | `client/src/app/pages/workspace/review/**`; every file under `server/` |

## 1. Executive summary

On the Cycle Lead card, the "Bring into round 2" button opens one drawer that shows **both** ways to fill Round 2 side by side: bring back resubmitted results (catch-up) and load from the Reporting Tool (sync). Each says what it takes, what it leaves out, how many it would bring now, and why it is disabled. Choosing one continues in today's drawer for that way. The end screen names the way that ran. No server rule, route or count changes.

## 2. Glossary

| Term | Meaning |
|---|---|
| Way A, catch-up | `POST timelines/:id/loads` with `earlyCells` while the Lead step is in progress: brings this timeline's returned results resubmitted with a round-1 core comment, plus carried results; never a new one |
| Way B, sync | `POST timelines/:id/loads` without `earlyCells`: loads from Reporting for the whole timeline scope, new + resubmitted (any comment) + carried, into the round of the step in force |
| Step 2 → 3 move | The early move from the step-2 card (`changes/move-ahead-early`); also a load with `earlyCells` |
| Choice drawer | The new drawer holding the two cards |
| Readiness | `GET timelines/:id/loads/early-readiness` (Way A counts) |
| Preview | `GET timelines/:id/loads/preview` (Way B counts) |

## 3. System context and scope

What each way does today is verified in `proposal.md` § 2 (citations as run). Facts this spec builds on:

- The catch-up strip shows on the Lead card only while the Lead step is `active` (`client/src/app/pages/workspace/cycle/cycle.logic.ts:415`); its button opens the matrix drawer in catch-up mode (`early-ready-strip.ts:208-214`, `early-move.ts:110-124`).
- The button exists only when some group is ready (`early-ready-strip.ts:63-82`); with no group ready the strip shows text only, amber when Round 2 is empty (`early-ready-strip.ts:86-92`); with nothing left it reads "No results need a Round 2 review in this timeline." or "Nothing left to move" (`early-ready-strip.ts:13, 83-84`).
- Way B is reached from the `···` menu item "Load results into QA round N" (`cycle.logic.ts:446-448` → `cycle-view.ts:394-395` `openLoad`), which opens `load-drawer.ts` with the timeline preselected (`load-drawer.ts:15-21` `RunRequest`).
- The Admin can start either only when the cycle is writable and no load runs (`early-move.ts:63` `canMove`; `cycle-view.ts:206` `canLoad`).
- Every load, early or not, is followed by `CycleLoads` and ends in the summary drawer titled "Results loaded" (`cycle-loads.ts:119-123, 166-185`; `load-summary-drawer.ts:78`). A load item says only whether it was early (`loads.models.ts:108-109, 201-204`), not which early move.
- A running load is also picked up after a page reload (`cycle-loads.ts:110-115`, `follow` from the list), so the flow that started it is not always known.

In scope: choice drawer, strip entry, summary title, copy. Out of scope: any server change; the matrix drawer and the load drawer internals; the `···` menu item (Q-2); step 1 → 2 and step 2 → 3 strips; `pages/workspace/review/**`.

## 4. Stakeholders

| Who | Need |
|---|---|
| Mariagiulia (QA Admin) | Knows which way to use and what each brings before clicking |
| Santi (product) | Both ways stay; each explains itself |
| Lead assessors | Unchanged (receive what the Admin brings) |

## 5. Functional requirements

### RBC-R-1: One drawer shows both ways side by side

The choice drawer SHALL be titled `Bring results into round 2`, with the subtitle `There are two ways to fill round 2 for the Lead assessors. They take different results.`, and SHALL show two cards: A on the left, B on the right at `sm` and wider; A above B below `sm`.

#### Scenario: Admin opens the drawer from the Lead card
- GIVEN a live timeline whose Lead step is in progress, the cycle writable and no load running
- WHEN the Admin clicks `Bring into round 2` on the Lead card
- THEN the choice drawer opens for that timeline with both cards visible
- BUT it must NOT start any load by itself
- AND IT MUST name the timeline in the drawer (subtitle line or heading)

### RBC-R-2: Card A says what the catch-up takes and how many

Card A SHALL show heading `Bring back resubmitted results`, the text `Takes only results already in this timeline that had a round-1 comment on a core field and were resubmitted in the Reporting Tool, plus results carried to the Lead. You choose the groups. No new result is loaded.`, the count `{N} results ready in {G} groups` (N = sum of `resubmitted + carried` over the ready cells, G = number of ready cells, with the catch-up's own readiness rule), a second line `{W} not resubmitted yet stay out` when W (`totals.waiting`) > 0, and the button `Pick programs and result types`.

#### Scenario: Some groups ready
- GIVEN readiness with 2 ready cells holding 3 + 1 resubmitted and 1 carried, and 6 waiting
- WHEN the choice drawer shows
- THEN card A reads `5 results ready in 2 groups` and `6 not resubmitted yet stay out`
- AND `Pick programs and result types` opens today's matrix drawer in catch-up mode for that timeline, and the choice drawer closes
- AND IT MUST use singular forms for 1 (`1 result ready in 1 group`)
- BUT the count must NOT differ from what the strip counts as ready for the same readiness answer

### RBC-R-3: Card A disabled state and reason

Card A's button SHALL be disabled whenever its state is not "ready", with exactly one reason shown on the card and tied to the button. When several apply, the first in this order wins:

| # | State | Reason text |
|---|---|---|
| 1 | No answer from this open's read yet | skeleton, no text |
| 2 | Readiness read failed | today's read-error text, with `Try again` |
| 3 | Readiness `available: false` | today's catch-up text (`unavailableText('catch-up', …)`) |
| 4 | Cycle closed | `This cycle is closed, so no results can be brought in.` |
| 5 | A load is running | `Another load is running. Wait for it to finish.` |
| 6 | Nothing left (no candidate, or every candidate already in Round 2) | `No resubmitted results to bring back.` |
| 7 | No group ready (candidates wait for their program) | `Nothing to bring back yet: no result with core comments has been resubmitted.` |
| 8 | Some group ready | button enabled |

Rows 6 and 8 cannot both hold: a ready group implies a candidate, so checking "ready" first (as the strip does) gives the same result.

#### Scenario: Nothing resubmitted
- GIVEN readiness available, every cell with `resubmitted + carried = 0` and 4 waiting
- WHEN the choice drawer shows
- THEN card A's button is disabled and the card reads `Nothing to bring back yet: no result with core comments has been resubmitted.` and `4 not resubmitted yet stay out`
- BUT card B must NOT be disabled by card A's state

#### Scenario: Everything already brought in
- GIVEN readiness available, 3 moved, 0 resubmitted, 0 carried, 0 waiting
- WHEN the choice drawer shows
- THEN card A's button is disabled and reads `No resubmitted results to bring back.`
- BUT it must NOT read the "not resubmitted yet" sentence

#### Scenario: Stale answer
- GIVEN the strip's cached readiness and a fresh read still in flight
- WHEN the choice drawer opens
- THEN card A shows the skeleton and a disabled button until the fresh answer lands
- BUT it must NOT show an enabled button on the cached count

### RBC-R-4: Card B says what the sync takes and how many

Card B SHALL show heading `Load from the Reporting Tool`, the text `Checks the Reporting Tool for this timeline's whole scope and loads everything that qualifies: new results, results resubmitted after a return (whatever their comments were, core or not), and results carried to the Lead.`, the count `{T} results: {new} new · {resubmitted} resubmitted · {carried} carried` from the preview's `toLoad`: T = `total`, new = `new − carried` (the server counts a carried result under `new`, `server/src/ingestion/loads.service.ts:139, 147`), resubmitted = `resubmitted`, carried = `carried` read as 0 when absent; a zero part is omitted, the always-visible note `This also loads resubmitted results that only had comments on non-core fields.`, and the button `Review and load`.

#### Scenario: Preview with results
- GIVEN a preview with `toLoad` total 12, new 7, resubmitted 5, carried 2
- WHEN the choice drawer shows
- THEN card B reads `12 results: 5 new · 5 resubmitted · 2 carried`
- AND `Review and load` opens today's load drawer with this timeline preselected, and the choice drawer closes
- AND IT MUST show a skeleton while the preview is read
- BUT it must NOT start a load before the Admin confirms in the load drawer

### RBC-R-5: Card B disabled state and reason

Card B's button SHALL be disabled whenever its state is not "ready", with exactly one reason, first match wins:

| # | State | Reason text |
|---|---|---|
| 1 | Preview not answered yet | skeleton, no text |
| 2 | Preview read failed | today's preview error text (`load.copy.ts`; catalog missing without retry), with `Try again` when retryable |
| 3 | Cycle closed | `This cycle is closed, so no results can be brought in.` |
| 4 | `window` closed | today's `WINDOW_CLOSED_MESSAGE` |
| 5 | `roundOneOpen > 0` | `{n} round-1 results have not been closed by step 1 yet, so round 2 cannot load.` |
| 6 | A load is running | `Another load is running. Wait for it to finish.` |
| 7 | `toLoad.total = 0` | `Nothing to load right now: no submitted result in this timeline's scope qualifies.` |
| 8 | Otherwise | button enabled |

#### Scenario: Round 1 still open
- GIVEN a preview with `roundOneOpen` 3
- WHEN the choice drawer shows
- THEN card B's button is disabled and reads `3 round-1 results have not been closed by step 1 yet, so round 2 cannot load.`
- AND IT MUST use singular for 1 (`1 round-1 result has not been closed…`)

### RBC-R-6: The strip always offers the drawer while a way may run

On the catch-up strip, when readiness is available (`available: true`), the `Bring into round 2` button SHALL show in every state — groups ready, none ready, nothing left — and open the choice drawer. With nothing left and Round 2 empty, the strip text SHALL read `No resubmitted results to bring back.` instead of `No results need a Round 2 review in this timeline.` (amends RSG-R-2: a sync may still bring new results). The amber `Nothing in Round 2 yet…` notice (RSG-R-1) stays as it is.

#### Scenario: None ready, Round 2 empty
- GIVEN the Lead step in progress, Round 2 empty, readiness available with 0 ready and 6 waiting
- WHEN the Admin opens Cycle
- THEN the Lead card shows the amber notice, `No group has resubmitted results yet · 6 not resubmitted in this timeline` and the `Bring into round 2` button
- BUT when readiness is `available: false` the strip must NOT show the button (today's reason text stays)
- AND IT MUST keep the step 1 → 2 and step 2 → 3 strips exactly as today

### RBC-R-7: The end screen names the way used

The summary drawer title SHALL be: Way B → `Results loaded from the Reporting Tool`; Way A started from the choice drawer → `Resubmitted results brought into round 2`; step 2 → 3 move started in this session → `Results moved ahead to step 3`; an early load whose starting flow is unknown (picked up after a reload) → `Results brought into round 2`; a failed load → `The load stopped` (unchanged).

#### Scenario: Catch-up ends
- GIVEN the Admin chose card A, picked groups and confirmed
- WHEN the load ends `completed`
- THEN the summary drawer title is `Resubmitted results brought into round 2`
- BUT a sync must NOT be titled with an early-move title, nor an early move with `Results loaded from the Reporting Tool`

### RBC-R-8: Nothing else changes

The catch-up and the sync SHALL keep their server rules, routes, refusals, readiness and preview answers; the matrix drawer and the load drawer SHALL behave as today once opened; the `···` menu item SHALL keep opening the load drawer directly; step 1 → 2 and step 2 → 3 strips and drawers SHALL be unchanged (RSG-R-6). The only shared UI change allowed is an additive `afterClosed` output on `QaDrawer` (`client/src/app/ui/drawer/qa-drawer.ts`); every existing drawer keeps its behaviour.

#### Scenario: Existing suites
- GIVEN this change applied
- WHEN the early-move, step-two, load-drawer and load-summary suites run
- THEN they pass with no assertion edits except those listed in `design.md` § 8: the catch-up strip pins, the two `track` call pins of `early-move.spec.ts`, and the provider lists of the four `cycle-view.spec.ts` overrides (additive)
- AND `git diff` shows no file under `server/` or `pages/workspace/review/**`

## 6. Non-functional requirements

| ID | Requirement |
|---|---|
| RBC-N-1 | The preview is read once per drawer open, never by the strip (it reads every feed page) |
| RBC-N-2 | WCAG AA: each card is a labelled region; a disabled button keeps focus reachable (`aria-disabled`, as the strip does) and its reason is tied with `aria-describedby`; visible focus. After a hand-off, when the matrix drawer or the load drawer closes, keyboard focus SHALL land on the strip's `Bring into round 2` button (or, if that button is gone, on the Cycle page title), never on `<body>`. After any hand-off and close, no sibling of the overlay container (the app root) is left with `aria-hidden="true"` |
| RBC-N-3 | Readable at 393 px (cards stacked), 768 px and desktop; light and dark |
| RBC-N-4 | All copy in English, kept in the copy files (`early-copy.ts` / `load.copy.ts` or a new copy file) |

## 7. Defect classes and gates

| Defect class | Gate |
|---|---|
| Wrong count or wrong disabled reason per state | Component specs on the choice drawer, one per state of RBC-R-2..R-5 |
| Wrong way opened / load started without confirm | Component spec: button → which drawer opens, no API start call |
| Focus lost or app left `aria-hidden` after a hand-off | Service spec (`handOff` focuses the recorded opener, or the page title when the opener is gone, before closing; the target opens only in the microtask after `closed()`, never on the card click nor inside the handler; repeats and a reopen clear `next`; the re-check opens nothing while a load runs) + `qa-drawer.spec.ts` (`afterClosed` emits once per disposal) + keyboard check at the qatest walk (jsdom cannot run BrnSheet's real focus return) |
| View specs break on a new provider | `cycle-view.spec.ts` green after the additive provider edit |
| Strip regressions (button states, RSG texts) | `early-ready-strip` specs, edited only where RBC-R-6 changes them |
| Wrong summary title | `load-summary-drawer` + `cycle-loads` specs per way |
| Early-move / load regressions | Existing suites unchanged and green (RBC-R-8) |
| Compile-only defect | `npx ng build` |
| Layout, contrast, phone fit, real focus return, screen-reader visibility | Not automatable in jsdom → human check at the qatest walk (light + dark, 393 px + desktop; keyboard through both hand-offs; app root without `aria-hidden` after closing) |
| Counts match reality | qatest walk: card A = strip; card B = load drawer total |

## 8. Requirement ID index

| ID | Title |
|---|---|
| RBC-R-1 | One drawer shows both ways |
| RBC-R-2 | Card A content and count |
| RBC-R-3 | Card A disabled reasons |
| RBC-R-4 | Card B content and count |
| RBC-R-5 | Card B disabled reasons |
| RBC-R-6 | Strip always offers the drawer |
| RBC-R-7 | End screen names the way |
| RBC-R-8 | Nothing else changes |
| RBC-N-1..4 | Preview cost, a11y, responsive, copy |
