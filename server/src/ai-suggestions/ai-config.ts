// @akili-spec assessment/ai-suggestions
import type { ConfigItem } from '../admin-config/field-config/field-config-diff.js';
import type {
  AiProductionContract,
  AiProductionField,
} from './production-contract.js';
import { AI_PRODUCTION } from './production.js';

/** IRL and IUL: the level fields of the pilot (FR-6, FR-8 `validated_above_ai`, FR-11). */
export const AI_LEVEL_FIELDS: readonly string[] = [
  'innovation_dev.readiness_level',
  'innovation_use.use_level.innovation_use_level',
];

/**
 * The PRMS qa-catalog key that holds the level NUMBER of each level field:
 * the field itself holds an option id (18, 6), never the level.
 */
export const AI_LEVEL_NUMBER_KEYS: Readonly<Record<string, string>> = {
  'innovation_dev.readiness_level': 'innovation_dev.readiness_level_number',
  'innovation_use.use_level.innovation_use_level':
    'innovation_use.use_level.innovation_use_level_number',
};

// @akili-spec bugfix/ai-reason-level-number
/**
 * The level number (an integer 0-9) the snapshot reports for an AI level
 * field, or null when the snapshot has none (loaded before the number was
 * captured), it is not a level, or the field is not a level field. Never
 * falls back to the raw option id.
 */
export function reportedLevelFrom(
  fieldKey: string,
  values: Readonly<Record<string, unknown>>,
): number | null {
  if (!Object.hasOwn(AI_LEVEL_NUMBER_KEYS, fieldKey)) return null;
  const number = values[AI_LEVEL_NUMBER_KEYS[fieldKey]!];
  return typeof number === 'number' &&
    Number.isInteger(number) &&
    number >= 0 &&
    number <= 9
    ? number
    : null;
}

/** The membership statuses a reviewer assesses; `auto_validated` and `not_in_qa` get no job (FR-1). */
export const AI_ELIGIBLE_STATUS = 'pending';

/**
 * FR-1: the fields that get an AI suggestion for one result type, in the
 * order of `production.json`: a field must be in production AND Assessed in
 * the configuration the membership is judged by. The admin's "AI input" flag
 * is not read: the Fields screen has had no AI column since 2026-11-11, so it
 * cannot be set (back lead, 2026-11-17). The configuration items are already
 * per result type, so a field the type does not have is absent.
 */
export function eligibleFields(
  items: readonly ConfigItem[],
  production: AiProductionContract = AI_PRODUCTION,
): string[] {
  const assessed = new Set(
    items
      .filter((item) => item.visibility === 'assessed')
      .map((item) => item.fieldKey),
  );
  return Object.keys(production.fields).filter((key) => assessed.has(key));
}

/** DD-1: one run per load, so a lot retry and a re-enqueue address the same counters. */
export function aiRunIdOf(loadId: number): string {
  return `load-${loadId}`;
}

/** The production entry of a field, or undefined when the AI does not cover it. */
export function productionFieldOf(
  fieldKey: string,
  production: AiProductionContract = AI_PRODUCTION,
): AiProductionField | undefined {
  return Object.hasOwn(production.fields, fieldKey)
    ? production.fields[fieldKey]
    : undefined;
}
