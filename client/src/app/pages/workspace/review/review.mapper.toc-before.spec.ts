import type { AssessmentField } from '../../../core/api/assessment.models';
import { field } from './review.api-fixture';
import { toTocVm } from './review.mapper';
import type { TocCardVm } from './review-model';

// F-064 on the Theory of Change: an updated round-2 ToC field reads its previous value as `before` on its first card,
// the same text (formatValue, previous labels merged over the current ones) as a field card's Before / Now block.
const LABELS = {
  toc_levels: { '2': 'Outcome', '3': 'Output' },
  toc_results: { '801': 'Seed policy adopted', '802': 'Seed sold' },
};
const entry = (toc_result: number, level = 2) => ({ level, toc_result, target: 10, contribution_to_target: 4 });

const entries = (over: Partial<AssessmentField> = {}): AssessmentField =>
  field({ key: 'toc.entries', label: 'ToC contributions', type: 'list', core: true, value: [entry(801)], labels: LABELS, updated: true, ...over });

const cards = (...fields: AssessmentField[]): TocCardVm[] => toTocVm(fields, false).groups.flatMap((g) => g.items);
const befores = (...fields: AssessmentField[]): (string | null)[] => cards(...fields).map((c) => c.before ?? null);
const was = (value: unknown, labels: AssessmentField['labels'] = null) => ({ value, labels, notApplicable: false });

describe('toTocVm: Before on an updated ToC field (F-064)', () => {
  it('a changed contribution reads the previous entry, labelled, on the first card', () => {
    expect(befores(entries({ previous: was([entry(802)]) }))).toEqual(['Level: Outcome · Output/Outcome: Seed sold · Target: 10 · Contribution to indicator target: 4']);
  });

  it('nothing with no previous snapshot (older server, failed read, assessment opened before F-064)', () => {
    expect(befores(entries())).toEqual([null]);
  });

  it('nothing when the previous value reads the same as now', () => {
    expect(befores(entries({ previous: was([entry(801)]) }))).toEqual([null]);
    // A hidden subfield (indicator typology) changing alone reads the same too.
    expect(befores(entries({ previous: was([{ ...entry(801), indicator_typology: 'Old' }]) }))).toEqual([null]);
  });

  it('nothing on a field that is not updated, even with `previous`', () => {
    expect(befores(entries({ updated: false, previous: was([entry(802)]) }))).toEqual([null]);
  });

  it('previous empty and now filled: Before — on the first card', () => {
    expect(befores(entries({ previous: was([]) }))).toEqual(['—']);
    expect(befores(entries({ previous: { value: null, labels: null, notApplicable: true } }))).toEqual(['Not applicable']);
  });

  it('an entry added: the previous entries on the first card only, the new card has none', () => {
    const out = befores(entries({ value: [entry(801), entry(802, 3)], previous: was([entry(801)]) }));
    expect(out).toEqual(['Level: Outcome · Output/Outcome: Seed policy adopted · Target: 10 · Contribution to indicator target: 4', null]);
  });

  it('an entry removed: every previous entry, one per line, on the first card', () => {
    const out = befores(entries({ previous: was([entry(801), entry(802, 3)]) }));
    expect(out).toHaveLength(1);
    expect(out[0]!.split('\n')).toEqual([
      'Level: Outcome · Output/Outcome: Seed policy adopted · Target: 10 · Contribution to indicator target: 4',
      'Level: Output · Output/Outcome: Seed sold · Target: 10 · Contribution to indicator target: 4',
    ]);
  });

  it('every entry removed: the answer card reads Before (the old entries) / Now —', () => {
    const [card] = cards(entries({ value: [], previous: was([entry(801)]) }));
    expect(card.before).toBe('Level: Outcome · Output/Outcome: Seed policy adopted · Target: 10 · Contribution to indicator target: 4');
    expect(card.links.map((l) => l.value)).toEqual(['—']);
  });

  it('the previous labels win over the current ones; an id only the current labels name keeps its name', () => {
    const out = befores(
      entries({ previous: was([entry(802)], { toc_results: { '802': 'Seed sold (2025)' } }) }),
    );
    expect(out[0]).toBe('Level: Outcome · Output/Outcome: Seed sold (2025) · Target: 10 · Contribution to indicator target: 4');
  });

  it('an answer card (yes/no) reads Before No / Now Yes', () => {
    const [card] = cards(
      field({ key: 'toc.planned_result', label: 'Can this result be mapped to a ToC KPI?', type: 'boolean', mode: 'view', value: true, updated: true, previous: was(false) }),
    );
    expect([card.before, card.links[0].value]).toEqual(['No', 'Yes']);
  });

  it('contributing programs: only the first card of the field carries it, each other field keeps its own', () => {
    const programs = field({
      key: 'contributors.science_programs',
      label: 'Contributing Science Program/Accelerator',
      type: 'list',
      mode: 'view',
      value: [
        { program: 52, toc_entries: [entry(801), entry(802, 3)] },
        { program: 53, toc_entries: [entry(801)] },
      ],
      labels: { ...LABELS, initiatives: { '52': 'SP06 Climate', '53': 'SP07 Gender' } },
      updated: true,
      previous: was([{ program: 52, toc_entries: [entry(801)] }]),
    });
    const out = befores(entries(), programs);
    // toc.entries: updated with no previous -> none; then the program cards: 2 + 1.
    expect(out).toHaveLength(4);
    expect(out[0]).toBeNull();
    expect(out[1]).toContain('Science Program: SP06 Climate');
    expect(out.slice(2)).toEqual([null, null]);
  });
});
