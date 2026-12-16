// @akili-spec assessment/step-1-assessment
// @akili-spec admin/acts-as-reviewer
// @akili-spec changes/review-evidence-per-entry
import {
  AI_LEVEL_FIELDS,
  reportedLevelFrom,
} from '../ai-suggestions/ai-config.js';
import {
  applicableFields,
  type CatalogField,
  type FieldCatalog,
} from '../admin-config/field-config/field-config-catalog.js';
import {
  COMPLEMENTARY_KEY,
  complementaryElementsOf,
  type EntryElement,
} from './complementary-elements.js';
import type { ConfigItem } from '../admin-config/field-config/field-config-diff.js';
import { isVisible } from '../admin-config/field-config/visible-when.js';
import type { CommentState } from '../database/drizzle/schema/assessment-comments.js';
import type {
  EscalationThreadRow,
  RoundOneThreadRow,
} from './assessment.store.js';
import {
  effectiveGreen,
  isActionable,
  type LeadScope,
  isCarriedGreen,
  isDecidable,
  isDecisionRequired,
  isPpuDecidable,
  isTpbDecidable,
  type DecisionChoice,
  type PpuChoice,
  type TpbChoice,
} from './round-two-rules.js';
import { RoleCode } from '../users/permissions.js';
import type { ClarificationView, SpResponseView } from './sp-view/sp-thread.js';

// The assessment view, pure (design 7.4, FR-8, FR-9, OQ-7 default): the
// sections and fields of a result in catalog order, shaped by the effective
// configuration and the snapshot. No store, no HTTP error, no clock. A Hidden
// field is dropped here, so the service never hands a hidden value to the
// controller (FR-9 *BUT*: absent from the response, not hidden by the client).

/** The virtual section of the Theory of Change group (OQ-7). */
export const TOC_SECTION_KEY = 'theory_of_change';
export const TOC_SECTION_LABEL = 'Theory of Change';

/** The ToC group: every `toc.*` field plus `contributors.science_programs` (OQ-7). */
export const isTocField = (key: string): boolean =>
  key.startsWith('toc.') || key === 'contributors.science_programs';

/** How a field is shown: value only, or value with mark and comment action. */
export type FieldMode = 'view' | 'assessed';

/**
 * Who wrote a comment, as a reviewer or an Admin reads it: the nickname only
 * (FR-11). `admin: true` when a QA Admin wrote it acting as a reviewer role
 * (admin/acts-as-reviewer R4); absent otherwise. The program view never
 * carries an author at all.
 */
export interface ReviewerAuthor {
  id: number;
  nickname: string | null;
  admin?: true;
}

/** The author of a comment or an end, with the Admin mark only when it applies. */
export function reviewerAuthor(
  id: number,
  nickname: string | null,
  asAdmin: boolean,
): ReviewerAuthor {
  return asAdmin ? { id, nickname, admin: true } : { id, nickname };
}

/** A comment as the view carries it (the author by nickname only, FR-11). */
export interface ViewComment {
  id: number;
  fieldKey: string;
  author: ReviewerAuthor;
  body: string;
  state: CommentState;
  stepPosition: number;
  round: number;
  /** The field's value, and its labels when present, as the snapshot held it at writing (DD-8). */
  valueCopy: { value: unknown; labels?: unknown };
  valueTruncated: boolean;
  createdAt: string;
  withdrawnAt: string | null;
}

/**
 * `{ control list: { option id: label | null } }`, the shape Reporting sends
 * (FR-20). A field carries only the lists its catalog row names; `null` is an
 * id with no row, shown as the id.
 */
export type ViewLabels = Record<string, Record<string, string | null>>;

/**
 * The snapshot labels of the lists one field names, and only those; `null` when
 * the snapshot has none for it (the ids are shown then). The view and the value
 * copy of a comment (DD-8) share this one rule.
 */
export function labelsForField(
  held: Readonly<ViewLabels> | undefined,
  controlLists: readonly string[],
): ViewLabels | null {
  if (held === undefined) return null;
  const own: ViewLabels = {};
  for (const list of controlLists) {
    if (Object.hasOwn(held, list)) own[list] = held[list]!;
  }
  return Object.keys(own).length === 0 ? null : own;
}

/**
 * FR-7 (DD-5): what one read of Reporting gave for a field: its raw current
 * value and, when Reporting sent labels for the field's lists, those labels
 * cut with the same rule as the field's own (`labelsForField`).
 */
export interface ReportingNow {
  value: unknown;
  labels?: ViewLabels;
}

/** Joins the values and labels of one Reporting read per field, cutting the labels to each field's control lists. */
export function reportingNowOf(
  values: ReadonlyMap<string, unknown>,
  held: Readonly<ViewLabels> | undefined,
  listsOf: (fieldKey: string) => readonly string[],
): ReadonlyMap<string, ReportingNow> {
  return new Map(
    [...values].map(([key, value]) => {
      const labels = labelsForField(held, listsOf(key));
      return [key, labels === null ? { value } : { value, labels }];
    }),
  );
}

/**
 * F-064: what the previous load held for a field, the snapshot its round-2
 * `changed_fields` were computed against. `notApplicable` = that snapshot had
 * no key for the field (`value` is `null` then).
 */
export interface PreviousValue {
  value: unknown;
  labels: ViewLabels | null;
  notApplicable: boolean;
}

/**
 * F-064: the earlier snapshot's value of each key, its labels cut to the
 * field's own control lists with the same rule as the view (`labelsForField`).
 * Pure: the caller reads the snapshot and names the keys (the changed ones).
 */
export function previousValuesOf(
  earlier: {
    values: Readonly<Record<string, unknown>>;
    labels?: Readonly<ViewLabels>;
  },
  keys: readonly string[],
  listsOf: (fieldKey: string) => readonly string[],
): ReadonlyMap<string, PreviousValue> {
  return new Map(
    keys.map((key) => {
      const present = Object.hasOwn(earlier.values, key);
      return [
        key,
        {
          value: present ? earlier.values[key] : null,
          // No value, nothing to label (the view's own rule).
          labels: present ? labelsForField(earlier.labels, listsOf(key)) : null,
          notApplicable: !present,
        },
      ];
    }),
  );
}

export interface ViewField {
  key: string;
  label: string;
  /** Reporting's help text for the field tooltip; absent when the catalog row has none. */
  description?: string;
  type: string;
  /**
   * Subfield key -> the control list in `labels` its ids belong to (e.g.
   * `actor_type` -> `actor_types`); absent when no subfield names a list.
   */
  subfieldLists?: Record<string, string>;
  mode: FieldMode;
  /** `isCore` of an Assessed field; never set on a View only one. */
  core: boolean;
  value: unknown;
  /** The labels of the lists the field names, or null when the snapshot has none for it (ids are shown then). */
  labels: ViewLabels | null;
  /** The green mark. Always false on a View only field. */
  validated: boolean;
  comments: ViewComment[];
  /** The catalog has the field and the snapshot has no key for it (FR-8 "Not applicable"). */
  notApplicable: boolean;
  /**
   * F-033: Reporting requires the field for this result: `required`, or a
   * `required_when` that holds on the values (one the values cannot judge
   * reads as required). The page hides an empty field that is not required.
   * Absent under `other` (no catalog row).
   */
  required?: boolean;
  /**
   * Only on the AI level fields (IRL, IUL): the PRMS level number (0-9) of the
   * snapshot, or null when it has none. `value` is an option id, not the level.
   */
  reportedLevel?: number | null;
  /**
   * Only on the complementary field, when its entries pair with the bundle
   * field of the snapshot (review-evidence-per-entry): same length and order as
   * `value`. Absent whenever the pairing cannot be trusted.
   */
  entryElements?: EntryElement[];
}

export interface ViewSection {
  key: string;
  label: string;
  fields: ViewField[];
}

export interface AssessmentViewInput {
  catalog: FieldCatalog;
  resultType: string;
  /** The effective items of the result type; a field with no item reads Hidden (glossary). */
  config: readonly ConfigItem[];
  values: Readonly<Record<string, unknown>>;
  /** As the snapshot holds them: by control list, for every field of the result. */
  labels: Readonly<ViewLabels> | undefined;
  /** `field key -> validated`. */
  validated: ReadonlyMap<string, boolean>;
  /** In the order they should appear on a field. */
  comments: readonly ViewComment[];
}

export interface AssessmentView {
  sections: ViewSection[];
  /** Snapshot keys missing from the catalog, read only (FR-8). */
  other: ViewField[];
}

/**
 * F-033: Reporting requires the field for this result. A `conditional` field
 * is required when its `required_when` holds (`isVisible`, which fails open:
 * a condition the values cannot judge, or an unknown shape, reads as required).
 */
function isRequired(
  field: CatalogField,
  resultType: string,
  values: Readonly<Record<string, unknown>>,
): boolean {
  if (field.requirement === 'required') return true;
  if (field.requirement === 'optional') return false;
  return (
    field.requiredWhen === undefined ||
    isVisible(field.requiredWhen, resultType, values)
  );
}

/** The mode a configured field is shown in; `null` when it is not returned at all. */
function modeOf(item: ConfigItem | undefined, toc: boolean): FieldMode | null {
  const visibility = item?.visibility ?? 'hidden';
  if (visibility === 'assessed') return 'assessed';
  if (visibility === 'view_only') return 'view';
  // OQ-7: the ToC group is always returned, Hidden shows as View only.
  return toc ? 'view' : null;
}

/**
 * The view of one membership. Sections follow the catalog order and keep the
 * fields that apply to the result type; the ToC group leaves them and forms
 * one virtual section just before the section that holds its first field.
 */
export function buildAssessmentView(
  input: AssessmentViewInput,
): AssessmentView {
  const { catalog, resultType, values } = input;
  const items = new Map(
    input.config
      .filter((item) => item.resultTypeKey === resultType)
      .map((item) => [item.fieldKey, item]),
  );
  const commentsOf = new Map<string, ViewComment[]>();
  for (const comment of input.comments) {
    const list = commentsOf.get(comment.fieldKey) ?? [];
    list.push(comment);
    commentsOf.set(comment.fieldKey, list);
  }

  const labelsOf = (controlLists: readonly string[]): ViewLabels | null =>
    labelsForField(input.labels, controlLists);

  const shape = (
    field: {
      key: string;
      label: string;
      description?: string;
      type: string;
      controlLists: readonly string[];
      subfieldLists?: Readonly<Record<string, string>>;
    },
    mode: FieldMode,
    core: boolean,
    required?: boolean,
    // Catalog fields only: the `other` fields (no catalog row) never pair (design 7, J-8).
    pairEntries = false,
  ): ViewField => {
    const present = Object.hasOwn(values, field.key);
    const assessed = mode === 'assessed';
    // @akili-spec changes/review-evidence-per-entry: read from the snapshot
    // values, never from the view's fields (a Hidden bundle still pairs).
    const entryElements =
      pairEntries && present && field.key === COMPLEMENTARY_KEY
        ? complementaryElementsOf(values, input.labels)
        : null;
    return {
      key: field.key,
      label: field.label,
      ...(field.description ? { description: field.description } : {}),
      type: field.type,
      mode,
      core: assessed && core,
      value: present ? values[field.key] : null,
      // No value, nothing to label: a field the snapshot lacks carries none.
      labels: present ? labelsOf(field.controlLists) : null,
      ...(field.subfieldLists
        ? { subfieldLists: { ...field.subfieldLists } }
        : {}),
      validated: assessed && input.validated.get(field.key) === true,
      comments: assessed ? [...(commentsOf.get(field.key) ?? [])] : [],
      notApplicable: !present,
      ...(required === undefined ? {} : { required }),
      ...(AI_LEVEL_FIELDS.includes(field.key)
        ? { reportedLevel: reportedLevelFrom(field.key, values) }
        : {}),
      ...(entryElements === null ? {} : { entryElements }),
    };
  };

  const fieldOf = (field: CatalogField): ViewField | null => {
    const item = items.get(field.key);
    const toc = isTocField(field.key);
    const mode = modeOf(item, toc);
    if (mode === null) return null;
    const core = item?.isCore === true;
    // F-015: Reporting's `visible_when` on the result's values (an Impact Area
    // component only under a Principal score). Not on the ToC group, always
    // returned (OQ-7), nor on a core field, which Finish needs reachable.
    const conditional = !toc && !(mode === 'assessed' && core);
    if (conditional && !isVisible(field.visibleWhen, resultType, values)) {
      return null;
    }
    return shape(
      field,
      mode,
      core,
      isRequired(field, resultType, values),
      true,
    );
  };

  const applicable = applicableFields(catalog, resultType);
  const toc = applicable.filter((f) => isTocField(f.key));
  const tocFields = toc.flatMap((f) => fieldOf(f) ?? []);
  const tocOwner = toc[0]?.section;

  const sections: ViewSection[] = [];
  for (const section of catalog.sections) {
    if (section.key === tocOwner && tocFields.length > 0) {
      sections.push({
        key: TOC_SECTION_KEY,
        label: TOC_SECTION_LABEL,
        fields: tocFields,
      });
    }
    const fields = applicable
      .filter((f) => f.section === section.key && !isTocField(f.key))
      .flatMap((f) => fieldOf(f) ?? []);
    if (fields.length > 0) {
      sections.push({ key: section.key, label: section.label, fields });
    }
  }

  // A key the catalog lacks is read only and unclassified unless the pinned
  // configuration names it: one it reads Hidden is dropped like any Hidden
  // field (FR-9 *BUT*), though Reporting no longer lists it. No catalog row, so
  // no control list: it carries no labels.
  const known = new Set(catalog.fields.map((f) => f.key));
  const other = Object.keys(values)
    .filter((key) => !known.has(key) && items.get(key)?.visibility !== 'hidden')
    .sort()
    .map((key) =>
      shape(
        { key, label: key, type: 'unknown', controlLists: [] },
        'view',
        false,
      ),
    );

  return { sections, other };
}

// ---- The round layer (escalation/round-2 T-6) ---------------------------------
// Added on top of `buildAssessmentView`, never inside it: the Science Program
// view builds from the same function and must not see these members (DD-8).
// Pure: the thread rows, the stored validations and the round-1 facts come in.

/** The Lead's current decision on a round-1 comment (FR-4). */
export interface ThreadDecision {
  decision: string;
  body: string | null;
  decidedAt: string;
}

/**
 * A round-1 comment as the Lead reads it (FR-4, design 6). The author by
 * nickname, the responder by name: never an email (the QA side shows names, the
 * assessor's `sp-responses` route adds the email, this view does not).
 */
export interface ThreadItem {
  commentId: number;
  author: ReviewerAuthor;
  createdAt: string;
  body: string;
  /** The value when the comment was written; the current value is the field's own `value`. */
  valueCopy: { value: unknown; labels?: unknown };
  valueTruncated: boolean;
  state: CommentState;
  /** The program's latest response, when there is one. */
  response?: SpResponseView;
  /** Every clarification request with its answer, oldest first. */
  clarifications: ClarificationView[];
  /** The reading role's decision (the Lead's, or the TPB's for a TPB), when one is set. */
  decision?: ThreadDecision;
  decidable: boolean;
  /** LRM-R-4: the comment is a required one (`disagreed`, `open`, `clarification_requested`) and decidable for the caller; false for an accepted one, a TPB, a PPU and a read-only view. */
  decisionRequired: boolean;
  choices: Array<DecisionChoice | TpbChoice | PpuChoice>;
  /** TPB and PPU views (P2-3916 FR-4): 1 for a round-1 comment, 2 for the Lead's own escalated one. */
  round?: number;
  /** TPB and PPU views (P2-3916 FR-4): the Lead's decision and its reason, the context of the escalation. */
  leadDecision?: ThreadDecision;
  /** PPU view only (P2-3917 FR-3): the TPB's decision and its justification. */
  tpbDecision?: ThreadDecision;
}

/** A thread line as `toThreadItems` reads it: the round-1 read, or the TPB's escalation read (DD-T5). */
export type ThreadRow = RoundOneThreadRow &
  Partial<
    Pick<
      EscalationThreadRow,
      | 'round'
      | 'leadDecision'
      | 'leadDecisionBody'
      | 'leadDecidedAt'
      | 'tpbDecision'
      | 'tpbDecisionBody'
      | 'tpbDecidedAt'
    >
  >;

/**
 * The Lead's own round-2 comment as the Lead reads it (T-16): the comment as
 * `comments[]` always carries it, plus the members a `thread[]` item has, so a
 * reload shows whether the Lead already escalated it. `decision` is `null`
 * when none is set. Only the Lead's own round-2 comments take these keys.
 */
export interface OwnViewComment extends ViewComment {
  decision: ThreadDecision | null;
  decidable: boolean;
  choices: DecisionChoice[];
}

/** A field with the round members (design 6). Round 1 carries neutral values. */
export interface RoundViewField extends Omit<ViewField, 'comments'> {
  /** The field's comments; the Lead's own round-2 ones (round 2, Lead) carry `decision`, `decidable` and `choices`. */
  comments: Array<ViewComment | OwnViewComment>;
  /** FR-5: the key is in the membership's `changed_fields`. */
  updated: boolean;
  /** FR-3: takes a write. Round 1: Assessed. Round 2: Assessed and core (every Assessed field for a Lead `all` scope, FR-11). */
  actionable: boolean;
  /**
   * @akili-spec changes/round-one-shared-assessment (FR-12, DD-8): nobody
   * reviewed the field in round 1 ("Not reviewed in round 1"). Read from the
   * keys KEPT at the round-1 end, only on a field the reader can act on.
   */
  notReviewedInRoundOne: boolean;
  /** FR-7, DD-4: the stored validation, else the carried green. Equals `validated` in round 1. */
  effectiveValidated: boolean;
  /** The green is the round-1 one, carried because nothing is stored. */
  carried: boolean;
  /** FR-4: the round-1 thread of an actionable field; empty in round 1. */
  thread: ThreadItem[];
  /** P2-3917 AC6: present only when the field's Reporting value was seen changed after the round-2 load ("Changed in Reporting Tool on <detectedAt>"). */
  changedInReporting?: {
    detectedAt: string;
    value?: unknown;
    labels?: ViewLabels;
  };
  /**
   * F-064: round 2, only on an `updated` field: the value the previous load
   * held. Absent when the earlier snapshot could not be read.
   */
  previous?: PreviousValue;
}

export interface RoundViewSection extends Omit<ViewSection, 'fields'> {
  fields: RoundViewField[];
}

export interface RoundView {
  sections: RoundViewSection[];
  other: RoundViewField[];
}

export interface RoundViewInput {
  /** The membership's round: 1 leaves the neutral values. */
  round: number;
  /** The caller's reviewer role at this round; `null` for ADMIN (reads, decides nothing). */
  role: string | null;
  /** `changed_fields` of the membership; `null` = none (a new membership, or round 1). */
  changedFields: readonly string[] | null;
  /** The assessment's own validation rows (`undefined` = no row, which is not `false`). */
  stored: ReadonlyMap<string, boolean>;
  /** Keys green in the previous membership's step-1 assessment. */
  roundOneGreens: ReadonlySet<string>;
  /** The thread read, ordered by field, comment, response (one statement). The TPB's carries `round` and the Lead's decision (DD-T5). */
  thread: readonly ThreadRow[];
  /**
   * P2-3916: the Lead's (step-3) stored validations, for a TPB. The TPB's
   * effective green is its own mark, else the step-3 effective green (the
   * Lead's mark, else the carried round-1 green). `undefined` for every other reader.
   */
  leadStored?: ReadonlyMap<string, boolean>;
  /** P2-3917: the TPB's (step-4) stored validations, for a PPU: its green sits under the PPU's own mark. */
  tpbStored?: ReadonlyMap<string, boolean>;
  /** P2-3917 AC6: field key -> ISO date its Reporting value was first seen changed (round 2, step 5 reached). */
  reportingChanges?: ReadonlyMap<string, string>;
  /** FR-7 (DD-5): field key -> the raw current Reporting value, present only where this request read it (PPU, step 5 pending). */
  reportingNow?: ReadonlyMap<string, ReportingNow>;
  /** The caller's user id: a comment is the Lead's own when it wrote it (T-16). */
  userId: number;
  /** The live decisions of the round-2 assessment by comment id, as `thread[]` shows them (T-16). */
  ownDecisions: ReadonlyMap<number, ThreadDecision>;
  /** The Lead's review has ended: an own comment takes no decision any more, whatever its state (T-16). */
  ended: boolean;
  /**
   * @akili-spec changes/round-one-shared-assessment (FR-11, DD-8): the Lead's
   * scope on this membership. Absent = `core`. A TPB or PPU read is always `core`.
   */
  leadScope?: LeadScope;
  /**
   * @akili-spec changes/round-one-shared-assessment (FR-12, S-5): the round-1
   * fields nobody reviewed, as KEPT on the previous membership (never recomputed).
   * Absent or empty = no tag.
   */
  roundOneUnreviewedKeys?: readonly string[];
  /**
   * F-064: field key -> the value the previous membership's snapshot held, for
   * the keys in `changed_fields`. Absent when that snapshot was not read.
   */
  previousValues?: ReadonlyMap<string, PreviousValue>;
  /** @akili-spec changes/lead-not-implemented-highlight (LNI-R-1, DD-6): the timeline has a PPU step, so a Lead may be offered `not_implemented`. Absent = no. */
  timelineHasPpuStep?: boolean;
}

/**
 * The items of the thread rows, by field key, in row order. The rows hold one line per response worth showing.
 * `ended` (T-17): the review is over, so no item is decidable and `choices` is empty; `decision` stays.
 * `escalatedOn` (T-17): the ids of the live comments carrying an `escalate` on a field. While ANOTHER
 * comment of the field is escalated, `agree_program` is not offered (the decide route's
 * `ASSESSMENT_FIELD_ESCALATED`); an item's own escalate does not count.
 */
export function toThreadItems(
  rows: readonly ThreadRow[],
  role: string | null,
  fieldOf: (key: string) => { visibility: string; isCore: boolean },
  ended = false,
  escalatedOn: (key: string) => ReadonlySet<number> = () => new Set(),
  /** FR-11: the Lead's scope; the TPB and the PPU branches stay core-only. */
  scope: LeadScope = 'core',
  /** LNI-R-1, DD-6: the timeline has a PPU step (the Lead's `not_implemented` is offered only then). */
  timelineHasPpuStep = false,
): Map<string, ThreadItem[]> {
  const byComment = new Map<number, ThreadRow[]>();
  for (const row of rows) {
    const list = byComment.get(row.commentId) ?? [];
    list.push(row);
    byComment.set(row.commentId, list);
  }
  const out = new Map<string, ThreadItem[]>();
  for (const lines of byComment.values()) {
    const head = lines[0]!;
    const answered = lines.filter((l) => l.responseId !== null);
    const latest = answered.reduce<ThreadRow | null>(
      (best, line) =>
        best === null || line.responseId! > best.responseId! ? line : best,
      null,
    );
    // T-17: once the review ended the decide route refuses every comment, so none reads decidable.
    const blocked = [...escalatedOn(head.fieldKey)].some(
      (id) => id !== head.commentId,
    );
    // P2-3916 (FR-3): a TPB decides the escalated items only; the Lead keeps its rules.
    const choices: Array<DecisionChoice | TpbChoice | PpuChoice> = ended
      ? []
      : role === RoleCode.PPU
        ? [
            ...isPpuDecidable(
              { state: head.state, deleted: false },
              fieldOf(head.fieldKey),
              role,
            ),
          ]
        : role === RoleCode.TPB
        ? [
            ...isTpbDecidable(
              { state: head.state, deleted: false },
              fieldOf(head.fieldKey),
              role,
            ),
          ]
        : [
            ...isDecidable(
              { origin: 'round_one', state: head.state, deleted: false },
              fieldOf(head.fieldKey),
              role,
              scope,
              timelineHasPpuStep,
            ),
          ].filter((choice) => !(blocked && choice === 'agree_program'));
    const item: ThreadItem = {
      commentId: head.commentId,
      author: reviewerAuthor(
        head.authorId,
        head.authorNickname,
        head.authorAsAdmin,
      ),
      createdAt: head.createdAt.toISOString(),
      body: head.body,
      valueCopy: head.valueCopy,
      valueTruncated: head.valueTruncated,
      state: head.state,
      ...(latest === null
        ? {}
        : {
            response: {
              id: latest.responseId!,
              kind: latest.responseKind!,
              body: latest.responseBody,
              respondedBy: { name: latest.responderName! },
              respondedAt: latest.respondedAt!.toISOString(),
            },
          }),
      clarifications: answered
        .filter((l) => l.responseKind === 'request_clarification')
        .map((l) => ({
          requestId: l.responseId!,
          question: l.responseBody ?? '',
          requestedAt: l.respondedAt!.toISOString(),
          answer:
            l.answerBody === null
              ? null
              : {
                  body: l.answerBody,
                  answeredAt: l.answeredAt!.toISOString(),
                },
        })),
      ...(head.decision === null
        ? {}
        : {
            decision: {
              decision: head.decision,
              body: head.decisionBody,
              decidedAt: head.decidedAt!.toISOString(),
            },
          }),
      decidable: choices.length > 0,
      // @akili-spec changes/lead-review-mg-feedback (LRM-R-4): only a Lead choice list can make it true, never a TPB's or PPU's.
      decisionRequired:
        choices.length > 0 &&
        role !== RoleCode.TPB &&
        role !== RoleCode.PPU &&
        isDecisionRequired(head.state),
      choices,
      // TPB read only (DD-T5): the comment's round and the Lead's decision as context.
      ...(head.round === undefined ? {} : { round: head.round }),
      ...(head.leadDecision === undefined || head.leadDecision === null
        ? {}
        : {
            leadDecision: {
              decision: head.leadDecision,
              body: head.leadDecisionBody ?? null,
              decidedAt: head.leadDecidedAt!.toISOString(),
            },
          }),
      // PPU read only (DD-P7): the TPB's decision and its justification.
      ...(role !== RoleCode.PPU ||
      head.tpbDecision === undefined ||
      head.tpbDecision === null
        ? {}
        : {
            tpbDecision: {
              decision: head.tpbDecision,
              body: head.tpbDecisionBody ?? null,
              decidedAt: head.tpbDecidedAt!.toISOString(),
            },
          }),
    };
    const list = out.get(head.fieldKey) ?? [];
    list.push(item);
    out.set(head.fieldKey, list);
  }
  return out;
}

/**
 * FR-3, FR-4, FR-5, FR-7 (design 6, 7): the round members of every field. Round
 * 1 is neutral: `updated` false, `actionable` = Assessed, `effectiveValidated` =
 * the stored mark, no carry, no thread. Round 2: the thread and the carried
 * green are for actionable (core) fields; `updated` is for any field.
 */
export function annotateForRound(
  view: AssessmentView,
  input: RoundViewInput,
): RoundView {
  const roundTwo = input.round !== 1;
  // FR-11 (DD-8): the TPB and the PPU keep the core-only rule whatever the membership's scope.
  const scope: LeadScope =
    input.role === RoleCode.TPB || input.role === RoleCode.PPU
      ? 'core'
      : (input.leadScope ?? 'core');
  // FR-12: the tag is the Lead's; the TPB and the PPU never read it.
  const unreviewed = new Set(
    input.role === RoleCode.TPB || input.role === RoleCode.PPU
      ? []
      : (input.roundOneUnreviewedKeys ?? []),
  );
  const changed = new Set(input.changedFields ?? []);
  // The carried-green fact reads round-1 comments only: the TPB's read also holds the Lead's own (round 2).
  const commented = new Set(
    input.thread
      .filter((row) => row.round === undefined || row.round === 1)
      .map((row) => row.fieldKey),
  );
  const fieldsByKey = new Map<string, ViewField>();
  for (const section of view.sections) {
    for (const field of section.fields) fieldsByKey.set(field.key, field);
  }
  const configured = (key: string) => {
    const field = fieldsByKey.get(key);
    return {
      visibility: field?.mode === 'assessed' ? 'assessed' : 'view_only',
      isCore: field?.core === true,
    };
  };
  // T-17: per field, the live comments carrying an `escalate`: the round-1 ones of the thread (the read holds live rows only) and the Lead's own round-2 ones.
  const escalators = new Map<string, Set<number>>();
  const addEscalator = (key: string, id: number) =>
    escalators.set(key, (escalators.get(key) ?? new Set<number>()).add(id));
  for (const row of input.thread) {
    // LNI-R-1 (C-3): a live `not_implemented` highlights the field like an escalate, so `agree_program` is hidden beside it.
    if (row.decision === 'escalate' || row.decision === 'not_implemented') {
      addEscalator(row.fieldKey, row.commentId);
    }
  }
  for (const [key, field] of fieldsByKey) {
    for (const comment of field.comments) {
      const own = input.ownDecisions.get(comment.id)?.decision;
      if (own === 'escalate' || own === 'not_implemented') {
        addEscalator(key, comment.id);
      }
    }
  }
  const threads = roundTwo
    ? toThreadItems(
        input.thread,
        input.role,
        configured,
        input.ended,
        (key) => escalators.get(key) ?? new Set<number>(),
        scope,
        input.timelineHasPpuStep === true,
      )
    : new Map<string, ThreadItem[]>();

  // T-16: round 2, Lead only: the Lead's own round-2 comment takes the decision members.
  const withOwn = (field: ViewField): Array<ViewComment | OwnViewComment> =>
    field.comments.map((comment) => {
      if (
        !roundTwo ||
        input.role !== RoleCode.LEAD_ASSESSOR ||
        comment.author.id !== input.userId ||
        comment.round !== input.round
      ) {
        return comment;
      }
      const choices = input.ended
        ? []
        : [
            ...isDecidable(
              {
                origin: 'lead_round_two',
                state: comment.state,
                deleted: false,
              },
              configured(field.key),
              input.role,
              scope,
              input.timelineHasPpuStep === true,
            ),
          ];
      return {
        ...comment,
        decision: input.ownDecisions.get(comment.id) ?? null,
        decidable: choices.length > 0,
        choices,
      };
    });

  const annotate = (field: ViewField): RoundViewField => {
    const assessed = field.mode === 'assessed';
    const actionable = roundTwo
      ? isActionable(configured(field.key), scope)
      : assessed;
    const updated = changed.has(field.key);
    // The tag of a field Reporting changed (FR-6, FR-7); the value is absent unless this request read it.
    const changedAt = input.reportingChanges?.get(field.key);
    const tag =
      changedAt === undefined
        ? {}
        : {
            changedInReporting: {
              detectedAt: changedAt,
              // @akili-spec bugfix/round-2-review-labels (FR-7): absent unless this request read it.
              ...input.reportingNow?.get(field.key),
            },
          };
    // F-064: only a round-2 field marked updated carries the previous value.
    const before =
      roundTwo && updated ? input.previousValues?.get(field.key) : undefined;
    const withBefore = before === undefined ? {} : { previous: before };
    if (!roundTwo || !actionable) {
      return {
        ...field,
        comments: withOwn(field),
        updated,
        actionable,
        notReviewedInRoundOne: false,
        effectiveValidated: field.validated,
        carried: false,
        thread: [],
        // reopen-step-one FR-6: a round-1 view carries it; round 2 keeps the tag on actionable fields only.
        ...(roundTwo ? {} : tag),
        ...withBefore,
      };
    }
    const facts = {
      green: input.roundOneGreens.has(field.key),
      commented: commented.has(field.key),
      changed: updated,
    };
    const stored = input.stored.get(field.key);
    // P2-3916: for a TPB the step-3 effective green sits under its own mark.
    // P2-3917: for a PPU the step-4 mark sits under its own, then the step-3 one.
    const below =
      input.leadStored === undefined
        ? stored
        : (stored ??
          input.tpbStored?.get(field.key) ??
          input.leadStored.get(field.key));
    return {
      ...field,
      comments: withOwn(field),
      updated,
      actionable,
      // FR-12: only a field the reader can act on carries the tag (here `actionable` already holds).
      notReviewedInRoundOne: unreviewed.has(field.key),
      effectiveValidated: effectiveGreen(below, facts),
      carried: isCarriedGreen(below, facts),
      thread: threads.get(field.key) ?? [],
      ...tag,
      ...withBefore,
    };
  };

  return {
    sections: view.sections.map((section) => ({
      ...section,
      fields: section.fields.map(annotate),
    })),
    other: view.other.map(annotate),
  };
}
