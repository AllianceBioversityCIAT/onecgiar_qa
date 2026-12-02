import { TestBed } from '@angular/core/testing';
import { QaMultiSelect } from '../multi-select/qa-multi-select';
import { QaSelect } from './qa-select';

/**
 * The search box of both selects follows the local search rule (`core/list/text-match.ts`): an unaccented query
 * finds an accented option and the other way round. Before, they compared lower case only, so «cote» missed
 * «Côte d'Ivoire» and «nutricion» missed «Nutrición».
 */
const OPTIONS = [
  { value: 'ci', label: "Côte d'Ivoire" },
  { value: 'nu', label: 'Nutrición y salud', description: 'Programa de nutrición' },
  { value: 'ke', label: 'Kenya', description: 'Región: África oriental' },
];

describe('select search ignores accents', () => {
  it('multi-select: an unaccented query finds accented options, and the other way round', () => {
    const fixture = TestBed.createComponent(QaMultiSelect);
    fixture.componentRef.setInput('options', OPTIONS);
    fixture.componentRef.setInput('label', 'Countries');
    const c = fixture.componentInstance as unknown as { query: { set(v: string): void }; filtered(): readonly { value: string }[] };

    c.query.set('cote');
    expect(c.filtered().map((o) => o.value)).toEqual(['ci']);
    c.query.set('NUTRICIÓN');
    expect(c.filtered().map((o) => o.value)).toEqual(['nu']);
    c.query.set('   ');
    expect(c.filtered().length).toBe(3);
    c.query.set('zzz');
    expect(c.filtered().length).toBe(0);
  });

  it('select: the query also matches the description, without accents', () => {
    const fixture = TestBed.createComponent(QaSelect);
    fixture.componentRef.setInput('options', OPTIONS);
    fixture.componentRef.setInput('label', 'Countries');
    const c = fixture.componentInstance as unknown as { query: { set(v: string): void }; rows(): readonly { option: { value: string } }[] };

    c.query.set('africa');
    expect(c.rows().map((r) => r.option.value)).toEqual(['ke']);
    c.query.set('cote d');
    expect(c.rows().map((r) => r.option.value)).toEqual(['ci']);
    c.query.set('');
    expect(c.rows().length).toBe(3);
  });
});
