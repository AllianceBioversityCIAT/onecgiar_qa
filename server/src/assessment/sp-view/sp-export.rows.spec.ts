import { describe, expect, it } from 'vitest';
import type { CommentExportRecord } from '../comments-export/comments-export.rows.js';
import { SP_EXPORT_HEADER, spExportRows } from './sp-export.rows.js';
import type { SpResultRow } from './sp-view.service.js';
import type { SpExportCommentRecord } from './sp-view.store.js';

// SVF-R-7, SVF-R-8: the program export rows. Expected values are written out.

const MARK = 'ASSESSOR-MARK';

const row: SpResultRow = {
  resultCode: 4512,
  title: 'Improved maize varieties',
  updated: false,
  resultType: { key: 'KP', label: 'Knowledge product' },
  comments: 1,
  answered: 0,
  status: 'returned_to_program',
};

const fields = new Map([
  ['b.field', { label: 'Field B', section: 'Section 1', order: 1 }],
  ['a.field', { label: 'Field A', section: 'Section 1', order: 2 }],
]);

const comment = (
  extra: Partial<SpExportCommentRecord> = {},
): SpExportCommentRecord => ({
  commentId: 1,
  membershipId: 7,
  fieldKey: 'a.field',
  body: 'Please check the title',
  state: 'open',
  createdAt: new Date('2026-03-10T09:30:00.000Z'),
  responseKind: null,
  responseBody: null,
  responderName: null,
  respondedAt: null,
  clarificationAnswer: null,
  ...extra,
});

/** The admin record with the marker in every field the SP record has no column for, cast to the SP input (the task's Disqualifier). */
const adminShaped = (extra: Partial<SpExportCommentRecord>) => {
  const admin: CommentExportRecord = {
    ...comment(),
    stepPosition: 1,
    authorNickname: MARK,
    authorAsAdmin: true,
    withdrawn: true,
    deleted: true,
    validated: true,
    leadDecision: MARK as never,
    leadBody: MARK,
    tpbDecision: MARK as never,
    tpbBody: MARK,
    ppuDecision: MARK as never,
    ...(extra as Partial<CommentExportRecord>),
  };
  return admin as unknown as SpExportCommentRecord;
};

describe('SP_EXPORT_HEADER', () => {
  it('is the 14 columns of the contract, in order', () => {
    expect(SP_EXPORT_HEADER).toEqual([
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
    ]);
  });
});

describe('spExportRows', () => {
  it('writes one row per comment with the labels of the field and the Rome minute', () => {
    expect(spExportRows(row, [comment()], fields)).toEqual([
      [
        4512,
        'Improved maize varieties',
        'Knowledge product',
        'Returned to program',
        'Section 1',
        'Field A',
        'Please check the title',
        '2026-03-10 10:30',
        'Open',
        '',
        '',
        '',
        '',
        '',
      ],
    ]);
  });

  it('shows no assessor value in any cell and keeps the responder name as written', () => {
    const cells = spExportRows(
      row,
      [
        adminShaped({
          state: 'escalated',
          responseKind: 'disagree',
          responseBody: 'We disagree',
          responderName: 'x@y.org',
          respondedAt: new Date('2026-03-11T08:00:00.000Z'),
        }),
      ],
      fields,
    );
    expect(JSON.stringify(cells)).not.toContain(MARK);
    expect(cells[0]![11]).toBe('x@y.org');
    expect(cells[0]![8]).toBe('Disagreed');
    expect(cells[0]![9]).toBe('Disagreed');
  });

  it('gives an empty answer to a clarification answered before a later disagree', () => {
    // The store joins the answer by the latest response: an older answer arrives as null.
    const [cells] = spExportRows(
      row,
      [
        comment({
          state: 'disagreed',
          responseKind: 'disagree',
          responseBody: 'No',
          clarificationAnswer: null,
        }),
      ],
      fields,
    );
    expect(cells![13]).toBe('');
  });

  it('shows the answer to the latest clarification request and reads the escalated state as open', () => {
    const [cells] = spExportRows(
      row,
      [
        comment({
          state: 'escalated',
          responseKind: 'request_clarification',
          responseBody: 'What do you mean?',
          clarificationAnswer: 'The second table',
        }),
      ],
      fields,
    );
    expect(cells![13]).toBe('The second table');
    expect(cells![8]).toBe('Open');
  });

  it('keeps a comment that starts with = as a text cell', () => {
    const [cells] = spExportRows(row, [comment({ body: '=1+1' })], fields);
    expect(cells![6]).toBe('=1+1');
    expect(typeof cells![6]).toBe('string');
  });

  it('writes one row with ten empty comment cells for a result without comments', () => {
    const rows = spExportRows(row, [], fields);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.slice(0, 4)).toEqual([
      4512,
      'Improved maize varieties',
      'Knowledge product',
      'Returned to program',
    ]);
    expect(rows[0]!.slice(4)).toEqual(Array(10).fill(''));
  });

  it('orders by field order, then field key, then date, then id', () => {
    const at = (m: number) => new Date(Date.UTC(2026, 2, 10, 9, m));
    const rows = spExportRows(
      row,
      [
        comment({ commentId: 5, fieldKey: 'a.field', createdAt: at(2) }),
        comment({ commentId: 4, fieldKey: 'a.field', createdAt: at(2) }),
        comment({ commentId: 3, fieldKey: 'a.field', createdAt: at(1) }),
        comment({ commentId: 2, fieldKey: 'b.field', createdAt: at(9) }),
        comment({ commentId: 1, fieldKey: 'z.unknown', createdAt: at(0) }),
        comment({ commentId: 6, fieldKey: 'y.unknown', createdAt: at(0) }),
      ].map((c) => ({ ...c, body: `c${c.commentId}` })),
      fields,
    );
    expect(rows.map((r) => r[6])).toEqual(['c2', 'c3', 'c4', 'c5', 'c6', 'c1']);
    expect(rows[4]![5]).toBe('y.unknown');
  });
});
