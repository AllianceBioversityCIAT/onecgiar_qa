# SP view: "changed in Reporting" per field (front contract)

This contract is for Yeck (front). Spec `changes/sp-changed-in-reporting` (QA-21) changes the server only: one optional key on the SP result read. Live shapes are in Swagger UI at `/api/v1/docs`. The base path is `/api/v1`.

## Review first

1. Add `changedInReporting?` to the client `SpField` (`client/src/app/core/api/sp.models.ts`). Its shape is the same as the review page's `AssessmentField.changedInReporting` (`assessment.models.ts:406-419`).
2. In `pendingUpdate` (`client/src/app/pages/sp/sp-format.ts`), a field that has `changedInReporting` no longer asks for its update: the program already changed it in Reporting.
3. Show "Now in Reporting: …" from `value` and `labels` when `value` is present, the same way the review mapper does (`review.mapper.ts:590-595`, labels merged with the field's own).

## `GET /sp/timelines/:timelineId/results/:resultCode` (changed)

Each field in `sections[].fields[]` and `other[]` may carry:

```json
"changedInReporting": { "detectedAt": "2026-12-16T14:02:11.000Z", "value": "New title", "labels": { "centers": { "CENTER-05": "CIAT" } } }
```

| Key | Meaning |
|---|---|
| `detectedAt` | When QA first saw that the field's value in Reporting differs from the value QA loaded. It never changes after that |
| `value` | Reporting's current value, raw, in the same shape as `field.value`. Present only when this request read Reporting successfully |
| `labels` | Labels for the ids in `value`, limited to the field's own control lists. Present only when Reporting sent labels for them |

**When the key is present.** The key appears only when all of these are true:
- The field is assessed, and it has at least one comment the program **accepted** (`accepted` or `accepted_with_comment`).
- QA has detected a difference.

Every other field has no key, as before.

**When QA checks Reporting.** QA checks every time the program opens the result while it is writable (`writable: true`), with one call for the accepted fields. When the result is read only (step closed, round 2, or removed in Reporting), QA does not call Reporting. The view then shows the stored `detectedAt` without `value`.

**Errors.** There are none new. If Reporting cannot be read, the view still answers 200, with `detectedAt` for changes stored before and no `value`.

**Out of scope.**
- The SP list, the comments export and the review page are unchanged.
- A field Reporting no longer sends counts as changed, with no `value`, the same as on the review page.
