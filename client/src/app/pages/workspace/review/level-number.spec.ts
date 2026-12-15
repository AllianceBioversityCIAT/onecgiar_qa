import { displayLevelOf, subfieldLevelOf } from './level-number';
import { reportedLevelOf } from './ai/ai-reason';

const IRL = 'innovation_dev.readiness_level';

describe('displayLevelOf (F-052 fallback, display only)', () => {
  it('names the 10 readiness levels the PRMS catalogue holds, 0 to 9', () => {
    const names = ['Idea', 'Basic Research', 'Formulation', 'Proof of Concept', 'Controlled Testing', 'Model/Early Prototype', 'Semi-Controlled Testing', 'Prototype', 'Uncontrolled Testing', 'Proven Innovation'];
    names.forEach((name, n) => {
      expect(displayLevelOf({ key: IRL, value: 11 + n, labels: { readiness_levels: { [String(11 + n)]: name } }, reportedLevel: null })).toBe(n);
    });
  });

  it('is null for an unknown name, an empty field or no labels (never the option id)', () => {
    expect(displayLevelOf({ key: IRL, value: 17, labels: { readiness_levels: { '17': 'Mystery' } }, reportedLevel: null })).toBeNull();
    expect(displayLevelOf({ key: IRL, value: null, labels: null, reportedLevel: null })).toBeNull();
    expect(displayLevelOf({ key: IRL, value: 17, reportedLevel: null })).toBeNull();
  });

  it('keeps the server number when there is one', () => {
    expect(displayLevelOf({ key: IRL, value: 17, labels: { readiness_levels: { '17': 'Semi-Controlled Testing' } }, reportedLevel: 2 })).toBe(2);
  });

  it('does not touch the AI rule: reportedLevelOf still answers null without the server number', () => {
    expect(reportedLevelOf({ reportedLevel: null })).toBeNull();
    expect(reportedLevelOf({})).toBeNull();
  });
});

// F-052 on the Innovation Package (Ángel): the step-3 level fields of the core innovation. Real qatest 10212: readiness
// 17 "Semi-Controlled Testing" with `ipsr_step_3.core.readiness_level_number` 6; use "4" "Partners" (a name PRMS gives
// to levels 2 and 3) with `ipsr_step_3.core.use_level_number` 3.
describe('displayLevelOf on the Innovation Package core levels (F-052)', () => {
  const CORE = 'ipsr_step_3.core';
  const semi = { readiness_levels: { '17': 'Semi-Controlled Testing' } };
  const partners = { use_levels: { '4': 'Partners' } };

  it('core readiness (evidence-based and current): the number the name stands for', () => {
    expect(displayLevelOf({ key: `${CORE}.readiness_level`, value: 17, labels: semi })).toBe(6);
    expect(displayLevelOf({ key: `${CORE}.current_readiness_level`, value: 16, labels: { readiness_levels: { '16': 'Model/Early Prototype' } } })).toBe(5);
  });

  it('reads the number PRMS sends beside the field (`<key>_number`) before the name', () => {
    expect(displayLevelOf({ key: `${CORE}.readiness_level`, value: 17, labels: semi }, { [`${CORE}.readiness_level_number`]: 6 })).toBe(6);
    expect(displayLevelOf({ key: `${CORE}.use_level`, value: '4', labels: partners }, { [`${CORE}.use_level_number`]: 3 })).toBe(3);
    expect(displayLevelOf({ key: `${CORE}.current_use_level`, value: '4', labels: partners }, { [`${CORE}.current_use_level_number`]: '2' })).toBe(2);
  });

  it('use level with a name shared by two levels and no number beside it: no badge', () => {
    expect(displayLevelOf({ key: `${CORE}.use_level`, value: '4', labels: partners })).toBeNull();
    expect(displayLevelOf({ key: `${CORE}.current_use_level`, value: '4', labels: partners }, {})).toBeNull();
  });

  it('use level with a name of one level gets it, level 0 included', () => {
    expect(displayLevelOf({ key: `${CORE}.use_level`, value: '1', labels: { use_levels: { '1': 'No use' } } })).toBe(0);
    expect(displayLevelOf({ key: `${CORE}.use_level`, value: '2', labels: { use_levels: { '2': 'Project lead organization' } } })).toBe(1);
  });

  it('a number beside the field that is not a level 0-9 is ignored, and the option id is never the answer', () => {
    for (const bad of [12, -1, 2.5, 'x', '', null, true]) {
      expect(displayLevelOf({ key: `${CORE}.use_level`, value: '4', labels: partners }, { [`${CORE}.use_level_number`]: bad })).toBeNull();
    }
    expect(displayLevelOf({ key: `${CORE}.readiness_level`, value: 17, labels: null }, {})).toBeNull();
    expect(displayLevelOf({ key: `${CORE}.readiness_level`, value: 7, labels: { readiness_levels: { '7': 'Mystery' } } })).toBeNull();
    expect(displayLevelOf({ key: `${CORE}.readiness_level`, value: null, labels: null }, { [`${CORE}.readiness_level_number`]: 6 })).toBeNull();
  });

  it('a field that is not a level never takes a number, even with a `_number` key beside it', () => {
    expect(displayLevelOf({ key: `${CORE}.readiness_evidences`, value: 17, labels: semi }, { [`${CORE}.readiness_evidences_number`]: 6 })).toBeNull();
    expect(displayLevelOf({ key: `${CORE}.readiness_level_number`, value: 6, labels: null })).toBeNull();
  });
});

describe('subfieldLevelOf: the levels inside each complementary innovation (F-052)', () => {
  const KEY = 'ipsr_step_3.complementary_components';
  const labels = {
    readiness_levels: { '17': 'Semi-Controlled Testing', '16': 'Model/Early Prototype' },
    use_levels: { '4': 'Partners', '1': 'No use' },
  };
  const entry = { current_readiness_level: 16, current_use_level: '4', readiness_level: 17, readiness_level_number: 6, use_level: '4', use_level_number: 3 };

  it('reads the number Reporting sends in the entry (`readiness_level_number`, `use_level_number`)', () => {
    expect(subfieldLevelOf(KEY, 'readiness_level', entry, labels)).toBe(6);
    expect(subfieldLevelOf(KEY, 'use_level', entry, labels)).toBe(3);
  });

  it('else the name: readiness by name, a paired use name gives none, a single one its level', () => {
    expect(subfieldLevelOf(KEY, 'current_readiness_level', entry, labels)).toBe(5);
    expect(subfieldLevelOf(KEY, 'current_use_level', entry, labels)).toBeNull();
    expect(subfieldLevelOf(KEY, 'current_use_level', { current_use_level: '1' }, labels)).toBe(0);
  });

  it('a list subfield without labels: only the number in the entry counts, never the option id', () => {
    expect(subfieldLevelOf(KEY, 'readiness_level', entry, null)).toBe(6);
    expect(subfieldLevelOf(KEY, 'current_readiness_level', entry, null)).toBeNull();
    expect(subfieldLevelOf(KEY, 'readiness_level', { readiness_level: 17 }, null)).toBeNull();
  });

  it('an empty level has no number, even if a number sits beside it', () => {
    expect(subfieldLevelOf(KEY, 'readiness_level', { readiness_level: null, readiness_level_number: 6 }, labels)).toBeNull();
  });

  it('takes the list the field names for the subfield (`subfieldLists`)', () => {
    expect(subfieldLevelOf(KEY, 'use_level', { use_level: '9' }, { other_use: { '9': 'No use' } }, 'other_use')).toBe(0);
  });

  it('nothing for a subfield that is not a level, or for another list field', () => {
    expect(subfieldLevelOf(KEY, 'readiness_evidences', entry, labels)).toBeNull();
    expect(subfieldLevelOf(KEY, 'readiness_level_number', entry, labels)).toBeNull();
    expect(subfieldLevelOf('ipsr_step_3.core.current_use.actors', 'readiness_level', entry, labels)).toBeNull();
  });
});
