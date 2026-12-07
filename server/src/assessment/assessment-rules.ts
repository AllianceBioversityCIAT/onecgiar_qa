// @akili-spec assessment/step-1-assessment

// The end rule of an assessment (design 7.5, FR-14, FR-15): pure, over the core
// fields of the pinned field configuration. The caller (T-6) reads the facts
// under the assessment row lock and applies the outcome; nothing here touches
// a store or an HTTP error.

/** One Assessed field flagged `isCore`, as the end rule sees it. */
export interface CoreFieldState {
  key: string;
  /** Green (validated) in this assessment. */
  validated: boolean;
  /** Carries at least one non-withdrawn comment. */
  commented: boolean;
}

/** FR-15: a grey core field without a comment blocks Finish; the keys name them. */
export interface CoreUncommented {
  error: 'core_uncommented';
  fieldKeys: readonly string[];
}

export type EndOutcome =
  'quality_assessed' | 'returned' | 'none' | CoreUncommented;

/**
 * After a validation write (FR-14): with at least one core field and every core
 * field green the assessment becomes `quality_assessed`. With no core field it
 * never ends by itself ([OQ-2 default]: Finish ends it), and with a grey core
 * field it stays open. In round 1 a result carrying any non-withdrawn comment
 * never ends by itself either: it must go back to the program (OQ-2, back lead
 * 2026-11-18), so only Finish ends it, as `returned`.
 */
export function endAfterValidation(
  core: readonly CoreFieldState[],
  hasCommentsInRoundOne = false,
): 'quality_assessed' | 'none' {
  if (hasCommentsInRoundOne) return 'none';
  return core.length > 0 && core.every((field) => field.validated)
    ? 'quality_assessed'
    : 'none';
}

/**
 * On Finish (FR-15, FR-14). Any grey core field without a non-withdrawn
 * comment refuses, naming each such field in the order given ([OQ-9 default]).
 * Otherwise:
 * - round 1 (assessors): a result with ANY non-withdrawn comment, on a core
 *   field or not, is `returned`, so the program sees the comments and can
 *   adjust and resubmit (OQ-2, back lead 2026-11-18); with no comment at all
 *   it is `quality_assessed`;
 * - later rounds: only the core fields count. No grey core field (or none at
 *   all) is `quality_assessed`, else `returned`.
 */
export function endOnFinish(
  core: readonly CoreFieldState[],
  hasCommentsInRoundOne = false,
): 'quality_assessed' | 'returned' | CoreUncommented {
  const grey = core.filter((field) => !field.validated);
  const uncommented = grey.filter((field) => !field.commented);
  if (uncommented.length > 0) {
    return {
      error: 'core_uncommented',
      fieldKeys: uncommented.map((field) => field.key),
    };
  }
  if (hasCommentsInRoundOne) return 'returned';
  return grey.length === 0 ? 'quality_assessed' : 'returned';
}

// @akili-spec changes/round-one-second-assessment (FR-2, FR-3, FR-5, FR-9, DD-8)

/**
 * FR-2: this end is the FIRST end of a marked assessment: round 1 only, the
 * flag set, and nobody ended it first yet. Every other end is today's single
 * end or the final end. The guard is the round, not the call site (P-4).
 */
export function firstEndApplies(
  round: number,
  furtherAssessment: boolean,
  firstEndedBy: number | null,
): boolean {
  return round === 1 && furtherAssessment && firstEndedBy === null;
}

/**
 * FR-5, DD-8: the auto-end after a validation (FR-14) is off once a first end
 * exists, so the second reviewer always ends explicitly. Rounds above 1 never
 * hold a first end and keep the auto-end.
 */
export function autoEndAllowed(
  round: number,
  firstEndedBy: number | null,
): boolean {
  return round !== 1 || firstEndedBy === null;
}

/** What the view says about the second assessment to one reader (FR-9). */
export interface SecondAssessmentAccess {
  /** Writable, round 1, no first end yet: the reviewer may toggle the flag. */
  canSetFlag: boolean;
  /** Writable, a first end exists and the reader is not its reviewer. */
  canValidateFirst: boolean;
  /** A first end exists (round 1): the result waits for a second assessment. */
  awaitingSecond: boolean;
  /** The reader is the first-end reviewer: read only with `awaiting_second_reviewer`. */
  isFirstEndReviewer: boolean;
}

export function secondAssessmentAccess(input: {
  round: number;
  furtherAssessment: boolean;
  firstEndedById: number | null;
  userId: number;
  /** The assessment is still `pending`: after the final end nothing waits (FR-9). */
  pending: boolean;
  /** The view is writable for the reader before this reason is considered. */
  writable: boolean;
}): SecondAssessmentAccess {
  const { round, firstEndedById, userId, writable, pending } = input;
  const awaitingSecond = round === 1 && firstEndedById !== null && pending;
  const isFirstEndReviewer = awaitingSecond && firstEndedById === userId;
  return {
    canSetFlag: writable && round === 1 && firstEndedById === null,
    canValidateFirst: writable && awaitingSecond && !isFirstEndReviewer,
    awaitingSecond,
    isFirstEndReviewer,
  };
}
