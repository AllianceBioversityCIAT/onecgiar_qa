// SVF-R-7/8: the rows of the program comments export (.xlsx). Pure. The record
// has no author field, so no assessor value can reach a cell. Every cell is a
// plain value (the writer never writes a formula).
import {
  COMMENT_STATE_LABELS,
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

/** The columns of the sheet, in order (design § 6.2). */
export const SP_EXPORT_HEADER = [
  'Result code',
  'Title',
  'Result type',
  'QA status',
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
] as const;

const LAST = Number.MAX_SAFE_INTEGER;

/** The rows of one result: one per comment, or one with the comment cells empty. */
export function spExportRows(
  row: SpResultRow,
  comments: readonly SpExportCommentRecord[],
  fields: ExportContext['fields'],
): ExportCell[][] {
  const result: ExportCell[] = [
    row.resultCode,
    textCell(row.title),
    textCell(row.resultType.label),
    row.status === null ? '' : QA_STATUS_LABELS[row.status],
  ];
  if (comments.length === 0) {
    return [
      [...result, ...Array<ExportCell>(SP_EXPORT_HEADER.length - 4).fill('')],
    ];
  }
  const orderOf = (key: string) => fields.get(key)?.order ?? LAST;
  return [...comments]
    .sort(
      (x, y) =>
        orderOf(x.fieldKey) - orderOf(y.fieldKey) ||
        x.fieldKey.localeCompare(y.fieldKey) ||
        x.createdAt.getTime() - y.createdAt.getTime() ||
        x.commentId - y.commentId,
    )
    .map((c) => {
      const field = fields.get(c.fieldKey);
      return [
        ...result,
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
      ];
    });
}
