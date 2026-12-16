import { describe, expect, it } from 'vitest';
import type { StepAudience } from '../../database/drizzle/schema/timeline-steps.js';
import { SP_EXPORT_HEADER, roleOf, spExportRows } from './sp-export.rows.js';
import type { SpResultRow } from './sp-view.service.js';
import type { SpExportCommentRecord } from './sp-view.store.js';

// SVF-R-7/8, every round (Santi, 2026-12-16): the program export rows show each
// comment's round and the ROLE that wrote it, plus the Lead and TPB decisions,
// never a person. Expected values are written out.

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

const audiences = new Map<number, StepAudience>([
  [1, 'assessors'],
  [2, 'programs'],
  [3, 'lead_assessors'],
  [4, 'tpb'],
  [5, 'ppu'],
]);

const comment = (
  extra: Partial<SpExportCommentRecord> = {},
): SpExportCommentRecord => ({
  commentId: 1,
  membershipId: 7,
  resultCode: 4512,
  round: 1,
  stepPosition: 1,
  actedAsAdmin: false,
  fieldKey: 'a.field',
  body: 'Please check the title',
  state: 'open',
  createdAt: new Date('2026-03-10T09:30:00.000Z'),
  responseKind: null,
  responseBody: null,
  responderName: null,
  respondedAt: null,
  clarificationAnswer: null,
  leadDecision: null,
  leadBody: null,
  tpbDecision: null,
  tpbBody: null,
  ...extra,
});

/** A record carrying assessor-only fields the SP record does not have (cast in, as a store slip would). */
const withAuthor = (extra: Partial<SpExportCommentRecord>) =>
  ({
    ...comment(extra),
    authorNickname: MARK,
    authorEmail: `${MARK}@cgiar.org`,
    authorId: 99,
  }) as unknown as SpExportCommentRecord;

describe('SP_EXPORT_HEADER', () => {
  it('is the 20 columns of the contract, in order', () => {
    expect(SP_EXPORT_HEADER).toEqual([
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
    ]);
  });
});

describe('roleOf', () => {
  it('names the step audience, or QA Admin when an admin acted as the role', () => {
    expect(roleOf({ stepPosition: 1, actedAsAdmin: false }, audiences)).toBe(
      'Assessor',
    );
    expect(roleOf({ stepPosition: 3, actedAsAdmin: false }, audiences)).toBe(
      'Lead assessor',
    );
    expect(roleOf({ stepPosition: 4, actedAsAdmin: false }, audiences)).toBe(
      'TPB',
    );
    expect(roleOf({ stepPosition: 5, actedAsAdmin: false }, audiences)).toBe(
      'PPU',
    );
    expect(roleOf({ stepPosition: 3, actedAsAdmin: true }, audiences)).toBe(
      'QA Admin',
    );
    expect(roleOf({ stepPosition: 9, actedAsAdmin: false }, audiences)).toBe(
      '',
    );
  });
});

describe('spExportRows', () => {
  it('writes one row per comment with round, role, field labels and the Rome minute', () => {
    expect(spExportRows(row, [comment()], fields, audiences)).toEqual([
      [
        4512,
        'Improved maize varieties',
        'Knowledge product',
        'Returned to program',
        1,
        'Assessor',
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
        '',
        '',
        '',
        '',
      ],
    ]);
  });

  it('shows a round-2 Lead comment and the Lead and TPB decisions with their text', () => {
    const [r1, r2] = spExportRows(
      row,
      [
        comment({
          commentId: 2,
          state: 'tpb_sided_program',
          responseKind: 'disagree',
          responseBody: 'We disagree',
          responderName: 'Program focal point',
          respondedAt: new Date('2026-03-11T08:00:00.000Z'),
          leadDecision: 'escalate',
          leadBody: 'The program is right on scope',
          tpbDecision: 'tpb_agree_program',
          tpbBody: 'Agreed',
        }),
        comment({
          commentId: 3,
          round: 2,
          stepPosition: 3,
          body: 'Add the DOI',
        }),
      ],
      fields,
      audiences,
    );
    expect(r1!.slice(4, 6)).toEqual([1, 'Assessor']);
    expect(r1!.slice(11, 14)).toEqual([
      'Disagreed',
      'We disagree',
      'Program focal point',
    ]);
    expect(r1!.slice(16)).toEqual([
      'Escalated to TPB',
      'The program is right on scope',
      'Agreed with the program',
      'Agreed',
    ]);
    expect(r2!.slice(4, 9)).toEqual([
      2,
      'Lead assessor',
      'Section 1',
      'Field A',
      'Add the DOI',
    ]);
  });

  // LNI-R-9 / LNI-R-6 / LNI-NFR-5: the decision word, the state the program reads, and no reviewer.
  it('labels a not-implemented Lead decision, reads the comment as Accepted, and names no reviewer', () => {
    const cells = spExportRows(
      row,
      [
        withAuthor({
          state: 'not_implemented',
          responseKind: 'accept',
          leadDecision: 'not_implemented',
          leadBody: 'Still missing in the report',
        }),
      ],
      fields,
      audiences,
    )[0]!;
    expect(cells.slice(10, 12)).toEqual(['Accepted', 'Accepted']);
    expect(cells.slice(16, 18)).toEqual([
      'Not implemented (to PPU)',
      'Still missing in the report',
    ]);
    expect(cells).not.toContain('Not implemented');
    expect(JSON.stringify(cells)).not.toContain(MARK);
  });

  it('never writes an assessor name, nickname or email', () => {
    const cells = spExportRows(
      row,
      [withAuthor({ leadDecision: 'agree_program', leadBody: 'Fine' })],
      fields,
      audiences,
    );
    expect(JSON.stringify(cells)).not.toContain(MARK);
  });

  it('gives an empty answer to a clarification answered before a later disagree', () => {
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
      audiences,
    );
    expect(cells![15]).toBe('');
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
      audiences,
    );
    expect(cells![15]).toBe('The second table');
    expect(cells![10]).toBe('Open');
  });

  it('keeps a comment that starts with = as a text cell', () => {
    const [cells] = spExportRows(
      row,
      [comment({ body: '=1+1' })],
      fields,
      audiences,
    );
    expect(cells![8]).toBe('=1+1');
    expect(typeof cells![8]).toBe('string');
  });

  it('writes one row with sixteen empty comment cells for a result without comments', () => {
    const rows = spExportRows(row, [], fields, audiences);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.slice(0, 4)).toEqual([
      4512,
      'Improved maize varieties',
      'Knowledge product',
      'Returned to program',
    ]);
    expect(rows[0]!.slice(4)).toEqual(Array(16).fill(''));
  });

  it('orders by round, step, field order, field key, date, then id', () => {
    const at = (m: number) => new Date(Date.UTC(2026, 2, 10, 9, m));
    const rows = spExportRows(
      row,
      [
        comment({ commentId: 7, round: 2, stepPosition: 3, createdAt: at(0) }),
        comment({ commentId: 5, fieldKey: 'a.field', createdAt: at(2) }),
        comment({ commentId: 4, fieldKey: 'a.field', createdAt: at(2) }),
        comment({ commentId: 3, fieldKey: 'a.field', createdAt: at(1) }),
        comment({ commentId: 2, fieldKey: 'b.field', createdAt: at(9) }),
        comment({ commentId: 1, fieldKey: 'z.unknown', createdAt: at(0) }),
        comment({ commentId: 6, fieldKey: 'y.unknown', createdAt: at(0) }),
      ].map((c) => ({ ...c, body: `c${c.commentId}` })),
      fields,
      audiences,
    );
    expect(rows.map((r) => r[8])).toEqual([
      'c2',
      'c3',
      'c4',
      'c5',
      'c6',
      'c1',
      'c7',
    ]);
    expect(rows[4]![7]).toBe('y.unknown');
  });
});
