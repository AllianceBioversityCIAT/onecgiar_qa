import { AvailableSuggestionView } from '../../../../core/api/ai-suggestions.models';
import type { AssessmentField } from '../../../../core/api/assessment.models';
import { isLevelField, shownQuoteOf } from './ai-chip.vm';
import type { AiSuggestionsStore } from './ai-suggestions-store';

/** A stored reason is one line of at most this many characters (server `ai-suggestion-event.schema.json`). */
export const AI_REASON_MAX = 200;

/**
 * FR-10: validating IRL / IUL with a reported level 2 or more above the AI's asks for an optional reason first.
 * Only an available suggestion counts; a pending or unavailable one never asks.
 */
export function needsReason(
  fieldKey: string,
  reportedLevel: number | null,
  ai: AvailableSuggestionView | null,
): boolean {
  // IRL / IUL only: an indicative field (category, use numbers) never asks for a reason.
  if (!isLevelField(fieldKey) || ai === null || reportedLevel === null) return false;
  // QA-14: only a level the chip shows (verified, non-blank quote); a chip drawn "Suggestion not available" never asks.
  if (ai.valueKind !== 'level' || shownQuoteOf(ai) === null) return false;
  return reportedLevel - ai.suggestedValue >= 2;
}

/**
 * A typed reason as the server takes it (`checkAboveAi`: one line of 1-200 characters): line breaks and runs of
 * spaces collapse to one space, trimmed, cut at the limit. Empty means "no reason": nothing is posted.
 * Assessor feedback 14-Dec-2026: the reason is optional and never blocks the validation.
 */
export function normalizeReason(reason: string): string {
  return reason.replace(/\s+/g, ' ').trim().slice(0, AI_REASON_MAX).trim();
}

/** A level as Reporting sends it (a number, or a numeric string); null for anything else. */
export function levelOf(value: unknown): number | null {
  if (typeof value === 'number') return Number.isInteger(value) ? value : null;
  if (typeof value === 'string' && /^\s*\d+\s*$/.test(value)) return Number(value);
  return null;
}

// @akili-spec bugfix/ai-reason-level-number
/**
 * The level the reviewer reported on an IRL / IUL field, or null when none can be read (DD-6).
 * Only the server's `reportedLevel` counts, an integer 0-9: the field's own `value` is an option id, never a level.
 * An absent member (an older server) reads as null, so no reason is asked.
 */
export function reportedLevelOf(field: Pick<AssessmentField, 'reportedLevel'>): number | null {
  const level = field.reportedLevel;
  return typeof level === 'number' && Number.isInteger(level) && level >= 0 && level <= 9 ? level : null;
}

/**
 * Event first, then the validation (FR-10 order). The reason is optional and never blocks: an empty one posts
 * nothing, and a failed POST still validates. `noteSaved` says whether the server stored the reason.
 */
export async function validateWithReason<T>(
  store: Pick<AiSuggestionsStore, 'validatedAbove'>,
  fieldKey: string,
  validatedLevel: number,
  reason: string,
  validate: () => Promise<T>,
): Promise<{ readonly result: T; readonly noteSaved: boolean }> {
  const text = normalizeReason(reason);
  const noteSaved = text !== '' && (await store.validatedAbove(fieldKey, validatedLevel, text));
  return { result: await validate(), noteSaved };
}
