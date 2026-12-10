import type { AssessmentField } from '../../../core/api/assessment.models';
import { reportedLevelOf } from './ai/ai-reason';

const IRL = 'innovation_dev.readiness_level';
const IUL = 'innovation_use.use_level.innovation_use_level';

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
 */
const USE_LEVEL_BY_NAME: Readonly<Record<string, number>> = {
  'no use': 0,
  'project lead organization': 1,
};

const normalise = (name: string): string => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** The name of the option the field holds, from its `labels` list; null when there is none. */
function levelNameOf(field: Pick<AssessmentField, 'key' | 'value'> & Partial<Pick<AssessmentField, 'labels'>>): string | null {
  const list = field.labels?.[field.key === IRL ? 'readiness_levels' : 'innovation_use_levels'];
  const { value } = field;
  if (!list || (typeof value !== 'string' && typeof value !== 'number')) return null;
  const name = list[String(value)];
  return typeof name === 'string' ? name : null;
}

/**
 * The level number to show beside an IRL / IUL value: the server's `reportedLevel` when it has one, else the number the
 * level's NAME stands for (a snapshot loaded before the number was captured has none). An unknown name, or one shared by
 * two levels, gives null: no badge, and never the option id.
 * Display only: the AI rule (`validated_above_ai`) keeps using `reportedLevelOf`, the server's number alone.
 */
export function displayLevelOf(field: Pick<AssessmentField, 'key' | 'value' | 'reportedLevel'> & Partial<Pick<AssessmentField, 'labels'>>): number | null {
  const reported = reportedLevelOf(field);
  if (reported !== null) return reported;
  if (field.key !== IRL && field.key !== IUL) return null;
  const name = levelNameOf(field);
  if (name === null) return null;
  const table = field.key === IRL ? READINESS_LEVEL_BY_NAME : USE_LEVEL_BY_NAME;
  const level = Object.hasOwn(table, normalise(name)) ? table[normalise(name)] : undefined;
  return level ?? null;
}
