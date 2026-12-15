import { ComponentFixture, TestBed } from '@angular/core/testing';
import { WorklistTimeline } from '../../../core/api/assessment.models';
import { fromWorklistTimeline, OvTimeline } from './overview-live';
import { OvTimelineDates, TimelineDatesVm, timelineDatesVm } from './ov-timeline-dates';

const TODAY = '2026-12-15';

const FIVE = [
  { position: 1, audience: 'assessors' as const, name: 'QA platform open for assessors', opensAt: '2026-11-23T14:40', closesAt: '2026-12-02T23:59', status: 'closed' as const },
  { position: 2, audience: 'programs' as const, name: 'Science programs correct', opensAt: '2026-12-03T00:00', closesAt: '2026-12-09T23:59', status: 'closed' as const },
  { position: 3, audience: 'lead_assessors' as const, name: 'Lead assessors review', opensAt: '2026-12-10T00:00', closesAt: '2026-12-20T17:30', status: 'in_progress' as const },
  { position: 4, audience: 'tpb' as const, name: 'Third-party broker', opensAt: '2026-12-21T00:00', closesAt: '2027-01-10T23:59', status: 'upcoming' as const },
  { position: 5, audience: 'ppu' as const, name: 'PPU closes results', opensAt: '2027-01-11T00:00', closesAt: '2027-01-11T23:59', status: 'upcoming' as const },
];

const worklist = (over: Partial<WorklistTimeline> = {}): WorklistTimeline => ({
  id: 43,
  name: 'Full Test with Cami',
  kind: 'additional',
  roles: ['LEAD_ASSESSOR'],
  step: { position: 3, name: 'Lead assessors review', opensAt: '2026-12-10T00:00', closesAt: '2026-12-20T17:30', state: 'in_progress' },
  ...over,
});

const admin: OvTimeline = {
  id: 43,
  name: 'Full Test with Cami',
  kind: 'additional',
  status: 'live',
  allPrograms: true,
  programIds: [],
  allResultTypes: true,
  resultTypeKeys: [],
  steps: FIVE.map((s) => ({
    position: s.position,
    name: s.name,
    audience: s.audience,
    round: s.position <= 2 ? 1 : 2,
    opensAt: s.opensAt,
    closesAt: s.closesAt,
    state: s.status,
  })),
};

describe('timelineDatesVm (F-096)', () => {
  it('Admin: the five steps of the timeline, in order, with state, dates and the current one', () => {
    const [vm] = timelineDatesVm([admin], TODAY);
    expect(vm.steps.map((s) => s.n)).toEqual([1, 2, 3, 4, 5]);
    expect(vm.steps.map((s) => s.stateLabel)).toEqual(['Completed', 'Completed', 'In progress', 'Upcoming', 'Upcoming']);
    expect(vm.steps.map((s) => s.current)).toEqual([false, false, true, false, false]);
    expect(vm.steps[0].from).toBe('23 Nov, 14:40\u00A0–');
    expect(vm.steps[0].to).toBe('02 Dec, 23:59 CET');
    expect(vm.steps.some((s) => s.yours)).toBe(false);
    expect(vm.onlyYourStep).toBe(false);
  });

  it('shows the year only when it is not this year, and the zone change between both ends', () => {
    const [vm] = timelineDatesVm([admin], TODAY);
    expect(vm.steps[3].to).toBe('10 Jan 2027, 23:59 CET');
    const summer: OvTimeline = { ...admin, steps: [{ ...admin.steps[0], opensAt: '2027-03-20T09:00', closesAt: '2027-04-02T17:00' }] };
    expect(timelineDatesVm([summer], '2027-03-01')[0].steps[0].from).toBe('20 Mar, 09:00 CET\u00A0–');
    expect(timelineDatesVm([summer], '2027-03-01')[0].steps[0].to).toBe('02 Apr, 17:00 CEST');
  });

  it('a step that opens and closes the same day reads one time range', () => {
    const [vm] = timelineDatesVm([admin], TODAY);
    expect(vm.steps[4].from).toBe('11 Jan 2027, 00:00\u00A0–');
    expect(vm.steps[4].to).toBe('23:59 CET');
  });

  it('non-Admin with `steps` from the server: all five, the role own step marked', () => {
    const t = fromWorklistTimeline(worklist({ steps: FIVE }), 'LEAD_ASSESSOR');
    const [vm] = timelineDatesVm([t], TODAY);
    expect(vm.steps).toHaveLength(5);
    expect(vm.steps.map((s) => s.yours)).toEqual([false, false, true, false, false]);
    expect(vm.onlyYourStep).toBe(false);
  });

  it('non-Admin: steps arrive in order even if the server sends them shuffled', () => {
    const t = fromWorklistTimeline(worklist({ steps: [FIVE[3], FIVE[0], FIVE[4], FIVE[2], FIVE[1]] }), 'TPB');
    const [vm] = timelineDatesVm([t], TODAY);
    expect(vm.steps.map((s) => s.name)).toEqual(FIVE.map((s) => s.name));
    expect(vm.steps.map((s) => s.yours)).toEqual([false, false, false, true, false]);
  });

  it('non-Admin without `steps` (today): only their step, marked, and the card says so', () => {
    const t = fromWorklistTimeline(worklist(), 'LEAD_ASSESSOR');
    const [vm] = timelineDatesVm([t], TODAY);
    expect(vm.steps).toHaveLength(1);
    expect(vm.steps[0]).toMatchObject({ name: 'Lead assessors review', stateLabel: 'In progress', current: true, yours: true });
    expect(vm.steps[0].n).toBe(3);
    expect(vm.onlyYourStep).toBe(true);
  });

  it('the page keeps its own step list: `steps` is still only the role step (lanes, hero and whenText unchanged)', () => {
    const t = fromWorklistTimeline(worklist({ steps: FIVE }), 'LEAD_ASSESSOR');
    expect(t.steps).toHaveLength(1);
  });

  it('a timeline with no step at all is left out, not drawn empty', () => {
    const t = fromWorklistTimeline(worklist({ step: null }), 'PPU');
    expect(timelineDatesVm([t], TODAY)).toEqual([]);
  });
});

// Review: a timeline can have fewer than five steps (each audience at most once), so the number is the step's `position`.
describe('a timeline of four steps, no Lead assessors (F-096)', () => {
  const FOUR = [FIVE[0], FIVE[1], { ...FIVE[3], position: 3 }, { ...FIVE[4], position: 4 }];
  const ppuWorklist = (over: Partial<WorklistTimeline> = {}) =>
    worklist({ roles: ['PPU'], step: { position: 4, name: 'PPU closes results', opensAt: '2027-01-11T00:00', closesAt: '2027-01-11T23:59', state: 'upcoming' }, ...over });

  it('with `steps`: PPU is Step 4 of 4 and "Your step" lands on it', () => {
    const [vm] = timelineDatesVm([fromWorklistTimeline(ppuWorklist({ steps: FOUR }), 'PPU')], TODAY);
    expect(vm.steps.map((s) => s.n)).toEqual([1, 2, 3, 4]);
    expect(vm.steps.map((s) => s.yours)).toEqual([false, false, false, true]);
  });

  it('without `steps`: the lone PPU step is Step 4, not 5', () => {
    const [vm] = timelineDatesVm([fromWorklistTimeline(ppuWorklist(), 'PPU')], TODAY);
    expect(vm.steps).toHaveLength(1);
    expect(vm.steps[0]).toMatchObject({ n: 4, yours: true });
  });

  it('the Admin view numbers a four-step timeline 1 to 4 by `position`', () => {
    const four: OvTimeline = { ...admin, steps: FOUR.map((s) => ({ position: s.position, name: s.name, audience: s.audience, round: 2, opensAt: s.opensAt, closesAt: s.closesAt, state: s.status })) };
    expect(timelineDatesVm([four], TODAY)[0].steps.map((s) => s.n)).toEqual([1, 2, 3, 4]);
  });
});

describe('OvTimelineDates (F-096)', () => {
  let fixture: ComponentFixture<OvTimelineDates>;
  const render = (data: readonly TimelineDatesVm[]) => {
    TestBed.configureTestingModule({});
    fixture = TestBed.createComponent(OvTimelineDates);
    fixture.componentRef.setInput('data', data);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('is informative: an ordered list per timeline, no buttons, links or inputs', () => {
    const el = render(timelineDatesVm([admin], TODAY));
    expect(el.querySelectorAll('ol')).toHaveLength(1);
    expect(el.querySelectorAll('ol > li')).toHaveLength(5);
    expect(el.querySelectorAll('button, a, input, select')).toHaveLength(0);
    expect(el.textContent).toContain('Full Test with Cami');
  });

  it('marks the current step with aria-current and says each state in words', () => {
    const el = render(timelineDatesVm([admin], TODAY));
    const items = [...el.querySelectorAll('ol > li')];
    expect(items.map((li) => li.getAttribute('aria-current'))).toEqual([null, null, 'step', null, null]);
    expect(items[0].textContent).toContain('Completed');
    expect(items[2].textContent).toContain('In progress');
    expect(items[3].textContent).toContain('Upcoming');
    expect(items[0].textContent).toContain('23 Nov, 14:40');
  });

  it('marks "Your step" only on the user step and notes when only that step is known', () => {
    const only = render(timelineDatesVm([fromWorklistTimeline(worklist(), 'LEAD_ASSESSOR')], TODAY));
    expect(only.textContent).toContain('Your step');
    expect(only.textContent).toContain('Only your step’s dates are shown');
    fixture.destroy();
    TestBed.resetTestingModule();
    const full = render(timelineDatesVm([fromWorklistTimeline(worklist({ steps: FIVE }), 'LEAD_ASSESSOR')], TODAY));
    expect(full.querySelectorAll('ol > li')).toHaveLength(5);
    expect(full.textContent).not.toContain('Only your step’s dates are shown');
    expect(full.textContent?.match(/Your step/g)).toHaveLength(1);
  });

  it('renders nothing when there is no timeline', () => {
    const el = render([]);
    expect(el.querySelector('section')).toBeNull();
  });
});
