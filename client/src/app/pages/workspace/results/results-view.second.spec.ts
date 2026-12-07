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
    const api = {
      timelines: () => of(timelines(roles)),
      worklistOptions: () => of(OPTIONS),
      worklist: (): Observable<WorklistPage> =>
        of({ rows: ROWS, counters: { pending: 3, finished: 0, total: 3 }, writable: true, noActiveRole: false, nextCursor: null }),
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

  it('tags a marked result "Further assessment" and a first-ended one "Awaiting 2nd assessment"', async () => {
    const h = await open();
    expect(root(h).querySelectorAll('[data-testid="tag-further"]').length).toBe(2);
    const awaiting = root(h).querySelectorAll('[data-testid="tag-awaiting-second"]');
    expect(awaiting.length).toBe(1);
    expect(awaiting[0].textContent).toContain('Awaiting 2nd assessment');
    expect(root(h).textContent).toContain('ana (first assessment)');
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
