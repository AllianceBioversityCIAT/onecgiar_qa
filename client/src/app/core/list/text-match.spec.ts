import { foldText, matchesText } from './text-match';

describe('text-match (local search without case or accents)', () => {
  it('folds case and accents', () => {
    expect(foldText('María RODRÍGUEZ')).toBe('maria rodriguez');
    expect(foldText('Niccolò Çelik Müller São')).toBe('niccolo celik muller sao');
  });

  it('an unaccented query finds an accented name, and the other way round', () => {
    expect(matchesText('rodriguez', 'María Rodríguez')).toBe(true);
    expect(matchesText('RODRÍGUEZ', 'Maria Rodriguez')).toBe(true);
  });

  it('checks every field, trims the query and treats repeated spaces as one', () => {
    expect(matchesText('  maria   rod ', 'x', 'María  Rodríguez')).toBe(true);
    expect(matchesText('zzz', 'María', 'maria@cgiar.org')).toBe(false);
  });

  it('an empty query matches; empty fields never match a query', () => {
    expect(matchesText('   ', 'anything')).toBe(true);
    expect(matchesText('a', '', null, undefined)).toBe(false);
  });
});
