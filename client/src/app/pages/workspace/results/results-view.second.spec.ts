// @akili-spec changes/round-one-second-assessment
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, of, throwError } from 'rxjs';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { WorklistOptions, WorklistPage, WorklistRow, WorklistTimelines } from '../../../core/api/assessment.models';
import { ApiError } from '../../../core/http/api-envelope';
import { Toasts } from '../../../core/http/toasts';
import { ResultsView } from './results-view';

const row = (code: number, patch: Partial<WorklistRow> = {}): WorklistRow => ({
  membershipId: code,
  resultCode: code,
  title: `Result ${code}`,
  updated: false,
  program: { id: 7, code: 'SP02', name: 'Breeding' },
  resultType: { key: 'innovation_development', label: 'Innovation development' },
  comments: 0,
  answeredBySp: 0,
  assessedBy: null,
  status: 'pending',
  canOpen: true,
  readOnlyReason: null,
  ...patch,
});

const timelines = (roles: ('ADMIN' | 'ASSESSOR')[]): WorklistTimelines => ({
  timelines: [
    {
      id: 29,
      name: 'Main 2026',
      kind: 'official',
      roles,
      step: { position: 1, name: 'Assessment', opensAt: '2026-11-01T09:00', closesAt: '2026-11-30T18:00', state: 'in_progress' },
    },
  ],
  defaultTimelineId: 29,
  timeZone: 'Europe/Rome',
});
const OPTIONS: WorklistOptions = { programs: [], resultTypes: [], statuses: [] };
const A = { id: 5, nickname: 'ana' };
const ROWS = [row(9890, { furtherAssessment: true }), row(9891, { furtherAssessment: true, awaitingSecond: true, firstAssessedBy: A }), row(9892)];

@Component({ template: 'review' })
class ReviewStub {}

describe('ResultsView second assessment (FR-9, FR-7)', () => {
  let roles: ('ADMIN' | 'ASSESSOR')[];
  let releaseSingle: ReturnType<typeof vi.fn<(t: number, c: number) => Observable<unknown>>>;
  /** What the worklist answers now (a refresh after a refusal may no longer list the row). */
  let listed: WorklistRow[];

  const settle = async (h: RouterTestingHarness) => {
    for (let i = 0; i < 6; i++) {
      await Promise.resolve();
      h.detectChanges();
    }
    await h.fixture.whenStable();
    h.detectChanges();
  };
  const open = async () => {
    const harness = await RouterTestingHarness.create('/results');
    await settle(harness);
    return harness;
  };
  const root = (h: RouterTestingHarness) => h.routeNativeElement as HTMLElement;
  const releaseButtons = (h: RouterTestingHarness) => [...root(h).querySelectorAll<HTMLButtonElement>('[data-testid="release-single"]')];

  beforeEach(() => {
    roles = ['ASSESSOR'];
    releaseSingle = vi.fn(() => of({}));
    listed = ROWS;
    const api = {
      timelines: () => of(timelines(roles)),
      worklistOptions: () => of(OPTIONS),
      worklist: (): Observable<WorklistPage> =>
        of({ rows: listed, counters: { pending: 3, finished: 0, total: 3 }, writable: true, noActiveRole: false, nextCursor: null }),
      releaseSingle,
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'results', component: ResultsView },
          { path: 'results/:code', component: ReviewStub },
        ]),
        { provide: AssessmentApi, useValue: api },
        { provide: Toasts, useValue: { success: vi.fn(), error: vi.fn(), info: vi.fn(), bottomOffset: signal(null) } },
      ],
    });
  });

  it('tags a marked result "Further assessment" and a first-ended one only "Awaiting 2nd assessment"', async () => {
    const h = await open();
    // 9891 is marked AND first-ended: "Awaiting 2nd assessment" says both, so "Further assessment" is not repeated.
    const further = root(h).querySelectorAll('[data-testid="tag-further"]');
    expect(further.length).toBe(1);
    expect(further[0].closest('tr')!.textContent).toContain('9890');
    const awaiting = root(h).querySelectorAll('[data-testid="tag-awaiting-second"]');
    expect(awaiting.length).toBe(1);
    expect(awaiting[0]).not.toBeNull();
    expect(awaiting[0].textContent).toContain('Awaiting 2nd assessment');
    expect(awaiting[0].closest('tr')!.querySelector('[data-testid="tag-further"]')).toBeNull();
    expect(root(h).textContent).toContain('ana (first assessment)');
  });

  /*
   * Large text and narrow columns (jsdom has no layout: this pins the reflow contract, the way ui/large-text.spec.ts does).
   * The Status cell never paints over "Answered by SP" (1440 px) nor runs off a 390 px phone at 200 % (195 px).
   */
  describe('the Status cell reflows instead of overflowing', () => {
    const stageCell = (h: RouterTestingHarness) => root(h).querySelector('[data-testid="tag-awaiting-second"]')!.closest('td')!;

    it.each([
      ['Awaiting 2nd assessment', 'tag-awaiting-second'],
      ['Further assessment', 'tag-further'],
    ])('the "%s" tag wraps inside its cell: no single line, never wider than the cell', async (_label, testid) => {
      const h = await open();
      const tag = root(h).querySelector(`[data-testid="${testid}"]`);
      expect(tag).not.toBeNull();
      expect(tag!.classList).toContain('max-w-full');
      expect(tag!.classList).toContain('min-w-0');
      const text = tag!.querySelector('span');
      expect(text).not.toBeNull();
      expect(text!.classList).toContain('whitespace-normal');
      expect(text!.classList).toContain('wrap-anywhere');
      expect(text!.classList).not.toContain('truncate');
    });

    it('the cell itself can shrink to its column (min-w-0) and never clips', async () => {
      const h = await open();
      const td = stageCell(h);
      expect(td.classList).toContain('min-w-0');
      expect(td.classList).toContain('max-w-full');
      expect(td.className).not.toMatch(/\boverflow-(hidden|x-auto|clip)\b/);
    });

    it('the wide table gives the Status column room for the tag and the release link on one line', async () => {
      const h = await open();
      const header = root(h).querySelector('thead tr')!;
      const wide = /@min-\[1100px\]:grid-cols-\[[^\]]*_(\d+)px_32px\]/.exec(header.className);
      expect(wide).not.toBeNull();
      expect(Number(wide![1])).toBeGreaterThanOrEqual(208);
      // Rows and header share the grid, so the column lines up.
      expect(stageCell(h).closest('tr')!.className).toContain(wide![0]);
    });

    it('"Release with one assessment" sits under the tag, aligned like it (right, or left when the cell stacks), never centred', async () => {
      roles = ['ADMIN'];
      const h = await open();
      const button = releaseButtons(h)[0];
      expect(button).toBeTruthy();
      expect(button.classList).toContain('text-right');
      expect(button.classList).toContain('@max-[17.5rem]:text-left');
      // Stacked cell: its text starts on the tags' left edge. Right-aligned: it keeps its padding (no -mr), or the 208 px
      // column would push it to two lines at 1440 px.
      expect(button.classList).toContain('@max-[17.5rem]:-ml-2.5');
      expect(button.classList).not.toContain('-mr-2.5');
      expect(button.classList).not.toContain('text-center');
      expect(button.classList).toContain('max-w-full');
      expect(button.classList).not.toContain('whitespace-nowrap');
    });
  });

  it('offers "Release with one assessment" to an ADMIN on awaiting rows only', async () => {
    roles = ['ADMIN'];
    const h = await open();
    expect(releaseButtons(h).length).toBe(1);
    expect(releaseButtons(h)[0].getAttribute('aria-label')).toContain('9891');
  });

  it('does not offer it to a non-admin', async () => {
    const h = await open();
    expect(releaseButtons(h).length).toBe(0);
  });

  it('asks for confirmation first, and releases only after it', async () => {
    roles = ['ADMIN'];
    const h = await open();
    releaseButtons(h)[0].click();
    await settle(h);
    expect(releaseSingle).not.toHaveBeenCalled();
    const confirm = document.querySelector<HTMLButtonElement>('[data-testid="release-confirm"]');
    expect(confirm).not.toBeNull();
    confirm!.click();
    await settle(h);
    expect(releaseSingle).toHaveBeenCalledWith(29, 9891);
  });

  it('confirms with the danger tone: the release cannot be undone', async () => {
    roles = ['ADMIN'];
    const h = await open();
    releaseButtons(h)[0].click();
    await settle(h);
    const confirm = document.querySelector<HTMLButtonElement>('[data-testid="release-confirm"]');
    expect(confirm).not.toBeNull();
    expect(confirm!.className).toContain('bg-(--danger)');
    expect(confirm!.className).not.toContain('bg-(--primary)');
  });

  it('closes the dialog when the row it was about is no longer listed (the list was read again after a refusal)', async () => {
    roles = ['ADMIN'];
    releaseSingle.mockReturnValue(throwError(() => new ApiError({ code: 'ASSESSMENT_NO_FIRST_END', message: 'raw', status: 409 })));
    const h = await open();
    releaseButtons(h)[0].click();
    await settle(h);
    // The refusal reads the list again, and 9891 has left it.
    listed = ROWS.filter((r) => r.resultCode !== 9891);
    document.querySelector<HTMLButtonElement>('[data-testid="release-confirm"]')!.click();
    await settle(h);
    const page = h.routeDebugElement!.componentInstance as { releaseOpen: () => boolean };
    expect(page.releaseOpen()).toBe(true);
    expect(document.body.textContent).toContain('This result has no first assessment to validate yet');
    // A second press has nothing to release: the dialog closes instead of keeping a dead button.
    const again = document.querySelector<HTMLButtonElement>('[data-testid="release-confirm"]');
    expect(again).not.toBeNull();
    again!.click();
    await settle(h);
    expect(releaseSingle).toHaveBeenCalledTimes(1);
    expect(page.releaseOpen()).toBe(false);
  });

  it('says a refused release in the dialog, by its code', async () => {
    roles = ['ADMIN'];
    releaseSingle.mockReturnValue(throwError(() => new ApiError({ code: 'ASSESSMENT_NO_FIRST_END', message: 'raw', status: 409 })));
    const h = await open();
    releaseButtons(h)[0].click();
    await settle(h);
    document.querySelector<HTMLButtonElement>('[data-testid="release-confirm"]')!.click();
    await settle(h);
    expect(document.body.textContent).toContain('This result has no first assessment to validate yet');
  });
});
