# Worklist: KP type and MELIA (front contract)

For Yeck. The worklist rows now carry the knowledge product (KP) type and the MELIA flag, and the worklist can be filtered by both. Written from the shipped server code, not from the design.

Routes (both `GET`, bearer token, same access as the rest of the worklist):

- `/api/v1/timelines/:timelineId/worklist`
- `/api/v1/timelines/:timelineId/worklist/options`

## Quick path

1. Read `row.kp` on every worklist row: show `kp.type` and a MELIA pill when `kp.isMelia === true`.
2. Read `kpTypes` from `/worklist/options` to fill the type filter (`{ key, label }`).
3. Send the chosen keys as `kpType=<key>,<key>` and the MELIA toggle as `melia=true`.

## Rows: `kp`

`kp` is on **every** row. Its shape:

| Row | `kp` |
|---|---|
| Not a KP | `null` |
| A KP | `{ type, typeKey, isMelia, group }` |

Each value inside a KP's `kp` can be `null` when the server does not know it.

| Field | Type | Meaning |
|---|---|---|
| `type` | `string \| null` | The KP type as stored, case-exact (`Journal Article`). Show this. |
| `typeKey` | `string \| null` | The filter value for `kpType` (`journal_article`). |
| `isMelia` | `boolean \| null` | MELIA flag. `null` = unknown, treat as not MELIA for the pill. |
| `group` | `'not_in_qa' \| 'auto_checked' \| 'review' \| null` | The KP group (see `docs/qa-context.md`). |

`kp` is non-null exactly when `resultType.key === 'knowledge_product'`.

**Feature detection.** `kp` is always present (`null` or an object) on a server that has these filters. If `row.kp` is `undefined`, the server is older: hide the KP filters.

## Filters on the worklist

| Param | Accepts | Notes |
|---|---|---|
| `kpType` | comma-separated type keys | At most 50 keys, each 1 to 64 characters. Anything else is `400 VALIDATION_FAILED`. |
| `melia` | `true` only | `melia=false` (or any other value) is `400 VALIDATION_FAILED`. Omit the param for "all". |

- Both filters list **KP rows only**. A non-KP row never matches, and a KP whose `typeKey` is `null` never matches a `kpType`.
- They combine with the other filters (`status`, `programId`, `resultTypeKey`, `q`) with AND.
- Several keys in `kpType` are an OR among themselves (a row has one type).
- **Counters ignore the filters**: they count the whole scope, as before.
- Sort and cursor are unchanged. The cursor stays valid only with the same `sort` and `dir`.

## Options: `kpTypes`

`/worklist/options` adds `kpTypes: Array<{ key, label }>`.

- It lists the KP types of the memberships **in the caller's scope** (their programs and result types). It ignores any filter.
- `key` is the value to send in `kpType`. `label` is the most frequent stored spelling of that key (case-exact); a tie goes to the first by code unit.
- Sorted by label (case-insensitive), then key. Each key appears once.
- `[]` when the caller sees no KP with a type.
- A type whose text has no ASCII letters or digits (`a-z`, `0-9`) gets no key: its rows still show `kp.type` and `kp.typeKey: null`, but it is not in `kpTypes` and cannot be filtered.

## Example

Request:

```http
GET /api/v1/timelines/12/worklist?kpType=journal_article,book&melia=true&limit=2
```

Response (trimmed to the new part; `data` and `meta` as in every worklist answer):

```json
{
  "data": {
    "rows": [
      {
        "membershipId": 51,
        "resultCode": 4021,
        "resultType": { "key": "knowledge_product", "label": "Knowledge product" },
        "kp": { "type": "Journal Article", "typeKey": "journal_article", "isMelia": true, "group": "review" }
      }
    ],
    "counters": { "pending": 12 }
  },
  "meta": { "page": { "nextCursor": null } }
}
```

`/worklist/options` (trimmed to the new part):

```json
{ "data": { "kpTypes": [ { "key": "book", "label": "Book" }, { "key": "journal_article", "label": "Journal Article" } ] } }
```

## Real data on TEST

- **Verified on qatest (2026-12-16, design P-12):** Reporting sends `knowledge_product.type` and `knowledge_product.is_melia`. Timeline 57's KPs show `kp.type` "Journal Article", `kp.typeKey` `journal_article` and `isMelia` `false`, and `kpTypes` lists Journal Article.
- No MELIA KP exists on TEST yet, so the MELIA pill and the `melia=true` filter have no real positive case there.
- Existing KP rows are filled by a one-time backfill at server start (it does not block the start), so a few rows can be `null` right after a deploy.

## Checklist

- [ ] Rows render with `kp: null` (non-KP) and with null values inside `kp`.
- [ ] KP filters are hidden when `row.kp` is `undefined`.
- [ ] `melia` is sent only as `true`, never `false`.
- [ ] The type filter is filled from `kpTypes`, not from the rows.
