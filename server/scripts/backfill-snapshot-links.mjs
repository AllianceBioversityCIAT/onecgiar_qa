#!/usr/bin/env node
// One-off backfill: fill evidence links that Reporting used to send as NULL
// into the result snapshots QA already stored (DynamoDB `ResultSnapshot`).
//
// Why: a snapshot is written once at load time and never re-read from
// Reporting, so a Reporting fix does not reach results already loaded.
//
// What it changes, and nothing else:
//   - only the result codes in --codes (default: the 8 Innovation Packages of
//     PROD whose complementary/enabler links came as NULL)
//   - only fields whose key starts with one of --fields (default
//     `ipsr_step_3.complementary_components`: "Complementary innovations/
//     enablers/ solutions")
//   - only leaf keys in --leaf-keys (default `link,file_url`)
//   - only where the stored value is null/missing and Reporting now has a
//     non-empty string
//   - an evidence list (readiness_evidences, use_evidences) stored EMPTY is
//     replaced by Reporting's whole list when Reporting now has entries; a
//     list QA already holds entries for is never replaced
//   - list entries are matched by position, and only when both sides have the
//     same length and the entry's other scalar keys are equal; anything else
//     is reported as a conflict and left untouched
//   - `hash` is recomputed from the patched values (same canonical JSON as the
//     loader); the write is conditional on the old hash
//
// Dry run by default. `--apply` writes, after saving every original item to
// --backup-dir. Logs carry result codes, keys and counts, never secrets.
//
// Env (same names as the API): AWS_REGION, DYNAMODB_TABLE_NAME,
// DYNAMODB_ACCESS_KEY_ID / DYNAMODB_SECRET_ACCESS_KEY (optional),
// DYNAMODB_ENDPOINT (optional), REPORTING_API_URL, CLARISA_API_KEY.
//
// Usage (from server/):
//   node scripts/backfill-snapshot-links.mjs                 (dry run, the 8 packages)
//   node scripts/backfill-snapshot-links.mjs --apply         (writes, backup in ./backfill-backup)
//   node scripts/backfill-snapshot-links.mjs --codes 10212   (another list, e.g. on TEST)

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  DynamoDBClient,
  PutItemCommand,
  QueryCommand,
} from '@aws-sdk/client-dynamodb';

const GZIP_THRESHOLD_BYTES = 256 * 1024;
const SNAP_PREFIX = 'SNAP#';

// The Innovation Packages in PROD whose complementary/enabler links came as NULL.
const DEFAULT_CODES = [7949, 28849, 28859, 28866, 28871, 28886, 28889, 28904];
const DEFAULT_FIELDS = ['ipsr_step_3.complementary_components'];
// Evidence lists that may be stored empty: copied whole from Reporting when it now has entries.
const DEFAULT_LIST_KEYS = ['readiness_evidences', 'use_evidences'];

// ---------- args ----------
function parseArgs(argv) {
  const out = {
    codes: [...DEFAULT_CODES],
    fields: [...DEFAULT_FIELDS],
    leafKeys: ['link', 'file_url'],
    apply: false,
    backupDir: './backfill-backup',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`missing value for ${a}`);
      return v;
    };
    if (a === '--codes')
      out.codes = next()
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n > 0);
    else if (a === '--fields') out.fields = next().split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--leaf-keys') out.leafKeys = next().split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--backup-dir') out.backupDir = next();
    else if (a === '--apply') out.apply = true;
    else throw new Error(`unknown argument ${a}`);
  }
  if (!out.codes.length) throw new Error('--codes is required (comma-separated result codes)');
  return out;
}

// ---------- pure helpers (exported for the spec) ----------
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const members = Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`);
    return `{${members.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export const hashValues = (values) =>
  createHash('sha256').update(canonicalJson(values)).digest('hex');

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isScalar = (v) => v === null || ['string', 'number', 'boolean'].includes(typeof v);
const isEmpty = (v) => v === null || v === undefined || v === '';

/**
 * Returns `{ value, changes, conflicts }`. `value` is `stored` with only the
 * allowed null leaves filled from `fresh`; `stored` is never mutated.
 */
export function fillNullLinks(stored, fresh, leafKeys, path = '', listKeys = DEFAULT_LIST_KEYS) {
  const changes = [];
  const conflicts = [];
  const emptyListToFill = (s, f, k) =>
    listKeys.includes(k) &&
    (s[k] === null || s[k] === undefined || (Array.isArray(s[k]) && s[k].length === 0)) &&
    Array.isArray(f[k]) &&
    f[k].length > 0;
  const walk = (s, f, p) => {
    if (Array.isArray(s) && Array.isArray(f)) {
      if (s.length !== f.length) {
        conflicts.push(`${p}: list length ${s.length} vs ${f.length}`);
        return s;
      }
      return s.map((item, i) => walk(item, f[i], `${p}[${i}]`));
    }
    if (isObj(s) && isObj(f)) {
      // Same entry? Every other scalar key both sides have must be equal.
      const wantsFill =
        leafKeys.some((k) => isEmpty(s[k]) && typeof f[k] === 'string' && f[k] !== '') ||
        Object.keys(f).some((k) => emptyListToFill(s, f, k));
      if (wantsFill) {
        const differing = Object.keys(s).filter(
          (k) => !leafKeys.includes(k) && k in f && isScalar(s[k]) && isScalar(f[k]) && s[k] !== f[k],
        );
        if (differing.length) {
          conflicts.push(`${p}: entry differs on ${differing.join(',')}`);
          return s;
        }
      }
      const out = { ...s };
      for (const k of Object.keys(f)) {
        const kp = p ? `${p}.${k}` : k;
        if (emptyListToFill(s, f, k)) {
          // QA stored no evidence at all; Reporting now has it: copy the list.
          out[k] = f[k];
          changes.push(`${kp} (+${f[k].length} from Reporting)`);
        } else if (leafKeys.includes(k)) {
          if (isEmpty(s[k]) && typeof f[k] === 'string' && f[k] !== '') {
            out[k] = f[k];
            changes.push(kp);
          }
        } else if (k in s && (isObj(s[k]) || Array.isArray(s[k]))) {
          out[k] = walk(s[k], f[k], kp);
        }
      }
      return out;
    }
    return s;
  };
  const value = walk(stored, fresh, path);
  return { value, changes, conflicts };
}

/** Patch the selected fields of a snapshot's values. */
export function patchValues(values, freshValues, fieldPrefixes, leafKeys) {
  const out = { ...values };
  const changes = [];
  const conflicts = [];
  for (const key of Object.keys(values)) {
    if (!fieldPrefixes.some((p) => key === p || key.startsWith(p))) continue;
    if (!(key in freshValues)) continue;
    const r = fillNullLinks(values[key], freshValues[key], leafKeys, key);
    out[key] = r.value;
    changes.push(...r.changes);
    conflicts.push(...r.conflicts);
  }
  return { values: out, changes, conflicts };
}

// ---------- IO ----------
function env(name, required = true) {
  const v = process.env[name];
  if (required && !v) throw new Error(`env ${name} is not set`);
  return v || undefined;
}

function dynamo() {
  const accessKeyId = env('DYNAMODB_ACCESS_KEY_ID', false);
  const secretAccessKey = env('DYNAMODB_SECRET_ACCESS_KEY', false);
  return new DynamoDBClient({
    region: env('AWS_REGION'),
    endpoint: env('DYNAMODB_ENDPOINT', false),
    ...(accessKeyId && secretAccessKey ? { credentials: { accessKeyId, secretAccessKey } } : {}),
  });
}

async function snapshotsOf(client, table, resultCode) {
  const items = [];
  let ExclusiveStartKey;
  do {
    const r = await client.send(
      new QueryCommand({
        TableName: table,
        KeyConditionExpression: 'pk = :pk AND begins_with(sk, :sk)',
        ExpressionAttributeValues: { ':pk': { S: `RESULT#${resultCode}` }, ':sk': { S: SNAP_PREFIX } },
        ExclusiveStartKey,
      }),
    );
    items.push(...(r.Items ?? []));
    ExclusiveStartKey = r.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return items;
}

function readValues(item) {
  if (item.valuesGz?.B) return JSON.parse(gunzipSync(Buffer.from(item.valuesGz.B)).toString('utf8'));
  return JSON.parse(item.values?.S ?? 'null');
}

async function reportingDetails(phaseYear, resultIds, fieldKeys) {
  const base = env('REPORTING_API_URL').replace(/\/+$/, '');
  const res = await fetch(`${base}/qa/results/details`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': env('CLARISA_API_KEY') },
    body: JSON.stringify({ phase_year: phaseYear, result_ids: resultIds, field_keys: fieldKeys }),
  });
  if (!res.ok) throw new Error(`reporting details HTTP ${res.status}`);
  const body = await res.json();
  const byId = new Map();
  for (const r of body.results ?? []) byId.set(Number(r.result_id), r.values ?? {});
  return { byId, notEligible: body.not_eligible ?? [] };
}

function backup(dir, item) {
  mkdirSync(dir, { recursive: true });
  const name = `${item.pk.S}__${item.sk.S}`.replace(/[^A-Za-z0-9_.-]/g, '_') + '.json';
  const json = JSON.stringify(item, (_k, v) =>
    v && v.type === 'Buffer' ? { base64: Buffer.from(v.data).toString('base64') } : v instanceof Uint8Array ? { base64: Buffer.from(v).toString('base64') } : v,
  );
  writeFileSync(join(dir, name), json);
}

// PutItem (not UpdateItem): the API's IAM role is known to allow PutItem,
// GetItem and Query on the table. The whole original item is kept; only
// `values`/`valuesGz` and `hash` change. Conditional on the old hash.
async function write(client, table, item, values, newHash) {
  const json = JSON.stringify(values);
  const gz = Buffer.byteLength(json) > GZIP_THRESHOLD_BYTES;
  const { values: _v, valuesGz: _g, ...rest } = item;
  await client.send(
    new PutItemCommand({
      TableName: table,
      Item: {
        ...rest,
        ...(gz ? { valuesGz: { B: gzipSync(json) } } : { values: { S: json } }),
        hash: { S: newHash },
      },
      ConditionExpression: '#h = :old',
      ExpressionAttributeNames: { '#h': 'hash' },
      ExpressionAttributeValues: { ':old': item.hash },
    }),
  );
}

// ---------- main ----------
async function main() {
  const args = parseArgs(process.argv.slice(2));
  const table = env('DYNAMODB_TABLE_NAME');
  const client = dynamo();
  console.log(`mode=${args.apply ? 'APPLY' : 'dry-run'} codes=${args.codes.length} fields=${args.fields.join(',')} leafKeys=${args.leafKeys.join(',')}`);

  // 1. Every stored snapshot of every code.
  const snaps = [];
  for (const code of args.codes) {
    const items = await snapshotsOf(client, table, code);
    if (!items.length) console.log(`code=${code} snapshots=0 (not in QA)`);
    for (const item of items) snaps.push({ code, item, values: readValues(item) });
  }

  // 2. Fresh values from Reporting, one call per phase year.
  const byYear = new Map();
  for (const s of snaps) {
    const y = Number(s.item.phaseYear.N);
    if (!byYear.has(y)) byYear.set(y, { ids: new Set(), keys: new Set() });
    const g = byYear.get(y);
    g.ids.add(Number(s.item.resultId.N));
    for (const k of Object.keys(s.values ?? {}))
      if (args.fields.some((p) => k === p || k.startsWith(p))) g.keys.add(k);
  }
  const fresh = new Map(); // `${year}#${resultId}` -> values
  for (const [year, g] of byYear) {
    if (!g.keys.size) continue;
    const ids = [...g.ids];
    for (let i = 0; i < ids.length; i += 50) {
      const r = await reportingDetails(year, ids.slice(i, i + 50), [...g.keys]);
      for (const [id, v] of r.byId) fresh.set(`${year}#${id}`, v);
      for (const n of r.notEligible) console.log(`year=${year} resultId=${n.result_id} notEligible=${n.reason}`);
    }
  }

  // 3. Patch.
  let touched = 0;
  let filled = 0;
  let conflicted = 0;
  for (const s of snaps) {
    const key = `${s.item.phaseYear.N}#${s.item.resultId.N}`;
    const tag = `code=${s.code} sk=${s.item.sk.S}`;
    const f = fresh.get(key);
    if (!f) {
      console.log(`${tag} skipped: no Reporting values`);
      continue;
    }
    const { values, changes, conflicts } = patchValues(s.values, f, args.fields, args.leafKeys);
    for (const c of conflicts) console.log(`${tag} CONFLICT ${c}`);
    conflicted += conflicts.length;
    if (!changes.length) {
      console.log(`${tag} nothing to fill`);
      continue;
    }
    for (const c of changes) console.log(`${tag} fill ${c}`);
    touched += 1;
    filled += changes.length;
    if (args.apply) {
      backup(args.backupDir, s.item);
      await write(client, table, s.item, values, hashValues(values));
      console.log(`${tag} WRITTEN`);
    }
  }
  console.log(`summary snapshots=${snaps.length} toUpdate=${touched} links=${filled} conflicts=${conflicted} mode=${args.apply ? 'APPLY' : 'dry-run'}`);
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) {
  main().catch((e) => {
    console.error(`failed: ${e.message}`);
    process.exit(1);
  });
}
