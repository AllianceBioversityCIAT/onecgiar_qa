# Front contract — `entryElements` on the complementary field (QA-15)

For Yeck. Back end on branch `feat/review-evidence-per-entry` (commit `7d2d6168`). Additive: an older front ignores it.

## What it is

The complementary field (`ipsr_step_3.complementary_components`) gains an optional sibling key `entryElements`: one item per entry of `value`, **same index**, naming the complementary innovation / enabler / solution behind that entry.

```ts
entryElements?: Array<{ resultId: number; label: string | null }>;
```

- `resultId` — the element's result id, always a number.
- `label` — `"<result_code> - <title>"` from the snapshot, or `null` when the snapshot has no label for that id.
- `value` is **unchanged** (same entries, same order, same evidence lists).

## Where it comes

On the field object, in every response that carries it:

| Endpoint | Where |
|---|---|
| `GET /api/v1/timelines/:timelineId/results/:resultCode/assessment` | `sections[].fields[]` (also after the round 2 annotation) |
| `GET /api/v1/sp/timelines/:timelineId/results/:resultCode` | the program's field object |

Only on `ipsr_step_3.complementary_components`, in both `assessed` and `view` modes. Never on any other field, never under `other`.

## Exact shape

Output of `buildAssessmentView` on the real TEST catalog (dumped from the code, not hand written). Bundle ids `101`, `"102"`, `103`; labels only for 101 and 102:

```json
{
  "key": "ipsr_step_3.complementary_components",
  "value": [{ "note": "a" }, { "note": "b" }, { "note": "c" }],
  "entryElements": [
    { "resultId": 101, "label": "P-101 - Seed kit" },
    { "resultId": 102, "label": "P-102 - Credit" },
    { "resultId": 103, "label": null }
  ]
}
```

(`value` entries are trimmed to one key here; real entries carry the levels and `readiness_evidences` / `use_evidences` as today. Other field keys — `mode`, `label`, `comments`… — are unchanged and omitted.)

Both lists empty → `"entryElements": []`.

## When the key is absent

The key is **missing** (not `null`, not a shorter list) whenever the back end cannot trust the pairing:

- the package has no bundle field (`ipsr_step_2_1.complementary_innovations`), or it is not a list;
- the two lists have different lengths (e.g. an element without a result id in Reporting);
- a bundle entry has no valid positive-integer `result`;
- `value` is not a list.

The key is still present when the bundle field is Hidden in the QA configuration.

## How to use it (zip rule)

1. Pair `entryElements[i]` with `value[i]` **before** `complementaryEntries` (`client/src/app/core/domain/complementary-innovations.ts:106-111`) drops empty entries and renumbers. Pairing after the filter shifts names onto the wrong rows.
2. Row header: `label` when it is a string; `label === null` → show the `resultId`.
3. Key absent → keep today's numbering (`pad(row.n)`, `review-complementary-table.ts:185`).
4. Do not write `entryElements` into comment copies or compare it across snapshots; `value` stays the field's value.

## Coupling (why positional is safe, and when it stops being)

The pairing holds while Reporting reads both fields from the same rows (`result_by_innovation_package`, `ipsr_role_id = 2`, `is_active = 1`) in one query ordered by primary key. See `design.md` DD-5. The cleaner follow-up is an identity subfield on step 3 in Reporting; if it lands, this key can read from it with the same shape.
