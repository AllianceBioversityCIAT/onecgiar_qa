import type { AssessmentField } from '../../../core/api/assessment.models';
import { levelOf, reportedLevelOf } from './ai/ai-reason';

type Scale = 'readiness' | 'use';
type Labels = AssessmentField['labels'] | undefined;

/**
 * F-052: the level fields that show their number, with their scale and the control list that names their options
 * (catalog `reporting-qa-catalog-2026.json`). IRL / IUL, and the Innovation Package step 3 core innovation (Ángel).
 */
const LEVEL_FIELDS: Readonly<Record<string, { readonly scale: Scale; readonly list: string }>> = {
  'innovation_dev.readiness_level': { scale: 'readiness', list: 'readiness_levels' },
  'innovation_use.use_level.innovation_use_level': { scale: 'use', list: 'innovation_use_levels' },
  'ipsr_step_3.core.current_readiness_level': { scale: 'readiness', list: 'readiness_levels' },
  'ipsr_step_3.core.readiness_level': { scale: 'readiness', list: 'readiness_levels' },
  'ipsr_step_3.core.current_use_level': { scale: 'use', list: 'use_levels' },
  'ipsr_step_3.core.use_level': { scale: 'use', list: 'use_levels' },
};

/** F-052: the list fields whose entries hold levels, and those subfields (IP step 3 complementary innovations). */
const LEVEL_SUBFIELDS: Readonly<Record<string, Readonly<Record<string, Scale>>>> = {
  'ipsr_step_3.complementary_components': {
    current_readiness_level: 'readiness',
    readiness_level: 'readiness',
    current_use_level: 'use',
    use_level: 'use',
  },
};

/** The list that names a scale's options when the field does not say (`subfieldLists`). */
const DEFAULT_LIST: Readonly<Record<Scale, string>> = { readiness: 'readiness_levels', use: 'use_levels' };

/**
 * F-052 fallback, DISPLAY ONLY. Readiness level names -> PRMS level number, from the PRMS readiness catalogue
 * (`clarisa_innovation_readiness_levels`, level 0-9). Verified against the qatest pairs (option id, name, reportedLevel).
 */
const READINESS_LEVEL_BY_NAME: Readonly<Record<string, number>> = {
  idea: 0,
  'basic research': 1,
  formulation: 2,
  'proof of concept': 3,
  'controlled testing': 4,
  'model/early prototype': 5,
  'semi-controlled testing': 6,
  prototype: 7,
  'uncontrolled testing': 8,
  'proven innovation': 9,
};

/**
 * Innovation use level names -> number. PRMS renamed the levels in pairs (migration refactorInnovationUseLevel:
 * 2-3 "Partners", 4-5 "Connected next-user", 6-7 "Unconnected next-user", 8-9 "End-user / Beneficiaries"), so those names
 * do NOT identify one number and stay out: a wrong number is worse than none. Only the two names with one level are here.
 * The Innovation Package `use_levels` list carries the same names (qatest 10212: "Partners" with number 3).
 */
const USE_LEVEL_BY_NAME: Readonly<Record<string, number>> = {
  'no use': 0,
  'project lead organization': 1,
};

const BY_NAME: Readonly<Record<Scale, Readonly<Record<string, number>>>> = { readiness: READINESS_LEVEL_BY_NAME, use: USE_LEVEL_BY_NAME };

const normalise = (name: string): string => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** A level number as PRMS sends it in a `_number` key (6 or "6"), only 0-9; null for anything else. */
export const levelNumberOf = (v: unknown): number | null => {
  const n = levelOf(v);
  return n !== null && n >= 0 && n <= 9 ? n : null;
};

/** The number a level's NAME stands for: an option id with a known, single-level name; null otherwise (never the id). */
function levelByName(id: unknown, scale: Scale, labels: Labels, list: string): number | null {
  if (typeof id !== 'string' && typeof id !== 'number') return null;
  const name = labels?.[list]?.[String(id)];
  if (typeof name !== 'string') return null;
  const table = BY_NAME[scale];
  const key = normalise(name);
  return Object.hasOwn(table, key) ? table[key] : null;
}

/** A level field holds an option id (17, "4"); anything else (null, '', a list) holds no level. */
const holdsLevel = (v: unknown): boolean => typeof v === 'number' || (typeof v === 'string' && v.trim() !== '');

/**
 * The level number to show beside a level field's value: the server's `reportedLevel` when it has one (IRL / IUL), else
 * the number PRMS keeps beside the field in the same view (`<key>_number`, e.g. `ipsr_step_3.core.use_level_number`;
 * `values` = the view's values by key, absent when the configuration hides that field), else the number the level's NAME
 * stands for (a snapshot loaded before the number was captured has none). An unknown name, or one shared by two levels,
 * gives null: no badge, and never the option id.
 * Display only: the AI rule (`validated_above_ai`) keeps using `reportedLevelOf`, the server's number alone.
 */
export function displayLevelOf(
  field: Pick<AssessmentField, 'key' | 'value'> & Partial<Pick<AssessmentField, 'labels' | 'reportedLevel'>>,
  values: Readonly<Record<string, unknown>> = {},
): number | null {
  const reported = reportedLevelOf(field);
  if (reported !== null) return reported;
  if (!Object.hasOwn(LEVEL_FIELDS, field.key) || !holdsLevel(field.value)) return null;
  const { scale, list } = LEVEL_FIELDS[field.key];
  return levelNumberOf(values[`${field.key}_number`]) ?? levelByName(field.value, scale, field.labels, list);
}

/** Whether a list field's entries hold level subfields (they are drawn entry by entry, each level with its badge). */
export const hasLevelSubfields = (fieldKey: string): boolean => Object.hasOwn(LEVEL_SUBFIELDS, fieldKey);

/**
 * The level number of one level subfield of a list entry (complementary innovations): the number Reporting sends in the
 * same entry (`readiness_level_number`, `use_level_number`), else the number the level's name stands for, read in `list`
 * (the field's `subfieldLists`) or the scale's own list. Null for an empty level, an unknown or paired name, a subfield
 * that is not a level and any other field. Display only.
 */
export function subfieldLevelOf(
  fieldKey: string,
  subKey: string,
  entry: Readonly<Record<string, unknown>>,
  labels: Labels,
  list?: string,
): number | null {
  const subfields = Object.hasOwn(LEVEL_SUBFIELDS, fieldKey) ? LEVEL_SUBFIELDS[fieldKey] : undefined;
  if (!subfields || !Object.hasOwn(subfields, subKey) || !holdsLevel(entry[subKey])) return null;
  const scale = subfields[subKey];
  return levelNumberOf(entry[`${subKey}_number`]) ?? levelByName(entry[subKey], scale, labels, list ?? DEFAULT_LIST[scale]);
}
