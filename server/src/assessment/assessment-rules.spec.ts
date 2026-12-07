// @akili-spec assessment/step-1-assessment
import { describe, expect, it } from 'vitest';
import {
  autoEndAllowed,
  endAfterValidation,
  endOnFinish,
  firstEndApplies,
  secondAssessmentAccess,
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

  it('the last core going green never ends a commented result by itself', () => {
    expect(endAfterValidation([green('a')], true)).toBe('none');
    expect(endAfterValidation([green('a')], false)).toBe('quality_assessed');
  });
});

// @akili-spec changes/round-one-second-assessment (FR-1, FR-2, FR-5, DD-8)
// Expected values are literals from the spec: a first end exists only in round
// 1, on a marked assessment, while nobody ended it first.
describe('firstEndApplies (FR-2, design 7 write flow 3)', () => {
  it.each<[string, number, boolean, number | null, boolean]>([
    [
      'round 1, marked, no first end: this end is the first end',
      1,
      true,
      null,
      true,
    ],
    [
      'round 1, marked, first ended by 10: this end is the final end',
      1,
      true,
      10,
      false,
    ],
    [
      "round 1, unmarked, no first end: today's single end",
      1,
      false,
      null,
      false,
    ],
    [
      'round 1, unmarked, first end set (never stored): not a first end',
      1,
      false,
      10,
      false,
    ],
    [
      'round 2, marked, no first end: the flag never reaches round 2',
      2,
      true,
      null,
      false,
    ],
    ['round 2, marked, first end set: not a first end', 2, true, 10, false],
    ['round 2, unmarked, no first end', 2, false, null, false],
    ['round 2, unmarked, first end set', 2, false, 10, false],
  ])('%s', (_name, round, flag, firstEndedBy, expected) => {
    expect(firstEndApplies(round, flag, firstEndedBy)).toBe(expected);
  });
});

describe('autoEndAllowed (FR-5, DD-8)', () => {
  it.each<[string, number, number | null, boolean]>([
    ['round 1, no first end: the auto-end of FR-14 stays', 1, null, true],
    [
      'round 1, first ended by 10: the second reviewer ends explicitly',
      1,
      10,
      false,
    ],
    ['round 2, no first end: unchanged', 2, null, true],
    ['round 2, a first end value never present: unchanged', 2, 10, true],
  ])('%s', (_name, round, firstEndedBy, expected) => {
    expect(autoEndAllowed(round, firstEndedBy)).toBe(expected);
  });
});

describe('secondAssessmentAccess (FR-3, FR-9)', () => {
  const base = {
    round: 1,
    furtherAssessment: true,
    firstEndedById: null as number | null,
    userId: 10,
    writable: true,
    pending: true,
  };
  it('unmarked, no first end: the reviewer may set the flag, nothing waits', () => {
    expect(
      secondAssessmentAccess({ ...base, furtherAssessment: false }),
    ).toEqual({
      canSetFlag: true,
      canValidateFirst: false,
      awaitingSecond: false,
      isFirstEndReviewer: false,
    });
  });
  it('first ended by the caller: waiting, nothing to do, flagged as the first-end reviewer', () => {
    expect(secondAssessmentAccess({ ...base, firstEndedById: 10 })).toEqual({
      canSetFlag: false,
      canValidateFirst: false,
      awaitingSecond: true,
      isFirstEndReviewer: true,
    });
  });
  it('first ended by another reviewer: the caller may validate the first assessment', () => {
    expect(secondAssessmentAccess({ ...base, firstEndedById: 11 })).toEqual({
      canSetFlag: false,
      canValidateFirst: true,
      awaitingSecond: true,
      isFirstEndReviewer: false,
    });
  });
  it('a read-only view offers neither action, and still shows the waiting state', () => {
    expect(
      secondAssessmentAccess({ ...base, firstEndedById: 11, writable: false }),
    ).toEqual({
      canSetFlag: false,
      canValidateFirst: false,
      awaitingSecond: true,
      isFirstEndReviewer: false,
    });
    expect(
      secondAssessmentAccess({ ...base, writable: false }).canSetFlag,
    ).toBe(false);
  });
  it('round 2 never offers the flag nor a second assessment', () => {
    expect(secondAssessmentAccess({ ...base, round: 2 })).toEqual({
      canSetFlag: false,
      canValidateFirst: false,
      awaitingSecond: false,
      isFirstEndReviewer: false,
    });
  });
});

describe('secondAssessmentAccess after the final end (FR-9)', () => {
  it('a first-ended row that is no longer pending waits for nobody and blocks nobody', () => {
    expect(
      secondAssessmentAccess({
        round: 1,
        furtherAssessment: true,
        firstEndedById: 10,
        userId: 10,
        writable: false,
        pending: false,
      }),
    ).toEqual({
      canSetFlag: false,
      canValidateFirst: false,
      awaitingSecond: false,
      isFirstEndReviewer: false,
    });
  });
});
