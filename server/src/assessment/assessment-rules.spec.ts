// @akili-spec assessment/step-1-assessment
import { describe, expect, it } from 'vitest';
import {
  closeOutcome,
  drawnOnPage,
  endAfterValidation,
  endOnFinish,
  unreviewedKeys,
  type CloseOutcome,
  type CoreFieldState,
} from './assessment-rules.js';
import {
  TOC_SECTION_KEY,
  type RoundViewField,
  type RoundViewSection,
  type ThreadItem,
  type ViewComment,
} from './assessment-view.js';
import type { CommentState } from '../database/drizzle/schema/assessment-comments.js';

// Expected values are literals from FR-14 (*Last core goes green*) and FR-15
// (*Return*, OQ-2 and OQ-9 defaults).

const green = (key: string, commented = false): CoreFieldState => ({
  key,
  validated: true,
  commented,
});
const grey = (key: string, commented = false): CoreFieldState => ({
  key,
  validated: false,
  commented,
});

describe('endAfterValidation (FR-14)', () => {
  it.each<[string, CoreFieldState[], 'quality_assessed' | 'none']>([
    ['zero core fields never ends by itself (OQ-2 default)', [], 'none'],
    [
      'the last of 3 core fields goes green',
      [green('a'), green('b'), green('c')],
      'quality_assessed',
    ],
    [
      '2 of 3 core fields green stays open',
      [green('a'), green('b'), grey('c')],
      'none',
    ],
    ['one core field, green', [green('a')], 'quality_assessed'],
    [
      'a grey core field with a comment still stays open',
      [green('a'), grey('b', true)],
      'none',
    ],
  ])('%s', (_name, core, expected) => {
    expect(endAfterValidation(core)).toBe(expected);
  });
});

describe('endOnFinish (FR-15)', () => {
  it('zero core fields: Finish ends as quality_assessed (OQ-2 default)', () => {
    expect(endOnFinish([])).toBe('quality_assessed');
  });

  it('all core fields green: FR-14 applies', () => {
    expect(endOnFinish([green('a'), green('b')])).toBe('quality_assessed');
  });

  it('a grey core field with a comment: returned (scenario Return)', () => {
    expect(endOnFinish([grey('general.title', true), green('b')])).toBe(
      'returned',
    );
  });

  it('a grey core field without a comment: refused, naming the field', () => {
    expect(endOnFinish([grey('general.title'), green('b')])).toEqual({
      error: 'core_uncommented',
      fieldKeys: ['general.title'],
    });
  });

  it('names only the grey core fields that lack a comment, in the order given', () => {
    expect(
      endOnFinish([
        grey('z.last'),
        grey('m.commented', true),
        green('g'),
        grey('a.first'),
      ]),
    ).toEqual({
      error: 'core_uncommented',
      fieldKeys: ['z.last', 'a.first'],
    });
  });

  it('a comment on a green core field does not count for a grey one', () => {
    expect(endOnFinish([green('a', true), grey('b')])).toEqual({
      error: 'core_uncommented',
      fieldKeys: ['b'],
    });
  });
});

describe('round 1: any comment sends the result back (OQ-2, 2026-11-18)', () => {
  it('no core field but a comment: returned, not quality_assessed', () => {
    expect(endOnFinish([], true)).toBe('returned');
  });

  it('every core field green but a comment elsewhere: returned', () => {
    expect(endOnFinish([green('a'), green('b')], true)).toBe('returned');
  });

  it('no comment at all and every core green: quality_assessed', () => {
    expect(endOnFinish([green('a')], false)).toBe('quality_assessed');
  });

  it('a grey core field with no comment still refuses first', () => {
    expect(endOnFinish([grey('a')], true)).toEqual({
      error: 'core_uncommented',
      fieldKeys: ['a'],
    });
  });

  it('the validation rule reads no comment: round 1 never ends on a validation (FR-3), and round 2 judges greens alone', () => {
    // A comment on the green core field changes nothing for the rule: the round-1 comment condition is gone.
    expect(endAfterValidation([green('a', true)])).toBe('quality_assessed');
    expect(endAfterValidation([green('a', true), grey('b', true)])).toBe(
      'none',
    );
  });
});

// The step-1 close (spec changes/round-one-shared-assessment, design 7.2, FR-6).
// Expected values are the rows and scenarios of FR-6, written out.

describe('closeOutcome: the FR-6 table', () => {
  it.each<[string, boolean, string[], boolean, CloseOutcome]>([
    // Row 1 and row 2: a live comment sends the result back, with or without gaps.
    [
      'live comments, no unreviewed field: returned',
      true,
      [],
      true,
      'returned',
    ],
    [
      'live comments, some unreviewed fields: returned (the gaps are kept for the Lead)',
      true,
      ['geo.scope', 'general.title'],
      true,
      'returned',
    ],
    // Row 3: nothing to say and nothing left.
    [
      'no comment, every field reviewed: quality_assessed',
      false,
      [],
      true,
      'quality_assessed',
    ],
    // Row 4: unreviewed fields and no comment.
    [
      'no comment, one unreviewed field: not_finished',
      false,
      ['geo.scope'],
      true,
      'not_finished',
    ],
    [
      'no comment, two unreviewed fields: not_finished',
      false,
      ['geo.scope', 'general.title'],
      true,
      'not_finished',
    ],
    // "Or the result was never opened": always not finished, whatever the field configuration holds.
    [
      'never opened, no field to review at all: still not_finished',
      false,
      [],
      false,
      'not_finished',
    ],
    [
      'never opened, every field unreviewed: not_finished',
      false,
      ['geo.scope'],
      false,
      'not_finished',
    ],
  ])('%s', (_name, liveCommented, unreviewed, opened, expected) => {
    expect(closeOutcome(liveCommented, unreviewed, opened)).toBe(expected);
  });

  it('a result with a row defaults to opened', () => {
    expect(closeOutcome(false, [])).toBe('quality_assessed');
  });
});

describe('unreviewedKeys: grey and no live comment', () => {
  const assessed = ['general.title', 'general.description', 'geo.scope'];

  it('every field green: none', () => {
    const green = new Map([
      ['general.title', true],
      ['general.description', true],
      ['geo.scope', true],
    ]);
    expect(unreviewedKeys(assessed, green, [])).toEqual([]);
  });

  it('a field with no validation row is grey: nobody opened it', () => {
    expect(unreviewedKeys(assessed, new Map(), [])).toEqual(assessed);
  });

  it('a grey field with a live comment was reviewed; a grey one without is not, in configuration order', () => {
    const validations = new Map([
      ['general.title', false],
      ['geo.scope', false],
    ]);
    expect(unreviewedKeys(assessed, validations, ['general.title'])).toEqual([
      'general.description',
      'geo.scope',
    ]);
  });

  it('a green field is reviewed even when it has no comment', () => {
    const validations = new Map([['general.description', true]]);
    expect(unreviewedKeys(assessed, validations, [])).toEqual([
      'general.title',
      'geo.scope',
    ]);
  });

  it('a comment on a field outside the Assessed list is ignored', () => {
    expect(
      unreviewedKeys(['general.title'], new Map(), ['hidden.field']),
    ).toEqual(['general.title']);
  });

  it('no Assessed field at all: none', () => {
    expect(unreviewedKeys([], new Map(), [])).toEqual([]);
  });
});

// @akili-spec changes/round-one-finish-all-fields
//
// `drawnOnPage` (design 6.2, DD-5, RFA-R-1, RFA-NFR-1): the server port of the
// review page's three hide rules. Every expected value below is read off the
// PAGE code, never off the rule under test (parity table, DD-5):
//   - review.mapper.ts:364-372   `isEmpty`, `isBlankEntry`
//   - review.mapper.ts:405-416   `scalarText` (null/''/[] -> '—'; boolean -> Yes/No; other object -> JSON)
//   - review.mapper.ts:465-481   `formatValue` (list: blank entries dropped, '—' when none left)
//   - review.mapper.ts:527-528   `emptyAndOptional` = hidden-when-empty && (notApplicable || '—')
//   - review.mapper.ts:1486-1490 `shownOf`: ToC section -> only the planned_result rule, others -> `quietlyEmpty`
//   - field-state.ts:211-215     `staysOnPage`, `isHiddenWhenEmpty` (`required === false`)
//   - field-state.ts:227-247     `HIDDEN_ON`, `plannedBranch`, `isHiddenByPlannedResult`
// Fixtures carry the shape `annotateForRound` returns (RoundViewField).

const viewField = (
  key: string,
  over: Partial<RoundViewField> = {},
): RoundViewField => ({
  key,
  label: key,
  type: 'text',
  mode: 'assessed',
  core: false,
  value: null,
  labels: null,
  validated: false,
  comments: [],
  notApplicable: false,
  updated: false,
  actionable: true,
  notReviewedInRoundOne: false,
  effectiveValidated: false,
  carried: false,
  thread: [],
  ...over,
});

const section = (key: string, fields: RoundViewField[]): RoundViewSection => ({
  key,
  label: key,
  fields,
});

const comment = (state: CommentState): ViewComment => ({
  id: 1,
  fieldKey: 'x',
  author: { id: 1, nickname: 'n' },
  body: 'b',
  state,
  stepPosition: 1,
  round: 1,
  valueCopy: { value: null },
  valueTruncated: false,
  createdAt: '2026-12-01T10:00:00.000Z',
  withdrawnAt: state === 'withdrawn' ? '2026-12-02T10:00:00.000Z' : null,
});

const threadItem = (): ThreadItem => ({
  commentId: 1,
  author: { id: 1, nickname: 'n' },
  createdAt: '2026-12-01T10:00:00.000Z',
  body: 'b',
  valueCopy: { value: null },
  valueTruncated: false,
  state: 'open',
  clarifications: [],
  decidable: false,
  decisionRequired: false,
  choices: [],
});

const changedTag = { detectedAt: '2026-12-03T10:00:00.000Z' };

const KEY = 'general.optional';
const drawn = (f: RoundViewField): string[] =>
  drawnOnPage([section('general', [f])]);

describe('drawnOnPage (RFA-R-1, RFA-NFR-1)', () => {
  describe('rule 2: an optional field is dropped only when the page reads it as empty', () => {
    // [name, value, drawn?]. `required: false`, Assessed, no comment.
    it.each<[string, unknown, boolean]>([
      // `isEmpty` (:364-365) -> formatValue '—' (:471)
      ['null', null, false],
      ['undefined', undefined, false],
      ['empty string', '', false],
      ['empty list', [], false],
      // `isEmpty` tests `=== ''` only: '   ' is text (:414), not '—'
      ['whitespace string', '   ', true],
      // not `isEmpty`; `String(0)` (:415)
      ['zero', 0, true],
      // `scalarText` boolean -> 'No' / 'Yes' (:411), never '—'
      ['false', false, true],
      ['true', true, true],
      ['plain text', 'a value', true],
      // list of one non-object item that `isEmpty`: items.map(scalarText) -> '—' (:473-476, :412)
      ['[null]', [null], false],
      ["['']", [''], false],
      ['[[]]', [[]], false],
      // `{}` is a blank entry (:370-372, every() over no value), dropped (:473); the lone null reads '—'
      ['[{}, null]', [{}, null], false],
      // a nested [null] is not all blank entries (isBlankEntry(null) is false, :372): the entry stays and reads "A: —"
      ['[{ a: [null] }]', [{ a: [null] }], true],
      // two items: "—, —" (:476), not '—'
      ['[null, null]', [null, null], true],
      // [null] is not `isEmpty` (:365): JSON.stringify -> "[null]" (:415)
      ['[[null]]', [[null]], true],
      // every entry blank (all subfields empty, nested lists all blank) -> no item left -> '—' (:370-374, :473-474)
      ['list of one blank object', [{}], false],
      [
        'list of blank-subfield objects',
        [{ a: null, b: '' }, { c: [] }],
        false,
      ],
      ['list with a nested blank entry', [{ a: [{ b: null }] }], false],
      // a non-blank entry stays and reads as text (:475-477)
      ['list with one filled entry', [{ a: 1 }], true],
      ['list of 2 scalars', ['x', 'y'], true],
      // an object value is never '—' (:479, entryText)
      ['object', { a: 1 }, true],
      ['empty object', {}, true],
    ])('%s -> drawn: %s', (_name, value, expected) => {
      expect(drawn(viewField(KEY, { required: false, value }))).toEqual(
        expected ? [KEY] : [],
      );
    });

    it('notApplicable drops an optional field even with a value (:528)', () => {
      expect(
        drawn(
          viewField(KEY, { required: false, notApplicable: true, value: 'x' }),
        ),
      ).toEqual([]);
    });

    it('notApplicable and empty: dropped (:528)', () => {
      expect(
        drawn(viewField(KEY, { required: false, notApplicable: true })),
      ).toEqual([]);
    });

    it('`required` undefined is required: an empty field is drawn (J-7; field-state.ts:215 tests `=== false`)', () => {
      expect(drawn(viewField(KEY, { value: null }))).toEqual([KEY]);
    });

    it('`required` true: an empty field is drawn (field-state.ts:215)', () => {
      expect(drawn(viewField(KEY, { required: true, value: null }))).toEqual([
        KEY,
      ]);
    });

    it('`required` true and notApplicable: drawn (field-state.ts:215)', () => {
      expect(
        drawn(viewField(KEY, { required: true, notApplicable: true })),
      ).toEqual([KEY]);
    });
  });

  describe('rule 1: a field that stays on the page is never dropped (field-state.ts:211-212)', () => {
    const emptyOptional = { required: false, value: null } as const;

    it('core Assessed field, empty and optional', () => {
      expect(drawn(viewField(KEY, { ...emptyOptional, core: true }))).toEqual([
        KEY,
      ]);
    });

    it('a live comment', () => {
      expect(
        drawn(
          viewField(KEY, { ...emptyOptional, comments: [comment('open')] }),
        ),
      ).toEqual([KEY]);
    });

    it('a withdrawn-only comment still stays on the page (`comments.length`, :212)', () => {
      expect(
        drawn(
          viewField(KEY, {
            ...emptyOptional,
            comments: [comment('withdrawn')],
          }),
        ),
      ).toEqual([KEY]);
    });

    it('a non-empty thread', () => {
      expect(
        drawn(viewField(KEY, { ...emptyOptional, thread: [threadItem()] })),
      ).toEqual([KEY]);
    });

    it('changedInReporting, also on an empty optional field (:212)', () => {
      expect(
        drawn(
          viewField(KEY, { ...emptyOptional, changedInReporting: changedTag }),
        ),
      ).toEqual([KEY]);
    });

    it('changedInReporting on a notApplicable optional field', () => {
      expect(
        drawn(
          viewField(KEY, {
            required: false,
            notApplicable: true,
            changedInReporting: changedTag,
          }),
        ),
      ).toEqual([KEY]);
    });

    it('a comment on a notApplicable optional field', () => {
      expect(
        drawn(
          viewField(KEY, {
            required: false,
            notApplicable: true,
            comments: [comment('open')],
          }),
        ),
      ).toEqual([KEY]);
    });
  });

  describe('which keys come back', () => {
    it('only Assessed keys, in view order across sections (a View field is drawn but never asked)', () => {
      const sections = [
        section('general', [
          viewField('general.title', { core: true, required: true }),
          viewField('general.note', { mode: 'view', value: 'x' }),
        ]),
        section('evidence', [viewField('evidence.link', { required: true })]),
      ];
      expect(drawnOnPage(sections)).toEqual(['general.title', 'evidence.link']);
    });

    it('no section: none', () => {
      expect(drawnOnPage([])).toEqual([]);
    });

    it('the rule reads each field on its own (an empty optional beside a filled one)', () => {
      const sections = [
        section('general', [
          viewField('a', { required: false, value: null }),
          viewField('b', { required: false, value: 'x' }),
          viewField('c', { required: true, value: null }),
        ]),
      ];
      expect(drawnOnPage(sections)).toEqual(['b', 'c']);
    });
  });

  describe('rule 3: the ToC branch (field-state.ts:227-247)', () => {
    const PLANNED = 'toc.planned_result';
    const NARRATIVE = 'toc.narrative';
    const FINANCIAL = 'toc.program_invested_financial_resources';
    const ENTRIES = 'toc.entries';
    const PROGRAMS = 'contributors.science_programs';
    const tocWith = (
      planned: unknown,
      over: Record<string, Partial<RoundViewField>> = {},
    ): RoundViewSection[] => [
      section(TOC_SECTION_KEY, [
        viewField(PLANNED, {
          required: true,
          value: planned,
          ...over[PLANNED],
        }),
        viewField(FINANCIAL, {
          required: true,
          value: 'x',
          ...over[FINANCIAL],
        }),
        viewField(NARRATIVE, {
          required: true,
          value: 'x',
          ...over[NARRATIVE],
        }),
        viewField(ENTRIES, {
          required: true,
          value: [{ a: 1 }],
          ...over[ENTRIES],
        }),
        viewField(PROGRAMS, { required: true, value: [{ a: 1 }] }),
      ]),
    ];

    it.each<[string, unknown]>([
      ['"Yes"', 'Yes'],
      ['true', true],
      ['1', 1],
      ['"1"', '1'],
      ['" yes " (trimmed, lower-cased)', ' yes '],
      ['"TRUE"', 'TRUE'],
    ])('Yes (%s) drops the No-branch questions and keeps entries', (_n, v) => {
      expect(drawnOnPage(tocWith(v))).toEqual([PLANNED, ENTRIES, PROGRAMS]);
    });

    it.each<[string, unknown]>([
      ['"No"', 'No'],
      ['false', false],
      ['0', 0],
      ['"0"', '0'],
      ['"FALSE"', 'FALSE'],
    ])(
      'No (%s) drops the entries and keeps the No-branch questions',
      (_n, v) => {
        expect(drawnOnPage(tocWith(v))).toEqual([
          PLANNED,
          FINANCIAL,
          NARRATIVE,
          PROGRAMS,
        ]);
      },
    );

    it.each<[string, unknown]>([
      ['null', null],
      ['undefined', undefined],
      ['empty string', ''],
      ['"maybe"', 'maybe'],
      ['2', 2],
    ])('an unknown answer (%s) drops nothing', (_n, v) => {
      expect(drawnOnPage(tocWith(v))).toEqual([
        PLANNED,
        FINANCIAL,
        NARRATIVE,
        ENTRIES,
        PROGRAMS,
      ]);
    });

    it('no toc.planned_result field in the view: drops nothing (planned is null, :1483)', () => {
      const sections = [
        section(TOC_SECTION_KEY, [
          viewField(NARRATIVE, { required: true, value: 'x' }),
          viewField(ENTRIES, { required: true, value: [{ a: 1 }] }),
        ]),
      ];
      expect(drawnOnPage(sections)).toEqual([NARRATIVE, ENTRIES]);
    });

    it('the answer is read from the field whatever its mode (:1483 does not look at the mode)', () => {
      expect(
        drawnOnPage(tocWith('Yes', { [PLANNED]: { mode: 'view' } })),
      ).toEqual([ENTRIES, PROGRAMS]);
    });

    it('a dropped question with a live comment stays (staysOnPage, :246-247)', () => {
      expect(
        drawnOnPage(
          tocWith('Yes', { [NARRATIVE]: { comments: [comment('open')] } }),
        ),
      ).toContain(NARRATIVE);
    });

    it('a dropped question with a withdrawn-only comment stays (:212)', () => {
      expect(
        drawnOnPage(
          tocWith('Yes', { [NARRATIVE]: { comments: [comment('withdrawn')] } }),
        ),
      ).toContain(NARRATIVE);
    });

    it('a dropped question with a thread stays', () => {
      expect(
        drawnOnPage(tocWith('No', { [ENTRIES]: { thread: [threadItem()] } })),
      ).toContain(ENTRIES);
    });

    it('a dropped question changed in Reporting stays', () => {
      expect(
        drawnOnPage(
          tocWith('Yes', { [FINANCIAL]: { changedInReporting: changedTag } }),
        ),
      ).toContain(FINANCIAL);
    });

    it('a dropped core question stays (staysOnPage: Assessed core)', () => {
      expect(
        drawnOnPage(tocWith('No', { [ENTRIES]: { core: true } })),
      ).toContain(ENTRIES);
    });

    it('a ToC field that is empty and optional is NOT dropped by emptiness (the ToC section skips rule 2, :1486-1488, :535)', () => {
      const sections = [
        section(TOC_SECTION_KEY, [
          viewField(PLANNED, { required: true, value: null }),
          viewField(NARRATIVE, { required: false, value: null }),
          viewField('toc.other_question', {
            required: false,
            notApplicable: true,
          }),
        ]),
      ];
      expect(drawnOnPage(sections)).toEqual([
        PLANNED,
        NARRATIVE,
        'toc.other_question',
      ]);
    });

    it('the branch is not applied outside the ToC section (:1486-1490)', () => {
      const sections = [
        ...tocWith('Yes'),
        section('other', [
          viewField(NARRATIVE, { required: true, value: 'x' }),
        ]),
      ];
      expect(drawnOnPage(sections)).toContain(NARRATIVE);
    });
  });
});
