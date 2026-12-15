// F-051 by round (Yeck with Ángel, 11-Dec-2026): the finder lists every comment of the result, grouped by round, and its
// number is the Results column «Comments» of the same result. Fixture: 10182 / timeline 50 as qatest answers it.
import { AssessmentView } from '../../../core/api/assessment.models';
import { comment } from './review.api-fixture';
import { ROUND_ONE_ORDER, ROUND_TWO_AUTHOR, ROW_10182, TESTER, roundOne10182, roundTwo10182 } from './review.comment-finder-fixture';
import { withField } from './review.round2-fixture';
import { commentFinderGroups, commentFinderTotal } from './review.mapper';

/** Someone else than both authors of 10182 (the Lead reading it). */
const READER = 2001;

const ids = (view: AssessmentView, other: AssessmentView | null, me: number | null = READER) =>
  commentFinderGroups(view, other, me).map((g) => [g.round, g.items.map((i) => i.commentId)]);

describe('commentFinderGroups (F-051 by round)', () => {
  it('round 2 with round 1 loaded: Round 1 holds the 7 comments in round-1 page order, Round 2 the round-2 one', () => {
    expect(ids(roundTwo10182(), roundOne10182())).toEqual([
      [1, [...ROUND_ONE_ORDER]],
      [2, [68]],
    ]);
  });

  it('its total is the Results column «Comments» of the same result (8)', () => {
    expect(commentFinderTotal(commentFinderGroups(roundTwo10182(), roundOne10182(), READER))).toBe(ROW_10182.comments);
  });

  it('a round-1 comment the round-2 page shows in the card (escalated) is listed once and opens on this page; the rest open round 1', () => {
    const [one, two] = commentFinderGroups(roundTwo10182(), roundOne10182(), READER);
    const via = new Map(one.items.map((i) => [i.commentId, i.via]));
    expect(via.get(33)).toBe('thread');
    expect(via.get(39)).toBe('thread');
    for (const id of [34, 36, 35, 37, 38]) expect(via.get(id)).toBeNull();
    expect(two.items[0]).toMatchObject({ commentId: 68, via: 'drawer', round: 2, key: 'general.result_level', who: 'Assessor MC', mine: false });
    expect(one.items.find((i) => i.commentId === 34)).toMatchObject({ key: 'general.description', fieldLabel: 'Description of Result', section: 'General information', who: 'QA Tester', excerpt: 'More detail pls' });
  });

  it('the reader own comments are listed too, marked "You" (the Results count includes them)', () => {
    const [, two] = commentFinderGroups(roundTwo10182(), roundOne10182(), ROUND_TWO_AUTHOR.id);
    expect(two.items[0]).toMatchObject({ commentId: 68, who: 'You', mine: true });
    expect(commentFinderTotal(commentFinderGroups(roundTwo10182(), roundOne10182(), ROUND_TWO_AUTHOR.id))).toBe(ROW_10182.comments);
  });

  it('round 1 not loaded (failed or still on its way): only what the round-2 page holds, still grouped by round', () => {
    expect(ids(roundTwo10182(), null)).toEqual([
      [1, [33, 39]],
      [2, [68]],
    ]);
  });

  it('round 1 on screen with round 2 known (the Admin switched): the same 8, the round-1 ones open here, 68 opens round 2', () => {
    const groups = commentFinderGroups(roundOne10182(), roundTwo10182(), READER);
    expect(groups.map((g) => [g.round, g.items.map((i) => i.commentId)])).toEqual([
      [1, [...ROUND_ONE_ORDER]],
      [2, [68]],
    ]);
    expect(groups[0].items.every((i) => i.via === 'drawer')).toBe(true);
    expect(groups[1].items[0].via).toBeNull();
    expect(commentFinderTotal(groups)).toBe(ROW_10182.comments);
  });

  it('round 1 alone (no later round): one group, every standing comment of the page, the reader own ones as "You"', () => {
    const groups = commentFinderGroups(roundOne10182(), null, TESTER.id);
    expect(groups.map((g) => g.round)).toEqual([1]);
    expect(groups[0].items.map((i) => i.commentId)).toEqual([...ROUND_ONE_ORDER]);
    expect(groups[0].items.every((i) => i.who === 'You' && i.mine)).toBe(true);
  });

  it('a withdrawn comment is in no group and in no total (the Results count skips it too), in either view', () => {
    const one = withField('general.description', (f) => ({ ...f, comments: f.comments.map((c) => ({ ...c, state: 'withdrawn' as const, withdrawnAt: '2026-12-01T10:00:00.000Z' })) }), roundOne10182());
    const two = withField('general.result_level', (f) => ({ ...f, comments: [...f.comments, comment({ id: 69, fieldKey: 'general.result_level', author: ROUND_TWO_AUTHOR, round: 2, state: 'withdrawn' })] }), roundTwo10182());
    const groups = commentFinderGroups(two, one, READER);
    expect(groups.flatMap((g) => g.items.map((i) => i.commentId))).not.toContain(34);
    expect(groups.flatMap((g) => g.items.map((i) => i.commentId))).not.toContain(69);
    expect(commentFinderTotal(groups)).toBe(ROW_10182.comments - 1);
  });

  it('a round with nothing standing gives no group', () => {
    const empty = roundTwo10182({ sections: roundTwo10182().sections.map((s) => ({ ...s, fields: s.fields.map((f) => ({ ...f, comments: [], thread: [] })) })) });
    expect(ids(empty, roundOne10182()).map(([round]) => round)).toEqual([1]);
  });
});
