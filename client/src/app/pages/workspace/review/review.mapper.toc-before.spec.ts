import type { AssessmentField } from '../../../core/api/assessment.models';
import { field } from './review.api-fixture';
import { toTocVm } from './review.mapper';
import type { TocCardVm } from './review-model';

// F-064 on the Theory of Change: an updated round-2 ToC list field pairs each contribution with its previous entry and
// marks only what differs: a "Before" on each changed subfield (Target and Contribution included), "New contribution"
// on an entry the previous load did not have, and the previous entries that are gone in `removed`. A Yes/No answer
// card keeps the whole-value Before (one value, nothing to pair).
const LABELS = {
  toc_levels: { '2': 'Outcome', '3': 'Output' },
  toc_results: { '801': 'Seed policy adopted', '802': 'Seed sold' },
};
const entry = (toc_result: number | null, over: Record<string, unknown> = {}) => ({
  level: 2,
  toc_result,
  hlo_statement: toc_result === 801 ? 'Policy adopted by the ministry' : 'More seed sold',
  kpi: toc_result === null ? null : `kpi-${toc_result}`,
  unit_of_measurement: 'Policies',
  target: 10,
  contribution_to_target: 4,
  ...over,
});

const entries = (over: Partial<AssessmentField> = {}): AssessmentField =>
  field({ key: 'toc.entries', label: 'ToC contributions', type: 'list', core: true, value: [entry(801)], labels: LABELS, updated: true, ...over });

const vm = (...fields: AssessmentField[]) => toTocVm(fields, false);
const cards = (...fields: AssessmentField[]): TocCardVm[] => vm(...fields).groups.flatMap((g) => g.items);
const was = (value: unknown, labels: AssessmentField['labels'] = null) => ({ value, labels, notApplicable: false });
/** Every Before the card shows: `label: old` per changed link, then the two numbers. */
const marks = (c: TocCardVm): string[] => [
  ...c.links.filter((l) => l.before !== undefined).map((l) => `${l.label}: ${l.before}`),
  ...(c.targetBefore !== undefined ? [`Target: ${c.targetBefore}`] : []),
  ...(c.contribBefore !== undefined ? [`Contribution: ${c.contribBefore}`] : []),
];
const plain = (c: TocCardVm): boolean => !marks(c).length && !c.isNew && !c.before;

describe('toTocVm: Before per ToC subfield (F-064)', () => {
  it('only Target and Contribution changed: Before on the two numbers only, nothing on the chain', () => {
    const out = vm(entries({ previous: was([entry(801, { target: 35, contribution_to_target: 17 })]) }));
    const [card] = out.groups.flatMap((g) => g.items);
    expect(marks(card)).toEqual(['Target: 35', 'Contribution: 17']);
    expect([card.target, card.contrib]).toEqual([10, 4]);
    expect(card.isNew).toBeFalsy();
    // No whole-field Before panel on a contribution card any more.
    expect(card.before ?? null).toBeNull();
    expect(out.removed).toEqual([]);
  });

  it('the statement changed: Before under the statement only', () => {
    const [card] = cards(entries({ previous: was([entry(801, { hlo_statement: 'Policy drafted' })]) }));
    expect(marks(card)).toEqual(['High Level Output Statement: Policy drafted']);
    expect(card.links.find((l) => l.label === 'High Level Output Statement')?.value).toBe('Policy adopted by the ministry');
  });

  it('a subfield emptied now still shows, as — with its Before', () => {
    const [card] = cards(entries({ value: [entry(801, { unit_of_measurement: null })], previous: was([entry(801)]) }));
    expect(card.links.find((l) => l.label === 'Unit of measurement')).toEqual({ label: 'Unit of measurement', code: '', value: '—', before: 'Policies' });
  });

  it('a level change reads labelled, previous labels over the current ones', () => {
    const [card] = cards(entries({ previous: was([entry(801, { level: 3 })], { toc_levels: { '3': 'Output (2025)' } }) }));
    expect(marks(card)).toEqual(['Level: Output (2025)']);
  });

  it('an entry added: "New contribution" on it, the paired one untouched', () => {
    const out = vm(entries({ value: [entry(801), entry(802, { level: 3 })], previous: was([entry(801)]) }));
    const [a, b] = out.groups.flatMap((g) => g.items);
    expect(plain(a)).toBe(true);
    expect(b.isNew).toBe(true);
    expect(marks(b)).toEqual([]);
    expect(out.removed).toEqual([]);
  });

  it('an entry removed: its statement in `removed`, the remaining card untouched', () => {
    const out = vm(entries({ previous: was([entry(801), entry(802, { level: 3 })]) }));
    expect(out.groups.flatMap((g) => g.items).map(plain)).toEqual([true]);
    expect(out.removed).toEqual(['More seed sold']);
  });

  it('a removed entry with no statement reads its Output/Outcome', () => {
    const out = vm(entries({ previous: was([entry(801), entry(802, { hlo_statement: null })]) }));
    expect(out.removed).toEqual(['Seed sold']);
  });

  it('every entry removed: the empty card shows no Before, the old entries go to `removed`', () => {
    const out = vm(entries({ value: [], previous: was([entry(801)]) }));
    const [card] = out.groups.flatMap((g) => g.items);
    expect(card.before ?? null).toBeNull();
    expect(card.links.map((l) => l.value)).toEqual(['—']);
    expect(out.removed).toEqual(['Policy adopted by the ministry']);
  });

  it('reordered entries pair by ToC result and KPI: nothing marked', () => {
    const out = vm(entries({ value: [entry(802), entry(801)], previous: was([entry(801), entry(802)]) }));
    expect(out.groups.flatMap((g) => g.items).map(plain)).toEqual([true, true]);
    expect(out.removed).toEqual([]);
  });

  it('reordered and one changed: the Before lands on the right card', () => {
    const [b, a] = cards(entries({ value: [entry(802), entry(801)], previous: was([entry(801, { target: 20 }), entry(802)]) }));
    expect(marks(b)).toEqual([]);
    expect(marks(a)).toEqual(['Target: 20']);
  });

  it('same ToC result, KPI changed: still paired, Before on the KPI', () => {
    const [card] = cards(entries({ previous: was([entry(801, { kpi: 'kpi-old' })]) }));
    expect(marks(card)).toEqual(['KPI statement: kpi-old']);
    expect(card.isNew).toBeFalsy();
  });

  it('entries with no ToC result pair by position', () => {
    const [a, b] = cards(entries({ value: [entry(null, { target: 1 }), entry(null, { target: 2 })], previous: was([entry(null, { target: 5 }), entry(null, { target: 2 })]) }));
    expect(marks(a)).toEqual(['Target: 5']);
    expect(plain(b)).toBe(true);
  });

  it('no previous snapshot (older server, failed read): nothing, and no card reads as new', () => {
    const out = vm(entries({ value: [entry(801), entry(802)] }));
    expect(out.groups.flatMap((g) => g.items).map(plain)).toEqual([true, true]);
    expect(out.removed).toEqual([]);
  });

  it('previous equal (or only a hidden subfield moved): nothing', () => {
    for (const previous of [was([entry(801)]), was([{ ...entry(801), indicator_typology: 'Old' }])]) {
      const out = vm(entries({ previous }));
      expect(out.groups.flatMap((g) => g.items).map(plain)).toEqual([true]);
      expect(out.removed).toEqual([]);
    }
  });

  it('a field that is not updated: nothing, even with `previous`', () => {
    const out = vm(entries({ updated: false, previous: was([entry(802)]) }));
    expect(out.groups.flatMap((g) => g.items).map(plain)).toEqual([true]);
    expect(out.removed).toEqual([]);
  });

  it('previous empty or Not applicable, filled now: every entry is new', () => {
    for (const previous of [was([]), { value: null, labels: null, notApplicable: true }]) {
      const [card] = cards(entries({ previous }));
      expect(card.isNew).toBe(true);
      expect(marks(card)).toEqual([]);
    }
  });

  it('keeps the field-level "Updated" chip on the first card', () => {
    const [card] = cards(entries({ previous: was([entry(801, { target: 35 })]) }));
    expect(card.states.map((s) => s.label)).toContain('Updated');
  });

  it('an answer card (yes/no) keeps Before No / Now Yes', () => {
    const [card] = cards(
      field({ key: 'toc.planned_result', label: 'Can this result be mapped to a ToC KPI?', type: 'boolean', mode: 'view', value: true, updated: true, previous: was(false) }),
    );
    expect([card.before, card.links[0].value]).toEqual(['No', 'Yes']);
  });

  it('contributing programs: pair by program, then by ToC result; a removed program lists its entries', () => {
    const programs = field({
      key: 'contributors.science_programs',
      label: 'Contributing Science Program/Accelerator',
      type: 'list',
      mode: 'view',
      value: [
        { program: 52, toc_entries: [entry(802), entry(801, { target: 3 })] },
        { program: 53, toc_entries: [entry(801)] },
      ],
      labels: { ...LABELS, initiatives: { '52': 'SP06 Climate', '53': 'SP07 Gender', '54': 'SP08 Water' } },
      updated: true,
      previous: was([
        { program: 54, toc_entries: [entry(802)] },
        { program: 52, toc_entries: [entry(801), entry(802)] },
      ]),
    });
    const out = vm(programs);
    const [sp06, sp07] = out.groups;
    expect(sp06.items.map(marks)).toEqual([[], ['Target: 10']]);
    expect(sp06.items.map((c) => !!c.isNew)).toEqual([false, false]);
    expect(sp07.items.map((c) => !!c.isNew)).toEqual([true]);
    expect(out.removed).toEqual(['SP08 Water · More seed sold']);
  });
});
