# Template — `tasks.md`

> Format source for every spec's `tasks.md` (`/akili-specify` Phase 3). Each task is small enough for one focused session and is executed by the Leader → Implementer → Reviewer loop (`.agents/`).

## Conventions

| Field | Rule |
|---|---|
| ID | `T-<n>`; status `[ ]` pending · `[~]` in progress · `[x]` done (only after a Reviewer PASS is recorded in `execution.md`) · `[!]` blocked |
| Size | `S` (≤ 2 h) · `M` (≤ half a day) · `L` (split it) |
| Dependencies | Task IDs or `none`; tasks touching the same shared boundary (`.agents/leader.md` project block) are serial |
| Requirements | Every FR/NFR **scenario and `BUT` / `AND IT MUST` clause** is owned by a named task |
| Skills | From `AGENTS.md` § Skill Map plus matching conditional skills; real skills only |
| Verification | A concrete command from `AGENTS.md` § Verification commands, or a manual check with its expected observation. Every grep or command written here was run once against HEAD while specifying, and its current output is quoted (expected count included). A live check on TEST that needs a step still open names the result, the state it must keep, and the actions that would consume it (e.g. "do not finish: finishing releases it to Reporting") |
| `Falsifier` | The mutation and the fixture on which correct and mutated code diverge; executed against the post-change code. A failure text, code or test name in a Falsifier or Red run is a prediction until executed: write it as 'predicted', and the red run's observed text replaces it without a spec edit. (KZ-changes--lead-not-implemented-highlight-1) |
| `Red run` | The run that showed the gate red before the change — or `n/a (no test gate)` when the gate is not a test |
| `Disqualifier` | What makes the evidence worthless (e.g. "tests pass because the DB call is mocked away", "count includes pre-existing hits"). Every refusal test that asserts a 404 must first show the same caller in scope (a positive read or write on the same fixture), so the 404 cannot come from a fixture scope miss |
| `Consumers` | Files that pin a changed shared symbol (grep as run) — or `none (no shared symbol changed)`. A task that changes a behavior owns rewriting every existing test that pins the old behavior, whatever file it lives in: list them here (`git grep` the old value), never leave them to the task that owns the file |
| Copied tables | When a design says a case table is copied into a second spec (parity), the task that owns the second copy carries a mechanical completeness check in its Done: a row-by-row diff of inputs and expected values between the two files, reported as `<n> rows, 0 missing` (KZ-changes--round-one-finish-all-fields-1) |
| `Review` | `skip-eligible` · `checklist` · `full` · `lenses`, plus a one-line reason (rules in `/akili-specify` Step 3.2); no field is ever left blank |
| HITL merge gate | A spec whose HITL task is `[ ]` or `[~]` does not merge to `staging` until the HITL result is recorded in `execution.md` or waived by the owner by name with the owed checks listed. Every '→ T-n HITL' forward pointer is copied into that task's checklist when it is written |
| HITL access & impact | Who holds the credential and how it reaches the check (env var in the human's own shell, never chat); the permanent data the check leaves on a shared environment, and whether that is acceptable |

## Skeleton

```markdown
# <Spec title> — Tasks

## Dependency graph
T-1 → T-2 → T-4
T-1 → T-3 → T-4

## T-1: <Imperative title>
- **Status:** [ ]
- **Size:** S
- **Depends on:** none
- **Requirements:** FR-1 (Scenario: Main case; BUT …), NFR-1
- **Design refs:** design.md § 5, § 7
- **Scope:** <files/dirs to create or change; what is explicitly not touched>
  - The Scope's not-touched part copies every design § 3 "Not touched" file that sits in the same folder as a touched file, so a frozen neighbour is never left implicit. (KZ-changes--round-two-sync-guard-1)
- **Tests:** <unit/e2e tests to add, with location>
- **Verification:** `cd server && pnpm lint && pnpm build && pnpm test --reporter=dot`
- **Falsifier:** <mutation + diverging fixture>
- **Red run:** <command and failing output summary> | n/a (no test gate)
- **Disqualifier:** <what would make a green run meaningless>
- **Consumers:** <files> | none (no shared symbol changed)
- **Review:** checklist — <reason>
- **Done when:** <observable criteria, all true>
- **Skills:** nestjs-expert, api-design-principles
```

## Execution conventions

- Commits follow the team format: `<emoji> <type>(<module>) [TICKET]: <present-tense change in English>` on a work branch, never directly on `main`, `staging`, `staging-center` or `dev`.
- The Leader records each attempt in `execution.md` (same folder) before flipping a checkbox.
- Shared boundaries (`server/src/database/**`, `server/src/config/**`, `client/src/app/{spartan,ui,theme}/**`) change only in tasks that name them.
- A Disqualifier of the form "every X also Y" names the sweep that enumerates every X (a grep or a test-name list) and asks the Implementer to report it as a table the Leader can re-run.
- A task owned by someone outside the spec's run names the `[SPEC:<path>]` tag its commit must carry; the spec owner closes it from that commit (sha in execution.md) before archive.
