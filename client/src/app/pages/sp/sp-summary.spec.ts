import { SpResultRow } from '../../core/api/sp.models';
import { donutSegments, summarizeResults, toggleSlice } from './sp-summary';

const row = (over: Partial<SpResultRow> = {}): SpResultRow => ({
  resultCode: 1,
  title: 'A result',
  updated: false,
  resultType: { key: 'KP', label: 'Knowledge product' },
  comments: 0,
  answered: 0,
  status: 'pending',
  ...over,
});

// QA-23 (Ángel's list, 14-Dec): how many results have comments, how many comments in total, and the results by QA status.
describe('summarizeResults', () => {
  it('counts the results, the ones with comments, the comments and the answered ones', () => {
    const s = summarizeResults([
      row({ resultCode: 1, comments: 3, answered: 1 }),
      row({ resultCode: 2, comments: 0, answered: 0 }),
      row({ resultCode: 3, comments: 5, answered: 5 }),
    ]);
    expect(s).toMatchObject({ results: 3, withComments: 2, comments: 8, answered: 6 });
  });

  it('an empty list is all zeros and no slices', () => {
    expect(summarizeResults([])).toEqual({ results: 0, withComments: 0, comments: 0, answered: 0, slices: [] });
  });

  it('one slice per status present, labelled like the table badges, in a fixed order (never by count)', () => {
    const s = summarizeResults([
      row({ resultCode: 1, status: 'pending' }),
      row({ resultCode: 2, status: 'returned_to_program' }),
      row({ resultCode: 3, status: 'returned_to_program' }),
      row({ resultCode: 4, status: 'returned_to_program' }),
      row({ resultCode: 5, status: 'quality_assessed' }),
    ]);
    expect(s.slices.map((x) => [x.label, x.count])).toEqual([
      ['Quality Assessed', 1],
      ['Returned to program', 3],
      ['Pending', 1],
    ]);
    expect(s.slices.map((x) => x.percent)).toEqual(['20%', '60%', '20%']);
    expect(s.slices.reduce((sum, x) => sum + x.share, 0)).toBeCloseTo(1);
  });

  it('the program reads not_finished as Pending: it joins the Pending slice (FR-9), never its own name', () => {
    const s = summarizeResults([row({ resultCode: 1, status: 'pending' }), row({ resultCode: 2, status: 'not_finished' })]);
    expect(s.slices.map((x) => [x.label, x.count])).toEqual([['Pending', 2]]);
  });

  it('a row without a QA status is "Not started", last', () => {
    const s = summarizeResults([row({ resultCode: 1, status: null }), row({ resultCode: 2, status: 'quality_assessed' })]);
    expect(s.slices.map((x) => x.label)).toEqual(['Quality Assessed', 'Not started']);
  });

  it('each status keeps its own colour whatever else is in the list (the colour follows the status, not its rank)', () => {
    const alone = summarizeResults([row({ status: 'returned_to_program' })]).slices[0].color;
    const mixed = summarizeResults([row({ resultCode: 1, status: 'quality_assessed' }), row({ resultCode: 2, status: 'returned_to_program' })]).slices[1].color;
    expect(alone).toBe(mixed);
    expect(alone).toMatch(/^var\(--/);
  });

  it('the statuses out of the process and Not started share one neutral tone at 3:1 on the card; Pending keeps its own', () => {
    // Measured with the dataviz validator: the neutral mix reads 3.35:1 on the light card and 4.01:1 on the dark one
    // (the old --border-strong / --surface-6 read 1.5:1 and 1.4:1); Pending's slate is 27 ΔE (light) / 23 ΔE (dark) away.
    const neutral = 'color-mix(in oklab, var(--text-4) 72%, var(--surface))';
    const colorOf = (status: SpResultRow['status']): string => summarizeResults([row({ status })]).slices[0].color;
    for (const status of ['auto_validated', 'removed', 'removed_not_submitted', null] as const) expect(colorOf(status)).toBe(neutral);
    expect(colorOf('pending')).toBe('var(--st-pending-fg)');
  });

  it('a slice picked in the overview: only its statuses, picked again it lets them go; Pending also holds not_finished', () => {
    const offered = ['pending', 'not_finished', 'quality_assessed', 'returned_to_program'];
    expect(toggleSlice('returned_to_program', offered, [])).toEqual(['returned_to_program']);
    expect(toggleSlice('quality_assessed', offered, ['returned_to_program'])).toEqual(['quality_assessed']);
    expect(toggleSlice('returned_to_program', offered, ['quality_assessed', 'returned_to_program'])).toEqual(['quality_assessed']);
    expect(toggleSlice('pending', offered, [])).toEqual(['pending', 'not_finished']);
    expect(toggleSlice('pending', offered, ['not_finished'])).toEqual([]);
    expect(toggleSlice('pending', ['pending'], [])).toEqual(['pending']);
    // Nothing the filter offers: the pick changes nothing (Not started has no status to send).
    expect(toggleSlice('none', offered, ['quality_assessed'])).toEqual(['quality_assessed']);
    expect(toggleSlice('unresolved', offered, [])).toEqual([]);
  });

  it('a share under 1% still reads "<1%", never "0%"', () => {
    // 1 of 250 = 0.4%, which rounds to 0.
    const rows = [row({ resultCode: 0, status: 'quality_assessed' }), ...Array.from({ length: 249 }, (_, i) => row({ resultCode: i + 1 }))];
    expect(summarizeResults(rows).slices[0].percent).toBe('<1%');
  });
});

describe('donutSegments', () => {
  const r = 10;
  const c = 2 * Math.PI * r;

  it('one slice draws the whole ring, with no gap', () => {
    const [only] = donutSegments([1], r, 2);
    expect(only.dash).toBeCloseTo(c);
    expect(only.offset).toBe(0);
  });

  it('several slices start where the previous ended, each one a 2px gap shorter', () => {
    const segs = donutSegments([0.5, 0.25, 0.25], r, 2);
    expect(segs.map((s) => s.dash)).toEqual([c / 2 - 2, c / 4 - 2, c / 4 - 2].map((x) => expect.closeTo(x)));
    expect(segs.map((s) => s.offset)).toEqual([0, -c / 2, (-3 * c) / 4].map((x) => expect.closeTo(x)));
    for (const s of segs) expect(s.gap).toBeCloseTo(c - s.dash);
  });

  it('a slice thinner than the gap draws nothing instead of a negative length', () => {
    const segs = donutSegments([0.999, 0.001], r, 2);
    expect(segs[1].dash).toBe(0);
  });
});
