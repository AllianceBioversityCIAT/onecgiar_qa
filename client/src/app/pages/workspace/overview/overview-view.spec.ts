import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Params, Router, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { WorklistPage, WorklistQuery, WorklistRow, WorklistTimelines } from '../../../core/api/assessment.models';
import { CyclesApi } from '../../../core/api/cycles-api';
import { Timeline } from '../../../core/api/cycles.models';
import { AuthSession } from '../../../core/auth/auth-session';
import { OVERVIEW_SAMPLE_BLOCKS } from './ov-sample';
import { OverviewView } from './overview-view';
import { allRows, heroCounts, isPendingFor, loadRole, OvRow, OvTimeline, stepProgress, typeRows, whenText } from './overview-live';
import { QaMultiSelect } from '../../../ui';

/**
 * Overview reads the real QA data where an endpoint answers (timelines, statuses, result types, the reviewer's own
 * worklist) and keeps the prototype's figures only in the blocks marked "Sample" (30-nov-2026). Santi's QA run of
 * 27-nov: "Continue reviewing" opened a result of the prototype that does not exist.
 */
const row = (code: number, status: WorklistRow['status'], over: Partial<WorklistRow> = {}): WorklistRow => ({
  membershipId: code,
  resultCode: code,
  title: `Result ${code}`,
  updated: false,
  program: { id: 1, code: 'SP01', name: 'Breeding' },
  resultType: { key: 'policy_change', label: 'Policy change' },
  comments: 0,
  answeredBySp: 0,
  assessedBy: [],
  status,
  canOpen: true,
  readOnlyReason: null,
  ...over,
});

const page = (rows: WorklistRow[], nextCursor: string | null = null): WorklistPage => ({
  rows,
  counters: { pending: 0, finished: 0, total: rows.length },
  writable: true,
  noActiveRole: false,
  nextCursor,
});

const TIMELINE: Timeline = {
  id: 43,
  cycleId: 7,
  name: 'December testing batch',
  kind: 'additional',
  allPrograms: true,
  programIds: [],
  allResultTypes: true,
  resultTypeKeys: [],
  steps: [
    { position: 1, name: 'QA platform open for assessors', audience: 'assessors', round: 1, requiresLoad: true, opensAt: '2026-11-23T14:40', closesAt: '2099-12-02T23:59', state: 'in_progress' },
    { position: 2, name: 'Science programs correct', audience: 'programs', round: 1, requiresLoad: false, opensAt: '2099-12-03T00:00', closesAt: '2099-12-09T23:59', state: 'upcoming' },
  ],
  status: 'live',
  currentStep: 1,
  nextStep: 2,
  readiness: [],
  assignedCount: { ASSESSOR: 1, LEAD_ASSESSOR: 0, TPB: 0, PPU: 0 },
  version: 1,
  timeZone: 'Europe/Rome',
  createdAt: '2026-11-23T13:00:00Z',
};

const ROWS = [row(10159, 'quality_assessed'), row(10151, 'pending', { readOnlyReason: 'step_closed' }), row(10160, 'pending'), row(9039, 'auto_validated')];

const WORKLIST_TIMELINES: WorklistTimelines = {
  timelines: [{ id: 43, name: 'December testing batch', kind: 'additional', roles: ['ASSESSOR'], step: { position: 1, name: 'Assessors', opensAt: '2026-11-23T14:40', closesAt: '2099-12-02T23:59', state: 'in_progress' } }],
  defaultTimelineId: 43,
  timeZone: 'Europe/Rome',
};

describe('OverviewView (real data + Sample blocks)', () => {
  beforeEach(() => {
    // The charts of the page size themselves with ResizeObserver, which jsdom does not have.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        readonly observe = vi.fn();
        readonly unobserve = vi.fn();
        readonly disconnect = vi.fn();
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const ADMIN_AND_ASSESSOR = [{ role: 'ADMIN' }, { role: 'ASSESSOR', resultTypeKey: 'policy_change' }];
  let fixture: ComponentFixture<OverviewView>;
  /** Query params the page opens with, besides `as`. */
  let url: Params = {};
  /** The worklist rows the page reads (ROWS unless a test says otherwise). */
  let rows: readonly WorklistRow[] = ROWS;
  /** The admin's timeline (TIMELINE unless a test says otherwise). */
  let timeline: Timeline = TIMELINE;
  /** The reviewer's timelines (WORKLIST_TIMELINES unless a test says otherwise). */
  let mine: WorklistTimelines = WORKLIST_TIMELINES;
  beforeEach(() => {
    rows = ROWS;
    timeline = TIMELINE;
    mine = WORKLIST_TIMELINES;
  });
  const render = async (as?: string, assignments: readonly object[] = ADMIN_AND_ASSESSOR, failing = false, samples = false): Promise<HTMLElement> => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthSession, useValue: { user: signal({ firstName: 'Ana', assignments }) } },
        {
          provide: CyclesApi,
          useValue: { list: () => (failing ? throwError(() => new Error('Network down')) : of([{ id: 7, status: 'active' }])), timelines: () => of([timeline]) },
        },
        { provide: AssessmentApi, useValue: { worklist: () => of(page([...rows])), timelines: () => of(mine) } },
        ...(samples ? [{ provide: OVERVIEW_SAMPLE_BLOCKS, useValue: true }] : []),
      ],
    });
    if (as || Object.keys(url).length) await TestBed.inject(Router).navigate([], { queryParams: { ...url, ...(as ? { as } : {}) } });
    fixture = TestBed.createComponent(OverviewView);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('shows the real timelines and counts, with no page-wide "sample data" banner', async () => {
    const el = await render();
    expect(el.querySelector('[data-testid="overview-sample-data"]')).toBeNull();
    expect(el.querySelector('qa-ov-timeline-lanes')?.textContent).toContain('December testing batch');
    expect(el.querySelector('qa-ov-timeline-lanes')?.textContent).not.toContain('Annual report 2026');
    // 3 results in QA: the auto-validated KP is not assessed.
    expect(el.querySelector('qa-ov-cycle-hero')?.textContent).toMatch(/3\s*results in QA/);
  });

  describe('"Progress by timeline" wording when no step is open', () => {
    const lane = (el: HTMLElement) => el.querySelector('qa-ov-timeline-lanes button')!;
    const closed = (over: object) => ({ ...TIMELINE.steps[0], state: 'closed' as const, ...over });

    it('says Completed (not "Not started") when every step is closed', async () => {
      timeline = { ...TIMELINE, currentStep: null, nextStep: null, steps: [closed({ closesAt: '2026-11-30T23:59' }), closed({ position: 2, audience: 'programs', closesAt: '2026-12-02T23:59' })] };
      const el = await render();
      const text = lane(el).textContent ?? '';
      expect(text).toContain('Completed');
      expect(text).toContain('Closed 02 Dec');
      expect(text).not.toContain('Not started');
      expect(lane(el).getAttribute('aria-label')).toContain('Completed');
      expect(lane(el).getAttribute('aria-label')).not.toContain('Not started');
    });

    it('says which step comes next, and when it starts, between two steps', async () => {
      timeline = { ...TIMELINE, currentStep: null, steps: [closed({}), { ...TIMELINE.steps[1], opensAt: '2099-12-03T00:00' }] };
      const el = await render();
      const text = lane(el).textContent ?? '';
      expect(text).toContain('Next: Programs correct');
      expect(text).toContain('Starts 03 Dec');
      expect(text).not.toContain('Not started');
      expect(lane(el).getAttribute('aria-label')).toContain('Next: Programs correct');
    });

    describe('a reviewer (non-admin) whose own step is closed', () => {
      const ownClosed = { position: 1, name: 'Assessors', opensAt: '2026-11-23T14:40', closesAt: '2026-11-30T23:59', state: 'closed' as const };
      const full = (states: readonly ('closed' | 'in_progress' | 'upcoming')[]) =>
        states.map((status, i) => ({
          position: i + 1,
          audience: (['assessors', 'programs', 'lead_assessors'] as const)[i],
          name: `Step name ${i + 1}`,
          opensAt: `2099-12-0${i + 1}T00:00`,
          closesAt: `2099-12-0${i + 1}T23:59`,
          status,
        }));
      const as = async (over: object) => {
        mine = { ...WORKLIST_TIMELINES, timelines: [{ ...WORKLIST_TIMELINES.timelines[0], step: ownClosed, ...over }] };
        return lane(await render('assessor'));
      };

      it('with `steps`: names the step that is open, never "Completed" or "Closed"', async () => {
        const b = await as({ steps: full(['closed', 'in_progress', 'upcoming']) });
        expect(b.textContent).toContain('Programs correct step open');
        expect(b.textContent).toContain('Closes ');
        expect(b.textContent).not.toContain('Completed');
        expect(b.textContent).not.toContain('Closed 30 Nov');
        expect(b.getAttribute('aria-label')).not.toContain('ompleted');
      });

      it('with `steps`: between steps says what comes next', async () => {
        const b = await as({ steps: full(['closed', 'upcoming', 'upcoming']) });
        expect(b.textContent).toContain('Next: Programs correct');
        expect(b.textContent).toContain('Starts ');
        expect(b.textContent).not.toContain('Completed');
      });

      it('with `steps`: Completed only when the whole timeline is closed', async () => {
        const b = await as({ steps: full(['closed', 'closed', 'closed']) });
        expect(b.textContent).toContain('Completed');
      });

      it('without `steps` (old back): only says that their step closed, never "Completed"', async () => {
        const b = await as({});
        expect(b.textContent).toContain('Your step closed');
        expect(b.textContent).not.toContain('Completed');
        expect(b.getAttribute('aria-label')).toContain('Your step closed');
      });
    });

    it('keeps "Not started" for a scheduled timeline', async () => {
      timeline = { ...TIMELINE, status: 'scheduled', currentStep: null, steps: TIMELINE.steps.map((s) => ({ ...s, state: 'upcoming' as const })) };
      const el = await render();
      expect(lane(el).textContent).toContain('Not started');
      expect(lane(el).getAttribute('aria-label')).toContain('Not started');
    });
  });

  describe('round-two-sync-guard (RSG-R-4): Round 2 empty while the Lead step is open', () => {
    const lane = (el: HTMLElement) => el.querySelector('qa-ov-timeline-lanes button')!;
    const LEAD_OPEN = { position: 3, name: 'Lead assessors review', audience: 'lead_assessors', round: 2, requiresLoad: false, opensAt: '2026-12-10T00:00', closesAt: '2099-12-14T23:59', state: 'in_progress' } as const;
    const withLead = (over: Partial<Timeline>): Timeline => ({ ...TIMELINE, currentStep: 3, nextStep: null, steps: [LEAD_OPEN], ...over });
    const NOTE = 'Lead assessor step open · nothing in Round 2 yet';

    it('the Admin lane warns, in the warn tone, with no link inside the lane button', async () => {
      timeline = withLead({ roundTwoHasResults: false });
      const el = await render();
      expect(lane(el).textContent).toContain(NOTE);
      expect(lane(el).getAttribute('aria-label')).toContain(NOTE);
      expect(lane(el).querySelector('[data-testid="lane-warn"]')).not.toBeNull();
      expect(lane(el).querySelector('a')).toBeNull();
    });

    it('with the assessors step open too (early move) it names the Lead step and shows the warning under the progress', async () => {
      timeline = withLead({ roundTwoHasResults: false, currentStep: 1, steps: [TIMELINE.steps[0], LEAD_OPEN] });
      const el = await render();
      expect(lane(el).textContent).toContain('done in this step');
      expect(lane(el).querySelector('[data-testid="lane-warn"]')?.textContent).toContain(NOTE);
      expect(lane(el).getAttribute('aria-label')).toContain(NOTE);
      expect(lane(el).textContent).not.toContain('Assessors step open · nothing in Round 2');
    });

    it('with Round 2 holding results the lane keeps its plain note', async () => {
      timeline = withLead({ roundTwoHasResults: true });
      const el = await render();
      expect(lane(el).textContent).toContain('Lead assessor step open');
      expect(lane(el).textContent).not.toContain('nothing in Round 2');
      expect(lane(el).querySelector('[data-testid="lane-warn"]')).toBeNull();
    });

    it('with the field absent (older server) the lane does not warn (RSG-N-3)', async () => {
      timeline = withLead({});
      const el = await render();
      expect(lane(el).textContent).toContain('Lead assessor step open');
      expect(lane(el).textContent).not.toContain('nothing in Round 2');
      expect(lane(el).querySelector('[data-testid="lane-warn"]')).toBeNull();
    });

    it('the same data through a reviewer lane does not warn (fromWorklistTimeline never copies the field)', async () => {
      const step = { position: 3, name: 'Lead assessors', opensAt: '2026-12-10T09:00', closesAt: '2099-12-14T17:30', state: 'in_progress' as const };
      mine = {
        ...WORKLIST_TIMELINES,
        timelines: [{ ...WORKLIST_TIMELINES.timelines[0], roles: ['LEAD_ASSESSOR'], step, roleSteps: [{ role: 'LEAD_ASSESSOR', ...step }], roundTwoHasResults: false }],
      };
      timeline = withLead({ roundTwoHasResults: false });
      const el = await render('lead', [{ role: 'LEAD_ASSESSOR', resultTypeKey: 'policy_change' }]);
      expect(lane(el).textContent).toContain('Lead assessor step open');
      expect(lane(el).textContent).not.toContain('nothing in Round 2');
    });
  });

  it('F-096: the Admin gets the read-only Timeline card with every step and its dates', async () => {
    const el = await render();
    const card = el.querySelector('qa-ov-timeline-dates')!;
    expect(card.textContent).toContain('December testing batch');
    expect(card.querySelectorAll('ol > li')).toHaveLength(2);
    expect(card.querySelector('[aria-current="step"]')?.textContent).toContain('In progress');
    expect(card.textContent).toContain('23 Nov, 14:40');
    expect(card.querySelectorAll('button, a, input')).toHaveLength(0);
    expect(card.textContent).not.toContain('Your step');
  });

  it('F-096: an assessor on a server without `steps` sees their own step marked and the note', async () => {
    const el = await render('assessor');
    const card = el.querySelector('qa-ov-timeline-dates')!;
    expect(card.querySelectorAll('ol > li')).toHaveLength(1);
    expect(card.textContent).toContain('Your step');
    expect(card.textContent).toContain('Only your step’s dates are shown');
  });

  it('F-096: an assessor on a server that sends `steps` sees all five, their own marked', async () => {
    const t = WORKLIST_TIMELINES.timelines[0];
    const steps = [1, 2, 3, 4, 5].map((position) => ({ position, audience: (['assessors', 'programs', 'lead_assessors', 'tpb', 'ppu'] as const)[position - 1], name: `Step name ${position}`, opensAt: `2099-12-0${position}T00:00`, closesAt: `2099-12-0${position}T23:59`, status: 'upcoming' as const }));
    mine = { ...WORKLIST_TIMELINES, timelines: [{ ...t, steps }] };
    const el = await render('assessor');
    const card = el.querySelector('qa-ov-timeline-dates')!;
    expect(card.querySelectorAll('ol > li')).toHaveLength(5);
    expect(card.textContent?.match(/Your step/g)).toHaveLength(1);
    expect(card.textContent).not.toContain('Only your step’s dates are shown');
  });

  it('phones with large text: "Open Cycle" stays beside its title and the filters share one row that scrolls (UX sweep 15-Dec)', async () => {
    const el = await render();
    const header = el.querySelector<HTMLElement>('[data-testid="lanes-header"]')!;
    expect(header.classList.contains('flex-wrap')).toBe(false);
    const link = [...header.querySelectorAll('a')].find((a) => a.textContent?.trim() === 'Open Cycle')!;
    expect(link.classList.contains('flex-none')).toBe(true);
    const filters = el.querySelector<HTMLElement>('[data-testid="overview-filters"]')!;
    expect([...filters.classList]).toEqual(expect.arrayContaining(['max-sm:flex-nowrap', 'max-sm:overflow-x-auto']));
  });

  it('an Admin sees the Not finished in round 1 count in the round-1 block (FR-9)', async () => {
    rows = [row(1, 'pending'), row(2, 'not_finished'), row(3, 'not_finished')];
    const el = await render();
    expect(el.querySelector('qa-ov-cycle-hero')?.textContent).toMatch(/Not finished in round 1\s*2/);
  });

  it('the stage is left out when nothing is not finished', async () => {
    const el = await render();
    expect(el.querySelector('qa-ov-cycle-hero')?.textContent).not.toContain('Not finished in round 1');
  });

  it('hides the blocks without an endpoint: no example figures next to the real ones (1-dic-2026)', async () => {
    const el = await render();
    expect(el.querySelector('[data-testid="overview-sample-block"]')).toBeNull();
    expect(el.querySelector('qa-ov-pace, qa-ov-assessor-load, qa-ov-split, qa-ov-ranked, qa-ov-next-items')).toBeNull();
    for (const real of ['qa-ov-cycle-hero', 'qa-ov-timeline-lanes', 'qa-ov-type-progress']) {
      expect(el.querySelector(real)).not.toBeNull();
    }
    // The result types take the row the load block left.
    expect(el.querySelector('qa-ov-type-progress')?.className).toContain('xl:col-span-12');
  });

  it('a reviewer without real blocks gets no empty grid: their work and the timelines only', async () => {
    const el = await render('ppu', [{ role: 'PPU' }]);
    expect(el.querySelector('[data-testid="overview-sample-block"]')).toBeNull();
    expect(el.querySelector('.xl\\:grid-cols-12')).toBeNull();
  });

  describe('F-086: the TPB\'s decisions come from the worklist it already reads (Santi, 16-dic)', () => {
    const split = (el: HTMLElement) => el.querySelector('qa-ov-split');
    /** The worklist lists the timeline for this role (the Overview loads a role's rows only from its own timelines). */
    const as = (role: 'TPB' | 'PPU') => {
      mine = { ...WORKLIST_TIMELINES, timelines: WORKLIST_TIMELINES.timelines.map((t) => ({ ...t, roles: [role] })) };
    };
    const parts = (el: HTMLElement) =>
      [...(split(el)?.querySelectorAll('li') ?? [])].map((li) => [...li.querySelectorAll('span')].map((x) => x.textContent?.trim()).join(' '));

    it('splits the escalated results into to decide, sent to PPU and quality assessed, with real counts and no Sample tag', async () => {
      as('TPB');
      rows = [row(1, 'pending_tpb_review'), row(2, 'pending_tpb_review'), row(3, 'pending_ppu'), row(4, 'quality_assessed'), row(5, 'auto_validated')];
      const el = await render('tpb', [{ role: 'TPB' }]);
      expect(split(el)).not.toBeNull();
      expect(split(el)?.closest('[data-testid="overview-sample-block"]')).toBeNull();
      expect(split(el)?.className).toContain('xl:col-span-12');
      expect(parts(el)).toEqual(['To decide 50% 2', 'Sent to PPU 25% 1', 'Quality assessed 25% 1']);
    });

    it('uses the same words and counts as the TPB\'s "Your work" rows, so both blocks agree', async () => {
      as('TPB');
      rows = [row(1, 'pending_tpb_review'), row(3, 'pending_ppu'), row(4, 'quality_assessed')];
      const el = await render('tpb', [{ role: 'TPB' }]);
      const work = el.querySelector('qa-ov-your-work')?.textContent?.replace(/\s+/g, ' ') ?? '';
      for (const label of ['To decide', 'Sent to PPU', 'Quality assessed']) expect(work).toContain(label);
      expect(parts(el)).toEqual(['To decide 33% 1', 'Sent to PPU 33% 1', 'Quality assessed 33% 1']);
    });

    it('with one part only (all still to decide), the bar is one color and the other rows read 0', async () => {
      as('TPB');
      rows = [row(1, 'pending_tpb_review'), row(2, 'pending_tpb_review')];
      const el = await render('tpb', [{ role: 'TPB' }]);
      expect(split(el)?.querySelectorAll('[role="img"] > span').length).toBe(1);
      expect(parts(el)).toEqual(['To decide 100% 2', 'Sent to PPU 0% 0', 'Quality assessed 0% 0']);
    });

    it('BUT NOT: no block while the TPB has no escalated result, nor for another reviewing role', async () => {
      as('TPB');
      rows = [row(1, 'pending'), row(2, 'auto_validated')];
      const tpb = await render('tpb', [{ role: 'TPB' }]);
      expect(tpb.querySelector('qa-ov-your-work')).not.toBeNull();
      expect(split(tpb)).toBeNull();
      TestBed.resetTestingModule();
      as('PPU');
      rows = [row(1, 'pending_ppu'), row(2, 'quality_assessed')];
      expect(split(await render('ppu', [{ role: 'PPU' }]))).toBeNull();
    });

  });

  it('when turned on, tags only the blocks without an endpoint as "Sample", with the reason on hover', async () => {
    const el = await render(undefined, ADMIN_AND_ASSESSOR, false, true);
    const samples = [...el.querySelectorAll('[data-testid="overview-sample-block"]')];
    expect(samples.map((s) => s.querySelector('qa-ov-pace, qa-ov-assessor-load')?.tagName.toLowerCase())).toEqual(['qa-ov-pace', 'qa-ov-assessor-load']);
    expect(samples[0].querySelector('[role="note"]')?.getAttribute('aria-label')).toContain('not real QA data');
    for (const real of ['qa-ov-cycle-hero', 'qa-ov-timeline-lanes', 'qa-ov-type-progress']) {
      expect(el.querySelector(real)?.closest('[data-testid="overview-sample-block"]')).toBeNull();
    }
  });

  it('"Continue reviewing" opens a real result the reviewer can write now, in its timeline (Santi, 27-nov)', async () => {
    const el = await render('assessor');
    const action = [...el.querySelectorAll('qa-ov-your-work a')].find((a) => a.textContent?.includes('Continue reviewing'));
    expect(action?.getAttribute('href')).toBe('/results/10160?timeline=43');
    expect(el.querySelector('qa-ov-your-work')?.textContent).toMatch(/2\s*results to assess/);
  });

  it('F-036: "Continue reviewing" opens the round of its row when the server names it', async () => {
    rows = ROWS.map((r) => (r.resultCode === 10160 ? { ...r, round: 1 as const } : r));
    const el = await render('assessor');
    const action = [...el.querySelectorAll('qa-ov-your-work a')].find((a) => a.textContent?.includes('Continue reviewing'));
    expect(action?.getAttribute('href')).toBe('/results/10160?timeline=43&round=1');
  });

  it('says the data could not load and shows no zeros as if they were real', async () => {
    const el = await render(undefined, ADMIN_AND_ASSESSOR, true);
    expect(el.querySelector('qa-state-card')?.textContent).toContain("We couldn't load the QA data");
    expect(el.querySelector('qa-ov-cycle-hero')).toBeNull();
    expect(el.querySelector('qa-ov-timeline-lanes')).toBeNull();
    expect(el.querySelector('qa-ov-type-progress')).toBeNull();
  });

  it('offers "Viewing as" only among the roles the user holds, starting on the first one', async () => {
    const el = await render();
    expect(el.querySelector('qa-select[label="Viewing as"]')).not.toBeNull();
    expect(el.querySelector('qa-ov-cycle-hero')).not.toBeNull(); // admin first
  });

  describe('filters in the URL (UX-06: Back from Results keeps them)', () => {
    afterEach(() => (url = {}));
    const view = () => fixture.componentInstance as unknown as Record<'timeline' | 'programs' | 'types', () => unknown>;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };

    it('opens with the timeline, programs and types the URL carries', async () => {
      url = { timeline: '43', program: '1', type: 'policy_change' };
      await render();
      expect(view().timeline()).toBe('43');
      expect(view().programs()).toEqual(['1']);
      expect(view().types()).toEqual(['policy_change']);
    });

    it('drops values the data does not have (old link, timeline no longer live)', async () => {
      url = { timeline: '999', program: '77,1', type: 'nope' };
      await render();
      expect(view().timeline()).toBe('all');
      expect(view().programs()).toEqual(['1']);
      expect(view().types()).toEqual([]);
    });

    it('a filter picked by hand goes to the URL, keeping "Viewing as"', async () => {
      await render('admin');
      const programs = fixture.debugElement.queryAll(By.directive(QaMultiSelect)).find((d) => d.componentInstance.label() === 'Science program')!;
      programs.componentInstance.value.set(['1']);
      await settle();
      const params = TestBed.inject(Router).parseUrl(TestBed.inject(Router).url).queryParams;
      expect(params).toMatchObject({ as: 'admin', program: '1' });
    });
  });

  it('"With the program" links to Results filtered by both statuses it counts (UX-28)', async () => {
    await render('assessor');
    const row = [...fixture.nativeElement.querySelectorAll('qa-ov-your-work a')].find((a) => (a as HTMLElement).textContent?.includes('With the program')) as HTMLAnchorElement;
    expect(decodeURIComponent(row.getAttribute('href') ?? '')).toContain('status=returned_to_program,clarification_requested');
  });

  describe('"Your work" for an assessor counts a sign-off Assessed result as still pending (design 7.6)', () => {
    const todo = () => (fixture.componentInstance as unknown as { yourWork: () => { count: string; progress: { done: number; of: number } | null } | null }).yourWork();

    it('counts an open assessed row (a sign-off keeps the page writable) and not a read-only one (F-034)', async () => {
      rows = [row(1, 'pending'), row(2, 'assessed'), row(3, 'assessed', { readOnlyReason: 'step_closed' })];
      await render('assessor');
      expect(todo()).toMatchObject({ count: '2', progress: { done: 1, of: 3 } });
    });

    // changes/round-one-shared-assessment — Tester suite: § 7.6 ROLE_PENDING row, `not_finished` "Pending for the Admin only".
    it('§ 7.6 / FR-9 BUT NOT: a Not finished row is not an assessor\'s pending work, even when the server lists it', async () => {
      rows = [row(1, 'pending'), row(2, 'not_finished'), row(3, 'not_finished')];
      await render('assessor');
      expect(todo()).toMatchObject({ count: '1' });
    });

    it('§ 7.6 / FR-9 BUT NOT: an assessor never sees the Admin\'s Not finished count', async () => {
      rows = [row(1, 'pending'), row(2, 'not_finished')];
      const el = await render(undefined, [{ role: 'ASSESSOR', resultTypeKey: 'policy_change' }]);
      expect(el.textContent).not.toContain('Not finished in round 1');
    });
  });

  describe('F-056: progress by round, not by status alone (a round-2 pending waits for the Lead)', () => {
    const LEAD_STEP = { position: 3, name: 'Lead assessors review', audience: 'lead_assessors', round: 2, requiresLoad: false, opensAt: '2099-12-10T00:00', closesAt: '2099-12-14T23:59', state: 'upcoming' } as const;

    it('the Admin reads "N waiting in Round 1" per type, and a round-2 pending sits in Round 2', async () => {
      timeline = { ...TIMELINE, steps: [...TIMELINE.steps, LEAD_STEP] };
      rows = [row(1, 'pending', { round: 1 }), row(2, 'not_finished', { round: 1 }), row(3, 'assessed', { round: 1 }), row(4, 'pending', { round: 2 })];
      const el = await render();
      const types = el.querySelector('qa-ov-type-progress')!;
      expect(types.textContent).toMatch(/2\s*waiting in Round 1/);
      expect(types.textContent).not.toContain('for you');
      expect(types.querySelector('h3')?.textContent?.trim()).toBe('Results by type');
      expect(types.querySelector('[title="In Round 2: 1"]')).not.toBeNull();
      expect(types.querySelector('[title="In Round 1: 3"]')).not.toBeNull();
    });

    it('the hero puts a round-2 pending in "Pending lead assessor review", not in Round 1 Pending', async () => {
      timeline = { ...TIMELINE, steps: [...TIMELINE.steps, LEAD_STEP] };
      rows = [row(1, 'pending', { round: 1 }), row(4, 'pending', { round: 2 }), row(5, 'pending', { round: 2 })];
      const el = await render();
      const hero = el.querySelector('qa-ov-cycle-hero')!.textContent ?? '';
      expect(hero).toMatch(/Pending lead assessor review\s*2/);
      expect(hero).toMatch(/Round 1.*Pending\s*1\s*Assessed/);
    });

    it('an assessor reads their own round-1 pending per type', async () => {
      rows = [row(1, 'pending', { round: 1 }), row(2, 'pending', { round: 1 }), row(3, 'quality_assessed', { round: 1 })];
      const el = await render('assessor');
      const types = el.querySelector('qa-ov-type-progress')!;
      expect(types.textContent).toMatch(/2\s*waiting for you in Round 1/);
      expect(types.querySelector('h3')?.textContent?.trim()).toBe('Your results by type');
      expect(types.querySelector('button[aria-label^="More about"]')).not.toBeNull();
    });

    it('a Lead\'s "Your work" counts each role in its own round (F-036 lists both)', async () => {
      mine = { ...WORKLIST_TIMELINES, timelines: WORKLIST_TIMELINES.timelines.map((t) => ({ ...t, roles: ['ASSESSOR', 'LEAD_ASSESSOR'] })) };
      rows = [row(1, 'pending', { round: 1 }), row(2, 'pending', { round: 2 }), row(3, 'pending', { round: 2 })];
      await render('lead', [{ role: 'LEAD_ASSESSOR', resultTypeKey: 'policy_change' }]);
      const work = () => (fixture.componentInstance as unknown as { yourWork: () => { count: string } | null }).yourWork();
      expect(work()).toMatchObject({ count: '2' });
    });

    // Results has no round filter: a count that holds one round only cannot open a list that holds both.
    const heroLink = (el: HTMLElement, label: string) => el.querySelector(`qa-ov-cycle-hero a[aria-label^="${label}:"]`);
    const workRow = (el: HTMLElement, label: string) =>
      [...el.querySelectorAll('qa-ov-your-work li')].find((li) => li.textContent?.trim().startsWith(label)) ?? null;

    it('the hero\'s Round 1 Pending is not a link while a round-2 pending exists (Results would list both rounds)', async () => {
      timeline = { ...TIMELINE, steps: [...TIMELINE.steps, LEAD_STEP] };
      rows = [row(1, 'pending', { round: 1 }), row(4, 'pending', { round: 2 })];
      const el = await render();
      expect(el.querySelector('qa-ov-cycle-hero')?.textContent).toMatch(/Pending\s*1\s*Assessed/);
      expect(heroLink(el, 'Assessors, Pending')).toBeNull();
      // Statuses only one round holds keep their link.
      expect(heroLink(el, 'Assessors, Assessed')).not.toBeNull();
    });

    it('the hero\'s Round 1 Pending stays a link when every pending is in round 1', async () => {
      rows = [row(1, 'pending', { round: 1 }), row(2, 'pending', { round: 1 })];
      const el = await render();
      expect(decodeURIComponent(heroLink(el, 'Assessors, Pending')?.getAttribute('href') ?? '')).toContain('status=pending');
    });

    it('the Lead step shows at 0 when the timeline has it, and every round-2 pending is counted even without it', async () => {
      timeline = { ...TIMELINE, steps: [...TIMELINE.steps, LEAD_STEP] };
      rows = [row(1, 'pending', { round: 1 })];
      let hero = (await render()).querySelector('qa-ov-cycle-hero')?.textContent ?? '';
      expect(hero).toMatch(/Lead assessor\s*Pending lead assessor review\s*0/);
      TestBed.resetTestingModule();
      // No Lead step in this timeline (TIMELINE): the round-2 pending still adds up in Round 2.
      timeline = TIMELINE;
      rows = [row(1, 'pending', { round: 1 }), row(2, 'pending', { round: 2 }), row(3, 'quality_assessed', { round: 2 })];
      hero = (await render()).querySelector('qa-ov-cycle-hero')?.textContent ?? '';
      expect(hero).toMatch(/3\s*results in QA/);
      expect(hero).toMatch(/Round 1\s*Assessors and science programs\s*1\s*results/);
      expect(hero).toMatch(/Round 2\s*Lead assessors, third-party brokers and PPU\s*1\s*results/);
    });

    it('an older server (no round): every pending is Round 1, a link, and the type rows have no Round 2', async () => {
      timeline = { ...TIMELINE, steps: [...TIMELINE.steps, LEAD_STEP] };
      rows = [row(1, 'pending'), row(2, 'pending'), row(3, 'not_finished')];
      const el = await render();
      expect(el.querySelector('qa-ov-cycle-hero')?.textContent).toMatch(/Pending\s*2\s*Assessed/);
      expect(heroLink(el, 'Assessors, Pending')).not.toBeNull();
      expect(el.querySelector('qa-ov-type-progress [title^="In Round 2"]')).toBeNull();
      expect(el.querySelector('qa-ov-type-progress')?.textContent).toMatch(/3\s*waiting in Round 1/);
    });

    it('a Lead\'s "Your work": a row whose status the other round also holds is not a link; the others are', async () => {
      mine = { ...WORKLIST_TIMELINES, timelines: WORKLIST_TIMELINES.timelines.map((t) => ({ ...t, roles: ['ASSESSOR', 'LEAD_ASSESSOR'] })) };
      rows = [row(1, 'pending', { round: 1 }), row(2, 'pending', { round: 2 }), row(3, 'pending', { round: 2 }), row(5, 'quality_assessed', { round: 2 })];
      const lead = await render('lead', [{ role: 'LEAD_ASSESSOR', resultTypeKey: 'policy_change' }]);
      expect(workRow(lead, 'Pending your review')?.textContent).toMatch(/2/);
      expect(workRow(lead, 'Pending your review')?.querySelector('a')).toBeNull();
      expect(workRow(lead, 'Quality assessed')?.querySelector('a')).not.toBeNull();
      TestBed.resetTestingModule();
      // The same Lead on their Assessor view: Pending counts round 1 only, so it is not a link either.
      const assessor = await render('assessor', [{ role: 'LEAD_ASSESSOR', resultTypeKey: 'policy_change' }]);
      expect(workRow(assessor, 'Pending')?.textContent).toMatch(/1/);
      expect(workRow(assessor, 'Pending')?.querySelector('a')).toBeNull();
    });

    it('a Lead on their Assessor view: "Progress by result type" counts round 1 only, as "Your work" does', async () => {
      mine = { ...WORKLIST_TIMELINES, timelines: WORKLIST_TIMELINES.timelines.map((t) => ({ ...t, roles: ['ASSESSOR', 'LEAD_ASSESSOR'] })) };
      rows = [row(1, 'pending', { round: 1 }), row(2, 'pending', { round: 2 }), row(3, 'pending', { round: 2 })];
      const el = await render('assessor', [{ role: 'LEAD_ASSESSOR', resultTypeKey: 'policy_change' }]);
      const types = el.querySelector('qa-ov-type-progress')!;
      expect(types.querySelector('[title^="In Round 2"]')).toBeNull();
      expect(types.textContent).toMatch(/0\s*of\s*1\s*quality assessed/);
    });

    it('the per-type pending says what it counts (pending or not finished), on hover', async () => {
      rows = [row(1, 'pending', { round: 1 }), row(2, 'not_finished', { round: 1 })];
      const el = await render();
      expect(el.querySelector('qa-ov-type-progress [title*="not finished"]')?.textContent).toMatch(/2\s*waiting in Round 1/);
    });

    it('says "Nothing waiting" at 0 and "1 waiting" at 1, never "0 pending"', async () => {
      rows = [row(1, 'pending', { round: 1 })];
      const one = (await render('assessor')).querySelector('qa-ov-type-progress')!.textContent ?? '';
      expect(one).toMatch(/1\s*waiting for you in Round 1/);
      TestBed.resetTestingModule();
      rows = [row(1, 'quality_assessed', { round: 1 })];
      const none = (await render('assessor')).querySelector('qa-ov-type-progress')!.textContent ?? '';
      expect(none).toContain('Nothing waiting for you in Round 1');
      expect(none).not.toMatch(/0\s*(waiting|pending)/);
    });

    it('"Progress by timeline" is titled "Where each timeline stands"', async () => {
      const el = await render();
      expect(el.querySelector('qa-ov-timeline-lanes h3')?.textContent?.trim()).toBe('Where each timeline stands');
    });
  });

  it('F-036: a Lead assessor works step 1 too: opens on their Assessor Overview and can switch to Lead', async () => {
    const el = await render(undefined, [{ role: 'LEAD_ASSESSOR', resultTypeKey: 'policy_change' }]);
    const view = fixture.componentInstance as unknown as { role: () => string; roleOptions: () => readonly { value: string }[] };
    expect(view.roleOptions().map((o) => o.value)).toEqual(['assessor', 'lead']);
    expect(view.role()).toBe('assessor');
    expect(el.querySelector('qa-select[label="Viewing as"]')).not.toBeNull();
    expect(el.querySelector('qa-ov-your-work')).not.toBeNull();
  });

  it('shows an assessor only their own Overview, with no "Viewing as" and no admin figures (23-nov demo)', async () => {
    const el = await render('admin', [{ role: 'ASSESSOR', resultTypeKey: 'policy_change' }]);
    expect(el.querySelector('qa-select[label="Viewing as"]')).toBeNull();
    expect(el.querySelector('qa-ov-your-work')).not.toBeNull();
    expect(el.querySelector('qa-ov-cycle-hero')).toBeNull();
  });
});

describe('overview-live', () => {
  it('isPendingFor: an open assessed row is pending work for an assessor only, a read-only one for nobody', () => {
    const a = (status: OvRow['status'], open: boolean) => ({ status, open });
    expect(isPendingFor('ASSESSOR', a('assessed', true))).toBe(true);
    expect(isPendingFor('ASSESSOR', a('assessed', false))).toBe(false);
    expect(isPendingFor('ASSESSOR', a('pending', false))).toBe(true);
    expect(isPendingFor('LEAD_ASSESSOR', a('assessed', true))).toBe(false);
    expect(isPendingFor('TPB', a('assessed', true))).toBe(false);
    expect(isPendingFor('PPU', a('assessed', true))).toBe(false);
  });

  it('isPendingFor (§ 7.6, changes/round-one-shared-assessment Tester): not_finished is pending work for no review role, open or not', () => {
    for (const role of ['ASSESSOR', 'LEAD_ASSESSOR', 'TPB', 'PPU'] as const) {
      expect(isPendingFor(role, { status: 'not_finished', open: true })).toBe(false);
      expect(isPendingFor(role, { status: 'not_finished', open: false })).toBe(false);
    }
  });

  const ov = (status: OvRow['status'], type = 'policy_change'): OvRow => ({
    timelineId: 43, code: 1, status, program: { id: 1, code: 'SP01', name: 'x' }, type: { key: type, label: type }, assessedBy: null, open: true,
  });

  it('reads every page of a worklist (cursor) and keeps the rows in order', async () => {
    const calls: WorklistQuery[] = [];
    const api = {
      worklist: (_: number, q: WorklistQuery) => {
        calls.push(q);
        return of(q.cursor ? page([row(2, 'pending')]) : page([row(1, 'pending')], 'next'));
      },
    } as unknown as AssessmentApi;
    let codes: number[] = [];
    allRows(api, 43).subscribe((rows) => (codes = rows.map((r) => r.code)));
    expect(codes).toEqual([1, 2]);
    expect(calls.map((c) => c.cursor ?? null)).toEqual([null, 'next']);
  });

  it('F-036: each role reads its own step of a timeline (a Lead: Assessor step 1, Lead step 3), not the one step in force', async () => {
    const both = {
      timelines: [
        {
          id: 43, name: 'Main', kind: 'official', roles: ['ASSESSOR', 'LEAD_ASSESSOR'],
          step: { position: 1, name: 'Assessors', opensAt: '2026-12-01T09:00', closesAt: '2026-12-05T17:30', state: 'in_progress' },
          roleSteps: [
            { role: 'ASSESSOR', position: 1, name: 'Assessors', opensAt: '2026-12-01T09:00', closesAt: '2026-12-05T17:30', state: 'in_progress' },
            { role: 'LEAD_ASSESSOR', position: 3, name: 'Lead assessors', opensAt: '2026-12-10T09:00', closesAt: '2026-12-14T17:30', state: 'upcoming' },
          ],
        },
      ],
      defaultTimelineId: 43,
      timeZone: 'Europe/Rome',
    } as unknown as WorklistTimelines;
    const api = { timelines: () => of(both), worklist: () => of(page([])) } as unknown as AssessmentApi;
    const stepsOf = (role: 'ASSESSOR' | 'LEAD_ASSESSOR') => {
      let out: OvTimeline['steps'] = [];
      loadRole(api, role).subscribe((d) => (out = d.timelines[0]!.steps));
      return out;
    };
    expect(stepsOf('ASSESSOR')).toEqual([expect.objectContaining({ audience: 'assessors', opensAt: '2026-12-01T09:00', state: 'in_progress' })]);
    expect(stepsOf('LEAD_ASSESSOR')).toEqual([expect.objectContaining({ audience: 'lead_assessors', opensAt: '2026-12-10T09:00', state: 'upcoming' })]);
  });

  it('F-036: an older server without roleSteps keeps reading the one step of the timeline', async () => {
    const old = {
      timelines: [
        {
          id: 44, name: 'Main', kind: 'official', roles: ['ASSESSOR'],
          step: { position: 1, name: 'Assessors', opensAt: '2026-12-01T09:00', closesAt: '2026-12-05T17:30', state: 'in_progress' },
        },
      ],
      defaultTimelineId: 44,
      timeZone: 'Europe/Rome',
    } as unknown as WorklistTimelines;
    const api = { timelines: () => of(old), worklist: () => of(page([])) } as unknown as AssessmentApi;
    let out: OvTimeline['steps'] = [];
    loadRole(api, 'ASSESSOR').subscribe((d) => (out = d.timelines[0]!.steps));
    expect(out).toEqual([expect.objectContaining({ audience: 'assessors', opensAt: '2026-12-01T09:00', state: 'in_progress' })]);
  });

  it('counts the hero by status, leaving auto-validated KPs out of the results in QA', () => {
    const c = heroCounts([ov('pending'), ov('assessed'), ov('returned_to_program'), ov('pending_tpb_review'), ov('quality_assessed'), ov('auto_validated')]);
    expect(c).toMatchObject({ pending: 1, assessed: 1, withProgram: 1, tpbPending: 1, qa: 1, total: 5 });
  });

  it('counts not_finished for the Admin and keeps it in Round 1 by type (FR-9)', () => {
    const rows = [ov('pending'), ov('not_finished'), ov('not_finished', 'other')];
    expect(heroCounts(rows)).toMatchObject({ pending: 1, notFinished: 2, total: 3 });
    expect(typeRows(rows).every((t) => t.r2 === 0)).toBe(true);
  });

  it('short dates keep the year when it is not this year in Rome (UX-22)', () => {
    const next: OvTimeline = {
      id: 1, name: 'Main', kind: 'official', status: 'scheduled', allPrograms: true, programIds: [], allResultTypes: true, resultTypeKeys: [],
      steps: [{ name: 'Assess', audience: 'assessors', round: 1, opensAt: '2027-01-25T00:00', closesAt: '2027-02-05T23:59', state: 'upcoming' }],
    };
    expect(whenText(next, '2026-12-01')).toBe('Starts 25 Jan 2027');
    expect(whenText(next, '2027-01-10')).toBe('Starts 25 Jan');
  });

  it('F-056: typeRows splits by the row\'s round, so a round-2 pending is Round 2', () => {
    expect(typeRows([{ ...ov('pending'), round: 2 }])).toEqual([expect.objectContaining({ r1: 0, r2: 1 })]);
  });

  it('F-056: typeRows counts the round-1 results nobody signed off (pending or not finished, as FR-13)', () => {
    const rows = typeRows([{ ...ov('pending'), round: 1 }, { ...ov('assessed'), round: 1 }, { ...ov('not_finished'), round: 1 }, { ...ov('pending'), round: 2 }]);
    expect(rows).toEqual([expect.objectContaining({ r1: 3, r2: 1, r1Pending: 2, r1PendingText: '2' })]);
  });

  it('F-056: heroCounts keeps a round-2 pending out of Round 1 (Pending lead assessor review)', () => {
    expect(heroCounts([{ ...ov('pending'), round: 1 }, { ...ov('pending'), round: 2 }])).toMatchObject({ pending: 1, leadPending: 1, total: 2 });
  });

  it('F-056: stepProgress of the assessors\' step measures round-1 rows only', () => {
    const t: OvTimeline = {
      id: 43, name: 'Main', kind: 'official', status: 'live', allPrograms: true, programIds: [], allResultTypes: true, resultTypeKeys: [],
      steps: [{ name: 'Assess', audience: 'assessors', round: 1, opensAt: '2026-12-01T00:00', closesAt: '2099-12-05T23:59', state: 'in_progress' }],
    };
    expect(stepProgress(t, [{ ...ov('assessed'), round: 1 }, { ...ov('pending'), round: 1 }, { ...ov('pending'), round: 2 }])).toEqual({ done: 1, of: 2, pct: 50 });
  });

  it('F-056: isPendingFor reads the round when the row has it (a Lead lists both rounds)', () => {
    const p = (round?: 1 | 2): OvRow => ({ ...ov('pending'), ...(round ? { round } : {}) });
    expect(isPendingFor('ASSESSOR', p(2))).toBe(false);
    expect(isPendingFor('ASSESSOR', p(1))).toBe(true);
    expect(isPendingFor('LEAD_ASSESSOR', p(1))).toBe(false);
    expect(isPendingFor('LEAD_ASSESSOR', p(2))).toBe(true);
    // An older server without round: by status, as before.
    expect(isPendingFor('LEAD_ASSESSOR', p())).toBe(true);
  });

  it('splits each result type into Round 1, Round 2 and quality assessed', () => {
    const rows = typeRows([ov('pending'), ov('assessed'), ov('clarification_requested'), ov('pending_ppu'), ov('quality_assessed'), ov('auto_validated')]);
    // F-034: Assessed is still Round 1 (step 2 has not started).
    expect(rows).toEqual([expect.objectContaining({ key: 'policy_change', r1: 3, r2: 1, qa: 1, pct: 20 })]);
  });
});
