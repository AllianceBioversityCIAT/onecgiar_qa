// @akili-spec escalation/round-2
import { describe, expect, it } from 'vitest';
import { commentStates } from '../database/drizzle/schema/assessment-comments.js';
import {
  effectiveGreen,
  isActionable,
  isCarriedGreen,
  isDecidable,
  isDecisionRequired,
  isPpuDecidable,
  isTpbDecidable,
  tpbFieldGreen,
  undecidedCommentFields,
  type DecidableComment,
  type DecisionChoice,
  type RoundOneFacts,
  endRoundTwoAfterWrite,
  endRoundTwoOnFinish,
  type RoundTwoCoreFact,
  type RoundTwoFinishOutcome,
  type RoundTwoWriteOutcome,
} from './round-two-rules.js';

// Expected values are literals from FR-11 (*Escalated*, *Undecided*), FR-12 and
// FR-13 (*Regression*). The functions take core facts only: there is no input
// for a non-core field or comment, so none can change an outcome.

const green = (key: string): RoundTwoCoreFact => ({
  key,
  effectiveGreen: true,
  escalated: false,
});
const greyEscalated = (key: string): RoundTwoCoreFact => ({
  key,
  effectiveGreen: false,
  escalated: true,
});
const greyUndecided = (key: string): RoundTwoCoreFact => ({
  key,
  effectiveGreen: false,
  escalated: false,
});

describe('endRoundTwoOnFinish (FR-11, FR-12, FR-13)', () => {
  it.each<[string, RoundTwoCoreFact[], RoundTwoFinishOutcome]>([
    ['all core fields green', [green('F1'), green('F2')], 'quality_assessed'],
    [
      'grey F2 with an escalate decision (FR-11 Escalated)',
      [green('F1'), greyEscalated('F2')],
      'escalated',
    ],
    [
      'grey F2 without an escalate decision (FR-11 Undecided, FR-13 Regression)',
      [green('F1'), greyUndecided('F2')],
      { error: 'core_undecided', fieldKeys: ['F2'] },
    ],
    [
      'every undecided key is named, in the order given',
      [greyUndecided('F3'), greyEscalated('F2'), greyUndecided('F1')],
      { error: 'core_undecided', fieldKeys: ['F3', 'F1'] },
    ],
    ['no core field at all (FR-12)', [], 'quality_assessed'],
  ])('%s', (_name, core, expected) => {
    expect(endRoundTwoOnFinish(core)).toEqual(expected);
  });

  it('never returns `returned` (FR-13)', () => {
    const outcomes = [
      endRoundTwoOnFinish([greyEscalated('F1')]),
      endRoundTwoOnFinish([greyUndecided('F1')]),
      endRoundTwoOnFinish([green('F1')]),
      endRoundTwoOnFinish([]),
    ];
    expect(outcomes).not.toContain('returned');
  });
});

describe('endRoundTwoAfterWrite (FR-12)', () => {
  it.each<[string, RoundTwoCoreFact[], RoundTwoWriteOutcome]>([
    ['all core fields green', [green('F1'), green('F2')], 'quality_assessed'],
    [
      'a grey core field stays open',
      [green('F1'), greyUndecided('F2')],
      'none',
    ],
    [
      'a grey core field with an escalate decision stays open',
      [green('F1'), greyEscalated('F2')],
      'none',
    ],
    ['no core field never ends by itself', [], 'none'],
  ])('%s', (_name, core, expected) => {
    expect(endRoundTwoAfterWrite(core)).toBe(expected);
  });
});

describe('isActionable (FR-3, design 7)', () => {
  it.each([
    ['assessed', true, true],
    ['assessed', false, false],
    ['view_only', true, false],
    ['view_only', false, false],
    ['hidden', true, false],
  ])('%s with isCore=%s is actionable=%s', (visibility, isCore, expected) => {
    expect(isActionable({ visibility, isCore })).toBe(expected);
  });
});

// FR-7 and DD-4, literals from the spec: the stored row wins; with none, a
// field is green only when it was green in round 1, carries no round-1 comment
// and is not in `changed_fields`.
describe('effectiveGreen and isCarriedGreen (FR-7, DD-4)', () => {
  const facts = (over: Partial<RoundOneFacts> = {}): RoundOneFacts => ({
    green: true,
    commented: false,
    changed: false,
    ...over,
  });

  it.each<
    [string, boolean | undefined, Partial<RoundOneFacts>, boolean, boolean]
  >([
    // [name, stored, round-1 facts, effective green, carried]
    ['carried green: green, uncommented, unchanged', undefined, {}, true, true],
    [
      'a changed field is not carried (FR-7 BUT)',
      undefined,
      { changed: true },
      false,
      false,
    ],
    [
      'a round-1 comment blocks the carry',
      undefined,
      { commented: true },
      false,
      false,
    ],
    [
      'grey in round 1 is not carried',
      undefined,
      { green: false },
      false,
      false,
    ],
    [
      'the Lead un-greened it: the stored false wins over the carry',
      false,
      {},
      false,
      false,
    ],
    [
      'the Lead greened a changed field (FR-7 Accepted and corrected)',
      true,
      { changed: true, green: false },
      true,
      false,
    ],
    [
      'stored green on a carry-eligible field is the Lead own mark, not carried',
      true,
      {},
      true,
      false,
    ],
  ])('%s', (_name, stored, over, green, carried) => {
    expect(effectiveGreen(stored, facts(over))).toBe(green);
    expect(isCarriedGreen(stored, facts(over))).toBe(carried);
  });
});

// Design 7, `isDecidable` row. The table walks every comment state for a
// round-1 comment so a state added later has to be chosen here.
describe('isDecidable (FR-4, FR-8, design 7)', () => {
  const core = { visibility: 'assessed', isCore: true };
  const comment = (over: Partial<DecidableComment> = {}): DecidableComment => ({
    origin: 'round_one',
    state: 'disagreed',
    deleted: false,
    ...over,
  });
  const both: DecisionChoice[] = ['agree_program', 'escalate'];
  const LEAD = 'LEAD_ASSESSOR';

  it.each(
    commentStates.map((state) => [
      state,
      ['disagreed', 'open', 'clarification_requested'].includes(state)
        ? both
        : ['accepted', 'accepted_with_comment'].includes(state)
          ? ['escalate']
          : [],
    ]) as Array<[string, DecisionChoice[]]>,
  )('a round-1 comment in state %s gives %j to the Lead', (state, expected) => {
    expect(isDecidable(comment({ state: state as never }), core, LEAD, 'core', false)).toEqual(
      expected,
    );
  });

  it('a deleted round-1 comment gives none', () => {
    expect(isDecidable(comment({ deleted: true }), core, LEAD, 'core', false)).toEqual([]);
  });

  it('a field that is not actionable gives none', () => {
    expect(
      isDecidable(comment(), { visibility: 'assessed', isCore: false }, LEAD, 'core', false),
    ).toEqual([]);
    expect(
      isDecidable(comment(), { visibility: 'view_only', isCore: true }, LEAD, 'core', false),
    ).toEqual([]);
  });

  it.each([['ASSESSOR'], ['TPB'], ['PPU'], ['ADMIN'], [null]])(
    'a caller that is not the Lead (%s) gets none',
    (role) => {
      expect(isDecidable(comment(), core, role, 'core', false)).toEqual([]);
    },
  );

  it.each<[string, Partial<DecidableComment>, DecisionChoice[]]>([
    ['own open comment', { state: 'open' }, ['escalate']],
    ['own withdrawn comment', { state: 'withdrawn' }, []],
    ['own escalated comment (after the end)', { state: 'escalated' }, []],
    ['own deleted comment', { state: 'open', deleted: true }, []],
  ])('the Lead own round-2 comment: %s', (_name, over, expected) => {
    expect(
      isDecidable(comment({ origin: 'lead_round_two', ...over }), core, LEAD, 'core', false),
    ).toEqual(expected);
  });
});

// @akili-spec changes/lead-review-mg-feedback (LRM-R-1, LRM-R-2, LRM-R-4, design 7.1)
describe('accepted comments: escalable, never required (LRM-R-1, LRM-R-2)', () => {
  const LEAD = 'LEAD_ASSESSOR';
  const coreField = { visibility: 'assessed', isCore: true };
  const nonCoreField = { visibility: 'assessed', isCore: false };
  const round1 = (state: string, deleted = false): DecidableComment => ({
    origin: 'round_one',
    state: state as never,
    deleted,
  });

  it.each<[string, 'core' | 'non-core', 'core' | 'all', boolean, DecisionChoice[]]>([
    ['accepted', 'core', 'core', false, ['escalate']],
    ['accepted', 'core', 'all', false, ['escalate']],
    ['accepted_with_comment', 'core', 'core', false, ['escalate']],
    ['accepted_with_comment', 'core', 'all', false, ['escalate']],
    ['accepted', 'non-core', 'core', false, []],
    ['accepted', 'non-core', 'all', false, []],
    ['accepted_with_comment', 'non-core', 'core', false, []],
    ['accepted_with_comment', 'non-core', 'all', false, []],
    ['accepted', 'core', 'core', true, []],
    ['accepted_with_comment', 'core', 'all', true, []],
    // required states keep their rule on a non-core field under scope all
    ['disagreed', 'non-core', 'all', false, ['agree_program']],
  ])('%s on a %s field, scope %s, deleted=%s gives %j', (state, kind, scope, deleted, expected) => {
    const field = kind === 'core' ? coreField : nonCoreField;
    expect(isDecidable(round1(state, deleted), field, LEAD, scope, false)).toEqual(
      expected,
    );
  });

  it.each([['TPB'], ['PPU'], ['ASSESSOR'], ['ADMIN'], [null]])(
    'an accepted comment gives none to %s',
    (role) => {
      expect(isDecidable(round1('accepted'), coreField, role, 'core', false)).toEqual([]);
      expect(isDecidable(round1('accepted_with_comment'), coreField, role, 'core', false)).toEqual([]);
    },
  );

  it.each<[string, boolean]>(
    commentStates.map((state) => [
      state,
      ['disagreed', 'open', 'clarification_requested'].includes(state),
    ]) as Array<[string, boolean]>,
  )('isDecisionRequired(%s) is %s', (state, expected) => {
    expect(isDecisionRequired(state as never)).toBe(expected);
  });

  describe('undecidedCommentFields', () => {
    const keys = new Set(['F', 'G']);

    it('ignores an undecided accepted comment', () => {
      expect(
        undecidedCommentFields(
          [
            { id: 1, fieldKey: 'F', state: 'accepted' },
            { id: 2, fieldKey: 'G', state: 'accepted_with_comment' },
          ],
          new Set(),
          keys,
        ),
      ).toEqual([]);
    });

    it('still reports an undecided disagreed comment, and only on its field', () => {
      expect(
        undecidedCommentFields(
          [
            { id: 1, fieldKey: 'F', state: 'accepted' },
            { id: 2, fieldKey: 'G', state: 'disagreed' },
          ],
          new Set(),
          keys,
        ),
      ).toEqual(['G']);
    });

    it('a decided disagreed comment no longer blocks', () => {
      expect(
        undecidedCommentFields(
          [
            { id: 1, fieldKey: 'F', state: 'accepted' },
            { id: 2, fieldKey: 'F', state: 'disagreed' },
          ],
          new Set([2]),
          keys,
        ),
      ).toEqual([]);
    });
  });
});

// @akili-spec changes/lead-not-implemented-highlight (LNI-R-1, LNI-R-2, LNI-R-4, LNI-R-5, DD-4, DD-6)
describe('not_implemented rules (LNI-R-1, LNI-R-2, LNI-R-4, LNI-R-5)', () => {
  const LEAD = 'LEAD_ASSESSOR';
  const coreField = { visibility: 'assessed', isCore: true };
  const nonCoreField = { visibility: 'assessed', isCore: false };

  // state x field kind x origin x deleted x role x timelineHasPpuStep (DD-6)
  type Row = [
    string,
    'round_one' | 'lead_round_two',
    'core' | 'non-core',
    boolean,
    string | null,
    boolean,
    DecisionChoice[],
  ];
  const rows: Row[] = [];
  const states = [
    'accepted',
    'accepted_with_comment',
    'disagreed',
    'open',
    'clarification_requested',
  ];
  const roles: Array<string | null> = [LEAD, 'TPB', 'PPU', null];
  for (const state of states) {
    for (const kind of ['core', 'non-core'] as const) {
      for (const origin of ['round_one', 'lead_round_two'] as const) {
        for (const deleted of [false, true]) {
          for (const role of roles) {
            for (const ppu of [true, false]) {
              let expected: DecisionChoice[] = [];
              if (role === LEAD && !deleted) {
                if (origin === 'lead_round_two') {
                  expected =
                    state === 'open' && kind === 'core' ? ['escalate'] : [];
                } else if (state.startsWith('accepted')) {
                  expected =
                    kind === 'core'
                      ? ppu
                        ? ['escalate', 'not_implemented']
                        : ['escalate']
                      : [];
                } else {
                  expected =
                    kind === 'core'
                      ? ['agree_program', 'escalate']
                      : ['agree_program'];
                }
              }
              rows.push([state, origin, kind, deleted, role, ppu, expected]);
            }
          }
        }
      }
    }
  }

  it.each(rows)(
    'isDecidable: %s, %s, %s field, deleted=%s, role %s, timelineHasPpuStep=%s gives %j',
    (state, origin, kind, deleted, role, ppu, expected) => {
      const comment: DecidableComment = {
        origin,
        state: state as never,
        deleted,
      };
      const field = kind === 'core' ? coreField : nonCoreField;
      expect(isDecidable(comment, field, role, 'all', ppu)).toEqual(expected);
    },
  );

  it('an accepted core comment offers not_implemented only when the timeline has a PPU step (DD-6)', () => {
    const accepted: DecidableComment = {
      origin: 'round_one',
      state: 'accepted',
      deleted: false,
    };
    expect(isDecidable(accepted, coreField, LEAD, 'all', true)).toEqual([
      'escalate',
      'not_implemented',
    ]);
    expect(isDecidable(accepted, coreField, LEAD, 'all', false)).toEqual([
      'escalate',
    ]);
  });

  describe('isPpuDecidable (LNI-R-5)', () => {
    const ppu = (state: string) =>
      isPpuDecidable({ state: state as never, deleted: false }, coreField, 'PPU');
    it('accepts not_implemented', () => {
      expect(ppu('not_implemented')).toEqual(['ppu_done']);
    });
    it('still accepts tpb_sided_assessor', () => {
      expect(ppu('tpb_sided_assessor')).toEqual(['ppu_done']);
    });
    it('does not accept escalated', () => {
      expect(ppu('escalated')).toEqual([]);
    });
  });

  it('isTpbDecidable offers the TPB nothing on a not_implemented comment (LNI-R-4)', () => {
    expect(
      isTpbDecidable(
        { state: 'not_implemented', deleted: false },
        coreField,
        'TPB',
      ),
    ).toEqual([]);
  });

  describe('tpbFieldGreen with a live not_implemented case (LNI-R-2)', () => {
    const agreed = { commentId: 1, fieldKey: 'f', decision: 'tpb_agree_program' };
    it('is false with no escalated item when a not_implemented case is live', () => {
      expect(tpbFieldGreen([], true)).toBe(false);
    });
    it('stays null with no item and no live not_implemented case', () => {
      expect(tpbFieldGreen([], false)).toBeNull();
    });
    it('is false when every item sides with the program but a not_implemented case is live', () => {
      expect(tpbFieldGreen([agreed], true)).toBe(false);
    });
    it('is true when every item sides with the program and no case is live', () => {
      expect(tpbFieldGreen([agreed], false)).toBe(true);
    });
  });
});
