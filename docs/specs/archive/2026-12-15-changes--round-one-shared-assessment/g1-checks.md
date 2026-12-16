# G-1 read-only checks on qatest (TEST database)

Run these on the TEST database after this branch is deployed to qatest. **Every query is read-only (`SELECT` / `SHOW`)** — never run an `INSERT`, `UPDATE`, `DELETE` or the down script on TEST. Paste each result into the G-1 note for the Leader.

Replace `:T` with the timeline id of the walk, and `:R` with a result code where asked.

## A. Right after the deploy (before the walk)

| # | Proves | Expected |
|---|---|---|
| A1 | 0019 applied | The newest row has `created_at = 1796836157029` |
| A2 | New tables and columns exist | 2 tables, 1 + 2 columns |
| A3 | The backfill kept every past finisher in "Assessed by" | `0` |
| A4 | Backfilled reviewers exist | A count > 0 if round-1 results were ended before the deploy |
| A5 | No close has run yet | No `close` row for a timeline whose step 1 is still open |

```sql
-- A1
SELECT id, hash, created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 3;

-- A2
SHOW TABLES LIKE 'assessment_reviewers';
SHOW TABLES LIKE 'timeline_step_jobs';
SHOW COLUMNS FROM result_assessments LIKE 'ended_by_system';
SHOW COLUMNS FROM timeline_results LIKE 'round_one_%';

-- A3: ended round-1 step-1 assessments whose finisher has no reviewer row
SELECT COUNT(*) AS finishers_missing
FROM result_assessments ra
JOIN timeline_results tr ON tr.id = ra.timeline_result_id
WHERE ra.step_position = 1 AND tr.entry_round = 1 AND ra.finished_by IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM assessment_reviewers r
                  WHERE r.assessment_id = ra.id AND r.user_id = ra.finished_by);

-- A4
SELECT COUNT(*) AS reviewers, SUM(signed_at IS NOT NULL) AS signed FROM assessment_reviewers;

-- A5
SELECT timeline_id, step_position, job, done_at, counts FROM timeline_step_jobs ORDER BY timeline_id;
```

## B. During the walk, before step 1 closes

| # | Proves | Expected |
|---|---|---|
| B1 | Sign-offs and shared review (FR-1, FR-2, FR-4, FR-5) | Each reviewer once per result, in first-action order; `signed_at` set for those who finished; nothing ended yet (`status = 'pending'`) |

```sql
-- B1
SELECT tr.result_code, ra.status, r.user_id, r.as_admin, r.first_at, r.last_at, r.last_change_at, r.signed_at
FROM assessment_reviewers r
JOIN result_assessments ra ON ra.id = r.assessment_id
JOIN timeline_results tr ON tr.id = ra.timeline_result_id
WHERE tr.timeline_id = :T AND tr.entry_round = 1
ORDER BY tr.result_code, r.first_at;
```

## C. After step 1 closes (give the timer up to 2 minutes)

| # | Proves | Expected |
|---|---|---|
| C1 | The close ran once (FR-7, NFR-2) | Exactly one `close` row for step 1 of `:T` |
| C2 | One release per ended result (NFR-2) | **No rows** |
| C3 | Outcomes and the system end (FR-6) | `returned` / `quality_assessed` rows with `ended_by_system = 1` and `finished_by` NULL |
| C4 | Not finished marks and kept keys (FR-6, FR-12) | The never-opened / unreviewed results, with their keys |
| C5 | Audit of the close | `close_returned` / `close_quality_assessed` with `actor_id` NULL |

```sql
-- C1
SELECT step_position, job, done_at, counts FROM timeline_step_jobs WHERE timeline_id = :T;

-- C2: any ended round-1 assessment without exactly one release row
SELECT ra.id, COUNT(rel.id) AS releases
FROM result_assessments ra
JOIN timeline_results tr ON tr.id = ra.timeline_result_id
LEFT JOIN assessment_releases rel ON rel.assessment_id = ra.id
WHERE tr.timeline_id = :T AND tr.entry_round = 1 AND ra.step_position = 1 AND ra.status <> 'pending'
GROUP BY ra.id
HAVING releases <> 1;

-- C3
SELECT ra.status, ra.ended_by_system, ra.finished_by IS NULL AS no_person, COUNT(*) AS n
FROM result_assessments ra
JOIN timeline_results tr ON tr.id = ra.timeline_result_id
WHERE tr.timeline_id = :T AND tr.entry_round = 1 AND ra.step_position = 1
GROUP BY ra.status, ra.ended_by_system, no_person;

-- C4
SELECT result_code, round_one_unfinished_at, round_one_unreviewed_keys
FROM timeline_results
WHERE timeline_id = :T AND entry_round = 1 AND round_one_unfinished_at IS NOT NULL;

-- C5
SELECT e.action, e.actor_id, COUNT(*) AS n
FROM assessment_audit_events e
JOIN result_assessments ra ON ra.id = e.assessment_id
JOIN timeline_results tr ON tr.id = ra.timeline_result_id
WHERE tr.timeline_id = :T AND e.action IN ('close_returned', 'close_quality_assessed', 'signoff', 'release_as_is')
GROUP BY e.action, e.actor_id IS NULL;
```

## D. After the Admin's actions and the step-3 load

| # | Proves | Expected |
|---|---|---|
| D1 | Release as is (FR-10) | `quality_assessed`, one release row, a `release_as_is` audit row with the Admin as actor, the Admin in `assessment_reviewers` with `as_admin = 1` |
| D2 | The carry (FR-11) | For the untouched result: the round-1 row ended `not_finished`, plus a new round-2 row |
| D3 | An Admin-released result is not carried | No round-2 row for it |

```sql
-- D1 (:R = the result released as is)
SELECT ra.status, ra.finished_by, rel.outcome, rel.status AS release_status
FROM result_assessments ra
JOIN timeline_results tr ON tr.id = ra.timeline_result_id
LEFT JOIN assessment_releases rel ON rel.assessment_id = ra.id
WHERE tr.timeline_id = :T AND tr.result_code = :R AND tr.entry_round = 1 AND ra.step_position = 1;

SELECT r.user_id, r.as_admin, r.signed_at FROM assessment_reviewers r
JOIN result_assessments ra ON ra.id = r.assessment_id
JOIN timeline_results tr ON tr.id = ra.timeline_result_id
WHERE tr.timeline_id = :T AND tr.result_code = :R;

-- D2 / D3 (:R = the untouched result, then the released one)
SELECT id, result_code, entry_round, end_reason, ended_at
FROM timeline_results
WHERE timeline_id = :T AND result_code = :R
ORDER BY entry_round;
```

## E. Logs (qatest server)

- `step_close` — one line per sweep and timeline with `returned=… quality_assessed=… not_finished=…`.
- `step_close_releases attempted=… sent=… refused=…` — once the close's dispatch settles.
- `assessment_release outcome=paced pause_ms=…` — the pause between Reporting calls.
- `step_close_reminder` — the reminder run three days before the close.
