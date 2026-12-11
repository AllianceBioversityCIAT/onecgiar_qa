import {
  canShift,
  clearRangeLabel,
  clearableAfter,
  clearedDates,
  clearedNote,
  clearNextLabel,
  closingCollision,
  closingShift,
  collisionMessage,
  latestCloseMessage,
  minuteBefore,
  shiftAmount,
  shiftLabel,
  shiftPrompt,
  shiftReachesPast,
  shiftedDates,
  shiftedNote,
} from './step-collision';

const row = (start: string, end: string, startTime = '00:00', endTime = '23:59') => ({ start, end, startTime, endTime });

describe('step collision (a closing that runs into the next opening)', () => {
  it('names the next step, its opening in Rome with the zone, and the latest valid closing', () => {
    const rows = [row('01 Dec 2026', '15 Dec 2026', '00:00', '10:00'), row('15 Dec 2026', '20 Dec 2026'), row('21 Dec 2026', '30 Dec 2026')];
    const c = closingCollision(rows, 0)!;
    expect(c).toEqual({ step: 1, next: 2, nextOpens: '15 Dec 2026, 00:00 CET', latestClose: '14 Dec 2026, 23:59 CET' });
    expect(collisionMessage(c)).toBe('Step 1 closes on or after step 2 opens (15 Dec 2026, 00:00 CET).');
    expect(latestCloseMessage(c)).toBe('Latest valid closing: 14 Dec 2026, 23:59 CET.');
    expect(closingCollision(rows, 1)).toBeNull();
  });

  it('a closing on the very minute the next step opens collides too (the server needs it strictly before)', () => {
    const c = closingCollision([row('01 Jul 2027', '10 Jul 2027', '00:00', '12:00'), row('10 Jul 2027', '20 Jul 2027', '12:00')], 0)!;
    expect(c.nextOpens).toBe('10 Jul 2027, 12:00 CEST');
    expect(c.latestClose).toBe('10 Jul 2027, 11:59 CEST');
  });

  it('no collision when the next opening comes after, is empty, or is mistyped (it keeps its own message)', () => {
    expect(closingCollision([row('01 Dec 2026', '14 Dec 2026'), row('15 Dec 2026', '20 Dec 2026')], 0)).toBeNull();
    expect(closingCollision([row('01 Dec 2026', '14 Dec 2026'), row('', '')], 0)).toBeNull();
    expect(closingCollision([row('01 Dec 2026', '14 Dec 2026'), row('31 Feb 2026', '20 Dec 2026')], 0)).toBeNull();
  });

  it('a closing before its own opening is told first, not as a collision', () => {
    expect(closingCollision([row('10 Dec 2026', '05 Dec 2026'), row('01 Dec 2026', '20 Dec 2026')], 0)).toBeNull();
  });

  it('the minute before crosses midnight and the year', () => {
    expect(minuteBefore('2027-01-01T00:00')).toBe('2026-12-31T23:59');
    expect(minuteBefore('2027-03-01T00:00')).toBe('2027-02-28T23:59');
    expect(minuteBefore('2027-03-01T09:30')).toBe('2027-03-01T09:29');
  });

  it('only the run of not-yet-open steps right after can be cleared', () => {
    expect(clearableAfter(0, [false, true, true, true])).toEqual([1, 2, 3]);
    expect(clearableAfter(1, [false, false, true, true])).toEqual([2, 3]);
    expect(clearableAfter(0, [true, false, true])).toEqual([]);
    expect(clearableAfter(2, [true, true, true])).toEqual([]);
  });

  it('labels and the cleared row', () => {
    expect(clearNextLabel(1)).toBe('Clear step 2 dates');
    expect(clearRangeLabel([1, 2, 3])).toBe('Clear dates of steps 2–4');
    expect(clearedNote([1])).toBe('Step 2 dates cleared. Enter them again, then save.');
    expect(clearedNote([1, 2, 3])).toBe('Steps 2–4 dates cleared. Enter them again, then save.');
    expect(clearedDates({ name: 'X', start: '15 Dec 2026', end: '20 Dec 2026', startTime: '09:00', endTime: '17:00', batch: true })).toEqual({
      name: 'X',
      start: '',
      end: '',
      startTime: '00:00',
      endTime: '23:59',
      batch: true,
    });
  });
});

describe('moving later steps with a closing (MG via Ángel, 11-Dec)', () => {
  it('measures the closing change in calendar minutes, both ways; unreadable = 0', () => {
    expect(closingShift(row('', '14 Dec 2026'), row('', '16 Dec 2026'))).toBe(2880);
    expect(closingShift(row('', '14 Dec 2026', '00:00', '23:59'), row('', '14 Dec 2026', '00:00', '12:00'))).toBe(-719);
    expect(closingShift(row('', '14 Dec 2026'), row('', ''))).toBe(0);
  });

  it('moves opening and closing together (length kept), across months, years and the summer-time change', () => {
    expect(shiftedDates(row('30 Dec 2026', '31 Dec 2026', '00:00', '23:59'), 1440)).toEqual(row('31 Dec 2026', '01 Jan 2027', '00:00', '23:59'));
    expect(shiftedDates(row('01 Mar 2027', '05 Mar 2027', '12:01', '12:00'), -1441)).toEqual(row('28 Feb 2027', '04 Mar 2027', '12:00', '11:59'));
    // 28 Mar 2027 is the summer-time change in Rome: the wall clock moves, the hour stays.
    expect(shiftedDates(row('27 Mar 2027', '27 Mar 2027', '00:00', '23:59'), 1440)).toEqual(row('28 Mar 2027', '28 Mar 2027', '00:00', '23:59'));
    expect(shiftedDates(row('', '05 Mar 2027'), 1440)).toEqual(row('', '05 Mar 2027'));
    expect(canShift(row('', '05 Mar 2027'))).toBe(false);
    expect(canShift(row('01 Mar 2027', '05 Mar 2027'))).toBe(true);
  });

  it('says the amount and the steps in plain words', () => {
    expect(shiftAmount(1440)).toBe('+1 day');
    expect(shiftAmount(-2880)).toBe('−2 days');
    expect(shiftAmount(1440 + 270)).toBe('+1 day 4 h 30 min');
    expect(shiftAmount(30)).toBe('+30 min');
    expect(shiftLabel([2], 1440)).toBe('Move step 3 too (+1 day)');
    expect(shiftLabel([1, 2, 3], -2880)).toBe('Move steps 2–4 too (−2 days)');
    expect(shiftPrompt(0, [1, 2, 3], 2880)).toBe('Step 1 now closes 2 days later. Move steps 2–4 by the same amount, keeping their lengths?');
    expect(shiftPrompt(1, [2], -60)).toBe('Step 2 now closes 1 h earlier. Move step 3 by the same amount, keeping its length?');
    expect(shiftedNote([1, 2, 3], 1440)).toBe('Steps 2–4 moved +1 day. Check them, then save.');
    expect(shiftedNote([2], -60)).toBe('Step 3 moved −1 h. Check it, then save.');
  });
});

describe('moving earlier never reaches now', () => {
  const rows = [row('01 Dec 2026', '14 Dec 2026'), row('15 Dec 2026', '20 Dec 2026'), row('21 Dec 2026', '24 Dec 2026')];
  it('is refused when a moved opening lands at or before now; later moves are always fine', () => {
    expect(shiftReachesPast(rows, [1, 2], -4 * 1440, '2026-12-11T09:00')).toBe(true);
    expect(shiftReachesPast(rows, [1, 2], -3 * 1440, '2026-12-11T09:00')).toBe(false);
    expect(shiftReachesPast(rows, [1, 2], 2 * 1440, '2026-12-30T00:00')).toBe(false);
  });
});
