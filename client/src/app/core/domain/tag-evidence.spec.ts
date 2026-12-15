import { valueLines } from '../../pages/sp/sp-format';
import { evidenceTags, tagEvidence } from './tag-evidence';

const LINK = 'https://smallreservoirsghana.iwmitest.org/#/';

/** As Reporting sends one evidence of result 31823 (prod, 10-dic-2026), trimmed. */
const ev = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  source: 0,
  link: 'https://smallreservoirsghana.iwmitest.org/#/',
  file_url: null,
  is_public_file: true,
  description: null,
  environment_related: true,
  innovation_development_related: true,
  gender_related: false,
  ...over,
});

describe('evidenceTags (F-028)', () => {
  it('names each flag that is true, in Reporting words', () => {
    expect(evidenceTags(ev())).toEqual(['Environmental health and biodiversity', 'Innovation Development']);
  });

  it('reads only true: false, null, absent or "true" strings give nothing', () => {
    expect(evidenceTags({ gender_related: false, climate_related: null, poverty_related: 'true', nutrition_related: 1 })).toEqual([]);
    expect(evidenceTags({})).toEqual([]);
  });

  it('names the Knowledge Product flag, which ends in _flag', () => {
    expect(evidenceTags({ knowledge_product_related_flag: true })).toEqual(['Knowledge Product']);
  });

  it('names all 13 flags', () => {
    const all = Object.fromEntries(
      ['gender', 'climate', 'nutrition', 'environment', 'poverty', 'innovation_development', 'innovation_readiness', 'innovation_use', 'policy_change', 'capacity_sharing', 'other_output', 'other_outcome'].map((k) => [`${k}_related`, true]),
    );
    expect(evidenceTags({ ...all, knowledge_product_related_flag: true })).toEqual([
      'Gender equality, youth and social inclusion',
      'Climate adaptation and mitigation',
      'Nutrition, health and food security',
      'Environmental health and biodiversity',
      'Poverty reduction, livelihoods and jobs',
      'Innovation Development',
      'Innovation Readiness',
      'Innovation Use',
      'Policy Change',
      'Capacity Sharing',
      'Knowledge Product',
      'Other Output',
      'Other Outcome',
    ]);
  });
});

describe('tagEvidence (F-028)', () => {
  const principal = '3';

  it('Principal with one tagged evidence: its link, public', () => {
    const out = tagEvidence('general.environment_tag', principal, [ev(), ev({ link: 'https://other', environment_related: false })]);
    expect(out).toEqual({
      area: 'Environmental health and biodiversity',
      items: [{ label: 'https://smallreservoirsghana.iwmitest.org/#/', href: 'https://smallreservoirsghana.iwmitest.org/#/', isPrivate: false, where: null, also: null }],
    });
  });

  it('Principal with two tagged evidences, a private one and a "Where to find it"', () => {
    const out = tagEvidence('general.environment_tag', 3, [ev({ description: 'Table 3' }), ev({ link: 'https://b', is_public_file: false })]);
    expect(out?.items).toEqual([
      { label: 'https://smallreservoirsghana.iwmitest.org/#/', href: 'https://smallreservoirsghana.iwmitest.org/#/', isPrivate: false, where: 'Table 3', also: null },
      { label: 'https://b', href: 'https://b', isPrivate: true, where: null, also: null },
    ]);
  });

  it('Principal with none tagged: empty items (the card warns)', () => {
    expect(tagEvidence('general.gender_tag', principal, [ev()])?.items).toEqual([]);
    expect(tagEvidence('general.gender_tag', principal, [])?.items).toEqual([]);
  });

  it('Significant or Not targeted: nothing', () => {
    expect(tagEvidence('general.environment_tag', '2', [ev()])).toBeNull();
    expect(tagEvidence('general.environment_tag', '1', [ev()])).toBeNull();
    expect(tagEvidence('general.environment_tag', null, [ev()])).toBeNull();
  });

  it('no evidence section (Innovation Package): nothing, not a warning', () => {
    expect(tagEvidence('general.environment_tag', principal, null)).toBeNull();
  });

  it('not a tag field: nothing', () => {
    expect(tagEvidence('general.title', principal, [ev()])).toBeNull();
    expect(tagEvidence('general.environment_impact_areas', principal, [ev()])).toBeNull();
  });

  it('falls back to the uploaded file, and to the file name or a plain label with no URL', () => {
    const out = tagEvidence('general.environment_tag', principal, [
      ev({ link: null, file_url: 'https://files/x.pdf' }),
      ev({ link: '', file_url: null, file_name: 'report.pdf' }),
      ev({ link: null, file_url: null, file_name: null }),
    ]);
    expect(out?.items.map((i) => [i.label, i.href])).toEqual([
      ['https://files/x.pdf', 'https://files/x.pdf'],
      ['report.pdf', null],
      ['Evidence without a link', null],
    ]);
  });

  it('shows the link and the uploaded file when they differ; one when equal', () => {
    const out = tagEvidence('general.environment_tag', principal, [ev({ file_url: 'https://files/x.pdf' }), ev({ file_url: ` ${LINK} ` })]);
    expect(out?.items[0].also).toEqual({ label: 'https://files/x.pdf', href: 'https://files/x.pdf' });
    expect(out?.items[1].also).toBeNull();
  });

  it('reads the Principal key from the labels, 3 as the fallback', () => {
    expect(tagEvidence('general.environment_tag', '5', [ev()], { '5': 'Principal' })?.items.length).toBe(1);
    expect(tagEvidence('general.environment_tag', '3', [ev()], { '3': 'Significant' })).toBeNull();
    expect(tagEvidence('general.environment_tag', 3, [ev()], { '1': 'Not targeted', '3': 'Principal' })?.items.length).toBe(1);
    expect(tagEvidence('general.environment_tag', 3, [ev()], null)?.items.length).toBe(1);
  });

  it('only http(s) becomes a link', () => {
    const out = tagEvidence('general.environment_tag', principal, [ev({ link: 'javascript:alert(1)' })]);
    expect(out?.items[0].href).toBeNull();
  });

  it('ignores non-object entries and null flags', () => {
    expect(tagEvidence('general.environment_tag', principal, ['x', null, ev({ environment_related: null })] as unknown[])?.items).toEqual([]);
  });
});

describe('tag evidence of an Innovation Package (step 3 evidence lists)', () => {
  /** A step 3 evidence of a package: Reporting names its Environment flag `environmental_biodiversity_related` (QA catalog 2026). */
  const packageEv = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    evidence_source: 0,
    link: LINK,
    is_public_file: null,
    file_name: null,
    file_url: LINK,
    gender_related: false,
    climate_related: false,
    nutrition_related: false,
    environmental_biodiversity_related: false,
    poverty_related: false,
    innovation_use_related: false,
    description: null,
    ...over,
  });

  it('a Principal Environment tag (score 2) lists the evidence flagged `environmental_biodiversity_related`', () => {
    const out = tagEvidence('general.environment_tag', 3, [packageEv({ environmental_biodiversity_related: true }), packageEv({ link: 'https://other', file_url: 'https://other' })]);
    expect(out?.items.map((i) => i.label)).toEqual([LINK]);
  });

  it('the other four areas keep their `<area>_related` flag in a package too', () => {
    for (const area of ['gender', 'climate', 'nutrition', 'poverty']) {
      expect(tagEvidence(`general.${area}_tag`, '3', [packageEv({ [`${area}_related`]: true }), packageEv()])?.items.length).toBe(1);
    }
  });

  it('the package flag tags nothing for another area, and its chip reads as the Environment area, once', () => {
    expect(tagEvidence('general.gender_tag', '3', [packageEv({ environmental_biodiversity_related: true })])?.items).toEqual([]);
    expect(evidenceTags(packageEv({ environmental_biodiversity_related: true }))).toEqual(['Environmental health and biodiversity']);
    expect(evidenceTags({ environment_related: true, environmental_biodiversity_related: true })).toEqual(['Environmental health and biodiversity']);
  });
});

describe('evidence tags on the Science Program view (F-028)', () => {
  const labels = { evidence_sources: { '0': 'Link' } };
  it('reads "Tagged for: …" after the evidence, so the program sees which tag it answers', () => {
    expect(valueLines([ev({ description: 'Table 3' })], labels)).toEqual([
      { label: null, text: `Source: Link · Link: ${LINK} · Where to find it: Table 3 · Tagged for: Environmental health and biodiversity, Innovation Development` },
    ]);
  });

  it('adds nothing to an evidence with no flag true', () => {
    expect(valueLines([ev({ environment_related: false, innovation_development_related: null })], labels)[0].text).not.toContain('Tagged for');
  });
});
