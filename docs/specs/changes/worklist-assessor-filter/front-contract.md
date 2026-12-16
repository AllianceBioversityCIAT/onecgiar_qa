# Front contract — results filter by assessor (F-095)

For Yeck. Back end on branch `feat/worklist-assessor-filter`. Additive: an older front ignores `assessors` and never sends `assessedBy`.

## 1. Options: who to offer

`GET /api/v1/timelines/:timelineId/worklist/options` gains `assessors`, next to `programs`, `resultTypes` and `statuses`:

```ts
assessors: Array<{ id: number; nickname: string | null }>;
```

Example. These are the exact values the e2e test asserts (`test/assessment-worklist.e2e-spec.ts:798-801`):

```json
"assessors": [
  { "id": 9, "nickname": "Amy" },
  { "id": 7, "nickname": "Zed" }
]
```

- The list holds every user who appears in the **Assessed by** column of a row inside the caller's scope on that timeline. Each user appears once, so every option returns at least one row.
- It is sorted by nickname, case-insensitive. A `null` nickname comes last, then the list sorts by id.
- It carries the nickname only, never an email. Label each option with the same `reviewerLabel` the column uses, so a `null` nickname reads "Assessor #<id>" (F-055).
- A caller with no enabled role gets `[]`. An empty list means there is nobody to filter by: hiding the menu then is a good default.

## 2. Filter: the query param

`GET /api/v1/timelines/:timelineId/worklist?assessedBy=7,9`

- Values are positive integer user ids, comma-separated, at most 50, with the same rules as `programId`. Anything else returns a 400 `VALIDATION_FAILED`.
- A row is listed when its `assessedBy` holds **any** of the ids (OR inside the filter):
  - a round-1 row matches anyone who validated, commented or signed off;
  - a round-2 row matches its finisher.

  This is the same rule as the column, so the filter matches what the user sees.
- The filter combines with `status`, `programId`, `resultTypeKey`, `origin` and `q` by AND. Sort and cursor work as with the other filters.
- The counters (`counters.*`) ignore it, like every filter (F-010).
- A row with nobody in **Assessed by** never matches.

Suggested UI: a `qa-multi-select` labelled "Assessed by", next to "Science program", with search on, and a chip "Assessed by: Amy, Zed" like the other filters.

## 3. Science program filter

There is no change. Assessors already get the program menu, and `options.programs` is limited to their own programs.
