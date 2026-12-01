import { ParamMap } from '@angular/router';
import { ACTIVITY_LABELS, ROLE_OPTIONS, TeamActivity } from './assessors.models';

/** What the Assessors toolbar shows: search, the five filters (as the menus hold them) and the tab. */
export interface AssessorsUrlState {
  readonly q: string;
  readonly role: readonly string[];
  readonly type: readonly string[];
  readonly activity: readonly string[];
  readonly perm: readonly string[];
  readonly prog: readonly string[];
  readonly removed: boolean;
}

export const EMPTY_ASSESSORS_STATE: AssessorsUrlState = { q: '', role: [], type: [], activity: [], perm: [], prog: [], removed: false };

/** "Permissions" menu values and their URL keys. */
const PERM_KEYS: Readonly<Record<string, string>> = { lead: 'Lead assessor', blocked: 'Has blocked programs' };

const MAX_VALUES = 50;
const MAX_LENGTH = 255;

/** Repeated query param (?role=A&role=B): trimmed, each value once, at most 50. */
function list(params: ParamMap, key: string): string[] {
  const values = params
    .getAll(key)
    .map((v) => v.trim())
    .filter((v) => v && v.length <= MAX_LENGTH);
  return [...new Set(values)].slice(0, MAX_VALUES);
}

const keyOf = (record: Readonly<Record<string, string>>, label: string) => Object.keys(record).find((k) => record[k] === label);

/**
 * The toolbar a /assessors URL carries. Values that cannot be valid are dropped: roles, activity and
 * permissions are fixed lists; result types and programs come from the catalogs, so the view drops the
 * unknown ones once those load (`pruneToCatalogs`).
 */
export function readAssessorsUrl(params: ParamMap): AssessorsUrlState {
  const roles = ROLE_OPTIONS.map((r) => r.role as string);
  const activity = ACTIVITY_LABELS as Readonly<Record<string, string>>;
  return {
    q: (params.get('q') ?? '').slice(0, 200),
    role: list(params, 'role').filter((r) => roles.includes(r)),
    type: list(params, 'type'),
    activity: list(params, 'activity')
      .filter((k) => Object.hasOwn(activity, k))
      .map((k) => ACTIVITY_LABELS[k as TeamActivity]),
    perm: list(params, 'perm')
      .filter((k) => Object.hasOwn(PERM_KEYS, k))
      .map((k) => PERM_KEYS[k]),
    prog: list(params, 'prog'),
    removed: params.get('view') === 'removed',
  };
}

/** Query params for the state; empty parts are left out, so an untouched toolbar keeps a bare /assessors. */
export function assessorsQueryParams(s: AssessorsUrlState): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  if (s.q.trim()) out['q'] = s.q;
  if (s.role.length) out['role'] = [...s.role];
  if (s.type.length) out['type'] = [...s.type];
  const activity = s.activity.map((l) => keyOf(ACTIVITY_LABELS, l)).filter((k): k is string => !!k);
  if (activity.length) out['activity'] = activity;
  const perm = s.perm.map((l) => keyOf(PERM_KEYS, l)).filter((k): k is string => !!k);
  if (perm.length) out['perm'] = perm;
  if (s.prog.length) out['prog'] = [...s.prog];
  if (s.removed) out['view'] = 'removed';
  return out;
}

/** The URL's own params in the same shape, to tell whether it already says what the toolbar says. */
export function rawQueryParams(params: ParamMap): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const key of ['q', 'role', 'type', 'activity', 'perm', 'prog', 'view']) {
    const values = params.getAll(key);
    if (!values.length || (values.length === 1 && !values[0])) continue;
    out[key] = key === 'q' || key === 'view' ? values[0] : values;
  }
  return out;
}
