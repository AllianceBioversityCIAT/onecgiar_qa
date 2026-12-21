import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationStart, Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { AccessControl } from '../../../core/access/access-control';
import type { Assignment } from '../../../core/auth/auth.models';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { QA_STATUSES, WorklistOptions, WorklistPage, WorklistQuery, WorklistRow, WorklistTimelines } from '../../../core/api/assessment.models';
import { HttpContext } from '@angular/common/http';
import { ApiError } from '../../../core/http/api-envelope';
import { SILENT_ERRORS } from '../../../core/http/request-context';
import { Toasts } from '../../../core/http/toasts';
import { ResultsFiltersMemory } from './results-filters-memory';
import { NO_FILTERS } from './results-store';
import { ResultsView } from './results-view';

const row = (code: string, patch: Partial<WorklistRow> = {}): WorklistRow => ({
  membershipId: Number(code),
  resultCode: Number(code),
  title: `Result ${code}`,
  updated: false,
  program: { id: 7, code: 'SP02', name: 'Breeding' },
  resultType: { key: 'innovation_development', label: 'Innovation development' },
  comments: 0,
  answeredBySp: 0,
  assessedBy: [],
  status: 'pending',
  canOpen: true,
  readOnlyReason: null,
  ...patch,
});

const TIMELINES: WorklistTimelines = {
  timelines: [
    {
      id: 29,
      name: 'Main 2026',
      kind: 'official',
      roles: ['ASSESSOR'],
      step: { position: 1, name: 'Assessment', opensAt: '2026-11-01T09:00', closesAt: '2026-11-30T18:00', state: 'in_progress' },
    },
    { id: 30, name: 'Extra', kind: 'additional', roles: ['ASSESSOR'], step: null },
  ],
  defaultTimelineId: 29,
  timeZone: 'Europe/Rome',
};

const OPTIONS: WorklistOptions = {
  programs: [{ id: 7, code: 'SP02', name: 'Breeding' }],
  resultTypes: [{ key: 'innovation_development', label: 'Innovation development' }],
  statuses: [
    { key: 'pending', label: 'Pending' },
    { key: 'quality_assessed', label: 'Quality Assessed' },
  ],
};

const page = (rows: readonly WorklistRow[], patch: Partial<WorklistPage> = {}): WorklistPage => ({
  rows,
  counters: { pending: rows.length, finished: 0, total: rows.length },
  writable: true,
  noActiveRole: false,
  nextCursor: null,
  ...patch,
});

/** Worklist API double: records every page request and answers what the test queued (default: two rows). */
class FakeApi {
  timelinesAnswer: () => Observable<WorklistTimelines> = () => of(TIMELINES);
  pageAnswer: (id: number, q: WorklistQuery) => Observable<WorklistPage> = () => of(page([row('9890'), row('9891')]));
  readonly calls: { id: number; query: WorklistQuery; context?: HttpContext }[] = [];

  timelines(): Observable<WorklistTimelines> {
    return this.timelinesAnswer();
  }
  optionsAnswer: (id: number) => Observable<WorklistOptions> = () => of(OPTIONS);
  releaseAnswer: () => Observable<unknown> = () => of({ status: 'quality_assessed' });
  readonly released: { id: number; code: number }[] = [];

  releaseAsIs(id: number, code: number): Observable<unknown> {
    this.released.push({ id, code });
    return this.releaseAnswer();
  }

  worklistOptions(id: number): Observable<WorklistOptions> {
    return this.optionsAnswer(id);
  }
  worklist(id: number, query: WorklistQuery = {}, context?: HttpContext): Observable<WorklistPage> {
    this.calls.push({ id, query, context });
    return this.pageAnswer(id, query);
  }
  last(): { id: number; query: WorklistQuery } {
    return this.calls[this.calls.length - 1];
  }
}

@Component({ template: 'review' })
class ReviewStub {}

describe('ResultsView on the worklist API', () => {
  let api: FakeApi;
  let router: Router;
  let started: string[];
  let admin: ReturnType<typeof signal<boolean>>;
  let assignments: ReturnType<typeof signal<readonly Assignment[]>>;
  let toasts: { error: ReturnType<typeof vi.fn>; success: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn> };

  const open = async (url: string) => {
    const harness = await RouterTestingHarness.create(url);
    await settle(harness);
    return harness;
  };
  const settle = async (harness: RouterTestingHarness) => {
    for (let i = 0; i < 5; i++) {
      await Promise.resolve();
      harness.detectChanges();
    }
    await harness.fixture.whenStable();
    harness.detectChanges();
  };
  const text = (harness: RouterTestingHarness) => harness.routeNativeElement?.textContent?.replace(/\s+/g, ' ') ?? '';
  const codes = (harness: RouterTestingHarness) =>
    [...(harness.routeNativeElement?.querySelectorAll('tbody a') ?? [])].map((a) => a.textContent?.trim());

  beforeEach(() => {
    api = new FakeApi();
    admin = signal(false);
    assignments = signal<readonly Assignment[]>([]);
    toasts = { error: vi.fn(), success: vi.fn(), info: vi.fn() };
    TestBed.configureTestingModule({
      providers: [provideRouter([
          { path: 'results', component: ResultsView },
          { path: 'results/:code', component: ReviewStub },
        ]), { provide: AssessmentApi, useValue: api }, { provide: AccessControl, useValue: { isAdmin: admin, assignments } }, { provide: Toasts, useValue: toasts }],
    });
    router = TestBed.inject(Router);
    started = [];
    router.events.subscribe((e) => {
      if (e instanceof NavigationStart) started.push(e.url);
    });
  });

  it('opens the default timeline with no status filter: the server lists Auto-validated with the rest (F-010)', async () => {
    const harness = await open('/results');
    expect(api.calls).toHaveLength(1); // one load, not two (the creating navigation is skipped once)
    expect(api.last().id).toBe(29);
    expect(api.last().query.status).toEqual([]);
    expect(codes(harness)).toEqual(['9890', '9891']);
  });

  it('Léa 2.7: a Lead of the result type sees a "Lead" chip on its rows (and a plain assessor does not)', async () => {
    api.pageAnswer = () =>
      of(page([row('9890'), row('9891', { resultType: { key: 'policy_change', label: 'Policy change' } })]));
    assignments.set([{ role: 'LEAD_ASSESSOR', resultTypeKey: 'innovation_development' }]);
    api.timelinesAnswer = () => of({ ...TIMELINES, timelines: [{ ...TIMELINES.timelines[0], roles: ['ASSESSOR', 'LEAD_ASSESSOR'] }, TIMELINES.timelines[1]] });
    const harness = await open('/results');
    const chips = [...harness.routeNativeElement!.querySelectorAll('tbody tr')].map((tr) => tr.querySelector('[data-lead]')?.textContent?.trim() ?? null);
    expect(chips).toEqual(['Lead', null]);
  });

  it('Léa 2.7: a Lead of the type, assigned to this timeline only as Assessor, gets no chip ', async () => {
    api.pageAnswer = () => of(page([row('9890')]));
    assignments.set([{ role: 'LEAD_ASSESSOR', resultTypeKey: 'innovation_development' }]);
    // TIMELINES roles = ['ASSESSOR'] only: the global grant is not Lead of THIS timeline.
    const only = await open('/results');
    expect(only.routeNativeElement!.querySelector('[data-lead]')).toBeNull();
    TestBed.resetTestingModule();
  });

  it('Léa 2.7: "*" (all types) + Lead on the timeline shows the chip', async () => {
    api.pageAnswer = () => of(page([row('9890')]));
    assignments.set([{ role: 'LEAD_ASSESSOR', resultTypeKey: '*' }]);
    api.timelinesAnswer = () => of({ ...TIMELINES, timelines: [{ ...TIMELINES.timelines[0], roles: ['ASSESSOR', 'LEAD_ASSESSOR'] }, TIMELINES.timelines[1]] });
    const harness = await open('/results');
    expect(harness.routeNativeElement!.querySelector('[data-lead]')?.textContent?.trim()).toBe('Lead');
  });

  it('Léa 2.7: no chip without a Lead assignment', async () => {
    assignments.set([{ role: 'ASSESSOR', resultTypeKey: 'innovation_development' }]);
    const harness = await open('/results');
    expect(harness.routeNativeElement!.querySelector('[data-lead]')).toBeNull();
  });

  it('F-036: a Lead lists both memberships of one result (round 1 as Assessor, round 2 as Lead), one row each, each opening its own round', async () => {
    api.pageAnswer = () =>
      of(page([row('9890', { membershipId: 501, round: 1 }), row('9890', { membershipId: 502, round: 2, status: 'pending', updated: true })]));
    const harness = await open('/results');
    const links = [...(harness.routeNativeElement?.querySelectorAll<HTMLAnchorElement>('tbody a') ?? [])];
    expect(links.map((a) => a.textContent?.trim())).toEqual(['9890', '9890']);
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/results/9890?timeline=29&round=1', '/results/9890?timeline=29&round=2']);
  });

  it('each row shows the round it is in as an "R1" / "R2" pill named in full; a row with no round shows none', async () => {
    api.pageAnswer = () => of(page([row('9890', { membershipId: 501, round: 1 }), row('9891', { membershipId: 502, round: 2 }), row('9892')]));
    const harness = await open('/results');
    const trs = [...(harness.routeNativeElement?.querySelectorAll('tbody tr') ?? [])];
    const pills = trs.map((tr) => tr.querySelector('[data-round]'));
    expect(pills.map((p) => p?.querySelector('[aria-hidden="true"]')?.textContent?.trim() ?? null)).toEqual(['R1', 'R2', null]);
    expect(pills.map((p) => p?.querySelector('.sr-only')?.textContent?.trim() ?? null)).toEqual(['Round 1', 'Round 2', null]);
    expect(trs.map((tr) => tr.querySelector('[data-round-inline] [aria-hidden="true"]')?.textContent?.trim() ?? null)).toEqual(['R1', 'R2', null]);
    const headers = [...(harness.routeNativeElement?.querySelectorAll('thead th') ?? [])].map((th) => th.textContent?.trim());
    expect(headers.indexOf('Round')).toBe(headers.indexOf('Status') - 1);
    // Own column only from 1000px: between 896 and 1000 the title keeps its width and the pill rides in the QA stage cell.
    const roundTh = [...(harness.routeNativeElement?.querySelectorAll('thead th') ?? [])].find((th) => th.textContent?.trim() === 'Round');
    expect(roundTh?.className).toContain('@min-[1000px]:block');
    expect(roundTh?.className).not.toContain('@min-[896px]:block');
    expect(trs[0].querySelector('[data-round-inline]')?.parentElement?.className).toContain('@min-[1000px]:hidden');
  });

  describe('move-ahead-early (§ 4)', () => {
    const step = { position: 3, name: 'Lead assessment', opensAt: '2026-12-20T09:00', closesAt: '2026-12-30T18:00', state: 'upcoming' as const };
    const leadTimelines = (): WorklistTimelines => ({
      ...TIMELINES,
      timelines: [
        { id: 29, name: 'Main 2026', kind: 'official', roles: ['LEAD_ASSESSOR'], step, roleSteps: [{ role: 'LEAD_ASSESSOR', ...step }], earlyOpen: true },
      ],
    });
    const rowTexts = (harness: RouterTestingHarness) =>
      [...(harness.routeNativeElement?.querySelectorAll('tbody tr') ?? [])].map((r) => r.textContent?.replace(/\s+/g, ' ') ?? '');

    it('a writable page on an early-open timeline explains the early open, a moved row is workable and an unmoved one is marked read only', async () => {
      api.timelinesAnswer = () => of(leadTimelines());
      // The locked row first, the moved one second: a row index passed as `writable` (`.map(toRowVm)`) would swap the marks.
      api.pageAnswer = () =>
        of(page([row('9891', { round: 2, readOnlyReason: 'step_upcoming' }), row('9890', { round: 2, readOnlyReason: null })], { writable: true }));
      const harness = await open('/results');
      const all = text(harness);
      expect(all).toContain('Results moved ahead early can be assessed now; those marked read only open when your step does.');
      expect(all).not.toContain('has not opened yet');
      const rows = rowTexts(harness);
      expect(rows[0]).toContain('Read only until your step opens');
      expect(rows[1]).not.toContain('Read only until your step opens');
      // Both rows still open their review: the review page gates the controls from its own GET.
      const links = [...(harness.routeNativeElement?.querySelectorAll<HTMLAnchorElement>('tbody a') ?? [])];
      expect(links.map((a) => a.getAttribute('href'))).toEqual(['/results/9891?timeline=29&round=2', '/results/9890?timeline=29&round=2']);
      // The picker tag next to the chosen timeline.
      expect(all).toContain('Open early');
    });

    it('`writable` is per timeline: a Lead with no moved result in their list is not told any can be assessed', async () => {
      api.timelinesAnswer = () => of(leadTimelines());
      api.pageAnswer = () =>
        of(page([row('9891', { round: 2, readOnlyReason: 'step_upcoming' }), row('9892', { round: 2, readOnlyReason: 'step_upcoming' })], { writable: true }));
      const harness = await open('/results');
      const all = text(harness);
      expect(all).toContain('Some results were moved ahead early, but none listed here can be assessed yet; those marked read only open when your step does.');
      expect(all).not.toContain('can be assessed now');
      expect(rowTexts(harness).every((r) => r.includes('Read only until your step opens'))).toBe(true);
    });

    it('the picker shows the whole "Open early · step opens …" line: the description wraps instead of ending in "…"', async () => {
      Element.prototype.scrollIntoView ??= () => undefined;
      api.timelinesAnswer = () => of(leadTimelines());
      const harness = await open('/results');
      const trigger = [...(harness.routeNativeElement?.querySelectorAll<HTMLButtonElement>('qa-select button') ?? [])].find((b) =>
        b.getAttribute('aria-label')?.startsWith('Timeline'),
      )!;
      trigger.click();
      await settle(harness);
      const description = [...document.querySelectorAll<HTMLElement>('[role="option"] span')].find((s) =>
        s.textContent?.trim().startsWith('Open early · step opens'),
      )!;
      expect(description.textContent?.trim()).toBe('Open early · step opens 20 Dec 2026, 09:00 CET (Rome)');
      expect(description.classList.contains('truncate')).toBe(false);
      document.querySelectorAll('.cdk-overlay-container').forEach((n) => (n.innerHTML = ''));
    });

    it('a PPU on an early-open timeline (step 5 upcoming) reads "Upcoming", never "Open early", and keeps the step banner', async () => {
      const ppuStep = { ...step, position: 5, name: 'PPU review' };
      api.timelinesAnswer = () =>
        of({ ...TIMELINES, timelines: [{ id: 29, name: 'Main 2026', kind: 'official', roles: ['PPU'], step: ppuStep, roleSteps: [{ role: 'PPU', ...ppuStep }], earlyOpen: true }] });
      api.pageAnswer = () => of(page([row('9890', { round: 2, readOnlyReason: 'step_upcoming' })], { writable: false }));
      const harness = await open('/results');
      const all = text(harness);
      expect(all).not.toContain('Open early');
      expect(all).toContain('Upcoming');
      expect(all).toContain('Your assessment step has not opened yet');
      expect(all).not.toContain('moved ahead early');
    });
  });

  it('a row with no round (an older server) keeps the link without one: the review opens the latest round', async () => {
    api.pageAnswer = () => of(page([row('9890')]));
    const harness = await open('/results');
    const links = [...(harness.routeNativeElement?.querySelectorAll<HTMLAnchorElement>('tbody a') ?? [])];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/results/9890?timeline=29']);
  });

  describe('Knowledge Products: type and MELIA in the meta line (Sara, 14-Dec)', () => {
    const KP = { key: 'knowledge_product', label: 'Knowledge product' };

    it('a KP row shows its type and, only when isMelia is true, a MELIA pill; a non-KP row and an older server show neither', async () => {
      api.pageAnswer = () =>
        of(
          page([
            row('9890', { resultType: KP, kp: { type: 'Journal Article', isMelia: true, group: 'Peer-reviewed' } }),
            row('9891', { resultType: KP, kp: { type: 'Working Paper', isMelia: false, group: null } }),
            row('9892', { resultType: KP, kp: { type: null, isMelia: true, group: null } }),
            row('9893', { resultType: KP, kp: { type: 'Book', isMelia: null, group: null } }),
            row('9894', { kp: null }),
            row('9895'), // an older server: no kp field at all
          ]),
        );
      const harness = await open('/results');
      const trs = [...harness.routeNativeElement!.querySelectorAll('tbody tr')];
      expect(trs.map((tr) => tr.querySelector('[data-kp-type]')?.textContent?.trim() ?? null)).toEqual([
        'Journal Article',
        'Working Paper',
        null,
        'Book',
        null,
        null,
      ]);
      expect(trs.map((tr) => tr.querySelector('[data-melia]')?.textContent?.trim() ?? null)).toEqual(['MELIA', null, 'MELIA', null, null, null]);
      // `group` is sent but not shown for now.
      expect(text(harness)).not.toContain('Peer-reviewed');
    });

    it('they go next to the result type: under the meta line below 896px, under "Knowledge product" in the Result type column from 896px; the pill is never cut', async () => {
      api.pageAnswer = () =>
        of(page([row('9890', { resultType: KP, assessedBy: [{ id: 3, nickname: 'mchen' }], kp: { type: 'Journal Article', isMelia: true, group: null } })]));
      const harness = await open('/results');
      const tr = harness.routeNativeElement!.querySelector('tbody tr')!;
      const lines = [...tr.querySelectorAll<HTMLElement>('[data-kp-line]')];
      expect(lines).toHaveLength(2);
      const [underMeta, inTypeColumn] = lines;
      // Title cell: the line right under "SP02 · mchen · Knowledge product", hidden from 896px.
      expect(underMeta.previousElementSibling?.textContent?.replace(/\s+/g, ' ').trim()).toBe('SP02 · mchen · Knowledge product');
      expect(underMeta.className).toContain('@min-[896px]:hidden');
      // Result type column (shown only from 896px): under the type label.
      expect(inTypeColumn.previousElementSibling?.textContent?.trim()).toBe('Knowledge product');
      expect(inTypeColumn.closest('td')?.className).toContain('@min-[896px]:block');
      expect(inTypeColumn.closest('td')?.className).toContain('hidden');
      for (const line of lines) {
        expect(line.querySelector('[data-kp-type]')?.textContent?.trim()).toBe('Journal Article');
        const pill = line.querySelector<HTMLElement>('[data-melia]')!;
        expect(pill.closest('.truncate')).toBeNull();
        expect(pill.className).toContain('flex-none');
      }
    });
  });

  it('loading shows the skeleton with the shape of the table', async () => {
    const pending = new Subject<WorklistPage>();
    api.pageAnswer = () => pending;
    const harness = await RouterTestingHarness.create('/results');
    harness.detectChanges();
    expect(harness.routeNativeElement?.querySelector('qa-results-skeleton')).not.toBeNull();
    pending.next(page([row('9890')]));
    pending.complete();
    await settle(harness);
    expect(harness.routeNativeElement?.querySelector('qa-results-skeleton')).toBeNull();
    expect(codes(harness)).toEqual(['9890']);
  });

  it('URL filters reach the server; unknown values and the old ?stage= are dropped (DD-13)', async () => {
    await open('/results?timeline=30&status=pending,not-a-status&program=7,abc&type=innovation_development&q=bean&stage=r1-two');
    const { id, query } = api.last();
    expect(id).toBe(30);
    expect(query.status).toEqual(['pending']);
    expect(query.programId).toEqual([7]);
    expect(query.resultTypeKey).toEqual(['innovation_development']);
    expect(query.q).toBe('bean');
  });

  it('a timeline in the URL that is not offered falls back to the default one', async () => {
    await open('/results?timeline=999');
    expect(api.last().id).toBe(29);
  });

  it('sorting asks the server (sort and dir params) and the header says so with aria-sort', async () => {
    const harness = await open('/results');
    const header = [...harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('thead th button')].find((b) =>
      b.textContent?.includes('Status'),
    )!;
    header.click();
    await settle(harness);
    expect(api.last().query).toMatchObject({ sort: 'status', dir: 'asc' });
    expect(header.closest('th')!.getAttribute('aria-sort')).toBe('ascending');

    header.click();
    await settle(harness);
    expect(api.last().query).toMatchObject({ sort: 'status', dir: 'desc' });
    expect(header.closest('th')!.getAttribute('aria-sort')).toBe('descending');
  });

  describe('P2-4134: "Comments answered by SP" column (AC9 of P2-3909)', () => {
    const headers = (harness: RouterTestingHarness) => [...harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('thead th button')];
    const answeredHeader = (harness: RouterTestingHarness) => headers(harness).find((b) => b.textContent?.includes('Answered by SP'));

    it('sits right after Comments and shows the row\'s answeredBySp in the cell under it', async () => {
      api.pageAnswer = () => of(page([row('9890', { comments: 3, answeredBySp: 2 })]));
      const harness = await open('/results');
      const header = answeredHeader(harness);
      expect(header).toBeDefined();
      expect(header!.getAttribute('aria-label')).toBe('Answered by SP: comments answered by the Science Program');
      expect(header!.getAttribute('title')).toBe('Comments answered by the Science Program');
      const labels = headers(harness).map((b) => b.textContent?.replace(/\s+/g, ' ').trim());
      const at = labels.findIndex((l) => l?.includes('Answered by SP'));
      expect(labels[at - 1]).toBe('Comments');
      const cells = harness.routeNativeElement!.querySelectorAll('tbody tr td');
      expect(cells[at].textContent?.replace(/\s+/g, ' ').trim()).toBe('2 answered by SP');
      // Below 896px the column is merged into the comments cell: in words on cards, "2 by SP" under the count.
      const merged = cells[at - 1].textContent?.replace(/\s+/g, ' ') ?? '';
      expect(merged).toContain('· 2 answered by SP');
    });

    it('the Comments cell counts every comment and never calls them "open" (UAT D2, Santi 2026-12-03)', async () => {
      api.pageAnswer = () => of(page([row('9890', { comments: 3, answeredBySp: 2 }), row('9891', { comments: 0, answeredBySp: 0 })]));
      const harness = await open('/results');
      const at = headers(harness).findIndex((b) => b.textContent?.includes('Answered by SP'));
      const rows = harness.routeNativeElement!.querySelectorAll('tbody tr');
      const first = rows[0].querySelectorAll('td')[at - 1].textContent?.replace(/\s+/g, ' ') ?? '';
      const second = rows[1].querySelectorAll('td')[at - 1].textContent?.replace(/\s+/g, ' ') ?? '';
      expect(first).toContain('3 comments');
      expect(first.toLowerCase()).not.toContain('open');
      expect(second).toContain('No comments');
      expect(second.toLowerCase()).not.toContain('open');
    });

    it('none answered reads as a dash, like Comments', async () => {
      api.pageAnswer = () => of(page([row('9890', { comments: 1, answeredBySp: 0 })]));
      const harness = await open('/results');
      const at = headers(harness).findIndex((b) => b.textContent?.includes('Answered by SP'));
      const cell = harness.routeNativeElement!.querySelectorAll('tbody tr td')[at];
      expect(cell.textContent).toContain('–');
    });

    it('sorting by it asks the server for sort=answered, both directions', async () => {
      const harness = await open('/results');
      answeredHeader(harness)!.click();
      await settle(harness);
      expect(api.last().query).toMatchObject({ sort: 'answered', dir: 'asc' });
      expect(answeredHeader(harness)!.closest('th')!.getAttribute('aria-sort')).toBe('ascending');
      answeredHeader(harness)!.click();
      await settle(harness);
      expect(api.last().query).toMatchObject({ sort: 'answered', dir: 'desc' });
      expect(router.url).toContain('sort=answered:desc');
    });

    it('a shared ?sort=answered:desc link keeps that order', async () => {
      await open('/results?sort=answered:desc');
      expect(api.last().query).toMatchObject({ sort: 'answered', dir: 'desc' });
    });

    it('the skeleton header has as many columns as the real table', async () => {
      const pending = new Subject<WorklistPage>();
      api.pageAnswer = () => pending;
      const harness = await RouterTestingHarness.create('/results');
      harness.detectChanges();
      const skeletonColumns = harness.routeNativeElement!.querySelector('qa-results-skeleton [data-skeleton-header]')!.children.length;
      pending.next(page([row('9890')]));
      pending.complete();
      await settle(harness);
      // Every column header (sortable buttons and plain ones like Round), less the Actions one.
      expect(skeletonColumns).toBe(harness.routeNativeElement!.querySelectorAll('thead th').length - 1);
    });
  });

  it('the table shows the rows in the order the server sent them (no client sort)', async () => {
    api.pageAnswer = () => of(page([row('9999'), row('1000')]));
    const harness = await open('/results');
    expect(codes(harness)).toEqual(['9999', '1000']);
  });

  it('"Load more" appends the next page with the cursor and the same query', async () => {
    api.pageAnswer = (_id, q) =>
      of(q.cursor ? page([row('3')], { nextCursor: null }) : page([row('1'), row('2')], { nextCursor: 'c2' }));
    const harness = await open('/results?status=pending');
    const more = [...harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('Load more'),
    )!;
    more.click();
    await settle(harness);
    expect(api.last().query).toMatchObject({ cursor: 'c2', status: ['pending'] });
    expect(codes(harness)).toEqual(['1', '2', '3']);
    expect(text(harness)).not.toContain('Load more');
  });

  it('a filter change refetches; a stale answer that lands after a newer one is dropped', async () => {
    const slow = new Subject<WorklistPage>();
    let n = 0;
    api.pageAnswer = () => (++n === 2 ? slow : of(page(n === 1 ? [row('1')] : [row('3')])));
    const harness = await open('/results');
    const comp = harness.routeDebugElement!.componentInstance as {
      setStatuses(v: readonly string[]): void;
      setPrograms(v: readonly string[]): void;
    };
    comp.setStatuses(['pending']); // request 2: slow
    comp.setPrograms(['7']); // request 3: answers first
    await settle(harness);
    slow.next(page([row('2')]));
    slow.complete();
    await settle(harness);
    expect(codes(harness)).toEqual(['3']);
  });

  it('counters show above the table and ignore the filters', async () => {
    api.pageAnswer = () => of(page([row('1')], { counters: { pending: 4, finished: 6, total: 10 } }));
    const harness = await open('/results?status=pending');
    expect(text(harness)).toContain('4 pending · 6 finished · 10 in this timeline');
  });

  it('P2-3912: a Lead review that ended escalated reads "Pending for TPB review" and counts as finished (round-2 contract § 5)', async () => {
    // The server counts pending_tpb_review in `finished`; the row shows its own status pill.
    api.pageAnswer = () =>
      of(page([row('1', { status: 'pending_tpb_review', updated: true })], { counters: { pending: 0, finished: 1, total: 1 } }));
    const harness = await open('/results');
    expect(text(harness)).toContain('0 pending · 1 finished · 1 in this timeline');
    expect(text(harness)).toContain('Pending for TPB review');
  });

  it('P2-3917: a PPU worklist shows Pending PPU and Unresolved and filters by them; the counters are the server\'s', async () => {
    // For a PPU the server counts pending_ppu and unresolved as pending (P2-3917 contract § 1).
    api.pageAnswer = () =>
      of(page([row('1', { status: 'pending_ppu' }), row('2', { status: 'unresolved' })], { counters: { pending: 2, finished: 0, total: 2 } }));
    const harness = await open('/results?status=pending_ppu,unresolved');
    expect(api.last().query.status).toEqual(['pending_ppu', 'unresolved']);
    expect(text(harness)).toContain('2 pending · 0 finished · 2 in this timeline');
    expect(text(harness)).toContain('Pending PPU');
    expect(text(harness)).toContain('Unresolved');
  });

  it('the total says how many of them are auto-validated, and says nothing when none is (F-010)', async () => {
    api.pageAnswer = () => of(page([row('1')], { counters: { pending: 3, finished: 2, total: 7, autoValidated: 2 } }));
    const harness = await open('/results');
    expect(text(harness)).toContain('3 pending · 2 finished · 7 in this timeline, incl. 2 auto-validated');
  });

  it('counters.byStatus (front contract § 9.2): the round-2 statuses with results show their count, unfiltered; 0 says nothing', async () => {
    const byStatus = {
      pending: 3,
      assessed: 0,
      returned_to_program: 0,
      clarification_requested: 1,
      pending_tpb_review: 2,
      pending_ppu: 1,
      unresolved: 0,
      quality_assessed: 1,
      auto_validated: 2,
      removed: 0,
      removed_not_submitted: 0,
      not_finished: 0,
    };
    api.pageAnswer = () => of(page([row('1')], { counters: { pending: 3, finished: 5, total: 10, autoValidated: 2, byStatus } }));
    const harness = await open('/results?status=pending');
    expect(text(harness)).toContain('3 pending · 5 finished · 10 in this timeline, incl. 2 auto-validated');
    expect(text(harness)).toContain('2 pending for TPB review · 1 pending PPU');
    expect(text(harness)).not.toContain('unresolved');
  });

  it('the status filter offers not_finished when the server list has it, with the server label (FR-9)', async () => {
    api.optionsAnswer = () => of({ ...OPTIONS, statuses: [...OPTIONS.statuses, { key: 'not_finished', label: 'Not finished in round 1' }] });
    const harness = await open('/results');
    const comp = harness.routeDebugElement!.componentInstance as { statusOptions(): readonly { value: string; label: string }[] };
    expect(comp.statusOptions()).toContainEqual({ value: 'not_finished', label: 'Not finished in round 1' });
  });

  it('a server list without not_finished (not an Admin) does not offer it', async () => {
    const harness = await open('/results');
    const comp = harness.routeDebugElement!.componentInstance as { statusOptions(): readonly { value: string }[] };
    expect(comp.statusOptions().map((o) => o.value)).not.toContain('not_finished');
  });

  it('the status filter offers both removed statuses with their labels (LRL-R-6), from the options fallback', async () => {
    api.optionsAnswer = () => of({ ...OPTIONS, statuses: [] });
    const harness = await open('/results');
    const comp = harness.routeDebugElement!.componentInstance as { statusOptions(): readonly { value: string; label: string }[] };
    const options = comp.statusOptions();
    expect(options).toContainEqual({ value: 'removed', label: 'Removed' });
    expect(options).toContainEqual({ value: 'removed_not_submitted', label: 'Removed from QA process (Not submitted)' });
  });

  it('QA-03: counters.roundTwoLead shows the Lead round-2 card with its three numbers', async () => {
    api.pageAnswer = () =>
      of(page([row('1')], { counters: { pending: 14, finished: 2, total: 16, roundTwoLead: { validated: 1, escalated: 1, notYetAssessed: 14 } } }));
    const harness = await open('/results');
    const card = harness.routeNativeElement!.querySelector('[data-testid="round-two-lead"]');
    expect(card).not.toBeNull();
    const legend = [...card!.querySelectorAll('[data-testid="round-two-lead-legend"] li')].map((li) => [...li.querySelectorAll('span')].map((x) => x.textContent!.trim()).filter(Boolean).join(' '));
    expect(legend).toEqual(['Approved in round 2 1 6%', 'Escalated 1 6%', 'Not yet assessed 14 88%']);
    expect(card!.textContent).not.toContain('Filters do not change these numbers.');
  });

  it('QA-03: the round-2 numbers are the server\'s and stay the same under filters (the card says so)', async () => {
    const roundTwoLead = { validated: 1, escalated: 1, notYetAssessed: 14 };
    api.pageAnswer = () => of(page([row('1')], { counters: { pending: 14, finished: 2, total: 16, roundTwoLead } }));
    const harness = await open('/results?status=pending&program=7');
    const card = harness.routeNativeElement!.querySelector('[data-testid="round-two-lead"]')!;
    expect(card.textContent).toContain('Filters do not change these numbers.');
    const counts = [...card.querySelectorAll('[data-testid="round-two-lead-legend"] li')].map((li) => li.querySelector('.font-semibold')!.textContent!.trim());
    expect(counts).toEqual(['1', '1', '14']);
  });

  it('QA-03: no roundTwoLead (older server): no card', async () => {
    api.pageAnswer = () => of(page([row('1')], { counters: { pending: 4, finished: 6, total: 10 } }));
    const harness = await open('/results');
    expect(text(harness)).toContain('10 in this timeline');
    expect(harness.routeNativeElement!.querySelector('[data-testid="round-two-lead"]')).toBeNull();
  });

  it('QA-03: roundTwoLead {0,0,0} (no round 2 yet): no card', async () => {
    api.pageAnswer = () =>
      of(page([row('1')], { counters: { pending: 4, finished: 6, total: 10, roundTwoLead: { validated: 0, escalated: 0, notYetAssessed: 0 } } }));
    const harness = await open('/results');
    expect(text(harness)).toContain('10 in this timeline');
    expect(harness.routeNativeElement!.querySelector('[data-testid="round-two-lead"]')).toBeNull();
  });

  it('no byStatus (older server): no round-2 counts', async () => {
    api.pageAnswer = () => of(page([row('1')], { counters: { pending: 4, finished: 6, total: 10 } }));
    const harness = await open('/results');
    expect(text(harness)).not.toContain('pending for TPB review');
    expect(text(harness)).not.toContain('pending PPU');
  });

  it('no auto-validated counter (or 0) keeps the plain total', async () => {
    api.pageAnswer = () => of(page([row('1')], { counters: { pending: 4, finished: 6, total: 10 } }));
    const harness = await open('/results');
    expect(text(harness)).toContain('10 in this timeline');
    expect(text(harness)).not.toContain('auto-validated');
  });

  it('read-only banner when the step is not open', async () => {
    api.timelinesAnswer = () =>
      of({ ...TIMELINES, timelines: [{ ...TIMELINES.timelines[0], step: { ...TIMELINES.timelines[0].step!, state: 'closed' } }] });
    api.pageAnswer = () => of(page([row('1')], { writable: false }));
    const harness = await open('/results');
    expect(text(harness)).toContain('Your assessment step has closed');
  });

  describe('round-two-sync-guard (RSG-R-5)', () => {
    const LINE = 'The QA Admin has not brought results into Round 2 yet. They show here once they do.';
    const leadStep = { position: 3, name: 'Lead assessment', opensAt: '2026-12-10T09:00', closesAt: '2026-12-30T18:00', state: 'in_progress' as const };
    const leadTimelines = (over: object): WorklistTimelines => ({
      ...TIMELINES,
      timelines: [{ id: 29, name: 'Main 2026', kind: 'official', roles: ['LEAD_ASSESSOR'], step: leadStep, roleSteps: [{ role: 'LEAD_ASSESSOR', ...leadStep }], ...over }],
    });

    it('the line shows beside a read-only banner, not instead of it', async () => {
      // The step in force reads closed (the Lead's assessor step) while the Lead step is open: the banner and the line coexist.
      const closed = { ...leadStep, position: 1, name: 'Assessment', state: 'closed' as const };
      api.timelinesAnswer = () =>
        of(leadTimelines({ roundTwoHasResults: false, step: closed, roleSteps: [{ role: 'ASSESSOR', ...closed }, { role: 'LEAD_ASSESSOR', ...leadStep }] }));
      api.pageAnswer = () => of(page([row('1')], { writable: false }));
      const harness = await open('/results');
      expect(text(harness)).toContain('Your assessment step has');
      expect(text(harness)).toContain(LINE);
    });

    it('with no result in Round 2 the line sits with the "No results yet" card', async () => {
      api.timelinesAnswer = () => of(leadTimelines({ roundTwoHasResults: false }));
      api.pageAnswer = () => of(page([], { counters: { pending: 0, finished: 0, total: 0 } }));
      const harness = await open('/results');
      expect(text(harness)).toContain(LINE);
      expect(text(harness)).toContain('No results yet');
    });

    it('field true: no line', async () => {
      api.timelinesAnswer = () => of(leadTimelines({ roundTwoHasResults: true }));
      expect(text(await open('/results'))).not.toContain(LINE);
    });

    it('field absent: no line (RSG-N-3)', async () => {
      api.timelinesAnswer = () => of(leadTimelines({}));
      expect(text(await open('/results'))).not.toContain(LINE);
    });
  });

  it('empty: no timeline assigned', async () => {
    api.timelinesAnswer = () => of({ timelines: [], defaultTimelineId: null, timeZone: 'Europe/Rome' });
    const harness = await open('/results');
    expect(text(harness)).toContain('You are not assigned to any QA timeline yet.');
    expect(api.calls).toHaveLength(0);
  });

  it('empty: assigned but no active role (noActiveRole)', async () => {
    api.pageAnswer = () => of(page([], { noActiveRole: true }));
    const harness = await open('/results');
    expect(text(harness)).toContain('none of your roles has results to assess');
  });

  it('empty: nothing entered QA in this timeline yet', async () => {
    api.pageAnswer = () => of(page([], { counters: { pending: 0, finished: 0, total: 0 } }));
    const harness = await open('/results');
    expect(text(harness)).toContain('No results have entered QA in this timeline yet.');
  });

  it('empty: results exist but none matches the search: "0 of N match" and a state card naming the term with Clear all (UX sweep 15-Dec)', async () => {
    api.pageAnswer = () => of(page([], { counters: { pending: 3, finished: 0, total: 3 } }));
    const harness = await open('/results?q=zzz');
    const el = harness.routeNativeElement!;
    expect(el.querySelector('[data-testid="results-match-count"]')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('0 of 3 match');
    expect(text(harness)).not.toContain('3 pending');
    const card = el.querySelector('qa-state-card[data-testid="results-no-match"]');
    expect(card?.textContent).toContain('No results match "zzz"');
    const clear = [...(card?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === 'Clear all');
    expect(clear).toBeTruthy();
    clear!.click();
    await settle(harness);
    expect(api.last().query.q).toBe('');
  });

  it('a filter (no search) that matches nothing names the filters in the state card', async () => {
    api.pageAnswer = (_id, q) => of(q.status?.length ? page([], { counters: { pending: 3, finished: 0, total: 3 } }) : page([row('9890')]));
    const harness = await open('/results?status=pending');
    expect(harness.routeNativeElement!.querySelector('qa-state-card[data-testid="results-no-match"]')?.textContent).toContain('No results match your filters');
  });

  it('a refresh with fewer than 10 rows on screen shows the table skeleton, not the old rows faded (UX sweep 15-Dec)', async () => {
    const pending = new Subject<WorklistPage>();
    const harness = await open('/results');
    expect(codes(harness)).toEqual(['9890', '9891']);
    api.pageAnswer = () => pending;
    (harness.routeDebugElement!.componentInstance as { setStatuses(v: readonly string[]): void }).setStatuses(['pending']);
    await settle(harness);
    const el = harness.routeNativeElement!;
    expect(el.querySelector('qa-results-skeleton')).not.toBeNull();
    expect(codes(harness)).toEqual([]);
    // Only the table: the real filters stay above it.
    expect(el.querySelector('qa-results-skeleton qa-skeleton.w-56')).toBeNull();
    pending.next(page([row('9890')]));
    pending.complete();
    await settle(harness);
    expect(el.querySelector('qa-results-skeleton')).toBeNull();
    expect(codes(harness)).toEqual(['9890']);
  });

  it('a refresh with 10 rows or more keeps the table on screen while it runs', async () => {
    const ten = Array.from({ length: 10 }, (_, i) => row(String(9800 + i)));
    api.pageAnswer = () => of(page(ten));
    const harness = await open('/results');
    api.pageAnswer = () => new Subject<WorklistPage>();
    (harness.routeDebugElement!.componentInstance as { setStatuses(v: readonly string[]): void }).setStatuses(['pending']);
    await settle(harness);
    expect(harness.routeNativeElement!.querySelector('qa-results-skeleton')).toBeNull();
    expect(codes(harness)).toHaveLength(10);
  });

  it("the Admin's line is a tip with an info icon that says where Act as is (inside a result), not a padlock", async () => {
    api.timelinesAnswer = () => of({ ...TIMELINES, timelines: TIMELINES.timelines.map((t) => ({ ...t, roles: ['ADMIN'] as const })) });
    api.pageAnswer = () => of(page([row('9890')], { writable: false }));
    const harness = await open('/results');
    const banner = harness.routeNativeElement!.querySelector('p[role="status"]');
    expect(banner?.textContent).toContain('To only look, open a result and pick Read only in Act as.');
    expect(banner?.querySelector('[data-testid="read-only-info"]')).not.toBeNull();
  });

  it('error shows the server message and "Try again" reloads', async () => {
    let fail = true;
    api.pageAnswer = () =>
      fail
        ? throwError(() => new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'Try again in a moment.' }))
        : of(page([row('1')]));
    const harness = await open('/results');
    expect(text(harness)).toContain('The results could not load. Try again in a moment.');
    fail = false;
    [...harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Try again'))!.click();
    await settle(harness);
    expect(codes(harness)).toEqual(['1']);
  });

  it('each row opens its review with the timeline in the URL (the assessment needs both)', async () => {
    const harness = await open('/results?timeline=30');
    const link = harness.routeNativeElement!.querySelector<HTMLAnchorElement>('tbody a')!;
    expect(link.getAttribute('href')).toBe('/results/9890?timeline=30');
  });

  it('a filter change while a timeline switch is still loading keeps the new timeline', async () => {
    const harness = await open('/results');
    const comp = harness.routeDebugElement!.componentInstance as {
      onTimeline(v: string | null): void;
      setStatuses(v: readonly string[]): void;
    };
    const timelines = new Subject<WorklistTimelines>();
    api.timelinesAnswer = () => timelines;
    comp.onTimeline('30'); // waits for the timelines answer
    comp.setStatuses(['pending']); // lands in the middle of that load
    timelines.next(TIMELINES);
    timelines.complete();
    await settle(harness);
    expect(api.last().id).toBe(30);
    expect(api.last().query.status).toEqual(['pending']);
  });

  it('a search still waiting for its pause travels with a timeline switch instead of cancelling it', async () => {
    const harness = await open('/results');
    const comp = harness.routeDebugElement!.componentInstance as { onTimeline(v: string | null): void };
    const input = harness.routeNativeElement!.querySelector<HTMLInputElement>('input[aria-label="Search by code or title"]')!;
    const timelines = new Subject<WorklistTimelines>();
    api.timelinesAnswer = () => timelines;
    input.value = 'bean';
    input.dispatchEvent(new Event('input'));
    comp.onTimeline('30');
    await new Promise((resolve) => setTimeout(resolve, 350)); // past the 300 ms pause of the search box
    timelines.next(TIMELINES);
    timelines.complete();
    await settle(harness);
    expect(api.last().id).toBe(30);
    expect(api.last().query.q).toBe('bean');
  });

  it('a timeline that fails to load keeps the picker, so another one can be chosen', async () => {
    api.pageAnswer = (id) =>
      id === 30
        ? throwError(() => new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'Try again in a moment.' }))
        : of(page([row('9890')]));
    const harness = await open('/results');
    const comp = harness.routeDebugElement!.componentInstance as { onTimeline(v: string | null): void };
    comp.onTimeline('30');
    await settle(harness);
    expect(text(harness)).toContain('The results could not load. Try again in a moment.');
    expect(harness.routeNativeElement!.querySelector('qa-select')).not.toBeNull();
    comp.onTimeline('29');
    await settle(harness);
    expect(codes(harness)).toEqual(['9890']);
  });

  it('switching timeline drops the program and type filters the new timeline does not offer', async () => {
    api.optionsAnswer = (id) =>
      of(id === 30 ? { ...OPTIONS, programs: [{ id: 8, code: 'SP03', name: 'Sustainable Farming' }], resultTypes: [] } : OPTIONS);
    const harness = await open('/results');
    const comp = harness.routeDebugElement!.componentInstance as {
      onTimeline(v: string | null): void;
      setPrograms(v: readonly string[]): void;
      setTypes(v: readonly string[]): void;
      setStatuses(v: readonly string[]): void;
    };
    comp.setPrograms(['7']);
    comp.setTypes(['innovation_development']);
    comp.setStatuses(['pending']);
    await settle(harness);
    comp.onTimeline('30');
    await settle(harness);
    expect(api.last().id).toBe(30);
    expect(api.last().query).toMatchObject({ programId: [], resultTypeKey: [], status: ['pending'] });
    expect(harness.routeNativeElement!.querySelector('button[aria-label="Remove Science program filter"]')).toBeNull();
    expect(harness.routeNativeElement!.querySelector('button[aria-label="Remove Status filter"]')).not.toBeNull();
  });

  it('repeated values in the URL are sent once', async () => {
    await open('/results?status=pending,pending&program=7,7');
    expect(api.last().query.status).toEqual(['pending']);
    expect(api.last().query.programId).toEqual([7]);
  });

  it('a refresh overtaken by a timeline switch does not leave the table dimmed', async () => {
    const harness = await open('/results');
    const comp = harness.routeDebugElement!.componentInstance as {
      onTimeline(v: string | null): void;
      setStatuses(v: readonly string[]): void;
    };
    const slow = new Subject<WorklistPage>();
    api.pageAnswer = (_id, q) => (q.status?.length ? slow : of(page([row('9890')])));
    comp.setStatuses(['pending']); // a refresh that does not answer yet
    await settle(harness);
    api.pageAnswer = () => of(page([row('9890')]));
    comp.onTimeline('30'); // a full load overtakes it
    await settle(harness);
    slow.next(page([row('1')]));
    slow.complete();
    await settle(harness);
    const table = harness.routeNativeElement!.querySelector('qa-results-table')!;
    expect(table.getAttribute('aria-busy')).toBeNull();
    expect(table.classList.contains('opacity-60')).toBe(false);
  });

  it('picking the timeline already on screen keeps a search that is still waiting for its pause', async () => {
    const harness = await open('/results');
    const comp = harness.routeDebugElement!.componentInstance as { onTimeline(v: string | null): void };
    const input = harness.routeNativeElement!.querySelector<HTMLInputElement>('input[aria-label="Search by code or title"]')!;
    input.value = 'bean';
    input.dispatchEvent(new Event('input'));
    comp.onTimeline('29');
    await new Promise((resolve) => setTimeout(resolve, 350));
    await settle(harness);
    expect(api.last().query.q).toBe('bean');
  });

  it('a refresh that fails offers to clear the filters that may be causing it', async () => {
    const harness = await open('/results');
    const comp = harness.routeDebugElement!.componentInstance as { setStatuses(v: readonly string[]): void };
    api.pageAnswer = (_id, q) =>
      q.status?.length
        ? throwError(() => new ApiError({ status: 400, code: 'VALIDATION_FAILED', message: 'One of the filters is not valid.' }))
        : of(page([row('9890')]));
    comp.setStatuses(['pending']);
    await settle(harness);
    expect(text(harness)).toContain('The results could not load. One of the filters is not valid.');
    [...harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Clear filters'))!.click();
    await settle(harness);
    expect(codes(harness)).toEqual(['9890']);
    expect(api.last().query.status).toEqual([]);
  });

  it('re-reads the URL on navigation in the same component', async () => {
    const harness = await open('/results?status=pending');
    const before = harness.routeDebugElement?.componentInstance;
    await router.navigateByUrl('/results?status=quality_assessed');
    await settle(harness);
    expect(harness.routeDebugElement?.componentInstance).toBe(before);
    expect(api.last().query.status).toEqual(['quality_assessed']);

    // By hand: remove the chip (the URL follows), then the old URL again restores the filter.
    harness.routeNativeElement!.querySelector<HTMLButtonElement>('button[aria-label="Remove Status filter"]')!.click();
    await settle(harness);
    expect(api.last().query.status).toEqual([]);
    await router.navigateByUrl('/results?status=quality_assessed');
    await settle(harness);
    expect(api.last().query.status).toEqual(['quality_assessed']);
  });

  describe('keeps the filters when coming back from a result (Santi QA run 27-nov #2)', () => {
    it('writes the menus to the URL, so Back to that URL restores them in the request and the chips', async () => {
      const harness = await open('/results');
      const comp = harness.routeDebugElement!.componentInstance as ResultsView & { setStatuses(v: string[]): void; setPrograms(v: string[]): void };
      comp.setStatuses(['pending']);
      comp.setPrograms(['7']);
      await settle(harness);
      const url = router.url;
      expect(url).toContain('status=pending');
      expect(url).toContain('program=7');

      await router.navigateByUrl('/results/9890?timeline=29'); // open a result
      await settle(harness);
      api.calls.length = 0;
      await router.navigateByUrl(url); // browser Back
      const back = harness.fixture.debugElement.parent ? harness : harness;
      await settle(back);
      expect(api.last().query.status).toEqual(['pending']);
      expect(api.last().query.programId).toEqual([7]);
      expect(text(back)).toContain('Status');
    });

    it('restores the last filters when the list is opened bare again (the review "Back to results" link)', async () => {
      const harness = await open('/results?timeline=29&status=pending');
      await router.navigateByUrl('/results/9890?timeline=29');
      await settle(harness);
      api.calls.length = 0;
      await router.navigateByUrl('/results');
      await settle(harness);
      expect(api.last().query.status).toEqual(['pending']);
      expect(router.url).toContain('status=pending');
    });

    it('a link with its own filters wins over the remembered ones', async () => {
      const harness = await open('/results?status=pending');
      await router.navigateByUrl('/results/9890');
      await router.navigateByUrl('/results?status=quality_assessed');
      await settle(harness);
      expect(api.last().query.status).toEqual(['quality_assessed']);
    });
  });
  describe('comes back to the same place after opening a result (UX-02)', () => {
    const headerButton = (harness: RouterTestingHarness, label: string) =>
      [...harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('thead th button')].find((b) => b.textContent?.includes(label))!;
    const rows = (from: number, n: number) => Array.from({ length: n }, (_, i) => row(String(from + i)));

    /** The shell's scrolling <main> around the routed view; jsdom has no layout, so scrollTop is a plain value. */
    const inMain = async () => {
      const harness = await RouterTestingHarness.create();
      const main = document.createElement('main');
      let top = 0;
      Object.defineProperty(main, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => (top = v) });
      document.body.appendChild(main);
      main.appendChild(harness.fixture.nativeElement);
      const scrollTo = (v: number) => {
        top = v;
        main.dispatchEvent(new Event('scroll'));
      };
      return { harness, main, scrollTo, top: () => top, reset: () => (top = 0) };
    };

    afterEach(() => document.querySelectorAll('body > main').forEach((m) => m.remove()));

    it('the order goes to the URL and comes back with Back and with the bare /results link', async () => {
      const harness = await open('/results?timeline=29');
      headerButton(harness, 'Title').click();
      await settle(harness);
      headerButton(harness, 'Title').click();
      await settle(harness);
      expect(api.last().query).toMatchObject({ sort: 'title', dir: 'desc' });
      const url = router.url;
      expect(url).toContain('sort=title:desc');

      await router.navigateByUrl('/results/9890?timeline=29');
      await settle(harness);
      api.calls.length = 0;
      await router.navigateByUrl(url); // browser Back / the header arrow
      await settle(harness);
      expect(api.calls[0].query).toMatchObject({ sort: 'title', dir: 'desc' });
      expect(headerButton(harness, 'Title').closest('th')!.getAttribute('aria-sort')).toBe('descending');

      await router.navigateByUrl('/results/9890?timeline=29');
      await settle(harness);
      api.calls.length = 0;
      await router.navigateByUrl('/results'); // the menu / "Back to results"
      await settle(harness);
      expect(api.calls[0].query).toMatchObject({ sort: 'title', dir: 'desc' });
      expect(router.url).toContain('sort=title:desc');
    });

    it('a ?sort= the table does not offer is dropped (default order)', async () => {
      await open('/results?sort=password:desc');
      expect(api.last().query.sort).toBeUndefined();
    });

    it('reloads as many rows as "Load more" had brought and scrolls back to where the list was', async () => {
      api.pageAnswer = (_id, q) =>
        of(q.cursor ? page(rows(2000, 25), { nextCursor: 'c3' }) : page(rows(1000, q.limit ?? 25), { nextCursor: 'c2' }));
      const { harness, scrollTo, top, reset } = await inMain();
      await harness.navigateByUrl('/results?timeline=29');
      await settle(harness);
      [...harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Load more'))!.click();
      await settle(harness);
      expect(codes(harness)).toHaveLength(50);
      scrollTo(1800);

      await router.navigateByUrl('/results/1030?timeline=29');
      await settle(harness);
      reset(); // the review page starts at the top of <main>
      api.calls.length = 0;
      await router.navigateByUrl('/results?timeline=29');
      await settle(harness);
      expect(api.calls[0].query.limit).toBe(50);
      expect(codes(harness)).toHaveLength(50);
      expect(top()).toBe(1800);
    });

    it('more rows than one request holds (100): the first 100, then the next pages until the count', async () => {
      let n = 0;
      api.pageAnswer = (_id, q) => of(page(rows(1000 + 1000 * n++, q.limit ?? 25), { nextCursor: 'more' }));
      const harness = await open('/results?timeline=29');
      const more = () =>
        [...harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Load more'))!;
      for (let i = 0; i < 5; i++) {
        more().click();
        await settle(harness);
      }
      expect(codes(harness)).toHaveLength(150);
      await router.navigateByUrl('/results/1000?timeline=29');
      await settle(harness);
      api.calls.length = 0;
      await router.navigateByUrl('/results');
      await settle(harness);
      expect(api.calls.map((c) => [c.query.limit, c.query.cursor ?? null])).toEqual([[100, null], [25, 'more'], [25, 'more']]);
      expect(codes(harness)).toHaveLength(150);
    });

    it('another list (a new filter or search) starts at the top with one page', async () => {
      api.pageAnswer = (_id, q) => of(page(rows(1000, q.limit ?? 25), { nextCursor: 'c2' }));
      const { harness, scrollTo, top, reset } = await inMain();
      await harness.navigateByUrl('/results?timeline=29');
      await settle(harness);
      scrollTo(900);
      await router.navigateByUrl('/results/1003?timeline=29');
      await settle(harness);
      reset();
      api.calls.length = 0;
      await router.navigateByUrl('/results?timeline=29&q=bean');
      await settle(harness);
      expect(api.calls[0].query.limit).toBe(25);
      expect(top()).toBe(0);
    });
  });

  it('UX-11: an empty timeline says "No results yet" even with a filter on (the counters ignore the filters)', async () => {
    api.pageAnswer = () => of(page([], { counters: { pending: 0, finished: 0, total: 0 } }));
    const harness = await open('/results?timeline=30&status=pending');
    expect(text(harness)).toContain('No results have entered QA in this timeline yet.');
    expect(text(harness)).not.toContain('No results match');
  });

  it('UX-27: inner runs of spaces in the search are sent as one', async () => {
    await open('/results?q=' + encodeURIComponent('  testin   ceters '));
    expect(api.last().query.q).toBe('testin ceters');
  });

  describe('New / Updated result (MG, 14-Dec): a pill per row and an Origin filter, only once the server sends isReplicated', () => {
    interface Comp { setOrigins(v: readonly string[]): void; setStatuses(v: readonly string[]): void }
    const comp = (harness: RouterTestingHarness) => harness.routeDebugElement!.componentInstance as Comp;
    const originFilter = (harness: RouterTestingHarness) =>
      // Its name grows with the selection ("Origin, 1 selected").
      harness.routeNativeElement!.querySelector<HTMLButtonElement>('qa-multi-select button[aria-label="Origin"], qa-multi-select button[aria-label^="Origin, "]');
    const originChip = (harness: RouterTestingHarness) =>
      harness.routeNativeElement!.querySelector<HTMLButtonElement>('button[aria-label="Remove Origin filter"]');
    const sentOrigin = () => api.calls.filter((c) => 'origin' in c.query);
    /** The pill's visible words (its screen-reader hint left out). */
    const label = (pill: Element | null) =>
      pill ? [...pill.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join('').trim() : null;
    const totalOf = (n: number) => ({ counters: { pending: n, finished: 0, total: n } });

    it('each row reads "Updated result" (true) or "New result" (false), with a screen-reader hint; nothing when null or absent', async () => {
      api.pageAnswer = () =>
        of(page([row('9890', { isReplicated: true }), row('9891', { isReplicated: false }), row('9892', { isReplicated: null }), row('9893')]));
      const harness = await open('/results');
      const pills = [...harness.routeNativeElement!.querySelectorAll('tbody tr')].map((tr) => tr.querySelector<HTMLElement>('[data-origin]'));
      expect(pills.map(label)).toEqual(['Updated result', 'New result', null, null]);
      // Under the row link (no z-index, no tooltip): a click on the pill opens the result like the rest of the row.
      expect(pills.slice(0, 2).map((p) => [p!.getAttribute('title'), /\bz-|relative/.test(p!.className)])).toEqual([[null, false], [null, false]]);
      expect(pills.map((p) => p?.querySelector('.sr-only')?.textContent?.trim() ?? null)).toEqual([
        ': Updated from an earlier report',
        ': First time reported',
        null,
        null,
      ]);
    });

    it('the pill sits by the code, apart from the round-2 "Resubmitted" of the QA stage cell, and does not look like a status', async () => {
      api.pageAnswer = () => of(page([row('9890', { isReplicated: true, updated: true, round: 2 })]));
      const harness = await open('/results');
      const tr = harness.routeNativeElement!.querySelector('tbody tr')!;
      const pill = tr.querySelector<HTMLElement>('[data-origin]')!;
      expect(pill.closest('td')?.querySelector('a')?.textContent?.trim()).toBe('9890');
      const stage = [...tr.querySelectorAll('td')].find((td) => td.textContent?.includes('Pending'))!;
      expect(stage.textContent).toContain('Resubmitted');
      expect(stage.textContent).not.toContain('Updated');
      expect(stage.contains(pill)).toBe(false);
      expect(stage.textContent).not.toContain('Updated result');
      expect(pill.className).not.toContain('qa-tag');
      expect(pill.className).not.toContain('qa-dot');
    });

    it('an older server (no isReplicated key): no Origin filter, chip or origin param, even with ?origin= in the URL', async () => {
      const harness = await open('/results?origin=updated');
      expect(originFilter(harness)).toBeNull();
      expect(originChip(harness)).toBeNull();
      comp(harness).setStatuses(['pending']);
      await settle(harness);
      expect(api.calls.length).toBeGreaterThan(1);
      expect(sentOrigin()).toHaveLength(0);
    });

    it('rows that carry the key, even all null, show the filter; New and Updated are offered with their hints', async () => {
      api.pageAnswer = () => of(page([row('9890', { isReplicated: null })]));
      const harness = await open('/results');
      const button = originFilter(harness)!;
      expect(button).not.toBeNull();
      expect(sentOrigin()).toHaveLength(0); // nothing asked for yet
      button.click();
      await settle(harness);
      const panel = document.querySelector<HTMLElement>('[role="dialog"][aria-label="Origin"]')!;
      const options = [...panel.querySelectorAll<HTMLElement>('[role="checkbox"]')];
      expect(options.map((o) => o.querySelector('[data-option-note]')?.previousElementSibling?.textContent?.trim())).toEqual(['New result', 'Updated result']);
      expect(options.map((o) => o.querySelector('[data-option-note]')?.textContent?.trim())).toEqual(['First time reported', 'Updated from an earlier report']);
      document.querySelectorAll('.cdk-overlay-container').forEach((c) => (c.innerHTML = ''));
    });

    it('picking New and Updated sends origin and writes it to the URL with a chip; removing the chip drops both', async () => {
      api.pageAnswer = () => of(page([row('9890', { isReplicated: false })]));
      const harness = await open('/results');
      comp(harness).setOrigins(['new', 'updated']);
      await settle(harness);
      expect(api.last().query.origin).toEqual(['new', 'updated']);
      expect(router.url).toContain('origin=new,updated');
      originChip(harness)!.click();
      await settle(harness);
      expect('origin' in api.last().query).toBe(false);
      expect(router.url).not.toContain('origin=');
    });

    it('an Origin filter in the URL waits for the server to show it knows it, then asks again with it before showing rows', async () => {
      api.pageAnswer = (_id, q) =>
        of(q.origin ? page([row('9891', { isReplicated: true })]) : page([row('9890', { isReplicated: false }), row('9891', { isReplicated: true })]));
      const harness = await open('/results?origin=updated');
      expect(api.calls.map((c) => c.query.origin ?? null)).toEqual([null, ['updated']]);
      expect(codes(harness)).toEqual(['9891']);
      expect(originChip(harness)).not.toBeNull();
    });

    it('opened bare again (the review "Back to results"), the list keeps its Origin filter', async () => {
      api.pageAnswer = () => of(page([row('9890', { isReplicated: true })]));
      const harness = await open('/results?origin=updated');
      await router.navigateByUrl('/results/9890?timeline=29');
      await settle(harness);
      api.calls.length = 0;
      await router.navigateByUrl('/results');
      await settle(harness);
      expect(api.last().query.origin).toEqual(['updated']);
      expect(router.url).toContain('origin=updated');
    });

    it('coming back to the list with an Origin filter asks once, with it: the server was already known', async () => {
      api.pageAnswer = () => of(page([row('9890', { isReplicated: true })]));
      const harness = await open('/results?origin=updated');
      await router.navigateByUrl('/results/9890?timeline=29');
      await settle(harness);
      api.calls.length = 0;
      await router.navigateByUrl('/results');
      await settle(harness);
      expect(api.calls.map((c) => c.query.origin ?? null)).toEqual([['updated']]);
    });

    it('a server that refuses origin (400, rolled back): "Try again" asks without it and the filter hides', async () => {
      let rolledBack = false;
      api.pageAnswer = (_id, q) =>
        q.origin && rolledBack
          ? throwError(() => new ApiError({ status: 400, code: 'VALIDATION_FAILED', message: 'property origin should not exist' }))
          : of(page([row('9890', rolledBack ? {} : { isReplicated: false })]));
      const harness = await open('/results?origin=new');
      expect(api.last().query.origin).toEqual(['new']);
      rolledBack = true;
      comp(harness).setStatuses(['pending']);
      await settle(harness);
      expect(text(harness)).toContain('The results could not load.');
      [...harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Try again'))!.click();
      await settle(harness);
      expect('origin' in api.last().query).toBe(false);
      expect(codes(harness)).toEqual(['9890']);
      expect(originFilter(harness)).toBeNull();
    });

    it('a filter that matches nothing keeps the Origin filter and its chip (an empty page says nothing about the server)', async () => {
      api.pageAnswer = (_id, q) => of(q.origin ? page([], totalOf(1)) : page([row('9890', { isReplicated: false })]));
      const harness = await open('/results');
      comp(harness).setOrigins(['updated']);
      await settle(harness);
      expect(text(harness)).toContain('No results match your filters');
      expect(originFilter(harness)).not.toBeNull();
      expect(originChip(harness)).not.toBeNull();
    });

    it('a reload with a search that matches nothing still shows the Origin filter: one unfiltered row asks the server (UX sweep 15-Dec)', async () => {
      api.pageAnswer = (_id, q) => of(q.q ? page([], totalOf(3)) : page([row('9890', { isReplicated: false })]));
      const harness = await open('/results?q=zzz');
      await settle(harness);
      expect(originFilter(harness)).not.toBeNull();
      const probes = api.calls.filter((c) => c.query.limit === 1 && !c.query.q);
      expect(probes).toHaveLength(1);
      // A background check: if it fails, no red toast over a page that loaded fine (review, 15-Dec).
      expect(probes[0].context?.get(SILENT_ERRORS)).toBe(true);
    });

    it('a server that stops sending the key (rolled back) hides the filter and stops sending origin', async () => {
      let live = true;
      api.pageAnswer = () => of(page([row('9890', live ? { isReplicated: false } : {})]));
      const harness = await open('/results?origin=new');
      expect(api.last().query.origin).toEqual(['new']);
      live = false;
      comp(harness).setStatuses(['pending']);
      await settle(harness);
      comp(harness).setStatuses([]);
      await settle(harness);
      expect('origin' in api.last().query).toBe(false);
      expect(originFilter(harness)).toBeNull();
      expect(originChip(harness)).toBeNull();
    });
  });

  it('UX-16: a long Status option can be read whole (wider panel, tooltip on the cut label)', async () => {
    const long = 'Removed from QA process (Not submitted in the reporting tool)';
    api.optionsAnswer = () => of({ ...OPTIONS, statuses: [...OPTIONS.statuses, { key: 'unresolved' as const, label: long }] });
    const harness = await open('/results');
    harness.routeNativeElement!.querySelector<HTMLButtonElement>('qa-multi-select button[aria-label="Status"]')!.click();
    await settle(harness);
    const panel = document.querySelector<HTMLElement>('[role="dialog"][aria-label="Status"]')!;
    expect(panel.style.width).toBe('340px');
    const label = [...panel.querySelectorAll<HTMLElement>('span')].find((s) => s.textContent?.trim() === long)!;
    expect(label.getAttribute('title')).toBe(long);
    document.querySelectorAll('.cdk-overlay-container').forEach((c) => (c.innerHTML = ''));
  });

  describe('FR-10: the Release as is row action of the Admin', () => {
    const notFinished = () => page([row('9890', { membershipId: 501, round: 1, status: 'not_finished' }), row('9891', { status: 'pending' })]);
    const released = () => page([row('9890', { membershipId: 501, round: 1, status: 'quality_assessed' }), row('9891', { status: 'pending' })]);
    const menuButton = (harness: RouterTestingHarness) =>
      harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('tbody button[aria-label^="Actions for result"]');
    const pick = async (harness: RouterTestingHarness) => {
      menuButton(harness)[0].click();
      await settle(harness);
      document.querySelector<HTMLButtonElement>('[role="menuitem"]')!.click();
      await settle(harness);
    };
    const inDialog = (name: string) =>
      [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button, [role="alertdialog"] button')].find((b) => b.textContent?.trim() === name);
    const statuses = (harness: RouterTestingHarness) =>
      [...harness.routeNativeElement!.querySelectorAll('tbody tr')].map((tr) => tr.textContent?.replace(/\s+/g, ' ').trim());
    const clean = () => document.querySelectorAll('.cdk-overlay-container').forEach((c) => (c.innerHTML = ''));
    afterEach(clean);

    it('is offered to the Admin only, and only on a Not finished row', async () => {
      api.pageAnswer = () => of(notFinished());
      const asAssessor = await open('/results');
      expect(menuButton(asAssessor)).toHaveLength(0);
    });

    it('shows one menu, on the Not finished row, to the Admin', async () => {
      admin.set(true);
      api.pageAnswer = () => of(notFinished());
      const harness = await open('/results');
      expect(menuButton(harness)).toHaveLength(1);
      expect(harness.routeNativeElement!.querySelector('tbody tr:nth-child(1) button[aria-label^="Actions for result"]')).not.toBeNull();
      expect(harness.routeNativeElement!.querySelector('tbody tr:nth-child(2) button[aria-label^="Actions for result"]')).toBeNull();
    });

    it('opens the confirmation before any API call, and Cancel makes none', async () => {
      admin.set(true);
      api.pageAnswer = () => of(notFinished());
      const harness = await open('/results');
      await pick(harness);
      expect(document.body.textContent).toContain('Release as is?');
      expect(api.released).toEqual([]);
      inDialog('Cancel')!.click();
      await settle(harness);
      expect(api.released).toEqual([]);
      expect(toasts.success).not.toHaveBeenCalled();
    });

    it('on confirm calls releaseAsIs once and the row reads Quality Assessed', async () => {
      admin.set(true);
      let after = false;
      api.pageAnswer = () => of(after ? released() : notFinished());
      const harness = await open('/results');
      await pick(harness);
      after = true;
      inDialog('Release as is')!.click();
      await settle(harness);
      expect(api.released).toEqual([{ id: 29, code: 9890 }]);
      expect(statuses(harness)[0]).toContain('Quality Assessed');
      expect(menuButton(harness)).toHaveLength(0);
      expect(toasts.success).toHaveBeenCalledWith('Released as is: the result is now Quality Assessed.');
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(document.activeElement).toBe(harness.routeNativeElement!.querySelector('tbody a'));
    });

    it('keeps the dialog open with the button busy until the call ends', async () => {
      admin.set(true);
      const pending = new Subject<unknown>();
      api.pageAnswer = () => of(notFinished());
      api.releaseAnswer = () => pending;
      const harness = await open('/results');
      await pick(harness);
      inDialog('Release as is')!.click();
      await settle(harness);
      expect(document.querySelector('[role="dialog"]')).not.toBeNull();
      expect(inDialog('Release as is')!.disabled).toBe(true);
      expect(inDialog('Cancel')!.disabled).toBe(true);
      inDialog('Release as is')!.click();
      expect(api.released).toHaveLength(1);
      pending.next({});
      pending.complete();
      await settle(harness);
      expect(document.querySelector('[role="dialog"]')).toBeNull();
    });

    it('keeps every loaded row when the one released sits past the first 100 (the list is read back in pages)', async () => {
      admin.set(true);
      const all = (releasedCode: number | null) =>
        Array.from({ length: 130 }, (_, i) => {
          const code = String(9000 + i);
          return row(code, { status: Number(code) === releasedCode ? 'quality_assessed' : 'not_finished' });
        });
      let releasedCode: number | null = null;
      // A cursor-paged server: `limit` rows from the cursor (the offset), a cursor while rows remain.
      api.pageAnswer = (_id, q) => {
        const rows = all(releasedCode);
        const start = q.cursor ? Number(q.cursor) : 0;
        const end = Math.min(start + (q.limit ?? 25), rows.length);
        return of(page(rows.slice(start, end), { nextCursor: end < rows.length ? String(end) : null }));
      };
      const harness = await open('/results');
      const loadMore = () => [...harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Load more');
      while (loadMore()) {
        loadMore()!.click();
        await settle(harness);
      }
      expect(codes(harness)).toHaveLength(130);
      harness.routeNativeElement!.querySelector<HTMLButtonElement>('button[aria-label="Actions for result 9110"]')!.click();
      await settle(harness);
      document.querySelector<HTMLButtonElement>('[role="menuitem"]')!.click();
      await settle(harness);
      releasedCode = 9110;
      inDialog('Release as is')!.click();
      await settle(harness);
      expect(api.released).toEqual([{ id: 29, code: 9110 }]);
      expect(codes(harness)).toHaveLength(130);
      const releasedRow = [...harness.routeNativeElement!.querySelectorAll('tbody tr')].find((tr) => tr.textContent?.includes('9110'))!;
      expect(releasedRow.textContent).toContain('Quality Assessed');
    });

    it('409 ASSESSMENT_NOT_UNFINISHED: the row is read again and a toast says why', async () => {
      admin.set(true);
      let after = false;
      api.pageAnswer = () => of(after ? released() : notFinished());
      api.releaseAnswer = () => throwError(() => new ApiError({ status: 409, code: 'ASSESSMENT_NOT_UNFINISHED', message: 'raw server text' }));
      const harness = await open('/results');
      await pick(harness);
      after = true;
      const before = api.calls.length;
      inDialog('Release as is')!.click();
      await settle(harness);
      expect(api.released).toHaveLength(1);
      expect(api.calls.length).toBe(before + 1);
      expect(statuses(harness)[0]).toContain('Quality Assessed');
      expect(toasts.error).toHaveBeenCalledWith('This result is no longer "Not finished in round 1". The page now shows it as it is.');
    });
  });

  // changes/round-one-shared-assessment — Tester suite (frontend-unit): what the T-13 author tests leave open.
  describe('FR-9 / FR-10: Release as is — Tester gaps', () => {
    const menuButtons = (harness: RouterTestingHarness) =>
      [...harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('tbody button[aria-label^="Actions for result"]')];
    const inDialog = (name: string) =>
      [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button, [role="alertdialog"] button')].find((b) => b.textContent?.trim() === name);
    const rowText = (harness: RouterTestingHarness, code: string) =>
      [...harness.routeNativeElement!.querySelectorAll('tbody tr')].find((tr) => tr.textContent?.includes(code))?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    afterEach(() => document.querySelectorAll('.cdk-overlay-container').forEach((c) => (c.innerHTML = '')));

    it('FR-10 "Admin releases as is", non-409 refusal: the server message is shown, the list is read again, the row stays Not finished, no success toast', async () => {
      admin.set(true);
      api.pageAnswer = () => of(page([row('9890', { membershipId: 501, round: 1, status: 'not_finished' })]));
      api.releaseAnswer = () => throwError(() => new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'Try again in a moment.' }));
      const harness = await open('/results');
      menuButtons(harness)[0].click();
      await settle(harness);
      document.querySelector<HTMLButtonElement>('[role="menuitem"]')!.click();
      await settle(harness);
      const before = api.calls.length;
      inDialog('Release as is')!.click();
      await settle(harness);
      expect(api.released).toEqual([{ id: 29, code: 9890 }]);
      expect(api.calls.length).toBe(before + 1);
      expect(toasts.error).toHaveBeenCalledWith('Try again in a moment.');
      expect(toasts.success).not.toHaveBeenCalled();
      expect(rowText(harness, '9890')).toContain('Not finished in round 1');
      // The action is still there for a retry.
      expect(menuButtons(harness)).toHaveLength(1);
    });

    it('FR-10 AND IT MUST (carried into round 2): a round-2 Not finished row offers the Admin no action; its round-1 twin does', async () => {
      admin.set(true);
      api.pageAnswer = () => of(page([row('9890', { membershipId: 601, round: 2, status: 'not_finished' }), row('9891', { membershipId: 501, round: 1, status: 'not_finished' })]));
      const harness = await open('/results');
      expect(menuButtons(harness).map((b) => b.getAttribute('aria-label'))).toEqual(['Actions for result 9891']);
    });

    it('FR-9 AND IT MUST: the Admin gets no row action on a row of any other status', async () => {
      admin.set(true);
      const others = QA_STATUSES.filter((s) => s !== 'not_finished');
      api.pageAnswer = () => of(page(others.map((status, i) => row(String(9000 + i), { round: 1, status }))));
      const harness = await open('/results');
      expect(harness.routeNativeElement!.querySelectorAll('tbody tr')).toHaveLength(others.length);
      expect(menuButtons(harness)).toHaveLength(0);
    });

    it('FR-9 AND IT MUST: a non-Admin sees the Not finished rows the server lists, with no action and no Release call', async () => {
      api.pageAnswer = () => of(page([row('9890', { round: 1, status: 'not_finished' }), row('9891', { round: 1, status: 'not_finished' })]));
      const harness = await open('/results');
      expect(rowText(harness, '9890')).toContain('Not finished in round 1');
      expect(menuButtons(harness)).toHaveLength(0);
      expect(text(harness)).not.toContain('Release as is');
      expect(api.released).toEqual([]);
    });
  });

  describe('F-095: filter by assessor (MG, 15-Dec), only when the server offers `assessors`', () => {
    interface Comp { setAssessors(v: readonly string[]): void; clearAll(): void }
    const comp = (harness: RouterTestingHarness) => harness.routeDebugElement!.componentInstance as Comp;
    const ASSESSORS = [{ id: 1060, nickname: 'Assessor MC' }, { id: 8, nickname: null }];
    const withAssessors = () => {
      api.optionsAnswer = () => of({ ...OPTIONS, assessors: ASSESSORS } as WorklistOptions);
    };
    const assessorFilter = (harness: RouterTestingHarness) =>
      harness.routeNativeElement!.querySelector<HTMLButtonElement>('qa-multi-select button[aria-label="Assessor"], qa-multi-select button[aria-label^="Assessor, "]');
    const assessorChip = (harness: RouterTestingHarness) =>
      harness.routeNativeElement!.querySelector<HTMLButtonElement>('button[aria-label="Remove Assessor filter"]');

    it('an older server (no `assessors` in the options): no filter, no chip, nothing sent', async () => {
      const harness = await open('/results');
      expect(assessorFilter(harness)).toBeNull();
      expect('assessedBy' in api.last().query).toBe(false);
    });

    it('empty `assessors`: no filter either', async () => {
      api.optionsAnswer = () => of({ ...OPTIONS, assessors: [] } as WorklistOptions);
      const harness = await open('/results');
      expect(assessorFilter(harness)).toBeNull();
    });

    it('with `assessors` the filter shows; a null nickname reads "Assessor #id"', async () => {
      withAssessors();
      const harness = await open('/results');
      const button = assessorFilter(harness)!;
      expect(button).not.toBeNull();
      button.click();
      await settle(harness);
      const panel = document.querySelector('[role="dialog"], [role="listbox"], [data-multi-panel]') ?? document.body;
      const labels = [...panel.querySelectorAll<HTMLElement>('[role="checkbox"]')].map((o) => o.textContent?.replace(/\s+/g, ' ').trim());
      expect(labels).toEqual(expect.arrayContaining([expect.stringContaining('Assessor MC'), expect.stringContaining('Assessor #8')]));
    });

    it('picking assessors sends `assessedBy` (ids), writes it to the URL with a chip; removing the chip drops both', async () => {
      withAssessors();
      const harness = await open('/results');
      comp(harness).setAssessors(['1060', '8']);
      await settle(harness);
      expect(api.last().query.assessedBy).toEqual([1060, 8]);
      expect(router.url).toContain('assessedBy=1060,8');
      expect(assessorChip(harness)).not.toBeNull();
      assessorChip(harness)!.click();
      await settle(harness);
      expect('assessedBy' in api.last().query).toBe(false);
      expect(router.url).not.toContain('assessedBy=');
    });

    it('`assessedBy` in the URL is read (ids only, once each) and sent on the first request', async () => {
      withAssessors();
      await open('/results?assessedBy=1060,1060,8,abc');
      expect(api.calls[0].query.assessedBy).toEqual([1060, 8]);
    });

    it('a URL assessor the server does not offer (old server) leaves the query and the URL', async () => {
      const harness = await open('/results?assessedBy=1060');
      expect('assessedBy' in api.last().query).toBe(false);
      expect(router.url).not.toContain('assessedBy=');
      expect(assessorChip(harness)).toBeNull();
    });

    it('Clear all drops the assessors too', async () => {
      withAssessors();
      const harness = await open('/results?assessedBy=1060');
      expect(assessorChip(harness)).not.toBeNull();
      comp(harness).clearAll();
      await settle(harness);
      expect('assessedBy' in api.last().query).toBe(false);
      expect(assessorChip(harness)).toBeNull();
    });

    it('H1: a URL with assessedBy against a server that offers no assessors: no assessedBy sent, the screen is ready', async () => {
      const harness = await open('/results?assessedBy=12');
      expect(api.calls.some((c) => 'assessedBy' in c.query)).toBe(false);
      expect(text(harness)).not.toContain('The results could not load.');
      expect(codes(harness)).toEqual(['9890', '9891']);
    });

    it('H1: only the ids the server offers are sent', async () => {
      withAssessors();
      await open('/results?assessedBy=1060,99');
      expect(api.calls[0].query.assessedBy).toEqual([1060]);
      expect(api.calls.some((c) => (c.query.assessedBy ?? []).includes(99))).toBe(false);
    });

    it('H1: a 400 that names assessedBy: "Try again" asks without it, the screen recovers and the filter hides', async () => {
      withAssessors();
      let refuse = false;
      api.pageAnswer = (_id, q) =>
        q.assessedBy && refuse
          ? throwError(() => new ApiError({ status: 400, code: 'VALIDATION_FAILED', message: 'property assessedBy should not exist' }))
          : of(page([row('9890'), row('9891')]));
      const harness = await open('/results');
      refuse = true;
      comp(harness).setAssessors(['1060']);
      await settle(harness);
      expect(text(harness)).toContain('The results could not load.');
      [...harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Try again'))!.click();
      await settle(harness);
      expect('assessedBy' in api.last().query).toBe(false);
      expect(codes(harness)).toEqual(['9890', '9891']);
      expect(assessorFilter(harness)).toBeNull();
    });

    it('the counters are the server\'s, whatever the filter (they do not follow the rows shown)', async () => {
      withAssessors();
      api.pageAnswer = (_id, q) =>
        of(page(q.assessedBy ? [row('9890')] : [row('9890'), row('9891')], { counters: { pending: 5, finished: 3, total: 8 } }));
      const harness = await open('/results');
      const before = text(harness);
      comp(harness).setAssessors(['1060']);
      await settle(harness);
      expect(codes(harness)).toEqual(['9890']);
      const store = (harness.routeDebugElement!.componentInstance as { store: { counters(): unknown } }).store;
      expect(store.counters()).toEqual({ pending: 5, finished: 3, total: 8 });
      expect(before).toBeTruthy();
    });
  });

  describe('Knowledge Product type and MELIA filters, only when the server offers `kpTypes`', () => {
    interface Comp { setKpTypes(v: readonly string[]): void; setMelia(on: boolean): void }
    const comp = (harness: RouterTestingHarness) => harness.routeDebugElement!.componentInstance as Comp;
    const KP_TYPES = [
      { key: 'book', label: 'Book' },
      { key: 'journal_article', label: 'Journal Article' },
    ];
    const withKp = () => (api.optionsAnswer = () => of({ ...OPTIONS, kpTypes: KP_TYPES } as WorklistOptions));
    const typeFilter = (harness: RouterTestingHarness) =>
      harness.routeNativeElement!.querySelector<HTMLButtonElement>('qa-multi-select button[aria-label="KP type"], qa-multi-select button[aria-label^="KP type, "]');
    const meliaSwitch = (harness: RouterTestingHarness) =>
      harness.routeNativeElement!.querySelector<HTMLElement>('[data-testid="melia-filter"] [role="switch"]');
    const chip = (harness: RouterTestingHarness, name: string) =>
      harness.routeNativeElement!.querySelector<HTMLButtonElement>(`button[aria-label="Remove ${name} filter"]`);
    const sentKp = () => api.calls.filter((c) => 'kpType' in c.query || 'melia' in c.query);

    it('an older server (no `kpTypes`): no filters, nothing sent even with the params in the URL', async () => {
      const harness = await open('/results?kpType=book&melia=true');
      expect(typeFilter(harness)).toBeNull();
      expect(meliaSwitch(harness)).toBeNull();
      expect(sentKp()).toHaveLength(0);
      expect(router.url).not.toContain('kpType');
      expect(router.url).not.toContain('melia');
    });

    it('empty `kpTypes`: no type filter, but the MELIA switch shows', async () => {
      api.optionsAnswer = () => of({ ...OPTIONS, kpTypes: [] } as WorklistOptions);
      const harness = await open('/results');
      expect(typeFilter(harness)).toBeNull();
      expect(meliaSwitch(harness)).not.toBeNull();
    });

    it('picking types sends `kpType` as csv, writes it to the URL with a chip; removing the chip drops both', async () => {
      withKp();
      const harness = await open('/results');
      expect(typeFilter(harness)).not.toBeNull();
      comp(harness).setKpTypes(['journal_article', 'book']);
      await settle(harness);
      expect(api.last().query.kpType).toEqual(['journal_article', 'book']);
      expect(router.url).toContain('kpType=journal_article,book');
      expect(chip(harness, 'KP type')!.parentElement!.textContent).toContain('Journal Article, Book');
      chip(harness, 'KP type')!.click();
      await settle(harness);
      expect('kpType' in api.last().query).toBe(false);
      expect(router.url).not.toContain('kpType');
    });

    it('the MELIA switch sends `melia: true` and never `false`', async () => {
      withKp();
      const harness = await open('/results');
      expect(sentKp()).toHaveLength(0);
      meliaSwitch(harness)!.click();
      await settle(harness);
      expect(api.last().query.melia).toBe(true);
      expect(router.url).toContain('melia=true');
      expect(chip(harness, 'MELIA')).not.toBeNull();
      meliaSwitch(harness)!.click();
      await settle(harness);
      expect('melia' in api.last().query).toBe(false);
      expect(router.url).not.toContain('melia');
    });

    it('a shared link waits for the options: only offered keys are sent, the others leave the URL', async () => {
      withKp();
      const harness = await open('/results?kpType=book,ghost&melia=true');
      expect(sentKp().every((c) => (c.query.kpType ?? []).join() === 'book' && c.query.melia === true)).toBe(true);
      expect(api.calls.some((c) => (c.query.kpType ?? []).includes('ghost'))).toBe(false);
      expect(api.calls[0].query.kpType).toEqual(['book']); // the first request already carries only the offered key
      expect(router.url).toContain('kpType=book');
      expect(router.url).not.toContain('ghost');
      expect(typeFilter(harness)).not.toBeNull();
    });

    it.each(['false', '1', 'TRUE'])('`melia=%s` in the URL is ignored, never sent', async (value) => {
      withKp();
      const harness = await open(`/results?melia=${value}`);
      expect(api.calls.some((c) => 'melia' in c.query)).toBe(false);
      expect(meliaSwitch(harness)!.getAttribute('aria-checked')).toBe('false');
    });

    it('a 400 on a query with a KP filter hides both filters and "Try again" asks without them', async () => {
      withKp();
      let refuse = false;
      api.pageAnswer = (_id, q) =>
        refuse && (q.kpType || q.melia)
          ? throwError(() => new ApiError({ status: 400, code: 'VALIDATION_FAILED', message: 'property kpType should not exist' }))
          : of(page([row('9890')]));
      const harness = await open('/results');
      refuse = true;
      meliaSwitch(harness)!.click();
      await settle(harness);
      expect(text(harness)).toContain('The results could not load.');
      [...harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Try again'))!.click();
      await settle(harness);
      expect('melia' in api.last().query).toBe(false);
      expect(codes(harness)).toEqual(['9890']);
      expect(typeFilter(harness)).toBeNull();
      expect(meliaSwitch(harness)).toBeNull();
    });

    it('Clear all drops the KP filters too', async () => {
      withKp();
      const harness = await open('/results?kpType=book&melia=true');
      expect(chip(harness, 'KP type')).not.toBeNull();
      [...harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Clear all'))!.click();
      await settle(harness);
      expect('kpType' in api.last().query || 'melia' in api.last().query).toBe(false);
      expect(chip(harness, 'MELIA')).toBeNull();
    });
  });

  describe('Assessor, KP type and MELIA together (F-095 + QA-16/17)', () => {
    const withBoth = () => {
      api.optionsAnswer = () =>
        of({ ...OPTIONS, assessors: [{ id: 1060, nickname: 'Assessor MC' }], kpTypes: [{ key: 'book', label: 'Book' }] } as WorklistOptions);
    };
    const chip = (harness: RouterTestingHarness, name: string) =>
      harness.routeNativeElement!.querySelector<HTMLButtonElement>(`button[aria-label="Remove ${name} filter"]`);
    const refuse400 = (field: string) =>
      throwError(() => new ApiError({ status: 400, code: 'VALIDATION_FAILED', message: `property ${field} should not exist` }));
    const retry = async (harness: RouterTestingHarness) => {
      await settle(harness);
      [...harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Try again'))!.click();
      await settle(harness);
    };

    it('the three travel together from the URL, show a chip each and Clear all drops all of them', async () => {
      withBoth();
      const harness = await open('/results?assessedBy=1060&kpType=book&melia=true');
      const q = api.calls[0].query;
      expect(q.assessedBy).toEqual([1060]);
      expect(q.kpType).toEqual(['book']);
      expect(q.melia).toBe(true);
      expect(chip(harness, 'Assessor')).not.toBeNull();
      expect(chip(harness, 'KP type')).not.toBeNull();
      expect(chip(harness, 'MELIA')).not.toBeNull();
      [...harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Clear all'))!.click();
      await settle(harness);
      const last = api.last().query;
      expect('assessedBy' in last || 'kpType' in last || 'melia' in last).toBe(false);
      expect(router.url).not.toMatch(/assessedBy|kpType|melia/);
    });

    it('a 400 that only melia causes does not hide the assessor filter', async () => {
      withBoth();
      api.pageAnswer = (_id, q) => (q.melia ? refuse400('melia') : of(page([row('9890')])));
      const harness = await open('/results?assessedBy=1060&melia=true');
      await retry(harness); // 1st 400: both groups were sent, the assessors are dropped as a guess
      await retry(harness); // still 400: the assessors were not the cause, they come back and the KP filters go
      expect(api.last().query.assessedBy).toEqual([1060]);
      expect('melia' in api.last().query).toBe(false);
      expect(chip(harness, 'Assessor')).not.toBeNull();
      expect(chip(harness, 'MELIA')).toBeNull();
    });

    it('a 400 that only assessedBy causes does not hide the KP filters', async () => {
      withBoth();
      api.pageAnswer = (_id, q) => (q.assessedBy ? refuse400('assessedBy') : of(page([row('9890')])));
      const harness = await open('/results?assessedBy=1060&kpType=book');
      await retry(harness);
      expect('assessedBy' in api.last().query).toBe(false);
      expect(api.last().query.kpType).toEqual(['book']);
      expect(chip(harness, 'KP type')).not.toBeNull();
      expect(chip(harness, 'Assessor')).toBeNull();
    });

    it('after a 400 and "Try again", a refused KP filter leaves the chip and the URL', async () => {
      withBoth();
      let refuse = false;
      api.pageAnswer = (_id, q) => (refuse && (q.kpType || q.melia) ? refuse400('kpType') : of(page([row('9890')])));
      const harness = await open('/results?kpType=book');
      expect(chip(harness, 'KP type')).not.toBeNull();
      refuse = true;
      harness.routeNativeElement!.querySelector<HTMLElement>('[data-testid="melia-filter"] [role="switch"]')!.click();
      await retry(harness);
      expect(codes(harness)).toEqual(['9890']);
      expect(chip(harness, 'KP type')).toBeNull();
      expect(chip(harness, 'MELIA')).toBeNull();
      await settle(harness); // the URL write is a router navigation
      expect(router.url).not.toMatch(/kpType|melia/);
    });

    it('a later 400 that is not about the filters (the options call) does not refuse the assessors', async () => {
      withBoth();
      api.optionsAnswer = (id) => (id === 30 ? refuse400('anything') : of({ ...OPTIONS, assessors: [{ id: 1060, nickname: 'Assessor MC' }] } as WorklistOptions));
      const harness = await open('/results?assessedBy=1060');
      expect(chip(harness, 'Assessor')).not.toBeNull();
      (harness.routeDebugElement!.componentInstance as { onTimeline(v: string | null): void }).onTimeline('30');
      await settle(harness);
      expect(text(harness)).toContain('The results could not load.');
      api.optionsAnswer = () => of({ ...OPTIONS, assessors: [{ id: 1060, nickname: 'Assessor MC' }] } as WorklistOptions);
      await retry(harness);
      expect(api.last().query.assessedBy).toEqual([1060]);
      expect(chip(harness, 'Assessor')).not.toBeNull();
    });
  });
  describe('lead-round-two-worklist-counts: filter and default sort (LWC-R-3, LWC-R-4, LWC-NFR-3)', () => {
    const LEAD_COUNTERS = {
      pending: 3,
      finished: 0,
      total: 3,
      roundTwoLead: { validated: 0, escalated: 0, notYetAssessed: 3 },
      leadComments: { disagreedPending: 2, acceptedUnchangedPending: 1, decided: 0, total: 3 },
    };
    const as = (roles: readonly ('ASSESSOR' | 'LEAD_ASSESSOR' | 'ADMIN')[]) => {
      api.timelinesAnswer = () => of({ ...TIMELINES, timelines: [{ ...TIMELINES.timelines[0], roles: [...roles] }, TIMELINES.timelines[1]] });
    };
    const serve = (counters: WorklistPage['counters'] = LEAD_COUNTERS) => {
      api.pageAnswer = () => of(page([row('9890', { round: 2 })], { counters }));
    };

    it('a Lead with round-2 results and no order gets leadPending desc (a second request) and the URL says it', async () => {
      as(['LEAD_ASSESSOR']);
      serve();
      await open('/results');
      expect(api.calls).toHaveLength(2);
      expect('sort' in api.calls[0].query).toBe(false);
      expect(api.last().query.sort).toBe('leadPending');
      expect(api.last().query.dir).toBe('desc');
      expect(router.url).toContain('sort=leadPending:desc');
    });

    it('an Admin gets the same default', async () => {
      as(['ADMIN']);
      serve();
      await open('/results');
      expect(api.last().query).toMatchObject({ sort: 'leadPending', dir: 'desc' });
    });

    it('an Assessor keeps the default order, whatever the server sent', async () => {
      as(['ASSESSOR']);
      serve();
      await open('/results');
      expect(api.calls).toHaveLength(1);
      expect('sort' in api.last().query).toBe(false);
    });

    it('a Lead with an order in the URL keeps it', async () => {
      as(['LEAD_ASSESSOR']);
      serve();
      await open('/results?sort=title:asc');
      expect(api.calls).toHaveLength(1);
      expect(api.last().query).toMatchObject({ sort: 'title', dir: 'asc' });
    });

    it('a Lead who chose an order earlier (the memory) keeps it', async () => {
      as(['LEAD_ASSESSOR']);
      serve();
      const memory = TestBed.inject(ResultsFiltersMemory);
      memory.last = { ...NO_FILTERS, timelineId: 29 };
      memory.sort = { key: 'comments', dir: 'desc' };
      await open('/results');
      expect(api.calls).toHaveLength(1);
      expect(api.last().query).toMatchObject({ sort: 'comments', dir: 'desc' });
    });

    it('a Lead who picked "Default order" keeps it when coming back with no order in the URL', async () => {
      as(['LEAD_ASSESSOR']);
      serve();
      const harness = await open('/results');
      expect(api.last().query.sort).toBe('leadPending');
      harness.routeNativeElement!.querySelector<HTMLButtonElement>('qa-select button[aria-label^="Sort by"]')!.click();
      await settle(harness);
      [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent?.trim() === 'Default order')!.click();
      await settle(harness);
      expect('sort' in api.last().query).toBe(false);
      expect(router.url).not.toContain('sort=');
      const before = api.calls.length;
      // Return by a bare link: the memory (not the URL) is all that is left of the choice.
      await harness.navigateByUrl('/results/9890');
      await settle(harness);
      // No rows kept (nothing loaded when it was left, or another list): only the memory's order remains.
      TestBed.inject(ResultsFiltersMemory).place = null;
      await harness.navigateByUrl('/results');
      await settle(harness);
      expect(api.calls.slice(before).some((c) => c.query.sort === 'leadPending')).toBe(false);
    });

    it('a Lead who never chose an order (memory holds the filters only) still gets the default', async () => {
      as(['LEAD_ASSESSOR']);
      serve();
      const memory = TestBed.inject(ResultsFiltersMemory);
      memory.last = { ...NO_FILTERS, timelineId: 29 };
      expect(memory.sortChosen).toBe(false);
      await open('/results');
      expect(api.last().query.sort).toBe('leadPending');
    });

    it('an older server (no leadComments): no default order for a Lead', async () => {
      as(['LEAD_ASSESSOR']);
      serve({ pending: 3, finished: 0, total: 3, roundTwoLead: { validated: 0, escalated: 0, notYetAssessed: 3 } });
      await open('/results');
      expect(api.calls).toHaveLength(1);
      expect('sort' in api.last().query).toBe(false);
    });

    it('a Lead with no round-2 comment and no round-2 result gets no default order', async () => {
      as(['LEAD_ASSESSOR']);
      serve({ pending: 3, finished: 0, total: 3, roundTwoLead: { validated: 0, escalated: 0, notYetAssessed: 0 }, leadComments: { disagreedPending: 0, acceptedUnchangedPending: 0, decided: 0, total: 0 } });
      await open('/results');
      expect(api.calls).toHaveLength(1);
    });

    it('?leadPending= goes to the server as a list and stays in the URL; junk values are dropped', async () => {
      as(['LEAD_ASSESSOR']);
      serve();
      await open('/results?leadPending=disagreed,none,bogus&sort=code:asc');
      expect(api.last().query.leadPending).toEqual(['disagreed', 'none']);
      expect(router.url).toContain('leadPending=disagreed,none');
    });

    it('no leadPending filter, no param', async () => {
      await open('/results');
      expect('leadPending' in api.last().query).toBe(false);
    });
  });
  describe('lead-round-two-worklist-counts: card, column and filter (LWC-R-5, LWC-R-6, LWC-R-7, LWC-NFR-3)', () => {
    const COUNTERS = {
      pending: 4,
      finished: 0,
      total: 4,
      roundTwoLead: { validated: 0, escalated: 0, notYetAssessed: 4 },
      leadComments: { disagreedPending: 5, acceptedUnchangedPending: 4, decided: 14, total: 23 },
    };
    const LEAD_ROWS = [
      row('10332', { round: 2, leadPending: { disagreed: 2, acceptedUnchanged: 1, acceptedChanged: 0 } }),
      row('10214', { round: 2, leadPending: { disagreed: 0, acceptedUnchanged: 0, acceptedChanged: 0 } }),
      row('10046', { round: 2, leadPending: { disagreed: 0, acceptedUnchanged: 0, acceptedChanged: 3 } }),
      row('9890', { round: 1, leadPending: { disagreed: 0, acceptedUnchanged: 0, acceptedChanged: 0 } }),
    ];
    const as = (roles: readonly string[]) => {
      api.timelinesAnswer = () => of({ ...TIMELINES, timelines: [{ ...TIMELINES.timelines[0], roles: [...roles] }, TIMELINES.timelines[1]] });
    };
    const serve = (counters: WorklistPage['counters'] = COUNTERS, rows: readonly WorklistRow[] = LEAD_ROWS) => {
      api.pageAnswer = () => of(page(rows, { counters }));
    };
    const el = (harness: RouterTestingHarness) => harness.routeNativeElement!;
    const card = (harness: RouterTestingHarness) => el(harness).querySelector('[data-testid="lead-decision-card"]');
    const headers = (harness: RouterTestingHarness) => [...el(harness).querySelectorAll('thead th')].map((th) => th.textContent?.trim());
    const filterButton = (harness: RouterTestingHarness) =>
      el(harness).querySelector<HTMLButtonElement>('qa-multi-select button[aria-label="Needs your decision"], qa-multi-select button[aria-label^="Needs your decision, "]');
    const cells = (harness: RouterTestingHarness) =>
      [...el(harness).querySelectorAll('tbody tr')].map((tr) => tr.querySelector('[data-testid="lead-decision-column"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? null);

    it.each([
      ['a Lead', ['LEAD_ASSESSOR']],
      ['an Admin', ['ADMIN']],
    ])('%s sees the card, the column and the filter', async (_who, roles) => {
      as(roles);
      serve();
      const harness = await open('/results');
      expect(card(harness)).not.toBeNull();
      expect(headers(harness)).toContain('Needs your decision');
      expect(filterButton(harness)).not.toBeNull();
      expect(el(harness).querySelector('[data-testid="lead-pending"]')?.textContent?.trim()).toBe('9');
      expect(el(harness).querySelector('[data-testid="lead-decided"]')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('14 of 23 decided');
    });

    it('the column says what is left on each round-2 row and is empty on a round-1 row', async () => {
      as(['LEAD_ASSESSOR']);
      serve();
      const harness = await open('/results');
      expect(cells(harness)).toEqual(['2 disagreed 1 accepted, unchanged', 'Nothing left', 'Nothing to decide · check the changes', '']);
    });

    it('every row keeps a cell for every header at desktop: the round-1 row has an empty Lead cell, not a missing one (WCAG 1.3.1)', async () => {
      as(['LEAD_ASSESSOR']);
      serve();
      const harness = await open('/results');
      // No stylesheet in the test: a cell shows at 896px+ unless it is `hidden` and nothing at that width reveals it.
      const shownAtDesktop = (td: Element) => !/(^|\s)hidden(\s|$)/.test(td.className) || /@min-\[896px\]:(block|flex)/.test(td.className);
      const rows = [...el(harness).querySelectorAll('tbody tr')];
      expect(rows).toHaveLength(4);
      for (const tr of rows) {
        expect([...tr.children].filter(shownAtDesktop)).toHaveLength(headers(harness).length);
      }
      expect(new Set(rows.map((tr) => tr.children.length)).size).toBe(1);
    });

    it('at 640-895px a row shows as many cells as the header shows columns: the Lead cell is merged into the title cell, not a sixth cell before Status', async () => {
      as(['LEAD_ASSESSOR']);
      serve();
      const harness = await open('/results');
      // No stylesheet in the test: an element shows at a width unless it is `hidden` and nothing up to that width reveals it.
      const shownAt = (node: Element, width: number) =>
        !/(^|\s)hidden(\s|$)/.test(node.className) ||
        [...node.className.matchAll(/@min-\[(\d+)px\]:(?:block|flex|inline)\b/g)].some((m) => Number(m[1]) <= width);
      const shownHeaders = [...el(harness).querySelectorAll('thead th')].filter((th) => shownAt(th, 700));
      expect(shownHeaders.map((th) => th.textContent?.trim())).toEqual(['Code', 'Title', 'Comments', 'Status', 'Actions']);
      const rows = [...el(harness).querySelectorAll('tbody tr')];
      expect(rows).toHaveLength(4);
      for (const tr of rows) {
        expect([...tr.children].filter((td) => shownAt(td, 700))).toHaveLength(shownHeaders.length);
        // and at desktop the count still matches, round 1 included
        expect([...tr.children].filter((td) => shownAt(td, 1248))).toHaveLength(headers(harness).length);
      }
    });

    it('the chips stay on the row at every width: merged under the title below 896px, in the Lead cell from 896px', async () => {
      as(['LEAD_ASSESSOR']);
      serve();
      const harness = await open('/results');
      const rows = [...el(harness).querySelectorAll('tbody tr')];
      const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
      const merged = rows.map((tr) => tr.querySelector('[data-testid="lead-decision-merged"]'));
      expect(merged.map(text)).toEqual(['2 disagreed 1 accepted, unchanged', 'Nothing left', 'Nothing to decide · check the changes', null]);
      for (const node of merged.filter((n) => n !== null)) {
        // inside an always-visible cell (the title cell), visible only below 896px
        expect(node!.closest('td')!.className).not.toMatch(/(^|\s)hidden(\s|$)/);
        expect(node!.className).toContain('@min-[896px]:hidden');
      }
      // the Lead cell carries the same chips from 896px; round 1 has nothing in either place
      expect(rows.map((tr) => text(tr.querySelector('[data-testid="lead-decision-column"]')))).toEqual(['2 disagreed 1 accepted, unchanged', 'Nothing left', 'Nothing to decide · check the changes', '']);
      expect(rows[0].querySelector('[data-testid="lead-decision-column"]')!.className).toMatch(/@min-\[896px\]:block/);
    });

    it.each([
      ['an Assessor', ['ASSESSOR']],
      ['a TPB member', ['TPB']],
      ['a PPU member', ['PPU']],
    ])('%s gets no card, no column and no filter, whatever the server sent', async (_who, roles) => {
      as(roles);
      serve();
      const harness = await open('/results');
      expect(card(harness)).toBeNull();
      expect(headers(harness)).not.toContain('Needs your decision');
      expect(cells(harness).every((c) => c === null)).toBe(true);
      expect(filterButton(harness)).toBeNull();
    });

    it('a Lead on a server without the block (older server) gets nothing and no error', async () => {
      as(['LEAD_ASSESSOR']);
      serve({ pending: 4, finished: 0, total: 4, roundTwoLead: { validated: 0, escalated: 0, notYetAssessed: 4 } }, LEAD_ROWS.map((r) => ({ ...r, leadPending: undefined })));
      const harness = await open('/results');
      expect(card(harness)).toBeNull();
      expect(headers(harness)).not.toContain('Needs your decision');
      expect(filterButton(harness)).toBeNull();
      expect(text(harness)).not.toContain('could not load');
    });

    it('a Lead with no round 2 in the timeline gets no card, no column and no filter', async () => {
      as(['LEAD_ASSESSOR']);
      serve({
        pending: 4,
        finished: 0,
        total: 4,
        roundTwoLead: { validated: 0, escalated: 0, notYetAssessed: 0 },
        leadComments: { disagreedPending: 0, acceptedUnchangedPending: 0, decided: 0, total: 0 },
      });
      const harness = await open('/results');
      expect(card(harness)).toBeNull();
      expect(headers(harness)).not.toContain('Needs your decision');
      expect(filterButton(harness)).toBeNull();
    });

    it('"5 the program disagreed" sets the filter to Program disagreed only and asks the server for it', async () => {
      as(['LEAD_ASSESSOR']);
      serve();
      const harness = await open('/results?leadPending=none&sort=code:asc');
      expect(api.last().query.leadPending).toEqual(['none']);
      el(harness).querySelector<HTMLButtonElement>('[data-testid="lead-link-disagreed"]')!.click();
      await settle(harness);
      expect(api.last().query.leadPending).toEqual(['disagreed']);
      expect(router.url).toContain('leadPending=disagreed');
      expect(router.url).not.toContain('none');
      expect(el(harness).querySelector('button[aria-label="Remove Needs your decision filter"]')).not.toBeNull();
    });

    it('"4 accepted, value unchanged" applies that value only', async () => {
      as(['LEAD_ASSESSOR']);
      serve();
      const harness = await open('/results?sort=code:asc');
      el(harness).querySelector<HTMLButtonElement>('[data-testid="lead-link-accepted-unchanged"]')!.click();
      await settle(harness);
      expect(api.last().query.leadPending).toEqual(['accepted_unchanged']);
    });

    it('with a filter on, the card keeps the unfiltered numbers', async () => {
      as(['LEAD_ASSESSOR']);
      serve();
      const harness = await open('/results?leadPending=none&sort=code:asc');
      expect(el(harness).querySelector('[data-testid="lead-pending"]')?.textContent?.trim()).toBe('9');
    });

    it('a click on the "Needs your decision" header sorts by leadPending, and again flips it', async () => {
      as(['LEAD_ASSESSOR']);
      serve();
      const harness = await open('/results?sort=code:asc');
      const header = () => [...el(harness).querySelectorAll<HTMLButtonElement>('thead th button')].find((b) => b.textContent?.trim() === 'Needs your decision')!;
      header().click();
      await settle(harness);
      expect(api.last().query.sort).toBe('leadPending');
      const first = api.last().query.dir;
      header().click();
      await settle(harness);
      expect(api.last().query.sort).toBe('leadPending');
      expect(api.last().query.dir).not.toBe(first);
    });

    it('the phone sort picker offers the new order too (the header row is hidden under 640px)', async () => {
      as(['LEAD_ASSESSOR']);
      serve();
      const harness = await open('/results?sort=leadPending:desc');
      el(harness).querySelector<HTMLButtonElement>('qa-select button[aria-label^="Sort by"]')!.click();
      await settle(harness);
      const labels = [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent?.trim());
      expect(labels).toContain('Needs your decision (most first)');
      expect(labels).toContain('Needs your decision (fewest first)');
    });

    it('the Result type sort stays reachable at desktop: the picker is shown at every width and sorts by it (the column is folded into the title)', async () => {
      as(['LEAD_ASSESSOR']);
      serve();
      const harness = await open('/results?sort=code:asc');
      // The Result type header is gone in the Lead's layout, so nothing may hide the picker at any width.
      expect(headers(harness)).not.toContain('Result type');
      const bar = el(harness).querySelector('qa-select[label="Sort by"]')!.parentElement!;
      expect(bar.className).not.toMatch(/\bhidden\b/);
      el(harness).querySelector<HTMLButtonElement>('qa-select button[aria-label^="Sort by"]')!.click();
      await settle(harness);
      const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent?.trim() === 'Result type (A–Z)');
      expect(option).toBeDefined();
      option!.click();
      await settle(harness);
      expect(api.last().query).toMatchObject({ sort: 'resultType', dir: 'asc' });
    });

    it('a non-Lead keeps the picker for cards only (the headers carry every sort from 640px)', async () => {
      as(['ASSESSOR']);
      serve();
      const harness = await open('/results');
      expect(el(harness).querySelector('qa-select[label="Sort by"]')!.parentElement!.className).toContain('@min-[640px]:hidden');
      expect(headers(harness)).toContain('Result type');
    });
  });
});
