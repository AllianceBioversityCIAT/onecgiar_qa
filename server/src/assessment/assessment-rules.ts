// @akili-spec assessment/step-1-assessment

import {
  TOC_SECTION_KEY,
  type RoundViewField,
  type RoundViewSection,
} from './assessment-view.js';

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

// @akili-spec changes/round-one-finish-all-fields

// The Assessed fields the review page DRAWS for a round-1 result (design 6.2,
// DD-1, DD-5): the server port of the page's three hide rules, over the field
// shape `annotateForRound` builds, so the sign-off asks the assessor for exactly
// what the page shows and never for a field the page hides (RFA-R-1). Pure: no
// store, no clock. There is no shared code root with the client, so the page's
// helpers are mirrored here, each citing its source; the DD-5 case table in
// `assessment-rules.spec.ts` keeps the two from drifting.

type Json = unknown;

/** `review.mapper.ts:362-363`. */
const isObject = (v: Json): v is Readonly<Record<string, Json>> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** `review.mapper.ts:364-365`: `null`, `undefined`, `''`, `[]` (whitespace, `0`, `false` are not empty). */
const isEmpty = (v: Json): boolean =>
  v === null ||
  v === undefined ||
  v === '' ||
  (Array.isArray(v) && v.length === 0);

/**
 * `review.mapper.ts:370-372`: a list entry with nothing in it (every subfield
 * empty, or a nested list of blank entries). `{}` is blank.
 */
const isBlankEntry = (v: Json): boolean =>
  isObject(v) &&
  Object.values(v).every(
    (x) => isEmpty(x) || (Array.isArray(x) && x.every(isBlankEntry)),
  );

/**
 * The page's `formatValue(field) === '—'` (`review.mapper.ts:465-481`), branch
 * by branch: an empty value; or a list that, once blank entries are dropped,
 * has no item or exactly one non-object item that is itself empty (`[null]`,
 * `['']`, `[[]]`, `[{}, null]`). An object, a whitespace string, `0`, `false`,
 * `[null, null]` ("—, —") and `[[null]]` ("[null]") read as text.
 */
const readsAsDash = (value: Json): boolean => {
  if (isEmpty(value)) return true;
  if (!Array.isArray(value)) return false;
  const items = value.filter((item) => !isBlankEntry(item));
  if (items.length === 0) return true;
  return items.length === 1 && !isObject(items[0]) && isEmpty(items[0]);
};

/** The key of the ToC's one Yes/No (`field-state.ts:221`). */
const PLANNED_RESULT_KEY = 'toc.planned_result';

/**
 * `field-state.ts:227-230`: the ToC questions each answer drops. `Yes` drops the
 * No-branch ones, `No` drops the entries.
 */
const HIDDEN_ON: Readonly<Record<'yes' | 'no', readonly string[]>> = {
  yes: ['toc.program_invested_financial_resources', 'toc.narrative'],
  no: ['toc.entries'],
};

/** `field-state.ts:233-238`: the raw answer as `yes` / `no`; anything else is `null` (nothing is dropped). */
const plannedBranch = (value: Json): 'yes' | 'no' | null => {
  const v = typeof value === 'string' ? value.trim().toLowerCase() : value;
  if (v === true || v === 1 || v === 'true' || v === 'yes' || v === '1') {
    return 'yes';
  }
  if (v === false || v === 0 || v === 'false' || v === 'no' || v === '0') {
    return 'no';
  }
  return null;
};

/**
 * Rule 1 (`field-state.ts:211-212`): a field no hiding rule may take off the
 * page. An Assessed core field, any comment (withdrawn too), a non-empty round-1
 * thread, and a field changed in Reporting.
 */
const staysOnPage = (field: RoundViewField): boolean =>
  (field.mode === 'assessed' && field.core) ||
  field.comments.length > 0 ||
  field.thread.length > 0 ||
  !!field.changedInReporting;

/**
 * The Assessed keys the page draws, in view order (design 6.2). Round 1 has no
 * `previous`, so the page's `quietlyEmpty` is rule 2 alone.
 * - Rule 1: a field that stays on the page is drawn.
 * - Rule 2 (sections other than the ToC; `review.mapper.ts:527-528`,
 *   `:1489-1490`): `required === false` (`undefined` counts as required) and
 *   (`notApplicable` or the value reads as `—`) is not drawn.
 * - Rule 3 (the ToC section only; `field-state.ts:246-247`, `review.mapper.ts:1483-1488`):
 *   the answer of `toc.planned_result` drops its keys; an unknown answer drops
 *   nothing. The ToC section is never filtered by emptiness.
 * A View-mode field is on the page but takes no mark, so it is never returned.
 */
export function drawnOnPage(sections: readonly RoundViewSection[]): string[] {
  const planned = plannedBranch(
    sections.flatMap((s) => s.fields).find((f) => f.key === PLANNED_RESULT_KEY)
      ?.value,
  );
  const keys: string[] = [];
  for (const section of sections) {
    const toc = section.key === TOC_SECTION_KEY;
    for (const field of section.fields) {
      if (field.mode !== 'assessed') continue;
      const hidden =
        !staysOnPage(field) &&
        (toc
          ? planned !== null && HIDDEN_ON[planned].includes(field.key)
          : field.required === false &&
            (field.notApplicable || readsAsDash(field.value)));
      if (!hidden) keys.push(field.key);
    }
  }
  return keys;
}
