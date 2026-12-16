import { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { RouterTestingHarness } from '@angular/router/testing';
import { SP01, SP02, SP_API, meData, setupSpTesting, spErr, spOk, startSpSession, until } from '../../core/sp/sp-testing';
import { SP_ERROR, SpResultRow, SpResults, SpResultsQuery } from '../../core/api/sp.models';
import { ApiError, CLIENT_ERROR } from '../../core/http/api-envelope';
import { QaMultiSelect } from '../../ui';
import { SpContext } from './sp-context';
import { SpCsvDownload } from './sp-csv-download';
import { SpXlsxDownload } from './sp-xlsx-download';
import { spResults, spTimelines } from './sp-fixtures';
import { SpResultsPage } from './sp-results-page';

describe('SpResultsPage', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  let downloads: { resultCode: number; done: () => void }[];
  let programDownloads: { timelineId: number; query: SpResultsQuery; done: () => void; fail: (e: unknown) => void }[];

  const el = () => harness.routeNativeElement as HTMLElement;

  async function settle(): Promise<void> {
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r, 0));
      harness.detectChanges();
    }
  }

  async function open(): Promise<void> {
    harness = await RouterTestingHarness.create();
    void harness.navigateByUrl('/sp');
    (await until(() => http.expectOne((r) => r.url === `${SP_API}/sp/timelines`))).flush(spOk(spTimelines()));
    await settle();
  }

  async function flushResults(timelineId: number, data = spResults()): Promise<void> {
    (await until(() => http.expectOne((r) => r.url === `${SP_API}/sp/timelines/${timelineId}/results`))).flush(spOk(data));
    await settle();
  }

  beforeEach(async () => {
    downloads = [];
    programDownloads = [];
    const fakeCsv = {
      download: (_timelineId: number, resultCode: number) =>
        new Promise<void>((resolve) => {
          downloads.push({ resultCode, done: resolve });
        }),
    };
    const fakeXlsx = {
      download: (timelineId: number, query: SpResultsQuery) =>
        new Promise<void>((resolve, reject) => {
          programDownloads.push({ timelineId, query, done: resolve, fail: reject });
        }),
    };
    http = setupSpTesting(undefined, [{ provide: SpCsvDownload, useValue: fakeCsv }, { provide: SpXlsxDownload, useValue: fakeXlsx }], [{ path: '', component: SpResultsPage }]);
    await startSpSession(http);
    TestBed.inject(SpContext).setMe(meData());
  });
  afterEach(() => http.verify());

  it('the QA status filter lists its options in the order of the ring and its legend, not the order the server sent (UX sweep 15-Dec)', async () => {
    await open();
    // The server sends Returned before Quality Assessed, Auto-validated before Pending.
    await flushResults(
      7,
      spResults({
        options: {
          ...spResults().options,
          statuses: [
            { key: 'returned_to_program', label: 'Returned to program' },
            { key: 'auto_validated', label: 'Auto-validated' },
            { key: 'pending', label: 'Pending' },
            { key: 'quality_assessed', label: 'Quality Assessed' },
          ],
        },
      }),
    );
    const page = harness.routeDebugElement!.componentInstance as { statusOptions(): readonly { label: string }[] };
    expect(page.statusOptions().map((o) => o.label)).toEqual(['Quality Assessed', 'Returned to program', 'Pending', 'Auto-validated']);
  });

  it("while another timeline loads, the old timeline's step and filters are not shown", async () => {
    await open();
    await flushResults(7);
    expect(el().querySelector('[data-testid=sp-step]')?.textContent).toContain('Open for responses');
    expect(el().querySelectorAll('qa-multi-select').length).toBe(2);

    TestBed.inject(SpContext).timelineId.set(8);
    await settle();
    expect(el().querySelector('[data-testid=sp-step]')).toBeNull();
    expect(el().querySelector('[data-testid=sp-step-loading]')).not.toBeNull();
    expect(el().querySelector('[data-testid=sp-filters-loading]')).not.toBeNull();
    expect(el().querySelectorAll('qa-multi-select').length).toBe(0);
    expect(el().querySelector('qa-sp-results-rows-skeleton')).not.toBeNull();

    await flushResults(8, spResults({ step: null }));
    expect(el().querySelector('[data-testid=sp-step-loading]')).toBeNull();
    expect(el().querySelector('[data-testid=sp-step]')).toBeNull();
    expect(el().textContent).toContain('This timeline has no response step for programs.');
    expect(el().querySelectorAll('qa-multi-select').length).toBe(2);
  });

  it('a new filter on the same timeline keeps the step and the filters while it loads', async () => {
    await open();
    await flushResults(7);
    TestBed.inject(SpContext).statuses.set(['quality_assessed']);
    await settle();
    expect(el().querySelector('[data-testid=sp-step]')).not.toBeNull();
    expect(el().querySelector('[data-testid=sp-filters-loading]')).toBeNull();
    await flushResults(7);
  });

  // changes/round-one-shared-assessment — Tester suite: § 7.6 Program (SP) view row; FR-5 AND IT MUST (no assessor names).
  it('FR-9 / § 7.6: a not_finished row reads Pending to the program, never "Not finished in round 1", and no assessor name shows (FR-5)', async () => {
    await open();
    const leaked = { ...spResults().rows[0], resultCode: 126, updated: false, status: 'not_finished', assessedBy: [{ id: 7, nickname: 'zz-assessor-ana' }] } as unknown as SpResultRow;
    await flushResults(7, spResults({ rows: [leaked] }));
    const page = el().textContent?.replace(/\s+/g, ' ') ?? '';
    const badges = [...el().querySelectorAll('tbody qa-badge')].map((b) => b.textContent?.trim());
    expect(badges.length).toBeGreaterThan(0);
    expect(badges.every((b) => b === 'Pending')).toBe(true);
    expect(page).not.toContain('Not finished in round 1');
    expect(page).not.toContain('zz-assessor-ana');
  });

  it('while one row exports, the other rows cannot export', async () => {
    await open();
    await flushResults(7, spResults({ rows: [spResults().rows[0], { ...spResults().rows[0], resultCode: 125, comments: 2 }] }));
    const exportButton = (code: number) => el().querySelector<HTMLButtonElement>(`button[aria-label="Export comments of result ${code}"]`)!;
    expect(exportButton(125).disabled).toBe(false);

    exportButton(123).click();
    await settle();
    expect(downloads.map((d) => d.resultCode)).toEqual([123]);
    expect(exportButton(123).disabled).toBe(true);
    expect(exportButton(125).disabled).toBe(true);

    exportButton(125).click();
    await settle();
    expect(downloads.length).toBe(1);

    downloads[0].done();
    await settle();
    expect(exportButton(123).disabled).toBe(false);
    expect(exportButton(125).disabled).toBe(false);
  });

  // Inside Reporting the frame is 870–1000 px wide on a 1024–1440 px screen: seven one-line columns need 1015 px, so
  // "Export comments" was cut at the right edge (seen on prtest, 2026-11-19). Below `xl` the table is compact.
  describe('the table fits the frame Reporting gives it', () => {
    const table = (): HTMLTableElement => el().querySelector('table')!;
    const header = (label: string): HTMLElement => [...table().querySelectorAll<HTMLElement>('thead th')].find((th) => th.textContent?.trim() === label)!;

    beforeEach(async () => {
      await open();
      await flushResults(7);
    });

    it('no fixed minimum width at any breakpoint; the wrapper still scrolls when a phone is too narrow', () => {
      expect(table().className).not.toMatch(/min-w-\[/);
      expect(table().parentElement?.className).toContain('overflow-x-auto');
    });

    it('below xl the Type column leaves the table and the type goes under the title', () => {
      expect(header('Type').className).toContain('max-xl:hidden');
      const row = table().querySelector('tbody tr')!;
      const cells = row.querySelectorAll('td');
      expect(cells.length).toBe(7);
      expect(cells[2].className).toContain('max-xl:hidden');
      const under = cells[1].querySelector<HTMLElement>('[data-testid="sp-row-type"]')!;
      expect(under.textContent?.trim()).toBe(cells[2].textContent?.trim());
      expect(under.textContent?.trim()).not.toBe('');
      expect(under.className).toContain('xl:hidden');
    });

    it('on phones the Actions column hides, so "Export comments" moves under the status and still exports', async () => {
      expect(header('Actions').className).toContain('max-md:hidden');
      const cells = table().querySelectorAll('tbody tr')[0].querySelectorAll('td');
      const phone = cells[1].querySelector<HTMLButtonElement>('[data-testid="sp-row-export-phone"]')!;
      expect(phone).not.toBeNull();
      expect(phone.parentElement?.className).toContain('md:hidden');
      expect(phone.parentElement?.className).toContain('z-10');
      expect(phone.getAttribute('aria-label')).toBe('Export comments of result 123');
      phone.click();
      await settle();
      expect(downloads.map((d) => d.resultCode)).toEqual([123]);
      downloads[0].done();
      await settle();
    });

    // Seen on the 14-Dec shots (qatest titles like "…allowed 9999…9999"): a word longer than the cell ran over the
    // Type, comments and status columns. The title may break inside a word.
    it('a title with a word longer than its cell breaks inside the word instead of running over the next columns', () => {
      const title = table().querySelector('tbody tr td:nth-child(2) span span')!;
      expect(title.textContent?.trim()).toBe('Improved maize varieties');
      expect(title.className).toContain('wrap-anywhere');
    });

    it('below xl the headers may take two lines; every other column stays', () => {
      for (const label of ['Code', 'Title', 'Assessor comments', 'Answered by SP', 'QA status', 'Actions']) {
        expect(header(label).className).toContain('xl:whitespace-nowrap');
        expect(header(label).className).not.toContain('md:whitespace-nowrap');
        expect(header(label).className).not.toContain('max-xl:hidden');
      }
    });
  });

  // QA-23 (Ángel's list, approved 14-Dec): the program sees at a glance how many results have comments, how many
  // comments there are, and its results by QA status, like the old platform's dashboard.
  describe('QA-23 overview band', () => {
    const band = (): HTMLElement | null => el().querySelector('[data-testid=sp-summary]');
    /** The words a reader sees, one space between elements (textContent glues `<dt>` and `<dd>` together). */
    const text = (node: Element | null): string => {
      if (!node) return '';
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      const words: string[] = [];
      for (let t = walker.nextNode(); t; t = walker.nextNode()) words.push(t.textContent ?? '');
      return words.map((w) => w.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' ');
    };
    const legend = (): string[] => [...(band()?.querySelectorAll('[data-testid=sp-summary-legend] li') ?? [])].map((li) => text(li));
    const resultsCalls = (): TestRequest[] => http.match((r) => r.url === `${SP_API}/sp/timelines/7/results`);

    it('says how many results have comments, how many comments there are and the results by QA status, in text', async () => {
      await open();
      await flushResults(7);
      expect(text(band()!.querySelector('[data-testid=sp-summary-with-comments]'))).toBe('Results with comments 1 of 2 results');
      expect(text(band()!.querySelector('[data-testid=sp-summary-comments]'))).toBe('Comments 3 1 answered');
      expect(legend()).toEqual(['Quality Assessed 1 50%', 'Returned to program 1 50%']);
      // The ring is drawing only: the legend list is what a screen reader reads.
      expect(band()!.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
      expect(band()!.querySelector('[data-testid=sp-summary-legend]')?.getAttribute('aria-label')).toBe('Results by QA status');
    });

    it('while the results load, a skeleton with the shape of the band', async () => {
      await open();
      expect(el().querySelector('qa-sp-results-summary-skeleton qa-loading')).not.toBeNull();
      // A ring with its hole, and the legend's lines as the real one draws them (swatch, name, count, share).
      expect(el().querySelector('[data-testid=sp-summary-skeleton-ring]')?.className).toContain('mask-image');
      const lines = [...el().querySelectorAll('[data-testid=sp-summary-skeleton-legend] > li')];
      expect(lines.length).toBe(4);
      for (const line of lines) expect(line.querySelectorAll('qa-skeleton').length).toBe(4);
      expect(band()).toBeNull();
      await flushResults(7);
      expect(el().querySelector('qa-sp-results-summary-skeleton')).toBeNull();
      expect(band()).not.toBeNull();
    });

    it('a filter does not change the band, and needs no extra request when the whole list is already known', async () => {
      await open();
      await flushResults(7);
      TestBed.inject(SpContext).statuses.set(['quality_assessed']);
      await settle();
      const [filtered, ...others] = resultsCalls();
      expect(others.length).toBe(0);
      expect(filtered.request.params.get('status')).toBe('quality_assessed');
      filtered.flush(spOk(spResults({ rows: [spResults().rows[1]] })));
      await settle();
      expect(el().querySelectorAll('tbody tr').length).toBe(1);
      expect(text(band()!.querySelector('[data-testid=sp-summary-with-comments]'))).toBe('Results with comments 1 of 2 results');
      expect(legend()).toEqual(['Quality Assessed 1 50%', 'Returned to program 1 50%']);
      expect(text(band())).toContain('Filters do not change these numbers.');
    });

    it('back from a result with a filter kept: the band reads every result of the timeline in its own request', async () => {
      TestBed.inject(SpContext).statuses.set(['quality_assessed']);
      await open();
      await settle();
      const calls = resultsCalls();
      expect(calls.length).toBe(2);
      const all = calls.find((c) => !c.request.params.has('status'))!;
      const filtered = calls.find((c) => c.request.params.get('status') === 'quality_assessed')!;
      filtered.flush(spOk(spResults({ rows: [spResults().rows[1]] })));
      all.flush(spOk(spResults()));
      await settle();
      expect(el().querySelectorAll('tbody tr').length).toBe(1);
      expect(text(band()!.querySelector('[data-testid=sp-summary-with-comments]'))).toBe('Results with comments 1 of 2 results');
    });

    it('when that request fails, the band says so and Try again asks again; the list stays', async () => {
      TestBed.inject(SpContext).statuses.set(['quality_assessed']);
      await open();
      await settle();
      resultsCalls().forEach((c) => (c.request.params.has('status') ? c.flush(spOk(spResults({ rows: [spResults().rows[1]] }))) : c.flush(spErr(503, 'SERVICE_UNAVAILABLE', 'The service is not available.'), { status: 503, statusText: 'Unavailable' })));
      await settle();
      expect(el().querySelectorAll('tbody tr').length).toBe(1);
      const failed = el().querySelector('[data-testid=sp-summary-error]')!;
      expect(text(failed)).toContain('We could not load the overview.');
      failed.querySelector<HTMLButtonElement>('button')!.click();
      await settle();
      const retry = resultsCalls();
      expect(retry.length).toBe(1);
      expect(retry[0].request.params.has('status')).toBe(false);
      retry[0].flush(spOk(spResults()));
      await settle();
      expect(band()).not.toBeNull();
    });

    // The official timeline is the same id for every program: the band must not show the previous program's numbers.
    it("an admin's other program shows the skeleton while its results load, never the previous program's numbers", async () => {
      const ctx = TestBed.inject(SpContext);
      ctx.setMe(meData({ isReportingAdmin: true, program: SP01, programs: [SP01, SP02] }));
      await open();
      await flushResults(7);
      expect(text(band()!.querySelector('[data-testid=sp-summary-with-comments]'))).toBe('Results with comments 1 of 2 results');

      ctx.chooseProgram(SP02.id);
      await settle();
      (await until(() => http.expectOne((r) => r.url === `${SP_API}/sp/timelines`))).flush(spOk(spTimelines()));
      await settle();
      expect(band()).toBeNull();
      expect(el().querySelector('qa-sp-results-summary-skeleton')).not.toBeNull();

      await flushResults(7, spResults({ rows: [spResults().rows[1]] }));
      expect(text(band()!.querySelector('[data-testid=sp-summary-with-comments]'))).toBe('Results with comments 0 of 1 result');
    });

    // MG's mail (14-Dec): "so submitters can follow their progress and filter results that need their action".
    describe('a status of the overview filters the table', () => {
      const pick = (label: string): HTMLButtonElement | undefined =>
        [...(band()?.querySelectorAll<HTMLButtonElement>('[data-testid=sp-summary-legend] button') ?? [])].find((b) => text(b).startsWith(label));
      const clearFilters = (): HTMLButtonElement | undefined =>
        [...el().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Clear filters');

      it('a status of the legend filters the table with the status param, shows it pressed, and a second click lets it go; the band keeps counting the timeline', async () => {
        await open();
        await flushResults(7);
        expect(pick('Returned to program')?.type).toBe('button');
        expect(pick('Returned to program')!.getAttribute('aria-pressed')).toBe('false');
        expect(text(band())).toContain('Choose a status to filter the table.');

        pick('Returned to program')!.click();
        await settle();
        expect(TestBed.inject(SpContext).statuses()).toEqual(['returned_to_program']);
        const [filtered, ...others] = resultsCalls();
        expect(others.length).toBe(0);
        expect(filtered.request.params.get('status')).toBe('returned_to_program');
        filtered.flush(spOk(spResults({ rows: [spResults().rows[0]] })));
        await settle();
        expect(el().querySelectorAll('tbody tr').length).toBe(1);
        expect(pick('Returned to program')!.getAttribute('aria-pressed')).toBe('true');
        expect(pick('Quality Assessed')!.getAttribute('aria-pressed')).toBe('false');
        expect(band()!.querySelectorAll('[data-testid=sp-summary-mark]').length).toBe(1);
        expect(legend()).toEqual(['Quality Assessed 1 50%', 'Returned to program 1 50%']);
        expect(text(band()!.querySelector('[data-testid=sp-summary-with-comments]'))).toBe('Results with comments 1 of 2 results');

        pick('Returned to program')!.click();
        await settle();
        const all = resultsCalls();
        expect(all.length).toBe(1);
        expect(all[0].request.params.has('status')).toBe(false);
        all[0].flush(spOk(spResults()));
        await settle();
        expect(TestBed.inject(SpContext).statuses()).toEqual([]);
        expect(pick('Returned to program')!.getAttribute('aria-pressed')).toBe('false');
        expect(band()!.querySelectorAll('[data-testid=sp-summary-mark]').length).toBe(0);
        expect(el().querySelectorAll('tbody tr').length).toBe(2);
      });

      it('another status replaces the one picked, and the same status picked in the QA status filter reads pressed', async () => {
        await open();
        await flushResults(7);
        pick('Returned to program')!.click();
        await settle();
        resultsCalls().forEach((c) => c.flush(spOk(spResults({ rows: [spResults().rows[0]] }))));
        await settle();
        pick('Quality Assessed')!.click();
        await settle();
        expect(TestBed.inject(SpContext).statuses()).toEqual(['quality_assessed']);
        resultsCalls().forEach((c) => c.flush(spOk(spResults({ rows: [spResults().rows[1]] }))));
        await settle();
        expect(pick('Quality Assessed')!.getAttribute('aria-pressed')).toBe('true');
        expect(pick('Returned to program')!.getAttribute('aria-pressed')).toBe('false');

        TestBed.inject(SpContext).statuses.set(['quality_assessed', 'returned_to_program']);
        await settle();
        resultsCalls().forEach((c) => c.flush(spOk(spResults())));
        await settle();
        expect(pick('Quality Assessed')!.getAttribute('aria-pressed')).toBe('true');
        expect(pick('Returned to program')!.getAttribute('aria-pressed')).toBe('true');
        pick('Returned to program')!.click();
        await settle();
        expect(TestBed.inject(SpContext).statuses()).toEqual(['quality_assessed']);
        resultsCalls().forEach((c) => c.flush(spOk(spResults({ rows: [spResults().rows[1]] }))));
        await settle();
      });

      it('Clear filters lets the picked status go', async () => {
        await open();
        await flushResults(7);
        pick('Quality Assessed')!.click();
        await settle();
        resultsCalls().forEach((c) => c.flush(spOk(spResults({ rows: [spResults().rows[1]] }))));
        await settle();
        clearFilters()!.click();
        await settle();
        resultsCalls().forEach((c) => c.flush(spOk(spResults())));
        await settle();
        expect(TestBed.inject(SpContext).statuses()).toEqual([]);
        expect(pick('Quality Assessed')!.getAttribute('aria-pressed')).toBe('false');
      });

      it('a click on a part of the ring does what its legend line does', async () => {
        await open();
        await flushResults(7);
        band()!.querySelector<SVGCircleElement>('circle[data-slice=quality_assessed]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await settle();
        expect(TestBed.inject(SpContext).statuses()).toEqual(['quality_assessed']);
        resultsCalls().forEach((c) => c.flush(spOk(spResults({ rows: [spResults().rows[1]] }))));
        await settle();
        expect(pick('Quality Assessed')!.getAttribute('aria-pressed')).toBe('true');
      });

      it('a status the QA status filter does not offer (Not started) is a plain line, not a button', async () => {
        await open();
        await flushResults(7, spResults({ rows: [...spResults().rows, { ...spResults().rows[1], resultCode: 125, status: null }] }));
        expect(legend()).toContain('Not started 1 33%');
        expect(pick('Not started')).toBeUndefined();
        expect(band()!.querySelector('circle[data-slice=none]')).toBeNull();
      });
    });

    it('no band for a timeline without results', async () => {
      await open();
      await flushResults(7, spResults({ rows: [] }));
      expect(band()).toBeNull();
      expect(el().querySelector('qa-sp-results-summary-skeleton')).toBeNull();
    });
  });

  // QA-24 (Ángel's list, approved 14-Dec): center, submitted by, edited by and "my results". The SP list carries only the
  // centers today; each filter shows only once the server's `options` carries its key, and only then is its param sent
  // (the server refuses an unknown query param with 400).
  // QA-24: one file with every comment of the timeline, for the results the list shows.
  describe('QA-24 export of the program comments', () => {
    const exportAll = () => el().querySelector<HTMLButtonElement>('[data-testid="sp-export-all"]');
    const centers = { centers: [{ key: 'CENTER-02', label: 'CIAT' }, { key: 'CENTER-05', label: 'IITA' }] };
    const withCenters = (): SpResults => ({ ...spResults(), options: { ...spResults().options, ...centers } });
    const picker = (label: string) =>
      harness.routeDebugElement!.queryAll(By.directive(QaMultiSelect)).map((d) => d.componentInstance as QaMultiSelect).find((p) => p.label() === label)!;

    it('shows the button once the list is in; it asks the whole timeline with the filters on screen', async () => {
      await open();
      expect(exportAll()).toBeNull();
      await flushResults(7, withCenters());
      expect(exportAll()?.textContent).toContain('Export all comments');

      picker('Center').value.set(['CENTER-02', 'CENTER-05']);
      await settle();
      (await until(() => http.expectOne((r) => r.url === `${SP_API}/sp/timelines/7/results`))).flush(spOk(withCenters()));
      await settle();

      exportAll()!.click();
      await settle();
      expect(programDownloads.length).toBe(1);
      expect(programDownloads[0].timelineId).toBe(7);
      expect(programDownloads[0].query).toMatchObject({ programId: null, center: ['CENTER-02', 'CENTER-05'] });
    });

    it('a double click downloads once; the button shows the spinner and is disabled until the file is saved', async () => {
      await open();
      await flushResults(7);
      exportAll()!.click();
      exportAll()!.click();
      await settle();
      expect(programDownloads.length).toBe(1);
      expect(exportAll()!.disabled).toBe(true);
      expect(exportAll()!.getAttribute('aria-busy')).toBe('true');

      programDownloads[0].done();
      await settle();
      expect(exportAll()!.disabled).toBe(false);
      expect(el().querySelector('[data-testid="sp-export-all-error"]')).toBeNull();
    });

    it('a failure says "Download failed, try again" (never the server text) and the button works again', async () => {
      await open();
      await flushResults(7);
      exportAll()!.click();
      await settle();
      programDownloads[0].fail(new Error('socket hang up'));
      await settle();
      expect(el().querySelector('[data-testid="sp-export-all-error"]')?.textContent?.trim()).toBe('Download failed, try again');
      expect(el().textContent).not.toContain('socket hang up');
      expect(exportAll()!.disabled).toBe(false);

      exportAll()!.click();
      await settle();
      expect(programDownloads.length).toBe(2);
      expect(el().querySelector('[data-testid="sp-export-all-error"]')).toBeNull();
    });

    // H4: an older back without the comments.xlsx route (the route is on staging and dev now). Nothing in `options` says the route exists
    // (`centers` is left out whenever no result has a lead center), so the button stays and a 404 says so.
    it('a back without the route (plain 404, no SP envelope) says "Export is not available yet", not "try again"', async () => {
      await open();
      await flushResults(7);
      exportAll()!.click();
      await settle();
      programDownloads[0].fail(new ApiError({ status: 404, code: CLIENT_ERROR.UNEXPECTED_RESPONSE, message: 'Something went wrong.' }));
      await settle();
      const text = el().querySelector('[data-testid="sp-export-all-error"]')?.textContent?.trim();
      expect(text).toBe('Export is not available yet');
      expect(el().textContent).not.toContain('try again');
      expect(exportAll()!.disabled).toBe(false);
    });

    it('a 404 with the SP envelope (the route exists, the timeline does not cover the program) is a failed download', async () => {
      await open();
      await flushResults(7);
      exportAll()!.click();
      await settle();
      programDownloads[0].fail(new ApiError({ status: 404, code: SP_ERROR.NOT_FOUND, message: 'We could not find this timeline.' }));
      await settle();
      expect(el().querySelector('[data-testid="sp-export-all-error"]')?.textContent?.trim()).toBe('Download failed, try again');
    });

    it('a list with no results has nothing to export', async () => {
      await open();
      await flushResults(7, spResults({ rows: [] }));
      expect(exportAll()!.disabled).toBe(true);
    });
  });

  describe('QA-24 filters that wait for the server', () => {
    const extraOptions = {
      mine: [
        { key: 'created', label: 'Created by me' },
        { key: 'submitted', label: 'Submitted by me' },
      ],
      centers: [
        { key: 'CIAT', label: 'CIAT' },
        { key: 'IITA', label: 'IITA' },
      ],
      submitters: [{ key: 'u-1', label: 'Ana Ruiz' }],
      editors: [{ key: 'u-2', label: 'Luis Mora' }],
    };
    const withExtras = (over: Partial<SpResults> = {}): SpResults => ({ ...spResults(over), options: { ...spResults().options, ...extraOptions } });
    const pickers = () => harness.routeDebugElement!.queryAll(By.directive(QaMultiSelect)).map((d) => d.componentInstance as QaMultiSelect);
    const picker = (label: string) => pickers().find((p) => p.label() === label)!;
    const call = async (): Promise<TestRequest> => until(() => http.expectOne((r) => r.url === `${SP_API}/sp/timelines/7/results`));

    it('a server whose options carry no centers shows no Center filter and sends no center, even with a kept pick', async () => {
      TestBed.inject(SpContext).extraFilters.set({ centers: ['CENTER-02'] });
      await open();
      const first = await call();
      expect(first.request.params.has('center')).toBe(false);
      first.flush(spOk({ ...spResults(), options: { ...spResults().options, mine: [], submitters: [], editors: [] } }));
      await settle();
      expect(pickers().map((p) => p.label())).not.toContain('Center');
    });

    it("today's server: only QA status and Result type, and a kept pick of a new filter is never sent", async () => {
      TestBed.inject(SpContext).extraFilters.set({ centers: ['CIAT'] });
      await open();
      const first = await call();
      expect(first.request.params.keys().sort()).toEqual([]);
      first.flush(spOk(spResults()));
      await settle();
      expect(pickers().map((p) => p.label())).toEqual(['QA status', 'Result type']);
      expect(el().textContent).not.toContain('Clear filters');
    });

    it('once the server sends the options: My results, Center, Submitted by and Edited by show, and a pick goes as its param', async () => {
      await open();
      await flushResults(7, withExtras());
      expect(pickers().map((p) => p.label())).toEqual(['QA status', 'Result type', 'My results', 'Center', 'Submitted by', 'Edited by']);
      expect(picker('Center').options().map((o) => o.label)).toEqual(['CIAT', 'IITA']);

      picker('Center').value.set(['CIAT', 'IITA']);
      await settle();
      const byCenter = await call();
      expect(byCenter.request.params.get('center')).toBe('CIAT,IITA');
      byCenter.flush(spOk(withExtras({ rows: [spResults().rows[0]] })));
      await settle();

      picker('My results').value.set(['submitted']);
      picker('Submitted by').value.set(['u-1']);
      picker('Edited by').value.set(['u-2']);
      await settle();
      const all = await call();
      expect(all.request.params.get('mine')).toBe('submitted');
      expect(all.request.params.get('submittedBy')).toBe('u-1');
      expect(all.request.params.get('editedBy')).toBe('u-2');
      expect(all.request.params.get('center')).toBe('CIAT,IITA');
      all.flush(spOk(withExtras({ rows: [] })));
      await settle();
      expect(el().textContent).toContain('No results match your filters.');
    });

    it('back from a result: a kept pick goes with the first request, since the server already offered that filter', async () => {
      // What the context holds after the list was seen: the pick and the filters the server offers.
      const ctx = TestBed.inject(SpContext);
      ctx.learnFilters(withExtras().options);
      ctx.extraFilters.set({ centers: ['IITA'] });
      await open();
      await settle();
      const calls = http.match((r) => r.url === `${SP_API}/sp/timelines/7/results`);
      expect(calls.length).toBe(2);
      expect(calls.find((c) => c.request.params.get('center') === 'IITA')).toBeDefined();
      // The other one is the overview's: every result, no filter.
      expect(calls.find((c) => c.request.params.keys().length === 0)).toBeDefined();
      calls.forEach((c) => c.flush(spOk(withExtras())));
      await settle();
      expect(picker('Center').value()).toEqual(['IITA']);
    });

    it('Clear filters clears the new filters too', async () => {
      await open();
      await flushResults(7, withExtras());
      picker('Center').value.set(['CIAT']);
      await settle();
      (await call()).flush(spOk(withExtras()));
      await settle();
      [...el().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Clear filters')!.click();
      await settle();
      const cleared = await call();
      expect(cleared.request.params.has('center')).toBe(false);
      cleared.flush(spOk(withExtras()));
      await settle();
      expect(TestBed.inject(SpContext).extraFilters()).toEqual({});
    });

    it('a server that stops offering a filter: it hides and its pick is no longer sent', async () => {
      await open();
      await flushResults(7, withExtras());
      picker('Center').value.set(['CIAT']);
      await settle();
      (await call()).flush(spOk(spResults()));
      await settle();
      expect(pickers().map((p) => p.label())).toEqual(['QA status', 'Result type']);
      const again = await call();
      expect(again.request.params.has('center')).toBe(false);
      again.flush(spOk(spResults()));
      await settle();
    });

    it('a timeline whose list offers a filter with nothing to pick: the filter hides and a kept pick is not sent', async () => {
      const ctx = TestBed.inject(SpContext);
      ctx.learnFilters(withExtras().options);
      ctx.extraFilters.set({ centers: ['CIAT'] });
      await open();
      await settle();
      http.match((r) => r.url === `${SP_API}/sp/timelines/7/results`).forEach((c) => c.flush(spOk({ ...spResults(), options: { ...spResults().options, centers: [] } })));
      await settle();
      expect(pickers().map((p) => p.label())).toEqual(['QA status', 'Result type']);
      const again = await call();
      expect(again.request.params.has('center')).toBe(false);
      again.flush(spOk({ ...spResults(), options: { ...spResults().options, centers: [] } }));
      await settle();
      expect(el().textContent).not.toContain('No results match your filters.');
    });

    // H6: another timeline offers other centers; a kept pick it does not offer would hide every result.
    const toTimeline8 = () =>
      until(() => {
        const open = http.match((r) => r.url === `${SP_API}/sp/timelines/8/results`);
        if (!open.length) throw new Error('no request for timeline 8 yet');
        return open;
      });

    it('another timeline: the picked centers it does not offer let go when its answer arrives, and are not sent again', async () => {
      await open();
      await flushResults(7, withExtras());
      picker('Center').value.set(['CIAT', 'IITA']);
      await settle();
      (await call()).flush(spOk(withExtras()));
      await settle();

      TestBed.inject(SpContext).timelineId.set(8);
      await settle();
      const other = { ...spResults(), options: { ...spResults().options, centers: [{ key: 'IITA', label: 'IITA' }, { key: 'ILRI', label: 'ILRI' }] } };
      // The pick goes with the first request (the page cannot know yet what timeline 8 offers); the overview asks the whole list.
      const first = await toTimeline8();
      expect(first.map((c) => c.request.params.get('center'))).toContain('CIAT,IITA');
      first.forEach((c) => c.flush(spOk(other)));
      await settle();
      expect(TestBed.inject(SpContext).extraFilters().centers).toEqual(['IITA']);
      const again = await until(() => http.expectOne((r) => r.url === `${SP_API}/sp/timelines/8/results`));
      expect(again.request.params.get('center')).toBe('IITA');
      again.flush(spOk(other));
      await settle();
      expect(picker('Center').value()).toEqual(['IITA']);
    });

    it('another timeline that offers none of the picked centers: the pick is cleared and no "No results" ghost is left', async () => {
      await open();
      await flushResults(7, withExtras());
      picker('Center').value.set(['CIAT']);
      await settle();
      (await call()).flush(spOk(withExtras()));
      await settle();

      TestBed.inject(SpContext).timelineId.set(8);
      await settle();
      const other = { ...spResults(), options: { ...spResults().options, centers: [{ key: 'ILRI', label: 'ILRI' }] } };
      (await toTimeline8()).forEach((c) => c.flush(spOk(c.request.params.has('center') ? { ...other, rows: [] } : other)));
      await settle();
      const again = await until(() => http.expectOne((r) => r.url === `${SP_API}/sp/timelines/8/results`));
      expect(again.request.params.has('center')).toBe(false);
      again.flush(spOk(other));
      await settle();
      expect(TestBed.inject(SpContext).extraFilters().centers).toEqual([]);
      expect(el().textContent).not.toContain('No results match your filters.');
      expect(el().textContent).not.toContain('Clear filters');
    });

    it('another program starts the new filters over', () => {
      const ctx = TestBed.inject(SpContext);
      ctx.extraFilters.set({ centers: ['CIAT'], mine: ['created'] });
      ctx.chooseProgram(102);
      expect(ctx.extraFilters()).toEqual({});
    });
  });
});
