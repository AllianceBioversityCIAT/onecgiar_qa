import { clearRangeLabel, clearableAfter, clearedDates, clearedNote, clearNextLabel, closingCollision, collisionMessage, latestCloseMessage, minuteBefore } from './step-collision';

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
