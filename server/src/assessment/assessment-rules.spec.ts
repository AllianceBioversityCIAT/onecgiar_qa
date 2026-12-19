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
//   - review.mapper.ts:366-374   `isEmpty`, `isBlankEntry`
//   - review.mapper.ts:407-418   `scalarText` (null/''/[] -> '—'; boolean -> Yes/No; other object -> JSON)
//   - review.mapper.ts:467-483   `formatValue` (list: blank entries dropped, '—' when none left)
//   - review.mapper.ts:529-530   `emptyAndOptional` = hidden-when-empty && (notApplicable || '—')
//   - review.mapper.ts:1485-1493 `shownOf`: ToC section -> only the planned_result rule, others -> `quietlyEmpty`
//   - field-state.ts:217-221     `staysOnPage`, `isHiddenWhenEmpty` (`required === false`)
//   - field-state.ts:233-253     `HIDDEN_ON`, `plannedBranch`, `isHiddenByPlannedResult`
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
      // `isEmpty` (:366-367) -> formatValue '—' (:473)
      ['null', null, false],
      ['undefined', undefined, false],
      ['empty string', '', false],
      ['empty list', [], false],
      // `isEmpty` tests `=== ''` only: '   ' is text (:416), not '—'
      ['whitespace string', '   ', true],
      // not `isEmpty`; `String(0)` (:417)
      ['zero', 0, true],
      // `scalarText` boolean -> 'No' / 'Yes' (:413), never '—'
      ['false', false, true],
      ['true', true, true],
      ['plain text', 'a value', true],
      // list of one non-object item that `isEmpty`: items.map(scalarText) -> '—' (:475-478, :414)
      ['[null]', [null], false],
      ["['']", [''], false],
      ['[[]]', [[]], false],
      // `{}` is a blank entry (:372-374, every() over no value), dropped (:475); the lone null reads '—'
      ['[{}, null]', [{}, null], false],
      // a nested [null] is not all blank entries (isBlankEntry(null) is false, :374): the entry stays and reads "A: —"
      ['[{ a: [null] }]', [{ a: [null] }], true],
      // two items: "—, —" (:478), not '—'
      ['[null, null]', [null, null], true],
      // [null] is not `isEmpty` (:367): JSON.stringify -> "[null]" (:417)
      ['[[null]]', [[null]], true],
      // every entry blank (all subfields empty, nested lists all blank) -> no item left -> '—' (:372-374, :475-476)
      ['list of one blank object', [{}], false],
      [
        'list of blank-subfield objects',
        [{ a: null, b: '' }, { c: [] }],
        false,
      ],
      ['list with a nested blank entry', [{ a: [{ b: null }] }], false],
      // a non-blank entry stays and reads as text (:477-479)
      ['list with one filled entry', [{ a: 1 }], true],
      ['list of 2 scalars', ['x', 'y'], true],
      // an object value is never '—' (:481, entryText)
      ['object', { a: 1 }, true],
      ['empty object', {}, true],
    ])('%s -> drawn: %s', (_name, value, expected) => {
      expect(drawn(viewField(KEY, { required: false, value }))).toEqual(
        expected ? [KEY] : [],
      );
    });

    // Amended 2026-12-19 (Santi, T-1 gate): the page compares the FORMATTED text with '—'
    // (`emptyAndOptional`, :530), so a value that is literally the dash, or a select id whose
    // label is the dash (`labelOf`, :397-405, read by `scalarText` :415), reads as empty too.
    // `formatValue` joins a list of non-object items with ', ' (:477-478): one item reads as
    // that item's own text, two read "—, —". [name, value, labels, drawn?]
    // LABELS holds two lists and no row below names `subfieldLists`, so both lists are
    // unclaimed: the page finds no single own list (`ownList`, :503) and searches every list
    // (:399). The one-own-list cases are in the next block.
    const LABELS = {
      tag_levels: { '0': '—', '1': 'Score 1', '2': null },
      other_list: { '7': '—' },
    };
    it.each<
      [
        string,
        unknown,
        Record<string, Record<string, string | null>> | null,
        boolean,
      ]
    >([
      // scalarText: a string is its own text (:416), '—' with it
      ['scalar dash, no labels', '—', null, false],
      [
        'scalar dash, labels that do not list it (labelOf returns the id, :404)',
        '—',
        LABELS,
        false,
      ],
      ['scalar dash among other text', 'a — b', null, true],
      ['hyphen is not the dash', '-', null, true],
      // select: `labelOf` over the field's lists (:397-405, :415)
      ['select id (number) whose label is the dash', 0, LABELS, false],
      ['select id (string) whose label is the dash', '0', LABELS, false],
      ['select id with a real label', 1, LABELS, true],
      ['select id with no label (the id itself, :404)', 5, LABELS, true],
      [
        'select id whose label is null (labelOf skips it, :401-402)',
        2,
        LABELS,
        true,
      ],
      [
        'the same id with no labels is just a number (String, :417)',
        0,
        null,
        true,
      ],
      // a one-item list reads as its item (:477-478)
      ['list of one scalar dash', ['—'], null, false],
      ['list of one select id whose label is the dash', [0], LABELS, false],
      ['list of one select id with a real label', [1], LABELS, true],
      [
        'list of one dash beside a blank entry (blank entries are dropped, :475)',
        [{}, '—'],
        null,
        false,
      ],
      // two items: "—, —" (:478), never '—'
      ['list of two dashes', ['—', '—'], null, true],
      ['list of two select ids labelled with the dash', [0, 0], LABELS, true],
      // an object entry is read by `entryText`, never by the scalar rule (:481)
      ['list of one object holding a dash', [{ a: '—' }], null, true],
      ['object holding a dash', { a: '—' }, null, true],
    ])('%s', (_name, value, labels, expected) => {
      expect(drawn(viewField(KEY, { required: false, value, labels }))).toEqual(
        expected ? [KEY] : [],
      );
    });

    // Amended again 2026-12-19 (Santi, T-4 attempt-1 gate). The page labels an id from the
    // field's OWN list when `labels` holds exactly one list no subfield names (`ownList`,
    // :499-504, read by `listsOf` :455-464), and from every list otherwise (`labelOf`, :397-405).
    // The claimed lists are the page's constant (`SUBFIELD_LISTS`, :341-348: `toc_levels`,
    // `toc_results`, `toc_results_indicators`, `toc_work_packages`, `initiatives`) plus the
    // field's own `subfieldLists`. A list that comes first in key order never wins over the own
    // list, in either direction, so the server cannot refuse on a field the page hides (a
    // deadlock) nor ignore one the page names (RFA-NFR-1). Every row is an optional, non-core,
    // grey, uncommented field outside the ToC; every `drawn` is what the page's
    // `formatValue(f) === '—'` says (:529-530), read off the cited lines, never off the port.
    // [name, value, labels, subfieldLists, drawn?]
    // The first 8 rows are the table the front spec carries (`review.field-state.spec.ts`, T-5a),
    // row for row; the rest are server-only rows with the CLAIMED list first in key order, which
    // is the order that separates "the own list" from "every list" (a deadlock the first rows,
    // with the own list first, cannot show).
    describe('which list labels an id: the own list when there is exactly one (ownList)', () => {
      type Lists = Record<string, string> | undefined;
      type Labels = Record<string, Record<string, string | null>>;
      it.each<[string, unknown, Labels, Lists, boolean]>([
        // P1: two lists; the unclaimed one (the own list) labels 7 as the dash, the claimed one
        // 'Real'. own = own_list (:462); scalarText(7, labels, own_list, true) (:482) -> labelOf
        // (:415) reads only labels.own_list (:399) -> '—'. Hidden. A list is claimed by the
        // field's subfieldLists (:456-457) or by the page's constant (:341-348, `toc_levels`).
        [
          'P1 own list says dash, claimed list (field subfieldLists) says Real',
          7,
          { own_list: { '7': '—' }, grade_list: { '7': 'Real' } },
          { grade: 'grade_list' },
          false,
        ],
        [
          'P1 own list says dash, claimed list (page SUBFIELD_LISTS toc_levels) says Real',
          7,
          { own_list: { '7': '—' }, toc_levels: { '7': 'Real' } },
          undefined,
          false,
        ],
        // P2: the reverse. own = own_list -> 'Real' (:399, :415). Drawn.
        [
          'P2 own list says Real, claimed list (field subfieldLists) says dash',
          7,
          { own_list: { '7': 'Real' }, grade_list: { '7': '—' } },
          { grade: 'grade_list' },
          true,
        ],
        [
          'P2 own list says Real, claimed list (page SUBFIELD_LISTS toc_levels) says dash',
          7,
          { own_list: { '7': 'Real' }, toc_levels: { '7': '—' } },
          undefined,
          true,
        ],
        // P3: "another list of the field", with exactly one unclaimed list (tag_levels is claimed
        // by subfieldLists, :456-457). The own list holds 7 -> '—' (:482, :399): hidden.
        [
          'P3 the one unclaimed list holds the dash, the claimed list does not know 7',
          7,
          { tag_levels: { '1': 'Score 1' }, other_list: { '7': '—' } },
          { level_tag: 'tag_levels' },
          false,
        ],
        // P3: own = other_list, which lacks 7, so labelOf returns the id (:399-404) and the
        // claimed list that labels 7 with the dash is never read: '7'. Drawn.
        [
          'P3 the one unclaimed list does not know 7, the claimed list holds the dash',
          7,
          { tag_levels: { '7': '—' }, other_list: { '1': 'Score 1' } },
          { level_tag: 'tag_levels' },
          true,
        ],
        // P4: two unclaimed lists, so no own list (:503) and every list is searched (:399): the
        // first list that holds a string label for 7 answers (:400-402).
        [
          'P4 two unclaimed lists, the dash one first',
          7,
          { list_a: { '7': '—' }, list_b: { '7': 'Real' } },
          undefined,
          false,
        ],
        [
          'P4 two unclaimed lists, the dash one second',
          7,
          { list_a: { '7': 'Real' }, list_b: { '7': '—' } },
          undefined,
          true,
        ],
        // Server-only, claimed list FIRST in key order. P1: 'Real' comes first, the own list
        // says dash: hidden (searching every list would find 'Real' and draw the field, which
        // the page hides, so the assessor could never reach it).
        [
          'P1 (claimed list first in key order) own says dash, a claimed list earlier says Real',
          7,
          { toc_levels: { '7': 'Real' }, own_list: { '7': '—' } },
          undefined,
          false,
        ],
        // P2: the dash comes first, the own list says 'Real': drawn (searching every list would
        // hide a field the page names).
        [
          'P2 (claimed list first in key order) own says Real, a claimed list earlier says dash',
          7,
          { actor_types: { '7': '—' }, own_list: { '7': 'Real' } },
          { actor_type: 'actor_types' },
          true,
        ],
        // L1: a one-item list reads as its item, labelled with the same own list (:478): P2's
        // lists, one item 7 -> 'Real'. Drawn.
        [
          'L1 a one-item list is labelled from the own list too',
          [7],
          { actor_types: { '7': '—' }, own_list: { '7': 'Real' } },
          { actor_type: 'actor_types' },
          true,
        ],
      ])('%s', (_name, value, labels, subfieldLists, expected) => {
        expect(
          drawn(
            viewField(KEY, {
              required: false,
              value,
              labels,
              ...(subfieldLists ? { subfieldLists } : {}),
            }),
          ),
        ).toEqual(expected ? [KEY] : []);
      });
    });

    // Amended again 2026-12-19 (same gate): an object entry whose `value` reads as the dash reads as
    // the dash. `entryText` (:434-447) runs `evidenceEntry` (:440; evidence-entry.ts:17-31), then
    // `valueOnly` (:425-428): an entry made of a non-empty `value` and nothing else but empty
    // subfields or `directory_user` (`ECHOES_VALUE`, :424) is its value, printed by `scalarText`
    // (:442). Any other entry reads "Label: text" joined with ' · ' (:443-446), never the dash. A
    // value that is an option id is labelled only when `lists` names `value`: the own list does
    // (:463), else the field's `subfieldLists` (O8: no own list and `value` unnamed -> the raw id).
    // [name, value, labels, drawn?]
    describe('an object entry whose value reads as the dash (entryText -> valueOnly -> scalarText)', () => {
      type Labels = Record<string, Record<string, string | null>>;
      const OWN_DASH: Labels = { own_list: { '7': '—' } };
      it.each<[string, unknown, Labels | null, boolean]>([
        // O1: valueOnly -> '—' (:425-428); not a select (labels null, :442) -> the string itself (:416). Hidden.
        [
          'O1 a one-item list of { value: dash }',
          [{ value: '—' }],
          null,
          false,
        ],
        // O2: own = own_list (:462) -> lists.value = own_list (:463) -> labelOf(7) = '—' (:415, :442). Hidden.
        [
          'O2 { value: id } whose own list labels the id with the dash',
          [{ value: 7 }],
          OWN_DASH,
          false,
        ],
        // O3: the whole value is an object: formatValue -> entryText (:481). Hidden.
        ['O3 the whole value is { value: dash }', { value: '—' }, null, false],
        // O4: directory_user echoes `value` (:424, :426): still the value alone. Hidden.
        [
          'O4 { value: dash, directory_user } is its value',
          [{ value: '—', directory_user: 'x' }],
          null,
          false,
        ],
        // O5: valueOnly -> 'Real' (:425-428, :416). Drawn.
        ['O5 { value: real text }', [{ value: 'Real' }], null, true],
        // O6: two items join with '\n' (:479): '—\n—'. Drawn.
        [
          'O6 two entries of { value: dash }',
          [{ value: '—' }, { value: '—' }],
          null,
          true,
        ],
        // O7: `note` is neither `value`, an echo nor empty, so valueOnly is undefined (:426) and the
        // entry reads "Value: — · Note: x" (:443-446). Drawn.
        [
          'O7 { value: dash } with another filled subfield',
          [{ value: '—', note: 'x' }],
          null,
          true,
        ],
        // O8: labels hold two unclaimed lists, so there is no own list (:503) and `lists` has no
        // `value` (:463): not a select (:442, hasOwn false) -> String(7) = '7' (:417). Drawn.
        [
          'O8 { value: id } with no own list and `value` unnamed: the id stays raw',
          [{ value: 7 }],
          { list_a: { '7': '—' }, list_b: { '1': 'One' } },
          true,
        ],
        // E1: `is_public_file` makes it an evidence entry (evidence-entry.ts:12-13); the flag is
        // dropped (evidence-entry.ts:25), leaving { value } alone (:425-428). Hidden.
        [
          'E1 evidence flag dropped: { value: dash, is_public_file: true }',
          [{ value: '—', is_public_file: true }],
          null,
          false,
        ],
        // E2: a private evidence with no link gains `access: 'Private'` (evidence-entry.ts:29), so
        // it is not valueOnly and reads "Value: — · Access: Private". Drawn.
        [
          'E2 a private evidence gains `access`: { value: dash, is_public_file: false }',
          [{ value: '—', is_public_file: false }],
          null,
          true,
        ],
      ])('%s', (_name, value, labels, expected) => {
        expect(
          drawn(viewField(KEY, { required: false, value, labels })),
        ).toEqual(expected ? [KEY] : []);
      });
    });

    it('notApplicable drops an optional field even with a value (:530)', () => {
      expect(
        drawn(
          viewField(KEY, { required: false, notApplicable: true, value: 'x' }),
        ),
      ).toEqual([]);
    });

    it('notApplicable and empty: dropped (:530)', () => {
      expect(
        drawn(viewField(KEY, { required: false, notApplicable: true })),
      ).toEqual([]);
    });

    it('`required` undefined is required: an empty field is drawn (J-7; field-state.ts:221 tests `=== false`)', () => {
      expect(drawn(viewField(KEY, { value: null }))).toEqual([KEY]);
    });

    it('`required` true: an empty field is drawn (field-state.ts:221)', () => {
      expect(drawn(viewField(KEY, { required: true, value: null }))).toEqual([
        KEY,
      ]);
    });

    it('`required` true and notApplicable: drawn (field-state.ts:221)', () => {
      expect(
        drawn(viewField(KEY, { required: true, notApplicable: true })),
      ).toEqual([KEY]);
    });
  });

  describe('rule 1: a field that stays on the page is never dropped (field-state.ts:217-218)', () => {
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

    it('a withdrawn-only comment still stays on the page (`comments.length`, :218)', () => {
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

    it('changedInReporting, also on an empty optional field (:218)', () => {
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

  describe('rule 3: the ToC branch (field-state.ts:233-253)', () => {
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

    it('no toc.planned_result field in the view: drops nothing (planned is null, :1485)', () => {
      const sections = [
        section(TOC_SECTION_KEY, [
          viewField(NARRATIVE, { required: true, value: 'x' }),
          viewField(ENTRIES, { required: true, value: [{ a: 1 }] }),
        ]),
      ];
      expect(drawnOnPage(sections)).toEqual([NARRATIVE, ENTRIES]);
    });

    it('the answer is read from the field whatever its mode (:1485 does not look at the mode)', () => {
      expect(
        drawnOnPage(tocWith('Yes', { [PLANNED]: { mode: 'view' } })),
      ).toEqual([ENTRIES, PROGRAMS]);
    });

    it('a dropped question with a live comment stays (staysOnPage, :252-253)', () => {
      expect(
        drawnOnPage(
          tocWith('Yes', { [NARRATIVE]: { comments: [comment('open')] } }),
        ),
      ).toContain(NARRATIVE);
    });

    it('a dropped question with a withdrawn-only comment stays (:218)', () => {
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

    it('a ToC field that is empty and optional is NOT dropped by emptiness (the ToC section skips rule 2, :1489-1490, :537)', () => {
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

    it('the branch is not applied outside the ToC section (:1486-1493)', () => {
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
