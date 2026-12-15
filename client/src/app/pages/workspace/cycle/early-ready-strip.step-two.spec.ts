import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EarlyReadiness } from '../../../core/api/loads.models';
import { StepTwoReadiness } from '../../../core/api/step-two-moves.models';
import { EarlyMove, EarlyReadState } from './early-move';
import { EarlyReadyStrip } from './early-ready-strip';
import { StepTwoMove, StepTwoReadState } from './step-two-move';

// @akili-spec changes/move-ahead-early-step-two (front contract § 1: the ready strip of the step-1 card; § 5: the step-2 card while step 1 is in force)
const stepTwo = (over: Partial<StepTwoReadiness> = {}): StepTwoReadiness => ({
  available: true,
  target: { round: 1, stepPosition: 2, stepName: 'Programs' },
  cells: [
    { programId: 2, programCode: 'SP02', resultTypeKey: 'policy_change', assessed: 1, notAssessed: 2, wouldNotFinish: 1, moved: 0, ready: false },
    { programId: 3, programCode: 'SP03', resultTypeKey: 'innovation_development', assessed: 2, notAssessed: 0, wouldNotFinish: 0, moved: 0, ready: true },
  ],
  totals: { assessed: 3, notAssessed: 2, wouldNotFinish: 1, moved: 0 },
  ...over,
});

/** Step 2 → 3 in the by-move window: both cells have a result back, only SP03's is in step 2 by an early move. */
const chained = (over: Partial<EarlyReadiness> = {}): EarlyReadiness => ({
  available: true,
  target: { round: 2, stepPosition: 3, stepName: 'QA open for Lead Assessors' },
  cells: [
    { programId: 2, programCode: 'SP02', resultTypeKey: 'policy_change', resubmitted: 1, carried: 0, waiting: 0, moved: 0, ready: true },
    { programId: 3, programCode: 'SP03', resultTypeKey: 'policy_change', resubmitted: 2, carried: 0, waiting: 0, moved: 0, ready: true, inStepTwo: true },
  ],
  totals: { resubmitted: 3, carried: 0, waiting: 0, moved: 0 },
  ...over,
});

class FakeMove<S> {
  readonly state = signal<S | null>(null);
  readonly canMove = signal(true);
  ensure = vi.fn(async () => undefined);
  read = vi.fn(async () => undefined);
  openDrawerFor = vi.fn();
  stateOf = () => this.state();
}

describe('EarlyReadyStrip, step 1 → 2 and the chain', () => {
  let early: FakeMove<EarlyReadState>;
  let two: FakeMove<StepTwoReadState>;
  let fixture: ComponentFixture<EarlyReadyStrip>;
  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => el().textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const button = (name: RegExp) => [...el().querySelectorAll('button')].find((b) => name.test(b.textContent ?? '')) ?? null;
  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(() => {
    early = new FakeMove<EarlyReadState>();
    two = new FakeMove<StepTwoReadState>();
    TestBed.configureTestingModule({
      providers: [
        { provide: EarlyMove, useValue: early },
        { provide: StepTwoMove, useValue: two },
      ],
    });
    fixture = TestBed.createComponent(EarlyReadyStrip);
    fixture.componentRef.setInput('apiId', 58);
  });

  describe('on the step-1 card (kind step-two)', () => {
    const render = async (state: StepTwoReadState | null) => {
      fixture.componentRef.setInput('kind', 'step-two');
      two.state.set(state);
      await settle();
    };

    it('reads the step 1 → 2 matrix when the card shows, never the step 2 → 3 one', async () => {
      await render(null);
      expect(two.ensure).toHaveBeenCalledWith(58);
      expect(early.ensure).not.toHaveBeenCalled();
    });

    it('shows a skeleton in the shape of the strip while it loads', async () => {
      await render({ status: 'loading', readiness: null });
      expect(el().querySelector('[data-testid="early-strip-skeleton"]')).not.toBeNull();
      expect(button(/move ahead early/i)).toBeNull();
    });

    it('says how many groups are ready, with the timeline\'s "not assessed" and "would not finish" each on its own, and opens its drawer', async () => {
      await render({ status: 'ready', readiness: stepTwo() });
      expect(text()).toContain('1 group ready');
      expect(text()).toContain('2 not assessed in this timeline');
      expect(text()).toContain('1 would not finish');
      expect(text()).not.toContain('3 not assessed');
      expect(text()).not.toContain('resubmitted');
      button(/move ahead early/i)!.click();
      expect(two.openDrawerFor).toHaveBeenCalledWith(58);
      expect(early.openDrawerFor).not.toHaveBeenCalled();
    });

    it.each([
      ['STEP_NOT_ASSESSORS', /only while step 1 is in progress/i],
      ['NO_PROGRAMS_STEP', /no programs step/i],
      ['WINDOW_CLOSED', /last step of this timeline has closed/i],
      ['CYCLE_CLOSED', /cycle is closed/i],
    ] as const)('available:false with %s: the reason shows as text, with a Refresh and no move', async (reason, words) => {
      await render({ status: 'ready', readiness: stepTwo({ available: false, reason }) });
      expect(text()).toMatch(words);
      expect(text()).not.toContain(reason);
      expect(button(/move ahead early/i)).toBeNull();
      button(/^Refresh$/)!.click();
      expect(two.read).toHaveBeenCalledWith(58);
    });

    it('no group ready: says so with what is not assessed, and offers no move', async () => {
      await render({ status: 'ready', readiness: stepTwo({ cells: [stepTwo().cells[0]], totals: { assessed: 1, notAssessed: 2, wouldNotFinish: 1, moved: 0 } }) });
      expect(text()).toMatch(/no group is fully assessed yet/i);
      expect(text()).toContain('2 not assessed in this timeline');
      expect(text()).toContain('1 would not finish');
      expect(button(/move ahead early/i)).toBeNull();
    });

    it('counts what already moved ahead to step 2, and says nothing is left when every candidate moved', async () => {
      const allMoved = stepTwo({
        cells: [{ programId: 3, programCode: 'SP03', resultTypeKey: 'policy_change', assessed: 0, notAssessed: 0, wouldNotFinish: 0, moved: 4, ready: false }],
        totals: { assessed: 0, notAssessed: 0, wouldNotFinish: 0, moved: 4 },
      });
      await render({ status: 'ready', readiness: allMoved });
      expect(text()).toContain('4 moved ahead to step 2');
      expect(text()).toMatch(/nothing left to move/i);
      expect(text()).not.toMatch(/no group is fully assessed/i);
    });

    it('results that would not finish are candidates: never "nothing left to move" while they hold a group', async () => {
      const held = stepTwo({
        cells: [{ programId: 3, programCode: 'SP03', resultTypeKey: 'policy_change', assessed: 0, notAssessed: 0, wouldNotFinish: 2, moved: 0, ready: false }],
        totals: { assessed: 0, notAssessed: 0, wouldNotFinish: 2, moved: 0 },
      });
      await render({ status: 'ready', readiness: held });
      expect(text()).not.toMatch(/nothing left to move/i);
      expect(text()).toContain('2 would not finish');
    });

    it('in a read-only cycle the button says it is unavailable and opens nothing', async () => {
      two.canMove.set(false);
      await render({ status: 'ready', readiness: stepTwo() });
      const move = button(/move ahead early/i)!;
      expect(move.getAttribute('aria-disabled')).toBe('true');
      move.click();
      expect(two.openDrawerFor).not.toHaveBeenCalled();
    });

    it('a running load does not block it (the step 2 → 3 service says no, this move is not a load)', async () => {
      early.canMove.set(false);
      await render({ status: 'ready', readiness: stepTwo() });
      expect(button(/move ahead early/i)!.hasAttribute('aria-disabled')).toBe(false);
    });

    it('shows a read error as an alert with a retry that reads again', async () => {
      await render({ status: 'error', message: 'We could not check which groups are ready. Try again in a moment.', retry: true });
      expect(el().querySelector('[role="alert"]')?.textContent).toContain('could not check');
      button(/try again/i)!.click();
      expect(two.read).toHaveBeenCalledWith(58);
    });

    it('the server does not serve this move yet (absent): the strip takes no room in the card, with no alert and no retry', async () => {
      await render({ status: 'error', message: 'We could not check which groups are ready. Try again in a moment.', retry: false, absent: true });
      expect(el().classList.contains('hidden')).toBe(true);
      expect(el().querySelector('[role="alert"]')).toBeNull();
      expect(el().querySelectorAll('button').length).toBe(0);
      expect(text()).toBe('');
    });

    it('a read that failed for another reason still shows (it is not hidden as absent)', async () => {
      await render({ status: 'error', message: 'We could not check which groups are ready. Try again in a moment.', retry: true });
      expect(el().classList.contains('hidden')).toBe(false);
      expect(el().querySelector('[role="alert"]')).not.toBeNull();
    });

    describe('quiet (step 1 closed, step 2 not open yet)', () => {
      const quiet = async (state: StepTwoReadState | null) => {
        fixture.componentRef.setInput('quiet', true);
        await render(state);
      };

      it('still reads the matrix, and shows only what moved ahead to step 2', async () => {
        await quiet({ status: 'ready', readiness: stepTwo({ available: false, reason: 'STEP_NOT_ASSESSORS', totals: { assessed: 0, notAssessed: 0, wouldNotFinish: 0, moved: 4 } }) });
        expect(two.ensure).toHaveBeenCalledWith(58);
        expect(text()).toBe('4 moved ahead to step 2');
        expect(el().classList.contains('hidden')).toBe(false);
        expect(el().querySelector('button')).toBeNull();
      });

      it('shows nothing at all when nothing moved, while it loads or when the read fails', async () => {
        await quiet({ status: 'ready', readiness: stepTwo({ available: false, reason: 'STEP_NOT_ASSESSORS' }) });
        expect(text()).toBe('');
        // Nothing to tell: the strip takes no room in the card (no extra gap under the step's dates).
        expect(el().classList.contains('hidden')).toBe(true);
        await quiet({ status: 'loading', readiness: null });
        expect(text()).toBe('');
        expect(el().querySelector('[data-testid="early-strip-skeleton"]')).toBeNull();
        await quiet({ status: 'error', message: 'We could not check which groups are ready.', retry: true });
        expect(text()).toBe('');
        expect(el().querySelector('[role="alert"]')).toBeNull();
      });
    });
  });

  describe('on the step-2 card while step 1 is in force (step 2 → 3, by-move window)', () => {
    const render = async (state: EarlyReadState | null, isChained = true) => {
      fixture.componentRef.setInput('chained', isChained);
      early.state.set(state);
      await settle();
    };

    it('reads the step 2 → 3 matrix', async () => {
      await render(null);
      expect(early.ensure).toHaveBeenCalledWith(58);
      expect(two.ensure).not.toHaveBeenCalled();
    });

    it('counts only the groups already in step 2 (inStepTwo): the other ready cell waits for step 2', async () => {
      await render({ status: 'ready', readiness: chained() });
      expect(text()).toContain('1 group ready');
      expect(text()).not.toContain('2 groups ready');
      button(/move ahead early/i)!.click();
      expect(early.openDrawerFor).toHaveBeenCalledWith(58);
    });

    it('not available yet: says the groups moved to step 2 are not resubmitted, never "only while the programs step is in progress"', async () => {
      const cells = chained().cells.map((c) => (c.inStepTwo ? { ...c, resubmitted: 0, waiting: 2, ready: false } : c));
      await render({ status: 'ready', readiness: chained({ available: false, reason: 'STEP_NOT_PROGRAMS', cells }) });
      expect(text()).toMatch(/no group moved to step 2 early is fully resubmitted yet/i);
      expect(text()).not.toMatch(/only while the programs step is in progress/i);
      expect(button(/move ahead early/i)).toBeNull();
      expect(button(/^Refresh$/)).not.toBeNull();
    });

    it('any other reason keeps its own words', async () => {
      await render({ status: 'ready', readiness: chained({ available: false, reason: 'NO_LEAD_STEP', target: null }) });
      expect(text()).toMatch(/no Lead assessors step/i);
    });

    it('on the programs step in progress (not chained) the reason reads as before', async () => {
      await render({ status: 'ready', readiness: chained({ available: false, reason: 'STEP_NOT_PROGRAMS' }) }, false);
      expect(text()).toMatch(/only while the programs step is in progress/i);
    });
  });
});
