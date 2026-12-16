// SVF-R-7/8: the rows of the program comments export (.xlsx). Pure. Every round
// of the result is in the file (Santi, 2026-12-16): each comment says the ROLE
// that wrote it (from its step's audience), never the person. The record has no
// author field, so no assessor value can reach a cell. Every cell is a plain
// value (the writer never writes a formula).
import type { StepAudience } from '../../database/drizzle/schema/timeline-steps.js';
import {
  COMMENT_STATE_LABELS,
  DECISION_LABELS,
  romeMinute,
  textCell,
  type ExportCell,
  type ExportContext,
} from '../comments-export/comments-export.rows.js';
import { QA_STATUS_LABELS } from '../qa-status.js';
import { RESPONSE_LABELS } from './sp-csv.js';
import { programSideState } from './sp-state.js';
import type { SpResultRow } from './sp-view.service.js';
import type { SpExportCommentRecord } from './sp-view.store.js';

/** The columns of the sheet, in order. */
export const SP_EXPORT_HEADER = [
  'Result code',
  'Title',
  'Result type',
  'QA status',
  'Round',
  'Role',
  'Section',
  'Field',
  'Comment',
  'Comment date',
  'Comment state',
  'Program response',
  'Program response text',
  'Responded by',
  'Responded at',
  'Clarification answer',
  'Lead assessor decision',
  'Lead assessor comment',
  'TPB decision',
  'TPB comment',
] as const;

/** The role a step's comment is shown with: a role, never a person. */
export const ROLE_LABELS: Readonly<Record<StepAudience, string>> = {
  assessors: 'Assessor',
  programs: 'Science Program',
  lead_assessors: 'Lead assessor',
  tpb: 'TPB',
  ppu: 'PPU',
};

const RESULT_COLUMNS = 4;
const LAST = Number.MAX_SAFE_INTEGER;

/** "QA Admin" when an admin wrote it acting as the role; the step's role otherwise. */
export function roleOf(
  comment: Pick<SpExportCommentRecord, 'stepPosition' | 'actedAsAdmin'>,
  audiences: ReadonlyMap<number, StepAudience>,
): string {
  if (comment.actedAsAdmin) return 'QA Admin';
  const audience = audiences.get(comment.stepPosition);
  return audience === undefined ? '' : ROLE_LABELS[audience];
}

/** The rows of one result: one per comment of any round, or one with the comment cells empty. */
export function spExportRows(
  row: SpResultRow,
  comments: readonly SpExportCommentRecord[],
  fields: ExportContext['fields'],
  audiences: ReadonlyMap<number, StepAudience>,
): ExportCell[][] {
  const result: ExportCell[] = [
    row.resultCode,
    textCell(row.title),
    textCell(row.resultType.label),
    row.status === null ? '' : QA_STATUS_LABELS[row.status],
  ];
  if (comments.length === 0) {
    return [
      [
        ...result,
        ...Array<ExportCell>(SP_EXPORT_HEADER.length - RESULT_COLUMNS).fill(''),
      ],
    ];
  }
  const orderOf = (key: string) => fields.get(key)?.order ?? LAST;
  return [...comments]
    .sort(
      (x, y) =>
        x.round - y.round ||
        x.stepPosition - y.stepPosition ||
        orderOf(x.fieldKey) - orderOf(y.fieldKey) ||
        x.fieldKey.localeCompare(y.fieldKey) ||
        x.createdAt.getTime() - y.createdAt.getTime() ||
        x.commentId - y.commentId,
    )
    .map((c) => {
      const field = fields.get(c.fieldKey);
      return [
        ...result,
        c.round,
        roleOf(c, audiences),
        textCell(field?.section ?? ''),
        textCell(field?.label ?? c.fieldKey),
        textCell(c.body),
        romeMinute(c.createdAt),
        // DD-7: the state the program reads, never the stored one.
        COMMENT_STATE_LABELS[
          programSideState(
            c.state,
            c.responseKind,
            c.clarificationAnswer !== null,
          )
        ],
        c.responseKind === null ? '' : RESPONSE_LABELS[c.responseKind],
        textCell(c.responseBody),
        textCell(c.responderName),
        romeMinute(c.respondedAt),
        textCell(c.clarificationAnswer),
        c.leadDecision === null ? '' : DECISION_LABELS[c.leadDecision],
        textCell(c.leadBody),
        c.tpbDecision === null ? '' : DECISION_LABELS[c.tpbDecision],
        textCell(c.tpbBody),
      ];
    });
}
