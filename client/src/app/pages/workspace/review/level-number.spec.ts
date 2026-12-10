import { displayLevelOf } from './level-number';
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
