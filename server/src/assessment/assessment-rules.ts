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
 * never ends by itself, and with a grey core field it stays open. Round 2 only
 * (through `round-two-rules.ts`): round 1 never ends on a validation (spec
 * changes/round-one-shared-assessment, FR-3, DD-11), so the round-1 comment
 * condition this rule used to carry is gone and comments are never read here.
 */
export function endAfterValidation(
  core: readonly CoreFieldState[],
): 'quality_assessed' | 'none' {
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

// The step-1 close rules (spec changes/round-one-shared-assessment, design 7.2,
// FR-6). Pure: the caller reads the facts under the assessment row lock.

/** What a round-1 result becomes when its step 1 closes (or an Admin finishes it after the close). */
export type CloseOutcome = 'returned' | 'quality_assessed' | 'not_finished';

/**
 * The Assessed fields nobody reviewed (FR-6, FR-12): grey, with no live comment.
 * A field with no validation row is grey. "Live" is the caller's list: not
 * withdrawn and not deleted. Keys come back in the order the Assessed fields
 * are given (the configuration order). A comment on a field outside the list is
 * ignored.
 */
export function unreviewedKeys(
  assessedFields: readonly string[],
  validations: ReadonlyMap<string, boolean>,
  liveCommentedKeys: Iterable<string>,
): string[] {
  const commented = new Set(liveCommentedKeys);
  return assessedFields.filter(
    (key) => validations.get(key) !== true && !commented.has(key),
  );
}

/**
 * The FR-6 table. A live comment returns the result, whatever is left
 * unreviewed (the gaps are kept for the Lead). With no live comment, no
 * unreviewed field is Quality Assessed and any unreviewed field leaves it not
 * finished. A result with no assessment row (`opened = false`) is always not
 * finished, whatever its field configuration holds: nobody looked at it.
 */
export function closeOutcome(
  liveCommented: boolean,
  unreviewed: readonly string[],
  opened = true,
): CloseOutcome {
  if (!opened) return 'not_finished';
  if (liveCommented) return 'returned';
  return unreviewed.length === 0 ? 'quality_assessed' : 'not_finished';
}
