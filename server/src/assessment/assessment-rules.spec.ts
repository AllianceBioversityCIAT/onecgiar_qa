// @akili-spec assessment/step-1-assessment
import { describe, expect, it } from 'vitest';
import {
  closeOutcome,
  endAfterValidation,
  endOnFinish,
  unreviewedKeys,
  type CloseOutcome,
  type CoreFieldState,
} from './assessment-rules.js';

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
