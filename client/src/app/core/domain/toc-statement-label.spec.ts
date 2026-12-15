import { tocStatementLabel } from './toc-statement-label';

describe('tocStatementLabel (F-025 / F-012)', () => {
  // The level names qatest sends in `toc_levels` (timeline 57, 10-dec: 8565 level 1, 9587 level 2, 10169 level 3).
  const levels = {
    '1': 'High Level Output',
    '2': 'Intermediate Outcome',
    '3': '2030 Outcome',
    '4': null,
    '5': '  ',
  };

  it('names the statement after the level, as Reporting does: the level name + " Statement"', () => {
    expect(tocStatementLabel(1, levels)).toBe('High Level Output Statement');
    expect(tocStatementLabel(2, levels)).toBe('Intermediate Outcome Statement');
    expect(tocStatementLabel(3, levels)).toBe('2030 Outcome Statement');
    expect(tocStatementLabel('3', levels)).toBe('2030 Outcome Statement');
  });

  it('does not repeat the word "statement" when the name already ends with it, whatever the case', () => {
    expect(tocStatementLabel(3, { '3': '2030 Outcome statement ' })).toBe('2030 Outcome statement');
    expect(tocStatementLabel(3, { '3': 'Output STATEMENT' })).toBe('Output STATEMENT');
    expect(tocStatementLabel(3, { '3': 'Misstatement' })).toBe('Misstatement Statement');
  });

  it('a level with no name reads a neutral "Statement", never a High Level Output', () => {
    expect(tocStatementLabel(3, null)).toBe('Statement');
    expect(tocStatementLabel(3, undefined)).toBe('Statement');
    expect(tocStatementLabel(4, levels)).toBe('Statement');
    expect(tocStatementLabel(5, levels)).toBe('Statement');
    expect(tocStatementLabel(9, levels)).toBe('Statement');
  });

  it('no level: null, so the surface keeps its own title', () => {
    for (const level of [null, undefined, '', '  '])
      expect(tocStatementLabel(level, levels)).toBeNull();
  });
});
