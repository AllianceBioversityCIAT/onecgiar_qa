import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { APP_CONFIG } from '../../../core/config/app-config';
import { Toasts } from '../../../core/http/toasts';
import { QaSegmented, QaSelect } from '../../../ui';
import { FieldsPublishConfirm } from './fields-publish-confirm';
import { FieldsRow } from './fields-row';
import { FieldsStore } from './fields-store';
import { FieldsView } from './fields-view';

const API = 'https://api.test/api/v1';
const FC = `${API}/cycles/34/field-config`;
const meta = { requestId: 'r', timestamp: 't' };
const ok = (data: unknown) => ({ success: true, data, meta });

interface Options {
  visibility: string;
  isCore: boolean;
  isAiInput: boolean;
}
const hidden: Options = { visibility: 'hidden', isCore: false, isAiInput: false };
const viewOnly: Options = { visibility: 'view_only', isCore: false, isAiInput: false };
const assessed: Options = { visibility: 'assessed', isCore: false, isAiInput: false };
const assessedCore: Options = { visibility: 'assessed', isCore: true, isAiInput: false };
const field = (key: string, draft: Options, published: Options = draft) => ({ key, label: key, requirement: 'optional', isNew: false, unclassified: false, draft, published });

/**
 * Three result types. `title` is in all of them, `year` in two (still most of them), `stage` only in
 * Policy change (not common). `title` per type comes from the test; `yearPublished` differs from the draft after an edit.
 */
const view = (title: readonly [Options, Options, Options], year: Options = hidden, yearPublished: Options = year) => ({
  cycleId: 34,
  year: 2026,
  catalogVersion: '2026.30',
  revision: 2,
  latestVersion: { number: 1, publishedAt: '2026-10-26T21:20:51Z' },
  resultTypes: [
    {
      key: 'policy_change',
      label: 'Policy change',
      level: 'outcome',
      sections: [
        { key: 'general', label: 'General information', fields: [field('title', title[0]), field('year', year, yearPublished)] },
        { key: 'policy', label: 'Policy change', fields: [field('stage', hidden)] },
      ],
    },
    { key: 'innovation_use', label: 'Innovation use', level: 'outcome', sections: [{ key: 'general', label: 'General information', fields: [field('title', title[1]), field('year', year, yearPublished)] }] },
    { key: 'capacity_sharing', label: 'Capacity sharing', level: 'output', sections: [{ key: 'general', label: 'General information', fields: [field('title', title[2])] }] },
  ],
  notInCatalog: [],
});

const COMMON = ':common';

/** F-004: the fields the result types share are configured once (Ángel 30-nov-2026, meeting 11-nov). */
describe('FieldsView — Common fields (F-004)', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<FieldsView>;
  let host: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Toasts, useValue: { error: vi.fn(), success: vi.fn(), info: vi.fn() } },
        { provide: APP_CONFIG, useValue: { name: 'test', apiBaseUrl: API, ssoCallbackPath: '/auth/callback' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  const settle = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
    await fixture.whenStable();
  };

  async function render(data: ReturnType<typeof view>): Promise<void> {
    fixture = TestBed.createComponent(FieldsView);
    fixture.autoDetectChanges();
    http.expectOne(`${API}/cycles`).flush(ok([{ id: 34, year: 2026, name: '2026 cycle', status: 'active' }]));
    await settle();
    http.expectOne(FC).flush(ok(data));
    await settle();
    host = fixture.nativeElement as HTMLElement;
  }

  const picker = () => fixture.debugElement.query(By.directive(QaSelect)).componentInstance as QaSelect;
  async function pick(value: string): Promise<void> {
    picker().value.set(value);
    await settle();
  }
  const segmentedOf = (name: string) =>
    fixture.debugElement.queryAll(By.directive(QaSegmented)).find((d) => (d.componentInstance as QaSegmented).ariaLabel()?.startsWith(`In QA: ${name}`))
      ?.componentInstance as QaSegmented | undefined;
  const switchOf = (label: string) => host.querySelector<HTMLElement>(`[role="switch"][aria-label="${label}"]`);
  const item = (resultTypeKey: string, fieldKey: string, o: Options) => ({ resultTypeKey, fieldKey, ...o });

  it('offers Common fields first in the picker and lists each shared field once, with the result types it reaches', async () => {
    await render(view([assessed, assessed, assessed]));
    const options = picker().options();
    expect(options[0]).toEqual(expect.objectContaining({ value: COMMON, label: 'Common fields', description: '2 fields shared by the result types' }));
    expect(options.slice(1).map((o) => o.value)).toEqual(['policy_change', 'innovation_use', 'capacity_sharing']);

    await pick(COMMON);
    expect(fixture.debugElement.queryAll(By.directive(QaSegmented)).length).toBe(2);
    expect(segmentedOf('title')!.value()).toBe('assessed');
    expect(segmentedOf('year')!.value()).toBe('hidden');
    expect(segmentedOf('stage')).toBeUndefined();
    expect(host.textContent).toContain('All 3 result types');
    expect(host.textContent).toContain('2 of 3 result types');
    expect(host.textContent).not.toContain('Varies by type · ');
    expect(host.textContent).toContain('a change here applies to every result type that follows the common setting');
  });

  it('one click on a common field saves it in every result type that has it: one PATCH, one item per type', async () => {
    await render(view([assessed, assessed, assessed]));
    await pick(COMMON);
    segmentedOf('year')!.value.set('view_only');
    const reqs = http.match(`${FC}/draft`);
    expect(reqs.length).toBe(1);
    expect(reqs[0].request.method).toBe('PATCH');
    // Capacity sharing has no `year`: it gets nothing.
    expect(reqs[0].request.body).toEqual({ items: [item('policy_change', 'year', viewOnly), item('innovation_use', 'year', viewOnly)] });
    reqs[0].flush(ok(view([assessed, assessed, assessed], viewOnly, hidden)));
    await settle();
    expect(segmentedOf('year')!.value()).toBe('view_only');
    // One change made once, saved in the 2 result types that have the field: it counts once (1-dic-2026).
    expect(host.textContent).toContain('1 unpublished change across 2 result types');
  });

  it('a field the result types disagree on shows no state and no Core / AI switch, and says it varies', async () => {
    await render(view([assessedCore, hidden, viewOnly]));
    await pick(COMMON);
    const title = segmentedOf('title')!;
    expect(title.value()).toBeNull();
    expect(title.ariaLabel()).toBe('In QA: title (varies by type)');
    expect(switchOf('Core: title')).toBeNull();
    expect(switchOf('AI helper: title')).toBeNull();
    expect(host.textContent).toContain('Varies by type');
    // The chip counts it apart: it is neither hidden, view only nor assessed for everyone.
    const chips = [...host.querySelectorAll('[aria-label="Show fields"] button')].map((b) => b.textContent!.replace(/\s+/g, ' ').trim());
    expect(chips).toEqual(['All fields2', 'Hidden1', 'View only0', 'Assessed0', 'Varies by type1', 'Core only0']);
  });

  it('choosing a state on a mixed field unifies the state and keeps each type its own Core', async () => {
    await render(view([assessedCore, hidden, viewOnly]));
    await pick(COMMON);
    segmentedOf('title')!.value.set('assessed');
    const req = http.expectOne(`${FC}/draft`);
    expect(req.request.body.items).toEqual([
      item('policy_change', 'title', assessedCore),
      item('innovation_use', 'title', assessed),
      item('capacity_sharing', 'title', assessed),
    ]);
    req.flush(ok(view([assessedCore, assessed, assessed])));
    await settle();
    // Same state now, Core still differs: the switch is there and the row still says it varies.
    expect(segmentedOf('title')!.value()).toBe('assessed');
    expect(switchOf('Core: title')!.getAttribute('aria-checked')).toBe('false');
    expect(host.textContent).toContain('Varies by type');
  });

  it('Core and AI only travel with Assessed: a state below it drops them in every type, and Core turns on for all at once', async () => {
    await render(view([assessedCore, assessed, assessed]));
    await pick(COMMON);
    switchOf('Core: title')!.click();
    const core = http.expectOne(`${FC}/draft`);
    // Policy change is the exception (it already has Core, F-069): only the two types that follow the common setting are sent.
    expect(core.request.body.items).toEqual(['innovation_use', 'capacity_sharing'].map((t) => item(t, 'title', assessedCore)));
    core.flush(ok(view([assessedCore, assessedCore, assessedCore])));
    await settle();
    expect(switchOf('Core: title')!.getAttribute('aria-checked')).toBe('true');
    expect(host.textContent).not.toContain('Varies by type · ');

    segmentedOf('title')!.value.set('view_only');
    const down = http.expectOne(`${FC}/draft`);
    expect(down.request.body.items).toEqual(['policy_change', 'innovation_use', 'capacity_sharing'].map((t) => item(t, 'title', viewOnly)));
    down.flush(ok(view([viewOnly, viewOnly, viewOnly])));
    await settle();
    expect(switchOf('Core: title')).toBeNull();
  });

  it('a closed cycle is read only in Common fields too: the controls are off and nothing is sent', async () => {
    await render(view([assessed, assessed, assessed]));
    await pick(COMMON);
    const store = fixture.debugElement.injector.get(FieldsStore);
    store.cycle.set({ ...store.cycle()!, status: 'closed' });
    await settle();
    expect(segmentedOf('title')!.disabled()).toBe(true);
    expect(switchOf('Core: title')!.hasAttribute('disabled') || switchOf('Core: title')!.getAttribute('aria-disabled') === 'true').toBe(true);
    segmentedOf('title')!.value.set('hidden');
    await settle();
    http.expectNone(`${FC}/draft`);
  });

  const text = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const note = () => host.querySelector('[data-testid="fields-own-note"]');
  const chips = () => [...host.querySelectorAll('[aria-label="Show fields"] button')].map((b) => text(b));
  /** Section bars as "name|N of M assessed", spaces dropped (the bar is made of spans). */
  const sectionBars = () => [...host.querySelectorAll('qa-fields-section > button')].map((b) => (b.textContent ?? '').replace(/\s+/g, ''));
  const rowOf = (id: string) =>
    fixture.debugElement.queryAll(By.directive(FieldsRow)).map((d) => d.componentInstance as FieldsRow).find((r) => r.row().id === id);

  // ── P2-4254 AC3 (María Julia, 1-dic-2026): Common fields is the baseline; a result type shows only its own fields. ──

  it('opens on Common fields when the result types share fields, without the per-type line', async () => {
    await render(view([assessed, assessed, assessed]));
    expect(picker().value()).toBe(COMMON);
    expect(segmentedOf('title')).toBeDefined();
    expect(segmentedOf('stage')).toBeUndefined();
    expect(note()).toBeNull();
  });

  it('with a single result type there is nothing common: it opens on that type, with every field and no line', async () => {
    const data = view([assessed, assessed, assessed]);
    await render({ ...data, resultTypes: data.resultTypes.slice(0, 1) });
    expect(picker().value()).toBe('policy_change');
    expect(picker().options().map((o) => o.value)).toEqual(['policy_change']);
    expect(['title', 'year', 'stage'].every((k) => segmentedOf(k) !== undefined)).toBe(true);
    expect(note()).toBeNull();
  });

  it('a result type lists only its own fields: no common row, no empty section, counts of what is shown', async () => {
    await render(view([assessed, assessed, assessed]));
    await pick('policy_change');
    expect(segmentedOf('title')).toBeUndefined();
    expect(segmentedOf('year')).toBeUndefined();
    expect(segmentedOf('stage')!.value()).toBe('hidden');
    // "General information" only had common fields: it is not painted. The other section counts its own field.
    expect(sectionBars()).toEqual(['Policychange0of1assessed']);
    expect(chips()).toEqual(['All fields1', 'Hidden1', 'View only0', 'Assessed0', 'Core only0']);
    // title is assessed in Policy change: the "nothing assessed" hint is about the whole type, so it stays away.
    expect(host.textContent).not.toContain('No fields are assessed for this result type yet');
  });

  it('says how many fields the type shows and how many live in Common fields, and its action goes there', async () => {
    await render(view([assessed, assessed, assessed]));
    await pick('policy_change');
    expect(text(note()!.querySelector('p'))).toBe(
      'Showing the 1 field specific to Policy change. Its 2 fields shared with other result types are set in Common fields; open Shared fields below to make an exception.',
    );
    const go = [...note()!.querySelectorAll('button')].find((b) => text(b) === 'Go to Common fields')!;
    go.click();
    await settle();
    expect(picker().value()).toBe(COMMON);
    expect(note()).toBeNull();
    expect(segmentedOf('title')).toBeDefined();
  });

  it('a result type whose fields are all common says so instead of an empty table or a filter message', async () => {
    await render(view([assessed, assessed, assessed]));
    await pick('innovation_use');
    expect(text(note()!.querySelector('p'))).toBe(
      'Innovation use has no fields of its own. Its 2 fields shared with other result types are set in Common fields; open Shared fields below to make an exception.',
    );
    expect(fixture.debugElement.queryAll(By.directive(QaSegmented)).length).toBe(0);
    expect(host.textContent).toContain('No fields specific to this result type.');
    expect(host.textContent).not.toContain('No fields match this filter');
  });

  it('a click on an own field only changes that type', async () => {
    await render(view([assessed, assessed, assessed]));
    await pick('policy_change');
    segmentedOf('stage')!.value.set('assessed');
    const req = http.expectOne(`${FC}/draft`);
    expect(req.request.body).toEqual({ items: [item('policy_change', 'stage', assessed)] });
    req.flush(ok(view([assessed, assessed, assessed])));
    await settle();
  });

  it('an exception made in one type before this change is still visible in Common fields as "Varies by type", with each type\'s value', async () => {
    await render(view([assessedCore, assessed, assessed]));
    expect(picker().value()).toBe(COMMON);
    expect(host.textContent).toContain('Varies by type');
    expect(rowOf('title')!.row().varies).toEqual([
      { type: 'Policy change', value: 'Assessed, Core' },
      { type: 'Innovation use', value: 'Assessed' },
      { type: 'Capacity sharing', value: 'Assessed' },
    ]);
  });

  it('the publish bar counts every pending change, common and own, not only the rows on screen', async () => {
    await render(view([assessed, assessed, assessed]));
    await pick(COMMON);
    segmentedOf('year')!.value.set('view_only');
    http.expectOne(`${FC}/draft`).flush(ok(view([assessed, assessed, assessed], viewOnly, hidden)));
    await settle();
    await pick('policy_change');
    segmentedOf('stage')!.value.set('assessed');
    const own = view([assessed, assessed, assessed], viewOnly, hidden);
    own.resultTypes[0].sections[1].fields[0] = field('stage', assessed, hidden);
    http.expectOne(`${FC}/draft`).flush(ok(own));
    await settle();
    expect(segmentedOf('year')).toBeUndefined();
    // year (common, same change in Policy change and Innovation use: counted once) + stage (own); only stage is on screen.
    expect(host.textContent).toContain('2 unpublished changes across 2 result types');
    const options = picker().options();
    expect(options.find((o) => o.value === 'policy_change')!.description).toContain('2 unpublished');
  });

  // ── P2-4254: ToC fields in their own section, and "Not applicable" says what it belongs to ──

  /** Reporting's "Contributors & partners" with the ToC fields inside, as the catalog sends it. */
  const contributors = (toc: Options) => ({
    key: 'contributors_partners',
    label: 'Contributors & partners',
    fields: [
      field('contributors.lead_center', assessed),
      field('toc.planned_result', toc),
      field('toc.entries', toc),
      field('contributors.science_programs', toc),
      field('partners.not_applicable', viewOnly),
    ],
  });
  const tocView = (types: number) => {
    const data = view([assessed, assessed, assessed]);
    return {
      ...data,
      resultTypes: data.resultTypes.slice(0, types).map((t) => ({ ...t, sections: [...t.sections, contributors(assessed)] })),
    };
  };

  it('Common fields shows the ToC fields in a "Theory of Change" section before "Contributors & partners", each with its own count', async () => {
    await render(tocView(3));
    expect(picker().value()).toBe(COMMON);
    expect(sectionBars()).toEqual(['Generalinformation1of2assessed', 'TheoryofChange3of3assessed', 'Contributors&partners1of2assessed']);
    expect(['toc.planned_result', 'toc.entries', 'contributors.science_programs'].every((k) => segmentedOf(k) !== undefined)).toBe(true);
    expect(text(host.querySelector('qa-fields-section:nth-of-type(3)'))).not.toContain('toc.entries');
    expect(rowOf('partners.not_applicable')!.row().name).toBe('External partners: not applicable');
    expect(host.textContent).toContain('External partners: not applicable');
  });

  it('a result type shows its ToC fields in the same section, and the edit still goes to the same key', async () => {
    await render(tocView(1));
    expect(picker().value()).toBe('policy_change');
    expect(sectionBars()).toEqual(['Generalinformation1of2assessed', 'Policychange0of1assessed', 'TheoryofChange3of3assessed', 'Contributors&partners1of2assessed']);
    segmentedOf('toc.entries')!.value.set('view_only');
    const req = http.expectOne(`${FC}/draft`);
    expect(req.request.body).toEqual({ items: [item('policy_change', 'toc.entries', viewOnly)] });
    req.flush(ok(tocView(1)));
    await settle();
  });

  // ── "218 unpublished changes" (QA Lead, 1-dic-2026): a common field changed in its 9 result types is one change ──

  const NINE = ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9'];
  /** Nine result types sharing a, b and c, each changed alike in all of them; t1 also changed its own field. */
  const nine = (a: Options = assessed) => ({
    ...view([assessed, assessed, assessed]),
    resultTypes: NINE.map((key, i) => ({
      key,
      label: `Type ${i + 1}`,
      level: 'output',
      sections: [
        {
          key: 'general',
          label: 'General information',
          fields: [field('a', a, hidden), field('b', assessed, hidden), field('c', viewOnly, hidden), ...(i === 0 ? [field('own', assessed, hidden)] : [])],
        },
      ],
    })),
  });
  const nineChanges = NINE.flatMap((t) => [
    { resultTypeKey: t, fieldKey: 'a', before: hidden, after: assessed },
    { resultTypeKey: t, fieldKey: 'b', before: hidden, after: assessed },
    { resultTypeKey: t, fieldKey: 'c', before: hidden, after: viewOnly },
    ...(t === 't1' ? [{ resultTypeKey: t, fieldKey: 'own', before: hidden, after: assessed }] : []),
  ]);
  const reviewButton = () => [...host.querySelectorAll<HTMLButtonElement>('[aria-label="Unpublished changes"] button')].find((b) => b.textContent!.includes('Review & publish'))!;

  it('the publish bar counts a common field changed in its 9 result types once: 3 common + 1 own = 4', async () => {
    await render(nine());
    const bar = text(host.querySelector('[aria-label="Unpublished changes"] [role="status"]'));
    expect(bar).toBe('4 unpublished changes across 9 result types');
    expect(text(reviewButton())).toBe('Review & publish 4');
    // The picker still counts per result type.
    expect(picker().options().find((o) => o.value === 't1')!.description).toContain('4 unpublished');
    expect(picker().options().find((o) => o.value === 't2')!.description).toContain('3 unpublished');
  });

  it('Review & publish lists the 3 common changes once under "Common fields", then the own one under its type; Undo of a common one reverts it in all 9', async () => {
    await render(nine());
    reviewButton().click();
    await settle();
    http.expectOne(`${FC}/publish-preview`).flush(ok({ revision: 2, basedOn: 1, changes: nineChanges, timelines: { receive: [], keep: [] } }));
    await settle();
    const dialog = fixture.debugElement.query(By.directive(FieldsPublishConfirm)).componentInstance as FieldsPublishConfirm;
    const groups = dialog.groups();
    expect(groups.map((g) => [g.type, g.changes.map((c) => `${c.name} — ${c.description}`)])).toEqual([
      ['Common fields', ['a — Assessed, was Hidden · 9 result types', 'b — Assessed, was Hidden · 9 result types', 'c — View only, was Hidden · 9 result types']],
      ['Type 1', ['own — Assessed, was Hidden']],
    ]);
    // Same number as the bar and the button.
    expect(groups.reduce((n, g) => n + g.changes.length, 0)).toBe(4);

    dialog.undo.emit({ type: COMMON, id: 'a' });
    await settle();
    const req = http.expectOne(`${FC}/draft`);
    expect(req.request.body).toEqual({ items: NINE.map((t) => item(t, 'a', hidden)) });
    req.flush(ok(nine(hidden)));
    await settle();
    http.expectOne(`${FC}/publish-preview`).flush(ok({ revision: 3, basedOn: 1, changes: nineChanges.filter((c) => c.fieldKey !== 'a'), timelines: { receive: [], keep: [] } }));
    await settle();
    expect(text(host.querySelector('[aria-label="Unpublished changes"] [role="status"]'))).toBe('3 unpublished changes across 9 result types');
  });
  // ── F-069 (MG, KP): common fields for every result type, except where one type chooses otherwise ──

  const sharedToggle = () => [...host.querySelectorAll<HTMLButtonElement>('button[aria-expanded]')].find((b) => text(b).startsWith('Shared fields'));

  it('F-069: a result type keeps its common fields in a collapsed "Shared fields" section, and a change there is an exception for that type only', async () => {
    await render(view([assessed, assessed, assessed]));
    await pick('policy_change');
    // Collapsed by default: the type's table still lists only its own fields (P2-4254).
    const toggle = sharedToggle()!;
    expect(toggle).toBeDefined();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(text(toggle)).toContain('set in Common fields');
    expect(segmentedOf('title')).toBeUndefined();

    toggle.click();
    await settle();
    expect(sharedToggle()!.getAttribute('aria-expanded')).toBe('true');
    expect(segmentedOf('title')!.value()).toBe('assessed');
    expect(rowOf('title')!.row().exception).toBeFalsy();

    // The change goes to this result type only: the same draft PATCH, one item.
    segmentedOf('title')!.value.set('hidden');
    const req = http.expectOne(`${FC}/draft`);
    expect(req.request.body).toEqual({ items: [item('policy_change', 'title', hidden)] });
    req.flush(ok(view([hidden, assessed, assessed])));
    await settle();
    expect(rowOf('title')!.row().exception).toBe(true);
    expect(text(host.querySelector('[data-testid="fields-shared"]'))).toContain('Exception');
    expect(text(sharedToggle()!)).toContain('1 exception');
    // Chips and the own sections keep counting the type's own fields only.
    expect(chips()).toEqual(['All fields1', 'Hidden1', 'View only0', 'Assessed0', 'Core only0']);

    // "Reset to common" sends the common value back for this type.
    const reset = [...host.querySelectorAll<HTMLButtonElement>('[data-testid="fields-shared"] button')].find((b) => text(b).startsWith('Reset to common'))!;
    reset.click();
    const back = http.expectOne(`${FC}/draft`);
    expect(back.request.body).toEqual({ items: [item('policy_change', 'title', assessed)] });
    back.flush(ok(view([assessed, assessed, assessed])));
    await settle();
    expect(rowOf('title')!.row().exception).toBeFalsy();
    expect(text(sharedToggle()!)).not.toContain('exception');
  });

  it('F-069: the collapsed "Shared fields" bar says how many exceptions the result type has', async () => {
    const data = nine();
    data.resultTypes[0].sections[0].fields[0] = field('a', hidden, hidden);
    data.resultTypes[0].sections[0].fields[1] = field('b', viewOnly, hidden);
    await render(data);
    await pick('t1');
    expect(sharedToggle()!.getAttribute('aria-expanded')).toBe('false');
    expect(text(sharedToggle()!)).toContain('2 exceptions');
  });

  it('F-069: in Common fields a change keeps the exceptions: only the result types that follow the common setting change, and the row says so', async () => {
    await render(view([assessed, assessed, hidden]));
    await pick(COMMON);
    // Two of three types follow Assessed: that is the common setting; Capacity sharing (Hidden) is its exception.
    // The bug: the change went to the three types, Capacity sharing's exception included.
    segmentedOf('title')!.value.set('view_only');
    const req = http.expectOne(`${FC}/draft`);
    expect(req.request.body).toEqual({ items: [item('policy_change', 'title', viewOnly), item('innovation_use', 'title', viewOnly)] });
    req.flush(ok(view([viewOnly, viewOnly, hidden])));
    await settle();
    // The row shows the common setting and says the exception is kept.
    expect(segmentedOf('title')!.value()).toBe('view_only');
    expect(text(host)).toContain('Varies by type: 1 exception kept');
  });

  // ── F-069 review: the common setting must not move with the exceptions made in the session ──

  const resetButtons = () => [...host.querySelectorAll<HTMLButtonElement>('[data-testid="fields-shared"] button')].filter((b) => text(b).startsWith('Reset to common'));
  /** The shared title of `typeKey` set to `to` in its "Shared fields"; the server answers with `answer`. */
  async function makeException(typeKey: string, to: string, answer: unknown): Promise<void> {
    await pick(typeKey);
    // Folded again on every result type (selectType closes it).
    expect(sharedToggle()!.getAttribute('aria-expanded')).toBe('false');
    sharedToggle()!.click();
    await settle();
    segmentedOf('title')!.value.set(to);
    const req = http.expectOne(`${FC}/draft`);
    expect(req.request.body).toEqual({ items: [item(typeKey, 'title', { visibility: to, isCore: false, isAiInput: false })] });
    req.flush(ok(answer));
    await settle();
  }
  /** `view()` with the title's published configuration kept at `published` in every type (the draft moves, the version does not). */
  const drafted = (title: readonly [Options, Options, Options], published: Options = assessed) => {
    const data = view(title);
    data.resultTypes.forEach((t, i) => (t.sections[0].fields[0] = field('title', title[i], published)));
    return data;
  };

  it('F-069: two exceptions alike do not turn the common setting over: the third type still follows it, Common fields keeps both', async () => {
    await render(drafted([assessed, assessed, assessed]));
    await makeException('policy_change', 'hidden', drafted([hidden, assessed, assessed]));
    await makeException('innovation_use', 'hidden', drafted([hidden, hidden, assessed]));
    // The bug: most types now read Hidden, so Hidden became the common setting and these two lost the mark.
    expect(rowOf('title')!.row().exception).toBe(true);
    expect(rowOf('title')!.row().commonLabel).toBe('Assessed');

    await pick('capacity_sharing');
    sharedToggle()!.click();
    await settle();
    // ...and Capacity sharing, which never changed, read "Exception · Common: Hidden" with a Reset that sent Hidden.
    expect(rowOf('title')!.row().exception).toBeFalsy();
    expect(resetButtons()).toEqual([]);

    await pick(COMMON);
    expect(segmentedOf('title')!.value()).toBe('assessed');
    expect(text(host)).toContain('Varies by type: 2 exceptions kept');
    segmentedOf('title')!.value.set('view_only');
    const req = http.expectOne(`${FC}/draft`);
    expect(req.request.body).toEqual({ items: [item('capacity_sharing', 'title', viewOnly)] });
    req.flush(ok(drafted([hidden, hidden, viewOnly])));
    await settle();
    // The common setting moves with the change made in Common fields.
    expect(segmentedOf('title')!.value()).toBe('view_only');
    expect(text(host)).toContain('Varies by type: 2 exceptions kept');
  });

  it('F-069: exceptions that leave no setting ahead (a tie) are still kept by the next change in Common fields', async () => {
    await render(drafted([assessed, assessed, assessed]));
    await makeException('policy_change', 'hidden', drafted([hidden, assessed, assessed]));
    await makeException('innovation_use', 'view_only', drafted([hidden, viewOnly, assessed]));
    await pick(COMMON);
    // The bug: Hidden, View only and Assessed once each, no common setting, so the click reached the three types.
    expect(segmentedOf('title')!.value()).toBe('assessed');
    segmentedOf('title')!.value.set('hidden');
    const req = http.expectOne(`${FC}/draft`);
    expect(req.request.body).toEqual({ items: [item('capacity_sharing', 'title', hidden)] });
    req.flush(ok(drafted([hidden, viewOnly, hidden])));
    await settle();
  });

  it('F-069: a draft opened with a tie takes the published setting as the common one', async () => {
    const data = nine();
    // a: 4 Hidden, 4 Assessed, 1 View only in the draft; Assessed in the published version.
    data.resultTypes.forEach((t, i) => (t.sections[0].fields[0] = field('a', i < 4 ? hidden : i < 8 ? assessed : viewOnly, assessed)));
    await render(data);
    expect(segmentedOf('a')!.value()).toBe('assessed');
    expect(rowOf('a')!.row().exceptions).toBe(5);
    segmentedOf('a')!.value.set('view_only');
    const req = http.expectOne(`${FC}/draft`);
    expect(req.request.body).toEqual({ items: ['t5', 't6', 't7', 't8'].map((t) => item(t, 'a', viewOnly)) });
    req.flush(ok(data));
    await settle();
  });

  it('F-069: a result type that never classified a common field is not an exception: it follows the common setting', async () => {
    const data = view([assessed, assessed, hidden]);
    data.resultTypes[2].sections[0].fields[0] = { ...field('title', hidden, hidden), unclassified: true };
    await render(data);
    // Common fields: one click classifies it like the others (it read "Hidden" and the click on Assessed did nothing).
    expect(rowOf('title')!.row().exceptions).toBeFalsy();
    segmentedOf('title')!.value.set('assessed');
    const req = http.expectOne(`${FC}/draft`);
    expect(req.request.body).toEqual({ items: ['policy_change', 'innovation_use', 'capacity_sharing'].map((t) => item(t, 'title', assessed)) });
    req.flush(ok(view([assessed, assessed, assessed])));
    await settle();
  });

  it('F-069: an unclassified common field is not marked as an exception in its result type', async () => {
    const data = view([assessed, assessed, hidden]);
    data.resultTypes[2].sections[0].fields[0] = { ...field('title', hidden, hidden), unclassified: true };
    await render(data);
    await pick('capacity_sharing');
    expect(text(sharedToggle()!)).not.toContain('exception');
    sharedToggle()!.click();
    await settle();
    expect(rowOf('title')!.row().exception).toBeFalsy();
    expect(rowOf('title')!.row().notSet).toBe(true);
  });

  it('F-069: the same exception in two result types is two changes, each undone alone, not one common change', async () => {
    await render(drafted([assessed, assessed, assessed]));
    await makeException('policy_change', 'hidden', drafted([hidden, assessed, assessed]));
    await makeException('innovation_use', 'hidden', drafted([hidden, hidden, assessed]));
    // The bug: grouped as "Common fields · 2 result types", one row, and its Undo reverted both.
    expect(text(host.querySelector('[aria-label="Unpublished changes"] [role="status"]'))).toBe('2 unpublished changes across 2 result types');
    reviewButton().click();
    await settle();
    const changes = ['policy_change', 'innovation_use'].map((t) => ({ resultTypeKey: t, fieldKey: 'title', before: assessed, after: hidden }));
    http.expectOne(`${FC}/publish-preview`).flush(ok({ revision: 4, basedOn: 1, changes, timelines: { receive: [], keep: [] } }));
    await settle();
    const dialog = fixture.debugElement.query(By.directive(FieldsPublishConfirm)).componentInstance as FieldsPublishConfirm;
    expect(dialog.groups().map((g) => [g.type, g.changes.map((c) => `${c.name} — ${c.description}`)])).toEqual([
      ['Policy change', ['title — Hidden, was Assessed']],
      ['Innovation use', ['title — Hidden, was Assessed']],
    ]);
    dialog.undo.emit({ type: 'innovation_use', id: 'title' });
    await settle();
    const req = http.expectOne(`${FC}/draft`);
    expect(req.request.body).toEqual({ items: [item('innovation_use', 'title', assessed)] });
    req.flush(ok(drafted([hidden, assessed, assessed])));
    await settle();
    http.expectOne(`${FC}/publish-preview`).flush(ok({ revision: 5, basedOn: 1, changes: changes.slice(0, 1), timelines: { receive: [], keep: [] } }));
    await settle();
  });

  it('F-069: undoing a common change from the review puts the common setting back too: the exception is still kept', async () => {
    await render(drafted([hidden, assessed, assessed]));
    segmentedOf('title')!.value.set('view_only');
    const req = http.expectOne(`${FC}/draft`);
    expect(req.request.body).toEqual({ items: ['innovation_use', 'capacity_sharing'].map((t) => item(t, 'title', viewOnly)) });
    req.flush(ok(drafted([hidden, viewOnly, viewOnly])));
    await settle();
    reviewButton().click();
    await settle();
    const changes = [
      { resultTypeKey: 'policy_change', fieldKey: 'title', before: assessed, after: hidden },
      ...['innovation_use', 'capacity_sharing'].map((t) => ({ resultTypeKey: t, fieldKey: 'title', before: assessed, after: viewOnly })),
    ];
    http.expectOne(`${FC}/publish-preview`).flush(ok({ revision: 4, basedOn: 1, changes, timelines: { receive: [], keep: [] } }));
    await settle();
    const dialog = fixture.debugElement.query(By.directive(FieldsPublishConfirm)).componentInstance as FieldsPublishConfirm;
    expect(dialog.groups().map((g) => [g.type, g.changes.map((c) => `${c.name} — ${c.description}`)])).toEqual([
      ['Common fields', ['title — View only, was Assessed · 2 result types']],
      ['Policy change', ['title — Hidden, was Assessed']],
    ]);
    dialog.undo.emit({ type: COMMON, id: 'title' });
    await settle();
    const undo = http.expectOne(`${FC}/draft`);
    expect(undo.request.body).toEqual({ items: ['innovation_use', 'capacity_sharing'].map((t) => item(t, 'title', assessed)) });
    undo.flush(ok(drafted([hidden, assessed, assessed])));
    await settle();
    http.expectOne(`${FC}/publish-preview`).flush(ok({ revision: 5, basedOn: 1, changes: changes.slice(0, 1), timelines: { receive: [], keep: [] } }));
    await settle();
    // Without it the common setting still read View only, nobody followed it, and the next click reached Policy change.
    expect(segmentedOf('title')!.value()).toBe('assessed');
    segmentedOf('title')!.value.set('hidden');
    const next = http.expectOne(`${FC}/draft`);
    expect(next.request.body).toEqual({ items: ['innovation_use', 'capacity_sharing'].map((t) => item(t, 'title', hidden)) });
    next.flush(ok(drafted([hidden, hidden, hidden])));
    await settle();
  });

  it('F-069: a change in Common fields that does not save leaves the common setting where it was', async () => {
    await render(drafted([hidden, assessed, assessed]));
    segmentedOf('title')!.value.set('view_only');
    http.expectOne(`${FC}/draft`).flush({ success: false, error: { code: 'SOMETHING', message: 'Boom' }, meta }, { status: 500, statusText: 'Error' });
    await settle();
    http.expectOne(FC).flush(ok(drafted([hidden, assessed, assessed])));
    await settle();
    expect(rowOf('title')!.row().config.state).toBe('assessed');
    expect(rowOf('title')!.row().exceptions).toBe(1);
    segmentedOf('title')!.value.set('hidden');
    const next = http.expectOne(`${FC}/draft`);
    expect(next.request.body).toEqual({ items: ['innovation_use', 'capacity_sharing'].map((t) => item(t, 'title', hidden)) });
    next.flush(ok(drafted([hidden, hidden, hidden])));
    await settle();
  });

  it('F-069: a closed cycle still marks the exception but offers no "Reset to common"', async () => {
    await render(view([hidden, assessed, assessed]));
    await pick('policy_change');
    sharedToggle()!.click();
    await settle();
    expect(resetButtons().length).toBe(1);
    const store = fixture.debugElement.injector.get(FieldsStore);
    store.cycle.set({ ...store.cycle()!, status: 'closed' });
    await settle();
    expect(rowOf('title')!.row().exception).toBe(true);
    expect(resetButtons()).toEqual([]);
  });

  it('F-069: a state chip filters the type\'s own fields only: "Shared fields" stays with its rows', async () => {
    await render(view([assessed, assessed, assessed]));
    await pick('policy_change');
    sharedToggle()!.click();
    await settle();
    [...host.querySelectorAll<HTMLButtonElement>('[aria-label="Show fields"] button')].find((b) => text(b).startsWith('Assessed'))!.click();
    await settle();
    // Its own field (stage) is Hidden: no own row matches...
    expect(segmentedOf('stage')).toBeUndefined();
    expect(host.textContent).toContain('No fields match this filter');
    // ...and the shared block is still there, open, with all its rows.
    expect(sharedToggle()!.getAttribute('aria-expanded')).toBe('true');
    expect(segmentedOf('title')!.value()).toBe('assessed');
    expect(segmentedOf('year')!.value()).toBe('hidden');
  });
});

