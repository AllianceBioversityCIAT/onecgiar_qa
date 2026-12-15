import {
  CONFIRM_WITHIN_MS,
  confirmTitle,
  deadlinesToConfirm,
  localMoment,
  romeInstant,
  romeMinuteInstant,
  stepDeadline,
  timeUntil,
} from './step-deadline';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** 11 Dec 2026, 21:59 in Rome (CET, UTC+1). */
const NOW = Date.UTC(2026, 11, 11, 20, 59);

describe('step-deadline', () => {
  describe('romeInstant: a Rome wall minute as the real instant', () => {
    it('reads winter (CET, UTC+1) and summer (CEST, UTC+2) minutes', () => {
      expect(romeInstant('2026-12-11', '23:59')).toBe(Date.UTC(2026, 11, 11, 22, 59));
      expect(romeInstant('2026-07-06', '09:00')).toBe(Date.UTC(2026, 6, 6, 7, 0));
    });

    it('follows the clock change on its own day (29 Mar and 25 Oct 2026)', () => {
      expect(romeInstant('2026-03-29', '01:59')).toBe(Date.UTC(2026, 2, 29, 0, 59));
      expect(romeInstant('2026-03-29', '03:00')).toBe(Date.UTC(2026, 2, 29, 1, 0));
      expect(romeInstant('2026-10-25', '01:30')).toBe(Date.UTC(2026, 9, 24, 23, 30));
      expect(romeInstant('2026-10-25', '03:00')).toBe(Date.UTC(2026, 9, 25, 2, 0));
    });

    it('gives null for a day or time that is not real', () => {
      expect(romeInstant('2026-02-30', '10:00')).toBeNull();
      expect(romeInstant('', '10:00')).toBeNull();
      expect(romeInstant('2026-12-11', '24:00')).toBeNull();
      expect(romeInstant('2026-12-11', '')).toBeNull();
    });

    it('reads the RomeClock minute', () => {
      expect(romeMinuteInstant('2026-12-11T21:59')).toBe(NOW);
      expect(romeMinuteInstant('nonsense')).toBeNull();
    });
  });

  describe('timeUntil: how far away, never later than it really is', () => {
    it.each([
      [-1, 'already passed'],
      [0, 'in less than a minute'],
      [30_000, 'in less than a minute'],
      [MIN, 'in 1 minute'],
      [59 * MIN + 59_000, 'in 59 minutes'],
      [HOUR, 'in 1 hour'],
      [2 * HOUR, 'in 2 hours'],
      [2 * HOUR + 5 * MIN, 'in 2 hours 5 minutes'],
      [23 * HOUR + 59 * MIN, 'in 23 hours 59 minutes'],
      [DAY, 'in 1 day'],
      [DAY + HOUR, 'in 1 day 1 hour'],
      [DAY + 5 * HOUR + 40 * MIN, 'in 1 day 5 hours'],
      [2 * DAY, 'in 2 days'],
      [3 * DAY + 20 * HOUR, 'in 3 days'],
    ])('%d ms → %s', (ms, text) => {
      expect(timeUntil(ms)).toBe(text);
    });
  });

  describe('localMoment: the closing minute on the admin clock', () => {
    const close = Date.UTC(2026, 11, 11, 22, 59); // 23:59 CET in Rome

    it('names the day, the time and the zone (Bogotá, 6 hours behind Rome in December)', () => {
      expect(localMoment(close, NOW, 'America/Bogota', '2026-12-11', '23:59')).toEqual({
        text: 'Fri 11 Dec 2026, 17:59',
        zone: 'Bogota, GMT-5',
        dayWord: 'today',
        sameAsRome: false,
      });
    });

    it('says "tomorrow" when the close falls on the next day of the admin clock', () => {
      // 11 Dec, 19:00 in Tokyo; the close is 12 Dec, 07:59 there.
      expect(localMoment(close, Date.UTC(2026, 11, 11, 10, 0), 'Asia/Tokyo', '2026-12-11', '23:59')).toEqual({
        text: 'Sat 12 Dec 2026, 07:59',
        zone: 'Tokyo, GMT+9',
        dayWord: 'tomorrow',
        sameAsRome: false,
      });
    });

    it('marks an admin on Rome time, so the time is not repeated', () => {
      const m = localMoment(close, NOW, 'Europe/Rome', '2026-12-11', '23:59');
      expect(m.sameAsRome).toBe(true);
      expect(m.text).toBe('Fri 11 Dec 2026, 23:59');
    });

    it('no day word further away', () => {
      expect(localMoment(close + 3 * DAY, NOW, 'America/Bogota', '2026-12-14', '23:59').dayWord).toBe('');
    });
  });

  describe('stepDeadline', () => {
    const tz = 'America/Bogota';

    it('a closing moment far away: informs, no confirm step', () => {
      const d = stepDeadline({ step: 2, day: '18 Dec 2026', time: '23:59', saved: { day: '17 Dec 2026', time: '23:59' } }, NOW, tz)!;
      expect(d).toMatchObject({ step: 2, level: 'later', changed: true, confirm: false, left: 'in 7 days', rome: 'Fri 18 Dec 2026, 23:59 CET', local: 'Fri 18 Dec 2026, 17:59' });
    });

    it('a new closing moment under 24 hours away asks first', () => {
      const d = stepDeadline({ step: 1, day: '11 Dec 2026', time: '23:59', saved: { day: '20 Dec 2026', time: '23:59' } }, NOW, tz)!;
      expect(d).toMatchObject({ level: 'soon', changed: true, confirm: true, left: 'in 2 hours', dayWord: 'today' });
    });

    it('the threshold: 23 h 59 min asks, 24 h does not', () => {
      const saved = { day: '20 Dec 2026', time: '23:59' };
      expect(stepDeadline({ step: 1, day: '12 Dec 2026', time: '21:58', saved }, NOW, tz)!.confirm).toBe(true);
      expect(stepDeadline({ step: 1, day: '12 Dec 2026', time: '21:59', saved }, NOW, tz)!.confirm).toBe(false);
      expect(CONFIRM_WITHIN_MS).toBe(DAY);
    });

    it('an unchanged closing moment never asks, even when it is soon (the admin only renamed the step)', () => {
      const d = stepDeadline({ step: 1, day: '11 Dec 2026', time: '23:59', saved: { day: '11 Dec 2026', time: '23:59' } }, NOW, tz)!;
      expect(d).toMatchObject({ level: 'soon', changed: false, confirm: false });
    });

    it('the same minute typed another way is not a change (9 = 09:00)', () => {
      const d = stepDeadline({ step: 1, day: '11 Dec 2026', time: '23', saved: { day: '11 Dec 2026', time: '23:00' } }, NOW, tz)!;
      expect(d.changed).toBe(false);
    });

    it('a new step (nothing saved) counts as a change', () => {
      expect(stepDeadline({ step: 3, day: '12 Dec 2026', time: '09:00', saved: null }, NOW, tz)!).toMatchObject({ changed: true, confirm: true });
    });

    it('a moment that already passed is the strongest warning, and asks', () => {
      const d = stepDeadline({ step: 1, day: '11 Dec 2026', time: '20:00', saved: { day: '20 Dec 2026', time: '23:59' } }, NOW, tz)!;
      expect(d).toMatchObject({ level: 'past', confirm: true, left: 'already passed' });
    });

    it('a step without a closing time closes at 23:59, the server default', () => {
      const d = stepDeadline({ step: 1, day: '11 Dec 2026', time: '', saved: null }, NOW, tz)!;
      expect(d.rome).toBe('Fri 11 Dec 2026, 23:59 CET');
      expect(d.left).toBe('in 2 hours');
    });

    it('nothing to say without a readable closing day or time', () => {
      expect(stepDeadline({ step: 1, day: '', time: '23:59', saved: null }, NOW, tz)).toBeNull();
      expect(stepDeadline({ step: 1, day: '31 Feb 2026', time: '23:59', saved: null }, NOW, tz)).toBeNull();
      expect(stepDeadline({ step: 1, day: '11 Dec 2026', time: '25:00', saved: null }, NOW, tz)).toBeNull();
    });

    it('counts real hours across a clock change, not wall-clock hours', () => {
      // 24 Oct 2026 04:00 CEST (02:00Z) → 25 Oct 03:00 CET (02:00Z): 23 hours on the wall, 24 real hours.
      const at = (minute: string) => romeMinuteInstant(minute)!;
      const close = { step: 1, day: '25 Oct 2026', time: '03:00', saved: null };
      expect(stepDeadline(close, at('2026-10-24T04:00'), tz)!).toMatchObject({ confirm: false, left: 'in 1 day' });
      expect(stepDeadline(close, at('2026-10-24T04:01'), tz)!).toMatchObject({ confirm: true, left: 'in 23 hours 59 minutes' });
      // Spring: 28 Mar 03:30 CET → 29 Mar 03:00 CEST is 23.5 hours on the wall but 22.5 real hours.
      expect(stepDeadline({ step: 1, day: '29 Mar 2026', time: '03:00', saved: null }, at('2026-03-28T03:30'), tz)!.left).toBe('in 22 hours 30 minutes');
    });
  });

  describe('which steps the confirm step lists, and its title', () => {
    const tz = 'America/Bogota';
    const soon = stepDeadline({ step: 2, day: '11 Dec 2026', time: '23:59', saved: { day: '20 Dec 2026', time: '23:59' } }, NOW, tz);
    const far = stepDeadline({ step: 3, day: '24 Dec 2026', time: '23:59', saved: { day: '23 Dec 2026', time: '23:59' } }, NOW, tz);
    const soonUnchanged = stepDeadline({ step: 1, day: '11 Dec 2026', time: '22:30', saved: { day: '11 Dec 2026', time: '22:30' } }, NOW, tz);

    it('only the steps whose new closing moment is soon, never the soonest step the admin did not touch', () => {
      expect(deadlinesToConfirm([soonUnchanged, soon, far, null]).map((d) => d.step)).toEqual([2]);
    });

    it('one step: says which and when; several: how many', () => {
      expect(confirmTitle([soon!])).toBe('Step 2 closes in 2 hours');
      const past = stepDeadline({ step: 4, day: '11 Dec 2026', time: '08:00', saved: null }, NOW, tz)!;
      expect(confirmTitle([past])).toBe('The closing time of step 4 has already passed');
      const soonToo = stepDeadline({ step: 3, day: '12 Dec 2026', time: '10:00', saved: null }, NOW, tz)!;
      expect(confirmTitle([soon!, soonToo])).toBe('2 steps close within a day');
      // A passed one in the list: the title does not say "within a day" about it.
      expect(confirmTitle([soon!, past])).toBe('2 closing times are near or have already passed');
    });
  });
});
