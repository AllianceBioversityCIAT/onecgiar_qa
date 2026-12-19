// @akili-spec assessment/step-1-assessment

import {
  TOC_SECTION_KEY,
  type RoundViewField,
  type RoundViewSection,
  type ViewLabels,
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

/** `review.mapper.ts:364-365`. */
const isObject = (v: Json): v is Readonly<Record<string, Json>> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** `review.mapper.ts:366-367`: `null`, `undefined`, `''`, `[]` (whitespace, `0`, `false` are not empty). */
const isEmpty = (v: Json): boolean =>
  v === null ||
  v === undefined ||
  v === '' ||
  (Array.isArray(v) && v.length === 0);

/**
 * `review.mapper.ts:372-374`: a list entry with nothing in it (every subfield
 * empty, or a nested list of blank entries). `{}` is blank.
 */
const isBlankEntry = (v: Json): boolean =>
  isObject(v) &&
  Object.values(v).every(
    (x) => isEmpty(x) || (Array.isArray(x) && x.every(isBlankEntry)),
  );

/** The text the page prints for a value with nothing in it (`review.mapper.ts:414`, `:473`, `:476`). */
const DASH = '—';

/**
 * `review.mapper.ts:341-348`: the control lists the page always counts as a
 * subfield's (a ToC level, a ToC result, ...), so none of them is a field's own
 * list. The field's `subfieldLists` is merged over this table.
 */
const SUBFIELD_LISTS: Readonly<Record<string, string>> = {
  level: 'toc_levels',
  toc_result: 'toc_results',
  kpi: 'toc_results_indicators',
  aow: 'toc_work_packages',
  program: 'initiatives',
};

/**
 * `review.mapper.ts:499-504` (`ownList`): the one list of `labels` that no
 * subfield names, i.e. the field's own. `undefined` when there is none or
 * several (then the page searches every list).
 */
const ownListOf = (
  labels: ViewLabels | null,
  named: Readonly<Record<string, string>>,
): string | undefined => {
  if (!labels) return undefined;
  const claimed = new Set(Object.values(named));
  const own = Object.keys(labels).filter((list) => !claimed.has(list));
  return own.length === 1 ? own[0] : undefined;
};

/**
 * `review.mapper.ts:455-464` (`listsOf`): the lists that label a field's
 * subfields (`lists`) and the field's own list (`own`). `own` also labels
 * `value`, the subfield Reporting uses for the own id of a select with
 * subfields, unless a subfield list already names `value`.
 */
const listsOf = (
  field: Pick<RoundViewField, 'labels' | 'subfieldLists'>,
): { own: string | undefined; lists: Readonly<Record<string, string>> } => {
  const named = field.subfieldLists
    ? { ...SUBFIELD_LISTS, ...field.subfieldLists }
    : SUBFIELD_LISTS;
  const own = ownListOf(field.labels, named);
  return {
    own,
    lists:
      own && !Object.hasOwn(named, 'value') ? { ...named, value: own } : named,
  };
};

/**
 * `review.mapper.ts:397-405`: the label of an option id. With a `list` the
 * search stops at that list (the field's own list, or the list a subfield
 * names: no fallback to another list, even when it lacks the id); without
 * one, the first list of the field that holds a string label for the id
 * answers. The id itself when none does.
 */
const labelOf = (
  id: string | number,
  labels: ViewLabels | null,
  list: string | undefined,
): string => {
  const key = String(id);
  const lists = labels ? (list ? [labels[list]] : Object.values(labels)) : [];
  for (const options of lists) {
    const label = options?.[key];
    if (typeof label === 'string') return label;
  }
  return key;
};

/**
 * `scalarText(v, labels, list, select) === '—'` (`review.mapper.ts:407-418`):
 * a boolean never (`Yes` / `No`, `:413`); an empty value (`:414`); with `select`,
 * a number or string reads as its label (`:415`), so an id labelled `—` is
 * empty; otherwise a string is its own text (`:416`; an instant prints as a
 * date, never the dash), so a literal `—` is empty. A number is its digits and
 * an object or a list is JSON (`:417`), never `—`.
 */
const scalarReadsAsDash = (
  v: Json,
  labels: ViewLabels | null,
  list: string | undefined,
  select: boolean,
): boolean => {
  if (typeof v === 'boolean') return false;
  if (isEmpty(v)) return true;
  if (select && (typeof v === 'number' || typeof v === 'string')) {
    return labelOf(v, labels, list) === DASH;
  }
  return v === DASH;
};

/** `evidence-entry.ts:10-13`: an object entry is an evidence when it carries a `*_related` flag or `is_public_file`. */
const RELATED_FLAG = /_related(_flag)?$/;
const isEvidence = (entry: Readonly<Record<string, Json>>): boolean =>
  Object.hasOwn(entry, 'is_public_file') ||
  Object.keys(entry).some((k) => RELATED_FLAG.test(k));

/** `evidence-entry.ts:15`. */
const filled = (v: Json): boolean => v !== null && v !== undefined && v !== '';

/**
 * `evidence-entry.ts:17-31`: the entry as `entryText` reads it
 * (`review.mapper.ts:440`). The flags go, `description` is renamed, and a
 * private file with no link gains `access`, so a `{ value, is_public_file }`
 * entry is a lone `value` or not exactly as the page decides.
 */
const evidenceEntry = (
  entry: Readonly<Record<string, Json>>,
): Readonly<Record<string, Json>> => {
  if (!isEvidence(entry)) return entry;
  const isPrivate = entry['is_public_file'] === false;
  const linkKey = filled(entry['link'])
    ? 'link'
    : filled(entry['file_url'])
      ? 'file_url'
      : null;
  const repeated =
    linkKey === 'link' &&
    filled(entry['file_url']) &&
    String(entry['file_url']).trim() === String(entry['link']).trim();
  const out: Record<string, Json> = {};
  for (const [k, v] of Object.entries(entry)) {
    if (
      RELATED_FLAG.test(k) ||
      k === 'is_public_file' ||
      (repeated && k === 'file_url')
    ) {
      continue;
    }
    if (k === 'description') out['where_to_find_it'] = v;
    else
      out[k] = isPrivate && k === linkKey ? `${String(v)}\u00a0(Private)` : v;
  }
  if (isPrivate && !linkKey) out['access'] = 'Private';
  return out;
};

/** `review.mapper.ts:424`: the subfield that repeats `value` for the directory (Lead contact person). */
const ECHOES_VALUE: ReadonlySet<string> = new Set(['directory_user']);

/**
 * `review.mapper.ts:425-428`: an entry made of a non-empty `value` and nothing
 * else but `directory_user` or empty subfields reads as that `value`; any other
 * entry is `undefined` here (it reads "Label: text · Label: text").
 */
const valueOnly = (entry: Readonly<Record<string, Json>>): Json =>
  Object.hasOwn(entry, 'value') &&
  !isEmpty(entry['value']) &&
  Object.keys(entry).every(
    (k) => k === 'value' || ECHOES_VALUE.has(k) || isEmpty(entry[k]),
  )
    ? entry['value']
    : undefined;

/**
 * `entryText(raw, labels, lists) === '—'` for an object entry
 * (`review.mapper.ts:434-447`): only a lone `value` (`valueOnly`, after
 * `evidenceEntry`) is printed by `scalarText` (`:442`), and its id is labelled
 * only when `lists` names `value` (the own list does, `:463`). Every other
 * entry reads "Label: text" joined with ' · ' (`:443-446`), or `''` when
 * nothing is left: never the dash.
 */
const entryReadsAsDash = (
  raw: Readonly<Record<string, Json>>,
  labels: ViewLabels | null,
  lists: Readonly<Record<string, string>>,
): boolean => {
  const single = valueOnly(evidenceEntry(raw));
  return (
    single !== undefined &&
    scalarReadsAsDash(
      single,
      labels,
      lists['value'],
      Object.hasOwn(lists, 'value'),
    )
  );
};

/**
 * The page's `formatValue(field) === '—'` (`review.mapper.ts:467-483`), branch
 * by branch, with the field's own list and subfield lists (`listsOf`):
 * - an empty value (`:473`);
 * - a list (`:474-480`) that, once blank entries are dropped (`:475`), has no
 *   item (`:476`), or exactly one item that reads that way: a non-object one
 *   through `scalarText` with the own list (`:478`: `[null]`, `['']`, `[[]]`,
 *   `['—']`, `[<id labelled —>]`), an object one through `entryText` (`:479`:
 *   `[{ value: '—' }]`). Two or more items are joined with `, ` or a newline,
 *   never the lone dash (`[null, null]` reads "—, —", `[[null]]` reads "[null]");
 * - an object (`:481`): `entryText`, so `{ value: '—' }` reads as the dash and
 *   any other entry does not;
 * - any other value (`:482`): `scalarText` with the own list, so a literal `—`
 *   or an id labelled `—` reads that way, a whitespace string, `0` and `false`
 *   do not.
 * The caller tests `notApplicable` first (`:470`).
 */
const readsAsDash = (
  field: Pick<RoundViewField, 'value' | 'labels' | 'subfieldLists'>,
): boolean => {
  const { value, labels } = field;
  const { own, lists } = listsOf(field);
  if (isEmpty(value)) return true;
  if (Array.isArray(value)) {
    const items = value.filter((item) => !isBlankEntry(item));
    if (items.length === 0) return true;
    if (items.length > 1) return false;
    const item: Json = items[0];
    return isObject(item)
      ? entryReadsAsDash(item, labels, lists)
      : scalarReadsAsDash(item, labels, own, labels !== null);
  }
  return isObject(value)
    ? entryReadsAsDash(value, labels, lists)
    : scalarReadsAsDash(value, labels, own, labels !== null);
};

/** The key of the ToC's one Yes/No (`field-state.ts:227`). */
const PLANNED_RESULT_KEY = 'toc.planned_result';

/**
 * `field-state.ts:233-236`: the ToC questions each answer drops. `Yes` drops the
 * No-branch ones, `No` drops the entries.
 */
const HIDDEN_ON: Readonly<Record<'yes' | 'no', readonly string[]>> = {
  yes: ['toc.program_invested_financial_resources', 'toc.narrative'],
  no: ['toc.entries'],
};

/** `field-state.ts:239-244`: the raw answer as `yes` / `no`; anything else is `null` (nothing is dropped). */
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
 * Rule 1 (`field-state.ts:217-218`): a field no hiding rule may take off the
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
 * - Rule 2 (sections other than the ToC; `review.mapper.ts:529-530`,
 *   `:1491-1492`): `required === false` (`undefined` counts as required) and
 *   (`notApplicable` or the value reads as `—`) is not drawn.
 * - Rule 3 (the ToC section only; `field-state.ts:252-253`, `review.mapper.ts:1485-1490`):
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
            (field.notApplicable || readsAsDash(field)));
      if (!hidden) keys.push(field.key);
    }
  }
  return keys;
}
