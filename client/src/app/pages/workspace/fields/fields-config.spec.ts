import { commonBaseline, commonRowVm, isException, commonSections, commonValue, countCommon, describeChange, effective, rowVm, toEdit, withTocSection, groupChanges } from './fields-config';

describe('fields-config', () => {
  it('describes a state change with the flags it turns on', () => {
    const hidden = { state: 'hidden' as const, core: false, ai: false };
    expect(describeChange(hidden, { state: 'assessed', core: true, ai: false })).toBe('Assessed, was Hidden; Core on');
    expect(describeChange({ state: 'assessed', core: true, ai: true }, effective({ state: 'view_only', core: true, ai: true }))).toBe(
      'View only, was Assessed',
    );
    expect(describeChange({ state: 'assessed', core: false, ai: false }, { state: 'assessed', core: true, ai: false })).toBe('Core turned on');
  });

  it('names AI changes in the change summary and the publish review (F-021)', () => {
    const assessed = { state: 'assessed' as const, core: false, ai: false };
    expect(describeChange(assessed, { ...assessed, ai: true })).toBe('AI helper turned on');
    expect(describeChange({ ...assessed, ai: true }, assessed)).toBe('AI helper turned off');
    expect(describeChange({ state: 'hidden', core: false, ai: false }, { state: 'assessed', core: true, ai: true })).toBe(
      'Assessed, was Hidden; Core on, AI helper on',
    );
  });

  it('sends Core and AI only with an assessed field (S-14)', () => {
    expect(toEdit('t', 'f', { state: 'view_only', core: true, ai: true })).toEqual({
      resultTypeKey: 't',
      fieldKey: 'f',
      visibility: 'view_only',
      isCore: false,
      isAiInput: false,
    });
    expect(effective({ state: 'assessed', core: true, ai: false }).core).toBe(true);
  });

  it('a never published field counts as hidden, and only a required field warns when not assessed', () => {
    const base = { key: 'k', label: 'K', isNew: false, unclassified: true, draft: { visibility: 'hidden' as const, isCore: false, isAiInput: false }, published: null };
    const required = rowVm({ ...base, requirement: 'required' }, { state: 'hidden', core: false, ai: false }, true);
    expect(required.changed).toBe(false);
    expect(required.requiredHidden).toBe(true);
    expect(required.notSet).toBe(true);
    const conditional = rowVm({ ...base, requirement: 'conditional' }, { state: 'hidden', core: false, ai: false }, true);
    expect(conditional.requiredHidden).toBe(false);
    expect(conditional.conditional).toBe(true);
  });

  it('a conditional field never reads "Not set yet" (F-023, testing log 23-nov)', () => {
    const base = { key: 'k', label: 'K', isNew: false, unclassified: true, draft: { visibility: 'hidden' as const, isCore: false, isAiInput: false }, published: null };
    const conditional = rowVm({ ...base, requirement: 'conditional' }, { state: 'hidden', core: false, ai: false }, true);
    expect(conditional.conditional).toBe(true);
    expect(conditional.notSet).toBe(false);
    const optional = rowVm({ ...base, requirement: 'optional' }, { state: 'hidden', core: false, ai: false }, true);
    expect(optional.notSet).toBe(true);
  });

  // ── Common fields (F-004) ──
  const opt = (visibility: 'hidden' | 'view_only' | 'assessed', isCore = false, isAiInput = false) => ({ visibility, isCore, isAiInput });
  const f = (key: string, draft = opt('hidden'), published: ReturnType<typeof opt> | null = draft) => ({
    key,
    label: key.toUpperCase(),
    requirement: 'required' as const,
    isNew: false,
    unclassified: false,
    draft,
    published,
  });
  const type = (key: string, sections: Record<string, ReturnType<typeof f>[]>) => ({
    key,
    label: key,
    level: 'output',
    sections: Object.entries(sections).map(([k, fields]) => ({ key: k, label: k, fields })),
  });

  it('common fields are the ones most result types have, once each, under their section and in catalog order', () => {
    const types = [
      type('a', { general: [f('title'), f('year')], own_a: [f('a_only')] }),
      type('b', { general: [f('title'), f('year'), f('pair')], geo: [f('scope')] }),
      type('c', { general: [f('title'), f('pair')], geo: [f('scope')] }),
      type('d', { general: [f('title')], geo: [f('scope')] }),
    ];
    const common = commonSections(types);
    // `year` and `pair` are in 2 of 4 (not most), `a_only` in 1: they stay per type.
    expect(common.map((s) => [s.key, s.fields.map((x) => x.key)])).toEqual([
      ['general', ['title']],
      ['geo', ['scope']],
    ]);
    expect(common[0].fields[0].types.map((t) => t.typeKey)).toEqual(['a', 'b', 'c', 'd']);
    expect(common[1].fields[0].types.map((t) => t.typeKey)).toEqual(['b', 'c', 'd']);
    // Nothing is common with one result type: the picker has no such entry.
    expect(commonSections([types[0]])).toEqual([]);
  });

  it('a common value is what every type agrees on; a different state, Core or AI makes it vary', () => {
    const assessed = { state: 'assessed' as const, core: true, ai: false };
    expect(commonValue([assessed, assessed])).toEqual({ state: 'assessed', core: true, ai: false, varies: false });
    expect(commonValue([assessed, { state: 'hidden', core: false, ai: false }])).toEqual({ state: null, core: false, ai: false, varies: true });
    expect(commonValue([assessed, { ...assessed, core: false }])).toEqual({ state: 'assessed', core: false, ai: false, varies: true });
    // A Core left on under a state that cannot have it does not count as a difference.
    expect(commonValue([{ state: 'view_only', core: true, ai: true }, { state: 'view_only', core: false, ai: false }]).varies).toBe(false);
    expect(countCommon([commonValue([assessed, assessed]), commonValue([assessed, { state: 'hidden', core: false, ai: false }])])).toEqual({
      total: 2,
      assessed: 1,
      core: 1,
      ai: 0,
      hidden: 0,
      view: 0,
      mixed: 1,
    });
  });

  it('F-069: the common setting is the one most result types follow; with a tie or no repeat there is none', () => {
    const a = { state: 'assessed' as const, core: false, ai: false };
    const h = { state: 'hidden' as const, core: false, ai: false };
    const v = { state: 'view_only' as const, core: false, ai: false };
    expect(commonBaseline([a, a, h])).toEqual(a);
    expect(commonBaseline([a, a, a, h, h, v])).toEqual(a);
    expect(commonBaseline([a, h])).toBeNull();
    expect(commonBaseline([a, a, h, h])).toBeNull();
    expect(commonBaseline([a, h, v])).toBeNull();
    // Core left on under a state that cannot have it is the same setting.
    expect(commonBaseline([{ ...v, core: true }, v, a])).toEqual(v);
    expect(isException(h, a)).toBe(true);
    expect(isException(a, a)).toBe(false);
    expect(isException(h, null)).toBe(false);
    // A field the type never classified reads hidden, but it follows the common setting.
    expect(isException(h, a, true)).toBe(false);
    // The row shows the common setting and how many types keep their own.
    expect(commonValue([a, a, h], a)).toEqual({ state: 'assessed', core: false, ai: false, varies: true });
    // Two exceptions alike out of three: still the common setting it was given, not the one most types have now.
    expect(commonValue([h, h, a], a)).toEqual({ state: 'assessed', core: false, ai: false, varies: true });
    // A type that never classified it is no exception: the types that follow disagree, so no state is shown.
    expect(commonValue([a, a, h], a, [false, false, true]).state).toBeNull();
  });

  it('F-069: on a tie the published setting is the common one, when it is one of the leaders', () => {
    const a = { state: 'assessed' as const, core: false, ai: false };
    const h = { state: 'hidden' as const, core: false, ai: false };
    const v = { state: 'view_only' as const, core: false, ai: false };
    expect(commonBaseline([a, a, h, h], [a, a, a, a])).toEqual(a);
    expect(commonBaseline([a, a, h, h], [h, h, h, a])).toEqual(h);
    // The published one is not among the leaders, or the published copy ties too: none.
    expect(commonBaseline([a, a, h, h], [v, v, v, v])).toBeNull();
    expect(commonBaseline([a, a, h, h], [a, a, h, h])).toBeNull();
    // No tie: the published copy does not matter.
    expect(commonBaseline([h, h, a], [a, a, a])).toEqual(h);
  });

  it('a common row says how many result types it reaches and, when they disagree, what each one has', () => {
    const types = [
      type('Policy change', { general: [f('title', opt('assessed', true), opt('hidden'))] }),
      type('Innovation use', { general: [f('title', opt('hidden'))] }),
      type('Other output', { general: [f('other')] }),
    ];
    const title = commonSections(types)[0].fields[0];
    const mixed = commonRowVm(title, title.types.map((t) => ({ state: t.field.draft.visibility, core: t.field.draft.isCore, ai: t.field.draft.isAiInput })), false, 3);
    expect(mixed.reach).toBe('2 of 3 result types');
    expect(mixed.mixedState).toBe(true);
    expect(mixed.active).toBe(false);
    expect(mixed.varies).toEqual([
      { type: 'Policy change', value: 'Assessed, Core' },
      { type: 'Innovation use', value: 'Hidden' },
    ]);
    // One type differs from what is published: the row carries the unpublished stripe.
    expect(mixed.changed).toBe(true);

    const agreed = commonRowVm(title, [{ state: 'assessed', core: true, ai: true }, { state: 'assessed', core: true, ai: true }], false, 2);
    expect(agreed.reach).toBe('All 2 result types');
    expect(agreed.mixedState).toBe(false);
    expect(agreed.varies).toBeUndefined();
    expect(agreed.active).toBe(true);
    expect(agreed.effective).toEqual({ state: 'assessed', core: true, ai: true });
  });

  // ── Theory of Change section (P2-4254, same rule as Review / server OQ-7) ──
  it('moves the ToC fields (toc.* and the Science Program) to a "Theory of Change" section just before the section that held them', () => {
    const t = type('policy_change', {
      general_information: [f('general.title')],
      contributors_partners: [f('contributors.lead_center'), f('toc.planned_result'), f('toc.entries'), f('contributors.science_programs'), f('partners.not_applicable')],
      evidence: [f('evidence.items')],
    });
    const grouped = withTocSection(t);
    expect(grouped.sections.map((s) => [s.key, s.label, s.fields.map((x) => x.key)])).toEqual([
      ['general_information', 'general_information', ['general.title']],
      ['theory_of_change', 'Theory of Change', ['toc.planned_result', 'toc.entries', 'contributors.science_programs']],
      ['contributors_partners', 'contributors_partners', ['contributors.lead_center', 'partners.not_applicable']],
      ['evidence', 'evidence', ['evidence.items']],
    ]);
    // Same field objects: drafts, keys and what is published do not change.
    expect(grouped.sections[1].fields[0]).toBe(t.sections[1].fields[1]);
    // No ToC field: the type is left as it is.
    const plain = type('x', { general_information: [f('general.title')] });
    expect(withTocSection(plain)).toBe(plain);
    // A section that only held ToC fields is not left empty.
    expect(withTocSection(type('y', { contributors_partners: [f('toc.entries')] })).sections.map((s) => s.key)).toEqual(['theory_of_change']);
  });

  // ── Counting changes: a common field changed alike in its result types is one change (1-dic-2026) ──
  it('groups a common change shared by most of its result types; the type whose change differs and own fields stay per type', () => {
    const types = ['a', 'b', 'c'].map((k) => type(k, { g: [f('title'), f('year')] }));
    const common = commonSections(types).flatMap((s) => s.fields);
    const change = (id: string, description: string) => ({ id, name: id.toUpperCase(), description });
    const grouped = groupChanges(
      [
        { typeKey: 'a', type: 'A', changes: [change('title', 'Assessed, was Hidden'), change('own', 'Assessed, was Hidden')] },
        { typeKey: 'b', type: 'B', changes: [change('title', 'Assessed, was Hidden'), change('year', 'View only, was Hidden')] },
        { typeKey: 'c', type: 'C', changes: [change('title', 'View only, was Hidden')] },
      ],
      common,
    );
    expect(grouped).toEqual([
      { typeKey: ':common', type: 'Common fields', changes: [{ id: 'title', name: 'TITLE', description: 'Assessed, was Hidden · 2 result types', typeKeys: ['a', 'b'] }] },
      { typeKey: 'a', type: 'A', changes: [change('own', 'Assessed, was Hidden')] },
      // A common field changed in one type only is that type's exception.
      { typeKey: 'b', type: 'B', changes: [change('year', 'View only, was Hidden')] },
      { typeKey: 'c', type: 'C', changes: [change('title', 'View only, was Hidden')] },
    ]);
    // Nothing common changed: the groups are the per-type ones.
    expect(groupChanges([{ typeKey: 'a', type: 'A', changes: [change('own', 'x')] }], common)).toEqual([{ typeKey: 'a', type: 'A', changes: [change('own', 'x')] }]);
  });
});

