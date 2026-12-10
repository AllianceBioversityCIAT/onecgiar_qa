import { valueLines } from './sp-format';

/**
 * F-025 / F-012: the program's view reads a ToC contribution as one line per entry. Its statement is named after the
 * entry's own level, as Reporting does (shared rule: core/domain/toc-statement-label.ts), never as a High Level Output
 * ("Hlo statement") for every level.
 */
describe('sp-format: the ToC statement follows the level of its entry (F-025 / F-012)', () => {
  // The level names qatest sends in `toc_levels` (timeline 57, 10-dec: 8565 level 1, 9587 level 2, 10169 level 3).
  const labels = {
    toc_levels: {
      '1': 'High Level Output',
      '2': 'Intermediate Outcome',
      '3': '2030 Outcome',
      '4': null,
    },
  };
  const text = (
    entry: Record<string, unknown>,
    l: Record<string, Readonly<Record<string, string | null>>> | null = labels,
  ) =>
    valueLines([entry], l)
      .map((line) => line.text)
      .join('\n');

  it.each([
    [1, 'High Level Output Statement'],
    [2, 'Intermediate Outcome Statement'],
    [3, '2030 Outcome Statement'],
  ])('level %i reads "%s"', (level, label) => {
    const line = text({ level, toc_result: 801, hlo_statement: 'Some statement' });
    expect(line).toContain(`${label}: Some statement`);
    expect(line).not.toContain('Hlo statement');
  });

  it('a program entry: each nested contribution is named after its own level', () => {
    const line = text({
      program: 52,
      toc_entries: [
        { level: 3, hlo_statement: 'First' },
        { level: 2, hlo_statement: 'Second' },
      ],
    });
    expect(line).toContain('2030 Outcome Statement: First');
    expect(line).toContain('Intermediate Outcome Statement: Second');
  });

  it('keeps the current title when no level arrives', () => {
    for (const entry of [
      { hlo_statement: 'Some statement' },
      { level: null, hlo_statement: 'Some statement' },
      { level: '', hlo_statement: 'Some statement' },
    ]) {
      expect(text({ ...entry })).toContain('Hlo statement: Some statement');
    }
  });

  it('a level that arrives without a name reads a neutral "Statement", never a High Level Output', () => {
    // The API sends `labels` null when the snapshot has none, and a null label for an id with no row (assessment.model.ts).
    for (const [entry, l] of [
      [{ level: 3, hlo_statement: 'Some statement' }, null],
      [{ level: 3, hlo_statement: 'Some statement' }, { initiatives: { '52': 'SP06' } }],
      [{ level: 4, hlo_statement: 'Some statement' }, labels],
      [{ level: 9, hlo_statement: 'Some statement' }, labels],
      [{ level: 3, hlo_statement: 'Some statement' }, { toc_levels: { '3': '   ' } }],
    ] as const) {
      const line = text({ ...entry }, l);
      expect(line).toContain('Statement: Some statement');
      expect(line).not.toContain('Hlo statement');
      expect(line).not.toContain('High Level Output');
    }
  });

  it('does not repeat "Statement" when the level name already ends with it', () => {
    expect(
      text({ level: 3, hlo_statement: 'S' }, { toc_levels: { '3': '2030 Outcome statement' } }),
    ).toContain('2030 Outcome statement: S');
  });
});
