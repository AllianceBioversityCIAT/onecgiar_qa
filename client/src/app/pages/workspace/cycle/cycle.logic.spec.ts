import { TestBed } from '@angular/core/testing';
import { CycleStep, Timeline } from './cycle.mock';
import { isStepInForce, lastWorkingDayBefore, loadTargets, nextOpening, officialRelative, parseDate, stepInForce, stepRound, timelineNow, timelineVM } from './cycle.logic';
import { TimelineSteps } from './timeline-steps';

// 3 Nov 2026, 10:00 in Rome (CET, UTC+1).
const NOW = new Date('2026-11-03T09:00:00Z');

const step = (name: string, start: string, end: string, startTime?: string): CycleStep => ({
  name,
  audience: 'Assessors',
  start,
  end,
  startTime,
  batch: false,
  ran: '',
  state: 'upcoming',
});

const timeline = (status: Timeline['status'], steps: CycleStep[]): Timeline => ({
  id: 'tl-9',
  name: 'Test',
  kind: 'Sub-timeline',
  status,
  results: 0,
  programs: [],
  types: [],
  steps,
  apiId: 9,
  version: 1,
});

/** On hold since 28 Oct: the server sends every step as `upcoming`, even the ones whose days went by. */
const HELD = timeline('Waiting for results', [
  step('Assess', '28 Oct 2026', '30 Oct 2026'),
  step('Programs respond', '31 Oct 2026', '01 Nov 2026'),
  step('Opened this morning', '03 Nov 2026', '04 Nov 2026', '09:30'),
  step('Opens this afternoon', '03 Nov 2026', '05 Nov 2026', '15:00'),
  step('Next week', '10 Nov 2026', '12 Nov 2026'),
]);

describe('cycle.logic', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  describe('timelineVM — a timeline on hold (waiting for results)', () => {
    it('shows "Waiting for results" on every step whose opening minute already went by', () => {
      expect(timelineVM(HELD).steps.map((s) => s.waiting)).toEqual([true, true, true, false, false]);
    });

    it('keeps "Opens today at" for a step that opens later today, and the day count for later steps', () => {
      const [, , , later, nextWeek] = timelineVM(HELD).steps;
      expect([later.state, later.days, later.opensTime]).toEqual(['future', 0, '15:00']);
      expect([nextWeek.state, nextWeek.days]).toEqual(['future', 7]);
    });

    it('never marks a step as waiting when the timeline is not on hold', () => {
      const scheduled = timeline('Scheduled', HELD.steps.slice(3));
      expect(timelineVM(scheduled).steps.map((s) => s.waiting)).toEqual([false, false]);
    });

    it('renders no "Opens today at 00:00" on a step whose days are over', () => {
      const fixture = TestBed.createComponent(TimelineSteps);
      fixture.componentRef.setInput('timeline', timelineVM(HELD));
      fixture.detectChanges();
      const cards = [...(fixture.nativeElement as HTMLElement).querySelectorAll('li')].map((li) => li.textContent ?? '');

      expect(cards[1]).toContain('Waiting for results');
      expect(cards[1]).not.toContain('Opens today');
      expect(cards[3]).toContain('Opens today at 15:00');
    });
  });

  // P2-4104: knowledge products are assessed in step 1 like every other result (P2-3905); no result type "joins" at a later step.
  describe('timelineVM — a later step that loads results', () => {
    const LOADS_AT_STEP_3 = timeline('Live', [
      { ...step('Assess', '28 Oct 2026', '30 Oct 2026'), batch: true },
      step('Programs respond', '31 Oct 2026', '02 Nov 2026'),
      { ...step('Lead assessor', '03 Nov 2026', '05 Nov 2026'), batch: true },
    ]);

    it('says "Starts QA round N" (not "Loads results") and names no result type as joining there', () => {
      const fixture = TestBed.createComponent(TimelineSteps);
      fixture.componentRef.setInput('timeline', timelineVM(LOADS_AT_STEP_3));
      fixture.detectChanges();
      const cards = [...(fixture.nativeElement as HTMLElement).querySelectorAll('li')].map((li) => li.textContent ?? '');

      expect(cards[2]).toContain('Starts QA round 2');
      expect(cards[0]).toContain('Starts QA round 1');
      expect(cards[1]).not.toContain('Starts QA round');
      expect(cards.join(' ')).not.toContain('Loads results');
      expect(cards.join(' ')).not.toMatch(/join here/i);
      expect(cards.join(' ')).not.toMatch(/knowledge product/i);
    });

    it('the same when the timeline is limited to knowledge products', () => {
      const onlyKp: Timeline = { ...LOADS_AT_STEP_3, types: ['Knowledge product'] };
      expect(JSON.stringify(timelineVM(onlyKp).steps)).not.toMatch(/join here/i);
    });
  });

  describe('officialRelative — "Reset to main batch"', () => {
    const official = (startTime: string) =>
      timeline('Live', [step('Assess', '01 Sep 2026', '05 Sep 2026', startTime), step('Programs respond', '07 Sep 2026', '11 Sep 2026')]);

    it('starts tomorrow when step 1 has no day yet and its opening minute already went by today', () => {
      const rows = officialRelative('', official('00:00'));
      expect(rows.map((r) => [r.start, r.end, r.startTime])).toEqual([
        ['04 Nov 2026', '08 Nov 2026', '00:00'],
        ['10 Nov 2026', '14 Nov 2026', '00:00'],
      ]);
    });

    it('starts today when step 1 has no day yet and opens later today', () => {
      expect(officialRelative('', official('14:00'))[0].start).toBe('03 Nov 2026');
    });

    it('a day that does not exist (31 Feb) never rolls into March', () => {
      expect(officialRelative('31 Feb 2026', official('14:00'))[0].start).toBe('03 Nov 2026');
    });

    it('starts on the day the admin typed in step 1', () => {
      expect(officialRelative('20 Nov 2026', official('00:00')).map((r) => r.start)).toEqual(['20 Nov 2026', '26 Nov 2026']);
    });
  });

  describe('loadTargets — timelines that can take a sync now (until the last step closes)', () => {
    const NOW_ROME = '2026-11-03T10:00';
    const withSteps = (id: string, steps: CycleStep[], apiId: number | null = 1): Timeline => ({ ...timeline('Live', steps), id, apiId: apiId ?? undefined });

    it('keeps an open or future timeline and drops one whose last step closed', () => {
      const list = [
        withSteps('open', [{ ...step('Assess', '02 Nov 2026', '05 Nov 2026'), state: 'in_progress' }]),
        withSteps('future', [step('Assess', '10 Nov 2026', '12 Nov 2026')]),
        withSteps('closed', [{ ...step('Assess', '20 Oct 2026', '25 Oct 2026'), state: 'closed' }]),
      ];
      expect(loadTargets(list, NOW_ROME).map((t) => t.id)).toEqual(['open', 'future']);
    });

    it('step 1 closed but a later step still open: the timeline can still sync (contract P-13)', () => {
      const t = withSteps('later', [
        { ...step('Assess', '20 Oct 2026', '25 Oct 2026'), state: 'closed' },
        { ...step('Programs respond', '02 Nov 2026', '05 Nov 2026'), state: 'in_progress' },
        step('Re-assess', '10 Nov 2026', '12 Nov 2026'),
      ]);
      expect(loadTargets([t], NOW_ROME).map((x) => x.id)).toEqual(['later']);
    });

    it('last step closing today: the closing minute itself is still open, the next one is not', () => {
      const today = withSteps('today', [{ ...step('Assess', '01 Nov 2026', '03 Nov 2026'), endTime: '10:30', state: 'in_progress' }]);
      expect(loadTargets([today], NOW_ROME).length).toBe(1);
      expect(loadTargets([today], '2026-11-03T10:30').length).toBe(1);
      expect(loadTargets([today], '2026-11-03T10:31').length).toBe(0);
    });

    it('a timeline the server does not know yet (mock) is never a target', () => {
      expect(loadTargets([withSteps('mock', [step('Assess', '10 Nov 2026', '12 Nov 2026')], null)], NOW_ROME)).toEqual([]);
    });
  });

  describe('stepInForce / stepRound — where a sync started now goes', () => {
    const roundTwo = (): Timeline =>
      timeline('Live', [
        { ...step('Assess', '20 Oct 2026', '25 Oct 2026'), batch: true, round: 1 },
        { ...step('Programs respond', '26 Oct 2026', '30 Oct 2026'), round: 1 },
        { ...step('Re-assess', '02 Nov 2026', '05 Nov 2026'), batch: true, round: 2 },
        { ...step('Final', '10 Nov 2026', '12 Nov 2026'), round: 2 },
      ]);

    it('is the last step whose opening minute went by', () => {
      expect(stepInForce(roundTwo(), '2026-11-03T10:00')).toBe(2);
      expect(stepRound(roundTwo(), 2)).toBe(2);
    });

    it('is step 1 before any step opens', () => {
      expect(stepInForce(roundTwo(), '2026-10-01T10:00')).toBe(0);
    });

    it('a gap after a step closed still belongs to that step', () => {
      expect(stepInForce(roundTwo(), '2026-10-31T12:00')).toBe(1);
      expect(stepRound(roundTwo(), 1)).toBe(1);
    });

    it('isStepInForce: only an existing step (never the "Add step" drawer) that is the one in force', () => {
      expect(isStepInForce(roundTwo(), 2, '2026-11-03T10:00')).toBe(true);
      expect(isStepInForce(roundTwo(), 0, '2026-11-03T10:00')).toBe(false);
      expect(isStepInForce(roundTwo(), 0, '2026-10-01T10:00')).toBe(true);
      expect(isStepInForce(roundTwo(), null, '2026-10-01T10:00')).toBe(false);
    });

    it('without a stored round (mock), counts the "Results enter here" switches', () => {
      const t = roundTwo();
      const mock = { ...t, steps: t.steps.map(({ round: _r, ...p }) => p) };
      expect(mock.steps.map((_, i) => stepRound(mock, i))).toEqual([1, 1, 2, 2]);
    });
  });

  describe('timelineVM — a live timeline shows no sample progress (no progress endpoint yet)', () => {
    const live = (status: Timeline['status'], audience = 'Assessors'): Timeline => ({
      ...timeline(status, [{ ...step('Assess', '02 Nov 2026', '05 Nov 2026'), audience, state: 'in_progress' }]),
      results: 65,
    });

    it('the step in progress says "In progress": no "0 of 65 reviewed" and no "View progress" with sample rows', () => {
      const [s] = timelineVM(live('Live')).steps;
      expect(s.state).toBe('active');
      expect(s.hasProgress).toBe(false);
    });

    it('a correction step in progress does not claim a sync time it does not know', () => {
      const [s] = timelineVM(live('Live', 'Nobody in QA')).steps;
      expect(s.syncText).toBe('');
    });

    it('a closed live timeline does not report "0 of 65 reviewed" for the step that was running', () => {
      const [s] = timelineVM(live('Closed')).steps;
      expect(s.doneText).not.toMatch(/reviewed/);
    });

    it('the sample timelines (no API id) keep their progress', () => {
      const sample: Timeline = { ...live('Live'), apiId: undefined };
      expect(timelineVM(sample).steps[0].hasProgress).toBe(true);
    });
  });

  describe('timelineVM — "Export comments" in the menu (F-061)', () => {
    it('is offered on a timeline of the API: the server exports it', () => {
      const t = timeline('Live', [step('Assess', '10 Nov 2026', '12 Nov 2026')]);
      expect(timelineVM(t).menu.find((m) => m.action === 'export')).toMatchObject({ label: 'Export comments', soon: false });
    });

    it('stays out on a sample timeline (no API id): there is nothing to export', () => {
      const t: Timeline = { ...timeline('Live', [step('Assess', '10 Nov 2026', '12 Nov 2026')]), apiId: undefined };
      expect(timelineVM(t).menu.find((m) => m.action === 'export')?.soon).toBe(true);
    });
  });

  describe('timelineVM — "Load results into QA round N" in the menu', () => {
    it('is offered only when the view says the timeline can load, named after the round in force', () => {
      const t = timeline('Live', [step('Assess', '10 Nov 2026', '12 Nov 2026')]);
      expect(timelineVM(t, true).menu.find((m) => m.action === 'add-results')).toMatchObject({ label: 'Load results into QA round 1', soon: false });
      expect(timelineVM(t, false).menu.some((m) => m.action === 'add-results')).toBe(false);
    });

    it('says round 2 once a round-2 step is in force', () => {
      const t = timeline('Live', [
        { ...step('Assess', '20 Oct 2026', '25 Oct 2026'), batch: true, round: 1, state: 'closed' },
        { ...step('Re-assess', '01 Nov 2026', '05 Nov 2026'), batch: true, round: 2, state: 'in_progress' },
      ]);
      expect(timelineVM(t, true).menu.find((m) => m.action === 'add-results')?.label).toBe('Load results into QA round 2');
    });

    it('on hold, the load leaves the menu and goes to the card button, with the same name', () => {
      const t = timeline('Waiting for results', [step('Assess', '10 Nov 2026', '12 Nov 2026')]);
      const vm = timelineVM(t, true);
      expect(vm.waitingLoad).toBe(true);
      expect(vm.loadLabel).toBe('Load results into QA round 1');
      expect(vm.menu.some((m) => m.action === 'add-results')).toBe(false);
    });
  });

  describe('timelineNow — one line for a collapsed complementary batch', () => {
    it('names the step in progress and when it closes', () => {
      const t = timeline('Live', [
        { ...step('Assess', '20 Oct 2026', '25 Oct 2026'), state: 'closed' },
        { ...step('Programs respond', '01 Nov 2026', '05 Nov 2026'), state: 'in_progress' },
        step('Lead', '06 Nov 2026', '08 Nov 2026'),
      ]);
      expect(timelineNow(timelineVM(t))).toEqual({ step: 'Step 2 of 3 · Programs respond', state: 'In progress', tone: 'active', when: 'closes 05 Nov, 23:59 CET' });
    });

    it('says "Waiting for results" on a timeline on hold, at step 1', () => {
      expect(timelineNow(timelineVM(HELD))).toMatchObject({ step: 'Step 1 of 5 · Assess', state: 'Waiting for results', tone: 'waiting', when: '' });
    });

    it('counts the days to the first step when nothing opened yet', () => {
      const t = timeline('Scheduled', [step('Assess', '10 Nov 2026', '12 Nov 2026'), step('Programs respond', '13 Nov 2026', '14 Nov 2026')]);
      expect(timelineNow(timelineVM(t))).toMatchObject({ step: 'Step 1 of 2 · Assess', state: 'Opens in 7 days', tone: 'future' });
    });

    it('says "Opens today at" when the first step opens later today', () => {
      const t = timeline('Scheduled', [step('Assess', '03 Nov 2026', '05 Nov 2026', '15:00')]);
      expect(timelineNow(timelineVM(t)).state).toBe('Opens today at 15:00');
    });

    it('says every step is completed on a closed timeline whose steps all ran', () => {
      const t = timeline('Closed', [
        { ...step('Assess', '01 Oct 2026', '05 Oct 2026'), state: 'closed' },
        { ...step('Lead', '06 Oct 2026', '08 Oct 2026'), state: 'closed' },
      ]);
      expect(timelineNow(timelineVM(t))).toEqual({ step: 'All 2 steps completed', state: 'Completed', tone: 'done', when: '' });
    });

    it('closed early ("Close timeline"): counts the steps that ran, never "All completed" over steps that say "Not opened"', () => {
      const t = timeline('Closed', [
        { ...step('Assess', '20 Oct 2026', '25 Oct 2026'), state: 'closed' },
        { ...step('Programs respond', '26 Oct 2026', '02 Nov 2026'), state: 'closed' },
        step('Lead', '10 Nov 2026', '12 Nov 2026'),
      ]);
      const vm = timelineVM(t);
      expect(vm.steps.map((s) => s.doneText)).toEqual(['', '', 'Not opened']);
      expect(timelineNow(vm)).toEqual({ step: '2 of 3 steps ran', state: 'Closed early', tone: 'done', when: '' });
    });
  });

  describe('timelineVM — what needs the admin (nobody assigned, results to load)', () => {
    const live = (assigned: Timeline['assigned'], audienceKey: CycleStep['audienceKey'] = 'assessors') =>
      ({
        ...timeline('Live', [
          { ...step('Assess', '01 Nov 2026', '05 Nov 2026'), audienceKey, state: 'in_progress' },
          { ...step('Programs respond', '06 Nov 2026', '08 Nov 2026'), audienceKey: 'programs' },
        ]),
        assigned,
      }) as Timeline;
    const none = { ASSESSOR: 0, LEAD_ASSESSOR: 0, TPB: 0, PPU: 0 };

    it('the step in progress says nobody is assigned to its role; the timeline flags it', () => {
      const vm = timelineVM(live(none));
      expect(vm.steps.map((s) => s.nobody)).toEqual(['No assessors assigned', '']);
      expect(vm.needsPeople).toBe(true);
    });

    it('no warning once someone holds the role, on a future step, or on mock data without counts', () => {
      expect(timelineVM(live({ ...none, ASSESSOR: 2 })).needsPeople).toBe(false);
      expect(timelineVM(live(undefined)).needsPeople).toBe(false);
      const future = { ...timeline('Scheduled', [step('Assess', '10 Nov 2026', '12 Nov 2026')]), assigned: none } as Timeline;
      expect(timelineVM(future).steps[0].nobody).toBe('');
    });

    it('F-036: a Lead assessor assigned covers the assessors step (they work step 1 too); an Assessor never covers the lead step', () => {
      expect(timelineVM(live({ ...none, LEAD_ASSESSOR: 1 })).needsPeople).toBe(false);
      expect(timelineVM(live({ ...none, ASSESSOR: 3 }, 'lead_assessors')).steps[0].nobody).toBe('No lead assessors assigned');
    });

    it('a step for programs never warns (programs are not assigned to timelines)', () => {
      expect(timelineVM(live(none, 'programs')).needsPeople).toBe(false);
    });

    it('a timeline on hold warns on the step whose day came (its people are needed as soon as results land)', () => {
      const held = { ...HELD, steps: HELD.steps.map((p) => ({ ...p, audienceKey: 'assessors' as const })), assigned: none } as Timeline;
      expect(timelineVM(held).steps[0].nobody).toBe('No assessors assigned');
    });

    it('waitingLoad: a timeline on hold that can take a sync shows its own load button', () => {
      expect(timelineVM(HELD, true).waitingLoad).toBe(true);
      expect(timelineVM(HELD, false).waitingLoad).toBe(false);
      expect(timelineVM(live(none), true).waitingLoad).toBe(false);
    });
  });

  // @akili-spec changes/move-ahead-early (front contract § 1: the matrix is read when the step-2 card opens)
  describe('timelineVM — "Move ahead early" on the programs step in progress', () => {
    const withPrograms = (status: Timeline['status'], programsState: CycleStep['state'], apiId: number | null = 58): Timeline => ({
      ...timeline(status, [
        { ...step('Assess', '20 Oct 2026', '30 Oct 2026'), audienceKey: 'assessors', state: 'closed' },
        { ...step('Programs respond', '01 Nov 2026', '05 Nov 2026'), audienceKey: 'programs', state: programsState },
        { ...step('QA open for Lead Assessors', '06 Nov 2026', '08 Nov 2026'), audienceKey: 'lead_assessors' },
      ]),
      apiId: apiId ?? undefined,
    });

    it('only the programs step in progress of a live API timeline offers it (with the timeline API id)', () => {
      expect(timelineVM(withPrograms('Live', 'in_progress')).steps.map((s) => s.earlyApiId)).toEqual([null, 58, null]);
    });

    it('not on a closed timeline, a mock one, or when the programs step is not the one in progress', () => {
      expect(timelineVM(withPrograms('Closed', 'in_progress')).steps.every((s) => s.earlyApiId == null)).toBe(true);
      expect(timelineVM(withPrograms('Live', 'in_progress', null)).steps.every((s) => s.earlyApiId == null)).toBe(true);
      const assessing = { ...withPrograms('Live', 'upcoming'), steps: withPrograms('Live', 'upcoming').steps.map((p, i) => (i === 0 ? { ...p, end: '10 Nov 2026', state: 'in_progress' as const } : { ...p, start: '11 Nov 2026', end: '12 Nov 2026' })) };
      expect(timelineVM(assessing).steps.every((s) => s.earlyApiId == null)).toBe(true);
    });

    it('the step card shows the ready-groups strip at its foot, only on that step', () => {
      const fixture = TestBed.createComponent(TimelineSteps);
      fixture.componentRef.setInput('timeline', timelineVM(withPrograms('Live', 'in_progress')));
      fixture.detectChanges();
      const cards = [...(fixture.nativeElement as HTMLElement).querySelectorAll('li')];
      expect(cards.map((li) => !!li.querySelector('qa-cycle-early-strip'))).toEqual([false, true, false]);
    });
  });

  // @akili-spec changes/move-ahead-early (front contract § 3, mockup state 4: step 3 "Open early")
  describe('timelineVM — the Lead step opened early for moved results', () => {
    const t58 = (status: Timeline['status'] = 'Live'): Timeline => ({
      ...timeline(status, [
        { ...step('Assess', '20 Oct 2026', '30 Oct 2026'), audienceKey: 'assessors', state: 'closed' },
        { ...step('Programs respond', '01 Nov 2026', '05 Nov 2026'), audienceKey: 'programs', state: 'in_progress' },
        { ...step('QA open for Lead Assessors', '06 Nov 2026', '08 Nov 2026'), audienceKey: 'lead_assessors' },
        { ...step('TPB', '09 Nov 2026', '10 Nov 2026'), audienceKey: 'tpb' },
      ]),
      apiId: 58,
    });

    it('the Lead step still upcoming reads "Open early" when the timeline holds an early move', () => {
      expect(timelineVM(t58(), false, true).steps.map((s) => s.earlyOpen)).toEqual([false, false, true, false]);
      expect(timelineVM(t58(), false, false).steps.every((s) => !s.earlyOpen)).toBe(true);
      expect(timelineVM(t58('Closed'), false, true).steps.every((s) => !s.earlyOpen)).toBe(true);
    });

    it('the card shows the tag and when it opens for the rest', () => {
      const fixture = TestBed.createComponent(TimelineSteps);
      fixture.componentRef.setInput('timeline', timelineVM(t58(), false, true));
      fixture.detectChanges();
      const cards = [...(fixture.nativeElement as HTMLElement).querySelectorAll('li')];
      const lead = cards[2].textContent?.replace(/\s+/g, ' ') ?? '';
      expect(lead).toContain('Open early');
      expect(lead).toContain('Opens for the rest in 3 days');
      expect(cards[3].textContent).not.toContain('Open early');
    });
  });

  // @akili-spec changes/move-ahead-early-step-two (front contract § 1: the readiness is read when the step-1 card opens; § 5: the chain)
  describe('timelineVM — "Move ahead early" on the assessors step (step 1 → 2) and the chain to step 3', () => {
    /** Today is 3 Nov. `assessing`: step 1 runs until 10 Nov. `gap`: step 1 closed on 2 Nov and step 2 opens on 11 Nov. */
    const stepOne = (phase: 'assessing' | 'gap' | 'programs', status: Timeline['status'] = 'Live', apiId: number | null = 58): Timeline => ({
      ...timeline(status, [
        { ...step('Assess', '20 Oct 2026', phase === 'assessing' ? '10 Nov 2026' : '02 Nov 2026'), audienceKey: 'assessors', state: phase === 'assessing' ? 'in_progress' : 'closed' },
        { ...step('Programs respond', phase === 'programs' ? '03 Nov 2026' : '11 Nov 2026', '15 Nov 2026'), audienceKey: 'programs', state: phase === 'programs' ? 'in_progress' : 'upcoming' },
        { ...step('QA open for Lead Assessors', '16 Nov 2026', '18 Nov 2026'), audienceKey: 'lead_assessors' },
      ]),
      apiId: apiId ?? undefined,
    });
    const strips = (t: ReturnType<typeof timelineVM>) => {
      const fixture = TestBed.createComponent(TimelineSteps);
      fixture.componentRef.setInput('timeline', t);
      fixture.detectChanges();
      return [...(fixture.nativeElement as HTMLElement).querySelectorAll('li')];
    };

    it('the assessors step in progress of a live API timeline offers the move to step 2 (with the timeline API id)', () => {
      const vm = timelineVM(stepOne('assessing'));
      expect(vm.steps.map((s) => s.stepTwoApiId)).toEqual([58, null, null]);
      expect(vm.steps[0].stepTwoQuiet).toBe(false);
    });

    it('step 1 closed and step 2 not open yet: the card still reads the matrix, only to tell what moved', () => {
      const vm = timelineVM(stepOne('gap'));
      expect(vm.steps.map((s) => s.stepTwoApiId)).toEqual([58, null, null]);
      expect(vm.steps[0].stepTwoQuiet).toBe(true);
    });

    it('not once the programs step is in progress, on a closed timeline, a mock one, or one waiting for results', () => {
      expect(timelineVM(stepOne('programs')).steps.every((s) => s.stepTwoApiId == null)).toBe(true);
      expect(timelineVM(stepOne('assessing', 'Closed')).steps.every((s) => s.stepTwoApiId == null)).toBe(true);
      expect(timelineVM(stepOne('assessing', 'Live', null)).steps.every((s) => s.stepTwoApiId == null)).toBe(true);
      expect(timelineVM(stepOne('assessing', 'Waiting for results')).steps.every((s) => s.stepTwoApiId == null)).toBe(true);
    });

    it('the step-1 card shows the strip of the move to step 2 at its foot, only on that step', () => {
      const cards = strips(timelineVM(stepOne('assessing')));
      expect(cards.map((li) => !!li.querySelector('qa-cycle-early-strip'))).toEqual([true, false, false]);
    });

    it.each(['assessing', 'gap'] as const)('%s: once results moved to step 2, the programs step reads "Open early" and offers the chained move to step 3', (phase) => {
      const vm = timelineVM(stepOne(phase), false, false, true);
      expect(vm.steps.map((s) => s.earlyOpen)).toEqual([false, true, false]);
      expect(vm.steps.map((s) => s.earlyApiId)).toEqual([null, 58, null]);
      expect(vm.steps.map((s) => s.earlyChained)).toEqual([false, true, false]);
      const cards = strips(vm);
      const programs = cards[1].textContent?.replace(/\s+/g, ' ') ?? '';
      expect(programs).toContain('Open early');
      expect(programs).toContain('Opens for the rest in 8 days');
      expect(cards.map((li) => li.querySelectorAll('qa-cycle-early-strip').length)).toEqual([1, 1, 0]);
    });

    it('nothing moved to step 2: the upcoming programs step stays as it was (no tag, no strip)', () => {
      const vm = timelineVM(stepOne('assessing'));
      expect(vm.steps.every((s) => !s.earlyOpen && s.earlyApiId == null && !s.earlyChained)).toBe(true);
    });

    it('once the programs step is in progress the move to step 3 is the usual one, not the chained one', () => {
      const vm = timelineVM(stepOne('programs'), false, false, true);
      expect(vm.steps.map((s) => s.earlyApiId)).toEqual([null, 58, null]);
      expect(vm.steps.every((s) => !s.earlyChained)).toBe(true);
      // "Open early" is for a step still upcoming.
      expect(vm.steps.every((s) => !s.earlyOpen)).toBe(true);
    });

    it('a closed timeline shows neither, whatever moved', () => {
      const vm = timelineVM(stepOne('assessing', 'Closed'), false, true, true);
      expect(vm.steps.every((s) => !s.earlyOpen && s.earlyApiId == null && s.stepTwoApiId == null)).toBe(true);
    });
  });

  // @akili-spec changes/round-two-move-existing-only (RTM-R-5, DD-4)
  describe('timelineVM — the round-2 catch-up on the Lead step in progress', () => {
    const withLead = (status: Timeline['status'], leadState: CycleStep['state'], apiId: number | null = 58): Timeline => ({
      ...timeline(status, [
        { ...step('Assess', '20 Oct 2026', '30 Oct 2026'), audienceKey: 'assessors', state: 'closed' },
        { ...step('Programs respond', '01 Nov 2026', '05 Nov 2026'), audienceKey: 'programs', state: 'closed' },
        { ...step('QA open for Lead Assessors', '06 Nov 2026', '08 Nov 2026'), audienceKey: 'lead_assessors', state: leadState },
      ]),
      apiId: apiId ?? undefined,
    });

    it('only the Lead step in progress of a live API timeline carries the API id', () => {
      expect(timelineVM(withLead('Live', 'in_progress')).steps.map((s) => s.catchUpApiId)).toEqual([null, null, 58]);
    });

    it('not while the Lead step is upcoming or done, on a closed timeline, or on a mock one', () => {
      expect(timelineVM(withLead('Live', 'upcoming')).steps.every((s) => s.catchUpApiId == null)).toBe(true);
      expect(timelineVM(withLead('Live', 'closed')).steps.every((s) => s.catchUpApiId == null)).toBe(true);
      expect(timelineVM(withLead('Closed', 'in_progress')).steps.every((s) => s.catchUpApiId == null)).toBe(true);
      expect(timelineVM(withLead('Live', 'in_progress', null)).steps.every((s) => s.catchUpApiId == null)).toBe(true);
    });

    it('not on any other step, even when that step is the one in progress', () => {
      const programsActive = {
        ...withLead('Live', 'upcoming'),
        steps: withLead('Live', 'upcoming').steps.map((p, i) => (i === 1 ? { ...p, state: 'in_progress' as const } : p)),
      };
      const vm = timelineVM(programsActive);
      expect(vm.steps.map((s) => s.earlyApiId)).toEqual([null, 58, null]);
      expect(vm.steps.every((s) => s.catchUpApiId == null)).toBe(true);
    });
  });

  describe('parseDate — only real calendar days', () => {
    it('31 Feb and 31 Nov are not dates; 29 Feb only in a leap year', () => {
      expect(parseDate('31 Feb 2026')).toBeNull();
      expect(parseDate('31 Nov 2026')).toBeNull();
      expect(parseDate('29 Feb 2026')).toBeNull();
      expect(parseDate('29 Feb 2028')?.getDate()).toBe(29);
      expect(parseDate('06 Jul 2026')?.getMonth()).toBe(6);
    });
  });
});

describe('nextOpening', () => {
  it('opens the next step the minute after the close', () => {
    expect(nextOpening('06 Jul 2026', '10:00')).toEqual({ start: '06 Jul 2026', startTime: '10:01' });
  });

  it('rolls 23:59 into 00:00 of the next day, across months and years', () => {
    expect(nextOpening('11 Jul 2026', '23:59')).toEqual({ start: '12 Jul 2026', startTime: '00:00' });
    expect(nextOpening('31 Dec 2026', '23:59')).toEqual({ start: '01 Jan 2027', startTime: '00:00' });
  });

  it('is null while the close is incomplete', () => {
    expect(nextOpening('', '23:59')).toBeNull();
    expect(nextOpening('31 Feb 2026', '23:59')).toBeNull();
    expect(nextOpening('06 Jul 2026', '9')).toBeNull();
  });
});

// @akili-spec changes/round-two-sync-guard (RSG-R-3, DD-6)
describe('lastWorkingDayBefore', () => {
  // Nov 2026: Mon 2, Tue 3, Fri 6, Sat 7, Sun 8, Mon 9, Tue 10. `day` is injected for each weekday.
  it.each([
    ['Monday', '2026-11-09', '2026-11-06'],
    ['Sunday', '2026-11-08', '2026-11-06'],
    ['Saturday', '2026-11-07', '2026-11-06'],
    ['Tuesday', '2026-11-10', '2026-11-09'],
    ['Friday', '2026-11-06', '2026-11-05'],
  ])('the opening day is a %s (%s): the reminder starts on %s', (_name, day, expected) => {
    expect(lastWorkingDayBefore(day)).toBe(expected);
  });
});

describe('timelineVM — the Round 2 reminder under the Lead step "Opens …" line', () => {
  const REMINDER = 'Nothing is in Round 2 yet: bring results in when it opens.';
  const at = (iso: string) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(iso));
  };
  afterEach(() => vi.useRealTimers());

  const leadOpens = (day: string, time: string, status: Timeline['status'] = 'Live', leadState: CycleStep['state'] = 'upcoming'): Timeline => ({
    ...timeline(status, [
      { ...step('Programs respond', '20 Oct 2026', '30 Oct 2026'), audienceKey: 'programs', state: 'closed' },
      { ...step('QA open for Lead Assessors', day, '30 Nov 2026', time), audienceKey: 'lead_assessors', state: leadState },
    ]),
    apiId: 58,
  });
  const reminder = (t: Timeline, empty = true) => timelineVM(t, false, false, false, empty).steps[1].roundTwoReminder;

  it('opening day, before the opening minute: "Opens today at 15:00" plus the reminder', () => {
    at('2026-11-03T09:00:00Z'); // Tue 10:00 Rome
    const t = leadOpens('03 Nov 2026', '15:00');
    expect(reminder(t)).toBe(REMINDER);
    const fixture = TestBed.createComponent(TimelineSteps);
    fixture.componentRef.setInput('timeline', timelineVM(t, false, false, false, true));
    fixture.detectChanges();
    const card = [...(fixture.nativeElement as HTMLElement).querySelectorAll('li')][1].textContent ?? '';
    expect(card).toContain('Opens today at 15:00');
    expect(card).toContain(REMINDER);
  });

  it('opens on a Sunday: shows from Friday, not on Thursday', () => {
    at('2026-11-06T09:00:00Z'); // Fri
    expect(reminder(leadOpens('08 Nov 2026', '00:00'))).toBe(REMINDER);
    at('2026-11-05T09:00:00Z'); // Thu
    expect(reminder(leadOpens('08 Nov 2026', '00:00'))).toBe('');
  });

  it('opens on a Monday and today is Friday: shows', () => {
    at('2026-11-06T09:00:00Z');
    expect(reminder(leadOpens('09 Nov 2026', '09:00'))).toBe(REMINDER);
  });

  it('is off once the step opens (in progress), when Round 2 is not empty, and on a Closed timeline', () => {
    at('2026-11-03T14:30:00Z');
    expect(reminder(leadOpens('03 Nov 2026', '15:00', 'Live', 'in_progress'))).toBe('');
    at('2026-11-03T09:00:00Z');
    expect(reminder(leadOpens('03 Nov 2026', '15:00'), false)).toBe('');
    expect(reminder(leadOpens('03 Nov 2026', '15:00', 'Closed'))).toBe('');
  });

  it('is off with the field absent (default argument)', () => {
    at('2026-11-03T09:00:00Z');
    expect(timelineVM(leadOpens('03 Nov 2026', '15:00')).steps[1].roundTwoReminder).toBe('');
  });

  it('hands roundTwoEmpty to the catch-up strip only on the Lead step in progress of a live timeline (RSG-R-1)', () => {
    at('2026-11-03T14:30:00Z');
    const vm = (t: Timeline, empty = true) => timelineVM(t, false, false, false, empty).steps[1].roundTwoEmpty;
    expect(vm(leadOpens('03 Nov 2026', '15:00', 'Live', 'in_progress'))).toBe(true);
    expect(vm(leadOpens('03 Nov 2026', '15:00', 'Live', 'in_progress'), false)).toBe(false);
    expect(vm(leadOpens('03 Nov 2026', '15:00'))).toBe(false);
    expect(vm(leadOpens('03 Nov 2026', '15:00', 'Closed', 'in_progress'))).toBe(false);
  });
});
