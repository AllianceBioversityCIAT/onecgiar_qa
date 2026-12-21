import { describe, expect, it } from 'vitest';
import type { WorklistRow } from '../worklist.service.js';
import {
  EXPORT_HEADER,
  MAX_CELL_LENGTH,
  commentsExportFileName,
  rowsFor,
  textCell,
  type CommentExportRecord,
  type ExportContext,
} from './comments-export.rows.js';

// F-061: the sheet rows. Expected values are written out, not imported.

/** A high surrogate with no low one after it, or a low one with no high one before it. */
const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

const row = (extra: Partial<WorklistRow> = {}): WorklistRow => ({
  membershipId: 7,
  resultCode: 4512,
  title: 'Improved maize varieties',
  round: 1,
  updated: false,
  isReplicated: null,
  program: { id: 3, code: 'SP03', name: 'Sustainable Animal Systems' },
  resultType: { key: 'KP', label: 'Knowledge product' },
  comments: 2,
  answeredBySp: 0,
  leadPending: { disagreed: 0, acceptedUnchanged: 0, acceptedChanged: 0 },
  assessedBy: [
    { id: 1, nickname: 'Ana' },
    { id: 2, nickname: null, admin: true },
  ],
  status: 'returned_to_program',
  canOpen: true,
  readOnlyReason: null,
  ...extra,
});

const comment = (
  extra: Partial<CommentExportRecord> = {},
): CommentExportRecord => ({
  commentId: 100,
  membershipId: 7,
  fieldKey: 'title',
  stepPosition: 1,
  body: 'El título no coincide con el documento',
  state: 'open',
  authorNickname: 'Ana',
  authorAsAdmin: false,
  // 08:30 UTC = 09:30 in Rome (CET, winter).
  createdAt: new Date('2026-12-01T08:30:00.000Z'),
  withdrawn: false,
  deleted: false,
  validated: false,
  responseKind: null,
  responseBody: null,
  responderName: null,
  respondedAt: null,
  clarificationAnswer: null,
  leadDecision: null,
  leadBody: null,
  tpbDecision: null,
  tpbBody: null,
  ppuDecision: null,
  ...extra,
});

const context: ExportContext = {
  timelineName: 'Official 2026',
  stepNames: new Map([
    [1, 'Assessors'],
    [3, 'Lead assessors'],
  ]),
  fields: new Map([
    ['title', { label: 'Title', section: 'General information', order: 1 }],
    [
      'description',
      { label: 'Description', section: 'General information', order: 2 },
    ],
  ]),
};

const col = (cells: readonly unknown[], name: string) =>
  cells[(EXPORT_HEADER as readonly string[]).indexOf(name)];

describe('comments export rows (F-061)', () => {
  it('has the 29 columns of the design, in order', () => {
    expect([...EXPORT_HEADER]).toEqual([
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
    ]);
  });

  it('a result with no comments is one row: result columns filled, comment columns empty', () => {
    const rows = rowsFor(row(), [], context);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveLength(29);
    expect(rows[0].slice(0, 9)).toEqual([
      4512,
      'Improved maize varieties',
      'Official 2026',
      1,
      'SP03',
      'Sustainable Animal Systems',
      'Knowledge product',
      'Returned to program',
      'Ana, — (Admin)',
    ]);
    expect(rows[0].slice(9).every((cell) => cell === '')).toBe(true);
  });

  it('N comments are N rows, ordered by step, then catalog field order, then date', () => {
    const rows = rowsFor(
      row(),
      [
        comment({ commentId: 3, fieldKey: 'description' }),
        comment({
          commentId: 2,
          fieldKey: 'title',
          createdAt: new Date('2026-12-02T08:00:00Z'),
        }),
        comment({ commentId: 1, fieldKey: 'title' }),
        comment({ commentId: 4, fieldKey: 'title', stepPosition: 3 }),
      ],
      context,
    );
    expect(
      rows.map((r) => [
        col(r, 'Field'),
        col(r, 'Step'),
        col(r, 'Comment date'),
      ]),
    ).toEqual([
      ['Title', '1 · Assessors', '2026-12-01 09:30'],
      ['Title', '1 · Assessors', '2026-12-02 09:00'],
      ['Description', '1 · Assessors', '2026-12-01 09:30'],
      ['Title', '3 · Lead assessors', '2026-12-01 09:30'],
    ]);
  });

  it('writes the comment, its program response, the answer and every later decision', () => {
    const [cells] = rowsFor(
      row(),
      [
        comment({
          state: 'disagreed',
          validated: true,
          authorAsAdmin: true,
          responseKind: 'disagree',
          responseBody: 'El documento sí lo dice',
          responderName: 'Sam Program',
          respondedAt: new Date('2026-12-03T15:05:00Z'),
          clarificationAnswer: 'Ver página 3',
          leadDecision: 'escalate',
          leadBody: 'Necesita al TPB',
          tpbDecision: 'tpb_agree_assessor',
          tpbBody: 'De acuerdo con el evaluador',
          ppuDecision: 'ppu_done',
        }),
      ],
      context,
    );
    expect(cells.slice(9)).toEqual([
      'General information',
      'Title',
      'Green',
      '1 · Assessors',
      'El título no coincide con el documento',
      'Ana',
      'Yes',
      '2026-12-01 09:30',
      'Disagreed',
      'Disagreed',
      'El documento sí lo dice',
      'Sam Program',
      '2026-12-03 16:05',
      'Ver página 3',
      'Escalated to TPB',
      'Necesita al TPB',
      'Escalated to TPB',
      'Agreed with the assessor',
      'De acuerdo con el evaluador',
      'Done',
    ]);
  });

  it('a deleted comment reads Deleted, a withdrawn one Withdrawn; a missing nickname is a dash', () => {
    const rows = rowsFor(
      row(),
      [
        comment({
          commentId: 1,
          deleted: true,
          state: 'accepted',
          authorNickname: null,
        }),
        comment({ commentId: 2, withdrawn: true, state: 'withdrawn' }),
      ],
      context,
    );
    expect(
      rows.map((r) => [col(r, 'Comment state'), col(r, 'Comment by')]),
    ).toEqual([
      ['Deleted', '—'],
      ['Withdrawn', 'Ana'],
    ]);
  });

  // LNI-R-9: the two Lead highlights apart, and the not-implemented state and decision words.
  it('names the Lead highlight apart: Escalated to TPB, Not implemented (PPU), or empty', () => {
    const rows = rowsFor(
      row(),
      [
        comment({ commentId: 1, state: 'escalated', leadDecision: 'escalate' }),
        comment({
          commentId: 2,
          state: 'not_implemented',
          leadDecision: 'not_implemented',
          leadBody: 'The DOI is still missing',
        }),
        comment({ commentId: 3, state: 'accepted', leadDecision: 'agree_program' }),
        comment({ commentId: 4, state: 'open' }),
      ],
      context,
    );
    expect(rows.map((r) => col(r, 'Highlight'))).toEqual([
      'Escalated to TPB',
      'Not implemented (PPU)',
      '',
      '',
    ]);
    expect(
      rows.map((r) => [
        col(r, 'Comment state'),
        col(r, 'Lead assessor decision'),
      ]),
    ).toEqual([
      ['Escalated', 'Escalated to TPB'],
      ['Not implemented', 'Not implemented (to PPU)'],
      ['Accepted', 'Agreed with the program'],
      ['Open', ''],
    ]);
    expect(col(rows[1], 'Lead assessor comment')).toBe(
      'The DOI is still missing',
    );
    // The Highlight sits right after the Lead comment, before the TPB columns.
    expect(rows[1].slice(23, 27)).toEqual([
      'Not implemented (to PPU)',
      'The DOI is still missing',
      'Not implemented (PPU)',
      '',
    ]);
  });

  it('a result with no comments keeps the Highlight cell empty', () => {
    const [cells] = rowsFor(row(), [], context);
    expect(col(cells, 'Highlight')).toBe('');
  });

  it('a field outside the catalog keeps its key; a step without a name keeps its number; no validation row is a dash', () => {
    const [cells] = rowsFor(
      row({ status: null }),
      [comment({ fieldKey: 'toc_custom', stepPosition: 5, validated: null })],
      context,
    );
    expect(col(cells, 'Field')).toBe('toc_custom');
    expect(col(cells, 'Section')).toBe('');
    expect(col(cells, 'Step')).toBe('5');
    expect(col(cells, 'Field validation')).toBe('—');
    expect(col(cells, 'QA status')).toBe('');
  });

  it('cuts a text past the Excel cell limit and keeps a formula-looking text as text', () => {
    const long = 'x'.repeat(40_000);
    expect(textCell(long)).toHaveLength(32_767);
    expect(MAX_CELL_LENGTH).toBe(32_767);
    expect(textCell(long).endsWith('…')).toBe(true);
    const [cells] = rowsFor(
      row(),
      [comment({ body: '=HYPERLINK("x")' })],
      context,
    );
    expect(col(cells, 'Comment')).toBe('=HYPERLINK("x")');
  });

  it('never splits an emoji at the cut: no lone surrogate is left in the cell', () => {
    // 32_765 'x' + '😀' (2 code units): the plain cut at 32_766 lands between its halves.
    const text = `${'x'.repeat(32_765)}😀 tail`;
    const cell = textCell(text);
    expect(cell).not.toMatch(LONE_SURROGATE);
    expect(cell).toBe(`${'x'.repeat(32_765)}…`);
    expect(cell.length).toBeLessThanOrEqual(32_767);
    // The emoji fits whole: it is kept.
    const fits = textCell(`${'x'.repeat(32_764)}😀 tail`);
    expect(fits).toBe(`${'x'.repeat(32_764)}😀…`);
    expect(fits).not.toMatch(LONE_SURROGATE);
  });

  it('names the file after the timeline and the day', () => {
    expect(commentsExportFileName(29, '2026-12-10')).toBe(
      'qa-comments-timeline-29-2026-12-10.xlsx',
    );
  });
});
