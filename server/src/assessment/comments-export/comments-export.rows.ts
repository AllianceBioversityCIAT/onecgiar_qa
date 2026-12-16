// F-061: the rows of the timeline comments export (Admin, .xlsx). Pure: the
// worklist row of a result and the comment records of its memberships become
// one sheet row per comment, or one row with the comment columns empty when the
// result has none that match. Nicknames only: no email of anyone, ever.
import type { CommentState } from '../../database/drizzle/schema/assessment-comments.js';
import type { CommentDecisionKind } from '../../database/drizzle/schema/comment-decisions.js';
import type { SpResponseKind } from '../../database/drizzle/schema/sp-comment-responses.js';
import { nowInRome } from '../../admin-config/rome-date.js';
import { QA_STATUS_LABELS } from '../qa-status.js';
import { RESPONSE_LABELS } from '../sp-view/sp-csv.js';
import type { WorklistRow } from '../worklist.service.js';

/** The columns of the sheet, in order (design F-061 § contract). */
export const EXPORT_HEADER = [
  'Result code',
  'Title',
  'Timeline',
  'Round',
  'Science program code',
  'Science program',
  'Result type',
  'QA status',
  'Assessed by',
  'Section',
  'Field',
  'Field validation',
  'Step',
  'Comment',
  'Comment by',
  'As Admin',
  'Comment date',
  'Comment state',
  'Program response',
  'Program response text',
  'Responded by',
  'Responded at',
  'Clarification answer',
  'Lead assessor decision',
  'Lead assessor comment',
  'Highlight',
  'TPB decision',
  'TPB comment',
  'PPU',
] as const;

/** Excel refuses a cell longer than this; a longer text is cut and marked. */
export const MAX_CELL_LENGTH = 32_767;

/** What a sheet cell holds: text, a number, or nothing. Never a formula. */
export type ExportCell = string | number | null;

/** One comment of a membership with everything that happened after it (one statement per page, `comments-export.store.ts`). */
export interface CommentExportRecord {
  commentId: number;
  membershipId: number;
  fieldKey: string;
  stepPosition: number;
  body: string;
  state: CommentState;
  authorNickname: string | null;
  authorAsAdmin: boolean;
  createdAt: Date;
  /** Withdrawn by its author: only with `includeDeleted`. */
  withdrawn: boolean;
  /** Soft-deleted by a Lead (round 2): only with `includeDeleted`. */
  deleted: boolean;
  /** `assessment_field_validations.validated` of the comment's assessment and field; `null` when the field was never set. */
  validated: boolean | null;
  /** The program's latest response. */
  responseKind: SpResponseKind | null;
  responseBody: string | null;
  responderName: string | null;
  respondedAt: Date | null;
  /** The assessor's latest answer to a clarification request. */
  clarificationAnswer: string | null;
  leadDecision: CommentDecisionKind | null;
  leadBody: string | null;
  tpbDecision: CommentDecisionKind | null;
  tpbBody: string | null;
  ppuDecision: CommentDecisionKind | null;
}

/** What the rows need besides the records: labels of the catalog and of the timeline. */
export interface ExportContext {
  timelineName: string;
  /** Step position -> step name of the timeline. */
  stepNames: ReadonlyMap<number, string>;
  /** Field key -> its label, its section's label and its catalog order. */
  fields: ReadonlyMap<
    string,
    { label: string; section: string; order: number }
  >;
}

export const COMMENT_STATE_LABELS: Readonly<Record<CommentState, string>> = {
  open: 'Open',
  withdrawn: 'Withdrawn',
  clarification_requested: 'Clarification requested',
  accepted: 'Accepted',
  accepted_with_comment: 'Accepted with comment',
  disagreed: 'Disagreed',
  escalated: 'Escalated',
  tpb_sided_program: 'TPB sided with the program',
  tpb_sided_assessor: 'TPB sided with the assessor',
  done: 'Done',
  lead_sided_program: 'Lead sided with the program',
  not_implemented: 'Not implemented',
};

/** The same words the review page shows once a decision is taken (`review.mapper.ts` DECISION_LABELS). */
export const DECISION_LABELS: Readonly<Record<CommentDecisionKind, string>> = {
  agree_program: 'Agreed with the program',
  escalate: 'Escalated to TPB',
  tpb_agree_program: 'Agreed with the program',
  tpb_agree_assessor: 'Agreed with the assessor',
  ppu_done: 'Done',
  not_implemented: 'Not implemented (to PPU)',
};

/** LNI-R-9: the Highlight column, keyed by the Lead decision that sets it; any other decision leaves it empty. */
const HIGHLIGHT_LABELS: Readonly<Partial<Record<string, string>>> = {
  escalate: 'Escalated to TPB',
  not_implemented: 'Not implemented (PPU)',
};

/** No nickname set: a dash, never the email or the name. */
const NO_NICKNAME = '—';

/** A text cell within Excel's limit, never cut between the two halves of an emoji. */
export function textCell(value: string | null | undefined): string {
  const text = value ?? '';
  if (text.length <= MAX_CELL_LENGTH) return text;
  let end = MAX_CELL_LENGTH - 1;
  // The last kept code unit is a high surrogate: its low half is cut off, drop it too.
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end--;
  return `${text.slice(0, end)}…`;
}

/** `YYYY-MM-DD HH:mm` on the Rome clock (the one QA zone), or empty. */
export function romeMinute(value: Date | null): string {
  return value === null ? '' : nowInRome(value).replace('T', ' ');
}

const FIELD_VALIDATION = (validated: boolean | null): string =>
  validated === null ? '—' : validated ? 'Green' : 'Grey';

/** The rows of one result: one per comment, or one with the comment columns empty. */
export function rowsFor(
  row: WorklistRow,
  comments: readonly CommentExportRecord[],
  context: ExportContext,
): ExportCell[][] {
  const result: ExportCell[] = [
    row.resultCode,
    textCell(row.title),
    textCell(context.timelineName),
    row.round,
    row.program.code,
    textCell(row.program.name),
    textCell(row.resultType.label),
    row.status === null ? '' : QA_STATUS_LABELS[row.status],
    row.assessedBy
      .map(
        (a) =>
          `${a.nickname ?? NO_NICKNAME}${a.admin === true ? ' (Admin)' : ''}`,
      )
      .join(', '),
  ];
  if (comments.length === 0) {
    return [
      [
        ...result,
        ...Array<ExportCell>(EXPORT_HEADER.length - result.length).fill(''),
      ],
    ];
  }
  const fieldOf = (key: string) => context.fields.get(key);
  const ordered = [...comments].sort(
    (a, b) =>
      a.stepPosition - b.stepPosition ||
      (fieldOf(a.fieldKey)?.order ?? Number.MAX_SAFE_INTEGER) -
        (fieldOf(b.fieldKey)?.order ?? Number.MAX_SAFE_INTEGER) ||
      a.fieldKey.localeCompare(b.fieldKey) ||
      a.createdAt.getTime() - b.createdAt.getTime() ||
      a.commentId - b.commentId,
  );
  return ordered.map((c) => {
    const field = fieldOf(c.fieldKey);
    const stepName = context.stepNames.get(c.stepPosition);
    return [
      ...result,
      textCell(field?.section ?? ''),
      textCell(field?.label ?? c.fieldKey),
      FIELD_VALIDATION(c.validated),
      stepName === undefined
        ? String(c.stepPosition)
        : `${c.stepPosition} · ${stepName}`,
      textCell(c.body),
      c.authorNickname ?? NO_NICKNAME,
      c.authorAsAdmin ? 'Yes' : '',
      romeMinute(c.createdAt),
      c.deleted ? 'Deleted' : COMMENT_STATE_LABELS[c.state],
      c.responseKind === null ? '' : RESPONSE_LABELS[c.responseKind],
      textCell(c.responseBody),
      textCell(c.responderName),
      romeMinute(c.respondedAt),
      textCell(c.clarificationAnswer),
      c.leadDecision === null ? '' : DECISION_LABELS[c.leadDecision],
      textCell(c.leadBody),
      HIGHLIGHT_LABELS[c.leadDecision ?? ''] ?? '',
      c.tpbDecision === null ? '' : DECISION_LABELS[c.tpbDecision],
      textCell(c.tpbBody),
      c.ppuDecision === 'ppu_done' ? 'Done' : '',
    ];
  });
}

/** `qa-comments-timeline-<id>-<YYYY-MM-DD>.xlsx`: an integer and a date, so the name needs no escaping. */
export const commentsExportFileName = (
  timelineId: number,
  day: string,
): string => `qa-comments-timeline-${Math.trunc(timelineId)}-${day}.xlsx`;
