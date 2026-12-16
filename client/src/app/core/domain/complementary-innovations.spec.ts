import { complementaryEntries, complementaryEvidenceEntries } from './complementary-innovations';

const LABELS = {
  readiness_levels: { '17': 'Semi-Controlled Testing', '18': 'Prototype', '20': 'Uncontrolled Testing' },
  use_levels: { '4': 'Partners', '5': 'Unconnected next-user' },
};

const evidence = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  evidence_source: 0,
  link: 'https://hdl.handle.net/10568/185065',
  is_public_file: null,
  file_name: null,
  file_url: 'https://hdl.handle.net/10568/185065',
  gender_related: false,
  description: 'Test evidence for the readiness level.',
  ...over,
});

/** As result 10212 on qatest sends one entry (10-dic-2026), trimmed. */
const entry = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  current_readiness_level: null,
  current_use_level: null,
  readiness_level: 17,
  readiness_level_number: 6,
  readiness_evidences: [evidence()],
  use_level: '4',
  use_level_number: 3,
  use_evidences: [evidence({ link: 'https://hdl.handle.net/10568/181712', file_url: 'https://hdl.handle.net/10568/181712', description: 'Use proof.' })],
  ...over,
});

describe('complementaryEntries (F-066)', () => {
  it('reads one entry as level number, name and evidence on each side', () => {
    const [e] = complementaryEntries([entry()], LABELS)!;
    expect(e.n).toBe(1);
    expect(e.readiness).toMatchObject({ level: 6, name: 'Semi-Controlled Testing', current: null });
    expect(e.use).toMatchObject({ level: 3, name: 'Partners', current: null });
    expect(e.readiness.evidences).toEqual([
      { label: 'hdl.handle.net/10568/185065', url: 'https://hdl.handle.net/10568/185065', href: 'https://hdl.handle.net/10568/185065', isPrivate: false, where: 'Test evidence for the readiness level.' },
    ]);
    expect(e.use.evidences[0].url).toBe('https://hdl.handle.net/10568/181712');
  });

  it('numbers several entries 1, 2, 3 and skips an entry that holds nothing', () => {
    const rows = complementaryEntries([entry(), {}, entry({ readiness_level_number: 7 }), entry({ use_level_number: 4 })], LABELS)!;
    expect(rows.map((r) => r.n)).toEqual([1, 2, 3]);
    expect(rows[1].readiness.level).toBe(7);
  });

  it('gives null (fall back to the flat text) when the value is not a list of entries', () => {
    expect(complementaryEntries(null, LABELS)).toBeNull();
    expect(complementaryEntries([], LABELS)).toBeNull();
    expect(complementaryEntries([{}], LABELS)).toBeNull();
    expect(complementaryEntries('text', LABELS)).toBeNull();
    expect(complementaryEntries(['a', 'b'], LABELS)).toBeNull();
  });

  it('OQ-2: level 0 is a level, not a missing one', () => {
    const [e] = complementaryEntries([entry({ readiness_level_number: 0, use_level_number: '0' })], LABELS)!;
    expect(e.readiness.level).toBe(0);
    expect(e.use.level).toBe(0);
  });

  it('shows no number when the level number is missing or outside 0 to 9', () => {
    const [a] = complementaryEntries([entry({ readiness_level_number: null, use_level_number: 12 })], LABELS)!;
    expect(a.readiness.level).toBeNull();
    expect(a.readiness.name).toBe('Semi-Controlled Testing');
    expect(a.use.level).toBeNull();
  });

  it('OQ-4: splits "Level 6 - Name" when a label carries its number, and strips it from the name beside a number field', () => {
    const labels = { readiness_levels: { '17': 'Level 6 – Semi-Controlled Testing' }, use_levels: { '4': '3. Partners' } };
    const [a] = complementaryEntries([entry({ readiness_level_number: null, use_level_number: null })], labels)!;
    expect(a.readiness).toMatchObject({ level: 6, name: 'Semi-Controlled Testing' });
    expect(a.use).toMatchObject({ level: 3, name: 'Partners' });
    const [b] = complementaryEntries([entry()], labels)!;
    expect(b.readiness).toMatchObject({ level: 6, name: 'Semi-Controlled Testing' });
  });

  it('falls back to the id as the name when the snapshot has no label for it', () => {
    const [e] = complementaryEntries([entry({ readiness_level: 99 })], LABELS)!;
    expect(e.readiness.name).toBe('99');
  });

  it('OQ-1: the badge is the evidence-based level; the current one is a secondary line only when it differs', () => {
    const [same, differs, only] = complementaryEntries(
      [
        entry({ readiness_level: 18, readiness_level_number: 7, current_readiness_level: 18, current_use_level: 4 }),
        entry({ readiness_level: 18, readiness_level_number: 7, current_readiness_level: 20 }),
        entry({ readiness_level: null, readiness_level_number: null, current_readiness_level: 20, current_use_level: 5 }),
      ],
      LABELS,
    )!;
    expect(same.readiness).toMatchObject({ name: 'Prototype', current: null });
    expect(same.use).toMatchObject({ name: 'Partners', current: null });
    expect(differs.readiness.current).toBe('Uncontrolled Testing');
    expect(only.readiness).toMatchObject({ level: null, name: null, current: 'Uncontrolled Testing' });
    expect(only.use).toMatchObject({ name: 'Partners', current: 'Unconnected next-user' });
  });

  it('OQ-3: lists every evidence of a side, in order, and drops empty ones', () => {
    const [e] = complementaryEntries(
      [entry({ readiness_evidences: [evidence({ link: 'https://a.org/1', file_url: null }), { link: null, file_url: null, file_name: null, description: null }, evidence({ link: 'https://b.org/2/', file_url: null, description: null })] })],
      LABELS,
    )!;
    expect(e.readiness.evidences.map((x) => x.label)).toEqual(['a.org/1', 'b.org/2']);
    expect(e.readiness.evidences[1].where).toBeNull();
  });

  it('keeps the (Private) mark of a private file and shows a file name with no link as plain text', () => {
    const [e] = complementaryEntries(
      [entry({ readiness_evidences: [evidence({ evidence_source: 1, link: null, file_url: 'https://files.org/x.pdf', is_public_file: false }), evidence({ link: null, file_url: null, file_name: 'notes.docx' })] })],
      LABELS,
    )!;
    expect(e.readiness.evidences[0]).toMatchObject({ isPrivate: true, href: 'https://files.org/x.pdf' });
    expect(e.readiness.evidences[1]).toMatchObject({ label: 'notes.docx', url: null, href: null });
  });

  it('opens only http(s) addresses', () => {
    const [e] = complementaryEntries([entry({ readiness_evidences: [evidence({ link: 'javascript:alert(1)', file_url: null })] })], LABELS)!;
    expect(e.readiness.evidences[0].href).toBeNull();
  });

  // QA-15 (evidence of the complementary innovations / enablers, 14-dic-2026), same class as the evidence blocks
  // (`evidenceLinkOf`): Reporting only warns on a bad link and saves it anyway, so a value can hold two addresses or an
  // address inside text. Only a value that is ONE http(s) address is one href; the rest keeps its whole text, which the
  // table cuts into one anchor per address.
  it('a value that is not one address (two of them, one inside text) is no href and keeps its whole text', () => {
    const two = 'https://a.org/1 https://b.org/2';
    const inText = 'Report: https://a.org/1, page 4';
    const [e] = complementaryEntries([entry({ readiness_evidences: [evidence({ link: two, file_url: two }), evidence({ link: inText, file_url: inText })] })], LABELS)!;
    expect(e.readiness.evidences.map(({ label, url, href }) => ({ label, url, href }))).toEqual([
      { label: two, url: two, href: null },
      { label: inText, url: inText, href: null },
    ]);
  });

  it('an entry with only one side still reads, the other side empty', () => {
    const [e] = complementaryEntries([entry({ use_level: null, use_level_number: null, use_evidences: [] })], LABELS)!;
    expect(e.use).toEqual({ level: null, name: null, current: null, evidences: [] });
    expect(e.readiness.level).toBe(6);
  });
});

describe('complementaryEvidenceEntries: the evidence of every enabler, both levels', () => {
  it('lists the readiness and the use evidences of each entry, raw (their Impact Area flags stay)', () => {
    const tagged = evidence({ gender_related: true });
    const use = evidence({ link: 'https://hdl.handle.net/10568/181712' });
    expect(complementaryEvidenceEntries([entry({ readiness_evidences: [tagged], use_evidences: [use] }), entry({ readiness_evidences: [], use_evidences: [tagged] })])).toEqual([tagged, use, tagged]);
  });

  it('is empty for an older entry without the lists, a list that is not one, and a value that is not a list', () => {
    expect(complementaryEvidenceEntries([{ current_readiness_level: 16 }, 'x', null, entry({ readiness_evidences: null, use_evidences: 'https://a.org' })])).toEqual([]);
    expect(complementaryEvidenceEntries('plain text')).toEqual([]);
    expect(complementaryEvidenceEntries(null)).toEqual([]);
  });
});

// QA-15: the back names each entry (`entryElements`, same index as `value`); the pairing is made BEFORE empty entries drop.
describe('complementaryEntries: entryElements (QA-15)', () => {
  const elements = [
    { resultId: 101, label: 'P-101 - Seed kit' },
    { resultId: 102, label: 'P-102 - Credit' },
    { resultId: 103, label: null },
  ];

  it('names each entry with its label, and with the result id when the label is null', () => {
    const rows = complementaryEntries([entry(), entry(), entry()], LABELS, elements)!;
    expect(rows.map((r) => r.element)).toEqual(['P-101 - Seed kit', 'P-102 - Credit', '103']);
  });

  it('pairs before the empty entries drop: an empty entry takes its own name away, not the next one\'s', () => {
    const rows = complementaryEntries([entry(), {}, entry()], LABELS, elements)!;
    expect(rows.map((r) => [r.n, r.element])).toEqual([[1, 'P-101 - Seed kit'], [2, '103']]);
  });

  it('keeps today\'s numbering (element null) when the key is absent or the pairing cannot be trusted', () => {
    const value = [entry(), entry()];
    for (const bad of [undefined, null, [], [elements[0]], elements, 'x', [{ resultId: 'a', label: 'x' }, elements[1]], [null, elements[1]]]) {
      expect(complementaryEntries(value, LABELS, bad as never)!.map((r) => r.element)).toEqual([null, null]);
    }
  });

  it('ignores a blank label (shows the result id)', () => {
    const rows = complementaryEntries([entry()], LABELS, [{ resultId: 7, label: '  ' }])!;
    expect(rows[0].element).toBe('7');
  });
});
