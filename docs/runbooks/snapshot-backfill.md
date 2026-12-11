# Runbook — Backfill Reporting data into stored QA snapshots

> **In one line:** when Reporting fixes data that QA already loaded, QA does not see the fix, because a snapshot is written once at load time. This runbook brings the fixed values into the stored snapshots safely: dry run → review → OK → apply with backup → verify.

First run: 2026-12-10, PROD. 48 complementary/enabler evidences added to 6 Innovation Packages (7949, 28849, 28859, 28866, 28886, 28904). Script: `server/scripts/backfill-snapshot-links.mjs` (branch `fix/snapshot-evidence-links`).

---

## 1. When you need it (and when you don't)

| Situation | Backfill? |
|---|---|
| Reporting sent a field empty or `NULL` by mistake, fixed it, and the results are **already loaded** in QA | **Yes** |
| The results are **not loaded yet** | No. The next load reads the fixed data |
| The results will enter **round 2** before anyone needs the data | Usually no. The round-2 load takes a fresh snapshot from Reporting |
| The program **changed** a value (a real edit, not a bug) | **No.** That is a resubmission, not a backfill |
| The data lives in QA's MySQL (comments, statuses, assessments) | No. This runbook only covers DynamoDB snapshots |

**Why snapshots don't update:** QA stores a copy of each result's Reporting values in DynamoDB (`ResultSnapshot`, key `pk = RESULT#<code>`, `sk = SNAP#…`) when the result is loaded, and the review page always reads that copy. This is on purpose: the assessor judges what the program submitted, so the data cannot move under them.

---

## 2. Who does what

| Step | Who | Why |
|---|---|---|
| Decide a backfill is needed, list the result codes | Santi (back-end owner) | Owns `server/` and the data checks |
| Adjust and review the script, read the dry-run output | Santi + Claude | Code and output review |
| Run the script against TEST / PROD | **Cris** | Holds the AWS profile and the PROD secrets (Santi never handles them) |
| OK before `--apply` on PROD | **Yeck** | Same rule as any PROD change |
| Tell the business (Hector / Mariagiulia) | Santi | Plain language, no code |

---

## 3. Before you start — checklist

- [ ] **Result codes** to fix, and the **phase year**. Check in Reporting that each one is still **submitted**. A `not_submitted` result returns no details, and the script skips it (`notEligible=…` in the output).
- [ ] **Field key(s)** that were wrong (e.g. `ipsr_step_3.complementary_components`) and the **leaf keys** to fill (default `link,file_url`).
- [ ] Reporting's **current** data is really fixed: open one result in Reporting and look at the field.
- [ ] Branch with the script: `git fetch origin && git switch fix/snapshot-evidence-links`.
- [ ] Node 20+ and `npm ci` done in `server/` (the script uses `@aws-sdk/client-dynamodb`).
- [ ] Run it on **TEST first** (`cgiar-qa-test`) with one result code, then PROD.

---

## 4. Environment — set it in the shell, never in a chat

The script reads the same variable names as the API:

| Variable | TEST | PROD | Notes |
|---|---|---|---|
| `AWS_REGION` | `us-east-1` | `us-east-1` | |
| `DYNAMODB_TABLE_NAME` | `cgiar-qa-test` | `cgiar-qa-prod` | Double-check this one: it decides which environment you write to |
| `REPORTING_API_URL` | Reporting TEST base | Reporting PROD base | **Must end in `/api`**. The script calls `<base>/qa/results/details` |
| `CLARISA_API_KEY` | TEST key | PROD key | **Secret.** Sent to Reporting as `x-api-key` |
| AWS credentials | Your AWS profile (`AWS_PROFILE=…`) | Your AWS profile | Leave `DYNAMODB_ACCESS_KEY_ID` / `DYNAMODB_SECRET_ACCESS_KEY` **unset** |
| `DYNAMODB_ENDPOINT` | unset | unset | Only for DynamoDB Local |

🛑 **Lessons from 10-dic:**
- **Never** let an AI assistant (Claude or any other) read, `cat` or print a secrets file or `.env`. On 10-dic a PROD key ended up in a session log and had to be rotated. Type or paste the secrets into the shell yourself.
- If `server/.env` holds the **dev** keys, the script may pick them up and hit the wrong table. Unset them, or run from a shell that does not load `.env`.
- A `REPORTING_API_URL` without `/api` returns HTTP 404 (`reporting details HTTP 404`).

---

## 5. Run it

All commands from `server/`.

### 5.1 Dry run (writes nothing)

```bash
node scripts/backfill-snapshot-links.mjs --codes 7949,28849
# defaults: --fields ipsr_step_3.complementary_components --leaf-keys link,file_url
```

### 5.2 Read the output

| Line | Meaning | Action |
|---|---|---|
| `mode=dry-run codes=N …` | Header. Check the mode and the field | — |
| `code=X snapshots=0 (not in QA)` | QA never loaded that result | Remove it from the list |
| `year=Y resultId=R notEligible=not_submitted` | Reporting refuses it: not submitted | Ask the program to resubmit, then re-run for that code |
| `… fill <path>` | A null link that will be filled | Expected |
| `… fill <path> (+N from Reporting)` | An **empty** evidence list that will be copied whole | Expected when QA stored `[]` |
| `… CONFLICT <path>: …` | QA and Reporting differ on more than the link (list length, level, description) | **Stop.** Never forced. Review by hand: the program may have edited the result |
| `… nothing to fill` | Already complete | — |
| `summary snapshots=… toUpdate=… links=… conflicts=…` | Totals | Send this block to Santi |

Send the **whole dry-run output** (it holds only codes, keys and counts, never secrets) to Santi. Santi checks it, and Yeck gives the OK.

### 5.3 Apply

```bash
node scripts/backfill-snapshot-links.mjs --codes 7949,28849 --apply --backup-dir ./backfill-backup-YYYY-MM-DD
```

- Before each write, the script saves the original item to `--backup-dir` (one JSON file per snapshot).
- The write is **conditional on the old hash**: if anything changed the snapshot meanwhile, it does not write and the run fails for that item.
- Look for `WRITTEN` lines and the `summary` with `mode=APPLY`.

### 5.4 Verify

1. **Re-run the dry run.** It must say `nothing to fill` for every code, with `conflicts=0`.
2. Open 1–2 of the results in the QA review page and check that the links show.
3. **Keep the backup folder** (Cris's machine, e.g. `D:\qa_scripts\backfill-backup-2026-12-10`) until the cycle closes.

---

## 6. Undo (restore from backup)

> Not exercised yet. Try it on TEST before you ever need it on PROD.

Each backup file is the original DynamoDB item. To restore one:

```bash
aws dynamodb put-item --table-name cgiar-qa-prod --item file://backfill-backup-YYYY-MM-DD/<file>.json
```

If the snapshot was compressed (`valuesGz`), the backup holds its bytes as `{"base64":"…"}`. Replace that object with the plain base64 string (`"valuesGz": {"B": "…"}`) before running `put-item`.

---

## 7. What it does **not** do

- It does not write to Reporting.
- It does not touch QA's MySQL: comments, statuses, assessments and releases stay as they are.
- It does not create or delete results.
- It does not re-run the **AI suggestions**. Those were computed from the old snapshot. Re-enqueue them separately (see the AI package evidence notes).

---

## 8. What made it tedious on 10-dic — and how to avoid it next time

| Pain | Cause | Next time |
|---|---|---|
| The script went back and forth by chat and file | It lives on a branch that is not merged anywhere | Merge the script and this runbook into `staging`, so it's on every machine (`server/scripts/`) |
| A second version was needed | PROD had **empty lists** (`[]`), not `null` links. The first version reported everything as CONFLICT | Fixed (`2708fe82`). For a new field, **dry run on PROD first** to see the real shape before you trust TEST |
| "Where does it run? On the QA server?" | Not written down | It runs **on Cris's machine**, with his AWS profile (§ 2, § 4) |
| "Does it include the enablers?" | The field name hides it | `ipsr_step_3.complementary_components` = "Complementary innovations / enablers / solutions": one field, both included |
| Exposed PROD key | A secrets file was printed in an AI session | § 4 rule: secrets go in the shell only |
| 2 packages could not be fixed | `not_submitted` in Reporting | Check the status before you run (§ 3) |

**Improvements worth a small task (not done yet):**
1. `--restore <backup-dir>` in the script, so undo is one command and tested.
2. An `.env.backfill.example` with the variable names (no values), so the setup isn't rebuilt each time.
3. Make the defaults generic (no hard-coded PROD codes) once it is merged.

---

## 9. Message templates

**To Cris (run request):**
> Cris, we need to run the snapshot backfill on PROD for the results `<codes>`, field `<field>`. Runbook: `docs/runbooks/snapshot-backfill.md`. Please do the dry run (§ 5.1) and send me the whole output. Don't apply until Yeck gives the OK.

**To the business (after the fix):**
> We updated the data of `<N>` results in QA so that `<what>` now shows on the review page, as Reporting had sent it empty. Nothing else changed: comments, statuses and evaluations stay the same.
