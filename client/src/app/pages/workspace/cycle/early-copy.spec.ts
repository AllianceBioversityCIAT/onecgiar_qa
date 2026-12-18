import { EarlyUnavailableReason, LOAD_ERROR } from '../../../core/api/loads.models';
import { ApiError, CLIENT_ERROR } from '../../../core/http/api-envelope';
import { EARLY_COPY, EarlyCopy, EarlyKind, unavailableText } from './early-copy';
import { earlyMoveErrorMessage, earlyReasonText } from './load.copy';

// @akili-spec changes/round-two-move-existing-only (RTM-R-7, DD-6, DD-10, DD-11)
const FORBIDDEN = /move(d)? (ahead )?early|moving early|before their step opens|normal load/i;
const err = (code: string) => new ApiError({ status: 409, code, message: '' });
const readiness = (reason?: EarlyUnavailableReason, roundOneOpen?: number) =>
  ({ available: false, reason, roundOneOpen, target: null, cells: [], totals: {} }) as never;
const flat = (c: EarlyCopy): string[] => [
  c.title,
  c.action,
  c.willMove,
  c.howTitle,
  c.submit(0),
  c.submit(1),
  c.submit(5),
  c.yes,
  c.subtitle,
  c.back,
  c.waiting,
  c.groupHint,
  c.cellHint,
  c.matrixCaption,
  c.pickHint,
  c.noneReady,
  ...c.how,
  c.confirm(1),
  c.confirm(3),
  ...(c.movedToast ? [c.movedToast] : []),
  ...c.heroNotes('4').map((line) => line.map((p) => p.text).join('')),
];
const REASONS: EarlyUnavailableReason[] = ['STEP_NOT_PROGRAMS', 'ROUND_ONE_OPEN', 'NO_LEAD_STEP', 'WINDOW_CLOSED', 'CYCLE_CLOSED'];
const CODES = [
  LOAD_ERROR.EARLY_CELLS_NOT_READY,
  LOAD_ERROR.EARLY_STEP_NOT_PROGRAMS,
  LOAD_ERROR.EARLY_NO_LEAD_STEP,
  LOAD_ERROR.WINDOW_CLOSED,
  LOAD_ERROR.CYCLES_CLOSED,
];

describe('early copy', () => {
  describe('catch-up', () => {
    const c = EARLY_COPY['catch-up'];

    it('goes from step 2 to 3 like the step-three move', () => {
      expect([c.from, c.to]).toEqual([2, 3]);
    });

    it('never says "move early", "before their step opens" or "normal load"', () => {
      for (const text of flat(c)) expect(text).not.toMatch(FORBIDDEN);
    });

    it('says what it brings, what stays out and that it cannot be undone', () => {
      expect(c.title).toBe('Bring results into round 2');
      expect(c.action).toBe('Bring into round 2');
      expect(c.willMove).toBe('will enter');
      expect(c.howTitle).toBe('How bringing results into round 2 works');
      expect(c.submit(3)).toBe('Bring 3 results into round 2');
      expect(c.submit(1)).toBe('Bring 1 result into round 2');
      expect(c.submit(0)).toBe('Bring results into round 2');
      expect(c.yes).toBe('Yes, bring results');
      expect(c.confirm(2)).toBe('Bring 2 results into round 2 for the Lead assessors? Results not resubmitted stay out. This cannot be undone.');
      expect(c.how[3]).toBe('A move cannot be undone.');
      expect(c.how).toHaveLength(4);
      expect(c.movedToast).toBe('Results are entering round 2. Lead assessors can review them as they arrive.');
    });

    it('marks "now" as strong and the rest figure in the hero notes', () => {
      const [first, second] = c.heroNotes('4');
      expect(first).toEqual([{ text: 'Lead assessors can review them ' }, { text: 'now', strong: true }, { text: '.' }]);
      expect(second.map((p) => p.text).join('')).toBe('The other 4 stay in round 1 with their current status.');
      expect(second.find((p) => p.text === '4')?.figure).toBe(true);
    });

    it('words every unavailable reason', () => {
      for (const reason of REASONS) {
        const text = unavailableText('catch-up', readiness(reason, 2));
        expect(text).not.toMatch(FORBIDDEN);
        expect(text).toMatch(/round 2/);
      }
      expect(unavailableText('catch-up', readiness(undefined))).toBe('Results cannot be brought into round 2 right now.');
    });

    it('words every refusal code the step-three path can show', () => {
      for (const code of CODES) {
        const text = earlyMoveErrorMessage(err(code), 'catch-up');
        expect(text).not.toMatch(FORBIDDEN);
        expect(text).toMatch(/round 2|groups were refreshed/);
      }
      expect(earlyMoveErrorMessage(err(LOAD_ERROR.EARLY_STEP_NOT_PROGRAMS), 'catch-up')).toBe(
        'The Lead assessors step is no longer in progress, so results can no longer be brought into round 2.',
      );
      expect(earlyMoveErrorMessage(err(LOAD_ERROR.EARLY_CELLS_NOT_READY), 'catch-up')).toBe(
        'Some chosen groups have nothing left to bring: their results were taken meanwhile. The groups were refreshed: review them and try again.',
      );
      expect(earlyReasonText('ROUND_ONE_OPEN', 1, 'catch-up')).toBe(
        'Step 1 is still closing 1 result. Bringing results into round 2 opens once it finishes.',
      );
      expect(earlyReasonText('ROUND_ONE_OPEN', undefined, 'catch-up')).toBe(
        'Step 1 is still closing some results. Bringing results into round 2 opens once it finishes.',
      );
    });

    it('keeps the kind-neutral start codes as they are', () => {
      for (const code of [
        LOAD_ERROR.ROUND_ONE_OPEN,
        LOAD_ERROR.IDEMPOTENCY_IN_PROGRESS,
        LOAD_ERROR.IDEMPOTENCY_KEY_REUSED,
        LOAD_ERROR.TIMELINES_NOT_FOUND,
        CLIENT_ERROR.NETWORK,
      ]) {
        expect(earlyMoveErrorMessage(err(code), 'catch-up')).toBe(earlyMoveErrorMessage(err(code)));
      }
    });
  });

  describe("step-three and step-two keep today's literals", () => {
    it('step-three', () => {
      const c = EARLY_COPY['step-three'];
      expect([c.from, c.to]).toEqual([2, 3]);
      expect(c.title).toBe('Move results ahead early');
      expect(c.action).toBe('Move ahead early');
      expect(c.willMove).toBe('will move to');
      expect(c.howTitle).toBe('How moving ahead works');
      expect(c.submit(1)).toBe('Move 1 result');
      expect(c.submit(12)).toBe('Move 12 results');
      expect(c.submit(0)).toBe('Move results');
      expect(c.yes).toBe('Yes, move results');
      expect(c.movedToast).toBe('Results are moving to step 3. Lead assessors can review them as they arrive.');
      const [a, b] = c.heroNotes('4');
      expect(a.map((p) => p.text).join('')).toBe('Lead assessors can review them from today, before their step opens.');
      expect(a.find((p) => p.strong)?.text).toBe('from today');
      expect(b.map((p) => p.text).join('')).toBe('Programs can no longer respond on these results. The other 4 stay in step 2 with their dates.');
      expect(b.find((p) => p.figure)?.text).toBe('4');
    });

    it('step-two', () => {
      const c = EARLY_COPY['step-two'];
      expect([c.from, c.to]).toEqual([1, 2]);
      expect(c.title).toBe('Move results ahead early');
      expect(c.action).toBe('Move ahead early');
      expect(c.willMove).toBe('will move to');
      expect(c.howTitle).toBe('How moving ahead works');
      expect(c.submit(2)).toBe('Move 2 results');
      expect(c.yes).toBe('Yes, move results');
      const [a, b] = c.heroNotes('4');
      expect(a.map((p) => p.text).join('')).toBe('Their science program can respond from today, before step 2 opens.');
      expect(a.find((p) => p.strong)?.text).toBe('from today');
      expect(b.map((p) => p.text).join('')).toBe('Assessors can no longer work on these results. The other 4 stay in step 1 until it closes.');
    });

    it("step-three refusals are today's texts when no kind is given", () => {
      expect(earlyMoveErrorMessage(err(LOAD_ERROR.EARLY_STEP_NOT_PROGRAMS))).toBe(
        'Results can move early only while the programs step is in progress. Use a normal load in any other step.',
      );
      expect(earlyReasonText('ROUND_ONE_OPEN', 2)).toBe('Step 1 is still closing 2 results. Moving early opens once it finishes.');
      expect(unavailableText('step-three', readiness('STEP_NOT_PROGRAMS'))).toBe('Results can move early only while the programs step is in progress.');
    });
  });

  it('every kind fills every text field', () => {
    for (const kind of Object.keys(EARLY_COPY) as EarlyKind[]) expect(flat(EARLY_COPY[kind]).every((t) => typeof t === 'string' && t.length > 0)).toBe(true);
  });
});
