import { EVIDENCE_KEY, EvidenceLists, hasRowEvidence, levelEvidence, rowEvidence, takesLevelEvidence, takesUseNumbersEvidence, useNumbersEvidence } from './field-evidence';

const LINK = 'https://hdl.handle.net/10568/185065';

/** One evidence of `evidence.items`, with the subfields of Reporting's QA catalog (`reporting-qa-catalog-2026.json`). */
const ev = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  source: 0,
  link: LINK,
  is_public_file: true,
  file_name: null,
  file_url: null,
  gender_related: false,
  innovation_readiness_related: false,
  innovation_use_related: false,
  description: null,
  ...over,
});

/** One evidence of a step 3 list of an Innovation Package (`ipsr_step_3.core.readiness_evidences`), same catalog. */
const packageEv = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  evidence_source: 0,
  link: LINK,
  is_public_file: null,
  file_name: null,
  file_url: LINK,
  gender_related: false,
  environmental_biodiversity_related: false,
  innovation_use_related: false,
  description: null,
  ...over,
});

const lists =
  (held: Record<string, readonly unknown[] | null>): EvidenceLists =>
  (key) =>
    held[key] ?? null;

const IRL = 'innovation_dev.readiness_level';
const IUL = 'innovation_use.use_level.innovation_use_level';
const CORE_READINESS = 'ipsr_step_3.core.readiness_level';
const CORE_USE = 'ipsr_step_3.core.use_level';

describe('levelEvidence: the evidence of a readiness or use level', () => {
  it('Innovation Development: the evidences flagged `innovation_readiness_related`, and only those', () => {
    const held = lists({ [EVIDENCE_KEY]: [ev({ innovation_readiness_related: true, description: 'Table 3' }), ev({ link: 'https://other.org' }), ev({ link: 'https://use.org', innovation_use_related: true })] });
    expect(levelEvidence(IRL, held)).toEqual([{ label: LINK, href: LINK, also: null, isPrivate: false, where: 'Table 3' }]);
  });

  it('Innovation Use: the evidences flagged `innovation_use_related`, and only those', () => {
    const held = lists({ [EVIDENCE_KEY]: [ev({ innovation_readiness_related: true }), ev({ link: 'https://use.org', innovation_use_related: true, is_public_file: false })] });
    expect(levelEvidence(IUL, held)?.map((i) => [i.label, i.isPrivate])).toEqual([['https://use.org', true]]);
  });

  it('Innovation Package: each core level reads its own list, whole (no flag to pass)', () => {
    const held = lists({
      'ipsr_step_3.core.readiness_evidences': [packageEv({ description: 'Readiness proof' })],
      'ipsr_step_3.core.use_evidences': [packageEv({ link: 'https://use.org/1', file_url: 'https://use.org/1' }), packageEv({ link: 'https://use.org/2', file_url: 'https://use.org/2' })],
    });
    expect(levelEvidence(CORE_READINESS, held)?.map((i) => [i.label, i.where])).toEqual([[LINK, 'Readiness proof']]);
    expect(levelEvidence(CORE_USE, held)?.map((i) => i.label)).toEqual(['https://use.org/1', 'https://use.org/2']);
  });

  it('a package list drops an entry that holds nothing (no link, file, name nor details)', () => {
    const held = lists({ 'ipsr_step_3.core.readiness_evidences': [packageEv({ link: null, file_url: null }), packageEv()] });
    expect(levelEvidence(CORE_READINESS, held)?.map((i) => i.label)).toEqual([LINK]);
  });

  it('Evidence read but none flagged for the level: an empty list (the card says so in one line)', () => {
    expect(levelEvidence(IRL, lists({ [EVIDENCE_KEY]: [ev()] }))).toEqual([]);
    expect(levelEvidence(IRL, lists({ [EVIDENCE_KEY]: [] }))).toEqual([]);
    expect(levelEvidence(IUL, lists({ [EVIDENCE_KEY]: [ev({ innovation_readiness_related: true })] }))).toEqual([]);
  });

  it('an empty package list claims nothing (an older package keeps its evidence where the feed does not send it): null', () => {
    expect(levelEvidence(CORE_USE, lists({ 'ipsr_step_3.core.use_evidences': [] }))).toBeNull();
    expect(levelEvidence(CORE_READINESS, lists({ 'ipsr_step_3.core.readiness_evidences': [packageEv({ link: null, file_url: null })] }))).toBeNull();
  });

  it('a source that cannot be read (no Evidence section, an older snapshot): null, nothing to show', () => {
    expect(levelEvidence(IRL, lists({}))).toBeNull();
    expect(levelEvidence(CORE_READINESS, lists({ 'ipsr_step_3.core.use_evidences': [packageEv()] }))).toBeNull();
  });

  it('only true flags count, and an entry that is not an object is skipped', () => {
    const held = lists({ [EVIDENCE_KEY]: ['x', null, ev({ innovation_readiness_related: null }), ev({ innovation_readiness_related: 'true' }), ev({ innovation_readiness_related: 1 })] });
    expect(levelEvidence(IRL, held)).toEqual([]);
  });

  it('any other field takes none: the "current situation" levels of a package and the fields that are not levels', () => {
    const held = lists({ [EVIDENCE_KEY]: [ev({ innovation_readiness_related: true })], 'ipsr_step_3.core.readiness_evidences': [packageEv()] });
    for (const key of ['ipsr_step_3.core.current_readiness_level', 'ipsr_step_3.core.current_use_level', 'innovation_dev.readiness_justification', 'general.title', 'toString']) {
      expect(levelEvidence(key, held)).toBeNull();
      expect(takesLevelEvidence(key)).toBe(false);
    }
    for (const key of [IRL, IUL, CORE_READINESS, CORE_USE]) expect(takesLevelEvidence(key)).toBe(true);
  });

  it('only http(s) opens: any other address is text', () => {
    const held = lists({ [EVIDENCE_KEY]: [ev({ link: 'javascript:alert(1)', innovation_readiness_related: true }), ev({ link: 'www.cgiar.org/report', innovation_readiness_related: true })] });
    expect(levelEvidence(IRL, held)?.map((i) => [i.label, i.href])).toEqual([
      ['javascript:alert(1)', null],
      ['www.cgiar.org/report', null],
    ]);
  });
});

describe('rowEvidence: the evidence link of a current-use row (Innovation Package)', () => {
  it('a list whose entries carry `evidence_link` has row evidence; any other list has none', () => {
    expect(hasRowEvidence([{ actor_type: 1, how_many: 82, evidence_link: LINK }])).toBe(true);
    expect(hasRowEvidence([{ unit_of_measure: 'hectares', quantity: 10, evidence_link: null }])).toBe(true);
    expect(hasRowEvidence([{ actor_type: 1, how_many: 82 }])).toBe(false);
    expect(hasRowEvidence([])).toBe(false);
    expect(hasRowEvidence(['a', 'b'])).toBe(false);
    expect(hasRowEvidence('text')).toBe(false);
    expect(hasRowEvidence(null)).toBe(false);
  });

  it('reads the link trimmed; an http(s) one opens', () => {
    expect(rowEvidence({ how_many: 82, evidence_link: ` ${LINK} ` })).toEqual({ label: LINK, href: LINK });
  });

  it('only a value that is one address, with no space or comma inside, is one href (two addresses or text stay text for the page to link)', () => {
    expect(rowEvidence({ evidence_link: `${LINK} https://b.org/x` })?.href).toBeNull();
    expect(rowEvidence({ evidence_link: `${LINK},https://b.org/x` })?.href).toBeNull();
    expect(rowEvidence({ evidence_link: `Report: ${LINK}` })?.href).toBeNull();
    expect(rowEvidence({ evidence_link: `Report: ${LINK}` })?.label).toBe(`Report: ${LINK}`);
  });

  it('null, blank, absent or not text: no evidence for the row', () => {
    for (const evidence_link of [null, '', '   ', 7, ['x'], undefined]) expect(rowEvidence({ evidence_link })).toBeNull();
    expect(rowEvidence({ how_many: 3 })).toBeNull();
  });

  it('an address that is not http(s) is kept as text, never a link', () => {
    expect(rowEvidence({ evidence_link: 'javascript:alert(1)' })).toEqual({ label: 'javascript:alert(1)', href: null });
    expect(rowEvidence({ evidence_link: 'See the annual report, page 4' })).toEqual({ label: 'See the annual report, page 4', href: null });
  });
});

describe('useNumbersEvidence: the evidence of the user numbers of an Innovation Use result', () => {
  // Santi (back lead), 14-dic-2026: outside packages the rows have no `evidence_link`; they read the result's evidence.
  const NUMBERS = ['innovation_use.current_use.actors', 'innovation_use.current_use.organizations', 'innovation_use.current_use.measures'];

  it('actors, organizations and measures read the evidences flagged `innovation_use_related`, and only those', () => {
    const held = lists({ [EVIDENCE_KEY]: [ev({ innovation_readiness_related: true }), ev({ link: 'https://use.org', innovation_use_related: true, description: 'Table 2' }), ev({ link: 'https://other.org', gender_related: true })] });
    for (const key of NUMBERS) {
      expect(takesUseNumbersEvidence(key)).toBe(true);
      expect(useNumbersEvidence(key, held)).toEqual([{ label: 'https://use.org', href: 'https://use.org', also: null, isPrivate: false, where: 'Table 2' }]);
    }
  });

  it('the same entries as the use level of the result, read the same way', () => {
    const held = lists({ [EVIDENCE_KEY]: [ev({ innovation_use_related: true }), ev({ link: 'https://use.org/2', file_url: 'https://files.org/2.pdf', innovation_use_related: true, is_public_file: false })] });
    for (const key of NUMBERS) expect(useNumbersEvidence(key, held)).toEqual(levelEvidence(IUL, held));
  });

  it('Evidence read but none flagged for use: an empty list (the card says so in one line)', () => {
    for (const key of NUMBERS) {
      expect(useNumbersEvidence(key, lists({ [EVIDENCE_KEY]: [ev({ innovation_readiness_related: true })] }))).toEqual([]);
      expect(useNumbersEvidence(key, lists({ [EVIDENCE_KEY]: [] }))).toEqual([]);
      expect(useNumbersEvidence(key, lists({ [EVIDENCE_KEY]: ['x', null, ev({ innovation_use_related: 'true' })] }))).toEqual([]);
    }
  });

  it('an Evidence section that cannot be read: null, nothing to show', () => {
    for (const key of NUMBERS) expect(useNumbersEvidence(key, lists({}))).toBeNull();
  });

  it('only http(s) opens: any other address is text', () => {
    const held = lists({ [EVIDENCE_KEY]: [ev({ link: 'javascript:alert(1)', innovation_use_related: true }), ev({ link: 'www.cgiar.org/report', innovation_use_related: true })] });
    expect(useNumbersEvidence(NUMBERS[0], held)?.map((i) => [i.label, i.href])).toEqual([
      ['javascript:alert(1)', null],
      ['www.cgiar.org/report', null],
    ]);
  });

  it('any other field takes none: the 2030 projection, the package current use (own row links), the levels, the rest', () => {
    const held = lists({ [EVIDENCE_KEY]: [ev({ innovation_use_related: true })] });
    const others = [
      'innovation_use.projection_2030.actors',
      'innovation_use.projection_2030.organizations',
      'innovation_use.projection_2030.measures',
      'innovation_use.current_use_update.new_users_added',
      'ipsr_step_3.core.current_use.actors',
      IUL,
      IRL,
      'general.title',
      'toString',
    ];
    for (const key of others) {
      expect(useNumbersEvidence(key, held)).toBeNull();
      expect(takesUseNumbersEvidence(key)).toBe(false);
    }
    for (const key of NUMBERS) expect(takesLevelEvidence(key)).toBe(false);
  });
});
