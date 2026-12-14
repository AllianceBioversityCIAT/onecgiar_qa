# Front contract: Lead review and program answers (MG, 2026-12-14)

For Yeck. What the front may rely on, item by item (numbers match `proposal.md` § 2). Everything not listed here keeps the contract of `escalation/round-2/front-contract.md` and the P2-3911 SP view.

Status per item: **Back** = what the server does (Santi, this branch) · **Front** = what the screen does (Yeck, this branch).

## Item 1 — Escalate an accepted comment (Lead, round 2)

**Back.** `GET …/assessment` (round 2), each `thread[]` item:

```ts
{ …existing fields…,
  decidable: boolean,
  choices: ('agree_program' | 'escalate')[],
  decisionRequired: boolean }   // NEW
```

| Round-1 comment state, core field | `decidable` | `choices` | `decisionRequired` |
|---|---|---|---|
| `disagreed`, `open`, `clarification_requested` | `true` | `['agree_program', 'escalate']` (as today, incl. the escalate rule of round-2 contract § 3.1) | `true` |
| `accepted`, `accepted_with_comment` | `true` | `['escalate']` | `false` |
| withdrawn, deleted, non-core field, review ended, read-only view | `false` | `[]` | `false` |

`decisionRequired` is always `false` for TPB and PPU readers (their `decidable` and `choices` keep their own case rules) and for the ADMIN read-only view (no `X-Acting-Role`), where `decidable` is `false` and `choices` is `[]`.

- `PUT …/assessment/decisions/:commentId` with `{ decision: 'escalate', body }` on an accepted comment: 200, same `DecisionResult` as today. The field turns grey (same as any escalate). `DELETE` clears it as today.
- `agree_program` on an accepted comment: 409 `ASSESSMENT_DECISION_INVALID` (not offered; the Lead validates the field instead).
- An accepted comment **never blocks validation**: `ASSESSMENT_CORE_COMMENT_UNDECIDED` counts only `decisionRequired` items, so a field whose only comment is accepted validates green without a decision.
- *Finish review* is **field-level and unchanged**: every grey core field still needs a live `escalate` (409 `ASSESSMENT_CORE_UNDECIDED`, `error.fields`). A grey field whose only comment is accepted is in that list until the Lead validates it or escalates the comment. The "to decide" counter does not predict this 409; show `error.fields` as today.
- Existing rule, now met more often: once any comment on a field is escalated, `agree_program` is not offered on the other comments of that field (they can only be escalated), and *Check all* is refused whole with 409 `ASSESSMENT_FIELD_ESCALATED` — validate by `fieldKeys` instead (round-2 contract § 3.1, unchanged).
- At the end, an escalated accepted comment becomes `escalated` and shows to the TPB like any other escalation (no TPB contract change).

**Front.**
- Offer exactly `choices` (unchanged rule). On an accepted item that is one button: *Escalate to TPB*.
- The "N to decide" counter of the thread (`review-lead-thread`) counts items with `decisionRequired && !decision`, not every `decidable` item.

## Item 2 — See whether the program really changed the field

**Back.** No change. Already in the view: per field `updated`, F-064 `previous` (round-1 value, only for changed fields), and in the thread `valueCopy` ("Value when commented", shown only when it differs from today's value) and `response.kind`.

**Front.**
- When the program's latest response is `accept` / `accept_with_comment` and the field is **not** `updated`, show a clear note on the item, e.g. *"Not changed since round 1"*.
- Colour the program's answer: Disagreed in red (`--danger` family), Accepted / Accepted with comment in green (`--st-approved-*`). Today both use `--st-editing-fg`.

## Item 3 — Remove *Request clarification* (SP view)

**Back.** `PUT /sp/comments/:commentId/response` with `kind: 'request_clarification'` → **400** validation error on `kind` (same shape as any other invalid `kind`). Nothing stored is changed:
- old responses of that kind still show in the thread and in the CSV ("Clarification requested");
- an open clarification can still be answered by the assessor (route unchanged);
- the Lead still decides a `clarification_requested` comment in round 2 (item 1 table).

**Front.** Remove the *Request clarification* option (`client/src/app/pages/sp/sp-format.ts`) and its hint/placeholder (`sp-response-form.ts`). Keep rendering old clarifications in the thread.

## Item 4 — One *Accept* with an optional comment (SP view)

**Back.** No change. The route already takes both kinds:
- `{ kind: 'accept' }` — omit `body` (or send `null`): any string body, even `""`, is refused for `accept`;
- `{ kind: 'accept_with_comment', body }` — body trimmed, 1–2,000 characters.

**Front.** One *Accept* button with a textarea labelled **"Your comment (Optional)"**. On save: trimmed text empty → send `accept` without `body`; otherwise send `accept_with_comment` with the text. *Disagree* keeps its mandatory comment (unchanged).

## Item 5 — Optional comment on *Agree with the program* (Lead)

**Back.** `PUT …/assessment/decisions/:commentId`:
- `{ decision: 'agree_program' }` or `{ decision: 'agree_program', body: '' }` → 200; stored with no text. The decision answers `body: null`, on save and on every reload (`thread[]` and `comments[]` `decision.body`).
- `{ decision: 'agree_program', body: '…' }` → trimmed, up to 2,000 characters, as today.
- `escalate` keeps body **required** (1–2,000): 400 when missing or empty.

**Front.** In the decision editor (`review-lead-thread`), the textarea for *Agree with the program* reads *"Add a comment (optional)"* and save is enabled when empty; for *Escalate to TPB* it stays *"Write a comment (required)"*.

## Checklist for the UI walk

- [ ] Accepted comment on a core field: only *Escalate to TPB* shows; not counted in "to decide"; the field can be validated without deciding it.
- [ ] Accepted + field not updated: "Not changed since round 1" shows.
- [ ] Disagreed in red, Accepted in green.
- [ ] *Agree with the program* saves with an empty comment; *Escalate* refuses an empty one.
- [ ] SP view: no *Request clarification*; one *Accept* with "Your comment (Optional)"; empty sends `accept`, text sends `accept_with_comment`.
